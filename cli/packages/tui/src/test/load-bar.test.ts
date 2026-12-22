import type { LoadPart } from "@agentry/core/context-load";
import { describe, expect, test } from "vitest";
import { barWidths } from "../components/load-bar.js";

const part = (tokens: number): LoadPart => ({ source: "skills", tokens });
const sum = (widths: number[]) => widths.reduce((a, b) => a + b, 0);

describe("barWidths", () => {
  test("fills the width exactly and keeps a tiny part visible", () => {
    const widths = barWidths([part(1240), part(891), part(1)], 100);
    expect(sum(widths)).toBe(100);
    expect(widths[2]).toBe(1);
    expect(barWidths([], 100)).toEqual([]);
  });
});
