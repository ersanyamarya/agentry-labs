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
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { createCopilotShare } from "../copilot-share.js";
import { createOpenCodeShare } from "../opencode-share.js";
import { createPaths } from "../paths.js";
import { createSyncCommand } from "../sync-command.js";

let root: string;
let home: string;
let claude: string;
let ch: string;
let xdg: string;
let oc: string;
let repo: string;
let clock: number;
let lines: string[];
let errors: string[];

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "agentry-sync-")));
  home = join(root, "home");
  claude = join(home, ".claude");
  ch = join(home, ".copilot");
  xdg = join(root, "xdg");
  oc = join(xdg, "opencode");
  repo = join(root, "repo");
  for (const dir of [claude, ch, oc, repo]) {
    mkdirSync(dir, { recursive: true });
  }
  execFileSync("git", ["init", "-q"], { cwd: repo });
  clock = Date.UTC(2026, 11, 3, 12, 0, 0);
  lines = [];
  errors = [];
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
      CLAUDE_CONFIG_DIR: claude,
      XDG_CONFIG_HOME: xdg,
      COPILOT_HOME: "",
    },
    cwd: repo,
  });
const io = (
  extra: { confirm?: (q: string) => Promise<boolean>; tty?: boolean } = {}
) => ({
  out: (line: unknown) => lines.push(String(line)),
  err: (line: unknown) => errors.push(String(line)),
  isTTY: () => extra.tty ?? false,
  confirm: extra.confirm,
  // One second per call, so each backup set sorts after the one before.
  now: () => {
    clock += 1000;
    return new Date(clock);
  },
});
const sync = (
  args: Parameters<ReturnType<typeof createSyncCommand>["run"]>[0] = {},
  extra?: Parameters<typeof io>[0]
) => createSyncCommand(paths(), io(extra)).run({ path: repo, ...args });

const AGENT = (description: string) =>
  `---\nname: rev\ndescription: ${description}\n---\nYou review code.\n`;
const agentFile = () => join(oc, "agents", "rev.md");
const shareAgent = async () => {
  put(join(claude, "agents", "rev.md"), AGENT("Reviews code"));
  expect(
    await createOpenCodeShare(paths(), io()).share({
      kind: "agent",
      name: "rev",
      yes: true,
      path: repo,
    })
  ).toBe(0);
};
const shareCopilotRule = async () => {
  put(join(claude, "rules", "style.md"), "# Style\n\nShort sentences.\n");
  expect(
    await createCopilotShare(paths(), io()).share({
      kind: "rule",
      name: "style",
      yes: true,
      path: repo,
    })
  ).toBe(0);
};
const copilotRuleFile = () => join(ch, "instructions", "style.instructions.md");

