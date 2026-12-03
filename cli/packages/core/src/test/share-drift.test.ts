import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { createCopilotShare } from "../copilot-share.js";
import { parseJsonc } from "../jsonc-edit.js";
import { messages } from "../messages.js";
import { createOpenCodeShare, ruleEntry } from "../opencode-share.js";
import { createPaths } from "../paths.js";
import { copilotDrift, type DriftItem, opencodeDrift } from "../share-drift.js";

const words = messages().sync.drift;

let root: string;
let home: string;
let claude: string;
let ch: string;
let xdg: string;
let oc: string;
let repo: string;
let src: string;
let clock: number;
let lines: string[];

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "agentry-drift-")));
  home = join(root, "home");
  claude = join(home, ".claude");
  ch = join(home, ".copilot");
  xdg = join(root, "xdg");
  oc = join(xdg, "opencode");
  repo = join(root, "repo");
  src = join(root, "src");
  for (const dir of [claude, ch, oc, repo, src]) {
    mkdirSync(dir, { recursive: true });
  }
  execFileSync("git", ["init", "-q"], { cwd: repo });
  clock = Date.UTC(2026, 11, 3, 12, 0, 0);
  lines = [];
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const put = (file: string, content: string) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
};
const link = (file: string, target: string) => {
  mkdirSync(dirname(file), { recursive: true });
  symlinkSync(target, file);
};
const rm = (file: string) => rmSync(file, { recursive: true, force: true });
const paths = (agentryHome = home) =>
  createPaths({
    env: {
      AGENTRY_HOME: agentryHome,
      CLAUDE_CONFIG_DIR: claude,
      XDG_CONFIG_HOME: xdg,
      COPILOT_HOME: "",
    },
    cwd: repo,
  });
const io = {
  out: (line: unknown) => lines.push(String(line)),
  err: (line: unknown) => lines.push(String(line)),
  isTTY: () => false,
  // One second per call, so each backup set sorts after the one before.
  now: () => {
    clock += 1000;
    return new Date(clock);
  },
};
const sha256 = (text: string) =>
  createHash("sha256").update(text).digest("hex");

// Every path under root with what it is (kind, mtime, content hash or link target), to prove drift writes nothing.
const tree = (dir: string = root): string[] =>
  readdirSync(dir).flatMap((name) => {
    const file = join(dir, name);
    const stat = lstatSync(file);
    if (stat.isSymbolicLink()) {
      return [`${file} link ${readlinkSync(file)} ${stat.mtimeMs}`];
    }
    if (stat.isDirectory()) {
      return [`${file} dir ${stat.mtimeMs}`, ...tree(file)];
    }
    return [
      `${file} file ${sha256(readFileSync(file, "utf8"))} ${stat.mtimeMs}`,
    ];
  });
const readOnly = (fn: () => DriftItem[]): DriftItem[] => {
  const before = tree();
  const items = fn();
  expect(tree()).toEqual(before);
  return items;
};
const copilot = (agentryHome?: string) =>
  readOnly(() => copilotDrift(paths(agentryHome)));
const opencode = (agentryHome?: string) =>
  readOnly(() => opencodeDrift(paths(agentryHome)));
const only = (items: DriftItem[]): DriftItem => {
  expect(items).toHaveLength(1);
  return items[0] as DriftItem;
};

// ---- Claude originals ----

const SKILL = "---\nname: demo\ndescription: A demo\n---\nbody\n";
const AGENT = (description = "Reviews code") =>
  `---\nname: rev\ndescription: ${description}\n---\nYou review code.\n`;
// The skill and agent are links into src/, so a test can move their targets and keep the Claude item.
const claudeSkill = (dir = join(src, "demo")) => {
  put(join(dir, "SKILL.md"), SKILL);
  rm(join(claude, "skills", "demo"));
  link(join(claude, "skills", "demo"), dir);
};
const claudeLinkedAgent = (file = join(src, "rev.md")) => {
  put(file, AGENT());
  rm(join(claude, "agents", "rev.md"));
  link(join(claude, "agents", "rev.md"), file);
};
const claudeAgent = (description?: string) =>
  put(join(claude, "agents", "rev.md"), AGENT(description));
