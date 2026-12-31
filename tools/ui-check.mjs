// Uses the real page in a real browser, with synthetic tracks in place of the bundled ones.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as signals from '../test/signals.ts';
import { chunk, latin, utf8 } from '../test/tagged.ts';
import { checks, launch, serve, wav } from './harness.mjs';

const TRACKS = [
  { title: 'Steady House', artist: 'Test Signal', genre: 'House', file: '__test/house.wav', license: 'CC0-1.0', source: 'https://example.com/house' },
  { title: 'Song With a Drop and a Rather Long Name', artist: 'Test Signal', genre: 'Techno', file: '__test/song.wav', license: 'CC-BY-4.0', source: 'https://example.com/song' },
  { title: 'Missing File', artist: 'Nobody', genre: 'Ambient', file: '__test/missing.wav', license: 'CC0-1.0', source: 'https://example.com/missing' },
];
mkdirSync('shots', { recursive: true });
const { check, done } = checks();
const server = await serve({ coarse: true });
const browser = await launch();
const errors = [];

async function open(width, height, before = () => {}, from = browser, tracks = TRACKS) {
  const page = await from.newPage({ viewport: { width, height } });
  await page.addInitScript(before);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/404|Device Lost|on purpose/.test(m.text())) errors.push(m.text()); });
  if (tracks) await page.route('**/src/tracks.ts*', async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(/const TRACKS = \[[\s\S]*?\];/, `const TRACKS = ${JSON.stringify(tracks)};`);
    await route.fulfill({ response, body });
  });
  await page.goto(`${server.url}?backend=webgl`);
  await page.waitForSelector('.library ol button');
  return page;
}
const text = (page, selector) => page.locator(selector).first().textContent();
const showing = (page) => text(page, '.scene span');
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
  await page.locator('.library ol button').nth(1).click();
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
  const pressed = () => showing(page);
  await page.keyboard.press('3');
  check('3 chooses the third scene and stops automatic changes', await until(async () => (await pressed()) === 'Ink') && (await page.locator('.auto').getAttribute('aria-pressed')) === 'false');
  await page.keyboard.press(']');
  check('] goes to the next scene in the list', await until(async () => (await pressed()) !== 'Ink'));
  await page.keyboard.press('[');
  check('[ goes back', await until(async () => (await pressed()) === 'Ink'));
  await page.keyboard.press('s');
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'shots/ui-scenes.png' });
  const genre = page.locator('#genre [role=combobox]');
  const options = page.locator('#genre [role=listbox]');
  const filter = async (name) => {
    await genre.click();
    await options.getByRole('option', { name, exact: true }).click();
  };
  const quick = page.locator('.picker [data-scene]');
  const all = page.locator('#catalog [data-scene]');
  check('six quick picks include the current scene and load before the gallery', await quick.count() === 6
    && await text(page, '.picker [aria-pressed=true]') === 'Ink' && await all.count() === 0);
  await page.locator('.browse').focus();
  await page.keyboard.press('Enter');
  const count = await all.count();
  check('the entire catalog opens above the quick picks', count > 40 && await page.locator('#catalog').isVisible()
    && await page.locator('.picker').isHidden());
  await page.screenshot({ path: 'shots/ui-gallery.png' });
  await genre.click();
  check('the genre list opens and the current choice is checked', await options.isVisible()
    && await options.locator('[role=option]').count() === 9 && await text(page, '#genre [aria-selected=true]') === 'All genres');
  await page.keyboard.press('End');
  await page.keyboard.press('Escape');
  check('Escape dismisses only the choices and cancels navigation', await options.isHidden()
    && await genre.isVisible() && await genre.textContent() === 'All genres');
  await filter('Hip-hop');
  check('clicking an option closes the list and updates the label', await options.isHidden() && await genre.textContent() === 'Hip-hop');
  check('genre suggestions keep the current scene and beta titles', (await pressed()) === 'Ink'
    && await text(page, '#catalog h3') === 'Best match' && await text(page, '#catalog [data-scene=platter]') === 'Helix Beta');
  await page.locator('[data-family=Classics]').click();
  const search = page.locator('.search input');
  await search.pressSequentially('arch');
  check('typing a scene name respects both filters and ignores playback shortcuts', (await pressed()) === 'Ink'
    && await all.count() === 1 && await all.textContent() === 'Archive Beta'
    && (await page.locator('.auto').getAttribute('aria-pressed')) === 'false');
  await search.fill('nothing here');
  await page.locator('.no-scenes button').click();
  check('clear filters restores the full gallery', await all.count() === count);
  await genre.focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  check('keyboard selection commits the highlighted genre', await genre.textContent() === 'Acoustic & folk' && await options.isHidden());
  check('changing genre hides unrelated suggestions without switching scenes', await page.locator('#catalog [data-scene=ink]').count() === 0
    && (await pressed()) === 'Ink');
  await page.locator('#catalog [data-scene=dahlia]').focus();
  check('keyboard focus previews the three music suggestions', await text(page, '.music-fit strong') === 'Dahlia'
    && await page.locator('.music-fit span').count() === 3);
  await page.keyboard.press('Enter');
  check('choosing a scene returns to the quick picks with the new scene in view', await until(async () => (await pressed()) === 'Dahlia')
    && await page.locator('#catalog').isHidden() && await text(page, '.picker [aria-pressed=true]') === 'Dahlia');
  await page.locator('.picker [data-scene=swarm]').click();
  check('the short list stays open to try another', await until(async () => (await pressed()) === 'Swarm')
    && await page.evaluate(() => document.body.classList.contains('scenes-open')));
  await page.locator('.browse').focus();
  await page.keyboard.press('Enter');
  await filter('All genres');
  check('all genres restores the full list and the chosen scene', await all.count() === count
    && await page.locator('#catalog [data-scene=swarm]').getAttribute('aria-pressed') === 'true');
  await genre.focus();
  await page.keyboard.press('Escape');
  check('Escape returns focus from the gallery to View all', await until(() => page.locator('.browse').evaluate((b) => document.activeElement === b), 1000));
  await page.keyboard.press('Escape');
  check('Escape closes the short list', await page.evaluate(() => !document.body.classList.contains('scenes-open')));
  await page.keyboard.press('a');
  check('browsing other genres does not retune Auto', (await text(page, '.auto-genre')) === 'Auto · Electronic');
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
  await page.locator('.library ol button').nth(1).click();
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
  const wanted = ['Position', 'Previous track', 'Pause', 'Next track', 'Swarm', 'Auto', 'Volume', 'Tracks', 'Full screen'];
  check('Tab reaches every control', wanted.every((w) => reached.has(w)), wanted.filter((w) => !reached.has(w)).join());
  check('Tab skips the closed track list', !reached.has('Missing FileNobodyAmbient'));

  await page.keyboard.press('t');
  await page.locator('.library ol button').nth(2).click();
  check('a missing track explains itself', await until(async () => (await text(page, '.notice')).includes('Missing File')), await text(page, '.notice'));
  check('and leaves the list open', await page.evaluate(() => document.body.classList.contains('library-open')));
  await page.locator('.library ol button').nth(0).click();
  check('another track then plays', await until(async () => (await page.locator('.main').getAttribute('aria-label')) === 'Pause'));
  await page.close();
}

