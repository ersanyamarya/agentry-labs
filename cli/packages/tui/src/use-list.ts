// What every list tab shares: the row cursor (use-cursor.ts), a `/` filter, `*` marks and `o` sorting.
// `/` types a filter (substring of the label and details, any case): enter keeps it, esc clears it. While typing the hook
// holds the "typing" lock (see use-flow.ts), so q and the tab keys reach nobody. `*` marks or unmarks the selected row
// and esc (when no filter is active) clears the marks; a tab applies a bulk action to `marked` (see bulk-flow.ts).
// `o` orders the rows inside each section (headers and blank lines keep their place): name ascending, name descending,
// cost highest first, cost lowest first (skipped when the tab has no cost), then the tab's own order.

import { messages } from "@agentry/core/messages";
import type { Key } from "ink";
import React from "react";
import type { Row, SetLock } from "./types.js";
import { useCursor } from "./use-cursor.js";

export const filterRows = (rows: Row[], query: string) => {
  const needle = query.trim().toLowerCase();
  return needle
    ? rows.filter(
        (row) =>
          !(row.header || row.blank) &&
          [row.label, ...(row.details ?? [])]
            .join("\n")
            .toLowerCase()
            .includes(needle)
      )
    : rows;
};

export interface SortMode {
  by: "name" | "cost";
  desc: boolean;
}

// The next order after one `o` press. Cost steps are skipped when no row has a sortCost.
export const nextSort = (
  current: SortMode | null,
  hasCost: boolean
): SortMode | null => {
  if (!current) {
    return { by: "name", desc: false };
  }
  if (current.by === "name") {
    if (current.desc) {
      return hasCost ? { by: "cost", desc: true } : null;
    }
    return { by: "name", desc: true };
  }
  return current.desc ? { by: "cost", desc: false } : null;
};

// The name a row sorts by: a group uses its own name; the label loses its indent and expand arrow.
const sortName = (row: Row) =>
  (row.kind === "group" ? (row.group ?? row.label) : row.label)
    .replace(/^[\s▸▾>]+/, "")
    .toLowerCase();

const compare = (mode: SortMode) => (a: Row, b: Row) => {
  if (mode.by === "cost") {
    // Rows without a cost always sit last, whatever the direction.
    if (a.sortCost === undefined) {
      return b.sortCost === undefined ? 0 : 1;
    }
    if (b.sortCost === undefined) {
      return -1;
    }
    return mode.desc ? b.sortCost - a.sortCost : a.sortCost - b.sortCost;
  }
  const result = sortName(a).localeCompare(sortName(b));
  return mode.desc ? -result : result;
};

// One entry per row, except a group row, which keeps the expanded children that follow it.
const sortBlock = (block: Row[], cmp: (a: Row, b: Row) => number) => {
  const entries: { row: Row; children: Row[] }[] = [];
  for (const row of block) {
    const last = entries.at(-1);
    if (
      last &&
      last.row.kind === "group" &&
      row.kind !== "group" &&
      row.group === last.row.group
    ) {
      last.children.push(row);
    } else {
      entries.push({ row, children: [] });
    }
  }
  entries.sort((a, b) => cmp(a.row, b.row));
  for (const entry of entries) {
    entry.children.sort(cmp);
  }
  return entries.flatMap(({ row, children }) => [row, ...children]);
};

// Sorts inside each section: header and blank rows keep their place, the rows between them are ordered.
export const sortRows = (rows: Row[], mode: SortMode | null = null) => {
  if (!mode) {
    return rows;
  }
  const cmp = compare(mode);
  const out: Row[] = [];
  let block: Row[] = [];
  for (const row of rows) {
    if (row.header) {
      if (block.length > 0) {
        out.push(...sortBlock(block, cmp));
        block = [];
      }
      out.push(row);
    } else {
      block.push(row);
    }
  }
  if (block.length > 0) {
    out.push(...sortBlock(block, cmp));
  }
  return out;
};

const sortText = (sort: SortMode | null) => {
  const labels = messages().listStatus.sort;
  if (!sort) {
    return "";
  }
  if (sort.by === "name") {
    return sort.desc ? labels.nameDesc : labels.nameAsc;
  }
  return sort.desc ? labels.costDesc : labels.costAsc;
};

// `marks: false` turns marking off (Doctor has nothing to apply in bulk).
export const useList = ({
  rows: all,
  lock,
  marks = true,
}: {
  rows: Row[];
  lock: SetLock;
  marks?: boolean;
}) => {
  const [query, setQuery] = React.useState("");
  const [typing, setTyping] = React.useState(false);
  const [ids, setIds] = React.useState<Set<string>>(() => new Set());
  const [sort, setSort] = React.useState<SortMode | null>(null);
  const hasCost = React.useMemo(
    () => all.some((one) => one.sortCost !== undefined),
    [all]
  );
  const filtered = React.useMemo(() => filterRows(all, query), [all, query]);
  const rows = React.useMemo(() => sortRows(filtered, sort), [filtered, sort]);
  const { cursor, row, move, home } = useCursor(rows);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the effect is meant to run only when the listed value changes
  React.useEffect(home, [query, sort]);
  // A cost order makes no sense once the tab has no cost (after a reload): fall back to its own order.
  React.useEffect(() => {
    if (sort?.by === "cost" && !hasCost) {
      setSort(null);
    }
  }, [hasCost, sort]);

  // Marks of rows that are gone (after a reload) fall away; marked rows hidden by a filter stay marked.
  const marked = all.filter((one) => ids.has(one.id) && !one.header);
  const markedIds = new Set(marked.map((one) => one.id));
  const type = (value: boolean) => {
    setTyping(value);
    lock(value ? "typing" : false);
  };

  // Returns true when the key was used.
  const handleKey = (input: string, key: Key): boolean => {
    if (typing) {
      if (key.upArrow || key.downArrow) {
        return false;
      }
      if (key.return) {
        type(false);
      } else if (key.escape) {
        setQuery("");
        type(false);
      } else if (key.backspace || key.delete) {
        setQuery(query.slice(0, -1));
      } else if (input && !key.ctrl && !key.meta) {
        setQuery(query + input);
      }
      return true;
    }
    if (input === "/") {
      type(true);
    } else if (input === "o") {
      setSort((old) => nextSort(old, hasCost));
    } else if (key.escape && query) {
      setQuery("");
    } else if (marks && input === "*" && row && !row.header) {
      setIds((old) => {
        const next = new Set(old);
        // biome-ignore lint/suspicious/noUnusedExpressions: short-circuit or ternary used as a statement, kept as written
        next.has(row.id) ? next.delete(row.id) : next.add(row.id);
        return next;
      });
    } else if (marks && key.escape && markedIds.size > 0) {
      setIds(new Set());
    } else {
      return false;
    }
    return true;
  };

  const status = [
    typing
      ? `/${query}_`
      : query
        ? messages().listStatus.filter(
            query,
            rows.length,
            all.filter((one) => !one.header).length
          )
        : "",
    markedIds.size > 0 ? messages().listStatus.marked(markedIds.size) : "",
    sortText(sort),
  ]
    .filter(Boolean)
    .join("  ·  ");
  return { rows, cursor, row, move, handleKey, marked, markedIds, status };
};
