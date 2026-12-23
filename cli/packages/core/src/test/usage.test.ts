import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, test, vi } from "vitest";
import { createDoctor } from "../doctor.js";
import { createPaths, type Paths } from "../paths.js";
import { createStatus } from "../status.js";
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
    symlinkSync(project, join(home, "link"));
    log("a/linked", [useSkill("t3", "local", 1, { cwd: join(home, "link") })]);
    const data = await usage().collect({ cwd: project });
    assert.equal(item(data, "local").uses, 2);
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
    assert.equal(week.period?.completeFrom, ago(7).toISOString());
    // The first log starts 12 days ago, so 30 days cannot be claimed.
    assert.equal(
      (await collect(30)).period?.completeFrom,
      ago(12).toISOString()
    );
    // Older logs exist, but Claude Code deletes after 30 days unless told otherwise.
    log("a/old", [useSkill("t0", "one", 200)], 199);
    assert.equal(
      (await collect(90)).period?.completeFrom,
      ago(30).toISOString()
    );
    put(".claude/settings.json", '{"cleanupPeriodDays": 365}');
    const quarter = await collect(90);
    assert.equal(quarter.period?.completeFrom, ago(90).toISOString());
    assert.equal(quarter.logs.claude, 1);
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
      }).read(0, NOW.getTime());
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

// A session's calls as OpenCode saves them: [id, tool, input, the "server.tool" names it called, days ago].
type Call = [string, string, object, string[] | null, number];
const opencode = (sessions: Record<string, Call[]>) => {
  const file = join(home, ".local/share/opencode/opencode.db");
  mkdirSync(dirname(file), { recursive: true });
  rmSync(file, { force: true });
  const db = new DatabaseSync(file);
  db.exec(`
    CREATE TABLE session_v2 (id text, directory text, time_created integer, time_updated integer, time_idle integer);
    CREATE TABLE session_part (session_id text, type text, call_id text, time_created integer, data text);`);
  for (const [session, calls] of Object.entries(sessions)) {
    const times = calls.map((one) => ago(one[4]).getTime());
    db.prepare("INSERT INTO session_v2 VALUES (?, ?, ?, ?, NULL)").run(
      session,
      "/work/b",
      Math.min(...times),
      Math.max(...times)
    );
    for (const [id, name, input, called, days] of calls) {
      const metadata = called && {
        toolCalls: called.map((tool) => ({ tool, input: { q: PRIVATE } })),
      };
      db.prepare("INSERT INTO session_part VALUES (?, 'tool', ?, ?, ?)").run(
        session,
        id,
        ago(days).getTime(),
        JSON.stringify({
          name,
          state: { input, ...(metadata && { metadata }) },
        })
      );
    }
  }
  db.close();
};
const script = (id: string, code: string, days = 1) =>
  call(id, "mcp__opencode__execute", days, { code });