/** The controls hide after three seconds, which a slow machine can take to click. Moving the mouse brings them back. */
async function press(page, what) {
  for (let tries = 0; ; tries++) {
    await page.mouse.move(200 + tries, 300);
    try {
      return await what.click({ timeout: 2500 });
    } catch (error) {
      if (tries >= 8) throw error;
    }
  }
}
async function phone() {
  const page = await open(390, 844);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: 'shots/ui-phone-idle.png' });
  await page.locator('[data-do=credits]').click();
  await page.locator('[data-do=full]').click();
  await page.locator('.names summary').last().click();
  check('phone credits fit and keep navigation available', await page.locator('.names').evaluate((e) => e.scrollWidth <= e.clientWidth)
    && await page.locator('.credits-head').evaluate((e) => e.getBoundingClientRect().top >= 0 && e.getBoundingClientRect().right <= innerWidth));
  await page.locator('[data-do=close]').click();
  check('nothing runs off the side at 390, idle', (await overflow(page)).length === 0, (await overflow(page)).join());
  await page.locator('.library ol button').nth(1).click();
  await until(async () => (await page.locator('.main').getAttribute('aria-label')) === 'Pause');
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'shots/ui-phone-playing.png' });
  check('nothing runs off the side at 390, playing', (await overflow(page)).length === 0, (await overflow(page)).join());
  await press(page, page.locator('[data-do=scenes]'));
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'shots/ui-phone-scenes.png' });
  await press(page, page.locator('.browse'));
  await page.locator('#genre [role=combobox]').click();
  await page.getByRole('option', { name: 'Ambient', exact: true }).click();
  check('the last genre is reachable on a phone', await text(page, '#genre [role=combobox]') === 'Ambient');
  await page.locator('.dismiss').click();
  check('nothing runs off the side at 390, choosing a scene', (await overflow(page)).length === 0, (await overflow(page)).join());
  await page.keyboard.press('Escape');
  await page.close();
}

