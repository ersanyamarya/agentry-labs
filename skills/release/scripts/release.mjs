#!/usr/bin/env node
// Plans and applies a release in the git repo that contains the current directory.
//   plan  [--json] [--pre <id>] [--limit N]   read-only: last tag, commits, bump suggestion, version files,
//                                              lockfiles, changelog, hard-coded version candidates
//   apply --version X.Y.Z [--write] [--push] [--notes-file F] [--include F]... [--check CMD]... [--package P]
//         [--changelog F] [--remote R] [--date YYYY-MM-DD]
//         dry run unless --write; never pushes unless --push.
// Standard library only. Output is JSON (plan without --json prints a short text summary).
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

const USAGE = `Usage:
  node release.mjs plan [--json] [--pre <id>] [--limit N]
  node release.mjs apply --version X.Y.Z [--write] [--push] [--notes-file F] [--include F]...
                         [--check CMD]... [--package P] [--changelog F] [--remote R] [--date YYYY-MM-DD]`;

let parsed;
try {
  parsed = parseArgs({
    allowPositionals: true,
    options: {
      json: { type: 'boolean' },
      pre: { type: 'string' },
      limit: { type: 'string', default: '40' },
      version: { type: 'string' },
      write: { type: 'boolean' },
      'dry-run': { type: 'boolean' },
      push: { type: 'boolean' },
      'notes-file': { type: 'string' },
      include: { type: 'string', multiple: true, default: [] },
      check: { type: 'string', multiple: true, default: [] },
      package: { type: 'string' },
      changelog: { type: 'string' },
      remote: { type: 'string' },
      date: { type: 'string' },
    },
  });
} catch (error) {
  console.error(`${error.message}\n${USAGE}`);
  process.exit(2);
}
const { values: opts, positionals } = parsed;
const command = positionals[0];
const LIMIT = Math.max(1, Number(opts.limit) || 40);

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
const which = (tool) => spawnSync(process.platform === 'win32' ? 'where' : 'sh', process.platform === 'win32' ? [tool] : ['-c', `command -v ${tool}`], { stdio: 'ignore' }).status === 0;
const tail = (s, n = 40) => s.split('\n').slice(-n).join('\n');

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
const inc = (v, level) => {
  if (level === 'major') return `${v.major + 1}.0.0`;
  if (level === 'minor') return `${v.major}.${v.minor + 1}.0`;
  return `${v.major}.${v.minor}.${v.patch + 1}`;
};

// ---------- conventional commits and bump rules (references/bump-rules.md) ----------
const LEVEL = { feat: 'minor', fix: 'patch', perf: 'patch', refactor: 'patch', revert: 'patch' };
const NO_RELEASE = new Set(['docs', 'chore', 'test', 'tests', 'ci', 'style', 'build']);
const RANK = { none: 0, patch: 1, minor: 2, major: 3 };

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

