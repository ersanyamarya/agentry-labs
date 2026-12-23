// `agentry usage`: how often the skills and MCP servers a session here loads were used, next to what they cost.
// It never claims more than the logs show: the period is printed with the result, an item without a use is "no use found",
// and what is not measured is named.

import { join, resolve } from "node:path";
import { createHarnesses } from "./harness-detect.js";
import { messages } from "./messages.js";
import type { Paths } from "./paths.js";
import { createStatus } from "./status.js";
import type { ItemUsage, UsagePeriod } from "./types.js";
import { type UsedElsewhere, withUsage } from "./usage-match.js";
import { createUsageStore, DAY, DEFAULT_DAYS } from "./usage-store.js";
import { daysBetween, usedParts } from "./usage-words.js";

const text = messages().usage;
const SHOWN_ELSEWHERE = 10;

export interface UsageItem extends ItemUsage {
  kind: "skill" | "mcp";
  name: string;
  plugin?: string;
  scope: string;
  /** Tokens at the start of a session; null when not measured. */
  tokens: number | null;
}
export interface UsageData {
  /** Used in the period, but not among `items`: built in, removed, or loaded somewhere else. */
  elsewhere: UsedElsewhere[];
  items: UsageItem[];
  /** How many logs of the period were read, by coding agent. */
  logs: { claude: number; opencode: number; unreadable: number };
  /** Installed coding agents whose use agentry cannot measure. */
  notMeasured: string[];
  /** Null when there are no logs from the period. */
  period: UsagePeriod | null;
}

export interface UsageOptions {
  err?: (line: string) => void;
  now?: () => Date;
  out?: (line: string) => void;
}

export const createUsage = (
  paths: Paths,
  {
    out = console.log,
    err = console.error,
    now = () => new Date(),
  }: UsageOptions = {}
) => {
  const store = createUsageStore(paths);

  const collect = async ({
    cwd = process.cwd(),
    days = DEFAULT_DAYS,
  }: {
    cwd?: string;
    days?: number;
  } = {}): Promise<UsageData> => {
    const at = now().getTime();
    const read = await store.read(at - days * DAY, at);
    const status = createStatus(paths, { usage: false }).collect(resolve(cwd));
    const { skills, servers, elsewhere, period } = withUsage(
      paths,
      {
        skills: status.skills.items,
        servers: status.mcp.servers,
        root: status.project.root,
        repoKey: status.project.repoKey,
      },
      read
    );
    const itemsOf = (
      kind: UsageItem["kind"],
      all: typeof skills | typeof servers
    ): UsageItem[] =>
      all.flatMap(({ name, plugin, scope, tokens, usage }) =>
        usage
          ? [{ kind, name, scope, ...(plugin && { plugin }), tokens, ...usage }]
          : []
      );
    return {
      period: period ?? null,
      logs: {
        claude: read.logs,
        opencode: read.sessions,
        unreadable: read.unreadable,
      },
      notMeasured: createHarnesses(paths)
        .entries(cwd)
        .filter(
          ({ id, source, state }) =>
            !(source || (id === "opencode" && read.opencode)) &&
            state === "installed"
        )
        .map(({ name }) => name),
      items: [...itemsOf("skill", skills), ...itemsOf("mcp", servers)].sort(
        (a, b) =>
          Number(a.uses > 0) - Number(b.uses > 0) ||
          (b.tokens ?? -1) - (a.tokens ?? -1) ||
          a.name.localeCompare(b.name)
      ),
      elsewhere,
    };
  };

  const printTable = (items: UsageItem[]): void => {
    const rows = [
      text.columns,
      ...items.map((item) => {
        const { times, last } = usedParts(item, now());
        return [
          item.scope === "project" || item.scope === "local"
            ? text.here(item.name)
            : item.name,
          text.kinds[item.kind],
          item.tokens === null ? "-" : `~${item.tokens}`,
          times,
          last,
          item.new && item.addedAt ? text.added(item.addedAt.slice(0, 10)) : "",
        ];
      }),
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
  };

  const printHuman = (data: UsageData, days: number): void => {
    const { period, logs, items, elsewhere, notMeasured } = data;
    if (period) {
      printTable(items);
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
        `\n${text.period(
          period.from.slice(0, 10),
          period.to.slice(0, 10),
          logs.claude,
          period.measured.includes("OpenCode") ? logs.opencode : null
        )}`
      );
      const covered = daysBetween(
        new Date(period.completeFrom),
        new Date(period.to)
      );
      if (covered < period.days) {
        out(text.short(period.completeFrom.slice(0, 10)));
      }
    } else {
      out(text.noLogs(days, join(paths.configDir, "projects")));
    }
    if (notMeasured.length > 0) {
      out(text.notMeasured(notMeasured.join(", ")));
    }
    if (logs.unreadable > 0) {
      err(text.unreadable(logs.unreadable));
    }
  };

  const run = async ({
    cwd,
    days = DEFAULT_DAYS,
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
      printHuman(data, days);
    }
    return 0;
  };

  return { collect, run };
};