const playing = (page, ms = 20000) => until(async () => (await page.locator('.main').getAttribute('aria-label')) === 'Pause', ms);
const at = (page) => page.locator('.seek').evaluate((e) => Number(e.value));

async function mouseThenKeyboard() {
  const strict = await launch({ strict: true });
  const page = await open(1200, 700, () => {
    window.locks = 0;
    const lock = () => Object.assign(new EventTarget(), { async release() { window.locks--; } });
    Object.defineProperty(navigator, 'wakeLock', { value: { async request() { window.locks++; return lock(); } } });
  }, strict);
  const credits = page.locator('[data-do=credits]');
  const dialog = page.locator('.credits');
  const full = dialog.getByRole('button', { name: 'Full credits and licenses' });
  const names = dialog.locator('.names');
  await credits.click();
  check('credits open with a short list and name each musician once', await full.isVisible() && await names.isHidden()
    && await text(page, '.artists') === 'Test Signal and Nobody.' && await dialog.evaluate((d) => d.offsetHeight < 480));
  await page.screenshot({ path: 'shots/ui-credits.png' });
  await full.click();
  check('the full list includes the artists, sources and licenses', await names.isVisible() && await names.locator('details').count() === 5
    && await names.evaluate((d) => ['FoxSynergy', '160 kbps', 'Permission is hereby granted', 'SIL OPEN FONT LICENSE'].every((w) => d.textContent.includes(w)))
    && await names.locator('a').first().getAttribute('href') === 'https://opengameart.org/content/electric-exodus');
  await page.screenshot({ path: 'shots/ui-full-credits.png' });
  await page.keyboard.press('Space');
  check('shortcuts rest while the credits are open', await dialog.isVisible() && await page.locator('.deck').isHidden());
  await names.locator('summary').first().click();
  check('the individual license can be read', await names.locator('pre').first().isVisible());
  await dialog.getByRole('button', { name: 'Back to short credits' }).click();
  check('back returns focus to the summary action', await full.evaluate((b) => document.activeElement === b));
  await page.keyboard.press('Enter');
  check('the full list starts at the top again', await names.isVisible() && await names.evaluate((d) => d.scrollTop === 0));
  await page.keyboard.press('Escape');
  check('Escape closes the credits', await dialog.isHidden());
  await credits.click();
  check('reopening credits starts with the summary', await full.isVisible() && await names.isHidden());
  await dialog.getByRole('button', { name: 'Close credits' }).click();

  await page.locator('.library ol button').nth(0).click();
  check('sound starts from one click under the browser\'s own rules', await playing(page) && await until(async () => (await at(page)) > 0.3, 20000));
  check('the screen stays awake while playing', await until(() => page.evaluate(() => window.locks === 1)));
  const bar = await page.locator('.seek').boundingBox();
  await page.mouse.click(bar.x + bar.width * 0.4, bar.y + bar.height / 2);
  await page.keyboard.press('Space');
  await until(async () => (await page.locator('.main').getAttribute('aria-label')) === 'Play');
  check('and may sleep when paused', await until(() => page.evaluate(() => window.locks === 0)));
  const before = await at(page);
  await page.keyboard.press('ArrowRight');
  check('after clicking the seek bar, Right still skips 5 s', await until(async () => Math.abs((await at(page)) - before - 5) < 0.3), `${before} to ${await at(page)}`);
  await page.keyboard.press('ArrowDown');
  check('and Down still lowers the volume', Math.abs((await page.locator('.volume input').evaluate((e) => Number(e.value))) - 0.95) < 0.02);
  await page.locator('.seek').focus();
  await page.keyboard.press('ArrowLeft');
  check('arrows on the seek bar itself move 5 s too', await until(async () => Math.abs((await at(page)) - before) < 0.3), await at(page));
  const covered = [];
  for (const width of [1440, 1361, 1360, 1200, 1024, 800, 641, 640, 390, 320]) {
    await page.setViewportSize({ width, height: 700 });
    covered.push(...await page.evaluate((w) => [...document.querySelectorAll('.deck button, .deck input')].filter((e) => {
      const r = e.getBoundingClientRect();
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return r.width > 0 && !e.contains(top) && !top?.contains(e.closest('label'));
    }).map((e) => `${w}: ${e.getAttribute('aria-label') ?? e.textContent}`), width));
  }
  check('no control covers another at any width', covered.length === 0, covered.join(', '));
  await page.setViewportSize({ width: 1200, height: 700 });
  await page.locator('[data-do=next]').click();
  await playing(page);
  await page.keyboard.press('Space');
  await page.waitForTimeout(500);
  check('after clicking Next, Space pauses instead of skipping again', (await text(page, '.now .title')).startsWith('Song With') && (await page.locator('.main').getAttribute('aria-label')) === 'Play');
  await page.locator('.main').click();
  await page.mouse.move(600, 200);
  check('controls hide after a click on one', await until(() => hushed(page), 9000));
  await strict.close();
}

