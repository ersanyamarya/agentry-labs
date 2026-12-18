#!/usr/bin/env node
// Prepares a release in the git repo that contains the current directory. It never bumps a version,
// commits, tags or pushes.
//   prep [--json] [--from <tag>] [--limit N]
//        read-only: last tag, whether the version files are ahead of it, the commits since the tag
//        (overall and per publishable package, with the files each touched) and each changelog
//   write --entries <file.json> [--date YYYY-MM-DD] [--write]
//        puts confirmed changelog entries into their files; a dry run unless --write.
//        entries file: {"entries":[{"path":"cli/CHANGELOG.md","version":"1.3.0","body":"### Added\n- ..."}]}
// Standard library only. Output is JSON.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

const USAGE = `Usage:
  node prep.mjs prep [--json] [--from <tag>] [--limit N]
  node prep.mjs write --entries <file.json> [--date YYYY-MM-DD] [--write]`;

let parsed;
try {
  parsed = parseArgs({
    allowPositionals: true,
    options: {
      json: { type: 'boolean' },
      from: { type: 'string' },
      limit: { type: 'string', default: '60' },
      entries: { type: 'string' },
      write: { type: 'boolean' },
      date: { type: 'string' },
    },
  });
} catch (error) {
  console.error(`${error.message}\n${USAGE}`);
  process.exit(2);
}
const { values: opts, positionals } = parsed;
const command = positionals[0];
const LIMIT = Math.max(1, Number(opts.limit) || 60);

// ---------- small helpers ----------

const git = (args, cwd, { allowFail = false } = {}) => {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 }).replace(/\n$/, '');
  } catch (error) {
    if (allowFail) return null;
    throw new Error(`git ${args.join(' ')} failed: ${(error.stderr || error.message).toString().trim()}`);
  }
};
const clip = (s, n = 160) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const posix = (p) => p.split(path.sep).join('/');
const exists = (p) => fs.existsSync(p);
const read = (p) => fs.readFileSync(p, 'utf8');

// ---------- semver ----------
const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/;
const parseVer = (v) => {
  const m = typeof v === 'string' && v.match(SEMVER);
  return m ? { major: +m[1], minor: +m[2], patch: +m[3], pre: m[4] ? m[4].split('.') : [], build: m[5] ?? null } : null;
};
const core = (v) => `${v.major}.${v.minor}.${v.patch}`;
const fmt = (v) => core(v) + (v.pre.length ? `-${v.pre.join('.')}` : '');
const cmpVer = (a, b) => {
  for (const k of ['major', 'minor', 'patch']) if (a[k] !== b[k]) return a[k] - b[k];
  if (!a.pre.length || !b.pre.length) return b.pre.length - a.pre.length;
  for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i++) {
    const x = a.pre[i];
    const y = b.pre[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const nx = /^\d+$/.test(x);
    const ny = /^\d+$/.test(y);
    if (nx && ny && +x !== +y) return +x - +y;
    if (nx !== ny) return nx ? -1 : 1;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
};

// ---------- conventional commits ----------
const LEVEL = { feat: 'minor', fix: 'patch', perf: 'patch', refactor: 'patch', revert: 'patch' };
const NO_RELEASE = new Set(['docs', 'chore', 'test', 'tests', 'ci', 'style', 'build']);

const GITMOJI = /^(?:(?:\p{Extended_Pictographic}|\p{Emoji_Presentation}|\uFE0F|\u200D)+|:[a-z0-9_+-]+:)\s*/u;
const parseCommit = (sha, subject, body) => {
  const m = subject.replace(GITMOJI, '').match(/^([a-zA-Z]+)(?:\(([^)]*)\))?(!)?:\s+(.+)$/);
  const breakingBody = /^BREAKING[ -]CHANGE:/m.test(body);
  const revert = /^Revert "/.test(subject);
  const type = m ? m[1].toLowerCase() : revert ? 'revert' : null;
  const known = type && (LEVEL[type] || NO_RELEASE.has(type));
  return {
    sha: sha.slice(0, 7),
    type: known ? type : null,
    scope: m?.[2] ?? null,
    breaking: Boolean(m?.[3]) || breakingBody,
    subject: clip(subject, 120),
    body: body.trim() ? clip(body.trim().replace(/\s+/g, ' '), 200) : undefined,
    classified: Boolean(known) || (Boolean(m?.[3]) || breakingBody),
  };
};