const claudeRule = (text = "# Style\n\nUse short sentences.\n") =>
  put(join(claude, "rules", "style.md"), text);
const claudeServers = (servers: Record<string, unknown>) =>
  put(join(claude, ".claude.json"), JSON.stringify({ mcpServers: servers }));
const ctx = (url = "https://example.com/mcp", type = "http") => ({
  ctx: { type, url },
});

// ---- engines ----

const copilotEngine = (agentryHome?: string) =>
  createCopilotShare(paths(agentryHome), io);
const opencodeEngine = (agentryHome?: string) =>
  createOpenCodeShare(paths(agentryHome), io);
const copilotShare = (kind: DriftItem["kind"], name: string) =>
  copilotEngine().share({ kind, name, path: repo, yes: true });
const copilotUnshare = (kind: DriftItem["kind"], name: string) =>
  copilotEngine().unshare({ kind, name, path: repo, yes: true });
const opencodeShare = (kind: "agent" | "rule" | "mcp", name: string) =>
  opencodeEngine().share({ kind, name, path: repo, yes: true });
const opencodeUnshare = (
  kind: "agent" | "rule" | "mcp",
  name: string,
  agentryHome?: string
) => opencodeEngine(agentryHome).unshare({ kind, name, path: repo, yes: true });

const shared = async (code: Promise<number>) => {
  expect(await code, lines.join("\n")).toBe(0);
};
const mcpFile = () => join(ch, "mcp-config.json");
const ocConfig = () => join(oc, "opencode.json");
const editJson = (file: string, edit: (json: any) => void) => {
  const json = parseJsonc(readFileSync(file, "utf8"));
  edit(json);
  writeFileSync(file, `${JSON.stringify(json, null, 2)}\n`);
};

describe("empty stores", () => {
  test("no record gives no item, even with Claude items around", () => {
    claudeSkill();
    claudeAgent();
    claudeRule();
    claudeServers(ctx());
    expect(copilot()).toEqual([]);
    expect(opencode()).toEqual([]);
  });
});

describe("copilot skill", () => {
  const kind = "skill";
  const copy = () => join(ch, "skills", "demo");
  beforeEach(async () => {
    claudeSkill();
    await shared(copilotShare(kind, "demo"));
  });

  test("ok", () => {
    expect(only(copilot())).toEqual({
      target: "copilot",
      kind,
      name: "demo",
      drift: "ok",
    });
  });
  test("ok: the Claude link is off but the library folder is still there", () => {
    rm(join(claude, "skills", "demo"));
    expect(only(copilot()).drift).toBe("ok");
  });
  test("gone, and unshare removes the dangling link", async () => {
    rm(join(src, "demo"));
    rm(join(claude, "skills", "demo"));
    expect(only(copilot())).toEqual({
      target: "copilot",
      kind,
      name: "demo",
      drift: "gone",
    });
    await shared(copilotUnshare(kind, "demo"));
    expect(copilot()).toEqual([]);
    expect(() => lstatSync(copy())).toThrow();
  });
  test("gone wins over changed, with why", () => {
    rm(join(src, "demo"));
    rm(join(claude, "skills", "demo"));
    rm(copy());
    mkdirSync(copy());
    expect(only(copilot())).toMatchObject({
      drift: "gone",
      why: words.goneChanged,
    });
  });
  test("gone with the copy already missing has no why", () => {
    rm(join(src, "demo"));
    rm(join(claude, "skills", "demo"));
    rm(copy());
    expect(only(copilot())).toEqual({
      target: "copilot",
      kind,
      name: "demo",
      drift: "gone",
    });
  });
  test("changed: the link points elsewhere", () => {
    rm(copy());
    link(copy(), root);
    expect(only(copilot())).toMatchObject({
      drift: "changed",
      why: words.changed,
    });
  });
  test("changed: the link is missing", () => {
    rm(copy());
    expect(only(copilot())).toMatchObject({
      drift: "changed",
      why: words.missing,
    });
  });
  test("outdated: the target moved, and unshare then share relinks", async () => {
    rm(join(src, "demo"));
    claudeSkill(join(src, "moved"));
    expect(only(copilot())).toEqual({
      target: "copilot",
      kind,
      name: "demo",
      drift: "outdated",
    });
    await shared(copilotUnshare(kind, "demo"));
    await shared(copilotShare(kind, "demo"));
    expect(readlinkSync(copy())).toBe(join(src, "moved"));
    expect(only(copilot()).drift).toBe("ok");
  });
  test("outdated with why: the Claude skill is broken", () => {
    rm(join(src, "demo"));
    rm(join(claude, "skills", "demo"));
    mkdirSync(join(claude, "skills", "demo"));
    expect(only(copilot())).toMatchObject({
      drift: "outdated",
      why: expect.stringContaining("No skill demo"),
    });
  });
});

