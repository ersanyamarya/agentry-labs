// OpenCode rows in the terminal UI (rows.ts): the cell, details and row fields exist only when the OpenCode folder does,
// and without it every row is exactly what it was. Pure row tests on a synthetic load(): no files, no home.

import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, test } from "vitest";
import { helpKeys } from "../components/help.js";
import {
  agentRows,
  mcpRows,
  opencodeKeys,
  opencodeOf,
  ruleRows,
  skillRows,
} from "../rows.js";
import type { Data, Row } from "../types.js";
import { createUi, stripAnsi } from "./helpers/tui.js";

const OPENCODE_FIELDS = [
  "opencodeKind",
  "opencodeName",
  "opencodeShared",
  "opencodeWhy",
] as const;

const COPILOT_ITEMS = [
  { kind: "rule", name: "style", state: "notShared" },
  { kind: "agent", name: "helper", state: "shared" },
  { kind: "mcp", name: "docs", state: "notShared" },
];
const copilot = {
  present: true,
  signedIn: true,
  trusted: true,
  items: COPILOT_ITEMS,
};

const opencode = {
  present: true,
  home: "/oc",
  agents: [],
  errors: [],
  instructions: [],
  mcp: [],
  shape: "none",
  skills: [],
  items: [
    { kind: "rule", name: "style", state: "shared" },
    { kind: "rule", name: "plain", state: "notShared" },
    {
      kind: "rule",
      name: "odd",
      state: "other",
      why: "Something is already there.",
    },
    { kind: "agent", name: "helper", state: "notShared" },
    { kind: "mcp", name: "docs", state: "shared" },
    { kind: "mcp", name: "web", state: "other", why: "mcp other why" },
  ],
};

const skillItem = (name: string, scope: string, extra = {}) => ({
  name,
  scope,
  kind: "file",
  state: "active",
  source: `/s/${name}`,
  tokens: 10,
  ...extra,
});

// One of everything each tab lists. `extra` adds copilot and/or opencode to the load() result.
const dataWith = (extra: Record<string, unknown> = {}) =>
  ({
    groups: [
      {
        name: "web",
        tokens: 5,
        items: [
          {
            kind: "skills",
            name: "libskill",
            global: true,
            project: false,
            tokens: 5,
            source: "/lib/libskill",
          },
        ],
      },
    ],
    status: {
      skills: {
        items: [
          skillItem("userskill", "user"),
          skillItem("projskill", "project"),
        ],
      },
      plugins: { items: [] },
      mcp: {
        servers: [
          {
            name: "docs",
            scope: "user",
            transport: "stdio",
            state: "active",
            source: "/c.json",
            command: "x",
          },
          {
            name: "web",
            scope: "user",
            transport: "http",
            state: "active",
            source: "/c.json",
            url: "http://x",
          },
          {
            name: "projsrv",
            scope: "project",
            transport: "stdio",
            state: "active",
            source: "/p.json",
            command: "x",
          },
        ],
      },
      hooks: { items: [] },
    },
    parked: [{ name: "parkedsrv", summary: "s" }],
    rules: [
      rule("user", "style", "rule"),
      rule("user", "plain", "rule"),
      rule("user", "odd", "rule"),
      rule("user", "CLAUDE", "claude-md"),
      rule("project", "projrule", "rule"),
    ],
    agents: [agent("user", "helper"), agent("project", "projagent")],
    ...extra,
  }) as unknown as Data;

const rule = (scope: string, name: string, kind: string) => ({
  id: `${scope}:${kind === "rule" ? "rules/" : ""}${name}.md`,
  scope,
  kind,
  label: name,
  title: name,
  path: `/${name}.md`,
  tokens: 3,
});
const agent = (scope: string, name: string) => ({
  id: `${scope}:${name}.md`,
  scope,
  name,
  model: "opus",
  tokens: 4,
  path: `/${name}.md`,
  description: "d",
});

