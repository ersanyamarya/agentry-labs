// A scrolling list of rows and the details of the selected one. Rows are laid out in fixed columns: an optional state
// mark (rows with `state`: one coloured mark, the whole row dim when off, a STATE word column under NO_COLOR), the name
// (cut in the middle with … when it does not fit) and then `cells` of fixed width, so columns always line up. Section
// headers are bold words with no rule; a list taller than its box ends in `↓ N more`. Colours come from theme.ts
// through useStyle, so NO_COLOR drops them; the selected row is inverse + bold with a ">" marker. The details sit beside
// the list from 110 columns up, under it (paired, short) below that (see layout.ts).

import { messages } from "@agentry/core/messages";
import { Box } from "ink";
import React from "react";
import {
  clipDetails,
  clipLines,
  end,
  middle,
  pad,
  STACKED_DETAILS_LINES,
  STACKED_PREVIEW_LINES,
} from "../layout.js";
import {
  ProjectContext,
  seg,
  stateMark,
  stateStyle,
  ThemeContext,
  useNamed,
  useStyle,
} from "../theme.js";
import type { Cell, Layout, Row, Seg } from "../types.js";
import { Busy } from "./busy.js";
import { Text } from "./text.js";

const GAP = 2;
// A part's text: colour off draws its `plain` form when it has one.
const partText = (part: Seg, color: boolean) =>
  color ? part.text : (part.plain ?? part.text);
// The label cut into the runs the row asks for (`labelRuns`); one plain part when it asks for none.
const labelParts = (text: string, row: Row) => {
  const chars = [...text];
  let at = 0;
  const parts = (row.labelRuns ?? []).map(({ len, style: runStyle }) => {
    const run = {
      at,
      text: chars.slice(at, at + len).join(""),
      style: runStyle,
    };
    at += len;
    return run;
  });
  return [
    ...parts,
    { at, text: chars.slice(at).join(""), style: undefined },
  ].filter((part) => part.text !== "");
};
const cellText = (cell: Cell, color = true) =>
  pad(
    cell.parts.map((part) => partText(part, color)).join(""),
    cell.width,
    cell.align
  );
export const rightWidth = (row: Pick<Row, "cells">) =>
  (row.cells ?? []).reduce(
    (total, cell, index) => total + cell.width + (index > 0 ? GAP : 0),
    0
  );

// Under NO_COLOR a row with a `state` ends in a STATE column holding the word, so the state never rests on colour alone.
// A header row's word (the column name) is dim.
const STATE_WIDTH = 8;
const withStateCell = (row: Row, color: boolean): Row =>
  row.state === undefined || color
    ? row
    : {
        ...row,
        cells: [
          ...(row.cells ?? []),
          {
            align: "left",
            width: STATE_WIDTH,
            parts: [
              seg(
                end(row.state, STATE_WIDTH),
                row.header ? { dimColor: true } : stateStyle(row.state)
              ),
            ],
          },
        ],
      };
// A row with a `state` gives two columns (mark and space) of its name width to the mark.
const nameText = (row: Row, width: number) => {
  const right = rightWidth(row);
  const lead = row.state === undefined ? 0 : 2;
  const nameWidth =
    right > 0 ? Math.max(width - right - GAP - 1 - lead, 4) : width - 1 - lead;
  return row.cells
    ? pad(middle(row.label, nameWidth), nameWidth)
    : end(row.label, nameWidth);
};
// Names come first: a row whose name column would be too narrow loses its optional cells. All rows of a list have the same
// cells, so they lose them together.
const MIN_NAME = 14;
export const fitCells = (row: Row, width: number): Row =>
  row.cells?.some((cell) => cell.optional) &&
  width - rightWidth(row) - GAP - 1 - (row.state === undefined ? 0 : 2) <
    MIN_NAME
    ? { ...row, cells: row.cells.filter((cell) => !cell.optional) }
    : row;
const markText = (row: Row) =>
  row.state === undefined ? "" : `${stateMark(row.state).mark} `;

// The row as one line of exactly `width` characters: marker, state mark (rows with `state`), name, cells, and the STATE
// word when colour is off.
export const rowLine = (
  stated: Row,
  width: number,
  marker = " ",
  color = true
) => {
  const row = fitCells(withStateCell(stated, color), width);
  return `${marker}${markText(row)}${nameText(row, width)}${row.cells ? `${" ".repeat(GAP)}${row.cells.map((cell) => cellText(cell, color)).join(" ".repeat(GAP))}` : ""}`;
};