describe("OpenCode", () => {
  test("a script is one use per server; its own tools and unknown ones are left out", async () => {
    skill("one");
    opencode({
      o1: [
        ["c1", "execute", {}, ["my.a", "my.b", "my_docs.x", "fetch"], 2],
        ["c2", "execute", {}, ["browser.tabs.open", "opencode.models"], 2],
        ["c3", "skill", { id: "one" }, null, 1],
        ["c4", "shell", { command: PRIVATE }, null, 1],
        ["c5", "execute", { code: PRIVATE }, null, 1],
        ["c6", "execute", {}, ["my.a"], 40],
      ],
    });
    const data = await collect();
    assert.equal(item(data, "my").uses, 1);
    assert.equal(item(data, "my docs").uses, 1);
    assert.equal(item(data, "one").uses, 1);
    assert.deepEqual(data.elsewhere, []);
    assert.deepEqual(data.period?.measured, ["Claude Code", "OpenCode"]);
    assert.deepEqual(data.logs, { claude: 0, opencode: 1, unreadable: 0 });
    const cache = readFileSync(join(paths.cacheDir, "usage.json"), "utf8");
    assert.ok(!cache.includes(PRIVATE));
  });

  test("a call in both logs counts once, by what OpenCode says was called", async () => {
    skill("one");
    log("a/s", [
      script("c1", "tools.my.a(); if (x) tools['my docs'].b()"),
      call("c2", "mcp__opencode__skill", 1, { id: "one" }),
      // Its OpenCode session was deleted: only the script says what it called.
      script("c9", `tools.my.a(); tools["my"].b(); tools.gone.x("${PRIVATE}")`),
      script("c10", "tools.browser.tabs.open(); tools.search('x')"),
      call("c11", "mcp__opencode__shell"),
    ]);
    opencode({
      o1: [
        ["c1", "execute", {}, ["my.a"], 1],
        ["c2", "skill", { id: "one" }, null, 1],
      ],
    });
    const data = await collect();
    assert.equal(item(data, "my").uses, 2);
    assert.equal(item(data, "my docs").uses, 0);
    assert.equal(item(data, "one").uses, 1);
    assert.deepEqual(
      data.elsewhere.map(({ name, uses }) => [name, uses]),
      [["gone", 1]]
    );
  });

  test("a database agentry cannot read is not measured", async () => {
    log("a/s", [call("m1", "mcp__my__run")]);
    put(".local/share/opencode/opencode.db", "not a database");
    assert.deepEqual((await collect()).period?.measured, ["Claude Code"]);
    rmSync(join(home, ".local/share/opencode/opencode.db"));
    new DatabaseSync(join(home, ".local/share/opencode/opencode.db")).close();
    assert.deepEqual((await collect()).period?.measured, ["Claude Code"]);
  });

  test("OPENCODE_DB and XDG_DATA_HOME say where it is", () => {
    const at = (env: NodeJS.ProcessEnv) =>
      createPaths({ cwd: home, env: { AGENTRY_HOME: home, ...env } })
        .opencodeDb;
    assert.equal(at({ XDG_DATA_HOME: "/data" }), "/data/opencode/opencode.db");
    assert.equal(at({ OPENCODE_DB: "/x/o.db" }), "/x/o.db");
  });
});

describe("status and doctor", () => {
  const status = () => createStatus(paths).collect(home);

  test("status shows the last reading, and nothing before the first one", async () => {
    skill("one");
    log("a/s", [useSkill("t1", "one")]);
    assert.equal(status().usage, undefined);
    assert.equal(status().skills.items[0]?.usage, undefined);
    await collect(7);
    const { usage: period, skills } = status();
    // The cache always covers the default period, also after a shorter question.
    assert.equal(period?.days, 30);
    assert.equal(skills.items[0]?.usage?.uses, 1);
  });

  test("costly-no-use needs a cost, no use, and 30 days of fresh logs", async () => {
    const long = "word ".repeat(120);
    skill("idle", long);
    skill("busy", long);
    skill("cheap");
    put(".claude/settings.json", '{"cleanupPeriodDays": 365}');
    // Older than the folders made just now, so nothing is new.
    const later = new Date(NOW.getTime() + 31 * DAY);
    const advice = () =>
      createDoctor(paths, { env: { PATH: "" }, launchctlGetenv: () => "" })
        .collect(home)
        .findings.filter(({ id }) => id === "costly-no-use");
    log("a/s", [useSkill("t1", "busy", 0)]);
    await collect();
    assert.deepEqual(advice(), []);
    vi.useFakeTimers({ now: later, toFake: ["Date"] });
    try {
      log("a/new", [call("t2", "Skill", -30.5, { skill: "busy" })], -30.5);
      await createUsage(paths, { now: () => later }).collect({ cwd: home });
      const [first, ...rest] = advice();
      assert.deepEqual(rest, []);
      assert.equal(first?.severity, "info");
      assert.match(
        first?.message ?? "",
        /"idle" adds ~\d+ tokens.*no use was found/
      );
      assert.equal(first?.fix, "agentry shelf shelve idle misc");
      vi.setSystemTime(later.getTime() + 8 * DAY);
      assert.deepEqual(advice(), []);
    } finally {
      vi.useRealTimers();
    }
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
    assert.match(lines.join("\n"), /No logs from the last 30 days/);
    assert.ok(!lines.join("\n").includes("no use found"));
  });
});
