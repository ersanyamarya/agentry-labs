import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, test } from "vitest";
import { parseJsonc } from "../jsonc-edit.js";
import {
  createOpenCodeShare,
  opencodeMcpStates,
  readOpenCodeStore,
} from "../opencode-share.js";
import { createPaths } from "../paths.js";

let root: string;
let home: string;
let configDir: string;
let xdg: string;
let oc: string;
let repo: string;

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "agentry-ocshare-")));
  home = join(root, "home");
  configDir = join(home, ".claude");
  xdg = join(root, "xdg");
  oc = join(xdg, "opencode");
  repo = join(root, "repo");
  mkdirSync(configDir, { recursive: true });
  mkdirSync(oc, { recursive: true });
  mkdirSync(repo, { recursive: true });
  execFileSync("git", ["init", "-q"], { cwd: repo });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const put = (file: string, content: string) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
};
const paths = () =>
  createPaths({
    env: {
      AGENTRY_HOME: home,
      CLAUDE_CONFIG_DIR: configDir,
      XDG_CONFIG_HOME: xdg,
    },
  });
const claudeJson = () => join(configDir, ".claude.json");
const configFile = () => join(oc, "opencode.jsonc");

const engine = () => {
  const lines: string[] = [];
  const errors: string[] = [];
  const share = createOpenCodeShare(paths(), {
    out: (line: unknown) => lines.push(String(line)),
    err: (line: unknown) => errors.push(String(line)),
    isTTY: () => false,
  });
  return { share, lines, errors };
};

const withContext7 = () =>
  put(
    claudeJson(),
    JSON.stringify({
      mcpServers: {
        context7: {
          type: "http",
          url: "https://mcp.context7.com/mcp",
          headers: { CONTEXT7_API_KEY: "${CONTEXT7_API_KEY}" },
        },
        local: {
          command: "npx",
          args: ["-y", "pkg"],
          env: { LOG_LEVEL: "info" },
        },
      },
    })
  );

const config = `{
  // agentry keeps this comment
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "other": { "type": "local", "command": ["x"] },
    },
  },
}
`;

