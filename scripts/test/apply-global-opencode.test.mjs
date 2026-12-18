import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parseJsonc } from "../lib/jsonc-edit.mjs";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const script = join(repo, "scripts", "apply-global.mjs");
const rulesInRepo = readdirSync(join(repo, "rules"))
	.filter((n) => n.endsWith(".md") && n !== "README.md")
	.sort();
const PLUGIN_DIR = join(repo, "global", "opencode", "plugins", "agentry-trail");
const PLUGIN_SRC = join(PLUGIN_DIR, "index.js");
const shaOf = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");
const pluginSha = shaOf(PLUGIN_SRC);
const packageSha = shaOf(join(PLUGIN_DIR, "package.json"));
const ADHD_DIR = join(repo, "global", "opencode", "plugins", "agentry-adhd"); // sorts before agentry-trail in the report
const adhdFiles = (oc) => ["index.js", "package.json"].map((name) => ({ path: join(oc, "plugins", "agentry-adhd", name), sha256: shaOf(join(ADHD_DIR, name)) }));
// Puts the plugin's files where setup would, so a run has nothing to add for them.
const installPlugin = (oc) => {
	for (const [plugin, dir] of [["agentry-adhd", ADHD_DIR], ["agentry-trail", PLUGIN_DIR]]) {
		mkdirSync(join(oc, "plugins", plugin), { recursive: true });
		for (const name of ["index.js", "package.json"]) writeFileSync(join(oc, "plugins", plugin, name), readFileSync(join(dir, name)));
	}
};
const CONTEXT7 = { type: "remote", url: "https://mcp.context7.com/mcp", oauth: false, headers: { CONTEXT7_API_KEY: "{env:CONTEXT7_API_KEY}" } };

// A temp home with <home>/.config/opencode and the repo rules installed in <home>/.claude/rules. XDG_CONFIG_HOME,
// CLAUDE_CONFIG_DIR, OPENCODE_CONFIG and OPENCODE_CONFIG_DIR are cleared so the run is hermetic.
function sandbox({ opencode = true, rules = true } = {}) {
	const home = mkdtempSync(join(tmpdir(), "apply-oc-"));
	const oc = join(home, ".config", "opencode");
	if (opencode) mkdirSync(oc, { recursive: true });
	const config = join(home, ".claude");
	if (rules) {
		mkdirSync(join(config, "rules"), { recursive: true });
		for (const name of rulesInRepo) writeFileSync(join(config, "rules", name), readFileSync(join(repo, "rules", name)));
	}
	const env = { ...process.env };
	for (const key of ["XDG_CONFIG_HOME", "CLAUDE_CONFIG_DIR", "OPENCODE_CONFIG", "OPENCODE_CONFIG_DIR", "COPILOT_HOME"]) delete env[key];
	const run = (...extra) => spawnSync("node", [script, "--home", home, "--opencode", ...extra], { encoding: "utf8", env });
	return { home, oc, config, run, file: join(oc, "opencode.json"), jsonc: join(oc, "opencode.jsonc"), report: join(home, "report.json") };
}
const ruleEntries = () => rulesInRepo.map((n) => `~/.claude/rules/${n}`);
const readReport = (s) => JSON.parse(readFileSync(s.report, "utf8"));

test("missing <oc>: says OpenCode not found, writes an empty report, exits 0", () => {
	const s = sandbox({ opencode: false });
	const r = s.run("--write", "--report", s.report);
	assert.equal(r.status, 0, r.stderr);
	assert.match(r.stdout, /OpenCode not found/);
	assert.ok(!existsSync(join(s.home, ".config")));
	assert.deepEqual(readReport(s), { opencodeDir: null, configFile: null, fileCreated: false, shape: null, mcp: [], instructions: [], created: [], files: [] });
});

test("preview writes nothing", () => {
	const s = sandbox();
	const r = s.run("--report", s.report);
	assert.equal(r.status, 0, r.stderr);
	assert.match(r.stdout, /add MCP server context7/);
	assert.match(r.stdout, /Dry run\. Re-run with --write to apply\./);
	assert.deepEqual(readdirSync(s.oc), []);
	assert.ok(!existsSync(join(s.config, "backups")));
	const report = readReport(s);
	assert.equal(report.dryRun, true);
	assert.deepEqual(report.mcp, []);
});

