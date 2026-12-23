// Translate a Claude user MCP server into an OpenCode entry, and edit OpenCode's JSONC config without losing comments.
// Facts: cli/docs/opencode-support.md ("MCP: the real translation"). Nothing here returns a value that may be a secret.
//
// V2 holds servers under mcp.servers; V1 held them directly under mcp. Detect the shape already in the file and keep it.
//   local   { type: "local", command: [command, ...args], environment? }        (Claude: stdio or no type)
//   remote  { type: "remote", url, headers?, oauth: false }                     (Claude: http, streamable-http, sse)
// OpenCode expands only {env:VAR} in JSON strings, so every value becomes a reference. A secret in command or url is
// refused: it would be written as is. Unknown keys of an entry that is already there stay (cwd, pool, timeout, ...).

import { existsSync, lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { entryHash } from "./copilot-mcp.js";
import { isObject, looksLikeMcpServer } from "./inventory/common.js";
import { deleteObjectPath, parseJsonc, setObjectPath } from "./jsonc-edit.js";
import {
  AUTH_SCHEME,
  looksSecret,
  maskArgs,
  maskCommand,
  maskUrl,
} from "./mask.js";
import { messages } from "./messages.js";
import type { Paths } from "./paths.js";

const words = messages().opencode.mcp;
/** The refusals, in the words of the agent the entry is for. */
export type Refusals = Pick<
  typeof words,
  keyof ReturnType<typeof messages>["harnessMcp"]["refusals"]
>;

export type OpenCodeShape = "v1" | "v2";

export interface OpenCodeLocalEntry {
  command: string[];
  environment?: Record<string, string>;
  type: "local";
}

export interface OpenCodeRemoteEntry {
  headers?: Record<string, string>;
  oauth: false;
  type: "remote";
  url: string;
}

export type OpenCodeMcpEntry = OpenCodeLocalEntry | OpenCodeRemoteEntry;

/** A variable OpenCode needs in its own environment, and what it stands for (a field name, never a value). */
export interface OpenCodeMcpVar {
  name: string;
  what: string;
}

export interface OpenCodeMcpTranslation {
  /** Keys of the Claude entry that were not copied. */
  dropped: string[];
  entry: OpenCodeMcpEntry;
  vars: OpenCodeMcpVar[];
}

const VAR_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const PLAIN_REF = /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g;
const ONLY_REFS = /^(\$\{[A-Za-z_][A-Za-z0-9_]*\})+$/;
const LOCAL_KEYS = new Set(["type", "command", "args", "env"]);
const REMOTE_KEYS = new Set(["type", "url", "headers"]);

/** The global config OpenCode reads and agentry writes: opencode.json, else opencode.jsonc, else a new opencode.json. */
export const opencodeConfigFile = (
  paths: Pick<Paths, "opencodeDir">
): string => {
  const candidates = [
    join(paths.opencodeDir, "opencode.json"),
    join(paths.opencodeDir, "opencode.jsonc"),
  ];
  return candidates.find(existsSync) ?? (candidates[0] as string);
};

/** The shape already in the config: mcp.servers (V2), servers directly under mcp (V1), else the V2 default. */
export const detectShape = (json: unknown): OpenCodeShape => {
  if (!(isObject(json) && isObject(json.mcp))) {
    return "v2";
  }
  if (isObject(json.mcp.servers)) {
    return "v2";
  }
  return Object.values(json.mcp).some(looksLikeMcpServer) ? "v1" : "v2";
};

/** The path of a server entry: ["mcp","servers",name] for V2, ["mcp",name] for V1. */
export const entryPath = (shape: OpenCodeShape, name: string): string[] =>
  shape === "v2" ? ["mcp", "servers", name] : ["mcp", name];

/**
 * The containers a share would create: every prefix of `path` that is not an object yet (so when `mcp` exists but
 * `mcp.servers` does not, only the deeper one is listed). The store records them; unshare prunes exactly these.
 */
export const createdContainers = (
  json: unknown,
  path: string[]
): string[][] => {
  const made: string[][] = [];
  let missing = false;
  for (let length = 1; length < path.length; length += 1) {
    const prefix = path.slice(0, length);
    if (missing || !isObject(valueAt(json, prefix))) {
      missing = true;
      made.push(prefix);
    }
  }
  return made;
};

// The value at a path (undefined when a step is missing).
const valueAt = (value: unknown, path: string[]): unknown => {
  let current: unknown = value;
  for (const key of path) {
    if (!isObject(current)) {
      return undefined;
    }
    current = current[key];
  }
  return current;
};

/** The server `name` in a parsed config, checking the current shape and then the other one. */
export const findEntry = (
  json: unknown,
  name: string
): { entry: unknown; shape: OpenCodeShape } | undefined => {
  const shape = detectShape(json);
  const here = valueAt(json, entryPath(shape, name));
  if (here !== undefined) {
    return { entry: here, shape };
  }
  const other: OpenCodeShape = shape === "v2" ? "v1" : "v2";
  const there = valueAt(json, entryPath(other, name));
  return there === undefined ? undefined : { entry: there, shape: other };
};

/** The parsed config, or an error code: a link/odd file, or text that is not JSONC with an object at the root. */
export const readOpenCodeConfig = (
  file: string
): {
  json?: Record<string, unknown>;
  text?: string;
  error?: "notRegular" | "notJson";
} => {
  try {
    if (!lstatSync(file).isFile()) {
      return { error: "notRegular" };
    }
  } catch {
    return { text: "", json: {} };
  }
  try {
    const text = readFileSync(file, "utf8");
    if (text.trim() === "") {
      return { text, json: {} };
    }
    const json = parseJsonc(text);
    return isObject(json) ? { text, json } : { error: "notJson" };
  } catch {
    return { error: "notJson" };
  }
};

// A ${...} that is not a plain ${NAME}: ${NAME:-default}, ${NAME-x}, ...
const oddRef = (text: string): boolean =>
  text.replace(PLAIN_REF, "").includes("${");

const refsIn = (text: string): string[] =>
  [...text.matchAll(PLAIN_REF)].map((match) => match[1] as string);

// ${VAR} → {env:VAR}; the form OpenCode expands. Literal text stays, so callers check it for secrets first.
const toEnvRefs = (text: string): string =>
  text.replace(PLAIN_REF, (_match, name: string) => `{env:${name}}`);

// Upper snake from parts ("my-api", "X-Api-Key" → MY_API_X_API_KEY), always a valid variable name.
const varName = (...parts: string[]): string => {
  const name = parts
    .join("_")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toUpperCase();
  return /^[A-Z_]/.test(name) ? name : `MCP_${name}`;
};

// A generated variable name not used yet in this entry (NAME, NAME_2, ...).
const unique = (base: string, used: Set<string>): string => {
  let name = base;
  for (let n = 2; used.has(name); n += 1) {
    name = `${base}_${n}`;
  }
  used.add(name);
  return name;
};

interface Refused {
  error: string;
}

const translateLocal = (
  name: string,
  raw: Record<string, unknown>,
  refusals: Refusals
): { entry: OpenCodeLocalEntry; vars: OpenCodeMcpVar[] } | Refused => {
  const vars: OpenCodeMcpVar[] = [];
  const { command, args, env } = raw;
  if (typeof command !== "string" || command === "") {
    return { error: refusals.noCommand(name) };
  }
  if (command.includes("${")) {
    return {
      error: oddRef(command)
        ? refusals.withDefault(name, "command")
        : refusals.refNotExpanded(name, "command"),
    };
  }
  if (maskCommand(command) !== command || looksSecret(command)) {
    return { error: refusals.secretInCommand(name) };
  }
  const parts: string[] = [command];
  if (args !== undefined) {
    if (
      !(Array.isArray(args) && args.every((arg) => typeof arg === "string"))
    ) {
      return { error: refusals.badField(name, "args") };
    }
    const masked = maskArgs(args);
    const used = new Set<string>();
    for (const [index, arg] of (args as string[]).entries()) {
      if (oddRef(arg)) {
        return {
          error: refusals.withDefault(name, `argument ${index + 1}`),
        };
      }
      if (masked[index] !== arg || looksSecret(arg)) {
        const variable = unique(varName(name, "ARG", String(index + 1)), used);
        parts.push(`{env:${variable}}`);
        vars.push({
          name: variable,
          what: words.whatArg(index + 1, masked[index] ?? ""),
        });
        continue;
      }
      parts.push(toEnvRefs(arg));
      for (const ref of refsIn(arg)) {
        vars.push({ name: ref, what: words.whatArg(index + 1, arg) });
      }
    }
  }
  const entry: OpenCodeLocalEntry = { type: "local", command: parts };
  if (env !== undefined) {
    if (!isObject(env)) {
      return { error: refusals.badField(name, "env") };
    }
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(env)) {
      if (typeof value !== "string") {
        return { error: refusals.badField(name, `env ${key}`) };
      }
      if (oddRef(value)) {
        return { error: refusals.withDefault(name, `env ${key}`) };
      }
      if (value === "" || ONLY_REFS.test(value)) {
        out[key] = toEnvRefs(value);
        for (const ref of refsIn(value)) {
          vars.push({ name: ref, what: words.whatEnv(key) });
        }
        continue;
      }
      // A literal value: OpenCode reads it from its own environment under the same name.
      if (!VAR_NAME.test(key)) {
        return { error: refusals.badKey(name, key) };
      }
      out[key] = `{env:${key}}`;
      vars.push({ name: key, what: words.whatEnv(key) });
    }
    entry.environment = out;
  }
  return { entry, vars };
};

