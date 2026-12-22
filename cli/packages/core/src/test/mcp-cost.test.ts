import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "vitest";
import { costOf, createMcpCost } from "../mcp-cost.js";
import type { McpRemote } from "../mcp-http.js";
import type { McpLaunch, ProbeResult } from "../mcp-probe.js";
import { createPaths } from "../paths.js";
import { createStatus } from "../status.js";

const SECRET = "sk-supersecretvalue1234567890";
const TOOL = {
  name: "alpha",
  description: "d".repeat(400),
  inputSchema: { type: "object" },
};
const FOUND: ProbeResult = {
  ok: true,
  instructions: "i".repeat(40),
  tools: [TOOL],
};

let root: string;
let home: string;
let configDir: string;
let repo: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "agentry-cost-"));
  home = join(root, "home");
  configDir = join(home, ".claude");
  repo = join(root, "repo");
  mkdirSync(configDir, { recursive: true });
  mkdirSync(join(repo, ".git"), { recursive: true });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const user = (mcpServers: unknown) =>
  writeFileSync(
    join(configDir, ".claude.json"),
    JSON.stringify({ mcpServers })
  );
const setup = ({
  env = {},
  answer = true,
  results = {},
}: {
  answer?: boolean;
  env?: NodeJS.ProcessEnv;
  results?: Record<string, ProbeResult>;
} = {}) => {
  const lines: string[] = [];
  const started: McpLaunch[] = [];
  const contacted: McpRemote[] = [];
  const questions: string[] = [];
  const cost = createMcpCost(
    createPaths({ env: { AGENTRY_HOME: home, CLAUDE_CONFIG_DIR: configDir } }),
    {
      out: (line) => lines.push(line),
      err: (line) => lines.push(line),
      confirm: (question) => {
        questions.push(question);
        return Promise.resolve(answer);
      },
      env,
      platform: "linux",
      now: () => new Date("2026-12-22T10:00:00Z"),
      probe: (target) => {
        if ("url" in target) {
          contacted.push(target);
          return Promise.resolve(results[target.url] ?? FOUND);
        }
        started.push(target);
        return Promise.resolve(results[target.command] ?? FOUND);
      },
    }
  );
  return {
    run: (options = {}) => cost.run({ path: repo, ...options }),
    text: () => lines.join("\n"),
    started,
    contacted,
    questions,
  };
};

describe("costOf", () => {
  const found = { instructions: "", tools: [TOOL] };
  test("at start counts tool names, upfront counts definitions", () => {
    const cost = costOf("demo", found);
    assert.equal(cost.atStart, Math.ceil("mcp__demo__alpha\n".length / 4));
    assert.ok(cost.upfront > 100);
  });
  test("text past 4,096 characters is not counted", () => {
    const at = (n: number) =>
      costOf("demo", { instructions: "x".repeat(n), tools: [] });
    assert.deepEqual(at(4096), { atStart: 1024, upfront: 1024 });
    assert.deepEqual(at(9000), at(4096));
  });
  test("alwaysLoad, a marked tool and tool search off load definitions at start", () => {
    const marked = {
      instructions: "",
      tools: [{ ...TOOL, _meta: { "anthropic/alwaysLoad": true } }],
    };
    for (const cost of [
      costOf("demo", found, { alwaysLoad: true }),
      costOf("demo", found, { deferred: false }),
      costOf("demo", marked),
    ]) {
      assert.equal(cost.atStart, cost.upfront);
    }
    const kept = costOf("demo", marked, { alwaysLoad: false });
    assert.ok(kept.atStart < kept.upfront);
  });
});