async function brokenSound() {
  const noAudio = await open(800, 500, () => { window.AudioContext = class { constructor() { throw new Error('no sound, on purpose'); } }; });
  await noAudio.locator('.library ol button').nth(0).click();
  check('says so when sound cannot start', await until(async () => (await text(noAudio, '.notice')).includes('could not start the sound')), await text(noAudio, '.notice'));
  await noAudio.close();
  const deaf = await open(800, 500, () => { AudioWorklet.prototype.addModule = async () => { throw new Error('no analysis, on purpose'); }; });
  await deaf.locator('.library ol button').nth(0).click();
  check('plays on when analysis cannot start, and says so', await until(async () => (await text(deaf, '.notice')).includes('cannot analyse'), 20000) && await until(async () => (await at(deaf)) > 0.3, 20000), await text(deaf, '.notice'));
  await deaf.close();
  const missing = await open(800, 500);
  await missing.locator('.library ol button').nth(2).click();
  await until(async () => (await text(missing, '.notice')).includes('Missing File'));
  await until(async () => (await text(missing, '.notice')) === '', 9000);
  await missing.keyboard.press('Space');
  check('pressing play after a failed load explains it again', await until(async () => (await text(missing, '.notice')).includes('Missing File')), await text(missing, '.notice'));
  await missing.close();
}

async function lostGraphics() {
  const page = await open(640, 360);
  const lose = () => page.evaluate(() => { const c = document.querySelector('#stage'); c.dataset.lost = '1'; c.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext(); });
  const picture = async () => (await page.locator('#stage').screenshot()).toString('base64');
  const replacement = () => until(() => page.evaluate(() => !document.querySelector('#stage').dataset.lost), 20000);
  await page.waitForTimeout(11000);
  await lose();
  const replaced = await replacement();
  await page.waitForTimeout(4000);
  const first = await picture();
  await page.waitForTimeout(1500);
  check('the picture comes back after the graphics are lost', replaced && (await picture()) !== first);
  await page.waitForTimeout(9000); // a loss soon after a restart counts as one that will keep happening
  // However long the restart itself takes
  await page.evaluate(() => {
    const usual = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (...of) {
      if (this.id === 'stage' && !this.dataset.slow) for (const until = performance.now() + 10_000, _ = (this.dataset.slow = '1'); performance.now() < until;);
      return usual.apply(this, of);
    };
  });
  await lose();
  await replacement();
  await page.waitForTimeout(1500);
  await lose();
  check('and says so if that keeps happening', await until(async () => (await text(page, '.notice')).includes('Reload the page')), await text(page, '.notice'));
  await page.close();
}

