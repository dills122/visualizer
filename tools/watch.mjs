// Plays a bundled track in the real page and saves pictures of what a listener sees, in shots/.
//   node tools/watch.mjs --track 0 --from 14 --at 2,8,14 [--size 960x540] [--backend webgl]
import { mkdirSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { launch, serve } from './harness.mjs';

const { values: o } = parseArgs({ options: {
  track: { type: 'string', default: '0' }, from: { type: 'string', default: '0' }, at: { type: 'string', default: '2,8,14' },
  size: { type: 'string', default: '960x540' }, backend: { type: 'string', default: 'webgl' },
} });
const [width, height] = o.size.split('x').map(Number);
const server = await serve();
const browser = await launch();
const page = await browser.newPage({ viewport: { width, height } });
const problems = [];
page.on('pageerror', (e) => problems.push(e.message));
page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !m.text().includes('GL Driver Message (OpenGL, Performance')) problems.push(m.text()); });
await page.goto(`${server.url}?backend=${o.backend}`);
await page.locator('.library ol button').nth(Number(o.track)).click();
await page.waitForFunction(() => Number(document.querySelector('.seek').max) > 5);
await page.locator('.seek').evaluate((e, v) => { e.value = v; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); }, o.from);
mkdirSync('shots', { recursive: true });
const started = Date.now();
for (const [i, at] of o.at.split(',').map(Number).entries()) {
  await page.waitForTimeout(Math.max(0, at * 1000 - (Date.now() - started)));
  const file = `shots/watch-${o.track}-${i}.png`;
  await page.screenshot({ path: file });
  console.log(file, await page.evaluate(() => `${document.querySelector('.time').textContent} ${document.querySelector('.scene span').textContent}`));
}
if (problems.length) { console.log('PROBLEMS\n' + [...new Set(problems)].join('\n').slice(0, 2000)); process.exitCode = 1; }
await browser.close();
await server.close();