describe("agentry sync", () => {
  test("nothing to sync exits 0 and prints so", async () => {
    expect(await sync()).toBe(0);
    expect(lines.join("\n")).toContain("Nothing to sync.");
  });

  test("--quiet prints nothing when there is nothing to do", async () => {
    expect(await sync({ quiet: true })).toBe(0);
    expect(lines).toEqual([]);
    expect(errors).toEqual([]);
  });

  test("--quiet applies without asking and prints one line; the next run prints nothing", async () => {
    await shareAgent();
    put(join(claude, "agents", "rev.md"), AGENT("Reviews everything"));
    lines.length = 0;
    expect(await sync({ quiet: true })).toBe(0);
    expect(readFileSync(agentFile(), "utf8")).toContain("Reviews everything");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^agentry sync: \d+ items? synced/);
    lines.length = 0;
    expect(await sync({ quiet: true })).toBe(0);
    expect(lines).toEqual([]);
  });

  test("--quiet --dry-run prints nothing and writes nothing", async () => {
    await shareAgent();
    put(join(claude, "agents", "rev.md"), AGENT("Reviews everything"));
    const before = readFileSync(agentFile(), "utf8");
    lines.length = 0;
    expect(await sync({ quiet: true, dryRun: true })).toBe(0);
    expect(lines).toEqual([]);
    expect(readFileSync(agentFile(), "utf8")).toBe(before);
  });

  test("--quiet with --json is a usage error", async () => {
    expect(await sync({ quiet: true, json: true })).toBe(2);
    expect(errors.join("\n")).toContain("--quiet and --json");
  });

  test("a dry run lists the outdated agent and writes nothing", async () => {
    await shareAgent();
    put(join(claude, "agents", "rev.md"), AGENT("Reviews everything"));
    const before = readFileSync(agentFile(), "utf8");
    expect(await sync({ dryRun: true })).toBe(0);
    expect(lines.join("\n")).toContain("agent rev");
    expect(readFileSync(agentFile(), "utf8")).toBe(before);
  });

  test("without --yes and without a terminal it asks to re-run", async () => {
    await shareAgent();
    put(join(claude, "agents", "rev.md"), AGENT("Reviews everything"));
    const before = readFileSync(agentFile(), "utf8");
    expect(await sync()).toBe(0);
    expect(lines.join("\n")).toContain("Re-run with --yes to apply.");
    expect(readFileSync(agentFile(), "utf8")).toBe(before);
  });

  test("--yes refreshes an outdated OpenCode agent and removes a gone Copilot rule share", async () => {
    await shareAgent();
    await shareCopilotRule();
    put(join(claude, "agents", "rev.md"), AGENT("Reviews everything"));
    rmSync(join(claude, "rules", "style.md"));
    expect(existsSync(copilotRuleFile())).toBe(true);
    expect(await sync({ yes: true })).toBe(0);
    expect(readFileSync(agentFile(), "utf8")).toContain("Reviews everything");
    expect(existsSync(copilotRuleFile())).toBe(false);
    // The next run has nothing left to do.
    lines.length = 0;
    expect(await sync({ yes: true })).toBe(0);
    expect(lines.join("\n")).toContain("Nothing to sync.");
  });

  test("a declined confirm writes nothing", async () => {
    await shareAgent();
    put(join(claude, "agents", "rev.md"), AGENT("Reviews everything"));
    const before = readFileSync(agentFile(), "utf8");
    expect(
      await sync({}, { tty: true, confirm: () => Promise.resolve(false) })
    ).toBe(0);
    expect(readFileSync(agentFile(), "utf8")).toBe(before);
  });

  test("an accepted confirm applies", async () => {
    await shareAgent();
    put(join(claude, "agents", "rev.md"), AGENT("Reviews everything"));
    expect(
      await sync({}, { tty: true, confirm: () => Promise.resolve(true) })
    ).toBe(0);
    expect(readFileSync(agentFile(), "utf8")).toContain("Reviews everything");
  });

  test("shares unshared items with every present agent", async () => {
    put(join(claude, "agents", "rev.md"), AGENT("Reviews code"));
    put(join(claude, "rules", "style.md"), "# Style\n\nShort sentences.\n");
    expect(await sync({ dryRun: true })).toBe(0);
    expect(lines).toContain("Copilot: write rule style");
    expect(lines).toContain("OpenCode: write agent rev");
    expect(existsSync(copilotRuleFile())).toBe(false);
    lines.length = 0;
    expect(await sync({ yes: true })).toBe(0);
    expect(existsSync(copilotRuleFile())).toBe(true);
    expect(existsSync(agentFile())).toBe(true);
    expect(lines).toContain("Synced 4 items.");
    lines.length = 0;
    expect(await sync({ yes: true })).toBe(0);
    expect(lines.join("\n")).toContain("Nothing to sync.");
  });

  test("a target that is missing is skipped quietly", async () => {
    rmSync(ch, { recursive: true, force: true });
    expect(await sync({ yes: true })).toBe(0);
    expect(errors).toEqual([]);
  });

  test("a changed copy is left alone and is not a failure", async () => {
    await shareAgent();
    put(agentFile(), "edited by hand\n");
    put(join(claude, "agents", "rev.md"), AGENT("Reviews everything"));
    expect(await sync({ yes: true })).toBe(0);
    expect(readFileSync(agentFile(), "utf8")).toBe("edited by hand\n");
    expect(lines.join("\n")).toContain("left agent/rev alone");
  });

  test("a gone item whose copy changed is a note, not a failure; nothing is written", async () => {
    await shareAgent();
    put(agentFile(), "edited by hand\n");
    rmSync(join(claude, "agents", "rev.md"));
    expect(await sync({ yes: true })).toBe(0);
    expect(lines.join("\n")).toContain("OpenCode: skipped agent/rev");
    expect(readFileSync(agentFile(), "utf8")).toBe("edited by hand\n");
  });

  test("usage: --yes with --dry-run, and --json without either, exit 2", async () => {
    expect(await sync({ yes: true, dryRun: true })).toBe(2);
    expect(await sync({ json: true })).toBe(2);
  });

  test("--json --dry-run prints the report", async () => {
    await shareAgent();
    put(join(claude, "agents", "rev.md"), AGENT("Reviews everything"));
    lines.length = 0;
    const printed: string[] = [];
    const original = console.log;
    console.log = (line: unknown) => printed.push(String(line));
    try {
      expect(await sync({ json: true, dryRun: true })).toBe(0);
    } finally {
      console.log = original;
    }
    const report = JSON.parse(printed.join("\n"));
    expect(report).toMatchObject({
      version: 1,
      dryRun: true,
      ok: true,
      exitCode: 0,
    });
    const target = report.targets.find(
      (t: { target: string }) => t.target === "opencode"
    );
    expect(target.items).toEqual([
      { kind: "agent", name: "rev", drift: "outdated", action: "refresh" },
    ]);
    expect(report.targets.map((t: { target: string }) => t.target)).toEqual([
      "copilot",
      "opencode",
    ]);
    expect(lines).toEqual([]);
  });
});
