import '@fontsource-variable/archivo/wdth.css';
import './style.css';
import credits from '../../CREDITS.md?raw';
import type { Entry } from '../scenes';
import type { Credit } from '../songs';
import type { Track } from '../tracks';
import { parseCredits } from './credits';
import { icons } from './icons';
import { LICENSES } from './licenses';

const HIDE_AFTER = 3000;
/** A long list of names takes longer to read. */
const HIDE_LIST_AFTER = 9000;

export interface UiActions {
  pick(index: number): void;
  toggle(): void;
  step(by: number): void;
  seek(seconds: number): void;
  volume(level: number): void;
  scene(name: string): void;
  auto(): void;
  fullscreen(): void;
}

/** What the player section is about. */
export interface Showing {
  title: string;
  credit: Credit;
  /** Its place in the list of tracks, if it is one of them. */
  listed?: number;
  /** Sound from elsewhere: nothing to seek in, skip or turn down here. */
  live?: boolean;
  /** One of several things it can be about. */
  choice?: Choice;
}

export interface Choice {
  label: string;
  options: { name: string; inUse: boolean; pick(): void }[];
}

/** Somewhere else for the music to come from, as it reads after “Pick a track, ”. */
export interface Way {
  text: string;
  go(): void;
}

export interface UiState {
  showing: Showing | null;
  playing: boolean;
  position: number;
  duration: number;
  volume: number;
  scene: string;
  auto: boolean;
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const label = ({ name, title, beta }: Entry) => {
  const text = title ?? name[0].toUpperCase() + name.slice(1);
  return beta ? `${text} <small>Beta</small>` : text;
};

function link(href: string, text: string): HTMLAnchorElement {
  const a = document.createElement('a');
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener';
  a.textContent = text;
  return a;
}

/** Track list, player and messages. Holds no state of its own beyond what is showing. */
export class Ui {
  private readonly $: (selector: string) => HTMLElement;
  private hideTimer = 0;
  private noticeTimer = 0;
  private state: UiState | null = null;
  private scrubbing = false;
  private main = '';
  private instead: HTMLElement | null = null;

  constructor(private readonly root: HTMLElement, tracks: Track[], scenes: readonly Entry[], actions: UiActions, ways: Way[] = [], hint = '') {
    const groups = [...new Set(scenes.map((s) => s.group))];
    root.innerHTML = `
      <header>
        <h1>Visualizer</h1>
        <button type="button" data-do="credits" class="text">Credits</button>
      </header>
      <section class="library" aria-labelledby="pick">
        <div class="lead">
          <h2 id="pick">Pick a track</h2><span class="ways"></span><span class="hint"></span>
        </div>
        <ol></ol>
      </section>
      <section class="picker" id="scenes" aria-label="Scenes">
        ${groups.map((group, i) => `
        <div role="group" aria-labelledby="group${i}">
          <h2 id="group${i}">${group}</h2>
          <div class="choices">${scenes.filter((s) => s.group === group).map((s) => `<button type="button" data-scene="${s.name}">${label(s)}</button>`).join('')}</div>
        </div>`).join('')}
      </section>
      <p class="notice" role="status"></p>
      <section class="deck" aria-label="Player" hidden>
        <div class="scrub">
          <input type="range" class="seek" min="0" max="1" step="0.1" value="0" aria-label="Position" />
          <span class="time"></span>
        </div>
        <div class="now">
          <p class="title"></p>
          <p class="credit"></p>
          <label class="choice" hidden><span></span> <select></select></label>
        </div>
        <div class="transport">
          <button type="button" data-do="previous" aria-label="Previous track">${icons.previous}</button>
          <button type="button" data-do="toggle" class="main"></button>
          <button type="button" data-do="next" aria-label="Next track">${icons.next}</button>
        </div>
        <div class="options">
          <button type="button" data-do="scenes" class="scene" aria-controls="scenes">${icons.scenes}<span></span></button>
          <button type="button" data-do="auto" class="auto text">Auto</button>
          <label class="volume">${icons.volume}<input type="range" min="0" max="1" step="0.01" aria-label="Volume" /></label>
          <button type="button" data-do="library" class="text">Tracks</button>
          <button type="button" data-do="fullscreen" aria-label="Full screen">${icons.fullscreen}</button>
        </div>
      </section>
      <dialog class="credits" aria-labelledby="credits">
        <h2 id="credits">Credits and licenses</h2>
        <div class="names"></div>
        <pre></pre>
        <button type="button" data-do="close" class="text">Close</button>
      </dialog>`;
    this.$ = (selector) => root.querySelector<HTMLElement>(selector)!;

    this.$('.ways').append(...ways.flatMap(({ text, go }, i) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = text;
      button.addEventListener('click', go);
      return [i === ways.length - 1 ? ', or ' : ', ', button];
    }));
    this.$('.hint').textContent = hint && `. ${hint}`;