const allRows = (data: Data) => ({
  skills: skillRows(data, new Set(["web"])),
  mcp: mcpRows(data),
  agents: agentRows(data),
  rules: ruleRows(data),
});
const flat = (rows: Row[]) => rows.map((row) => ({ ...row }));
const byLabel = (rows: Row[], label: string) => {
  const row = rows.find((one) => one.label.trim() === label);
  assert.ok(row, `no row ${label}`);
  return row;
};
const cellTexts = (row: Row) =>
  (row.cells ?? []).map((one) => one.parts.map((part) => part.text).join(""));

describe("without OpenCode the rows are unchanged", () => {
  test("opencode absent, undefined or not present builds identical rows with no OpenCode fields", () => {
    const absent = allRows(dataWith());
    for (const extra of [
      { opencode: undefined },
      { opencode: { ...opencode, present: false } },
      { opencode: {} },
    ]) {
      assert.deepEqual(allRows(dataWith(extra)), absent);
    }
    assert.equal(opencodeOf(dataWith()), undefined);
    for (const rows of Object.values(absent)) {
      for (const row of rows) {
        for (const field of OPENCODE_FIELDS) {
          assert.equal(row[field], undefined);
        }
        assert.ok(!row.details?.some((line) => line.startsWith("OpenCode")));
      }
    }
  });

  test("with Copilot only, adding OpenCode leaves every Copilot cell and field unchanged", () => {
    const only = allRows(dataWith({ copilot }));
    const both = allRows(dataWith({ copilot, opencode }));
    for (const tab of ["mcp", "agents", "rules", "skills"] as const) {
      assert.equal(only[tab].length, both[tab].length);
      only[tab].forEach((row, index) => {
        const other = both[tab][index];
        const own = row.cells?.length ?? 0;
        // The OpenCode cell is appended after the existing ones, so the existing ones are a prefix.
        assert.deepEqual(
          other.cells?.slice(0, own),
          row.cells,
          `${tab} ${row.id}`
        );
        for (const field of [
          "copilotKind",
          "copilotName",
          "copilotShared",
          "copilotWhy",
        ] as const) {
          assert.equal(other[field], row[field], `${tab} ${row.id} ${field}`);
        }
      });
    }
    // Copilot cells still show their own words.
    assert.ok(
      cellTexts(
        byLabel(allRows(dataWith({ copilot })).agents, "helper")
      ).includes("Shared")
    );
  });
});

