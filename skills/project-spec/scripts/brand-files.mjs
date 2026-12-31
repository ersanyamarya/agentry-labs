#!/usr/bin/env node
// Writes the approved logo into a project, and on request the input files of the brand-assets tool.
// Usage: node brand-files.mjs <brand.json> <project-dir> [--brand-assets] [--favicons <dir>] [--force]
//        --brand-assets also writes mark.svg, brand.identity.json, design/tokens.json and the font files (downloaded from Google Fonts)
//        --favicons     with --brand-assets: also writes brand.targets.json, with favicons going to <dir>, such as public
// Needs one direction with one logo that has "accent" (true or false) and "icon" ({ "ground": "light|dark|main", "accent": true|false }).
import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { fail, iconGrounds, load, logoColors, paint } from './brand.mjs';

export const approved = (spec) => {
  const [direction] = spec.directions;
  if (spec.directions.length !== 1 || direction.logos.length !== 1) fail('Needs exactly one direction with one logo. Remove the rejected ones from brand.json first.');
  const [logo] = direction.logos;
  const ground = iconGrounds(direction.tokens)[logo.icon?.ground];
  if (typeof logo.accent !== 'boolean') fail('Set "accent" on the logo to true or false, as the user approved.');
  if (!ground || typeof logo.icon.accent !== 'boolean') fail('Set "icon" on the logo, such as { "ground": "dark", "accent": true }, as the user approved.');
  if ((logo.accent || logo.icon.accent) && !logo.hasAccent) fail('The logo has no accent shape, so "accent" must be false.');
  if (logo.icon.accent && !ground.accent) fail('The Accent disappears on a Main icon. Choose another ground, or "accent": false.');
  return { direction, logo, ground };
};

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

export const logoFiles = ({ direction, logo, ground }) => {
  const pick = (colors, withAccent) => ({ ink: colors.ink, accent: withAccent ? colors.accent : undefined });
  const [light, dark] = ['light', 'dark'].map((mode) => pick(logoColors(direction.tokens, mode), logo.accent));
  const symbol = paint(logo, pick(ground, logo.icon.accent), ' x="92" y="92" width="328" height="328"');
  return {
    'docs/brand/logo.svg': `${paint(logo, light)}\n`,
    'docs/brand/logo-on-dark.svg': `${paint(logo, dark)}\n`,
    'docs/brand/logo-black.svg': `${paint(logo, { ink: '#000000' })}\n`,
    'docs/brand/logo-white.svg': `${paint(logo, { ink: '#ffffff' })}\n`,
    'docs/brand/app-icon.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="${ground.background}"/>${symbol}</svg>\n`,
  };
};

const fontFile = (font, weight) => `${font.family.replaceAll(' ', '')}-${weight}.ttf`;

export const brandAssetsFiles = (name, { direction, logo }, favicons) => {
  const { tokens: t, fonts } = direction;
  const color = Object.fromEntries(['dark', 'light'].map((mode) => {
    const { ink, accent } = logoColors(t, mode);
    const all = { ...t.modes[mode], ...t.brand };
    return [mode, { ...Object.fromEntries(Object.entries(all).map(([key, x]) => [key, x.hex])), 'logo-ink': ink, 'logo-accent': logo.accent ? accent : ink }];
  }));
  const font = Object.fromEntries(Object.entries(fonts).map(([role, f]) => [role, { family: f.family, files: f.weights.map((weight) => ({ file: fontFile(f, weight), weight })) }]));
  return {
    'docs/brand/mark.svg': `${paint(logo, { ink: '#000000', accent: '#FF0000' })}\n`,
    'docs/brand/brand.identity.json': json({
      name, mark: 'mark.svg', font: 'heading', accentName: false,
      colors: { accent: 'logo-accent', text: 'logo-ink' },
      tokens: { file: 'design/tokens.json', fonts: 'design/fonts' },
    }),
    'design/tokens.json': json({ color, font }),
    ...(favicons ? { 'brand.targets.json': json({ targets: { favicons: { dir: favicons } } }) } : {}),
  };
};

// Without a browser user agent, Google Fonts answers with one whole .ttf per weight, which brand-assets needs.
const downloadFonts = async (fonts) => {
  const files = {};
  for (const font of Object.values(fonts)) {
    const get = async (url) => {
      const response = await fetch(url, { signal: AbortSignal.timeout(30_000) }).catch((error) => fail(`${font.family}: download failed (${error.message}).`));
      return response.ok ? response : fail(`${font.family}: Google Fonts answered ${response.status}. Check the family name and weights.`);
    };
    const css = await (await get(font.url)).text();
    for (const weight of font.weights) {
      const face = css.split('@font-face').find((block) => new RegExp(`font-weight:\\s*${weight};`).test(block));
      const url = /url\((https:\/\/fonts\.gstatic\.com\/[^)]+\.ttf)\)/.exec(face ?? '')?.[1] ?? fail(`${font.family} ${weight}: no .ttf file offered by Google Fonts.`);
      files[`design/fonts/${fontFile(font, weight)}`] = Buffer.from(await (await get(url)).arrayBuffer());
    }
  }
  return files;
};

const cli = async () => {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { 'brand-assets': { type: 'boolean' }, favicons: { type: 'string' }, force: { type: 'boolean' } },
  });
  const [file, dir] = positionals;
  if (positionals.length !== 2 || !existsSync(dir)) fail('Usage: node brand-files.mjs <brand.json> <project-dir> [--brand-assets] [--favicons <dir>] [--force]');
  if (values.favicons && !values['brand-assets']) fail('--favicons needs --brand-assets.');
  const spec = load(file);
  const choice = approved(spec);
  const files = { ...logoFiles(choice), ...(values['brand-assets'] ? brandAssetsFiles(spec.name, choice, values.favicons) : {}) };
  const fontNames = values['brand-assets'] ? Object.values(choice.direction.fonts).flatMap((f) => f.weights.map((w) => `design/fonts/${fontFile(f, w)}`)) : [];
  const existing = [...Object.keys(files), ...fontNames].filter((name) => existsSync(join(dir, name)));
  if (existing.length && !values.force) fail(`Already there: ${existing.join(', ')}. Ask the user, then pass --force to replace them.`);
  if (values['brand-assets']) Object.assign(files, await downloadFonts(choice.direction.fonts));
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), body);
  }
  console.log(JSON.stringify({ written: Object.keys(files) }, null, 2));
};

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  cli().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
