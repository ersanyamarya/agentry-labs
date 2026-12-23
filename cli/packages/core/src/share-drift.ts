// Share drift, read-only: for every share agentry recorded for Copilot (copilot-shares.json) or OpenCode
// (opencode-shares.json), whether it still matches the Claude original and what agentry wrote. `agentry sync` acts on
// it; nothing here writes. Design: docs/decisions.md ("agentry: one action, every agent").
//
//   gone      the Claude original (skill folder, agent file, rule file, user MCP server) no longer exists
//   changed   the target copy is missing or no longer what agentry wrote (link target, file sha256, MCP entry hash,
//             instructions entry, or it sits where the engine no longer looks)
//   outdated  the copy is still exactly agentry's, but sharing the Claude original now would write something else
//   ok        otherwise
// `gone` wins over `changed`. A link is gone only when its target and the Claude item are both missing (a library skill
// whose Claude link is off stays shared, Decision 3), outdated when only its target is missing, and never otherwise.
//
// Can the engines' unshare take back a gone or an outdated item? (read from createCopilotShare().unshare and
// createOpenCodeShare().unshare)
// - Copilot, every kind: yes. unshare builds the change from the store record alone (record.path, then `unlink` of
//   record.target or `delete` of record.sha256, or `mcpRemove` of the recorded hash) and check() compares only the disk
//   with the record; it never reads the Claude original. A dangling link is lstat-ed and unlinked; an outdated copy is
//   still agentry's by definition, so share afterwards writes the new one.
// - OpenCode MCP and agents: yes, for the same reason (findEntry and the recorded hash, the agent file and its sha256).
// - OpenCode rules: yes while the recorded entry equals ruleEntry(paths, name). unshareRule recomputes the entry from
//   the current paths instead of using record.target, so when the entry moved (home changed) it says "not shared" and
//   leaves the old entry in `instructions`. Those items carry `why` = words.entryMoved and sync must not act on them.
// - Both: when the copy is already missing, unshare says "not shared" (exit 0) and the store record stays; when the
//   copy changed, unshare refuses. A gone item whose copy changed therefore carries `why` = words.goneChanged.
//
// `why`: on `changed` it explains (sync prints it and leaves the item alone); on `gone` or `outdated` it is a reason
// sync cannot act (a translation that now refuses, an unreadable ~/.claude.json, or the two engine limits above).

import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { translateCopilotAgent } from "./copilot-agents.js";
import {
  claudeUserServers,
  entryHash,
  mcpConfigPath,
  readMcpServers,
  translateMcp,
} from "./copilot-mcp.js";
import { toInstructions } from "./copilot-rules.js";
import {
  readSetupOwned,
  readShareStore,
  type ShareKind,
  type ShareRecord,
  type ShareStore,
  sharePath,
} from "./copilot-share.js";
import { pathSnapshot } from "./fix.js";
import { isObject, readJson } from "./inventory/common.js";
import { inspectSkillFolder } from "./inventory/skills.js";
import { messages } from "./messages.js";
import { translateOpenCodeAgent } from "./opencode-agents.js";
import {
  findEntry,
  opencodeConfigFile,
  readOpenCodeConfig,
  translateOpenCodeMcp,
} from "./opencode-mcp.js";
import { readOpenCodeStore, ruleEntry } from "./opencode-share.js";
import type { Paths } from "./paths.js";
import type { ReadError } from "./types.js";

const { sync } = messages();
const words = sync.drift;

export type DriftState = "ok" | "gone" | "outdated" | "changed";

export interface DriftItem {
  drift: DriftState;
  /** Set on a gone item whose copy is gone too: nothing is left to do. */
  idle?: boolean;
  kind: ShareKind;
  name: string;
  /** "copilot", "opencode", or a skill folder's id (harness-skills.ts). */
  target: string;
  why?: string;
}

/** Also the one item of an instructions file (harness-instructions.ts). */
export type AnyDriftItem = Omit<DriftItem, "kind"> & {
  kind: ShareKind | "instructions";
};

const KINDS: Record<"copilot" | "opencode", readonly ShareKind[]> = {
  copilot: ["skill", "agent", "rule", "mcp"],
  opencode: ["agent", "rule", "mcp"],
};

// The target copy compared with the record: agentry's, missing, or something else (with why when it is not plain).
type Copy =
  | { copy: "same" }
  | { copy: "missing" }
  | { copy: "differs"; why?: string };
// What sharing the Claude original now would do compared with the record.
interface Fresh {
  outdated: boolean;
  why?: string;
}

