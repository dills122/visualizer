import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { TRACKS, licenseUrl } from '../src/tracks';

const credits = existsSync('CREDITS.md') ? readFileSync('CREDITS.md', 'utf8') : '';

describe('bundled tracks', () => {
  test('there are four to six, across at least four genres', () => {
    expect(TRACKS.length).toBeGreaterThanOrEqual(4);
    expect(TRACKS.length).toBeLessThanOrEqual(6);
    expect(new Set(TRACKS.map((t) => t.genre)).size).toBeGreaterThanOrEqual(4);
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
