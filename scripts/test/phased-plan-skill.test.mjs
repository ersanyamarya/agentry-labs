// Tests the batch, serial and effort rules in skills/phased-plan/scripts/check-plan.mjs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '../../skills/phased-plan/scripts/check-plan.mjs');
const base = mkdtempSync(join(tmpdir(), 'phased-plan-'));
after(() => rmSync(base, { recursive: true, force: true }));

const phase = (n, rows) =>
  `## Phase ${n}: Work\n\n**Value:** v\n**Done when:** d\n\n| Done | Task | Model |\n|---|---|---|\n${rows
    .map(([task, model]) => `| [ ] | ${task} | ${model} |`)
    .join('\n')}\n`;
const check = (phases, ...args) => {
  const file = join(base, 'plan.md');
  writeFileSync(file, `# P\n\n## How to use this plan\n\n${phases.map((r, i) => phase(i, r)).join('\n')}\n## Decisions log\n`);
  const r = spawnSync(process.execPath, [SCRIPT, file, ...args], { encoding: 'utf8' });
  return { status: r.status, errors: JSON.parse(r.stdout).errors };
};
const POOLS = ['--models', 'free/auto,haiku,gemini-helium-low,sonnet,opus', '--serial', 'free/auto'];

test('a plan without batches passes', () => {
  assert.deepEqual(check([[['Do it', 'SMALL']]]), { status: 0, errors: [] });
});

test('a mixed batch with disjoint files passes', () => {
  const rows = [
    ['[batch A] One. Files: `src/a.mjs`', 'free/auto'],
    ['[batch A] Two. Files: `src/b.mjs`, `test/b.test.mjs` (new)', 'gemini-helium-low'],
    ['[batch B] Three. Files: `src/c.mjs`', 'free/auto'],
  ];
  assert.deepEqual(check([rows], ...POOLS), { status: 0, errors: [] });
});

test('shared files, a folder over a file, and a missing list fail', () => {
  const same = check([[['[batch A] One. Files: `./src/a.mjs`', 'MID'], ['[batch a] Two. Files: `src/a.mjs`', 'MID']]]);
  assert.equal(same.status, 1);
  assert.match(same.errors[0], /batch A shares "src\/a\.mjs"/);
  const folder = check([[['[batch A] One. Files: `src/`', 'MID'], ['[batch A] Two. Files: `src/a.mjs`', 'MID']]]);
  assert.match(folder.errors[0], /shares/);
  assert.match(check([[['[batch A] Edit `src/a.mjs`', 'MID']]]).errors[0], /no "Files:" list/);
});

test('the same batch letter in another phase is a separate batch', () => {
  const row = ['[batch A] One. Files: `src/a.mjs`', 'free/auto'];
  assert.deepEqual(check([[row], [row]], ...POOLS).errors, []);
});

test('two serial rows in one batch fail, and an unknown serial model is reported', () => {
  const rows = [['[batch A] One. Files: `a.md`', 'free/auto'], ['[batch A] Two. Files: `b.md`', 'free/auto']];
  assert.match(check([rows], ...POOLS).errors[0], /one at a time/);
  assert.match(check([[['Do it', 'MID']]], '--serial', 'nope').errors[0], /not in --models/);
});

test('agy models above medium effort fail; provider-prefixed models do not', () => {
  const models = ['--models', 'gemini-helium-high,google/gemini-helium-high,opus'];
  const { errors } = check([[['One', 'gemini-helium-high'], ['Two', 'google/gemini-helium-high']]], ...models);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /above medium effort/);
});
