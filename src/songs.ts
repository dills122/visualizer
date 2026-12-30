import { TRACKS, licenseName, licenseUrl } from './tracks';

/** A line of text, parts of which may be links. */
export type Credit = (string | { text: string; href: string })[];

/** Something the player can play. */
export interface Song {
  title: string;
  genre?: string;
  credit: Credit;
  /** Its place in the page's own list of tracks, if it is one of them. */
  listed?: number;
  /** The browser has tried it and cannot play it. */
  broken?: boolean;
  /** Asked for only when the song is about to play. */
  url(): string;
}

/** The tracks that come with the page. */
export const BUNDLED: readonly Song[] = TRACKS.map((track, listed) => ({
  title: track.title,
  genre: track.genre,
  credit: [{ text: track.artist, href: track.source }, ', ', { text: licenseName(track.license), href: licenseUrl(track.license) }],
  listed,
  url: () => import.meta.env.BASE_URL + track.file,
}));

/** The next song in a direction, past those that do not play and round at the ends. Null if none is left. */
export function beside(songs: readonly Song[], at: number, by: number): number | null {
  for (let i = 1; i <= songs.length; i++) {
    const next = (((at + by * i) % songs.length) + songs.length) % songs.length;
    if (!songs[next].broken) return next;
  }
  return null;
}
