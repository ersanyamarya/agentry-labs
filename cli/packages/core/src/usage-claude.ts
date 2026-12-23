// Which skills and MCP servers Claude Code used, read from its session logs (<config>/projects/**/*.jsonl).
// The logs hold everything a session said. This file takes tool names, skill names, ids, times and folders out of them and
// nothing else: never a prompt, an argument or a result.

import { type Dirent, readdirSync } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
import { isObject, list } from "./inventory/common.js";
import type { Paths } from "./paths.js";

export interface Use {
  folder: string;
  /** The call's id. The logs repeat calls, and a forked session copies them, so uses are counted by this. */
  id: string;
  /**
   * `command`: a typed /name, which may be a skill or one of Claude Code's own commands. `call`: a call OpenCode knows, no
   * use by itself (see usage-opencode.ts).
   */
  kind: "skill" | "command" | "mcp" | "call";
  /** The skill's name, the full tool name (mcp__server__tool), or opencode:<server>. */
  name: string;
  session: string;
  time: number;
}

export interface LogUses {
  /** The time of the first dated line; null when none was found. */
  first: number | null;
  uses: Use[];
}

const CHUNK = 4 * 1024 * 1024;
const NEWLINE = 10;
// Only lines with one of these are parsed. Claude Code writes its logs without spaces in the JSON.
const NEEDLES = ['"name":"mcp__', '"name":"Skill"', "<command-name>"].map(
  (text) => Buffer.from(text)
);
// When OpenCode runs Claude Code it offers its own tools under this name: skills through `skill`, and MCP servers inside the
// scripts of `execute`. Its other tools (shell, read...) are neither.
const OPENCODE = "mcp__opencode__";
// tools.server.tool(...) or tools["server"].tool(...): only the server's name is taken out of the script.
const SCRIPT_SERVER =
  /\btools\s*(?:\.\s*([A-Za-z_]\w*)|\[\s*["'`]([\w.-]+)["'`]\s*\])\s*(?=[.[])/g;
// A real name. Anything else in the name's place could be text from the session, so it is dropped.
export const NAME = /^[\w.:@/-]{1,200}$/;

/** Namespaces of `execute` that belong to OpenCode itself. */
const BUILT_IN = new Set(["automation", "browser", "opencode"]);

/** A use of an MCP server through OpenCode's `execute`, or null for one of its own namespaces. */
export const openCodeServer = (
  server: string
): Pick<Use, "kind" | "name"> | null =>
  BUILT_IN.has(server) || !NAME.test(server)
    ? null
    : { kind: "mcp", name: `opencode:${server}` };

export const claudeLogs = (paths: Pick<Paths, "configDir">): string[] => {
  const walk = (dir: string): string[] => {
    let entries: Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return [];
    }
    return entries.flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        return walk(path);
      }
      return entry.isFile() && entry.name.endsWith(".jsonl") ? [path] : [];
    });
  };
  return walk(join(paths.configDir, "projects")).sort();
};

type Named = Pick<Use, "id" | "kind" | "name">;

const namedIn = (line: Record<string, unknown>): Named[] => {
  const content = isObject(line.message) ? line.message.content : undefined;
  if (line.type === "user") {
    const typed =
      typeof content === "string" && content.startsWith("<command-")
        ? content.match(/<command-name>\/?([^<]*)<\/command-name>/)?.[1]
        : undefined;
    return typed === undefined
      ? []
      : [{ kind: "command", name: typed, id: String(line.uuid) }];
  }
  if (line.type !== "assistant") {
    return [];
  }
  return list(content).flatMap((block): Named[] => {
    if (
      !isObject(block) ||
      block.type !== "tool_use" ||
      typeof block.name !== "string" ||
      typeof block.id !== "string"
    ) {
      return [];
    }
    const { id, name } = block;
    const input = isObject(block.input) ? block.input : {};
    if (name === "Skill" || name === `${OPENCODE}skill`) {
      const skill = name === "Skill" ? input.skill : input.id;
      return typeof skill === "string"
        ? [{ kind: "skill", name: skill.replace(/^\//, ""), id }]
        : [];
    }
    if (name === `${OPENCODE}execute`) {
      const servers = new Set(
        [...String(input.code).matchAll(SCRIPT_SERVER)].map(
          ([, plain, quoted]) => plain ?? quoted ?? ""
        )
      );
      return [...servers].flatMap((server) => {
        const use = openCodeServer(server);
        return use ? [{ ...use, id }] : [];
      });
    }
    return name.startsWith("mcp__") && !name.startsWith(OPENCODE)
      ? [{ kind: "mcp", name, id }]
      : [];
  });
};

const usesIn = (text: string): Use[] => {
  let line: unknown;
  try {
    line = JSON.parse(text);
  } catch {
    return [];
  }
  const time = isObject(line) ? Date.parse(String(line.timestamp)) : Number.NaN;
  if (!isObject(line) || Number.isNaN(time)) {
    return [];
  }
  const folder = typeof line.cwd === "string" ? line.cwd : "";
  const session = typeof line.sessionId === "string" ? line.sessionId : "";
  return namedIn(line)
    .filter(({ name }) => NAME.test(name))
    .map((named) => ({ ...named, folder, session, time }));
};

// The lines of a block that hold one of the needles, in order.
const linesOfInterest = (block: Buffer): string[] => {
  const found = new Map<number, number>();
  for (const needle of NEEDLES) {
    let at = block.indexOf(needle);
    while (at !== -1) {
      const start = block.lastIndexOf(NEWLINE, at) + 1;
      const next = block.indexOf(NEWLINE, at);
      const end = next === -1 ? block.length : next;
      found.set(start, end);
      at = block.indexOf(needle, end);
    }
  }
  return [...found]
    .sort(([a], [b]) => a - b)
    .map(([start, end]) => block.toString("utf8", start, end));
};

const firstTime = (block: Buffer): number | null => {
  const text = block.toString("utf8", 0, 256 * 1024);
  const time = Date.parse(text.match(/"timestamp":"([^"]{10,40})"/)?.[1] ?? "");
  return Number.isNaN(time) ? null : time;
};

/** Reads one log in pieces, so a log of any size takes little memory and a UI stays responsive. */
export const readClaudeLog = async (file: string): Promise<LogUses> => {
  const uses: Use[] = [];
  let first: number | null = null;
  const take = (block: Buffer) => {
    first ??= firstTime(block);
    for (const line of linesOfInterest(block)) {
      uses.push(...usesIn(line));
    }
  };
  const handle = await open(file, "r");
  try {
    let rest: Buffer[] = [];
    for (;;) {
      const { buffer, bytesRead } = await handle.read(
        Buffer.allocUnsafe(CHUNK),
        0,
        CHUNK
      );
      if (bytesRead === 0) {
        break;
      }
      const piece = buffer.subarray(0, bytesRead);
      const end = piece.lastIndexOf(NEWLINE) + 1;
      if (end > 0) {
        take(Buffer.concat([...rest, piece.subarray(0, end)]));
        rest = [];
      }
      rest.push(piece.subarray(end));
    }
    take(Buffer.concat(rest));
  } finally {
    await handle.close();
  }
  return { first, uses };
};
