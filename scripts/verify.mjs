#!/usr/bin/env node
// Smoke-checks the pieces setup wires, on this machine: trail (hooks, statusline, OpenCode plugins), context7,
// Hindsight, context-mode, i-have-adhd and the launchd environment (macOS). Read-only: it changes nothing.
//   node scripts/verify.mjs [--offline] [--json]
// --offline skips the checks that call the network (Context7, Hindsight). Exit 1 when any check fails; a piece that is
// not installed is skipped, not failed. Paths follow CLAUDE_CONFIG_DIR, XDG_CONFIG_HOME and COPILOT_HOME like setup.sh.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const args = process.argv.slice(2);
const offline = args.includes("--offline");
const asJson = args.includes("--json");
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const home = process.env.HOME || homedir();
const claudeDir = process.env.CLAUDE_CONFIG_DIR || join(home, ".claude");
const opencodeDir = join(process.env.XDG_CONFIG_HOME || join(home, ".config"), "opencode");
const copilotDir = process.env.COPILOT_HOME || join(home, ".copilot");
const isMac = process.platform === "darwin";

const results = [];
const add = (group, name, status, detail = "", hint = "") => results.push({ group, name, status, detail, hint });
const pass = (g, n, d) => add(g, n, "pass", d);
const fail = (g, n, d, hint) => add(g, n, "fail", d, hint);
const skip = (g, n, d) => add(g, n, "skip", d);
const sha = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");
const readJson = (file) => {
	try {
		return JSON.parse(readFileSync(file, "utf8"));
	} catch {
		return undefined;
	}
};
const run = (cmd, argv, options = {}) => {
	try {
		return { ok: true, out: execFileSync(cmd, argv, { encoding: "utf8", timeout: 20000, stdio: ["ignore", "pipe", "pipe"], ...options }) };
	} catch (error) {
		return { ok: false, out: String(error.stdout ?? ""), error };
	}
};
const which = (cmd) => {
	const found = run("sh", ["-c", `command -v ${cmd}`]);
	return found.ok ? found.out.trim() : "";
};
const launchd = (name) => (isMac ? run("launchctl", ["getenv", name]).out.trim() : "");

// ---- trail ----
const trailBin = which("trail");
const shim = join(claudeDir, "helpers", "trail-hooks.cjs");
if (!trailBin) skip("trail", "trail on PATH", "not installed");
else {
	const real = (() => {
		try {
			return realpathSync(trailBin);
		} catch {
			return trailBin;
		}
	})();
	if (/\/lib\/node_modules\/@trailhq\//.test(real)) {
		fail("trail", "trail comes from the package manager", `${trailBin} is a bare npm global copy`, "npm uninstall -g @trailhq/trail-code, then reinstall it through mise");
	} else pass("trail", "trail on PATH", `${trailBin}`);
	const installed = readJson(join(home, ".trail", "install.json"));
	if (installed?.claudeDist && existsSync(installed.claudeDist)) pass("trail", "install.json points at an existing install", installed.claudeDist);
	else fail("trail", "install.json points at an existing install", installed ? `${installed.claudeDist} is missing` : "no ~/.trail/install.json", "run trail init --agents claude --no-build, or fix claudeDist by hand");
	if (!existsSync(shim)) fail("trail", "hook shim", `${shim} is missing`, "bash scripts/setup.sh install --only trail");
	else {
		const settings = readJson(join(claudeDir, "settings.json")) ?? {};
		const commands = Object.values(settings.hooks ?? {}).flatMap((groups) => (groups ?? []).flatMap((g) => (g.hooks ?? []).map((h) => h.command ?? "")));
		const old = commands.filter((c) => c.includes("graft-hooks.cjs")).length;
		if (old) fail("trail", "user hooks use trail-hooks.cjs", `${old} hook(s) still run graft-hooks.cjs`, "agentry fix");
		else if (!commands.some((c) => c.includes("trail-hooks.cjs"))) fail("trail", "user hooks use trail-hooks.cjs", "no trail hook in settings.json", "bash scripts/setup.sh install --only trail");
		else pass("trail", "user hooks use trail-hooks.cjs", `${commands.filter((c) => c.includes("trail-hooks.cjs")).length} hooks`);
		if (existsSync(join(root, ".trail", "cache"))) {
			const smoke = run("node", [shim, "session-start"], { input: JSON.stringify({ cwd: root, session_id: "verify" }), env: { ...process.env, CLAUDE_PROJECT_DIR: root, TRAIL_INVOKED_AS: "trail" } });
			let context = "";
			try {
				context = JSON.parse(smoke.out).hookSpecificOutput?.additionalContext ?? "";
			} catch {}
			if (context.includes("[trail]")) pass("trail", "session-start hook answers", `${context.length} characters`);
			else fail("trail", "session-start hook answers", "no [trail] guidance came back", "feed {} to: node ~/.claude/helpers/trail-hooks.cjs session-start, and read the error");
		} else skip("trail", "session-start hook answers", "needs a .trail/cache in this repo (run trail build)");
	}
	if (existsSync(join(claudeDir, "helpers", "trail-statusline.cjs"))) pass("trail", "status line script", join(claudeDir, "helpers", "trail-statusline.cjs"));
	else fail("trail", "status line script", "trail-statusline.cjs is missing", "bash scripts/setup.sh install --only trail");
}

