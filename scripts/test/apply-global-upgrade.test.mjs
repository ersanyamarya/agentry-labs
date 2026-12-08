// Upgrades where the repo changed a value an earlier setup wrote: the install manifest's recorded value decides whether
// the live value is setup's (moved to the repo version, once, after a backup) or the user's (kept and reported).
// Each case installs from a temp copy of global/ and rules/ (--root), edits that copy, and installs again.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const script = join(repo, "scripts", "apply-global.mjs");
const manifestScript = join(repo, "scripts", "setup-manifest.mjs");
const OLD_HOOK = 'sh "$HOME/.claude/helpers/trail-autobuild.sh"';
const NEW_HOOK = 'sh "$HOME/.claude/helpers/trail-autobuild.sh" --quiet';
const NEW_URL = "https://mcp.context7.com/mcp/v2";

const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const writeJson = (path, value) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
const edit = (path, fn) => {
	const value = read(path);
	fn(value);
	writeJson(path, value);
};
const baks = (path) => readdirSync(dirname(path)).filter((n) => n.startsWith(`${path.split("/").pop()}.bak-`));
// Every file under dir with its content, to prove a run changed no byte.
const snapshot = (dir) =>
	readdirSync(dir, { recursive: true })
		.map(String)
		.sort()
		.map((n) => {
			try {
				return `${n}\n${readFileSync(join(dir, n), "utf8")}`;
			} catch {
				return n;
			}
		})
		.join("\n---\n");

// A temp home and a temp copy of the repo sources. flag is "" (Claude), "--copilot" or "--opencode"; part is the
// manifest part. install() runs apply --write and records the report the way setup.sh does: when the run wrote
// something, or printed "- record:" lines.
function sandbox(flag, part) {
	const base = mkdtempSync(join(tmpdir(), "apply-up-"));
	const home = join(base, "home");
	const root = join(base, "root");
	mkdirSync(join(root, "scripts"), { recursive: true });
	cpSync(join(repo, "global"), join(root, "global"), { recursive: true });
	cpSync(join(repo, "rules"), join(root, "rules"), { recursive: true });
	const config = join(home, ".claude");
	mkdirSync(config, { recursive: true });
	if (flag === "--copilot") mkdirSync(join(home, ".copilot"));
	if (flag === "--opencode") {
		mkdirSync(join(home, ".config", "opencode"), { recursive: true });
		cpSync(join(repo, "rules"), join(config, "rules"), { recursive: true, filter: (p) => !p.endsWith("README.md") });
	}
	const env = { ...process.env };
	for (const key of ["CLAUDE_CONFIG_DIR", "COPILOT_HOME", "XDG_CONFIG_HOME", "OPENCODE_CONFIG", "OPENCODE_CONFIG_DIR"]) delete env[key];
	const manifest = join(config, "agentry", "install-manifest.json");
	const run = (...extra) => spawnSync("node", [script, "--home", home, "--root", root, ...(flag ? [flag] : []), ...extra], { encoding: "utf8", env });
	const install = () => {
		const report = join(base, "report.json");
		const r = run("--write", "--report", report);
		assert.equal(r.status, 0, r.stderr);
		if (!r.stdout.includes("Nothing to add.") || r.stdout.includes("- record: ")) {
			const m = spawnSync("node", [manifestScript, "--config", config, "record", part, report], { encoding: "utf8", env });
			assert.equal(m.status, 0, m.stderr);
		}
		return r;
	};
	const uninstall = () => {
		const r = spawnSync("node", [script, "--home", home, "--root", root, "--remove", manifest, "--part", part, "--write"], { encoding: "utf8", env });
		assert.equal(r.status, 0, r.stderr);
		return r;
	};
	// What a 0.9 setup recorded: no MCP values.
	const asOldManifest = () => edit(manifest, (m) => delete m.parts[part].mcpValues);
	return { home, root, config, manifest, install, uninstall, asOldManifest, recorded: () => read(manifest).parts[part] };
}

// --- Claude (config part) -----------------------------------------------------------------------------------------

function claude() {
	const s = sandbox("", "config");
	s.settings = join(s.config, "settings.json");
	s.mcp = join(s.home, ".claude.json");
	s.changeRepo = () => {
		edit(join(s.root, "global/settings.fragment.json"), (f) => {
			f.hooks.SessionStart[0].hooks[0].command = NEW_HOOK;
			f.statusLine.command = "node new-status.cjs";
		});
		edit(join(s.root, "global/mcp.json"), (m) => {
			m.mcpServers.context7.url = NEW_URL;
		});
	};
	return s;
}
const commands = (settings, event) => (settings.hooks?.[event] ?? []).flatMap((e) => e.hooks.map((h) => h.command));

