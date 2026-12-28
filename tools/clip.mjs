// Films a scene following a bundled track, with its sound, to judge motion and timing. Time is stepped by hand, so the
// film runs smoothly however slowly this machine draws. Needs ffmpeg.
//   node tools/clip.mjs --scene ink --track 7 --from 37 --seconds 8 [--size 640x360] [--fps 30] [--palette 0]
//   [--backend webgpu|webgl] [--warm 2] [--calm] [--out shots]
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { TRACKS } from '../src/tracks.ts';
import { launch, serve } from './harness.mjs';

const { values: o } = parseArgs({ options: {
  scene: { type: 'string', default: 'ink' }, track: { type: 'string', default: '7' }, from: { type: 'string', default: '37' },
  seconds: { type: 'string', default: '8' }, size: { type: 'string', default: '640x360' }, fps: { type: 'string', default: '30' },
  palette: { type: 'string', default: '0' }, backend: { type: 'string', default: 'webgpu' }, warm: { type: 'string', default: '2' },
  calm: { type: 'boolean', default: false }, out: { type: 'string', default: 'shots' },
} });
const [width, height] = o.size.split('x').map(Number);
mkdirSync(o.out, { recursive: true });
const file = `${o.out}/${o.scene}-track${o.track}-${o.from}.mp4`;
const film = spawn('ffmpeg', [
  '-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', o.fps, '-c:v', 'mjpeg', '-i', '-',
  '-ss', o.from, '-t', o.seconds, '-i', `public/${TRACKS[Number(o.track)].file}`,
  '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-crf', '18', '-preset', 'fast', '-pix_fmt', 'yuv420p',
  '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', file,
], { stdio: ['pipe', 'inherit', 'inherit'] });
const filmed = once(film, 'close');

const server = await serve();
const browser = await launch();
const page = await browser.newPage({ viewport: { width, height } });
const problems = [];
page.on('pageerror', (e) => problems.push(e.message));
page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !m.text().includes('GL Driver Message (OpenGL, Performance')) problems.push(m.text()); });
await page.route('**/__blank', (r) => r.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' }));
await page.exposeFunction('film', async (picture) => {
  if (!film.stdin.write(Buffer.from(picture, 'base64'))) await once(film.stdin, 'drain');
});
await page.goto(`${server.url}__blank`);

const ms = await page.evaluate(async ({ o, width, height }) => {
  const [{ Stage }, { Analyzer }, { MusicTracker }, { PALETTES }, { RATE }, { TRACKS }] = await Promise.all([
    import('/src/render/stage.ts'), import('/src/audio/analyzer.ts'), import('/src/music/tracker.ts'),
    import('/src/render/palette.ts'), import('/test/signals.ts'), import('/src/tracks.ts'),
  ]);
  const [from, until, step] = [Number(o.from), Number(o.from) + Number(o.seconds), 1 / Number(o.fps)];
  const bytes = await (await fetch('/' + TRACKS[Number(o.track)].file)).arrayBuffer();
  const sound = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(bytes);
  const [left, right] = [0, sound.numberOfChannels - 1].map((c) => sound.getChannelData(c));
  const tracker = new MusicTracker({ reducedMotion: o.calm });
  tracker.add(new Analyzer(RATE).push(left.subarray(0, Math.ceil((until + 1) * RATE)).map((v, i) => (v + right[i]) / 2), left, right));
  const canvas = document.querySelector('canvas');
  const stage = await Stage.create(canvas, { forceWebGL: o.backend === 'webgl', reducedMotion: o.calm });
  stage.resize(width, height);
  stage.setPalette(PALETTES[Number(o.palette)].stops);
  stage.setScene(o.scene, 0);
  const frames = Math.round(Number(o.seconds) / step);
  let [drawn, spent] = [0, 0];
  for (let i = -Math.round(from / step); i < frames; i++) { // the tracker hears the song from its start
    const music = tracker.update(from + i * step, step);
    if (i * step < -Number(o.warm)) continue;
    const began = performance.now();
    stage.render(music);
    const picture = i < 0 ? null : canvas.toDataURL('image/jpeg', 0.95);
    await stage.renderer.backend.device?.queue.onSubmittedWorkDone();
    spent += performance.now() - began;
    drawn++;
    if (picture) await window.film(picture.split(',')[1]);
    else await new Promise((f) => setTimeout(f, 0));
  }
  return spent / drawn;
}, { o, width, height });
film.stdin.end();
const [code] = await filmed;
console.log(code === 0 ? `${file} (${ms.toFixed(0)} ms a frame in software)` : `ffmpeg failed: ${code}`);
if (code !== 0) process.exitCode = 1;
if (problems.length) { console.log('PROBLEMS\n' + [...new Set(problems)].join('\n').slice(0, 2000)); process.exitCode = 1; }
await browser.close();
await server.close();
