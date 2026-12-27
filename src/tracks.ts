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

/** Credits in full are in CREDITS.md. */
export const TRACKS: Track[] = [
  {
    title: 'Electric Exodus', artist: 'FoxSynergy', genre: 'Electro',
    file: 'tracks/electric-exodus.mp3', license: 'CC-BY-3.0',
    source: 'https://opengameart.org/content/electric-exodus',
  },
  {
    title: 'Cybermatic pulse', artist: 'Alexandr Zhelanov', genre: 'Techno',
    file: 'tracks/cybermatic-pulse.mp3', license: 'CC-BY-4.0',
    source: 'https://opengameart.org/content/cybermatic-pulse',
  },
  {
    title: 'Atmospheric House II', artist: 'Bogart VGM', genre: 'House',
    file: 'tracks/atmospheric-house-ii.mp3', license: 'CC-BY-3.0',
    source: 'https://opengameart.org/content/atmospheric-house-ii',
  },
  {
    title: 'Liquid Flame', artist: 'Of Far Different Nature', genre: 'Trance',
    file: 'tracks/liquid-flame.mp3', license: 'CC0-1.0',
    source: 'https://opengameart.org/content/liquid-flame',
  },
  {
    title: 'Hyper Ultra-Racing', artist: 'cynicmusic', genre: 'Drum and bass',
    file: 'tracks/hyper-ultra-racing.mp3', license: 'CC0-1.0',
    source: 'https://opengameart.org/content/hyper-ultra-racing',
  },
  {
    title: 'Drifting Beyond the Stars', artist: 'Hitctrl', genre: 'Ambient',
    file: 'tracks/drifting-beyond-the-stars.mp3', license: 'CC-BY-3.0',
    source: 'https://opengameart.org/content/drifting-beyond-the-stars-background-ambient',
  },
];

export const licenseName = (id: string) =>
  id === 'CC0-1.0' ? 'CC0' : id.replace(/^CC-BY-(\d\.\d)$/, 'CC BY $1');

export const licenseUrl = (id: string) =>
  id === 'CC0-1.0'
    ? 'https://creativecommons.org/publicdomain/zero/1.0/'
    : `https://creativecommons.org/licenses/by/${id.replace('CC-BY-', '')}/`;
