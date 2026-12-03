import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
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
import { createFixUndo } from "../fix-undo.js";
import { createOpenCodeReader } from "../inventory/opencode.js";
import { parseJsonc } from "../jsonc-edit.js";
import {
  createOpenCodeShare,
  opencodeAgentStates,
  opencodeMcpStates,
  opencodeRuleStates,
  readOpenCodeStore,
  ruleEntry,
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

describe("rule share", () => {
  const entry = "~/.claude/rules/style.md";
  const withRule = () => put(join(configDir, "rules", "style.md"), "# style\n");
  const withInstructions = `{
  // agentry keeps this comment
  "$schema": "https://opencode.ai/config.json",
  "theme": "dark",
  "instructions": [
    "docs/AGENTS.md"
  ]
}
`;
  const instructions = () =>
    (
      parseJsonc(readFileSync(configFile(), "utf8")) as {
        instructions: string[];
      }
    ).instructions;

  test("adds exactly one entry, keeps comments and unknown keys", async () => {
    withRule();
    put(configFile(), withInstructions);
    const { share } = engine();
    assert.equal(
      await share.share({ kind: "rule", name: "style", yes: true }),
      0
    );
    const text = readFileSync(configFile(), "utf8");
    assert.deepEqual(instructions(), ["docs/AGENTS.md", entry]);
    assert.match(text, /\/\/ agentry keeps this comment/);
    assert.match(text, /"theme": "dark"/);
    const record = readOpenCodeStore(paths()).items["rule:style"];
    assert.equal(record.path, configFile());
    assert.equal(record.target, entry);
  });

  test("share then unshare restores the bytes", async () => {
    withRule();
    put(configFile(), withInstructions);
    const { share } = engine();
    assert.equal(
      await share.share({ kind: "rule", name: "style", yes: true }),
      0
    );
    assert.equal(
      await share.unshare({ kind: "rule", name: "style", yes: true }),
      0
    );
    assert.equal(readFileSync(configFile(), "utf8"), withInstructions);
    assert.equal(readOpenCodeStore(paths()).items["rule:style"], undefined);
  });

  test("creates instructions and removes it on unshare", async () => {
    withRule();
    put(configFile(), config);
    const { share } = engine();
    assert.equal(
      await share.share({ kind: "rule", name: "style", yes: true }),
      0
    );
    assert.deepEqual(instructions(), [entry]);
    assert.equal(
      await share.unshare({ kind: "rule", name: "style", yes: true }),
      0
    );
    assert.equal(readFileSync(configFile(), "utf8"), config);
  });

  test("a preview writes nothing", async () => {
    withRule();
    put(configFile(), withInstructions);
    const { share } = engine();
    assert.equal(
      await share.share({ kind: "rule", name: "style", dryRun: true }),
      0
    );
    assert.equal(readFileSync(configFile(), "utf8"), withInstructions);
    assert.equal(readOpenCodeStore(paths()).items["rule:style"], undefined);
  });

  test("a second share is a no-op", async () => {
    withRule();
    put(configFile(), withInstructions);
    const { share, lines } = engine();
    assert.equal(
      await share.share({ kind: "rule", name: "style", yes: true }),
      0
    );
    const once = readFileSync(configFile(), "utf8");
    assert.equal(
      await share.share({ kind: "rule", name: "style", yes: true }),
      0
    );
    assert.equal(readFileSync(configFile(), "utf8"), once);
    assert.ok(lines.some((line) => line.includes("already shared")));
  });

  test("refuses a rule that does not exist", async () => {
    put(configFile(), withInstructions);
    const { share, errors } = engine();
    assert.equal(
      await share.share({ kind: "rule", name: "nope", yes: true }),
      1
    );
    assert.ok(errors.some((line) => line.includes("No rule nope")));
    assert.equal(readFileSync(configFile(), "utf8"), withInstructions);
  });

  test("refuses an unreadable config and odd instructions", async () => {
    withRule();
    put(configFile(), "{ not json");
    const { share, errors } = engine();
    assert.equal(
      await share.share({ kind: "rule", name: "style", yes: true }),
      1
    );
    put(configFile(), `{ "instructions": "docs/AGENTS.md" }\n`);
    assert.equal(
      await share.share({ kind: "rule", name: "style", yes: true }),
      1
    );
    assert.equal(errors.length, 2);
  });

  test("refuses an entry agentry did not add", async () => {
    withRule();
    const text = `{ "instructions": ["${entry}"] }\n`;
    put(configFile(), text);
    const { share, errors } = engine();
    assert.equal(
      await share.share({ kind: "rule", name: "style", yes: true }),
      1
    );
    assert.equal(
      await share.unshare({ kind: "rule", name: "style", yes: true }),
      1
    );
    assert.equal(errors.length, 2);
    assert.equal(readFileSync(configFile(), "utf8"), text);
  });

  test("refuses when a glob the user wrote already loads the rule", async () => {
    withRule();
    const text = `{ "instructions": ["~/.claude/rules/*.md"] }\n`;
    put(configFile(), text);
    const { share, errors } = engine();
    assert.equal(
      await share.share({ kind: "rule", name: "style", yes: true }),
      1
    );
    assert.ok(errors.some((line) => line.includes("~/.claude/rules/*.md")));
    assert.equal(readFileSync(configFile(), "utf8"), text);
  });

  test("a glob for other files does not block the share", async () => {
    withRule();
    put(configFile(), `{ "instructions": ["docs/*.md"] }\n`);
    const { share } = engine();
    assert.equal(
      await share.share({ kind: "rule", name: "style", yes: true }),
      0
    );
    assert.deepEqual(instructions(), ["docs/*.md", entry]);
  });

  test("unshare leaves an entry that is no longer there", async () => {
    withRule();
    put(configFile(), withInstructions);
    const { share, lines } = engine();
    assert.equal(
      await share.unshare({ kind: "rule", name: "style", yes: true }),
      0
    );
    assert.ok(lines.some((line) => line.includes("not shared")));
  });

  test("the entry follows CLAUDE_CONFIG_DIR: ~/ under home, absolute outside it", () => {
    const at = (claude: string) =>
      ruleEntry(
        createPaths({
          env: {
            AGENTRY_HOME: home,
            CLAUDE_CONFIG_DIR: claude,
            XDG_CONFIG_HOME: xdg,
          },
        }),
        "style"
      );
    assert.equal(
      at(join(home, "cfg", "claude")),
      "~/cfg/claude/rules/style.md"
    );
    assert.equal(
      at(join(root, "elsewhere")),
      join(root, "elsewhere", "rules", "style.md")
    );
  });
});

describe("agent share", () => {
  const source =
    "---\nname: helper\ndescription: Helps out\nmodel: inherit\n---\nBody line\n";
  const target = () => join(oc, "agents", "helper.md");
  const withAgent = (text = source) =>
    put(join(configDir, "agents", "helper.md"), text);
  const agent = (extra: Record<string, unknown> = {}) => ({
    kind: "agent" as const,
    name: "helper",
    path: repo,
    yes: true,
    ...extra,
  });
  const listed = () =>
    createOpenCodeReader(paths())
      .read({ cwd: repo })
      .agents.filter((item) => item.scope === "user" && item.name === "helper");
  const undo = (lines: string[]) =>
    createFixUndo(paths(), {
      out: (line: unknown) => lines.push(String(line)),
      err: (line: unknown) => lines.push(String(line)),
      isTTY: () => false,
    }).run({ yes: true, force: false });

  test("writes the translated file, which OpenCode lists, and records its hash", async () => {
    withAgent();
    const { share } = engine();
    assert.equal(await share.share(agent()), 0);
    const text = readFileSync(target(), "utf8");
    assert.match(text, /^---\ndescription: "Helps out"\nmode: subagent\n---/);
    assert.ok(text.endsWith("---\nBody line\n"));
    assert.equal(listed().length, 1);
    const record = readOpenCodeStore(paths()).items["agent:helper"];
    assert.equal(record.path, target());
    assert.equal(
      record.sha256,
      createHash("sha256").update(text).digest("hex")
    );
  });

  test("prints the translator's warnings first", async () => {
    withAgent(`${source.replace("---\nBody", "color: red\n---\nBody")}`);
    const { share, lines } = engine();
    assert.equal(await share.share(agent()), 0);
    assert.ok(lines.some((line) => line.includes("color")));
  });

  test("unshare removes only agentry's file, and a second share is a no-op", async () => {
    withAgent();
    put(join(oc, "agents", "mine.md"), "---\ndescription: mine\n---\nx\n");
    const { share, lines } = engine();
    assert.equal(await share.share(agent()), 0);
    assert.equal(await share.share(agent()), 0);
    assert.ok(lines.some((line) => line.includes("already shared")));
    assert.equal(await share.unshare(agent()), 0);
    assert.equal(existsSync(target()), false);
    assert.equal(existsSync(join(oc, "agents", "mine.md")), true);
    assert.equal(readOpenCodeStore(paths()).items["agent:helper"], undefined);
  });

  test("a changed file is left alone with a refusal", async () => {
    withAgent();
    const { share, errors } = engine();
    assert.equal(await share.share(agent()), 0);
    writeFileSync(target(), "edited\n");
    assert.equal(await share.unshare(agent()), 1);
    assert.equal(readFileSync(target(), "utf8"), "edited\n");
    assert.equal(await share.share(agent()), 1);
    assert.equal(errors.length, 2);
    assert.ok(readOpenCodeStore(paths()).items["agent:helper"]);
  });

  test("refuses a file agentry did not write", async () => {
    withAgent();
    put(target(), "mine\n");
    const { share, errors } = engine();
    assert.equal(await share.share(agent()), 1);
    assert.equal(await share.unshare(agent()), 1);
    assert.equal(readFileSync(target(), "utf8"), "mine\n");
    assert.equal(errors.length, 2);
  });

  test("refuses a missing agent", async () => {
    const { share, errors } = engine();
    assert.equal(await share.share(agent()), 1);
    assert.ok(errors.some((line) => line.includes("No agent helper")));
    assert.equal(existsSync(join(oc, "agents")), false);
  });

  test("a translation error writes nothing", async () => {
    withAgent(source.replace("inherit", "sonnet"));
    const { share, errors } = engine();
    assert.equal(await share.share(agent()), 1);
    assert.ok(errors.some((line) => line.includes("sonnet")));
    assert.equal(existsSync(target()), false);
    assert.equal(readOpenCodeStore(paths()).items["agent:helper"], undefined);
  });

  test("refuses when the repo has an agent of the same name", async () => {
    withAgent();
    put(join(repo, ".opencode", "agents", "helper.md"), source);
    const { share, errors } = engine();
    assert.equal(await share.share(agent()), 1);
    assert.ok(errors.some((line) => line.includes(".opencode/agents")));
    assert.equal(existsSync(target()), false);
  });

  test("refuses a file setup owns", async () => {
    withAgent();
    put(
      join(configDir, "agentry", "install-manifest.json"),
      JSON.stringify({ parts: { opencode: { files: [{ path: target() }] } } })
    );
    const { share, errors } = engine();
    assert.equal(await share.share(agent()), 1);
    assert.ok(errors.some((line) => line.includes("setup")));
    assert.equal(existsSync(target()), false);
  });

  test("a preview writes nothing", async () => {
    withAgent();
    const { share } = engine();
    assert.equal(await share.share(agent({ dryRun: true, yes: false })), 0);
    assert.equal(existsSync(target()), false);
    assert.equal(readOpenCodeStore(paths()).items["agent:helper"], undefined);
  });

  test("fix --undo takes a share back and restores a deleted file", async () => {
    withAgent();
    const { share } = engine();
    const lines: string[] = [];
    assert.equal(await share.share(agent()), 0);
    assert.equal(await undo(lines), 0, lines.join("\n"));
    assert.equal(existsSync(target()), false);
    assert.equal(readOpenCodeStore(paths()).items["agent:helper"], undefined);

    assert.equal(await share.share(agent()), 0);
    const text = readFileSync(target(), "utf8");
    assert.equal(await share.unshare(agent()), 0);
    assert.equal(existsSync(target()), false);
    assert.equal(await undo(lines), 0, lines.join("\n"));
    assert.equal(readFileSync(target(), "utf8"), text);
    assert.ok(readOpenCodeStore(paths()).items["agent:helper"]);
  });
});

describe("rule and agent status", () => {
  const rulePath = () => join(configDir, "rules", "style.md");
  const agentText = "---\nname: helper\ndescription: Helps.\n---\nBody\n";
  const ruleState = () =>
    opencodeRuleStates(paths()).find((item) => item.name === "style");
  const agentState = (cwd?: string) =>
    opencodeAgentStates(paths(), cwd ?? repo).find(
      (item) => item.name === "helper"
    );

  test("a rule is notShared, shared, then notShared again", async () => {
    put(rulePath(), "# style\n");
    put(configFile(), config);
    assert.equal(ruleState()?.state, "notShared");
    const { share } = engine();
    assert.equal(
      await share.share({ name: "style", kind: "rule", yes: true }),
      0
    );
    assert.equal(ruleState()?.state, "shared");
    assert.equal(
      await share.unshare({ name: "style", kind: "rule", yes: true }),
      0
    );
    assert.equal(ruleState()?.state, "notShared");
  });

  test("a rule entry agentry did not record is other", () => {
    put(rulePath(), "# style\n");
    put(configFile(), `{ "instructions": ["${ruleEntry(paths(), "style")}"] }`);
    assert.equal(ruleState()?.state, "other");
    assert.ok(ruleState()?.why);
  });

  test("a glob that already loads the rule is other", () => {
    put(rulePath(), "# style\n");
    put(configFile(), '{ "instructions": ["~/.claude/rules/*.md"] }');
    const state = ruleState();
    assert.equal(state?.state, "other");
    assert.match(state?.why ?? "", /already loads/);
  });

  test("an unreadable config makes a rule other", () => {
    put(rulePath(), "# style\n");
    put(configFile(), "{ not json");
    assert.equal(ruleState()?.state, "other");
  });

  test("an agent is notShared, shared, then notShared again", async () => {
    put(join(configDir, "agents", "helper.md"), agentText);
    assert.equal(agentState()?.state, "notShared");
    const { share } = engine();
    assert.equal(
      await share.share({ name: "helper", kind: "agent", yes: true }),
      0
    );
    assert.equal(agentState()?.state, "shared");
    assert.equal(
      await share.unshare({ name: "helper", kind: "agent", yes: true }),
      0
    );
    assert.equal(agentState()?.state, "notShared");
  });

  test("an agent file that does not match the record is other", async () => {
    put(join(configDir, "agents", "helper.md"), agentText);
    const { share } = engine();
    await share.share({ name: "helper", kind: "agent", yes: true });
    writeFileSync(join(oc, "agents", "helper.md"), "edited\n");
    assert.equal(agentState()?.state, "other");
    rmSync(join(oc, "agents", "helper.md"));
    rmSync(paths().opencodeShares);
    put(join(oc, "agents", "helper.md"), "mine\n");
    assert.equal(agentState()?.state, "other");
  });

  test("a repo agent of the same name is other", () => {
    put(join(configDir, "agents", "helper.md"), agentText);
    put(join(repo, ".opencode", "agents", "helper.md"), agentText);
    const state = agentState();
    assert.equal(state?.state, "other");
    assert.ok(state?.why);
  });
});
