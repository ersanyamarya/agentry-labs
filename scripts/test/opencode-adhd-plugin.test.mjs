// Tests for global/opencode/plugins/agentry-adhd/index.js with a fake package cache and a fake OpenCode ctx.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const module = await import(pathToFileURL(join(repo, "global", "opencode", "plugins", "agentry-adhd", "index.js")).href);
const plugin = module.default;

// A temp XDG config and cache; the flag and one cached upstream SKILL.md are optional.
function sandbox({ flag = true, skill = "Lead with the next action." } = {}) {
	const root = mkdtempSync(join(tmpdir(), "adhd-plugin-"));
	process.env.XDG_CONFIG_HOME = join(root, "config");
	process.env.XDG_CACHE_HOME = join(root, "cache");
	mkdirSync(join(root, "config", "opencode"), { recursive: true });
	if (flag) writeFileSync(join(root, "config", "opencode", ".i-have-adhd-always"), "");
	const addSkill = (hash, text, mtime) => {
		const dir = join(root, "cache", "opencode", "npm", `git-i-have-adhd-${hash}`, "1", "node_modules", "i-have-adhd", "skills", "i-have-adhd");
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, "SKILL.md"), `---\nname: i-have-adhd\n---\n${text}\n`);
		if (mtime) utimesSync(join(dir, "SKILL.md"), mtime, mtime);
	};
	if (skill !== null) addSkill("a", skill);
	return { root, addSkill };
}

// A fake ctx that records synthetic messages and exposes the registered prompt hook.
function fakeCtx({ failSynthetic = false } = {}) {
	const sent = [];
	let hook;
	return {
		sent,
		prompt: (text, sessionID = "s1") => hook({ sessionID, prompt: { text } }),
		ctx: {
			session: {
				hook: async (name, fn) => {
					if (name === "prompt") hook = fn;
				},
				synthetic: async (m) => {
					if (failSynthetic) throw new Error("no synthetic");
					sent.push(m);
				},
			},
		},
	};
}

test("sends the ruleset once per session, frontmatter stripped", async () => {
	sandbox();
	const f = fakeCtx();
	await plugin.setup(f.ctx);
	await f.prompt("hello");
	await f.prompt("again");
	await f.prompt("other session", "s2");
	assert.equal(f.sent.length, 2);
	assert.match(f.sent[0].text, /^ADHD MODE ACTIVE \(always-on\)/);
	assert.match(f.sent[0].text, /Lead with the next action\./);
	assert.doesNotMatch(f.sent[0].text, /name: i-have-adhd/);
	assert.equal(f.sent[0].resume, false);
});

test("does nothing without the always-on flag", async () => {
	sandbox({ flag: false });
	const f = fakeCtx();
	await plugin.setup(f.ctx);
	await f.prompt("hello");
	assert.equal(f.sent.length, 0);
});

test("does nothing when the upstream plugin is not cached", async () => {
	sandbox({ skill: null });
	const f = fakeCtx();
	await plugin.setup(f.ctx);
	await f.prompt("hello");
	assert.equal(f.sent.length, 0);
});

test("uses the newest cached copy", async () => {
	const s = sandbox({ skill: "old" });
	s.addSkill("b", "newest", new Date(Date.now() + 60000));
	const f = fakeCtx();
	await plugin.setup(f.ctx);
	await f.prompt("hello");
	assert.match(f.sent[0].text, /newest/);
});

test("a failing synthetic call is swallowed, and a missing hook API does not throw", async () => {
	sandbox();
	const f = fakeCtx({ failSynthetic: true });
	await plugin.setup(f.ctx);
	await f.prompt("hello");
	await plugin.setup({});
	assert.equal(plugin.id, "agentry-adhd");
});
