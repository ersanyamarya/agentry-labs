// The load sheet in two lines: what a session holds before the first prompt as one bar split by source, then its legend,
// heaviest first. Each source has its own colour and its own fill character, so the bar reads without colour too.

import type {
  ContextLoad,
  LoadPart,
  LoadSource,
} from "@agentry/core/context-load";
import { messages } from "@agentry/core/messages";
import { Box } from "ink";
import React from "react";
import { ThemeContext, useStyle } from "../theme.js";
import type { Style } from "../types.js";
import { Text } from "./text.js";

const T = messages().core.load;

export const LOAD_LINES = 3;

const STYLE: Record<LoadSource, Style> = {
  // The web UI's source colours (DESIGN.md); red stays for errors.
  agents: { color: "#8ab4ff" },
  mcp: { color: "#ff7a1a" },
  rules: { color: "#ffd166" },
  skills: { color: "#46c2a5" },
};
// Neighbouring MCP servers alternate two oranges, in the bar and the legend, so the edge between them shows. Counted among
// the servers only, as in the web UI, so a server has the same shade in both.
const partStyle = (part: LoadPart, parts: LoadPart[]): Style =>
  part.source === "mcp" &&
  parts.filter((one) => one.source === "mcp").indexOf(part) % 2 === 1
    ? { color: "#ab571a" }
    : STYLE[part.source];
const FILL: Record<LoadSource, string> = {
  agents: "░",
  mcp: "█",
  rules: "▒",
  skills: "▓",
};
const ASCII: Record<LoadSource, string> = {
  agents: ".",
  mcp: "#",
  rules: "-",
  skills: "=",
};

// Columns per part: at least one each, and together exactly `width` (the heaviest part takes the rounding).
export const barWidths = (parts: LoadPart[], width: number): number[] => {
  const total = parts.reduce((sum, part) => sum + part.tokens, 0);
  const widths = parts.map((part) =>
    Math.max(1, Math.floor((part.tokens / total) * width))
  );
  const used = widths.reduce((sum, one) => sum + one, 0);
  return widths.map((one, index) =>
    index === 0 ? Math.max(1, one + width - used) : one
  );
};

const legendText = (part: LoadPart) =>
  ` ${part.name ?? T.sources[part.source]} ${part.tokens.toLocaleString("en-US")}`;

// How many legend entries fit in `width` columns, heaviest first, leaving room for "+N more" when some do not.
export const legendCount = (parts: LoadPart[], width: number) => {
  const sizes = parts.map((part) => [...legendText(part)].length + 3); // two spaces and the colour mark
  let count = parts.length;
  const used = () => sizes.slice(0, count).reduce((sum, one) => sum + one, 0);
  while (
    count > 0 &&
    used() +
      (count < parts.length ? T.more(parts.length - count).length + 2 : 0) >
      width
  ) {
    count -= 1;
  }
  return count;
};

export const LoadBar = ({
  load,
  width,
}: {
  load: ContextLoad;
  width: number;
}) => {
  const style = useStyle();
  const { ascii, color } = React.useContext(ThemeContext);
  const fill = (part: LoadPart) =>
    ascii ? ASCII[part.source] : color ? "█" : FILL[part.source];
  const widths = barWidths(load.parts, Math.max(width - 1, 1));
  const total = load.total > 0 ? T.total(load.total) : T.nothing;
  const unmeasured =
    load.unmeasured > 0 ? `  ${T.unmeasuredShort(load.unmeasured)}` : "";
  const fits = legendCount(
    load.parts,
    width - 1 - total.length - unmeasured.length
  );
  return (
    <Box flexDirection="column" marginBottom={1}>
      <Text wrap="truncate-end">
        {load.parts.map((part, index) => (
          <Text
            key={part.name ?? part.source}
            {...style(partStyle(part, load.parts))}
          >
            {fill(part).repeat(widths[index] ?? 1)}
          </Text>
        ))}
      </Text>
      <Text wrap="truncate-end">
        <Text bold>{total}</Text>
        {/* Before the legend: a narrow terminal cuts the end, and the total is wrong without this. */}
        {unmeasured ? <Text dimColor>{unmeasured}</Text> : null}
        {load.parts.slice(0, fits).map((part) => (
          <Text key={part.name ?? part.source}>
            {"  "}
            <Text {...style(partStyle(part, load.parts))}>{fill(part)}</Text>
            {legendText(part)}
          </Text>
        ))}
        {fits < load.parts.length ? (
          <Text dimColor>{`  ${T.more(load.parts.length - fits)}`}</Text>
        ) : null}
      </Text>
    </Box>
  );
};