// ---- OpenCode plugins ----
if (!existsSync(opencodeDir)) skip("opencode", "OpenCode plugins", `no ${opencodeDir}`);
else {
	for (const plugin of ["agentry-trail", "agentry-adhd"]) {
		const source = join(root, "global", "opencode", "plugins", plugin);
		const target = join(opencodeDir, "plugins", plugin);
		if (!existsSync(source)) continue;
		const drift = ["index.js", "package.json"].filter((f) => !existsSync(join(target, f)) || sha(join(target, f)) !== sha(join(source, f)));
		if (!existsSync(target)) fail("opencode", `${plugin} installed`, "not installed", "bash scripts/setup.sh install --only config");
		else if (drift.length) fail("opencode", `${plugin} matches the repo`, `${drift.join(", ")} differ from global/opencode/plugins/${plugin}`, "delete the installed copy and run bash scripts/setup.sh install --only config");
		else pass("opencode", `${plugin} matches the repo`, target);
	}
	if (process.env.TRAIL_HOOKS === "0" || launchd("TRAIL_HOOKS") === "0") fail("opencode", "trail guidance is on", "TRAIL_HOOKS=0 turns the OpenCode plugin off", "unset TRAIL_HOOKS (launchctl unsetenv TRAIL_HOOKS), then restart OpenCode");
	else pass("opencode", "trail guidance is on", "TRAIL_HOOKS is not 0");
	const pluginFile = join(opencodeDir, "plugins", "agentry-trail", "index.js");
	if (existsSync(pluginFile) && existsSync(join(root, ".trail", "cache")) && process.env.TRAIL_HOOKS !== "0") {
		const sent = [];
		const hooks = {};
		try {
			const plugin = (await import(pathToFileURL(pluginFile).href)).default;
			await plugin.setup({ location: { directory: root }, session: { hook: async (n, f) => (hooks[n] = f), synthetic: async (m) => void sent.push(m) } });
			await hooks.prompt?.({ sessionID: `verify-${Date.now()}`, prompt: { text: "how does this repo work?" } });
		} catch (error) {
			sent.push({ error: String(error) });
		}
		if (sent.length === 1 && typeof sent[0].text === "string" && sent[0].text.includes("[trail]")) pass("opencode", "agentry-trail plugin sends guidance", `${sent[0].text.length} characters`);
		else fail("opencode", "agentry-trail plugin sends guidance", sent.length ? "unexpected message" : "no guidance message", "check TRAIL_HOOKS and the trail hook shim above");
	} else skip("opencode", "agentry-trail plugin sends guidance", "needs the installed plugin and a .trail/cache in this repo");
	if (existsSync(join(opencodeDir, ".i-have-adhd-always"))) pass("opencode", "i-have-adhd always-on flag", "present");
	else skip("opencode", "i-have-adhd always-on flag", "not set (the ruleset is off until you ask for it)");
}

