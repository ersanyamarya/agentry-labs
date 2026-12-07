#!/usr/bin/env node
// Checks for the upgrade cases in scripts/test/setup.test.sh. Each command prints one line per problem and nothing
// when all is well, so the shell test compares the output with "".
//
//   dups <home>                every duplicate entry setup could have written twice: install-manifest arrays, Claude
//                              hook commands per event, OpenCode instructions and MCP servers (both shapes at once)
//   backed-up <before> <home>  every file under <before> that is gone or different in <home> has a backup holding its
//                              old bytes: <file>.bak-* next to it, or <config>/backups/agentry-setup/*/files/<abs path>
//   same <expected> <home>     the two trees hold the same files with the same content (JSON compared as data, other
//                              files byte for byte), leaving out backups, *.bak-* copies, the install manifest and ~/.trail
//
// <before> and <expected> are copies of <home> made with cp -R, so a path relative to the root names the same file.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { parseJsonc } from "../../lib/jsonc-edit.mjs";

const [command, a, b] = process.argv.slice(2);
const problems = [];

const walk = (root, dir = root, out = []) => {
	if (!existsSync(dir)) return out;
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) walk(root, path, out);
		else out.push(relative(root, path));
	}
	return out;
};
const skipped = (rel) => rel.includes("/backups/") || /\.bak-/.test(rel) || rel.endsWith("agentry/install-manifest.json") || rel.startsWith(".trail/");
const readJsonc = (path) => {
	try {
		return parseJsonc(readFileSync(path, "utf8"));
	} catch {
		return undefined;
	}
};
const stable = (v) => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => p.localeCompare(q))) : x));
const dupesIn = (label, list) => {
	const seen = new Set();
	for (const item of list) {
		const key = stable(item);
		if (seen.has(key)) problems.push(`${label}: ${key} twice`);
		seen.add(key);
	}
};

if (command === "dups") {
	const home = a;
	const manifest = readJsonc(join(home, ".claude/agentry/install-manifest.json"));
	for (const [part, entries] of Object.entries(manifest?.parts ?? {})) {
		for (const [key, value] of Object.entries(entries)) if (Array.isArray(value)) dupesIn(`manifest ${part}.${key}`, value);
	}
	const settings = readJsonc(join(home, ".claude/settings.json")) ?? {};
	for (const [event, list] of Object.entries(settings.hooks ?? {})) dupesIn(`settings.json ${event} hook`, list.flatMap((e) => (e.hooks ?? []).map((h) => h.command)));
	for (const name of ["opencode.json", "opencode.jsonc"]) {
		const oc = readJsonc(join(home, ".config/opencode", name));
		if (!oc) continue;
		dupesIn(`${name} instructions`, oc.instructions ?? []);
		const flat = Object.keys(oc.mcp ?? {}).filter((k) => k !== "servers");
		for (const server of Object.keys(oc.mcp?.servers ?? {})) if (flat.includes(server)) problems.push(`${name}: MCP server ${server} in both shapes`);
	}
} else if (command === "backed-up") {
	const [before, home] = [a, b];
	const backups = walk(home).filter((rel) => rel.includes("/backups/agentry-setup/"));
	for (const rel of walk(before)) {
		if (skipped(rel)) continue;
		const old = readFileSync(join(before, rel));
		const now = join(home, rel);
		if (existsSync(now) && readFileSync(now).equals(old)) continue;
		const abs = join(home, rel);
		const dir = join(abs, "..");
		const base = rel.split("/").pop();
		const sibling = existsSync(dir) && readdirSync(dir).some((n) => n.startsWith(`${base}.bak-`) && readFileSync(join(dir, n)).equals(old));
		const inSet = backups.some((bk) => bk.endsWith(`/files${abs}`) && readFileSync(join(home, bk)).equals(old));
		if (!sibling && !inSet) problems.push(`${rel}: changed with no backup of the old content`);
	}
} else if (command === "same") {
	const [expected, home] = [a, b];
	const want = walk(expected).filter((r) => !skipped(r)).sort();
	const have = walk(home).filter((r) => !skipped(r)).sort();
	for (const rel of want) if (!have.includes(rel)) problems.push(`missing: ${rel}`);
	for (const rel of have) if (!want.includes(rel)) problems.push(`left behind: ${rel}`);
	for (const rel of want.filter((r) => have.includes(r))) {
		const [x, y] = [readFileSync(join(expected, rel)), readFileSync(join(home, rel))];
		if (x.equals(y)) continue;
		const json = /\.json$/.test(rel) ? [readJsonc(join(expected, rel)), readJsonc(join(home, rel))] : undefined;
		if (json && json[0] !== undefined && stable(json[0]) === stable(json[1])) continue;
		problems.push(`differs: ${rel}`);
	}
} else {
	console.error("usage: tree-check.mjs dups <home> | backed-up <before> <home> | same <expected> <home>");
	process.exit(2);
}
for (const line of problems) console.log(line);
