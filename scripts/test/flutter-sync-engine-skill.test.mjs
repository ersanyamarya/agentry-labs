// The sync engine installer, against a local stand-in for the release, so no network is needed.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const script = join(dirname(fileURLToPath(import.meta.url)), "../../skills/flutter-sync-engine/scripts/install-engine.mjs");
const missing = new Set();
let server;
let base;

before(async () => {
	server = createServer((request, response) => {
		const path = request.url.split("/").slice(2).join("/");
		if (missing.has(path)) return response.writeHead(404).end();
		if (path.endsWith(".md")) return response.end("# Rules\n\nSee [the engine](sync-engine.md#outbox) and [MIT](https://x.test/l).\n");
		if (path.startsWith("apps/todo-mobile/")) {
			return response.end("import 'package:todo_mobile/z.dart';\nimport 'package:flutter/widgets.dart';\n");
		}
		response.end("<%- sortImports(`import 'package:${packageName}/z.dart';`, \"import 'package:dio/dio.dart';\") %>\n// body\n");
	});
	await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
	base = `http://127.0.0.1:${server.address().port}`;
});
const apps = [];
after(() => {
	server.close();
	for (const dir of apps) rmSync(dir, { force: true, recursive: true });
});

function app({ riverpod = true } = {}) {
	const dir = mkdtempSync(join(tmpdir(), "sync-app-"));
	apps.push(dir);
	writeFileSync(join(dir, "pubspec.yaml"), `name: demo_app\ndependencies:\n${riverpod ? "  flutter_riverpod: any\n" : "  dio: any\n"}`);
	return dir;
}

const run = (cwd, ...args) =>
	promisify(execFile)(process.execPath, [script, "--base", base, ...args], { cwd }).then(
		(done) => ({ ...done, code: 0 }),
		(error) => error
	);
const read = (dir, file) => readFileSync(join(dir, file), "utf8");

test("puts the app's name in and sorts the imports", async () => {
	const dir = app();
	assert.equal((await run(dir, "--wiring")).code, 0);
	assert.equal(read(dir, "lib/core/sync/sync_state.dart"), "import 'package:demo_app/z.dart';\nimport 'package:dio/dio.dart';\n// body\n");
	assert.equal(read(dir, "lib/core/auth/sync_session.dart"), "import 'package:demo_app/z.dart';\nimport 'package:flutter/widgets.dart';\n");
	assert.match(read(dir, "docs/sync-engine-rules.md"), /See the engine and \[MIT\]\(https:/);
	assert.ok(existsSync(join(dir, "test/sync/sync_controller_test.dart")));
});

test("keeps existing files unless --force, and never replaces the logger", async () => {
	const dir = app();
	for (const file of ["lib/core/sync/sync_state.dart", "lib/core/logging/app_logger.dart"]) {
		mkdirSync(dirname(join(dir, file)), { recursive: true });
		writeFileSync(join(dir, file), "mine\n");
	}
	assert.match((await run(dir)).stdout, /kept {5}lib\/core\/sync\/sync_state\.dart/);
	assert.equal(read(dir, "lib/core/sync/sync_state.dart"), "mine\n");
	assert.equal((await run(dir, "--force")).code, 0);
	assert.notEqual(read(dir, "lib/core/sync/sync_state.dart"), "mine\n");
	assert.equal(read(dir, "lib/core/logging/app_logger.dart"), "mine\n");
});

test("without riverpod leaves the app wiring out", async () => {
	const dir = app({ riverpod: false });
	assert.equal((await run(dir)).code, 0);
	assert.equal(existsSync(join(dir, "lib/core/sync/start_sync.dart")), false);
	assert.equal((await run(dir, "--wiring")).code, 1);
});

test("a missing path or no network writes nothing and says why", async () => {
	const dir = app();
	missing.add("docs/sync-engine-rules.md");
	const gone = await run(dir);
	missing.clear();
	assert.equal(gone.code, 1);
	assert.match(gone.stderr, /docs\/sync-engine-rules\.md is not at v/);
	const offline = await run(dir, "--base", "http://127.0.0.1:1");
	assert.equal(offline.code, 1);
	assert.match(offline.stderr, /offline/);
	assert.equal(existsSync(join(dir, "lib")), false);
});

test("--dry-run writes nothing", async () => {
	const dir = app();
	assert.match((await run(dir, "--dry-run")).stdout, /would write/);
	assert.equal(existsSync(join(dir, "lib")), false);
});
