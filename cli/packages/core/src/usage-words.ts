// How use is written in the lists and details of both UIs. No Node imports: the browser loads this file.

import { messages } from "./messages.js";
import type { ItemUsage, UsagePeriod } from "./types.js";

const text = messages().usage;
const DAY = 24 * 60 * 60 * 1000;

/** Calendar days between two moments, in local time. */
export const daysBetween = (from: Date, to: Date): number => {
  const midnight = (date: Date) =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  return Math.round((midnight(to) - midnight(from)) / DAY);
};

/** The parts of "12x, 3 days ago"; `last` is empty when no use was found. */
export const usedParts = (
  { uses, lastUse }: Pick<ItemUsage, "lastUse" | "uses">,
  now = new Date()
): { last: string; times: string } => ({
  times: uses === 0 ? text.none : text.times(uses),
  last: lastUse ? text.ago(daysBetween(new Date(lastUse), now)) : "",
});

/** "12x, 3 days ago" or "no use found", and when a new item was added. */
export const usedText = (usage: ItemUsage, now = new Date()): string => {
  const { times, last } = usedParts(usage, now);
  return [
    times,
    last,
    usage.new && usage.addedAt ? text.added(usage.addedAt.slice(0, 10)) : "",
  ]
    .filter(Boolean)
    .join(", ");
};

/** "12x 3d" for a narrow column. */
export const usedShort = (
  usage: Pick<ItemUsage, "lastUse" | "uses">,
  now = new Date()
): string =>
  [
    text.times(usage.uses),
    ...(usage.lastUse
      ? [text.daysShort(daysBetween(new Date(usage.lastUse), now))]
      : []),
  ].join(" ");

/** "since 2026-11-23, Claude Code and OpenCode". */
export const periodText = ({ completeFrom, measured }: UsagePeriod): string =>
  text.since(completeFrom.slice(0, 10), measured.join(" and "));

/** A bundle's or plugin's use: all its loaded items together. */
export const usageTogether = (
  usages: (ItemUsage | undefined)[]
): Pick<ItemUsage, "lastUse" | "uses"> | undefined => {
  const known = usages.filter((usage) => usage !== undefined);
  return known.length === 0
    ? undefined
    : {
        uses: known.reduce((sum, { uses }) => sum + uses, 0),
        lastUse: known.reduce<string | null>(
          (last, { lastUse }) =>
            lastUse && (!last || lastUse > last) ? lastUse : last,
          null
        ),
      };
};
