#!/usr/bin/env node
// Checks a real `agentry <cmd> --json` output against the shape committed in cli/src/test/__snapshots__/
// json-contract.test.ts.snap (phase 1 of docs/release-1.0-plan.md). Prints one line per problem, nothing when it holds.
//
// Usage: node scripts/test/lib/json-keys.mjs <snap file> "<snapshot title>" <json file>
//   e.g. ... json-contract.test.ts.snap "status --json" status.json
//
// What it checks: `version` is 1, and every object key in the snapshot shape is in the output, recursively through
// objects. Arrays are skipped (their item shape follows the content, and a fresh machine has few items), and so is a
// key the snapshot marks optional (`key?`) or one whose output value is null (an absent agent). Extra output keys are
// fine: the contract allows additive fields.

import { readFileSync } from "node:fs";

const [snapFile, title, jsonFile] = process.argv.slice(2);
if (!(snapFile && title && jsonFile)) {
	console.error('usage: json-keys.mjs <snap file> "<snapshot title>" <json file>');
	process.exit(2);
}
const snap = readFileSync(snapFile, "utf8");
const match = [...snap.matchAll(/^exports\[`([^`]*)`\] = `\n([\s\S]*?)\n`;$/gm)].find(([, name]) => name.endsWith(`> ${title} 1`));
if (!match) {
	console.log(`no snapshot titled "${title}" in ${snapFile}`);
	process.exit(1);
}
// pretty-format output is JSON with trailing commas
const shape = JSON.parse(match[2].replace(/,(\s*[}\]])/g, "$1"));
const output = JSON.parse(readFileSync(jsonFile, "utf8"));

const problems = [];
if (output.version !== 1) problems.push(`version is ${JSON.stringify(output.version)}, not 1`);
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const walk = (want, have, at) => {
	for (const [key, sub] of Object.entries(want)) {
		if (key.endsWith("?")) continue;
		if (!(key in have)) {
			problems.push(`missing ${at}${key}`);
			continue;
		}
		if (isObject(sub) && isObject(have[key])) walk(sub, have[key], `${at}${key}.`);
		else if (isObject(sub) && have[key] !== null) problems.push(`${at}${key} is not an object`);
	}
};
walk(shape, output, "");
for (const line of problems) console.log(`${title}: ${line}`);
