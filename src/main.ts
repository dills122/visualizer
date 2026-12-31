import { InUse, NoMicrophone, ROOM_DELAY, hearing, inputs, openMicrophone } from './audio/microphone';
import { Player } from './audio/player';
import { NoSound, TAB_DELAY, shareSound, sharing } from './audio/share';
import { Director } from './director';
import type { Genre } from './music/fit';
import { GenreListener, genreOf } from './music/genre';
import { MusicTracker } from './music/tracker';
import { OwnMusic } from './own/music';
import { SCENES } from './scenes';
import { BUNDLED, beside, type Song } from './songs';
import { TRACKS } from './tracks';
import { Awake } from './ui/awake';
import { Ui, type Choice, type Way } from './ui/ui';

/** What to say about sound that comes from somewhere else, while there is music in it and while there is none. */
interface Elsewhere { title: string; playing: string; quiet: string; left: string; choice?: Choice }

const params = new URLSearchParams(location.search);
const lessMotion = matchMedia('(prefers-reduced-motion: reduce)'); // which may change while the page is open

const player = new Player();
const tracker = new MusicTracker({ get reducedMotion() { return lessMotion.matches; } });
const director = new Director(SCENES);
const listener = new GenreListener();
let tag: string | undefined;
let tagged: Genre | null = null;
let inferred: Genre | null = null;
const awake = new Awake(navigator.wakeLock, document);
let songs: readonly Song[] = BUNDLED;
let current: number | null = null;
let elsewhere: Elsewhere | null = null;
/** Which way the listener last went through the songs. */
let going = 1;
/** The microphone or line in that was chosen, for as long as the page is open. */
let input: string | undefined;

const hears = sharing(window as unknown as Parameters<typeof sharing>[0]);
const own = new OwnMusic({ play: playList, show: (list) => ui.showInstead(list), refresh, notice: (text) => ui.notice(text) });
const ways: Way[] = [
  { icon: 'files', text: 'Play your music', detail: 'Choose audio files or drop them here', go: () => own.open() },
];
if (hears === 'yes') {
  ways.push({ icon: 'tab', text: 'Share tab audio', detail: 'Start playback, then share with sound', go: () => void followTab() });
}
if (hearing(window as unknown as Parameters<typeof hearing>[0])) {
  ways.push({ icon: 'mic', text: 'Use microphone', detail: 'Listen to music playing around you', go: () => void listen() });
}
const hint = hears === 'other browser' ? 'To share tab audio, use Chrome or Edge on a computer.' : '';

const ui = new Ui(document.querySelector<HTMLElement>('#ui')!, TRACKS, SCENES, {
  pick: (i) => playList(BUNDLED, i),
  toggle,
  step,
  seek: (s) => player.seek(s),
  volume: (v) => { player.volume = v; },
  scene: chooseScene,
  auto: () => { director.auto = !director.auto; refresh(); },
  fullscreen,
}, ways, hint);

function playList(list: readonly Song[], at: number): void {
  songs = list;
  going = 1;
  void start(at);
}

function step(by: number): void {
  going = by;
  const next = current === null ? null : beside(songs, current, by);
  if (next !== null) void start(next);
}

async function start(index: number): Promise<void> {
  current = index;
  elsewhere = null;
  player.load(songs[index].url());
  refresh();
  ui.showLibrary(false);
  await resume();
}

async function resume(): Promise<void> {
  try {
    await player.play();
  } catch (error) {
    const { name } = error as DOMException;
    // Interrupted by another track, or a file that cannot be played, which the player's `error` event explains.
    if (name === 'AbortError' || name === 'NotSupportedError' || player.failed) return;
    if (name === 'NotAllowedError') return ui.notice('Your browser blocked the sound. Press play to start.');
    console.error(error);
    ui.notice('This browser could not start the sound. Press play to try again.');
  }
}

async function followTab(): Promise<void> {
  try {
    const shared = await shareSound(navigator.mediaDevices);
    if (!shared) return;
    const tab = shared.from === 'tab';
    follow(shared.stream, TAB_DELAY, {
      title: tab ? 'Following another tab' : 'Following this computer',
      playing: 'Nothing is recorded or sent anywhere.',
      quiet: tab ? 'No sound from there. Press play in that tab.' : 'No sound. Press play in your music app.',
      left: tab ? 'The other tab is no longer shared.' : 'The sound is no longer shared.',
    });
  } catch (error) {
    if (!(error instanceof NoSound)) console.error(error);
    ui.notice(error instanceof NoSound
      ? 'That was shared without its sound. Try again: choose a tab, and leave the switch for its sound on.'
      : 'This browser could not share the sound of another tab.');
  }
}

