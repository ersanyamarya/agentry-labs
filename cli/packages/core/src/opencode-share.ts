// Share Claude user MCP servers with OpenCode, and take them back. Sharing is global (OpenCode's user config <oc>), so it
// applies to all projects. Design: cli/docs/opencode-support.md ("MCP: the real translation").
//
// A share is one entry under mcp.servers.<name> (V2) or mcp.<name> (V1) of <oc>/opencode.json(c), translated by
// opencode-mcp.ts (only {env:VAR} values). It goes through the fix engine (fix.ts): masked preview, confirm or --yes, a
// backup set, verify, and `agentry fix --undo`. Unshare removes the entry only while it still hashes to what agentry
// recorded, then prunes the containers a share created, so the file comes back.
//
// Ownership store <config dir>/agentry/opencode-shares.json: the same version 1 shape as copilot-shares.json, so the
// store holds only what agentry wrote and never a secret.
//
// Exit codes: 0 done, previewed, declined or already so; 1 refused or failed; 2 usage.

import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { claudeUserServers, entryHash } from "./copilot-mcp.js";
import {
  claudeShareItems,
  parseShareStore,
  readSetupOwned,
  type ShareStore,
  shareKey,
} from "./copilot-share.js";
import { createFix } from "./fix.js";
import { createOpenCodeReader } from "./inventory/opencode.js";
import {
  addToArray,
  deleteObjectPath,
  parseJsonc,
  removeFromArray,
} from "./jsonc-edit.js";
import { messages } from "./messages.js";
import { translateOpenCodeAgent } from "./opencode-agents.js";
import {
  addOpenCodeEntry,
  createdContainers,
  detectShape,
  entryPath,
  findEntry,
  type OpenCodeMcpEntry,
  type OpenCodeShape,
  openCodeMcpNotes,
  opencodeConfigFile,
  readOpenCodeConfig,
  removeOpenCodeEntry,
  translateOpenCodeMcp,
} from "./opencode-mcp.js";
import type { Paths } from "./paths.js";
import type {
  DoctorLike,
  Finding,
  Fix,
  FixOptions,
  FixRegistry,
} from "./types.js";

export const RULE = "opencode-share";
const { opencode: words, core } = messages();
const kindWord = words.kinds.mcp;
const isFile = (file: string): boolean => {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
};

// Add the entry to `instructions` (a missing or empty file starts a new config).
const addRuleEntry = (text: string | undefined, entry: string): string =>
  text?.trim()
    ? addToArray(text, "instructions", [entry]).text
    : `${JSON.stringify({ instructions: [entry] }, null, 2)}\n`;

// Remove the entry; drop `instructions` too when the share created it and it is now empty.
const removeRuleEntry = (
  text: string,
  entry: string,
  created: string[][]
): string => {
  const out = removeFromArray(text, "instructions", [entry]).text;
  const left = (parseJsonc(out) as { instructions?: unknown }).instructions;
  return created.some((path) => path.join(".") === "instructions") &&
    Array.isArray(left) &&
    left.length === 0
    ? deleteObjectPath(out, ["instructions"])
    : out;
};
const sha256 = (data: string | Buffer): string =>
  createHash("sha256").update(data).digest("hex");
// sha256 of a regular file's bytes; undefined when there is no such file.
const fileHash = (file: string): string | undefined => {
  try {
    return lstatSync(file).isFile() ? sha256(readFileSync(file)) : undefined;
  } catch {
    return undefined;
  }
};
const exists = (file: string): boolean => {
  try {
    lstatSync(file);
    return true;
  } catch {
    return false;
  }
};
const tildeOf =
  (paths: Pick<Paths, "home">) =>
  (path: string): string =>
    paths.home && path.startsWith(`${paths.home}/`)
      ? `~${path.slice(paths.home.length)}`
      : path;

export interface OpenCodeMcpState {
  name: string;
  /** shared (agentry's entry, unchanged), notShared, or other (something agentry did not write is there). */
  state: "shared" | "notShared" | "other";
  why?: string;
}

