#!/usr/bin/env node
// Lists the apps, UIs, TUIs and websites of a project, with their stack, folder, evidence and signs of where their data comes from.
// Usage: node detect-surfaces.mjs [project-root] [--limit N]
// Reads manifests only, so a data sign is a lead to check in the code, not a verdict.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";

const { values, positionals } = parseArgs({
	allowPositionals: true,
	options: { limit: { default: "20", type: "string" } },
});
const root = resolve(positionals[0] ?? ".");
const limit = Number(values.limit);
if (!(existsSync(root) && statSync(root).isDirectory()) || !(limit > 0)) {
	console.error("Usage: node detect-surfaces.mjs [project-root] [--limit N]");
	process.exit(2);
}

// Build output, installed code, and code that is a sample or a template rather than the project's own app.
const SKIP = new Set(
	"node_modules target build dist out coverage vendor Pods DerivedData templates template fixtures __fixtures__ examples example graft".split(
		" ",
	),
);
const MAX_DEPTH = 6;

const read = (path) => {
	try {
		return readFileSync(path, "utf8");
	} catch {
		return "";
	}
};
const json = (path) => {
	try {
		return JSON.parse(readFileSync(path, "utf8"));
	} catch {
		return null;
	}
};

const folders = [];
const walk = (dir, depth) => {
	let entries;
	try {
		entries = readdirSync(dir, { withFileTypes: true });
	} catch {
		return;
	}
	folders.push({ dir, files: new Set(entries.map((e) => e.name)) });
	if (depth === MAX_DEPTH) return;
	for (const e of entries)
		if (e.isDirectory() && !e.name.startsWith(".") && !SKIP.has(e.name)) walk(join(dir, e.name), depth + 1);
};
walk(root, 0);

// The names listed under every dependency table of a manifest.
const tomlDeps = (text) => {
	const names = new Set();
	let inDeps = false;
	for (const line of text.split("\n")) {
		const table = line.match(/^\s*\[+([^\]]+)\]+/)?.[1];
		if (table) {
			const parts = table.split(".");
			const at = parts.findIndex((p) => p.endsWith("dependencies"));
			inDeps = at !== -1 && at === parts.length - 1 && parts[0] !== "workspace" && parts[at] !== "dev-dependencies";
			if (at !== -1 && at === parts.length - 2 && parts[at] !== "dev-dependencies") names.add(parts[at + 1]);
		} else if (inDeps) {
			const name = line.match(/^\s*([A-Za-z0-9_-]+)[\s.]*(=|\.workspace)/)?.[1];
			if (name) names.add(name);
		}
	}
	return names;
};
const yamlDeps = (text) => {
	const names = new Set();
	let inDeps = false;
	for (const line of text.split("\n")) {
		if (/^\S/.test(line)) inDeps = /^dependencies:/.test(line);
		else if (inDeps) {
			const name = line.match(/^ {2}([A-Za-z0-9_]+):/)?.[1];
			if (name) names.add(name);
		}
	}
	return names;
};

const DATA = {
	backend: /^(dio|http|chopper|retrofit|grpc|web_socket_channel|graphql_flutter|reqwest|ureq|hyper|tonic|tungstenite|axios|ky|@orpc\/client|@trpc\/client|@tanstack\/react-query|@apollo\/client|URLSession)$/,
	hardware: /^(camera|flutter_blue_plus|geolocator|sensors_plus|local_auth|record|nfc_manager|usb_serial|serialport|btleplug|cpal|rusb|hidapi|sysinfo|nix|libc|mdns-sd|pnet|multicast_dns|network_info_plus|bonsoir|nsd|expo-camera|expo-location)$/,
	localStorage: /^(hive|hive_ce|hive_flutter|shared_preferences|sqflite|drift|isar|objectbox|flutter_secure_storage|path_provider|rusqlite|sqlx|sled|redb|dirs|directories|keyring|dexie|idb|idb-keyval|better-sqlite3|conf|electron-store|@react-native-async-storage\/async-storage|expo-sqlite)$/,
	outsideServices: /^(firebase.*|cloud_firestore|supabase.*|@supabase\/.*|stripe|@stripe\/.*|sentry.*|@sentry\/.*|googleapis|google_sign_in|openai|async-openai|anthropic|@anthropic-ai\/.*|mqtt_client|rumqttc|mqtt|octocrab|aws-sdk.*|@aws-sdk\/.*)$/,
};
const dataSigns = (deps) =>
	Object.fromEntries(
		Object.entries(DATA)
			.map(([kind, re]) => [kind, [...deps].filter((d) => re.test(d)).sort().slice(0, 6)])
			.filter(([, found]) => found.length > 0),
	);

