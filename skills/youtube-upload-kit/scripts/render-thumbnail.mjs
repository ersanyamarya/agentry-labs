#!/usr/bin/env node
// Screenshot a thumbnail page in headless Chrome and save it as a 1280×720 PNG (JPEG when the PNG is over 2 MB).
// Usage: node render-thumbnail.mjs <page.html> --out <thumbnail.png> [--width 1920 --height 1080]
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { height: { type: 'string', default: '1080' }, out: { type: 'string' }, width: { type: 'string', default: '1920' } },
});
if (positionals.length !== 1 || !values.out) {
  console.error('Usage: node render-thumbnail.mjs <page.html> --out <thumbnail.png> [--width 1920 --height 1080]');
  process.exit(1);
}

const has = (cmd) => {
  try {
    execFileSync(process.platform === 'win32' ? 'where' : 'which', [cmd], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};
const chrome = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  ...['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'].filter(has),
].find((p) => p && (fs.existsSync(p) || has(p)));
if (!chrome) {
  console.error('No Chrome, Chromium, Edge or Brave found. Set CHROME_PATH to a Chromium-based browser.');
  process.exit(2);
}
if (!has('ffmpeg')) {
  console.error('ffmpeg is needed to scale the screenshot to 1280×720.');
  process.exit(2);
}

const page = path.resolve(positionals[0]);
const raw = path.join(os.tmpdir(), `thumbnail-${process.pid}.png`);
execFileSync(chrome, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files',
  '--virtual-time-budget=4000', `--window-size=${values.width},${values.height}`, `--screenshot=${raw}`, `file://${page}`,
], { stdio: 'ignore' });

let out = path.resolve(values.out);
fs.mkdirSync(path.dirname(out), { recursive: true });
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', raw, '-vf', 'scale=1280:720:flags=lanczos', out]);
if (fs.statSync(out).size > 2 * 1024 * 1024) {
  const jpg = out.replace(/\.png$/i, '.jpg');
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', raw, '-vf', 'scale=1280:720:flags=lanczos', '-q:v', '3', jpg]);
  fs.rmSync(out);
  out = jpg;
}
fs.rmSync(raw, { force: true });
console.log(JSON.stringify({ bytes: fs.statSync(out).size, out, size: '1280x720' }));
