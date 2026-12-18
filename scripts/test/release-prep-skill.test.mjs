// Tests skills/release-prep/scripts/prep.mjs against throwaway git repos (never this repo).
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '../../skills/release-prep/scripts/prep.mjs');
const base = mkdtempSync(join(tmpdir(), 'release-prep-'));
after(() => rmSync(base, { recursive: true, force: true }));

const gitConfig = join(base, 'gitconfig');
writeFileSync(gitConfig, '[user]\n\tname = Test\n\temail = test@example.com\n[commit]\n\tgpgsign = false\n[tag]\n\tgpgsign = false\n[init]\n\tdefaultBranch = main\n');
const env = { ...process.env, GIT_CONFIG_GLOBAL: gitConfig, GIT_CONFIG_NOSYSTEM: '1' };

let n = 0;
const repo = (files) => {
  const dir = join(base, `r${n++}`);
  mkdirSync(dir);
  git(dir, 'init', '-q');
  write(dir, files);
  commit(dir, 'chore: init');
  return dir;
};
const git = (dir, ...args) => execFileSync('git', args, { cwd: dir, env, encoding: 'utf8' }).trim();
const write = (dir, files) => {
  for (const [f, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    writeFileSync(join(dir, f), typeof body === 'string' ? body : `${JSON.stringify(body, null, 2)}\n`);
  }
};
const commit = (dir, msg, files) => {
  if (files) write(dir, files);
  else writeFileSync(join(dir, `.c${n++}`), msg);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', msg);
};
const run = (dir, ...args) => {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: dir, env, encoding: 'utf8' });
  let json = null;
  try {
    json = JSON.parse(r.stdout);
  } catch {}
  return { status: r.status, json, out: r.stdout, err: r.stderr };
};
const prep = (dir, ...args) => run(dir, 'prep', ...args).json;
const pkg = (name, version, extra = {}) => ({ name, version, ...extra });

const tagged = (version, prefix = 'v') => {
  const dir = repo({ 'package.json': pkg('a', version.replace(/-.*/, '')) });
  git(dir, 'tag', '-a', `${prefix}${version}`, '-m', version);
  return dir;
};
// ---------- version against the tag ----------
const bumped = (version, tag = 'v1.2.0', pkgVersion = version) => {
  const d = repo({ 'package.json': pkg('a', '1.2.0') });
  git(d, 'tag', '-a', tag, '-m', 'x');
  commit(d, 'feat: x', { 'package.json': pkg('a', pkgVersion), 'x.txt': 'x\n' });
  return d;
};

test('verdict: ahead, not-bumped, behind', () => {
  assert.deepEqual([bumped('1.3.0'), bumped('1.2.0'), bumped('1.1.0')].map((d) => prep(d).version.verdict), ['ahead', 'not-bumped', 'behind']);
  assert.equal(prep(bumped('1.3.0')).version.target, '1.3.0');
});

test('verdict: no tag yet, no version file, files that disagree', () => {
  assert.equal(prep(repo({ 'package.json': pkg('a', '0.1.0') })).version.verdict, 'no-tag');
  assert.equal(prep(repo({ 'README.md': 'x\n' })).version.verdict, 'no-version-file');
  const d = repo({ 'package.json': pkg('root', '1.0.0', { workspaces: ['packages/*'] }), 'packages/a/package.json': pkg('a', '1.1.0') });
  const p = prep(d);
  assert.equal(p.version.verdict, 'mixed');
  assert.equal(p.version.target, null);
});

test('the last tag must be reachable from HEAD; newer tags elsewhere are flagged; --from picks another', () => {
  const d = tagged('0.9.0');
  git(d, 'checkout', '-q', '-b', 'side');
  commit(d, 'feat: side');
  git(d, 'tag', '-a', 'v1.0.0-rc.1', '-m', 'rc');
  git(d, 'checkout', '-q', 'main');
  commit(d, 'fix: main');
  const p = prep(d);
  assert.equal(p.tag.name, 'v0.9.0');
  assert.ok(p.unsure.some((u) => /v1\.0\.0-rc\.1/.test(u)));
  assert.equal(prep(d, '--from', 'v1.0.0-rc.1').tag.name, 'v1.0.0-rc.1');
  assert.equal(run(d, 'prep', '--from', 'nope').status, 1);
});

test('the tag prefix is detected from existing tags and may be empty', () => {
  const d = tagged('2.0.0', '');
  commit(d, 'fix: x');
  assert.equal(prep(d).tag.name, '2.0.0');
});

