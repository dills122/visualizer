import { describe, expect, test } from 'vitest';
import { TONES, TONE_PARTS } from '../src/audio/types';
import { Seats } from '../src/scenes/seats';

type Tone = [hz: number, level: number, place: number, width: number];
const height = (hz: number) => Math.log(hz / 30) / Math.log(16000 / 30);
const sung = (hz: number) => Math.log2(hz / 98) / 3.5;

function hear(seats: Seats, tones: Tone[], seconds: number, lead = 0, pitch = 0.4) {
  const heard = new Float32Array(TONES * TONE_PARTS);
  tones.forEach(([hz, ...rest], i) => heard.set([height(hz), ...rest], i * TONE_PARTS));
  for (let t = 0; t < seconds; t += 1 / 60) seats.seat({ dt: 1 / 60, tones: heard, lead, pitch });
  return tones.map((_, i) => ({ x: seats.places[i * 4], y: seats.places[i * 4 + 1], level: seats.places[i * 4 + 2], width: seats.places[i * 4 + 3] }));
}

describe('seats', () => {
  test('put high notes high, and each side on its own side', () => {
    const [bass, piano, bell] = hear(new Seats(), [[60, 1, 0, 0], [400, 0.8, -0.5, 0], [5000, 0.5, 0.5, 0.3]], 8);
    expect(bass.y).toBeLessThan(piano.y);
    expect(piano.y).toBeLessThan(bell.y);
    expect(bass.x).toBeCloseTo(0, 2);
    expect(piano.x).toBeCloseTo(-bell.x, 2);
    expect(bell).toMatchObject({ level: 0.5, width: expect.closeTo(0.3, 5) });
  });

  test('fill the stage, however narrow the recording', () => {
    for (const side of [0.15, 0.4, 0.9]) {
      const [left, right] = hear(new Seats(), [[300, 1, -side, 0], [900, 1, side, 0]], 30);
      expect(left.x).toBeLessThan(-0.7);
      expect(right.x).toBeGreaterThan(0.7);
      expect(right.x).toBeLessThanOrEqual(1);
    }
  });

  test('spread out by note when everything comes from the middle, with octaves above each other', () => {
    const [c, g, c2] = hear(new Seats(), [[261.6, 1, 0, 0], [392, 1, 0, 0], [523.2, 1, 0, 0]], 30);
    expect(Math.abs(c.x - g.x)).toBeGreaterThan(0.5);
    expect(c.x).toBeCloseTo(c2.x, 1);
    expect(c2.y).toBeGreaterThan(c.y);
  });

  test('move over gently when the sound changes from one kind to the other', () => {
    const seats = new Seats();
    const narrow: Tone[] = [[261.6, 1, 0, 0], [392, 1, 0, 0]];
    const wide: Tone[] = [[261.6, 1, -0.6, 0], [392, 1, 0.6, 0]];
    let before = hear(seats, narrow, 30);
    for (let t = 0; t < 10; t += 1 / 60) {
      const now = hear(seats, wide, 1 / 120);
      if (t > 0) now.forEach((tone, i) => expect(Math.abs(tone.x - before[i].x)).toBeLessThan(0.05));
      before = now;
    }
    expect(before[0].x).toBeLessThan(-0.7);
  });

  test('know where the singer stands, by the overtones of the voice', () => {
    const seats = new Seats();
    const voice: Tone[] = [220, 440, 660, 880].map((hz) => [hz, 0.6, 0.5, 0]);
    hear(seats, [[100, 1, -0.5, 0], [1500, 1, -0.5, 0], ...voice], 10, 0.8, sung(220));
    expect(seats.singer).toBeGreaterThan(0.6);
  });

  test('stay put while nothing is heard', () => {
    const seats = new Seats();
    hear(seats, [[220, 1, 0.5, 0], [440, 1, 0.5, 0]], 10, 0.8, sung(220));
    const { singer } = seats;
    hear(seats, [], 20);
    expect(seats.singer).toBe(singer);
    expect(Array.from(seats.places).every(Number.isFinite)).toBe(true);
    const [again] = hear(seats, [[220, 1, 0.5, 0]], 1 / 120);
    expect(again.x).toBeGreaterThan(0.7);
  });
});