/** Phones held sideways and small windows. */
async function shortWindows() {
  for (const [width, height] of [[844, 390], [667, 375], [960, 560], [1280, 640]]) {
    const page = await open(width, height);
    await page.locator('.library ol button').nth(1).click();
    await until(async () => (await page.locator('.main').getAttribute('aria-label')) === 'Pause', 20000);
    await page.keyboard.press('s');
    await page.waitForTimeout(500);
    const hidden = await page.evaluate(() => [...document.querySelectorAll('.picker button')].filter((b) => {
      const r = b.getBoundingClientRect();
      return [r.top + 4, r.bottom - 4].some((y) => document.elementFromPoint(r.left + r.width / 2, y) !== b);
    }).map((b) => b.textContent));
    await page.screenshot({ path: `shots/ui-short-${width}.png` });
    check(`every scene can be seen and picked at ${width} by ${height}`, hidden.length === 0, hidden.join());
    check(`nothing runs off the side at ${width} by ${height}`, (await overflow(page)).length === 0, (await overflow(page)).join());
    await page.close();
  }
}

/** Not every browser counts a drop as a click, and none starts sound before one. */
async function dropBeforeClick() {
  const page = await open(1024, 640, () => {
    // Held back by hand, since whatever this check runs in the page counts as a click.
    const { play } = HTMLMediaElement.prototype;
    HTMLMediaElement.prototype.play = function () {
      HTMLMediaElement.prototype.play = play;
      return Promise.reject(new DOMException('No click yet', 'NotAllowedError'));
    };
  });
  await page.evaluate(async () => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File([await (await fetch('/__test/house.wav')).blob()], 'Dropped First.wav', { type: 'audio/wav' }));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }));
  });
  const said = await until(async () => (await notice(page)).includes('Press play'));
  check('sound the browser holds back after a drop asks for a press of play', said, await notice(page));
  await page.locator('.main').click();
  check('and that press plays the dropped song', await plays(page, 'Dropped First'), await title(page));
  await page.close();
}

/** Room for more scenes than there are, so that adding some does not break the list. Nothing is drawn. */
async function manyScenes() {
  const page = await browser.newPage();
  await page.addInitScript(() => { HTMLCanvasElement.prototype.getContext = () => null; Object.defineProperty(navigator, 'gpu', { value: undefined }); });
  await page.route('**/src/scenes/index.ts*', async (route) => {
    const response = await route.fetch();
    const extra = `SCENES.push(...[...Array(50 - SCENES.length)].map((_, i) => ({ name: 'scene' + (10 + i), group: ["Matter", "Classics", "Trips"][i % 3] })));`;
    await route.fulfill({ response, body: `${await response.text()}\n${extra}` });
  });
  await page.goto(server.url);
  await page.waitForSelector('.library ol button');
  await page.evaluate(() => {
    document.querySelector('.deck').hidden = false;
    document.querySelector('.notice').style.display = 'none';
    document.body.classList.replace('library-open', 'scenes-open');
    document.querySelector('.library').inert = true;
    document.querySelector('.picker').inert = false;
    document.querySelector('.browse').click();
  });
  for (const [width, height] of [[1440, 900], [1366, 768], [1024, 768], [1280, 640], [960, 560], [844, 390], [667, 375], [390, 844], [360, 640], [320, 568]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(200);
    const missed = await page.evaluate(() => [...document.querySelectorAll('#results [data-scene]')].filter((b) => {
      b.scrollIntoView({ block: 'nearest' });
      const r = b.getBoundingClientRect();
      return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) !== b;
    }).map((b) => b.textContent));
    const total = await page.locator('#results [data-scene]').count();
    check(`50 scenes can be picked at ${width} by ${height}`, total === 50 && missed.length === 0, missed.join());
  }
  await page.close();
}

