import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compare, upstreamTable } from '../harness-drift.mjs';

const TEXT = `const specs = {
  codex: {
    displayName: 'Codex',
    globalSkillsDir: '.agents/skills',
  },
  'new-one': {
    displayName: 'New',
    globalSkillsDir: ({ home }) => join(home, 'x'),
  },
  moved: {
    displayName: 'Moved',
    globalSkillsDir: '.new/skills',
  },
  universal: {
    displayName: 'Universal',
  },
};`;

test('reads ids and skill folders as text, without the skipped entries', () => {
  assert.deepEqual(upstreamTable(TEXT), { codex: '.agents/skills', 'new-one': null, moved: '.new/skills' });
});

test('prints what is new, gone and changed', () => {
  const ours = { codex: ['~/.agents/skills'], moved: ['~/.old/skills'], old: [] };
  assert.deepEqual(compare(upstreamTable(TEXT), ours), [
    'new: new-one (folder set in code)',
    'gone: old',
    'changed: moved reads ~/.new/skills',
  ]);
  assert.deepEqual(compare({ codex: '.agents/skills' }, { codex: ['~/.agents/skills'] }), []);
});
