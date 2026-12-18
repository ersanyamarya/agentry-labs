// The OpenCode target of scripts/apply-global.mjs. <oc> is $XDG_CONFIG_HOME/opencode, else <home>/.config/opencode.
// Apply: adds every server in global/mcp.json to the user OpenCode config (opencode.json, else opencode.jsonc, else a
// new opencode.json) translated the way cli/packages/core/src/opencode-mcp.ts translateOpenCodeMcp does, and adds a
// literal `instructions` entry per repo rule installed in <config>/rules (plus ~/.claude/CLAUDE.md when <oc>/AGENTS.md
// exists, since OpenCode then stops falling back to it). Edits are JSONC text edits (scripts/lib/jsonc-edit.mjs), so
// comments, trailing commas, unknown keys and the V1/V2 MCP shape stay. A value that would be a literal secret, or a
// ${...} in command or url (OpenCode expands neither), refuses the whole run: only {env:VAR} references are written.
// A server entry still equal to a value the install manifest recorded (setup's, unedited) moves to the repo version.
// Instructions entries are paths and only ever added.
// Plugins: every file under global/opencode/plugins/<name>/ is copied to <oc>/plugins/<name>/ (OpenCode V2 discovers one folder per plugin). A new file, or one an earlier setup wrote and nobody
// edited since (its sha256 is in the manifest), is written (the old one kept as .bak); any other file there is left with a warning.
// Remove (removeOpenCode): takes out only what the manifest's opencode part recorded and is still unchanged, then the
// containers (and the file) that install created, once empty.
// The spec is cli/docs/opencode-support.md ("MCP: the real translation", "Security rules").

import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { loadManifestPart, readJson, recordedPart, recordedValues, sha256, stable, writeBackupSet } from "./global-common.mjs";
import { addToArray, deleteObjectPath, parseJsonc, removeFromArray, setObjectPath } from "./jsonc-edit.mjs";

export const opencodeDirFor = (home, homeGiven) => (!homeGiven && process.env.XDG_CONFIG_HOME ? join(resolve(process.env.XDG_CONFIG_HOME), "opencode") : join(home, ".config", "opencode"));

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const toText = (value) => `${JSON.stringify(value, null, 2)}\n`;

// --- Translation (mirrors core opencode-mcp.ts; refuses where core would generate a variable) ----------------------

const PLAIN_REF = /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g;
const ONLY_REFS = /^(\$\{[A-Za-z_][A-Za-z0-9_]*\})+$/;
const AUTH_SCHEME = /^(Bearer|Basic|Token|Bot)\s+/i;
const SECRET_NAME = /(token|secret|passw(or)?d|api[-_]?key|apikey|auth|authorization|bearer|credentials?|cookie|key)$/i;
const SECRET_PREFIX = /^(sk-|sk_|pk_|rk_|ghp_|gho_|ghs_|github_pat_|glpat-|xox[abprs]-|AIza|ctx7sk|eyJ)/;

// Same test as core mask.ts looksSecret: a known key prefix, or a long run of letters and digits.
const looksSecret = (text) => SECRET_PREFIX.test(text) || (text.length >= 20 && /^[A-Za-z0-9_\-+=]+$/.test(text) && /\d/.test(text) && /[A-Za-z]/.test(text));
const oddRef = (text) => text.replace(PLAIN_REF, "").includes("${");
const toEnvRefs = (text) => text.replace(PLAIN_REF, (_m, name) => `{env:${name}}`);

