#!/usr/bin/env node
// After `setup.sh uninstall --all --yes`: is anything the install manifest recorded still there? Takes a copy of the
// manifest made before the uninstall. Prints one line per leftover, nothing when all of it is gone. Backups are not
// recorded entries, so they never count. Used by scripts/test/clean-install.sh.
//
// Usage: node scripts/test/lib/leftovers.mjs <manifest copy> <home>   (CLAUDE_CONFIG_DIR unset: <home>/.claude)

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { findEntry, readConfig, recordedConfigFile } from "../../lib/opencode-global.mjs";

const [manifestFile, home] = process.argv.slice(2);
if (!(manifestFile && home)) {
	console.error("usage: leftovers.mjs <manifest copy> <home>");
	process.exit(2);
}
const parts = JSON.parse(readFileSync(manifestFile, "utf8")).parts ?? {};
const config = join(home, ".claude");
const readJson = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : {});
const left = [];

if (existsSync(join(config, "agentry", "install-manifest.json"))) left.push("the install manifest");

const settings = readJson(join(config, "settings.json"));
const hasHook = (event, command) => (settings.hooks?.[event] ?? []).some((e) => (e.hooks ?? []).some((h) => h.command === command));
for (const [name, part] of Object.entries(parts)) {
	for (const f of part.files ?? []) if (existsSync(f.path)) left.push(`${name}: file ${f.path}`);
	if (name === "copilot" || name === "opencode") continue;
	for (const h of part.hooks ?? []) if (hasHook(h.event, h.command)) left.push(`${name}: ${h.event} hook ${h.command}`);
	for (const { key } of part.settings ?? []) {
		const [head, ...rest] = key.split(".");
		if ((rest.length ? settings[head]?.[rest.join(".")] : settings[head]) !== undefined) left.push(`${name}: settings key ${key}`);
	}
	const servers = readJson(join(home, ".claude.json")).mcpServers ?? {};
	for (const server of part.mcp ?? []) if (server in servers) left.push(`${name}: MCP server ${server}`);
}
if (parts["context-mode"]?.wired && settings.enabledPlugins?.["context-mode@context-mode"]) left.push("context-mode: still enabled as a plugin");

const oc = parts.opencode;
if (oc) {
	const dir = join(home, ".config", "opencode");
	const file = recordedConfigFile(dir, oc);
	const read = readConfig(file);
	if (read.error) left.push(`opencode: ${read.error}`);
	else if (read.exists) {
		if (oc.fileCreated) left.push(`opencode: ${file} (setup created it)`);
		for (const server of oc.mcp ?? []) if (findEntry(read.json, server)) left.push(`opencode: MCP server ${server}`);
		for (const entry of oc.instructions ?? []) if ((read.json.instructions ?? []).includes(entry)) left.push(`opencode: instructions entry ${entry}`);
	}
}
for (const line of left) console.log(line);
