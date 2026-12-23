import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, test } from "vitest";
import { createPaths, type Paths } from "../paths.js";
import { createUsage, type UsageData } from "../usage.js";
import { readClaudeLog } from "../usage-claude.js";
import { createUsageStore } from "../usage-store.js";

const PRIVATE = "my private words";
const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date();
const ago = (days: number) => new Date(NOW.getTime() - days * DAY);
let root: string;
let home: string;
let paths: Paths;
let lines: string[];

const put = (path: string, text: string) => {
  mkdirSync(dirname(join(home, path)), { recursive: true });
  writeFileSync(join(home, path), text);
};
const skill = (name: string, words = "What it does.") =>
  put(
    `.claude/skills/${name}/SKILL.md`,
    `---\nname: ${name}\ndescription: ${words}\n---\n`
  );
const record = (type: string, content: unknown, days: number, more = {}) => ({
  type,
  timestamp: ago(days).toISOString(),
  sessionId: "s1",
  cwd: "/work/a",
  uuid: `u${Math.random()}`,
  message: { role: type, content },
  ...more,
});
const call = (id: string, name: string, days = 1, input = {}, more = {}) =>
  record(
    "assistant",
    [{ type: "tool_use", id, name, input: { ...input, args: PRIVATE } }],
    days,
    more
  );
const useSkill = (id: string, name: string, days = 1, more = {}) =>
  call(id, "Skill", days, { skill: name }, more);
const log = (name: string, records: unknown[], days = 0) => {
  const path = `.claude/projects/${name}.jsonl`;
  put(
    path,
    records
      .map((one) => (typeof one === "string" ? one : JSON.stringify(one)))
      .join("\n")
  );
  utimesSync(join(home, path), ago(days), ago(days));
};
const usage = () =>
  createUsage(paths, {
    now: () => NOW,
    out: (line) => lines.push(line),
    err: (line) => lines.push(line),
  });