describe("agentry mcp cost", () => {
  test("previews with secrets masked, asks, then prints both numbers", async () => {
    user({ demo: { command: "demo", env: { API_KEY: SECRET } } });
    const s = setup();
    assert.equal(await s.run(), 0);
    assert.equal(s.questions.length, 1);
    assert.equal(s.started[0]?.env.API_KEY, SECRET);
    assert.doesNotMatch(s.text(), new RegExp(SECRET));
    assert.match(s.text(), /demo +1 +~\d+ +~\d+/);
  });

  test("--dry-run and a no start nothing", async () => {
    user({
      demo: { command: "demo" },
      web: { type: "sse", url: "https://x.test" },
    });
    const dry = setup();
    assert.equal(await dry.run({ dryRun: true }), 0);
    assert.match(
      dry.text(),
      /Cannot measure web: agentry cannot measure sse servers/
    );
    const no = setup({ answer: false });
    assert.equal(await no.run(), 0);
    assert.match(no.text(), /Nothing was started/);
    assert.equal(dry.started.length + no.started.length, 0);
  });

  test("an unapproved project server never starts, even by name", async () => {
    user({});
    writeFileSync(
      join(repo, ".mcp.json"),
      JSON.stringify({ mcpServers: { risky: { command: "risky" } } })
    );
    const all = setup();
    assert.equal(await all.run({ yes: true }), 0);
    assert.match(all.text(), /Skipped risky: it is not approved/);
    const named = setup();
    assert.equal(await named.run({ name: "risky", yes: true }), 1);
    assert.match(named.text(), /not approved/);
    assert.equal(all.started.length + named.started.length, 0);
  });

  test("expands variables, and reports one that is not set instead of starting", async () => {
    user({
      good: { command: "good", args: ["${DIR}", "${MODE:-fast}"] },
      bad: { command: "bad", env: { TOKEN: "${NOPE}" } },
    });
    const s = setup({ env: { DIR: "/data" } });
    assert.equal(await s.run({ yes: true }), 0);
    assert.deepEqual(
      s.started.map((launch) => launch.args),
      [["/data", "fast"]]
    );
    assert.match(s.text(), /bad: not set: NOPE/);
  });

  test("--json has null tokens and a reason for what was not measured", async () => {
    user({ a: { command: "a" }, b: { command: "b" } });
    const s = setup({
      results: { b: { ok: false, reason: "command not found" } },
    });
    assert.equal(await s.run({ yes: true, json: true }), 0);
    const { version, servers } = JSON.parse(s.text());
    assert.equal(version, 1);
    assert.equal(servers[0].tools, 1);
    assert.equal(servers[1].tokens, null);
    assert.equal(servers[1].reason, "command not found");
  });

  test("an unknown name, or nothing measured, exits 1", async () => {
    user({ b: { command: "b" } });
    const s = setup({
      results: { b: { ok: false, reason: "command not found" } },
    });
    assert.equal(await s.run({ name: "zzz" }), 1);
    assert.equal(await s.run({ yes: true }), 1);
  });

  test("an HTTP server gets its expanded headers; a headersHelper is never run", async () => {
    const http = { type: "http", url: "https://x.test/mcp" };
    user({
      docs: { ...http, headers: { Key: "${DOCS_KEY}" } },
      helped: { ...http, headersHelper: "get-key" },
    });
    const s = setup({ env: { DOCS_KEY: SECRET } });
    assert.equal(await s.run({ yes: true }), 0);
    assert.deepEqual(s.contacted, [
      { url: http.url, headers: { Key: SECRET } },
    ]);
    assert.match(s.text(), /helped: its headersHelper/);
    assert.doesNotMatch(s.text(), new RegExp(SECRET));
  });
});

describe("saved results", () => {
  const cacheFile = () => join(configDir, "cache/agentry/mcp-cost.json");
  const status = () => {
    const lines: string[] = [];
    const reader = createStatus(
      createPaths({
        env: { AGENTRY_HOME: home, CLAUDE_CONFIG_DIR: configDir },
      }),
      { out: (line) => lines.push(line), platform: "linux" }
    );
    reader.run({ path: repo });
    const data = reader.collect(repo);
    return { data, server: data.mcp.servers[0], text: lines.join("\n") };
  };

  test("status shows them with the date, without starting anything", async () => {
    user({ demo: { command: "demo" } });
    assert.equal(status().server?.tokens, null);
    assert.match(
      status().text,
      /measure their tool lists with agentry mcp cost/
    );
    await setup().run({ yes: true });
    const { data, server, text } = status();
    assert.equal(server?.tokens, server?.cost?.atStart);
    assert.equal(server?.cost?.stale, false);
    assert.deepEqual(data.tokens.notMeasured, ["hook output"]);
    assert.match(text, /if loaded upfront, 1 tool \(measured 2026-12-22\)/);
  });

  test("a changed config makes them stale", async () => {
    user({ demo: { command: "demo" } });
    await setup().run({ yes: true });
    user({ demo: { command: "demo", args: ["--more"] } });
    const { data, server, text } = status();
    assert.equal(server?.cost?.stale, true);
    assert.ok(data.tokens.notMeasured.includes("MCP tool lists"));
    assert.match(text, /the config changed since/);
  });

  test("the file holds no secret, and a failed run keeps the older numbers", async () => {
    user({ demo: { command: "demo", env: { API_KEY: SECRET } } });
    await setup().run({ yes: true });
    const saved = readFileSync(cacheFile(), "utf8");
    assert.doesNotMatch(saved, /demo|API_KEY|sk-/);
    const bad: ProbeResult = { ok: false, reason: "no answer" };
    await setup({ results: { demo: bad } }).run({ yes: true });
    assert.equal(readFileSync(cacheFile(), "utf8"), saved);
  });

  test("a damaged file counts as not measured", () => {
    user({ demo: { command: "demo" } });
    mkdirSync(join(configDir, "cache/agentry"), { recursive: true });
    writeFileSync(cacheFile(), "{oops");
    assert.equal(status().server?.tokens, null);
  });
});
