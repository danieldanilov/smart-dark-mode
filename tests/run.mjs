// Runs every test page in headless Chrome and checks what the script did.
//   npm test                  the current script
//   npm run test:original     the original script, to see the failures this project fixes
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ORIGINAL = process.argv.includes('--original');
const Q = ORIGINAL ? '?v=orig' : '';

// ---- Static server for the repo -------------------------------------------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
const server = createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  try {
    let body;
    if (pathname === '/exact.user.js') {
      body = (await readFile(join(ROOT, 'smart-dark-mode.user.js'), 'utf8'))
        .replace('const KEEP_HUES = true;', 'const KEEP_HUES = false;');
      if (!body.includes('const KEEP_HUES = false;')) throw new Error('KEEP_HUES line not found');
    } else {
      const file = normalize(join(ROOT, decodeURIComponent(pathname)));
      if (!file.startsWith(ROOT.endsWith(sep) ? ROOT : ROOT + sep)) throw new Error('outside repo');
      body = await readFile(file);
    }
    res.writeHead(200, { 'content-type': TYPES[extname(pathname)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const BASE = `http://127.0.0.1:${server.address().port}/tests/`;

// ---- Browser ----------------------------------------------------------------
// Uses the Chrome you already have, so there is no browser download. Set CHROME_PATH to use another Chromium.
const browser = await chromium.launch(process.env.CHROME_PATH
  ? { executablePath: process.env.CHROME_PATH }
  : { channel: 'chrome' });
const context = await browser.newContext({ viewport: { width: 800, height: 900 }, deviceScaleFactor: 1, colorScheme: 'light' });
const page = await context.newPage();
const decoder = await context.newPage();

let failures = 0;
const report = (ok, name, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};

const isInverted = () => page.evaluate(() => getComputedStyle(document.documentElement).filter !== 'none');

// Reads the average colour of a 5x5 patch at each point of a PNG screenshot.
async function pixels(png, points) {
  return decoder.evaluate(async ({ b64, points }) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + b64;
    await img.decode();
    const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    return Object.fromEntries(Object.entries(points).map(([k, [x, y]]) => {
      const d = ctx.getImageData(x - 2, y - 2, 5, 5).data;
      const sum = [0, 0, 0];
      for (let i = 0; i < d.length; i += 4) { sum[0] += d[i]; sum[1] += d[i + 1]; sum[2] += d[i + 2]; }
      return [k, sum.map((s) => Math.round(s / 25))];
    }));
  }, { b64: png.toString('base64'), points });
}
const luminance = ([r, g, b]) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
const delta = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));

// ---- 1. Dark or light: each page says what it expects in <meta name="expect"> ----
const PAGES = ['light-plain', 'dark-body', 'dark-wrapper', 'dark-oklch', 'dark-colorscheme',
  'light-modal', 'light-hero', 'late-dark', 'spa-dark', 'backdrop', 'dark-band'];
for (const name of PAGES) {
  await page.goto(BASE + name + '.html' + Q);
  await page.waitForTimeout(1500); // late-dark and spa-dark change 400 to 500 ms after load
  const expect = await page.$eval('meta[name=expect]', (m) => m.content);
  const inverted = await isInverted();
  report(inverted === (expect === 'inverted'), `${name}: ${expect}`, inverted ? 'page was inverted' : 'page was left as is');
}

// ---- 2. A page with no background of its own must come out dark everywhere ----
await page.goto(BASE + 'light-plain.html' + Q);
await page.waitForTimeout(1000);
const { below } = await pixels(await page.screenshot(), { below: [400, 850] });
report(luminance(below) < 0.2, 'light-plain: empty area below the content is dark', `rgb(${below})`);

// ---- 2b. "Always dark" is dark before anything can paint ---------------------------
// (Not for the original script, which has no per-site modes.)
if (!ORIGINAL) {
  await page.goto(BASE + 'always-dark-early.html');
  await page.waitForTimeout(300);
  const early = await page.evaluate(() => window.earlyDark);
  report(early === true, 'always-dark-early: dark before <body> exists', early ? 'filter set at document-start' : 'not dark yet at document-start');
}

// ---- 2c. A picture with text drawn over it stays dark; one with nothing over it keeps its colours ----
{
  const spots = { art: [700, 380], photo: [400, 560], layer: [400, 560] };
  await page.goto(BASE + 'backdrop.html?v=none');
  await page.waitForTimeout(500);
  const plain = await pixels(await page.screenshot(), spots);
  await page.goto(BASE + 'backdrop.html' + Q);
  await page.waitForTimeout(1000);
  const seen = await pixels(await page.screenshot(), spots);
  report(luminance(seen.art) < 0.3, 'backdrop: artwork layer behind a sibling headline stays dark', `rgb(${seen.art})`);
  if (!ORIGINAL) {
    report(delta(seen.layer, plain.layer) <= 8, 'backdrop: picture layer with nothing over it keeps its colour', `rgb(${seen.layer}) vs rgb(${plain.layer})`);
  }
}

// ---- 2d. A section that is dark by design stays dark on an inverted page ----
if (!ORIGINAL) {
  await page.goto(BASE + 'dark-band.html');
  await page.waitForTimeout(1000);
  const spots = await page.evaluate(() => {
    const b = document.getElementById('band').getBoundingClientRect(), t = document.getElementById('btn').getBoundingClientRect();
    return { band: [Math.round(b.right - 20), Math.round(b.top + 40)], btn: [Math.round(t.left + 4), Math.round(t.top + 4)] };
  });
  const seen = await pixels(await page.screenshot(), spots);
  report(luminance(seen.band) < 0.3, 'dark-band: a section that is dark by design stays dark', `rgb(${seen.band})`);
  report(luminance(seen.btn) > 0.5, 'dark-band: a small dark element still flips with the page', `rgb(${seen.btn})`);
}

// ---- 3. Images keep their real colours ------------------------------------------
await page.goto(BASE + 'images.html?v=none');
await page.waitForTimeout(1000);
const points = await page.evaluate(() => {
  const mid = (id) => { const r = document.getElementById(id).getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; };
  const nest = document.getElementById('nest').getBoundingClientRect();
  return {
    img: mid('img'), picimg: mid('picimg'), canvas: mid('cv'), cssbg: mid('cssbg'), inline: mid('inline'),
    lazy: mid('lazy'), nestBg: [Math.round(nest.left + 25), Math.round(nest.top + 25)], nestImg: mid('nestimg'),
  };
});
const truth = await pixels(await page.screenshot(), points);

// The page's contrast(0.8) can only be undone up to the edge of the colour range: a channel
// above about 230 or below about 25 comes back pulled in a little. This is what to expect.
const CONTRAST = 0.8;
const clipped = (rgb) => rgb.map((v) => {
  const undone = Math.min(1, Math.max(0, (v / 255 - 0.5) / CONTRAST + 0.5));
  return Math.round(((undone - 0.5) * CONTRAST + 0.5) * 255);
});

async function imageDrift(query, expected) {
  await page.goto(BASE + 'images.html' + query);
  await page.waitForTimeout(1500); // the lazy background image arrives at 500 ms
  const seen = await pixels(await page.screenshot(), points);
  return Object.fromEntries(Object.keys(points).map((k) => [k, delta(seen[k], expected(truth[k]))]));
}
// Mid-saturation colours survive the double flip in the default mode. Strongly saturated
// ones (img, canvas, inline, lazy, nestImg) shift there by design, and are checked with KEEP_HUES = false.
const MUTED = ['picimg', 'cssbg', 'nestBg'];
const LIMIT = 8; // screenshot rounding
const runs = ORIGINAL
  ? [['original', Q, (c) => c, MUTED]]
  : [['default', '', (c) => c, MUTED], ['KEEP_HUES = false', '?v=exact', clipped, Object.keys(points)]];
for (const [label, query, expected, checked] of runs) {
  const drift = await imageDrift(query, expected);
  console.log(`      image colour drift, ${label}: ${Object.entries(drift).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  for (const k of checked) report(drift[k] <= LIMIT, `images (${label}): ${k} keeps its colour`, `drift ${drift[k]}`);
}

await browser.close();
server.close();
console.log(failures ? `\n${failures} failed` : '\nAll passed');
process.exit(failures ? 1 : 0);