// Every package in the project by name, so an app's data signs include what its own packages depend on.
const local = new Map();
for (const { dir, files } of folders) {
	if (files.has("Cargo.toml")) {
		const text = read(join(dir, "Cargo.toml"));
		const name = text.match(/^\[package\][^[]*?^name\s*=\s*"([^"]+)"/ms)?.[1];
		if (name) local.set(`cargo:${name}`, tomlDeps(text));
	}
	if (files.has("package.json")) {
		const pkg = json(join(dir, "package.json"));
		if (pkg?.name) local.set(`npm:${pkg.name}`, new Set(Object.keys(pkg.dependencies ?? {})));
	}
	if (files.has("pubspec.yaml")) {
		const text = read(join(dir, "pubspec.yaml"));
		const name = text.match(/^name:\s*(\S+)/m)?.[1];
		if (name) local.set(`pub:${name}`, yamlDeps(text));
	}
}
const withLocal = (ecosystem, deps) => {
	const all = new Set(deps);
	// A Set grows while it is walked, so this reaches every depth once.
	for (const dep of all) for (const inner of local.get(`${ecosystem}:${dep}`) ?? []) all.add(inner);
	return all;
};

const surfaces = [];
const add = (dir, { deps = new Set(), evidence, kind, name, permissions = [], stack }) => {
	const data = dataSigns(deps);
	if (permissions.length > 0) data.permissions = permissions.slice(0, 8);
	surfaces.push({
		captureYaml: existsSync(join(dir, "capture.yaml")),
		data,
		evidence,
		folder: relative(root, dir) || ".",
		kind,
		name: name || basename(dir),
		stack,
	});
};

// Permission names from the platform files of a mobile or desktop app.
const permissionsIn = (dir) => {
	const found = new Set();
	for (const plist of ["ios/Runner/Info.plist", "macos/Runner/Info.plist", "Info.plist"])
		for (const m of read(join(dir, plist)).matchAll(/<key>NS(\w+?)UsageDescription<\/key>/g)) found.add(m[1]);
	for (const manifest of ["android/app/src/main/AndroidManifest.xml", "app/src/main/AndroidManifest.xml"])
		for (const m of read(join(dir, manifest)).matchAll(/uses-permission[^>]*android\.permission\.(\w+)/g))
			if (m[1] !== "INTERNET") found.add(m[1]);
	return [...found].sort();
};

// Folders that belong to an app already found, such as the ios/ folder of a Flutter app.
const owned = [];
const isOwned = (dir) => owned.some((o) => dir.startsWith(`${o}/`));

for (const { dir, files } of folders) {
	if (files.has("pubspec.yaml")) {
		const text = read(join(dir, "pubspec.yaml"));
		const platforms = ["ios", "android", "macos", "web", "linux", "windows"].filter((p) => files.has(p));
		if (/sdk:\s*flutter/.test(text) && existsSync(join(dir, "lib/main.dart"))) {
			owned.push(dir);
			add(dir, {
				deps: withLocal("pub", yamlDeps(text)),
				evidence: ["pubspec.yaml uses the Flutter SDK", `lib/main.dart, platforms: ${platforms.join(", ") || "none yet"}`],
				kind: platforms.some((p) => p !== "web") || platforms.length === 0 ? "app" : "web",
				name: text.match(/^name:\s*(\S+)/m)?.[1],
				permissions: permissionsIn(dir),
				stack: "flutter",
			});
		}
	}
}