/** The store of what agentry shared with OpenCode; a missing or unreadable store reads as empty. */
export const readOpenCodeStore = (
  paths: Pick<Paths, "opencodeShares">
): ShareStore => {
  try {
    return parseShareStore(readFileSync(paths.opencodeShares, "utf8"));
  } catch {
    return parseShareStore(undefined);
  }
};

/** Per Claude user MCP server: its OpenCode entry is shared, missing, or something agentry did not write. */
export const opencodeMcpStates = (paths: Paths): OpenCodeMcpState[] => {
  const file = opencodeConfigFile(paths);
  const read = readOpenCodeConfig(file);
  const store = readOpenCodeStore(paths);
  return Object.keys(claudeUserServers(paths))
    .sort()
    .map((name): OpenCodeMcpState => {
      if (read.error !== undefined) {
        return { name, state: "other", why: words.whyNot.unreadable };
      }
      const found = findEntry(read.json, name);
      if (found === undefined) {
        return { name, state: "notShared" };
      }
      const record = store.items[shareKey("mcp", name)];
      return record?.path === file &&
        record.sha256 !== undefined &&
        entryHash(found.entry) === record.sha256
        ? { name, state: "shared" }
        : { name, state: "other", why: words.whyNot.other };
    });
};

type Change =
  | {
      created: string[][];
      entry: OpenCodeMcpEntry;
      file: string;
      kind: "mcp";
      name: string;
      op: "add";
      shape: OpenCodeShape;
    }
  | {
      created: string[][];
      file: string;
      kind: "mcp";
      name: string;
      op: "remove";
      shape: OpenCodeShape;
      sha256: string;
    }
  // A rule: one literal `instructions` entry. `created` lists ["instructions"] when the share made the key.
  | {
      created: string[][];
      entry: string;
      file: string;
      kind: "rule";
      name: string;
      op: "add" | "remove";
    }
  // An agent: a generated file <oc>/agents/<name>.md. `write` makes it, `delete` removes it while it hashes to `sha256`.
  | {
      file: string;
      kind: "agent";
      name: string;
      op: "write";
      text: string;
    }
  | {
      file: string;
      kind: "agent";
      name: string;
      op: "delete";
      sha256: string;
    };

export type OpenCodeShareKind = "mcp" | "rule" | "agent";

/** The literal `instructions` entry a rule share adds: the real rule file, `~/...` when it is under home. */
export const ruleEntry = (
  paths: Pick<Paths, "configDir" | "home">,
  name: string
): string => tildeOf(paths)(join(paths.configDir, "rules", `${name}.md`));

