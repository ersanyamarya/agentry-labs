// Claude's user MCP servers for the coding agents that are turned on, one entry each in the file the agent reads (`mcp` in
// harnesses.ts; facts and sources: cli/docs/harness-config-sources.md). Copilot and OpenCode have their own.
//
// No value of a header or variable is ever written: an entry only names variables, in the way that agent reads them, and a
// server that cannot be written like that is refused. The checks are the ones of opencode-mcp.ts, whose {env:NAME} entry is
// turned into the agent's own form here.
//
// Every write goes through the fix engine. Store <config dir>/agentry/harness-mcp.json, keyed "<file>#<server>":
// { path, sha256 (of the entry), created? (["file"] and objects agentry made), target? (TOML: the text before the table;
// JSON: what a blank file held), sharedAt }.

import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { claudeUserServers, entryHash } from "./copilot-mcp.js";
import {
  parseShareStore,
  type ShareRecord,
  type ShareStore,
} from "./copilot-share.js";
import { createFix } from "./fix.js";
import { type HarnessChoices, readChoices } from "./harness-choices.js";
import {
  canTurn,
  expandHarnessPath,
  harnessFolders,
} from "./harness-skills.js";
import { HARNESSES, type Harness, type HarnessMcp } from "./harnesses.js";
import { isObject } from "./inventory/common.js";
import { deleteObjectPath, parseJsonc, setObjectPath } from "./jsonc-edit.js";
import { messages } from "./messages.js";
import {
  createdContainers,
  type OpenCodeMcpVar,
  type Refusals,
  translateOpenCodeMcp,
} from "./opencode-mcp.js";
import type { Paths } from "./paths.js";
import { claudeServers, type DriftItem, decide } from "./share-drift.js";
import {
  addTomlServer,
  parseToml,
  removeTomlServer,
  tomlServers,
} from "./toml-edit.js";
import type { DoctorLike, Finding, Fix, FixOptions } from "./types.js";

const RULE = "harness-mcp";
const { core, harnessMcp: text } = messages();
const JSON_ROOT = "mcpServers";

export interface McpTarget {
  file: string;
  id: string;
  mcp: HarnessMcp;
  name: string;
}

export const mcpTarget = (
  paths: Paths,
  harness: Harness
): McpTarget | undefined =>
  harness.mcp && canTurn(harness)
    ? {
        file: expandHarnessPath(paths, harness, harness.mcp.file),
        id: harness.id,
        mcp: harness.mcp,
        name: harness.name,
      }
    : undefined;

export const mcpTargets = (
  paths: Paths,
  { on }: Pick<HarnessChoices, "on"> = readChoices(paths)
): McpTarget[] =>
  HARNESSES.filter(
    (harness) =>
      on.includes(harness.id) && harnessFolders(paths, harness).some(existsSync)
  ).flatMap((harness) => mcpTarget(paths, harness) ?? []);

// ---- an entry in the agent's own form ----

interface Refused {
  error: string;
}
type Entry = Record<string, unknown>;
export interface HarnessMcpTranslation {
  dropped: string[];
  entry: Entry;
  vars: OpenCodeMcpVar[];
}

const REF = /\{env:([A-Za-z_][A-Za-z0-9_]*)\}/g;
const ONE_REF = /^\{env:([A-Za-z_][A-Za-z0-9_]*)\}$/;
const hasRef = (value: string): boolean => value.search(REF) !== -1;
const some = (map: Entry): Entry | undefined =>
  Object.keys(map).length > 0 ? map : undefined;
const defined = (entry: Entry): Entry =>
  Object.fromEntries(
    Object.entries(entry).filter(([, value]) => value !== undefined)
  );

