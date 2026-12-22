// Generates the README cover (.github/assets/cover.jpg) from the repo's own contents,
// so a newly added skill, agent, or guidance file shows up on the next run.
// Run: cd scripts/image-gen-tools && bun run cover
import * as fs from 'node:fs';
import * as path from 'node:path';
import { cardDocument, escapeHtml, renderCards } from './lib/card-renderer.ts';

const ROOT = path.resolve(import.meta.dir, '../..');
const OUT_DIR = path.join(ROOT, '.github/assets');

// The master logo, inlined above the eyebrow so the cover carries the icon.
const logoSvg = fs.readFileSync(path.join(ROOT, '.github/assets/logo.svg'), 'utf8').replace(/ width="120" height="120"/, '').trim();
const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8').split('\n');
// Title is the first "# " heading; tagline is the first plain paragraph after it (not a heading or image).
const titleAt = readme.findIndex((l) => l.startsWith('# '));
const title = readme[titleAt]?.slice(2).trim();
const tagline = readme.slice(titleAt + 1).find((l) => l.trim() && !/^(#|!\[|<)/.test(l.trim()))?.trim();
if (!title || !tagline) {
  console.error('README.md needs a "# Title" line followed by a tagline paragraph.');
  process.exit(1);
}

const entries = (dir: string, keep: (name: string) => boolean) =>
  fs.existsSync(path.join(ROOT, dir)) ? fs.readdirSync(path.join(ROOT, dir)).filter((n) => !n.startsWith('.') && keep(n)).sort() : [];
const skills = entries('skills', (n) => fs.existsSync(path.join(ROOT, 'skills', n, 'SKILL.md')));
const agents = entries('agents', (n) => n.endsWith('.agent.md'));
const guidance = entries('claude-md-files', (n) => n.endsWith('.md'));
const rules = entries('rules', (n) => n !== 'README.md');

const repo = fs.readFileSync(path.join(ROOT, '.git/config'), 'utf8').match(/url = .*github\.com[:/](.+?)(?:\.git)?\s/)?.[1] ?? '';
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const counts = [plural(skills.length, 'skill'), agents.length ? plural(agents.length, 'agent') : '', plural(guidance.length, 'guidance file'), rules.length ? plural(rules.length, 'rule') : '']
  .filter(Boolean)
  .join(' · ');

// The terminal shows the `agentry` TUI (cli/): the rail, the load bar, a few real skill names with their state mark, the
// row's keys. Marks, places and the bar are illustrative; the names and the Skills count come from skills/. Colours: DESIGN.md.
const SHOWN = ['agentry', 'phased-plan', 'run-fallow', 'lighthouse-audit', 'compliance-audit'].filter((s) => skills.includes(s));
const rowStates = [
  ['●', 'on', 'all projects'],
  ['●', 'on', 'all projects'],
  ['●', 'on', 'this project'],
  ['○', 'off', 'library'],
  ['○', 'off', 'library'],
] as const;
// The rail's groups, as in the TUI and the web UI. Only the Skills count is real (from skills/); the rest stay bare.
const rail = [
  ['SETUP', ['Skills', 'MCP', 'Hooks', 'Rules', 'Agents']],
  ['DISCOVER', ['Catalog']],
  ['HEALTH', ['Doctor', 'Backups']],
] as const;
const railHtml = rail
  .map(
    ([label, items]) =>
      `<div class="glabel">${label}</div>${items
        .map((t) => `<div class="item${t === 'Skills' ? ' on' : ''}"><span>${t === 'Skills' ? '› ' : '  '}${t}</span><span>${t === 'Skills' ? skills.length : ''}</span></div>`)
        .join('')}`,
  )
  .join('');
const tuiRows = SHOWN.map((name, i) => {
  const [mark, cls, scope] = rowStates[i] ?? rowStates[0];
  return `<li class="row ${cls}${i === 0 ? ' sel' : ''}"><span class="cur">${i === 0 ? '›' : ' '}</span><span class="mark">${mark}</span><span class="name">${escapeHtml(name)}</span><span class="scope">${scope}</span></li>`;
}).join('');

const body = `
<div class="frame">
  <div class="left">
    <div class="logo">${logoSvg}</div>
    <div class="eyebrow">Claude Code · Copilot · OpenCode</div>
    <h1>${escapeHtml(title)}</h1>
    <p class="desc">${escapeHtml(tagline)}</p>
    <p class="counts">${escapeHtml(counts)}</p>
  </div>
  <div class="term">
    <div class="bar"><i></i><i></i><i></i><span>agentry</span></div>
    <div class="screen">
      <p class="cmd"><b>$</b> agentry</p>
      <div class="split">
        <div class="rail"><p class="brand"><strong>agentry</strong></p>${railHtml}</div>
        <div class="main">
          <div class="load"><i></i><i></i><i></i><i></i></div>
          <p class="cap">tokens at session start</p>
          <ul>${tuiRows}</ul>
          <p class="keys"><b>space</b> load  <b>m</b> move  <b>x</b> remove</p>
        </div>
      </div>
      <p class="cmd inst"><b>$</b> npm i -g @ersanyamarya/agentry-cli<span class="cursor"></span></p>
    </div>
  </div>
</div>
<div class="sig">${escapeHtml(repo)}</div>`;

const css = `
  .frame{padding:0 72px;gap:48px}
  .logo svg{width:84px;height:84px;display:block;margin-bottom:22px}
  h1{font-weight:700;font-size:74px;letter-spacing:-0.04em;line-height:1.02}
  .desc{max-width:none;font-size:27px;margin-top:22px}
  .counts{margin-top:28px;font-family:${'var(--mono)'};font-size:21px;color:#46c2a5;letter-spacing:0.02em}
  :root{--mono:'JetBrains Mono',ui-monospace,monospace}
  .term{flex:0 0 520px;border-radius:14px;overflow:hidden;background:#0c0f12;
    border:1px solid oklch(1 0 0 / 0.1);box-shadow:0 40px 90px -30px #000,0 0 0 1px #46c2a514;
    font-family:var(--mono)}
  .bar{display:flex;align-items:center;gap:8px;height:40px;padding:0 16px;background:#1a1f26;
    border-bottom:1px solid oklch(1 0 0 / 0.07);color:#98a2ad;font-size:15px}
  .bar i{width:12px;height:12px;border-radius:50%;background:#333b45}
  .bar i:first-child{background:#333b45}
  .bar span{margin-left:auto}
  .screen{padding:22px 24px 24px;font-size:15px;line-height:1.7;color:#d3d9df}
  .cmd{color:#eef1f4;font-size:17px} .cmd b{color:#46c2a5;font-weight:600;margin-right:10px}
  .r{margin-left:auto;color:#98a2ad}
  .split{display:flex;margin-top:12px}
  .rail{flex:0 0 140px;border-right:1px solid oklch(1 0 0 / 0.1);padding-right:12px;font-size:13px;line-height:1.55;color:#98a2ad}
  .brand{color:#eef1f4;margin-bottom:4px}
  .glabel{font-size:10.5px;letter-spacing:0.08em;color:#98a2ad;margin-top:7px}
  .item{display:flex;justify-content:space-between;white-space:pre}
  .item.on{color:#8ab4ff;font-weight:700}
  .main{flex:1;min-width:0;padding-left:14px}
  ul{list-style:none;margin:0 0 10px;padding:0}
  .row{display:flex;gap:10px;white-space:pre;padding:0 4px;border-radius:4px}
  .row .cur{width:10px;color:#8ab4ff} .row .mark{width:14px}
  .row .name{flex:1;color:#eef1f4} .row .scope{color:#98a2ad}
  .row.on .mark{color:#46c2a5}
  .row.off .mark,.row.off .name{color:#77818c}
  .row.sel{background:oklch(1 0 0 / 0.07)}
  .keys{display:flex;color:#98a2ad;white-space:pre;padding-bottom:14px;border-bottom:1px solid oklch(1 0 0 / 0.07)}
  .keys b{color:#d3d9df;font-weight:600}
  .load{display:flex;gap:2px;height:16px;margin-top:4px;border-radius:3px;overflow:hidden}
  .load i{background:#ff7a1a;flex:46} .load i:nth-child(2){background:#ab571a;flex:22} .load i:nth-child(3){background:#46c2a5;flex:24} .load i:nth-child(4){background:#ffd166;flex:8}
  .cap{font-size:12px;color:#98a2ad;margin:2px 0 6px}
  .inst{margin-top:14px}
  .cursor{display:inline-block;width:10px;height:19px;margin-left:8px;vertical-align:-4px;background:#46c2a5}
`;

await renderCards([{ slug: 'cover', html: cardDocument(body, css) }], OUT_DIR, { scale: 1, format: 'jpeg' });
console.log(`cover: ${title}, ${counts}, repo ${repo || '(no GitHub remote found)'}`);