// ---- environment, Context7, Hindsight ----
const need = (name) => process.env[name];
const context7 = readJson(join(claudeDir, ".claude.json"))?.mcpServers?.context7 ?? readJson(join(home, ".claude.json"))?.mcpServers?.context7;
if (!context7 && !existsSync(opencodeDir)) skip("context7", "Context7", "not configured");
else if (!need("CONTEXT7_API_KEY")) fail("context7", "CONTEXT7_API_KEY is set", "not set in this shell", "export it in ~/.zshenv");
else {
	pass("context7", "CONTEXT7_API_KEY is set", "in this shell");
	if (offline) skip("context7", "Context7 answers initialize", "--offline");
	else {
		try {
			const response = await fetch("https://mcp.context7.com/mcp", {
				method: "POST",
				headers: { CONTEXT7_API_KEY: need("CONTEXT7_API_KEY"), "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
				body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "agentry-verify", version: "1" } } }),
				signal: AbortSignal.timeout(10000),
			});
			if (response.status === 200) pass("context7", "Context7 answers initialize", "HTTP 200");
			else fail("context7", "Context7 answers initialize", `HTTP ${response.status}`, "check the key at context7.com");
		} catch (error) {
			fail("context7", "Context7 answers initialize", String(error.cause?.code ?? error.message), "network or key problem");
		}
	}
}
const hindsightWired = [readJson(join(home, ".claude.json"))?.mcpServers?.hindsight, readJson(join(copilotDir, "mcp-config.json"))?.mcpServers?.hindsight].some(Boolean);
if (!hindsightWired) skip("hindsight", "Hindsight", "no hindsight MCP server configured");
else {
	for (const name of ["HINDSIGHT_API_URL", "HINDSIGHT_API_TOKEN"]) {
		if (need(name)) pass("hindsight", `${name} is set`, "in this shell");
		else fail("hindsight", `${name} is set`, "not set in this shell", "export it in ~/.zshenv");
	}
	if (offline || !need("HINDSIGHT_API_URL")) skip("hindsight", "Hindsight API answers", offline ? "--offline" : "no URL");
	else {
		try {
			const response = await fetch(`${need("HINDSIGHT_API_URL").replace(/\/$/, "")}/health`, { headers: { Authorization: `Bearer ${need("HINDSIGHT_API_TOKEN") ?? ""}` }, signal: AbortSignal.timeout(10000) });
			if (response.status === 200) pass("hindsight", "Hindsight API answers", "HTTP 200");
			else fail("hindsight", "Hindsight API answers", `HTTP ${response.status}`, "is the server up and the token right? (Tailscale connected?)");
		} catch (error) {
			fail("hindsight", "Hindsight API answers", String(error.cause?.code ?? error.message), "server down or Tailscale off");
		}
	}
}
if (isMac && existsSync(join(home, ".zshenv"))) {
	const names = [...readFileSync(join(home, ".zshenv"), "utf8").matchAll(/^\s*export\s+([A-Za-z_][A-Za-z0-9_]*)=/gm)].map((m) => m[1]).filter((n) => n !== "PATH");
	const missing = names.filter((n) => !launchd(n));
	if (!names.length) skip("env", "launchd has the ~/.zshenv variables", "no exports");
	else if (missing.length) fail("env", "launchd has the ~/.zshenv variables", `missing for apps started from the Dock: ${missing.join(", ")}`, "bash scripts/setup.sh install --only env, then restart the app");
	else pass("env", "launchd has the ~/.zshenv variables", `${names.length} variables`);
}

// ---- context-mode, i-have-adhd ----
if (!which("context-mode")) skip("context-mode", "context-mode", "not installed");
else {
	const doctor = run("context-mode", ["doctor", "--json"], { stdio: ["ignore", "pipe", "ignore"] });
	let ok = false;
	try {
		ok = JSON.parse(doctor.out).agents.some((a) => a.id === "claude-code" && a.status === "PASS");
	} catch {}
	if (ok) pass("context-mode", "context-mode doctor (claude-code)", "PASS");
	else fail("context-mode", "context-mode doctor (claude-code)", "not PASS", "context-mode setup --agents claude-code");
}
if (!which("claude")) skip("i-have-adhd", "i-have-adhd plugin (claude)", "claude not found");
else if (run("claude", ["plugin", "list"]).out.includes("i-have-adhd")) pass("i-have-adhd", "i-have-adhd plugin (claude)", "installed");
else fail("i-have-adhd", "i-have-adhd plugin (claude)", "not installed", "bash scripts/setup.sh install --only i-have-adhd");

const failed = results.filter((r) => r.status === "fail");
if (asJson) console.log(JSON.stringify({ ok: failed.length === 0, results }, null, 2));
else {
	let group = "";
	for (const r of results) {
		if (r.group !== group) console.log(`\n${(group = r.group)}`);
		const mark = { pass: "ok  ", fail: "FAIL", skip: "skip" }[r.status];
		console.log(`  ${mark} ${r.name}${r.detail ? `: ${r.detail}` : ""}${r.status === "fail" && r.hint ? `\n       fix: ${r.hint}` : ""}`);
	}
	console.log(`\n${results.filter((r) => r.status === "pass").length} passed, ${failed.length} failed, ${results.filter((r) => r.status === "skip").length} skipped`);
}
process.exit(failed.length ? 1 : 0);