// Codex expands nothing inside a value; it has fields that name a variable instead.
const codexEntry = (
  name: string,
  made: { args: string[]; command?: string; env: Entry; url?: string },
  headers: Record<string, string>
): Entry | Refused => {
  if (made.args.some(hasRef)) {
    return { error: text.codex.argument(name) };
  }
  const forwarded: string[] = [];
  const env: Entry = {};
  for (const [key, value] of Object.entries(made.env)) {
    if (value === "") {
      env[key] = "";
    } else if (ONE_REF.exec(String(value))?.[1] === key) {
      forwarded.push(key);
    } else {
      return { error: text.codex.renamed(name, key) };
    }
  }
  const plain: Entry = {};
  const named: Entry = {};
  let bearer: string | undefined;
  for (const [header, value] of Object.entries(headers)) {
    const token = /^Bearer\s+(.+)$/i.exec(value)?.[1];
    const variable = ONE_REF.exec(value)?.[1];
    const secret = token && ONE_REF.exec(token)?.[1];
    if (value === "") {
      plain[header] = "";
    } else if (variable) {
      named[header] = variable;
    } else if (secret && header.toLowerCase() === "authorization") {
      bearer = secret;
    } else {
      return { error: text.codex.header(name, header) };
    }
  }
  return {
    command: made.command,
    args: made.args.length > 0 ? made.args : undefined,
    env: some(env),
    env_vars: forwarded.length > 0 ? forwarded : undefined,
    url: made.url,
    bearer_token_env_var: bearer,
    env_http_headers: some(named),
    http_headers: some(plain),
  };
};

// The reasons of opencode-mcp.ts, said about this agent.
const refusalsFor = (agent: string): Refusals =>
  Object.fromEntries(
    Object.entries(text.refusals).map(([key, say]) => [
      key,
      (...args: string[]) =>
        (say as (...all: string[]) => string)(agent, ...args),
    ])
  ) as unknown as Refusals;

/** The entry for the Claude server `name`, holding no values, or `{ error }`: why it cannot be shared with this agent. */
export const translateHarnessMcp = (
  { mcp, name: agent }: Pick<McpTarget, "mcp" | "name">,
  name: string,
  raw: unknown
): HarnessMcpTranslation | Refused => {
  if (!/^[\w:@/.-]+$/.test(name)) {
    return { error: text.badName(name, agent) };
  }
  if (isObject(raw) && raw.type === "sse" && !mcp.sse) {
    return { error: text.noSse(name, agent) };
  }
  const base = translateOpenCodeMcp(name, raw, refusalsFor(agent));
  if ("error" in base) {
    return base;
  }
  const { dropped, entry: from, vars } = base;
  if (mcp.variables === "none" && vars.length > 0) {
    const names = [...new Set(vars.map((item) => item.name))].join(", ");
    return { error: text.noVariables(name, agent, names) };
  }
  const [command, ...args] = from.type === "local" ? from.command : [];
  const env = (from.type === "local" && from.environment) || {};
  const headers = (from.type === "remote" && from.headers) || {};
  const url = from.type === "remote" ? from.url : undefined;
  const refs = (value: string) => value.replace(REF, "${env:$1}");
  const refsIn = (map: Record<string, string>) =>
    some(
      Object.fromEntries(
        Object.entries(map).map(([key, value]) => [key, refs(value)])
      )
    );
  const entry =
    mcp.variables === "fields"
      ? codexEntry(name, { command, args, env, url }, headers)
      : {
          ...(command !== undefined && mcp.typed && { type: "stdio" }),
          command,
          args: args.length > 0 ? args.map(refs) : undefined,
          env: refsIn(env),
          [mcp.url]: url,
          headers: refsIn(headers),
        };
  return "error" in entry
    ? (entry as Refused)
    : { dropped, entry: defined(entry), vars };
};

/** What the user must do for it to work: the variables to set, and what was not copied. Names only. */
export const harnessMcpNotes = (
  agent: string,
  made: HarnessMcpTranslation[]
): string[] => {
  const names = [
    ...new Set(made.flatMap(({ vars }) => vars.map(({ name }) => name))),
  ];
  const dropped = [...new Set(made.flatMap((item) => item.dropped))];
  return [
    ...(names.length > 0 ? [text.setVariables(agent, names.join(", "))] : []),
    ...(dropped.length > 0 ? [text.dropped(agent, dropped.join(", "))] : []),
  ];
};

