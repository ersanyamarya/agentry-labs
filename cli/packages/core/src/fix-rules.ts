// Fixes for doctor findings, keyed by rule id; `agentry fix` (src/lib/fix.ts) plans, previews, backs up and applies them.
// An entry is `(finding, ctx) => fix | fix[] | undefined`; the fix shape and `ctx` are documented at the top of src/lib/fix.ts.
// A fix that cannot be made safe returns `{ ruleId, unfixable: "why" }` (or nothing), and the finding stays advice only.
// Rules without an entry here (missing-hook-file, plugin-not-installed, unset-placeholder, dup-skill-name,
// trail-hooks-missing, copilot-mcp-secret, copilot-untrusted-hooks, trail-old-index, copilot-cannot-see)
// have no safe automatic edit.
//
// JSON files are edited as text through src/lib/json-edit.ts, so untouched bytes stay identical. Findings carry little
// structure, so fixes read what they need from the finding's message (the doctor's own wording, src/lib/doctor-rules.ts).

import {
  accessSync,
  constants,
  existsSync,
  lstatSync,
  readFileSync,
  statSync,
} from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  extraPluginInstalls,
  isOldContext7Entry,
  renamePattern,
} from "./doctor-rules.js";
import { removeHookText } from "./hook-toggle.js";
import { isObject } from "./inventory/common.js";
import { copilotHookEntries } from "./inventory/copilot.js";
import { hookId } from "./inventory/hooks.js";
import { createPluginsReader } from "./inventory/plugins.js";
import type { JsonPath } from "./json-edit.js";
import { createJsonEdit } from "./json-edit.js";
import { maskShell } from "./mask.js";
import { defaultRenames } from "./renames.js";
import type {
  ClaudeJson,
  ClaudeProject,
  Finding,
  Fix,
  FixContext,
  FixMaker,
  FixRegistry,
  TextFix,
  UnfixableFix,
} from "./types.js";
import { packageRoot } from "./version.js";

type OnPath = (command: string, ctx: FixContext) => boolean;

// Which strings of a settings or MCP file a stale-name finding covers; `match` gets the string's path and value.
type StaleScope =
  | {
      label: string;
      kind: "plain";
      match: (path: JsonPath, value: string) => boolean;
      dedupe?: boolean;
      isCommand?: undefined;
      keyHolds?: undefined;
    }
  | {
      label: string;
      kind: "command";
      match: (path: JsonPath, value: string) => boolean;
      isCommand: (path: JsonPath) => boolean;
      keyHolds?: (pattern: RegExp) => boolean;
      dedupe?: undefined;
    };

const isExecutable = (file: string): boolean => {
  try {
    accessSync(file, constants.X_OK);
    return statSync(file).isFile();
  } catch {
    return false;
  }
};

const readJson = (file: string): unknown => {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
};

const getPath = (json: unknown, path: JsonPath): unknown =>
  path.reduce(
    (node: unknown, key) =>
      node !== null && typeof node === "object"
        ? (node as Record<string | number, unknown>)[key]
        : undefined,
    json
  );

// Where an MCP server entry lives in its file: local servers sit under the project's key in ~/.claude.json.
const serverPath = (ctx: FixContext, scope: string, name: string): JsonPath =>
  scope === "local"
    ? ["projects", ctx.paths.repoKey(ctx.cwd), "mcpServers", name]
    : ["mcpServers", name];

const unfixable = (finding: Finding, reason: string): UnfixableFix => ({
  ruleId: finding.id,
  unfixable: reason,
});

// ---- MCP entries ----

const removeServer = (
  finding: Finding,
  ctx: FixContext,
  { scope, name, describe }: { scope: string; name: string; describe: string }
): TextFix => {
  const path = serverPath(ctx, scope, name);
  return {
    ruleId: finding.id,
    file: finding.file,
    describe: () => describe,
    apply: (text: string | undefined) => {
      const doc = createJsonEdit(text as string);
      if (doc.get(path) === undefined) {
        return text;
      }
      doc.deleteKey(path);
      return doc.text;
    },
  };
};

const REMOVABLE_SCOPES = new Set([
  "local",
  "project",
  "user",
  "desktop-config",
]);

