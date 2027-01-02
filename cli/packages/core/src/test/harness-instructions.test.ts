import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, test } from "vitest";
import { agentsStatus, withAgents } from "../agents-reconcile.js";
import { createDoctor } from "../doctor.js";
import { createFix } from "../fix.js";
import { createFixUndo, loadSets } from "../fix-undo.js";
import { createHarnesses } from "../harness-detect.js";
import { harnessSummary } from "../harness-summary.js";
import { createHarnessToggle } from "../harness-toggle.js";
import { HARNESSES } from "../harnesses.js";
import { createPaths, type Paths } from "../paths.js";
import { createSyncCommand } from "../sync-command.js";

let root: string;
let home: string;
let paths: Paths;
let lines: string[];

const at = (...parts: string[]) => join(home, ...parts);
const put = (path: string, text: string) => {
  mkdirSync(dirname(at(path)), { recursive: true });
  writeFileSync(at(path), text);
};
const get = (path: string) => readFileSync(at(path), "utf8");
const io = () => ({
  out: (text: string) => lines.push(text),
  err: (text: string) => lines.push(text),
  isTTY: () => false,
});
const turn = (on: boolean, name = "codex", args = {}) =>
  createHarnessToggle(paths, io()).run({
    on,
    names: [name],
    path: home,
    yes: true,
    ...args,
  });
const sync = (args = {}) =>
  createSyncCommand(paths, io()).run({ path: home, yes: true, ...args });
