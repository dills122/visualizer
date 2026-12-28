import { describe, expect, it } from 'vitest';
import { FORMS, ROOM, Quicksilver } from '../src/scenes/quicksilver';

const still = { kick: 0, drop: 0, bass: 0, form: 0, pace: 1 };
const run = (q: Quicksilver, seconds: number, m: Partial<typeof still> = {}) => {
  for (let i = 0; i < seconds * 60; i++) q.step(1 / 60, { ...still, ...m });
};
const out = (q: Quicksilver, i: number) => Math.hypot(q.at[i * 3], q.at[i * 3 + 1], q.at[i * 3 + 2]);
const spread = (q: Quicksilver) => Array.from({ length: q.count }, (_, i) => out(q, i)).reduce((a, b) => a + b) / q.count;

describe('Quicksilver', () => {
  it('gathers into one round drop when nothing disturbs it', () => {
    const q = new Quicksilver(200);
    run(q, 8);
    const far = Array.from({ length: q.count }, (_, i) => out(q, i)).sort((a, b) => a - b);
    expect(far[Math.floor(q.count * 0.98)]).toBeLessThan(0.75);
  });

  it('flies apart at a drop and comes back together', () => {
    const q = new Quicksilver(200);
    run(q, 6);
    const before = spread(q);
    q.step(1 / 60, { ...still, drop: 1 });
    for (let i = 0; i < 40; i++) q.step(1 / 60, { ...still, drop: 1 - i / 60 });
    expect(spread(q)).toBeGreaterThan(before * 1.7);
    run(q, 9);
    expect(spread(q)).toBeLessThan(before * 1.25);
  });

  it('takes each form in turn, and they differ', () => {
    const shapes = Array.from({ length: FORMS }, (_, form) => {
      const q = new Quicksilver(200);
      run(q, 8, { form });
      let [x, y, z] = [0, 0, 0];
      for (let i = 0; i < q.count; i++) {
        x += q.at[i * 3] ** 2 / q.count;
        y += q.at[i * 3 + 1] ** 2 / q.count;
        z += q.at[i * 3 + 2] ** 2 / q.count;
      }
      return [x, y, z, spread(q)];
    });
    for (let a = 0; a < FORMS; a++) for (let b = 0; b < a; b++) {
      expect(Math.hypot(...shapes[a].map((v, k) => v - shapes[b][k]))).toBeGreaterThan(0.03);
    }
  });

  it('stays in the room and stays finite, whatever the music does', () => {
    const q = new Quicksilver(150);
    for (let i = 0; i < 60 * 40; i++) q.step(i % 6 ? 1 / 60 : 1 / 20, { kick: i % 15 ? 0 : 1, drop: i % 300 < 90 ? 1 - (i % 300) / 90 : 0, bass: 1, form: Math.floor(i / 200), pace: 1.8 });
    for (let i = 0; i < q.count; i++) {
      const [x, y, z] = q.at.subarray(i * 3, i * 3 + 3);
      expect(Number.isFinite(x + y + z)).toBe(true);
      expect(Math.abs(x)).toBeLessThanOrEqual(ROOM.x);
      expect(Math.abs(y)).toBeLessThanOrEqual(ROOM.y);
      expect(Math.abs(z)).toBeLessThanOrEqual(ROOM.z);
    }
  });
});
