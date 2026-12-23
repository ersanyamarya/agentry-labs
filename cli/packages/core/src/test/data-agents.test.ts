import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, test } from "vitest";
import { createReconcile } from "../agents-reconcile.js";
import { createData } from "../data.js";
import { createPaths } from "../paths.js";

// The facade brings Copilot and OpenCode along with every Claude mutation (agents-reconcile.ts withAgents).
let root: string;
let home: string;
let claude: string;
let repo: string;

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "agentry-data-agents-")));
  assert.ok(
    !root.startsWith(realpathSync(homedir())),
    "TMPDIR must be outside the home directory"
  );
  home = join(root, "home");
  claude = join(home, ".claude");
  repo = join(home, "ws", "repo");
  mkdirSync(repo, { recursive: true });
  mkdirSync(claude, { recursive: true });
  execFileSync("git", ["init", "-q"], { cwd: repo });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const write = (target: string, content: string) => {
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
};
const env = () => ({
  AGENTRY_HOME: home,
  CLAUDE_CONFIG_DIR: claude,
  COPILOT_HOME: "",
  XDG_CONFIG_HOME: join(root, "xdg"),
});
const makePaths = (dir: string) => createPaths({ env: env(), cwd: dir });
const data = () => createData({ makePaths });
const withCopilot = () =>
  mkdirSync(join(home, ".copilot"), { recursive: true });
const skill = (dir: string, name: string) =>
  write(join(dir, name, "SKILL.md"), `---\nname: ${name}\n---\nbody\n`);
const copilotSkill = (name: string) => join(home, ".copilot", "skills", name);
// Make the agents match Claude now, as `agentry sync --yes` would.
const sync = async () => {
  const reconcile = createReconcile(makePaths(repo), {
    out: () => undefined,
    err: () => undefined,
  });
  await reconcile.apply(await reconcile.plan({ scope: "all" }), { yes: true });
};

describe("load().otherAgents", () => {
  test("lists present agents only, with how many items differ", async () => {
    skill(join(claude, "skills"), "mine");
    assert.deepEqual(data().load(repo).otherAgents, []);

    withCopilot();
    assert.deepEqual(data().load(repo).otherAgents, [
      { name: "copilot", label: "Copilot", differ: 1, left: 0 },
    ]);

    mkdirSync(join(root, "xdg", "opencode"), { recursive: true });
    await sync();
    assert.deepEqual(data().load(repo).otherAgents, [
      { name: "copilot", label: "Copilot", differ: 0, left: 0 },
      { name: "opencode", label: "OpenCode", differ: 0, left: 0 },
    ]);
  });
});

describe("shelf and skill moves", () => {
  test("toggleShelf with global links the skill for Copilot; project scope does not", async () => {
    withCopilot();
    skill(join(claude, "skill-shelf", "grp"), "review");
    const project = await data().toggleShelf({
      dir: repo,
      target: "grp/review",
      on: true,
    });
    assert.equal(project.ok, true, project.message);
    assert.ok(!existsSync(copilotSkill("review")));

    const global = await data().toggleShelf({
      dir: repo,
      target: "grp/review",
      on: true,
      global: true,
    });
    assert.equal(global.ok, true, global.message);
    assert.ok(existsSync(copilotSkill("review")));

    const off = await data().toggleShelf({
      dir: repo,
      target: "grp/review",
      on: false,
      global: true,
    });
    assert.equal(off.ok, true, off.message);
    assert.ok(!existsSync(copilotSkill("review")));
  });

  test("promoteSkill previews the Copilot link, applying it writes the link", async () => {
    withCopilot();
    skill(join(repo, ".claude", "skills"), "mine");
    const preview = await data().promoteSkill({
      dir: repo,
      skill: "mine",
      dryRun: true,
    });
    assert.equal(preview.ok, true);
    assert.match(preview.text, /Copilot: link skill mine/);
    assert.ok(!existsSync(copilotSkill("mine")));

    const applied = await data().promoteSkill({ dir: repo, skill: "mine" });
    assert.equal(applied.ok, true, applied.text);
    assert.ok(existsSync(copilotSkill("mine")));
  });

  test("without an agent folder the text has no agent lines", async () => {
    skill(join(repo, ".claude", "skills"), "mine");
    const preview = await data().promoteSkill({
      dir: repo,
      skill: "mine",
      dryRun: true,
    });
    assert.doesNotMatch(preview.text, /Copilot|OpenCode/);
  });
});

describe("rules and MCP servers", () => {
  test("removeRule takes the Copilot instructions copy with it", async () => {
    withCopilot();
    write(join(claude, "rules", "style.md"), "# Style\n");
    await sync();
    const copy = join(
      home,
      ".copilot",
      "instructions",
      "style.instructions.md"
    );
    assert.ok(existsSync(copy));

    const preview = await data().removeRule({
      dir: repo,
      target: "style.md",
      dryRun: true,
    });
    assert.match(preview.text, /Copilot: remove rule style/);
    assert.ok(existsSync(copy));

    const applied = await data().removeRule({ dir: repo, target: "style.md" });
    assert.equal(applied.ok, true, applied.text);
    assert.ok(!existsSync(copy));
  });

  test("previewMcp and previewMcpRemove list the agent removals", async () => {
    withCopilot();
    write(
      join(claude, ".claude.json"),
      JSON.stringify({
        mcpServers: { demo: { type: "stdio", command: "echo", args: ["hi"] } },
      })
    );
    await sync();

    const off = await data().previewMcp({
      dir: repo,
      name: "demo",
      enable: false,
    });
    assert.match(off.text, /Copilot: remove MCP server demo/);
    const gone = await data().previewMcpRemove({ dir: repo, name: "demo" });
    assert.match(gone.text, /Copilot: remove MCP server demo/);
  });

  test("previewMcpAdd at project scope lists nothing for the agents", async () => {
    withCopilot();
    const preview = await data().previewMcpAdd({
      dir: repo,
      name: "projsrv",
      command: "npx",
      scope: "project",
    });
    assert.doesNotMatch(preview.text, /Copilot/);
    const user = await data().previewMcpAdd({
      dir: repo,
      name: "usersrv",
      command: "npx",
    });
    assert.match(user.text, /Copilot: add MCP server usersrv/);
  });
});

describe("applyFix and applyUndo", () => {
  test("a fix that removes a global skill unlinks it for Copilot, undo links it again", async () => {
    withCopilot();
    skill(join(claude, "skill-shelf", "grp"), "twin");
    skill(join(claude, "skills"), "twin");
    await sync();
    assert.ok(existsSync(copilotSkill("twin")));

    const [finding] = data()
      .load(repo)
      .doctor.findings.filter((one) => one.id === "shelf-duplicate");
    assert.ok(finding, "doctor reports the duplicate");
    const fixed = await data().applyFix({ dir: repo, finding });
    assert.equal(fixed.ok, true, fixed.text);
    assert.match(fixed.text, /Copilot: unlink skill twin/);
    assert.ok(!existsSync(copilotSkill("twin")));

    const undone = await data().applyUndo({ dir: repo });
    assert.equal(undone.ok, true, undone.text);
    assert.ok(existsSync(copilotSkill("twin")));
  });
});
