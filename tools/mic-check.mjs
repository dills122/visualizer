// Listens through a pretended microphone, which hears what a phone would of a speaker across the room.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RATE, acrossTheRoom, concat, fourOnFloor, mixed, roomNoise } from '../test/signals.ts';
import { checks, launch, serve, wav } from './harness.mjs';

mkdirSync('shots', { recursive: true });
const { check, done } = checks();
const server = await serve({ coarse: true });
const errors = [];
const files = mkdtempSync(join(tmpdir(), 'mic-'));
const until = async (test, ms = 8000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((f) => setTimeout(f, 60))) if (await test()) return true;
  return false;
};

/** A browser whose microphone hears `sound`, and a page in it. */
async function room(name, sound, options = {}) {
  const microphone = join(files, `${name}.wav`);
  writeFileSync(microphone, wav(sound));
  const browser = await launch({ microphone, ...options });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/on purpose/.test(m.text())) errors.push(m.text()); });
  return { browser, page };
}

/** Whether the beat we show falls where it is heard in the room, with the sound -45 dB below full scale, 10 dB above the noise. */
async function timing() {
  const BPM = 124;
  const sound = mixed(acrossTheRoom(fourOnFloor(BPM, 40)), roomNoise(40, -55));
  const { browser, page } = await room('steady', sound);
  await page.route('**/__blank', (r) => r.fulfill({ contentType: 'text/html', body: '<title>Microphone check</title>' }));
  await page.goto(`${server.url}__blank`);
  const r = await page.evaluate(async () => {
    const [{ Player }, { ROOM_DELAY, inputs, openMicrophone }, { MusicTracker }] = await Promise.all([import('/src/audio/player.ts'), import('/src/audio/microphone.ts'), import('/src/music/tracker.ts')]);
    const wait = (ms) => new Promise((f) => setTimeout(f, ms));
    const p = new Player();
    const t = new MusicTracker({ reducedMotion: false });
    let resets = 0;
    p.onReset = (to) => { resets++; t.reset(to); };
    p.onFrames = (f) => t.add(f);
    // What reaches the speakers from here: a microphone that is played back howls.
    let spoken = 0;
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (to, ...rest) {
      if (to instanceof AudioDestinationNode) {
        const meter = this.context.createAnalyser();
        connect.call(this, meter);
        const samples = new Float32Array(2048);
        setInterval(() => { meter.getFloatTimeDomainData(samples); for (const v of samples) spoken = Math.max(spoken, Math.abs(v)); }, 30);
      }
      return connect.call(this, to, ...rest);
    };
    const stream = await openMicrophone(navigator.mediaDevices);
    const list = await inputs(navigator.mediaDevices, stream);
    p.follow(stream, ROOM_DELAY, { room: true });
    resets = 0;
    let last = performance.now();
    const seen = [];
    setInterval(() => {
      const now = performance.now();
      const m = t.update(p.heardTime, (now - last) / 1000, p.songTime);
      last = now;
      seen.push({ at: now, phase: m.beatPhase, bpm: m.bpm, locked: m.locked });
    }, 16);
    await wait(9000);
    // A stretch of what the microphone hears, stamped with the time at which it was heard.
    const reader = new MediaStreamTrackProcessor({ track: stream.getAudioTracks()[0].clone() }).readable.getReader();
    const heard = { from: 0, samples: [] };
    while (heard.samples.length < 4096) {
      const { value } = await reader.read();
      heard.from ||= value.timestamp / 1000;
      const part = new Float32Array(value.numberOfFrames);
      value.copyTo(part, { planeIndex: 0, format: 'f32-planar' });
      heard.samples.push(...part);
      value.close();
    }
    await reader.cancel();
    await wait(1500);
    const playing = p.playing;
    const starts = resets;
    p.unfollow();
    return { list, seen: seen.slice(-200), heard, spoken, playing, starts, left: stream.getTracks().map((x) => x.readyState) };
  });
  const last = r.seen.at(-1);
  check('the inputs have names, and one is in use', r.list.filter((i) => i.inUse).length === 1, JSON.stringify(r.list.map((i) => [i.name, i.inUse])));
  const locked = r.seen.filter((x) => x.locked).length / r.seen.length;
  check('the tempo is found across the room', locked > 0.8 && Math.abs(last.bpm - BPM) < 2.5, `${last.bpm.toFixed(1)} BPM, ${Math.round(locked * 100)}% of the time`);
  // Where in the file that stretch is.
  let [best, place] = [-Infinity, 0];
  for (let at = 0; at + 1024 < sound.length; at++) {
    let [match, power] = [0, 0];
    for (let i = 0; i < 1024; i++) { match += sound[at + i] * r.heard.samples[i]; power += sound[at + i] ** 2; }
    if (match / Math.sqrt(power) > best) [best, place] = [match / Math.sqrt(power), at];
  }
  const offsets = r.seen.map(({ at, phase }) => {
    const beats = (place / RATE + (at - r.heard.from) / 1000) * (BPM / 60);
    const off = phase - (beats - Math.floor(beats));
    return ((off - Math.round(off)) * 60000) / BPM;
  }).sort((a, b) => a - b);
  const middle = offsets[offsets.length >> 1];
  check('the beat falls where it is heard', Math.abs(middle) < 35, `${middle.toFixed(0)} ms`);
  check('nothing is played back', r.spoken === 0, r.spoken);
  check('it counts as playing, from one start', r.playing && r.starts === 1, r.starts);
  check('letting go turns the microphone off', r.left.every((state) => state === 'ended'), r.left.join());
  await browser.close();
}

