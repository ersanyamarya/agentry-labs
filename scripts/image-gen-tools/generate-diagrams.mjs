// Renders each docs/images/src/*.html diagram (inline SVG, made with the diagram-design skill) to docs/images/<name>.png.
// Run: cd scripts/image-gen-tools && npm run diagrams
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import sharp from 'sharp';

const here = path.dirname(new URL(import.meta.url).pathname);
const dir = path.resolve(here, '../../docs/images');
const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 2 });
for (const file of fs.readdirSync(path.join(dir, 'src')).filter((f) => f.endsWith('.html')).sort()) {
  await page.goto(`file://${path.join(dir, 'src', file)}`);
  await page.evaluate(() => document.fonts.ready);
  const raw = path.join('/tmp', file.replace('.html', '.raw.png'));
  await page.locator('svg').first().screenshot({ path: raw });
  const out = path.join(dir, file.replace('.html', '.png'));
  await sharp(raw).png({ palette: true, quality: 90, effort: 10 }).toFile(out);
  fs.rmSync(raw);
  console.log(`wrote ${path.relative(process.cwd(), out)} (${Math.round(fs.statSync(out).size / 1024)} KB)`);
}
await browser.close();
