#!/usr/bin/env node
// Build the audit report from verdicts. Severity, order and totals come from references/checks.md.
// Usage: node report.mjs <verdicts.tsv> [--group fast|looks-good|secure|scalable|reliable]
// Each input line: ID<TAB>Verdict<TAB>evidence<TAB>fix (fix only for Fail)
import fs from 'node:fs';
import { parseArgs } from 'node:util';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { group: { type: 'string' } } });
const fail = (msg) => {
  console.error(msg);
  process.exit(1);
};
if (!positionals[0]) fail('Usage: node report.mjs <verdicts.tsv> [--group <name>]');

const checks = [];
let group = '';
for (const line of fs.readFileSync(new URL('../references/checks.md', import.meta.url), 'utf8').split('\n')) {
  const head = line.match(/^## (.+)$/);
  if (head) group = head[1];
  const c = line.match(/^- \*\*(\w\d+) · (High|Medium|Low) · (.+?)\.\*\*/);
  if (c) checks.push({ id: c[1], severity: c[2], title: c[3], group });
}
const slug = (s) => s.toLowerCase().replace(/ /g, '-');
const wanted = checks.filter((c) => !values.group || slug(c.group) === values.group);
if (!wanted.length) fail(`Unknown group: ${values.group}`);

const VERDICTS = ['Fail', 'Pass', "Can't verify", 'Not applicable'];
const got = new Map();
const errors = [];
for (const line of fs.readFileSync(positionals[0], 'utf8').split('\n').filter((l) => l.trim())) {
  const [id, verdict, evidence = '', fix = ''] = line.split('\t').map((s) => s.trim());
  if (!wanted.some((c) => c.id === id)) errors.push(`${id}: not a check in this audit`);
  else if (got.has(id)) errors.push(`${id}: listed twice`);
  else if (!VERDICTS.includes(verdict)) errors.push(`${id}: verdict must be one of ${VERDICTS.join(', ')}`);
  else if (!evidence) errors.push(`${id}: needs evidence or a reason`);
  else if (verdict === 'Fail' && !fix) errors.push(`${id}: a Fail needs a fix`);
  got.set(id, { verdict, evidence, fix });
}
const missing = wanted.filter((c) => !got.has(c.id)).map((c) => c.id);
if (missing.length) errors.push(`Missing verdicts: ${missing.join(', ')}`);
if (errors.length) fail(errors.join('\n'));

const rank = { High: 0, Medium: 1, Low: 2 };
const out = ['# Production readiness audit', '', '## Fix first', ''];
const fails = wanted.filter((c) => got.get(c.id).verdict === 'Fail').sort((a, b) => rank[a.severity] - rank[b.severity]);
for (const c of fails) out.push(`- **${c.severity} · ${c.id} · ${c.title}**: ${got.get(c.id).evidence}. Fix: ${got.get(c.id).fix}`);
if (!fails.length) out.push('No failed checks.');
const unknown = wanted.filter((c) => c.severity === 'High' && got.get(c.id).verdict === "Can't verify");
if (unknown.length) out.push('', '## Confirm before launch', '');
for (const c of unknown) out.push(`- **${c.id} · ${c.title}**: ${got.get(c.id).evidence}`);
let last = '';
for (const c of wanted) {
  if (c.group !== last) out.push('', `## ${(last = c.group)}`, '');
  out.push(`- ${c.id} (${c.severity}) ${got.get(c.id).verdict}: ${got.get(c.id).evidence}`);
}
const count = (v) => wanted.filter((c) => got.get(c.id).verdict === v).length;
out.push('', `**Totals (${wanted.length}):** ${VERDICTS.map((v) => `${v} ${count(v)}`).join(', ')}`);
console.log(out.join('\n'));