const collect = (days?: number) => usage().collect({ cwd: home, days });
const item = (data: UsageData, name: string) => {
  const found = data.items.find((one) => one.name === name);
  assert.ok(found, name);
  return found;
};

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "agentry-usage-")));
  home = join(root, "home");
  mkdirSync(home);
  paths = createPaths({ cwd: home, env: { AGENTRY_HOME: home } });
  lines = [];
  put(
    ".claude.json",
    JSON.stringify({
      mcpServers: { "my docs": { command: "docs" }, my: { command: "my" } },
    })
  );
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("counting", () => {
  test("repeated calls, forks and broken lines: each call id counts once", async () => {
    skill("one");
    const first = useSkill("t1", "one", 3);
    log("a/s1", [
      first,
      first,
      "{ broken",
      `{"name":"Skill"`,
      useSkill("t2", "one", 2),
      useSkill("t2", "one", 2),
    ]);
    log("a/s2", [
      { ...first, sessionId: "s2" },
      useSkill("t3", "one", 1, { sessionId: "s2" }),
    ]);
    log("a/s1/subagents/x", [useSkill("t4", "one", 4)]);
    const one = item(await collect(), "one");
    assert.equal(one.uses, 4);
    assert.equal(one.sessions, 2);
    assert.equal(one.lastUse, ago(1).toISOString());
  });

  test("typed commands count for a skill; Claude Code's own commands are left out", async () => {
    skill("one");
    log("a/s", [
      record(
        "user",
        "<command-name>/one</command-name>\n<command-args>x</command-args>",
        1
      ),
      record(
        "user",
        "<command-message>one</command-message>\n<command-name>/one</command-name>",
        2
      ),
      record("user", "<command-name>/model</command-name>", 1),
      record("user", "look: <command-name>/one</command-name>", 1),
      record(
        "user",
        [{ type: "text", text: "<command-name>/one</command-name>" }],
        1
      ),
    ]);
    const data = await collect();
    assert.equal(item(data, "one").uses, 2);
    assert.deepEqual(data.elsewhere, []);
  });

  test("MCP tools match their server, also when one name starts another", async () => {
    log("a/s", [
      call("m1", "mcp__my_docs__search"),
      call("m2", "mcp__my__run"),
      call("m3", "mcp__my__run"),
      call("m4", "mcp__gone__a__b"),
      call("m5", "mcp__opencode__execute"),
      call("m6", "Bash"),
      useSkill("k1", "builtin"),
    ]);
    const data = await collect();
    assert.equal(item(data, "my docs").uses, 1);
    assert.equal(item(data, "my").uses, 2);
    assert.equal(data.viaOpenCode, 1);
    assert.deepEqual(
      data.elsewhere.map(({ kind, name, uses }) => [kind, name, uses]),
      [
        ["skill", "builtin", 1],
        ["mcp", "gone", 1],
      ]
    );
  });

  test("a plugin's skill and server match, with and without the plugin's name", async () => {
    const at = join(home, ".claude/plugins/cache/shop/kit/1");
    put(
      ".claude/plugins/installed_plugins.json",
      JSON.stringify({
        version: 2,
        plugins: {
          "kit@shop": [
            {
              scope: "user",
              installPath: at,
              version: "1",
              installedAt: ago(90).toISOString(),
            },
          ],
        },
      })
    );
    put(
      ".claude/settings.json",
      JSON.stringify({ enabledPlugins: { "kit@shop": true } })
    );
    const inKit = ".claude/plugins/cache/shop/kit/1";
    put(`${inKit}/.claude-plugin/plugin.json`, '{"name":"kit"}');
    put(
      `${inKit}/skills/cut/SKILL.md`,
      "---\nname: cut\ndescription: c\n---\n"
    );
    put(`${inKit}/.mcp.json`, '{"mcpServers":{"saw":{"command":"saw"}}}');
    log("a/s", [
      useSkill("t1", "kit:cut"),
      useSkill("t2", "cut"),
      call("m1", "mcp__plugin_kit_saw__go"),
    ]);
    const data = await collect();
    assert.equal(item(data, "kit:cut").uses, 2);
    assert.equal(item(data, "kit:cut").new, false);
    assert.equal(item(data, "plugin:kit:saw").uses, 1);
  });

  test("a project's own skill counts only uses in that project", async () => {
    const project = join(home, "repo");
    put(
      "repo/.claude/skills/local/SKILL.md",
      "---\nname: local\ndescription: l\n---\n"
    );
    log("a/s", [
      useSkill("t1", "local", 1, { cwd: join(project, "src") }),
      useSkill("t2", "local", 1, { cwd: `${project}-other` }),
    ]);
    const data = await usage().collect({ cwd: project });
    assert.equal(item(data, "local").uses, 1);
  });

  test("a log larger than one read, with a line across the border", async () => {
    const filler = JSON.stringify(record("user", "x".repeat(3_000_000), 1));
    log("a/s", [
      filler,
      useSkill("t1", "one"),
      filler,
      useSkill("t2", "ü-one"),
      useSkill("t3", "one"),
      filler,
      useSkill("t4", "one"),
    ]);
    const { uses, first } = await readClaudeLog(
      join(home, ".claude/projects/a/s.jsonl")
    );
    assert.deepEqual(
      uses.map(({ id }) => id),
      ["t1", "t3", "t4"]
    );
    assert.equal(first, ago(1).getTime());
  });
});

