import assert from "node:assert/strict";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "vitest";
import { agentsStatus, createReconcile } from "../agents-reconcile.js";
import { readChoices } from "../harness-choices.js";
import { createHarnessToggle } from "../harness-toggle.js";
import { createPaths, type Paths } from "../paths.js";
import { createSyncCommand } from "../sync-command.js";

let root: string;
let home: string;
let paths: Paths;
let lines: string[];

const dir = (...parts: string[]) =>
  mkdirSync(join(home, ...parts), { recursive: true });
const at = (...parts: string[]) => join(home, ...parts);
const skill = (folder: string, name: string, text = name) => {
  dir(folder, name);
  writeFileSync(
    at(folder, name, "SKILL.md"),
    `---\nname: ${name}\ndescription: ${text}\n---\n`
  );
};
const io = () => ({
  out: (text: string) => lines.push(text),
  err: (text: string) => lines.push(text),
  isTTY: () => false,
});
const turn = (on: boolean, names: string[], args = {}) =>
  createHarnessToggle(paths, io()).run({
    on,
    names,
    path: home,
    yes: true,
    ...args,
  });
const sync = (args = {}) =>
  createSyncCommand(paths, io()).run({ path: home, yes: true, ...args });
const said = (text: RegExp) => assert.match(lines.join("\n"), text);

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "agentry-toggle-")));
  home = join(root, "home");
  mkdirSync(home);
  paths = createPaths({ cwd: home, env: { AGENTRY_HOME: home } });
  lines = [];
  skill(".claude/skills", "one");
  skill(".claude/skills", "two");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("harness on and off", () => {
  test("on links every Claude skill into ~/.agents/skills, sync keeps it in step, off takes the links back", async () => {
    dir(".codex");
    assert.equal(await turn(true, ["codex"]), 0);
    assert.equal(
      readlinkSync(at(".agents/skills/one")),
      at(".claude/skills/one")
    );
    assert.deepEqual(readChoices(paths).on, ["codex"]);
    assert.deepEqual(agentsStatus(paths, home), [
      { name: "turned-on", label: "Codex", differ: 0, left: 0 },
    ]);

    skill(".claude/skills", "three");
    rmSync(at(".claude/skills/one"), { recursive: true });
    assert.equal(agentsStatus(paths, home)[0]?.differ, 2);
    assert.equal(await sync(), 0);
    said(/Codex: link skill three/);
    said(/Codex: unlink skill one/);
    assert.deepEqual(readdirSync(at(".agents/skills")).sort(), [
      "three",
      "two",
    ]);
    assert.equal(agentsStatus(paths, home)[0]?.differ, 0);

    assert.equal(await turn(false, ["codex"]), 0);
    assert.deepEqual(readdirSync(at(".agents/skills")), []);
    assert.deepEqual(readChoices(paths).on, []);
    assert.ok(existsSync(at(".claude/skills/two/SKILL.md")));
  });

  test("a preview, and a run without a terminal or --yes, write nothing", async () => {
    dir(".codex");
    assert.equal(await turn(true, ["codex"], { yes: false, dryRun: true }), 0);
    assert.equal(await turn(true, ["codex"], { yes: false }), 0);
    said(/Codex: link skill one/);
    said(/Re-run with --yes/);
    assert.equal(existsSync(at(".agents")), false);
    assert.equal(existsSync(paths.harnessChoices), false);
  });

  test("the links stay while another agent that is on reads the same folder", async () => {
    dir(".codex");
    dir(".cline");
    await turn(true, ["codex", "cline"]);
    assert.equal(agentsStatus(paths, home).length, 1);
    await turn(false, ["codex"]);
    said(/Codex: the links stay/);
    assert.equal(readdirSync(at(".agents/skills")).length, 2);
    await turn(false, ["cline"]);
    assert.equal(readdirSync(at(".agents/skills")).length, 0);
  });

  test("one with its own skill folder gets the links there, and one that edits skills says so", async () => {
    dir(".hermes");
    assert.equal(await turn(true, ["hermes"]), 0);
    said(/Hermes Agent can rewrite skills by itself/);
    assert.ok(lstatSync(at(".hermes/skills/one")).isSymbolicLink());
    assert.equal(existsSync(at(".agents")), false);
  });

  test("a skill folder that is a link to Claude's is never written to, on or off", async () => {
    dir(".codex");
    dir(".agents");
    symlinkSync(at(".claude/skills"), at(".agents/skills"));
    assert.equal(await turn(true, ["codex"]), 0);
    said(/has every skill already/);
    assert.equal(await sync(), 0);
    assert.equal(await turn(false, ["codex"]), 0);
    assert.deepEqual(readdirSync(at(".claude/skills")).sort(), ["one", "two"]);
    assert.ok(lstatSync(at(".claude/skills/one")).isDirectory());
  });

  test("a folder that became Claude's after the links were made is not touched by off", async () => {
    dir(".codex");
    await turn(true, ["codex"]);
    rmSync(at(".agents/skills"), { recursive: true });
    symlinkSync(at(".claude/skills"), at(".agents/skills"));
    assert.equal(await turn(false, ["codex"]), 0);
    assert.deepEqual(readdirSync(at(".claude/skills")).sort(), ["one", "two"]);
  });

  test("what someone else put there is left alone; their link to the same skill counts as shared", async () => {
    dir(".codex");
    skill(".agents/skills", "one", "someone else's");
    symlinkSync(at(".claude/skills/two"), at(".agents/skills/two"));
    assert.equal(await turn(true, ["codex"]), 0);
    said(/Codex: left skill\/one alone/);
    assert.deepEqual(agentsStatus(paths, home)[0], {
      name: "turned-on",
      label: "Codex",
      differ: 0,
      left: 1,
    });
    await turn(false, ["codex"]);
    assert.deepEqual(readdirSync(at(".agents/skills")).sort(), ["one", "two"]);
  });

  test("refuses what cannot be turned on, and names it does not know", async () => {
    dir(".copilot");
    assert.equal(await turn(true, ["github-copilot"]), 1);
    said(/always on/);
    assert.equal(await turn(true, ["opencode"]), 1);
    said(/OpenCode is always on/);
    assert.equal(await turn(true, ["codex"]), 1);
    said(/Codex was not found/);
    assert.equal(await turn(true, ["nope"]), 2);
    assert.equal(existsSync(paths.harnessChoices), false);
  });

  test("--all turns on the installed ones only", async () => {
    dir(".codex");
    dir("Applications", "Warp.app");
    // Detection reads PATH: keep this machine's own tools (gemini, agy, ...) out.
    const { PATH } = process.env;
    process.env.PATH = "/usr/bin:/bin";
    try {
      await turn(true, [], { all: true });
      assert.deepEqual(readChoices(paths).on, ["warp"]);
      await turn(false, [], { all: true });
      assert.deepEqual(readChoices(paths).on, []);
    } finally {
      process.env.PATH = PATH;
    }
  });
});

