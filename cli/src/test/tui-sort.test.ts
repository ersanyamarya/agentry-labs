// The `o` sort: name and cost orders that keep section headers and expanded group children in place.

import assert from "node:assert/strict";
import { afterEach, describe, test } from "vitest";
import {
  createUi,
  stripAnsi,
} from "../../packages/tui/src/test/helpers/tui.js";
import type { Row } from "../../packages/tui/src/types.js";
import {
  nextSort,
  type SortMode,
  sortRows,
} from "../../packages/tui/src/use-list.js";

const row = (id: string, label: string, extra: Partial<Row> = {}): Row => ({
  id,
  label,
  ...extra,
});
const header = (id: string): Row => ({ id, label: id, header: true });
const blank = (id: string): Row => ({
  id,
  label: "",
  header: true,
  blank: true,
});
const ids = (rows: Row[]) => rows.map((one) => one.id);

describe("nextSort", () => {
  test("name ascends, then descends, then cost, then back to the tab's order", () => {
    let mode: SortMode | null = null;
    const seen: (SortMode | null)[] = [];
    for (let step = 0; step < 5; step += 1) {
      mode = nextSort(mode, true);
      seen.push(mode);
    }
    assert.deepEqual(seen, [
      { by: "name", desc: false },
      { by: "name", desc: true },
      { by: "cost", desc: true },
      { by: "cost", desc: false },
      null,
    ]);
  });

  test("a tab that knows about use adds most and least used", () => {
    assert.deepEqual(nextSort({ by: "cost", desc: false }, true, true), {
      by: "used",
      desc: true,
    });
    assert.equal(nextSort({ by: "used", desc: false }, true, true), null);
    const rows = [
      row("a", "a", { sortUsed: 0 }),
      row("b", "b"),
      row("c", "c", { sortUsed: 9 }),
    ];
    assert.deepEqual(ids(sortRows(rows, { by: "used", desc: true })), [
      "c",
      "a",
      "b",
    ]);
    assert.deepEqual(ids(sortRows(rows, { by: "used", desc: false })), [
      "a",
      "c",
      "b",
    ]);
  });

  test("skips cost when the tab has none", () => {
    assert.deepEqual(nextSort({ by: "name", desc: true }, false), null);
  });
});

describe("sortRows", () => {
  const rows = [
    header("h:shelf"),
    row("b", "  beta", { sortCost: 10 }),
    row("a", "  alpha", { sortCost: 30 }),
    blank("sp:loaded"),
    header("h:loaded"),
    row("c", "  gamma"),
  ];

  test("without a mode the rows keep the tab's order", () => {
    assert.deepEqual(ids(sortRows(rows, null)), ids(rows));
  });

  test("sorts inside a section and leaves headers and blank lines where they are", () => {
    const sorted = sortRows(rows, { by: "name", desc: false });
    assert.deepEqual(ids(sorted), [
      "h:shelf",
      "a",
      "b",
      "sp:loaded",
      "h:loaded",
      "c",
    ]);
    assert.deepEqual(ids(sortRows(rows, { by: "name", desc: true })), [
      "h:shelf",
      "b",
      "a",
      "sp:loaded",
      "h:loaded",
      "c",
    ]);
  });

  test("cost orders, and a row without one sits last in both directions", () => {
    assert.deepEqual(ids(sortRows(rows, { by: "cost", desc: true })), [
      "h:shelf",
      "a",
      "b",
      "sp:loaded",
      "h:loaded",
      "c",
    ]);
    assert.deepEqual(ids(sortRows(rows, { by: "cost", desc: false })), [
      "h:shelf",
      "b",
      "a",
      "sp:loaded",
      "h:loaded",
      "c",
    ]);
  });

  test("a group row keeps its expanded children, sorted with it", () => {
    const withGroup = [
      header("h:shelf"),
      row("g", "▸ zeta", { kind: "group", group: "zeta", sortCost: 5 }),
      row("z2", "    z-two", { kind: "skill", group: "zeta", sortCost: 2 }),
      row("z1", "    z-one", { kind: "skill", group: "zeta", sortCost: 1 }),
      row("h", "▸ alpha", { kind: "group", group: "alpha", sortCost: 9 }),
    ];
    assert.deepEqual(ids(sortRows(withGroup, { by: "name", desc: false })), [
      "h:shelf",
      "h",
      "g",
      "z1",
      "z2",
    ]);
  });
});

describe("o in the TUI", () => {
  let ui: ReturnType<typeof createUi>;
  afterEach(() => ui?.stop());

  test("cycles the order under the list", async () => {
    ui = createUi();
    await ui.ready();
    assert.doesNotMatch(stripAnsi(ui.frame()!), /sorted by name/);
    await ui.press("o");
    await ui.until(/sorted by name \(o changes\)/);
    await ui.press("o");
    await ui.until(/sorted by name, reversed/);
    await ui.press("o");
    await ui.until(/sorted, largest first/);
    await ui.press("o");
    await ui.until(/sorted, smallest first/);
  }, 30_000);
});