test("--write on a new file: exact context7 entry, V2 shape, rule entries, report, hints; second run adds nothing", () => {
	const s = sandbox();
	const r = s.run("--write", "--report", s.report);
	assert.equal(r.status, 0, r.stderr);
	const text = readFileSync(s.file, "utf8");
	assert.ok(!text.includes("${CONTEXT7_API_KEY}"));
	assert.deepEqual(JSON.parse(text), { mcp: { servers: { context7: CONTEXT7 } }, instructions: ruleEntries() });
	assert.match(r.stdout, /restart the OpenCode service to apply: opencode service restart/);
	assert.match(r.stdout, /^export CONTEXT7_API_KEY=\.\.\.$/m);
	assert.deepEqual(readReport(s), {
		opencodeDir: s.oc,
		configFile: s.file,
		fileCreated: true,
		shape: "v2",
		mcp: ["context7"],
		mcpValues: [{ name: "context7", value: CONTEXT7 }],
		instructions: ruleEntries(),
		created: [["mcp"], ["mcp", "servers"], ["instructions"]],
		files: [
			...adhdFiles(s.oc),
			{ path: join(s.oc, "plugins", "agentry-trail", "index.js"), sha256: pluginSha },
			{ path: join(s.oc, "plugins", "agentry-trail", "package.json"), sha256: packageSha },
		],
	});
	assert.equal(readFileSync(join(s.oc, "plugins", "agentry-trail", "index.js"), "utf8"), readFileSync(PLUGIN_SRC, "utf8"));

	const again = s.run("--write", "--report", s.report);
	assert.equal(again.status, 0, again.stderr);
	assert.match(again.stdout, /Nothing to add\./);
	assert.equal(readFileSync(s.file, "utf8"), text);
	assert.deepEqual(readReport(s).mcp, []);
	assert.deepEqual(readReport(s).files, []);
});

test("a V1 file stays V1; unknown keys kept; existing mcp is not a created container", () => {
	const s = sandbox();
	const before = { $schema: "https://opencode.ai/config.json", theme: "dark", mcp: { other: { type: "local", command: ["x"] } } };
	writeFileSync(s.file, JSON.stringify(before, null, 2));
	const r = s.run("--write", "--report", s.report);
	assert.equal(r.status, 0, r.stderr);
	const after = JSON.parse(readFileSync(s.file, "utf8"));
	assert.deepEqual(after.mcp, { other: before.mcp.other, context7: CONTEXT7 });
	assert.equal(after.theme, "dark");
	assert.equal(after.$schema, before.$schema);
	const report = readReport(s);
	assert.equal(report.shape, "v1");
	assert.equal(report.fileCreated, false);
	assert.deepEqual(report.created, [["instructions"]]);
	// The existing file was backed up first.
	const backups = readdirSync(join(s.config, "backups", "agentry-setup"));
	assert.equal(backups.length, 1);
	const backup = join(s.config, "backups", "agentry-setup", backups[0], "files", s.file.replace(/^\/+/, ""));
	assert.equal(readFileSync(backup, "utf8"), JSON.stringify(before, null, 2));
});

test("opencode.jsonc: comments and a trailing comma kept", () => {
	const s = sandbox();
	const before = '{\n  // my theme\n  "theme": "dark", /* keep */\n  "instructions": [\n    "~/notes.md", // mine\n  ],\n}\n';
	writeFileSync(s.jsonc, before);
	const r = s.run("--write", "--report", s.report);
	assert.equal(r.status, 0, r.stderr);
	assert.ok(!existsSync(s.file));
	const text = readFileSync(s.jsonc, "utf8");
	assert.ok(text.includes("// my theme"));
	assert.ok(text.includes("/* keep */"));
	assert.ok(text.includes("// mine"));
	assert.match(text, /,\n\}\n$/);
	const json = parseJsonc(text);
	assert.deepEqual(json.mcp, { servers: { context7: CONTEXT7 } });
	assert.deepEqual(json.instructions, ["~/notes.md", ...ruleEntries()]);
	assert.equal(json.theme, "dark");
	assert.deepEqual(readReport(s).created, [["mcp"], ["mcp", "servers"]]);
});