    const list = this.$('ol');
    tracks.forEach((track, i) => {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      const [title, artist, genre] = ['title', 'artist', 'genre'].map((name) => {
        const span = document.createElement('span');
        span.className = name;
        return span;
      });
      title.textContent = track.title;
      artist.textContent = track.artist;
      genre.textContent = track.bpm ? `${track.genre}, ${track.bpm} BPM` : track.genre;
      button.append(title, artist, genre);
      button.addEventListener('click', () => actions.pick(i));
      item.append(button);
      list.append(item);
    });

    const does: Record<string, () => void> = {
      previous: () => actions.step(-1), next: () => actions.step(1), toggle: () => actions.toggle(),
      auto: () => actions.auto(), fullscreen: () => actions.fullscreen(), library: () => this.showLibrary(!this.libraryOpen),
      scenes: () => this.showScenes(!this.scenesOpen),
      credits: () => this.dialog.showModal(), close: () => this.dialog.close(),
    };
    root.addEventListener('click', (e) => {
      const button = (e.target as Element).closest<HTMLElement>('button[data-do], button[data-scene]');
      if (button?.dataset.scene) actions.scene(button.dataset.scene);
      else if (button?.dataset.do) does[button.dataset.do]();
    });
    this.$('[data-do="fullscreen"]').hidden = !document.fullscreenEnabled;

    this.fillCredits();
    this.dialog.addEventListener('click', (e) => { if (e.target === this.dialog) this.dialog.close(); });

    const seek = this.$('.seek') as HTMLInputElement;
    seek.addEventListener('input', () => { this.scrubbing = true; this.paintPosition(Number(seek.value)); });
    seek.addEventListener('change', () => { this.scrubbing = false; actions.seek(Number(seek.value)); });
    const volume = this.$('.volume input') as HTMLInputElement;
    volume.addEventListener('input', () => actions.volume(Number(volume.value)));

    const choice = this.$('.choice select') as HTMLSelectElement;
    choice.addEventListener('change', () => {
      const options = this.state?.showing?.choice?.options ?? [];
      const wanted = options[choice.selectedIndex];
      choice.selectedIndex = options.findIndex((o) => o.inUse); // until the other one really is
      choice.blur();
      wanted?.pick();
    });

