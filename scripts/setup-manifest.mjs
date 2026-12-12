#!/usr/bin/env node
// Install manifest for scripts/setup.sh: <config>/agentry/install-manifest.json records what setup added, per part
// (agentry, trail, context-mode, config), so uninstall removes exactly that.
//
// Shape: { version: 1, updatedAt, parts: { <part>: { tools?: {manager, packages:{name:version}}, hooks?: [{event, command}],
//   settings?: [{key, value}], mcp?: [name], mcpValues?: [{name, value}], files?: [{path, sha256}], settingsFile?: <path>,
//   wired?: true } } }
// mcpValues (from 1.0) is each MCP entry as setup wrote it; older manifests have only the names. Every value recorded
// for a key or server counts as setup's: install may move it to the repo version, uninstall may remove it.
//
// Usage: node scripts/setup-manifest.mjs [--config <dir>] <command>
//   record <part> <json-file>     merge entries from the JSON file into that part (arrays are unioned, objects merged)
//   diff-settings <before> <after>  print the hook entries and top-level keys added between two settings.json files
//   show                          print the manifest
//   forget <part> [key...]        drop a part, or only those keys of it (after its uninstall)
//   config-status [part]         print which recorded entries of part config (default), copilot or opencode are present, missing or changed (JSON)

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { recordedValues, stable } from "./lib/global-common.mjs";
import { findEntry, readConfig, recordedConfigFile, translatedServers } from "./lib/opencode-global.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export const manifestPath = (configDir) => join(configDir, "agentry", "install-manifest.json");
export const defaultConfigDir = () => (process.env.CLAUDE_CONFIG_DIR ? resolve(process.env.CLAUDE_CONFIG_DIR) : join(homedir(), ".claude"));

export function load(configDir) {
	const path = manifestPath(configDir);
	if (!existsSync(path)) return { version: 1, updatedAt: null, parts: {} };
	return JSON.parse(readFileSync(path, "utf8"));
}

function save(configDir, manifest) {
	const path = manifestPath(configDir);
	mkdirSync(dirname(path), { recursive: true });
	manifest.updatedAt = new Date().toISOString();
	const tmp = `${path}.tmp-${process.pid}`;
	writeFileSync(tmp, `${JSON.stringify(manifest, null, 2)}\n`);
	renameSync(tmp, path);
}

const isPlain = (v) => v && typeof v === "object" && !Array.isArray(v);
function merge(current, incoming) {
	if (Array.isArray(current) && Array.isArray(incoming)) {
		const seen = new Set(current.map((x) => JSON.stringify(x)));
		return [...current, ...incoming.filter((x) => !seen.has(JSON.stringify(x)))];
	}
	if (isPlain(current) && isPlain(incoming)) {
		const out = { ...current };
		// fileCreated stays true once a run created the file: a later run that adds more must not forget that
		for (const [k, v] of Object.entries(incoming)) out[k] = k === "fileCreated" && current[k] === true ? true : k in current ? merge(current[k], v) : v;
		return out;
	}
	return incoming;
}

// `dropHooks` in the entries is not stored: it lists recorded hooks ({event, command}) to forget, because an upgrade
// replaced them.
export function record(configDir, part, entries) {
	const manifest = load(configDir);
	const { dropHooks, ...rest } = entries;
	const current = manifest.parts[part] ?? {};
	if (Array.isArray(dropHooks) && dropHooks.length > 0 && Array.isArray(current.hooks)) {
		const drop = new Set(dropHooks.map((h) => `${h.event}\n${h.command}`));
		current.hooks = current.hooks.filter((h) => !drop.has(`${h.event}\n${h.command}`));
	}
	manifest.parts[part] = merge(current, rest);
	save(configDir, manifest);
	return manifest;
}

// With keys, drops only those keys of the part (the part goes once it is empty); without, the whole part.
export function forget(configDir, part, keys = []) {
	const manifest = load(configDir);
	const entry = manifest.parts[part];
	if (entry && keys.length) for (const k of keys) delete entry[k];
	if (!keys.length || (entry && Object.keys(entry).length === 0)) delete manifest.parts[part];
	if (Object.keys(manifest.parts).length === 0) {
		// nothing left to remember: delete the manifest and its folder when empty
		const path = manifestPath(configDir);
		if (existsSync(path)) unlinkSync(path);
		if (existsSync(dirname(path)) && readdirSync(dirname(path)).length === 0) rmdirSync(dirname(path));
		return manifest;
	}
	save(configDir, manifest);
	return manifest;
}

// Hook entries (event + command) and top-level keys present in `after` but not in `before`.
export function diffSettings(before, after) {
	const commandsOf = (settings, event) => new Set((settings.hooks?.[event] ?? []).flatMap((entry) => (entry.hooks ?? []).map((h) => h.command)));
	const hooks = [];
	for (const event of Object.keys(after.hooks ?? {})) {
		const had = commandsOf(before, event);
		for (const command of commandsOf(after, event)) if (!had.has(command)) hooks.push({ event, command });
	}
	const keys = Object.keys(after).filter((k) => k !== "hooks" && !(k in before));
	return { hooks, keys };
}