test("a different existing context7 is left alone with a warning and not recorded", () => {
	const s = sandbox();
	const mine = { type: "remote", url: "https://mcp.context7.com/mcp", headers: { CONTEXT7_API_KEY: "{env:MY_KEY}" } };
	const before = `${JSON.stringify({ mcp: { servers: { context7: mine } } }, null, 2)}\n`;
	writeFileSync(s.file, before);
	const r = s.run("--write", "--report", s.report);
	assert.equal(r.status, 0, r.stderr);
	assert.match(r.stdout, /warning: opencode\.json: MCP server context7 differs from global\/mcp\.json; left as is/);
	assert.deepEqual(JSON.parse(readFileSync(s.file, "utf8")).mcp.servers.context7, mine);
	assert.deepEqual(readReport(s).mcp, []);
	assert.doesNotMatch(r.stdout, /export CONTEXT7_API_KEY/);
});

test("an equal existing context7 and listed rules are skipped and not recorded", () => {
	const s = sandbox();
	const before = `${JSON.stringify({ mcp: { servers: { context7: CONTEXT7 } }, instructions: ["~/.claude/rules/*.md"] }, null, 2)}\n`;
	writeFileSync(s.file, before);
	installPlugin(s.oc);
	const r = s.run("--write", "--report", s.report);
	assert.equal(r.status, 0, r.stderr);
	assert.match(r.stdout, /Nothing to add\./);
	assert.equal(readFileSync(s.file, "utf8"), before);
});

test("a rule not installed in the Claude config is skipped with a hint", () => {
	const s = sandbox({ rules: false });
	const r = s.run("--write", "--report", s.report);
	assert.equal(r.status, 0, r.stderr);
	for (const name of rulesInRepo) assert.match(r.stdout, new RegExp(`install the config part first: ${name.slice(0, -3)}`));
	assert.equal(JSON.parse(readFileSync(s.file, "utf8")).instructions, undefined);
	assert.deepEqual(readReport(s).instructions, []);
});

test("~/.claude/CLAUDE.md is added only when <oc>/AGENTS.md exists", () => {
	const s = sandbox();
	writeFileSync(join(s.config, "CLAUDE.md"), "# mine\n");
	assert.equal(s.run("--write").status, 0);
	assert.ok(!JSON.parse(readFileSync(s.file, "utf8")).instructions.includes("~/.claude/CLAUDE.md"));

	const t = sandbox();
	writeFileSync(join(t.config, "CLAUDE.md"), "# mine\n");
	writeFileSync(join(t.oc, "AGENTS.md"), "# oc\n");
	assert.equal(t.run("--write").status, 0);
	assert.deepEqual(JSON.parse(readFileSync(t.file, "utf8")).instructions, [...ruleEntries(), "~/.claude/CLAUDE.md"]);
});

test("--home ignores XDG_CONFIG_HOME", () => {
	const s = sandbox();
	const xdg = mkdtempSync(join(tmpdir(), "apply-oc-xdg-"));
	mkdirSync(join(xdg, "opencode"));
	const env = { ...process.env, XDG_CONFIG_HOME: xdg };
	delete env.CLAUDE_CONFIG_DIR;
	const r = spawnSync("node", [script, "--home", s.home, "--opencode", "--write"], { encoding: "utf8", env });
	assert.equal(r.status, 0, r.stderr);
	assert.ok(existsSync(s.file));
	assert.deepEqual(readdirSync(join(xdg, "opencode")), []);
});

// Refusals: exit 1 and the OpenCode folder is byte-identical afterwards.
const snapshot = (dir) => readdirSync(dir).map((n) => [n, existsSync(join(dir, n)) ? readFileSync(join(dir, n), "utf8") : null]);

