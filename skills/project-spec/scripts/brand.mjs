// Shared by preview.mjs and brand-files.mjs: reads brand.json, checks the logo drawings and picks their colours. Not run by itself.
// The JSON format is shown in assets/brand-preview.example.json. Logo paths are relative to the JSON file.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { buildTokens, contrast } from './tokens.mjs';

export const fail = (message) => {
  throw new Error(message);
};

// A symbol has two inks, in the format of the brand-assets tool: black for the ink and red for the accent.
const INK = '#000000';
const ACCENT = '#FF0000';
const SHAPES = new Set(['path', 'circle', 'ellipse', 'rect', 'polygon']);
const parseLogo = (file) => {
  const svg = readFileSync(file, 'utf8').replace(/<\?xml[\s\S]*?\?>|<!--[\s\S]*?-->/g, '').trim();
  const root = /^<svg\b([^>]*)>([\s\S]*)<\/svg>$/.exec(svg) ?? fail(`${file}: not a single <svg> element.`);
  for (const [, tag, attributes] of svg.matchAll(/<([a-zA-Z][\w:-]*)([^>]*)>/g)) {
    if (!SHAPES.has(tag) && !['svg', 'g', 'title'].includes(tag)) fail(`${file}: <${tag}> is not allowed. Use filled shapes only; the page sets the name in the heading font.`);
    if (attributes.includes("'")) fail(`${file}: use double quotes around attributes.`);
    const found = Object.fromEntries([...attributes.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)].map(([, name, value]) => [name, value]));
    for (const name of Object.keys(found)) {
      if (/^(on.*|style|class|id|.*href|stroke.*|opacity|fill-opacity)$/i.test(name)) fail(`${file}: the "${name}" attribute is not allowed. Draw outlines as filled shapes.`);
    }
    if (SHAPES.has(tag) ? ![INK, ACCENT].includes(found.fill) : 'fill' in found) {
      fail(`${file}: every shape needs its own fill="${INK}" (ink) or fill="${ACCENT}" (accent). Cut holes with fill-rule="evenodd".`);
    }
  }
  const viewBox = /viewBox="([^"]+)"/.exec(root[1])?.[1];
  const box = viewBox?.trim().split(/[\s,]+/).map(Number);
  if (box?.length !== 4 || !(box[2] > 0) || box[2] !== box[3]) fail(`${file}: needs a square viewBox, such as "0 0 64 64".`);
  if (!root[2].includes(`fill="${INK}"`)) fail(`${file}: has no ink shape.`);
  return { viewBox, inner: root[2].trim(), hasAccent: root[2].includes(`fill="${ACCENT}"`) };
};

// The symbol in real colours. Without an accent colour, the accent shapes take the ink.
export const paint = (logo, { ink, accent = ink }, size = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${logo.viewBox}"${size}>${logo.inner.replaceAll(INK, '{ink}').replaceAll(ACCENT, accent).replaceAll('{ink}', ink)}</svg>`;

// Main and Accent where they show up on the page background, otherwise the readable token of the same hue.
export const logoColors = (t, mode) => {
  const background = t.modes[mode].background.hex;
  const main = t.brand.main.hex;
  const accent = t.brand.accent.hex;
  return {
    background,
    ink: contrast(main, background) >= 3 ? main : t.brand[mode === 'light' ? 'dark' : 'light'].hex,
    accent: contrast(accent, background) >= 2 ? accent : t.modes[mode]['accent-text'].hex,
  };
};

// App icon grounds. accent is null when the Accent would vanish on that ground.
export const iconGrounds = (t) => {
  const main = t.brand.main.hex;
  const accent = t.brand.accent.hex;
  return {
    light: logoColors(t, 'light'),
    dark: logoColors(t, 'dark'),
    main: { background: main, ink: t.on['on-main'].hex, accent: contrast(accent, main) >= 2 ? accent : null },
  };
};

const FALLBACKS = ['sans-serif', 'serif', 'monospace'];
const parseFont = (font, role, label) => {
  const { family, weights = [400], fallback = role === 'mono' ? 'monospace' : 'sans-serif' } = font ?? {};
  if (!/^[A-Za-z0-9][A-Za-z0-9 ]*$/.test(family ?? '')) fail(`${label}: fonts.${role}.family is missing or has unusual characters.`);
  if (!Array.isArray(weights) || !weights.length || !weights.every((w) => Number.isInteger(w) && w >= 1 && w <= 1000)) fail(`${label}: fonts.${role}.weights must be a list such as [400, 700].`);
  if (!FALLBACKS.includes(fallback)) fail(`${label}: fonts.${role}.fallback must be one of ${FALLBACKS.join(', ')}.`);
  const sorted = [...new Set(weights)].sort((a, b) => a - b);
  return { family, weights: sorted, css: `"${family}", ${fallback}`, url: `https://fonts.googleapis.com/css2?family=${family.replaceAll(' ', '+')}:wght@${sorted.join(';')}&display=swap` };
};

export const load = (file) => {
  const spec = JSON.parse(readFileSync(file, 'utf8'));
  if (!spec.name) fail('"name" is missing.');
  if (!Array.isArray(spec.directions) || spec.directions.length < 1 || spec.directions.length > 3) fail('"directions" needs 1 to 3 entries.');
  const directions = spec.directions.map((d, i) => {
    const label = d.label || `Direction ${i + 1}`;
    const radius = d.radius ?? 8;
    if (!(radius >= 0 && radius <= 40)) fail(`${label}: radius must be between 0 and 40.`);
    const fonts = { heading: parseFont(d.fonts?.heading, 'heading', label), body: parseFont(d.fonts?.body, 'body', label) };
    if (d.fonts?.mono) fonts.mono = parseFont(d.fonts.mono, 'mono', label);
    const logos = (d.logos ?? []).map((l) => ({ ...l, ...parseLogo(resolve(dirname(file), l.file ?? fail(`${label}: a logo has no "file".`))) }));
    return { label, idea: d.idea, radius, fonts, logos, tokens: buildTokens(d) };
  });
  return { ...spec, directions };
};

