// Uses the real page in a real browser, with synthetic tracks in place of the bundled ones.
import { mkdirSync } from 'node:fs';
import { checks, launch, serve } from './harness.mjs';

const TRACKS = [
  { title: 'Steady House', artist: 'Test Signal', genre: 'House', file: '__test/house.wav', license: 'CC0-1.0', source: 'https://example.com/house' },
  { title: 'Song With a Drop and a Rather Long Name', artist: 'Test Signal', genre: 'Techno', file: '__test/song.wav', license: 'CC-BY-4.0', source: 'https://example.com/song' },
  { title: 'Missing File', artist: 'Nobody', genre: 'Ambient', file: '__test/missing.wav', license: 'CC0-1.0', source: 'https://example.com/missing' },
];
mkdirSync('shots', { recursive: true });
const { check, done } = checks();
const server = await serve();
const browser = await launch();
const errors = [];

async function open(width, height) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text()); });
  await page.route('**/src/tracks.ts*', async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(/const TRACKS = \[[\s\S]*?\];/, `const TRACKS = ${JSON.stringify(TRACKS)};`);
    await route.fulfill({ response, body });
  });
  await page.goto(`${server.url}?backend=webgl`);
  await page.waitForSelector('.library button');
  return page;
}
const text = (page, selector) => page.locator(selector).first().textContent();
const hushed = (page) => page.evaluate(() => document.body.classList.contains('hushed'));
const until = async (test, ms = 5000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((f) => setTimeout(f, 60))) if (await test()) return true;
  return false;
};
const overflow = (page) => page.evaluate(() => [...document.querySelectorAll('#ui button, #ui input, #ui p, #ui h1')]
  .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.left < -1 || r.right > innerWidth + 1); }).map((e) => e.className || e.textContent));

async function desktop() {
  const page = await open(1440, 900);
  await page.waitForTimeout(2500);
  await page.screenshot({ path: 'shots/ui-idle.png' });
  check('starts with the track list and no player', await page.locator('.deck').isHidden() && await page.locator('.library li').count() === 3);
  await page.locator('.library button').nth(1).click();
  // Without a graphics card, building the scenes holds the page up for several seconds.
  check('choosing a track plays it', await until(async () => (await page.locator('.main').getAttribute('aria-label')) === 'Pause', 20000));
  check('shows what is playing', (await text(page, '.now .title')).startsWith('Song With a Drop'));
  const links = await page.locator('.credit a').evaluateAll((as) => as.map((a) => a.href));
  check('credits link to the source and the license', links[0] === 'https://example.com/song' && links[1] === 'https://creativecommons.org/licenses/by/4.0/', links.join(' '));
  await page.waitForTimeout(600);
  await page.screenshot({ path: 'shots/ui-playing.png' });
  check('nothing runs off the side at 1440', (await overflow(page)).length === 0, (await overflow(page)).join());
  check('controls hide after about three seconds', await until(() => hushed(page), 6000));
  await page.mouse.move(300, 300);
  check('moving the pointer brings them back', await until(async () => !(await hushed(page)), 800));

  const position = () => page.locator('.seek').evaluate((e) => Number(e.value));
  await page.keyboard.press('Space');
  check('Space pauses', await until(async () => (await page.locator('.main').getAttribute('aria-label')) === 'Play'));
  await page.waitForTimeout(3400);
  check('controls stay while paused', !(await hushed(page)));
  const before = await position();
  await page.keyboard.press('ArrowRight');
  check('Right skips forward 5 s', await until(async () => Math.abs((await position()) - before - 5) < 0.6), `${before} to ${await position()}`);
  await page.keyboard.press('ArrowLeft');
  check('Left skips back 5 s', await until(async () => Math.abs((await position()) - before) < 0.6));
  const volume = () => page.locator('.volume input').evaluate((e) => Number(e.value));
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  check('Down lowers the volume', Math.abs((await volume()) - 0.9) < 0.02, await volume());
  await page.keyboard.press('ArrowUp');
  check('Up raises it', Math.abs((await volume()) - 0.95) < 0.02);
  const pressed = () => page.locator('[data-scene][aria-pressed=true]').textContent();
  await page.keyboard.press('3');
  check('3 chooses the third scene and stops automatic changes', await until(async () => (await pressed()) === 'Ink') && (await page.locator('.auto').getAttribute('aria-pressed')) === 'false');
  await page.keyboard.press('a');
  check('A turns automatic changes back on', (await page.locator('.auto').getAttribute('aria-pressed')) === 'true');
  await page.keyboard.press('p');
  check('P plays the previous track', await until(async () => (await text(page, '.now .title')) === 'Steady House'));
  await page.keyboard.press('n');
  check('N plays the next', await until(async () => (await text(page, '.now .title')).startsWith('Song With')));
  await page.keyboard.press('f');
  check('F enters full screen', await until(() => page.evaluate(() => !!document.fullscreenElement)));
  await page.keyboard.press('f');
  await until(() => page.evaluate(() => !document.fullscreenElement));

  await page.close();
}

