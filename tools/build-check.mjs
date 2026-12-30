// Builds the site and plays a track from the result: worklets and asset paths can break only once bundled.
// The result goes into a folder of its own, since whatever is in dist/ may be deployed.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, preview } from 'vite';
import { checks, launch, wav } from './harness.mjs';
import { fourOnFloor } from '../test/signals.ts';

const { check, done } = checks();
const track = { title: 'Built', artist: 'Test', genre: 'House', file: 'tracks/test.wav', license: 'CC0-1.0', source: 'https://example.com' };
const outDir = mkdtempSync(join(tmpdir(), 'visualizer-check-'));
process.on('exit', () => rmSync(outDir, { recursive: true, force: true }));
await build({
  logLevel: 'error',
  build: { outDir, emptyOutDir: true },
  plugins: [{
    name: 'one-test-track',
    enforce: 'pre',
    transform: (code, id) => (id.endsWith('src/tracks.ts') ? code.replace(/TRACKS: Track\[\] = \[[\s\S]*?\];/, `TRACKS: Track[] = ${JSON.stringify([track])};`) : null),
  }],
});
const server = await preview({ logLevel: 'error', build: { outDir }, preview: { port: 0, host: '127.0.0.1' } });
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 480, height: 270 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const body = wav(fourOnFloor(124, 20));
await page.route('**/tracks/test.wav', (r) => r.fulfill({ contentType: 'audio/wav', body }));
// Hold each download to verify the boundary even over a fast loopback connection.
async function hold(pattern) {
  const release = Promise.withResolvers();
  let requested = false;
  await page.route(pattern, async (route) => {
    requested = true;
    await release.promise;
    await route.continue();
  });
  return { requested: () => requested, release: release.resolve };
}
const graphics = await hold('**/three-*.js');
const scenes = await hold('**/factories-*.js');
await page.goto(`${server.resolvedUrls.local[0]}?backend=webgl`, { waitUntil: 'domcontentloaded' });
await page.locator('.library ol button').click();
let at = 0; // slow machines take a while to build the scenes, and the page is held up meanwhile
for (const end = Date.now() + 100_000; at <= 1.5 && Date.now() < end; await page.waitForTimeout(500)) at = await page.locator('.seek').evaluate((e) => Number(e.value), null, { timeout: 100_000 });
check('the player works while graphics are still downloading', graphics.requested() && !scenes.requested() && at > 1.5, `${at.toFixed(1)} s in`);

// Observe a draw to the screen, not just the creation of a WebGL context.
await page.evaluate(() => {
  const proto = WebGL2RenderingContext.prototype;
  const draw = proto.drawArrays;
  proto.drawArrays = function (...args) {
    const result = draw.apply(this, args);
    if (this.canvas.id === 'stage' && !this.getParameter(this.FRAMEBUFFER_BINDING)) {
      this.canvas.dataset.drawn = 'yes';
      proto.drawArrays = draw;
    }
    return result;
  };
});
graphics.release();
await page.waitForSelector('#stage[data-drawn]', { timeout: 100_000 });
check('Swarm draws before the rest of the scenes arrive', scenes.requested() && await page.locator('.scene span').textContent() === 'Swarm');
await page.keyboard.press('3');
await page.keyboard.press('2');
scenes.release();
await page.waitForFunction(() => document.querySelector('.scene span').textContent === 'Dahlia', undefined, { timeout: 100_000 });
check('the last early selection wins', await page.locator('.auto').getAttribute('aria-pressed') === 'false');
const covers = () => page.evaluate(() => performance.getEntriesByType('resource').filter((r) => r.name.endsWith('.jpg')).length);
check('normal playback fetches no preview images', await covers() === 0);
await page.setViewportSize({ width: 390, height: 844 });
await page.keyboard.press('s');
await page.locator('.picker img').evaluateAll((imgs) => Promise.all(imgs.map((img) => img.decode())));
check('only six previews load when opening the picker', await covers() === 6);
await page.locator('.browse').click();
await page.waitForFunction(() => document.querySelector('#results img')?.naturalWidth > 0);
const total = await page.locator('#results [data-scene]').count();
check('the gallery starts with just the rows near the viewport', await covers() < total
  && await page.locator('#results img[src]').count() < total);
const last = page.locator('#results [data-scene]').last();
await last.scrollIntoViewIfNeeded();
await page.waitForFunction(() => document.querySelector('#results [data-scene]:last-child img')?.naturalWidth > 0);
check('the last thumbnail loads when scrolled into view', await last.locator('img').evaluate((img) => img.naturalWidth > 0));
check('the built page has no errors', errors.length === 0, errors.join('; ').slice(0, 500));
await browser.close();
await server.close();
done();
