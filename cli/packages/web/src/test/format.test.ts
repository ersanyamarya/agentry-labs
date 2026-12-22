import { describe, expect, test } from "vitest";
import { heaviest, loadedFirst, maxWeight } from "../lib/format.js";

const rows = [
  { name: "off", on: false, tokens: 90 },
  { name: "light", on: true, tokens: 10 },
  { name: "unknown", on: true, tokens: null },
  { name: "heavy", on: true, tokens: 50 },
];

describe("list weights", () => {
  test("loaded rows come first, each part heaviest first, unknown weights last", () => {
    const ordered = loadedFirst(
      heaviest(rows, (row) => row.tokens),
      (row) => row.on
    );
    expect(ordered.map((row) => row.name)).toEqual([
      "heavy",
      "light",
      "unknown",
      "off",
    ]);
    expect(maxWeight(rows, (row) => row.tokens)).toBe(90);
  });
});
