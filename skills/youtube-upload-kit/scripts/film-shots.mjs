#!/usr/bin/env node
// List an OpenFilm film's shots (the main picture track) with times and on-screen text, for chapters and thumbnails.
// Usage: node film-shots.mjs <project-dir> [--chars 140]
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { readFilm } from './film-parse.mjs';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { chars: { type: 'string', default: '140' } } });
if (positionals.length !== 1) {
  console.error('Usage: node film-shots.mjs <project-dir> [--chars 140]');
  process.exit(1);
}
const dir = positionals[0];
const film = readFilm(dir);

// The main cut is the visible track with the most pages and videos on it.
const visual = film.tracks
  .filter((t) => !t.hidden)
  .map((t) => ({ t, n: t.clips.filter((c) => c.tag === 'iframe' || c.tag === 'video').length }))
  .sort((a, b) => b.n - a.n)[0];
if (!visual || visual.n === 0) {
  console.log(JSON.stringify({ duration: film.duration, shots: [], note: 'no page or video track found' }));
  process.exit(0);
}

const text = (file) => {
  try {
    return fs
      .readFileSync(path.join(dir, file), 'utf8')
      .replace(/<(script|style)[\s\S]*?<\/\1>/g, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, Number(values.chars));
  } catch {
    return '';
  }
};

const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const shots = visual.t.clips
  .filter((c) => c.tag === 'iframe' || c.tag === 'video')
  .map((c) => ({ at: mmss(c.at), end: c.end === undefined ? '?' : mmss(c.end), file: c.file, seconds: c.at, text: c.tag === 'iframe' ? text(c.file) : '' }));
console.log(JSON.stringify({ duration: Number(film.duration.toFixed(2)), shots }, null, 2));
