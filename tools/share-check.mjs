// Shares the sound of one real browser tab with the visualizer in another.
import { mkdirSync } from 'node:fs';
import { checks, launch, serve } from './harness.mjs';

const MUSIC = 'Some other site';
mkdirSync('shots', { recursive: true });
const { check, done } = checks();
const server = await serve({ coarse: true });
const errors = [];
const until = async (test, ms = 8000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((f) => setTimeout(f, 60))) if (await test()) return true;
  return false;
};

/** A browser with a tab that plays music, and an empty one beside it. */
async function tabs({ strict = false } = {}) {
  const browser = await launch({ shares: MUSIC, strict });
  const context = await browser.newContext({ viewport: { width: 960, height: 600 } });
  for (const [path, title] of [['__music', MUSIC], ['__blank', 'Player check']]) {
    await context.route(`**/${path}`, (r) => r.fulfill({ contentType: 'text/html', body: `<title>${title}</title><button>go</button><audio src="/__test/house.wav"></audio>` }));
  }
  const music = await context.newPage();
  await music.goto(`${server.url}__music`);
  const play = (from = 0) => music.evaluate((s) => { const a = document.querySelector('audio'); a.currentTime = s; return a.play(); }, from);
  if (strict) await music.locator('button').click(); // that site has its own rules about sound to follow
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  return { browser, music, page, play, pause: () => music.evaluate(() => document.querySelector('audio').pause()) };
}

/** Whether the beat we show falls where the other tab's listeners hear it. */
async function timing() {
  const { browser, music, page, play, pause } = await tabs();
  await page.goto(`${server.url}__blank`);
  await play();
  const start = page.evaluate(() => new Promise((ready, failed) => {
    document.querySelector('button').onclick = async () => {
      try {
        const [{ Player }, { shareSound, TAB_DELAY }, { MusicTracker }] = await Promise.all([import('/src/audio/player.ts'), import('/src/audio/share.ts'), import('/src/music/tracker.ts')]);
        const shared = await shareSound(navigator.mediaDevices);
        const p = window.p = new Player();
        window.events = [];
        for (const name of ['state', 'left']) p.addEventListener(name, () => events.push(name));
        window.t = new MusicTracker({ reducedMotion: false });
        window.resets = 0;
        p.onReset = (to) => { resets++; t.reset(to); };
        p.onFrames = (f) => t.add(f);
        window.stream = shared.stream;
        // What reaches the speakers from here: the music must not be heard twice.
        window.spoken = 0;
        const connect = AudioNode.prototype.connect;
        AudioNode.prototype.connect = function (to, ...rest) {
          if (to instanceof AudioDestinationNode) {
            const meter = this.context.createAnalyser();
            connect.call(this, meter);
            const samples = new Float32Array(2048);
            setInterval(() => { meter.getFloatTimeDomainData(samples); for (const v of samples) window.spoken = Math.max(window.spoken, Math.abs(v)); }, 30);
          }
          return connect.call(this, to, ...rest);
        };
        p.follow(shared.stream, TAB_DELAY);
        resets = 0;
        let last = performance.now();
        window.seen = [];
        setInterval(() => {
          const now = performance.now();
          const m = t.update(p.heardTime, (now - last) / 1000, p.songTime);
          last = now;
          seen.push({ at: performance.timeOrigin + now, phase: m.beatPhase, bpm: m.bpm, locked: m.locked, level: m.level });
        }, 16);
        ready(shared.from);
      } catch (error) { failed(error); }
    };
  }));
  await page.waitForTimeout(300);
  await page.locator('button').click();
  check('the tab can be shared', await start === 'tab');
  await page.waitForTimeout(8000);
  const truth = await music.evaluate(() => new Promise((f) => {
    const a = document.querySelector('audio');
    const pairs = [];
    const timer = setInterval(() => { pairs.push([performance.timeOrigin + performance.now(), a.currentTime]); if (pairs.length === 60) { clearInterval(timer); f(pairs); } }, 16);
  }));
  const r = await page.evaluate(() => ({ seen: seen.slice(-120), spoken, playing: p.playing, resets }));
  const last = r.seen.at(-1);
  check('its tempo is found', last.locked && Math.abs(last.bpm - 124) < 2.5, `${last.bpm.toFixed(1)} BPM`);
  const offsets = truth.map(([at, song]) => {
    const near = r.seen.reduce((a, b) => (Math.abs(b.at - at) < Math.abs(a.at - at) ? b : a));
    const beats = (song + (near.at - at) / 1000) * (124 / 60);
    let off = near.phase - (beats - Math.floor(beats));
    off -= Math.round(off);
    return (off * 60000) / 124;
  }).sort((a, b) => a - b);
  const middle = offsets[30];
  check('the beat falls where it is heard', Math.abs(middle) < 35, `${middle.toFixed(0)} ms`);
  check('the music is not played a second time', r.spoken === 0, r.spoken);
  check('it counts as playing, from one start', r.playing && r.resets === 1, r.resets);

  await pause();
  check('when it stops there, it stops here', await until(() => page.evaluate(() => !p.playing)));
  await play(0);
  check('and carries on with it', await until(() => page.evaluate(() => p.playing)));
  await page.evaluate(() => { events.length = 0; });
  await music.close();
  check('closing the tab ends it', await until(() => page.evaluate(() => events.includes('left') && !p.following)));
  const again = await page.evaluate(async () => {
    p.load('/__test/house.wav');
    await p.play();
    await new Promise((f) => setTimeout(f, 1500));
    return { level: t.state?.level ?? seen.at(-1).level, playing: p.playing, position: p.position };
  });
  check('a file plays and is analysed after that', again.playing && again.position > 0.8 && again.level > 0.2, JSON.stringify(again));
  await browser.close();
}

