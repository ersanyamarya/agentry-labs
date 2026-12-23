import assert from "node:assert/strict";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "vitest";
import { createHarnesses } from "../harness-detect.js";
import { harnessSummary } from "../harness-summary.js";
import { HARNESSES } from "../harnesses.js";
import { createPaths } from "../paths.js";

let root: string;
let home: string;
let bin: string;

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "agentry-harness-")));
  home = join(root, "home");
  bin = join(root, "bin");
  mkdirSync(home);
  mkdirSync(bin);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const dir = (...parts: string[]) =>
  mkdirSync(join(home, ...parts), { recursive: true });
const command = (name: string) => {
  // A command that would fail loudly if anything ran it.
  writeFileSync(join(bin, name), `#!/bin/sh\ntouch "${root}/ran"\n`);
  chmodSync(join(bin, name), 0o755);
};
const skill = (folder: string, name: string) => {
  dir(folder, name);
  writeFileSync(join(home, folder, name, "SKILL.md"), "---\nname: x\n---\n");
};
const env = (extra: NodeJS.ProcessEnv = {}) => ({
  AGENTRY_HOME: home,
  PATH: bin,
  ...extra,
});
const find = (extra: NodeJS.ProcessEnv = {}) => {
  const paths = createPaths({ cwd: home, env: env(extra) });
  return createHarnesses(paths, { env: env(extra) }).entries(home);
};
const byId = (id: string, extra?: NodeJS.ProcessEnv) =>
  find(extra).find((item) => item.id === id);

describe("the harness table", () => {
  test("ids are unique and every path is home- or config-relative", () => {
    assert.equal(new Set(HARNESSES.map(({ id }) => id)).size, HARNESSES.length);
    for (const { id, folders, instructions, skills } of HARNESSES) {
      assert.ok(folders.length > 0, id);
      for (const path of [
        ...folders,
        ...skills,
        ...(instructions ? [instructions] : []),
      ]) {
        assert.match(path, /^(~|\$config)\/\S/, id);
      }
    }
  });
});

describe("what is installed", () => {
  test("a command, an app or an extension is; a folder alone is only settings; nothing is not listed", () => {
    assert.deepEqual(find(), []);
    dir(".codex");
    dir(".cline");
    dir(".vscode", "extensions", "saoudrizwan.claude-dev-4.1.0");
    dir("Applications", "Cursor.app");
    command("crush");
    const states = Object.fromEntries(
      find().map(({ id, state }) => [id, state])
    );
    assert.deepEqual(states, {
      cline: "installed",
      crush: "installed",
      cursor: "installed",
      codex: "settings",
    });
    command("codex");
    assert.equal(byId("codex")?.state, "installed");
    assert.equal(readdirSync(root).includes("ran"), false);
  });

  test("an extension whose id only starts the same does not count", () => {
    dir(".copilot");
    dir(".vscode", "extensions", "github.copilot-other-1.0.0");
    assert.equal(byId("github-copilot")?.state, "settings");
  });

  test("a command other tools share counts only next to its settings folder", () => {
    command("hermes");
    assert.equal(byId("hermes-agent"), undefined);
    dir(".hermes");
    assert.equal(byId("hermes-agent")?.state, "installed");
  });

  test("a link left behind by an uninstall does not count", () => {
    dir(".codex");
    symlinkSync(join(root, "gone"), join(bin, "codex"));
    assert.equal(byId("codex")?.state, "settings");
  });

  test("a launcher whose program was removed does not count", () => {
    dir(".hermes");
    const program = join(root, "hermes-program");
    writeFileSync(join(bin, "hermes"), `#!/bin/sh\nexec ${program} "$@"\n`);
    assert.equal(byId("hermes-agent")?.state, "settings");
    writeFileSync(program, "");
    assert.equal(byId("hermes-agent")?.state, "installed");
  });

  test("a moved settings folder and a moved XDG folder are followed", () => {
    mkdirSync(join(root, "codex-home"));
    mkdirSync(join(root, "xdg", "goose"), { recursive: true });
    assert.deepEqual(
      byId("codex", { CODEX_HOME: join(root, "codex-home") })?.evidence,
      [join(root, "codex-home")]
    );
    assert.ok(byId("goose", { XDG_CONFIG_HOME: join(root, "xdg") }));
    assert.equal(byId("goose"), undefined);
  });

  test("one agentry has no way to check says so", () => {
    dir(".bob");
    assert.equal(byId("bob")?.checkable, false);
  });
});

describe("what each one gets", () => {
  test("skills are counted by name in the folders it reads", () => {
    skill(".claude/skills", "one");
    skill(".claude/skills", "two");
    skill(".agents/skills", "one");
    skill(".agents/skills", "unrelated");
    dir(".codex");
    dir(".cursor");
    assert.deepEqual(byId("codex")?.skills, { shared: 1, total: 2 });
    assert.deepEqual(byId("cursor")?.skills, { shared: 2, total: 2 });
    assert.equal(byId("cursor")?.readsClaudeSkills, true);
  });

  test("a skill link whose folder is gone does not count", () => {
    skill(".claude/skills", "one");
    dir(".agents", "skills");
    symlinkSync(join(home, "gone"), join(home, ".agents/skills/one"));
    dir(".codex");
    assert.deepEqual(byId("codex")?.skills, { shared: 0, total: 1 });
  });

  test("rules and MCP servers are counted; an agent with no known file for them says null", () => {
    dir(".claude", "rules");
    writeFileSync(join(home, ".claude/rules/a.md"), "A");
    writeFileSync(
      join(home, ".claude.json"),
      JSON.stringify({ mcpServers: { docs: { command: "docs" } } })
    );
    dir(".config", "opencode");
    writeFileSync(
      join(home, ".config/opencode/opencode.json"),
      JSON.stringify({ mcp: { docs: { type: "local", command: ["docs"] } } })
    );
    dir(".codex");
    dir(".config", "zed");
    const item = byId("opencode");
    assert.deepEqual(item?.instructions, { shared: 0, total: 1 });
    assert.deepEqual(item?.mcp, { shared: 1, total: 1 });
    assert.deepEqual(byId("codex")?.mcp, { shared: 0, total: 1 });
    assert.equal(byId("zed")?.mcp, null);
  });

  test("the summary line", () => {
    const base = {
      canTurn: true,
      on: false,
      checkable: true,
      evidence: [],
      id: "x",
      name: "X",
      instructions: null,
      mcp: { shared: 1, total: 3 },
      readsClaudeSkills: false,
      skills: { shared: 2, total: 4 },
      source: false,
      state: "installed" as const,
    };
    assert.equal(
      harnessSummary(base),
      "skills 2 of 4, instructions not shared, MCP servers 1 of 3"
    );
    assert.match(
      harnessSummary({ ...base, readsClaudeSkills: true }),
      /^reads Claude's skills, /
    );
  });
});