test("refuses a symlinked config file", () => {
	const s = sandbox();
	const real = join(s.home, "real.json");
	writeFileSync(real, "{}\n");
	symlinkSync(real, s.file);
	const r = s.run("--write", "--report", s.report);
	assert.equal(r.status, 1);
	assert.match(r.stderr, /link or not a regular file/);
	assert.equal(readFileSync(real, "utf8"), "{}\n");
	assert.ok(!existsSync(s.report));
});

test("refuses a config that is not JSONC or has no object root", () => {
	for (const bad of ["{ nope", "[1, 2]\n"]) {
		const s = sandbox();
		writeFileSync(s.file, bad);
		const r = s.run("--write");
		assert.equal(r.status, 1);
		assert.equal(readFileSync(s.file, "utf8"), bad);
		assert.ok(!existsSync(join(s.config, "backups")));
	}
});

test("refuses instructions or mcp that is not the right type", () => {
	for (const bad of ['{ "instructions": "x" }\n', '{ "mcp": { "servers": 3 } }\n']) {
		const s = sandbox();
		writeFileSync(s.file, bad);
		const r = s.run("--write");
		assert.equal(r.status, 1, r.stdout);
		assert.equal(readFileSync(s.file, "utf8"), bad);
	}
});

// A temp root with its own global/mcp.json (and no rules) through the test-only --root flag.
function withRoot(servers) {
	const root = mkdtempSync(join(tmpdir(), "apply-oc-root-"));
	mkdirSync(join(root, "global"));
	mkdirSync(join(root, "rules"));
	writeFileSync(join(root, "global", "mcp.json"), JSON.stringify({ mcpServers: servers }));
	return root;
}

test("refuses a literal secret or a ${...} in command or url; nothing written", () => {
	const secret = "ctx7sk-0123456789abcdef0123";
	const cases = {
		header: { type: "http", url: "https://x.example/mcp", headers: { Authorization: `Bearer ${secret}` } },
		plainHeader: { type: "http", url: "https://x.example/mcp", headers: { "X-Api-Key": "notAVarButLiteral" } },
		env: { command: "npx", args: ["-y", "pkg"], env: { API_KEY: secret } },
		arg: { command: "npx", args: ["-y", "pkg", "--api-key", secret] },
		inlineArg: { command: "npx", args: ["-y", "pkg", `--token=${secret}`] },
		url: { type: "http", url: `https://x.example/mcp?key=${secret}` },
		urlRef: { type: "http", url: "https://x.example/${PATH_PART}/mcp" },
		commandRef: { command: "${HOME}/bin/server" },
		oddRef: { type: "http", url: "https://x.example/mcp", headers: { A: "${A:-x}" } },
	};
	for (const [label, server] of Object.entries(cases)) {
		const s = sandbox();
		const before = '{\n  // mine\n  "theme": "dark"\n}\n';
		writeFileSync(s.file, before);
		const r = s.run("--write", "--report", s.report, "--root", withRoot({ ok: { type: "http", url: "https://ok.example/mcp" }, bad: server }));
		assert.equal(r.status, 1, `${label}: ${r.stdout}`);
		assert.match(r.stderr, /MCP server bad: .*Nothing was written\./, label);
		assert.ok(!r.stdout.includes(secret) && !r.stderr.includes(secret), `${label} leaked the secret`);
		assert.deepEqual(snapshot(s.oc), [["opencode.json", before]], label);
		assert.ok(!existsSync(s.report), label);
		assert.ok(!existsSync(join(s.config, "backups")), label);
	}
});

test("a stdio server becomes a local entry with {env:VAR} references", () => {
	const s = sandbox();
	const root = withRoot({ srv: { command: "npx", args: ["-y", "pkg", "--api-key", "${MY_KEY}"], env: { TOKEN: "${MY_TOKEN}", EMPTY: "" } } });
	const r = s.run("--write", "--root", root);
	assert.equal(r.status, 0, r.stderr);
	assert.deepEqual(JSON.parse(readFileSync(s.file, "utf8")).mcp.servers.srv, {
		type: "local",
		command: ["npx", "-y", "pkg", "--api-key", "{env:MY_KEY}"],
		environment: { TOKEN: "{env:MY_TOKEN}", EMPTY: "" },
	});
	assert.match(r.stdout, /^export MY_KEY=\.\.\.$/m);
	assert.match(r.stdout, /^export MY_TOKEN=\.\.\.$/m);
});

