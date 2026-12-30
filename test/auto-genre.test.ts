import { expect, test } from 'vitest';
import type { FeatureFrame } from '../src/audio/types';
import { Director } from '../src/director';
import { GENRES, MUSIC_FIT } from '../src/music/fit';
import { GenreListener, genreOf } from '../src/music/genre';
import type { MusicState } from '../src/music/tracker';
import { SCENES } from '../src/scenes';
import { TRACKS } from '../src/tracks';

test('all picker genres round-trip and common catalog tags map to the broad suggestions', () => {
  for (const genre of GENRES) expect(genreOf(genre)).toBe(genre);
  for (const song of TRACKS) expect(genreOf(song.genre)).not.toBeNull();
  expect(genreOf('Hip Hop / Rap')).toBe('Hip-hop');
  expect(genreOf('R&B')).toBe('Pop & R&B');
  expect(genreOf('Drum & Bass')).toBe('Electronic');
  expect(genreOf('(17)')).toBe('Rock & metal');
  expect(genreOf('  BiG BAND  ')).toBe('Jazz & funk');
  expect(genreOf('soundtrack')).toBeNull();
  expect(genreOf('scrapbook')).toBeNull();
  expect(genreOf('')).toBeNull();
});

function stream() {
  let i = 0;
  const spectrum = new Float32Array(64);
  spectrum.fill(0.5, 0, 7);
  const listener = new GenreListener();
  return (style: 'silence' | 'steady' | 'dance' | 'hip-hop', seconds: number) => {
    const drums = style === 'dance' || style === 'hip-hop';
    const period = style === 'dance' ? 0.5 : 0.625;
    const frames: FeatureFrame[] = [];
    for (let j = 0; j < seconds * 80; j++, i++) {
      frames.push({
        time: i / 80, level: style === 'silence' ? 0 : 0.6, spectrum, mid: 0.25, high: 0.4, lead: 0.12,
        beat: { confidence: drums ? 1 : 0, period, anchor: 0 },
        kick: drums && i % (style === 'dance' ? 40 : 80) === 0 ? 1 : 0,
        hat: drums && i % 16 === 0 ? 1 : 0, note: 0, snare: 0,
      } as FeatureFrame);
    }
    return listener.listen(frames);
  };
}

test('silence, a steady tone and a short intro are inconclusive', () => {
  const hear = stream();
  expect(hear('silence', 12)).toBeNull();
  expect(hear('steady', 20)).toBeNull();
  expect(hear('hip-hop', 4)).toBeNull();
});

test('two windows can change the guess for a continuous stream, one breakdown cannot', () => {
  const hear = stream();
  expect(hear('dance', 10.5)).toBe('Electronic');
  expect(hear('hip-hop', 10)).toBe('Electronic');
  expect(hear('hip-hop', 10)).toBe('Hip-hop');
  expect(hear('silence', 6)).toBeNull();
});

const dice = (seed: number) => () => (seed = seed * 16807 % 2147483647) / 2147483647;
const change = (d: Director, i: number) => d.update({ locked: true, phrase: i, phraseBeat: 0, drop: 0 } as MusicState, 24)!;

test.each(GENRES)('%s favors matches, explores and never repeats any of the previous ten', (genre) => {
  const d = new Director(SCENES, dice(37));
  d.setGenre(genre);
  const shown = [d.scene];
  const counts = [0, 0, 0, 0];
  for (let i = 1; i <= 160; i++) {
    const next = d.upcoming;
    d.setGenre(genre);
    expect(d.upcoming).toEqual(next);
    const picked = change(d, i).scene;
    expect(next[0]).toBe(picked);
    expect(shown.slice(-10)).not.toContain(picked);
    shown.push(picked);
    const rank = MUSIC_FIT[picked].genres.indexOf(genre);
    counts[rank + 1]++;
  }
  expect(counts[0]).toBe(40);
  expect(counts[1]).toBeGreaterThan(counts[3]);
  expect(new Set(shown).size).toBeGreaterThanOrEqual(35);
});

test('song and genre changes preserve recent history, even when going back to shuffle', () => {
  const d = new Director(SCENES, dice(11));
  const seen = [d.scene];
  for (let i = 1; i <= 200; i++) {
    d.setGenre(i % 3 ? GENRES[i % GENRES.length] : null, i % 3 === 1);
    d.cancelDrop();
    const picked = change(d, i);
    expect(seen.slice(-10)).not.toContain(picked.scene);
    seen.push(picked.scene);
  }
});

test('manual picks bypass a suggestion immediately and do not turn Auto back on', () => {
  const d = new Director(SCENES, dice(7));
  d.setGenre('Electronic');
  d.auto = false;
  d.choose('silk');
  expect(change(d, 1).scene).toBe('silk');
  d.setGenre('Hip-hop');
  expect(change(d, 2)).toBeNull();
  d.auto = true;
  expect(change(d, 3).scene).toBe(d.scene);
  expect(MUSIC_FIT[d.scene].genres).toContain('Hip-hop');
});

test('a planned calm selection has an eligible alternative on drops', () => {
  const d = new Director(SCENES, dice(19));
  d.setGenre('Ambient');
  let pairs = 0;
  for (let i = 1; i <= 120; i++) {
    const ready = d.upcoming;
    if (ready.length === 2) pairs++;
    const m = { locked: true, phraseBeat: 4, beatCount: i * 32, beatPhase: 0, beatPulse: 1, drop: 1 } as MusicState;
    const pick = d.update(m, 10) ?? d.update({ ...m, beatCount: m.beatCount + 8 }, 4)!;
    expect(ready).toContain(pick.scene);
    expect(SCENES.find((s) => s.name === pick.scene)?.calm).not.toBe(true);
    d.update({ ...m, drop: 0 }, 0.1);
  }
  expect(pairs).toBeGreaterThan(0);
});

test('a guess guides two picks and leaves room for an ordinary shuffle and an outside pick', () => {
  const d = new Director(SCENES, dice(2));
  d.setGenre('Pop & R&B', true);
  const shuffled = new Set<boolean>();
  for (let i = 0; i < 120; i++) {
    const matches = MUSIC_FIT[change(d, i + 1).scene].genres.includes('Pop & R&B');
    if (i % 4 === 1) shuffled.add(matches);
    else expect(matches).toBe(i % 4 !== 3);
  }
  expect(shuffled.size).toBe(2);
});

test('a drop stays put if the only alternative is calm, then a phrase can still use it', () => {
  const d = new Director([{ name: 'ink', group: 'a' }, { name: 'silk', group: 'b', calm: true }], dice(2));
  d.setGenre('Ambient');
  expect(d.upcoming).toEqual(['silk']);
  expect(d.update({ locked: true, phrase: 0, phraseBeat: 3, drop: 1 } as MusicState, 10)).toBeNull();
  expect(change(d, 1).scene).toBe('silk');
});
