// Prints what the analyzer hears in an audio file: tempo, steadiness, energy and drops. Needs ffmpeg.
// Usage: node tools/listen.mjs song.mp3 [more files]
import { spawnSync } from 'node:child_process';
import { runnerImport } from 'vite';

const RATE = 44100;
const { module } = await runnerImport(new URL('../src/audio/analyzer.ts', import.meta.url).pathname);
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;

for (const file of process.argv.slice(2)) {
  const { stdout, stderr } = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-map', '0:a:0', '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 2 ** 30 });
  if (!stdout?.length) { console.log(file, 'could not be decoded', String(stderr)); continue; }
  const samples = new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + stdout.length - (stdout.length % 4)));
  const frames = new module.Analyzer(RATE).push(samples);
  const locked = frames.filter((f) => f.beat.confidence > 0.35 && f.beat.period > 0);
  const tempos = locked.map((f) => 60 / f.beat.period);
  const tempo = median(tempos);
  const steady = tempos.filter((t) => Math.abs(t / tempo - 1) < 0.02).length / frames.length;
  const bars = [];
  for (let s = 0; s < frames.length; s += 86 * 3) {
    const part = frames.slice(s, s + 86 * 3);
    bars.push(' ▁▂▃▄▅▆▇█'[Math.round((part.reduce((a, f) => a + f.intensity, 0) / part.length) * 8)]);
  }
  const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  console.log(`${file}\n  ${clock(samples.length / RATE)}  ${tempo.toFixed(1)} BPM for ${Math.round(steady * 100)}% of the track, first locked at ${locked.length ? clock(locked[0].time) : 'never'}`);
  // Tempo in six-second steps, and how often a kick is heard while the music plays.
  const steps = [];
  for (let i = 0; i < frames.length; i += 86 * 6) {
    const part = frames.slice(i, i + 86 * 6).filter((f) => f.beat.confidence > 0.35 && f.beat.period > 0);
    const heard = part.length < 200 ? '–' : String(Math.round(median(part.map((f) => 60 / f.beat.period))));
    if (steps.at(-1)?.heard === heard) steps.at(-1).n++; else steps.push({ heard, n: 1 });
  }
  console.log(`  tempo  ${steps.map((x) => `${x.heard}×${x.n * 6}s`).join(' ')}`);
  console.log(`  kicks  ${Math.round((frames.filter((f) => f.kick > 0).length / frames.length) * 86.13 * 60)} a minute, average strength ${(frames.reduce((a, f) => a + f.kick, 0) / Math.max(1, frames.filter((f) => f.kick > 0).length)).toFixed(2)}`);
  console.log(`  energy ${bars.join('')}\n  drops ${frames.filter((f) => f.drop).map((f) => clock(f.time)).join(' ') || 'none'}`);
}