// The rows in view from `start`. When the column titles have scrolled away, the first line shows them again, under the name
// of the section that line is in.
export const windowRows = (rows: Row[], start: number, height: number) => {
  const shown = rows.slice(start, start + height);
  const above = rows
    .slice(0, start + 1)
    .filter((row) => row.header && !row.blank);
  const titles = above.findLast((row) => row.cells);
  const section = above.at(-1);
  if (start === 0 || !titles || !section || rows[start] === titles) {
    return shown;
  }
  return [
    { ...titles, label: section.label, labelStyle: section.labelStyle },
    ...shown.slice(1),
  ];
};

// A row with the project's name where its columns (and a header's label) say "this project", cut to the column.
const nameRow = (row: Row, named: (text: string) => string): Row => ({
  ...row,
  ...(row.header && { label: named(row.label) }),
  cells: row.cells?.map((cell) => ({
    ...cell,
    parts: cell.parts.map((part) => {
      const text = named(part.text);
      return text === part.text
        ? part
        : { ...part, text: middle(text, cell.width) };
    }),
  })),
});

interface ListPaneProps {
  cursor: number;
  height: number;
  marked?: Set<string>;
  rows: Row[];
  status?: string;
  width: number;
}

// `marked` (a Set of row ids) puts a * before marked rows (the selected row keeps its >; the status line counts the marks); `status` is a dim line under the list (filter, marks).
export const ListPane = ({
  rows,
  cursor,
  height,
  width: boxWidth,
  marked,
  status,
}: ListPaneProps) => {
  const width = boxWidth - 1; // one column of air before the details
  const style = useStyle();
  const { color } = React.useContext(ThemeContext);
  const start = Math.max(
    0,
    Math.min(cursor - Math.floor(height / 2), rows.length - height)
  );
  const named = useNamed();
  const shown = windowRows(rows, start, height).map((row) =>
    nameRow(row, named)
  );
  return (
    <Box flexDirection="column" flexShrink={0} width={boxWidth}>
      {rows.length === 0 ? <Text dimColor>{"  (nothing here)"}</Text> : null}
      {shown.map((stated, index) => {
        const row = fitCells(withStateCell(stated, color), width);
        const mark = row.state === undefined ? undefined : stateMark(row.state);
        if (row.blank) {
          return <Text key={row.id}> </Text>;
        }
        if (row.header && !row.cells) {
          return (
            <Text key={row.id} wrap="truncate-end">
              <Text {...style({ bold: true, ...row.labelStyle })}>
                {row.label}
              </Text>
            </Text>
          );
        }
        if (start + index === cursor) {
          return (
            <Text bold inverse key={row.id} wrap="truncate-end">
              {rowLine(stated, width, ">", color)}
            </Text>
          );
        }
        const marker = marked?.has(row.id) ? "*" : " ";
        // Off, disabled and parked rows are dim from the mark to the last cell.
        if (mark?.dim) {
          return (
            <Text dimColor key={row.id} wrap="truncate-end">
              {rowLine(stated, width, marker, color)}
            </Text>
          );
        }
        const labelStyle = style(
          row.header ? { bold: true, ...row.labelStyle } : row.labelStyle
        );
        return (
          <Text key={row.id} wrap="truncate-end">
            {mark ? (
              <>
                <Text {...labelStyle}>{marker}</Text>
                <Text {...style(mark.style)}>{mark.mark}</Text>
                <Text {...labelStyle}>{` ${nameText(row, width)}`}</Text>
              </>
            ) : (
              <>
                <Text {...labelStyle}>{marker}</Text>
                {labelParts(nameText(row, width), row).map((part) => (
                  <Text
                    key={part.at}
                    {...style({ ...labelStyle, ...part.style })}
                  >
                    {part.text}
                  </Text>
                ))}
              </>
            )}
            {(row.cells ?? []).flatMap((cell, cellIndex) => {
              const used = cell.parts.reduce(
                (total, part) => total + [...partText(part, color)].length,
                0
              );
              const filler = Math.max(cell.width - used, 0);
              return [
                // biome-ignore lint/suspicious/noArrayIndexKey: rows have no stable id; the list is rebuilt on every render
                <Text key={`g${cellIndex}`}>{" ".repeat(GAP)}</Text>,
                ...(cell.align === "right" && filler > 0
                  ? // biome-ignore lint/suspicious/noArrayIndexKey: rows have no stable id; the list is rebuilt on every render
                    [<Text key={`l${cellIndex}`}>{" ".repeat(filler)}</Text>]
                  : []),
                ...cell.parts.map((part, partIndex) => (
                  <Text
                    // biome-ignore lint/suspicious/noArrayIndexKey: rows have no stable id; the list is rebuilt on every render
                    key={`${cellIndex}.${partIndex}`}
                    {...style(part.style)}
                  >
                    {partText(part, color)}
                  </Text>
                )),
                ...(cell.align !== "right" && filler > 0
                  ? // biome-ignore lint/suspicious/noArrayIndexKey: rows have no stable id; the list is rebuilt on every render
                    [<Text key={`r${cellIndex}`}>{" ".repeat(filler)}</Text>]
                  : []),
              ];
            })}
          </Text>
        );
      })}
      {rows.length > height ? (
        <Text dimColor>
          {start + height < rows.length
            ? `  ↓ ${rows.length - start - height} more`
            : `  ↑ ${start} more`}
        </Text>
      ) : null}
      {status ? <Text dimColor>{` ${status}`}</Text> : null}
    </Box>
  );
};

