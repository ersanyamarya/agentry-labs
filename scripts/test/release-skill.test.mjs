// Tests skills/release/scripts/release.mjs against throwaway git repos (never this repo).
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '../../skills/release/scripts/release.mjs');
const base = mkdtempSync(join(tmpdir(), 'release-skill-'));
after(() => rmSync(base, { recursive: true, force: true }));

const gitConfig = join(base, 'gitconfig');
writeFileSync(gitConfig, '[user]\n\tname = Test\n\temail = test@example.com\n[commit]\n\tgpgsign = false\n[tag]\n\tgpgsign = false\n[init]\n\tdefaultBranch = main\n');
// Fake lockfile tools: record the call and touch the lockfile they would refresh.
const bin = join(base, 'bin');
mkdirSync(bin);
for (const tool of ['npm', 'pnpm', 'cargo']) {
  writeFileSync(join(bin, tool), `#!/bin/sh\necho "${tool} $*" >> "$RELEASE_TEST_LOG"\n[ -f package-lock.json ] && [ "${tool}" = npm ] && sed -i.bak 's/"version": "[^"]*"/"version": "NEW"/' package-lock.json && rm -f package-lock.json.bak\nexit 0\n`);
  chmodSync(join(bin, tool), 0o755);
}
const log = join(base, 'tool.log');
const env = { ...process.env, GIT_CONFIG_GLOBAL: gitConfig, GIT_CONFIG_NOSYSTEM: '1', PATH: `${bin}:${process.env.PATH}`, RELEASE_TEST_LOG: log };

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
const plan = (dir, ...args) => run(dir, 'plan', '--json', ...args).json;
const pkg = (name, version, extra = {}) => ({ name, version, ...extra });

// ---------- bump rules ----------
const tagged = (version, prefix = 'v') => {
  const dir = repo({ 'package.json': pkg('a', version.replace(/-.*/, '')) });
  git(dir, 'tag', '-a', `${prefix}${version}`, '-m', version);
  return dir;
};

test('feat => minor, fix => patch, breaking => major', () => {
  let d = tagged('1.2.0');
  commit(d, 'feat(ui): add a thing');
  commit(d, 'fix: a bug');
  assert.equal(plan(d).release.bump.suggested, '1.3.0');
  d = tagged('1.2.0');
  commit(d, 'fix: a bug');
  commit(d, 'perf: faster');
  assert.equal(plan(d).release.bump.suggested, '1.2.1');
  d = tagged('1.2.0');
  commit(d, 'feat!: drop the old flag');
  assert.equal(plan(d).release.bump.suggested, '2.0.0');
  d = tagged('1.2.0');
  commit(d, 'refactor: rename\n\nBREAKING CHANGE: the export moved');
  const p = plan(d).release;
  assert.equal(p.bump.suggested, '2.0.0');
  assert.equal(p.commits.shown[0].breaking, true);
});

test('docs/chore only => nothing worth releasing', () => {
  const d = tagged('1.2.0');
  commit(d, 'docs: readme');
  commit(d, 'chore(deps): bump');
  const b = plan(d).release.bump;
  assert.equal(b.suggested, null);
  assert.match(b.reasons.join(' '), /nothing worth releasing/);
});

test('0.x: breaking => minor, 1.0.0 only as an explicit option', () => {
  let d = tagged('0.9.0');
  commit(d, 'feat!: remove commands');
  const b = plan(d).release.bump;
  assert.equal(b.suggested, '0.10.0');
  assert.ok(b.options.some((o) => o.version === '1.0.0' && /explicit/.test(o.why)));
  d = tagged('0.9.0');
  commit(d, 'fix: x');
  assert.equal(plan(d).release.bump.suggested, '0.9.1');
});