describe("MCP share", () => {
  test("shares a remote server with references, no literal secret, and keeps the rest", async () => {
    withContext7();
    put(configFile(), config);
    const { share } = engine();
    assert.equal(await share.share({ name: "context7", yes: true }), 0);
    const text = readFileSync(configFile(), "utf8");
    const parsed = parseJsonc(text) as {
      mcp: { servers: Record<string, unknown> };
    };
    assert.deepEqual(parsed.mcp.servers.context7, {
      type: "remote",
      url: "https://mcp.context7.com/mcp",
      oauth: false,
      headers: { CONTEXT7_API_KEY: "{env:CONTEXT7_API_KEY}" },
    });
    assert.deepEqual(parsed.mcp.servers.other, {
      type: "local",
      command: ["x"],
    });
    assert.match(text, /\/\/ agentry keeps this comment/);
    assert.match(text, /"\$schema"/);
    assert.equal(
      opencodeMcpStates(paths()).find((item) => item.name === "context7")
        ?.state,
      "shared"
    );
    assert.equal(
      readOpenCodeStore(paths()).items["mcp:context7"].path,
      configFile()
    );
  });

  test("shares a stdio server as local with the command array", async () => {
    withContext7();
    put(configFile(), config);
    const { share } = engine();
    assert.equal(await share.share({ name: "local", yes: true }), 0);
    const parsed = parseJsonc(readFileSync(configFile(), "utf8")) as {
      mcp: { servers: Record<string, unknown> };
    };
    assert.deepEqual(parsed.mcp.servers.local, {
      type: "local",
      command: ["npx", "-y", "pkg"],
      environment: { LOG_LEVEL: "{env:LOG_LEVEL}" },
    });
  });

  test("unshare restores the bytes", async () => {
    withContext7();
    put(configFile(), config);
    const { share } = engine();
    assert.equal(await share.share({ name: "context7", yes: true }), 0);
    assert.equal(await share.unshare({ name: "context7", yes: true }), 0);
    assert.equal(readFileSync(configFile(), "utf8"), config);
    assert.equal(
      opencodeMcpStates(paths()).find((item) => item.name === "context7")
        ?.state,
      "notShared"
    );
    assert.equal(readOpenCodeStore(paths()).items["mcp:context7"], undefined);
  });

  test("a preview writes nothing", async () => {
    withContext7();
    put(configFile(), config);
    const { share, lines } = engine();
    assert.equal(await share.share({ name: "context7", dryRun: true }), 0);
    assert.equal(readFileSync(configFile(), "utf8"), config);
    assert.ok(lines.some((line) => line.includes("CONTEXT7_API_KEY")));
  });

  test("a second share is a no-op", async () => {
    withContext7();
    put(configFile(), config);
    const { share, lines } = engine();
    assert.equal(await share.share({ name: "context7", yes: true }), 0);
    assert.equal(await share.share({ name: "context7", yes: true }), 0);
    assert.ok(lines.some((line) => line.includes("already shared")));
  });

  test("a V1 config stays V1", async () => {
    withContext7();
    put(
      configFile(),
      `{\n  "mcp": {\n    "other": { "type": "local", "command": ["x"] }\n  }\n}\n`
    );
    const { share } = engine();
    assert.equal(await share.share({ name: "context7", yes: true }), 0);
    const parsed = parseJsonc(readFileSync(configFile(), "utf8")) as {
      mcp: Record<string, unknown> & { servers?: unknown };
    };
    assert.equal(parsed.mcp.servers, undefined);
    assert.ok(parsed.mcp.context7);
    assert.ok(parsed.mcp.other);
  });

  test("refuses a server the user already wrote and leaves it alone", async () => {
    withContext7();
    const taken = {
      mcp: {
        servers: { context7: { type: "local", command: ["user"] } },
      },
    };
    put(configFile(), `${JSON.stringify(taken)}\n`);
    const before = readFileSync(configFile(), "utf8");
    const { share, errors } = engine();
    assert.equal(await share.share({ name: "context7", yes: true }), 1);
    assert.equal(readFileSync(configFile(), "utf8"), before);
    assert.ok(errors.length > 0);
  });

  test("refuses a name setup owns", async () => {
    withContext7();
    put(configFile(), config);
    put(
      join(configDir, "agentry", "install-manifest.json"),
      JSON.stringify({ parts: { opencode: { mcp: ["context7"] } } })
    );
    const { share, errors } = engine();
    assert.equal(await share.share({ name: "context7", yes: true }), 1);
    assert.ok(errors.some((line) => line.includes("setup")));
    assert.equal(readFileSync(configFile(), "utf8"), config);
  });

  test("refuses a server that is not a user server", async () => {
    withContext7();
    put(configFile(), config);
    const { share, errors } = engine();
    assert.equal(await share.share({ name: "missing", yes: true }), 1);
    assert.ok(errors.some((line) => line.includes("No MCP server")));
  });

  test("a changed entry is not removed", async () => {
    withContext7();
    put(configFile(), config);
    const { share } = engine();
    assert.equal(await share.share({ name: "context7", yes: true }), 0);
    const before = readFileSync(configFile(), "utf8");
    // Someone edits the entry after the share.
    const parsed = parseJsonc(before) as {
      mcp: { servers: { context7: Record<string, unknown> } };
    };
    parsed.mcp.servers.context7.url = "https://changed.example.com/mcp";
    writeFileSync(configFile(), JSON.stringify(parsed));
    const changed = readFileSync(configFile(), "utf8");
    const { share: again, errors } = engine();
    assert.equal(await again.unshare({ name: "context7", yes: true }), 1);
    assert.equal(readFileSync(configFile(), "utf8"), changed);
    assert.ok(errors.length > 0);
  });
});