for (const { dir, files } of folders) {
	if (isOwned(dir)) continue;
	if (files.has("Cargo.toml")) {
		const text = read(join(dir, "Cargo.toml"));
		const deps = tomlDeps(text);
		const binary = existsSync(join(dir, "src/main.rs")) || /^\s*\[\[bin\]\]/m.test(text) || existsSync(join(dir, "src/bin"));
		const name = text.match(/^\[package\][^[]*?^name\s*=\s*"([^"]+)"/ms)?.[1];
		const found = [
			["tauri", "app", ["tauri"]],
			["gpui", "app", ["gpui", "gpui-kit", "gpui-ce", "gpui-component"]],
			["iced", "app", ["iced"]],
			["egui", "app", ["eframe", "egui"]],
			["ratatui", "tui", ["ratatui", "cursive"]],
		].find(([, , names]) => names.some((n) => deps.has(n)));
		if (binary && found) {
			const [stack, kind, names] = found;
			add(dir, {
				deps: withLocal("cargo", deps),
				evidence: [`Cargo.toml depends on ${names.filter((n) => deps.has(n)).join(", ")}`, "has a binary target"],
				kind,
				name,
				permissions: permissionsIn(dir),
				stack,
			});
		}
	}

	if (files.has("go.mod")) {
		const text = read(join(dir, "go.mod"));
		const kit = ["bubbletea", "tview"].find((n) => new RegExp(`(charmbracelet|rivo)\\S*/${n}\\b`).test(text));
		if (kit && (existsSync(join(dir, "main.go")) || existsSync(join(dir, "cmd"))))
			add(dir, { evidence: [`go.mod requires ${kit}`, "has a main program"], kind: "tui", name: text.match(/^module\s+(\S+)/m)?.[1].split("/").pop(), stack: "go-tui" });
	}

	if (files.has("pyproject.toml")) {
		const text = read(join(dir, "pyproject.toml"));
		if (/["']textual\b|^textual\s*=/m.test(text) && /^\[(project|tool\.poetry)\.scripts\]/m.test(text))
			add(dir, { evidence: ["pyproject.toml depends on textual", "declares a script"], kind: "tui", name: text.match(/^name\s*=\s*"([^"]+)"/m)?.[1], stack: "python-tui" });
	}

	if (files.has("package.json")) {
		const pkg = json(join(dir, "package.json")) ?? {};
		const runtime = new Set(Object.keys(pkg.dependencies ?? {}));
		const all = new Set([...runtime, ...Object.keys(pkg.devDependencies ?? {})]);
		const has = (...names) => names.filter((n) => all.has(n));
		const scripts = Object.keys(pkg.scripts ?? {}).filter((s) => /^(dev|start|serve|preview)$/.test(s));
		const entry = ["index.html", "src/index.html"].filter((f) => existsSync(join(dir, f)));
		const config = [...files].filter((f) => /^(vite|next|astro|nuxt|svelte|react-router|remix)\.config\./.test(f));
		let found;
		if (pkg.engines?.vscode) found = { kind: "extension", stack: "vscode-extension", why: "engines.vscode" };
		else if (has("electron").length) found = { kind: "app", stack: "electron", why: "electron" };
		else if (has("react-native", "expo").length && (files.has("app.json") || files.has("ios") || files.has("android")))
			found = { kind: "app", stack: "react-native", why: has("react-native", "expo").join(", ") };
		else if (runtime.has("ink") || runtime.has("blessed"))
			// A package that only exports components is a library; a TUI is something you start.
			found = pkg.bin || scripts.length ? { kind: "tui", stack: "node-tui", why: runtime.has("ink") ? "ink" : "blessed" } : null;
		else {
			const extensionKit = has("wxt", "plasmo", "@crxjs/vite-plugin", "vite-plugin-web-extension");
			const web = has("next", "@tanstack/react-start", "astro", "nuxt", "gatsby", "@sveltejs/kit", "@remix-run/react", "vite", "react-scripts", "@angular/core", ...extensionKit);
			// A bundler alone also builds libraries: a page needs an HTML entry, a framework config or a way to serve it.
			const builds = config.map((f) => read(join(dir, f))).join("\n");
			const served =
				entry.length > 0 ||
				(config.length > 0 && scripts.length > 0) ||
				has("next", "gatsby", "react-scripts").length > 0 ||
				(/tanstackStart|sveltekit\(|reactRouter\(|plugin-react|react\(\)/.test(builds) && !/\blib\s*:/.test(builds));
			if (web.length && served)
				found = extensionKit.length
					? { kind: "extension", stack: "browser-extension", why: web.join(", ") }
					: { kind: "web", stack: "web", why: web.join(", ") };
		}
		if (found) {
			if (found.stack === "react-native") owned.push(dir);
			add(dir, {
				deps: withLocal("npm", runtime),
				evidence: [`package.json: ${found.why}`, ...entry, ...config, ...(scripts.length ? [`scripts: ${scripts.join(", ")}`] : [])],
				kind: found.kind,
				name: pkg.name,
				permissions: permissionsIn(dir),
				stack: found.stack,
			});
		}
	}

	const manifest = files.has("manifest.json") ? json(join(dir, "manifest.json")) : null;
	if (manifest?.manifest_version) {
		// A manifest in public/ belongs to the project above it. Its built dist/ folder is the one to load.
		const owner = basename(dir) === "public" ? resolve(dir, "..") : dir;
		const evidence = [
			`manifest.json, manifest_version ${manifest.manifest_version}`,
			existsSync(join(owner, "dist", "manifest.json")) ? "dist/manifest.json: built, the folder to load" : "dist/ not built yet: build it before capture",
		];
		const permissions = (manifest.permissions ?? []).filter((p) => typeof p === "string");
		const project = surfaces.find((s) => s.folder === (relative(root, owner) || ".") && s.kind === "web");
		if (project) {
			Object.assign(project, { evidence: [...evidence, ...project.evidence], kind: "extension", stack: "browser-extension" });
			if (permissions.length > 0) project.data.permissions = permissions.slice(0, 8);
		} else add(owner, { evidence, kind: "extension", name: manifest.name, permissions, stack: "browser-extension" });
	} else if (files.has("index.html") && !files.has("package.json") && !surfaces.some((s) => join(root, s.folder) === resolve(dir, ".."))) {
		if (["", "site", "website", "docs", "public", "web", "landing"].includes(dir === root ? "" : basename(dir)))
			add(dir, { evidence: ["index.html without a package.json"], kind: "web", stack: "static-site" });
	}

	// An XcodeGen project may not have its .xcodeproj in the repository.
	const xcode = [...files].filter((f) => f.endsWith(".xcodeproj"));
	const xcodegen = !xcode.length && files.has("project.yml") ? read(join(dir, "project.yml")) : "";
	const swiftPackage = files.has("Package.swift") && /executableTarget/.test(read(join(dir, "Package.swift")));
	const generated = /^targets:/m.test(xcodegen) && /type:\s*application\b/.test(xcodegen);
	if (xcode.length || swiftPackage || generated) {
		const project = xcode.map((f) => read(join(dir, f, "project.pbxproj"))).join("\n") + read(join(dir, "Package.swift")) + xcodegen;
		const ios = /SDKROOT = iphoneos|IPHONEOS_DEPLOYMENT_TARGET|\.iOS\(|platform:\s*iOS\b/.test(project);
		const mac = /SDKROOT = macosx|MACOSX_DEPLOYMENT_TARGET|\.macOS\(|platform:\s*macOS\b/.test(project);
		if (ios || mac)
			add(dir, {
				evidence: [xcode[0] ?? (generated ? "project.yml (XcodeGen) with an application target" : "Package.swift with an executable target")],
				kind: "app",
				name: xcode[0]?.replace(".xcodeproj", "") ?? (generated ? xcodegen.match(/^name:\s*(\S+)/m)?.[1] : undefined),
				permissions: permissionsIn(dir),
				stack: ios ? "swift-ios" : "swift-macos",
			});
	}

	const gradle = ["build.gradle", "build.gradle.kts"].find((f) => files.has(f));
	if (gradle && /com\.android\.application|android\.application\)/.test(read(join(dir, gradle))) && !/^\s*.*apply false/m.test(read(join(dir, gradle))))
		add(dir, { evidence: [`${gradle} applies the Android application plugin`, ...(/leanback/.test(read(join(dir, "src/main/AndroidManifest.xml"))) ? ["leanback in the manifest: a TV app"] : [])], kind: "app", permissions: permissionsIn(join(dir, "..")), stack: "android" });
}

// What capture can do with each stack today.
const DRIVERS = { flutter: "flutter", gpui: "harness", web: "playwright", "browser-extension": "playwright", ratatui: "vhs", "node-tui": "vhs", "go-tui": "vhs", "python-tui": "vhs", "react-native": "maestro", "swift-ios": "maestro", android: "maestro", "swift-macos": "harness", "vscode-extension": "vscode" };
const all = surfaces
	.map((s) => ({ ...s, driver: DRIVERS[s.stack] ?? null }))
	.sort((a, b) => Number(Boolean(b.driver)) - Number(Boolean(a.driver)) || a.folder.localeCompare(b.folder));

console.log(JSON.stringify({ root, total: all.length, surfaces: all.slice(0, limit), truncated: all.length > limit }, null, 1));
