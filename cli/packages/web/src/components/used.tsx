// The Used cell of the Skills and MCP lists: how often, and when last. Empty until the logs were read.

import { messages } from "@agentry/core/messages";
import type { ItemUsage, UsagePeriod } from "@agentry/core/types";
import { periodText, usedParts, usedText } from "@agentry/core/usage-words";
import type { ReactNode } from "react";

const { labels } = messages().usage;

export const Used = ({ usage }: { usage: ItemUsage | undefined }) => {
  if (!usage) {
    return <span className="text-muted-foreground font-mono text-xs">-</span>;
  }
  const { times, last } = usedParts(usage);
  return (
    <div className="flex min-w-0 flex-col gap-0.5" title={usedText(usage)}>
      <span
        className={
          usage.uses === 0
            ? "text-muted-foreground truncate text-sm"
            : "truncate text-sm tabular-nums"
        }
      >
        {times}
      </span>
      {last ? (
        <span className="text-muted-text truncate text-xs">{last}</span>
      ) : null}
    </div>
  );
};

/** The two lines of a details panel, or none before the logs were read. */
export const usedFields = (
  usage: ItemUsage | undefined,
  period: UsagePeriod | undefined
): [string, ReactNode][] =>
  usage && period
    ? [
        [labels.used, usedText(usage)],
        [labels.period, periodText(period)],
      ]
    : [];