const translateRemote = (
  name: string,
  raw: Record<string, unknown>,
  refusals: Refusals
): { entry: OpenCodeRemoteEntry; vars: OpenCodeMcpVar[] } | Refused => {
  const vars: OpenCodeMcpVar[] = [];
  const { url, headers } = raw;
  if (typeof url !== "string" || url === "") {
    return { error: refusals.noUrl(name) };
  }
  if (url.includes("${")) {
    return {
      error: oddRef(url)
        ? refusals.withDefault(name, "url")
        : refusals.refNotExpanded(name, "url"),
    };
  }
  if (maskUrl(url) !== url || looksSecret(url)) {
    return { error: refusals.secretInUrl(name) };
  }
  let out: Record<string, string> | undefined;
  if (headers !== undefined) {
    if (!isObject(headers)) {
      return { error: refusals.badField(name, "headers") };
    }
    out = {};
    const used = new Set<string>();
    for (const [header, value] of Object.entries(headers)) {
      if (typeof value !== "string") {
        return { error: refusals.badField(name, `header ${header}`) };
      }
      if (oddRef(value)) {
        return { error: refusals.withDefault(name, `header ${header}`) };
      }
      const scheme = value.match(AUTH_SCHEME)?.[0] ?? "";
      const rest = value.slice(scheme.length);
      if ((rest === "" && scheme === "") || ONLY_REFS.test(rest)) {
        out[header] = `${scheme}${toEnvRefs(rest)}`;
        for (const ref of refsIn(rest)) {
          vars.push({ name: ref, what: words.whatHeader(header) });
        }
        continue;
      }
      const variable = unique(varName(name, header), used);
      out[header] = `${scheme}{env:${variable}}`;
      vars.push({ name: variable, what: words.whatHeader(header) });
    }
  }
  return {
    entry: {
      type: "remote",
      url,
      // A header carries the credential, so OpenCode must not start an OAuth flow.
      oauth: false,
      ...(out && { headers: out }),
    },
    vars,
  };
};