/** The page itself, under the browser's own rules about sound. */
async function wholePage() {
  const { browser, music, page, play, pause } = await tabs({ strict: true });
  await page.addInitScript(() => {
    const real = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getDisplayMedia = async (options) => {
      if (window.answer === 'no') throw new DOMException('Permission denied by user', 'NotAllowedError');
      const stream = await real(options);
      if (window.answer === 'without sound') for (const t of stream.getAudioTracks()) { t.stop(); stream.removeTrack(t); }
      return (window.shared = stream);
    };
  });
  await page.goto(`${server.url}?backend=webgl`);
  const text = (selector) => page.locator(selector).first().textContent();
  const title = () => text('.now .title');
  const button = () => page.locator('.main').getAttribute('aria-label');
  const listOpen = () => page.evaluate(() => document.body.classList.contains('library-open'));
  const sharing = () => page.evaluate(() => window.shared.getAudioTracks()[0].readyState === 'live');
  const share = () => page.getByRole('button', { name: 'follow another tab' }).click({ timeout: 20000 });
  const following = () => until(async () => await page.locator('.deck').isVisible() && await button() === 'Stop listening' && !(await listOpen()), 20000);
  await page.waitForTimeout(1000);
  await page.screenshot({ path: 'shots/share-idle.png' });

  await page.evaluate(() => { window.answer = 'no'; });
  await share();
  await page.waitForTimeout(300);
  check('saying no changes nothing', await listOpen() && await page.locator('.deck').isHidden() && (await text('.notice')) === '');
  await page.evaluate(() => { window.answer = 'without sound'; });
  await share();
  check('sharing without the sound is explained', await until(async () => /sound/.test(await text('.notice'))), await text('.notice'));
  check('and leaves the list open', await listOpen());

  await page.evaluate(() => { window.answer = ''; });
  await share();
  check('sharing a silent tab says what to do', await until(async () => /tab/.test(await title()) && /press play/i.test(await text('.credit')), 20000), await text('.credit'));
  await play();
  check('and then follows its music', await until(async () => /recorded/.test(await text('.credit'))), await text('.credit'));
  check('nothing to seek in, skip or turn down', await page.evaluate(() => ['.scrub', '[data-do=previous]', '[data-do=next]', '.volume'].every((s) => document.querySelector(s).getClientRects().length === 0)));
  check('controls hide, as for any music', await until(() => page.evaluate(() => document.body.classList.contains('hushed')), 9000));
  for (const key of ['Space', 'n', 'p', 'ArrowRight', 'ArrowDown']) await page.keyboard.press(key);
  await page.waitForTimeout(300);
  check('keys for songs do nothing', await button() === 'Stop listening' && /tab/.test(await title()) && await sharing(), await title());
  await page.screenshot({ path: 'shots/share-following.png' });
  await page.setViewportSize({ width: 390, height: 700 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'shots/share-following-narrow.png' });
  await page.setViewportSize({ width: 960, height: 600 });
  await pause();
  check('says so when the music there stops', await until(async () => /press play/i.test(await text('.credit'))));
  await play();

  await page.locator('.main').click();
  check('the stop button ends the sharing and returns to the list', await until(listOpen) && await page.locator('.deck').isHidden() && !(await sharing()));
  await share();
  await following();
  await page.keyboard.press('t');
  await page.locator('.library ol button').first().click({ timeout: 20000 });
  check('picking a track plays it and ends the sharing', await until(async () => await button() === 'Pause', 20000) && !(await sharing()), await title());
  await page.keyboard.press('t');
  await share();
  check('following again stops the track', await following() && await page.locator('.library [aria-current]').count() === 0);

  const mute = await page.context().newPage();
  await mute.addInitScript(() => {
    window.AudioContext = class { constructor() { throw new Error('no sound, on purpose'); } };
    const real = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getDisplayMedia = async (options) => (window.shared = await real(options));
  });
  await mute.goto(`${server.url}?backend=webgl`);
  await mute.getByRole('button', { name: 'follow another tab' }).click({ timeout: 20000 });
  check('if the sound cannot be used, the tab is let go', await until(() => mute.evaluate(() => window.shared?.getAudioTracks()[0].readyState === 'ended' && document.body.classList.contains('library-open') && document.querySelector('.deck').hidden && document.querySelector('.notice').textContent !== '')));
  await mute.close();

  await music.close();
  check('closing the other tab returns to the list, and says why', await until(listOpen) && /other tab/.test(await text('.notice')), await text('.notice'));

  const elsewhere = await page.context().newPage();
  await elsewhere.addInitScript(() => { delete window.CaptureController; });
  await elsewhere.goto(`${server.url}?backend=webgl`);
  await elsewhere.waitForSelector('.library ol button');
  check('a browser that cannot share sound names one that can', await elsewhere.getByRole('button', { name: 'follow another tab' }).count() === 0 && /Chrome/.test(await elsewhere.locator('.library').textContent()));
  await browser.close();
}

const all = { timing, wholePage };
const chosen = process.argv.slice(2);
// One after the other: a page drawn without a graphics card would upset the timing.
for (const [name, run] of Object.entries(all)) if (!chosen.length || chosen.includes(name)) await run();
check('no page errors', errors.length === 0, [...new Set(errors)].join('; ').slice(0, 600));
await server.close();
done();
