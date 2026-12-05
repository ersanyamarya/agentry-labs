// Shared parser for an OpenFilm film.html: tracks, clips and their film-time spans.
// Imported by film-shots.mjs and film-captions.mjs; not run directly.
import fs from 'node:fs';
import path from 'node:path';

const attrs = (s) => {
  const out = {};
  for (const m of s.matchAll(/([\w-]+)(?:\s*=\s*"([^"]*)")?/g)) out[m[1]] = m[2] ?? true;
  return out;
};

// Source path and trim: "a.mp4#t=2,8" → { file: "a.mp4", in: 2, out: 8 }.
const trim = (src) => {
  const [file, frag = ''] = src.split('#');
  const m = frag.match(/t=([\d.]+)(?:,([\d.]+))?/);
  return { file, in: m ? Number(m[1]) : 0, out: m && m[2] !== undefined ? Number(m[2]) : undefined };
};

// The length a page declares for itself (`duration: 6` in window.film), when it is plain to read.
const pageDuration = (dir, file) => {
  try {
    const m = fs.readFileSync(path.join(dir, file), 'utf8').match(/duration\s*:\s*([\d.]+)\s*[,}\n]/);
    return m ? Number(m[1]) : undefined;
  } catch {
    return undefined;
  }
};

export function readFilm(dir) {
  const htmlPath = path.join(dir, 'film.html');
  if (!fs.existsSync(htmlPath)) throw new Error(`no film.html in ${dir}`);
  const html = fs.readFileSync(htmlPath, 'utf8');
  const tracks = [...html.matchAll(/<section\b([^>]*)>([\s\S]*?)<\/section>/g)].map((s, index) => {
    const a = attrs(s[1]);
    const clips = [...s[2].matchAll(/<(iframe|video|audio|img)\b([^>]*)>/g)].map((c) => {
      const ca = attrs(c[2]);
      const t = trim(ca.src ?? '');
      const speed = Number(ca.speed ?? 1);
      const at = Number(ca.at ?? 0);
      const len =
        t.out !== undefined ? (t.out - t.in) / speed : c[1] === 'iframe' ? pageDuration(dir, t.file) : undefined;
      return { at, end: len === undefined ? undefined : at + len, file: t.file, id: ca.id, in: t.in, muted: ca.muted !== undefined, out: t.out, speed, tag: c[1] };
    });
    // A clip with no known length runs until the next clip on its track.
    clips.sort((x, y) => x.at - y.at);
    clips.forEach((c, i) => {
      if (c.end === undefined && clips[i + 1]) c.end = clips[i + 1].at;
    });
    return { clips, hidden: a.hidden !== undefined, index, muted: a.muted !== undefined };
  });
  const duration = Math.max(0, ...tracks.flatMap((t) => t.clips.map((c) => c.end ?? c.at)));
  return { duration, tracks };
}