/**
 * The OpenCode entry for the Claude server `name` (its raw entry), with every value a {env:VAR} reference OpenCode
 * expands, or `{ error }` (a reason that names fields, never values).
 */
export const translateOpenCodeMcp = (
  name: string,
  raw: unknown,
  refusals: Refusals = words
): OpenCodeMcpTranslation | Refused => {
  if (!isObject(raw)) {
    return { error: refusals.notObject(name) };
  }
  const claudeType = raw.type ?? "stdio";
  const local = claudeType === "stdio";
  const remote =
    claudeType === "http" ||
    claudeType === "streamable-http" ||
    claudeType === "sse";
  if (!(local || remote)) {
    return {
      error: refusals.badType(
        name,
        typeof claudeType === "string" ? claudeType : "?"
      ),
    };
  }
  const made = local
    ? translateLocal(name, raw, refusals)
    : translateRemote(name, raw, refusals);
  if ("error" in made) {
    return made;
  }
  const allowed = local ? LOCAL_KEYS : REMOTE_KEYS;
  const seen = new Set<string>();
  const vars = made.vars.filter((item) => {
    const key = `${item.name}\0${item.what}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
  return {
    entry: made.entry,
    vars,
    dropped: Object.keys(raw).filter((key) => !allowed.has(key)),
  };
};

/** What the preview says about a translation: dropped keys and the variables to set (names only). */
export const openCodeMcpNotes = ({
  dropped,
  vars,
}: OpenCodeMcpTranslation): string[] => [
  ...(dropped.length > 0 ? [words.dropped(dropped.join(", "))] : []),
  ...(vars.length > 0
    ? [
        words.exportTitle,
        ...vars.map((item) => words.exportVar(item.name, item.what)),
        words.serviceNote,
      ]
    : [words.noVars]),
];

/** The config text with `entry` at the server's path; an existing entry keeps its unknown keys. */
export const addOpenCodeEntry = (
  text: string | undefined,
  name: string,
  shape: OpenCodeShape,
  entry: OpenCodeMcpEntry
): string => {
  if (!text?.trim()) {
    return setObjectPath(undefined, entryPath(shape, name), entry);
  }
  const json = parseJsonc(text);
  const found = findEntry(json, name);
  const merged =
    found && isObject(found.entry) ? { ...found.entry, ...entry } : entry;
  return setObjectPath(text, entryPath(shape, name), merged);
};

/**
 * The config text without the server entry; throws when it is absent or no longer hashes to `sha256` (someone else
 * changed it since agentry shared it). Only the containers the share created are pruned, so a round-trip restores the
 * bytes and a container the user already had stays.
 */
export const removeOpenCodeEntry = (
  text: string,
  name: string,
  sha256: string,
  created: string[][] = []
): string => {
  const found = findEntry(parseJsonc(text), name);
  if (found === undefined || entryHash(found.entry) !== sha256) {
    throw new Error("the entry changed since agentry shared it");
  }
  return deleteObjectPath(text, entryPath(found.shape, name), created);
};
