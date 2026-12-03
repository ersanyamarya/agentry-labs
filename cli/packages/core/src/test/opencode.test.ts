import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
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
import { readSetupOwned } from "../copilot-share.js";
import { createData } from "../data.js";
import { createOpenCodeReader } from "../inventory/opencode.js";
import {
  createOpenCodeShare,
  opencodeRuleStates,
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
  root = realpathSync(mkdtempSync(join(tmpdir(), "agentry-opencode-")));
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
const env = () => ({
  AGENTRY_HOME: home,
  CLAUDE_CONFIG_DIR: configDir,
  XDG_CONFIG_HOME: xdg,
});
const paths = () => createPaths({ env: env() });
const read = (cwd = repo) => createOpenCodeReader(paths()).read({ cwd });

describe("paths", () => {
  test("opencodeDir follows XDG_CONFIG_HOME, defaulting to ~/.config/opencode", () => {
    assert.equal(paths().opencodeDir, oc);
    assert.equal(
      createPaths({ env: { AGENTRY_HOME: home } }).opencodeDir,
      join(home, ".config", "opencode")
    );
  });
});

describe("MCP", () => {
  test("reads the V2 shape, masks secrets, and keeps references", () => {
    put(
      join(oc, "opencode.jsonc"),
      `{
  // comments and trailing commas are valid here
  "mcp": {
    "servers": {
      "local": {
        "type": "local",
        "command": ["npx", "-y", "pkg"],
        "environment": { "API_KEY": "\${CONTEXT7_API_KEY}", "PASSWORD": "hunter2" },
      },
      "remote": {
        "type": "remote",
        "url": "https://mcp.example.com/mcp?key=abc123",
        "headers": { "Authorization": "Bearer sk-supersecretvalue1234567890" },
      },
      "off": { "type": "remote", "url": "https://off.example.com/mcp", "disabled": true },
    },
  },
}`
    );
    const result = read();
    assert.equal(result.present, true);
    assert.equal(result.shape, "v2");
    assert.equal(result.configFile, join(oc, "opencode.jsonc"));
    assert.deepEqual(result.mcp.map((server) => server.name).sort(), [
      "local",
      "off",
      "remote",
    ]);
    const local = result.mcp.find((server) => server.name === "local");
    assert.equal(local?.transport, "local");
    assert.equal(local?.command, "npx");
    assert.deepEqual(local?.args, ["-y", "pkg"]);
    assert.equal(local?.env?.API_KEY, "${CONTEXT7_API_KEY}");
    assert.equal(local?.env?.PASSWORD, "<masked>");
    const remote = result.mcp.find((server) => server.name === "remote");
    assert.equal(remote?.transport, "remote");
    assert.equal(remote?.headers?.Authorization, "Bearer <masked>");
    assert.match(remote?.url ?? "", /key=<masked>/);
    assert.equal(
      result.mcp.find((server) => server.name === "off")?.disabled,
      true
    );
  });

  test("reads the V1 shape without turning it into V2", () => {
    put(
      join(oc, "opencode.json"),
      JSON.stringify({
        mcp: {
          demo: {
            command: "node",
            args: ["server.js"],
            env: { TOKEN: "${TOKEN}" },
          },
        },
      })
    );
    const result = read();
    assert.equal(result.shape, "v1");
    assert.equal(result.mcp.length, 1);
    assert.equal(result.mcp[0]?.transport, "local");
    assert.equal(result.mcp[0]?.command, "node");
    assert.deepEqual(result.mcp[0]?.args, ["server.js"]);
    assert.equal(result.mcp[0]?.env?.TOKEN, "${TOKEN}");
  });

  test("reads a repo config and marks its servers as repo scope", () => {
    put(
      join(repo, "opencode.json"),
      JSON.stringify({
        instructions: ["./AGENTS.md"],
        mcp: { servers: { repo: { type: "local", command: ["x"] } } },
      })
    );
    const result = read();
    assert.equal(result.shape, "v2");
    assert.equal(result.mcp[0]?.scope, "repo");
    assert.deepEqual(
      result.instructions
        .filter((item) => item.source === "config")
        .map((item) => item.scope),
      ["repo"]
    );
  });
});

describe("instructions", () => {
  test("masks a token in an instructions URL", () => {
    put(
      join(oc, "opencode.json"),
      JSON.stringify({
        instructions: [
          "~/.claude/CLAUDE.md",
          "https://example.com/rules.md?token=abc123",
        ],
      })
    );
    assert.deepEqual(
      read()
        .instructions.filter((item) => item.source === "config")
        .map((item) => item.file),
      ["~/.claude/CLAUDE.md", "https://example.com/rules.md?token=<masked>"]
    );
  });

  test("uses ~/.claude/CLAUDE.md only when the global AGENTS.md is absent", () => {
    put(join(configDir, "CLAUDE.md"), "global\n");
    assert.deepEqual(
      read()
        .instructions.filter(
          (item) => item.scope === "user" && item.source === "claude"
        )
        .map((item) => item.file),
      [join(configDir, "CLAUDE.md")]
    );
    put(join(oc, "AGENTS.md"), "global opencode\n");
    const result = read();
    assert.equal(
      result.instructions.some(
        (item) => item.scope === "user" && item.source === "claude"
      ),
      false
    );
    assert.equal(
      result.instructions.some(
        (item) => item.scope === "user" && item.source === "agents"
      ),
      true
    );
  });
});

describe("agents and skills", () => {
  test("reads user and repo agents, using frontmatter or the path as the id", () => {
    put(
      join(oc, "agents", "reviewer.md"),
      "---\nname: reviewer\ndescription: reviews\n---\nbody\n"
    );
    put(
      join(oc, "agents", "team", "tester.md"),
      "---\ndescription: tests\n---\nbody\n"
    );
    put(
      join(repo, ".opencode", "agents", "repo.md"),
      "---\nname: repo-agent\n---\n"
    );
    assert.deepEqual(
      read().agents.map((agent) => `${agent.scope}:${agent.name}`),
      ["user:reviewer", "user:team/tester", "repo:repo-agent"]
    );
  });

  test("marks Claude and .agents skills native, and a higher-precedence folder shadows a lower one", () => {
    put(
      join(configDir, "skills", "from-claude", "SKILL.md"),
      "---\nname: from-claude\n---\n"
    );
    put(join(oc, "skills", "local", "SKILL.md"), "---\nname: local\n---\n");
    put(
      join(repo, ".opencode", "skills", "local", "SKILL.md"),
      "---\nname: local\n---\n"
    );
    put(join(oc, "skills", "single.md"), "---\nname: single\n---\n");
    const { skills } = read();
    const local = skills.filter((skill) => skill.name === "local");
    assert.equal(local.length, 2);
    assert.equal(local[0]?.shadowed, false);
    assert.equal(local[1]?.shadowed, true);
    assert.equal(local[0]?.native, false);
    assert.equal(
      skills.find((skill) => skill.name === "from-claude")?.native,
      true
    );
    assert.equal(
      skills.find((skill) => skill.name === "single")?.native,
      false
    );
  });
});

describe("data facade", () => {
  const config = () => join(oc, "opencode.json");
  const data = () =>
    createData({
      makePaths: () => paths(),
      fixOptions: { isTTY: () => false },
    });
  const setup = () => {
    put(
      join(configDir, ".claude.json"),
      JSON.stringify({
        mcpServers: {
          demo: {
            type: "http",
            url: "https://example.com/mcp",
            headers: { Authorization: "Bearer ${DEMO_TOKEN}" },
          },
        },
      })
    );
    put(config(), "{}\n");
    put(
      join(configDir, "skills", "native-one", "SKILL.md"),
      "---\nname: native-one\n---\n"
    );
  };
  const call = {
    action: "share",
    dir: repo,
    kind: "mcp",
    name: "demo",
  } as const;

  test("previewOpenCode of an MCP share is appliable and writes nothing", async () => {
    setup();
    const preview = await data().previewOpenCode(call);
    assert.equal(preview.appliable, true);
    assert.ok(preview.text.includes("[opencode-share]"));
    assert.equal(readFileSync(config(), "utf8"), "{}\n");
    assert.equal(existsSync(paths().opencodeShares), false);
  });

  test("applyOpenCode writes the entry with an {env:} reference", async () => {
    setup();
    const outcome = await data().applyOpenCode(call);
    assert.equal(outcome.ok, true);
    const text = readFileSync(config(), "utf8");
    assert.ok(text.includes("demo"));
    assert.ok(text.includes("{env:DEMO_TOKEN}"));
    assert.equal(existsSync(paths().opencodeShares), true);
  });

  test("a skill share preview is not appliable and says native", async () => {
    setup();
    const preview = await data().previewOpenCode({
      action: "share",
      dir: repo,
      kind: "skill",
      name: "native-one",
    });
    assert.equal(preview.appliable, false);
    assert.ok(preview.text.includes("already"));
    assert.equal(readFileSync(config(), "utf8"), "{}\n");
  });
});

describe("setup's instructions entries", () => {
  const manifest = () => join(configDir, "agentry", "install-manifest.json");
  const config = () => join(oc, "opencode.json");
  const setup = () => {
    put(join(configDir, "rules", "style.md"), "# style\n");
    put(
      manifest(),
      JSON.stringify({
        parts: {
          opencode: { instructions: [ruleEntry(paths(), "style"), 7] },
          copilot: { mcp: ["gh"], instructions: ["ignored"] },
        },
      })
    );
    put(
      config(),
      `${JSON.stringify({ instructions: [ruleEntry(paths(), "style")] }, null, 2)}\n`
    );
  };
  const engine = () => {
    const errors: string[] = [];
    const share = createOpenCodeShare(paths(), {
      out: () => undefined,
      err: (line: unknown) => errors.push(String(line)),
      isTTY: () => false,
    });
    return { share, errors };
  };

  test("a rule setup added reports other, and share and unshare refuse", async () => {
    setup();
    const before = readFileSync(config(), "utf8");
    assert.deepEqual(
      opencodeRuleStates(paths()).find((item) => item.name === "style"),
      {
        name: "style",
        state: "other",
        why: "Added by setup; remove it with setup uninstall --only opencode.",
      }
    );
    for (const op of ["share", "unshare"] as const) {
      const { share, errors } = engine();
      assert.equal(
        await share[op]({ kind: "rule", name: "style", yes: true, path: repo }),
        1
      );
      assert.ok(errors.some((line) => line.includes("added by setup")));
    }
    assert.equal(readFileSync(config(), "utf8"), before);
    assert.equal(existsSync(paths().opencodeShares), false);
  });

  test("readSetupOwned adds the instructions and keeps the Copilot sets", () => {
    setup();
    const owned = readSetupOwned(paths());
    assert.deepEqual(
      [...owned.opencodeInstructions],
      [ruleEntry(paths(), "style")]
    );
    assert.deepEqual([...owned.copilotMcp], ["gh"]);
    assert.deepEqual([...owned.opencodeMcp], []);
    assert.deepEqual([...owned.mcp], ["gh"]);
    assert.equal(owned.files.size, 0);
  });
});