// ---------- commits ----------
test('commits since the tag: types, gitmoji, unclassified, and the files each one touched', () => {
  const d = tagged('1.0.0');
  commit(d, 'feat(api): add x', { 'src/a.js': 'a\n', 'src/b.js': 'b\n' });
  commit(d, '✨ fix: gitmoji prefix');
  commit(d, 'Update the thing');
  commit(d, 'refactor!: drop y');
  const c = prep(d).commits;
  assert.equal(c.total, 4);
  const by = Object.fromEntries(c.shown.map((x) => [x.subject, x]));
  assert.equal(by['feat(api): add x'].type, 'feat');
  assert.deepEqual(by['feat(api): add x'].files.sort(), ['src/a.js', 'src/b.js']);
  assert.equal(by['✨ fix: gitmoji prefix'].type, 'fix');
  assert.equal(by['refactor!: drop y'].breaking, true);
  assert.deepEqual(c.unclassified, [by['Update the thing'].sha]);
});

test('with no tag every commit is listed', () => {
  const d = repo({ 'package.json': pkg('a', '0.1.0') });
  commit(d, 'feat: x');
  assert.equal(prep(d).commits.total, 2);
});

// ---------- discovery ----------
test('npm workspaces: private and 0.0.0 packages are skipped', () => {
  const d = repo({
    'package.json': pkg('root', '0.0.0', { private: true, workspaces: ['packages/*'] }),
    'packages/a/package.json': pkg('@s/a', '2.0.0'),
    'packages/b/package.json': pkg('@s/b', '0.0.0', { private: true }),
    'packages/c/package.json': pkg('@s/c', '0.0.0'),
    'test/fixtures/x/package.json': pkg('fixture', '9.9.9'),
  });
  const p = prep(d);
  assert.deepEqual(p.packages.selected.map((s) => s.file), ['packages/a/package.json']);
  const kinds = Object.fromEntries(p.packages.skipped.map((s) => [s.file, s.kind]));
  assert.equal(kinds['packages/b/package.json'], 'private');
  assert.equal(kinds['packages/c/package.json'], 'placeholder');
  assert.equal(kinds['test/fixtures/x/package.json'], 'fixture');
});

test('Nx + pnpm monorepo of private packages: nothing selected, said plainly', () => {
  const d = repo({
    'nx.json': '{}\n',
    'package.json': pkg('@m/source', '0.0.0', { private: true }),
    'pnpm-workspace.yaml': 'packages:\n  - "libs/*"\n  - "apps/*"\n\ncatalog:\n  nx: 1.0.0\n',
    'libs/x/package.json': pkg('@m/x', '0.0.1', { private: true }),
    'libs/x/project.json': '{"name":"x"}\n',
    'apps/mobile/pubspec.yaml': 'name: mobile\npublish_to: none\nversion: 1.0.0+1\n',
  });
  const p = prep(d);
  assert.equal(p.packages.selected.length, 0);
  assert.equal(p.version.verdict, 'no-version-file');
  assert.ok(p.unsure.some((u) => /no version file selected/.test(u)));
});

test('.release.json packages overrides selection and tagPrefix is honoured', () => {
  const d = repo({ 'package.json': pkg('root', '0.0.0', { private: true }), 'apps/mobile/pubspec.yaml': 'name: mobile\npublish_to: none\nversion: 2.1.0+4\n', '.release.json': '{"packages":["apps/mobile"],"tagPrefix":"mobile-v"}\n' });
  git(d, 'tag', '-a', 'mobile-v2.0.0', '-m', 'x');
  const p = prep(d);
  assert.deepEqual(p.packages.selected.map((s) => s.file), ['apps/mobile/pubspec.yaml']);
  assert.equal(p.tag.name, 'mobile-v2.0.0');
  assert.equal(p.version.verdict, 'ahead');
});

test('pubspec: the build number is ignored when comparing with the tag', () => {
  const d = repo({ 'pubspec.yaml': 'name: app\npublish_to: none # app\nversion: 1.4.2+7\n' });
  git(d, 'tag', '-a', 'v1.4.2', '-m', 'x');
  assert.equal(prep(d).version.verdict, 'not-bumped');
});

test('Cargo workspace: the [workspace.package] version is the version file', () => {
  const d = repo({
    'Cargo.toml': '[workspace]\nmembers = ["crates/*"]\n\n[workspace.package]\nversion = "0.3.2"\n',
    'crates/core/Cargo.toml': '[package]\nname = "core"\nversion.workspace = true\n',
  });
  git(d, 'tag', '-a', 'v0.3.1', '-m', 'x');
  const p = prep(d);
  assert.deepEqual(p.packages.selected.map((s) => [s.file, s.kind]), [['Cargo.toml', 'workspace-version']]);
  assert.equal(p.version.verdict, 'ahead');
});

