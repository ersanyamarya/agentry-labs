// Tests for global/opencode/plugins/agentry-trail/index.js with a fake trail hook shim and a fake OpenCode ctx.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const plugin = (await import(pathToFileURL(join(repo, "global", "opencode", "plugins", "agentry-trail", "index.js")).href)).default;

// A temp Claude config dir whose shim answers like trail's and logs each call to <config>/calls.log, plus an indexed project.
function sandbox({ shim = true, indexed = true, stdout, autobuild = false } = {}) {
	const root = mkdtempSync(join(tmpdir(), "trail-plugin-"));
	const config = join(root, "claude");
	const project = join(root, "project");
	mkdirSync(join(config, "helpers"), { recursive: true });
	mkdirSync(indexed ? join(project, ".trail", "cache") : project, { recursive: true });
	if (shim) {
		writeFileSync(
			join(config, "helpers", "trail-hooks.cjs"),
			`const fs = require("fs");
let input = ""; process.stdin.on("data", (c) => (input += c)).on("end", () => {
  fs.appendFileSync(${JSON.stringify(join(config, "calls.log"))}, process.argv[2] + " " + input + "\\n");
  fs.appendFileSync(${JSON.stringify(join(config, "invoked-as.log"))}, (process.env.TRAIL_INVOKED_AS || "") + "\\n");
  process.stdout.write(${stdout === undefined ? '"{\\"hookSpecificOutput\\":{\\"additionalContext\\":\\"answer for " + process.argv[2] + "\\"}}"' : JSON.stringify(stdout)});
});`,
		);
	}
	if (autobuild) {
		writeFileSync(
			join(config, "helpers", "trail-autobuild.sh"),
			`mkdir -p "$CLAUDE_PROJECT_DIR/.trail/cache"\necho "$CLAUDE_PROJECT_DIR $(cat)" >> ${JSON.stringify(join(config, "autobuild.log"))}\n`,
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
	const sent = []; // every ctx.session.synthetic call
	await plugin.setup({
		location: { directory: s.project },
		session: { hook: async (name, fn) => (hooks[name] = fn), synthetic: async (m) => void sent.push(m) },
	});
	// One user prompt; returns the texts of the synthetic messages it produced.
	const turn = async (sessionID, prompt) => {
		const before = sent.length;
		await hooks.prompt({ sessionID, prompt: { text: prompt } });
		return sent.slice(before).map((m) => m.text);
	};
	return { hooks, sent, turn };
}

test("a prompt adds one synthetic message: session guidance first time, then a hint per prompt", async () => {
	const s = sandbox();
	const { turn, sent } = await load(s);
	assert.deepEqual(await turn("a", "where is x"), ["answer for session-start\n\nanswer for prompt"]);
	assert.deepEqual(await turn("a", "and y"), ["answer for prompt"]); // guidance is asked once per session
	assert.equal(s.calls().filter((c) => c.startsWith("session-start ")).length, 1);
	assert.equal(s.calls().filter((c) => c.startsWith("prompt ")).length, 2);
	assert.deepEqual(await turn("b", "other"), ["answer for session-start\n\nanswer for prompt"]); // another session asks again
	assert.equal(s.calls().filter((c) => c.startsWith("session-start ")).length, 2);
	assert.deepEqual(
		{ sessionID: sent[0].sessionID, resume: sent[0].resume, description: sent[0].description },
		{ sessionID: "a", resume: false, description: "trail guidance" },
	);
});

test("a synthetic API that throws does not break the user's turn", async () => {
	const s = sandbox();
	const hooks = {};
	await plugin.setup({
		location: { directory: s.project },
		session: { hook: async (name, fn) => (hooks[name] = fn), synthetic: async () => { throw new Error("nope"); } },
	});
	await hooks.prompt({ sessionID: "a", prompt: { text: "hi" } });
});

test("the shim runs as trail, so its guidance names `trail` and not the old `graft`", async () => {
	const s = sandbox();
	delete process.env.TRAIL_INVOKED_AS; // OpenCode's process does not get it from Claude's settings.json
	const { turn } = await load(s);
	await turn("a", "where is x");
	const seen = readFileSync(join(s.config, "invoked-as.log"), "utf8").trim().split("\n");
	assert.ok(seen.length >= 2 && seen.every((v) => v === "trail"), `TRAIL_INVOKED_AS was ${JSON.stringify(seen)}`);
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

test("the first prompt of a session runs trail's autobuild, so a new repo starts with .trail/cache and not graft/", async () => {
	const s = sandbox({ indexed: false, autobuild: true });
	const { turn } = await load(s);
	assert.deepEqual(await turn("a", "where is x"), ["answer for session-start\n\nanswer for prompt"]);
	await turn("a", "and y");
	await turn("b", "other");
	const calls = readFileSync(join(s.config, "autobuild.log"), "utf8").trim().split("\n");
	assert.equal(calls.length, 2); // first prompt of each session only
	assert.equal(calls[0], `${s.project} {"cwd":"${s.project}"}`);
	assert.ok(existsSync(join(s.project, ".trail", "cache")));
});
test("TRAIL_HOOKS=0 skips the autobuild too, and a folder without .trail/cache or a shim adds nothing and calls nothing", async () => {
	const off = sandbox({ indexed: false, autobuild: true });
	const { turn } = await load(off, { off: true });
	assert.deepEqual(await turn("a", "hello"), []);
	assert.equal(existsSync(join(off.project, ".trail", "cache")), false);
	assert.deepEqual(off.calls(), []);
	for (const [name, s, opts] of [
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
	const module = await import(pathToFileURL(join(repo, "global", "opencode", "plugins", "agentry-trail", "index.js")).href);
	assert.deepEqual(Object.keys(module), ["default"]);
	assert.equal(module.default.id, "agentry-trail");
});
