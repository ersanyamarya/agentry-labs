#!/usr/bin/env node
// Computes every colour and type size for Brand.md from one Main colour, and writes them into the file.
// Usage: node tokens.mjs --main "#1f9966" [--accent-hue 0-360] [--type-base 16] [--type-ratio 1.25] [--write docs/Brand.md]
//        --main takes a hex colour or HSB as "155,80,60". Prints JSON; --write also fills the token block of the file.
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

export const START = '<!-- tokens:start';
export const END = '<!-- tokens:end -->';
export const ACCENT_RULE = 'Accent goes only on things people can click';
const AA = 4.5;
const CLASH = 25; // degrees of hue between a status colour and the Accent

const wrap = (h) => ((h % 360) + 360) % 360;
const distance = (a, b) => Math.min(wrap(a - b), wrap(b - a));
const round = (n, digits = 1) => Number(n.toFixed(digits));
const floor2 = (n) => Math.floor(n * 100) / 100; // never round a failing ratio up to a pass

export const hsbToHex = ([h, s, b]) => {
  const channel = (n) => {
    const k = (n + wrap(h) / 60) % 6;
    return (b / 100) * (1 - (s / 100) * Math.max(0, Math.min(k, 4 - k, 1)));
  };
  return `#${[5, 3, 1].map((n) => Math.round(channel(n) * 255).toString(16).padStart(2, '0')).join('')}`;
};

const rgb = (hex) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);

export const hexToHsb = (hex) => {
  const [r, g, b] = rgb(hex);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d > 0) {
    if (max === r) h = (g - b) / d;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  return [wrap(h * 60), max === 0 ? 0 : (d / max) * 100, max * 100];
};