// "label: value" lines show a dim label and the value; a state value gets its badge colour.
const LABELLED = /^([A-Za-z][A-Za-z0-9_ -]{0,30}): (.+)$/;

// The label and value of a line. The project's name is a label whatever characters it has.
const labelled = (line: string, project?: string) =>
  project && line.startsWith(`${project}: `)
    ? [line, project, line.slice(project.length + 2)]
    : LABELLED.exec(line);

// The frontmatter block under a row's own details: a heading then one `key: value` line per field.
const frontmatterLines = (frontmatter: Record<string, string> | undefined) =>
  frontmatter
    ? [
        messages().skills.detail.frontmatter,
        ...Object.entries(frontmatter).map(
          ([key, value]) => `${key}: ${value.replace(/\s*\n\s*/g, " ")}`
        ),
      ]
    : [];

// Explanations (why a row cannot be toggled, advice) wrap; paths and values are cut in the middle.
const WRAPPING = ["toggle", "note", "advice"];

const DetailLine = ({
  line,
  plain,
  inner,
  wrap,
}: {
  line: string;
  plain: boolean;
  inner: number;
  wrap?: boolean;
}) => {
  const style = useStyle();
  const project = React.useContext(ProjectContext);
  const match = plain ? undefined : labelled(line, project);
  if (line === "Working...") {
    return <Busy text={line} />;
  }
  const wrapped = plain || wrap;
  if (!match) {
    return (
      <Text wrap={wrapped ? "wrap" : "truncate-end"}>
        {wrapped ? line || " " : middle(line || " ", inner)}
      </Text>
    );
  }
  const wraps = wrapped || WRAPPING.includes(match[1]);
  // Cut by hand (middle …) to the room left after the label: Ink's own truncation of nested text can overrun the border.
  const value = wraps
    ? match[2]
    : middle(match[2], Math.max(inner - match[1].length - 2, 4));
  return (
    <Text wrap={wraps ? "wrap" : "truncate-end"}>
      <Text dimColor>{`${match[1]}: `}</Text>
      <Text
        {...style(
          match[1] === project || messages().core.stateLabels.includes(match[1])
            ? { ...stateStyle(match[2]), bold: true }
            : {}
        )}
      >
        {value}
      </Text>
    </Text>
  );
};

// Stacked details are short of room: these neighbours share one line when both fit (first label -> the label after it).
const PAIRS: Record<string, string> = {
  state: "tokens",
  [messages().terms.thisProject]: messages().terms.allProjects,
};
const labelOf = (text: string, project?: string) => {
  const label = labelled(text, project)?.[1] ?? "";
  return label === project ? messages().terms.thisProject : label;
};
const pairUp = (
  lines: string[],
  inner: number,
  project?: string
): string[][] => {
  const out: string[][] = [];
  for (const line of lines) {
    const last = out.at(-1);
    if (
      last?.length === 1 &&
      PAIRS[labelOf(last[0], project)] === labelOf(line) &&
      [...last[0]].length + 5 + [...line].length <= inner
    ) {
      last.push(line);
    } else {
      out.push([line]);
    }
  }
  return out;
};

// One details line: a diff line of a preview takes its colour, any other goes through DetailLine.
const DetailRow = ({
  line,
  lines,
  inner,
  wrap,
}: {
  line: string;
  lines?: string[];
  inner: number;
  wrap?: boolean;
}) => {
  const style = useStyle();
  return lines &&
    (line.startsWith("+") || line.startsWith("-")) &&
    !line.startsWith("---") &&
    !line.startsWith("+++") ? (
    <Text
      wrap="wrap"
      {...style({ color: line.startsWith("+") ? "green" : "red" })}
    >
      {line}
    </Text>
  ) : (
    <DetailLine inner={inner} line={line} plain={Boolean(lines)} wrap={wrap} />
  );
};

interface DetailsPaneProps {
  height: number;
  layout: Layout;
  lines?: string[];
  row?: Row;
  title?: string;
}

