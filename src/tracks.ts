export interface Track {
  title: string;
  artist: string;
  genre: string;
  /** Path under `public/`. */
  file: string;
  /** SPDX identifier: CC0-1.0 or CC-BY-*. */
  license: string;
  /** The page the track and its license were taken from. */
  source: string;
}

export const TRACKS: Track[] = [];

export const licenseName = (id: string) =>
  id === 'CC0-1.0' ? 'CC0' : id.replace(/^CC-BY-(\d\.\d)$/, 'CC BY $1');

export const licenseUrl = (id: string) =>
  id === 'CC0-1.0'
    ? 'https://creativecommons.org/publicdomain/zero/1.0/'
    : `https://creativecommons.org/licenses/by/${id.replace('CC-BY-', '')}/`;
