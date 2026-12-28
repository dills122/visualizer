import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { TRACKS, licenseUrl } from '../src/tracks';

const credits = existsSync('CREDITS.md') ? readFileSync('CREDITS.md', 'utf8') : '';

describe('bundled tracks', () => {
  test('they are varied enough to try the visuals on', () => {
    expect(new Set(TRACKS.map((t) => t.genre)).size).toBeGreaterThanOrEqual(12);
    const tempos = TRACKS.flatMap((t) => t.bpm ?? []);
    expect(TRACKS.length - tempos.length, 'some have no beat').toBeGreaterThanOrEqual(2);
    expect(Math.min(...tempos)).toBeLessThan(80);
    expect(Math.max(...tempos)).toBeGreaterThan(200);
    for (const [from, to] of [[90, 115], [115, 130], [140, 170]]) {
      expect(tempos.some((b) => b >= from && b < to), `${from} to ${to} BPM`).toBe(true);
    }
  });

  test('no two share a file', () => {
    expect(new Set(TRACKS.map((t) => t.file)).size).toBe(TRACKS.length);
  });

  test('each has a file, a full credit and a license that allows reuse', () => {
    for (const t of TRACKS) {
      expect(t.title && t.artist && t.genre, t.file).toBeTruthy();
      expect(t.license, t.title).toMatch(/^(CC0-1\.0|CC-BY-\d\.\d)$/);
      expect(t.source, t.title).toMatch(/^https:\/\//);
      expect(statSync(`public/${t.file}`).size, t.title).toBeGreaterThan(100_000);
      expect(credits, t.title).toContain(t.title);
      expect(credits, t.title).toContain(t.source);
      expect(credits, t.title).toContain(licenseUrl(t.license));
    }
  });
});