// The finding points at the entry that wins (the narrower scope); the broader copy is shared with other repos and stays.
// Removing the winner only changes nothing when both entries are the same, so differing entries are left to the user.
const dupMcpScope: FixMaker = (finding, ctx) => {
  const match =
    /^MCP server "(.*)" is defined in (\S+) scope \((.*)\) and also in (\S+) scope \((.*)\); the /.exec(
      finding.message
    );
  if (!match) {
    return;
  }
  const [, name, winnerScope, winnerSource, shadowedScope, shadowedSource] =
    match;
  if (!REMOVABLE_SCOPES.has(winnerScope)) {
    return unfixable(
      finding,
      "the entry that loads is not in a file this tool edits"
    );
  }
  const winner = getPath(
    readJson(winnerSource),
    serverPath(ctx, winnerScope, name)
  );
  const shadowed = getPath(
    readJson(shadowedSource),
    serverPath(ctx, shadowedScope, name)
  );
  if (winner === undefined || shadowed === undefined) {
    return unfixable(finding, "could not read both entries");
  }
  if (!isDeepStrictEqual(winner, shadowed)) {
    return unfixable(
      finding,
      `the ${winnerScope} and ${shadowedScope} entries differ, so choose which to keep yourself`
    );
  }
  return removeServer(finding, ctx, {
    scope: winnerScope,
    name,
    describe: `Remove "${name}" from the ${winnerScope} scope; the identical ${shadowedScope} entry stays`,
  });
};

const dupMcpPlugin: FixMaker = (finding, ctx) => {
  const match =
    /^MCP server "(.*)" \((\S+)\) duplicates the server of enabled plugin (.+)$/.exec(
      finding.message
    );
  if (!match) {
    return;
  }
  const [, name, scope, plugin] = match;
  if (!REMOVABLE_SCOPES.has(scope)) {
    return unfixable(finding, "the entry is not in a file this tool edits");
  }
  return removeServer(finding, ctx, {
    scope,
    name,
    describe: `Remove "${name}" from the ${scope} scope; plugin ${plugin} provides it`,
  });
};

// The entry the reader found active: the local one in ~/.claude.json wins over the user one.
const missingMcpCommand: FixMaker = (finding, ctx) => {
  const match =
    /^MCP server "(.*)" runs ".*", which is not on PATH or does not exist$/.exec(
      finding.message
    );
  if (!match) {
    return;
  }
  const [, name] = match;
  const json = readJson(finding.file);
  if (json === undefined) {
    return unfixable(
      finding,
      "the file is not valid JSON, so it is left alone"
    );
  }
  const scopes =
    finding.file === ctx.paths.claudeJson
      ? ["local", "user"]
      : finding.file.endsWith(".mcp.json")
        ? ["project"]
        : finding.file.endsWith("claude_desktop_config.json")
          ? ["desktop-config"]
          : [];
  const scope = scopes.find(
    (item) => getPath(json, serverPath(ctx, item, name)) !== undefined
  );
  if (!scope) {
    return unfixable(
      finding,
      "the server comes from a plugin or extension, not a config file this tool edits"
    );
  }
  return removeServer(finding, ctx, {
    scope,
    name,
    describe: `Remove the "${name}" entry (${scope} scope), whose command is missing`,
  });
};

// ---- stale names ----

const PATH_LIKE = /^(~|\.{1,2}\/|\/|\$\{?HOME\}?|\$\{?CLAUDE_PROJECT_DIR\}?)/;

