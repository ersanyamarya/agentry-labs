#!/usr/bin/env node
// Fetch the SaveMySlop compliance checklist, parse it, and list or detail the checks that apply.
// Usage:
//   node checklist.mjs fetch --out <file.json> [--url <url>] [--from-md <file.md>]
//   node checklist.mjs list <file.json> [--applies "Payments,AI features"] [--severity High]
//   node checklist.mjs show <file.json> (--section N | --ids T1,S2) [--applies ...] [--full]
import fs from 'node:fs';
import { parseArgs } from 'node:util';

const DEFAULT_URL = 'https://savemyslop.tech15apps.workers.dev/check.md';
const EVERY = 'Every app';
const SEVERITY_ORDER = { High: 0, Medium: 1, Low: 2 };

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string' },
    url: { type: 'string', default: DEFAULT_URL },
    'from-md': { type: 'string' },
    applies: { type: 'string' },
    severity: { type: 'string' },
    section: { type: 'string' },
    ids: { type: 'string' },
    full: { type: 'boolean', default: false },
  },
});

const [mode, file] = positionals;
const fail = (msg) => {
  console.error(msg);
  process.exit(1);
};

const FIELDS = {
  'Applies to': 'applies',
  'Look for': 'look',
  'Why it matters': 'why',
  Fix: 'fix',
  Source: 'source',
};

function parse(md) {
  const reviewed = md.match(/Last reviewed ([^.]+)\./)?.[1] ?? 'unknown';
  const checks = [];
  let section = null;
  let cur = null;
  for (const line of md.split('\n')) {
    const sec = line.match(/^### (\d+)\. (.+)$/);
    if (sec) {
      section = { n: Number(sec[1]), title: sec[2].trim() };
      cur = null;
      continue;
    }
    const head = line.match(/^#### (\S+) · (.+?) \((High|Medium|Low)\)\s*$/);
    if (head) {
      cur = { id: head[1], title: head[2], severity: head[3], section: section?.n ?? 0, sectionTitle: section?.title ?? '', applies: [] };
      checks.push(cur);
      continue;
    }
    const field = cur && line.match(/^- \*\*([^:*]+):\*\* ?(.*)$/);
    if (field && FIELDS[field[1]]) {
      const key = FIELDS[field[1]];
      cur[key] = key === 'applies' ? field[2].split(' · ').map((s) => s.trim()) : field[2].trim();
    }
  }
  return { reviewed, checks };
}

async function load(url) {
  const res = await fetch(url, { headers: { 'user-agent': 'compliance-audit-skill' } });
  if (!res.ok) fail(`Fetch failed: ${res.status} ${res.statusText} for ${url}`);
  return res.text();
}

function selected(data) {
  const wanted = new Set((values.applies ?? '').split(',').map((s) => s.trim()).filter(Boolean));
  let list = data.checks.filter(
    (c) => !wanted.size || !c.applies.length || c.applies.includes(EVERY) || c.applies.some((a) => wanted.has(a)),
  );
  if (values.severity) list = list.filter((c) => c.severity.toLowerCase() === values.severity.toLowerCase());
  return list.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.section - b.section);
}

const clip = (s = '', n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

if (mode === 'fetch') {
  if (!values.out) fail('Usage: node checklist.mjs fetch --out <file.json>');
  const md = values['from-md'] ? fs.readFileSync(values['from-md'], 'utf8') : await load(values.url);
  const data = parse(md);
  if (data.checks.length < 10) fail(`Parsed only ${data.checks.length} checks. The checklist format may have changed; stop and tell the user.`);
  fs.writeFileSync(values.out, JSON.stringify({ source: values.url, ...data }, null, 2));
  const tags = {};
  for (const c of data.checks) for (const a of c.applies) tags[a] = (tags[a] ?? 0) + 1;
  const sev = {};
  for (const c of data.checks) sev[c.severity] = (sev[c.severity] ?? 0) + 1;
  console.log(JSON.stringify({ wrote: values.out, source: values['from-md'] ?? values.url, lastReviewed: data.reviewed, checks: data.checks.length, bySeverity: sev, applicabilityTags: tags }, null, 2));
} else if (mode === 'list' || mode === 'show') {
  if (!file) fail('Pass the JSON file written by `fetch`.');
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  let list = selected(data);
  if (mode === 'list') {
    console.log(`${list.length} of ${data.checks.length} checks apply (last reviewed ${data.reviewed})`);
    for (const c of list) console.log(`${c.id}\t${c.severity}\t§${c.section}\t${c.title}`);
  } else {
    if (values.section) list = list.filter((c) => c.section === Number(values.section));
    if (values.ids) {
      const ids = new Set(values.ids.split(',').map((s) => s.trim()));
      list = list.filter((c) => ids.has(c.id));
    }
    if (!values.section && !values.ids) fail('show needs --section N or --ids A1,B2');
    for (const c of list) {
      console.log(`## ${c.id} [${c.severity}] ${c.title}  (applies: ${c.applies.join(' · ') || 'unspecified'})`);
      console.log(`Look for: ${clip(c.look, values.full ? 2000 : 400)}`);
      if (values.full) console.log(`Why: ${clip(c.why, 800)}`);
      console.log(`Fix: ${clip(c.fix, values.full ? 800 : 250)}`);
    }
  }
} else {
  fail('Usage: node checklist.mjs fetch|list|show ...');
}
