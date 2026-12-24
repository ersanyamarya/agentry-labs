// Tests skills/android-signing-backup/assets/signing.sh on throwaway projects with throwaway keys and a throwaway HOME.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '../../skills/android-signing-backup/assets/signing.sh');
const base = realpathSync(mkdtempSync(join(tmpdir(), 'signing-skill-')));
after(() => rmSync(base, { recursive: true, force: true }));
// macOS has a keytool stub that fails without Java, so run it.
const skip = spawnSync('keytool', ['-help']).status === 0 ? false : 'needs a JDK (keytool)';

let n = 0;
const project = (files, ignore) => {
  const root = join(base, `my app ${n++}`); // a space, on purpose
  const home = join(root, 'home');
  const dir = join(root, 'repo');
  mkdirSync(home, { recursive: true });
  const env = { ...process.env, HOME: home, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
  for (const [f, body] of Object.entries({ ...files, '.gitignore': ignore })) {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    writeFileSync(join(dir, f), body);
  }
  execFileSync('git', ['init', '-q'], { cwd: dir, env });
  const run = (...args) => {
    const r = spawnSync('bash', [SCRIPT, ...args, '--project', dir], { cwd: dir, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return { status: r.status, out: r.stdout + r.stderr };
  };
  const ok = (...args) => {
    const r = run(...args);
    assert.equal(r.status, 0, r.out);
    return r.out;
  };
  const fails = (match, ...args) => {
    const r = run(...args);
    assert.notEqual(r.status, 0, r.out);
    assert.match(r.out, match);
  };
  return { dir, env, fails, home, ok };
};
const native = (ignore = 'keystore.properties\n/signing-backup/\n') =>
  project(
    {
      'app/build.gradle.kts': 'val p = rootProject.file("keystore.properties")\nandroid {\n  defaultConfig {\n    applicationId = "a.b"\n  }\n}\n',
      'settings.gradle.kts': '',
    },
    ignore,
  );
const zips = (dir) => readdirSync(join(dir, 'signing-backup')).filter((f) => f.endsWith('.zip'));

test('create, back up, restore and check a native app, without showing the password', { skip }, () => {
  const { dir, env, fails, home, ok } = native();
  const props = join(dir, 'keystore.properties');
  const key = join(home, 'keys/repo-release.jks');
  const out = ok('create', '--name', 'Zoe, "Q" + Co=1; \\x', '--email', 'a@example.com', '--city', 'Berlin', '--country', 'de');
  const saved = readFileSync(props, 'utf8');
  assert.ok(!out.includes(/storePassword=(.*)/.exec(saved)[1]), 'the password was printed');
  const bytes = readFileSync(key);
  assert.equal(zips(dir).length, 1);
  assert.match(ok('check'), /native Android[\s\S]*up to date/);
  assert.doesNotMatch(execFileSync('git', ['status', '--short', '-uall'], { cwd: dir, env, encoding: 'utf8' }), /jks|zip|properties/);

  rmSync(props);
  rmSync(key);
  ok('restore');
  assert.equal(readFileSync(props, 'utf8'), saved);
  assert.deepEqual(readFileSync(key), bytes);

  fails(/already has a signing key/, 'create', '--name', 'B');
  appendFileSync(props, '# edit\n');
  fails(/differs from the current files/, 'check');
  fails(/nothing was restored/, 'restore');
  assert.match(readFileSync(props, 'utf8'), /# edit/);
  ok('restore', '--force');
  assert.equal(readFileSync(props, 'utf8'), saved);
  const kept = readdirSync(join(dir, 'signing-backup')).find((f) => f.startsWith('replaced-'));
  assert.match(readFileSync(join(dir, 'signing-backup', kept, 'keystore.properties'), 'utf8'), /# edit/);
});

test('moves the key to ~/keys when the old folder does not exist', { skip }, () => {
  const { dir, home, ok } = native();
  const old = join(base, `other computer ${n}`);
  ok('create', '--name', 'A', '--key-dir', old);
  rmSync(old, { recursive: true });
  rmSync(join(dir, 'keystore.properties'));
  ok('restore');
  assert.ok(existsSync(join(home, 'keys/repo-release.jks')));
  assert.match(readFileSync(join(dir, 'keystore.properties'), 'utf8'), /^storeFile=.*\/home\/keys\/repo-release\.jks$/m);
  assert.match(ok('check'), /up to date/); // only the key's folder changed
});

test('Flutter: key in the app module, CRLF file, separate key password', { skip }, () => {
  const { dir, fails, ok } = project(
    {
      'android/app/build.gradle': "def f = rootProject.file('key.properties')\ndef l = rootProject.file('local.properties')\nandroid { defaultConfig {\n  applicationId \"a.c\"\n}}\n",
      'android/key.properties': 'storePassword=storepw1\r\nkeyPassword=keypass2\r\nkeyAlias=up\r\nstoreFile=up.jks\r\n',
      'android/settings.gradle': '',
      'pubspec.yaml': 'dependencies:\n  flutter:\n    sdk: flutter\n',
    },
    '/signing-backup/\nkey.properties\n',
  );
  const key = join(dir, 'android/app/up.jks');
  execFileSync('keytool', ['-genkeypair', '-keystore', key, '-storetype', 'JKS', '-alias', 'up', '-storepass', 'storepw1', '-keypass', 'keypass2', '-keyalg', 'RSA', '-dname', 'CN=T'], { stdio: 'ignore' });
  fails(/does not ignore .*up\.jks/, 'backup');
  appendFileSync(join(dir, '.gitignore'), '*.jks\n');
  ok('backup');
  assert.match(ok('check'), /\(Flutter\)/);
  rmSync(key);
  ok('restore');
  assert.ok(existsSync(key));
  writeFileSync(join(dir, 'android/key.properties'), 'storePassword=storepw1\nkeyPassword=wrong12\nkeyAlias=up\nstoreFile=up.jks\n');
  fails(/key password does not open/, 'backup');
});

test('refuses unsafe or wrong input', { skip }, () => {
  const open = native('');
  open.fails(/does not ignore/, 'create', '--name', 'A');
  assert.ok(!existsSync(join(open.home, 'keys')));
  const { dir, fails } = native();
  fails(/--name is required/, 'create');
  fails(/two-letter/, 'create', '--name', 'A', '--country', 'Germany');
  fails(/unknown command/, 'frob');
  writeFileSync(join(dir, 'bad.zip'), 'junk');
  fails(/cannot read/, 'restore', join(dir, 'bad.zip'));
  project({ 'package.json': '{}' }, '').fails(/no Flutter or native Android/, 'check');
});
