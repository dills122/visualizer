import { TRACKS, licenseName, licenseUrl } from './tracks';

/** A line of text, parts of which may be links. */
export type Credit = (string | { text: string; href: string })[];

/** Something the player can play. */
export interface Song {
  title: string;
  credit: Credit;
  /** Its place in the page's own list of tracks, if it is one of them. */
  listed?: number;
  /** Asked for only when the song is about to play. */
  url(): string;
}

/** The tracks that come with the page. */
export const BUNDLED: readonly Song[] = TRACKS.map((track, listed) => ({
  title: track.title,
  credit: [{ text: track.artist, href: track.source }, ', ', { text: licenseName(track.license), href: licenseUrl(track.license) }],
  listed,
  url: () => import.meta.env.BASE_URL + track.file,
}));
