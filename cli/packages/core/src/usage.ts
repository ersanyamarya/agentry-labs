// `agentry usage`: how often the skills and MCP servers a session here loads were used, next to what they cost.
// It never claims more than the logs show: the period is printed with the result, an item without a use is "no use found",
// and what is not measured is named.

import { lstatSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { createHarnesses } from "./harness-detect.js";
import { isObject, list, readJson } from "./inventory/common.js";
import { messages } from "./messages.js";
import type { Paths } from "./paths.js";
import { createStatus } from "./status.js";
import type { SettingsJson } from "./types.js";
import type { Use } from "./usage-claude.js";
import { createUsageStore } from "./usage-store.js";

const text = messages().usage;
const DAY = 24 * 60 * 60 * 1000;
export const DEFAULT_DAYS = 30;
/** Claude Code deletes older logs unless `cleanupPeriodDays` says otherwise (code.claude.com/docs/en/settings-reference). */
const KEPT_DAYS = 30;
const SHOWN_ELSEWHERE = 10;
const VIA_OPENCODE = "mcp__opencode__";

export interface Usage {
  /** ISO time of the last use in the period; null when none was found. */
  lastUse: string | null;
  sessions: number;
  uses: number;
}
export interface UsageItem extends Usage {
  /** When it was added or last linked (ISO); null when nothing on disk says so. */
  addedAt: string | null;
  kind: "skill" | "mcp";
  name: string;
  /** Added inside the period and not used before that, so there was less time to use it. */
  new: boolean;
  plugin?: string;
  scope: string;
  /** Tokens at the start of a session; null when not measured. */
  tokens: number | null;
}
export interface UsageData {
  /** What was read, and the installed coding agents whose use agentry cannot measure. */
  agents: { measured: string[]; notMeasured: string[] };
  /** Used in the period, but not among `items`: built in, removed, or loaded somewhere else. */
  elsewhere: (Usage & { kind: "skill" | "mcp"; name: string })[];
  items: UsageItem[];
  logs: { read: number; unreadable: number };
  /** The logs are complete from `completeFrom`: later than `from` when older logs are gone. */
  period: { completeFrom: string; days: number; from: string; to: string };
  /** Calls made through OpenCode, which hides the MCP server behind them. */
  viaOpenCode: number;
}

export interface UsageOptions {
  err?: (line: string) => void;
  now?: () => Date;
  out?: (line: string) => void;
}

// As Claude Code writes a server's name in a tool name.
const toolPrefix = (server: string): string =>
  `mcp__${server.replace(/[^A-Za-z0-9_-]/g, "_")}__`;

const inside = (folder: string, root: string): boolean =>
  folder === root || folder.startsWith(root + sep);

const total = (uses: Use[]): Usage => ({
  uses: uses.length,
  sessions: new Set(uses.map(({ session }) => session)).size,
  lastUse:
    uses.length === 0
      ? null
      : new Date(
          uses.reduce((last, { time }) => Math.max(last, time), 0)
        ).toISOString(),
});

// Calendar days between two moments, in local time.
const daysBetween = (from: Date, to: Date): number => {
  const midnight = (date: Date) =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  return Math.round((midnight(to) - midnight(from)) / DAY);
};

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

export const createUsage = (
  paths: Paths,
  {
    out = console.log,
    err = console.error,
    now = () => new Date(),
  }: UsageOptions = {}
) => {
  const store = createUsageStore(paths);

  const keptDays = (): number => {
    const days = Number(
      readJson<SettingsJson & { cleanupPeriodDays?: unknown }>(
        join(paths.configDir, "settings.json"),
        []
      )?.cleanupPeriodDays
    );
    return days > 0 ? days : KEPT_DAYS;
  };

  // A skill: when its folder or link was made. A plugin: when it was installed, because an update makes new folders.
  const addedReader = () => {
    const saved = readJson<{ plugins?: unknown }>(
      join(paths.pluginsDir, "installed_plugins.json"),
      []
    )?.plugins;
    const plugins = isObject(saved) ? saved : {};
    return (source: string, plugin?: string): number | null => {
      if (plugin) {
        const times = list(plugins[plugin])
          .map((one) =>
            isObject(one) ? Date.parse(String(one.installedAt)) : 0
          )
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

  const collect = async ({
    cwd = process.cwd(),
    days = DEFAULT_DAYS,
  }: {
    cwd?: string;
    days?: number;
  } = {}): Promise<UsageData> => {
    const to = now().getTime();
    const since = to - days * DAY;
    const read = await store.read(since);

    // One use per id. A forked session copies earlier calls into its own log; the first session in time keeps them.
    const unique = new Map<string, Use>();
    for (const use of read.uses) {
      const key = `${use.kind} ${use.id}`;
      const seen = unique.get(key);
      if (
        use.time >= since &&
        use.time <= to &&
        !(seen && seen.time <= use.time)
      ) {
        unique.set(key, use);
      }
    }

    const status = createStatus(paths).collect(resolve(cwd));
    const { root, repoKey } = status.project;
    const skills = status.skills.items.filter(
      ({ state }) => state === "active"
    );
    const servers = status.mcp.servers.filter(
      ({ state, loadsIn }) => state === "active" && loadsIn.includes("cli")
    );
    const matchSkill = skillMatcher(skills.map(({ name }) => name));
    const prefixes = servers
      .map(({ name }) => toolPrefix(name))
      .sort((a, b) => b.length - a.length);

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
    let viaOpenCode = 0;
    for (const use of unique.values()) {
      const mcp = use.kind === "mcp";
      const name = mcp
        ? prefixes.find((prefix) => use.name.startsWith(prefix))
        : matchSkill(use.name);
      if (name !== undefined) {
        add(used, `${mcp ? "mcp" : "skill"} ${name}`, use);
      } else if (mcp && use.name.startsWith(VIA_OPENCODE)) {
        viaOpenCode += 1;
      } else if (use.kind !== "command") {
        // A typed command that matches no skill is most likely one of Claude Code's own, such as /model.
        add(
          elsewhere,
          `${use.kind} ${mcp ? (use.name.split("__")[1] ?? use.name) : use.name}`,
          use
        );
      }
    }

    const addedAt = addedReader();
    const itemOf = (
      kind: UsageItem["kind"],
      { name, scope, plugin, tokens }: (typeof skills | typeof servers)[number],
      added: number | null
    ): UsageItem => {
      const key = kind === "mcp" ? toolPrefix(name) : name;
      const everywhere = used.get(`${kind} ${key}`) ?? [];
      // One of the same name in another project is a different item.
      const uses =
        scope === "project" || scope === "local"
          ? everywhere.filter(
              ({ folder }) => inside(folder, root) || inside(folder, repoKey)
            )
          : everywhere;
      return {
        kind,
        name,
        scope,
        ...(plugin && { plugin }),
        tokens,
        ...total(uses),
        addedAt: added === null ? null : new Date(added).toISOString(),
        // Unloading and loading a skill makes a new link; an earlier use shows it was here before.
        new:
          added !== null &&
          added >= since &&
          uses.every(({ time }) => time >= added),
      };
    };
    const items = [
      ...skills.map((skill) =>
        itemOf("skill", skill, addedAt(skill.source, skill.plugin))
      ),
      // Nothing records when a server was added by hand.
      ...servers.map((server) =>
        itemOf(
          "mcp",
          server,
          server.plugin ? addedAt(server.source, server.plugin) : null
        )
      ),
    ].sort(
      (a, b) =>
        Number(a.uses > 0) - Number(b.uses > 0) ||
        (b.tokens ?? -1) - (a.tokens ?? -1) ||
        a.name.localeCompare(b.name)
    );

    const completeFrom = Math.max(
      since,
      to - keptDays() * DAY,
      read.older ? 0 : (read.first ?? to)
    );
    const others = createHarnesses(paths)
      .entries(cwd)
      .filter(({ source, state }) => !source && state === "installed");
    return {
      period: {
        days,
        from: new Date(since).toISOString(),
        completeFrom: new Date(completeFrom).toISOString(),
        to: new Date(to).toISOString(),
      },
      agents: {
        measured: ["Claude Code"],
        notMeasured: others.map(({ name }) => name),
      },
      logs: { read: read.logs, unreadable: read.unreadable.length },
      items,
      elsewhere: [...elsewhere]
        .map(([key, uses]) => {
          const [kind, name] = key.split(" ") as ["skill" | "mcp", string];
          return { kind, name, ...total(uses) };
        })
        .sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name)),
      viaOpenCode,
    };
  };

  const printHuman = (data: UsageData): void => {
    const { period, logs, items, elsewhere, agents, viaOpenCode } = data;
    if (logs.read === 0) {
      out(text.noLogs(period.days, join(paths.configDir, "projects")));
    } else {
      const rows = [
        text.columns,
        ...items.map((item) => [
          item.scope === "project" || item.scope === "local"
            ? text.here(item.name)
            : item.name,
          text.kinds[item.kind],
          item.tokens === null ? "-" : `~${item.tokens}`,
          item.uses === 0 ? text.none : text.times(item.uses),
          item.lastUse
            ? text.ago(daysBetween(new Date(item.lastUse), now()))
            : "",
          item.new && item.addedAt ? text.added(item.addedAt.slice(0, 10)) : "",
        ]),
      ];
      const widths = text.columns.map((_, index) =>
        Math.max(...rows.map((row) => row[index]?.length ?? 0))
      );
      for (const row of rows) {
        out(
          row
            .map((cell, index) =>
              index === 2
                ? cell.padStart(widths[index] ?? 0)
                : cell.padEnd(widths[index] ?? 0)
            )
            .join("  ")
            .trimEnd()
        );
      }
      if (elsewhere.length > 0) {
        out(
          `\n${text.elsewhere(
            elsewhere
              .slice(0, SHOWN_ELSEWHERE)
              .map(({ name, uses }) => `${name} ${text.times(uses)}`)
              .join(", "),
            Math.max(0, elsewhere.length - SHOWN_ELSEWHERE)
          )}`
        );
      }
      out(
        `\n${text.period(period.from.slice(0, 10), period.to.slice(0, 10), logs.read)}`
      );
      const covered = daysBetween(
        new Date(period.completeFrom),
        new Date(period.to)
      );
      if (covered < period.days) {
        out(text.short(period.completeFrom.slice(0, 10)));
      }
    }
    if (agents.notMeasured.length > 0) {
      out(text.notMeasured(agents.notMeasured.join(", ")));
    }
    if (viaOpenCode > 0) {
      out(text.viaOpenCode(viaOpenCode));
    }
    if (logs.unreadable > 0) {
      err(text.unreadable(logs.unreadable));
    }
  };

  const run = async ({
    cwd,
    days,
    json = false,
  }: {
    cwd?: string;
    days?: number;
    json?: boolean;
  } = {}): Promise<number> => {
    const data = await collect({ cwd, days });
    if (json) {
      out(JSON.stringify(data, null, 2));
    } else {
      printHuman(data);
    }
    return 0;
  };

  return { collect, run };
};