/** The page itself, under the browser's own rules about sound. */
async function wholePage() {
  const song = acrossTheRoom(concat(fourOnFloor(120, 16), new Float32Array(9 * RATE)));
  const { browser, page } = await room('evening', mixed(song, roomNoise(25, -60)), { strict: true });
  await page.addInitScript(() => {
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    window.streams = [];
    window.asked = [];
    navigator.mediaDevices.getUserMedia = async (options) => {
      const id = options.audio.deviceId?.exact;
      asked.push(id);
      if (window.answer) throw new DOMException('Made to fail', window.answer);
      if (window.unplugged && id === window.unplugged) throw new DOMException('Made to fail', 'OverconstrainedError');
      const stream = await real(options);
      streams.push(stream);
      return stream;
    };
  });
  await page.goto(`${server.url}?backend=webgl`);
  const text = (selector) => page.locator(selector).first().textContent();
  const credit = () => text('.credit');
  const button = () => page.locator('.main').getAttribute('aria-label');
  const listOpen = () => page.evaluate(() => document.body.classList.contains('library-open'));
  const live = () => page.evaluate(() => streams.map((s) => s.getTracks().every((t) => t.readyState === 'live')));
  const none = async () => (await live()).every((on) => !on);
  const use = () => page.getByRole('button', { name: 'Use microphone' }).click();
  const listening = () => until(async () => await page.locator('.deck').isVisible() && await button() === 'Stop listening' && !(await listOpen()), 20000);
  const fits = () => page.evaluate(() => [...document.querySelectorAll('#ui button, #ui p, #ui [role=listbox]')].every((e) => { const r = e.getBoundingClientRect(); return r.width === 0 || (r.left > -1 && r.right < innerWidth + 1); }));
  await page.waitForTimeout(1000);
  await page.screenshot({ path: 'shots/mic-idle.png' });
  check('it is offered beside the tracks', await page.getByRole('button', { name: 'Use microphone' }).isVisible(), await text('.lead'));

  for (const [answer, name, said] of [
    ['NotAllowedError', 'saying no', /stays off/], ['NotFoundError', 'having no microphone', /No microphone/], ['NotReadableError', 'a microphone in use elsewhere', /Another app/],
  ]) {
    await page.evaluate((a) => { window.answer = a; }, answer);
    await use();
    check(`${name} is explained, and leaves the list open`, await until(async () => said.test(await text('.notice'))) && await listOpen() && await page.locator('.deck').isHidden(), await text('.notice'));
  }

  await page.evaluate(() => { window.answer = ''; });
  await use();
  check('it says that it listens', await listening() && /Listening/.test(await text('.now .title')), await text('.now .title'));
  check('and that the microphone is on, with nothing recorded or sent', /microphone is on.*Nothing is recorded or sent/.test(await credit()), await credit());
  check('it hears when there is no music', await until(async () => /no music/.test(await credit()), 30000), await credit());
  check('and when there is', await until(async () => !/no music/.test(await credit()), 30000), await credit());
  check('the inputs can be chosen from', await page.locator('.choice [role=option]').count() === 3 && await page.locator('.choice').isVisible(), await text('.choice'));
  await page.mouse.move(400, 300);
  await page.waitForTimeout(700);
  await page.screenshot({ path: 'shots/mic-listening.png' });
  check('nothing runs off the side at 1440', await fits());
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(3000); // time to draw it at the new size
  await page.mouse.move(200, 300);
  await page.waitForTimeout(700);
  await page.screenshot({ path: 'shots/mic-listening-phone.png' });
  check('nor at 390, with a list of inputs that a finger can hit', await fits() && await page.locator('.choice [role=combobox]').evaluate((e) => e.getBoundingClientRect().height >= 36));

  const using = () => page.evaluate(() => document.querySelector('.choice [role=combobox]').textContent);
  await page.locator('.choice [role=combobox]').click();
  check('the input list opens above the player on a phone', await fits() && await page.locator('.choice [role=listbox]').evaluate((e) => {
    const rect = e.getBoundingClientRect();
    return rect.height > 0 && rect.top >= 0 && rect.bottom <= document.querySelector('.choice button').getBoundingClientRect().top;
  }));
  await page.getByRole('option', { name: 'Fake Audio Input 2', exact: true }).click();
  check('choosing another input moves to it, and lets go of the first', await until(async () => await using() === 'Fake Audio Input 2' && (await live()).join() === 'false,true'), `${await using()}, ${await live()}`);
  await page.locator('.choice [role=combobox]').focus();
  const scene = await text('.scene span');
  await page.keyboard.press(']');
  await page.waitForTimeout(200);
  check('keys pressed in the list of inputs are its own', await text('.scene span') === scene);
  await page.evaluate(() => document.activeElement.blur());

  await page.locator('.main').click();
  check('the stop button turns the microphone off and returns to the list', await until(listOpen) && await page.locator('.deck').isHidden() && await none(), String(await live()));
  await page.screenshot({ path: 'shots/mic-idle-phone.png' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await use();
  check('the choice is remembered', await listening() && await until(async () => await using() === 'Fake Audio Input 2'), await using());
  await page.keyboard.press('t');
  await page.locator('.library ol button').first().click();
  check('picking a track plays it and turns the microphone off', await until(async () => await button() === 'Pause', 20000) && await none(), await text('.now .title'));
  check('and there is no input to choose', await page.locator('.choice').isHidden());

  await page.evaluate(() => { window.unplugged = asked.at(-1); });
  await page.keyboard.press('t');
  await use();
  check('if the chosen input is gone, the usual one is used', await listening() && await page.evaluate(() => asked.at(-1) === undefined) && await until(async () => /Default/.test(await using())), await using());
  await page.evaluate(() => { const [track] = streams.at(-1).getTracks(); track.stop(); track.dispatchEvent(new Event('ended')); });
  check('unplugging it returns to the list, and says why', await until(listOpen) && /unplugged/.test(await text('.notice')) && await none(), await text('.notice'));

  await page.evaluate(() => { const real = navigator.mediaDevices.enumerateDevices.bind(navigator.mediaDevices); navigator.mediaDevices.enumerateDevices = async () => (await real()).filter((d) => d.deviceId === 'default'); });
  await use();
  check('with one input there is nothing to choose', await listening() && await page.locator('.choice').isHidden());
  await page.locator('.main').click();

  await page.route('**/__frame', (r) => r.fulfill({ contentType: 'text/html', body: `<title>Frame</title><iframe allow="microphone 'none'" src="/?backend=webgl"></iframe>` }));
  await page.goto(`${server.url}__frame`);
  const inside = page.frameLocator('iframe');
  await inside.locator('.library ol button').first().waitFor({ state: 'attached' });
  check('a page shown inside another that forbids it does not offer it', await inside.getByRole('button', { name: 'Use microphone' }).count() === 0);
  await browser.close();
}

const all = { timing, wholePage };
const chosen = process.argv.slice(2);
await Promise.all(Object.entries(all).filter(([name]) => !chosen.length || chosen.includes(name)).map(([, run]) => run()));
check('no page errors', errors.length === 0, [...new Set(errors)].join('; ').slice(0, 600));
await server.close();
rmSync(files, { recursive: true });
done();