/** The real list of tracks, which is much longer than the one the other checks use. */
async function trackList() {
  const covered = (page) => page.evaluate(() => [...document.querySelectorAll('.library ol button')].filter((b) => {
    const r = b.getBoundingClientRect();
    return [r.top + 4, r.bottom - 4].some((y) => document.elementFromPoint(r.left + 12, y)?.closest('button') !== b);
  }).map((b) => b.querySelector('.title').textContent));
  const page = await open(1920, 1080, () => {}, browser, null);
  for (const [width, height] of [[1920, 1080], [1440, 900], [1280, 820], [1024, 768], [1280, 640], [844, 390], [390, 844], [320, 600]]) {
    await page.setViewportSize({ width, height });
    // The player takes up room below the list once something plays. On phones the list then scrolls.
    const small = Math.min(width, height) < 460;
    const player = (shown) => page.evaluate((on) => { document.querySelector('.deck').hidden = !on; }, shown);
    await player(!small);
    await page.locator('.library').evaluate((e) => { e.scrollTop = 0; });
    await page.screenshot({ path: `shots/ui-tracks-${width}.png` });
    const size = `${width} by ${height}`;
    const sources = await page.locator('.ways button').evaluateAll((buttons) => buttons.map((b) => {
      const r = b.getBoundingClientRect();
      return r.height >= 44 && b.scrollWidth <= b.clientWidth && r.left >= 0 && r.right <= innerWidth
        && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('button') === b;
    }));
    check(`audio sources are visible and tappable at ${size}`, sources.length === 3 && sources.every(Boolean));
    const first = await covered(page);
    if (width > 460) check(`every track can be seen at ${size}`, first.length === 0, first.join());
    await player(true);
    const last = page.locator('.library ol button').last();
    await last.scrollIntoViewIfNeeded();
    await page.locator('.library').evaluate((e) => { e.scrollTop = e.scrollHeight; });
    const end = await covered(page);
    check(`the last track can be reached at ${size}`, !end.includes(await last.locator('.title').textContent()), end.join());
    const cut = await page.evaluate(() => [...document.querySelectorAll('.library .title, .library .genre')].filter((e) => e.getBoundingClientRect().right > innerWidth).map((e) => e.textContent));
    check(`no track runs off the side at ${size}`, cut.length === 0, cut.join());
  }
  await page.close();
}

// The listener's own songs, as real files.
const short = wav(signals.fourOnFloor(124, 4));
const long = wav(signals.fourOnFloor(124, 30));
const title = (page) => text(page, '.now .title');
const notice = (page) => text(page, '.notice');
const plays = async (page, name, ms = 20000) => await until(async () => (await title(page)) === name, ms) && await playing(page, ms);
const rows = (page) => page.locator('.own li .title').allTextContents();
const libraryIs = (page, open) => until(() => page.evaluate((o) => document.body.classList.contains('library-open') === o, open));
const way = (page, name) => page.locator('.ways button:visible', { hasText: name });

/** Songs from the listener's own computer: picked, played in order, and listed. */
async function ownFiles() {
  const page = await open(1440, 900);
  const file = (name, buffer = long) => ({ name, mimeType: '', buffer });
  const tagged = Buffer.concat([long, chunk('LIST', latin('INFO'), chunk('INAM', utf8('Título')), chunk('IART', utf8('Bänd')), chunk('IGNR', utf8('Rap')))]);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), way(page, 'Play your music').click()]);
  await chooser.setFiles([
    file('10 - Band - Ten.wav'), file('cover.jpg'), file('03 - Nobody - Broken.mp3', Buffer.from('not music at all')),
    file('02 - Band - Two.wav'), file('01.wav', short), file('04.wav', tagged),
  ]);
  check('picked files play at once, first the first by name', await plays(page, '01'), await title(page));
  check('the next follows at the end of one, with title and artist from its name', await plays(page, 'Two') && (await text(page, '.credit')) === 'Band', await title(page));
  await page.keyboard.press('n');
  check('a file that cannot be played is named and passed over', await until(async () => (await notice(page)) === 'This browser cannot play “Broken”.') && await plays(page, 'Título'), await notice(page));
  check('a local genre tag guides Auto when the file metadata arrives', await until(async () => (await text(page, '.auto-genre')) === 'Auto · Hip-hop'));
  check('title and artist come from the tags where there are any', (await text(page, '.credit')) === 'Bänd', await text(page, '.credit'));
  await page.keyboard.press('p');
  check('P passes over it as well', await plays(page, 'Two'), await title(page));
  check('the next untagged file starts fresh', (await text(page, '.auto-genre')) === 'Auto · Shuffle');
  await page.keyboard.press('t');
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'shots/ui-own.png' });
  check('the track list shows them in order', (await rows(page)).join() === '01,Two,Broken,Título,Ten', (await rows(page)).join());
  check('and which one plays', (await page.locator('.own [aria-current] .title').allTextContents()).join() === 'Two');
  await page.locator('.own li button').nth(4).click();
  check('one can be picked from it', await plays(page, 'Ten') && await libraryIs(page, false), await title(page));

  await page.keyboard.press('t');
  await way(page, 'Back to tracks').click();
  await page.locator('.library > ol button').nth(1).click();
  check('the tracks of the page are one step away', await until(async () => (await title(page)).startsWith('Song With')) && await playing(page), await title(page));
  await page.keyboard.press('p');
  check('and then N and P go through those', await until(async () => (await title(page)) === 'Steady House'), await title(page));
  await page.keyboard.press('t');
  await way(page, 'Play your music').click();
  check('“Play your music” brings back the songs chosen before, none of them marked', (await rows(page)).length === 5 && await page.locator('.own [aria-current]').count() === 0);
  await page.close();
}

