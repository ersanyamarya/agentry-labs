// `agentry mcp cost [name]`: what the MCP servers of a session in this folder add to the context. It has to start or
// contact each server to ask for its tools, so it previews and asks first. `status` stays offline: it shows the results
// saved here (mcp-cost-store.ts).
//
// Two numbers per server (rules: code.claude.com/docs/en/mcp, "Scale with MCP tool search"):
//   at start             tool names plus server instructions, which is what Claude Code loads when it defers tool definitions
//                        (its default), plus the full definition of any tool marked to load upfront
//   if loaded upfront    every full definition plus the instructions
// They are estimates (about 4 characters per token). Only servers that load in the terminal are started: one that is off,
// shadowed or not yet approved in this project never runs.
// Exit codes: 0 done, previewed or declined; 1 nothing could be measured, or the named server cannot be; 2 usage (router).

import { resolve } from "node:path";
import { defaultConfirm } from "./backups.js";
import { isObject, list } from "./inventory/common.js";
import { createMcpReader, type McpSource } from "./inventory/mcp.js";
import {
  createMcpCostStore,
  type McpCost,
  toolSearch,
} from "./mcp-cost-store.js";
import type { McpRemote } from "./mcp-http.js";
import {
  type McpLaunch,
  type McpTool,
  type Probe,
  type ProbeResult,
  probeServer,
} from "./mcp-probe.js";
import { summarize } from "./mcp-toggle.js";
import type { Paths } from "./paths.js";
import { estimateTokens } from "./tokens.js";
import type { McpScope, McpServerItem } from "./types.js";

// Claude Code cuts server instructions and upfront tool descriptions at this many characters.
const TEXT_LIMIT = 4096;

export type McpCostRow = { name: string; scope: McpScope; source: string } & (
  | { tokens: McpCost; tools: number; reason?: undefined }
  | { tokens: null; tools: null; reason: string }
);

export interface McpCostOptions {
  confirm?: (question: string) => Promise<boolean>;
  env?: NodeJS.ProcessEnv;
  err?: (line: string) => void;
  now?: () => Date;
  out?: (line: string) => void;
  platform?: NodeJS.Platform;
  probe?: Probe;
}

// `alwaysLoad` in the server's config decides for all its tools; without it, a tool's own mark does.
export const costOf = (
  server: string,
  { instructions, tools }: { instructions: string; tools: McpTool[] },
  {
    alwaysLoad,
    deferred = true,
  }: { alwaysLoad?: unknown; deferred?: boolean } = {}
): McpCost => {
  const intro = estimateTokens(instructions.slice(0, TEXT_LIMIT));
  const prefix = `mcp__${server.replace(/[^A-Za-z0-9_-]/g, "_")}__`;
  let atStart = intro;
  let upfront = intro;
  for (const tool of tools) {
    const name = prefix + tool.name;
    const full = estimateTokens(
      JSON.stringify({
        name,
        description: (tool.description ?? "").slice(0, TEXT_LIMIT),
        input_schema: tool.inputSchema,
      })
    );
    const marked =
      isObject(tool._meta) && tool._meta["anthropic/alwaysLoad"] === true;
    const loads =
      !deferred || (typeof alwaysLoad === "boolean" ? alwaysLoad : marked);
    upfront += full;
    atStart += loads ? full : estimateTokens(`${name}\n`);
  }
  return { atStart, upfront };
};

// ${VAR} and ${VAR:-default}, as Claude Code expands them. Names with no value and no default go to `missing`.
const expander =
  (env: NodeJS.ProcessEnv, missing: Set<string>) =>
  (value: unknown): string =>
    String(value).replace(
      /\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g,
      (whole, name: string, fallback?: string) => {
        const found = env[name] ?? fallback;
        if (found === undefined) {
          missing.add(name);
          return whole;
        }
        return found;
      }
    );

const pad = (cells: string[], widths: number[]): string =>
  cells
    .map((cell, index) =>
      index === 0
        ? cell.padEnd(widths[index] ?? 0)
        : cell.padStart(widths[index] ?? 0)
    )
    .join("  ");

const whyOff = (server: McpServerItem): string => {
  if (!server.loadsIn.includes("cli")) {
    return "it loads only in Claude Desktop";
  }
  return server.state === "pending-approval"
    ? "it is not approved in this project; approve it in Claude first"
    : `it does not load here (${server.state})`;
};

