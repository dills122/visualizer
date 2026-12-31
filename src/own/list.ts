import type { Song } from '../songs';
import { icons } from '../ui/icons';

interface Actions {
  pick(at: number): void;
  /** A song has come into view. */
  seen(at: number): void;
  others(): void;
  back(): void;
}

/** A person's own songs, on the page in place of its tracks. */
export class SongList {
  readonly element = document.createElement('div');
  private readonly count: HTMLElement;
  private readonly rows: HTMLOListElement;
  private readonly watcher: IntersectionObserver;
  private current: number | null = null;

  constructor(actions: Actions) {
    this.element.className = 'own';
    this.element.innerHTML = `
      <div class="lead">
        <div class="ways">
          <button type="button">${icons.files}Choose other files</button>
          <button type="button">${icons.arrow}Back to tracks</button>
        </div>
        <h2>Your music <span class="count"></span></h2>
      </div>
      <ol></ol>`;
    const [others, back] = this.element.querySelectorAll('button');
    others.addEventListener('click', actions.others);
    back.addEventListener('click', actions.back);
    this.count = this.element.querySelector('.count')!;
    this.rows = this.element.querySelector('ol')!;
    const place = (row: Element) => Number((row as HTMLElement).dataset.at);
    this.rows.addEventListener('click', (e) => {
      const row = (e.target as Element).closest('li');
      if (row) actions.pick(place(row));
    });
    this.watcher = new IntersectionObserver((entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue;
        this.watcher.unobserve(target);
        actions.seen(place(target));
      }
    });
  }

  fill(songs: readonly Song[]): void {
    this.watcher.disconnect();
    this.current = null;
    this.count.textContent = `${songs.length.toLocaleString('en')} ${songs.length === 1 ? 'song' : 'songs'}`;
    this.rows.replaceChildren(...songs.map((song, at) => {
      const row = document.createElement('li');
      row.dataset.at = String(at);
      row.innerHTML = '<button type="button"><span class="title"></span><span class="artist"></span></button>';
      this.write(row, song);
      this.watcher.observe(row);
      return row;
    }));
  }

  change(at: number, song: Song): void {
    this.write(this.rows.children[at], song);
  }

  /** Shows which song plays, if any. */
  mark(at: number | null): void {
    if (at === this.current) return;
    const button = (i: number | null) => (i === null ? null : this.rows.children[i]?.querySelector('button'));
    button(this.current)?.removeAttribute('aria-current');
    button(at)?.setAttribute('aria-current', 'true');
    button(at)?.scrollIntoView({ block: 'center' });
    this.current = at;
  }

  private write(row: Element, song: Song): void {
    const by = song.credit.map((part) => (typeof part === 'string' ? part : part.text)).join('');
    row.querySelector('.title')!.textContent = song.title;
    row.querySelector('.artist')!.textContent = song.broken ? 'This browser cannot play it' : by;
  }
}
