// Tests for scripts/verify.mjs: a temp HOME, a minimal PATH, --offline --json. Nothing touches the real machine.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const script = join(repo, "scripts", "verify.mjs");

function sandbox() {
	const home = mkdtempSync(join(tmpdir(), "verify-"));
	const bin = join(home, "bin");
	mkdirSync(bin, { recursive: true });
	const run = (extra = {}) => {
		const env = { HOME: home, PATH: `${bin}:${dirname(process.execPath)}:/usr/bin:/bin`, ...extra };
		const r = spawnSync("node", [script, "--offline", "--json"], { encoding: "utf8", env });
		return { status: r.status, ...JSON.parse(r.stdout) };
	};
	return { home, bin, run, claude: join(home, ".claude"), opencode: join(home, ".config", "opencode") };
}
const find = (r, name) => r.results.find((x) => x.name === name);

test("an empty machine: nothing is installed, so everything is skipped and the exit is 0", () => {
	const s = sandbox();
	const r = s.run();
	assert.equal(r.status, 0);
	assert.equal(r.ok, true);
	assert.equal(r.results.filter((x) => x.status === "fail").length, 0);
	assert.equal(find(r, "trail on PATH").status, "skip");
});

test("trail: a hook that still runs graft-hooks.cjs fails with the agentry fix hint", () => {
	const s = sandbox();
	writeFileSync(join(s.bin, "trail"), "#!/bin/sh\nexit 0\n");
	chmodSync(join(s.bin, "trail"), 0o755);
	mkdirSync(join(s.claude, "helpers"), { recursive: true });
	writeFileSync(join(s.claude, "helpers", "trail-hooks.cjs"), "");
	writeFileSync(join(s.claude, "settings.json"), JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command: 'node "$HOME/.claude/helpers/graft-hooks.cjs" stop' }] }] } }));
	const r = s.run();
	assert.equal(r.status, 1);
	const check = find(r, "user hooks use trail-hooks.cjs");
	assert.equal(check.status, "fail");
	assert.match(check.detail, /1 hook\(s\) still run graft-hooks\.cjs/);
	assert.equal(check.hint, "agentry fix");
	writeFileSync(join(s.claude, "settings.json"), JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command: 'node "$HOME/.claude/helpers/trail-hooks.cjs" stop' }] }] } }));
	assert.equal(find(s.run(), "user hooks use trail-hooks.cjs").status, "pass");
});

test("OpenCode: an installed plugin that differs from the repo copy fails, an identical one passes", () => {
	const s = sandbox();
	const source = join(repo, "global", "opencode", "plugins", "agentry-trail");
	const target = join(s.opencode, "plugins", "agentry-trail");
	mkdirSync(target, { recursive: true });
	writeFileSync(join(target, "package.json"), readFileSync(join(source, "package.json")));
	writeFileSync(join(target, "index.js"), "// edited by hand\n");
	const r = s.run();
	const drift = find(r, "agentry-trail matches the repo");
	assert.equal(drift.status, "fail");
	assert.match(drift.detail, /index\.js differ/);
	writeFileSync(join(target, "index.js"), readFileSync(join(source, "index.js")));
	assert.equal(find(s.run(), "agentry-trail matches the repo").status, "pass");
});

test("TRAIL_HOOKS=0 is reported as the reason OpenCode gets no trail guidance", () => {
	const s = sandbox();
	mkdirSync(s.opencode, { recursive: true });
	const r = s.run({ TRAIL_HOOKS: "0" });
	assert.equal(find(r, "trail guidance is on").status, "fail");
	assert.equal(find(s.run(), "trail guidance is on").status, "pass");
});

test("Hindsight: configured but the variables are missing fails; not configured is skipped", () => {
	const s = sandbox();
	assert.equal(find(s.run(), "Hindsight").status, "skip");
	writeFileSync(join(s.home, ".claude.json"), JSON.stringify({ mcpServers: { hindsight: { command: "node" } } }));
	const r = s.run();
	assert.equal(find(r, "HINDSIGHT_API_URL is set").status, "fail");
	assert.equal(find(s.run({ HINDSIGHT_API_URL: "http://x", HINDSIGHT_API_TOKEN: "t" }), "HINDSIGHT_API_URL is set").status, "pass");
});