// Whether `changed` (a command string whose old name was just swapped) still points at things that exist: every word
// the swap touched must be a path that exists or, as the command itself, a program found on PATH. Anything else
// (a bare argument, a package name, an unexpanded variable) cannot be checked, so it is not safe. → reason | undefined
const unsafeWord = (
  before: string,
  changed: string,
  {
    commandPosition,
    ctx,
    onPath,
  }: { commandPosition: boolean; ctx: FixContext; onPath: OnPath }
): string | undefined => {
  const words = changed.split(/(\s+)/);
  const old = before.split(/(\s+)/);
  let first = true;
  for (const [index, word] of words.entries()) {
    if (/^\s*$/.test(word)) {
      continue;
    }
    const isCommand = commandPosition && first && !/^[A-Za-z_]\w*=/.test(word);
    first &&= /^[A-Za-z_]\w*=/.test(word);
    if (word === old[index]) {
      continue;
    }
    const bare = word.replace(/^["'`]+|["'`]+$/g, "");
    if (PATH_LIKE.test(bare)) {
      const expanded = bare
        .replace(/^~(?=\/|$)/, ctx.paths.home)
        .replace(/^\$\{?HOME\}?/, ctx.paths.home)
        .replace(/^\$\{?CLAUDE_PROJECT_DIR\}?/, ctx.project.root);
      if (expanded.includes("$")) {
        return "the new path contains a variable that cannot be checked";
      }
      const target = resolve(ctx.project.root, expanded);
      if (!existsSync(target)) {
        return `the new path ${maskShell(target).replace(`${ctx.paths.home}/`, "~/")} does not exist`;
      }
    } else if (!(isCommand && onPath(bare, ctx))) {
      return isCommand
        ? "the new command is not on PATH"
        : "a renamed argument cannot be checked";
    }
  }
  return undefined;
};

const STALE_MESSAGE =
  /^(.*) still uses the old name "([^"]*)" \(now "([^"]*)"\)$/s;

// Which strings of a settings or MCP file a stale-name finding covers, from the doctor's wording. → { label, match(path), kind }
const staleScope = (what: string, json: ClaudeJson): StaleScope | undefined => {
  let found: RegExpExecArray | null;
  // biome-ignore lint/suspicious/noAssignInExpressions: assigns the regex match used by the branch body
  if ((found = /^Permission (allow|deny|ask) entry "(.*)"$/s.exec(what))) {
    const [, list, entry] = found;
    return {
      label: `permission ${list} entry`,
      kind: "plain",
      match: (path, value) =>
        path[0] === "permissions" &&
        path[1] === list &&
        typeof path[2] === "number" &&
        path.length === 3 &&
        maskShell(value) === entry,
    };
  }
  // biome-ignore lint/suspicious/noAssignInExpressions: assigns the regex match used by the branch body
  if ((found = /^MCP server "(.*)"$/s.exec(what))) {
    const [, name] = found;
    return {
      label: `MCP server "${name}"`,
      kind: "command",
      match: (path) => {
        const at = path.indexOf("mcpServers");
        return (
          at !== -1 &&
          path[at + 1] === name &&
          ((path.length === at + 3 && path[at + 2] === "command") ||
            (path.length === at + 4 && path[at + 2] === "args"))
        );
      },
      isCommand: (path) => path.at(-1) === "command",
      keyHolds: (pattern) =>
        serverMaps(json).some((map) => name in map && pattern.test(name)),
    };
  }
  // biome-ignore lint/suspicious/noAssignInExpressions: assigns the regex match used by the branch body
  if ((found = /^(\S+) command$/.exec(what))) {
    const [, event] = found;
    return {
      label: `${event} command`,
      kind: "command",
      isCommand: () => true,
      match: (path) =>
        path.length === 2 && path[0] === event && path[1] === "command",
    };
  }
  // biome-ignore lint/suspicious/noAssignInExpressions: assigns the regex match used by the branch body
  if ((found = /^(\S+) hook matcher$/.exec(what))) {
    const [, event] = found;
    return {
      label: `${event} hook matcher`,
      kind: "plain",
      dedupe: true,
      match: (path) =>
        path[0] === "hooks" && path[1] === event && path.at(-1) === "matcher",
    };
  }
  // biome-ignore lint/suspicious/noAssignInExpressions: assigns the regex match used by the branch body
  if ((found = /^(\S+) hook$/.exec(what))) {
    const [, event] = found;
    return {
      label: `${event} hook command`,
      kind: "command",
      isCommand: () => true,
      match: (path) =>
        path[0] === "hooks" && path[1] === event && path.at(-1) === "command",
    };
  }
  return undefined;
};

const serverMaps = (json: ClaudeJson | undefined): Record<string, unknown>[] =>
  [
    json?.mcpServers,
    ...Object.values(json?.projects ?? {}).map(
      (project) => (project as ClaudeProject | undefined)?.mcpServers
    ),
  ].filter(
    (map): map is Record<string, unknown> =>
      Boolean(map) && typeof map === "object"
  );

const staleName = (
  finding: Finding,
  ctx: FixContext,
  { renames, onPath }: { renames: Record<string, string>; onPath: OnPath }
): Fix | undefined => {
  const found = STALE_MESSAGE.exec(finding.message);
  if (!(found && found[2] in renames)) {
    return undefined;
  }
  const [, what, from, to] = found;
  let json: ClaudeJson;
  try {
    json = JSON.parse(readFileSync(finding.file, "utf8"));
  } catch {
    return unfixable(
      finding,
      "the file is not valid JSON, so it is left alone"
    );
  }
  const scope = staleScope(what, json);
  if (!scope) {
    return undefined;
  }
  const pattern = renamePattern(from);
  const global = new RegExp(pattern.source, "g");
  // Pure over the text: the swapped text plus the first reason a swap was unsafe.
  const swap = (
    text: string
  ): { text: string; count: number; blocked?: string } => {
    const doc = createJsonEdit(text);
    let blocked: string | undefined;
    const count = doc.renameInStrings((value, path) => {
      if (!(scope.match(path, value) && pattern.test(value))) {
        return;
      }
      const swapped = (value as string).replace(global, to);
      // A matcher that already lists the new name would list it twice.
      const next = scope.dedupe
        ? [...new Set(swapped.split("|"))].join("|")
        : swapped;
      if (scope.kind === "command") {
        blocked ??= unsafeWord(value, next, {
          commandPosition: scope.isCommand(path),
          ctx,
          onPath,
        });
      }
      return next;
    });
    if (scope.keyHolds?.(pattern)) {
      blocked ??=
        "the server's name is a key in the file; rename it with claude mcp remove and add";
    }
    return { text: doc.text, count, blocked };
  };
  let planned: ReturnType<typeof swap>;
  try {
    planned = swap(readFileSync(finding.file, "utf8"));
  } catch (error) {
    return unfixable(
      finding,
      `could not edit the file (${(error as { code?: string; name?: string }).code ?? (error as Error).name})`
    );
  }
  if (planned.blocked) {
    return unfixable(
      finding,
      `swapping "${from}" for "${to}" in the ${scope.label} would break it: ${planned.blocked}`
    );
  }
  if (planned.count === 0) {
    return undefined;
  }
  return {
    ruleId: finding.id,
    file: finding.file,
    describe: () => `Replace "${from}" with "${to}" in the ${scope.label}`,
    apply: (text: string | undefined) => {
      const result = swap(text as string);
      return result.blocked ? text : result.text;
    },
  };
};

// ---- links, skills, plugins ----

const brokenSkillLink = (finding: Finding): Fix | undefined => {
  const name =
    /^Skill link "(.*)" points at /.exec(finding.message)?.[1] ?? "skill";
  try {
    if (!lstatSync(finding.file).isSymbolicLink()) {
      return unfixable(finding, "it is not a symlink");
    }
  } catch {
    return undefined;
  }
  return {
    ruleId: finding.id,
    file: finding.file,
    describe: () => `Remove the broken skill link "${name}"`,
    apply: () => ({
      command: ["rm", "--", finding.file],
      cwd: dirname(finding.file),
    }),
  };
};

// The shelf keeps an identical copy, so removing the global one loses nothing; the skill loads again with `agentry shelf on`.
// (`agentry shelf shelve` cannot be used: it refuses to overwrite the existing shelf copy.)
const shelfDuplicate = (finding: Finding): Fix | undefined => {
  const found =
    /^Skill "(.*)" in ~\/\.claude\/skills is identical to the library copy ([^,;]+)/.exec(
      finding.message
    );
  if (!found) {
    return undefined;
  }
  try {
    if (!lstatSync(finding.file).isDirectory()) {
      return unfixable(finding, "it is a link, not a folder");
    }
  } catch {
    return undefined;
  }
  const [, name, copy] = found;
  return {
    ruleId: finding.id,
    file: finding.file,
    describe: () =>
      `Remove skill "${name}" from ~/.claude/skills; your library keeps ${copy} (agentry shelf on ${copy} loads it again)`,
    apply: () => ({
      command: ["rm", "-r", "--", finding.file],
      cwd: dirname(finding.file),
    }),
  };
};

// One `claude plugin uninstall` per extra install, run from the install's project folder.
const dupPluginScope: FixMaker = (finding, ctx) => {
  const id = /^(\S+) is installed at /.exec(finding.message)?.[1];
  const plugin = createPluginsReader(ctx.paths)
    .read({ cwd: ctx.cwd })
    .plugins.find((item) => item.id === id);
  if (!plugin) {
    return unfixable(finding, "could not find the plugin's installs");
  }
  return extraPluginInstalls(plugin).map((install) => {
    const cwd = install.projectPath ?? ctx.cwd;
    return {
      ruleId: finding.id,
      file: finding.file,
      describe: () =>
        `Uninstall ${id} from ${install.scope} scope${install.projectPath ? ` (project ${install.projectPath})` : ""}`,
      apply: () =>
        existsSync(cwd)
          ? {
              command: [
                "claude",
                "plugin",
                "uninstall",
                plugin.id,
                "--scope",
                install.scope,
              ],
              cwd,
            }
          : undefined,
    };
  });
};

// ---- hooks ----

// dup-hook-scope: removes the project or local copy of a hook the user settings also run (by the id in the doctor's message,
// so a hook edited since the doctor ran is left alone), dropping its matcher group and event when they become empty.
// The user-level hook stays: it is the one shared with every other repo.
const dupHookScope: FixMaker = (finding) => {
  const match =
    /^(\S+) hook \(([0-9a-f]{8})\) in (project|local) settings runs .*, which a user-level hook also runs; both run$/.exec(
      finding.message
    );
  if (!match) {
    return;
  }
  const [, event, id, scope] = match;
  return {
    ruleId: finding.id,
    file: finding.file,
    describe: () =>
      `Remove the ${scope} copy of ${event} hook ${id} from ${finding.file}`,
    apply: (text: string | undefined) => removeHookText(text, event, id),
  };
};

// trail-hooks-reverted: points the user hooks that run graft-hooks.cjs back at trail-hooks.cjs, then drops a trail-hooks.cjs
// hook that now appears twice in one event with the same matcher, so nothing runs twice. Text edit: other bytes stay identical.
const trailHooksReverted: FixMaker = (finding) => {
  if (finding.id !== "trail-hooks-reverted") {
    return;
  }
  const duplicate = (
    text: string
  ): { event: string; id: string } | undefined => {
    const hooks = createJsonEdit(text).get(["hooks"]);
    const seen = new Set<string>();
    for (const [event, groups] of Object.entries(
      isObject(hooks) ? hooks : {}
    )) {
      for (const group of Array.isArray(groups) ? groups : []) {
        const matcher = isObject(group) ? group.matcher : undefined;
        const entries =
          isObject(group) && Array.isArray(group.hooks) ? group.hooks : [];
        for (const hook of entries) {
          if (
            !(
              isObject(hook) && String(hook.command).includes("trail-hooks.cjs")
            )
          ) {
            continue;
          }
          const id = hookId(event, matcher, hook);
          const key = JSON.stringify([event, matcher ?? "", hook.command]);
          if (seen.has(key)) {
            return { event, id };
          }
          seen.add(key);
        }
      }
    }
    return undefined;
  };
  return {
    ruleId: finding.id,
    file: finding.file,
    describe: () =>
      `Point the hooks that run graft-hooks.cjs at trail-hooks.cjs in ${finding.file}`,
    apply: (text: string | undefined) => {
      if (text === undefined) {
        return text;
      }
      const doc = createJsonEdit(text);
      doc.renameInStrings((value, path) =>
        path[0] === "hooks" &&
        path.at(-1) === "command" &&
        value.includes("graft-hooks.cjs")
          ? value.replaceAll("graft-hooks.cjs", "trail-hooks.cjs")
          : undefined
      );
      let current = doc.text;
      for (let dup = duplicate(current); dup; dup = duplicate(current)) {
        const next = removeHookText(current, dup.event, dup.id);
        if (next === undefined || next === current) {
          break;
        }
        current = next;
      }
      return current;
    },
  };
};

const staleMcpPermission: FixMaker = (finding) => {
  const match =
    /^Permission (allow|deny|ask) entry "(.+)" is for MCP server "[^"]+", which is not configured$/.exec(
      finding.message
    );
  if (!match) {
    return;
  }
  const [, kind, entry] = match;
  return {
    ruleId: finding.id,
    file: finding.file,
    describe: () =>
      `Remove "${entry}" from permissions.${kind} in ${finding.file}`,
    apply: (text: string | undefined) => {
      const doc = createJsonEdit(text as string);
      const entries = doc.get(["permissions", kind]);
      if (!Array.isArray(entries)) {
        return text;
      }
      // Highest index first, so the earlier ones keep their place.
      for (let index = entries.length - 1; index >= 0; index -= 1) {
        if (entries[index] === entry) {
          doc.deleteElement(["permissions", kind, index]);
        }
      }
      return doc.text;
    },
  };
};

