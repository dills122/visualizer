// Renders a scene at chosen moments of a synthetic song, or of a bundled track, stepping time by hand so the result
// does not depend on how fast this machine is.
//   node tools/shoot.mjs --scene ink --at break,drop --backend webgpu [--size 640x360] [--warm 3]
//   node tools/shoot.mjs --scene ink --track 7 --at 30,95
//   node tools/shoot.mjs --scene ink --flash [--strobe 240 | --track 0 --from 36] [--calm]
// The last form measures flashing instead, under a very fast beat or five seconds of a bundled track.
//   node tools/shoot.mjs --scene ink --held [--strobe 240 | --track 0 --from 36] [--seconds 5]
// tells instead what that guard does to the scene: in how many frames it holds anything, how much of the picture at
// worst, and for how long on end it holds more than 5%. What is held lingers and blurs, which no single picture shows.
// --rehearse makes the scene ready in the background first, as the show does.
// --bare leaves out the guard that holds back flashes, to see what the scene does by itself.
// --calm is what people who ask their system for reduced motion get.
// --hours 12 starts as if the scene had already been on for so long, to see whether anything has worn out by then.
import { mkdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { flashingArea, holding, redFlashingArea } from './flashing.ts';
import { launch, serve } from './harness.mjs';

const { values: o } = parseArgs({ options: {
  scene: { type: 'string', default: 'ink' }, at: { type: 'string', default: 'break,drop' },
  backend: { type: 'string', default: 'webgpu' }, size: { type: 'string', default: '640x360' },
  warm: { type: 'string', default: '3' }, palette: { type: 'string', default: '0' }, fps: { type: 'string', default: '30' },
  quality: { type: 'string' }, flash: { type: 'boolean', default: false }, held: { type: 'boolean', default: false }, seconds: { type: 'string', default: '5' }, strobe: { type: 'string', default: '240' }, track: { type: 'string' }, from: { type: 'string', default: '30' }, calm: { type: 'boolean', default: false }, bare: { type: 'boolean', default: false }, rehearse: { type: 'boolean', default: false }, hours: { type: 'string', default: '0' }, out: { type: 'string', default: 'shots' },
} });
const [width, height] = o.size.split('x').map(Number);
const server = await serve();
const browser = await launch();
const page = await browser.newPage({ viewport: { width, height } });
const problems = [];
page.on('pageerror', (e) => problems.push(e.message));
page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !m.text().includes('GL Driver Message (OpenGL, Performance')) problems.push(m.text()); });
await page.route('**/__blank', (r) => r.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' }));
await page.goto(`${server.url}__blank`);

const result = await page.evaluate(async ({ o, width, height }) => {
  const [{ cellLight }, { Stage }, { Analyzer }, { MusicTracker }, { PALETTES }, signals] = await Promise.all([
    import('/tools/flashing.ts'),
    import('/src/render/stage.ts'), import('/src/audio/analyzer.ts'), import('/src/music/tracker.ts'),
    import('/src/render/palette.ts'), import('/test/signals.ts'),
  ]);
  const song = signals.songWithDrop(128);
  const names = { groove: 12, break: song.dropAt - 2, drop: song.dropAt + 0.45, full: song.dropAt + 9 };
  const track = async () => {
    const { TRACKS } = await import('/src/tracks.ts');
    const file = await (await fetch('/' + TRACKS[Number(o.track)].file)).arrayBuffer();
    const sound = await new OfflineAudioContext(1, 1, signals.RATE).decodeAudioData(file);
    const [left, right] = [0, sound.numberOfChannels - 1].map((c) => sound.getChannelData(c));
    return [left.map((v, i) => (v + right[i]) / 2), left, right];
  };
  const samples = o.track ? await track() : [o.flash || o.held ? signals.fourOnFloor(Number(o.strobe), 14) : song.samples];
  const frames = new Analyzer(signals.RATE).push(...samples);
  const from = o.track ? Number(o.from) : 9;
  const canvas = document.querySelector('canvas');
  const stage = await Stage.create(canvas, { forceWebGL: o.backend === 'webgl', quality: o.quality, reducedMotion: o.calm, guarded: !o.bare });
  stage.resize(width, height);
  stage.setPalette(PALETTES[Number(o.palette)].stops);
  const tracker = new MusicTracker({ reducedMotion: o.calm });
  if (o.rehearse) { // as in the show, where a scene is made ready while another plays
    stage.setScene(o.scene === 'passage' ? 'ink' : 'passage', 0);
    while (!stage.isReady(o.scene)) {
      const m = tracker.update(0, 1 / 60);
      stage.render(m);
      stage.prepare(o.scene, m);
      await new Promise(requestAnimationFrame);
    }
  }
  stage.setScene(o.scene, 0);
  if (Number(o.hours) > 0) { // every clock runs ahead, ten seconds at a time, and nothing is drawn
    const nothing = { setRenderTarget() {}, render() {}, compute() {}, autoClear: true };
    const m = tracker.update(0, 0);
    for (let s = 0; s < o.hours * 3600; s += 10) {
      m.flow += 10;
      stage.uniforms.clock.now += 10;
      stage.current.update({ ...m, dt: 10, intensity: 0.5 }, nothing);
    }
    stage.current.restart?.();
  }
  const fps = Number(o.fps);
  const watched = o.flash || o.held;
  // A scene comes on at once here. The guard takes that for a change, and holds on to it for a while.
  const settles = o.held ? 3 : 1;
  const labels = watched ? [] : o.at.split(',');
  const moments = watched ? [from + Number(o.seconds)] : labels.map((a) => names[a] ?? Number(a)).sort((a, b) => a - b);
  const shots = [];
  const light = [];
  const held = [];
  const whole = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
  let rendered = 0;
  const started = performance.now();
  tracker.add(frames);
  for (let t = 0; t <= moments.at(-1) + 1e-6; t += 1 / fps) {
    const m = tracker.update(t, 1 / fps);
    const warming = watched ? t >= from - settles : moments.some((x) => t >= x - Number(o.warm) && t <= x + 1e-6);
    if (!warming) continue;
    stage.render(m);
    rendered++;
    if (o.flash && t >= from) { // before that, the scene settles
      whole.drawImage(canvas, 0, 0);
      light.push([t, cellLight(whole.getImageData(0, 0, width, height).data, width, height)]);
    }
    if (o.held && t >= from) held.push([t, await stage.guard.heldShare(stage.renderer)]);
    const due = moments.findIndex((x) => Math.abs(x - t) <= 0.5 / fps);
    if (labels.length && due >= 0 && !shots[due]) shots[due] = canvas.toDataURL('image/png');
    await stage.renderer.backend.device?.queue.onSubmittedWorkDone();
    await new Promise((f) => setTimeout(f, 0));
  }
  return { backend: stage.backend, shots, light, held, msPerFrame: (performance.now() - started) / rendered, labels: labels.sort((a, b) => (names[a] ?? Number(a)) - (names[b] ?? Number(b))) };
}, { o, width, height });

mkdirSync(o.out, { recursive: true });
result.shots.forEach((url, i) => {
  const file = `${o.out}/${o.scene}-${o.track ? `track${o.track}-` : ''}${result.labels[i]}-${Number(o.hours) ? `${o.hours}h-` : ''}${result.backend}.png`;
  writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
  console.log(file);
});
console.log(`${o.scene} on ${result.backend}: ${result.msPerFrame.toFixed(0)} ms a frame in software`);
const what = o.track ? `track ${o.track} from ${o.from} s` : `${o.strobe} BPM`;
if (o.held) {
  const { frames, worst, longest } = holding(result.held);
  console.log(`${o.scene}, ${what}, palette ${o.palette}: held in ${(frames * 100).toFixed(0)}% of frames, ${(worst * 100).toFixed(0)}% of the picture at worst, for ${longest.toFixed(1)} s on end`);
}
if (o.flash) {
  const light = flashingArea(result.light.map(([t, cells]) => [t, cells.map(([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b)]));
  const red = redFlashingArea(result.light);
  for (const [kind, worst] of [['flashes', light], ['flashes in pure red', red]]) {
    const ok = worst < 0.25;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${o.scene}${o.calm ? ', calm' : ''}${o.bare ? ', bare' : ''}, ${what}: ${(worst * 100).toFixed(0)}% of the worst part of the view ${kind} more than three times a second (limit 25%)`);
    if (!ok) process.exitCode = 1;
  }
}
if (problems.length) { console.log('PROBLEMS\n' + [...new Set(problems)].join('\n').slice(0, 3000)); process.exitCode = 1; }
await browser.close();
await server.close();
