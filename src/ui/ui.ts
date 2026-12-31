import '@fontsource-variable/archivo/wdth.css';
import './style.css';
import credits from '../../CREDITS.md?raw';
import type { Genre } from '../music/fit';
import type { Entry } from '../scenes';
import type { Credit } from '../songs';
import type { Track } from '../tracks';
import { parseCredits } from './credits';
import { Dropdown } from './dropdown';
import { ScenePicker } from './scene-picker';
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

export interface Way {
  icon: 'files' | 'tab' | 'mic';
  text: string;
  detail: string;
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
  genre: Genre | null;
  estimated: boolean;
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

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
  private readonly $: <T extends HTMLElement = HTMLElement>(selector: string) => T;
  private readonly picker: ScenePicker;
  private readonly inputs: Dropdown;
  private hideTimer = 0;
  private noticeTimer = 0;
  private state: UiState | null = null;
  private scrubbing = false;
  private main = '';
  private instead: HTMLElement | null = null;

  constructor(private readonly root: HTMLElement, tracks: Track[], scenes: readonly Entry[], actions: UiActions, ways: Way[] = [], hint = '') {
    root.innerHTML = `
      <header>
        <h1>Visualizer</h1>
        <button type="button" data-do="credits" class="text">Credits</button>
      </header>
      <section class="library" aria-labelledby="pick">
        <div class="lead">
          <div class="ways" role="group" aria-label="Audio sources"></div>
          <p class="hint"></p>
          <h2 id="pick">Pick a track</h2>
        </div>
        <ol></ol>
      </section>
      <section class="picker" id="scenes" aria-label="Scenes">
        <div class="picker-head">
          <h2>Scenes</h2><span class="auto-genre"></span>
          <button type="button" class="browse" aria-label="View all ${scenes.length} scenes" aria-haspopup="dialog" aria-controls="catalog">
            View all ${scenes.length} ${icons.arrow}
          </button>
        </div>
        <div class="choices"></div>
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
          <div class="choice" hidden><span></span><div id="audio-input"></div></div>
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
        <div class="credits-head">
          <button type="button" data-do="back" aria-label="Back to short credits" hidden>${icons.arrow}</button>
          <h2 id="credits">Special thanks</h2>
          <button type="button" data-do="close" aria-label="Close credits">${icons.close}</button>
        </div>
        <div class="thanks">
          <dl>
            <dt>Music</dt>
            <dd class="artists"></dd>
            <dt>Visual inspiration</dt>
            <dd>Ryan Geiss, Nullsoft, Jeff Minter, and the artists and developers behind the classic visualizers.</dd>
            <dt>Graphics and type</dt>
            <dd>The three.js contributors and the Archivo type designers.</dd>
          </dl>
          <button type="button" data-do="full">Full credits and licenses ${icons.arrow}</button>
        </div>
        <div class="names" role="region" aria-label="All credits" tabindex="0" hidden></div>
      </dialog>
      <dialog id="catalog" class="catalog" aria-labelledby="catalog-name">
        <div class="catalog-head">
          <h2 id="catalog-name">Scenes <span class="result-count" role="status"></span></h2>
          <label class="search">${icons.search}<input type="search" placeholder="Search" aria-label="Search scenes" aria-controls="results" /></label>
          <div class="music-filter" id="genre"></div>
          <button type="button" class="dismiss" aria-label="Close gallery" autofocus>${icons.close}</button>
        </div>
        <div class="families" role="group" aria-label="Visual family"></div>
        <div id="results"></div>
        <div class="music-fit" role="group" aria-label="Suggested genres in order"></div>
      </dialog>`;
    this.$ = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;

    this.picker = new ScenePicker(this.$('.picker'), this.$<HTMLDialogElement>('#catalog'), scenes);
    this.$('.ways').append(...ways.map(({ icon, text, detail, go }) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.innerHTML = icons[icon];
      button.append(text);
      const description = document.createElement('small');
      description.id = `hint-${icon}`;
      description.textContent = detail;
      button.title = detail;
      button.setAttribute('aria-label', text);
      button.setAttribute('aria-describedby', description.id);
      button.append(description);
      button.addEventListener('click', go);
      return button;
    }));
    this.$('.hint').textContent = hint;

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
      credits: () => { this.showCredits(false); this.dialog.showModal(); },
      full: () => this.showCredits(true), back: () => this.showCredits(false), close: () => this.dialog.close(),
    };
    root.addEventListener('click', (e) => {
      const button = (e.target as Element).closest<HTMLElement>('button[data-do], button[data-scene]');
      if (button?.dataset.scene) {
        actions.scene(button.dataset.scene);
        this.picker.close();
      } else if (button?.dataset.do) does[button.dataset.do]();
    });
    this.$('[data-do="fullscreen"]').hidden = !document.fullscreenEnabled;

    this.$('.artists').textContent = new Intl.ListFormat('en').format(new Set(tracks.map((t) => t.artist))) + '.';
    this.dialog.addEventListener('click', (e) => { if (e.target === this.dialog) this.dialog.close(); });

    const seek = this.$('.seek') as HTMLInputElement;
    seek.addEventListener('input', () => { this.scrubbing = true; this.paintPosition(Number(seek.value)); });
    seek.addEventListener('change', () => { this.scrubbing = false; actions.seek(Number(seek.value)); });
    const volume = this.$('.volume input') as HTMLInputElement;
    volume.addEventListener('input', () => actions.volume(Number(volume.value)));

    this.inputs = new Dropdown(this.$('#audio-input'), 'Audio input', (index) => {
      this.state?.showing?.choice?.options[index]?.pick();
    });

    // A control clicked with a mouse or finger should not keep the keyboard, or the shortcuts would act on it.
    root.addEventListener('pointerup', () => {
      const focused = document.activeElement;
      if (!(focused instanceof HTMLElement) || !root.contains(focused) || focused.closest('dialog, .dropdown')) return;
      // A dialog or keyboard navigation can move focus before the click finishes.
      setTimeout(() => { if (document.activeElement === focused) focused.blur(); });
    });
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

  get galleryOpen(): boolean {
    return this.picker.open;
  }

  private get dialog(): HTMLDialogElement {
    return this.$('.credits');
  }

  showLibrary(open: boolean): void {
    if (!open && !this.state?.showing) return; // nothing to go back to yet
    document.body.classList.toggle('library-open', open);
    this.$('.library').inert = !open;
    this.$('[data-do="library"]').setAttribute('aria-expanded', String(open));
    if (open) {
      this.showScenes(false);
      if (!this.instead) this.$('.library').scrollTop = 0;
    }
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
    if (open) this.picker.showQuickPicks();
    else this.picker.close();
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
      this.$('.scene span').textContent = this.picker.select(next.scene);
      this.$('.auto').setAttribute('aria-pressed', String(next.auto));
    }
    if (!before || before.auto !== next.auto || before.genre !== next.genre || before.estimated !== next.estimated) {
      const status = !next.genre ? 'Auto · Shuffle' : next.estimated ? 'Auto guess · ' + next.genre : 'Auto · ' + next.genre;
      this.$('.auto-genre').textContent = next.auto ? status : '';
      this.$('.auto').title = next.auto ? status : 'Turn on automatic scene changes';
      this.$('.auto').setAttribute('aria-description', this.$('.auto').title);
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
    this.inputs.close();
    this.$('.choice').hidden = !choice;
    if (!choice) return;
    this.$('.choice span').textContent = choice.label;
    this.inputs.setOptions(choice.options.map((o) => o.name), choice.options.findIndex((o) => o.inUse));
  }

  private showCredits(full: boolean): void {
    const names = this.$('.names');
    if (full && !names.hasChildNodes()) this.fillCredits(names);
    this.dialog.classList.toggle('full', full);
    this.$('#credits').textContent = full ? 'Credits and licenses' : 'Special thanks';
    this.$('[data-do="back"]').hidden = !full;
    this.$('.thanks').hidden = full;
    names.hidden = !full;
    (full ? names : this.$('.thanks')).scrollTop = 0;
    if (this.dialog.open) (full ? names : this.$('[data-do="full"]')).focus();
  }

  private fillCredits(names: HTMLElement): void {
    for (const { kind, parts } of parseCredits(credits)) {
      const row = document.createElement(kind === 'heading' ? 'h3' : 'p');
      row.className = kind;
      row.append(...parts.map((part) => (typeof part === 'string' ? part : link(part.href, part.text))));
      names.append(row);
    }
    const heading = document.createElement('h3');
    heading.textContent = 'Licenses';
    names.append(heading);
    for (const { name, text } of LICENSES) {
      const details = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = name;
      const license = document.createElement('pre');
      license.textContent = text;
      details.append(summary, license);
      names.append(details);
    }
  }

  /** Shows the controls, and hides them again once the music is playing and nobody is using them. */
  private wake(): void {
    document.body.classList.remove('hushed');
    clearTimeout(this.hideTimer);
    this.hideTimer = window.setTimeout(() => {
      const inUse = this.root.querySelector(':focus-visible, .dropdown [aria-expanded=true]') !== null;
      if (this.state?.playing && !this.libraryOpen && !this.creditsOpen && !this.galleryOpen && !inUse) document.body.classList.add('hushed');
    }, document.body.classList.contains('scenes-open') ? HIDE_LIST_AFTER : HIDE_AFTER);
  }
}