async function keyboardAndErrors() {
  const page = await open(1024, 640);
  await page.locator('.library button').nth(1).click();
  check('the list closes when a track is chosen', await until(() => page.evaluate(() => !document.body.classList.contains('library-open'))));
  await until(async () => (await page.locator('.main').getAttribute('aria-label')) === 'Pause');
  await page.keyboard.press('Tab');
  await page.waitForTimeout(3600);
  check('controls stay while the keyboard is on them', !(await hushed(page)));
  const reached = new Set();
  for (let i = 0; i < 24; i++) {
    reached.add(await page.evaluate(() => document.activeElement.getAttribute('aria-label') || document.activeElement.textContent.trim()));
    await page.keyboard.press('Tab');
  }
  const wanted = ['Position', 'Previous track', 'Pause', 'Next track', 'Swarm', 'Passage', 'Auto', 'Volume', 'Tracks', 'Full screen'];
  check('Tab reaches every control', wanted.every((w) => reached.has(w)), wanted.filter((w) => !reached.has(w)).join());
  check('Tab skips the closed track list', !reached.has('Missing FileNobodyAmbient'));

  await page.keyboard.press('t');
  await page.locator('.library button').nth(2).click();
  check('a missing track explains itself', await until(async () => (await text(page, '.notice')).includes('Missing File')), await text(page, '.notice'));
  check('and leaves the list open', await page.evaluate(() => document.body.classList.contains('library-open')));
  await page.locator('.library button').nth(0).click();
  check('another track then plays', await until(async () => (await page.locator('.main').getAttribute('aria-label')) === 'Pause'));
  await page.close();
}

async function phone() {
  const page = await open(390, 844);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: 'shots/ui-phone-idle.png' });
  check('nothing runs off the side at 390, idle', (await overflow(page)).length === 0, (await overflow(page)).join());
  await page.locator('.library button').nth(1).click();
  await until(async () => (await page.locator('.main').getAttribute('aria-label')) === 'Pause');
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'shots/ui-phone-playing.png' });
  check('nothing runs off the side at 390, playing', (await overflow(page)).length === 0, (await overflow(page)).join());
  // The test song drops at 30 seconds.
  await page.locator('.seek').evaluate((e) => { e.value = 12; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); });
  const changed = await until(async () => (await page.locator('[data-scene][aria-pressed=true]').textContent()) !== 'Swarm', 30000);
  check('the scene changes by itself on the drop', changed, `at ${await text(page, '.time')}`);
  await page.close();
}

await Promise.all([desktop(), keyboardAndErrors(), phone()]);
check('no page errors', errors.length === 0, [...new Set(errors)].join('; ').slice(0, 600));
await browser.close();
await server.close();
done();