// WCAG 2 contrast ratio.
export const contrast = (a, b) => {
  const luminance = (hex) => {
    const [r, g, bl] = rgb(hex).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

export const parseColor = (text) => {
  const value = String(text).trim();
  const hex = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value)?.[1];
  if (hex) return hexToHsb(`#${hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex}`.toLowerCase());
  const hsb = value.replace(/^hsb\(|\)$|[%°]/gi, '').split(',').map((part) => (part.trim() ? Number(part) : Number.NaN));
  if (hsb.length === 3 && hsb.every((n) => n >= 0) && hsb[0] <= 360 && hsb[1] <= 100 && hsb[2] <= 100) {
    return [wrap(hsb[0]), hsb[1], hsb[2]];
  }
  throw new Error(`Cannot read the colour "${text}". Use a hex colour (#1f9966) or HSB ("155,80,60").`);
};

const token = (hsb) => ({ hex: hsbToHex(hsb), hsb: hsb.map((n) => round(n)) });

// The same hue, darkened (light mode) or softened (dark mode) until it is readable on every given background.
const readable = (hue, saturation, backgrounds, mode) => {
  let [s, b] = [saturation, 95];
  const passes = () => backgrounds.every((bg) => contrast(hsbToHex([hue, s, b]), bg) >= AA);
  while (!passes() && (mode === 'light' ? b : s) > 0) {
    if (mode === 'light') b = Math.max(0, b - 1);
    else s = Math.max(0, s - 1);
  }
  return token([hue, s, b]);
};

const STATUS = { success: [145, 120, 175], warning: [40, 30, 55], error: [5, -25, 15] };

// The hue nearest the usual one, inside the band people read as that status, that stays clear of the Accent.
const statusHue = ([usual, from, to], accentHue) => {
  const band = Array.from({ length: to - from + 1 }, (_, i) => from + i).sort((a, b) => Math.abs(a - usual) - Math.abs(b - usual));
  const clear = band.find((h) => distance(h, accentHue) >= CLASH);
  if (clear !== undefined) return { hue: wrap(clear), clash: false };
  const farthest = band.reduce((best, h) => (distance(h, accentHue) > distance(best, accentHue) ? h : best));
  return { hue: wrap(farthest), clash: true };
};

export const buildTokens = ({ main, accentHue, typeBase = 16, typeRatio = 1.25 }) => {
  const [h, s, b] = parseColor(main);
  const warnings = [];
  const grey = s < 10 || b < 5;
  if (grey && accentHue === undefined) {
    throw new Error('Main is a grey, black or white, so it has no useful hue. Ask which colour buttons should be and pass --accent-hue <0-360>.');
  }
  if (accentHue !== undefined && !(accentHue >= 0 && accentHue <= 360)) throw new Error('--accent-hue must be between 0 and 360.');
  if (!(typeBase >= 10 && typeBase <= 32)) throw new Error('--type-base must be between 10 and 32.');
  if (!(typeRatio > 1 && typeRatio <= 2)) throw new Error('--type-ratio must be above 1 and at most 2.');

  const hue = accentHue === undefined ? wrap(h - 137.5) : wrap(accentHue);
  const accentSaturation = s < 60 ? 80 : s; // a muted Main would give a dull button
  const brand = {
    main: token([h, s, b]),
    accent: token([hue, accentSaturation, 95]),
    light: token([h, s * 0.382, 81]),
    dark: token([h, s, b * 0.382]),
  };

  const tint = (n) => (grey ? 0 : n);
  const neutrals = {
    light: { background: [h, tint(1), 99], surface: [h, 0, 100], border: [h, tint(6), 86], text: [h, tint(20), 12], 'text-muted': [h, tint(12), 40] },
    dark: { background: [h, tint(20), 8], surface: [h, tint(18), 13], border: [h, tint(14), 26], text: [h, tint(3), 95], 'text-muted': [h, tint(8), 70] },
  };
  const statusHues = Object.fromEntries(Object.entries(STATUS).map(([name, band]) => [name, statusHue(band, hue)]));
  const modes = {};
  for (const [mode, set] of Object.entries(neutrals)) {
    const tokens = Object.fromEntries(Object.entries(set).map(([name, hsb]) => [name, token(hsb)]));
    const backgrounds = [tokens.background.hex, tokens.surface.hex];
    tokens['accent-text'] = readable(hue, accentSaturation, backgrounds, mode);
    for (const [name, status] of Object.entries(statusHues)) tokens[name] = readable(status.hue, 80, backgrounds, mode);
    modes[mode] = tokens;
  }

  // Text on a filled colour: the most readable of Dark, white and the text colour; pure black only when none passes.
  const on = {};
  for (const [name, fill] of Object.entries(brand)) {
    const best = [brand.dark.hex, '#ffffff', modes.light.text.hex].sort((x, y) => contrast(y, fill.hex) - contrast(x, fill.hex))[0];
    const hex = contrast(best, fill.hex) >= AA ? best : '#000000';
    on[`on-${name}`] = { hex, hsb: hexToHsb(hex).map((n) => round(n)), contrast: floor2(contrast(hex, fill.hex)) };
  }

  for (const [name, status] of Object.entries(statusHues)) {
    if (status.clash) warnings.push(`${name} looks close to the Accent: always show it with an icon and a word, never as a filled button.`);
  }
  for (const mode of ['light', 'dark']) {
    const background = modes[mode].background.hex;
    if (contrast(brand.accent.hex, background) < 3) {
      warnings.push(`Accent is faint on the ${mode} mode background: give filled buttons a 1px accent-text border there.`);
    }
    if (contrast(brand.main.hex, background) < 3) {
      warnings.push(`Main is faint on the ${mode} mode background: use ${mode === 'light' ? 'Dark' : 'Light'} in its place there.`);
    }
  }

  const type = [['xs', -2], ['sm', -1], ['base', 0], ['lg', 1], ['xl', 2], ['2xl', 3], ['3xl', 4]].map(([name, step]) => {
    const px = Math.max(12, Math.round(typeBase * typeRatio ** step));
    return { name, px, rem: round(px / 16, 4), lineHeightPx: Math.ceil((px * (step > 1 ? 1.2 : 1.5)) / 4) * 4 };
  });

  return { input: { main: String(main).trim(), accentHue, typeBase, typeRatio }, brand, on, modes, type, warnings };
};

export const renderBlock = (t) => {
  const { main, accentHue, typeBase, typeRatio } = t.input;
  const settings = JSON.stringify({ main, accentHue, typeBase, typeRatio });
  const hsb = (x) => `${x.hsb[0]}, ${x.hsb[1]}%, ${x.hsb[2]}%`;
  const use = {
    main: 'Brand colour: logo, headers, illustrations. Never on its own as a sign that something is clickable',
    accent: 'Buttons and interactive controls, and the accent part of the logo',
    light: 'Tinted panels, badges, chart fills. Not a page background',
    dark: 'Deep brand surfaces such as a footer or hero',
  };
  const modeUse = {
    background: 'Page', surface: 'Cards, dialogs, inputs', border: 'Dividers, decorative outlines', text: 'Body and headings',
    'text-muted': 'Secondary text', 'accent-text': 'Links and text buttons', success: 'Success text and icons',
    warning: 'Warning text and icons', error: 'Error text and icons',
  };
  return [
    `${START} ${settings} -->`,
    '<!-- Written by project-spec scripts/tokens.mjs. Change the Main colour and run it again; do not edit by hand. -->',
    '',
    `**${ACCENT_RULE}** (buttons, links, controls). The logo is the one exception. Never use it for decoration, headings or status.`,
    '',
    '| Token | Hex | HSB | Text on it | Contrast | Use |',
    '| --- | --- | --- | --- | --- | --- |',
    ...Object.entries(t.brand).map(([name, x]) => `| \`${name}\` | \`${x.hex}\` | ${hsb(x)} | \`on-${name}\` \`${t.on[`on-${name}`].hex}\` | ${t.on[`on-${name}`].contrast}:1 | ${use[name]} |`),
    '',
    '| Token | Light mode | Dark mode | Use |',
    '| --- | --- | --- | --- |',
    ...Object.keys(modeUse).map((name) => `| \`${name}\` | \`${t.modes.light[name].hex}\` | \`${t.modes.dark[name].hex}\` | ${modeUse[name]} |`),
    '',
    'Text tokens reach at least 4.5:1 (WCAG AA) on `background` and `surface`. Show every status with an icon or a word, never colour alone.',
    ...(t.warnings.length ? ['', ...t.warnings.map((w) => `- ${w}`)] : []),
    '',
    '| Size | px | rem | Line height |',
    '| --- | --- | --- | --- |',
    ...t.type.map((x) => `| \`${x.name}\` | ${x.px} | ${x.rem} | ${x.lineHeightPx}px |`),
    '',
    END,
  ].join('\n');
};

// Returns [from, to] of the token block, or null.
export const findBlock = (text) => {
  const from = text.indexOf(START);
  const to = text.indexOf(END, from);
  return from < 0 || to < 0 ? null : [from, to + END.length];
};

const cli = () => {
  const number = (value) => (value === undefined ? undefined : value.trim() === '' ? Number.NaN : Number(value));
  const { values } = parseArgs({
    options: {
      main: { type: 'string' },
      'accent-hue': { type: 'string' },
      'type-base': { type: 'string' },
      'type-ratio': { type: 'string' },
      write: { type: 'string' },
    },
  });
  if (!values.main) throw new Error('Usage: node tokens.mjs --main "#1f9966" [--accent-hue N] [--type-base 16] [--type-ratio 1.25] [--write docs/Brand.md]');
  const tokens = buildTokens({
    main: values.main,
    accentHue: number(values['accent-hue']),
    typeBase: number(values['type-base']),
    typeRatio: number(values['type-ratio']),
  });
  if (values.write) {
    const text = readFileSync(values.write, 'utf8');
    const block = findBlock(text);
    if (!block) throw new Error(`${values.write} has no "${START} -->" and "${END}" lines to write between.`);
    writeFileSync(values.write, text.slice(0, block[0]) + renderBlock(tokens) + text.slice(block[1]));
  }
  console.log(JSON.stringify({ ...tokens, ...(values.write ? { written: values.write } : {}) }, null, 2));
};

// realpath: an installed skill is often a symlink.
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    cli();
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