const said = (text: RegExp) => assert.match(lines.join("\n"), text);
const file = ".codex/AGENTS.md";

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "agentry-instr-")));
  home = join(root, "home");
  mkdirSync(home);
  paths = createPaths({ cwd: home, env: { AGENTRY_HOME: home } });
  lines = [];
  put(".claude/CLAUDE.md", "# Mine\n\nAlways do X.\n");
  put(".claude/rules/b.md", "Rule B.\n");
  put(
    ".claude/rules/a.md",
    '---\npaths:\n  - "**/*.ts"\n  - src/*.js\n---\n\nRule A.\n'
  );
  mkdirSync(at(".codex"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("the section", () => {
  test("holds CLAUDE.md, then the rules; one for some files says which", async () => {
    assert.equal(await turn(true), 0);
    const text = get(file);
    assert.match(
      text,
      /^<!-- agentry:start.*\n\n# Mine\n\nAlways do X\.\n\nOnly for files matching \*\*\/\*\.ts, src\/\*\.js:\n\nRule A\.\n\nRule B\.\n\n<!-- agentry:end -->\n$/
    );
    const codex = createHarnesses(paths, { env: {} })
      .entries(home)
      .find(({ id }) => id === "codex");
    assert.deepEqual(codex?.instructions, { shared: 3, total: 3 });
  });

  for (const [what, before] of [
    ["text", "My own notes.\n"],
    ["text without a last newline", "My own notes."],
    ["Windows line ends", "one\r\ntwo\r\n"],
    ["blank lines at the end", "one\n\n\n"],
  ] as const) {
    test(`a file with ${what} is byte for byte the same after off, also after a sync`, async () => {
      put(file, before);
      await turn(true);
      assert.ok(get(file).startsWith(before));
      put(".claude/rules/c.md", "Rule C.\n");
      await sync();
      assert.match(get(file), /Rule C\./);
      assert.ok(get(file).startsWith(before));
      await turn(false);
      assert.equal(get(file), before);
    });
  }

  test("text added around it later stays; a file agentry made is deleted when nothing is left", async () => {
    await turn(true);
    writeFileSync(at(file), `Before.\n${get(file)}After.\n`);
    put(".claude/rules/b.md", "Rule B2.\n");
    await sync();
    assert.match(
      get(file),
      /^Before\.\n<!-- agentry:start[\s\S]*Rule B2\.[\s\S]*agentry:end -->\nAfter\.\n$/
    );
    await turn(false);
    assert.equal(get(file), "Before.\nAfter.\n");
    rmSync(at(file));
    await turn(true);
    await turn(false);
    assert.equal(existsSync(at(file)), false);
  });

  test("undoing its backup set brings the old bytes back", async () => {
    put(file, "My own notes.");
    await turn(true);
    const undo = createFixUndo(paths, io());
    const newest = loadSets(paths).at(-1)?.name as string;
    assert.equal(await undo.run({ yes: true, timestamp: newest }), 0);
    assert.equal(get(file), "My own notes.");
  });
});

describe("staying out of the way", () => {
  test("an edited section is left alone, and --replace takes Claude's again", async () => {
    await turn(true);
    writeFileSync(at(file), get(file).replace("Rule B.", "My B."));
    put(".claude/rules/c.md", "Rule C.\n");
    lines = [];
    await sync();
    said(
      /Codex: left instructions\/AGENTS\.md alone: The section agentry wrote was edited/
    );
    assert.match(get(file), /My B\./);
    assert.equal(agentsStatus(paths, home)[0]?.left, 1);
    assert.equal(await sync({ replace: ["instructions/AGENTS.md"] }), 0);
    assert.match(get(file), /Rule B\.[\s\S]*Rule C\./);
    assert.equal(agentsStatus(paths, home)[0]?.left, 0);
  });

  test("a lost end marker is never guessed at", async () => {
    await turn(true);
    const broken = get(file).replace("<!-- agentry:end -->", "");
    writeFileSync(at(file), broken);
    await sync();
    assert.equal(await sync({ replace: ["instructions/AGENTS.md"] }), 1);
    said(/A section marker in ~\/\.codex\/AGENTS\.md is missing/);
    assert.equal(get(file), broken);
  });

  test("a file that is a link to Claude's own CLAUDE.md is never written to", async () => {
    symlinkSync(at(".claude/CLAUDE.md"), at(file));
    await turn(true);
    await sync();
    await turn(false);
    assert.equal(get(".claude/CLAUDE.md"), "# Mine\n\nAlways do X.\n");
  });

  test("a preview writes nothing, and the section goes when Claude has no instructions left", async () => {
    await turn(true, "codex", { yes: false, dryRun: true });
    said(/Codex: write instructions ~\/\.codex\/AGENTS\.md/);
    assert.equal(existsSync(at(file)), false);
    await turn(true);
    rmSync(at(".claude/CLAUDE.md"));
    rmSync(at(".claude/rules"), { recursive: true });
    await sync();
    assert.equal(existsSync(at(file)), false);
  });

  test("a rule change made through agentry updates it, and its preview says so", async () => {
    await turn(true);
    const scope = [
      { kind: "rule" as const, name: "b", after: "absent" as const },
    ];
    lines = [];
    await withAgents(paths, scope, () => 0, {
      ...io(),
      dryRun: true,
      path: home,
    });
    said(/Codex: refresh instructions AGENTS\.md/);
    await withAgents(
      paths,
      scope,
      () => {
        rmSync(at(".claude/rules/b.md"));
        return 0;
      },
      { ...io(), path: home }
    );
    assert.doesNotMatch(get(file), /Rule B\./);
  });
});

describe("which file", () => {
  test("Codex with an AGENTS.override.md is warned about, in on and in doctor", async () => {
    put(".codex/AGENTS.override.md", "mine wins\n");
    await turn(true);
    said(/Codex reads ~\/\.codex\/AGENTS\.override\.md instead/);
    const ids = () =>
      createDoctor(paths, io())
        .collect(home)
        .findings.map(({ id }) => id);
    assert.ok(ids().includes("instructions-overridden"));
    put(".codex/AGENTS.override.md", "\n");
    assert.ok(!ids().includes("instructions-overridden"));
  });

  test("no two harnesses write the same file, and Cursor says where its instructions are", () => {
    const files = HARNESSES.flatMap((item) => item.instructions ?? []);
    assert.equal(new Set(files).size, files.length);
    mkdirSync(at(".cursor"));
    const cursor = createHarnesses(paths, { env: {} })
      .entries(home)
      .find(({ id }) => id === "cursor");
    assert.match(
      cursor ? harnessSummary(cursor) : "",
      /set in its own settings/
    );
  });
});

describe("agents that read Claude's files", () => {
  test("Crush reads the skills itself, so it gets the instructions and no links", async () => {
    put(".claude/skills/one/SKILL.md", "---\nname: one\n---\n");
    mkdirSync(at(".config/crush"), { recursive: true });
    assert.equal(await turn(true, "crush"), 0);
    assert.match(get(".config/crush/CRUSH.md"), /Always do X\./);
    assert.ok(!existsSync(at(".agents/skills/one")));
    assert.equal(await turn(false, "crush"), 0);
    assert.ok(!existsSync(at(".config/crush/CRUSH.md")));
  });

  test("Devin reads CLAUDE.md too, so it cannot be turned on and gets no second copy", async () => {
    mkdirSync(at(".config/devin"), { recursive: true });
    assert.equal(await turn(true, "devin"), 1);
    said(/reads your Claude setup by itself/);
    assert.ok(!existsSync(at(".config/devin/AGENTS.md")));
    const devin = createHarnesses(paths, { env: {} })
      .entries(home)
      .find(({ id }) => id === "devin");
    assert.match(
      devin ? harnessSummary(devin) : "",
      /^reads Claude's skills, reads Claude's CLAUDE\.md, /
    );
  });

  test("no harness that reads CLAUDE.md itself has a file to write it to", () => {
    for (const item of HARNESSES) {
      assert.ok(!(item.readsClaudeInstructions && item.instructions), item.id);
    }
  });
});

describe("repo-agents-md", () => {
  const repo = () => at("repo");
  const doctor = () => createDoctor(paths, io());
  const fix = (args = {}) =>
    createFix(paths, { ...io(), doctor }).run({
      path: repo(),
      yes: true,
      ...args,
    });
  const asked = {
    asked: true,
    include: ({ id }: { id: string }) => id === "repo-agents-md",
  };
  const found = () =>
    doctor()
      .collect(repo())
      .findings.some(({ id }) => id === "repo-agents-md");

  test("is advice only while an agent is on, and only a fix asked for by name moves the text", async () => {
    const text = "# Repo\r\nno last newline";
    put("repo/CLAUDE.md", text);
    assert.equal(found(), false);
    await turn(true);
    assert.equal(found(), true);
    await fix();
    assert.equal(get("repo/CLAUDE.md"), text);
    assert.equal(await fix(asked), 0);
    assert.equal(get("repo/AGENTS.md"), text);
    assert.equal(get("repo/CLAUDE.md"), "@AGENTS.md\n");
    assert.equal(found(), false);
    assert.equal(await createFixUndo(paths, io()).run({ yes: true }), 0);
    assert.equal(get("repo/CLAUDE.md"), text);
    assert.equal(existsSync(at("repo/AGENTS.md")), false);
  });
});