// ---------- repo facts ----------
const findRoot = () => {
  const root = git(['rev-parse', '--show-toplevel'], process.cwd(), { allowFail: true });
  if (!root) {
    console.error('Not inside a git repository.');
    process.exit(1);
  }
  return root;
};

const loadConfig = (root) => {
  const file = path.join(root, '.release.json');
  if (!exists(file)) return { found: false, values: {} };
  try {
    return { found: true, path: '.release.json', values: JSON.parse(read(file)) };
  } catch (error) {
    return { found: true, path: '.release.json', values: {}, error: `invalid JSON: ${error.message}` };
  }
};

const tagsWithPrefix = (root, prefix, merged) => {
  const args = ['tag', '--list', `${prefix}*`];
  if (merged) args.push('--merged', 'HEAD');
  const out = git(args, root, { allowFail: true }) || '';
  return out
    .split('\n')
    .filter(Boolean)
    .map((name) => ({ name, ver: parseVer(name.slice(prefix.length)) }))
    .filter((t) => t.ver)
    .sort((a, b) => cmpVer(b.ver, a.ver));
};

const detectPrefix = (root, config) => {
  if (typeof config.tagPrefix === 'string') return { prefix: config.tagPrefix, source: 'config' };
  if (tagsWithPrefix(root, 'v', false).length) return { prefix: 'v', source: 'tags' };
  if (tagsWithPrefix(root, '', false).length) return { prefix: '', source: 'tags' };
  return { prefix: 'v', source: 'default' };
};

// ---------- manifests ----------
const MANIFEST = /(^|\/)(package\.json|pubspec\.yaml|Cargo\.toml|pyproject\.toml|project\.json)$/;
const FIXTURE = /(^|\/)(test|tests|__tests__|fixtures?|__fixtures__|examples?|e2e|testdata|vendor|third_party)\//;

