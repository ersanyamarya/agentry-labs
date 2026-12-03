import assert from "node:assert/strict";
import { describe, test } from "vitest";
import { deleteObjectPath, parseJsonc, setObjectPath } from "../jsonc-edit.js";
import {
  addOpenCodeEntry,
  detectShape,
  findEntry,
  opencodeConfigFile,
  translateOpenCodeMcp,
} from "../opencode-mcp.js";
import type { Paths } from "../paths.js";

const json = (text: string): Record<string, unknown> =>
  parseJsonc(text) as Record<string, unknown>;

describe("JSONC object paths", () => {
  test("sets a nested path and keeps comments, unknown keys and a trailing comma", () => {
    const before = `{
  // keep me
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "other": { "type": "local", "command": ["x"] },
    },
  },
}
`;
    const after = setObjectPath(before, ["mcp", "servers", "demo"], {
      type: "local",
      command: ["y"],
    });
    assert.match(after, /\/\/ keep me/);
    assert.match(after, /"\$schema"/);
    const parsed = json(after) as {
      mcp: { servers: Record<string, unknown> };
    };
    assert.deepEqual(parsed.mcp.servers.other, {
      type: "local",
      command: ["x"],
    });
    assert.deepEqual(parsed.mcp.servers.demo, {
      type: "local",
      command: ["y"],
    });
  });

  test("a set and a delete round-trip byte for byte", () => {
    const original = `{
  "$schema": "https://opencode.ai/config.json",
  // one comment
  "instructions": ["~/.claude/CLAUDE.md"]
}
`;
    const added = setObjectPath(original, ["mcp", "servers", "demo"], {
      type: "remote",
      url: "https://example.com/mcp",
      oauth: false,
      headers: { KEY: "{env:KEY}" },
    });
    assert.equal(
      deleteObjectPath(
        added,
        ["mcp", "servers", "demo"],
        [["mcp"], ["mcp", "servers"]]
      ),
      original
    );
  });

  test("a V1 path round-trips and leaves mcp.timeout alone", () => {
    const original = `{
  "mcp": {
    "timeout": { "startup": 45000 }
  }
}
`;
    const added = setObjectPath(original, ["mcp", "demo"], {
      type: "local",
      command: ["node", "server.js"],
    });
    const parsed = json(added) as {
      mcp: { demo: unknown; timeout: unknown };
    };
    assert.deepEqual(parsed.mcp.timeout, { startup: 45_000 });
    assert.deepEqual(parsed.mcp.demo, {
      type: "local",
      command: ["node", "server.js"],
    });
    assert.equal(deleteObjectPath(added, ["mcp", "demo"]), original);
  });

  test("creates the object tree in an empty file", () => {
    const text = setObjectPath(undefined, ["mcp", "servers", "demo"], {
      type: "local",
      command: ["x"],
    });
    assert.deepEqual(json(text), {
      mcp: { servers: { demo: { type: "local", command: ["x"] } } },
    });
  });

  test("deleting a path that is not there throws instead of writing", () => {
    assert.throws(() => deleteObjectPath("{}\n", ["mcp", "servers", "x"]));
  });
});

describe("shape and path", () => {
  test("detects V2, V1, and the V2 default", () => {
    assert.equal(detectShape({ mcp: { servers: {} } }), "v2");
    assert.equal(
      detectShape({ mcp: { demo: { type: "local", command: ["x"] } } }),
      "v1"
    );
    assert.equal(detectShape({ mcp: { timeout: { startup: 1 } } }), "v2");
    assert.equal(detectShape({}), "v2");
  });

  test("finds an entry in either shape", () => {
    const v2 = { mcp: { servers: { demo: { type: "local" } } } };
    assert.deepEqual(findEntry(v2, "demo"), {
      entry: { type: "local" },
      shape: "v2",
    });
    const v1 = { mcp: { demo: { type: "local" } } };
    assert.deepEqual(findEntry(v1, "demo"), {
      entry: { type: "local" },
      shape: "v1",
    });
    assert.equal(findEntry(v1, "missing"), undefined);
  });

  test("picks the existing file, else opencode.json", () => {
    const paths = { opencodeDir: "/tmp/oc" } as Pick<Paths, "opencodeDir">;
    assert.equal(opencodeConfigFile(paths), "/tmp/oc/opencode.json");
  });
});