// ---- GitHub Copilot ----

// copilot-coauthor: the finding's file is the one that decides the value (or the user settings file when nothing does), so
// the key is set to false there; a missing file is created as `{}` first (the engine backs up "missing" as such).
const copilotCoauthor: FixMaker = (finding) => {
  if (
    !/^Copilot adds a Co-authored-by trailer to commits: includeCoAuthoredBy is (true|not set)/.test(
      finding.message
    )
  ) {
    return;
  }
  return {
    ruleId: finding.id,
    file: finding.file,
    describe: () => `Set includeCoAuthoredBy to false in ${finding.file}`,
    apply: (text: string | undefined) => {
      if (text === undefined) {
        return text;
      }
      const doc = createJsonEdit(text === "" ? "{}\n" : text);
      if (doc.get(["includeCoAuthoredBy"]) === false) {
        return text;
      }
      doc.set(["includeCoAuthoredBy"], false);
      return doc.text;
    },
  };
};

// repo-agents-md: CLAUDE.md's text moves to a new AGENTS.md byte for byte; CLAUDE.md then imports it, so Claude Code still
// loads the same text. Only when asked for by name (ONLY_WHEN_ASKED in fix.ts): it changes two files a team shares.
const repoAgentsMd: FixMaker = (finding) => {
  const agentsMd = join(dirname(finding.file), "AGENTS.md");
  const text = readFileSync(finding.file, "utf8");
  return [
    {
      ruleId: finding.id,
      file: agentsMd,
      describe: () => `Move the text of CLAUDE.md to ${agentsMd}`,
      apply: (now: string | undefined) => (now ? now : text),
    },
    {
      ruleId: finding.id,
      file: finding.file,
      describe: () => `Leave @AGENTS.md in ${finding.file}`,
      apply: (now: string | undefined) => (now === text ? "@AGENTS.md\n" : now),
    },
  ];
};