// --- Remove: --remove <manifest> --part opencode ------------------------------------------------------------------

// Applies with --write and records the report as the manifest's opencode part, the way setup.sh does.
function install(s, ...extra) {
	const r = s.run("--write", "--report", s.report, ...extra);
	assert.equal(r.status, 0, r.stderr);
	const manifest = join(s.home, "install-manifest.json");
	writeFileSync(manifest, JSON.stringify({ version: 1, parts: { opencode: readReport(s) } }));
	return manifest;
}
const remove = (s, manifest, ...extra) => {
	const env = { ...process.env };
	for (const key of ["XDG_CONFIG_HOME", "CLAUDE_CONFIG_DIR", "OPENCODE_CONFIG", "OPENCODE_CONFIG_DIR", "COPILOT_HOME"]) delete env[key];
	return spawnSync("node", [script, "--home", s.home, "--remove", manifest, "--part", "opencode", ...extra], { encoding: "utf8", env });
};

test("remove round-trip: a JSONC file with comments and a trailing comma gets its original bytes back", () => {
	const s = sandbox();
	const before = '{\n  // my theme\n  "theme": "dark", /* keep */\n  "instructions": [\n    "~/notes.md", // mine\n  ],\n}\n';
	writeFileSync(s.jsonc, before);
	const manifest = install(s);
	assert.notEqual(readFileSync(s.jsonc, "utf8"), before);

	const preview = remove(s, manifest);
	assert.equal(preview.status, 0, preview.stderr);
	assert.match(preview.stdout, /remove MCP server context7/);
	assert.match(preview.stdout, /Dry run\. Re-run with --write to apply\./);
	assert.notEqual(readFileSync(s.jsonc, "utf8"), before);

	const r = remove(s, manifest, "--write");
	assert.equal(r.status, 0, r.stderr);
	assert.match(r.stdout, /Removed\. Backup saved in /);
	assert.equal(readFileSync(s.jsonc, "utf8"), before);
	assert.ok(!existsSync(s.file));

	const again = remove(s, manifest, "--write");
	assert.equal(again.status, 0, again.stderr);
	assert.match(again.stdout, /Nothing to remove\./);
	assert.equal(readFileSync(s.jsonc, "utf8"), before);
});

test("remove round-trip: a file setup created is deleted again", () => {
	const s = sandbox();
	const manifest = install(s);
	assert.ok(existsSync(s.file));
	const r = remove(s, manifest, "--write");
	assert.equal(r.status, 0, r.stderr);
	assert.ok(!existsSync(s.file));
	assert.deepEqual(readdirSync(s.oc), []);
	// The deleted file is in the backup.
	assert.equal(readdirSync(join(s.config, "backups", "agentry-setup")).length, 1);
});

test("remove round-trip: a V1 file without a final newline gets its original bytes back", () => {
	const s = sandbox();
	const before = JSON.stringify({ $schema: "https://opencode.ai/config.json", theme: "dark", mcp: { other: { type: "local", command: ["x"] } } }, null, 2);
	writeFileSync(s.file, before);
	const manifest = install(s);
	const r = remove(s, manifest, "--write");
	assert.equal(r.status, 0, r.stderr);
	assert.equal(readFileSync(s.file, "utf8"), before);
});

test("remove keeps a user-edited MCP entry and its containers, and still removes the rule entries", () => {
	const s = sandbox();
	const manifest = install(s);
	const edited = parseJsonc(readFileSync(s.file, "utf8"));
	edited.mcp.servers.context7.headers.CONTEXT7_API_KEY = "{env:MY_OWN_KEY}";
	writeFileSync(s.file, `${JSON.stringify(edited, null, 2)}\n`);
	const r = remove(s, manifest, "--write");
	assert.equal(r.status, 0, r.stderr);
	assert.match(r.stdout, /kept: MCP server context7 changed since install/);
	assert.deepEqual(JSON.parse(readFileSync(s.file, "utf8")), { mcp: { servers: { context7: edited.mcp.servers.context7 } } });
});