describe("MCP translation", () => {
  const translate = (raw: unknown) => {
    const made = translateOpenCodeMcp("demo", raw);
    assert.ok(!("error" in made), "error" in made ? made.error : "");
    return made;
  };

  test("stdio becomes local with the command array and environment references", () => {
    const made = translate({
      command: "npx",
      args: ["-y", "pkg"],
      env: { LOG_LEVEL: "info", TOKEN: "${TOKEN}" },
    });
    assert.deepEqual(made.entry, {
      type: "local",
      command: ["npx", "-y", "pkg"],
      environment: { LOG_LEVEL: "{env:LOG_LEVEL}", TOKEN: "{env:TOKEN}" },
    });
    assert.deepEqual(made.vars.map((item) => item.name).sort(), [
      "LOG_LEVEL",
      "TOKEN",
    ]);
  });

  test("an http header becomes a reference and turns OAuth off", () => {
    const made = translate({
      type: "http",
      url: "https://mcp.context7.com/mcp",
      headers: { CONTEXT7_API_KEY: "${CONTEXT7_API_KEY}" },
    });
    assert.deepEqual(made.entry, {
      type: "remote",
      url: "https://mcp.context7.com/mcp",
      oauth: false,
      headers: { CONTEXT7_API_KEY: "{env:CONTEXT7_API_KEY}" },
    });
  });

  test("an sse server becomes remote and an auth scheme is kept", () => {
    const made = translate({
      type: "sse",
      url: "https://example.com/mcp",
      headers: { Authorization: "Bearer sk-supersecretvalue1234567890" },
    });
    assert.deepEqual(made.entry, {
      type: "remote",
      url: "https://example.com/mcp",
      oauth: false,
      headers: { Authorization: "Bearer {env:DEMO_AUTHORIZATION}" },
    });
    assert.deepEqual(
      made.vars.map((item) => item.name),
      ["DEMO_AUTHORIZATION"]
    );
  });

  test("a secret argument becomes a variable reference", () => {
    const made = translate({
      command: "node",
      args: ["server.js", "--token", "sk-supersecretvalue1234567890"],
    });
    const entry = made.entry as { command: string[] };
    assert.equal(entry.command[0], "node");
    assert.equal(entry.command[1], "server.js");
    assert.match(entry.command[3] as string, /^\{env:DEMO_ARG_3\}$/);
    assert.deepEqual(
      made.vars.map((item) => item.name),
      ["DEMO_ARG_3"]
    );
  });

  test("refuses a secret in command, a secret in url, and a default reference", () => {
    assert.ok(
      "error" in
        translateOpenCodeMcp("x", {
          command: "sk-supersecretvalue1234567890",
        })
    );
    assert.ok(
      "error" in
        translateOpenCodeMcp("x", {
          type: "http",
          url: "https://example.com/mcp?token=abc123",
        })
    );
    assert.ok(
      "error" in
        translateOpenCodeMcp("x", {
          command: "node",
          env: { TOKEN: "${TOKEN:-fallback}" },
        })
    );
  });

  test("refuses an unknown transport and a non-object", () => {
    assert.ok("error" in translateOpenCodeMcp("x", { type: "carrier-pigeon" }));
    assert.ok("error" in translateOpenCodeMcp("x", "nope"));
  });

  test("a new entry starts at mcp.servers in a V2 file", () => {
    const added = addOpenCodeEntry(
      `{\n  "mcp": { "servers": {} }\n}\n`,
      "demo",
      "v2",
      { type: "local", command: ["x"] }
    );
    const parsed = json(added) as {
      mcp: { servers: Record<string, unknown> };
    };
    assert.deepEqual(parsed.mcp.servers.demo, {
      type: "local",
      command: ["x"],
    });
  });
});