// copilot-dup-hook: removes the repo copy (by the id in the message) only from `.github/hooks/*.json`, a file Claude Code
// never reads, then its now-empty group, event and `hooks` key. A file left with nothing else (an empty object, or only
// `version`) is removed with `rm`, backed up first like broken-skill-link. Every other file is advice only: Claude Code also
// runs the hooks in `.claude/settings*.json`, so no fix ever touches them. The user-level hook stays.
const COPILOT_DUP_HOOK =
  /^(\S+) hook \(([0-9a-f]{8})\) runs twice in Copilot: (.+) \(repo\) and .+ \(user\) both run /;

const copilotDupHook: FixMaker = (finding, ctx) => {
  const match = COPILOT_DUP_HOOK.exec(finding.message);
  if (!match || match[3] !== finding.file) {
    return;
  }
  const [, event, id] = match;
  if (
    !finding.file.startsWith(`${join(ctx.project.root, ".github", "hooks")}/`)
  ) {
    return unfixable(
      finding,
      dirname(finding.file) === join(ctx.project.root, ".claude")
        ? "Claude Code also runs the hooks in this file, so agentry leaves it alone: keep the user-level Copilot hook (it runs twice here), or remove it from your Copilot home and rely on this repo copy"
        : "the repo copy is not in .github/hooks; remove it there or from your Copilot home by hand"
    );
  }
  return {
    ruleId: finding.id,
    file: finding.file,
    describe: () =>
      `Remove the repo copy of ${event} hook ${id} from ${finding.file}`,
    apply: (text: string | undefined) => {
      if (!text) {
        return text;
      }
      const doc = createJsonEdit(text);
      const entry = copilotHookEntries(doc.get([]), false).find(
        (one) => one.event === event && one.id === id
      );
      if (!entry) {
        return text;
      }
      // The last hook of a `{ matcher, hooks: [...] }` group takes the group with it.
      let { path } = entry;
      if (
        path.at(-2) === "hooks" &&
        typeof path.at(-3) === "number" &&
        (doc.get(path.slice(0, -1)) as unknown[]).length === 1
      ) {
        path = path.slice(0, -2);
      }
      doc.deleteElement(path);
      // Then the event and the `hooks` key, when the removal left them empty.
      for (
        path = path.slice(0, -1);
        path.length > 0;
        path = path.slice(0, -1)
      ) {
        const value = doc.get(path);
        const size = Array.isArray(value)
          ? value.length
          : Object.keys(isObject(value) ? value : { value }).length;
        if (size > 0) {
          break;
        }
        doc.deleteKey(path);
      }
      const rest = doc.get([]);
      if (
        rest !== null &&
        typeof rest === "object" &&
        Object.keys(rest).every((key) => key === "version")
      ) {
        return {
          command: ["rm", "--", finding.file],
          cwd: dirname(finding.file),
        };
      }
      return doc.text;
    },
  };
};

