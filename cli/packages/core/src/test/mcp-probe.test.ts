import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, test } from "vitest";
import { probeServer } from "../mcp-probe.js";

const FAKE = fileURLToPath(
  new URL("./helpers/fake-mcp-server.mjs", import.meta.url)
);
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "agentry-probe-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const probe = (mode: string, options = {}) =>
  probeServer(
    {
      command: process.execPath,
      args: [FAKE],
      cwd: dir,
      env: { ...process.env, FAKE_MCP: mode, FAKE_MCP_LOG: join(dir, "log") },
    },
    options
  );
const methods = () => readFileSync(join(dir, "log"), "utf8").trim().split("\n");

describe("probeServer", () => {
  test.each(["modern", "legacy", "strict"])(
    "%s server: instructions and every page of tools",
    async (mode) => {
      const result = await probe(mode);
      assert.ok(result.ok, JSON.stringify(result));
      assert.equal(result.instructions, "Use alpha first.");
      assert.deepEqual(
        result.tools.map((tool) => tool.name),
        ["alpha", "beta"]
      );
      assert.equal(methods().includes("tools/call"), false);
      assert.equal(methods().includes("initialize"), mode !== "modern");
    }
  );

  test("a server that ignores server/discover gets initialize after a short wait", async () => {
    const result = await probe("silent", { discoverMs: 100 });
    assert.ok(result.ok, JSON.stringify(result));
    assert.equal(result.tools.length, 2);
  });

  test.each([
    ["mute", /no answer in 0\.5 s/],
    ["crash", /stopped early \(exit 3\)/],
    ["loop", /never ends/],
    ["newer", /newer MCP version/],
  ])("%s server: not ok, with the reason", async (mode, reason) => {
    const result = await probe(
      mode,
      mode === "mute" ? { timeoutMs: 500, discoverMs: 100 } : {}
    );
    assert.ok(!result.ok);
    assert.match(result.reason, reason);
  });

  test("a missing command is reported", async () => {
    const result = await probeServer({
      command: join(dir, "nope"),
      args: [],
      cwd: dir,
      env: process.env,
    });
    assert.deepEqual(result, { ok: false, reason: "command not found" });
  });

  test("stops the server together with what it started", async () => {
    // A wrapper, like npx: the real server is its child, next to one that would outlive it.
    const script = `sleep 60 & echo $! > "${join(dir, "pid")}"; "${process.execPath}" "${FAKE}"`;
    const result = await probeServer({
      command: "/bin/sh",
      args: ["-c", script],
      cwd: dir,
      env: process.env,
    });
    assert.ok(result.ok, JSON.stringify(result));
    const pid = Number(readFileSync(join(dir, "pid"), "utf8"));
    await new Promise((done) => setTimeout(done, 100));
    assert.throws(() => process.kill(pid, 0), /ESRCH/);
  });
});