const suggest = (current, commits, preId, firstRelease = false) => {
  const reasons = [];
  const options = [];
  const count = (pred) => commits.filter(pred);
  const breaking = count((c) => c.breaking);
  const feats = count((c) => !c.breaking && c.type === 'feat');
  const fixes = count((c) => !c.breaking && ['fix', 'perf', 'refactor', 'revert'].includes(c.type));
  const quiet = count((c) => !c.breaking && NO_RELEASE.has(c.type));
  const unclassified = count((c) => !c.classified);
  let level = 'none';
  if (fixes.length) level = 'patch';
  if (feats.length) level = 'minor';
  if (breaking.length) level = 'major';
  const list = (cs) => cs.slice(0, 3).map((c) => `"${c.subject}"`).join(', ') + (cs.length > 3 ? ` and ${cs.length - 3} more` : '');
  if (breaking.length) reasons.push(`${breaking.length} breaking change(s): ${list(breaking)}`);
  if (feats.length) reasons.push(`${feats.length} feat commit(s): ${list(feats)}`);
  if (fixes.length) reasons.push(`${fixes.length} fix/perf/refactor/revert commit(s)`);
  if (quiet.length) reasons.push(`${quiet.length} docs/chore/test/ci/style/build commit(s) (no release on their own)`);
  if (unclassified.length) reasons.push(`${unclassified.length} unclassified commit(s): read their diffs before accepting this suggestion`);

  if (!current) {
    reasons.push('no current version found in tags or version files');
    return { suggested: null, level, reasons, options: [{ version: '0.1.0', why: 'first release of an unstable API' }, { version: '1.0.0', why: 'first release with a stable API (explicit decision)' }] };
  }

  if (firstRelease) {
    reasons.unshift(`no previous tag: the first release can use the version already in the files (${fmt(current)})`);
    options.unshift({ version: fmt(current), why: 'first release at the declared version' });
  }

  if (current.pre.length) {
    const id = current.pre.slice(0, -1).join('.') || current.pre[0];
    const last = current.pre.at(-1);
    const nextPre = /^\d+$/.test(last) ? `${core(current)}-${[...current.pre.slice(0, -1), String(+last + 1)].join('.')}` : `${fmt(current)}.1`;
    const promote = core(current);
    options.push({ version: nextPre, why: `next ${id} prerelease` }, { version: promote, why: 'promote the prerelease to stable' });
    if (preId && preId !== id) options.push({ version: `${promote}-${preId}.1`, why: `switch the prerelease line to ${preId}` });
    if (breaking.length) reasons.push(`breaking changes landed during the ${fmt(current)} line; check that ${promote} still fits`);
    if (level === 'none' && !unclassified.length) {
      reasons.push(`no releasable commits since ${fmt(current)}: promotion to ${promote} is the usual next step`);
      return { suggested: promote, level: 'promote', reasons, options };
    }
    return { suggested: preId && preId !== id ? `${promote}-${preId}.1` : nextPre, level: 'prerelease', reasons, options };
  }

  if (firstRelease) {
    for (const l of current.major === 0 ? ['patch', 'minor'] : ['patch', 'minor', 'major']) options.push({ version: inc(current, l), why: l });
    if (current.major === 0) options.push({ version: '1.0.0', why: 'explicit decision only: declares the public API stable; never suggested automatically' });
    return { suggested: fmt(current), level: 'first-release', reasons, options };
  }
  let effective = level;
  if (current.major === 0 && level === 'major') {
    effective = 'minor';
    reasons.push('pre-1.0 (0.x): a breaking change bumps the minor version');
  }
  for (const l of current.major === 0 ? ['patch', 'minor'] : ['patch', 'minor', 'major']) options.push({ version: inc(current, l), why: l });
  if (current.major === 0) options.push({ version: '1.0.0', why: 'explicit decision only: declares the public API stable; never suggested automatically' });
  if (preId) for (const o of options.slice()) if (o.version !== '1.0.0' || current.major === 0) options.push({ version: `${o.version}-${preId}.1`, why: `start a ${preId} line for ${o.version}` });
  if (effective === 'none') {
    if (!unclassified.length) reasons.push('nothing worth releasing: only docs/chore/test/ci/style/build changes');
    return { suggested: null, level: 'none', reasons, options };
  }
  const base = inc(current, effective);
  return { suggested: preId ? `${base}-${preId}.1` : base, level: effective, reasons, options };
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

const readCommits = (root, range, pathspec) => {
  const args = ['log', '--no-merges', '--format=%H%x1f%s%x1f%b%x1e'];
  if (range) args.push(range);
  if (pathspec) args.push('--', pathspec);
  const out = git(args, root, { allowFail: true }) || '';
  return out
    .split('\x1e')
    .map((r) => r.replace(/^\n/, ''))
    .filter(Boolean)
    .map((r) => {
      const [sha, subject, body = ''] = r.split('\x1f');
      return parseCommit(sha, subject, body);
    });
};

// ---------- manifests ----------
const MANIFEST = /(^|\/)(package\.json|pubspec\.yaml|Cargo\.toml|pyproject\.toml|project\.json)$/;
const FIXTURE = /(^|\/)(test|tests|__tests__|fixtures?|__fixtures__|examples?|e2e|testdata|vendor|third_party)\//;
const LOCKS = {
  'package-lock.json': { tool: 'npm', command: 'npm install --package-lock-only --ignore-scripts', refresh: true },
  'npm-shrinkwrap.json': { tool: 'npm', command: 'npm install --package-lock-only --ignore-scripts', refresh: true },
  'pnpm-lock.yaml': { tool: 'pnpm', command: 'pnpm install --lockfile-only --ignore-scripts', refresh: true },
  'yarn.lock': { tool: 'yarn', command: null, refresh: true },
  'bun.lock': { tool: 'bun', command: 'bun install --lockfile-only', refresh: true },
  'bun.lockb': { tool: 'bun', command: 'bun install --lockfile-only', refresh: true },
  'Cargo.lock': { tool: 'cargo', command: 'cargo update --workspace', refresh: true },
  'uv.lock': { tool: 'uv', command: 'uv lock', refresh: true },
  'poetry.lock': { tool: 'poetry', command: null, refresh: false, why: 'poetry.lock does not record the project version' },
  'pubspec.lock': { tool: 'flutter', command: null, refresh: false, why: 'pubspec.lock does not record the package version' },
};

// Finds the value of a top-level JSON key without re-serializing, so edits keep formatting and key order.
const topLevelJsonString = (text, key) => {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      const str = text.slice(i + 1, j);
      if (depth === 1 && str === key) {
        const after = text.slice(j + 1).match(/^\s*:\s*/);
        if (after && text[j + 1 + after[0].length] === '"') {
          const start = j + 1 + after[0].length;
          let k = start + 1;
          while (k < text.length && text[k] !== '"') k += text[k] === '\\' ? 2 : 1;
          return { start: start + 1, end: k, value: text.slice(start + 1, k) };
        }
      }
      i = j;
    } else if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') depth--;
  }
  return null;
};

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

