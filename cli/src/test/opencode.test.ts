import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { parseJsonc } from "@agentry/core/jsonc-edit";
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
    assert.equal(opencode(["frobnicate"], withConfig()).status, 2);
    assert.equal(opencode(["status", "extra"], withConfig()).status, 2);
    assert.equal(opencode(["share"], withConfig()).status, 2);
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

describe("agentry opencode share", () => {
  const shareConfig = () => {
    const xdg = join(fx.root, "xdg");
    put(
      join(xdg, "opencode", "opencode.jsonc"),
      `{
  // a comment agentry keeps
  "mcp": { "servers": {} }
}
`
    );
    return xdg;
  };

  test("shares an MCP server, reports it, and unshare restores the bytes", () => {
    const xdg = shareConfig();
    const env = { XDG_CONFIG_HOME: xdg };
    const file = join(xdg, "opencode", "opencode.jsonc");
    const before = readFileSync(file, "utf8");
    const shared = opencode(
      ["share", "missing", "--kind", "mcp", "--yes"],
      env
    );
    assert.equal(shared.status, 0, shared.stderr);
    assert.match(shared.stdout, /Shared the MCP server missing/);
    const text = readFileSync(file, "utf8");
    assert.match(text, /"missing"/);
    assert.match(text, /\/\/ a comment agentry keeps/);
    assert.deepEqual(
      (parseJsonc(text) as { mcp: { servers: Record<string, unknown> } }).mcp
        .servers.missing,
      { type: "local", command: ["y"] }
    );
    const state = JSON.parse(opencode(["status", "--json"], env).stdout);
    assert.equal(
      state.items.find(
        (item: { kind: string; name: string }) =>
          item.kind === "mcp" && item.name === "missing"
      ).state,
      "shared"
    );
    const un = opencode(["unshare", "missing", "--yes"], env);
    assert.equal(un.status, 0, un.stderr);
    assert.equal(readFileSync(file, "utf8"), before);
  });

  test("a preview writes nothing", () => {
    const xdg = shareConfig();
    const file = join(xdg, "opencode", "opencode.jsonc");
    const before = readFileSync(file, "utf8");
    const result = opencode(["share", "missing", "--dry-run"], {
      XDG_CONFIG_HOME: xdg,
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(file, "utf8"), before);
    assert.match(result.stdout, /share the MCP server missing/);
  });

  test("--json needs --yes or --dry-run", () => {
    const result = opencode(["share", "missing", "--json"], {
      XDG_CONFIG_HOME: shareConfig(),
    });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /--json needs --yes or --dry-run/);
  });

  test("the JSON output carries the action and result", () => {
    const xdg = shareConfig();
    const result = opencode(
      ["share", "missing", "--kind", "mcp", "--yes", "--json"],
      { XDG_CONFIG_HOME: xdg }
    );
    assert.equal(result.status, 0, result.stderr);
    const body = JSON.parse(result.stdout);
    assert.equal(body.action, "share");
    assert.equal(body.ok, true);
    assert.equal(body.kind, "mcp");
    assert.equal(body.name, "missing");
    assert.ok(body.output.some((line: string) => line.includes("Shared")));
  });

  test("rejects --kind other than mcp and --yes with --dry-run", () => {
    const xdg = shareConfig();
    assert.equal(
      opencode(["share", "missing", "--kind", "skill", "--yes"], {
        XDG_CONFIG_HOME: xdg,
      }).status,
      2
    );
    assert.equal(
      opencode(["share", "missing", "--yes", "--dry-run"], {
        XDG_CONFIG_HOME: xdg,
      }).status,
      2
    );
  });

  test("refuses a server that is not in Claude's user servers", () => {
    const result = opencode(["share", "absent", "--yes"], {
      XDG_CONFIG_HOME: shareConfig(),
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /No MCP server absent/);
  });

  test("unshare of an unshared server is a no-op", () => {
    const result = opencode(["unshare", "missing", "--yes"], {
      XDG_CONFIG_HOME: shareConfig(),
    });
    assert.equal(result.status, 0);
    assert.match(result.stdout, /not shared/);
  });
});
