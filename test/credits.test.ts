import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { TRACKS, licenseUrl } from '../src/tracks';
import { parseCredits } from '../src/ui/credits';
import { LICENSES } from '../src/ui/licenses';

const blocks = parseCredits(readFileSync('CREDITS.md', 'utf8'));
const text = (parts: (typeof blocks)[number]['parts']) => parts.map((p) => (typeof p === 'string' ? p : p.text)).join('');

describe('credits', () => {
  test.each(TRACKS.map((t) => [t.title, t] as const))('name the author, source and license of %s', (_, track) => {
    const item = blocks.find((b) => b.kind === 'item' && text(b.parts).startsWith(track.title))!;
    expect(text(item.parts)).toContain(`by ${track.artist}`);
    const links = item.parts.flatMap((p) => (typeof p === 'string' ? [] : [p.href]));
    expect(links).toContain(track.source);
    expect(links).toContain(licenseUrl(track.license));
  });

  test('say what was changed, as CC BY asks', () => {
    expect(blocks.map((b) => text(b.parts)).join('\n')).toMatch(/converted to 160 kbps MP3/);
  });

  test('leave no markup in the text', () => {
    for (const b of blocks) expect(text(b.parts)).not.toMatch(/\*\*|\]\(|^#|^- /);
  });

  test('cover every bundled file', () => {
    expect(readdirSync('public/tracks').sort()).toEqual(TRACKS.map((t) => t.file.replace('tracks/', '')).sort());
  });

  test.each(['MilkDrop', 'Advanced Visualization Studio', 'Geiss', 'three.js', 'Archivo'])('carry the whole license of %s', (name) => {
    const { text: license } = LICENSES.find((l) => l.name === name)!;
    expect(license).toMatch(/^Copyright .*\d{4}/m);
    expect(license).toMatch(/WARRANT/);
    expect(text(blocks.flatMap((b) => b.parts))).toContain(name);
  });
});