test("remove never takes out an entry the user had before install (it was never recorded)", () => {
	const s = sandbox();
	const before = `${JSON.stringify({ mcp: { servers: { context7: CONTEXT7 } }, instructions: [`~/.claude/rules/${rulesInRepo[0]}`] }, null, 2)}\n`;
	writeFileSync(s.file, before);
	const manifest = install(s);
	const report = readReport(s);
	assert.deepEqual(report.mcp, []);
	assert.ok(!report.instructions.includes(`~/.claude/rules/${rulesInRepo[0]}`));
	const r = remove(s, manifest, "--write");
	assert.equal(r.status, 0, r.stderr);
	assert.equal(readFileSync(s.file, "utf8"), before);
	assert.doesNotMatch(r.stdout, /remove MCP server/);
});

test("remove: an entry the user removed is already gone; a user entry keeps a created container", () => {
	const s = sandbox();
	const manifest = install(s);
	const json = parseJsonc(readFileSync(s.file, "utf8"));
	delete json.mcp.servers.context7;
	json.mcp.servers.mine = { type: "local", command: ["mine"] };
	writeFileSync(s.file, `${JSON.stringify(json, null, 2)}\n`);
	const r = remove(s, manifest, "--write");
	assert.equal(r.status, 0, r.stderr);
	assert.match(r.stdout, /already gone: MCP server context7/);
	assert.deepEqual(JSON.parse(readFileSync(s.file, "utf8")), { mcp: { servers: { mine: { type: "local", command: ["mine"] } } } });
});

test("remove: missing manifest or opencode part exits 2; a bad --part exits 2; missing <oc> exits 0", () => {
	const s = sandbox();
	const none = remove(s, join(s.home, "nope.json"), "--write");
	assert.equal(none.status, 2);
	assert.match(none.stderr, /manifest not found/);
	const other = join(s.home, "other.json");
	writeFileSync(other, JSON.stringify({ version: 1, parts: { config: {} } }));
	const noPart = remove(s, other, "--write");
	assert.equal(noPart.status, 2);
	assert.match(noPart.stderr, /manifest has no opencode part/);
	const bad = spawnSync("node", [script, "--home", s.home, "--remove", other, "--part", "bogus"], { encoding: "utf8" });
	assert.equal(bad.status, 2);
	assert.match(bad.stderr, /--part must be config, copilot or opencode/);

	const t = sandbox({ opencode: false });
	const manifest = join(t.home, "m.json");
	writeFileSync(manifest, JSON.stringify({ version: 1, parts: { opencode: { mcp: ["context7"] } } }));
	const r = remove(t, manifest, "--write");
	assert.equal(r.status, 0, r.stderr);
	assert.match(r.stdout, /OpenCode not found/);
});

test("remove refuses a config that no longer parses, writing nothing", () => {
	const s = sandbox();
	const manifest = install(s);
	writeFileSync(s.file, "{ broken");
	const r = remove(s, manifest, "--write");
	assert.equal(r.status, 1);
	assert.equal(readFileSync(s.file, "utf8"), "{ broken");
});

test("plugin: a copy that differs and was not written by setup is left with a warning and not recorded", () => {
	const s = sandbox();
	mkdirSync(join(s.oc, "plugins", "agentry-trail"), { recursive: true });
	writeFileSync(join(s.oc, "plugins", "agentry-trail", "index.js"), "// mine\n");
	const r = s.run("--write", "--report", s.report);
	assert.equal(r.status, 0, r.stderr);
	assert.match(r.stdout, /warning: plugins\/agentry-trail\/index\.js: differs from the setup copy; left as is/);
	assert.equal(readFileSync(join(s.oc, "plugins", "agentry-trail", "index.js"), "utf8"), "// mine\n");
	assert.deepEqual(readReport(s).files.filter((f) => f.path.includes("agentry-trail")).map((f) => f.path.split("/").pop()), ["package.json"]); // the edited index.js is not recorded
});