test('prerelease: next rc or promote; --pre starts a line', () => {
  let d = tagged('1.0.0-rc.1');
  commit(d, 'fix: x');
  let b = plan(d).release.bump;
  assert.equal(b.suggested, '1.0.0-rc.2');
  assert.ok(b.options.some((o) => o.version === '1.0.0'));
  d = tagged('1.0.0-rc.2');
  commit(d, 'docs: notes');
  assert.equal(plan(d).release.bump.suggested, '1.0.0');
  d = tagged('1.2.0');
  commit(d, 'feat: y');
  b = plan(d, '--pre', 'rc').release.bump;
  assert.equal(b.suggested, '1.3.0-rc.1');
});

test('unclassified commits are reported; gitmoji prefixes still parse', () => {
  const d = tagged('1.2.0');
  commit(d, 'Implement sharing');
  commit(d, '✨ feat(x): add');
  const r = plan(d).release;
  assert.equal(r.commits.unclassified.length, 1);
  assert.equal(r.commits.unclassified[0].subject, 'Implement sharing');
  assert.equal(r.bump.suggested, '1.3.0');
  assert.match(r.bump.reasons.join(' '), /unclassified/);
});

test('last tag must be reachable from HEAD; newer tags elsewhere are flagged', () => {
  const d = tagged('0.9.0');
  git(d, 'checkout', '-q', '-b', 'side');
  commit(d, 'feat: side');
  git(d, 'tag', '-a', 'v1.0.0-rc.1', '-m', 'rc');
  git(d, 'checkout', '-q', 'main');
  commit(d, 'fix: main');
  const p = plan(d);
  assert.equal(p.release.lastTag.name, 'v0.9.0');
  assert.ok(p.unsure.some((u) => /v1\.0\.0-rc\.1/.test(u)));
});

test('no tag yet: first release at the declared version', () => {
  const d = repo({ 'package.json': pkg('a', '0.1.0') });
  commit(d, 'feat: x');
  const b = plan(d).release.bump;
  assert.equal(b.suggested, '0.1.0');
  assert.equal(b.level, 'first-release');
});

// ---------- discovery ----------
test('npm workspaces: private and 0.0.0 packages are skipped', () => {
  const d = repo({
    'package.json': pkg('root', '0.0.0', { private: true, workspaces: ['packages/*'] }),
    'packages/a/package.json': pkg('@s/a', '2.0.0'),
    'packages/b/package.json': pkg('@s/b', '0.0.0', { private: true }),
    'packages/c/package.json': pkg('@s/c', '0.0.0'),
    'test/fixtures/x/package.json': pkg('fixture', '9.9.9'),
    'package-lock.json': '{"version": "0.0.0"}\n',
  });
  const p = plan(d);
  assert.deepEqual(p.packages.selected.map((s) => s.file), ['packages/a/package.json']);
  const kinds = Object.fromEntries(p.packages.skipped.map((s) => [s.file, s.kind]));
  assert.equal(kinds['packages/b/package.json'], 'private');
  assert.equal(kinds['packages/c/package.json'], 'placeholder');
  assert.equal(kinds['test/fixtures/x/package.json'], 'fixture');
  assert.equal(p.lockfiles[0].command, 'npm install --package-lock-only --ignore-scripts');
  assert.equal(p.versioning.needsDecision, false);
});

test('two publishable packages and no config => versioning decision needed', () => {
  const d = repo({ 'package.json': pkg('root', '1.0.0', { workspaces: ['packages/*'] }), 'packages/a/package.json': pkg('a', '1.0.0') });
  const p = plan(d);
  assert.equal(p.versioning.needsDecision, true);
  assert.ok(p.unsure.some((u) => /fixed .* or independent/.test(u)));
});

