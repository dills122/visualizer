import { Player } from './audio/player';
import { Director } from './director';
import { MusicTracker } from './music/tracker';
import { PALETTES, blendPalettes, type Palette, type Rgb } from './render/palette';
import { QualityGovernor } from './render/quality';
import { Stage } from './render/stage';
import { SCENES } from './scenes';
import { TRACKS } from './tracks';
import { Ui } from './ui/ui';

const params = new URLSearchParams(location.search);
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const sceneNames = Object.keys(SCENES);

const player = new Player();
const tracker = new MusicTracker({ reducedMotion });
const director = new Director(sceneNames);
let current: number | null = null;

const ui = new Ui(document.querySelector<HTMLElement>('#ui')!, TRACKS, sceneNames, {
  pick: (i) => void start(i),
  toggle,
  step: (by) => { if (current !== null) void start((current + by + TRACKS.length) % TRACKS.length); },
  seek: (s) => player.seek(s),
  volume: (v) => { player.volume = v; },
  scene: chooseScene,
  auto: () => { director.auto = !director.auto; refresh(); },
  fullscreen,
});

async function start(index: number): Promise<void> {
  current = index;
  player.load(import.meta.env.BASE_URL + TRACKS[index].file);
  refresh();
  ui.showLibrary(false);
  await resume();
}

async function resume(): Promise<void> {
  try {
    await player.play();
  } catch (error) {
    // Choosing another track interrupts this one, and a file that fails to load reports itself.
    if ((error as DOMException).name === 'NotAllowedError') ui.notice('Your browser blocked the sound. Press play to start.');
  }
}

function toggle(): void {
  if (current === null) void start(0);
  else if (player.playing) player.pause();
  else void resume();
}

function chooseScene(name: string): void {
  director.auto = false;
  director.choose(name);
  refresh();
}

function fullscreen(): void {
  if (document.fullscreenElement) void document.exitFullscreen();
  else document.documentElement.requestFullscreen?.().catch(() => {});
}

function refresh(): void {
  ui.render({
    track: current, playing: player.playing, position: player.position, duration: player.duration,
    volume: player.volume, scene: director.scene, auto: director.auto,
  });
}

player.onReset = () => tracker.reset();
player.onFrames = (frames) => {
  tracker.add(frames);
  // Nothing is drawn in a hidden tab, so keep up here or the frames would pile up.
  if (document.hidden) tracker.update(player.heardTime, 0);
};
player.addEventListener('state', refresh);
player.addEventListener('ended', () => { if (current !== null) void start((current + 1) % TRACKS.length); });
player.addEventListener('error', () => {
  if (current !== null) ui.notice(`Could not load “${TRACKS[current].title}”. Pick another track.`);
  ui.showLibrary(true);
  refresh();
});

window.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const target = e.target as Element;
  const onRange = target.matches?.('input[type=range]');
  const onButton = target.matches?.('button, a');
  const keys: Record<string, () => void> = {
    ' ': toggle,
    ArrowLeft: () => player.seek(player.position - 5),
    ArrowRight: () => player.seek(player.position + 5),
    ArrowUp: () => { player.volume += 0.05; },
    ArrowDown: () => { player.volume -= 0.05; },
    n: () => { if (current !== null) void start((current + 1) % TRACKS.length); },
    p: () => { if (current !== null) void start((current - 1 + TRACKS.length) % TRACKS.length); },
    a: () => { director.auto = !director.auto; refresh(); },
    f: fullscreen,
    t: () => ui.showLibrary(!ui.libraryOpen),
    Escape: () => ui.showLibrary(false),
  };
  sceneNames.forEach((name, i) => { keys[String(i + 1)] = () => chooseScene(name); });
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if ((onRange && key.startsWith('Arrow')) || (onButton && key === ' ') || !keys[key]) return;
  e.preventDefault();
  if (!e.repeat || key.startsWith('Arrow')) keys[key]();
});

/** Eases from one palette to the next. */
class PaletteFade {
  private from: Palette = PALETTES[0];
  private to: Palette = PALETTES[0];
  private k = 1;
  private seconds = 1;

  start(index: number, seconds: number): void {
    this.from = { name: 'current', stops: this.now() };
    this.to = PALETTES[index];
    this.k = 0;
    this.seconds = Math.max(0.4, seconds);
  }

  advance(dt: number): Rgb[] | null {
    if (this.k >= 1) return null;
    this.k = Math.min(1, this.k + dt / this.seconds);
    return this.now();
  }

  private now(): Rgb[] {
    return blendPalettes(this.from, this.to, this.k);
  }
}

const css = (c: Rgb) => `color(srgb-linear ${c.map((v) => v.toFixed(4)).join(' ')})`;

async function run(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#stage')!;
  const stage = await Stage.create(canvas, { forceWebGL: params.get('backend') === 'webgl', reducedMotion });
  const governor = new QualityGovernor({ min: 0.45, max: 1 });
  const fade = new PaletteFade();
  let scale = 1;
  const fit = () => {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    stage.resize(Math.round(innerWidth * ratio), Math.round(innerHeight * ratio), scale);
  };
  fit();
  addEventListener('resize', fit);
  stage.setPalette(PALETTES[0].stops);
  stage.setScene(director.scene, 0);

  // Build the other scenes while the page is idle, so the first change does not stutter.
  const waiting = sceneNames.filter((n) => n !== director.scene);
  let last = performance.now();
  let frames = 0;
  let settling = 1500; // building scenes makes for slow frames that say nothing about the scenes themselves
  const frame = (now: number) => {
    const ms = now - last;
    last = now;
    const music = tracker.update(player.heardTime, ms / 1000);
    const change = player.playing || !director.auto ? director.update(music, ms / 1000) : null;
    if (change) {
      stage.setScene(change.scene, change.blend);
      fade.start(change.palette, change.blend);
      ui.setAccent(css(PALETTES[change.palette].stops[3]));
      refresh();
    }
    const stops = fade.advance(music.dt);
    if (stops) stage.setPalette(stops);
    stage.render(music);

    frames++;
    if (waiting.length > 0) {
      if (frames % 12 === 0) stage.prepare(waiting.shift()!, music);
    } else if ((settling -= ms) < 0) {
      const wanted = governor.frame(ms);
      if (wanted !== scale) {
        scale = wanted;
        fit();
      }
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

refresh();
run().catch((error) => {
  console.error(error);
  ui.notice('This browser could not start the visuals. Try a current version of Chrome, Edge, Safari or Firefox.');
});
