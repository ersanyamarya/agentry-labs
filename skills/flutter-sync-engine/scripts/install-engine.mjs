#!/usr/bin/env node
/**
 * Fetch the sync engine, its tests and its rules from a gentlemans-stack release and put them in a Flutter app.
 * Run from the app's folder. Downloads go to a new temp folder and nothing in them is run.
 * Existing files are kept unless --force (the app's logger is always kept).
 *
 * Usage: node install-engine.mjs [--wiring] [--dry-run] [--force] [--ref <tag>] [--base <url>]
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";

/** The one place the release is pinned. */
const REF = "v2.0.0";
const BASE = "https://raw.githubusercontent.com/ersanyamarya/gentlemans-stack";
const TEMPLATES = "tools/nx-plugin/generators/mobile-app/files";
const USAGE = "Usage: install-engine.mjs [--wiring] [--dry-run] [--force] [--ref <tag>] [--base <url>]";

function fail(message) {
	console.error(message);
	process.exit(1);
}

let flags;
try {
	flags = parseArgs({
		options: {
			base: { default: BASE, type: "string" },
			"dry-run": { type: "boolean" },
			force: { type: "boolean" },
			ref: { default: REF, type: "string" },
			wiring: { type: "boolean" },
		},
	}).values;
} catch (error) {
	fail(`${error.message}\n${USAGE}`);
}
const { base, force, ref, wiring } = flags;
const dryRun = flags["dry-run"];
if (!/^[\w./-]+$/.test(ref) || ref.includes("..")) fail(`Not a tag or branch name: ${ref}`);

if (!existsSync("pubspec.yaml")) fail("No pubspec.yaml here. Run this from the Flutter app's folder.");
const pubspec = readFileSync("pubspec.yaml", "utf8");
const name = pubspec.match(/^name:\s*["']?(\w+)/m)?.[1];
if (!name) fail("pubspec.yaml has no `name:`.");
const riverpod = /^\s+flutter_riverpod:/m.test(pubspec);
if (wiring && !riverpod) fail("--wiring needs flutter_riverpod. Write the wiring yourself: see references/wiring.md.");

/** Keep each run of package imports sorted, as `directives_ordering` wants. */
const sortImportRuns = (text) =>
	text.replace(/(?:^import 'package:[^;]+;\n)+/gm, (block) => `${block.trimEnd().split("\n").sort().join("\n")}\n`);

/** The stack's templates hold one kind of tag, `<%- sortImports("…", `…`) %>`. It is read as text, never evaluated. */
function renderTemplate(text, source) {
	const out = text.replace(/<%-\s*sortImports\(([\s\S]*?)\)\s*%>/g, (_, args) =>
		[...args.matchAll(/(["'`])((?:(?!\1).)*)\1/g)]
			.map((match) => match[2].replaceAll("${packageName}", name))
			.sort()
			.join("\n")
	);
	if (out.includes("<%") || out.includes("${packageName}")) fail(`${source} at ${ref} has a template tag this script does not know.`);
	return out;
}

const renderExample = (text) => sortImportRuns(text.replaceAll("package:todo_mobile/", `package:${name}/`));

/** The links point at pages of the stack's repo that the app does not have. */
const renderRules = (text) =>
	`<!-- From gentlemans-stack ${ref}. Names such as iam-service and todo.update are the stack's example. -->\n\n${text.replace(
		/\[([^\]]+)\]\((?!https?:)[^)]*\)/g,
		"$1"
	)}`;

const template = (target) => ({ render: renderTemplate, source: `${TEMPLATES}/${target}.template`, target });

const engine = ["sync_state", "record_type", "local_store", "retry_policy", "sync_repository", "sync_controller"];
if (riverpod) engine.push("start_sync", "sync_providers");
const tests = ["fake_services", "test_records", "local_store_test", "retry_policy_test", "sync_repository_test", "sync_controller_test"];

const files = [
	...engine.map((file) => template(`lib/core/sync/${file}.dart`)),
	...(riverpod ? [{ ...template("lib/core/logging/app_logger.dart"), keep: true }] : []),
	...(wiring
		? [{ render: renderExample, source: "apps/todo-mobile/lib/core/auth/sync_session.dart", target: "lib/core/auth/sync_session.dart" }]
		: []),
	...tests.map((file) => template(`test/sync/${file}.dart`)),
	{ render: renderRules, source: "docs/sync-engine-rules.md", target: "docs/sync-engine-rules.md" },
];

async function download(source) {
	const url = `${base}/${ref}/${source}`;
	let response;
	try {
		response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
		if (response.ok) return await response.text();
	} catch (error) {
		throw new Error(`Cannot reach ${url} (${error.cause?.code ?? error.message}). Are you offline? Nothing was written.`);
	}
	throw new Error(`${source} is not at ${ref} (HTTP ${response.status} from ${url}). Nothing was written.`);
}

const temp = mkdtempSync(join(tmpdir(), "sync-engine-"));
try {
	// Everything is downloaded and rendered before the app is touched, so a failure leaves it as it was.
	for (const [index, file] of files.entries()) writeFileSync(join(temp, String(index)), await download(file.source));
	const rendered = files.map((file, index) => file.render(readFileSync(join(temp, String(index)), "utf8"), file.source));

	if (!riverpod) console.log("skipped  start_sync.dart and sync_providers.dart (no flutter_riverpod)");
	for (const [index, { keep, target }] of files.entries()) {
		const exists = existsSync(target);
		if (exists && (keep || !force)) {
			console.log(`kept     ${target}`);
			continue;
		}
		if (!dryRun) {
			mkdirSync(dirname(target), { recursive: true });
			writeFileSync(target, rendered[index]);
		}
		console.log(`${dryRun ? "would write" : exists ? "replaced" : "wrote"}    ${target}`);
	}
	console.log(`source   gentlemans-stack ${ref}`);
} catch (error) {
	process.exitCode = 1;
	console.error(error.message);
} finally {
	rmSync(temp, { force: true, recursive: true });
}
