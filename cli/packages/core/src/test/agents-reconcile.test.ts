import { execFileSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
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
import {
  agentsStatus,
  createReconcile,
  previewLines,
} from "../agents-reconcile.js";
import { createPaths } from "../paths.js";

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
  root = realpathSync(mkdtempSync(join(tmpdir(), "agentry-reconcile-")));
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
  clock = Date.UTC(2026, 11, 4, 12, 0, 0);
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
const reconcile = () =>
  createReconcile(paths(), {
    path: repo,
    out: (line: unknown) => lines.push(String(line)),
    err: (line: unknown) => errors.push(String(line)),
    isTTY: () => false,
    // One second per call, so each backup set sorts after the one before.
    now: () => {
      clock += 1000;
      return new Date(clock);
    },
  });
const servers = (mcpServers: Record<string, unknown>) =>
  put(join(claude, ".claude.json"), JSON.stringify({ mcpServers }));
const claudeItems = () => {
  put(
    join(claude, "skills", "tidy", "SKILL.md"),
    "---\nname: tidy\ndescription: Tidies\n---\nTidy up.\n"
  );
  put(
    join(claude, "agents", "rev.md"),
    "---\nname: rev\ndescription: Reviews code\n---\nYou review code.\n"
  );
  put(join(claude, "rules", "style.md"), "# Style\n\nShort sentences.\n");
  servers({ docs: { command: "node", args: ["server.js"] } });
};
const all = async () => {
  const engine = reconcile();
  const plan = await engine.plan({ scope: "all" });
  return { engine, plan };
};

describe("agents reconcile", () => {
  test("shares new Claude user items with both agents (OpenCode gets no skill)", async () => {
    claudeItems();
    const { engine, plan } = await all();
    const preview = previewLines(plan);
    expect(preview).toEqual([
      "Copilot: link skill tidy",
      "Copilot: write agent rev",
      "Copilot: write rule style",
      "Copilot: add MCP server docs",
      "OpenCode: write agent rev",
      "OpenCode: add rule style",
      "OpenCode: add MCP server docs",
    ]);
    // Planning writes nothing.
    expect(existsSync(join(ch, "skills", "tidy"))).toBe(false);

    expect(await engine.apply(plan, { yes: true })).toBe(0);
    expect(errors).toEqual([]);
    expect(lstatSync(join(ch, "skills", "tidy")).isSymbolicLink()).toBe(true);
    expect(lstatSync(join(ch, "agents", "rev.md")).isFile()).toBe(true);
    expect(existsSync(join(ch, "instructions", "style.instructions.md"))).toBe(
      true
    );
    expect(readFileSync(join(ch, "mcp-config.json"), "utf8")).toContain("docs");
    expect(existsSync(join(oc, "agents", "rev.md"))).toBe(true);
    const config = readFileSync(join(oc, "opencode.json"), "utf8");
    expect(config).toContain("style.md");
    expect(config).toContain("docs");

    // A second run has nothing to do.
    const again = await reconcile().plan({ scope: "all" });
    expect(previewLines(again)).toEqual([]);
  });

  test("a dry run writes nothing", async () => {
    claudeItems();
    const { engine, plan } = await all();
    expect(await engine.apply(plan, { dryRun: true })).toBe(0);
    expect(existsSync(join(ch, "skills", "tidy"))).toBe(false);
    expect(existsSync(join(oc, "opencode.json"))).toBe(false);
  });

  test("a gone Claude rule is unshared from both agents; a hand-written Copilot instructions file survives", async () => {
    claudeItems();
    const first = await all();
    expect(await first.engine.apply(first.plan, { yes: true })).toBe(0);
    const mine = join(ch, "instructions", "mine.instructions.md");
    put(mine, "My own instructions.\n");
    rmSync(join(claude, "rules", "style.md"));

    const { engine, plan } = await all();
    expect(previewLines(plan)).toEqual([
      "Copilot: remove rule style",
      "OpenCode: remove rule style",
    ]);
    expect(await engine.apply(plan, { yes: true })).toBe(0);
    expect(existsSync(join(ch, "instructions", "style.instructions.md"))).toBe(
      false
    );
    expect(readFileSync(join(oc, "opencode.json"), "utf8")).not.toContain(
      "style.md"
    );
    expect(readFileSync(mine, "utf8")).toBe("My own instructions.\n");
  });

  test("turning a library skill off for Claude unlinks it for Copilot", async () => {
    const library = join(root, "library", "tidy");
    put(
      join(library, "SKILL.md"),
      "---\nname: tidy\ndescription: Tidies\n---\nTidy up.\n"
    );
    mkdirSync(join(claude, "skills"), { recursive: true });
    execFileSync("ln", ["-s", library, join(claude, "skills", "tidy")]);
    const first = await all();
    expect(await first.engine.apply(first.plan, { yes: true })).toBe(0);
    rmSync(join(claude, "skills", "tidy"));

    const { engine, plan } = await all();
    expect(previewLines(plan)).toEqual(["Copilot: unlink skill tidy"]);
    expect(await engine.apply(plan, { yes: true })).toBe(0);
    expect(existsSync(join(ch, "skills", "tidy"))).toBe(false);
    expect(existsSync(library)).toBe(true);
  });

  test("an absent agent is skipped", async () => {
    claudeItems();
    rmSync(oc, { recursive: true });
    const { plan } = await all();
    expect(plan.agents.map((entry) => entry.agent)).toEqual(["copilot"]);
    expect(
      previewLines(plan).every((line) => line.startsWith("Copilot:"))
    ).toBe(true);
  });

  test("a hand-written Copilot copy is left alone and reported", async () => {
    put(join(claude, "rules", "style.md"), "# Style\n");
    const theirs = join(ch, "instructions", "style.instructions.md");
    put(theirs, "Theirs.\n");
    const { engine, plan } = await all();
    expect(previewLines(plan)[0]).toMatch(/^Copilot: left rule\/style alone: /);
    expect(await engine.apply(plan, { yes: true })).toBe(0);
    expect(readFileSync(theirs, "utf8")).toBe("Theirs.\n");
  });

  test("a refused MCP server is a note and exits 0", async () => {
    servers({ api: { type: "http", url: "https://user:pw@example.com/mcp" } });
    const { engine, plan } = await all();
    expect(previewLines(plan)).toContainEqual(
      expect.stringMatching(/^Copilot: skipped mcp\/api: /)
    );
    expect(await engine.apply(plan, { yes: true })).toBe(0);
    expect(existsSync(join(ch, "mcp-config.json"))).toBe(false);
  });

  test("a dry-run hint plans a share for an item not on disk yet", async () => {
    const { plan } = await reconcile()
      .plan({ scope: [{ kind: "skill", name: "new", after: "present" }] })
      .then((p) => ({ plan: p }));
    expect(previewLines(plan)).toEqual(["Copilot: link skill new"]);
    expect(plan.agents[0]?.steps[0]?.checked).toBe(false);
  });
  test("a changed Claude item is refreshed in the agents that recorded it", async () => {
    claudeItems();
    const first = await all();
    expect(await first.engine.apply(first.plan, { yes: true })).toBe(0);
    put(
      join(claude, "agents", "rev.md"),
      "---\nname: rev\ndescription: Reviews everything\n---\nYou review code.\n"
    );
    put(join(claude, "rules", "style.md"), "# Style\n\nLonger sentences.\n");

    const { engine, plan } = await all();
    // Copilot now writes agent files (not links), so both agents are refreshed when the Claude source changes.
    expect(previewLines(plan)).toEqual([
      "Copilot: refresh agent rev",
      "Copilot: refresh rule style",
      "OpenCode: refresh agent rev",
    ]);
    expect(
      plan.agents.flatMap((entry) => entry.steps.map((step) => step.drift))
    ).toEqual(["outdated", "outdated", "outdated"]);
    expect(await engine.apply(plan, { yes: true })).toBe(0);
    expect(readFileSync(join(oc, "agents", "rev.md"), "utf8")).toContain(
      "Reviews everything"
    );
    expect(
      readFileSync(join(ch, "instructions", "style.instructions.md"), "utf8")
    ).toContain("Longer sentences.");
    expect(previewLines(await reconcile().plan({ scope: "all" }))).toEqual([]);
  });

  test("a copy edited outside agentry is left alone and reported, not refreshed", async () => {
    claudeItems();
    const first = await all();
    expect(await first.engine.apply(first.plan, { yes: true })).toBe(0);
    // Edit both agents' files (not Claude's)
    const copilotCopy = join(ch, "agents", "rev.md");
    put(copilotCopy, "edited by hand\n");
    const opencodeCopy = join(oc, "agents", "rev.md");
    put(opencodeCopy, "edited by hand\n");
    // Claude agent stays the same as initial
    put(
      join(claude, "agents", "rev.md"),
      "---\nname: rev\ndescription: Reviews code\n---\nYou review code.\n"
    );
    const { engine, plan } = await all();
    expect(previewLines(plan)).toEqual([
      expect.stringMatching(/^Copilot: left agent\/rev alone:/),
      expect.stringMatching(/^OpenCode: left agent\/rev alone:/),
    ]);
    expect(plan.agents.flatMap((entry) => entry.steps)).toEqual([]);
    expect(await engine.apply(plan, { yes: true })).toBe(0);
    expect(readFileSync(copilotCopy, "utf8")).toBe("edited by hand\n");
    expect(readFileSync(opencodeCopy, "utf8")).toBe("edited by hand\n");
  });

  test("a changed copy whose Claude original is gone is not removed", async () => {
    claudeItems();
    const first = await all();
    expect(await first.engine.apply(first.plan, { yes: true })).toBe(0);
    const copy = join(oc, "agents", "rev.md");
    put(copy, "edited by hand\n");
    rmSync(join(claude, "agents", "rev.md"));
    const { engine, plan } = await all();
    expect(await engine.apply(plan, { yes: true })).toBe(0);
    expect(readFileSync(copy, "utf8")).toBe("edited by hand\n");
  });

  test("a copy setup wrote is left alone and reported", async () => {
    put(join(claude, "rules", "style.md"), "# Style\n");
    const setupFile = join(ch, "instructions", "style.instructions.md");
    put(setupFile, "setup's\n");
    put(
      join(claude, "agentry", "install-manifest.json"),
      JSON.stringify({
        version: 1,
        parts: { copilot: { files: [{ path: setupFile, sha256: "0" }] } },
      })
    );
    const { engine, plan } = await all();
    expect(previewLines(plan)).toContainEqual(
      expect.stringMatching(/^Copilot: left rule\/style alone: .*setup/)
    );
    expect(plan.agents[0]?.steps).toEqual([]);
    expect(await engine.apply(plan, { yes: true })).toBe(0);
    expect(readFileSync(setupFile, "utf8")).toBe("setup's\n");
  });

  test("a scope limits the plan to its items", async () => {
    claudeItems();
    const engine = reconcile();
    const plan = await engine.plan({
      scope: [{ kind: "rule", name: "style", after: "present" }],
    });
    expect(previewLines(plan)).toEqual([
      "Copilot: write rule style",
      "OpenCode: add rule style",
    ]);
    expect(await engine.apply(plan, { yes: true })).toBe(0);
    expect(existsSync(join(ch, "skills", "tidy"))).toBe(false);
    expect(existsSync(join(oc, "agents", "rev.md"))).toBe(false);
    expect(existsSync(join(ch, "instructions", "style.instructions.md"))).toBe(
      true
    );
  });

  test("a dry-run hint plans the share before the Claude item exists, and apply reads disk", async () => {
    const engine = reconcile();
    const plan = await engine.plan({
      scope: [{ kind: "rule", name: "later", after: "present" }],
    });
    expect(previewLines(plan)).toEqual([
      "Copilot: write rule later",
      "OpenCode: add rule later",
    ]);
    expect(
      plan.agents.flatMap((entry) => entry.steps.map((step) => step.checked))
    ).toEqual([false, false]);
    // The Claude change never happened, so apply finds nothing to do.
    expect(await engine.apply(plan, { yes: true })).toBe(0);
    expect(existsSync(join(ch, "instructions", "later.instructions.md"))).toBe(
      false
    );
  });

  test("a hint that the item is absent plans an unshare of its recorded copy", async () => {
    claudeItems();
    const first = await all();
    expect(await first.engine.apply(first.plan, { yes: true })).toBe(0);
    // Dry run before `rules remove style`: the file is still there, the hint says it will not be.
    const plan = await reconcile().plan({
      scope: [{ kind: "rule", name: "style", after: "absent" }],
    });
    expect(previewLines(plan)).toEqual([
      "Copilot: remove rule style",
      "OpenCode: remove rule style",
    ]);
  });

  describe("an MCP server that is off in Claude", () => {
    const config = () => join(oc, "opencode.json");
    const handWritten = (args: string[] = ["mine.js"]) =>
      put(
        config(),
        JSON.stringify({
          mcp: {
            servers: {
              docs: { type: "local", command: ["node", ...args] },
              other: { type: "local", command: ["other"] },
            },
          },
        })
      );
    const park = () =>
      put(
        join(claude, "agentry", "parked-mcp.json"),
        JSON.stringify({
          version: 1,
          servers: { docs: { config: { command: "node" } } },
        })
      );
    const stillOn =
      /^OpenCode: left mcp\/docs alone: Off in Claude.*agentry sync --replace opencode:mcp\/docs$/;
    const scope = [
      { kind: "mcp" as const, name: "docs", after: "absent" as const },
    ];

    test("a hand-written entry is reported before and after the change, also when it equals Claude's", async () => {
      servers({ docs: { command: "node", args: ["server.js"] } });
      handWritten(["server.js"]);
      const before = previewLines(await reconcile().plan({ scope }));
      expect(before).toEqual([expect.stringMatching(stillOn)]);
      // Claude still has it, so a plan read from disk does not call it off.
      expect(previewLines(await reconcile().current({ scope }))).toEqual([
        "Copilot: add MCP server docs",
      ]);

      servers({});
      const after = previewLines(await reconcile().current({ scope }));
      expect(after).toEqual(before);
    });

    test("sync reports and status counts a parked server; --replace removes only that entry", async () => {
      servers({});
      park();
      handWritten();
      const { engine, plan } = await all();
      expect(previewLines(plan)).toEqual([expect.stringMatching(stillOn)]);
      expect(await engine.apply(plan, { yes: true })).toBe(0);
      expect(readFileSync(config(), "utf8")).toContain("mine.js");
      const status = agentsStatus(paths(), repo);
      expect(status.find(({ name }) => name === "opencode")).toMatchObject({
        differ: 0,
        left: 1,
      });

      expect(await engine.replace(["opencode:mcp/docs"], { yes: true })).toBe(
        0
      );
      expect(errors).toEqual([]);
      expect(
        Object.keys(JSON.parse(readFileSync(config(), "utf8")).mcp.servers)
      ).toEqual(["other"]);
      expect((await all()).plan.agents.flatMap(({ notes }) => notes)).toEqual(
        []
      );
    });

    test("a shared entry changed outside agentry is reported and can be removed", async () => {
      servers({ docs: { command: "node", args: ["server.js"] } });
      const first = await all();
      expect(await first.engine.apply(first.plan, { yes: true })).toBe(0);
      put(
        config(),
        readFileSync(config(), "utf8").replace("server.js", "edited.js")
      );
      expect(previewLines(await reconcile().plan({ scope }))).toEqual([
        "Copilot: remove MCP server docs",
        expect.stringMatching(stillOn),
      ]);
      servers({});
      // Removed, not parked: still found by name.
      expect(
        await reconcile().replace(["opencode:mcp/docs"], { yes: true })
      ).toBe(0);
      expect(readFileSync(config(), "utf8")).not.toContain("edited.js");
    });

    test("a parked server that is back in Claude is not reported as off", async () => {
      servers({ docs: { command: "node", args: ["server.js"] } });
      park();
      handWritten(["server.js"]);
      const { plan } = await all();
      expect(plan.agents.flatMap(({ notes }) => notes)).toEqual([]);
    });
  });
});
