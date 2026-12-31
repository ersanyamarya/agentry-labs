#!/usr/bin/env node
// Draws brand directions as one HTML page: colours, fonts, type sizes, sample UI, and logo and app icon options with and without the accent.
// Usage: node preview.mjs <brand.json>   writes brand-preview.html next to the JSON
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fail, iconGrounds, load, logoColors, paint } from './brand.mjs';
import { contrast } from './tokens.mjs';

const esc = (text) => String(text ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const swatches = (t) => Object.entries(t.brand).map(([name, c]) => {
  const on = t.on[`on-${name}`];
  return `<div class="swatch" style="background:${c.hex};color:${on.hex}"><b>${name}</b><code>${c.hex}</code><small>HSB ${c.hsb.join(', ')}</small><small>text ${on.hex} · ${on.contrast}:1</small></div>`;
}).join('');

const typeRows = (d) => [...d.tokens.type].reverse().map((s) => {
  const heading = s.px > d.tokens.input.typeBase;
  const font = heading ? d.fonts.heading : d.fonts.body;
  const weight = heading ? font.weights.at(-1) : font.weights[0];
  return `<div class="type"><code>${s.name} · ${s.px}/${s.lineHeightPx}px · ${esc(font.family)} ${weight}</code><p style='font:${weight} ${s.px}px/${s.lineHeightPx}px ${font.css}'>The quick brown fox jumps</p></div>`;
}).join('');

const pane = (spec, d, mode) => {
  const c = Object.fromEntries(Object.entries(d.tokens.modes[mode]).map(([name, x]) => [name, x.hex]));
  const { heading, body, mono } = d.fonts;
  const copy = { headline: spec.tagline || spec.name, body: 'Body text shows how a normal paragraph reads at this size, in this font.', button: 'Get started', link: 'Read more', error: 'That email is missing an @. Add it and try again.', empty: 'Nothing here yet.', ...spec.copy };
  const size = Object.fromEntries(d.tokens.type.map((s) => [s.name, `${s.px}px/${s.lineHeightPx}px`]));
  const faint = contrast(d.tokens.brand.accent.hex, c.background) < 3;
  return `<div class="pane" style='background:${c.background};color:${c.text};font:${body.weights[0]} ${size.base} ${body.css}'>
<small style="color:${c['text-muted']}">${mode} mode</small>
<div style="background:${c.surface};border:1px solid ${c.border};border-radius:${d.radius}px;padding:24px">
<h4 style='font:${heading.weights.at(-1)} ${size.xl} ${heading.css};margin:0 0 8px'>${esc(copy.headline)}</h4>
<p>${esc(copy.body)}</p>
<p style="color:${c['text-muted']}">${esc(copy.empty)}</p>
<p><span class="button" style="background:${d.tokens.brand.accent.hex};color:${d.tokens.on['on-accent'].hex};border:1px solid ${faint ? c['accent-text'] : 'transparent'};border-radius:${d.radius}px">${esc(copy.button)}</span>
<span style="color:${c['accent-text']};text-decoration:underline;margin-left:16px">${esc(copy.link)}</span></p>
<p style="color:${c.success}">✓ Success</p><p style="color:${c.warning}">⚠ Warning</p><p style="color:${c.error}">✕ ${esc(copy.error)}</p>
${mono ? `<p style='font:${mono.weights[0]} ${size.sm} ${mono.css}'>mono 0123456789 {}</p>` : ''}</div>
<div class="chips">${Object.entries(c).map(([name, hex]) => `<span><i style="background:${hex};border:1px solid ${c['text-muted']}"></i>${name}<br><code>${hex}</code></span>`).join('')}</div></div>`;
};

const logoRows = (spec, d) => d.logos.map((logo) => {
  const t = d.tokens;
  const word = `<span style='font:${d.fonts.heading.weights.at(-1)} 32px/1.1 ${d.fonts.heading.css}'>${esc(spec.name)}</span>`;
  const [light, dark] = [logoColors(t, 'light'), logoColors(t, 'dark')];
  const mark = (px, colors) => paint(logo, colors, ` width="${px}" height="${px}"`);
  const tile = (title, colors, content, extra = '') => `<figure><div class="tile ${extra}" style="background:${colors.background};color:${colors.ink}">${content}</div><figcaption>${title}</figcaption></figure>`;
  const group = (withAccent) => {
    const [l, k] = [light, dark].map((c) => (withAccent ? c : { ...c, accent: undefined }));
    return `<h5>${withAccent ? 'With the accent colour' : 'Without the accent colour'}</h5><div class="logos">
${tile('Symbol', l, mark(72, l))}
${tile('Horizontal', l, mark(44, l) + word)}
${tile('Stacked', l, mark(56, l) + word, 'stack')}
${tile('On dark', k, mark(44, k) + word)}
${tile('48, 32 and 16px', l, mark(48, l) + mark(32, l) + mark(16, l))}</div>`;
  };
  const icons = Object.entries(iconGrounds(t)).flatMap(([ground, c]) => [true, false].map((withAccent) => {
    if (withAccent && !logo.hasAccent) return '';
    const title = `${ground}, ${withAccent ? 'with' : 'without'} accent`;
    if (withAccent && !c.accent) return `<figure><div class="tile">Not offered</div><figcaption>${title}: the Accent disappears on Main</figcaption></figure>`;
    const colors = { ink: c.ink, accent: withAccent ? c.accent : undefined };
    return `<figure><div class="tile"><span class="icon" style="background:${c.background}">${mark(62, colors)}</span></div><figcaption>${title}</figcaption></figure>`;
  })).join('');
  const [black, white] = [{ background: '#ffffff', ink: '#000000' }, { background: '#000000', ink: '#ffffff' }];
  return `<h4>${esc(logo.label || 'Logo')}</h4>${logo.idea ? `<p>${esc(logo.idea)}</p>` : ''}
${logo.hasAccent ? group(true) : ''}${group(false)}
<h5>App icon options</h5><div class="logos">${icons}</div>
<h5>One colour, and the name alone</h5><div class="logos">
${tile('Black', black, mark(44, black) + word)}
${tile('White', white, mark(44, white) + word)}
${tile('Name only', light, word)}</div>`;
}).join('');

const render = (spec) => {
  const fonts = [...new Map(spec.directions.flatMap((d) => Object.values(d.fonts)).map((f) => [f.url, f])).values()];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(spec.name)} brand preview</title>
${fonts.map((f) => `<link rel="stylesheet" href="${esc(f.url)}">`).join('\n')}
<style>
body{margin:0 auto;max-width:1200px;padding:32px 24px;font:15px/1.5 system-ui,sans-serif;color:#222;background:#fff}
section{border-top:2px solid #222;margin-top:48px;padding-top:16px}h1,h2{margin:0}h3{margin:32px 0 12px}h5{margin:16px 0 8px;font-size:14px}p{margin:0 0 12px}code{font:12px/1.4 ui-monospace,monospace}
.swatches,.panes,.logos{display:grid;gap:16px}.swatches{grid-template-columns:repeat(auto-fit,minmax(200px,1fr))}.panes{grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr))}.logos{grid-template-columns:repeat(auto-fill,minmax(260px,1fr));margin-bottom:24px}
.swatch{display:flex;flex-direction:column;justify-content:flex-end;min-height:130px;padding:16px;border-radius:8px}
.type{border-bottom:1px solid #ddd;padding:8px 0;overflow:hidden}.type code{color:#555}.type p{margin:0}
.pane{padding:24px;border:1px solid #ddd;border-radius:8px}.button{display:inline-block;padding:8px 16px}
.chips{display:flex;flex-wrap:wrap;gap:12px;margin-top:16px;font:12px/1.4 system-ui}.chips span{width:84px}.chips i{display:block;height:28px;border-radius:4px}
figure{margin:0}figcaption{font-size:13px;color:#555;margin-top:4px}.tile{display:flex;align-items:center;justify-content:center;gap:12px;height:150px;border:1px solid #ddd;border-radius:8px;overflow:hidden}.stack{flex-direction:column}.icon{display:flex;align-items:center;justify-content:center;width:96px;height:96px;border-radius:22px;box-shadow:0 0 0 1px #ddd}
#fonts{color:#a40000}
</style></head><body><h1>${esc(spec.name)}</h1><p>${esc(spec.tagline)}</p><p id="fonts"></p>
${spec.directions.map((d) => `<section><h2>${esc(d.label)}</h2><p>${esc(d.idea)}</p>
<h3>Colours</h3><div class="swatches">${swatches(d.tokens)}</div>${d.tokens.warnings.length ? `<ul>${d.tokens.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
<h3>In use</h3><div class="panes">${pane(spec, d, 'light')}${pane(spec, d, 'dark')}</div>
<h3>Typography</h3>${typeRows(d)}
${d.logos.length ? `<h3>Logo</h3>${logoRows(spec, d)}` : ''}</section>`).join('\n')}
<script>
Promise.all(${JSON.stringify(fonts.map((f) => f.family))}.map(async (name) => {
  const faces = await document.fonts.load('16px "' + name + '"').catch(() => []);
  return faces.length ? null : name;
})).then((names) => {
  const missing = [...new Set(names.filter(Boolean))];
  document.body.dataset.fonts = missing.length ? 'missing' : 'loaded';
  if (missing.length) document.getElementById('fonts').textContent = 'Not loaded from Google Fonts: ' + missing.join(', ') + '. You are seeing an installed copy or a fallback font.';
});
</script></body></html>
`;
};

try {
  if (process.argv.length !== 3) fail('Usage: node preview.mjs <brand.json>');
  const [, , file] = process.argv;
  const spec = load(file);
  const page = resolve(dirname(file), 'brand-preview.html');
  writeFileSync(page, render(spec));
  console.log(JSON.stringify({ page, directions: spec.directions.map((d) => ({ label: d.label, accent: d.tokens.brand.accent.hex, logos: d.logos.length, warnings: d.tokens.warnings })) }, null, 2));
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