test('Nx + pnpm monorepo of private packages: nothing selected, said plainly', () => {
  const d = repo({
    'nx.json': '{}\n',
    'package.json': pkg('@m/source', '0.0.0', { private: true }),
    'pnpm-workspace.yaml': 'packages:\n  - "libs/*"\n  - "apps/*"\n\ncatalog:\n  nx: 1.0.0\n',
    'pnpm-lock.yaml': "lockfileVersion: '9.0'\n",
    'libs/x/package.json': pkg('@m/x', '0.0.1', { private: true }),
    'libs/x/project.json': '{"name":"x"}\n',
    'libs/y/project.json': '{"name":"y"}\n',
    'apps/mobile/pubspec.yaml': 'name: mobile\npublish_to: none\nversion: 1.0.0+1\n',
  });
  const p = plan(d);
  assert.equal(p.packages.selected.length, 0);
  assert.equal(p.packages.skippedByKind['nx-no-version-file'], 1);
  assert.equal(p.packages.skippedByKind['nested-app'], 1);
  assert.ok(p.unsure.some((u) => /no version file selected/.test(u)));
});

test('.release.json packages overrides selection', () => {
  const d = repo({ 'package.json': pkg('root', '0.0.0', { private: true }), 'apps/mobile/pubspec.yaml': 'name: mobile\npublish_to: none\nversion: 2.1.0+4\n', '.release.json': '{"packages":["apps/mobile"],"tagPrefix":"mobile-v"}\n' });
  const p = plan(d);
  assert.deepEqual(p.packages.selected.map((s) => s.file), ['apps/mobile/pubspec.yaml']);
  assert.equal(p.tagPrefix.prefix, 'mobile-v');
});

test('pubspec: build number increments, lockfile needs no refresh', () => {
  const d = repo({ 'pubspec.yaml': 'name: app\ndescription: x\npublish_to: none # app\nversion: 1.4.2+7\n\nenvironment:\n  sdk: ^3.0.0\n', 'pubspec.lock': 'packages: {}\n' });
  git(d, 'tag', '-a', 'v1.4.2', '-m', 'x');
  commit(d, 'feat: x');
  const p = plan(d);
  assert.equal(p.packages.selected[0].kind, 'app');
  assert.equal(p.lockfiles[0].refresh, false);
  const r = run(d, 'apply', '--version', '1.5.0', '--write');
  assert.equal(r.status, 0, r.out);
  assert.match(readFileSync(join(d, 'pubspec.yaml'), 'utf8'), /^version: 1\.5\.0\+8$/m);
  assert.match(r.json.edits[0].note, /build number 7 -> 8/);
});

test('Cargo workspace: [workspace.package] version is bumped, lockfile via cargo update --workspace', () => {
  const d = repo({
    'Cargo.toml': '[workspace]\nmembers = ["crates/*"]\n\n[workspace.package]\nversion = "0.3.1" # shared\nedition = "2021"\n',
    'crates/core/Cargo.toml': '[package]\nname = "core"\nversion.workspace = true\n\n[dependencies]\nserde = { version = "0.3.1" }\n',
    'Cargo.lock': 'version = 3\n',
  });
  git(d, 'tag', '-a', 'v0.3.1', '-m', 'x');
  commit(d, 'fix: x');
  const p = plan(d);
  assert.deepEqual(p.packages.selected.map((s) => [s.file, s.kind]), [['Cargo.toml', 'workspace-version']]);
  assert.equal(p.lockfiles[0].command, 'cargo update --workspace');
  writeFileSync(log, '');
  const r = run(d, 'apply', '--version', '0.3.2', '--write');
  assert.equal(r.status, 0, r.out);
  assert.equal(readFileSync(join(d, 'Cargo.toml'), 'utf8'), '[workspace]\nmembers = ["crates/*"]\n\n[workspace.package]\nversion = "0.3.2" # shared\nedition = "2021"\n');
  assert.match(readFileSync(log, 'utf8'), /cargo update --workspace/);
  assert.match(readFileSync(join(d, 'crates/core/Cargo.toml'), 'utf8'), /serde = \{ version = "0\.3\.1" \}/);
});

test('pyproject [project] version is edited by line', () => {
  const d = repo({ 'pyproject.toml': '[project]\nname = "x"\nversion = "1.0.0"\n\n[tool.other]\nversion = "1.0.0"\n' });
  git(d, 'tag', '-a', 'v1.0.0', '-m', 'x');
  commit(d, 'fix: x');
  assert.equal(run(d, 'apply', '--version', '1.0.1', '--write').status, 0);
  assert.equal(readFileSync(join(d, 'pyproject.toml'), 'utf8'), '[project]\nname = "x"\nversion = "1.0.1"\n\n[tool.other]\nversion = "1.0.0"\n');
});

