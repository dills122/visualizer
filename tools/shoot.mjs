// Renders a scene at chosen moments of a synthetic song, stepping time by hand so the result
// does not depend on how fast this machine is.
//   node tools/shoot.mjs --scene ink --at break,drop --backend webgpu [--size 640x360] [--warm 3]
//   node tools/shoot.mjs --scene ink --flash [--strobe 240]   measures flashing under a very fast beat instead
import { mkdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { launch, serve } from './harness.mjs';

const { values: o } = parseArgs({ options: {
  scene: { type: 'string', default: 'ink' }, at: { type: 'string', default: 'break,drop' },
  backend: { type: 'string', default: 'webgpu' }, size: { type: 'string', default: '640x360' },
  warm: { type: 'string', default: '3' }, palette: { type: 'string', default: '0' }, fps: { type: 'string', default: '30' },
  quality: { type: 'string' }, flash: { type: 'boolean', default: false }, strobe: { type: 'string', default: '240' }, out: { type: 'string', default: 'shots' },
} });
const [width, height] = o.size.split('x').map(Number);
const server = await serve();
const browser = await launch();
const page = await browser.newPage({ viewport: { width, height } });
const problems = [];
page.on('pageerror', (e) => problems.push(e.message));
page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !m.text().includes('GPU stall due to ReadPixels')) problems.push(m.text()); });
await page.route('**/__blank', (r) => r.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' }));
await page.goto(`${server.url}__blank`);

const result = await page.evaluate(async ({ o, width, height }) => {
  const [{ Stage }, { Analyzer }, { MusicTracker }, { PALETTES }, signals] = await Promise.all([
    import('/src/render/stage.ts'), import('/src/audio/analyzer.ts'), import('/src/music/tracker.ts'),
    import('/src/render/palette.ts'), import('/test/signals.ts'),
  ]);
  const song = signals.songWithDrop(128);
  const names = { groove: 12, break: song.dropAt - 2, drop: song.dropAt + 0.45, full: song.dropAt + 9 };
  const samples = o.flash ? signals.fourOnFloor(Number(o.strobe), 14) : song.samples;
  const frames = new Analyzer(signals.RATE).push(samples);
  const canvas = document.querySelector('canvas');
  const stage = await Stage.create(canvas, { forceWebGL: o.backend === 'webgl', quality: o.quality });
  stage.resize(width, height);
  stage.setPalette(PALETTES[Number(o.palette)].stops);
  stage.setScene(o.scene, 0);
  const tracker = new MusicTracker({ reducedMotion: false });
  const fps = Number(o.fps);
  const labels = o.flash ? [] : o.at.split(',');
  const moments = o.flash ? [13] : labels.map((a) => names[a] ?? Number(a)).sort((a, b) => a - b);
  const shots = [];
  const light = [];
  const small = new OffscreenCanvas(48, 27).getContext('2d', { willReadFrequently: true });
  let rendered = 0;
  const started = performance.now();
  tracker.add(frames);
  for (let t = 0; t <= moments.at(-1) + 1e-6; t += 1 / fps) {
    const m = tracker.update(t, 1 / fps);
    const warming = o.flash ? t >= 9 : moments.some((x) => t >= x - Number(o.warm) && t <= x + 1e-6);
    if (!warming) continue;
    stage.render(m);
    rendered++;
    if (o.flash) {
      small.drawImage(canvas, 0, 0, 48, 27);
      const d = small.getImageData(0, 0, 48, 27).data;
      const cell = [];
      for (let i = 0; i < d.length; i += 4) {
        const l = [d[i], d[i + 1], d[i + 2]].map((v) => (v / 255) ** 2.2);
        cell.push(0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2]);
      }
      light.push([t, cell]);
    }
    const due = moments.findIndex((x) => Math.abs(x - t) <= 0.5 / fps);
    if (labels.length && due >= 0 && !shots[due]) shots[due] = canvas.toDataURL('image/png');
    await stage.renderer.backend.device?.queue.onSubmittedWorkDone();
    await new Promise((f) => setTimeout(f, 0));
  }
  return { backend: stage.backend, shots, light, msPerFrame: (performance.now() - started) / rendered, labels: labels.sort((a, b) => (names[a] ?? Number(a)) - (names[b] ?? Number(b))) };
}, { o, width, height });

mkdirSync(o.out, { recursive: true });
result.shots.forEach((url, i) => {
  const file = `${o.out}/${o.scene}-${result.labels[i]}-${result.backend}.png`;
  writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
  console.log(file);
});
console.log(`${o.scene} on ${result.backend}: ${result.msPerFrame.toFixed(0)} ms a frame in software`);
if (o.flash) {
  // A flash is a rise and a fall of 10% or more in relative luminance, over a quarter of the screen.
  const cells = result.light[0][1].length;
  const turns = Array.from({ length: cells }, (_, c) => {
    let low = Infinity, high = -Infinity, direction = 0;
    const at = [];
    for (const [t, values] of result.light) {
      const v = values[c];
      if (direction >= 0) { high = Math.max(high, v); if (high - v >= 0.1) { at.push(t); direction = -1; low = v; } }
      if (direction <= 0) { low = Math.min(low, v); if (v - low >= 0.1) { if (direction < 0) at.push(t); direction = 1; high = v; } }
    }
    return at;
  });
  let worst = 0;
  for (const [t] of result.light) {
    const flashing = turns.filter((at) => at.filter((x) => x >= t && x < t + 1).length > 6).length;
    worst = Math.max(worst, flashing / cells);
  }
  const ok = worst < 0.25;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${o.scene} at ${o.strobe} BPM: area flashing more than three times a second: ${(worst * 100).toFixed(0)}% (limit 25%)`);
  if (!ok) process.exitCode = 1;
}
if (problems.length) { console.log('PROBLEMS\n' + [...new Set(problems)].join('\n').slice(0, 3000)); process.exitCode = 1; }
await browser.close();
await server.close();