/** Songs dropped on the page, at moments when it is busy with something else. */
async function ownDrops() {
  const page = await open(1440, 900, () => {
    navigator.mediaDevices.getDisplayMedia = async () => {
      const { stream } = new AudioContext().createMediaStreamDestination();
      window.shared = stream.getAudioTracks()[0];
      return stream;
    };
  });
  const address = page.url();
  const folder = mkdtempSync(join(tmpdir(), 'songs-'));
  mkdirSync(join(folder, 'Album', 'Disc 2'), { recursive: true });
  for (const name of ['2 Second.wav', '10 Tenth.wav', '.hidden.wav', 'Disc 2/1 Later.wav']) writeFileSync(join(folder, 'Album', name), long);
  for (const name of ['notes.txt', 'Album/cover.jpg']) writeFileSync(join(folder, name), 'x');
  // Files held over the page by the browser itself, though it is the developer tools that move them.
  const tools = await page.context().newCDPSession(page);
  const drag = (type, name) => tools.send('Input.dispatchDragEvent', {
    type, x: 700, y: 300, data: { items: [], files: [join(folder, name)], dragOperationsMask: 1 },
  });
  const invited = (yes) => until(async () => (await page.locator('.invitation').isVisible()) === yes, 3000);

  await page.locator('.library ol button').nth(0).click();
  await playing(page);
  await page.keyboard.press('t'); // or the controls would hide
  await page.locator('[data-do=credits]').click();
  await drag('dragEnter', 'notes.txt');
  await drag('dragOver', 'notes.txt');
  check('files held over the page are invited in, even over the credits', await invited(true) && await page.locator('.credits').evaluate((d) => !d.open));
  await page.screenshot({ path: 'shots/ui-own-drop.png' });
  await page.locator('.invitation').dispatchEvent('dragleave');
  check('and the invitation goes when they leave', await invited(false));
  await drag('dragOver', 'notes.txt');
  await drag('dragOver', 'notes.txt'); // the first only tells the browser that the invitation has gone
  const again = await invited(true);
  await drag('dragCancel', 'notes.txt');
  await page.mouse.move(600, 300);
  check('or when the browser does not say that they have', again && await invited(false));
  await drag('dragEnter', 'notes.txt');
  await drag('drop', 'notes.txt');
  check('a drop without music says so and changes nothing', await until(async () => (await notice(page)) === 'There is no music in that.') && (await title(page)) === 'Steady House' && await invited(false), await notice(page));
  await drag('dragEnter', 'Album');
  await drag('drop', 'Album');
  check('a dropped folder plays, its own songs before those in the folders inside', await plays(page, '2 Second') && (await rows(page)).join() === '2 Second,10 Tenth,1 Later', (await rows(page)).join());
  check('the page stays where it is', page.url() === address);

  await page.keyboard.press('t');
  await way(page, 'Back to tracks').click();
  await way(page, 'Share tab audio').click();
  const following = await until(async () => /^Following/.test(await title(page)));
  await drag('dragEnter', 'Album/2 Second.wav');
  await drag('drop', 'Album/2 Second.wav');
  check('a drop while following a tab plays, and lets go of the tab', following && await plays(page, '2 Second')
    && await page.evaluate(() => window.shared.readyState === 'ended' && !document.querySelector('.deck.live')));
  rmSync(folder, { recursive: true });

  await page.setViewportSize({ width: 390, height: 844 });
  const drop = (count) => page.evaluate((n) => {
    const data = new DataTransfer();
    for (let i = 1; i <= n; i++) data.items.add(new File(['nothing to hear'], `${i} - A Band With Some Name - A Song Whose Name Goes On ${i}.mp3`));
    const from = performance.now();
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: data, cancelable: true }));
    return new Promise((done) => { requestAnimationFrame(() => setTimeout(() => done(performance.now() - from))); });
  }, count);
  await drop(12);
  check('when none can be played it says so, and stops trying', await until(async () => (await notice(page)) === 'This browser cannot play any of these songs.') && await libraryIs(page, true), await notice(page));
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'shots/ui-own-phone.png' });
  check('nothing runs off the side at 390', (await overflow(page)).length === 0, (await overflow(page)).join());
  await page.setViewportSize({ width: 1440, height: 900 });
  const took = await drop(5000); // most of which is drawing the picture without a graphics card
  check('thousands of songs do not hold the page up', took < 3000 && (await rows(page)).length === 5000, `${Math.round(took)} ms`);
  await page.close();
}

