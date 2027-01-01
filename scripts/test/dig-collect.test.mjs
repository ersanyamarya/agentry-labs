// collect.mjs of the dig skill, against a fake `ardia` so no browser is needed.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../skills/dig/scripts/collect.mjs');

const day = (ago) => new Date(Date.now() - ago * 86_400_000).toISOString();
const xUrl = (ago) => `https://x.com/a/status/${(BigInt(Date.parse(day(ago))) - 1288834974657n) << 22n}`;

function setup(result) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dig-test-'));
  const dir = path.join(tmp, 'research');
  const bin = path.join(tmp, 'ardia');
  // Writes the canned result to the --out file and records the script it was given.
  fs.writeFileSync(
    bin,
    `#!/usr/bin/env node
const fs = require('node:fs');
const out = process.argv[process.argv.indexOf('--out') + 1];
fs.writeFileSync(${JSON.stringify(path.join(tmp, 'script.js'))}, fs.readFileSync(0));
fs.writeFileSync(out, ${JSON.stringify(JSON.stringify(result ?? {}))});
`,
    { mode: 0o755 },
  );
  const run = (...args) =>
    spawnSync(process.execPath, [script, ...args], {
      encoding: 'utf8',
      env: { ...process.env, DIG_RESEARCH_DIR: dir, ARDIA_BIN: bin },
    });
  const read = (file) => fs.readFileSync(path.join(dir, file), 'utf8');
  return { tmp, dir, run, read };
}

const results = {
  reddit: {
    items: [
      { url: 'https://reddit.test/keep', title: 'Kept', score: '12', date: day(2), comments: [{ author: 'c', score: 3, text: 'a comment' }] },
      { url: 'https://reddit.test/low', title: 'Low', score: '4', date: day(2) },
      { url: 'https://reddit.test/old', title: 'Old', score: '99', date: day(40) },
    ],
  },
  x: {
    items: [
      { url: xUrl(3), title: 'Fresh tweet', author: 'a', score: '1,200' },
      { url: xUrl(45), title: 'Stale tweet', author: 'a', score: '50' },
    ],
  },
  youtube: {
    items: [
      { url: 'https://youtu.test/1', title: 'Fresh video', score: '2.5K', age: '2w ago' },
      { url: 'https://youtu.test/2', title: 'Old video', score: '2M', age: '2mo ago' },
      { url: 'https://youtu.test/3', title: 'Tiny video', score: '40', age: '1d ago' },
    ],
  },
  web: { items: [], page: 'blocked by network security' },
};

test('keeps recent, engaged posts and says why a source is empty', () => {
  const { run, read } = setup(results);
  const out = run('Rust language');
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /web: nothing collected \(no results on the page: blocked/);
  const reddit = read('rust-language/rust-language-raw-reddit.md');
  assert.match(reddit, /## Kept/);
  assert.match(reddit, /> c \(3\): a comment/);
  assert.doesNotMatch(reddit, /## Low|## Old/);
  const x = read('rust-language/rust-language-raw-x.md');
  assert.match(x, /1200 likes, by a/);
  assert.doesNotMatch(x, /Stale tweet/);
  const youtube = read('rust-language/rust-language-raw-youtube.md');
  assert.match(youtube, /2500 views/);
  assert.doesNotMatch(youtube, /Old video|Tiny video/);
});

test('a rerun keeps the brief the model wrote', () => {
  const { dir, run, read } = setup(results);
  run('rust');
  fs.writeFileSync(path.join(dir, 'rust/rust-summary.md'), 'my brief');
  run('rust');
  assert.equal(read('rust/rust-summary.md'), 'my brief');
});

test('--sources limits the search, in both spellings', () => {
  for (const args of [['--sources', 'reddit'], ['--sources=reddit']]) {
    const { tmp, run } = setup(results);
    assert.equal(run('rust', ...args).status, 0);
    const sent = fs.readFileSync(path.join(tmp, 'script.js'), 'utf8');
    assert.match(sent, /reddit\.com\/search/);
    assert.doesNotMatch(sent, /x\.com\/search|youtube\.com\/results/);
  }
});

test('bad input fails without searching or writing', () => {
  const { dir, run } = setup(results);
  for (const args of [['x', '--sources', 'bogus'], ['x', '--sources'], ['x', '--review'], ['two', 'words'], ['!!!'], []]) {
    const out = run(...args);
    assert.equal(out.status, 1, args.join(' '));
    assert.doesNotMatch(out.stderr, /TypeError/);
  }
  assert.equal(fs.existsSync(dir), false);
});

test('non-Latin and symbol topics get their own folder', () => {
  const { dir, run } = setup(results);
  for (const topic of ['हिन्दी', 'C', 'C++', 'C#']) run(topic);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['c', 'c-plus-plus', 'c-sharp', 'हिन्दी'].sort());
});

test('exits 1 when nothing is collected', () => {
  const { run } = setup({});
  assert.equal(run('rust').status, 1);
});

test('lists, searches, deletes and cleans only research folders', () => {
  const { dir, run } = setup(results);
  run('rust');
  run('python', '--sources', 'x');
  fs.mkdirSync(path.join(dir, 'unrelated'));
  fs.writeFileSync(path.join(dir, 'unrelated/keep.txt'), 'x');

  assert.match(run('list').stdout, /python.*\n.*rust/);
  assert.match(run('search', 'library', 'rust').stdout, /^- rust /);
  assert.match(run('search', 'my', 'library', '--source', 'reddit', 'kept').stdout, /^- rust /);
  assert.match(run('search', 'nothinglikethis').stdout, /No saved research/);

  assert.equal(run('delete', 'python').status, 1);
  assert.equal(run('delete', 'python', '--yes').status, 0);
  run('cleanup', '--all');
  assert.equal(fs.existsSync(path.join(dir, 'rust')), true);
  run('cleanup', '--all', '--yes');
  assert.deepEqual(fs.readdirSync(dir), ['unrelated']);
});