async function listen(id = input): Promise<void> {
  try {
    const stream = await openMicrophone(navigator.mediaDevices, id);
    if (!stream) {
      ui.notice('The microphone stays off. If your browser did not ask, allow it in the settings for this page.');
      return;
    }
    input = id;
    const about: Elsewhere = {
      title: 'Listening to the room',
      playing: 'The microphone is on. Nothing is recorded or sent.',
      quiet: 'The microphone is on, but hears no music. Nothing is recorded or sent.',
      left: 'The microphone was unplugged or turned off.',
    };
    follow(stream, ROOM_DELAY, about, { room: true });
    const offer = async () => {
      const found = await inputs(navigator.mediaDevices, stream);
      about.choice = found.length < 2 ? undefined
        : { label: 'Input:', options: found.map(({ id, name, inUse }) => ({ name, inUse, pick: () => void listen(id) })) };
      refresh();
    };
    navigator.mediaDevices.ondevicechange = () => void offer();
    await offer();
  } catch (error) {
    if (error instanceof NoMicrophone && id) { // the chosen one is gone, but there may be others
      input = undefined;
      return listen();
    }
    if (!(error instanceof NoMicrophone || error instanceof InUse)) console.error(error);
    ui.notice(error instanceof NoMicrophone ? 'No microphone was found. Connect one and try again.'
      : error instanceof InUse ? 'The microphone did not start. Another app may be using it.'
      : 'This browser could not open the microphone.');
  }
}

/** Follow sound that is already playing somewhere else, and that arrives `late` seconds after it is made. */
function follow(stream: MediaStream, late: number, about: Elsewhere, options?: { room: boolean }): void {
  try {
    player.follow(stream, late, options);
  } catch (error) {
    for (const track of stream.getTracks()) track.stop(); // or it would stay shared, with nobody listening
    throw error;
  }
  current = null;
  elsewhere = about;
  refresh();
  ui.showLibrary(false);
}

/** Back to the list of tracks. */
function leave(): void {
  player.unfollow();
  elsewhere = null;
  refresh();
  ui.showLibrary(true);
}

function toggle(): void {
  if (elsewhere) leave();
  else if (current === null) void start(0);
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
  // A local file's tags can arrive after playback starts. Only consult the current source.
  const genre = player.following || current === null ? undefined : songs[current].genre;
  if (tag !== genre) {
    tag = genre;
    tagged = genreOf(tag);
  }
  director.setGenre(tagged ?? inferred, !tagged && !!inferred);
  ui.render({
    genre: tagged ?? inferred, estimated: !tagged && !!inferred,
    showing: elsewhere ? { title: elsewhere.title, credit: [player.playing ? elsewhere.playing : elsewhere.quiet], live: true, choice: elsewhere.choice }
      : current === null ? null : songs[current],
    playing: player.playing, position: player.position, duration: player.duration,
    volume: player.volume, scene: director.scene, auto: director.auto,
  });
  own.mark(songs, current);
  awake.set(player.playing);
}

player.onReset = (to) => {
  tracker.reset(to);
  director.cancelDrop();
  listener.reset();
  inferred = null;
  refresh();
};
player.onFrames = (frames) => {
  if (!tagged) {
    const guess = listener.listen(frames);
    if (inferred !== guess) {
      inferred = guess;
      refresh();
    }
  }
  tracker.add(frames);
  if (document.hidden || tracker.behind) tracker.keepUp(player.heardTime, player.songTime);
};
player.addEventListener('state', refresh);
player.addEventListener('ended', () => step(1));
player.addEventListener('left', () => {
  if (elsewhere) ui.notice(elsewhere.left);
  leave();
});
player.addEventListener('error', () => {
  if (current !== null) {
    const failed = own.failed(songs, current);
    ui.notice(failed?.notice ?? `Could not load “${songs[current].title}”. Pick another track.`);
    if (failed?.goOn) return step(going);
  }
  ui.showLibrary(true);
  refresh();
});

player.addEventListener('deaf', () => {
  ui.notice('The music is playing, but this browser cannot analyse it, so the visuals will not follow.');
});

window.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || ui.creditsOpen || ui.galleryOpen) return;
  const target = e.target as Element;
  if (target.closest?.('.dropdown')) return;
  const onVolume = target.matches?.('.volume input');
  const onButton = target.matches?.('button, a');
  const keys: Record<string, () => void> = {
    ' ': () => { if (!elsewhere) toggle(); },
    ArrowLeft: () => player.seek(player.position - 5),
    ArrowRight: () => player.seek(player.position + 5),
    ArrowUp: () => { if (!elsewhere) player.volume += 0.05; },
    ArrowDown: () => { if (!elsewhere) player.volume -= 0.05; },
    n: () => step(1),
    p: () => step(-1),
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
// The controls and audio are usable even while the graphics engine is loading.
async function startVisuals(): Promise<never> {
  const { runShow } = await import('./show');
  return runShow({
    player, tracker, director, get reducedMotion() { return lessMotion.matches; },
    forceWebGL: params.get('backend') === 'webgl',
    onScene: (accent) => { ui.setAccent(accent); refresh(); },
  });
}

startVisuals().catch((error) => {
  console.error(error);
  ui.notice('The visuals stopped, or this browser cannot draw them. Reload the page, or try a current version of Chrome, Edge, Safari or Firefox.', { stay: true });
});