// ---- the file ----

type Read =
  | { error: "notRegular" | "unreadable" }
  | { error?: undefined; servers: Record<string, unknown>; text?: string };

const readTarget = ({ file, mcp }: Pick<McpTarget, "file" | "mcp">): Read => {
  try {
    if (!lstatSync(file).isFile()) {
      return { error: "notRegular" };
    }
  } catch {
    return { servers: {} };
  }
  try {
    const content = readFileSync(file, "utf8");
    if (content.trim() === "") {
      return { text: content, servers: {} };
    }
    if (mcp.format === "toml") {
      return { text: content, servers: tomlServers(parseToml(content)) };
    }
    const json = parseJsonc(content);
    if (
      !isObject(json) ||
      (json[JSON_ROOT] !== undefined && !isObject(json[JSON_ROOT]))
    ) {
      return { error: "unreadable" };
    }
    return { text: content, servers: json[JSON_ROOT] ?? {} };
  } catch {
    return { error: "unreadable" };
  }
};

const entryIn = (read: Read, name: string): unknown =>
  read.error === undefined && Object.hasOwn(read.servers, name)
    ? read.servers[name]
    : undefined;

const readStore = (paths: Pick<Paths, "harnessMcp">): ShareStore => {
  try {
    return parseShareStore(readFileSync(paths.harnessMcp, "utf8"));
  } catch {
    return parseShareStore(undefined);
  }
};
const keyOf = (file: string, name: string): string => `${file}#${name}`;
const recordsFor = (
  store: ShareStore,
  file: string
): { name: string; record: ShareRecord }[] =>
  Object.entries(store.items)
    .filter(([key, { path }]) => path === file && key.startsWith(`${file}#`))
    .map(([key, record]) => ({ name: key.slice(file.length + 1), record }));

export const harnessMcpDrift = (
  paths: Paths,
  target: McpTarget
): DriftItem[] => {
  const claude = claudeServers(paths);
  const read = readTarget(target);
  return recordsFor(readStore(paths), target.file).map(({ name, record }) => {
    const there = entryIn(read, name);
    return decide(
      { target: target.id, kind: "mcp", name },
      claude !== undefined && !Object.hasOwn(claude, name),
      read.error === undefined
        ? there === undefined
          ? { copy: "missing" }
          : { copy: entryHash(there) === record.sha256 ? "same" : "differs" }
        : {
            copy: "differs",
            why: text[read.error](tildeOf(paths, target.file)),
          },
      () => {
        if (claude === undefined) {
          return { outdated: false };
        }
        const made = translateHarnessMcp(target, name, claude[name]);
        return "error" in made
          ? { outdated: true, why: made.error }
          : { outdated: entryHash(made.entry) !== record.sha256 };
      }
    );
  });
};

const tildeOf = (paths: Pick<Paths, "home">, file: string): string =>
  file.replace(`${paths.home}/`, "~/");

/** Whether a server of this name is in the agent's file, whoever put it there. */
export const hasHarnessMcp = (target: McpTarget, name: string): boolean =>
  entryIn(readTarget(target), name) !== undefined;

/** Whether what is there says the same as Claude's, whoever put it there. */
export const sameHarnessMcp = (
  paths: Paths,
  target: McpTarget,
  name: string
): boolean => {
  const there = entryIn(readTarget(target), name);
  const made = translateHarnessMcp(
    target,
    name,
    claudeUserServers(paths)[name]
  );
  return (
    there !== undefined &&
    "entry" in made &&
    entryHash(there) === entryHash(made.entry)
  );
};

export interface McpState {
  kind: "mcp";
  name: string;
  state: "shared" | "notShared" | "other";
  /** A server of this name is in the agent's file. */
  there: boolean;
  why?: string;
}

