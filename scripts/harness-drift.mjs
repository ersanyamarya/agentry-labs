#!/usr/bin/env node
// Compares cli/packages/core/src/harnesses.ts with the agent table of vercel-labs/skills and prints what is new, gone or
// changed there. It reads that file as text and never runs it. Exit 1 when something differs.
// Usage: node scripts/harness-drift.mjs [path-or-url of definitions.ts]

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const UPSTREAM = 'https://raw.githubusercontent.com/vercel-labs/skills/main/src/agents/definitions.ts';
const OURS = join(dirname(fileURLToPath(import.meta.url)), '../cli/packages/core/src/harnesses.ts');
// Project-only entries, the placeholder, and the CLI that agentry lists with the Antigravity app.
const SKIPPED = new Set(['eve', 'replit', 'promptscript', 'universal', 'antigravity-cli']);

// { id: skill folder }; null when the folder is worked out in code.
export const upstreamTable = (text) =>
  Object.fromEntries(
    [...text.matchAll(/\n {2}'?([a-z0-9-]+)'?: \{\n([\s\S]*?)\n {2}\},/g)]
      .filter(([, id, body]) => body.includes('displayName:') && !SKIPPED.has(id))
      .map(([, id, body]) => [id, body.match(/globalSkillsDir: '([^']+)'/)?.[1] ?? null]),
  );

export const compare = (theirs, ours) => [
  ...Object.keys(theirs).filter((id) => !(id in ours)).map((id) => `new: ${id} (${theirs[id] ?? 'folder set in code'})`),
  ...Object.keys(ours).filter((id) => !(id in theirs)).map((id) => `gone: ${id}`),
  ...Object.keys(ours)
    .filter((id) => theirs[id] && !ours[id].includes(`~/${theirs[id]}`))
    .map((id) => `changed: ${id} reads ~/${theirs[id]}`),
];

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const from = process.argv[2] ?? UPSTREAM;
  let text;
  if (from.startsWith('http')) {
    const response = await fetch(from);
    if (!response.ok) {
      console.error(`${from}: HTTP ${response.status}`);
      process.exit(2);
    }
    text = await response.text();
  } else {
    text = readFileSync(from, 'utf8');
  }
  const theirs = upstreamTable(text);
  if (Object.keys(theirs).length < 20) {
    console.error('Could not read the upstream table; its format may have changed.');
    process.exit(2);
  }
  const { HARNESSES } = await import(OURS);
  const lines = compare(theirs, Object.fromEntries(HARNESSES.map(({ id, skills }) => [id, skills])));
  console.log(lines.length > 0 ? lines.join('\n') : `No differences (${Object.keys(theirs).length} upstream agents).`);
  process.exitCode = lines.length > 0 ? 1 : 0;
}
