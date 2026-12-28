// detect-surfaces.mjs of the app-capture-setup skill, on made-up project folders.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = join(dirname(fileURLToPath(import.meta.url)), "../../skills/app-capture-setup/scripts/detect-surfaces.mjs");

const detect = (files) => {
	const root = mkdtempSync(join(tmpdir(), "surfaces-"));
	try {
		for (const [path, content] of Object.entries(files)) {
			mkdirSync(join(root, dirname(path)), { recursive: true });
			writeFileSync(join(root, path), typeof content === "string" ? content : JSON.stringify(content));
		}
		return JSON.parse(execFileSync(process.execPath, [script, root], { encoding: "utf8" })).surfaces;
	} finally {
		rmSync(root, { force: true, recursive: true });
	}
};
const summary = (surfaces) => surfaces.map((s) => `${s.stack}:${s.folder}`);

test("a Flutter app is one surface with its platforms, permissions and data signs", () => {
	const surfaces = detect({
		"apps/a/android/app/build.gradle": 'apply plugin: "com.android.application"',
		"apps/a/ios/Runner/Info.plist": "<key>NSCameraUsageDescription</key>",
		"apps/a/ios/Runner.xcodeproj/project.pbxproj": "SDKROOT = iphoneos;",
		"apps/a/lib/main.dart": "",
		"apps/a/pubspec.yaml": "name: a\ndependencies:\n  flutter:\n    sdk: flutter\n  store: any\ndev_dependencies:\n  dio: any\n",
		"packages/store/pubspec.yaml": "name: store\ndependencies:\n  hive: any\n",
	});
	assert.deepEqual(summary(surfaces), ["flutter:apps/a"]);
	assert.equal(surfaces[0].driver, "flutter");
	assert.deepEqual(surfaces[0].data, { localStorage: ["hive"], permissions: ["Camera"] });
});

test("a GPUI app takes data signs from the workspace crates it uses", () => {
	const surfaces = detect({
		"crates/app/Cargo.toml": '[package]\nname = "app"\n\n[dependencies]\ngpui-kit = "1"\ncore = { path = "../core" }\n\n[dev-dependencies]\nrusqlite = "1"\n',
		"crates/app/src/main.rs": "fn main() {}",
		"crates/core/Cargo.toml": '[package]\nname = "core"\n\n[dependencies.ureq]\nversion = "3"\n',
		"crates/core/src/lib.rs": "",
	});
	assert.deepEqual(summary(surfaces), ["gpui:crates/app"]);
	assert.equal(surfaces[0].driver, "harness");
	assert.deepEqual(surfaces[0].data, { backend: ["ureq"] });
});

test("web apps, TUIs, extensions and static sites are found; libraries and templates are not", () => {
	const surfaces = detect({
		"apps/web/package.json": { dependencies: { "@tanstack/react-start": "1" }, devDependencies: { vite: "1" }, name: "web" },
		"apps/web/vite.config.mts": "export default { plugins: [tanstackStart()] }",
		"cli/package.json": { bin: "x.js", dependencies: { ink: "1" }, name: "cli" },
		"ext/manifest.json": { manifest_version: 3, name: "ext" },
		"libs/ui/package.json": { dependencies: { ink: "1" }, name: "ui" },
		"libs/kit/package.json": { devDependencies: { vite: "1" }, name: "kit" },
		"libs/kit/vite.config.mts": "export default { build: { lib: {} }, plugins: [react()] }",
		"site/index.html": "<html></html>",
		"tools/gen/templates/app/package.json": { dependencies: { next: "1" }, name: "tpl" },
	});
	assert.deepEqual(summary(surfaces), ["web:apps/web", "node-tui:cli", "browser-extension:ext", "static-site:site"]);
	assert.deepEqual(
		surfaces.map((s) => s.driver),
		["playwright", "vhs", "playwright", null],
	);
});

test("Rust, Go and Python terminal apps use the vhs driver; libraries do not count", () => {
	const surfaces = detect({
		"go/go.mod": "module example.com/notes\n\nrequire github.com/charmbracelet/bubbletea v1.0.0\n",
		"go/main.go": "package main",
		"golib/go.mod": "module example.com/kit\n\nrequire github.com/rivo/tview v0.1.0\n",
		"py/pyproject.toml": '[project]\nname = "notes"\ndependencies = ["textual>=1"]\n\n[project.scripts]\nnotes = "notes:main"\n',
		"pylib/pyproject.toml": '[project]\nname = "kit"\ndependencies = ["textual"]\n',
		"rs/Cargo.toml": '[package]\nname = "rs"\n\n[dependencies]\nratatui = "1"\n',
		"rs/src/main.rs": "fn main() {}",
	});
	assert.deepEqual(summary(surfaces), ["go-tui:go", "python-tui:py", "ratatui:rs"]);
	assert.deepEqual(
		surfaces.map((s) => s.driver),
		["vhs", "vhs", "vhs"],
	);
});

