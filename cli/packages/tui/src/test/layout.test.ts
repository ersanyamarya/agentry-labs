import assert from "node:assert/strict";
import { describe, test } from "vitest";
import { clipDetails, clipLines, wrappedRows } from "../layout.js";

const rows = (lines: string[], width: number) =>
  lines.reduce((sum, line) => sum + wrappedRows(line, width), 0);

describe("fitting text to rows", () => {
  test("counts wrapped rows at words, and breaks a word longer than the width", () => {
    assert.equal(wrappedRows("", 10), 1);
    assert.equal(wrappedRows("aaaa bbbb", 10), 1);
    assert.equal(wrappedRows("aaaa bbbb cccc", 10), 2);
    assert.equal(wrappedRows("x".repeat(25), 10), 3);
  });

  test("a long preview keeps its last two lines and stays within the rows", () => {
    const lines = [
      ...Array.from({ length: 20 }, (_, i) => `line ${i} ${"word ".repeat(5)}`),
      "Apply?",
      "y / n",
    ];
    const out = clipLines(lines, 10, 20);
    assert.deepEqual(out.slice(-2), ["Apply?", "y / n"]);
    assert.ok(rows(out, 20) <= 10);
  });

  test("details stop at the budget with an ellipsis, with or without spaces to cut at", () => {
    for (const text of ["word ".repeat(80).trim(), "z".repeat(400)]) {
      const out = clipDetails(["bundle: a", text], 4, 20, (l) => l === text);
      assert.ok(rows(out, 20) <= 4);
      assert.match(out.at(-1)!, / …$/);
    }
  });
});