export const createMcpCost = (
  paths: Paths,
  {
    out = console.log,
    err = console.error,
    confirm = defaultConfirm,
    env = process.env,
    platform = process.platform,
    now = () => new Date(),
    probe = probeServer,
  }: McpCostOptions = {}
) => {
  const store = createMcpCostStore(paths, { env });
  const targetOf = (
    { raw, root }: McpSource,
    cwd: string
  ): McpLaunch | McpRemote | { reason: string } => {
    const remote = raw.type === "http" || raw.type === "streamable-http";
    if (
      remote ? typeof raw.url !== "string" : typeof raw.command !== "string"
    ) {
      return {
        reason: `agentry cannot measure ${raw.type ?? "this kind of"} servers`,
      };
    }
    if (remote && raw.headersHelper !== undefined) {
      return { reason: "its headersHelper command is not run by agentry" };
    }
    const own = {
      CLAUDE_PROJECT_DIR: paths.projectRoot(cwd),
      ...(root ? { CLAUDE_PLUGIN_ROOT: root } : {}),
    };
    const missing = new Set<string>();
    // Claude Code fills its own variables in only for plugin servers; elsewhere they need a default.
    const expand = expander(root ? { ...env, ...own } : env, missing);
    const expandMap = (map: unknown): Record<string, string> =>
      Object.fromEntries(
        Object.entries(isObject(map) ? map : {}).map(([key, value]) => [
          key,
          expand(value),
        ])
      );
    const target = remote
      ? { url: expand(raw.url), headers: expandMap(raw.headers) }
      : {
          command: expand(raw.command),
          args: list(raw.args).map(expand),
          cwd,
          env: { ...env, ...own, ...expandMap(raw.env) },
        };
    return missing.size > 0
      ? { reason: `not set: ${[...missing].join(", ")}` }
      : target;
  };

  const print = (rows: McpCostRow[], search: string | undefined): void => {
    const measured = rows.flatMap((row) => (row.tokens ? [row] : []));
    if (measured.length > 0) {
      const sum = (key: keyof McpCost) =>
        measured.reduce((total, row) => total + row.tokens[key], 0);
      const table = [
        ["server", "tools", "at start", "if loaded upfront"],
        ...measured.map((row) => [
          row.name,
          String(row.tools),
          `~${row.tokens.atStart}`,
          `~${row.tokens.upfront}`,
        ]),
        ...(measured.length > 1
          ? [
              [
                "total",
                String(measured.reduce((total, row) => total + row.tools, 0)),
                `~${sum("atStart")}`,
                `~${sum("upfront")}`,
              ],
            ]
          : []),
      ];
      const widths = (table[0] ?? []).map((_, index) =>
        Math.max(...table.map((cells) => (cells[index] ?? "").length))
      );
      out("");
      for (const cells of table) {
        out(pad(cells, widths));
      }
      out(
        "\nEstimated tokens. At start: what Claude Code loads in every session. Other agents may load everything upfront."
      );
      if (search === "false") {
        out("ENABLE_TOOL_SEARCH is false, so both numbers are the same.");
      } else if (search?.startsWith("auto")) {
        out(
          `ENABLE_TOOL_SEARCH is ${search}: a small total loads upfront instead.`
        );
      }
    }
    const failed = rows.filter((row) => row.tokens === null);
    if (failed.length > 0) {
      out("\nNot measured:");
      for (const row of failed) {
        out(`  ${row.name}: ${row.reason}`);
      }
    }
  };

  const run = async ({
    name,
    path,
    yes,
    dryRun,
    json,
  }: {
    dryRun?: boolean;
    json?: boolean;
    name?: string;
    path?: string;
    yes?: boolean;
  } = {}): Promise<number> => {
    const cwd = resolve(path ?? process.cwd());
    const { servers, sourceOf } = createMcpReader(paths, { platform }).read({
      cwd,
    });
    const loaded = servers.filter(
      (server) => server.state === "active" && server.loadsIn.includes("cli")
    );
    const chosen = name
      ? loaded.filter((server) => server.name === name)
      : loaded;
    if (name && chosen.length === 0) {
      const other = servers.find((server) => server.name === name);
      err(
        other
          ? `${name} was not started: ${whyOff(other)}.`
          : `No MCP server named ${name} here.`
      );
      return 1;
    }
    const plans = chosen.map((server) => {
      const source = sourceOf(server);
      return {
        server,
        raw: source.raw,
        target: targetOf(source, cwd),
      };
    });
    const startable = plans.filter(({ target }) => !("reason" in target));
    if (!json) {
      const waiting = name
        ? []
        : servers.filter((server) => server.state === "pending-approval");
      for (const server of waiting) {
        out(`Skipped ${server.name}: ${whyOff(server)}.`);
      }
      if (plans.length === 0) {
        out("No MCP servers load here.");
        return 0;
      }
      if (startable.length > 0) {
        out(
          "Starts or contacts these servers with their own keys, reads their tool lists, then disconnects. No tool is called."
        );
        for (const { server, raw } of startable) {
          out(`  ${server.name}: ${summarize(raw)}`);
        }
      }
      if (dryRun) {
        for (const { server, target } of plans) {
          if ("reason" in target) {
            out(`Cannot measure ${server.name}: ${target.reason}.`);
          }
        }
        return 0;
      }
      if (
        startable.length > 0 &&
        !(yes || (await confirm(`Measure ${startable.length}? [y/N] `)))
      ) {
        out("Nothing was started.");
        return 0;
      }
    }
    const search = toolSearch(paths, env);
    const rows = await Promise.all(
      plans.map(async ({ server, raw, target }): Promise<McpCostRow> => {
        const row = {
          name: server.name,
          scope: server.scope,
          source: server.source,
        };
        const result: ProbeResult =
          "reason" in target
            ? { ok: false, reason: target.reason }
            : await probe(target);
        return result.ok
          ? {
              ...row,
              tools: result.tools.length,
              tokens: costOf(server.name, result, {
                alwaysLoad: raw.alwaysLoad,
                deferred: search !== "false",
              }),
            }
          : { ...row, tools: null, tokens: null, reason: result.reason };
      })
    );
    store.save(
      rows.flatMap((row, index) => {
        const plan = plans[index];
        return row.tokens && plan
          ? [
              {
                server: plan.server,
                alwaysLoad: plan.raw.alwaysLoad,
                cost: row.tokens,
                tools: row.tools,
              },
            ]
          : [];
      }),
      now().toISOString()
    );
    if (json) {
      out(
        JSON.stringify(
          { version: 1, unit: "estimated tokens", servers: rows },
          null,
          2
        )
      );
    } else {
      print(rows, search);
    }
    return rows.length === 0 || rows.some((row) => row.tokens) ? 0 : 1;
  };

  return { run };
};
