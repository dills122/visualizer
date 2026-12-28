import type { Song } from '../songs';
import { MOST_SONGS, type Found } from './collect';
import { Door } from './door';
import { SongList } from './list';
import { OwnSongs } from './songs';

/** What the page does for a person's own music. */
interface Page {
  play(songs: readonly Song[], at: number): void;
  /** Puts this in place of the page's tracks, or those back. */
  show(list: HTMLElement | null): void;
  /** More is known about one of the songs. */
  refresh(): void;
  notice(text: string): void;
}

/** Plays the files that a person picks or drops. Everything stays in the browser. */
export class OwnMusic {
  private songs = new OwnSongs([], () => {});
  private readonly door = new Door((found) => this.take(found));
  private readonly list = new SongList({
    pick: (at) => this.page.play(this.songs.list, at),
    seen: (at) => void this.songs.look(at),
    others: () => this.door.choose(),
    back: () => this.page.show(null),
  });

  constructor(private readonly page: Page) {}

  /** Shows the songs that were chosen before, or lets the person choose some. */
  open(): void {
    if (this.songs.list.length) this.page.show(this.list.element);
    else this.door.choose();
  }

  /** Shows which song plays, if it is one of these. */
  mark(songs: readonly Song[], at: number | null): void {
    this.list.mark(songs === this.songs.list ? at : null);
  }

  /** What to say and do about a song that did not play, and null if it is none of these. */
  failed(songs: readonly Song[], at: number): ReturnType<OwnSongs['failed']> | null {
    return songs === this.songs.list ? this.songs.failed(at) : null;
  }

  private take({ files, more }: Found): void {
    if (!files.length) return this.page.notice('There is no music in that.');
    const before = this.songs;
    const songs = this.songs = new OwnSongs(files, (at) => {
      if (this.songs !== songs) return;
      this.list.change(at, songs.list[at]);
      this.page.refresh();
    });
    this.list.fill(songs.list);
    this.page.show(this.list.element);
    this.page.play(songs.list, 0);
    before.release(); // only now that the player has let go of it
    if (more) this.page.notice(`That is a lot of music. These are the first ${MOST_SONGS.toLocaleString('en')} songs.`);
  }
}