describe("copilot agent", () => {
  const kind = "agent";
  const copy = () => join(ch, "agents", "rev.md");
  beforeEach(async () => {
    claudeLinkedAgent();
    await shared(copilotShare(kind, "rev"));
  });

  test("ok, also after the agent is edited (a link is never outdated)", () => {
    put(join(src, "rev.md"), AGENT("Edited"));
    expect(only(copilot())).toEqual({
      target: "copilot",
      kind,
      name: "rev",
      drift: "ok",
    });
  });
  test("gone, and unshare removes the dangling link", async () => {
    rm(join(src, "rev.md"));
    rm(join(claude, "agents", "rev.md"));
    expect(only(copilot()).drift).toBe("gone");
    await shared(copilotUnshare(kind, "rev"));
    expect(copilot()).toEqual([]);
  });
  test("gone wins over changed, with why", () => {
    rm(join(src, "rev.md"));
    rm(join(claude, "agents", "rev.md"));
    rm(copy());
    put(copy(), "mine\n");
    expect(only(copilot())).toMatchObject({
      drift: "gone",
      why: words.goneChanged,
    });
  });
  test("changed: a file replaced the link", () => {
    rm(copy());
    put(copy(), "mine\n");
    expect(only(copilot())).toMatchObject({ drift: "changed" });
  });
  test("changed: the link is missing", () => {
    rm(copy());
    expect(only(copilot())).toMatchObject({
      drift: "changed",
      why: words.missing,
    });
  });
  test("outdated: the target is gone but the Claude agent is a file now", async () => {
    rm(join(src, "rev.md"));
    rm(join(claude, "agents", "rev.md"));
    claudeAgent();
    expect(only(copilot()).drift).toBe("outdated");
    expect(only(copilot()).why).toBeUndefined();
    await shared(copilotUnshare(kind, "rev"));
    await shared(copilotShare(kind, "rev"));
    expect(only(copilot()).drift).toBe("ok");
  });
});

describe("copilot rule", () => {
  const kind = "rule";
  const copy = () => join(ch, "instructions", "style.instructions.md");
  beforeEach(async () => {
    claudeRule();
    await shared(copilotShare(kind, "style"));
  });

  test("ok", () => {
    expect(only(copilot()).drift).toBe("ok");
  });
  test("gone, and unshare deletes the generated file", async () => {
    rm(join(claude, "rules", "style.md"));
    expect(only(copilot()).drift).toBe("gone");
    await shared(copilotUnshare(kind, "style"));
    expect(copilot()).toEqual([]);
    expect(() => lstatSync(copy())).toThrow();
  });
  test("gone wins over changed, with why", () => {
    rm(join(claude, "rules", "style.md"));
    put(copy(), "edited\n");
    expect(only(copilot())).toMatchObject({
      drift: "gone",
      why: words.goneChanged,
    });
  });
  test("changed: the file was edited", () => {
    put(copy(), "edited\n");
    expect(only(copilot())).toMatchObject({
      drift: "changed",
      why: words.changed,
    });
  });
  test("changed: the file is missing", () => {
    rm(copy());
    expect(only(copilot())).toMatchObject({
      drift: "changed",
      why: words.missing,
    });
  });
  test("changed: setup now owns the file", () => {
    put(
      join(claude, "agentry", "install-manifest.json"),
      JSON.stringify({ parts: { copilot: { files: [{ path: copy() }] } } })
    );
    expect(only(copilot()).drift).toBe("changed");
  });
  test("outdated: the Claude rule was edited, and unshare then share rewrites it", async () => {
    claudeRule("# Style\n\nUse plain words.\n");
    expect(only(copilot()).drift).toBe("outdated");
    await shared(copilotUnshare(kind, "style"));
    await shared(copilotShare(kind, "style"));
    expect(readFileSync(copy(), "utf8")).toContain("Use plain words.");
    expect(only(copilot()).drift).toBe("ok");
  });
});

