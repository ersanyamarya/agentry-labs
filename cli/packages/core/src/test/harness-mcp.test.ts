import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, test } from "vitest";
import { agentsStatus, withAgents } from "../agents-reconcile.js";
import { previewDiff } from "../fix.js";
import { createHarnesses } from "../harness-detect.js";
import { translateHarnessMcp } from "../harness-mcp.js";
import { createHarnessToggle } from "../harness-toggle.js";
import { HARNESSES, type HarnessMcp } from "../harnesses.js";
import { createPaths, type Paths } from "../paths.js";
import { createSyncCommand } from "../sync-command.js";
import { parseToml, removeTomlServer, tomlServers } from "../toml-edit.js";

const SECRET = "sk-live-4f9a8b7c6d5e4f3a2b1c";
let root: string;
let home: string;
let paths: Paths;
let lines: string[];

const at = (...parts: string[]) => join(home, ...parts);
const put = (path: string, text: string, mode = 0o600) => {
  mkdirSync(dirname(at(path)), { recursive: true });
  writeFileSync(at(path), text, { mode });
};
const get = (path: string) => readFileSync(at(path), "utf8");
const claude = (mcpServers: Record<string, unknown>) =>
  put(".claude.json", JSON.stringify({ mcpServers }));
const io = () => ({
  out: (text: string) => lines.push(text),
  err: (text: string) => lines.push(text),
  isTTY: () => false,
});
const turn = (on: boolean, name: string, args = {}) =>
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
// The TOML parser gives objects without a prototype.
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const codexServers = () =>
  tomlServers(plain(parseToml(get(".codex/config.toml"))));

// Everything agentry wrote or said, except the user's own ~/.claude.json and the copies of files made before a change.
const leaks = (dir = home): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === "backups" ? [] : leaks(path);
    }
    return entry.isFile() &&
      entry.name !== ".claude.json" &&
      readFileSync(path, "utf8").includes(SECRET)
      ? [path]
      : [];
  });

const SERVERS = {
  local: { type: "stdio", command: "npx", args: ["-y", "a server"] },
  docs: {
    type: "http",
    url: "https://docs.example/mcp",
    headers: { Authorization: "Bearer ${DOCS_TOKEN}", "X-Team": SECRET },
  },
  tool: { command: "tool", env: { TOOL_KEY: SECRET } },
};

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "agentry-hmcp-")));
  home = join(root, "home");
  mkdirSync(home);
  paths = createPaths({ cwd: home, env: { AGENTRY_HOME: home } });
  lines = [];
  claude(SERVERS);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("what each agent gets", () => {
  test("Codex: tables that only name variables", async () => {
    mkdirSync(at(".codex"));
    assert.equal(await turn(true, "codex"), 0);
    assert.deepEqual(codexServers(), {
      docs: {
        url: "https://docs.example/mcp",
        bearer_token_env_var: "DOCS_TOKEN",
        env_http_headers: { "X-Team": "DOCS_X_TEAM" },
      },
      local: { command: "npx", args: ["-y", "a server"] },
      tool: { command: "tool", env_vars: ["TOOL_KEY"] },
    });
    said(/Codex reads these .*: DOCS_TOKEN, DOCS_X_TEAM, TOOL_KEY/);
    assert.deepEqual(leaks(), []);
    assert.ok(!lines.join("\n").includes(SECRET));
    const codex = createHarnesses(paths, { env: {} })
      .entries(home)
      .find(({ id }) => id === "codex");
    assert.deepEqual(codex?.mcp, { shared: 3, total: 3 });
  });

  test("Cursor: ${env:NAME} references, and only MCP servers", async () => {
    mkdirSync(at(".cursor"));
    mkdirSync(at(".claude/skills/one"), { recursive: true });
    writeFileSync(at(".claude/skills/one/SKILL.md"), "---\nname: one\n---\n");
    assert.equal(await turn(true, "cursor"), 0);
    assert.deepEqual(JSON.parse(get(".cursor/mcp.json")).mcpServers, {
      docs: {
        url: "https://docs.example/mcp",
        headers: {
          // biome-ignore-start lint/suspicious/noTemplateCurlyInString: Cursor's own reference form
          Authorization: "Bearer ${env:DOCS_TOKEN}",
          "X-Team": "${env:DOCS_X_TEAM}",
        },
      },
      local: { type: "stdio", command: "npx", args: ["-y", "a server"] },
      tool: {
        type: "stdio",
        command: "tool",
        env: { TOOL_KEY: "${env:TOOL_KEY}" },
        // biome-ignore-end lint/suspicious/noTemplateCurlyInString: Cursor's own reference form
      },
    });
    assert.equal(existsSync(at(".agents")), false);
    assert.deepEqual(leaks(), []);
  });

  test("Antigravity: a server that needs a variable is skipped, never written in plain text", async () => {
    mkdirSync(at(".gemini/config"), { recursive: true });
    claude({
      ...SERVERS,
      open: { type: "http", url: "https://open.example/" },
    });
    assert.equal(await turn(true, "antigravity"), 0);
    assert.deepEqual(
      JSON.parse(get(".gemini/config/mcp_config.json")).mcpServers,
      {
        local: { command: "npx", args: ["-y", "a server"] },
        open: { serverUrl: "https://open.example/" },
      }
    );
    said(/Antigravity: skipped mcp\/tool: tool needs TOOL_KEY/);
    assert.deepEqual(leaks(), []);
    assert.deepEqual(agentsStatus(paths, home)[0], {
      name: "turned-on",
      label: "Antigravity",
      differ: 0,
      left: 2,
    });
  });

  test("what Codex cannot express is refused with a reason", () => {
    const codex = HARNESSES.find(({ id }) => id === "codex");
    const target = { mcp: codex?.mcp as HarnessMcp, name: "Codex" };
    const why = (raw: unknown, name = "x") => {
      const made = translateHarnessMcp(target, name, raw);
      return "error" in made ? made.error : "shared";
    };
    // biome-ignore-start lint/suspicious/noTemplateCurlyInString: Claude's own reference form
    assert.match(why({ type: "sse", url: "https://a.example" }), /SSE/);
    assert.match(why({ command: "a", args: ["${B}"] }), /argument/);
    assert.match(why({ command: "a", env: { A: "${B}" } }), /another name/);
    assert.match(
      why({
        type: "http",
        url: "https://a.example",
        headers: { Authorization: "Basic ${B}" },
      }),
      /mixes text/
    );
    assert.match(why({ command: "a", env: { A: "${B:-c}" } }), /default/);
    assert.match(why({ command: "a" }, "a b"), /characters/);
    // biome-ignore-end lint/suspicious/noTemplateCurlyInString: Claude's own reference form
    assert.match(
      why({ type: "http", url: `https://a.example/?key=${SECRET}` }),
      /holds a secret/
    );
    assert.equal(why({ command: "a" }), "shared");
  });
});