// `lines` replaces the row's own details (a fix preview, a prompt). Sized to its content: a box beside the list, a
// borderless block under it when stacked.
export const DetailsPane = ({
  row,
  lines,
  title = "Details",
  height,
  layout,
}: DetailsPaneProps) => {
  const style = useStyle();
  const { ascii } = React.useContext(ThemeContext);
  const { stacked } = layout;
  const inner = stacked ? layout.cols : layout.detailsWidth - 4; // minus border and padding
  const clean = (some: string[]) =>
    some.map((line) => line.replaceAll("\t", "  "));
  // Stacked there is room for the description only; the title already has the name.
  const frontmatter = clean(
    lines ? [] : frontmatterLines(row?.frontmatter)
  ).filter((line) => !stacked || line.startsWith("description: "));
  const frontmatterSet = new Set(frontmatter);
  const project = React.useContext(ProjectContext);
  const named = useNamed();
  // The lines of a diff are file content and stay as they are.
  const diff = lines?.some((line) => /^(@@|---|\+\+\+)/.test(line));
  const own = clean(lines ?? row?.details ?? []).map((line) =>
    diff && /^[-+ @]/.test(line) ? line : named(line)
  );
  const room = stacked
    ? lines
      ? STACKED_PREVIEW_LINES
      : STACKED_DETAILS_LINES
    : Math.max(height, 8);
  const shown = lines
    ? clipLines(own, room, inner)
    : clipDetails(
        [...own, ...frontmatter],
        room,
        inner,
        (line) => frontmatterSet.has(line) || WRAPPING.includes(labelOf(line))
      );
  // A cut line is not in the set any more, but it is still the start of one that is.
  const wrapsLine = (line: string) =>
    !lines &&
    (frontmatterSet.has(line) ||
      (line.endsWith(" …") &&
        frontmatter.some((one) => one.startsWith(line.slice(0, -2)))));
  // Stacked, a row's details name it with its group in the title, and short `label: value` pairs share a line.
  const inGroup =
    stacked &&
    !lines &&
    row?.group &&
    (row.kind === "skill" || row.kind === "agent");
  const heading = inGroup
    ? `${row.skill ?? row.label.trim()}  ${row.kind} in ${row.group}`
    : named(title);
  const entries =
    stacked && !lines
      ? pairUp(shown, inner, project)
      : shown.map((line) => [line]);
  const body = [
    <Text bold key="title">
      {heading}
    </Text>,
    ...entries.map((entry, index) =>
      entry.length > 1 ? (
        // biome-ignore lint/suspicious/noArrayIndexKey: rows have no stable id; the list is rebuilt on every render
        <Box gap={5} key={index}>
          {entry.map((line) => (
            <DetailLine
              inner={inner}
              key={line}
              line={line}
              plain={false}
              wrap={wrapsLine(line)}
            />
          ))}
        </Box>
      ) : (
        <DetailRow
          inner={inner}
          // biome-ignore lint/suspicious/noArrayIndexKey: rows have no stable id; the list is rebuilt on every render
          key={index}
          line={entry[0] ?? ""}
          lines={lines}
          wrap={wrapsLine(entry[0] ?? "")}
        />
      )
    ),
  ];
  return stacked ? (
    <Box flexDirection="column" marginTop={1} width={layout.cols}>
      <Text dimColor>{"─".repeat(layout.cols)}</Text>
      {body}
    </Box>
  ) : (
    <Box
      alignSelf="flex-start"
      borderColor={style({ color: "gray" }).color}
      borderStyle={ascii ? "classic" : "round"}
      flexDirection="column"
      flexShrink={0}
      paddingX={1}
      width={layout.detailsWidth}
    >
      {body}
    </Box>
  );
};

interface PanesProps {
  cursor: number;
  height: number;
  layout: Layout;
  lines?: string[];
  marked?: Set<string>;
  row?: Row;
  rows: Row[];
  status?: string;
  title?: string;
}

// List and details together, side by side or stacked depending on the width.
export const Panes = ({
  rows,
  cursor,
  height,
  row,
  lines,
  title,
  layout,
  marked,
  status,
}: PanesProps) => (
  <Box flexDirection={layout.stacked ? "column" : "row"}>
    <ListPane
      cursor={cursor}
      // A stacked preview takes more lines than details do; the list gives them up, so the frame still fits.
      height={
        layout.stacked && lines
          ? Math.max(
              height - (STACKED_PREVIEW_LINES - STACKED_DETAILS_LINES),
              3
            )
          : height
      }
      marked={marked}
      rows={rows}
      status={[status, row?.why].filter(Boolean).join("  ·  ")}
      width={layout.listWidth}
    />
    <DetailsPane
      height={height}
      layout={layout}
      lines={lines}
      row={row}
      title={title}
    />
  </Box>
);
