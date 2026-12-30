/** What a file says about itself. */
export interface Tags {
  title?: string;
  artist?: string;
  genre?: string;
}

/** Longer than any real title, and short enough for the page. */
const LONGEST = 200;

/** One line of ordinary text, however odd the original. */
export function tidy(text: string): string {
  const line = text.replace(/[\p{Cc}\ufeff\ufffd]+/gu, ' ').replace(/\s+/g, ' ').trim().normalize('NFC');
  return line.length > LONGEST ? [...line].slice(0, LONGEST).join('') : line;
}

/** More bytes than such a line can take up. */
export const MOST_TEXT = 1024;

const reader = (name: string, options?: TextDecoderOptions) => (bytes: Uint8Array) => new TextDecoder(name, options).decode(bytes);
export const utf8 = reader('utf-8');
export const utf16big = reader('utf-16be');
const strict = reader('utf-8', { fatal: true });
const western = reader('windows-1252');

/** UTF-16 says at the start which way round it is. Where it does not, the way Windows writes it is the best guess. */
export const utf16 = (bytes: Uint8Array): string =>
  (bytes[0] === 0xfe && bytes[1] === 0xff ? utf16big : reader('utf-16le'))(bytes);

/** Text of an older format, which may be anything. Other text is hardly ever valid UTF-8 by chance, so that is tried first. */
export function unknown(bytes: Uint8Array): string {
  try {
    return strict(bytes);
  } catch {
    return western(bytes);
  }
}

/** Gathers what is said about a song. */
export class Findings {
  private readonly said = { title: [] as string[], artist: [] as string[], genre: [] as string[], band: [] as string[] };

  /** `band` is who the whole album is by, which will do where no artist is named. */
  add(what: keyof Tags | 'band' | undefined, ...texts: string[]): void {
    if (what) this.said[what].push(...texts.map(tidy).filter((t) => t && !this.said[what].includes(t)));
  }

  get tags(): Tags {
    const { title: [title], artist, band, genre: [genre] } = this.said;
    const by = tidy((artist.length ? artist : band).join(', '));
    return { ...(title && { title }), ...(by && { artist: by }), ...(genre && { genre }) };
  }
}
