import { readdirSync } from 'node:fs';
import { expect, test } from 'vitest';
import { SCENES } from '../src/scenes';
import { GENRES, MUSIC_FIT } from '../src/music/fit';
import { byGenre } from '../src/ui/music-fit';

test('every scene, including beta scenes, has three distinct ranked genres and a listening cue', () => {
  expect(Object.keys(MUSIC_FIT).sort()).toEqual(SCENES.map((s) => s.name).sort());
  for (const { name } of SCENES) {
    const { genres, cue } = MUSIC_FIT[name];
    expect(new Set(genres).size).toBe(3);
    for (const genre of genres) expect(GENRES).toContain(genre);
    expect(cue.length).toBeGreaterThan(20);
  }
});

test.each(GENRES)('%s includes each matching scene in exactly its own tier without changing playback order', (genre) => {
  const original = [...SCENES];
  const groups = byGenre(SCENES, genre);
  expect(groups.map((g) => g.label)).toEqual(['Best match', 'Strong match', 'Also try']);
  for (const [i, group] of groups.entries()) {
    expect(group.scenes).toEqual(original.filter((s) => MUSIC_FIT[s.name].genres.indexOf(genre) === i));
  }
  expect(SCENES).toEqual(original);
});

test('the gallery has one preview under each renderer name, including beta scenes', () => {
  const previews = readdirSync(new URL('../src/ui/previews/', import.meta.url)).filter((file) => file.endsWith('.jpg'));
  expect(previews.sort()).toEqual(SCENES.map((scene) => scene.name + '.jpg').sort());
});