const sha256 = (text: string): string =>
  createHash("sha256").update(text).digest("hex");
const isFile = (file: string): boolean => {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
};
const lexists = (file: string): boolean =>
  pathSnapshot(file).kind !== "missing";
const tildeOf =
  (paths: Pick<Paths, "home">) =>
  (path: string): string =>
    paths.home && path.startsWith(`${paths.home}/`)
      ? `~${path.slice(paths.home.length)}`
      : path;

// The Claude user servers, or undefined when ~/.claude.json exists but cannot be read (then no server is "gone").
export const claudeServers = (
  paths: Pick<Paths, "claudeJson">
): Record<string, unknown> | undefined => {
  const errors: ReadError[] = [];
  const json = readJson(paths.claudeJson, errors);
  if (errors.length > 0) {
    return undefined;
  }
  if (json === undefined) {
    return {};
  }
  if (
    !isObject(json) ||
    (json.mcpServers !== undefined && !isObject(json.mcpServers))
  ) {
    return undefined;
  }
  return claudeUserServers(paths);
};

// One item from the three answers; `goneWhy` is set when unshare cannot take back an intact gone copy.
export const decide = (
  base: Pick<DriftItem, "target" | "kind" | "name">,
  gone: boolean,
  copy: Copy,
  fresh: () => Fresh,
  goneWhy?: string
): DriftItem => {
  if (gone) {
    const why =
      copy.copy === "differs"
        ? words.goneChanged
        : copy.copy === "same"
          ? goneWhy
          : undefined;
    return {
      ...base,
      drift: "gone",
      ...(copy.copy === "missing" && { idle: true }),
      ...(why !== undefined && { why }),
    };
  }
  if (copy.copy === "missing") {
    return { ...base, drift: "changed", why: words.missing };
  }
  if (copy.copy === "differs") {
    return { ...base, drift: "changed", why: copy.why ?? words.changed };
  }
  const { outdated, why } = fresh();
  return outdated
    ? { ...base, drift: "outdated", ...(why !== undefined && { why }) }
    : { ...base, drift: "ok" };
};

// Records of the kinds this target shares, sorted by kind then name; a key that is not "<kind>:<name>" is skipped.
const recordsOf = (
  store: ShareStore,
  target: keyof typeof KINDS
): { kind: ShareKind; name: string; record: ShareRecord }[] =>
  Object.entries(store.items)
    .flatMap(([key, record]) => {
      const at = key.indexOf(":");
      const kind = key.slice(0, at) as ShareKind;
      const name = key.slice(at + 1);
      return at > 0 && name !== "" && KINDS[target].includes(kind)
        ? [{ kind, name, record }]
        : [];
    })
    .sort(
      (a, b) =>
        KINDS[target].indexOf(a.kind) - KINDS[target].indexOf(b.kind) ||
        a.name.localeCompare(b.name)
    );

// ---- Copilot ----

// A link share (skill or agent): gone when its target and the Claude item are both missing, outdated when only the target is.
const copilotLink = (
  paths: Paths,
  kind: "skill" | "agent",
  name: string,
  record: ShareRecord,
  setupFiles: Set<string>
): DriftItem => {
  const base = { target: "copilot" as const, kind, name };
  const source =
    kind === "skill"
      ? join(paths.configDir, "skills", name)
      : join(paths.configDir, "agents", `${name}.md`);
  const targetExists = record.target !== undefined && existsSync(record.target);
  const gone = !(targetExists || lexists(source));
  const copy = ((): Copy => {
    if (
      record.target === undefined ||
      record.path !== sharePath(paths, kind, name)
    ) {
      return { copy: "differs" };
    }
    const snap = pathSnapshot(record.path);
    if (snap.kind === "missing") {
      return { copy: "missing" };
    }
    return setupFiles.has(resolve(record.path)) ||
      snap.kind !== "symlink" ||
      snap.linkTarget !== record.target
      ? { copy: "differs" }
      : { copy: "same" };
  })();
  return decide(base, gone, copy, (): Fresh => {
    if (targetExists) {
      return { outdated: false };
    }
    // The Claude item is there but the link's target is not: sharing again links to where it resolves now.
    const tilde = tildeOf(paths);
    if (kind === "skill") {
      const info = inspectSkillFolder(source, paths.shelfDir);
      return info === undefined || info.kind === "broken"
        ? {
            outdated: true,
            why: messages().copilot.noUserSkill(
              name,
              tilde(join(paths.configDir, "skills"))
            ),
          }
        : { outdated: true };
    }
    return isFile(source)
      ? { outdated: true }
      : {
          outdated: true,
          why: messages().copilot.noUserAgent(
            name,
            tilde(join(paths.configDir, "agents"))
          ),
        };
  });
};