// Which entries recorded for the config (default) or copilot part are still in place: files (and whether they changed),
// hooks, settings keys, MCP servers. The copilot part reads <home>/.copilot/settings.json and mcp-config.json; the
// opencode part reads <oc>/opencode.json(c) (MCP servers and instructions entries, see opencodeStatus).
export function configStatus(configDir, home = homedir(), part = "config", root = REPO_ROOT) {
	const entries = load(configDir).parts[part];
	if (!entries) return { recorded: false, total: 0, present: 0, missing: [], changed: [] };
	if (part === "opencode") return opencodeStatus(entries, home, root);
	const readJson = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : {});
	const copilot = part === "copilot";
	const copilotDir = process.env.COPILOT_HOME ? resolve(process.env.COPILOT_HOME) : join(home, ".copilot");
	const settings = readJson(copilot ? join(copilotDir, "settings.json") : join(configDir, "settings.json"));
	const userConfig = readJson(
		copilot ? join(copilotDir, "mcp-config.json") : process.env.CLAUDE_CONFIG_DIR ? join(configDir, ".claude.json") : join(home, ".claude.json"),
	);
	const missing = [];
	const changed = [];
	let total = 0;
	// One entry per path, key and hook: a reinstall that updated a file or re-added a key records a second value, and
	// the entry is unchanged when it matches any value recorded for it.
	const group = (list, keyOf, valueOf) => {
		const out = new Map();
		for (const x of list ?? []) out.set(keyOf(x), [...(out.get(keyOf(x)) ?? []), valueOf(x)]);
		return out;
	};
	for (const [path, sums] of group(entries.files, (f) => f.path, (f) => f.sha256)) {
		total++;
		if (!existsSync(path)) missing.push(path);
		else if (!sums.includes(createHash("sha256").update(readFileSync(path)).digest("hex"))) changed.push(path);
	}
	for (const [id, [h]] of group(entries.hooks, (h) => `${h.event}\n${h.command}`, (h) => h)) {
		total++;
		const has = (settings.hooks?.[h.event] ?? []).some((e) => (e.hooks ?? []).some((x) => x.command === h.command));
		if (!has) missing.push(`${id.split("\n")[0]} hook`);
	}
	for (const [key, values] of group(entries.settings, (k) => k.key, (k) => stable(k.value))) {
		total++;
		const [head, ...rest] = key.split(".");
		const value = rest.length ? settings[head]?.[rest.join(".")] : settings[head];
		if (value === undefined) missing.push(key);
		else if (!values.includes(stable(value))) changed.push(key);
	}
	for (const name of new Set(entries.mcp ?? [])) {
		total++;
		if (!userConfig.mcpServers?.[name]) missing.push(`mcp ${name}`);
	}
	return { recorded: true, total, present: total - missing.length, missing, changed };
}

// The opencode part: <oc> is $XDG_CONFIG_HOME/opencode, else <home>/.config/opencode; the config file is the recorded
// one, else opencode.json, else opencode.jsonc. An MCP server is changed when it no longer equals the translation of
// the same server in <root>/global/mcp.json. A config that does not parse counts every entry as missing.
function opencodeStatus(entries, home, root) {
	const opencodeDir = process.env.XDG_CONFIG_HOME ? join(resolve(process.env.XDG_CONFIG_HOME), "opencode") : join(home, ".config", "opencode");
	const read = readConfig(recordedConfigFile(opencodeDir, entries));
	const json = read.error ? {} : read.json;
	const sources = translatedServers(root);
	const recorded = recordedValues(entries.mcpValues, "name");
	const missing = [];
	const changed = [];
	let total = 0;
	for (const name of new Set(entries.mcp ?? [])) {
		total++;
		const found = findEntry(json, name);
		const setups = [...(sources[name]?.entry ? [stable(sources[name].entry)] : []), ...(recorded.get(name) ?? [])];
		if (found === undefined) missing.push(`mcp ${name}`);
		else if (!setups.includes(stable(found.entry))) changed.push(`mcp ${name}`);
	}
	const listed = Array.isArray(json.instructions) ? json.instructions : [];
	for (const entry of new Set(entries.instructions ?? [])) {
		total++;
		if (!listed.includes(entry)) missing.push(`instructions ${entry}`);
	}
	return { recorded: true, total, present: total - missing.length, missing, changed };
}

function main(argv) {
	const args = [...argv];
	let configDir = defaultConfigDir();
	const ci = args.indexOf("--config");
	if (ci >= 0) {
		configDir = resolve(args[ci + 1]);
		args.splice(ci, 2);
	}
	const [command, a, b] = args;
	const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));
	switch (command) {
		case "record":
			record(configDir, a, readJson(b));
			return;
		case "diff-settings":
			console.log(JSON.stringify(diffSettings(existsSync(a) ? readJson(a) : {}, existsSync(b) ? readJson(b) : {}), null, 2));
			return;
		case "show":
			console.log(JSON.stringify(load(configDir), null, 2));
			return;
		case "config-status":
			console.log(JSON.stringify(configStatus(configDir, homedir(), a ?? "config")));
			return;
		case "forget":
			forget(configDir, a, args.slice(2));
			return;
		default:
			console.error("usage: setup-manifest.mjs [--config <dir>] record <part> <file> | diff-settings <before> <after> | show | forget <part> [key...]");
			process.exit(2);
	}
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) main(process.argv.slice(2));