describe("copilot mcp", () => {
  const kind = "mcp";
  beforeEach(async () => {
    claudeServers(ctx());
    await shared(copilotShare(kind, "ctx"));
  });

  test("ok", () => {
    expect(only(copilot())).toEqual({
      target: "copilot",
      kind,
      name: "ctx",
      drift: "ok",
    });
  });
  test("gone, and unshare removes the entry", async () => {
    claudeServers({});
    expect(only(copilot()).drift).toBe("gone");
    await shared(copilotUnshare(kind, "ctx"));
    expect(copilot()).toEqual([]);
    expect(JSON.parse(readFileSync(mcpFile(), "utf8")).mcpServers).toEqual({});
  });
  test("gone wins over changed, with why", () => {
    claudeServers({});
    editJson(mcpFile(), (json) => {
      json.mcpServers.ctx.url = "https://mine.example/mcp";
    });
    expect(only(copilot())).toMatchObject({
      drift: "gone",
      why: words.goneChanged,
    });
  });
  test("changed: the entry was edited", () => {
    editJson(mcpFile(), (json) => {
      json.mcpServers.ctx.url = "https://mine.example/mcp";
    });
    expect(only(copilot())).toMatchObject({
      drift: "changed",
      why: words.changed,
    });
  });
  test("changed: the entry is missing", () => {
    editJson(mcpFile(), (json) => {
      json.mcpServers = {};
    });
    expect(only(copilot())).toMatchObject({
      drift: "changed",
      why: words.missing,
    });
  });
  test("changed: mcp-config.json does not parse", () => {
    writeFileSync(mcpFile(), "{ not json");
    expect(only(copilot())).toMatchObject({
      drift: "changed",
      why: words.unreadable("~/.copilot/mcp-config.json"),
    });
  });
  test("outdated: the Claude server changed, and unshare then share rewrites it", async () => {
    claudeServers(ctx("https://example.com/v2"));
    expect(only(copilot())).toEqual({
      target: "copilot",
      kind,
      name: "ctx",
      drift: "outdated",
    });
    await shared(copilotUnshare(kind, "ctx"));
    await shared(copilotShare(kind, "ctx"));
    expect(JSON.parse(readFileSync(mcpFile(), "utf8")).mcpServers.ctx.url).toBe(
      "https://example.com/v2"
    );
    expect(only(copilot()).drift).toBe("ok");
  });
  test("outdated with why: the translation now refuses", () => {
    claudeServers(ctx("https://example.com/mcp", "bogus"));
    const item = only(copilot());
    expect(item.drift).toBe("outdated");
    expect(item.why).toContain("bogus");
  });
  test("an unreadable ~/.claude.json is not gone", () => {
    put(join(claude, ".claude.json"), "{ not json");
    expect(only(copilot())).toMatchObject({
      drift: "outdated",
      why: words.claudeUnreadable("~/.claude/.claude.json"),
    });
  });
});

