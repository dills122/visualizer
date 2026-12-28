// Plays audio in a real browser and checks what the analyzer reports.
import { checks, launch, serve } from './harness.mjs';

const { check, done } = checks();
const server = await serve();
const browser = await launch();
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.route('**/__blank', (r) => r.fulfill({ contentType: 'text/html', body: '<title>player check</title>' }));
await page.goto(`${server.url}__blank`);

const r = await page.evaluate(async () => {
  const { Player } = await import('/src/audio/player.ts');
  const wait = (ms) => new Promise((f) => setTimeout(f, ms));
  const p = new Player();
  let frames = [];
  let resets = 0;
  p.onFrames = (f) => frames.push(...f);
  p.onReset = () => resets++;
  // Safari allows sound only for calls made before the click handler first waits.
  const calls = [];
  for (const [on, name] of [[AudioContext.prototype, 'resume'], [HTMLMediaElement.prototype, 'play']]) {
    const real = on[name];
    on[name] = function (...args) { calls.push(name); return real.apply(this, args); };
  }
  p.load('/__test/house.wav');
  const playing = p.play();
  const withinClick = [...calls];
  await playing;
  await wait(500);
  frames = [];
  const [clock, wall] = [p.heardTime, performance.now()];
  await wait(7500);
  const seconds = (performance.now() - wall) / 1000;
  const out = { withinClick, rate: frames.length / seconds, clockRate: (p.heardTime - clock) / seconds, playing: p.playing };
  const last = frames.at(-1);
  out.bpm = 60 / last.beat.period;
  out.confidence = last.beat.confidence;
  out.lead = last.time - p.heardTime;
  p.volume = 0;
  await wait(400);
  frames = [];
  await wait(600);
  out.mutedLevel = Math.max(...frames.map((f) => f.level));
  const before = resets;
  p.seek(20);
  await wait(500);
  out.seekResets = resets - before;
  out.position = p.position;
  out.confidenceAfterSeek = frames.at(-1).beat.confidence;
  await wait(6500);
  p.pause();
  await wait(400);
  frames = [];
  const held = p.songTime;
  await wait(5000); // long enough for the return of the bass to look like a drop
  out.pausedFrames = frames.length;
  out.pausedDrift = p.songTime - held;
  await p.play();
  await wait(1500);
  out.resumed = { drops: frames.filter((f) => f.drop).length, confidence: Math.min(...frames.map((f) => f.beat.confidence)), n: frames.length, resets: resets - before };
  const places = async (file) => {
    p.load(file);
    await p.play();
    await wait(1200);
    // The loudest tones: how high, and where.
    const { tones } = frames.at(-1);
    return [0, 4].filter((i) => tones[i + 1] > 0).map((i) => [30 * (16000 / 30) ** tones[i], tones[i + 2]]).sort((a, b) => a[0] - b[0]);
  };
  out.sides = await places('/__test/sides.wav');
  out.middle = await places('/__test/house.wav');
  const failure = new Promise((f) => p.addEventListener('error', () => f(true), { once: true }));
  p.load('/__test/missing.wav');
  p.play().catch(() => {});
  out.error = await Promise.race([failure, wait(2000).then(() => false)]);
  return out;
});
check('sound starts within the click itself', r.withinClick.includes('resume') && r.withinClick.includes('play'), r.withinClick.join());
check('frames arrive about 86 times a second', Math.abs(r.rate - 86.1 * r.clockRate) < 6, r.rate.toFixed(1));
check('finds the tempo live', Math.abs(r.bpm - 124) < 2.5 && r.confidence > 0.5, `${r.bpm.toFixed(1)} BPM, ${r.confidence.toFixed(2)}`);
check('frames are ready before they are heard', r.lead > -0.02, `${(r.lead * 1000).toFixed(0)} ms`);
check('volume 0 still drives the visuals', r.mutedLevel > 0.3, r.mutedLevel.toFixed(2));
check('a seek resets the analysis once', r.seekResets === 1 && r.confidenceAfterSeek < 0.3 && r.position > 20, `${r.seekResets}, ${r.confidenceAfterSeek.toFixed(2)}`);
check('nothing is analysed while paused, and the song stands still', r.pausedFrames === 0 && Math.abs(r.pausedDrift) < 0.05, `${r.pausedFrames}, ${r.pausedDrift.toFixed(3)} s`);
check('playing on keeps the beat, without a false drop', r.resumed.n > 60 && r.resumed.drops === 0 && r.resumed.confidence > 0.35 && r.resumed.resets === 1, JSON.stringify(r.resumed));
const [low, high] = r.sides;
check('hears which side a sound comes from', Math.abs(low?.[0] - 300) < 5 && low[1] > 0.95 && Math.abs(high?.[0] - 2000) < 10 && high[1] < -0.95, JSON.stringify(r.sides));
check('hears a sound with one channel in the middle', r.middle.length > 0 && r.middle.every(([, place]) => Math.abs(place) < 1e-3), JSON.stringify(r.middle));
check('a missing file raises an error event', r.error === true);
check('no page errors', errors.length === 0, errors.join('; '));
await browser.close();
await server.close();
done();
