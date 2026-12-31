import type { Player } from './audio/player';
import type { Director } from './director';
import type { MusicTracker } from './music/tracker';
import { PALETTES, blendPalettes, type Palette, type Rgb } from './render/palette';
import { QualityGovernor } from './render/quality';
import { Stage } from './render/stage';

/** More than this and the largest screens run out of graphics memory; nobody can see the difference. */
const MOST_PIXELS = 2560 * 1440;
/** A picture that fails this soon after it appeared will not be helped by starting again. */
const TOO_SOON = 10_000;

export interface ShowOptions {
  player: Player;
  tracker: MusicTracker;
  director: Director;
  forceWebGL: boolean;
  /** Read again for every frame, so it may follow the system's setting. */
  readonly reducedMotion: boolean;
  onScene: (accent: string) => void;
}

/** Draws until the graphics fail for good, then rejects. A graphics driver that restarts gets a new canvas. */
export async function runShow(options: ShowOptions): Promise<never> {
  const fade = new PaletteFade();
  for (;;) {
    const canvas = document.createElement('canvas');
    canvas.id = 'stage';
    canvas.setAttribute('aria-hidden', 'true');
    document.querySelector('#stage')!.replaceWith(canvas);
    const { reason, shownFor } = await perform(canvas, fade, options);
    console.warn('The visuals stopped.', reason);
    if (shownFor < TOO_SOON) throw reason;
  }
}

/** Resolves with what went wrong, and for how many milliseconds there was a picture before. */
async function perform(canvas: HTMLCanvasElement, fade: PaletteFade, o: ShowOptions): Promise<{ reason: unknown; shownFor: number }> {
  const { player, tracker, director } = o;
  let stop: (reason: unknown) => void;
  const stopped = new Promise<unknown>((resolve) => { stop = resolve; });
  const stage = await Stage.create(canvas, {
    firstScene: director.scene, forceWebGL: o.forceWebGL, reducedMotion: o.reducedMotion, onLost: (reason) => stop(reason),
  });
  // Keep drawing the opening scene while the rest load. A manual pick stays queued in the director.
  let ready = false;
  stage.ready.then(() => { ready = true; }, (reason) => stop(reason));
  const governor = new QualityGovernor({ min: 0.45, max: 1 });
  let scale = 1;
  const fit = () => {
    const ratio = Math.min(devicePixelRatio || 1, 2, Math.sqrt(MOST_PIXELS / (innerWidth * innerHeight)));
    stage.resize(Math.round(innerWidth * ratio), Math.round(innerHeight * ratio), scale);
  };
  fit();
  addEventListener('resize', fit);
  stage.setPalette(fade.now());
  stage.setScene(director.scene, 0);

  let last = performance.now();
  let frames = 0;
  let shownSince = Infinity; // building the first picture can take many seconds
  let settling = 1500; // building scenes makes for slow frames that say nothing about the scenes themselves
  const draw = (now: number) => {
    const ms = now - last;
    last = now;
    const music = tracker.update(player.heardTime, ms / 1000, player.songTime);
    const change = ready && (player.playing || !director.auto) ? director.update(music, ms / 1000) : null;
    if (change) {
      stage.setScene(change.scene, change.blend, () => fade.start(change.palette, change.blend));
      o.onScene(css(PALETTES[change.palette].stops[3]));
    }
    const stops = fade.advance(music.dt);
    if (stops) stage.setPalette(stops);
    stage.reducedMotion = o.reducedMotion;
    stage.render(music);

    if (frames++ === 0) shownSince = performance.now();
    // Whatever may come next is built ahead of time, so the change to it does not stutter.
    const missing = ready && director.auto && frames % 12 === 0 ? director.upcoming.find((name) => !stage.isReady(name)) : undefined;
    if (missing) {
      stage.prepare(missing, music);
      settling = 1000;
    } else if ((settling -= ms) < 0) {
      const wanted = governor.frame(ms);
      if (wanted !== scale) {
        scale = wanted;
        fit();
      }
    }
  };
  let next = 0;
  const frame = (now: number) => {
    next = requestAnimationFrame(frame);
    try {
      draw(now);
    } catch (error) {
      stop(error);
    }
  };
  next = requestAnimationFrame(frame);

  const reason = await stopped;
  cancelAnimationFrame(next);
  removeEventListener('resize', fit);
  return { reason, shownFor: performance.now() - shownSince };
}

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

  now(): Rgb[] {
    return blendPalettes(this.from, this.to, this.k);
  }
}

const css = (c: Rgb) => `color(srgb-linear ${c.map((v) => v.toFixed(4)).join(' ')})`;