describe("the rest of the file", () => {
  const TOML =
    '# mine\nmodel = "x" # why\n\n[mcp_servers]\n\n[mcp_servers.own]\ncommand = "own" # keep\nargs = [\n  "a",\n]\n\n[mcp_servers.own.env]\nOWN_KEY = "short"\n\n[tui]\nnote = """\n[mcp_servers.docs]\n"""\n';
  for (const [what, path, before] of [
    ["a config with comments", ".codex/config.toml", TOML],
    ["no last newline", ".codex/config.toml", 'model = "x"'],
    ["Windows line ends", ".codex/config.toml", 'a = 1\r\n[b]\r\nc = "d"\r\n'],
    ["an empty config", ".codex/config.toml", ""],
    [
      "other keys",
      ".cursor/mcp.json",
      '{\n    "mcpServers": { "own": { "command": "own" } },\n  "x": [1,  2]\n}',
    ],
    ["no servers yet", ".cursor/mcp.json", '{"x": 1}\n'],
    ["a blank file", ".cursor/mcp.json", "\n"],
  ] as const) {
    test(`${what}: byte for byte the same after off, and after removing servers one by one`, async () => {
      const id = path.startsWith(".codex") ? "codex" : "cursor";
      put(path, before);
      assert.equal(await turn(true, id), 0);
      assert.notEqual(get(path), before);
      // biome-ignore lint/suspicious/noBitwiseOperators: the permission bits
      assert.equal(statSync(at(path)).mode & 0o777, 0o600);
      assert.equal(await turn(false, id), 0);
      assert.equal(get(path), before);

      for (const order of [
        ["docs", "local", "tool"],
        ["tool", "docs", "local"],
        ["local", "tool", "docs"],
      ]) {
        const left: Record<string, unknown> = { ...SERVERS };
        claude(left);
        await turn(true, id);
        for (const name of order) {
          delete left[name];
          claude(left);
          assert.equal(await sync(), 0);
        }
        assert.equal(get(path), before, order.join(", "));
        await turn(false, id);
      }
    });
  }

  test("a file agentry made is deleted when its last server goes", async () => {
    for (const [id, folder, path] of [
      ["codex", ".codex", ".codex/config.toml"],
      ["cursor", ".cursor", ".cursor/mcp.json"],
    ] as const) {
      mkdirSync(at(folder));
      await turn(true, id);
      assert.ok(existsSync(at(path)));
      await turn(false, id);
      assert.equal(existsSync(at(path)), false);
    }
  });

  test("text added around the servers later stays", async () => {
    mkdirSync(at(".codex"));
    await turn(true, "codex");
    writeFileSync(
      at(".codex/config.toml"),
      `model = "x"\n${get(".codex/config.toml")}# after\n[tui]\na = 1\n`
    );
    await turn(false, "codex");
    assert.deepEqual(plain(parseToml(get(".codex/config.toml"))), {
      model: "x",
      tui: { a: 1 },
    });
    assert.match(get(".codex/config.toml"), /# after\n/);
  });

  test("a preview hides the values already in config.toml", () => {
    const before = `[mcp_servers.own]\ncommand = "own"\n\n[mcp_servers.own.env]\nKEY = "short"\n`;
    const diff = previewDiff(
      "config.toml",
      before,
      `${before}\n[mcp_servers.a]\ncommand = "a"\n`
    );
    assert.match(diff.text ?? "", /KEY = <masked>/);
    assert.match(diff.text ?? "", /\+command = "a"/);
    assert.ok(!(diff.text ?? "").includes("short"));
  });

  test("a table with its parts far apart is not guessed at", () => {
    assert.throws(() =>
      removeTomlServer(
        '[mcp_servers.a]\ncommand = "a"\n[b]\nc = 1\n[mcp_servers.a.env]\nD = "e"\n',
        "a"
      )
    );
  });
});

describe("staying in step", () => {
  test("the user's own server of the same name is left alone, and --replace takes Claude's", async () => {
    put(".codex/config.toml", '[mcp_servers.local]\ncommand = "mine"\n');
    await turn(true, "codex");
    said(/Codex: left mcp\/local alone/);
    assert.deepEqual(codexServers().local, { command: "mine" });
    assert.equal(await sync({ replace: ["codex:mcp/local"] }), 0);
    assert.deepEqual(codexServers().local, {
      command: "npx",
      args: ["-y", "a server"],
    });
    assert.equal(agentsStatus(paths, home)[0]?.left, 0);
  });

  test("an entry edited there stays, also after off", async () => {
    mkdirSync(at(".codex"));
    await turn(true, "codex");
    put(
      ".codex/config.toml",
      get(".codex/config.toml").replace('"tool"', '"mine"')
    );
    await sync();
    await turn(false, "codex");
    assert.deepEqual(Object.keys(codexServers()), ["tool"]);
  });

  test("the same server put there by hand is no difference", async () => {
    put(
      ".codex/config.toml",
      '[mcp_servers.local]\nargs = ["-y", "a server"]\ncommand = "npx"\n'
    );
    await turn(true, "codex");
    assert.deepEqual(agentsStatus(paths, home)[0], {
      name: "turned-on",
      label: "Codex",
      differ: 0,
      left: 0,
    });
  });

  test("a change to a Claude server follows, and its preview says so", async () => {
    mkdirSync(at(".codex"));
    await turn(true, "codex");
    lines = [];
    claude({ ...SERVERS, local: { command: "other" } });
    await sync({ yes: false, dryRun: true });
    said(/Codex: refresh MCP server local/);
    await withAgents(
      paths,
      [{ kind: "mcp", name: "local", after: "present" }],
      () => 0,
      { ...io(), path: home }
    );
    assert.deepEqual(codexServers().local, { command: "other" });
  });

  test("a link or a broken file is never written to", async () => {
    put("dotfiles/config.toml", 'model = "x"\n');
    mkdirSync(at(".codex"));
    symlinkSync(at("dotfiles/config.toml"), at(".codex/config.toml"));
    await turn(true, "codex");
    said(/not a regular file/);
    assert.equal(get("dotfiles/config.toml"), 'model = "x"\n');
    put(".cursor/mcp.json", "{ nope");
    await turn(true, "cursor");
    assert.equal(get(".cursor/mcp.json"), "{ nope");
  });

  test("no two agents write the same file", () => {
    const files = HARNESSES.flatMap(({ mcp }) => mcp?.file ?? []);
    assert.equal(new Set(files).size, files.length);
  });
});
