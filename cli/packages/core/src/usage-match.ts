// Puts the uses found in the logs next to the skills and MCP servers that load here. `agentry usage`, `status`, `doctor`
// and both UIs all go through this, so they never disagree about a number.

import { lstatSync, realpathSync } from "node:fs";
import { join, sep } from "node:path";
import { isObject, list, readJson } from "./inventory/common.js";
import type { Paths } from "./paths.js";
import type {
  ItemUsage,
  McpServerItem,
  SettingsJson,
  SkillItem,
  UsagePeriod,
} from "./types.js";
import type { Use } from "./usage-claude.js";
import { DAY, type LogsRead } from "./usage-store.js";

/** Claude Code deletes older logs unless `cleanupPeriodDays` says otherwise (code.claude.com/docs/en/settings-reference). */
const KEPT_DAYS = 30;
const OPENCODE = "opencode:";

type Totals = Pick<ItemUsage, "lastUse" | "sessions" | "uses">;
/** Used in the period, but not loaded here: built in, removed, or loaded somewhere else. */
export type UsedElsewhere = Totals & { kind: "skill" | "mcp"; name: string };

// As Claude Code writes a server's name in a tool name.
const toolPrefix = (server: string): string =>
  `mcp__${server.replace(/[^A-Za-z0-9_-]/g, "_")}__`;
// OpenCode versions differ in which characters of a server's name they keep.
const loose = (server: string): string =>
  server.replace(/[^A-Za-z0-9]/g, "_").toLowerCase();

// Whether a session's folder is in one of the project's. git names a project by its real path, a log by the path that was
// typed, which can go through a link (/tmp on macOS). Few folders repeat many times, so each is looked up once.
const projectTest = (roots: string[]) => {
  const answers = new Map<string, boolean>();
  const inside = (folder: string) =>
    roots.some((root) => folder === root || folder.startsWith(root + sep));
  return (folder: string): boolean => {
    let answer = answers.get(folder);
    if (answer === undefined) {
      answer = inside(folder);
      try {
        answer ||= inside(realpathSync(folder));
      } catch {
        // The folder is gone.
      }
      answers.set(folder, answer);
    }
    return answer;
  };
};

const total = (uses: Use[]): Totals => ({
  uses: uses.length,
  sessions: new Set(uses.map(({ session }) => session)).size,
  lastUse:
    uses.length === 0
      ? null
      : new Date(
          uses.reduce((last, { time }) => Math.max(last, time), 0)
        ).toISOString(),
});

/** The name a use goes by among the loaded skills. A plugin's skill can also be called without the plugin's name. */
const skillMatcher = (names: string[]) => {
  const loaded = new Set(names);
  return (name: string): string | undefined => {
    if (loaded.has(name)) {
      return name;
    }
    const candidates = [...loaded].filter((one) => one.endsWith(`:${name}`));
    return candidates.length === 1 ? candidates[0] : undefined;
  };
};

/** The tool prefix of the loaded server a use belongs to. */
const serverMatcher = (names: string[]) => {
  const prefixes = names.map(toolPrefix).sort((a, b) => b.length - a.length);
  const byLooseName = new Map(
    names.map((name) => [loose(name), toolPrefix(name)])
  );
  return (name: string): string | undefined =>
    name.startsWith(OPENCODE)
      ? byLooseName.get(loose(name.slice(OPENCODE.length)))
      : prefixes.find((prefix) => name.startsWith(prefix));
};

// One use per call. A forked session copies earlier calls into its own log; the first session in time keeps them. A call
// OpenCode made through Claude Code is in both places: OpenCode's list of what it called is exact, Claude Code's log only
// has the script, so OpenCode's wins.
const uniqueUses = ({ uses, since, at }: LogsRead): Use[] => {
  const calls = uses.filter(({ kind }) => kind === "call");
  const known = new Set(calls.map(({ id }) => id));
  const fromOpenCode = new Set(calls.map(({ session }) => session));
  const unique = new Map<string, Use>();
  for (const use of uses) {
    if (
      use.kind === "call" ||
      use.time < since ||
      use.time > at ||
      (known.has(use.id) && !fromOpenCode.has(use.session))
    ) {
      continue;
    }
    const key = `${use.kind} ${use.name} ${use.id}`;
    const seen = unique.get(key);
    if (!(seen && seen.time <= use.time)) {
      unique.set(key, use);
    }
  }
  return [...unique.values()];
};

// A skill: when its folder or link was made. A plugin: when it was installed, because an update makes new folders.
const addedReader = (paths: Pick<Paths, "pluginsDir">) => {
  const saved = readJson<{ plugins?: unknown }>(
    join(paths.pluginsDir, "installed_plugins.json"),
    []
  )?.plugins;
  const plugins = isObject(saved) ? saved : {};
  return (source: string, plugin?: string): number | null => {
    if (plugin) {
      const times = list(plugins[plugin])
        .map((one) => (isObject(one) ? Date.parse(String(one.installedAt)) : 0))
        .filter((time) => time > 0);
      return times.length > 0 ? Math.min(...times) : null;
    }
    try {
      return lstatSync(source).birthtimeMs || null;
    } catch {
      return null;
    }
  };
};

