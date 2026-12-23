import assert from "node:assert/strict";
import type { ItemUsage } from "@agentry/core/types";
import { describe, test } from "vitest";
import { fitCells, rowLine } from "../components/list.js";
import { mcpRows, skillRows } from "../rows.js";
import type { Data } from "../types.js";

const DAY = 24 * 60 * 60 * 1000;
const usage = (uses: number, days = 0): ItemUsage => ({
  uses,
  sessions: uses,
  lastUse: uses ? new Date(Date.now() - days * DAY).toISOString() : null,
  addedAt: null,
  new: false,
});
const skill = (name: string, used?: ItemUsage) => ({
  name,
  kind: "file",
  scope: "user",
  source: `/s/${name}`,
  state: "active",
  tokens: 10,
  usage: used,
});
const data = {
  groups: [
    {
      name: "web",
      tokens: 20,
      state: "partial",
      items: ["on", "off"].map((name) => ({
        kind: "skills",
        name,
        source: `/l/${name}`,
        tokens: 10,
        project: false,
        global: name === "on",
      })),
    },
  ],
  parked: [],
  status: {
    plugins: { items: [] },
    mcp: {
      servers: [
        {
          name: "docs",
          scope: "user",
          state: "active",
          transport: "stdio",
          command: "docs",
          source: "/c",
          usage: usage(12, 3),
        },
      ],
    },
    skills: {
      items: [
        skill("idle", usage(0)),
        skill("unread"),
        { ...skill("on", usage(4)), shelfGroup: "web" },
      ],
    },
    usage: {
      completeFrom: "2026-11-23T10:00:00.000Z",
      measured: ["Claude Code", "OpenCode"],
    },
  },
} as unknown as Data;

describe("the Used column", () => {
  const rows = skillRows(data, new Set(["web"]));
  const note = (part: string) =>
    rows.find((row) => row.id.includes(part))?.note ?? "";

  test("skills: a count, 0x when none was found, - when nothing is known", () => {
    assert.match(note("skill:user:/s/idle"), /~10 {2}0x/);
    assert.match(note("skill:user:/s/unread"), /~10 {2}-/);
    assert.match(note("group:web"), /~20 {2}4x today/);
    assert.match(note("web/skills/on"), /4x today/);
    assert.match(note("web/skills/off"), /~10 {2}-/);
    const idle = rows.find((row) => row.id === "skill:user:/s/idle");
    assert.ok(idle?.details?.includes("used: no use found"));
    assert.ok(
      idle?.details?.includes(
        "period: since 2026-11-23, Claude Code and OpenCode"
      )
    );
  });

  test("MCP servers, and a narrow terminal keeps the names instead", () => {
    const row = mcpRows(data).find(({ mcp }) => mcp === "docs");
    assert.ok(row);
    assert.match(rowLine(row, 90), /docs .*12x 3d/);
    assert.equal(fitCells(row, 90), row);
    assert.doesNotMatch(rowLine(row, 70), /12x/);
    assert.equal([...rowLine(row, 70)].length, 70);
  });
});