export const harnessMcpStates = (
  paths: Paths,
  target: McpTarget
): McpState[] => {
  const read = readTarget(target);
  const store = readStore(paths);
  return Object.keys(claudeUserServers(paths))
    .sort()
    .map((name) => {
      const base = { kind: "mcp" as const, name };
      if (read.error !== undefined) {
        const why = text[read.error](tildeOf(paths, target.file));
        return { ...base, state: "other", there: false, why };
      }
      const there = entryIn(read, name);
      if (there === undefined) {
        return { ...base, state: "notShared", there: false };
      }
      return entryHash(there) === store.items[keyOf(target.file, name)]?.sha256
        ? { ...base, state: "shared", there: true }
        : { ...base, state: "other", there: true, why: text.other };
    });
};

export const harnessMcpRefusal = (
  paths: Paths,
  target: McpTarget,
  name: string
): string | undefined => {
  const made = translateHarnessMcp(
    target,
    name,
    claudeUserServers(paths)[name]
  );
  return "error" in made ? made.error : undefined;
};

// ---- changing it ----

interface McpArgs {
  dryRun?: boolean;
  name: string;
  path?: string;
  /** unshare only: also an entry agentry did not write (the file is backed up). */
  replace?: boolean;
  yes?: boolean;
}

interface Edit {
  /** What the store holds after it. */
  record: (store: ShareStore) => void;
  /** The new text; undefined deletes the file. */
  text: string | undefined;
}

