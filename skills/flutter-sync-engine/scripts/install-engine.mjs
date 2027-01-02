#!/usr/bin/env node
/**
 * Copy the sync engine, its tests and its specification into a Flutter app. Run from the app's folder.
 * Existing files are kept and reported.
 *
 * Usage: node install-engine.mjs [--wiring] [--dry-run]
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const skill = join(dirname(fileURLToPath(import.meta.url)), "..");
const flags = process.argv.slice(2);
const unknown = flags.filter((flag) => !["--wiring", "--dry-run"].includes(flag));
if (unknown.length > 0) fail(`Unknown argument: ${unknown.join(" ")}. Usage: install-engine.mjs [--wiring] [--dry-run]`);
const dryRun = flags.includes("--dry-run");

function fail(message) {
	console.error(message);
	process.exit(1);
}

if (!existsSync("pubspec.yaml")) fail("No pubspec.yaml here. Run this from the Flutter app's folder.");
const name = readFileSync("pubspec.yaml", "utf8").match(/^name:\s*["']?(\w+)/m)?.[1];
if (!name) fail("pubspec.yaml has no `name:`.");

const pubspec = readFileSync("pubspec.yaml", "utf8");
const riverpod = /^\s+flutter_riverpod:/m.test(pubspec);
if (flags.includes("--wiring") && !riverpod) fail("--wiring needs flutter_riverpod. Write the wiring yourself: see references/wiring.md.");

const engine = ["sync_state", "record_type", "local_store", "retry_policy", "sync_repository", "sync_controller"];
const tests = ["fake_services", "test_records", "local_store_test", "retry_policy_test", "sync_repository_test", "sync_controller_test"];

function install(target, write) {
	if (existsSync(target)) return console.log(`kept     ${target}`);
	if (!dryRun) {
		mkdirSync(dirname(target), { recursive: true });
		write();
	}
	console.log(`${dryRun ? "would write" : "wrote"}    ${target}`);
}

/** Put the app's name in, and keep each run of package imports sorted, as `directives_ordering` wants. */
function render(asset) {
	return readFileSync(join(skill, "assets", asset), "utf8")
		.replaceAll("__PACKAGE__", name)
		.replace(/(?:^import 'package:[^;]+;\n)+/gm, (block) => `${block.trimEnd().split("\n").sort().join("\n")}\n`);
}

const copy = (asset, target) => install(target, () => writeFileSync(target, render(asset)));

for (const file of engine) copy(`engine/${file}.dart.template`, `lib/core/sync/${file}.dart`);
if (riverpod) {
	copy("engine/start_sync.dart.template", "lib/core/sync/start_sync.dart");
	copy("engine/sync_providers.dart.template", "lib/core/sync/sync_providers.dart");
	copy("app_logger.dart.template", "lib/core/logging/app_logger.dart");
} else {
	console.log("skipped  start_sync.dart and sync_providers.dart (no flutter_riverpod)");
}
if (flags.includes("--wiring")) copy("sync_session.dart.template", "lib/core/auth/sync_session.dart");
for (const file of tests) copy(`tests/${file}.dart.template`, `test/sync/${file}.dart`);
install("docs/sync-engine.md", () => copyFileSync(join(skill, "references/spec.md"), "docs/sync-engine.md"));
