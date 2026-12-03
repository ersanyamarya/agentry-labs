// Share Claude user MCP servers with OpenCode, and take them back. Sharing is global (OpenCode's user config <oc>), so it
// applies to all projects. Design: cli/docs/opencode-support.md ("MCP: the real translation", Phase 2).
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

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { claudeUserServers, entryHash } from "./copilot-mcp.js";
import {
  parseShareStore,
  readSetupOwned,
  type ShareStore,
  shareKey,
} from "./copilot-share.js";
import { createFix } from "./fix.js";
import { createOpenCodeReader } from "./inventory/opencode.js";
import { messages } from "./messages.js";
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
      name: string;
      op: "add";
      shape: OpenCodeShape;
    }
  | {
      created: string[][];
      file: string;
      name: string;
      op: "remove";
      shape: OpenCodeShape;
      sha256: string;
    };

export interface OpenCodeShareArgs {
  dryRun?: boolean;
  name: string;
  /** The folder the run is for (the fix engine's cwd); default process.cwd(). */
  path?: string;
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
    const record = store().items[shareKey("mcp", change.name)];
    const read = readOpenCodeConfig(change.file);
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
    const adding = change.op === "add";
    const shown = tilde(change.file);
    const finding: Finding = {
      id: RULE,
      severity: "info",
      message: `${shareKey("mcp", change.name)} should be ${adding ? "shared" : "not shared"} at ${change.file}`,
      file: change.file,
    };
    const describe = (): string =>
      adding
        ? words.describeShare(kindWord, change.name, shown)
        : words.describeUnshare(kindWord, change.name, shown);
    const configFix: Fix = {
      ruleId: RULE,
      file: change.file,
      createParents: true,
      describe,
      apply: (text) =>
        adding
          ? addOpenCodeEntry(text, change.name, change.shape, change.entry)
          : removeOpenCodeEntry(
              text ?? "",
              change.name,
              change.sha256,
              change.created
            ),
    };
    const storeFix: Fix = {
      ruleId: RULE,
      file: paths.opencodeShares,
      createParents: true,
      describe: () => words.describeRecord(tilde(paths.opencodeShares)),
      apply: (text) => {
        const parsed = parseShareStore(text);
        const key = shareKey("mcp", change.name);
        if (adding) {
          parsed.items[key] = {
            path: change.file,
            sha256: entryHash(change.entry),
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
          ? words.sharedDone(kindWord, change.name)
          : words.unsharedDone(kindWord, change.name)
      );
      out(words.restartNote);
    }
    return code;
  };

  // Why a share may not run, or the change to make. Nothing is written here.
  const share = async ({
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
  const unshare = async ({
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
    if (record?.path !== file || record.sha256 === undefined) {
      err(core.refused(words.mcp.taken(name, tilde(file))));
      return 1;
    }
    if (entryHash(found.entry) !== record.sha256) {
      err(core.refused(words.mcp.changed(name, tilde(file))));
      return 1;
    }
    return run(
      {
        op: "remove",
        name,
        file,
        shape: found.shape,
        sha256: record.sha256,
        created: record.created ?? [],
      },
      args
    );
  };

  return { share, unshare };
};