test("a Vite project with public/manifest.json is one extension, and its built folder is named", () => {
	const surfaces = detect({
		"apps/ext/package.json": { devDependencies: { vite: "5" }, name: "ext", scripts: { build: "vite build", dev: "vite" } },
		"apps/ext/vite.config.ts": "export default {}",
		"apps/ext/public/manifest.json": { manifest_version: 3, name: "Ext", permissions: ["storage", "activeTab"] },
		"apps/ext/dist/manifest.json": { manifest_version: 3, name: "Ext" },
		"apps/ext2/package.json": { devDependencies: { vite: "5" }, name: "ext2", scripts: { dev: "vite" } },
		"apps/ext2/vite.config.ts": "export default {}",
		"apps/ext2/public/manifest.json": { manifest_version: 3, name: "Ext2" },
		"apps/pwa/package.json": { devDependencies: { vite: "5" }, name: "pwa", scripts: { dev: "vite" } },
		"apps/pwa/vite.config.ts": "export default {}",
		"apps/pwa/public/manifest.json": { name: "PWA", start_url: "/" },
	});
	assert.deepEqual(summary(surfaces), ["browser-extension:apps/ext", "browser-extension:apps/ext2", "web:apps/pwa"]);
	assert.equal(surfaces[0].driver, "playwright");
	assert.deepEqual(surfaces[0].data, { permissions: ["storage", "activeTab"] });
	assert.ok(surfaces[0].evidence.includes("dist/manifest.json: built, the folder to load"));
	assert.ok(surfaces[1].evidence.includes("dist/ not built yet: build it before capture"));
});

test("a plain extension with public/manifest.json is named by its project folder", () => {
	const surfaces = detect({ "plain/public/manifest.json": { manifest_version: 2, name: "Plain", permissions: ["storage"] } });
	assert.deepEqual(summary(surfaces), ["browser-extension:plain"]);
	assert.deepEqual(surfaces[0].data, { permissions: ["storage"] });
});

test("a crxjs extension is found from its package, with no manifest.json on disk", () => {
	const surfaces = detect({
		"apps/crx/package.json": { devDependencies: { "@crxjs/vite-plugin": "2", vite: "5" }, name: "crx", scripts: { dev: "vite" } },
		"apps/crx/vite.config.ts": "export default {}",
	});
	assert.deepEqual(summary(surfaces), ["browser-extension:apps/crx"]);
	assert.equal(surfaces[0].driver, "playwright");
});

test("native Swift and Android apps are found", () => {
	const surfaces = detect({
		"droid/app/build.gradle.kts": 'plugins { id("com.android.application") }',
		"droid/build.gradle.kts": 'plugins { id("com.android.application") apply false }',
		"mac/Tool.xcodeproj/project.pbxproj": "SDKROOT = macosx;",
	});
	assert.deepEqual(summary(surfaces), ["android:droid/app", "swift-macos:mac"]);
	assert.equal(surfaces[0].driver, "maestro");
	assert.equal(surfaces[1].driver, "harness");
});

test("a VS Code extension uses the vscode driver", () => {
	const surfaces = detect({ "package.json": { engines: { vscode: "^1.100.0" }, name: "ext" } });
	assert.deepEqual(summary(surfaces), ["vscode-extension:."]);
	assert.equal(surfaces[0].driver, "vscode");
});

test("native iOS and React Native apps use the maestro driver, XcodeGen projects included", () => {
	const surfaces = detect({
		"gen/project.yml": "name: Packing\ntargets:\n  Packing:\n    type: application\n    platform: iOS\n",
		"lib/project.yml": "name: Kit\ntargets:\n  Kit:\n    type: framework\n    platform: iOS\n",
		"native/Tool.xcodeproj/project.pbxproj": "IPHONEOS_DEPLOYMENT_TARGET = 17.0;",
		"rn/app.json": {},
		"rn/package.json": { dependencies: { "react-native": "1" }, name: "rn" },
	});
	assert.deepEqual(summary(surfaces), ["swift-ios:gen", "swift-ios:native", "react-native:rn"]);
	assert.deepEqual(
		surfaces.map((s) => s.driver),
		["maestro", "maestro", "maestro"],
	);
});

test("a folder that does not exist is a usage error", () => {
	assert.throws(() => execFileSync(process.execPath, [script, "/nonexistent"], { stdio: "pipe" }), { status: 2 });
});
