// Tests skills/project-spec/scripts: the colour maths, the token block, and the folder and docs checks.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildTokens, contrast, hexToHsb, hsbToHex } from '../../skills/project-spec/scripts/tokens.mjs';

const SKILL = join(dirname(fileURLToPath(import.meta.url)), '../../skills/project-spec');
const base = mkdtempSync(join(tmpdir(), 'project-spec-'));
after(() => rmSync(base, { recursive: true, force: true }));

let n = 0;
const project = (files = {}) => {
  const dir = join(base, `p${n++}`);
  mkdirSync(dir);
  for (const [file, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), body);
  }
  return dir;
};
const run = (script, ...args) => spawnSync(process.execPath, [join(SKILL, 'scripts', script), ...args], { encoding: 'utf8' });
const check = (mode, dir) => JSON.parse(run('check.mjs', mode, dir).stdout);
const template = (name) => readFileSync(join(SKILL, 'assets', `${name}.template.md`), 'utf8').replace(/\{\{.*?\}\}/g, 'filled');

test('the golden-angle rule: a green at hue 155 gives an orange at 17.5', () => {
  const { brand } = buildTokens({ main: '155,80,60' });
  assert.deepEqual(brand.main, { hex: '#1f9966', hsb: [155, 80, 60] });
  assert.deepEqual(brand.accent, { hex: '#f26930', hsb: [17.5, 80, 95] });
  assert.deepEqual(brand.light.hsb, [155, 30.6, 81]);
  assert.deepEqual(brand.dark.hsb, [155, 80, 22.9]);
});

test('a negative hue wraps', () => {
  assert.equal(buildTokens({ main: '40,80,60' }).brand.accent.hsb[0], 262.5);
});

test('hex survives a round trip through HSB', () => {
  for (const hex of ['#000000', '#ffffff', '#1f9966', '#d92b2b', '#853dcc', '#757980', '#0102fe']) {
    assert.equal(hsbToHex(hexToHsb(hex)), hex);
  }
  assert.equal(contrast('#000000', '#ffffff'), 21);
});

test('every text token is readable for any Main', () => {
  for (let h = 0; h < 360; h += 5) {
    for (const s of [10, 45, 80, 100]) {
      for (const b of [10, 50, 95]) {
        const t = buildTokens({ main: `${h},${s},${b}` });
        const at = `${h},${s},${b}`;
        for (const [name, on] of Object.entries(t.on)) {
          assert.ok(contrast(on.hex, t.brand[name.slice(3)].hex) >= 4.5, `${name} at ${at}`);
        }
        for (const [mode, set] of Object.entries(t.modes)) {
          for (const name of ['text', 'text-muted', 'accent-text', 'success', 'warning', 'error']) {
            for (const bg of ['background', 'surface']) {
              assert.ok(contrast(set[name].hex, set[bg].hex) >= 4.5, `${name} on ${mode} ${bg} at ${at}`);
            }
          }
        }
      }
    }
  }
});

test('a status colour moves away from the Accent, or warns', () => {
  const apart = (a, b) => Math.min((a - b + 360) % 360, (b - a + 360) % 360);
  for (let h = 0; h < 360; h += 1) {
    const t = buildTokens({ main: `${h},80,60` });
    for (const name of ['success', 'warning', 'error']) {
      const clear = apart(t.modes.light[name].hsb[0], t.brand.accent.hsb[0]) >= 25;
      assert.equal(clear, !t.warnings.some((w) => w.startsWith(`${name} looks`)), `${name} at ${h}`);
    }
  }
});

test('a grey Main needs an accent hue, and bad input is refused', () => {
  assert.match(run('tokens.mjs', '--main', '#757575').stderr, /--accent-hue/);
  assert.equal(buildTokens({ main: '#757575', accentHue: 220 }).brand.accent.hsb[0], 220);
  for (const args of [['--main', 'greenish'], ['--main', '155,,60'], ['--main', '400,80,60'], ['--main', '#1f9966', '--type-base', 'x'], []]) {
    assert.equal(run('tokens.mjs', ...args).status, 1, args.join(' '));
  }
});

test('--write fills Brand.md, again on a new colour, and check.mjs docs passes', () => {
  const dir = project({ 'docs/Product.md': template('Product'), 'docs/Brand.md': template('Brand') });
  const brand = join(dir, 'docs/Brand.md');
  assert.match(check('docs', dir).problems.join(), /not filled/);
  assert.equal(run('tokens.mjs', '--main', '#1f9966', '--write', brand).status, 0);
  assert.deepEqual(check('docs', dir), { ok: true, brand: true, problems: [] });
  assert.equal(run('tokens.mjs', '--main', '#2e6be6', '--write', brand).status, 0);
  const text = readFileSync(brand, 'utf8');
  assert.ok(text.includes('#2e6be6') && !text.includes('#1f9966') && text.includes('## Typography'));
  assert.equal(check('docs', dir).ok, true);
  writeFileSync(brand, text.replace('| `accent` | `#', '| `accent` | `#0'));
  assert.match(check('docs', dir).problems.join(), /edited by hand/);
});

test('check.mjs docs reports unfilled text, missing sections and missing files', () => {
  const raw = readFileSync(join(SKILL, 'assets/Product.template.md'), 'utf8');
  assert.match(check('docs', project({ 'docs/Product.md': raw })).problems.join(), /unfilled text/);
  const noGoals = template('Product').replace(/## Non-goals[\s\S]*?(?=## Arch)/, '');
  assert.match(check('docs', project({ 'docs/Product.md': noGoals })).problems.join(), /missing section "## Non-goals"/);
  for (const row of ['', '| Postgres | | MongoDB |\n']) {
    const decisions = template('Product').replace('| filled | filled | filled |\n', row);
    assert.match(check('docs', project({ 'docs/Product.md': decisions })).problems.join(), /"Technical decisions" needs/);
  }
  assert.equal(run('check.mjs', 'docs', project()).status, 1);
  assert.deepEqual(check('docs', project({ 'docs/Product.md': template('Product') })), { ok: true, brand: false, problems: [] });
});

test('check.mjs folder tells a new project from one with code', () => {
  assert.deepEqual(check('folder', project({ 'README.md': '', 'LICENSE': '', '.gitignore': '' })), { newProject: true, codeFiles: [], existingDocs: [] });
  const existing = check('folder', project({ 'package.json': '{}', 'src/index.ts': '', 'node_modules/x/index.js': '', 'docs/Brand.md': '' }));
  assert.equal(existing.newProject, false);
  assert.deepEqual(existing.codeFiles.sort(), ['package.json', 'src/index.ts']);
  assert.deepEqual(existing.existingDocs, ['docs/Brand.md']);
});

test('the scripts run through a symlinked skill folder', () => {
  const link = join(base, 'linked');
  symlinkSync(SKILL, link);
  const out = spawnSync(process.execPath, [join(link, 'scripts/tokens.mjs'), '--main', '#1f9966'], { encoding: 'utf8' });
  assert.equal(JSON.parse(out.stdout).brand.main.hex, '#1f9966');
});