    // A control clicked with a mouse or finger should not keep the keyboard, or the shortcuts would act on it.
    root.addEventListener('pointerup', () => setTimeout(() => {
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && root.contains(focused) && !focused.closest('dialog, select')) focused.blur();
    }));
    for (const name of ['pointermove', 'pointerdown', 'keydown', 'focusin'] as const) {
      window.addEventListener(name, () => this.wake());
    }
    this.showScenes(false);
    this.showLibrary(true);
  }

  get libraryOpen(): boolean {
    return document.body.classList.contains('library-open');
  }

  get scenesOpen(): boolean {
    return document.body.classList.contains('scenes-open');
  }

  get creditsOpen(): boolean {
    return this.dialog.open;
  }

  private get dialog(): HTMLDialogElement {
    return this.$('dialog') as HTMLDialogElement;
  }

  showLibrary(open: boolean): void {
    if (!open && !this.state?.showing) return; // nothing to go back to yet
    document.body.classList.toggle('library-open', open);
    this.$('.library').inert = !open;
    this.$('[data-do="library"]').setAttribute('aria-expanded', String(open));
    if (open) this.showScenes(false);
    this.wake();
  }

  /** Puts something in place of the list of tracks, such as the listener's own songs, or the tracks back. */
  showInstead(other: HTMLElement | null): void {
    const library = this.$('.library');
    this.instead?.remove();
    this.instead = other;
    for (const part of library.children) (part as HTMLElement).hidden = other !== null;
    if (other) library.append(other);
    library.scrollTop = 0;
  }

  /** The list of scenes stays open while choosing, so several can be tried in a row. */
  showScenes(open: boolean): void {
    if (open && !this.state?.showing) return; // the button for it is not showing yet
    document.body.classList.toggle('scenes-open', open);
    this.$('.picker').inert = !open;
    this.$('[data-do="scenes"]').setAttribute('aria-expanded', String(open));
    if (open) this.showLibrary(false);
    this.wake();
  }

  render(next: UiState): void {
    const before = this.state;
    this.state = next;
    if (!before || JSON.stringify(before.showing) !== JSON.stringify(next.showing)) this.show(next.showing);
    if (JSON.stringify(before?.showing?.choice) !== JSON.stringify(next.showing?.choice)) this.offer(next.showing?.choice);
    const main = next.showing?.live ? 'stop' : next.playing ? 'pause' : 'play';
    if (this.main !== main) {
      this.main = main;
      this.$('.main').innerHTML = icons[main];
      this.$('.main').setAttribute('aria-label', { stop: 'Stop listening', pause: 'Pause', play: 'Play' }[main]);
    }
    if (before?.playing !== next.playing) this.wake();
    if (before?.scene !== next.scene || before?.auto !== next.auto) {
      for (const b of this.root.querySelectorAll<HTMLElement>('[data-scene]')) {
        const selected = b.dataset.scene === next.scene;
        b.setAttribute('aria-pressed', String(selected));
        if (selected) this.$('.scene span').textContent = b.textContent;
      }
      this.$('.auto').setAttribute('aria-pressed', String(next.auto));
    }
    const seek = this.$('.seek') as HTMLInputElement;
    if (!this.scrubbing) {
      seek.max = String(next.duration || 1);
      seek.value = String(next.position);
      this.paintPosition(next.position);
    }
    const volume = this.$('.volume input') as HTMLInputElement;
    volume.value = String(next.volume);
    volume.style.setProperty('--fill', `${next.volume * 100}%`);
  }

  notice(text: string, { stay = false } = {}): void {
    this.$('.notice').textContent = text;
    clearTimeout(this.noticeTimer);
    if (!stay) this.noticeTimer = window.setTimeout(() => { this.$('.notice').textContent = ''; }, 6000);
  }

  setAccent(colour: string): void {
    document.documentElement.style.setProperty('--accent', colour);
  }

  private paintPosition(seconds: number): void {
    const duration = this.state?.duration || 0;
    const seek = this.$('.seek');
    seek.style.setProperty('--fill', `${duration ? (seconds / duration) * 100 : 0}%`);
    seek.setAttribute('aria-valuetext', `${clock(seconds)} of ${clock(duration)}`);
    this.$('.time').textContent = `${clock(seconds)} / ${clock(duration)}`;
  }

  private show(showing: Showing | null): void {
    this.$('.deck').hidden = !showing;
    this.$('.deck').classList.toggle('live', !!showing?.live);
    this.root.querySelectorAll('.library > ol button').forEach((b, i) => {
      if (i === showing?.listed) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    });
    if (!showing) return;
    this.$('.now .title').textContent = showing.title;
    this.$('.credit').replaceChildren(...showing.credit.map((part) => (typeof part === 'string' ? part : link(part.href, part.text))));
  }

  private offer(choice?: Choice): void {
    this.$('.choice').hidden = !choice;
    if (!choice) return;
    this.$('.choice span').textContent = choice.label;
    this.$('.choice select').replaceChildren(...choice.options.map(({ name, inUse }) => new Option(name, '', inUse, inUse)));
  }

  private fillCredits(): void {
    const names = parseCredits(credits).map(({ kind, parts }) => {
      const p = document.createElement('p');
      p.className = kind;
      p.append(...parts.map((part) => (typeof part === 'string' ? part : link(part.href, part.text))));
      return p;
    });
    this.$('.names').replaceChildren(...names);
    this.$('dialog pre').textContent = LICENSES.map(({ name, text }) => `${name}\n\n${text}`).join('\n\n\n');
  }

  /** Shows the controls, and hides them again once the music is playing and nobody is using them. */
  private wake(): void {
    document.body.classList.remove('hushed');
    clearTimeout(this.hideTimer);
    this.hideTimer = window.setTimeout(() => {
      const inUse = this.root.querySelector(':focus-visible, select:focus') !== null;
      if (this.state?.playing && !this.libraryOpen && !this.creditsOpen && !inUse) document.body.classList.add('hushed');
    }, document.body.classList.contains('scenes-open') ? HIDE_LIST_AFTER : HIDE_AFTER);
  }
}
