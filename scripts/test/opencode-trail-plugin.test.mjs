// Tests for global/opencode/plugins/agentry-trail.mjs with a fake trail hook shim and a fake OpenCode ctx.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const plugin = (await import(pathToFileURL(join(repo, "global", "opencode", "plugins", "agentry-trail.mjs")).href)).default;

// A temp Claude config dir whose shim answers like trail's and logs each call to <config>/calls.log, plus an indexed project.
function sandbox({ shim = true, indexed = true, stdout } = {}) {
	const root = mkdtempSync(join(tmpdir(), "trail-plugin-"));
	const config = join(root, "claude");
	const project = join(root, "project");
	mkdirSync(join(config, "helpers"), { recursive: true });
	mkdirSync(indexed ? join(project, ".trail", "cache") : project, { recursive: true });
	if (shim) {
		writeFileSync(
			join(config, "helpers", "graft-hooks.cjs"),
			`const fs = require("fs");
let input = ""; process.stdin.on("data", (c) => (input += c)).on("end", () => {
  fs.appendFileSync(${JSON.stringify(join(config, "calls.log"))}, process.argv[2] + " " + input + "\\n");
  process.stdout.write(${stdout === undefined ? '"{\\"hookSpecificOutput\\":{\\"additionalContext\\":\\"answer for " + process.argv[2] + "\\"}}"' : JSON.stringify(stdout)});
});`,
		);
	}
	const calls = () => {
		try {
			return readFileSync(join(config, "calls.log"), "utf8").trim().split("\n").filter(Boolean);
		} catch {
			return [];
		}
	};
	return { config, project, calls };
}

async function load(s, { off = false } = {}) {
	process.env.CLAUDE_CONFIG_DIR = s.config;
	if (off) process.env.TRAIL_HOOKS = "0";
	else delete process.env.TRAIL_HOOKS;
	const hooks = {};
	await plugin.setup({ location: { directory: s.project }, session: { hook: async (name, fn) => (hooks[name] = fn) } });
	const turn = async (sessionID, prompt) => {
		if (prompt !== undefined) await hooks.prompt({ sessionID, prompt: { text: prompt } });
		const event = { sessionID, system: [] };
		await hooks.context(event);
		return event.system.map((b) => b.text);
	};
	return { hooks, turn };
}

test("a prompt adds session guidance and a hint to the system prompt; guidance is asked once per session", async () => {
	const s = sandbox();
	const { turn } = await load(s);
	assert.deepEqual(await turn("a", "where is x"), ["answer for session-start", "answer for prompt"]);
	assert.deepEqual(await turn("a"), ["answer for session-start", "answer for prompt"]); // the next call of the same turn
	assert.equal(s.calls().filter((c) => c.startsWith("session-start ")).length, 1);
	assert.equal(s.calls().filter((c) => c.startsWith("prompt ")).length, 1);
	assert.deepEqual((await turn("b", "other")).length, 2); // another session asks again
	assert.equal(s.calls().filter((c) => c.startsWith("session-start ")).length, 2);
});

test("the payload carries the prompt, the session and the project folder", async () => {
	const s = sandbox();
	const { turn } = await load(s);
	await turn("sess1", "find the parser");
	const prompt = JSON.parse(s.calls().find((c) => c.startsWith("prompt ")).slice("prompt ".length));
	assert.equal(prompt.hook_event_name, "UserPromptSubmit");
	assert.equal(prompt.session_id, "sess1");
	assert.equal(prompt.prompt, "find the parser");
	assert.equal(prompt.cwd, s.project);
});

test("TRAIL_HOOKS=0, a folder without .trail/cache and a missing shim add nothing and call nothing", async () => {
	for (const [name, s, opts] of [
		["off", sandbox(), { off: true }],
		["not indexed", sandbox({ indexed: false }), {}],
		["no shim", sandbox({ shim: false }), {}],
	]) {
		const { turn } = await load(s, opts);
		assert.deepEqual(await turn("a", "hello"), [], name);
		assert.deepEqual(s.calls(), [], name);
	}
});

test("a shim that prints garbage or nothing adds nothing and does not throw", async () => {
	for (const stdout of ["not json", "", '{"hookSpecificOutput":{}}', "null"]) {
		const s = sandbox({ stdout });
		const { turn } = await load(s);
		assert.deepEqual(await turn("a", "hello"), [], JSON.stringify(stdout));
	}
});

test("an OpenCode without the session hooks loads without throwing", async () => {
	await plugin.setup({ location: { directory: "/x" }, session: { hook: async () => { throw new Error("no such hook"); } } });
	await plugin.setup({});
});

test("the plugin file has a default export only (OpenCode V1 would call every export as a plugin)", async () => {
	const module = await import(pathToFileURL(join(repo, "global", "opencode", "plugins", "agentry-trail.mjs")).href);
	assert.deepEqual(Object.keys(module), ["default"]);
	assert.equal(module.default.id, "agentry-trail");
});
