#!/usr/bin/env node
// Build one SRT for a whole OpenFilm film from the word-timed WebVTT beside each audible voice clip.
// Usage: node film-captions.mjs <project-dir> --out <file.srt> [--max-line 42]
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { readFilm } from './film-parse.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { 'max-line': { type: 'string', default: '42' }, out: { type: 'string' } },
});
if (positionals.length !== 1 || !values.out) {
  console.error('Usage: node film-captions.mjs <project-dir> --out <file.srt> [--max-line 42]');
  process.exit(1);
}
const dir = positionals[0];
const maxLine = Number(values['max-line']);
const film = readFilm(dir);

const secs = (s) => s.split(':').reduce((acc, p) => acc * 60 + Number(p), 0);
const cuesOf = (vtt) =>
  [...fs.readFileSync(vtt, 'utf8').matchAll(/([\d:.]+)\s+-->\s+([\d:.]+)[^\n]*\n([\s\S]*?)(?:\n\n|\n*$)/g)].map((m) => {
    const words = [];
    let t = secs(m[1]);
    for (const part of m[3].replace(/\n/g, ' ').split(/(<[\d:.]+>)/)) {
      if (part.startsWith('<') && /^<[\d:.]+>$/.test(part)) t = secs(part.slice(1, -1));
      else for (const w of part.replace(/<[^>]+>/g, '').split(/\s+/).filter(Boolean)) words.push({ t, w });
    }
    return { end: secs(m[2]), start: secs(m[1]), words };
  });

// Two lines at most, broken at the word nearest the middle when the caption is too long for one.
const wrap = (s) => {
  if (s.length <= maxLine) return s;
  const mid = s.length / 2;
  let best = -1;
  // Prefer a break where both lines fit; among those, the one nearest the middle.
  const fits = (i) => i <= maxLine && s.length - i - 1 <= maxLine;
  for (let i = s.indexOf(' '); i !== -1; i = s.indexOf(' ', i + 1)) {
    if (best === -1 || (fits(i) && !fits(best)) || (fits(i) === fits(best) && Math.abs(i - mid) < Math.abs(best - mid))) best = i;
  }
  return best === -1 ? s : `${s.slice(0, best)}\n${s.slice(best + 1)}`;
};

const rows = [];
const missing = [];
let voiced = 0;
for (const track of film.tracks) {
  if (track.muted || track.hidden) continue;
  for (const c of track.clips) {
    if ((c.tag !== 'audio' && c.tag !== 'video') || c.muted) continue;
    const vtt = path.join(dir, c.file.replace(/\.[^./]+$/, '.vtt'));
    if (!fs.existsSync(vtt)) {
      if (c.tag === 'audio') missing.push(c.file);
      continue;
    }
    voiced++;
    const out = c.out ?? Infinity;
    const film = (x) => c.at + (x - c.in) / c.speed;
    for (const cue of cuesOf(vtt)) {
      const words = cue.words.filter((w) => w.t >= c.in - 0.05 && w.t < out);
      if (!words.length) continue;
      // A cue longer than two lines is split at word times, after punctuation when a chunk is already half full.
      const chunks = [[]];
      for (const w of words) {
        const cur = chunks.at(-1);
        const len = cur.map((x) => x.w).join(' ').length;
        if (cur.length && len + 1 + w.w.length > 2 * maxLine - 6) chunks.push([w]);
        else cur.push(w);
        if (len > maxLine && /[,.;:!?]$/.test(w.w)) chunks.push([]);
      }
      const parts = chunks.filter((ch) => ch.length);
      parts.forEach((ch, i) => {
        const s = i ? ch[0].t : Math.max(cue.start, c.in);
        const e = Math.min(parts[i + 1] ? parts[i + 1][0].t : cue.end, out);
        rows.push({ end: film(e), start: film(s), text: ch.map((x) => x.w).join(' ') });
      });
    }
  }
}
rows.sort((a, b) => a.start - b.start);
// Never let one caption run into the next.
rows.forEach((r, i) => {
  if (rows[i + 1] && r.end > rows[i + 1].start) r.end = rows[i + 1].start;
});

const ts = (x) => {
  const ms = Math.round(x * 1000);
  return `${String(Math.floor(ms / 3600000)).padStart(2, '0')}:${String(Math.floor(ms / 60000) % 60).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`;
};
// No voice, no file: an empty SRT would only fail on upload.
if (rows.length) {
  fs.mkdirSync(path.dirname(path.resolve(values.out)), { recursive: true });
  fs.writeFileSync(values.out, rows.map((r, i) => `${i + 1}\n${ts(r.start)} --> ${ts(r.end)}\n${wrap(r.text)}\n`).join('\n'));
}
console.log(
  JSON.stringify(
    { captions: rows.length, audioWithoutTranscript: [...new Set(missing)].slice(0, 20), out: rows.length ? values.out : null, preview: rows.slice(0, 5).map((r) => `${ts(r.start)} ${r.text.slice(0, 80)}`), voiceClips: voiced },
    null,
    2,
  ),
);