describe("the period", () => {
  test("only uses inside it count, and it says from when the logs are complete", async () => {
    skill("one");
    log("a/s", [useSkill("t1", "one", 12), useSkill("t2", "one", 2)]);
    const week = await collect(7);
    assert.equal(item(week, "one").uses, 1);
    assert.equal(week.period.completeFrom, ago(7).toISOString());
    // The first log starts 12 days ago, so 30 days cannot be claimed.
    assert.equal(
      (await collect(30)).period.completeFrom,
      ago(12).toISOString()
    );
    // Older logs exist, but Claude Code deletes after 30 days unless told otherwise.
    log("a/old", [useSkill("t0", "one", 200)], 199);
    assert.equal(
      (await collect(90)).period.completeFrom,
      ago(30).toISOString()
    );
    put(".claude/settings.json", '{"cleanupPeriodDays": 365}');
    const quarter = await collect(90);
    assert.equal(quarter.period.completeFrom, ago(90).toISOString());
    assert.equal(quarter.logs.read, 1);
  });

  test("a skill added inside it is new, unless it was used before that", async () => {
    skill("fresh");
    skill("back");
    log("a/s", [useSkill("t1", "back", 5)]);
    const data = await collect();
    assert.equal(item(data, "fresh").new, true);
    assert.equal(item(data, "back").new, false);
    assert.equal(item(data, "my").addedAt, null);
  });
});

describe("the cache", () => {
  test("unchanged logs are not read again; changed ones are, and gone ones are dropped", async () => {
    skill("one");
    log("a/s1", [useSkill("t1", "one")]);
    log("a/s2", [useSkill("t2", "one")]);
    const seen: string[] = [];
    const read = () =>
      createUsageStore(paths, {
        readLog: (file) => {
          seen.push(file.slice(-8, -6));
          return readClaudeLog(file);
        },
      }).read(0);
    const before = await read();
    assert.deepEqual(seen.splice(0), ["s1", "s2"]);
    assert.deepEqual(await read(), before);
    assert.deepEqual(seen.splice(0), []);
    log("a/s2", [useSkill("t2", "one"), useSkill("t3", "one")]);
    assert.equal((await read()).uses.length, 3);
    assert.deepEqual(seen.splice(0), ["s2"]);
    rmSync(join(home, ".claude/projects/a/s1.jsonl"));
    assert.equal((await read()).uses.length, 2);
    for (const broken of [
      "{",
      '{"schema":1,"strings":[],"logs":{"x":{}}}',
      '{"schema":0}',
    ]) {
      writeFileSync(join(paths.cacheDir, "usage.json"), broken);
      assert.equal((await read()).uses.length, 2);
    }
  });

  test("it and the output hold no words from a session", async () => {
    skill("one");
    log("a/s", [
      useSkill("t1", "one"),
      useSkill("t2", `one ${PRIVATE}`),
      call("m1", "mcp__my__run"),
      record("user", `<command-name>/${PRIVATE}</command-name>`, 1),
      record("user", PRIVATE, 1),
    ]);
    await usage().run({ cwd: home, json: true });
    await usage().run({ cwd: home });
    const file = join(paths.cacheDir, "usage.json");
    assert.ok(!readFileSync(file, "utf8").includes(PRIVATE));
    assert.ok(!lines.join("\n").includes(PRIVATE));
    // biome-ignore lint/suspicious/noBitwiseOperators: the permission bits
    assert.equal(statSync(file).mode & 0o777, 0o600);
  });
});

describe("the list", () => {
  test("no use found comes first, then by cost", async () => {
    skill("small-used");
    skill("big-used", "long ".repeat(50));
    skill("small", "s");
    skill("big", "long ".repeat(50));
    log("a/s", [useSkill("t1", "small-used"), useSkill("t2", "big-used", 0)]);
    assert.equal(await usage().run({ cwd: home }), 0);
    const names = lines.map((line) => line.split(/ {2,}/)[0]);
    assert.deepEqual(names.slice(0, 7), [
      "Name",
      "big",
      "small",
      "my",
      "my docs",
      "big-used",
      "small-used",
    ]);
    const text = lines.join("\n");
    assert.match(text, /big +skill +~\d+ +no use found +new, added \d{4}-/);
    assert.match(text, /small-used .*1x +yesterday/);
    assert.match(text, /big-used .*1x +today/);
    assert.match(text, /Read: 1 Claude Code log\./);
  });

  test("without logs it does not say that nothing was used", async () => {
    skill("one");
    await usage().run({ cwd: home });
    assert.match(lines.join("\n"), /No Claude Code logs from the last 30 days/);
    assert.ok(!lines.join("\n").includes("no use found"));
  });
});
