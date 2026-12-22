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

interface Spot {
  id?: string;
  index: number;
}
// Where a spot is in the rows as they are now.
const locate = (rows: Row[], { index, id }: Spot) => {
  const found = id === undefined ? -1 : rows.findIndex((row) => row.id === id);
  const clamped = Math.min(found === -1 ? index : found, rows.length - 1);
  if (selectable(rows[clamped])) {
    return clamped;
  }
  const above = stepCursor(rows, clamped, -1);
  return above === clamped ? firstSelectable(rows) : above;
};

export const useCursor = (rows: Row[]) => {
  // The row the user moved to: the cursor follows it when a refresh reorders the list, and keeps its place in the list
  // when that row is gone.
  const [spot, setSpot] = React.useState<Spot>(() => ({
    index: firstSelectable(rows),
  }));
  const cursor = locate(rows, spot);
  // From the latest spot, not the drawn one: several key presses can arrive before the next draw, and each must count.
  const move = (delta: number) =>
    setSpot((old) => {
      const next = stepCursor(rows, locate(rows, old), delta);
      return { index: next, id: rows[next]?.id };
    });
  return { cursor, row: rows[cursor], move, home: () => setSpot({ index: 0 }) };
};