const findLockfiles = (root, files, selected) => {
  const lockSet = new Set(files.filter((f) => LOCKS[path.basename(f)]));
  const found = new Map();
  for (const p of selected) {
    let dir = p.dir;
    for (;;) {
      for (const name of Object.keys(LOCKS)) {
        const f = dir === '.' ? name : `${dir}/${name}`;
        if (lockSet.has(f) && !found.has(f)) {
          const spec = { ...LOCKS[name] };
          if (name === 'yarn.lock') {
            const berry = exists(path.join(root, dir, '.yarnrc.yml')) || /__metadata:/.test(read(path.join(root, f)).slice(0, 2000));
            spec.command = berry ? 'yarn install --mode=update-lockfile' : 'yarn install --ignore-scripts';
            spec.tool = 'yarn';
          }
          found.set(f, { path: f, dir, tool: spec.tool, command: spec.refresh ? spec.command : null, refresh: spec.refresh, ...(spec.why ? { why: spec.why } : {}), toolOnPath: which(spec.tool) });
        }
      }
      if (dir === '.') break;
      dir = posix(path.dirname(dir));
    }
  }
  return [...found.values()];
};

// ---------- changelog ----------
const VERSION_HEADING = /^##[ \t]+\[?v?(\d+\.\d+\.\d+[^\]\s]*)\]?(.*)$/m;
const UNRELEASED = /^##[ \t]+\[?Unreleased\]?[ \t]*$/im;
const findChangelog = (root, config, selected, override) => {
  if (override) return override;
  if (typeof config.changelog === 'string') return config.changelog;
  if (exists(path.join(root, 'CHANGELOG.md'))) return 'CHANGELOG.md';
  const dirs = [...new Set(selected.map((p) => p.dir))].filter((d) => exists(path.join(root, d, 'CHANGELOG.md')));
  return dirs.length === 1 ? `${dirs[0]}/CHANGELOG.md` : null;
};
const describeChangelog = (root, file) => {
  if (!file) return { path: null, exists: false, unreleased: 'missing' };
  if (!exists(path.join(root, file))) return { path: file, exists: false, unreleased: 'missing' };
  const text = read(path.join(root, file));
  const u = text.match(UNRELEASED);
  let unreleased = 'missing';
  if (u) {
    const after = text.slice(u.index + u[0].length);
    const next = after.search(/^##\s/m);
    unreleased = (next === -1 ? after : after.slice(0, next)).trim() ? 'has-entries' : 'empty';
  }
  const h = text.match(VERSION_HEADING);
  return { path: file, exists: true, unreleased, lastHeading: h ? h[0].trim() : null, headingStyle: h ? (/\d{4}-\d{2}-\d{2}/.test(h[2]) ? 'dated' : 'undated') : 'none (default: ## X.Y.Z (YYYY-MM-DD))' };
};
const newHeading = (text, version, date) => {
  const h = text.match(VERSION_HEADING);
  if (!h) return `## ${version} (${date})`;
  return h[0].trim().replace(h[1], version).replace(/\d{4}-\d{2}-\d{2}/, date);
};
// Returns the new changelog text, or { error }.
const moveChangelog = (text, version, date, notes) => {
  if (new RegExp(`^##\\s+\\[?v?${version.replace(/\./g, '\\.')}\\]?(\\s|$)`, 'm').test(text)) return { text, action: 'already has this version' };
  const heading = newHeading(text, version, date);
  const u = text.match(UNRELEASED);
  if (u) {
    const start = u.index + u[0].length;
    const rest = text.slice(start);
    const next = rest.search(/^##\s/m);
    const body = (next === -1 ? rest : rest.slice(0, next)).trim();
    const entry = notes?.trim() || body;
    if (!entry) return { error: 'the Unreleased section is empty and no --notes-file was given' };
    const tailText = next === -1 ? '' : rest.slice(next);
    return { text: `${text.slice(0, u.index)}${u[0]}\n\n${heading}\n\n${entry}\n${tailText ? `\n${tailText}` : ''}`, action: notes ? 'notes file became the entry; Unreleased left empty' : 'moved Unreleased; left an empty Unreleased' };
  }
  if (!notes?.trim()) return { error: 'the changelog has no Unreleased section and no --notes-file was given' };
  const first = text.match(VERSION_HEADING)?.index ?? -1; // above the newest release, below intro or upgrade sections
  const block = `${heading}\n\n${notes.trim()}\n\n`;
  if (first === -1) return { text: `${text.replace(/\s*$/, '\n\n')}${block}`.replace(/\n+$/, '\n'), action: 'appended entry (no version headings yet)' };
  return { text: text.slice(0, first) + block + text.slice(first), action: 'inserted entry above the last release (no Unreleased section, none added)' };
};

// ---------- hard-coded version candidates ----------
const candidates = (root, version, exclude, selectedFiles) => {
  if (!version) return { total: 0, shown: [] };
  const out = git(['grep', '-n', '-I', '-F', '--no-color', '-e', version, '--', '.'], root, { allowFail: true }) || '';
  const esc = version.replace(/[.+]/g, '\\$&');
  const exact = new RegExp(`(?<![\\d.])${esc}(?![\\d]|\\.\\d)`);
  const hits = [];
  for (const line of out.split('\n')) {
    const m = line.match(/^(.*?):(\d+):(.*)$/);
    if (!m) continue;
    const [, file, num, text] = m;
    if (exclude.has(file) || LOCKS[path.basename(file)] || /(^|\/)node_modules\//.test(file)) continue;
    if (!exact.test(text)) continue;
    if (selectedFiles.has(file) && /^\s*("version"\s*:|version\s*[:=])/.test(text)) continue;
    let hint = 'mention';
    if (/^\s*#{1,6}\s/.test(text)) hint = 'heading (often history)';
    else if (/\.github\/workflows\//.test(file)) hint = 'workflow';
    else if (/(^|\/)Dockerfile|\.dockerfile$/i.test(file) || /^\s*(FROM|ARG|LABEL)\b/.test(text)) hint = 'container';
    else if (new RegExp(`[\\^~]\\s*${esc}|>=?\\s*${esc}`).test(text)) hint = 'dependency range';
    else if (FIXTURE.test(file) || /\.(test|spec)\.[cm]?[jt]sx?$|_test\.\w+$/.test(file)) hint = 'test or fixture';
    else if (selectedFiles.has(file)) hint = 'other field in a bumped manifest (dependency pin?)';
    else if (MANIFEST.test(file) && /"version"\s*:|^\s*version\s*[:=]/.test(text)) hint = 'version field of a package not being bumped';
    else if (new RegExp(`(@v?|==|/v|:v?|--version[ =]v?|tag[ =/]v?)${esc}`).test(text) || /\b(install|curl|npx|pip|cargo add|go get|brew)\b/.test(text)) hint = 'pinned install or reference';
    const at = text.indexOf(version);
    const snippet = text.length > 160 ? `…${text.slice(Math.max(0, at - 70), at + version.length + 70)}…` : text;
    hits.push({ file, line: Number(num), hint, text: snippet.trim() });
  }
  const order = { 'pinned install or reference': 0, workflow: 1, container: 2, 'other field in a bumped manifest (dependency pin?)': 3, 'version field of a package not being bumped': 3, mention: 4, 'dependency range': 5, 'test or fixture': 6, 'heading (often history)': 7 };
  hits.sort((a, b) => order[a.hint] - order[b.hint]);
  return { total: hits.length, shown: hits.slice(0, LIMIT) };
};

const suggestedChecks = (root, selected, lockfiles) => {
  const out = [];
  const pm = lockfiles.find((l) => ['npm', 'pnpm', 'yarn', 'bun'].includes(l.tool))?.tool ?? 'npm';
  for (const p of selected) {
    const cd = (cmd) => (p.dir === '.' ? cmd : `cd ${p.dir} && ${cmd}`);
    if (p.ecosystem === 'npm') for (const s of ['check', 'lint', 'typecheck', 'test', 'build']) if (p.scripts?.includes(s)) out.push(cd(`${pm} run ${s}`));
    if (p.ecosystem === 'pub') {
      out.push(cd(exists(path.join(root, p.dir, 'lib/main.dart')) || /flutter:/.test(read(path.join(root, p.file))) ? 'flutter analyze' : 'dart analyze'));
      if (exists(path.join(root, p.dir, 'test'))) out.push(cd(/flutter:/.test(read(path.join(root, p.file))) ? 'flutter test' : 'dart test'));
    }
    if (p.ecosystem === 'cargo') out.push(cd('cargo test'));
  }
  return [...new Set(out)];
};

// ---------- plan ----------
const gather = (preId) => {
  const root = findRoot();
  const cfg = loadConfig(root);
  const config = cfg.values;
  const unsure = cfg.error ? [`.release.json: ${cfg.error}`] : [];
  const branch = git(['symbolic-ref', '--short', '-q', 'HEAD'], root, { allowFail: true }) || null;
  if (!branch) unsure.push('detached HEAD: check out a branch before applying');
  const status = (git(['status', '--porcelain', '--untracked-files=normal'], root, { allowFail: true }) || '').split('\n').filter(Boolean);
  const files = (git(['ls-files'], root, { allowFail: true }) || '').split('\n').filter(Boolean);
  const { packages, wsRoots, unsure: discUnsure } = discover(root, config, files);
  unsure.push(...discUnsure);
  const selected = packages.filter((p) => p.selected);
  const publishable = packages.filter((p) => ['publishable', 'app', 'workspace-version'].includes(p.kind));
  const versioning = config.versioning === 'independent' ? 'independent' : 'fixed';
  const needsVersioningDecision = !config.versioning && publishable.length > 1;
  if (needsVersioningDecision) unsure.push(`${publishable.length} publishable packages and no .release.json: ask whether versioning is fixed (one version, one tag) or independent`);
  const { prefix, source: prefixSource } = detectPrefix(root, config);
  const lockfiles = findLockfiles(root, files, selected);
  const hasCommits = git(['rev-parse', '--verify', '-q', 'HEAD'], root, { allowFail: true });

  const analyze = (tagPrefix, pathspec, fileVersions) => {
    const merged = hasCommits ? tagsWithPrefix(root, tagPrefix, true) : [];
    const all = tagsWithPrefix(root, tagPrefix, false);
    const last = merged[0] ?? null;
    const notes = [];
    const newer = all.filter((t) => (!last || cmpVer(t.ver, last.ver) > 0) && !merged.some((m) => m.name === t.name));
    if (newer.length) notes.push(`tag(s) not reachable from HEAD but newer than the last reachable tag: ${newer.slice(0, 3).map((t) => t.name).join(', ')} (on another branch?)`);
    const fileCores = [...new Set(fileVersions.map((v) => parseVer(v)).filter(Boolean).map(fmt))];
    if (fileCores.length > 1) notes.push(`mixed versions in selected files: ${fileCores.join(', ')}`);
    let current = last?.ver ?? null;
    let source = last ? `tag ${last.name}` : null;
    if (!current && fileCores.length === 1) [current, source] = [parseVer(fileCores[0]), 'version files (no tag yet)'];
    if (last && fileCores.length === 1 && fileCores[0] !== fmt(last.ver)) notes.push(`last tag ${last.name} but version files say ${fileCores[0]}`);
    const commits = hasCommits ? readCommits(root, last ? `${last.name}..HEAD` : null, pathspec) : [];
    const bump = suggest(current, commits, preId, !last && Boolean(current));
    const dirs = [...new Set(selected.map((p) => p.dir))];
    if (!pathspec && commits.length && dirs.length && !dirs.includes('.')) {
      const inside = new Set((git(['log', '--no-merges', '--format=%h', '--abbrev=7', ...(last ? [`${last.name}..HEAD`] : []), '--', ...dirs], root, { allowFail: true }) || '').split('\n').filter(Boolean));
      const outside = commits.filter((c) => !inside.has(c.sha));
      for (const c of commits) c.touchesPackage = inside.has(c.sha);
      if (outside.length) bump.reasons.push(`${outside.length} of ${commits.length} commit(s) touch none of ${dirs.join(', ')}: decide whether they belong in this release`);
    }
    return {
      lastTag: last ? { name: last.name, version: fmt(last.ver), commit: git(['rev-list', '-n', '1', last.name], root).slice(0, 7) } : null,
      currentVersion: current ? fmt(current) : null,
      currentSource: source,
      commits: {
        total: commits.length,
        byType: commits.reduce((acc, c) => ((acc[c.breaking ? 'breaking' : (c.type ?? 'unclassified')] = (acc[c.breaking ? 'breaking' : (c.type ?? 'unclassified')] ?? 0) + 1), acc), {}),
        shown: commits.slice(0, LIMIT).map(({ classified, body, ...c }) => (c.breaking && body ? { ...c, body } : c)),
        unclassified: commits.filter((c) => !c.classified).slice(0, 20).map(({ sha, subject, body }) => ({ sha, subject, ...(body ? { body } : {}) })),
      },
      bump,
      notes,
    };
  };

  let release;
  if (versioning === 'independent') {
    release = selected.map((p) => ({ package: p.dir, tagPrefix: `${p.name ?? p.dir}@`, ...analyze(`${p.name ?? p.dir}@`, p.dir === '.' ? null : p.dir, p.version ? [p.version] : []) }));
  } else {
    const fileVersions = selected.map((p) => (p.kind === 'workspace-version' ? p.workspaceVersion : p.version)).filter(Boolean);
    release = analyze(prefix, null, fileVersions);
    unsure.push(...release.notes);
  }
  const changelogPath = findChangelog(root, config, selected);
  if (!changelogPath) unsure.push('no changelog found (CHANGELOG.md at the root or next to the one selected package)');
  return { root, config, cfg, branch, status, files, packages, selected, wsRoots, versioning, needsVersioningDecision, prefix, prefixSource, lockfiles, release, changelogPath, unsure };
};

const plan = () => {
  const g = gather(opts.pre);
  const current = g.versioning === 'fixed' ? g.release.currentVersion : null;
  const changelog = describeChangelog(g.root, g.changelogPath);
  const exclude = new Set([g.changelogPath].filter(Boolean));
  const cands = candidates(g.root, current, exclude, new Set(g.selected.map((p) => p.file)));
  const skipped = g.packages.filter((p) => !p.selected);
  const kinds = skipped.reduce((acc, p) => ((acc[p.kind] = (acc[p.kind] ?? 0) + 1), acc), {});
  const result = {
    root: g.root,
    branch: g.branch,
    clean: g.status.length === 0,
    dirty: g.status.slice(0, 10),
    config: g.cfg.found ? { path: g.cfg.path, values: g.config } : null,
    versioning: { mode: g.versioning, source: g.config.versioning ? 'config' : 'default', needsDecision: g.needsVersioningDecision },
    tagPrefix: { prefix: g.prefix, source: g.prefixSource },
    release: g.versioning === 'fixed' ? (({ notes, ...r }) => r)(g.release) : g.release,
    packages: {
      selected: g.selected.map(({ file, ecosystem, name, version, kind, why, workspaceVersion }) => ({ file, ecosystem, name, version: version ?? workspaceVersion, kind, why })),
      skippedByKind: kinds,
      skipped: skipped.slice(0, 15).map(({ file, name, version, kind, why }) => ({ file, name, version, kind, why })),
      ...(skipped.length > 15 ? { skippedNotShown: skipped.length - 15 } : {}),
    },
    lockfiles: g.lockfiles,
    changelog,
    checks: { configured: g.config.checks ?? [], suggested: suggestedChecks(g.root, g.selected, g.lockfiles) },
    hardcodedCandidates: cands,
    unsure: g.unsure,
  };
  if (opts.json) return console.log(JSON.stringify(result, null, 2));
  const r = result.release;
  const lines = [
    `repo ${result.root} on ${result.branch ?? '(detached)'}${result.clean ? ', clean' : `, DIRTY (${g.status.length} paths)`}`,
    `versioning ${result.versioning.mode}${result.versioning.needsDecision ? ' (needs a decision)' : ''}; tag prefix "${g.prefix}" (${g.prefixSource})`,
  ];
  for (const rel of Array.isArray(r) ? r : [r]) {
    lines.push(`${rel.package ? `[${rel.package}] ` : ''}last tag ${rel.lastTag?.name ?? '(none)'}; current ${rel.currentVersion ?? '?'}; ${rel.commits.total} commit(s) ${JSON.stringify(rel.commits.byType)}`);
    lines.push(`suggested ${rel.bump.suggested ?? 'none'} (${rel.bump.level}); options: ${rel.bump.options.map((o) => o.version).join(', ')}`);
    for (const why of rel.bump.reasons) lines.push(`  - ${why}`);
  }
  lines.push(`selected: ${result.packages.selected.map((p) => `${p.file}@${p.version}`).join(', ') || '(none)'}; skipped: ${JSON.stringify(kinds)}`);
  lines.push(`lockfiles: ${g.lockfiles.map((l) => `${l.path} -> ${l.command ?? 'no refresh'}`).join('; ') || '(none)'}`);
  lines.push(`changelog: ${changelog.path ?? '(none)'} unreleased=${changelog.unreleased}`);
  lines.push(`hard-coded candidates: ${cands.total}`);
  for (const u of g.unsure) lines.push(`unsure: ${u}`);
  lines.push('(use --json for the full plan)');
  console.log(lines.join('\n'));
};

// ---------- apply ----------
const editFor = (root, p, newVersion) => {
  const abs = path.join(root, p.file);
  const text = read(abs);
  const lineOf = (idx) => text.slice(0, idx).split('\n').length;
  const lineText = (n, t = text) => t.split('\n')[n - 1];
  let next = text;
  let note;
  if (p.ecosystem === 'npm') {
    const loc = topLevelJsonString(text, 'version');
    if (!loc) return { file: p.file, error: 'no top-level "version" string' };
    next = text.slice(0, loc.start) + newVersion + text.slice(loc.end);
    return { file: p.file, line: lineOf(loc.start), before: lineText(lineOf(loc.start)), after: lineText(lineOf(loc.start), next), text: next, changed: loc.value !== newVersion };
  }
  if (p.ecosystem === 'pub') {
    const m = text.match(/^(version:\s*['"]?)([^\s'"#]+)/m);
    if (!m) return { file: p.file, error: 'no version: line' };
    const old = parseVer(m[2]);
    const want = parseVer(newVersion);
    let value = newVersion;
    if (!want.build && old?.build) {
      if (old && fmt(old) === fmt(want)) value = m[2];
      else if (/^\d+$/.test(old.build)) {
        value = `${newVersion}+${+old.build + 1}`;
        note = `build number ${old.build} -> ${+old.build + 1} (store builds need an increasing number; pass --version ${newVersion}+N to choose)`;
      } else {
        value = newVersion;
        note = `dropped non-numeric build suffix +${old.build}`;
      }
    }
    next = text.slice(0, m.index + m[1].length) + value + text.slice(m.index + m[0].length);
    const n = lineOf(m.index);
    return { file: p.file, line: n, before: lineText(n), after: lineText(n, next), text: next, changed: value !== m[2], note };
  }
  if (p.ecosystem === 'cargo' || p.ecosystem === 'python') {
    const section = p.ecosystem === 'cargo' ? (p.kind === 'workspace-version' ? 'workspace.package' : 'package') : p.tomlSection;
    const hit = tomlGet(tomlSections(text), section, 'version');
    if (!hit?.str) return { file: p.file, error: `no version = "..." in [${section}]` };
    const lines = text.split('\n');
    lines[hit.idx] = lines[hit.idx].replace(/(=\s*["'])[^"']*(["'])/, `$1${newVersion}$2`);
    next = lines.join('\n');
    return { file: p.file, line: hit.idx + 1, before: text.split('\n')[hit.idx], after: lines[hit.idx], text: next, changed: hit.str !== newVersion };
  }
  return { file: p.file, error: `no editor for ${p.ecosystem}` };
};

const apply = () => {
  const write = Boolean(opts.write) && !opts['dry-run'];
  const fail = (message, extra = {}) => {
    console.log(JSON.stringify({ ok: false, mode: write ? 'write' : 'dry-run', error: message, ...extra }, null, 2));
    process.exit(1);
  };
  if (!opts.version) fail('--version is required');
  const want = parseVer(opts.version);
  if (!want) fail(`--version ${opts.version} is not semver (X.Y.Z or X.Y.Z-pre.N)`);
  const version = fmt(want);
  const g = gather(null);
  let selected = g.selected;
  let prefix = g.prefix;
  let current = g.versioning === 'fixed' ? g.release.lastTag?.version ?? null : null;
  let label = version;
  if (g.versioning === 'independent') {
    if (!opts.package) fail('independent versioning: pass --package <dir> to release one package');
    const p = selected.find((s) => s.dir === posix(opts.package).replace(/\/$/, '') || s.file === posix(opts.package));
    if (!p) fail(`--package ${opts.package} is not a selected package`);
    const rel = g.release.find((r) => r.package === p.dir);
    selected = [p];
    prefix = rel.tagPrefix;
    current = rel.lastTag?.version ?? null;
    label = `${p.name ?? p.dir}@${version}`;
  }
  const tag = `${prefix}${version}`;
  const commitMessage = `chore(release): ${label}`;
  const date = opts.date ?? new Date().toISOString().slice(0, 10);
  const notes = opts['notes-file'] ? read(path.resolve(opts['notes-file'])) : null;
  const changelogPath = findChangelog(g.root, g.config, selected, opts.changelog);
  const checks = [...(g.config.checks ?? []), ...opts.check];
  const lockfiles = findLockfiles(g.root, g.files, selected).filter((l) => l.refresh);
  const real = (p) => (exists(p) ? fs.realpathSync(p) : p);
  const includes = opts.include.map((f) => posix(path.relative(real(g.root), real(path.resolve(f)))));
  for (const f of includes) if (f.startsWith('..')) fail(`--include ${f} is outside the repo`);

  // Where a previous run stopped.
  const tagCommit = git(['rev-list', '-n', '1', tag], g.root, { allowFail: true });
  const head = git(['rev-parse', 'HEAD'], g.root, { allowFail: true });
  const headSubject = head ? git(['log', '-1', '--format=%s'], g.root) : '';
  const released = tagCommit && tagCommit === head && headSubject === commitMessage;
  const committed = !tagCommit && headSubject === commitMessage;

  const blockers = [];
  if (!g.branch) blockers.push('detached HEAD');
  if (tagCommit && !released) blockers.push(`tag ${tag} already exists at ${tagCommit.slice(0, 7)}`);
  const cur = current && parseVer(current);
  if (!released && !committed && cur && cmpVer(want, cur) <= 0) blockers.push(`${version} is not greater than the last tag's ${current}`);
  if (!selected.length && !changelogPath) blockers.push('nothing to change: no version file and no changelog');

  const edits = released || committed ? [] : selected.map((p) => editFor(g.root, p, p.ecosystem === 'pub' ? opts.version : version));
  for (const e of edits) if (e.error) blockers.push(`${e.file}: ${e.error}`);
  let changelog = null;
  if (!released && !committed && changelogPath) {
    const abs = path.join(g.root, changelogPath);
    const moved = exists(abs) ? moveChangelog(read(abs), version, date, notes) : notes ? { text: `# Changelog\n\n## Unreleased\n\n${newHeading('', version, date)}\n\n${notes.trim()}\n`, action: 'create' } : { error: `${changelogPath} does not exist and no --notes-file was given` };
    if (moved.error) blockers.push(`changelog: ${moved.error}`);
    changelog = { path: changelogPath, ...moved };
  }
  const releaseFiles = new Set([...edits.map((e) => e.file), ...lockfiles.map((l) => l.path), ...(changelog ? [changelog.path] : []), ...includes]);
  const dirty = g.status.map((l) => l.slice(3).replace(/^"|"$/g, '').split(' -> ').pop());
  const foreign = dirty.filter((f) => !releaseFiles.has(f));
  if (foreign.length) blockers.push(`working tree has changes outside the release files: ${foreign.slice(0, 8).join(', ')} (commit or stash them, or pass --include for edits that belong to the release)`);
  const missingTools = lockfiles.filter((l) => !l.toolOnPath).map((l) => l.tool);
  if (missingTools.length) blockers.push(`lockfile tool(s) not on PATH: ${[...new Set(missingTools)].join(', ')}`);
  const remote = opts.remote ?? (g.branch && git(['config', `branch.${g.branch}.remote`], g.root, { allowFail: true })) ?? 'origin';
  if (opts.push && !git(['remote', 'get-url', remote], g.root, { allowFail: true })) blockers.push(`remote "${remote}" does not exist`);

  const planOut = {
    version,
    tag,
    commitMessage,
    state: released ? 'already released (tag at HEAD)' : committed ? 'release commit exists, tag missing (resume)' : dirty.length ? 'resuming: release files already modified' : 'fresh',
    edits: edits.filter((e) => !e.error).map(({ file, line, before, after, changed, note }) => ({ file, line, before: before?.trim(), after: after?.trim(), changed, ...(note ? { note } : {}) })),
    changelog: changelog && !changelog.error ? { path: changelog.path, action: changelog.action, heading: newHeading(exists(path.join(g.root, changelog.path)) ? read(path.join(g.root, changelog.path)) : '', version, date) } : changelog,
    lockfiles: lockfiles.map(({ path: p, dir, command: c }) => ({ path: p, cwd: dir, command: c })),
    checks,
    includes,
    push: opts.push ? { remote, refs: [g.branch, tag] } : 'not pushing (pass --push after asking the user)',
    blockers,
  };
  if (!write) {
    console.log(JSON.stringify({ ok: blockers.length === 0, mode: 'dry-run', ...planOut, next: blockers.length ? 'fix the blockers, then re-run' : 're-run with --write to apply' }, null, 2));
    process.exit(blockers.length ? 1 : 0);
  }
  if (blockers.length) fail('refused', { blockers });

  const done = [];
  const warnings = [];
  const stop = (step, message, output) =>
    fail(`${step} failed: ${message}`, {
      done,
      output: output ? tail(output) : undefined,
      leftState: done.includes('commit') ? 'release commit made, tag not created' : 'files edited but nothing committed',
      recover: `fix the cause and re-run the same command (it resumes), or undo with: git checkout -- ${[...releaseFiles].join(' ')}`,
    });
  if (!released && !committed) {
    for (const e of edits) if (e.changed) fs.writeFileSync(path.join(g.root, e.file), e.text);
    done.push('version files');
    if (changelog?.text && changelog.action !== 'already has this version') {
      fs.mkdirSync(path.dirname(path.join(g.root, changelog.path)), { recursive: true });
      fs.writeFileSync(path.join(g.root, changelog.path), changelog.text);
    }
    if (changelog) done.push('changelog');
    for (const l of lockfiles) {
      const r = spawnSync(l.command, { cwd: path.join(g.root, l.dir), shell: true, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
      if (r.status !== 0) stop(`lockfile refresh (${l.command})`, `exit ${r.status}`, `${r.stdout}\n${r.stderr}`);
      const lockVersion = /(package-lock|npm-shrinkwrap)\.json$/.test(l.path) && l.dir === selected[0]?.dir ? topLevelJsonString(read(path.join(g.root, l.path)), 'version')?.value : undefined;
      if (lockVersion !== undefined && lockVersion !== version) warnings.push(`${l.path} still says "version": "${lockVersion}" after ${l.command}; check it before pushing`);
    }
    if (lockfiles.length) done.push('lockfiles');
    for (const c of checks) {
      const r = spawnSync(c, { cwd: g.root, shell: true, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
      if (r.status !== 0) stop(`check "${c}"`, `exit ${r.status}`, `${r.stdout}\n${r.stderr}`);
    }
    if (checks.length) done.push('checks');
    const toAdd = [...releaseFiles].filter((f) => exists(path.join(g.root, f)) || dirty.includes(f));
    try {
      git(['add', '--', ...toAdd], g.root);
      git(['commit', '-m', commitMessage, '--', ...toAdd], g.root);
    } catch (error) {
      stop('commit', error.message);
    }
    done.push('commit');
  }
  if (!released) {
    try {
      git(['tag', '-a', tag, '-m', `Release ${label}`], g.root);
    } catch (error) {
      stop('tag', error.message);
    }
    done.push('tag');
  }
  let pushed = false;
  if (opts.push) {
    try {
      git(['push', remote, `refs/heads/${g.branch}`, `refs/tags/${tag}`], g.root);
      pushed = true;
      done.push('push');
    } catch (error) {
      fail(`push failed: ${error.message}`, { done, leftState: 'committed and tagged locally; nothing or part pushed', recover: `git push ${remote} ${g.branch} ${tag}` });
    }
  }
  console.log(JSON.stringify({ ok: true, mode: 'write', ...planOut, blockers: undefined, done, ...(warnings.length ? { warnings } : {}), commit: git(['rev-parse', '--short', 'HEAD'], g.root), pushed, next: pushed ? 'tag pushed; CI takes it from here' : `not pushed. To publish: git push ${remote} ${g.branch} ${tag} (ask the user first)` }, null, 2));
};

if (command === 'plan') plan();
else if (command === 'apply') apply();
else {
  console.error(USAGE);
  process.exit(2);
}