export const createHarnessMcp = (
  paths: Paths,
  target: McpTarget,
  { out = console.log, err = console.error, ...fixOptions }: FixOptions = {}
) => {
  const { file, mcp, name: agent } = target;
  const now = fixOptions.now ?? (() => new Date());
  const shown = tildeOf(paths, file);
  const refuse = (why: string): number => {
    err(core.refused(why));
    return 1;
  };

  const added = (
    name: string,
    entry: Entry,
    read: Read & { error?: undefined }
  ): Edit => {
    const before = read.text ?? "";
    const toml =
      mcp.format === "toml" ? addTomlServer(before, name, entry) : undefined;
    const created = [
      ...(read.text === undefined ? [["file"]] : []),
      ...(toml
        ? []
        : createdContainers(before.trim() ? parseJsonc(before) : {}, [
            JSON_ROOT,
            name,
          ])),
    ];
    return {
      text: toml?.text ?? setObjectPath(before, [JSON_ROOT, name], entry),
      record: (store) => {
        store.items[keyOf(file, name)] = {
          path: file,
          sha256: entryHash(entry),
          sharedAt: now().toISOString(),
          ...(created.length > 0 && { created }),
          ...(toml
            ? { target: toml.gap }
            : before.trim() === "" &&
              read.text !== undefined && { target: before }),
        };
      },
    };
  };

  const removed = (name: string, before: string): Edit => {
    const mine = recordsFor(readStore(paths), file);
    const record = mine.find((item) => item.name === name)?.record;
    const others = mine.filter((item) => item.name !== name);
    const made = record?.created ?? [];
    let after: string | undefined;
    let heir = others[0]?.name;
    let place: string | undefined;
    if (mcp.format === "toml") {
      const gaps = Object.fromEntries(
        mine.map((item) => [item.name, item.record.target ?? ""])
      );
      const cut = removeTomlServer(before, name, gaps);
      after = cut.text;
      if (cut.moved) {
        heir = cut.moved;
        place = record?.target;
      }
    } else {
      after = deleteObjectPath(
        before,
        [JSON_ROOT, name],
        made.filter(([first]) => first !== "file")
      );
      if (record?.target !== undefined) {
        if (others.length > 0) {
          place = record.target;
        } else if (isEmptyJson(after)) {
          after = record.target;
        }
      }
    }
    const nothingLeft =
      mcp.format === "toml" ? after === "" : isEmptyJson(after);
    if (nothingLeft && made.some(([first]) => first === "file")) {
      after = undefined;
    }
    return {
      text: after,
      record: (store) => {
        delete store.items[keyOf(file, name)];
        // What this one made is still in use by the others, so the last of them takes it away.
        const next = heir && store.items[keyOf(file, heir)];
        if (next) {
          if (made.length > 0) {
            next.created = [...(next.created ?? []), ...made];
          }
          if (place !== undefined) {
            next.target = place;
          }
        }
      },
    };
  };

  const run = async (
    name: string,
    want: Entry | undefined,
    read: Read & { error?: undefined },
    { path, yes = false, dryRun = false }: McpArgs
  ): Promise<number> => {
    const cwd = resolve(path ?? process.cwd());
    const adding = want !== undefined;
    let edit: Edit;
    try {
      edit = adding ? added(name, want, read) : removed(name, read.text ?? "");
    } catch {
      return refuse(text.cannotEdit(name, shown));
    }
    const describe = () => text.describe(adding, name, agent, shown);
    const finding: Finding = {
      id: RULE,
      severity: "info",
      message: describe(),
      file,
    };
    const done = () => {
      const there = entryIn(readTarget(target), name);
      const saved = readStore(paths).items[keyOf(file, name)];
      return adding
        ? there !== undefined &&
            entryHash(there) === entryHash(want) &&
            saved?.sha256 === entryHash(want)
        : there === undefined && saved === undefined;
    };
    const doctor = (): DoctorLike => ({
      collect: () => ({
        project: { cwd, root: paths.projectRoot(cwd) },
        findings: done() ? [] : [finding],
        errors: [],
      }),
    });
    const fixes: Fix[] = [
      edit.text === undefined
        ? {
            ruleId: RULE,
            file,
            describe,
            change: {
              remove: createHash("sha256")
                .update(read.text ?? "")
                .digest("hex"),
            },
          }
        : {
            ruleId: RULE,
            file,
            createParents: true,
            describe,
            // Planned from the text read above; the fix engine refuses when the file changes before the write.
            apply: (current) =>
              (current ?? "") === (read.text ?? "") ? edit.text : current,
          },
      {
        ruleId: RULE,
        file: paths.harnessMcp,
        createParents: true,
        describe: () =>
          messages().copilot.describeRecord(tildeOf(paths, paths.harnessMcp)),
        apply: (current) => {
          const store = parseShareStore(current);
          edit.record(store);
          return `${JSON.stringify(store, null, 2)}\n`;
        },
      },
    ];
    return await createFix(paths, {
      out,
      err,
      ...fixOptions,
      doctor,
      fixes: { [RULE]: () => fixes },
    }).run({ path: cwd, yes, dryRun });
  };

  const share = async (args: McpArgs): Promise<number> => {
    const { name } = args;
    const servers = claudeUserServers(paths);
    if (!Object.hasOwn(servers, name)) {
      return refuse(
        messages().copilot.mcp.noUserServer(
          name,
          tildeOf(paths, paths.claudeJson)
        )
      );
    }
    const made = translateHarnessMcp(target, name, servers[name]);
    if ("error" in made) {
      return refuse(made.error);
    }
    const read = readTarget(target);
    if (read.error !== undefined) {
      return refuse(text[read.error](shown));
    }
    const there = entryIn(read, name);
    if (there !== undefined) {
      if (
        entryHash(there) === readStore(paths).items[keyOf(file, name)]?.sha256
      ) {
        out(text.already(name, agent));
        return 0;
      }
      return refuse(text.other);
    }
    for (const line of harnessMcpNotes(agent, [made])) {
      out(line);
    }
    return await run(name, made.entry, read, args);
  };

  /** Takes an entry out only while it is still what agentry wrote. */
  const unshare = async (args: McpArgs): Promise<number> => {
    const { name } = args;
    const read = readTarget(target);
    if (read.error !== undefined) {
      return refuse(text[read.error](shown));
    }
    const there = entryIn(read, name);
    if (there === undefined) {
      out(text.alreadyNot(name, agent));
      return 0;
    }
    if (
      !args.replace &&
      entryHash(there) !== readStore(paths).items[keyOf(file, name)]?.sha256
    ) {
      return refuse(text.changed(name, basename(file)));
    }
    return await run(name, undefined, read, args);
  };

  return { share, unshare };
};

const isEmptyJson = (content: string): boolean => {
  try {
    const json = parseJsonc(content);
    return isObject(json) && Object.keys(json).length === 0;
  } catch {
    return false;
  }
};