describe("opencode agent", () => {
  const kind = "agent";
  const copy = () => join(oc, "agents", "rev.md");
  beforeEach(async () => {
    claudeAgent();
    await shared(opencodeShare(kind, "rev"));
  });

  test("ok", () => {
    expect(only(opencode())).toEqual({
      target: "opencode",
      kind,
      name: "rev",
      drift: "ok",
    });
  });
  test("gone, and unshare deletes the generated file", async () => {
    rm(join(claude, "agents", "rev.md"));
    expect(only(opencode()).drift).toBe("gone");
    await shared(opencodeUnshare(kind, "rev"));
    expect(opencode()).toEqual([]);
    expect(() => lstatSync(copy())).toThrow();
  });
  test("gone wins over changed, with why", () => {
    rm(join(claude, "agents", "rev.md"));
    put(copy(), "mine\n");
    expect(only(opencode())).toMatchObject({
      drift: "gone",
      why: words.goneChanged,
    });
  });
  test("changed: the file was edited", () => {
    put(copy(), "mine\n");
    expect(only(opencode())).toMatchObject({
      drift: "changed",
      why: words.changed,
    });
  });
  test("changed: the file is missing", () => {
    rm(copy());
    expect(only(opencode())).toMatchObject({
      drift: "changed",
      why: words.missing,
    });
  });
  test("outdated: the Claude agent changed, and unshare then share rewrites it", async () => {
    claudeAgent("Reviews code carefully");
    expect(only(opencode()).drift).toBe("outdated");
    await shared(opencodeUnshare(kind, "rev"));
    await shared(opencodeShare(kind, "rev"));
    expect(readFileSync(copy(), "utf8")).toContain("Reviews code carefully");
    expect(only(opencode()).drift).toBe("ok");
  });
  test("outdated with why: the translation now refuses", () => {
    put(join(claude, "agents", "rev.md"), "---\nname: rev\n---\nbody\n");
    const item = only(opencode());
    expect(item.drift).toBe("outdated");
    expect(item.why).toBe(messages().opencode.agents.noDescription);
  });
});

describe("opencode rule", () => {
  const kind = "rule";
  const instructions = (): unknown =>
    (parseJsonc(readFileSync(ocConfig(), "utf8")) as { instructions?: unknown })
      .instructions;
  beforeEach(async () => {
    claudeRule();
    await shared(opencodeShare(kind, "style"));
  });

  test("ok, also after the rule text changes (OpenCode reads the file)", () => {
    claudeRule("# Style\n\nUse plain words.\n");
    expect(only(opencode())).toEqual({
      target: "opencode",
      kind,
      name: "style",
      drift: "ok",
    });
  });
  test("gone, and unshare removes the instructions entry", async () => {
    rm(join(claude, "rules", "style.md"));
    expect(only(opencode())).toEqual({
      target: "opencode",
      kind,
      name: "style",
      drift: "gone",
    });
    await shared(opencodeUnshare(kind, "style"));
    expect(opencode()).toEqual([]);
    expect(instructions()).toBeUndefined();
  });
  test("gone wins over changed, with why", () => {
    rm(join(claude, "rules", "style.md"));
    writeFileSync(ocConfig(), "{ not json");
    expect(only(opencode())).toMatchObject({
      drift: "gone",
      why: words.goneChanged,
    });
  });
  test("changed: the entry was removed", () => {
    editJson(ocConfig(), (json) => {
      json.instructions = ["other.md"];
    });
    expect(only(opencode())).toMatchObject({
      drift: "changed",
      why: words.missing,
    });
  });
  test("changed: the config does not parse", () => {
    writeFileSync(ocConfig(), "{ not json");
    expect(only(opencode())).toMatchObject({
      drift: "changed",
      why: words.unreadable(ocConfig()),
    });
  });
  test("changed: setup now lists the entry", () => {
    put(
      join(claude, "agentry", "install-manifest.json"),
      JSON.stringify({
        parts: { opencode: { instructions: [ruleEntry(paths(), "style")] } },
      })
    );
    expect(only(opencode()).drift).toBe("changed");
  });
  test("outdated with why: the entry moved, and unshare cannot remove the old one", async () => {
    const other = join(root, "home2");
    mkdirSync(other);
    const old = ruleEntry(paths(), "style");
    const now = ruleEntry(paths(other), "style");
    expect(old).toBe("~/.claude/rules/style.md");
    expect(now).toBe(join(claude, "rules", "style.md"));
    expect(only(opencode(other))).toEqual({
      target: "opencode",
      kind,
      name: "style",
      drift: "outdated",
      why: words.entryMoved(old, now, ocConfig(), "style"),
    });
    // This is why sync must not act: unshare looks for the new entry, says "not shared" and keeps the old one.
    await shared(opencodeUnshare(kind, "style", other));
    expect(instructions()).toEqual([old]);
  });
  test("gone with why when the entry moved too", () => {
    const other = join(root, "home2");
    mkdirSync(other);
    rm(join(claude, "rules", "style.md"));
    expect(only(opencode(other))).toMatchObject({
      drift: "gone",
      why: expect.stringContaining("agentry opencode unshare cannot remove it"),
    });
  });
});