const copilotRule = (
  paths: Paths,
  name: string,
  record: ShareRecord,
  setupFiles: Set<string>
): DriftItem => {
  const source = join(paths.configDir, "rules", `${name}.md`);
  const copy = ((): Copy => {
    if (
      record.sha256 === undefined ||
      record.path !== sharePath(paths, "rule", name)
    ) {
      return { copy: "differs" };
    }
    const snap = pathSnapshot(record.path);
    if (snap.kind === "missing") {
      return { copy: "missing" };
    }
    return setupFiles.has(resolve(record.path)) ||
      snap.kind !== "file" ||
      snap.sha256 !== record.sha256
      ? { copy: "differs" }
      : { copy: "same" };
  })();
  return decide(
    { target: "copilot", kind: "rule", name },
    !isFile(source),
    copy,
    () => ({
      outdated:
        sha256(toInstructions(readFileSync(source, "utf8"))) !== record.sha256,
    })
  );
};

const copilotMcp = (
  paths: Paths,
  name: string,
  record: ShareRecord,
  servers: Record<string, unknown> | undefined,
  setupMcp: Set<string>
): DriftItem => {
  const file = mcpConfigPath(paths);
  const copy = ((): Copy => {
    if (record.sha256 === undefined || record.path !== file) {
      return { copy: "differs" };
    }
    const read = readMcpServers(file);
    if (read.error !== undefined) {
      return { copy: "differs", why: words.unreadable(tildeOf(paths)(file)) };
    }
    const entry = read.servers[name];
    if (entry === undefined) {
      return { copy: "missing" };
    }
    return setupMcp.has(name) || entryHash(entry) !== record.sha256
      ? { copy: "differs" }
      : { copy: "same" };
  })();
  return decide(
    { target: "copilot", kind: "mcp", name },
    servers !== undefined && !Object.hasOwn(servers, name),
    copy,
    (): Fresh => {
      if (servers === undefined) {
        return {
          outdated: true,
          why: words.claudeUnreadable(tildeOf(paths)(paths.claudeJson)),
        };
      }
      const made = translateMcp(name, servers[name]);
      return "error" in made
        ? { outdated: true, why: made.error }
        : { outdated: entryHash(made.entry) !== record.sha256 };
    }
  );
};

// A Copilot agent file share (write-based, like copilotRule for rules/files): compares sha256 of the written content.
const copilotAgent = (
  paths: Paths,
  name: string,
  record: ShareRecord,
  setupFiles: Set<string>
): DriftItem => {
  const source = join(paths.configDir, "agents", `${name}.md`);
  const file = sharePath(paths, "agent", name);
  const copy = ((): Copy => {
    if (record.sha256 === undefined || record.path !== file) {
      return { copy: "differs" };
    }
    const snap = pathSnapshot(file);
    if (snap.kind === "missing") {
      return { copy: "missing" };
    }
    return setupFiles.has(resolve(file)) ||
      snap.kind !== "file" ||
      snap.sha256 !== record.sha256
      ? { copy: "differs" }
      : { copy: "same" };
  })();
  return decide(
    { target: "copilot", kind: "agent", name },
    !isFile(source),
    copy,
    (): Fresh => {
      if (!isFile(source)) {
        return { outdated: false };
      }
      const made = translateCopilotAgent(name, readFileSync(source, "utf8"));
      return "error" in made
        ? { outdated: true, why: made.error }
        : { outdated: sha256(made.text) !== record.sha256 };
    }
  );
};

/** One item per Copilot share agentry recorded; nothing for anything else. Reads only. */
export const copilotDrift = (paths: Paths): DriftItem[] => {
  const records = recordsOf(readShareStore(paths), "copilot");
  if (records.length === 0) {
    return [];
  }
  const { files, copilotMcp: setupMcp } = readSetupOwned(paths);
  const servers = records.some((item) => item.kind === "mcp")
    ? claudeServers(paths)
    : {};
  return records.map(({ kind, name, record }) => {
    if (kind === "skill") {
      return copilotLink(paths, kind, name, record, files);
    }
    if (kind === "agent") {
      return copilotAgent(paths, name, record, files);
    }
    return kind === "rule"
      ? copilotRule(paths, name, record, files)
      : copilotMcp(paths, name, record, servers, setupMcp);
  });
};

// ---- OpenCode ----

