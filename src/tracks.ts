export interface Track {
  title: string;
  artist: string;
  genre: string;
  /** Beats a minute as the artist gives them, or else as heard. Left out for music without a beat. */
  bpm?: number;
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
    title: 'Electric Exodus', artist: 'FoxSynergy', genre: 'Electro', bpm: 120,
    file: 'tracks/electric-exodus.mp3', license: 'CC-BY-3.0',
    source: 'https://opengameart.org/content/electric-exodus',
  },
  {
    title: 'Cybermatic pulse', artist: 'Alexandr Zhelanov', genre: 'Techno', bpm: 123,
    file: 'tracks/cybermatic-pulse.mp3', license: 'CC-BY-4.0',
    source: 'https://opengameart.org/content/cybermatic-pulse',
  },
  {
    title: 'Atmospheric House II', artist: 'Bogart VGM', genre: 'House', bpm: 122,
    file: 'tracks/atmospheric-house-ii.mp3', license: 'CC-BY-3.0',
    source: 'https://opengameart.org/content/atmospheric-house-ii',
  },
  {
    title: 'Liquid Flame', artist: 'Of Far Different Nature', genre: 'Trance', bpm: 125,
    file: 'tracks/liquid-flame.mp3', license: 'CC0-1.0',
    source: 'https://opengameart.org/content/liquid-flame',
  },
  {
    title: 'Hyper Ultra-Racing', artist: 'cynicmusic', genre: 'Drum and bass', bpm: 168,
    file: 'tracks/hyper-ultra-racing.mp3', license: 'CC0-1.0',
    source: 'https://opengameart.org/content/hyper-ultra-racing',
  },
  {
    title: 'Drifting Beyond the Stars', artist: 'Hitctrl', genre: 'Ambient',
    file: 'tracks/drifting-beyond-the-stars.mp3', license: 'CC-BY-3.0',
    source: 'https://opengameart.org/content/drifting-beyond-the-stars-background-ambient',
  },
  {
    title: 'Lewis and Dekalb', artist: 'Kevin MacLeod', genre: 'Trap', bpm: 72,
    file: 'tracks/lewis-and-dekalb.mp3', license: 'CC-BY-4.0',
    source: 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1600027',
  },
  {
    title: 'Eastern Arctic Dubstep', artist: 'VishwaJai', genre: 'Dubstep', bpm: 110,
    file: 'tracks/eastern-arctic-dubstep.mp3', license: 'CC0-1.0',
    source: 'https://opengameart.org/content/eastern-arctic-dubstep',
  },
  {
    title: 'The 9th Circle', artist: 'Joth', genre: 'Industrial', bpm: 180,
    file: 'tracks/the-9th-circle.mp3', license: 'CC0-1.0',
    source: 'https://opengameart.org/content/the-9th-circle',
  },
  {
    title: 'Mountain Emperor', artist: 'Kevin MacLeod', genre: 'Taiko drums', bpm: 120,
    file: 'tracks/mountain-emperor.mp3', license: 'CC-BY-4.0',
    source: 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1700012',
  },
  {
    title: 'Metalmania', artist: 'Kevin MacLeod', genre: 'Metal', bpm: 150,
    file: 'tracks/metalmania.mp3', license: 'CC-BY-4.0',
    source: 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1700023',
  },
  {
    title: 'Mega Hyper Ultrastorm', artist: 'Kevin MacLeod', genre: 'Chiptune', bpm: 220,
    file: 'tracks/mega-hyper-ultrastorm.mp3', license: 'CC-BY-4.0',
    source: 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1700003',
  },
  {
    title: 'In Your Arms', artist: 'Kevin MacLeod', genre: 'Big band', bpm: 98,
    file: 'tracks/in-your-arms.mp3', license: 'CC-BY-4.0',
    source: 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1500042',
  },
  {
    title: 'Facile', artist: 'Kevin MacLeod', genre: 'Solo piano',
    file: 'tracks/facile.mp3', license: 'CC-BY-4.0',
    source: 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100858',
  },
];

export const licenseName = (id: string) =>
  id === 'CC0-1.0' ? 'CC0' : id.replace(/^CC-BY-(\d\.\d)$/, 'CC BY $1');

export const licenseUrl = (id: string) =>
  id === 'CC0-1.0'
    ? 'https://creativecommons.org/publicdomain/zero/1.0/'
    : `https://creativecommons.org/licenses/by/${id.replace('CC-BY-', '')}/`;