describe("with OpenCode every state renders", () => {
  const data = dataWith({ opencode });
  const rows = allRows(data);

  test("opencodeOf needs the folder and an items array", () => {
    assert.ok(opencodeOf(data));
    assert.equal(
      opencodeOf(dataWith({ opencode: { present: true } })),
      undefined
    );
  });

  test("Rules: shared, notShared, other, a CLAUDE.md and a project rule", () => {
    const last = (row: Row) => cellTexts(row).at(-1);
    const shared = byLabel(rows.rules, "style");
    assert.equal(last(shared), "Shared");
    assert.deepEqual(
      [shared.opencodeKind, shared.opencodeName, shared.opencodeShared],
      ["rule", "style", true]
    );
    const plain = byLabel(rows.rules, "plain");
    assert.equal(last(plain), "Not shared");
    assert.equal(plain.opencodeShared, false);
    assert.equal(plain.opencodeKind, "rule");
    const odd = byLabel(rows.rules, "odd");
    assert.equal(last(odd), "Other");
    assert.equal(odd.opencodeWhy, "Something is already there.");
    assert.equal(odd.opencodeKind, undefined);
    const claude = byLabel(rows.rules, "CLAUDE");
    assert.equal(last(claude), "-");
    assert.ok(claude.opencodeWhy);
    const project = byLabel(rows.rules, "projrule");
    assert.ok(project.opencodeWhy);
    assert.equal(project.opencodeKind, undefined);
    assert.ok(
      shared.details?.some((line) => line.startsWith("OpenCode: Shared"))
    );
    assert.ok(
      plain.details?.some((line) => line.startsWith("OpenCode: Not shared"))
    );
    const head = rows.rules.find((row) => row.id === "h:rules");
    assert.equal(cellTexts(head as Row).at(-1), "OpenCode");
  });

  test("Agents: a user agent can be shared, a project agent says why not", () => {
    const helper = byLabel(rows.agents, "helper");
    assert.equal(helper.opencodeKind, "agent");
    assert.equal(helper.opencodeShared, false);
    assert.equal(cellTexts(helper).at(-1), "Not shared");
    const project = byLabel(rows.agents, "projagent");
    assert.ok(project.opencodeWhy);
    assert.equal(project.opencodeKind, undefined);
  });

  test("MCP: only Claude user servers get a cell; the others and parked ones are empty", () => {
    const docs = rows.mcp.find((row) => row.label === "docs") as Row;
    assert.equal(cellTexts(docs).at(-1), "Shared");
    assert.equal(docs.opencodeKind, "mcp");
    assert.equal(docs.opencodeShared, true);
    const web = rows.mcp.find((row) => row.label === "web") as Row;
    assert.equal(cellTexts(web).at(-1), "Other");
    assert.equal(web.opencodeWhy, "mcp other why");
    for (const label of ["projsrv", "parkedsrv"]) {
      const row = rows.mcp.find((one) => one.label === label) as Row;
      assert.equal(cellTexts(row).at(-1), "");
      assert.equal(row.cells?.length, 4);
      for (const field of OPENCODE_FIELDS) {
        assert.equal(row[field], undefined);
      }
    }
    const head = rows.mcp.find((row) => row.id === "h:cols") as Row;
    assert.equal(cellTexts(head).at(-1), "OpenCode");
  });

  test("Skills: no cell, a details line and the native why-not on user skills only", () => {
    const withoutCell = allRows(dataWith({ copilot })).skills;
    for (const label of ["libskill", "userskill"]) {
      const row = rows.skills.find((one) => one.label.trim() === label) as Row;
      assert.ok(row, label);
      assert.equal(row.opencodeKind, undefined);
      assert.match(row.opencodeWhy ?? "", /Loaded by OpenCode already/);
      assert.ok(
        row.details?.includes("OpenCode: native, it reads ~/.claude/skills")
      );
    }
    const project = rows.skills.find(
      (one) => one.label.trim() === "projskill"
    ) as Row;
    assert.equal(project.opencodeWhy, undefined);
    // No cell was added to any skill row.
    const plain = allRows(dataWith()).skills;
    assert.deepEqual(
      rows.skills.map((row) => row.cells),
      plain.map((row) => row.cells)
    );
    assert.equal(withoutCell.length, rows.skills.length);
  });
});

describe("opencodeKeys", () => {
  const state = opencodeOf(dataWith({ opencode }));
  const row = (fields: Partial<Row>) => ({ label: "x", ...fields }) as Row;

  test("O shares or unshares only on a row with opencodeKind", () => {
    assert.deepEqual(
      opencodeKeys(row({ opencodeKind: "mcp", opencodeShared: false }), state),
      [["O", "share with OpenCode", "OC share"]]
    );
    assert.deepEqual(
      opencodeKeys(row({ opencodeKind: "mcp", opencodeShared: true }), state),
      [["O", "stop sharing with OpenCode", "OC unshare"]]
    );
  });

  test("nothing on why-not rows, undefined rows or without OpenCode", () => {
    assert.deepEqual(opencodeKeys(row({ opencodeWhy: "no" }), state), []);
    assert.deepEqual(opencodeKeys(undefined, state), []);
    assert.deepEqual(opencodeKeys(row({ opencodeKind: "mcp" }), undefined), []);
  });
});

