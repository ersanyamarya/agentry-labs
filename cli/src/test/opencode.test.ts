import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, test } from "vitest";
import { createFixture, type Fixture } from "./helpers/fixture.js";

let fx: Fixture;

const put = (file: string, content: string) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
};

beforeEach(() => {
  fx = createFixture();
  put(join(fx.configDir, "CLAUDE.md"), "global\n");
  put(
    join(fx.configDir, "skills", "demo", "SKILL.md"),
    "---\nname: demo\n---\n"
  );
  put(join(fx.configDir, "agents", "helper.md"), "---\nname: helper\n---\n");
  put(join(fx.configDir, "rules", "demo-rule.md"), "---\npaths: src/**\n---\n");
  put(
    join(fx.configDir, ".claude.json"),
    JSON.stringify({
      mcpServers: {
        shared: { type: "stdio", command: "x" },
        missing: { type: "stdio", command: "y" },
      },
    })
  );
});
afterEach(() => fx.cleanup());

const opencode = (args: string[], env: NodeJS.ProcessEnv = {}) =>
  fx.run(["opencode", ...args], { env });

const withConfig = () => {
  const xdg = join(fx.root, "xdg");
  put(
    join(xdg, "opencode", "opencode.jsonc"),
    `{
  "mcp": { "servers": {
    "shared": { "type": "local", "command": ["x"] }
  } }
}`
  );
  return { XDG_CONFIG_HOME: xdg };
};

describe("agentry opencode status", () => {
  test("reports the inventory and each Claude item's state in JSON", () => {
    const env = withConfig();
    const result = opencode(["status", "--json"], env);
    assert.equal(result.status, 0, result.stderr);
    const state = JSON.parse(result.stdout);
    assert.equal(state.home, join(fx.root, "xdg", "opencode"));
    assert.equal(state.shape, "v2");
    assert.equal(
      state.items.find(
        (item: { kind: string; name: string }) =>
          item.kind === "skill" && item.name === "demo"
      ).state,
      "native"
    );
    assert.equal(
      state.items.find(
        (item: { kind: string; name: string }) =>
          item.kind === "agent" && item.name === "helper"
      ).state,
      "notShared"
    );
    assert.equal(
      state.items.find(
        (item: { kind: string; name: string }) =>
          item.kind === "rule" && item.name === "demo-rule"
      ).state,
      "notShared"
    );
    assert.equal(
      state.items.find(
        (item: { kind: string; name: string }) =>
          item.kind === "mcp" && item.name === "shared"
      ).state,
      "other"
    );
    assert.equal(
      state.items.find(
        (item: { kind: string; name: string }) =>
          item.kind === "mcp" && item.name === "missing"
      ).state,
      "notShared"
    );
  });

  test("prints a readable summary", () => {
    const result = opencode(["status"], withConfig());
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /OpenCode: /);
    assert.match(result.stdout, /Instructions \(/);
    assert.match(result.stdout, /MCP servers in OpenCode \(1\):/);
    assert.match(result.stdout, /shared local/);
    assert.match(result.stdout, /skill demo Loaded by OpenCode/);
    assert.match(result.stdout, /Something is already there/);
  });

  test("exits 1 when the OpenCode config directory does not exist", () => {
    const result = opencode(["status"], {
      XDG_CONFIG_HOME: join(fx.root, "none"),
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /OpenCode not found/);
  });

  test("rejects unknown actions and arguments", () => {
    assert.equal(opencode(["share", "x"], withConfig()).status, 2);
    assert.equal(opencode(["status", "extra"], withConfig()).status, 2);
  });

  test("writes nothing", () => {
    const env = withConfig();
    const xdg = env.XDG_CONFIG_HOME as string;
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
    const before = snapshot(xdg);
    const result = opencode(["status", "--json"], env);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(snapshot(xdg), before);
  });
});
