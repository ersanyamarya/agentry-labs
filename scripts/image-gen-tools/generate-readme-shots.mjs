// Generates the README screenshots (docs/images/web-ui.png and tui.png) from a throwaway demo home, so nothing
// from the real machine appears and the images can be regenerated after a UI change.
// Needs `agentry` on PATH, python3 and Chromium (see package.json). Run: cd scripts/image-gen-tools && npm run shots
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import sharp from 'sharp';

const here = path.dirname(new URL(import.meta.url).pathname);
const out = path.resolve(here, '../../docs/images');
const demo = '/tmp/agentry-demo';
const home = `${demo}/home`;
const env = { ...process.env, AGENTRY_HOME: home, CLAUDE_CONFIG_DIR: `${home}/.claude`, LANG: 'en_US.UTF-8' };
delete env.NO_COLOR;
fs.rmSync(demo, { recursive: true, force: true });
fs.mkdirSync(demo, { recursive: true });
fs.mkdirSync(out, { recursive: true });
const proj = execFileSync('sh', [path.join(here, 'demo-home.sh'), demo], { env, encoding: 'utf8' }).trim().split('\n').at(-1);

const png = async (file, target) => {
  // No dithering: it lightens a band of the dark background.
  await sharp(file).png({ palette: true, quality: 90, effort: 10, dither: 0 }).toFile(target);
  fs.rmSync(file);
  console.log(`wrote ${path.relative(process.cwd(), target)} (${Math.round(fs.statSync(target).size / 1024)} KB)`);
};
const browser = await chromium.launch();

// ---- web UI
const ui = spawn('agentry', ['ui', '--no-open'], { cwd: proj, env });
const url = await new Promise((resolve, reject) => {
  let buf = '';
  const onData = (d) => {
    buf += d;
    const m = buf.match(/http:\/\/\S+/);
    if (m) resolve(m[0]);
  };
  ui.stdout.on('data', onData);
  ui.stderr.on('data', onData);
  setTimeout(() => reject(new Error('agentry ui printed no URL: ' + buf + ' cwd=' + proj)), 15000);
});
const page = await browser.newPage({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 2 });
await page.goto(url);
await page.getByText('release-prep', { exact: false }).first().click();
await page.waitForTimeout(800);
await page.screenshot({ path: '/tmp/web-ui.raw.png' });
ui.kill();
await png('/tmp/web-ui.raw.png', path.join(out, 'web-ui.png'));

// ---- terminal UI: run it in a pty, then replay the bytes in xterm.js so the picture is a real terminal frame
const COLS = 118;
const ROWS = 34;
const SHOWN_ROWS = 28; // the frame is shorter than the terminal: leave the empty lines under it out of the picture
execFileSync('python3', [path.join(here, 'capture-tui.py'), '/tmp/tui.bin', String(COLS), String(ROWS), '9', '\x1b[B|\r' + '|\x1b[B'.repeat(4)], { cwd: proj, env });
const bytes = fs.readFileSync('/tmp/tui.bin').toString('base64');
const xterm = (f) => fs.readFileSync(path.join(here, 'node_modules/@xterm/xterm', f), 'utf8');
const html = `<!doctype html><meta charset="utf-8"><style>${xterm('css/xterm.css')}
body{margin:0;background:#0b0d10;padding:36px}
.win{display:inline-block;background:#12151a;border-radius:12px;border:1px solid #2a2f37;overflow:hidden}
.bar{height:34px;display:flex;align-items:center;gap:8px;padding:0 14px;background:#1a1e24}
.bar i{width:12px;height:12px;border-radius:50%;background:#3a404a;display:block}
.bar span{margin-left:12px;color:#8b93a1;font:12px Menlo,monospace}
#t{padding:14px 18px}
</style><div class="win"><div class="bar"><i></i><i></i><i></i><span>agentry tui</span></div><div id="t"></div></div>
<script>${xterm('lib/xterm.js')}</script>
<script>
const term = new Terminal({ cols: ${COLS}, rows: ${SHOWN_ROWS}, fontFamily: 'Menlo, "DejaVu Sans Mono", monospace', fontSize: 14, lineHeight: 1.15, allowProposedApi: true, cursorBlink: false,
  theme: { background: '#12151a', foreground: '#d7dce4', cursor: '#12151a' } });
term.open(document.getElementById('t'));
term.write(Uint8Array.from(atob('${bytes}'), (c) => c.charCodeAt(0)), () => { document.body.dataset.done = '1'; });
</script>`;
const tpage = await browser.newPage({ viewport: { width: 1400, height: 800 }, deviceScaleFactor: 2 });
await tpage.setContent(html);
await tpage.waitForSelector('body[data-done]');
await tpage.waitForTimeout(400);
await tpage.locator('.win').screenshot({ path: '/tmp/tui.raw.png' });
await browser.close();
await png('/tmp/tui.raw.png', path.join(out, 'tui.png'));
