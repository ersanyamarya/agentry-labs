// Add or remove one [mcp_servers.<name>] table in a hand-written TOML file (Codex's config.toml) as text, so comments,
// order and spacing stay. Every edit is checked by parsing: when anything but that one server would change, it throws.

import { parse, stringify, type TomlTable } from "smol-toml";
import { isObject } from "./inventory/common.js";
import { maskArgs, maskCommand, maskUrl } from "./mask.js";

const ROOT = "mcp_servers";

export const parseToml = (text: string): TomlTable =>
  parse(text, { integersAsBigInt: "asNeeded" });

export const tomlServers = (doc: TomlTable): Record<string, unknown> =>
  isObject(doc[ROOT]) ? doc[ROOT] : {};

// A TOML basic string has the escapes of a JSON one.
const value = (item: unknown): string =>
  Array.isArray(item)
    ? `[${item.map(value).join(", ")}]`
    : isObject(item)
      ? `{ ${Object.entries(item)
          .map(([key, part]) => `${JSON.stringify(key)} = ${value(part)}`)
          .join(", ")} }`
      : JSON.stringify(item);

const table = (name: string, entry: object): string =>
  [
    `[${ROOT}.${/^[\w-]+$/.test(name) ? name : JSON.stringify(name)}]`,
    ...Object.entries(entry).map(([key, item]) => `${key} = ${value(item)}`),
    "",
  ].join("\n");

// The file without one server, for comparing; an empty mcp_servers is the same as none.
const rest = (text: string, name: string): string => {
  const doc = parseToml(text);
  const servers = tomlServers(doc);
  delete servers[name];
  if (Object.keys(servers).length === 0) {
    delete doc[ROOT];
  }
  return stringify(doc);
};

const sameRest = (before: string, after: string, name: string): boolean => {
  try {
    return rest(before, name) === rest(after, name);
  } catch {
    return false;
  }
};

/** The text with the server at the end, and the blank line(s) put before it. */
export const addTomlServer = (
  text: string,
  name: string,
  entry: object
): { gap: string; text: string } => {
  const gap = text === "" ? "" : text.endsWith("\n") ? "\n" : "\n\n";
  const after = text + gap + table(name, entry);
  if (!sameRest(text, after, name)) {
    throw new Error(`the server ${name} cannot be added to this file safely`);
  }
  return { gap, text: after };
};

// The server a line opens a table for: the name in [mcp_servers.<name>], however it is quoted.
const opens = (line: string): string | undefined => {
  if (!/^\s*\[[^[]/.test(line)) {
    return undefined;
  }
  try {
    const [name, inner] = Object.entries(tomlServers(parseToml(line)))[0] ?? [];
    return isObject(inner) && Object.keys(inner).length === 0
      ? name
      : undefined;
  } catch {
    return undefined;
  }
};

/**
 * The text without the server. `gaps` holds what agentry put before each server it added. When one of those comes right
 * after, it takes over this one's place and gap (`moved`), so that removing all of them, in any order, gives the old bytes.
 */
export const removeTomlServer = (
  text: string,
  name: string,
  gaps: Record<string, string> = {}
): { moved?: string; text: string } => {
  const lines = text.split(/(?<=\n)/);
  for (const [from, line] of lines.entries()) {
    if (opens(line) !== name) {
      continue;
    }
    const head = lines.slice(0, from).join("");
    // The table ends at the first line where cutting there leaves everything else as it was.
    for (let to = from + 1; to <= lines.length; to += 1) {
      const tail = lines.slice(to).join("");
      const next = head + tail;
      if (!sameRest(text, next, name) || hasServer(next, name)) {
        continue;
      }
      const gap = gaps[name];
      const follower = opens(
        lines.slice(to).find((item) => item.trim() !== "") ?? ""
      );
      const followerGap = follower === undefined ? undefined : gaps[follower];
      if (
        gap !== undefined &&
        followerGap !== undefined &&
        tail.startsWith(followerGap)
      ) {
        return { text: head + tail.slice(followerGap.length), moved: follower };
      }
      // The user's own last line keeps its line end.
      const cut =
        gap &&
        (head.endsWith("\n\n") || head === gap) &&
        sameRest(text, head.slice(0, -gap.length) + tail, name);
      return { text: cut ? head.slice(0, -gap.length) + tail : next };
    }
  }
  throw new Error(`the server ${name} cannot be taken out of this file safely`);
};

const hasServer = (text: string, name: string): boolean =>
  Object.hasOwn(tomlServers(parseToml(text)), name);

const NAMES_ONLY = new Set(["bearer_token_env_var", "env_vars"]);

/** One line for a preview: only a header, or a value that is known to hold no secret, is shown. */
export const maskTomlLine = (line: string): string => {
  const text = line.trim();
  if (text === "" || /^\[[^=]*\]$/.test(text)) {
    return line;
  }
  const key = /^[\w.-]+/.exec(text)?.[0];
  try {
    const item = parseToml(text)[key ?? ""];
    const plain =
      (key === "command" && maskCommand(item) === item) ||
      (key === "url" && maskUrl(item) === item) ||
      (key === "args" &&
        JSON.stringify(maskArgs(item)) === JSON.stringify(item)) ||
      NAMES_ONLY.has(key ?? "") ||
      key === "env_http_headers";
    if (plain && !text.includes("#")) {
      return line;
    }
  } catch {
    // Part of a value over several lines.
  }
  return key && text.includes("=") ? `${key} = <masked>` : "<masked>";
};