// The http entry agentry installs: read from the repo checkout's global/copilot/mcp-config.json when the CLI runs from one
// (and only if it is that shape, with the key as a ${VAR} reference), else this constant.
const CONTEXT7_HTTP = {
  type: "http",
  url: "https://mcp.context7.com/mcp",
  headers: { CONTEXT7_API_KEY: "${CONTEXT7_API_KEY}" },
  tools: ["*"],
};
const context7Http = (): unknown => {
  try {
    const shipped = readJson(
      join(packageRoot(), "..", "global", "copilot", "mcp-config.json")
    ) as { mcpServers?: { context7?: Record<string, unknown> } };
    const entry = shipped.mcpServers?.context7;
    const headers = Object.values(
      (entry?.headers ?? {}) as Record<string, unknown>
    );
    return entry?.type === "http" &&
      typeof entry.url === "string" &&
      entry.url.startsWith("https://") &&
      headers.length > 0 &&
      headers.every(
        (value) =>
          typeof value === "string" && /^\$\{[A-Za-z_]\w*\}$/.test(value)
      )
      ? entry
      : CONTEXT7_HTTP;
  } catch {
    return CONTEXT7_HTTP;
  }
};

// copilot-context7-local: replaces only the exact old local entry; an edited one is advice only. No key is read or written.
const copilotContext7Local: FixMaker = (finding) => {
  if (
    !/^Copilot MCP server "context7" runs the local @upstash\/context7-mcp package/.test(
      finding.message
    )
  ) {
    return;
  }
  let entry: unknown;
  try {
    entry = (readJson(finding.file) as { mcpServers?: Record<string, unknown> })
      .mcpServers?.context7;
  } catch {
    return unfixable(finding, "could not read the file");
  }
  if (!isOldContext7Entry(entry)) {
    return unfixable(
      finding,
      "the entry differs from the one agentry installed, so replacing it could drop your settings"
    );
  }
  return {
    ruleId: finding.id,
    file: finding.file,
    describe: () =>
      "Replace the local context7 server with the http entry (the key stays a ${CONTEXT7_API_KEY} reference)",
    apply: (text: string | undefined) => {
      const doc = createJsonEdit(text as string);
      if (!isOldContext7Entry(doc.get(["mcpServers", "context7"]))) {
        return text;
      }
      doc.set(["mcpServers", "context7"], context7Http());
      return doc.text;
    },
  };
};

