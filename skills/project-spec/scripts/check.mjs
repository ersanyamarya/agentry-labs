#!/usr/bin/env node
// Checks the folder before the interview and the written docs after it. Prints JSON; changes nothing.
// Usage: node check.mjs folder [dir]   is this a new project, and do the docs exist already?
//        node check.mjs docs [dir]     are docs/Product.md and docs/Brand.md complete? Exit 1 on a problem.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { buildTokens, findBlock, renderBlock, START } from './tokens.mjs';

const [mode, dir = '.', ...rest] = process.argv.slice(2);
if (!['folder', 'docs'].includes(mode) || rest.length || !existsSync(dir)) {
  console.error('Usage: node check.mjs folder|docs [dir]');
  process.exit(1);
}

const PRODUCT = 'docs/Product.md';
const BRAND = 'docs/Brand.md';
const read = (file) => (existsSync(join(dir, file)) ? readFileSync(join(dir, file), 'utf8') : null);

const folder = () => {
  const SKIP = new Set(['node_modules', 'vendor', 'target', 'build', 'dist', 'docs']);
  const MANIFESTS = new Set(['package.json', 'Cargo.toml', 'pyproject.toml', 'requirements.txt', 'go.mod', 'pubspec.yaml', 'Gemfile', 'composer.json', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'Package.swift', 'CMakeLists.txt', 'mix.exs', 'deno.json']);
  const CODE = new Set('.js .mjs .cjs .jsx .ts .tsx .vue .svelte .astro .py .rb .php .go .rs .java .kt .swift .dart .c .cc .cpp .h .m .cs .fs .ex .exs .scala .clj .lua .zig .sh .sql .html .css .scss .ipynb'.split(' '));
  const found = [];
  const walk = (at, depth) => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      if (found.length >= 10) return;
      if (entry.name.startsWith('.') || SKIP.has(entry.name)) continue;
      const path = join(at, entry.name);
      if (entry.isDirectory()) {
        if (depth < 5) walk(path, depth + 1);
      } else if (MANIFESTS.has(entry.name) || CODE.has(extname(entry.name))) found.push(relative(dir, path));
    }
  };
  walk(dir, 0);
  return { newProject: found.length === 0, codeFiles: found, existingDocs: [PRODUCT, BRAND].filter((f) => read(f) !== null) };
};

const sections = (text) => {
  const map = new Map();
  let name;
  for (const line of text.split(/\r?\n/)) {
    const heading = /^## (.+?)\s*$/.exec(line)?.[1];
    if (heading) map.set((name = heading), '');
    else if (name) map.set(name, `${map.get(name)}${line}\n`);
  }
  return map;
};

const REQUIRED = {
  [PRODUCT]: ['Overview', 'Users', 'v1 scope and user flows', 'Non-goals', 'Architecture', 'Technical decisions', 'Constraints and edge cases', 'Acceptance criteria', 'Open questions'],
  [BRAND]: ['Identity', 'Tokens', 'Logo', 'Typography', 'Voice', 'Interface'],
};

const checkFile = (file, text) => {
  const problems = [];
  const body = sections(text);
  for (const name of REQUIRED[file]) {
    if (!body.has(name)) problems.push(`${file}: missing section "## ${name}"`);
    else if (!body.get(name).trim()) problems.push(`${file}: section "${name}" is empty`);
  }
  text.split(/\r?\n/).forEach((line, i) => {
    if (/\{\{.*?\}\}|\bTBD\b|\bTODO\b/.test(line)) problems.push(`${file}:${i + 1}: unfilled text: ${line.trim().slice(0, 80)}`);
  });
  if (file === PRODUCT) {
    if (!/^\s*- \S/m.test(body.get('Non-goals') ?? '')) problems.push(`${file}: "Non-goals" needs at least one bullet`);
    if (!/^\s*- \[ \] \S/m.test(body.get('Acceptance criteria') ?? '')) problems.push(`${file}: "Acceptance criteria" needs "- [ ]" items`);
    const rows = (body.get('Technical decisions') ?? '').split('\n').filter((line) => line.trim().startsWith('|')).slice(2);
    const complete = (row) => row.trim().replace(/^\||\|$/g, '').split('|').filter((cell) => cell.trim()).length >= 3;
    if (!rows.length || !rows.every(complete)) problems.push(`${file}: "Technical decisions" needs a table with choice, why and rejected filled in every row`);
  } else {
    problems.push(...checkTokens(file, text));
    for (const [, link] of (body.get('Logo') ?? '').matchAll(/\]\((?!https?:)([^)\s]+)\)/g)) {
      if (!existsSync(join(dir, 'docs', link))) problems.push(`${file}: the Logo section links to ${link}, which does not exist`);
    }
  }
  return problems;
};

const checkTokens = (file, text) => {
  const block = findBlock(text);
  if (!block) return [`${file}: token block is missing; run tokens.mjs --write`];
  const current = text.slice(...block);
  try {
    const settings = JSON.parse(current.slice(START.length, current.indexOf('-->')));
    return renderBlock(buildTokens(settings)) === current.replaceAll('\r\n', '\n') ? [] : [`${file}: token block was edited by hand; run tokens.mjs --write again`];
  } catch {
    return [`${file}: token block was not filled; run tokens.mjs --write`];
  }
};

const docs = () => {
  const [product, brand] = [read(PRODUCT), read(BRAND)];
  const problems = [
    ...(product === null ? [`${PRODUCT} does not exist`] : checkFile(PRODUCT, product)),
    ...(brand === null ? [] : checkFile(BRAND, brand)),
  ];
  return { ok: problems.length === 0, brand: brand !== null, problems };
};

const result = mode === 'folder' ? folder() : docs();
console.log(JSON.stringify(result, null, 2));
if (result.ok === false) process.exit(1);
