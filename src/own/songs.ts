import { beside, type Song } from '../songs';
import { fromName } from './name';
import { describe } from './tags';

const shown = ({ title, artist, genre }: { title: string; artist?: string; genre?: string }) =>
  ({ title, credit: artist ? [artist] : [], ...(genre && { genre }) });

/** A folder may hold hundreds of songs in a format that the browser does not know. */
const MOST_IN_A_ROW = 20;

/**
 * The files a person chose, as songs. However many there are, nothing is read until a song is looked at or played,
 * and that matters: opening a file that lives in a cloud folder can download all of it.
 */
export class OwnSongs {
  /** An entry is replaced when more is known about it, never changed, so that the page can tell. */
  readonly list: readonly Song[];
  private readonly songs: Song[];
  private readonly looked = new Set<number>();
  private address: { file: File; url: string } | null = null;
  private asked = 0;
  private failure = { asked: -1, first: 0, others: 0 };

  constructor(
    private readonly files: readonly File[],
    private readonly changed: (at: number) => void,
    private readonly urls: Pick<typeof URL, 'createObjectURL' | 'revokeObjectURL'> = URL,
  ) {
    this.list = this.songs = files.map((file, at) => ({ ...shown(fromName(file.name)), url: () => this.open(at) }));
  }

  /** Reads what the file says about the song, once. */
  async look(at: number): Promise<void> {
    if (this.looked.has(at) || !this.files[at]) return;
    this.looked.add(at);
    this.change(at, shown(await describe(this.files[at])));
  }

  /**
   * The browser could not play this one. Gives what to say about it, in one line for several in a row, and whether to go
   * on to another, which ends when none is left and rests after a number of failures.
   */
  failed(at: number): { notice: string; goOn: boolean } {
    this.change(at, { broken: true });
    const again = this.failure.asked === this.asked - 1; // no song has played in between
    const first = again ? this.failure.first : at;
    const others = again && at !== first ? this.failure.others + 1 : 0;
    this.failure = { asked: this.asked, first, others };
    const left = beside(this.songs, at, 1) !== null;
    if (others && !left) return { notice: 'This browser cannot play any of these songs.', goOn: false };
    return {
      notice: `This browser cannot play “${this.songs[first].title}”${others ? ` and ${others} other${others > 1 ? 's' : ''}` : ''}.`,
      goOn: left && (others + 1) % MOST_IN_A_ROW !== 0,
    };
  }

  /** Lets go of the file that played last. */
  release(): void {
    if (this.address) this.urls.revokeObjectURL(this.address.url);
    this.address = null;
  }

  /** Only the song that plays has an address, since each one keeps its file open to the page. */
  private open(at: number): string {
    this.asked++;
    void this.look(at);
    const file = this.files[at];
    if (this.address?.file !== file) {
      this.release();
      this.address = { file, url: this.urls.createObjectURL(file) };
    }
    return this.address!.url;
  }

  private change(at: number, news: Partial<Song>): void {
    this.songs[at] = { ...this.songs[at], ...news };
    this.changed(at);
  }
}