export const createFixes = ({
  renames,
  env = process.env,
}: {
  renames?: Record<string, string>;
  env?: NodeJS.ProcessEnv;
} = {}): FixRegistry => {
  // A bare command found on PATH (or ~-prefixed path) that is executable.
  const onPath = (command: string): boolean =>
    (env.PATH ?? "")
      .split(delimiter)
      .some((dir) => dir && isExecutable(join(dir, command)));
  return {
    "dup-mcp-scope": dupMcpScope,
    "dup-mcp-plugin": dupMcpPlugin,
    "missing-mcp-command": missingMcpCommand,
    "stale-name": (finding, ctx) =>
      staleName(finding, ctx, {
        renames: renames ?? defaultRenames(),
        onPath,
      }),
    "broken-skill-link": brokenSkillLink,
    "shelf-duplicate": shelfDuplicate,
    "dup-plugin-scope": dupPluginScope,
    "dup-hook-scope": dupHookScope,
    "trail-hooks-reverted": trailHooksReverted,
    "stale-mcp-permission": staleMcpPermission,
    "copilot-broken-skill-link": brokenSkillLink,
    "copilot-coauthor": copilotCoauthor,
    "copilot-context7-local": copilotContext7Local,
    "copilot-dup-hook": copilotDupHook,
    "repo-agents-md": repoAgentsMd,
  };
};

export const fixes = createFixes();