// TOML: locate `key = "value"` inside one [section], by line.
const tomlSections = (text) => {
  const out = {};
  let section = '';
  text.split('\n').forEach((line, idx) => {
    const h = line.match(/^\s*\[([^\][]+)\]\s*(#.*)?$/);
    const arr = line.match(/^\s*\[\[([^\]]+)\]\]/);
    if (h) section = h[1].trim();
    else if (arr) section = `[[${arr[1].trim()}]]`;
    else (out[section] ??= []).push({ line, idx });
  });
  return out;
};
const tomlGet = (sections, section, key) => {
  for (const { line, idx } of sections[section] ?? []) {
    const m = line.match(new RegExp(`^\\s*${key.replace('.', '\\.')}\\s*=\\s*(.+?)\\s*(#.*)?$`));
    if (m) return { raw: m[1], idx, str: m[1].match(/^["']([^"']*)["']$/)?.[1] };
  }
  return null;
};

const readManifest = (root, file) => {
  const abs = path.join(root, file);
  const dir = posix(path.dirname(file));
  const base = path.basename(file);
  let text;
  try {
    text = read(abs);
  } catch {
    return null;
  }
  const rec = { file, dir, ecosystem: null, name: null, version: null, private: false, notes: [] };
  if (base === 'package.json') {
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      return { ...rec, ecosystem: 'npm', kind: 'unreadable' };
    }
    Object.assign(rec, { ecosystem: 'npm', name: json.name ?? null, version: typeof json.version === 'string' ? json.version : null, private: json.private === true });
    const ws = Array.isArray(json.workspaces) ? json.workspaces : json.workspaces?.packages;
    if (Array.isArray(ws)) rec.workspaces = ws;
    rec.scripts = Object.keys(json.scripts ?? {});
  } else if (base === 'pubspec.yaml') {
    rec.ecosystem = 'pub';
    rec.name = text.match(/^name:\s*['"]?([\w-]+)/m)?.[1] ?? null;
    rec.version = text.match(/^version:\s*['"]?([^\s'"#]+)/m)?.[1] ?? null;
    rec.app = /^publish_to:\s*['"]?none/m.test(text);
  } else if (base === 'Cargo.toml') {
    rec.ecosystem = 'cargo';
    const s = tomlSections(text);
    rec.name = tomlGet(s, 'package', 'name')?.str ?? null;
    const v = tomlGet(s, 'package', 'version');
    rec.version = v?.str ?? null;
    rec.inherits = /workspace\s*=\s*true/.test(v?.raw ?? '') || Boolean(tomlGet(s, 'package', 'version.workspace'));
    rec.private = tomlGet(s, 'package', 'publish')?.raw === 'false' || tomlGet(s, 'package', 'publish')?.raw === '[]';
    rec.workspaceVersion = tomlGet(s, 'workspace.package', 'version')?.str ?? null;
    if (s.workspace) {
      const m = text.match(/^\s*\[workspace\][\s\S]*?^\s*members\s*=\s*\[([\s\S]*?)\]/m);
      rec.workspaces = m ? [...m[1].matchAll(/["']([^"']+)["']/g)].map((x) => x[1]) : [];
    }
  } else if (base === 'pyproject.toml') {
    rec.ecosystem = 'python';
    const s = tomlSections(text);
    const proj = tomlGet(s, 'project', 'version');
    const poetry = tomlGet(s, 'tool.poetry', 'version');
    rec.name = tomlGet(s, 'project', 'name')?.str ?? tomlGet(s, 'tool.poetry', 'name')?.str ?? null;
    rec.version = proj?.str ?? poetry?.str ?? null;
    rec.tomlSection = proj ? 'project' : poetry ? 'tool.poetry' : null;
    rec.dynamic = /^\s*dynamic\s*=\s*\[[^\]]*["']version["']/m.test(text);
    rec.private = /Private\s*::\s*Do Not Upload/.test(text);
  } else if (base === 'project.json') {
    rec.ecosystem = 'nx';
    try {
      rec.name = JSON.parse(text).name ?? null;
    } catch {}
  }
  return rec;
};

const globToRegex = (pattern) => {
  const p = pattern.replace(/^\.\//, '').replace(/\/$/, '');
  let re = '';
  for (let i = 0; i < p.length; i++) {
    if (p[i] === '*' && p[i + 1] === '*') {
      re += '.*';
      i++;
      if (p[i + 1] === '/') i++;
    } else if (p[i] === '*') re += '[^/]*';
    else re += /[.+?^${}()|[\]\\]/.test(p[i]) ? `\\${p[i]}` : p[i];
  }
  return new RegExp(`^${re}$`);
};
const matchesAny = (rel, patterns) => {
  let hit = false;
  for (const pat of patterns) {
    if (pat.startsWith('!')) {
      if (globToRegex(pat.slice(1)).test(rel)) hit = false;
    } else if (globToRegex(pat).test(rel)) hit = true;
  }
  return hit;
};
const relDir = (from, to) => (from === '.' ? to : to === from ? '.' : to.startsWith(`${from}/`) ? to.slice(from.length + 1) : null);

const discover = (root, config, files) => {
  const manifests = files.filter((f) => MANIFEST.test(f) && !/(^|\/)node_modules\//.test(f)).map((f) => readManifest(root, f)).filter(Boolean);
  const unsure = [];
  // Workspace roots: npm/yarn `workspaces`, pnpm-workspace.yaml, Cargo [workspace] members.
  const wsRoots = [];
  for (const m of manifests) if (m.workspaces) wsRoots.push({ dir: m.dir, patterns: m.workspaces, tool: m.ecosystem });
  for (const f of files.filter((f) => /(^|\/)pnpm-workspace\.yaml$/.test(f))) {
    const text = read(path.join(root, f));
    const block = text.match(/^packages:\s*\n((?:[ \t]+.*\n?|\s*\n)*)/m)?.[1] ?? '';
    const patterns = [...block.matchAll(/^\s+-\s+['"]?([^'"\s#]+)/gm)].map((x) => x[1]);
    wsRoots.push({ dir: posix(path.dirname(f)), patterns, tool: 'pnpm' });
  }
  const nxRoot = files.includes('nx.json');
  const byDir = new Map();
  for (const m of manifests) (byDir.get(m.dir) ?? byDir.set(m.dir, []).get(m.dir)).push(m);

  const packages = [];
  for (const m of manifests) {
    if (m.ecosystem === 'nx') {
      if ((byDir.get(m.dir) ?? []).some((o) => o.ecosystem !== 'nx')) continue;
      packages.push({ ...m, kind: 'nx-no-version-file', selected: false, why: 'Nx project with no package.json/pubspec/Cargo/pyproject next to it' });
      continue;
    }
    const ws = wsRoots.find((w) => w.dir !== m.dir && relDir(w.dir, m.dir) && matchesAny(relDir(w.dir, m.dir), w.patterns));
    if (ws) m.workspaceOf = ws.dir;
    let kind;
    let why;
    if (FIXTURE.test(`${m.dir}/`) && !ws) [kind, why] = ['fixture', 'lives in a test/fixture/example folder'];
    else if (m.kind === 'unreadable') [kind, why] = ['unreadable', 'manifest does not parse'];
    else if (m.ecosystem === 'cargo' && m.inherits) [kind, why] = ['inherits', 'version comes from [workspace.package] in the workspace Cargo.toml'];
    else if (m.ecosystem === 'cargo' && m.workspaceVersion && !m.version) [kind, why] = ['workspace-version', '[workspace.package] version shared by members'];
    else if (m.ecosystem === 'python' && m.dynamic) [kind, why] = ['dynamic', 'version is dynamic (set by a build backend or another file)'];
    else if (!m.version) [kind, why] = ['no-version', 'no version field'];
    else if (m.private) [kind, why] = ['private', m.ecosystem === 'cargo' ? 'publish = false' : 'private: true'];
    else if (/^0\.0\.0([-+].*)?$/.test(m.version)) [kind, why] = ['placeholder', 'version 0.0.0'];
    else if (m.ecosystem === 'pub' && m.app && m.dir !== '.' && manifests.filter((o) => o.ecosystem !== 'nx').length > 1) [kind, why] = ['nested-app', 'publish_to: none app inside a larger repo; list it in .release.json packages to release it'];
    else if (m.ecosystem === 'pub' && m.app) [kind, why] = ['app', 'publish_to: none (an app; its version is the app version)'];
    else [kind, why] = ['publishable', 'has a real version and is not private'];
    packages.push({ ...m, kind, why, selected: ['publishable', 'app', 'workspace-version'].includes(kind) });
  }
  // Cargo workspace roots only matter when a member inherits.
  for (const p of packages) if (p.kind === 'workspace-version' && !packages.some((o) => o.kind === 'inherits' && o.workspaceOf === p.dir)) p.selected = false;

  if (Array.isArray(config.packages) && config.packages.length) {
    for (const p of packages) p.selected = config.packages.some((c) => posix(c).replace(/\/$/, '') === p.file || posix(c).replace(/\/$/, '') === p.dir);
    for (const c of config.packages) if (!packages.some((p) => p.file === posix(c) || p.dir === posix(c).replace(/\/$/, ''))) unsure.push(`.release.json packages entry "${c}" matches no tracked manifest`);
  }
  if (Array.isArray(config.ignore)) for (const p of packages) if (config.ignore.some((g) => globToRegex(g).test(p.file) || globToRegex(g).test(p.dir))) [p.selected, p.why] = [false, 'ignored by .release.json'];

  if (!packages.some((p) => p.selected) && !config.packages) {
    const rootM = packages.find((p) => p.dir === '.' && p.version && !/^0\.0\.0/.test(p.version) && p.kind !== 'fixture');
    if (rootM) {
      rootM.selected = true;
      unsure.push(`no publishable package; selected the root ${rootM.file} (${rootM.kind}, ${rootM.version}) as the version file`);
    }
  }
  if (!packages.some((p) => p.selected) && manifests.length) unsure.push('no version file selected: every package is private, a placeholder or nested; ask whether this repo releases at all, or which package to release (.release.json packages)');
  for (const p of packages) if (p.selected && p.ecosystem === 'pub' && p.version === '1.0.0+1') unsure.push(`${p.file} still has the flutter create default 1.0.0+1; it may never have been released`);
  if (!manifests.length) unsure.push('no known version file (package.json, pubspec.yaml, Cargo.toml, pyproject.toml): release would be tag + changelog only');
  if (nxRoot) unsure.push(...(packages.some((p) => p.kind === 'nx-no-version-file') ? [`Nx workspace: ${packages.filter((p) => p.kind === 'nx-no-version-file').length} project(s) have no version file; Nx release config (nx.json "release") is not read by this script`] : []));
  return { packages, wsRoots, unsure };
};

// ---------- commits: messages plus the files each one touched ----------
const readCommits = (root, range) => {
  const args = ['log', '--no-merges', '--name-only', '--format=%x1e%H%x1f%s%x1f%b%x1f'];
  if (range) args.push(range);
  const out = git(args, root, { allowFail: true }) || '';
  return out
    .split('\x1e')
    .filter((r) => r.trim())
    .map((r) => {
      const [sha, subject, body = '', rest = ''] = r.split('\x1f');
      const files = rest.split('\n').filter(Boolean);
      return { ...parseCommit(sha, subject, body), files };
    });
};
const touches = (commit, dir) => dir === '.' || commit.files.some((f) => f.startsWith(`${dir}/`));

// ---------- changelogs ----------
const VERSION_HEADING = /^##[ \t]+\[?v?(\d+\.\d+\.\d+[^\]\s]*)\]?(.*)$/m;
const UNRELEASED = /^##[ \t]+\[?Unreleased\]?[ \t]*$/im;
const hasVersion = (text, version) => new RegExp(`^##\\s+\\[?v?${version.replace(/\./g, '\\.')}\\]?(\\s|$)`, 'm').test(text);
const describeChangelog = (root, file, version) => {
  if (!exists(path.join(root, file))) return { path: file, exists: false };
  const text = read(path.join(root, file));
  const u = text.match(UNRELEASED);
  let unreleased = 'missing';
  if (u) {
    const after = text.slice(u.index + u[0].length);
    const next = after.search(/^##\s/m);
    unreleased = (next === -1 ? after : after.slice(0, next)).trim() ? 'has-entries' : 'empty';
  }
  const h = text.match(VERSION_HEADING);
  return {
    path: file,
    exists: true,
    lastHeading: h ? h[0].trim() : null,
    headingStyle: h ? (/\d{4}-\d{2}-\d{2}/.test(h[2]) ? 'dated' : 'undated') : 'none (default: ## X.Y.Z (YYYY-MM-DD))',
    unreleased,
    hasEntryForVersion: version ? hasVersion(text, version) : null,
  };
};
const newHeading = (text, version, date) => {
  const h = text.match(VERSION_HEADING);
  if (!h) return `## ${version} (${date})`;
  return h[0].trim().replace(h[1], version).replace(/\d{4}-\d{2}-\d{2}/, date);
};
// Returns { text, action } or { error }.
const insertEntry = (text, entry, date) => {
  const { version, body } = entry;
  if (text === null) return { text: `# Changelog\n\n## ${version} (${date})\n\n${body.trim()}\n`, action: 'created the file with this entry' };
  if (hasVersion(text, version)) return { skip: true, action: 'already has an entry for this version; left as is' };
  const heading = newHeading(text, version, date);
  const block = `${heading}\n\n${body.trim()}\n`;
  const u = text.match(UNRELEASED);
  if (u) {
    const start = u.index + u[0].length;
    const rest = text.slice(start);
    const next = rest.search(/^##\s/m);
    const old = (next === -1 ? rest : rest.slice(0, next)).trim();
    if (old && !entry.replaceUnreleased) return { error: 'the Unreleased section has entries; merge them into the entry body and set "replaceUnreleased": true' };
    const tailText = next === -1 ? '' : rest.slice(next);
    return { text: `${text.slice(0, u.index)}${u[0]}\n\n${block}${tailText ? `\n${tailText}` : ''}`, action: 'inserted below the Unreleased heading' };
  }
  const first = text.match(VERSION_HEADING)?.index ?? -1; // above the newest release, below intro sections
  if (first === -1) return { text: `${text.replace(/\s*$/, '\n\n')}${block}`, action: 'appended (no version headings yet)' };
  return { text: `${text.slice(0, first)}${block}\n${text.slice(first)}`, action: 'inserted above the newest release' };
};

// ---------- prep ----------
const prep = () => {
  const root = findRoot();
  const cfg = loadConfig(root);
  const config = cfg.values;
  const unsure = cfg.error ? [`.release.json: ${cfg.error}`] : [];
  const branch = git(['symbolic-ref', '--short', '-q', 'HEAD'], root, { allowFail: true }) || null;
  const files = (git(['ls-files'], root, { allowFail: true }) || '').split('\n').filter(Boolean);
  const { packages, unsure: discUnsure } = discover(root, config, files);
  unsure.push(...discUnsure);
  const selected = packages.filter((p) => p.selected);
  const { prefix } = detectPrefix(root, config);

  // last tag: the one given, else the newest reachable from HEAD
  let last = null;
  if (opts.from) {
    if (git(['rev-parse', '--verify', '-q', `refs/tags/${opts.from}`], root, { allowFail: true }) === null) {
      console.error(`tag ${opts.from} does not exist`);
      process.exit(1);
    }
    last = { name: opts.from, ver: parseVer(opts.from.replace(/^[^0-9]*/, '')) };
  } else if (git(['rev-parse', '--verify', '-q', 'HEAD'], root, { allowFail: true })) {
    last = tagsWithPrefix(root, prefix, true)[0] ?? null;
    const newer = tagsWithPrefix(root, prefix, false).filter((t) => (!last || cmpVer(t.ver, last.ver) > 0) && t.name !== last?.name);
    if (newer.length) unsure.push(`tag(s) newer than ${last?.name ?? 'any reachable tag'} but not reachable from HEAD: ${newer.slice(0, 3).map((t) => t.name).join(', ')} (another branch? use --from to pick one)`);
  }

  // version files against the tag
  const versionFiles = selected.map((p) => ({ file: p.file, version: p.kind === 'workspace-version' ? p.workspaceVersion : p.version })).filter((v) => v.version);
  const distinct = [...new Set(versionFiles.map((v) => parseVer(v.version)).filter(Boolean).map(fmt))];
  const target = distinct.length === 1 ? distinct[0] : null;
  let verdict;
  if (!versionFiles.length) verdict = 'no-version-file';
  else if (distinct.length > 1) verdict = 'mixed';
  else if (!last?.ver) verdict = 'no-tag';
  else {
    const c = cmpVer(parseVer(target), last.ver);
    verdict = c > 0 ? 'ahead' : c === 0 ? 'not-bumped' : 'behind';
  }

  const commits = readCommits(root, last ? `${last.name}..HEAD` : null);
  const sha = (c) => c.sha;
  const roots = [];
  const pkgDirs = [...new Set(selected.map((p) => p.dir))];
  const rootPath = typeof config.changelog === 'string' ? config.changelog : 'CHANGELOG.md';
  if (exists(path.join(root, rootPath)) || pkgDirs.includes('.') || typeof config.changelog === 'string') roots.push(rootPath);
  const changelogs = [];
  for (const file of roots) changelogs.push({ kind: 'root', package: null, ...describeChangelog(root, file, target), commits: commits.map(sha) });
  for (const dir of pkgDirs) {
    const file = dir === '.' ? 'CHANGELOG.md' : `${dir}/CHANGELOG.md`;
    if (roots.includes(file)) continue;
    const mine = commits.filter((c) => touches(c, dir));
    changelogs.push({ kind: 'package', package: dir, ...describeChangelog(root, file, target), changed: mine.length > 0, commits: mine.map(sha) });
  }
  if (!changelogs.length) unsure.push('no changelog found and no publishable package to put one in');

  const skipped = packages.filter((p) => !p.selected);
  const result = {
    root,
    branch,
    tag: last ? { name: last.name, version: last.ver ? fmt(last.ver) : null, commit: git(['rev-list', '-n', '1', last.name], root).slice(0, 7), prefix } : null,
    version: { verdict, target, files: versionFiles },
    changelogs,
    commits: {
      total: commits.length,
      shown: commits.slice(0, LIMIT).map(({ classified, body, files: fl, ...c }) => ({ ...c, ...(body ? { body } : {}), files: fl.slice(0, 8), filesTotal: fl.length })),
      unclassified: commits.filter((c) => !c.classified).map(({ sha: s }) => s),
    },
    packages: {
      selected: selected.map(({ file, ecosystem, name, version, kind }) => ({ file, ecosystem, name, version, kind })),
      skipped: skipped.slice(0, 15).map(({ file, kind, why }) => ({ file, kind, why })),
    },
    unsure,
  };
  console.log(JSON.stringify(result, null, 2));
};

// ---------- write ----------
const write = () => {
  if (!opts.entries) {
    console.error(USAGE);
    process.exit(2);
  }
  const root = findRoot();
  let input;
  try {
    input = JSON.parse(read(path.resolve(opts.entries)));
  } catch (error) {
    console.error(`cannot read ${opts.entries}: ${error.message}`);
    process.exit(1);
  }
  const date = opts.date ?? new Date().toISOString().slice(0, 10);
  const plan = [];
  for (const e of input.entries ?? []) {
    const abs = path.resolve(root, e.path ?? '');
    const row = { path: e.path, version: e.version };
    if (!e.path || !abs.startsWith(`${root}${path.sep}`) || !abs.endsWith('.md')) row.error = 'path must be a .md file inside the repo';
    else if (!parseVer(e.version) || typeof e.body !== 'string' || !e.body.trim()) row.error = 'needs a valid version and a non-empty body';
    else {
      const out = insertEntry(exists(abs) ? read(abs) : null, e, date);
      Object.assign(row, out.error ? { error: out.error } : { action: out.action, skip: out.skip }, { abs, text: out.text });
    }
    plan.push(row);
  }
  const errors = plan.filter((r) => r.error);
  const summary = plan.map(({ abs, text, ...r }) => r);
  if (errors.length || !opts.write) {
    console.log(JSON.stringify({ ok: !errors.length, mode: opts.write ? 'write-refused' : 'dry-run', entries: summary, ...(opts.write ? {} : { next: 'run again with --write after the user confirms' }) }, null, 2));
    process.exit(errors.length ? 1 : 0);
  }
  for (const r of plan) if (!r.skip) fs.mkdirSync(path.dirname(r.abs), { recursive: true }), fs.writeFileSync(r.abs, r.text);
  console.log(JSON.stringify({ ok: true, mode: 'write', entries: summary }, null, 2));
};

if (command === 'prep') prep();
else if (command === 'write') write();
else {
  console.error(USAGE);
  process.exit(2);
}
