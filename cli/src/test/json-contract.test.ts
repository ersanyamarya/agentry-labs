// The 1.0 JSON contract (cli/README.md, "Stability contract (1.0)"): snapshots the shape of every versioned --json
// document, so renaming, removing or retyping a field fails here. Only keys and value types are compared (plus the
// `version` number), so content churn such as token counts, paths or new findings of a known shape does not.
// An intended shape change: update the contract section, then the snapshot (`npx vitest run --project cli
// json-contract -u`). A removal or rename also bumps `version`.

import assert from "node:assert/strict";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  addPlugin,
  createFixture,
  type Fixture,
  pathWithoutTrail,
} from "./helpers/fixture.js";

type Shape = string | Shape[] | { [key: string]: Shape };

const isRecord = (value: Shape): value is Record<string, Shape> =>
  typeof value === "object" && !Array.isArray(value);
const base = (key: string): string => key.replace(/\?$/, "");

// Two shapes of one place (items of an array) joined: objects key by key, a key missing on one side marked
// optional ("line?"), arrays item by item, and different leaves as a sorted "a|b".
const merge = (a: Shape, b: Shape): Shape => {
  if (isRecord(a) && isRecord(b)) {
    const find = (from: Record<string, Shape>, key: string) =>
      key in from
        ? { value: from[key], optional: false }
        : `${key}?` in from
          ? { value: from[`${key}?`], optional: true }
          : undefined;
    const keys = [
      ...new Set([...Object.keys(a), ...Object.keys(b)].map(base)),
    ].sort();
    return Object.fromEntries(
      keys.map((key) => {
        const [left, right] = [find(a, key), find(b, key)];
        const optional = !(left && right) || left.optional || right.optional;
        const value =
          left && right
            ? merge(left.value, right.value)
            : ((left ?? right)?.value as Shape);
        return [optional ? `${key}?` : key, value];
      })
    );
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    const items = [...a, ...b];
    return items.length === 0 ? [] : [items.reduce(merge)];
  }
  const text = (value: Shape) =>
    typeof value === "string" ? value : JSON.stringify(value);
  return [...new Set([...text(a).split("|"), ...text(b).split("|")])]
    .sort()
    .join("|");
};

// The shape of a JSON value: object keys sorted, arrays as the merged shape of their items, leaves as their type.
const shape = (value: unknown, key?: string, depth = 0): Shape => {
  if (key === "version" && depth === 1) {
    return `version ${String(value)}`;
  }
  if (value === null) {
    return "null";
  }
  if (Array.isArray(value)) {
    const items = value.map((item) => shape(item, undefined, depth + 1));
    return items.length === 0 ? [] : [items.reduce(merge)];
  }
  if (typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value as object)
        // doctor and scan findings carry `line` only when the file text is found: best effort, so it differs by host.
        // It is optional in the contract, so the snapshot leaves it out.
        .filter((name) => name !== "line")
        .sort()
        .map((name) => [
          name,
          shape((value as Record<string, unknown>)[name], name, depth + 1),
        ])
    );
  }
  return typeof value;
};

let fx: Fixture;
let env: NodeJS.ProcessEnv;

const put = (file: string, content: string) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
};

// One fixed home with one of each item, so every nested shape shows up: a user skill, a shelf link, a plugin with a
// skill, a user MCP server with an unset placeholder (a doctor finding), a hook, an agent and a rule (sync items),
// and Copilot and OpenCode homes.
beforeAll(() => {
  fx = createFixture();
  const bin = join(fx.root, "fakebin");
  put(join(bin, "pgrep"), "#!/bin/sh\nexit 1\n");
  chmodSync(join(bin, "pgrep"), 0o755);
  env = {
    XDG_CONFIG_HOME: join(fx.root, "xdg"),
    COPILOT_HOME: join(fx.home, ".copilot"),
    // Without trail on PATH, so the findings do not depend on the host (as in the fixture itself).
    PATH: `${bin}${delimiter}${pathWithoutTrail()}`,
  };
  addPlugin(fx);
  put(
    join(fx.configDir, "settings.json"),
    JSON.stringify({
      enabledPlugins: { "demo@mkt": true },
      hooks: {
        SessionStart: [{ hooks: [{ type: "command", command: "echo hi" }] }],
      },
    })
  );
  put(
    join(fx.configDir, "skills", "mine", "SKILL.md"),
    `---\nname: mine\ndescription: ${"x".repeat(30)}\n---\n`
  );
  put(
    join(fx.configDir, "agents", "helper.md"),
    "---\nname: helper\ndescription: Helps out\n---\nDo the thing.\n"
  );
  put(join(fx.configDir, "rules", "demo-rule.md"), "Be brief.\n");
  put(
    join(fx.configDir, ".claude.json"),
    JSON.stringify({
      mcpServers: {
        docs: {
          type: "stdio",
          // An absolute command that exists everywhere, so no host-dependent "command not found" finding.
          command: process.execPath,
          args: ["docs-server.js"],
          env: { TOKEN: "${UNSET_CONTRACT_TOKEN}" },
        },
      },
    })
  );
  put(join(fx.home, ".copilot", "config.json"), "{}\n");
  put(
    join(fx.root, "xdg", "opencode", "opencode.jsonc"),
    `{\n  "mcp": {}\n}\n`
  );
  assert.equal(fx.run(["shelf", "on", "video"], { env }).status, 0);
});

afterAll(() => fx.cleanup());

const document = (args: string[], codes: number[] = [0, 1]) => {
  const result = fx.run(args, { env });
  assert.ok(
    codes.includes(result.status ?? -1),
    `${args.join(" ")} exited ${result.status}: ${result.stderr}`
  );
  const data = JSON.parse(result.stdout);
  assert.equal(data.version, 1);
  return data;
};

describe("--json contract shapes (version 1)", () => {
  test("status --json", () => {
    const data = document(["status", "--json"], [0]);
    assert.ok(data.skills.items.length > 0 && data.mcp.servers.length > 0);
    assert.ok(data.hooks.items.length > 0 && data.plugins.items.length > 0);
    assert.notEqual(data.copilot, null);
    expect(shape(data)).toMatchSnapshot();
  });

  test("doctor --json", () => {
    const data = document(["doctor", "--json"]);
    assert.ok(data.findings.length > 0);
    expect(shape(data)).toMatchSnapshot();
  });

  test("scan --json", () => {
    const data = document(["scan", fx.root, "--json", "--no-cache"]);
    assert.ok(data.repos.length > 0);
    expect(shape(data)).toMatchSnapshot();
  });

  test("sync --dry-run --json", () => {
    const data = document(["sync", "--dry-run", "--json"], [0]);
    assert.ok(
      data.targets.some((target: { items: unknown[] }) => target.items.length)
    );
    expect(shape(data)).toMatchSnapshot();
  });

  test("shelf status --json", () => {
    const data = document(["shelf", "status", "--json"], [0]);
    assert.ok(data.project.links.length > 0);
    expect(shape(data)).toMatchSnapshot();
  });
});
