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
await page.goto(`${server.resolvedUrls.local[0]}?backend=webgl`);
await page.locator('.library ol button').click();
let at = 0; // slow machines take a while to build the scenes, and the page is held up meanwhile
for (const end = Date.now() + 100_000; at <= 1.5 && Date.now() < end; await page.waitForTimeout(500)) at = await page.locator('.seek').evaluate((e) => Number(e.value), null, { timeout: 100_000 });
check('the built page plays a track', at > 1.5, `${at.toFixed(1)} s in`);
check('the built page has no errors', errors.length === 0, errors.join('; ').slice(0, 500));
await browser.close();
await server.close();
done();