// A URL holds a literal secret in its userinfo, a literal query value or a token-shaped path segment.
function secretInUrl(url) {
	const queryAt = url.search(/[?#]/);
	const base = queryAt < 0 ? url : url.slice(0, queryAt);
	const query = queryAt < 0 ? "" : url.slice(queryAt);
	if (/^[a-z][a-z0-9+.-]*:\/\/[^/@]*@/i.test(base)) return true;
	if ([...base.matchAll(/\/([^/]+)/g)].some((m) => looksSecret(m[1]))) return true;
	return [...query.matchAll(/[?&#]([^&#=]*)(=?)([^&#]*)/g)].some(([, key, eq, value]) => (eq ? value !== "" : looksSecret(key)));
}

// An argument (or the command) that is, or carries, a literal secret: token-shaped, NAME=X or Header: X with a secret
// name, a URL with a secret, or the value after a secret-named flag.
function secretArg(arg, afterSecretFlag) {
	if (afterSecretFlag) return arg !== "";
	const flag = /^(--?[A-Za-z][\w-]*)(=(.*))?$/s.exec(arg);
	if (flag) return flag[2] ? (SECRET_NAME.test(flag[1]) ? flag[3] !== "" : secretArg(flag[3], false)) : false;
	const pair = /^([A-Za-z_][\w.-]*)=(.*)$/s.exec(arg);
	if (pair) return SECRET_NAME.test(pair[1]) ? pair[2] !== "" : secretArg(pair[2], false);
	const header = /^([A-Za-z][\w-]*):\s*(.*)$/s.exec(arg);
	if (header && SECRET_NAME.test(header[1])) return header[2] !== "";
	if (/^[a-z][a-z0-9+.-]*:\/\//i.test(arg)) return secretInUrl(arg);
	return looksSecret(arg);
}
const isSecretFlag = (arg) => {
	const flag = /^(--?[A-Za-z][\w-]*)$/.exec(arg);
	return Boolean(flag && SECRET_NAME.test(flag[1]));
};

// { entry, vars } or { error } (names fields, never values). Header and env values must be "" or ${VAR} references
// (a header may keep its Bearer/Basic scheme); a literal one is refused, where core would invent a variable for it.
export function translateServer(name, raw) {
	const refuse = (why) => ({ error: `MCP server ${name}: ${why}` });
	if (!isObject(raw)) return refuse("is not an object");
	const claudeType = raw.type ?? "stdio";
	const vars = [];
	const refs = (text) => {
		for (const m of text.matchAll(PLAIN_REF)) vars.push(m[1]);
		return toEnvRefs(text);
	};
	const refMap = (field, map, keepScheme) => {
		if (!isObject(map)) return { error: `${field} is not an object` };
		const out = {};
		for (const [key, value] of Object.entries(map)) {
			if (typeof value !== "string") return { error: `${field} ${key} is not a string` };
			if (oddRef(value)) return { error: `${field} ${key} uses a \${VAR} form other than \${NAME}` };
			const scheme = keepScheme ? (AUTH_SCHEME.exec(value)?.[0] ?? "") : "";
			const rest = value.slice(scheme.length);
			if (!((rest === "" && scheme === "") || ONLY_REFS.test(rest))) return { error: `${field} ${key} holds a literal value; write a \${VAR} reference instead` };
			out[key] = `${scheme}${refs(rest)}`;
		}
		return { out };
	};

	if (claudeType === "stdio") {
		const { command, args, env } = raw;
		if (typeof command !== "string" || command === "") return refuse("has no command");
		if (command.includes("${")) return refuse("command holds a ${...} reference OpenCode does not expand");
		if (secretArg(command, false)) return refuse("command holds a literal secret");
		const parts = [command];
		if (args !== undefined) {
			if (!(Array.isArray(args) && args.every((a) => typeof a === "string"))) return refuse("args is not a list of strings");
			for (const [i, arg] of args.entries()) {
				if (oddRef(arg)) return refuse(`argument ${i + 1} uses a \${VAR} form other than \${NAME}`);
				if (secretArg(arg.replace(PLAIN_REF, ""), i > 0 && isSecretFlag(args[i - 1]))) return refuse(`argument ${i + 1} holds a literal secret`);
				parts.push(refs(arg));
			}
		}
		const entry = { type: "local", command: parts };
		if (env !== undefined) {
			const mapped = refMap("env", env, false);
			if (mapped.error) return refuse(mapped.error);
			entry.environment = mapped.out;
		}
		return { entry, vars: [...new Set(vars)] };
	}
	if (claudeType === "http" || claudeType === "streamable-http" || claudeType === "sse") {
		const { url, headers } = raw;
		if (typeof url !== "string" || url === "") return refuse("has no url");
		if (url.includes("${")) return refuse("url holds a ${...} reference OpenCode does not expand");
		if (secretInUrl(url)) return refuse("url holds a literal secret");
		let out;
		if (headers !== undefined) {
			const mapped = refMap("header", headers, true);
			if (mapped.error) return refuse(mapped.error);
			out = mapped.out;
		}
		// A header carries the credential, so OpenCode must not start an OAuth flow (core sets oauth on every remote).
		return { entry: { type: "remote", url, oauth: false, ...(out && { headers: out }) }, vars: [...new Set(vars)] };
	}
	return refuse(`has type ${typeof claudeType === "string" ? claudeType : "?"}, which OpenCode cannot run`);
}

// --- Config shape (mirrors core detectShape, entryPath, createdContainers, findEntry) ------------------------------

const looksLikeMcpServer = (v) => isObject(v) && (typeof v.type === "string" || typeof v.url === "string" || typeof v.command === "string" || Array.isArray(v.command));
export const detectShape = (json) => {
	if (!(isObject(json) && isObject(json.mcp))) return "v2";
	if (isObject(json.mcp.servers)) return "v2";
	return Object.values(json.mcp).some(looksLikeMcpServer) ? "v1" : "v2";
};
export const entryPath = (shape, name) => (shape === "v2" ? ["mcp", "servers", name] : ["mcp", name]);
const valueAt = (value, path) => {
	let current = value;
	for (const key of path) {
		if (!isObject(current)) return undefined;
		current = current[key];
	}
	return current;
};
export const createdContainers = (json, path) => {
	const made = [];
	let missing = false;
	for (let length = 1; length < path.length; length += 1) {
		const prefix = path.slice(0, length);
		if (missing || !isObject(valueAt(json, prefix))) {
			missing = true;
			made.push(prefix);
		}
	}
	return made;
};
export const findEntry = (json, name) => {
	const shape = detectShape(json);
	const here = valueAt(json, entryPath(shape, name));
	if (here !== undefined) return { entry: here, shape };
	const other = shape === "v2" ? "v1" : "v2";
	const there = valueAt(json, entryPath(other, name));
	return there === undefined ? undefined : { entry: there, shape: other };
};

// The global config OpenCode reads: opencode.json, else opencode.jsonc, else a new opencode.json (core opencodeConfigFile).
export const opencodeConfigFile = (opencodeDir) => {
	const candidates = [join(opencodeDir, "opencode.json"), join(opencodeDir, "opencode.jsonc")];
	return candidates.find((p) => existsSync(p) || isLink(p)) ?? candidates[0];
};
const isLink = (p) => {
	try {
		return lstatSync(p).isSymbolicLink();
	} catch {
		return false;
	}
};

// { text, json } for a regular JSONC file with an object root (missing or blank: "" and {}), else { error }.
export function readConfig(file) {
	let st;
	try {
		st = lstatSync(file);
	} catch {
		return { text: "", json: {}, exists: false };
	}
	if (!st.isFile()) return { error: `${file} is a link or not a regular file; agentry setup does not write through it. Nothing was written.` };
	const text = readFileSync(file, "utf8");
	if (text.trim() === "") return { text, json: {}, exists: true };
	let json;
	try {
		json = parseJsonc(text);
	} catch {
		return { error: `${file} is not valid JSON or JSONC; fix it first. Nothing was written.` };
	}
	if (!isObject(json)) return { error: `${file} does not hold a JSON object. Nothing was written.` };
	return { text, json, exists: true };
}

// --- Instructions (mirrors core ruleEntry, expandInstruction, instructionLoads) ------------------------------------

export const tildeOf = (home) => (path) => (home && path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path);
const GLOB_CHARS = /[*?[{]/;
function globRegex(glob) {
	let source = "";
	let braces = 0;
	for (let i = 0; i < glob.length; i += 1) {
		const c = glob.charAt(i);
		if (c === "*" && glob[i + 1] === "*") {
			source += ".*";
			i += 1;
			if (glob[i + 1] === "/") i += 1;
		} else if (c === "*") source += "[^/]*";
		else if (c === "?") source += "[^/]";
		else if (c === "{") {
			braces += 1;
			source += "(?:";
		} else if (c === "}" && braces > 0) {
			braces -= 1;
			source += ")";
		} else if (c === "," && braces > 0) source += "|";
		else source += c.replace(/[.+^$()|[\]\\{}]/g, "\\$&");
	}
	return new RegExp(`^${source}$`);
}
const expandInstruction = (home, entry) => (home && entry.startsWith("~/") ? resolve(home, entry.slice(2)) : entry);
export const instructionLoads = (home, entry, file) => {
	const expanded = expandInstruction(home, entry);
	return GLOB_CHARS.test(expanded) ? globRegex(expanded).test(file) : resolve(expanded) === file;
};

// Same-folder temp file, then rename, so OpenCode never reads half a file. An existing file keeps its mode.
// Every file under dir as a path relative to dir, sorted, folders walked.
function filesUnder(dir, base = "") {
	return readdirSync(join(dir, base), { withFileTypes: true })
		.sort((a, b) => a.name.localeCompare(b.name))
		.flatMap((e) => (e.isDirectory() ? filesUnder(dir, join(base, e.name)) : e.isFile() ? [join(base, e.name)] : []));
}

function writeAtomic(path, text) {
	const tmp = `${path}.agentry-${process.pid}.tmp`;
	writeFileSync(tmp, text, existsSync(path) ? { mode: statSync(path).mode & 0o777 } : {});
	renameSync(tmp, path);
}

const EMPTY_REPORT = { opencodeDir: null, configFile: null, fileCreated: false, shape: null, mcp: [], instructions: [], created: [], files: [] };

export function applyOpenCode({ write, home, opencodeDir, configDir, root, reportPath }) {
	const saveReport = (value) => {
		if (!reportPath) return;
		mkdirSync(dirname(reportPath), { recursive: true });
		writeFileSync(reportPath, toText(value));
	};
	if (!existsSync(opencodeDir)) {
		console.log("OpenCode not found");
		saveReport(EMPTY_REPORT);
		return 0;
	}
	const fail = (message) => {
		console.error(`apply-global: ${message}`);
		return 1;
	};

	const configFile = opencodeConfigFile(opencodeDir);
	const label = basename(configFile);
	const read = readConfig(configFile);
	if (read.error) return fail(read.error);

	// Translate first: one refused server refuses the run before anything is planned or written.
	let servers;
	try {
		servers = readJson(join(root, "global/mcp.json"), {}).mcpServers ?? {};
	} catch {
		return fail(`${join(root, "global/mcp.json")} is not valid JSON. Nothing was written.`);
	}
	if (!isObject(servers)) return fail("global/mcp.json: mcpServers is not an object. Nothing was written.");
	const translated = [];
	for (const [name, raw] of Object.entries(servers)) {
		const t = translateServer(name, raw);
		if (t.error) return fail(`${t.error}. Nothing was written.`);
		translated.push({ name, ...t });
	}

	const actions = [];
	const warnings = [];
	const vars = [];
	const report = { opencodeDir, configFile, fileCreated: !read.exists, shape: detectShape(read.json), mcp: [], mcpValues: [], instructions: [], created: [], files: [] };
	// What an earlier setup recorded: an entry still equal to a recorded value is setup's and moves to the repo version.
	const earlier = recordedPart(configDir, "opencode");
	const earlierMcp = recordedValues(earlier.mcpValues, "name");
	const recordedNames = new Set(Array.isArray(earlier.mcp) ? earlier.mcp : []);
	const backfill = [];
	let text = read.text;
	let json = read.json;
	try {
		for (const { name, entry, vars: used } of translated) {
			const found = findEntry(json, name);
			if (found !== undefined) {
				const values = earlierMcp.get(name);
				if (stable(found.entry) === stable(entry)) {
					// Added by a setup that recorded only the name (0.x) and still the repo entry: record its value now.
					if (recordedNames.has(name) && !values) {
						report.mcpValues.push({ name, value: entry });
						backfill.push(`record: MCP server ${name} as setup's (written by an earlier setup)`);
					}
				} else if (values?.includes(stable(found.entry))) {
					text = setObjectPath(text, entryPath(found.shape, name), entry);
					json = parseJsonc(text);
					report.mcp.push(name);
					report.mcpValues.push({ name, value: entry });
					vars.push(...used);
					actions.push(`${label}: update MCP server ${name} to the repo version (setup's earlier value, backup kept)`);
				} else warnings.push(`${label}: MCP server ${name} ${values ? "changed since install; kept" : "differs from global/mcp.json; left as is"}`);
				continue;
			}
			const path = entryPath(report.shape, name);
			report.created.push(...createdContainers(json, path));
			text = setObjectPath(text, path, entry);
			json = parseJsonc(text);
			report.mcp.push(name);
			report.mcpValues.push({ name, value: entry });
			vars.push(...used);
			actions.push(`${label}: add MCP server ${name} (${entry.type}${used.length > 0 ? `, ${used.map((v) => `{env:${v}}`).join(", ")}` : ""})`);
		}

		if ("instructions" in json && !Array.isArray(json.instructions)) return fail(`${configFile}: instructions is not a list. Nothing was written.`);
		const listed = (json.instructions ?? []).filter((item) => typeof item === "string");
		const tilde = tildeOf(home);
		const wanted = [];
		const want = (file) => {
			if (listed.some((item) => instructionLoads(home, item, file))) return;
			wanted.push(tilde(file));
		};
		const rulesDir = join(root, "rules");
		const ruleNames = existsSync(rulesDir) ? readdirSync(rulesDir).filter((n) => n.endsWith(".md") && n !== "README.md" && statSync(join(rulesDir, n)).isFile()).sort() : [];
		for (const ruleName of ruleNames) {
			const file = join(configDir, "rules", ruleName);
			if (!existsSync(file)) warnings.push(`install the config part first: ${ruleName.slice(0, -3)}`);
			else want(file);
		}
		// OpenCode reads ~/.claude/CLAUDE.md only while <oc>/AGENTS.md is absent; listing it otherwise loads it twice.
		const claudeMd = join(configDir, "CLAUDE.md");
		if (existsSync(join(opencodeDir, "AGENTS.md")) && existsSync(claudeMd)) want(claudeMd);
		if (wanted.length > 0) {
			const hadKey = "instructions" in json;
			const edit = addToArray(text, "instructions", wanted);
			if (edit.added.length > 0) {
				if (!hadKey) report.created.push(["instructions"]);
				text = edit.text;
				report.instructions.push(...edit.added);
				for (const entry of edit.added) actions.push(`${label}: add instructions entry ${entry}`);
			}
		}
	} catch (error) {
		return fail(`cannot edit ${configFile}: ${error.message}. Nothing was written.`);
	}

	const earlierShas = new Map();
	for (const f of Array.isArray(earlier.files) ? earlier.files : []) {
		if (f && typeof f.path === "string" && typeof f.sha256 === "string") earlierShas.set(f.path, [...(earlierShas.get(f.path) ?? []), f.sha256]);
	}
	const pluginsDir = join(root, "global", "opencode", "plugins");
	const newFiles = [];
	const recordFiles = []; // plugin copies equal to the repo whose manifest sha is stale
	for (const name of existsSync(pluginsDir) ? filesUnder(pluginsDir) : []) {
		const source = join(pluginsDir, name);
		const target = join(opencodeDir, "plugins", name);
		const content = readFileSync(source);
		if (existsSync(target)) {
			const current = statSync(target).isFile() ? readFileSync(target) : null;
			if (current?.equals(content)) {
				// Same as the repo, but the manifest records another sha (edited by hand, then the repo caught up): record this one,
				// so uninstall still finds the copy as setup's.
				const known = earlierShas.get(target);
				if (known && !known.includes(sha256(content))) {
					backfill.push(`record: plugins/${name} (matches the repo version; the recorded copy differs)`);
					recordFiles.push({ path: target, sha256: sha256(content) });
				}
				continue;
			}
			if (current && (earlierShas.get(target) ?? []).includes(sha256(current))) {
				newFiles.push({ target, content, replace: true });
				actions.push(`plugins/${name}: update to the repo version (backup kept)`);
				report.files.push({ path: target, sha256: sha256(content), replaced: true });
			} else warnings.push(`plugins/${name}: differs from the setup copy; left as is (delete it to let setup install the repo version)`);
			continue;
		}
		newFiles.push({ target, content });
		actions.push(`plugins/${name}: add`);
		report.files.push({ path: target, sha256: sha256(content) });
	}

	console.log(`Target home: ${home}`);
	console.log(`OpenCode dir: ${opencodeDir}`);
	for (const line of actions) console.log(`- ${line}`);
	for (const line of warnings) console.log(`- warning: ${line}`);
	for (const line of backfill) console.log(`- ${line}`);
	if (actions.length === 0) console.log("Nothing to add.");

	if (write && actions.length > 0) {
		// Re-check right before writing: a file that changed or turned into a link since the plan refuses the write.
		const now = readConfig(configFile);
		if (now.error) return fail(now.error);
		if (now.text !== read.text || now.exists !== read.exists) return fail(`${configFile} changed while setup was planning; re-run. Nothing was written.`);
		const configChanged = text !== read.text || !read.exists;
		const backupDir = read.exists && configChanged ? writeBackupSet(configDir, [configFile]) : undefined;
		if (configChanged) writeAtomic(configFile, text);
		const stamp = new Date().toISOString().replace(/[:.]/g, "-");
		for (const { target, content, replace } of newFiles) {
			mkdirSync(dirname(target), { recursive: true });
			if (replace) copyFileSync(target, `${target}.bak-${stamp}`);
			writeFileSync(target, content);
		}
		if (configChanged) console.log(backupDir ? `Written. Backup saved in ${backupDir}` : `Written. Created ${configFile}`);
		else console.log("Written.");
		console.log("restart the OpenCode service to apply: opencode service restart");
		for (const name of [...new Set(vars)]) console.log(`export ${name}=...`);
	} else if (!write && actions.length > 0) {
		console.log("Dry run. Re-run with --write to apply.");
	}

	// With nothing written, only the values recorded for entries an earlier setup wrote (backfill) are kept.
	if (write && actions.length > 0) report.files.push(...recordFiles);
	saveReport(write && actions.length > 0 ? report : { ...report, fileCreated: false, mcp: [], mcpValues: write ? report.mcpValues : [], instructions: [], created: [], files: write ? recordFiles : [], ...(write ? {} : { dryRun: true }) });
	return 0;
}

// The translation of every server in <root>/global/mcp.json by name ({ entry } or { error }); {} when unreadable.
export function translatedServers(root) {
	let servers;
	try {
		servers = readJson(join(root, "global/mcp.json"), {}).mcpServers ?? {};
	} catch {
		return {};
	}
	if (!isObject(servers)) return {};
	return Object.fromEntries(Object.entries(servers).map(([name, raw]) => [name, translateServer(name, raw)]));
}

// The config file a manifest part points at: the recorded one when it is still one of <oc>'s two candidates and is
// there, else the one OpenCode reads now.
export const recordedConfigFile = (opencodeDir, part) => {
	const candidates = [join(opencodeDir, "opencode.json"), join(opencodeDir, "opencode.jsonc")];
	return candidates.includes(part.configFile) && (existsSync(part.configFile) || isLink(part.configFile)) ? part.configFile : opencodeConfigFile(opencodeDir);
};

const isEmptyContainer = (v) => (Array.isArray(v) ? v.length === 0 : isObject(v) && Object.keys(v).length === 0);

// Undoes the `opencode` part of an install manifest. Removes an MCP server only while it still equals the translation
// of the same server in global/mcp.json, and each recorded instructions entry still listed; then removes the recorded
// created containers (mcp, mcp.servers, instructions) once empty, and the file itself when setup created it and it is
// now {}. Nothing that was not recorded is touched. Backup first, preview by default, atomic write.
export function removeOpenCode({ write, home, opencodeDir, configDir, root, manifestFile }) {
	const part = loadManifestPart(manifestFile, "opencode", "usage: node scripts/apply-global.mjs --remove <manifest> --part opencode [--write] [--home <dir>]");
	if (!existsSync(opencodeDir)) {
		console.log("OpenCode not found");
		return 0;
	}
	const fail = (message) => {
		console.error(`apply-global: ${message}`);
		return 1;
	};
	const configFile = recordedConfigFile(opencodeDir, part);
	const label = basename(configFile);
	const read = readConfig(configFile);
	if (read.error) return fail(read.error);

	const removed = [];
	const kept = [];
	const gone = [];
	const sources = translatedServers(root);
	const recordedMcp = recordedValues(part.mcpValues, "name");
	let text = read.text;
	let json = read.json;
	try {
		for (const name of new Set((part.mcp ?? []).filter((n) => typeof n === "string"))) {
			const found = read.exists ? findEntry(json, name) : undefined;
			const source = sources[name];
			const setups = [...(source?.entry ? [stable(source.entry)] : []), ...(recordedMcp.get(name) ?? [])];
			if (found === undefined) gone.push(`MCP server ${name}`);
			else if (!setups.includes(stable(found.entry))) kept.push(`MCP server ${name} changed since install`);
			else {
				text = deleteObjectPath(text, entryPath(found.shape, name));
				json = parseJsonc(text);
				removed.push(`${label}: remove MCP server ${name}`);
			}
		}

		const entries = [...new Set((part.instructions ?? []).filter((e) => typeof e === "string"))];
		if (entries.length > 0) {
			if (!read.exists || !("instructions" in json)) for (const entry of entries) gone.push(`instructions entry ${entry}`);
			else if (!Array.isArray(json.instructions)) kept.push(`instructions in ${label} is not a list`);
			else {
				const edit = removeFromArray(text, "instructions", entries);
				text = edit.text;
				json = parseJsonc(text);
				for (const entry of entries) {
					if (edit.removed.includes(entry)) removed.push(`${label}: remove instructions entry ${entry}`);
					else gone.push(`instructions entry ${entry}`);
				}
			}
		}

		// Containers this install created, deepest first, removed only once empty (a user entry keeps them).
		const created = (part.created ?? []).filter((p) => Array.isArray(p) && p.length > 0 && p.every((k) => typeof k === "string"));
		for (const path of [...created].sort((a, b) => b.length - a.length)) {
			if (!read.exists || !isEmptyContainer(valueAt(json, path))) continue;
			text = deleteObjectPath(text, path);
			json = parseJsonc(text);
			removed.push(`${label}: remove empty ${path.join(".")}`);
		}
	} catch (error) {
		return fail(`cannot edit ${configFile}: ${error.message}. Nothing was written.`);
	}

	// Plugin files: removed only inside <oc> and while the content still matches a recorded sha256. Never a .bak-* file.
	const filesToDelete = [];
	const recordedShas = new Map();
	for (const f of Array.isArray(part.files) ? part.files : []) {
		if (f && typeof f.path === "string" && typeof f.sha256 === "string") recordedShas.set(f.path, [...(recordedShas.get(f.path) ?? []), f.sha256]);
	}
	for (const [path, sums] of recordedShas) {
		if (/\.bak-/.test(path)) kept.push(`${path} is a backup file`);
		else if (!resolve(path).startsWith(opencodeDir + sep)) kept.push(`${path} is outside ${opencodeDir}`);
		else if (!existsSync(path)) gone.push(path);
		else if (!statSync(path).isFile()) kept.push(`${path} is not a file`);
		else if (!sums.includes(sha256(readFileSync(path)))) kept.push(`${path} was edited`);
		else {
			filesToDelete.push(path);
			removed.push(`remove ${path}`);
		}
	}
	const deleteFile = part.fileCreated === true && read.exists && removed.length > 0 && isObject(json) && Object.keys(json).length === 0;
	if (deleteFile) removed.push(`remove ${configFile} (setup created it and it is now empty)`);

	console.log(`Target home: ${home}`);
	console.log(`OpenCode dir: ${opencodeDir}`);
	for (const line of removed) console.log(`- ${line}`);
	for (const line of kept) console.log(`- kept: ${line}`);
	for (const line of gone) console.log(`- already gone: ${line}`);
	if (removed.length === 0) {
		console.log("Nothing to remove.");
		return 0;
	}
	if (!write) {
		console.log("Dry run. Re-run with --write to apply.");
		return 0;
	}

	// Re-check right before writing: a file that changed or turned into a link since the plan refuses the write.
	const now = readConfig(configFile);
	if (now.error) return fail(now.error);
	if (now.text !== read.text) return fail(`${configFile} changed while setup was planning; re-run. Nothing was written.`);
	const backupDir = writeBackupSet(configDir, [...(read.exists ? [configFile] : []), ...filesToDelete]);
	if (deleteFile) unlinkSync(configFile);
	else if (read.exists && text !== read.text) writeAtomic(configFile, text);
	for (const path of filesToDelete) unlinkSync(path);
	for (const start of new Set(filesToDelete.map((p) => dirname(resolve(p))))) {
		// Empty folders up to <oc>, never <oc> itself.
		for (let dir = start; dir !== opencodeDir && dir.startsWith(opencodeDir + sep); dir = dirname(dir)) {
			try {
				rmdirSync(dir);
			} catch {
				break;
			}
		}
	}
	console.log(`Removed. Backup saved in ${backupDir}`);
	console.log("restart the OpenCode service to apply: opencode service restart");
	return 0;
}