const periodOf = (
  paths: Pick<Paths, "configDir">,
  { at, since, older, first, opencode }: LogsRead
): UsagePeriod => {
  const days = Number(
    readJson<SettingsJson & { cleanupPeriodDays?: unknown }>(
      join(paths.configDir, "settings.json"),
      []
    )?.cleanupPeriodDays
  );
  const kept = at - (days > 0 ? days : KEPT_DAYS) * DAY;
  return {
    days: Math.round((at - since) / DAY),
    from: new Date(since).toISOString(),
    completeFrom: new Date(
      Math.max(since, kept, older ? 0 : (first ?? at))
    ).toISOString(),
    to: new Date(at).toISOString(),
    measured: ["Claude Code", ...(opencode ? ["OpenCode"] : [])],
  };
};

/** Adds `usage` to what loads here. Nothing gets one when there are no logs: then "no use found" would say too much. */
export const withUsage = <S extends SkillItem, M extends McpServerItem>(
  paths: Pick<Paths, "configDir" | "pluginsDir">,
  {
    skills,
    servers,
    root,
    repoKey,
  }: { repoKey: string; root: string; servers: M[]; skills: S[] },
  read: LogsRead | null
): {
  elsewhere: UsedElsewhere[];
  period?: UsagePeriod;
  servers: (M & { usage?: ItemUsage })[];
  skills: (S & { usage?: ItemUsage })[];
} => {
  if (!read || read.logs + read.sessions === 0) {
    return { skills, servers, elsewhere: [] };
  }
  const loadedSkill = ({ state }: SkillItem) => state === "active";
  const loadedServer = ({ state, loadsIn }: McpServerItem) =>
    state === "active" && loadsIn.includes("cli");
  const matchSkill = skillMatcher(
    skills.filter(loadedSkill).map(({ name }) => name)
  );
  const matchServer = serverMatcher(
    servers.filter(loadedServer).map(({ name }) => name)
  );

  const used = new Map<string, Use[]>();
  const elsewhere = new Map<string, Use[]>();
  const add = (group: Map<string, Use[]>, key: string, use: Use) => {
    const uses = group.get(key);
    if (uses) {
      uses.push(use);
    } else {
      group.set(key, [use]);
    }
  };
  for (const use of uniqueUses(read)) {
    const mcp = use.kind === "mcp";
    const name = mcp ? matchServer(use.name) : matchSkill(use.name);
    if (name !== undefined) {
      add(used, `${mcp ? "mcp" : "skill"} ${name}`, use);
    } else if (use.kind !== "command") {
      // A typed command that matches no skill is most likely one of Claude Code's own, such as /model.
      const plain = use.name.startsWith(OPENCODE)
        ? use.name.slice(OPENCODE.length)
        : (use.name.split("__")[1] ?? use.name);
      add(elsewhere, `${use.kind} ${mcp ? plain : use.name}`, use);
    }
  }

  const addedAt = addedReader(paths);
  const inProject = projectTest([root, repoKey]);
  const usageOf = (
    key: string,
    scope: string,
    added: number | null
  ): ItemUsage => {
    const everywhere = used.get(key) ?? [];
    // One of the same name in another project is a different item.
    const uses =
      scope === "project" || scope === "local"
        ? everywhere.filter(({ folder }) => inProject(folder))
        : everywhere;
    return {
      ...total(uses),
      addedAt: added === null ? null : new Date(added).toISOString(),
      // Unloading and loading a skill makes a new link; an earlier use shows it was here before.
      new:
        added !== null &&
        added >= read.since &&
        uses.every(({ time }) => time >= added),
    };
  };
  return {
    period: periodOf(paths, read),
    skills: skills.map((skill) =>
      loadedSkill(skill)
        ? {
            ...skill,
            usage: usageOf(
              `skill ${skill.name}`,
              skill.scope,
              addedAt(skill.source, skill.plugin)
            ),
          }
        : skill
    ),
    servers: servers.map((server) =>
      loadedServer(server)
        ? {
            ...server,
            usage: usageOf(
              `mcp ${toolPrefix(server.name)}`,
              server.scope,
              // Nothing records when a server was added by hand.
              server.plugin ? addedAt(server.source, server.plugin) : null
            ),
          }
        : server
    ),
    elsewhere: [...elsewhere]
      .map(([key, uses]) => {
        const [kind, name] = key.split(" ") as ["skill" | "mcp", string];
        return { kind, name, ...total(uses) };
      })
      .sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name)),
  };
};
