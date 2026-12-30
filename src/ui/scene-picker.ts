import { GENRES, MUSIC_FIT } from '../music/fit';
import type { Entry } from '../scenes';
import { icons } from './icons';
import { Dropdown } from './dropdown';
import { byGenre } from './music-fit';

const title = (s: Entry) => s.title ?? s.name[0].toUpperCase() + s.name.slice(1);
const covers = import.meta.glob<string>('./previews/*.jpg', { eager: true, query: '?url', import: 'default' });
const PICKS = ['swarm', 'frost', 'cascade', 'scope', 'warp', 'mandala'];

/** One short row for trying scenes, and a searchable gallery made only when it is opened. */
export class ScenePicker {
  private readonly quick: HTMLElement;
  private readonly results: HTMLElement;
  private readonly search: HTMLInputElement;
  private readonly genre: Dropdown;
  private readonly buttons = new Map<string, HTMLButtonElement>();
  private family = '';
  private current = '';
  private preview = '';
  private nearby?: IntersectionObserver;

  constructor(private readonly panel: HTMLElement, private readonly gallery: HTMLDialogElement, private readonly scenes: readonly Entry[]) {
    this.quick = panel.querySelector('.choices')!;
    this.results = gallery.querySelector('#results')!;
    this.genre = new Dropdown(gallery.querySelector('#genre')!, 'Browse scenes by music genre', (index) => {
      this.genre.select(index);
      this.list();
    });
    this.genre.setOptions(['All genres', ...GENRES], 0);
    this.search = gallery.querySelector('input')!;
    this.search.addEventListener('input', () => this.list());

    const families = gallery.querySelector('.families')!;
    for (const family of ['', ...new Set(scenes.map((s) => s.group))]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = family || 'All';
      button.dataset.family = family;
      button.setAttribute('aria-pressed', String(!family));
      button.addEventListener('click', () => {
        this.family = family;
        for (const b of families.children) b.setAttribute('aria-pressed', String(b === button));
        this.list();
      });
      families.append(button);
    }

    const browse = panel.querySelector<HTMLButtonElement>('.browse')!;
    browse.addEventListener('click', () => {
      if (!this.nearby) {
        // Native lazy loading can fetch the entire gallery. Stay just one row ahead of scrolling.
        this.nearby = new IntersectionObserver((entries, observer) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            const image = entry.target as HTMLImageElement;
            image.src = image.dataset.cover!;
            observer.unobserve(image);
          }
        }, { root: this.results, rootMargin: '140px 0px' });
        for (const scene of this.scenes) this.buttons.set(scene.name, this.tile(scene, true));
        this.list();
      }
      gallery.showModal();
      this.describe('');
    });
    gallery.querySelector('.dismiss')!.addEventListener('click', () => this.close());
    gallery.addEventListener('cancel', (event) => {
      event.preventDefault();
      this.close();
      browse.focus({ preventScroll: true });
    });
    gallery.addEventListener('close', () => { this.genre.close(); this.preview = ''; });
  }

  get open(): boolean { return this.gallery.open; }

  close(): void {
    if (this.open) this.gallery.close();
  }

  /** Only replace the last slot when the playing scene is outside the shortlist. */
  showQuickPicks(): void {
    const names = PICKS.slice();
    if (this.current && !names.includes(this.current)) names[names.length - 1] = this.current;
    for (const [i, name] of names.entries()) {
      const scene = this.scenes.find((s) => s.name === name);
      if (!scene) continue;
      const old = this.quick.children[i] as HTMLButtonElement | undefined;
      if (!old) this.quick.append(this.tile(scene));
      else if (old.dataset.scene !== name) {
        const tile = this.tile(scene);
        const focused = document.activeElement === old;
        old.replaceWith(tile);
        if (focused) tile.focus();
      } else old.setAttribute('aria-pressed', String(name === this.current));
    }
  }

  select(name: string): string {
    this.buttons.get(this.current)?.setAttribute('aria-pressed', 'false');
    this.current = name;
    this.buttons.get(name)?.setAttribute('aria-pressed', 'true');
    if (!this.panel.inert) this.showQuickPicks();
    if (this.open) this.describe(this.preview);
    const scene = this.scenes.find((s) => s.name === name);
    return scene ? title(scene) + (scene.beta ? ' Beta' : '') : name;
  }

  private tile(scene: Entry, full = false): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.scene = scene.name;
    button.setAttribute('aria-pressed', String(scene.name === this.current));
    const cover = covers['./previews/' + scene.name + '.jpg'];
    if (cover) {
      const img = document.createElement('img');
      img.alt = '';
      img.decoding = 'async';
      if (full) {
        img.dataset.cover = cover;
        this.nearby!.observe(img);
      } else img.src = cover;
      button.append(img);
    }
    const label = document.createElement('span');
    label.textContent = title(scene);
    if (scene.beta) {
      const badge = document.createElement('small');
      badge.textContent = 'Beta';
      label.append(' ', badge);
    }
    const check = document.createElement('i');
    check.innerHTML = icons.check;
    button.append(label, check);
    const fit = MUSIC_FIT[scene.name];
    if (fit) {
      button.setAttribute('aria-description', fit.genres.join(', ') + '. ' + fit.cue);
      if (!full) button.title = fit.cue;
    }
    if (full) {
      for (const event of ['pointerenter', 'focus']) button.addEventListener(event, () => this.describe(scene.name));
      for (const event of ['pointerleave', 'blur']) button.addEventListener(event, () => this.describe(''));
    }
    return button;
  }

  private list(): void {
    const query = this.search.value.trim().toLowerCase();
    const eligible = this.scenes.filter((s) => (!this.family || s.group === this.family) && title(s).toLowerCase().includes(query));
    const genre = GENRES[this.genre.index - 1];
    const groups = genre ? byGenre(eligible, genre) : [{ label: '', scenes: eligible }];
    const count = groups.reduce((n, g) => n + g.scenes.length, 0);
    this.gallery.querySelector('.result-count')!.textContent = String(count);
    this.results.replaceChildren();
    for (const group of groups) {
      if (group.label) {
        const heading = document.createElement('h3');
        heading.textContent = group.label;
        this.results.append(heading);
      }
      const grid = document.createElement('div');
      grid.className = 'choices';
      grid.append(...group.scenes.map((s) => this.buttons.get(s.name)!));
      this.results.append(grid);
    }
    if (!count) {
      const reset = document.createElement('button');
      reset.type = 'button';
      reset.textContent = 'Clear filters';
      reset.addEventListener('click', () => {
        this.search.value = '';
        this.genre.select(0);
        this.gallery.querySelector<HTMLButtonElement>('[data-family=""]')!.click();
        this.search.focus();
      });
      const empty = document.createElement('p');
      empty.className = 'no-scenes';
      empty.append('No scenes match these filters.', reset);
      this.results.replaceChildren(empty);
    }
    this.results.scrollTop = 0;
    this.describe('');
  }

  private describe(name: string): void {
    this.preview = name;
    const key = name || this.current;
    const match = MUSIC_FIT[key];
    const detail = this.gallery.querySelector<HTMLElement>('.music-fit')!;
    detail.replaceChildren();
    if (!match) return;
    const label = document.createElement('strong');
    label.textContent = this.buttons.get(key)?.querySelector('span')?.firstChild?.textContent ?? key;
    const cue = document.createElement('p');
    cue.textContent = match.cue;
    detail.append(label, cue);
    for (const [i, genre] of match.genres.entries()) {
      const item = document.createElement('span');
      const rank = document.createElement('b');
      rank.textContent = String(i + 1);
      item.append(rank, genre);
      detail.append(item);
    }
  }
}