test('pyproject [project] version is read', () => {
  const d = repo({ 'pyproject.toml': '[project]\nname = "x"\nversion = "1.0.1"\n\n[tool.other]\nversion = "9.9.9"\n' });
  git(d, 'tag', '-a', 'v1.0.0', '-m', 'x');
  const p = prep(d);
  assert.equal(p.version.target, '1.0.1');
  assert.equal(p.version.verdict, 'ahead');
});

// ---------- changelogs ----------
const monorepo = () => {
  const d = repo({
    'package.json': pkg('root', '1.0.0', { private: true, workspaces: ['packages/*'] }),
    'packages/a/package.json': pkg('@s/a', '1.0.0'),
    'packages/a/CHANGELOG.md': '# Changelog\n\n## 1.0.0 (2026-01-01)\n\n- First.\n',
    'packages/b/package.json': pkg('@s/b', '1.0.0'),
    'CHANGELOG.md': '# Changelog\n\n## 1.0.0 (2026-01-01)\n\n- First.\n',
    '.release.json': '{"packages":["packages/a","packages/b"]}\n',
  });
  git(d, 'tag', '-a', 'v1.0.0', '-m', 'x');
  commit(d, 'feat(a): new thing', { 'packages/a/x.js': 'x\n' });
  commit(d, 'docs: readme', { 'README.md': 'r\n' });
  commit(d, 'chore: bump', { 'packages/a/package.json': pkg('@s/a', '1.1.0'), 'packages/b/package.json': pkg('@s/b', '1.1.0') });
  return d;
};

test('monorepo with one version: a root changelog and one per publishable package, each with its own commits', () => {
  const p = prep(monorepo());
  assert.equal(p.version.verdict, 'ahead');
  const byPath = Object.fromEntries(p.changelogs.map((c) => [c.path, c]));
  assert.deepEqual(Object.keys(byPath).sort(), ['CHANGELOG.md', 'packages/a/CHANGELOG.md', 'packages/b/CHANGELOG.md']);
  assert.equal(byPath['CHANGELOG.md'].kind, 'root');
  assert.equal(byPath['CHANGELOG.md'].commits.length, 3);
  assert.equal(byPath['packages/a/CHANGELOG.md'].commits.length, 2);
  assert.equal(byPath['packages/a/CHANGELOG.md'].changed, true);
  assert.equal(byPath['packages/b/CHANGELOG.md'].exists, false);
  assert.equal(byPath['packages/b/CHANGELOG.md'].commits.length, 1);
  assert.equal(byPath['CHANGELOG.md'].hasEntryForVersion, false);
});

test('a package no commit touched is reported as unchanged', () => {
  const d = monorepo();
  git(d, 'reset', '-q', '--hard', 'HEAD~1');
  commit(d, 'fix(a): more', { 'packages/a/y.js': 'y\n' });
  const b = prep(d).changelogs.find((c) => c.package === 'packages/b');
  assert.equal(b.changed, false);
  assert.deepEqual(b.commits, []);
});

test('the changelog heading style, last heading and an existing entry for the version are reported', () => {
  const d = repo({ 'package.json': pkg('a', '1.3.0'), 'CHANGELOG.md': '# Changelog\n\n## Unreleased\n\n## 1.3.0\n\n- Done.\n\n## 1.2.0\n\n- Old.\n' });
  const c = prep(d).changelogs[0];
  assert.equal(c.headingStyle, 'undated');
  assert.equal(c.lastHeading, '## 1.3.0');
  assert.equal(c.hasEntryForVersion, true);
  assert.equal(c.unreleased, 'empty');
});

// ---------- write ----------
const entries = (d, list) => {
  const f = join(d, '..', `entries-${n++}.json`);
  writeFileSync(f, JSON.stringify({ entries: list }));
  return f;
};
const dated = '# Changelog\n\n## 1.2.0 (2026-01-01)\n\n- Old.\n';

test('write is a dry run by default and changes nothing', () => {
  const d = repo({ 'package.json': pkg('a', '1.3.0'), 'CHANGELOG.md': dated });
  const r = run(d, 'write', '--entries', entries(d, [{ path: 'CHANGELOG.md', version: '1.3.0', body: '- New.' }]));
  assert.equal(r.status, 0, r.out);
  assert.equal(r.json.mode, 'dry-run');
  assert.equal(readFileSync(join(d, 'CHANGELOG.md'), 'utf8'), dated);
});