describe("items sync leaves alone", () => {
  const server = (command: string) => ({ type: "local", command, args: [] });
  const copilotMcp = () =>
    JSON.parse(readFileSync(at(".copilot/mcp-config.json"), "utf8")).mcpServers;
  beforeEach(() => {
    dir(".copilot");
    writeFileSync(
      at(".claude.json"),
      JSON.stringify({ mcpServers: { docs: { command: "claudes" } } })
    );
    writeFileSync(
      at(".copilot/mcp-config.json"),
      JSON.stringify({ mcpServers: { docs: server("mine") } })
    );
    skill(".copilot/skills", "one", "a real folder");
  });

  test("they are counted apart from what sync changes, and --keep stops the mention", async () => {
    await sync();
    assert.deepEqual(agentsStatus(paths, home), [
      { name: "copilot", label: "Copilot", differ: 0, left: 2 },
    ]);
    assert.equal(await sync({ yes: false, keep: ["mcp/docs"] }), 0);
    assert.equal(agentsStatus(paths, home)[0]?.left, 1);
    lines = [];
    await sync({ yes: false, dryRun: true });
    assert.ok(!lines.join("\n").includes("mcp/docs"));
    said(/left skill\/one alone/);
  });

  test("a copy with the same content is not a difference, until one side changes", async () => {
    skill(".copilot/skills", "one");
    writeFileSync(at(".copilot/skills/one/.DS_Store"), "x");
    writeFileSync(
      at(".copilot/mcp-config.json"),
      JSON.stringify({ mcpServers: {} })
    );
    await sync();
    writeFileSync(paths.copilotShares, "{}"); // as if someone else had written them
    lines = [];
    await sync({ yes: false, dryRun: true });
    assert.ok(!lines.join("\n").includes("left "));
    assert.equal(agentsStatus(paths, home)[0]?.left, 0);
    writeFileSync(at(".copilot/skills/one/notes.md"), "mine");
    assert.equal(agentsStatus(paths, home)[0]?.left, 1);
  });

  test("--replace previews, then puts Claude's version there and keeps the old one", async () => {
    const items = ["copilot:mcp/docs", "skill/one"];
    await sync({ yes: false, dryRun: true, replace: items });
    said(/replace mcp\/docs with Claude's/);
    assert.equal(copilotMcp().docs.command, "mine");

    await sync({ yes: false, keep: ["mcp/docs"] });
    assert.equal(await sync({ replace: items }), 0);
    assert.equal(copilotMcp().docs.command, "claudes");
    assert.ok(lstatSync(at(".copilot/skills/one")).isSymbolicLink());
    assert.deepEqual(readChoices(paths).keep, []);
    const removed = join(paths.backupsDir, "removed");
    const [stamp] = readdirSync(removed);
    assert.match(
      readFileSync(join(removed, stamp as string, "one", "SKILL.md"), "utf8"),
      /a real folder/
    );
    await sync();
    assert.deepEqual(agentsStatus(paths, home)[0], {
      name: "copilot",
      label: "Copilot",
      differ: 0,
      left: 0,
    });
  });

  test("--replace takes nothing away when Claude's version cannot be shared", async () => {
    writeFileSync(
      at(".claude.json"),
      JSON.stringify({ mcpServers: { docs: { type: "ws", url: "ws://x" } } })
    );
    assert.equal(await sync({ replace: ["mcp/docs"] }), 1);
    assert.equal(copilotMcp().docs.command, "mine");
  });

  test("a copy whose Claude original is gone is removed, and an unknown item is refused", async () => {
    dir(".claude", "rules");
    writeFileSync(at(".claude/rules/r.md"), "R");
    await sync();
    const copy = at(".copilot/instructions/r.instructions.md");
    writeFileSync(copy, "edited");
    rmSync(at(".claude/rules/r.md"));
    assert.equal(agentsStatus(paths, home)[0]?.differ, 0);
    assert.equal(await sync({ replace: ["rule/r"] }), 0);
    assert.equal(existsSync(copy), false);
    assert.equal(await sync({ replace: ["rule/nope"] }), 1);
    said(/not something sync leaves alone/);
  });

  test("OpenCode's own MCP entry is replaced too", async () => {
    dir(".config", "opencode");
    const file = at(".config/opencode/opencode.json");
    writeFileSync(
      file,
      JSON.stringify({
        mcp: {
          docs: { type: "local", command: ["mine"] },
          other: { type: "local", command: ["other"] },
        },
      })
    );
    assert.equal(await sync({ replace: ["opencode:mcp/docs"] }), 0);
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")).mcp.docs.command, [
      "claudes",
    ]);
    assert.equal(copilotMcp().docs.command, "mine");
  });

  test("an engine that finds nothing to undo leaves the plan empty", async () => {
    await sync();
    const plan = await createReconcile(paths, { path: home }).current({
      scope: "all",
    });
    assert.deepEqual(plan.agents[0]?.steps, []);
  });
});