describe("opencode mcp", () => {
  const kind = "mcp";
  const servers = (): Record<string, any> =>
    (parseJsonc(readFileSync(ocConfig(), "utf8")) as any).mcp.servers;
  beforeEach(async () => {
    claudeServers(ctx());
    await shared(opencodeShare(kind, "ctx"));
  });

  test("ok", () => {
    expect(only(opencode())).toEqual({
      target: "opencode",
      kind,
      name: "ctx",
      drift: "ok",
    });
  });
  test("gone, and unshare removes the entry and the containers it made", async () => {
    claudeServers({});
    expect(only(opencode()).drift).toBe("gone");
    await shared(opencodeUnshare(kind, "ctx"));
    expect(opencode()).toEqual([]);
    expect(parseJsonc(readFileSync(ocConfig(), "utf8"))).toEqual({});
  });
  test("gone wins over changed, with why", () => {
    claudeServers({});
    editJson(ocConfig(), (json) => {
      json.mcp.servers.ctx.url = "https://mine.example/mcp";
    });
    expect(only(opencode())).toMatchObject({
      drift: "gone",
      why: words.goneChanged,
    });
  });
  test("changed: the entry was edited", () => {
    editJson(ocConfig(), (json) => {
      json.mcp.servers.ctx.url = "https://mine.example/mcp";
    });
    expect(only(opencode())).toMatchObject({
      drift: "changed",
      why: words.changed,
    });
  });
  test("changed: the entry is missing", () => {
    editJson(ocConfig(), (json) => {
      json.mcp.servers = {};
    });
    expect(only(opencode())).toMatchObject({
      drift: "changed",
      why: words.missing,
    });
  });
  test("changed: an opencode.json now sits next to the shared opencode.jsonc", async () => {
    rm(ocConfig());
    rm(join(claude, "agentry", "opencode-shares.json"));
    put(join(oc, "opencode.jsonc"), "{}\n");
    await shared(opencodeShare(kind, "ctx"));
    put(ocConfig(), "{}\n");
    expect(only(opencode())).toMatchObject({ drift: "changed" });
  });
  test("outdated: the Claude server changed, and unshare then share rewrites it", async () => {
    claudeServers(ctx("https://example.com/v2"));
    expect(only(opencode())).toEqual({
      target: "opencode",
      kind,
      name: "ctx",
      drift: "outdated",
    });
    await shared(opencodeUnshare(kind, "ctx"));
    await shared(opencodeShare(kind, "ctx"));
    expect(servers().ctx.url).toBe("https://example.com/v2");
    expect(only(opencode()).drift).toBe("ok");
  });
  test("outdated with why: the translation now refuses", () => {
    claudeServers(ctx("https://example.com/mcp", "bogus"));
    const item = only(opencode());
    expect(item.drift).toBe("outdated");
    expect(item.why).toContain("bogus");
  });
  test("an unreadable ~/.claude.json is not gone", () => {
    put(join(claude, ".claude.json"), "{ not json");
    expect(only(opencode())).toMatchObject({
      drift: "outdated",
      why: words.claudeUnreadable("~/.claude/.claude.json"),
    });
  });
});

describe("both targets", () => {
  test("each target lists only its own records, sorted by kind then name", async () => {
    claudeRule();
    claudeAgent();
    claudeServers(ctx());
    await shared(copilotShare("rule", "style"));
    await shared(copilotShare("mcp", "ctx"));
    await shared(copilotShare("agent", "rev"));
    await shared(opencodeShare("mcp", "ctx"));
    await shared(opencodeShare("rule", "style"));
    expect(copilot().map((item) => `${item.kind}:${item.name}`)).toEqual([
      "agent:rev",
      "rule:style",
      "mcp:ctx",
    ]);
    expect(
      opencode().map((item) => `${item.target}:${item.kind}:${item.name}`)
    ).toEqual(["opencode:rule:style", "opencode:mcp:ctx"]);
  });
});
