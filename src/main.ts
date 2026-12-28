import { Player } from './audio/player';
import { Director } from './director';
import { MusicTracker } from './music/tracker';
import { SCENES } from './scenes';
import { runShow } from './show';
import { TRACKS } from './tracks';
import { Awake } from './ui/awake';
import { Ui } from './ui/ui';

const params = new URLSearchParams(location.search);
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

const player = new Player();
const tracker = new MusicTracker({ reducedMotion });
const director = new Director(SCENES);
const awake = new Awake(navigator.wakeLock, document);
let current: number | null = null;

const ui = new Ui(document.querySelector<HTMLElement>('#ui')!, TRACKS, SCENES, {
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
    const { name } = error as DOMException;
    if (name === 'AbortError' || player.failed) return; // interrupted by another track, or already explained
    console.error(error);
    ui.notice(name === 'NotAllowedError'
      ? 'Your browser blocked the sound. Press play to start.'
      : 'This browser could not start the sound. Press play to try again.');
  }
}

function toggle(): void {
  if (current === null) void start(0);
  else if (player.failed) void start(current);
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
  awake.set(player.playing);
}

player.onReset = (to) => tracker.reset(to);
player.onFrames = (frames) => {
  tracker.add(frames);
  if (document.hidden) tracker.keepUp(player.heardTime, player.songTime);
};
player.addEventListener('state', refresh);
player.addEventListener('ended', () => { if (current !== null) void start((current + 1) % TRACKS.length); });
player.addEventListener('error', () => {
  if (current !== null) ui.notice(`Could not load “${TRACKS[current].title}”. Pick another track.`);
  ui.showLibrary(true);
  refresh();
});

player.addEventListener('deaf', () => {
  ui.notice('The music is playing, but this browser cannot analyse it, so the visuals will not follow.');
});

window.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || ui.creditsOpen) return;
  const target = e.target as Element;
  const onVolume = target.matches?.('.volume input');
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
    s: () => ui.showScenes(!ui.scenesOpen),
    '[': () => chooseScene(director.beside(-1)),
    ']': () => chooseScene(director.beside(1)),
    Escape: () => { ui.showScenes(false); ui.showLibrary(false); },
  };
  SCENES.slice(0, 9).forEach(({ name }, i) => { keys[String(i + 1)] = () => chooseScene(name); });
  let key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (onVolume) key = ({ ArrowLeft: 'ArrowDown', ArrowRight: 'ArrowUp' } as Record<string, string>)[key] ?? key;
  if ((onButton && key === ' ') || !keys[key]) return;
  e.preventDefault();
  if (!e.repeat || key.startsWith('Arrow')) keys[key]();
});

refresh();
runShow({
  player, tracker, director, reducedMotion,
  forceWebGL: params.get('backend') === 'webgl',
  onScene: (accent) => { ui.setAccent(accent); refresh(); },
}).catch((error) => {
  console.error(error);
  ui.notice('The visuals stopped, or this browser cannot draw them. Reload the page, or try a current version of Chrome, Edge, Safari or Firefox.', { stay: true });
});