const GLOB_CHARS = /[*?[{]/;
// A glob as OpenCode reads it: ** crosses folders, * and ? stay in one, {a,b} alternates.
const globRegex = (glob: string): RegExp => {
  let source = "";
  let braces = 0;
  for (let i = 0; i < glob.length; i += 1) {
    const c = glob.charAt(i);
    if (c === "*" && glob[i + 1] === "*") {
      source += ".*";
      i += 1;
      if (glob[i + 1] === "/") {
        i += 1;
      }
    } else if (c === "*") {
      source += "[^/]*";
    } else if (c === "?") {
      source += "[^/]";
    } else if (c === "{") {
      braces += 1;
      source += "(?:";
    } else if (c === "}" && braces > 0) {
      braces -= 1;
      source += ")";
    } else if (c === "," && braces > 0) {
      source += "|";
    } else {
      source += c.replace(/[.+^$()|[\]\\{}]/g, "\\$&");
    }
  }
  return new RegExp(`^${source}$`);
};

// The path OpenCode would load for an instructions entry: `~/` expands to home.
const expandInstruction = (
  paths: Pick<Paths, "home">,
  entry: string
): string =>
  paths.home && entry.startsWith("~/")
    ? resolve(paths.home, entry.slice(2))
    : entry;
// Whether an instructions entry (literal or glob) loads the rule file.
const instructionLoads = (
  paths: Pick<Paths, "home">,
  entry: string,
  ruleFile: string
): boolean => {
  const expanded = expandInstruction(paths, entry);
  return GLOB_CHARS.test(expanded)
    ? globRegex(expanded).test(ruleFile)
    : resolve(expanded) === ruleFile;
};

export interface OpenCodeItemState {
  name: string;
  state: "shared" | "notShared" | "other";
  why?: string;
}

/** Per Claude user rule: shared (store record and `instructions` agree), loaded or listed by something else, or not shared. */
export const opencodeRuleStates = (paths: Paths): OpenCodeItemState[] => {
  const file = opencodeConfigFile(paths);
  const read = readOpenCodeConfig(file);
  const store = readOpenCodeStore(paths);
  const setupEntries = readSetupOwned(paths).opencodeInstructions;
  const instructions = read.json?.instructions ?? [];
  const strings =
    read.error === undefined && Array.isArray(instructions)
      ? instructions.filter((item): item is string => typeof item === "string")
      : undefined;
  return claudeShareItems(paths)
    .filter((item) => item.kind === "rule")
    .map(({ name }): OpenCodeItemState => {
      if (strings === undefined) {
        return { name, state: "other", why: words.whyNot.unreadable };
      }
      const entry = ruleEntry(paths, name);
      if (setupEntries.has(entry) && strings.includes(entry)) {
        return { name, state: "other", why: words.whyNot.setupRule };
      }
      if (strings.includes(entry)) {
        const record = store.items[shareKey("rule", name)];
        return record?.path === file && record.target === entry
          ? { name, state: "shared" }
          : { name, state: "other", why: words.whyNot.other };
      }
      const ruleFile = expandInstruction(paths, entry);
      return strings.some((item) => instructionLoads(paths, item, ruleFile))
        ? { name, state: "other", why: words.whyNot.loaded }
        : { name, state: "notShared" };
    });
};

/** Per Claude user agent: shared (the file at <oc>/agents hashes to the record), a file or repo agent agentry did not write, or not shared. */
export const opencodeAgentStates = (
  paths: Paths,
  cwd?: string
): OpenCodeItemState[] => {
  const store = readOpenCodeStore(paths);
  const repoAgents = new Set(
    createOpenCodeReader(paths)
      .read({ cwd: resolve(cwd ?? process.cwd()) })
      .agents.filter((agent) => agent.scope === "repo")
      .map((agent) => agent.name)
  );
  return claudeShareItems(paths)
    .filter((item) => item.kind === "agent")
    .map(({ name }): OpenCodeItemState => {
      const file = join(paths.opencodeDir, "agents", `${name}.md`);
      if (exists(file)) {
        const record = store.items[shareKey("agent", name)];
        return record?.path === file &&
          record.sha256 !== undefined &&
          fileHash(file) === record.sha256
          ? { name, state: "shared" }
          : { name, state: "other", why: words.whyNot.other };
      }
      return repoAgents.has(name)
        ? { name, state: "other", why: words.whyNot.repoAgent }
        : { name, state: "notShared" };
    });
};

export interface OpenCodeShareArgs {
  dryRun?: boolean;
  /** What to share: an MCP server (default), a rule or an agent. */
  kind?: OpenCodeShareKind;
  name: string;
  /** The folder the run is for (the fix engine's cwd); default process.cwd(). */
  path?: string;
  /** unshare only: take away what is there even when agentry did not write it (backed up). */
  replace?: boolean;
  yes?: boolean;
}

const NAME = /^[^/\\\0]+$/;
const validName = (name: string): boolean =>
  NAME.test(name) && !name.startsWith(".");

export const createOpenCodeShare = (
  paths: Paths,
  { out = console.log, err = console.error, ...fixOptions }: FixOptions = {}
) => {
  const now = fixOptions.now ?? (() => new Date());
  const tilde = tildeOf(paths);
  const configFile = (): string => opencodeConfigFile(paths);
  const store = (): ShareStore => readOpenCodeStore(paths);

  // True once the change is on disk and in the store (the doctor stand-in reports the finding until then).
  const reached = (change: Change): boolean => {
    const record = store().items[shareKey(change.kind, change.name)];
    if (change.kind === "agent") {
      const disk = fileHash(change.file);
      return change.op === "delete"
        ? disk === undefined && record === undefined
        : disk === sha256(change.text) &&
            record?.path === change.file &&
            record.sha256 === disk;
    }
    const read = readOpenCodeConfig(change.file);
    if (change.kind === "rule") {
      const listed =
        read.error === undefined &&
        Array.isArray(read.json?.instructions) &&
        read.json.instructions.includes(change.entry);
      return change.op === "remove"
        ? !listed && record === undefined
        : listed &&
            record?.path === change.file &&
            record.target === change.entry;
    }
    const found =
      read.error === undefined ? findEntry(read.json, change.name) : undefined;
    if (change.op === "remove") {
      return found === undefined && record === undefined;
    }
    return (
      found !== undefined &&
      entryHash(found.entry) === entryHash(change.entry) &&
      record?.path === change.file &&
      record.sha256 === entryHash(change.entry)
    );
  };

  /** Previews (dryRun, or no terminal without yes) or applies one change through the fix engine. */
  const run = async (
    change: Change,
    { path, yes = false, dryRun = false }: Omit<OpenCodeShareArgs, "name">
  ): Promise<number> => {
    const cwd = resolve(path ?? process.cwd());
    const adding = change.op === "add" || change.op === "write";
    const shown = tilde(change.file);
    const key = shareKey(change.kind, change.name);
    const word = words.kinds[change.kind];
    const finding: Finding = {
      id: RULE,
      severity: "info",
      message: `${key} should be ${adding ? "shared" : "not shared"} at ${change.file}`,
      file: change.file,
    };
    const describe = (): string =>
      adding
        ? words.describeShare(word, change.name, shown)
        : words.describeUnshare(word, change.name, shown);
    const applyConfig = (text: string | undefined): string => {
      if (change.kind === "agent") {
        return text ?? "";
      }
      if (change.kind === "rule") {
        return change.op === "add"
          ? addRuleEntry(text, change.entry)
          : removeRuleEntry(text ?? "", change.entry, change.created);
      }
      return change.op === "add"
        ? addOpenCodeEntry(text, change.name, change.shape, change.entry)
        : removeOpenCodeEntry(
            text ?? "",
            change.name,
            change.sha256,
            change.created
          );
    };
    // A generated agent file is written when absent and deleted while it still hashes to the record (a path fix).
    const agentFix = (c: Extract<Change, { kind: "agent" }>): Fix =>
      c.op === "delete"
        ? {
            ruleId: RULE,
            file: c.file,
            describe,
            change: { remove: c.sha256 },
          }
        : {
            ruleId: RULE,
            file: c.file,
            createParents: true,
            describe,
            apply: (text) => (text === "" ? c.text : text),
          };
    const configFix: Fix =
      change.kind === "agent"
        ? agentFix(change)
        : {
            ruleId: RULE,
            file: change.file,
            createParents: true,
            describe,
            apply: applyConfig,
          };
    const storeFix: Fix = {
      ruleId: RULE,
      file: paths.opencodeShares,
      createParents: true,
      describe: () => words.describeRecord(tilde(paths.opencodeShares)),
      apply: (text) => {
        const parsed = parseShareStore(text);
        if (change.op === "write") {
          parsed.items[key] = {
            path: change.file,
            sha256: sha256(change.text),
            sharedAt: now().toISOString(),
          };
        } else if (change.op === "add") {
          parsed.items[key] = {
            path: change.file,
            ...(change.kind === "rule"
              ? { target: change.entry }
              : { sha256: entryHash(change.entry) }),
            sharedAt: now().toISOString(),
            ...(change.created.length > 0 && { created: change.created }),
          };
        } else {
          delete parsed.items[key];
        }
        return `${JSON.stringify(parsed, null, 2)}\n`;
      },
    };
    const doctor = (): DoctorLike => ({
      collect: () => ({
        project: { cwd, root: paths.projectRoot(cwd) },
        findings: reached(change) ? [] : [finding],
        errors: [],
      }),
    });
    const fixes: FixRegistry = { [RULE]: () => [configFix, storeFix] };
    const code = await createFix(paths, {
      out,
      err,
      ...fixOptions,
      doctor,
      fixes,
    }).run({ path: cwd, yes, dryRun });
    if (code === 0 && !dryRun && reached(change)) {
      out(
        adding
          ? words.sharedDone(word, change.name)
          : words.unsharedDone(word, change.name)
      );
      out(words.restartNote);
    }
    return code;
  };

  // Why a share may not run, or the change to make. Nothing is written here.
  const shareMcp = async ({
    name,
    ...args
  }: OpenCodeShareArgs): Promise<number> => {
    if (!validName(name)) {
      err(words.badName(name));
      return 2;
    }
    if (!existsSync(paths.opencodeDir)) {
      err(words.cli.noOpenCode(tilde(paths.opencodeDir)));
      return 1;
    }
    const servers = claudeUserServers(paths);
    if (!Object.hasOwn(servers, name)) {
      const cwd = resolve(args.path ?? process.cwd());
      const repo = createOpenCodeReader(paths)
        .read({ cwd })
        .mcp.some((server) => server.scope === "repo" && server.name === name);
      err(
        core.refused(
          repo
            ? words.mcp.repoServer(name)
            : words.mcp.noUserServer(name, tilde(paths.claudeJson))
        )
      );
      return 1;
    }
    const made = translateOpenCodeMcp(name, servers[name]);
    if ("error" in made) {
      err(core.refused(made.error));
      return 1;
    }
    const file = configFile();
    const read = readOpenCodeConfig(file);
    if (read.error !== undefined) {
      err(core.refused(words.mcp[read.error](tilde(file))));
      return 1;
    }
    if (readSetupOwned(paths).opencodeMcp.has(name)) {
      err(core.refused(words.mcp.setupOwned(name)));
      return 1;
    }
    const found = findEntry(read.json, name);
    const record = store().items[shareKey("mcp", name)];
    if (found !== undefined) {
      const ours =
        record?.path === file &&
        record.sha256 !== undefined &&
        entryHash(found.entry) === record.sha256;
      if (ours) {
        out(words.alreadyShared(kindWord, name));
        return 0;
      }
      err(
        core.refused(
          record?.path === file
            ? words.mcp.sharedDiffers(name)
            : words.mcp.taken(name, tilde(file))
        )
      );
      return 1;
    }
    for (const line of openCodeMcpNotes(made)) {
      out(line);
    }
    const shape = detectShape(read.json);
    return run(
      {
        kind: "mcp",
        op: "add",
        name,
        file,
        shape,
        created: createdContainers(read.json, entryPath(shape, name)),
        entry: made.entry,
      },
      args
    );
  };

  /** Take back what agentry shared: only what the store records and what still matches it. */
  const unshareMcp = async ({
    name,
    ...args
  }: OpenCodeShareArgs): Promise<number> => {
    if (!validName(name)) {
      err(words.badName(name));
      return 2;
    }
    if (!existsSync(paths.opencodeDir)) {
      err(words.cli.noOpenCode(tilde(paths.opencodeDir)));
      return 1;
    }
    const file = configFile();
    const read = readOpenCodeConfig(file);
    if (read.error !== undefined) {
      err(core.refused(words.mcp[read.error](tilde(file))));
      return 1;
    }
    const found = findEntry(read.json, name);
    if (found === undefined) {
      out(words.alreadyNotShared(kindWord, name));
      return 0;
    }
    if (readSetupOwned(paths).opencodeMcp.has(name)) {
      err(core.refused(words.mcp.setupOwned(name)));
      return 1;
    }
    const record = store().items[shareKey("mcp", name)];
    if (
      !args.replace &&
      (record?.path !== file || record.sha256 === undefined)
    ) {
      err(core.refused(words.mcp.taken(name, tilde(file))));
      return 1;
    }
    if (!args.replace && entryHash(found.entry) !== record?.sha256) {
      err(core.refused(words.mcp.changed(name, tilde(file))));
      return 1;
    }
    return run(
      {
        kind: "mcp",
        op: "remove",
        name,
        file,
        shape: found.shape,
        sha256: entryHash(found.entry),
        created: record?.created ?? [],
      },
      args
    );
  };

  const expandEntry = (entry: string): string =>
    expandInstruction(paths, entry);
  const loads = (entry: string, ruleFile: string): boolean =>
    instructionLoads(paths, entry, ruleFile);

  // Rule checks shared by share and unshare: the config, and its instructions as a string list.
  const readInstructions = ():
    | { error: string }
    | { file: string; list: unknown[] | undefined } => {
    const file = configFile();
    const read = readOpenCodeConfig(file);
    if (read.error !== undefined) {
      return { error: words.mcp[read.error](tilde(file)) };
    }
    const value = read.json?.instructions;
    if (value !== undefined && !Array.isArray(value)) {
      return { error: words.rule.badInstructions(tilde(file)) };
    }
    return { file, list: value as unknown[] | undefined };
  };

  const shareRule = async ({
    name,
    ...args
  }: OpenCodeShareArgs): Promise<number> => {
    if (!validName(name)) {
      err(words.badName(name));
      return 2;
    }
    if (!existsSync(paths.opencodeDir)) {
      err(words.cli.noOpenCode(tilde(paths.opencodeDir)));
      return 1;
    }
    const rulesDir = join(paths.configDir, "rules");
    const source = join(rulesDir, `${name}.md`);
    if (!isFile(source)) {
      err(core.refused(words.rule.noUserRule(name, tilde(rulesDir))));
      return 1;
    }
    const current = readInstructions();
    if ("error" in current) {
      err(core.refused(current.error));
      return 1;
    }
    const { file, list } = current;
    const entry = ruleEntry(paths, name);
    if (readSetupOwned(paths).opencodeInstructions.has(entry)) {
      err(core.refused(words.rule.setupOwned(name)));
      return 1;
    }
    const record = store().items[shareKey("rule", name)];
    const strings = (list ?? []).filter(
      (item): item is string => typeof item === "string"
    );
    if (strings.includes(entry)) {
      if (record?.path === file && record.target === entry) {
        out(words.alreadyShared(words.kinds.rule, name));
        return 0;
      }
      err(core.refused(words.rule.taken(name, tilde(file))));
      return 1;
    }
    const ruleFile = expandEntry(entry);
    const other = strings.find((item) => loads(item, ruleFile));
    if (other !== undefined) {
      err(core.refused(words.rule.loaded(name, other, tilde(file))));
      return 1;
    }
    return run(
      {
        kind: "rule",
        op: "add",
        name,
        file,
        entry,
        created: list === undefined ? [["instructions"]] : [],
      },
      args
    );
  };

  const unshareRule = async ({
    name,
    ...args
  }: OpenCodeShareArgs): Promise<number> => {
    if (!validName(name)) {
      err(words.badName(name));
      return 2;
    }
    if (!existsSync(paths.opencodeDir)) {
      err(words.cli.noOpenCode(tilde(paths.opencodeDir)));
      return 1;
    }
    const current = readInstructions();
    if ("error" in current) {
      err(core.refused(current.error));
      return 1;
    }
    const { file, list } = current;
    const entry = ruleEntry(paths, name);
    if (!list?.includes(entry)) {
      out(words.alreadyNotShared(words.kinds.rule, name));
      return 0;
    }
    if (readSetupOwned(paths).opencodeInstructions.has(entry)) {
      err(core.refused(words.rule.setupOwned(name)));
      return 1;
    }
    const record = store().items[shareKey("rule", name)];
    if (!args.replace && (record?.path !== file || record.target !== entry)) {
      err(core.refused(words.rule.taken(name, tilde(file))));
      return 1;
    }
    return run(
      {
        kind: "rule",
        op: "remove",
        name,
        file,
        entry,
        created: record?.created ?? [],
      },
      args
    );
  };

  const agentFile = (name: string): string =>
    join(paths.opencodeDir, "agents", `${name}.md`);

  const shareAgent = async ({
    name,
    ...args
  }: OpenCodeShareArgs): Promise<number> => {
    if (!validName(name)) {
      err(words.badName(name));
      return 2;
    }
    if (!existsSync(paths.opencodeDir)) {
      err(words.cli.noOpenCode(tilde(paths.opencodeDir)));
      return 1;
    }
    const agentsDir = join(paths.configDir, "agents");
    const source = join(agentsDir, `${name}.md`);
    if (!isFile(source)) {
      err(core.refused(words.agent.noUserAgent(name, tilde(agentsDir))));
      return 1;
    }
    const cwd = resolve(args.path ?? process.cwd());
    const repoAgent = createOpenCodeReader(paths)
      .read({ cwd })
      .agents.some((agent) => agent.scope === "repo" && agent.name === name);
    if (repoAgent) {
      err(core.refused(words.agent.repoAgent(name)));
      return 1;
    }
    const file = agentFile(name);
    if (readSetupOwned(paths).files.has(resolve(file))) {
      err(core.refused(words.agent.setupOwned(name)));
      return 1;
    }
    const record = store().items[shareKey("agent", name)];
    if (exists(file)) {
      const disk = fileHash(file);
      if (
        record?.path === file &&
        record.sha256 !== undefined &&
        disk === record.sha256
      ) {
        out(words.alreadyShared(words.kinds.agent, name));
        return 0;
      }
      err(
        core.refused(
          record?.path === file
            ? words.agent.changed(name, tilde(file))
            : words.agent.taken(tilde(file))
        )
      );
      return 1;
    }
    const made = translateOpenCodeAgent(name, readFileSync(source, "utf8"));
    if ("error" in made) {
      err(core.refused(made.error));
      return 1;
    }
    for (const warning of made.warnings) {
      out(warning);
    }
    return run(
      { kind: "agent", op: "write", name, file, text: made.text },
      args
    );
  };

  const unshareAgent = async ({
    name,
    ...args
  }: OpenCodeShareArgs): Promise<number> => {
    if (!validName(name)) {
      err(words.badName(name));
      return 2;
    }
    if (!existsSync(paths.opencodeDir)) {
      err(words.cli.noOpenCode(tilde(paths.opencodeDir)));
      return 1;
    }
    const file = agentFile(name);
    if (!exists(file)) {
      out(words.alreadyNotShared(words.kinds.agent, name));
      return 0;
    }
    if (readSetupOwned(paths).files.has(resolve(file))) {
      err(core.refused(words.agent.setupOwned(name)));
      return 1;
    }
    const record = store().items[shareKey("agent", name)];
    if (
      !args.replace &&
      (record?.path !== file || record.sha256 === undefined)
    ) {
      err(core.refused(words.agent.taken(tilde(file))));
      return 1;
    }
    const hash = fileHash(file);
    if (hash === undefined || !(args.replace || hash === record?.sha256)) {
      err(core.refused(words.agent.changed(name, tilde(file))));
      return 1;
    }
    return run({ kind: "agent", op: "delete", name, file, sha256: hash }, args);
  };

  const share = ({ kind = "mcp", ...args }: OpenCodeShareArgs) =>
    kind === "agent"
      ? shareAgent(args)
      : kind === "rule"
        ? shareRule(args)
        : shareMcp(args);
  const unshare = ({ kind = "mcp", ...args }: OpenCodeShareArgs) =>
    kind === "agent"
      ? unshareAgent(args)
      : kind === "rule"
        ? unshareRule(args)
        : unshareMcp(args);

  return { share, unshare };
};
