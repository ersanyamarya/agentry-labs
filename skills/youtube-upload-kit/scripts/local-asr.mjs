#!/usr/bin/env node
// Word-timed transcript of a sound file from a local, OpenAI-compatible transcription server
// (VoiceStudio by default), written as the WebVTT OpenFilm reads: one cue per segment, a timestamp tag before each word.
// usage: local-asr.mjs <audio> [--url http://127.0.0.1:3900] [--language en] [--force]
// Prints {src, vtt, words, text}; exits 2 when no server answers.
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const src = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));
if (!src) {
  console.error('usage: local-asr.mjs <audio> [--url URL] [--language en] [--force]');
  process.exit(1);
}
const base = opt('url', process.env.LOCAL_ASR_URL ?? 'http://127.0.0.1:3900');
const out = src.replace(/\.[^.]+$/, '.vtt');
if (fs.existsSync(out) && !args.includes('--force')) {
  console.log(JSON.stringify({ src, vtt: out, skipped: 'transcript exists (use --force)' }));
  process.exit(0);
}

const form = new FormData();
form.append('file', new Blob([fs.readFileSync(src)]), path.basename(src));
form.append('model', 'whisper-1');
form.append('response_format', 'verbose_json');
form.append('timestamp_granularities[]', 'word');
form.append('timestamp_granularities[]', 'segment');
const lang = opt('language');
if (lang) form.append('language', lang);

let res;
try {
  res = await fetch(`${base}/v1/audio/transcriptions`, { body: form, method: 'POST' });
} catch (e) {
  console.error(`no transcription server at ${base}: ${e.cause?.code ?? e.message}`);
  process.exit(2);
}
if (!res.ok) {
  console.error(`${base} answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
  process.exit(2);
}
const r = await res.json();
const words = r.words ?? [];
if (!words.length) {
  console.error('the server returned no word timestamps');
  process.exit(2);
}

const ts = (s) => {
  const ms = Math.round(s * 1000);
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)}.${p(ms % 1000, 3)}`;
};
// Group words by the server's segments (its pause-based sentences); without segments, one cue.
const segs = r.segments?.length ? r.segments : [{ end: words.at(-1).end, start: words[0].start }];
const cues = segs
  .map((s) => words.filter((w) => w.start >= s.start - 0.05 && w.start < s.end))
  .filter((ws) => ws.length)
  .map((ws) => `${ts(ws[0].start)} --> ${ts(ws.at(-1).end)}\n${ws.map((w, i) => (i ? `<${ts(w.start)}>` : '') + w.word.trim()).join(' ')}`);
fs.writeFileSync(out, `WEBVTT\n\n${cues.join('\n\n')}\n`);
console.log(JSON.stringify({ src, text: r.text?.trim(), vtt: out, words: words.length }));
