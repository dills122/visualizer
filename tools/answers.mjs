// Measures whether a scene answers to singing: someone sings for three seconds and rests for three, over a soft
// chord without drums, while the scene is drawn with time stepped by hand.
//   node tools/answers.mjs --scene ink [--backend webgpu] [--voice drums]
// Prints how much more the picture changes while someone sings than while nobody does, and in the moment that a
// syllable starts than just before. 1.0 means that it does not care. With --voice drums, a beat takes the singer's place.
import { parseArgs } from 'node:util';
import { launch, serve } from './harness.mjs';

const { values: o } = parseArgs({ options: {
  scene: { type: 'string', default: 'ink' }, backend: { type: 'string', default: 'webgpu' }, size: { type: 'string', default: '320x180' },
  voice: { type: 'string', default: 'singer' }, palette: { type: 'string', default: '0' },
} });
const [width, height] = o.size.split('x').map(Number);
const server = await serve();
const browser = await launch();
const page = await browser.newPage({ viewport: { width, height } });
const problems = [];
page.on('pageerror', (e) => problems.push(e.message));
await page.route('**/__blank', (r) => r.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' }));
await page.goto(`${server.url}__blank`);

const { changes, starts, sings } = await page.evaluate(async ({ o, width, height }) => {
  const [{ Stage }, { Analyzer }, { MusicTracker }, { PALETTES }, signals] = await Promise.all([
    import('/src/render/stage.ts'), import('/src/audio/analyzer.ts'), import('/src/music/tracker.ts'),
    import('/src/render/palette.ts'), import('/test/signals.ts'),
  ]);
  const [seconds, turn, from] = [14, 3, 2];
  const sings = (t) => Math.floor(t / turn) % 2 === 1;
  const song = signals.singing(124, seconds);
  const beats = Array.from({ length: 28 }, (_, n) => ({ at: (n * 60) / 124 }));
  const voice = o.voice === 'drums' ? signals.fourOnFloor(124, seconds) : song.samples;
  const starts = (o.voice === 'drums' ? beats : song.notes).map((n) => n.at).filter((t) => sings(t) && sings(t + 0.2));
  const samples = signals.over(signals.pad(seconds), voice, 6).map((v, i) => {
    const t = i / signals.RATE;
    const edge = Math.min(t % turn, turn - (t % turn)) / 0.03;
    return sings(t) ? v * Math.min(1, edge) : 0;
  });
  const chord = signals.pad(seconds);
  for (let i = 0; i < samples.length; i++) samples[i] += 0.25 * chord[i];
  const canvas = document.querySelector('canvas');
  const stage = await Stage.create(canvas, { forceWebGL: o.backend === 'webgl' });
  stage.resize(width, height);
  stage.setPalette(PALETTES[Number(o.palette)].stops);
  const tracker = new MusicTracker({ reducedMotion: false });
  tracker.add(new Analyzer(signals.RATE).push(samples));
  stage.setScene(o.scene, 0);
  const [across, down] = [64, 36];
  const small = new OffscreenCanvas(across, down).getContext('2d', { willReadFrequently: true });
  const changes = [];
  let before = null;
  for (let t = 0; t < seconds - 1; t += 1 / 30) {
    const m = tracker.update(t, 1 / 30);
    if (t < from) continue;
    stage.render(m);
    small.drawImage(canvas, 0, 0, across, down);
    const now = small.getImageData(0, 0, across, down).data;
    if (before) changes.push([t, now.reduce((sum, v, i) => sum + (i % 4 === 3 ? 0 : Math.abs(v - before[i])), 0) / (across * down * 3)]);
    before = now;
    await stage.renderer.backend.device?.queue.onSubmittedWorkDone();
    await new Promise((f) => setTimeout(f, 0));
  }
  return { changes, starts, sings: changes.map(([t]) => sings(t - 0.1) && sings(t)) };
}, { o, width, height });

const mean = (list) => list.reduce((a, b) => a + b, 0) / Math.max(1, list.length);
const settled = changes.map(([t, v], i) => [t, v, sings[i]]).filter(([t]) => t > 3);
const within = (from, to) => mean(settled.filter(([t]) => starts.some((s) => t > s + from && t <= s + to)).map(([, v]) => v));
const singing = mean(settled.filter(([, , s]) => s).map(([, v]) => v));
const resting = mean(settled.filter(([, , s], i) => !s && !settled[Math.max(0, i - 15)][2]).map(([, v]) => v));
console.log(`${o.scene.padEnd(9)} changes ${(singing / resting).toFixed(1)} times as much while ${o.voice === 'drums' ? 'the drums play' : 'someone sings'} (${resting.toFixed(2)} to ${singing.toFixed(2)}), `
  + `and ${(within(0.02, 0.19) / within(-0.13, 0.02)).toFixed(2)} times as much right after a ${o.voice === 'drums' ? 'beat' : 'syllable'} as just before`);
if (problems.length) { console.log('PROBLEMS\n' + [...new Set(problems)].join('\n').slice(0, 3000)); process.exitCode = 1; }
await browser.close();
await server.close();