test("Claude: unedited values move to the changed repo version once, with a backup; uninstall removes them", () => {
	const s = claude();
	s.install();
	s.changeRepo();
	const r = s.install();
	assert.match(r.stdout, /remove old SessionStart hook sh "\$HOME\/\.claude\/helpers\/trail-autobuild\.sh"/);
	assert.match(r.stdout, /update statusLine to the repo version/);
	assert.match(r.stdout, /update MCP server context7 to the repo version/);
	const settings = read(s.settings);
	assert.deepEqual(commands(settings, "SessionStart").filter((c) => c.includes("trail-autobuild")), [NEW_HOOK], "exactly one autobuild hook");
	assert.equal(settings.statusLine.command, "node new-status.cjs");
	assert.equal(read(s.mcp).mcpServers.context7.url, NEW_URL);
	assert.equal(baks(s.settings).length, 1);
	assert.equal(baks(s.mcp).length, 1);
	assert.ok(!s.recorded().hooks.some((h) => h.command === OLD_HOOK), "the replaced hook is forgotten");

	const before = snapshot(s.home);
	const again = s.install();
	assert.match(again.stdout, /Nothing to add\./);
	assert.doesNotMatch(again.stdout, /changed since install|record: /);
	assert.equal(snapshot(s.home), before);

	const st = spawnSync("node", [manifestScript, "--config", s.config, "config-status"], { encoding: "utf8", env: { ...process.env, HOME: s.home, XDG_CONFIG_HOME: "" } });
	const status = JSON.parse(st.stdout);
	assert.deepEqual([status.missing, status.changed], [[], []]);

	const u = s.uninstall();
	assert.doesNotMatch(u.stdout, /kept:|already gone/);
	assert.ok(!existsSync(s.settings), "settings.json held only setup's entries");
	assert.ok(!existsSync(s.mcp), ".claude.json held only setup's entries");
});

test("Claude: values the user edited stay and are reported; uninstall keeps them", () => {
	const s = claude();
	s.install();
	edit(s.settings, (o) => {
		o.statusLine = { type: "command", command: "mine" };
	});
	edit(s.mcp, (o) => {
		o.mcpServers.context7.url = "https://mine.invalid";
	});
	s.changeRepo();
	const r = s.install();
	assert.match(r.stdout, /statusLine changed since install; kept/);
	assert.match(r.stdout, /MCP server context7 changed since install; kept/);
	assert.equal(read(s.settings).statusLine.command, "mine");
	assert.equal(read(s.mcp).mcpServers.context7.url, "https://mine.invalid");
	assert.deepEqual(commands(read(s.settings), "SessionStart").filter((c) => c.includes("trail-autobuild")), [NEW_HOOK]);
	const u = s.uninstall();
	assert.match(u.stdout, /kept: statusLine changed since install/);
	assert.match(u.stdout, /kept: MCP server context7 changed since install/);
	assert.equal(read(s.settings).statusLine.command, "mine");
	assert.equal(read(s.mcp).mcpServers.context7.url, "https://mine.invalid");
});

test("Claude: a user hook in the same entry as setup's old hook stays", () => {
	const s = claude();
	s.install();
	edit(s.settings, (o) => {
		o.hooks.SessionStart[0].hooks.push({ type: "command", command: "mine" });
	});
	s.changeRepo();
	s.install();
	const list = commands(read(s.settings), "SessionStart");
	assert.ok(list.includes("mine"));
	assert.ok(!list.includes(OLD_HOOK));
	assert.equal(list.filter((c) => c === NEW_HOOK).length, 1);
});

