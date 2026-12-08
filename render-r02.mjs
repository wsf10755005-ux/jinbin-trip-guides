import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const docs = path.join(root, 'docs');
const workspace = path.dirname(root);
const runtimeModules = process.env.JINBIN_NODE_MODULES ||
  'C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1205-1369-0_26.1205.1369.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules';
const { chromium } = await import(pathToFileURL(path.join(runtimeModules, 'playwright/index.mjs')).href);
const posterOnly = process.argv.includes('--poster-only');
const responsiveOnly = process.argv.includes('--responsive-only');
assert.ok(!(posterOnly && responsiveOnly), 'Choose only one render mode');
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  try {
    const url = new URL(req.url || '/', 'http://localhost');
    let filename = path.resolve(docs, '.' + decodeURIComponent(url.pathname));
    if (!filename.startsWith(docs + path.sep) && filename !== docs) throw new Error('Invalid path');
    if (fs.statSync(filename).isDirectory()) filename = path.join(filename, 'index.html');
    res.writeHead(200, { 'Content-Type': mime[path.extname(filename)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(fs.readFileSync(filename));
  } catch { res.writeHead(404); res.end('Not found'); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 1, locale: 'zh-TW', timezoneId: 'Asia/Taipei' });
  page.on('pageerror', error => errors.push(error.message));
  if (!responsiveOnly) {
    await page.goto(`${origin}/r02/itinerary.html`, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    const text = await page.locator('#poster').innerText();
    for (const label of ['台中海洋館', '國家漫畫博物館 NTMC', '07:30–08:00', '14:30–16:00', '16:30 起', '10:20–11:20', '11:40–12:45', '依登記安排參加']) assert.ok(text.includes(label), `Poster missing ${label}`);
    assert.equal(/埔里酒廠|09:15|SUP|自由選/.test(text), false, 'Poster retains an old itinerary detail');
    const fonts = await page.evaluate(() => ({ serif: document.fonts.check('700 57px "Noto Serif TC"', '台中南投'), sans: document.fonts.check('600 29px "Noto Sans TC"', '國家漫畫博物館') }));
    assert.equal(fonts.serif && fonts.sans, true, 'Wait for the intended real fonts');
    assert.equal(await page.evaluate(() => [...document.images].every(image => image.complete && image.naturalWidth > 0)), true);
    const poster = page.locator('#poster');
    const output = path.join(docs, 'assets/r02-itinerary.png');
    await poster.screenshot({ path: output });
    fs.copyFileSync(output, path.join(workspace, 'output/r02-itinerary-copy.png'));
    console.log(JSON.stringify({ poster: output, box: await poster.boundingBox(), fonts, bytes: fs.statSync(output).size,
      sha256: crypto.createHash('sha256').update(fs.readFileSync(output)).digest('hex') }));
  }
  if (!posterOnly) {
    const previews = path.join(workspace, 'tmp/pdfs/r02-20261208');
    fs.mkdirSync(previews, { recursive: true });
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${origin}/r02/`, { waitUntil: 'networkidle' });
      await page.evaluate(() => document.fonts.ready);
      const text = await page.locator('body').innerText();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${width}px horizontal overflow`);
      assert.equal(/埔里酒廠|09:15|SUP|自由選/.test(text), false, `${width}px has a retired itinerary detail`);
      assert.ok(text.includes('國家漫畫博物館'), `${width}px is not the updated guide`);
      assert.equal(await page.evaluate(() => [...document.images].filter(image => image.getBoundingClientRect().top < innerHeight).every(image => image.complete && image.naturalWidth > 0)), true);
      await page.screenshot({ path: path.join(previews, `r02-guide-${width}.png`), fullPage: true });
      if (width === 390) {
        await page.locator('#explore').screenshot({ path: path.join(previews, 'r02-explore-390.png') });
        await page.locator('#morning').screenshot({ path: path.join(previews, 'r02-morning-390.png') });
      }
      console.log(JSON.stringify({ guideWidth: width, noHorizontalOverflow: true, updatedCopy: true }));
    }
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