const opencodeAgent = (
  paths: Paths,
  name: string,
  record: ShareRecord,
  setupFiles: Set<string>
): DriftItem => {
  const source = join(paths.configDir, "agents", `${name}.md`);
  const file = join(paths.opencodeDir, "agents", `${name}.md`);
  const copy = ((): Copy => {
    if (record.sha256 === undefined || record.path !== file) {
      return { copy: "differs" };
    }
    const snap = pathSnapshot(file);
    if (snap.kind === "missing") {
      return { copy: "missing" };
    }
    return setupFiles.has(resolve(file)) ||
      snap.kind !== "file" ||
      snap.sha256 !== record.sha256
      ? { copy: "differs" }
      : { copy: "same" };
  })();
  return decide(
    { target: "opencode", kind: "agent", name },
    !isFile(source),
    copy,
    (): Fresh => {
      const made = translateOpenCodeAgent(name, readFileSync(source, "utf8"));
      return "error" in made
        ? { outdated: true, why: made.error }
        : { outdated: sha256(made.text) !== record.sha256 };
    }
  );
};

const opencodeMcp = (
  paths: Paths,
  name: string,
  record: ShareRecord,
  servers: Record<string, unknown> | undefined,
  setupMcp: Set<string>
): DriftItem => {
  const file = opencodeConfigFile(paths);
  const copy = ((): Copy => {
    if (record.sha256 === undefined || record.path !== file) {
      return { copy: "differs" };
    }
    const read = readOpenCodeConfig(file);
    if (read.error !== undefined) {
      return { copy: "differs", why: words.unreadable(tildeOf(paths)(file)) };
    }
    const found = findEntry(read.json, name);
    if (found === undefined) {
      return { copy: "missing" };
    }
    return setupMcp.has(name) || entryHash(found.entry) !== record.sha256
      ? { copy: "differs" }
      : { copy: "same" };
  })();
  return decide(
    { target: "opencode", kind: "mcp", name },
    servers !== undefined && !Object.hasOwn(servers, name),
    copy,
    (): Fresh => {
      if (servers === undefined) {
        return {
          outdated: true,
          why: words.claudeUnreadable(tildeOf(paths)(paths.claudeJson)),
        };
      }
      const made = translateOpenCodeMcp(name, servers[name]);
      return "error" in made
        ? { outdated: true, why: made.error }
        : { outdated: entryHash(made.entry) !== record.sha256 };
    }
  );
};

// A rule share is the literal `instructions` entry; OpenCode reads the rule file itself, so an edit is never outdated.
const opencodeRule = (
  paths: Paths,
  name: string,
  record: ShareRecord,
  setupEntries: Set<string>
): DriftItem => {
  const source = join(paths.configDir, "rules", `${name}.md`);
  const file = opencodeConfigFile(paths);
  const tilde = tildeOf(paths);
  const entry = ruleEntry(paths, name);
  const copy = ((): Copy => {
    if (record.target === undefined || record.path !== file) {
      return { copy: "differs" };
    }
    const read = readOpenCodeConfig(file);
    const list = read.json?.instructions ?? [];
    if (read.error !== undefined || !Array.isArray(list)) {
      return { copy: "differs", why: words.unreadable(tilde(file)) };
    }
    if (!list.includes(record.target)) {
      return { copy: "missing" };
    }
    return setupEntries.has(record.target)
      ? { copy: "differs" }
      : { copy: "same" };
  })();
  // unshareRule looks for ruleEntry(paths, name), not record.target (see the top of this file).
  const moved =
    record.target !== undefined && record.target !== entry
      ? words.entryMoved(record.target, entry, tilde(file))
      : undefined;
  return decide(
    { target: "opencode", kind: "rule", name },
    !isFile(source),
    copy,
    () =>
      moved === undefined
        ? { outdated: false }
        : { outdated: true, why: moved },
    moved
  );
};

/** One item per OpenCode share agentry recorded; nothing for anything else. Reads only. */
export const opencodeDrift = (paths: Paths): DriftItem[] => {
  const records = recordsOf(readOpenCodeStore(paths), "opencode");
  if (records.length === 0) {
    return [];
  }
  const {
    files,
    opencodeMcp: setupMcp,
    opencodeInstructions,
  } = readSetupOwned(paths);
  const servers = records.some((item) => item.kind === "mcp")
    ? claudeServers(paths)
    : {};
  return records.map(({ kind, name, record }) => {
    if (kind === "agent") {
      return opencodeAgent(paths, name, record, files);
    }
    return kind === "rule"
      ? opencodeRule(paths, name, record, opencodeInstructions)
      : opencodeMcp(paths, name, record, servers, setupMcp);
  });
};