describe("flat copies of rows are what the tabs compare", () => {
  test("rows with OpenCode differ from rows without it only by the OpenCode additions", () => {
    const base = flat(ruleRows(dataWith()));
    const more = flat(ruleRows(dataWith({ opencode })));
    assert.equal(base.length, more.length);
    assert.ok(base.every((row, i) => row.id === more[i].id));
  });
});

// The Ink app on a throwaway home: <home>/.config/opencode is the OpenCode folder (no XDG_CONFIG_HOME in the test paths).
describe("the O key in the app", () => {
  let ui: ReturnType<typeof createUi>;
  afterEach(() => ui?.stop());

  type Fx = Parameters<
    NonNullable<Parameters<typeof createUi>[0]>["setup"] & {}
  >[0];
  const write = (file: string, text: string) => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  };
  const ocHome = (fx: Fx) => join(fx.home, ".config", "opencode");
  const open = async (withOpenCode: boolean) => {
    ui = createUi({
      personal: ["notes"],
      setup: (fx) => {
        write(
          join(fx.configDir, ".claude.json"),
          `${JSON.stringify({
            mcpServers: {
              userdemo: {
                type: "stdio",
                command: "echo",
                args: ["hi"],
                env: { TOKEN: "${DEMO_TOKEN}" },
              },
            },
          })}\n`
        );
        if (withOpenCode) {
          mkdirSync(ocHome(fx), { recursive: true });
        }
      },
    });
    await ui.ready();
  };

  test("MCP: O previews, y writes opencode.json with {env:...}, the cell becomes Shared", async () => {
    await open(true);
    await ui.press("2");
    await ui.until(/userdemo/);
    await ui.moveTo(/^>.*userdemo/);
    await ui.until(/userdemo.*Not shared/);
    await ui.until(/O (OC )?share/);
    await ui.press("O");
    await ui.until(
      /Share the MCP server userdemo with OpenCode for all projects \(preview\)/
    );
    assert.ok(!existsSync(join(ocHome(ui.fx), "opencode.json")));
    await ui.press("y");
    await ui.until(/Shared the MCP server userdemo with OpenCode/);
    const text = readFileSync(join(ocHome(ui.fx), "opencode.json"), "utf8");
    assert.match(text, /\{env:DEMO_TOKEN\}/);
    assert.doesNotMatch(text, /\$\{DEMO_TOKEN\}/);
    await ui.until(/userdemo.*Shared/);
    await ui.until(/O (OC )?unshare/);
  });

  test("Skills: O on a user skill says it is native and writes nothing", async () => {
    await open(true);
    await ui.until(/notes/);
    await ui.moveTo(/^>.*notes/);
    await ui.press("O");
    await ui.until(/Loaded by OpenCode already/);
    assert.doesNotMatch(stripAnsi(ui.frame()!), /\(preview\)/);
    assert.deepEqual(existsSync(join(ocHome(ui.fx), "opencode.json")), false);
  });

  test("help lists O on the four tabs only when OpenCode is shown", () => {
    const text = (tab: number, on: boolean) =>
      helpKeys(tab, false, on).flat().join(" ");
    for (const tab of [0, 1, 4, 5]) {
      assert.match(text(tab, true), /share or stop sharing with OpenCode/);
      assert.doesNotMatch(text(tab, false), /OpenCode/);
    }
    for (const tab of [2, 3, 6, 7, 8]) {
      assert.doesNotMatch(text(tab, true), /OpenCode/);
    }
  });

  test("without an OpenCode folder O does nothing and no footer or help line mentions it", async () => {
    await open(false);
    await ui.press("2");
    await ui.until(/userdemo/);
    await ui.moveTo(/^>.*userdemo/);
    await ui.press("O");
    assert.doesNotMatch(stripAnsi(ui.frame()!), /OpenCode|O share|preview/);
    await ui.press("?");
    await ui.until(/Keys \(\? or esc to close\)/);
    assert.doesNotMatch(stripAnsi(ui.frame()!), /OpenCode/);
    assert.ok(!existsSync(join(ui.fx.home, ".config", "opencode")));
  });
});