test("Claude: a 0.9 manifest (no MCP values) keeps add-only for MCP, and records an entry that still equals the repo", () => {
	const s = claude();
	s.install();
	s.asOldManifest();
	edit(join(s.root, "global/mcp.json"), (m) => {
		m.mcpServers.context7.url = NEW_URL;
	});
	const r = s.install();
	assert.match(r.stdout, /MCP server context7 differs from global\/mcp\.json; left as is/);
	assert.match(r.stdout, /Nothing to add\./);
	assert.notEqual(read(s.mcp).mcpServers.context7.url, NEW_URL);
	assert.equal(s.recorded().mcpValues, undefined);

	// Back to the shipped entry: the live one equals it, so this run records it as setup's (writes nothing else).
	cpSync(join(repo, "global/mcp.json"), join(s.root, "global/mcp.json"));
	const mcpBefore = readFileSync(s.mcp, "utf8");
	const back = s.install();
	assert.match(back.stdout, /record: MCP server context7 as setup's/);
	assert.equal(readFileSync(s.mcp, "utf8"), mcpBefore);
	assert.equal(s.recorded().mcpValues.length, 1);
	assert.doesNotMatch(s.install().stdout, /record: /, "recorded once");
	edit(join(s.root, "global/mcp.json"), (m) => {
		m.mcpServers.context7.url = NEW_URL;
	});
	s.install();
	assert.equal(read(s.mcp).mcpServers.context7.url, NEW_URL);
});

// --- Copilot ------------------------------------------------------------------------------------------------------

function copilot() {
	const s = sandbox("--copilot", "copilot");
	s.settings = join(s.home, ".copilot", "settings.json");
	s.mcp = join(s.home, ".copilot", "mcp-config.json");
	s.changeRepo = () => {
		edit(join(s.root, "global/copilot/settings.fragment.json"), (f) => {
			f.includeCoAuthoredBy = true;
		});
		edit(join(s.root, "global/copilot/mcp-config.json"), (m) => {
			m.mcpServers.context7.url = NEW_URL;
		});
	};
	return s;
}

test("Copilot: unedited values move to the changed repo version once, with a backup; uninstall removes them", () => {
	const s = copilot();
	s.install();
	s.changeRepo();
	const r = s.install();
	assert.match(r.stdout, /update includeCoAuthoredBy to the repo version/);
	assert.match(r.stdout, /update MCP server context7 to the repo version/);
	assert.equal(read(s.settings).includeCoAuthoredBy, true);
	assert.equal(read(s.mcp).mcpServers.context7.url, NEW_URL);
	assert.equal(baks(s.settings).length, 1);
	assert.equal(baks(s.mcp).length, 1);
	const before = snapshot(s.home);
	assert.match(s.install().stdout, /Nothing to add\./);
	assert.equal(snapshot(s.home), before);
	const u = s.uninstall();
	assert.doesNotMatch(u.stdout, /kept:/);
	assert.ok(!existsSync(s.settings) && !existsSync(s.mcp), "files setup created are gone");
});

test("Copilot: values the user edited stay and are reported", () => {
	const s = copilot();
	s.install();
	edit(s.mcp, (o) => {
		o.mcpServers.context7.url = "https://mine.invalid";
	});
	s.changeRepo();
	const r = s.install();
	assert.match(r.stdout, /MCP server context7 changed since install; kept/);
	assert.equal(read(s.mcp).mcpServers.context7.url, "https://mine.invalid");
	assert.equal(read(s.settings).includeCoAuthoredBy, true, "the unedited key still moves");
	assert.match(s.uninstall().stdout, /kept: MCP server context7 changed since install/);
	assert.equal(read(s.mcp).mcpServers.context7.url, "https://mine.invalid");
});

test("Copilot: a 0.9 manifest (no MCP values) keeps add-only for MCP", () => {
	const s = copilot();
	s.install();
	s.asOldManifest();
	s.changeRepo();
	const r = s.install();
	assert.match(r.stdout, /MCP server context7 differs from global\/copilot\/mcp-config\.json; left as is/);
	assert.notEqual(read(s.mcp).mcpServers.context7.url, NEW_URL);
});

// --- OpenCode -----------------------------------------------------------------------------------------------------

function opencode() {
	const s = sandbox("--opencode", "opencode");
	s.file = join(s.home, ".config", "opencode", "opencode.json");
	s.changeRepo = () =>
		edit(join(s.root, "global/mcp.json"), (m) => {
			m.mcpServers.context7.url = NEW_URL;
		});
	s.backups = () => (existsSync(join(s.config, "backups", "agentry-setup")) ? readdirSync(join(s.config, "backups", "agentry-setup")) : []);
	return s;
}

test("OpenCode: an unedited MCP entry moves to the changed repo version once, with a backup; uninstall removes it", () => {
	const s = opencode();
	s.install();
	writeFileSync(s.file, `// mine\n${readFileSync(s.file, "utf8")}`);
	s.changeRepo();
	const r = s.install();
	assert.match(r.stdout, /update MCP server context7 to the repo version/);
	const text = readFileSync(s.file, "utf8");
	assert.match(text, /^\/\/ mine/, "comment kept");
	assert.ok(text.includes(NEW_URL));
	assert.equal(s.backups().length, 1);
	const before = snapshot(s.home);
	assert.match(s.install().stdout, /Nothing to add\./);
	assert.equal(snapshot(s.home), before);
	const st = spawnSync("node", [manifestScript, "--config", s.config, "config-status", "opencode"], { encoding: "utf8", env: { ...process.env, HOME: s.home, XDG_CONFIG_HOME: "" } });
	assert.deepEqual(JSON.parse(st.stdout).changed, []);
	const u = s.uninstall();
	assert.match(u.stdout, /remove MCP server context7/);
	assert.doesNotMatch(u.stdout, /kept:/);
	assert.ok(!existsSync(s.file), "setup created the file and it is empty again");
});

test("OpenCode: an entry the user edited stays and is reported", () => {
	const s = opencode();
	s.install();
	edit(s.file, (o) => {
		o.mcp.servers.context7.url = "https://mine.invalid";
	});
	s.changeRepo();
	const r = s.install();
	assert.match(r.stdout, /MCP server context7 changed since install; kept/);
	assert.ok(readFileSync(s.file, "utf8").includes("mine.invalid"));
	assert.match(s.uninstall().stdout, /kept: MCP server context7 changed since install/);
});

test("OpenCode: a 0.9 manifest (no MCP values) keeps add-only, and records an entry that still equals the repo", () => {
	const s = opencode();
	s.install();
	s.asOldManifest();
	const r = s.install();
	assert.match(r.stdout, /record: MCP server context7 as setup's/);
	assert.match(r.stdout, /Nothing to add\./);
	assert.equal(s.recorded().mcpValues.length, 1);
	s.asOldManifest();
	s.changeRepo();
	const old = s.install();
	assert.match(old.stdout, /differs from global\/mcp\.json; left as is/);
	assert.ok(!readFileSync(s.file, "utf8").includes(NEW_URL));
});