test("plugin: a copy an earlier setup wrote and nobody edited is updated, the old one kept as .bak", () => {
	const s = sandbox();
	const target = join(s.oc, "plugins", "agentry-trail", "index.js");
	mkdirSync(join(s.oc, "plugins", "agentry-trail"), { recursive: true });
	writeFileSync(target, "// old setup copy\n");
	const sha = createHash("sha256").update("// old setup copy\n").digest("hex");
	mkdirSync(join(s.config, "agentry"), { recursive: true });
	writeFileSync(join(s.config, "agentry", "install-manifest.json"), JSON.stringify({ version: 1, parts: { opencode: { files: [{ path: target, sha256: sha }] } } }));
	const r = s.run("--write", "--report", s.report);
	assert.equal(r.status, 0, r.stderr);
	assert.match(r.stdout, /plugins\/agentry-trail\/index\.js: update to the repo version/);
	assert.equal(readFileSync(target, "utf8"), readFileSync(PLUGIN_SRC, "utf8"));
	assert.ok(readdirSync(join(s.oc, "plugins", "agentry-trail")).some((n) => n.startsWith("index.js.bak-")));
	assert.deepEqual(readReport(s).files, [
		...adhdFiles(s.oc),
		{ path: target, sha256: pluginSha, replaced: true },
		{ path: join(s.oc, "plugins", "agentry-trail", "package.json"), sha256: packageSha },
	]);
});

test("plugin: a copy equal to the repo but recorded with another sha is recorded again, so remove still deletes it", () => {
	const s = sandbox();
	assert.equal(s.run("--write", "--report", s.report).status, 0); // a full install: nothing else is left to add
	const target = join(s.oc, "plugins", "agentry-trail", "index.js");
	const old = createHash("sha256").update("// what an earlier setup wrote\n").digest("hex");
	mkdirSync(join(s.config, "agentry"), { recursive: true });
	writeFileSync(join(s.config, "agentry", "install-manifest.json"), JSON.stringify({ version: 1, parts: { opencode: { files: [{ path: target, sha256: old }] } } }));
	const r = s.run("--write", "--report", s.report);
	assert.equal(r.status, 0, r.stderr);
	assert.match(r.stdout, /- record: plugins\/agentry-trail\/index\.js \(matches the repo version/);
	assert.match(r.stdout, /Nothing to add\./);
	assert.equal(readFileSync(target, "utf8"), readFileSync(PLUGIN_SRC, "utf8")); // untouched
	assert.ok(readdirSync(join(s.oc, "plugins", "agentry-trail")).every((n) => !n.includes(".bak-")));
	assert.deepEqual(readReport(s).files, [{ path: target, sha256: pluginSha }]);
	assert.equal(s.run("--report", s.report).status, 0); // a dry run records nothing
	assert.deepEqual(readReport(s).files, []);
});

test("remove: the plugin file setup wrote is deleted with its empty folder; an edited one is kept", () => {
	const s = sandbox();
	const manifest = install(s);
	const target = join(s.oc, "plugins", "agentry-trail", "index.js");
	assert.ok(existsSync(target));
	const r = remove(s, manifest, "--write");
	assert.equal(r.status, 0, r.stderr);
	assert.match(r.stdout, /remove .*agentry-trail\/index\.js/);
	assert.ok(!existsSync(target));
	assert.ok(!existsSync(join(s.oc, "plugins")));

	const t = sandbox();
	const manifest2 = install(t);
	const target2 = join(t.oc, "plugins", "agentry-trail", "index.js");
	writeFileSync(target2, "// edited by me\n");
	const k = remove(t, manifest2, "--write");
	assert.equal(k.status, 0, k.stderr);
	assert.match(k.stdout, /kept: .*agentry-trail\/index\.js was edited/);
	assert.equal(readFileSync(target2, "utf8"), "// edited by me\n");
});
