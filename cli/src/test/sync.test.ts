import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, test } from "vitest";
import { createFixture, type Fixture } from "./helpers/fixture.js";

const SECRET = "sk-supersecretvalue1234567890";

let fx: Fixture;
let env: NodeJS.ProcessEnv;

const put = (file: string, content: string) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
};
const oc = () => join(fx.root, "xdg", "opencode");
const agentFile = () => join(oc(), "agents", "helper.md");
const configFile = () => join(oc(), "opencode.jsonc");
const claudeAgent = (body: string) =>
  put(
    join(fx.configDir, "agents", "helper.md"),
    `---\nname: helper\ndescription: Helps out\n---\n${body}\n`
  );
const sync = (args: string[], extra: NodeJS.ProcessEnv = {}) =>
  fx.run(["sync", ...args], { env: { ...env, ...extra } });
const run = (args: string[]) => fx.run(args, { env });

// Every file under a folder, as path -> bytes, to compare before and after.
const snapshot = (dir: string): Record<string, string> => {
  const found: Record<string, string> = {};
  const walk = (current: string) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) {
        walk(path);
      } else {
        found[path] = readFileSync(path, "utf8");
      }
    }
  };
  if (existsSync(dir)) {
    walk(dir);
  }
  return found;
};

beforeEach(() => {
  fx = createFixture();
  // A fake pgrep so a Copilot running on the host never interferes.
  const bin = join(fx.root, "fakebin");
  put(join(bin, "pgrep"), "#!/bin/sh\nexit 1\n");
  chmodSync(join(bin, "pgrep"), 0o755);
  env = {
    XDG_CONFIG_HOME: join(fx.root, "xdg"),
    PATH: `${bin}:${process.env.PATH}`,
  };
  put(configFile(), `{\n  "mcp": { "servers": {} }\n}\n`);
  claudeAgent("Do the thing.");
  put(join(fx.configDir, "rules", "demo-rule.md"), "---\npaths: src/**\n---\n");
  put(
    join(fx.configDir, ".claude.json"),
    JSON.stringify({
      mcpServers: {
        secretive: {
          type: "stdio",
          command: "x",
          env: { API_KEY: SECRET },
        },
      },
    })
  );
});
afterEach(() => fx.cleanup());

// Everything Claude has, shared with OpenCode (the only agent present in this fixture).
const shareBoth = () => {
  const result = run(["sync", "--yes"]);
  assert.equal(result.status, 0, result.stdout + result.stderr);
};

describe("agentry sync", () => {
  test("a dry run lists an outdated agent and writes nothing", () => {
    shareBoth();
    claudeAgent("Do the thing differently.");
    const before = snapshot(fx.root);
    const result = sync(["--dry-run"]);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /helper/);
    assert.deepEqual(snapshot(fx.root), before);
  });

  test("--yes rewrites an outdated agent and fix --undo restores the previous file", () => {
    shareBoth();
    const old = readFileSync(agentFile(), "utf8");
    claudeAgent("Do the thing differently.");
    const result = sync(["--yes"]);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    const fresh = readFileSync(agentFile(), "utf8");
    assert.match(fresh, /differently/);
    assert.notEqual(fresh, old);
    // The refresh is two backup sets (unshare, then share): undo both.
    const sets = readdirSync(join(fx.configDir, "backups/agentry")).sort();
    for (const set of [sets.at(-1), sets.at(-2)]) {
      const undo = run(["fix", "--undo", set as string, "--yes"]);
      assert.equal(undo.status, 0, undo.stdout + undo.stderr);
    }
    assert.equal(readFileSync(agentFile(), "utf8"), old);
  });

  test("a deleted Claude rule has its instructions entry removed", () => {
    shareBoth();
    assert.match(readFileSync(configFile(), "utf8"), /demo-rule\.md/);
    rmSync(join(fx.configDir, "rules", "demo-rule.md"));
    const result = sync(["--yes"]);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.doesNotMatch(readFileSync(configFile(), "utf8"), /demo-rule\.md/);
  });

  test("nothing to sync exits 0", () => {
    shareBoth();
    const result = sync(["--yes"]);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /Nothing to sync/);
  });

  test("--quiet applies without --yes, prints one line, then nothing", () => {
    const first = sync(["--quiet"]);
    assert.equal(first.status, 0, first.stdout + first.stderr);
    assert.match(first.stdout.trim(), /^agentry sync: \d+ items? synced/);
    assert.equal(first.stdout.trim().split("\n").length, 1);
    assert.match(readFileSync(configFile(), "utf8"), /demo-rule\.md/);
    const again = sync(["--quiet"]);
    assert.equal(again.status, 0);
    assert.equal(again.stdout, "");
    assert.equal(again.stderr, "");
  });

  test("--quiet --dry-run prints nothing and writes nothing", () => {
    const before = snapshot(fx.root);
    const result = sync(["--quiet", "--dry-run"]);
    assert.equal(result.status, 0);
    assert.equal(result.stdout, "");
    assert.deepEqual(snapshot(fx.root), before);
  });

  test("--to is an unknown option and exits 2; so is a stray argument", () => {
    const result = sync(["--to", "opencode"]);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /--to/);
    assert.equal(sync(["extra"]).status, 2);
  });

  test("shares unshared items, and a second run has nothing to do", () => {
    const result = sync(["--yes"]);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /OpenCode: write agent helper/);
    assert.match(readFileSync(agentFile(), "utf8"), /Do the thing/);
    assert.match(readFileSync(configFile(), "utf8"), /demo-rule\.md/);
    const again = sync(["--yes"]);
    assert.equal(again.status, 0, again.stdout + again.stderr);
    assert.match(again.stdout, /Nothing to sync/);
  });

  test("--json without --yes or --dry-run exits 2", () => {
    const result = sync(["--json"]);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /--json needs --yes or --dry-run/);
  });

  test("--json --dry-run parses and carries no secret", () => {
    shareBoth();
    claudeAgent("Do the thing differently.");
    const result = sync(["--json", "--dry-run"]);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    const body = JSON.parse(result.stdout);
    assert.equal(body.dryRun, true);
    assert.ok(Array.isArray(body.targets));
    assert.doesNotMatch(result.stdout + result.stderr, new RegExp(SECRET));
  });
});
