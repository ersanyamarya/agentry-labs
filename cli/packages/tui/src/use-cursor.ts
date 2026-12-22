// Row cursor over a list that has non-selectable header rows: moves skip headers and stay in range when rows change.

import React from "react";
import type { Row } from "./types.js";

const selectable = (row: { header?: boolean } | undefined) =>
  Boolean(row && !row.header);

export const firstSelectable = (rows: { header?: boolean }[]) =>
  Math.max(0, rows.findIndex(selectable));

export const stepCursor = (
  rows: { header?: boolean }[],
  from: number,
  delta: number
) => {
  for (let at = from + delta; at >= 0 && at < rows.length; at += delta) {
    if (selectable(rows[at])) {
      return at;
    }
  }
  return from;
};

export const useCursor = (rows: Row[]) => {
  // The row the user moved to: the cursor follows it when a refresh reorders the list, and keeps its place in the list
  // when that row is gone.
  const [{ index, id }, setSpot] = React.useState<{
    id?: string;
    index: number;
  }>(() => ({ index: firstSelectable(rows) }));
  const found = id === undefined ? -1 : rows.findIndex((row) => row.id === id);
  const at = found === -1 ? index : found;
  const clamped = Math.min(at, rows.length - 1);
  const cursor = selectable(rows[clamped])
    ? clamped
    : stepCursor(rows, clamped, -1) === clamped
      ? firstSelectable(rows)
      : stepCursor(rows, clamped, -1);
  const move = (delta: number) => {
    const next = stepCursor(rows, cursor, delta);
    setSpot({ index: next, id: rows[next]?.id });
  };
  return { cursor, row: rows[cursor], move, home: () => setSpot({ index: 0 }) };
};
