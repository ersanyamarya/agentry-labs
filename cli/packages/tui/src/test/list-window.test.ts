import assert from "node:assert/strict";
import { render } from "ink-testing-library";
import React from "react";
import { test } from "vitest";
import { windowRows } from "../components/list.js";
import { legendCount } from "../components/load-bar.js";
import type { Row } from "../types.js";
import { useCursor } from "../use-cursor.js";

const row = (id: string, extra: Partial<Row> = {}): Row => ({
  id,
  label: id,
  ...extra,
});
const rows = [
  row("Library", { header: true, cells: [] }),
  row("a"),
  row("b"),
  row("sp", { header: true, blank: true }),
  row("All projects skills", { header: true }),
  row("c"),
  row("d"),
  row("e"),
];

test("the column titles stay on the first line, named after the section in view", () => {
  const first = (start: number) => windowRows(rows, start, 3)[0];
  assert.equal(first(0)?.label, "Library");
  assert.equal(first(2)?.label, "Library");
  assert.equal(first(5)?.label, "All projects skills");
  assert.ok(first(5)?.cells);
  assert.equal(windowRows(rows, 5, 3).length, 3);
});

let press: (delta: number) => void = () => undefined;
let at: string | undefined;
const Probe = () => {
  const { move, row: current } = useCursor(rows);
  press = move;
  at = current?.id;
  return null;
};

test("several key presses before the next draw all count", () => {
  const app = render(React.createElement(Probe));
  const stale = press;
  stale(1);
  stale(1);
  stale(1);
  app.rerender(React.createElement(Probe));
  assert.equal(at, "d");
  app.unmount();
});

test("the legend drops whole entries and leaves room to say how many", () => {
  const parts = ["one", "two", "three"].map((name) => ({
    name,
    source: "mcp" as const,
    tokens: 100,
  }));
  assert.equal(legendCount(parts, 100), 3);
  assert.equal(legendCount(parts, 32), 2);
  assert.equal(legendCount(parts, 5), 0);
});