test('write --write inserts above the newest release in the file style, and nothing else', () => {
  const d = repo({ 'package.json': pkg('a', '1.3.0'), 'CHANGELOG.md': dated });
  const commits = git(d, 'rev-list', '--count', 'HEAD');
  const r = run(d, 'write', '--write', '--date', '2026-02-02', '--entries', entries(d, [{ path: 'CHANGELOG.md', version: '1.3.0', body: '### Added\n\n- New.' }]));
  assert.equal(r.status, 0, r.out);
  assert.equal(readFileSync(join(d, 'CHANGELOG.md'), 'utf8'), '# Changelog\n\n## 1.3.0 (2026-02-02)\n\n### Added\n\n- New.\n\n## 1.2.0 (2026-01-01)\n\n- Old.\n');
  assert.equal(git(d, 'rev-list', '--count', 'HEAD'), commits);
  assert.equal(git(d, 'tag', '--list'), '');
  assert.equal(git(d, 'status', '--porcelain'), 'M CHANGELOG.md');
});

test('write copies an undated style and goes below an empty Unreleased heading', () => {
  const d = repo({ 'package.json': pkg('a', '1.3.0'), 'CHANGELOG.md': '# Changelog\n\n## Unreleased\n\n## 1.2.0\n\n- Old.\n' });
  assert.equal(run(d, 'write', '--write', '--entries', entries(d, [{ path: 'CHANGELOG.md', version: '1.3.0', body: '- New.' }])).status, 0);
  assert.equal(readFileSync(join(d, 'CHANGELOG.md'), 'utf8'), '# Changelog\n\n## Unreleased\n\n## 1.3.0\n\n- New.\n\n## 1.2.0\n\n- Old.\n');
});

test('write refuses an Unreleased section with entries unless the entry says it merged them', () => {
  const d = repo({ 'package.json': pkg('a', '1.3.0'), 'CHANGELOG.md': '# Changelog\n\n## Unreleased\n\n- Kept.\n\n## 1.2.0\n\n- Old.\n' });
  const bad = run(d, 'write', '--write', '--entries', entries(d, [{ path: 'CHANGELOG.md', version: '1.3.0', body: '- New.' }]));
  assert.equal(bad.status, 1);
  assert.match(bad.json.entries[0].error, /Unreleased/);
  const ok = run(d, 'write', '--write', '--entries', entries(d, [{ path: 'CHANGELOG.md', version: '1.3.0', body: '- Kept.\n- New.', replaceUnreleased: true }]));
  assert.equal(ok.status, 0, ok.out);
  assert.equal(readFileSync(join(d, 'CHANGELOG.md'), 'utf8'), '# Changelog\n\n## Unreleased\n\n## 1.3.0\n\n- Kept.\n- New.\n\n## 1.2.0\n\n- Old.\n');
});

test('write leaves a version that already has an entry, and creates a missing changelog', () => {
  const d = repo({ 'package.json': pkg('a', '1.2.0'), 'CHANGELOG.md': dated });
  const r = run(d, 'write', '--write', '--date', '2026-03-03', '--entries', entries(d, [
    { path: 'CHANGELOG.md', version: '1.2.0', body: '- Dupe.' },
    { path: 'packages/b/CHANGELOG.md', version: '1.2.0', body: '- Fresh.' },
  ]));
  assert.equal(r.status, 0, r.out);
  assert.equal(readFileSync(join(d, 'CHANGELOG.md'), 'utf8'), dated);
  assert.equal(readFileSync(join(d, 'packages/b/CHANGELOG.md'), 'utf8'), '# Changelog\n\n## 1.2.0 (2026-03-03)\n\n- Fresh.\n');
});

test('write is all or nothing and stays inside the repo', () => {
  const d = repo({ 'package.json': pkg('a', '1.3.0'), 'CHANGELOG.md': dated });
  const r = run(d, 'write', '--write', '--entries', entries(d, [
    { path: 'CHANGELOG.md', version: '1.3.0', body: '- New.' },
    { path: '../outside.md', version: '1.3.0', body: '- No.' },
  ]));
  assert.equal(r.status, 1);
  assert.equal(readFileSync(join(d, 'CHANGELOG.md'), 'utf8'), dated);
  assert.equal(existsSync(join(d, '..', 'outside.md')), false);
});

test('an unknown command prints the usage and exits 2', () => {
  assert.equal(run(repo({ 'package.json': pkg('a', '1.0.0') }), 'apply').status, 2);
});