/** Runs alone: with other pages drawing, a machine without a graphics card can fall seconds behind and miss the drop. */
async function changesOnDrop() {
  const page = await open(390, 844);
  await page.locator('.library ol button').nth(1).click();
  await until(async () => (await page.locator('.main').getAttribute('aria-label')) === 'Pause', 20000);
  // The test song drops at 30 seconds.
  await page.locator('.seek').evaluate((e) => { e.value = 12; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); });
  // Browse a single result while Auto prepares a different scene. The filter must never limit its pool.
  await page.keyboard.press('s');
  await page.locator('.browse').click();
  await page.locator('#genre [role=combobox]').click();
  await page.getByRole('option', { name: 'Hip-hop', exact: true }).click();
  await page.locator('.search input').fill('Swarm');
  const automatic = async () => (await page.locator('.auto').getAttribute('aria-pressed')) === 'true'
    && (await text(page, '.auto-genre')) === 'Auto · Electronic';
  check('opening and filtering the gallery leaves Auto on the track genre', await automatic()
    && await page.locator('#results [data-scene]').count() === 1);
  // Follow the song clock, even on a machine too slow to draw every frame.
  const past = async (at) => Number(await page.locator('.seek').inputValue()) >= at;
  const changed = async () => (await showing(page)) !== 'Swarm';
  const reached = await until(async () => (await changed()) || (await past(33)), 80000);
  check('Swarm stays through the first three seconds of the drop', reached && !(await changed()), `at ${await text(page, '.time')}`);
  const scripts = [];
  page.on('request', (request) => { if (request.resourceType() === 'script') scripts.push(request.url()); });
  await until(async () => (await changed()) || (await past(37)), 20000);
  check('Auto changes scene after Swarm opens out', await changed(), `at ${await text(page, '.time')}`);
  check('Auto switches without fetching scene code on the beat', scripts.length === 0, scripts.join(', '));
  check('Auto keeps playing through a filtered gallery without moving the search', await automatic()
    && await page.locator('#catalog').isVisible() && (await page.locator('.search input').inputValue()) === 'Swarm'
    && await page.locator('#results [aria-pressed=true]').count() === 0);
  await page.locator('.dismiss').click();
  check('the quick picks follow Auto', await text(page, '.picker [aria-pressed=true]') === await showing(page)
    && await page.locator('.picker [data-scene]').count() === 6);
  await page.locator('.browse').click();
  await page.locator('#results [data-scene=swarm]').click();
  check('manually choosing a gallery scene takes over from Auto', await until(async () => !(await changed()))
    && await page.locator('.auto').getAttribute('aria-pressed') === 'false');
  await page.locator('.auto').click();
  check('Auto resumes with the track genre after a manual choice', await automatic());
  await page.close();
}

const all = { desktop, keyboardAndErrors, phone, mouseThenKeyboard, brokenSound, lostGraphics, shortWindows, trackList, manyScenes, ownFiles, ownDrops, dropBeforeClick, changesOnDrop };
const chosen = process.argv.slice(2);
const runs = Object.entries(all).filter(([name]) => !chosen.length || chosen.includes(name)).map(([, run]) => run);
// Three pages drawn without a graphics card are all that most machines can take at once.
const alone = runs.at(-1) === changesOnDrop ? [runs.pop()] : [];
while (runs.length) await Promise.all(runs.splice(0, 3).map((run) => run()));
for (const run of alone) await run();
check('no page errors', errors.length === 0, [...new Set(errors)].join('; ').slice(0, 600));
await browser.close();
await server.close();
done();