// ---------- apply ----------
const npmRepo = (changelog = '# Changelog\n\n## Unreleased\n\n- Added a thing.\n\n## 1.2.0 (2026-01-01)\n\n- Old.\n') => {
  const d = repo({
    'package.json': '{\n\t"name": "a",\n\t"version": "1.2.0",\n\t"zeta": 1,\n\t"dependencies": { "b": { "version": "1.2.0" } },\n\t"alpha": true\n}\n',
    'package-lock.json': '{\n  "name": "a",\n  "version": "1.2.0"\n}\n',
    'CHANGELOG.md': changelog,
    'README.md': 'Install: npm i a@1.2.0\nNot this: 11.2.0 or 1.2.01\n',
  });
  git(d, 'tag', '-a', 'v1.2.0', '-m', 'x');
  commit(d, 'feat: x');
  return d;
};

test('dry run is the default and changes nothing', () => {
  const d = npmRepo();
  const head = git(d, 'rev-parse', 'HEAD');
  const r = run(d, 'apply', '--version', '1.3.0');
  assert.equal(r.status, 0, r.out);
  assert.equal(r.json.mode, 'dry-run');
  assert.equal(r.json.edits[0].after, '"version": "1.3.0",');
  assert.equal(git(d, 'status', '--porcelain'), '');
  assert.equal(git(d, 'rev-parse', 'HEAD'), head);
  assert.equal(git(d, 'tag', '--list', 'v1.3.0'), '');
});

test('write: format-preserving bump, lockfile refresh, changelog move, commit and annotated tag', () => {
  const d = npmRepo();
  writeFileSync(log, '');
  const r = run(d, 'apply', '--version', '1.3.0', '--write', '--date', '2026-02-03');
  assert.equal(r.status, 0, r.out);
  const diff = git(d, 'show', '--format=', '--unified=0', 'HEAD', '--', 'package.json');
  assert.deepEqual(diff.split('\n').filter((l) => /^[-+]\s/.test(l)), ['-\t"version": "1.2.0",', '+\t"version": "1.3.0",']);
  assert.match(readFileSync(log, 'utf8'), /npm install --package-lock-only --ignore-scripts/);
  assert.match(r.json.warnings[0], /package-lock\.json still says "version": "NEW"/);
  assert.match(git(d, 'show', '--stat', '--format=', 'HEAD'), /package-lock\.json/);
  const cl = readFileSync(join(d, 'CHANGELOG.md'), 'utf8');
  assert.equal(cl, '# Changelog\n\n## Unreleased\n\n## 1.3.0 (2026-02-03)\n\n- Added a thing.\n\n## 1.2.0 (2026-01-01)\n\n- Old.\n');
  assert.equal(git(d, 'log', '-1', '--format=%s'), 'chore(release): 1.3.0');
  assert.equal(git(d, 'cat-file', '-t', 'v1.3.0'), 'tag');
  assert.equal(git(d, 'status', '--porcelain'), '');
  assert.equal(r.json.pushed, false);
});

