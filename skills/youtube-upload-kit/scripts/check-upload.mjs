#!/usr/bin/env node
// Check a YouTube upload set against YouTube's hard rules: video streams, thumbnail, SRT and the form fields JSON.
// Usage: node check-upload.mjs --video <mp4> [--thumb <png|jpg>] [--srt <srt>] [--fields <fields.json>]
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: { fields: { type: 'string' }, srt: { type: 'string' }, thumb: { type: 'string' }, video: { type: 'string' } },
});
if (!values.video) {
  console.error('Usage: node check-upload.mjs --video <mp4> [--thumb <png|jpg>] [--srt <srt>] [--fields <fields.json>]');
  process.exit(1);
}

const results = [];
const check = (ok, what, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? ` (${detail})` : ''}`);
const info = (what) => results.push(`INFO  ${what}`);
const probe = (file) =>
  JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,width,height,r_frame_rate:format=duration,size', '-of', 'json', file]).toString());

// Video: picture and sound, and no subtitle stream (captions go up as a separate file).
const v = probe(values.video);
const types = v.streams.map((s) => s.codec_type);
const duration = Number(v.format.duration);
const pic = v.streams.find((s) => s.codec_type === 'video');
check(types.includes('video') && types.includes('audio'), 'video has picture and sound', types.join(', '));
check(!types.includes('subtitle'), 'no subtitle stream inside the video');
info(`video ${pic?.width}×${pic?.height}, ${pic?.r_frame_rate} fps, ${duration.toFixed(2)} s, ${(Number(v.format.size) / 1e6).toFixed(1)} MB`);
try {
  // ffmpeg prints its measurements on stderr.
  const r128 = spawnSync('ffmpeg', ['-nostats', '-i', values.video, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  const lufs = Number(r128.match(/I:\s+(-?[\d.]+) LUFS/g)?.pop()?.match(/-?[\d.]+/)[0]);
  const peak = Number(r128.match(/Peak:\s+(-?[\d.]+) dBFS/g)?.pop()?.match(/-?[\d.]+/)[0]);
  check(peak <= -1, 'true peak at or below -1 dBFS', `${peak} dBFS`);
  info(`loudness ${lufs} LUFS (YouTube plays everything at about -14 LUFS)`);
} catch (e) {
  info(`loudness not measured: ${String(e.message).slice(0, 80)}`);
}

// Thumbnail: 16:9, at least 640 wide, under 2 MB, PNG or JPEG.
if (values.thumb) {
  const t = probe(values.thumb).streams[0];
  const bytes = fs.statSync(values.thumb).size;
  check(/\.(png|jpe?g)$/i.test(values.thumb), 'thumbnail is PNG or JPEG');
  check(bytes <= 2 * 1024 * 1024, 'thumbnail under 2 MB', `${(bytes / 1024).toFixed(0)} KB`);
  check(t.width >= 640 && Math.abs(t.width / t.height - 16 / 9) < 0.01, 'thumbnail is 16:9, at least 640 wide', `${t.width}×${t.height}`);
}

// SRT: numbered cues in order, no overlaps, nothing after the video ends.
if (values.srt) {
  const secs = (s) => s.replace(',', '.').split(':').reduce((a, p) => a * 60 + Number(p), 0);
  const cues = [...fs.readFileSync(values.srt, 'utf8').matchAll(/(\d+)\n([\d:,]+) --> ([\d:,]+)\n([\s\S]+?)(?=\n\n|\n*$)/g)].map((m) => ({ e: secs(m[3]), s: secs(m[2]), text: m[4] }));
  let ordered = true;
  cues.forEach((c, i) => {
    if (c.e <= c.s || (cues[i + 1] && cues[i + 1].s < c.e)) ordered = false;
  });
  check(cues.length > 0, 'captions file has cues', `${cues.length}`);
  check(ordered, 'captions are in order and never overlap');
  check(!cues.length || cues.at(-1).e <= duration + 0.05, 'last caption ends before the video does');
}

// Form fields: YouTube's limits.
if (values.fields) {
  const f = JSON.parse(fs.readFileSync(values.fields, 'utf8'));
  const title = f.title ?? '';
  const desc = f.description ?? '';
  check(title.length > 0 && title.length <= 100, 'title is 1–100 characters', `${title.length}`);
  check(!/[<>]/.test(title + desc), 'no < or > in title or description (YouTube rejects them)');
  check(Buffer.byteLength(desc) <= 5000, 'description within 5000 bytes', `${Buffer.byteLength(desc)}`);
  const tags = f.tags ?? [];
  const tagChars = tags.reduce((n, t) => n + t.length + (t.includes(' ') ? 2 : 0), 0) + Math.max(0, tags.length - 1);
  check(tagChars <= 500, 'tags within 500 characters', `${tagChars}`);
  const hashtags = desc.match(/(^|\s)#[\p{L}\p{N}_]+/gu) ?? [];
  check(hashtags.length <= 15, 'at most 15 hashtags (more and YouTube ignores them all)', `${hashtags.length}`);
  // Chapters: first at 0:00, at least three, ascending, each at least 10 s, all inside the video.
  const marks = [...desc.matchAll(/^\s*((?:\d+:)?\d{1,2}:\d{2})\s+\S/gm)].map((m) => m[1].split(':').reduce((a, p) => a * 60 + Number(p), 0));
  if (marks.length) {
    const spans = marks.map((m, i) => (marks[i + 1] ?? duration) - m);
    check(marks[0] === 0, 'first chapter starts at 0:00');
    check(marks.length >= 3, 'at least 3 chapters', `${marks.length}`);
    check(spans.every((s) => s >= 10), 'every chapter is at least 10 s', spans.map((s) => s.toFixed(0)).join(', '));
    check(marks.at(-1) < duration, 'last chapter starts inside the video');
  } else info('no chapters in the description');
  const missing = ['audience', 'category', 'alteredContent', 'language'].filter((k) => !f[k]);
  check(!missing.length, 'required form choices are filled', missing.join(', '));
}

console.log(results.join('\n'));
process.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0);
