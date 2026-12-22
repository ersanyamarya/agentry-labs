import { describe, expect, test } from "vitest";
import { contextLoad } from "../context-load.js";

describe("contextLoad", () => {
  test("sums what loads, heaviest first, and counts unmeasured servers", () => {
    const load = contextLoad({
      agents: [],
      rules: [{ tokens: 30 }],
      servers: [
        {
          loadsIn: ["cli"],
          name: "big",
          state: "active",
          cost: { atStart: 500 },
        },
        { loadsIn: ["cli"], name: "unknown", state: "active" },
        {
          loadsIn: ["cli"],
          name: "off",
          state: "disabled",
          cost: { atStart: 900 },
        },
        { loadsIn: ["desktop"], name: "desktop", state: "active" },
        {
          loadsIn: ["desktop"],
          name: "measured",
          state: "active",
          cost: { atStart: 700 },
        },
      ],
      skills: [
        { state: "active", tokens: 40 },
        { state: "active", tokens: null },
        { state: "disabled", tokens: 100 },
      ],
    });
    expect(load).toEqual({
      parts: [
        { name: "big", source: "mcp", tokens: 500 },
        { source: "skills", tokens: 40 },
        { source: "rules", tokens: 30 },
      ],
      total: 570,
      unmeasured: 1,
    });
  });
});