test('changelog: empty Unreleased refuses without --notes-file; notes file and undated style', () => {
  let d = npmRepo('# Changelog\n\n## Unreleased\n\n## 1.2.0\n\n- Old.\n');
  let r = run(d, 'apply', '--version', '1.3.0', '--write');
  assert.equal(r.status, 1);
  assert.match(r.json.blockers.join(' '), /Unreleased section is empty/);
  const notes = join(base, 'notes.md');
  writeFileSync(notes, '- New thing.\n');
  r = run(d, 'apply', '--version', '1.3.0', '--write', '--notes-file', notes);
  assert.equal(r.status, 0, r.out);
  assert.equal(readFileSync(join(d, 'CHANGELOG.md'), 'utf8'), '# Changelog\n\n## Unreleased\n\n## 1.3.0\n\n- New thing.\n\n## 1.2.0\n\n- Old.\n');
  d = npmRepo('# Changelog\n\n## 1.2.0\n\n- Old.\n');
  r = run(d, 'apply', '--version', '1.3.0', '--write', '--notes-file', notes);
  assert.equal(r.status, 0, r.out);
  assert.equal(readFileSync(join(d, 'CHANGELOG.md'), 'utf8'), '# Changelog\n\n## 1.3.0\n\n- New thing.\n\n## 1.2.0\n\n- Old.\n');
});

test("changelog: with no Unreleased section the entry goes above the newest release, below an upgrade or intro section", () => {
  const d = npmRepo("# Changelog\n\n## Upgrading from 0.x\n\nRe-run the installer.\n\n## 1.2.0\n\n- Old.\n");
  const notes = join(base, "notes-upgrade.md");
  writeFileSync(notes, "- New thing.\n");
  const r = run(d, "apply", "--version", "1.3.0", "--write", "--notes-file", notes);
  assert.equal(r.status, 0, r.out);
  assert.equal(readFileSync(join(d, "CHANGELOG.md"), "utf8"), "# Changelog\n\n## Upgrading from 0.x\n\nRe-run the installer.\n\n## 1.3.0\n\n- New thing.\n\n## 1.2.0\n\n- Old.\n");
});

test('refuses a dirty tree and an existing tag', () => {
  let d = npmRepo();
  writeFileSync(join(d, 'other.txt'), 'x');
  let r = run(d, 'apply', '--version', '1.3.0', '--write');
  assert.equal(r.status, 1);
  assert.match(r.json.blockers.join(' '), /outside the release files: other\.txt/);
  d = npmRepo();
  git(d, 'tag', '-a', 'v1.3.0', '-m', 'x', 'HEAD~1');
  r = run(d, 'apply', '--version', '1.3.0', '--write');
  assert.equal(r.status, 1);
  assert.match(r.json.blockers.join(' '), /tag v1\.3\.0 already exists/);
  r = run(d, 'apply', '--version', '1.1.0', '--write');
  assert.match(r.json.blockers.join(' '), /not greater/);
});

test('--include lets edited candidate files join the release commit', () => {
  const d = npmRepo();
  writeFileSync(join(d, 'README.md'), 'Install: npm i a@1.3.0\n');
  assert.equal(run(d, 'apply', '--version', '1.3.0', '--write').status, 1);
  const r = run(d, 'apply', '--version', '1.3.0', '--write', '--include', join(d, 'README.md'));
  assert.equal(r.status, 0, r.out);
  assert.match(git(d, 'show', '--stat', '--format=', 'HEAD'), /README\.md/);
});

test('hard-coded candidates: exact version only, changelog excluded, pinned install first', () => {
  const p = plan(npmRepo());
  const files = p.hardcodedCandidates.shown.map((c) => `${c.file}:${c.line}:${c.hint}`);
  assert.deepEqual(files, ['README.md:1:pinned install or reference', 'package.json:5:other field in a bumped manifest (dependency pin?)']);
});

