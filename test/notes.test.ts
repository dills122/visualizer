import { describe, expect, it } from 'vitest';
import { MusicTracker } from '../src/music/tracker';
import { Notes } from '../src/scenes/notes';

const quiet = new MusicTracker({ reducedMotion: false }).update(0, 0);
const heard = (notes: Notes, each: (t: number) => number, seconds: number) => {
  let count = 0;
  for (let t = 0; t < seconds; t += 1 / 60) if (notes.hear({ ...quiet, dt: 1 / 60, note: each(t), lead: 0.6, pitch: 0.7 })) count++;
  return count;
};

describe('Notes', () => {
  it('counts each new note once while it dies away', () => {
    const notes = new Notes();
    expect(heard(notes, (t) => Math.exp(-(t % 0.5) / 0.28), 3)).toBe(6);
    expect(notes.pitch).toBe(0.7);
  });

  it('hears nothing in a held or fading tone', () => {
    const notes = new Notes();
    heard(notes, () => 0.9, 0.1);
    expect(heard(notes, (t) => 0.9 * Math.exp(-t), 4)).toBe(0);
  });
});