test('failed check leaves edits uncommitted; re-run resumes; third run is a no-op', () => {
  const d = npmRepo();
  let r = run(d, 'apply', '--version', '1.3.0', '--write', '--check', 'exit 3');
  assert.equal(r.status, 1);
  assert.match(r.json.error, /check "exit 3" failed/);
  assert.match(r.json.leftState, /nothing committed/);
  assert.equal(git(d, 'tag', '--list', 'v1.3.0'), '');
  assert.match(readFileSync(join(d, 'package.json'), 'utf8'), /"version": "1\.3\.0"/);
  r = run(d, 'apply', '--version', '1.3.0', '--write', '--check', 'true');
  assert.equal(r.status, 0, r.out);
  assert.match(r.json.state, /resuming/);
  assert.match(readFileSync(join(d, 'CHANGELOG.md'), 'utf8'), /## Unreleased\n\n## 1\.3\.0 \(\d{4}-\d{2}-\d{2}\)\n\n- Added a thing\./);
  r = run(d, 'apply', '--version', '1.3.0', '--write');
  assert.equal(r.status, 0, r.out);
  assert.match(r.json.state, /already released/);
});

test('commit made but tag missing: re-run only tags', () => {
  const d = npmRepo();
  assert.equal(run(d, 'apply', '--version', '1.3.0', '--write').status, 0);
  git(d, 'tag', '-d', 'v1.3.0');
  const r = run(d, 'apply', '--version', '1.3.0', '--write');
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(r.json.done, ['tag']);
});

test('never pushes without --push; --push sends branch and tag', () => {
  const d = npmRepo();
  const remote = join(base, `remote${n++}.git`);
  execFileSync('git', ['init', '-q', '--bare', remote], { env });
  git(d, 'remote', 'add', 'origin', remote);
  git(d, 'push', '-q', 'origin', 'main');
  assert.equal(run(d, 'apply', '--version', '1.3.0', '--write').status, 0);
  assert.equal(git(remote, 'tag', '--list'), '');
  const r = run(d, 'apply', '--version', '1.3.0', '--write', '--push');
  assert.equal(r.status, 0, r.out);
  assert.equal(git(remote, 'tag', '--list'), 'v1.3.0');
  assert.equal(git(remote, 'log', '-1', '--format=%s', 'main'), 'chore(release): 1.3.0');
});

test('missing lockfile tool blocks before any edit', (t) => {
  const d = repo({ 'package.json': pkg('a', '1.2.0'), 'pnpm-lock.yaml': "lockfileVersion: '9.0'\n" });
  git(d, 'tag', '-a', 'v1.2.0', '-m', 'x');
  commit(d, 'fix: x');
  const PATH = `${dirname(process.execPath)}:/usr/bin:/bin`;
  if (spawnSync('sh', ['-c', 'command -v pnpm'], { env: { PATH } }).status === 0) return t.skip('pnpm is on the minimal PATH');
  const r = spawnSync(process.execPath, [SCRIPT, 'apply', '--version', '1.2.1', '--write'], { cwd: d, env: { ...env, PATH }, encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /not on PATH: pnpm/);
  assert.equal(git(d, 'status', '--porcelain'), '');
});

test('independent versioning: per-package tags and path-limited commits', () => {
  const d = repo({
    'package.json': pkg('root', '0.0.0', { private: true, workspaces: ['packages/*'] }),
    'packages/a/package.json': pkg('a', '1.0.0'),
    'packages/b/package.json': pkg('b', '2.0.0'),
    '.release.json': '{"versioning":"independent"}\n',
  });
  git(d, 'tag', '-a', 'a@1.0.0', '-m', 'a');
  git(d, 'tag', '-a', 'b@2.0.0', '-m', 'b');
  commit(d, 'feat(a): new', { 'packages/a/x.js': '1' });
  commit(d, 'fix(b): bug', { 'packages/b/x.js': '1' });
  const p = plan(d);
  assert.equal(p.versioning.needsDecision, false);
  const byPkg = Object.fromEntries(p.release.map((r) => [r.package, r.bump.suggested]));
  assert.deepEqual(byPkg, { 'packages/a': '1.1.0', 'packages/b': '2.0.1' });
  assert.equal(run(d, 'apply', '--version', '1.1.0', '--write').status, 1);
  const r = run(d, 'apply', '--version', '1.1.0', '--package', 'packages/a', '--write');
  assert.equal(r.status, 0, r.out);
  assert.equal(r.json.tag, 'a@1.1.0');
  assert.equal(git(d, 'log', '-1', '--format=%s'), 'chore(release): a@1.1.0');
  assert.match(readFileSync(join(d, 'packages/b/package.json'), 'utf8'), /"version": "2\.0\.0"/);
});
