import { describe, expect, test } from 'vitest';
import { Rota } from '../src/render/rota';

const SPAN = { hold: [10, 25], cross: [4, 18] } as const;
const run = (rota: Rota, seconds: number, dt = 1 / 20) => {
  const begun: { at: number; which: number }[] = [];
  for (let i = 1; i <= seconds / dt; i++) if (rota.move(dt)) begun.push({ at: i * dt, which: rota.to });
  return begun;
};

describe('a rota', () => {
  test('starts with one thing, all of it', () => {
    const rota = new Rota(5, SPAN, 1);
    expect([rota.from, rota.share]).toEqual([rota.to, 1]);
  });

  test('changes after the time it is given, never sooner and never much later', () => {
    const begun = run(new Rota(5, SPAN, 3), 3600);
    expect(begun.length).toBeGreaterThan(80);
    const gaps = begun.slice(1).map((b, i) => b.at - begun[i].at);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(14 - 0.1);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(43 + 0.1);
  });

  test('goes through the whole list before anything comes back, and never repeats itself at once', () => {
    const seen = run(new Rota(6, SPAN, 7), 7200).map((b) => b.which);
    for (let i = 1; i < seen.length; i++) expect(seen[i]).not.toBe(seen[i - 1]);
    for (let i = 0; i + 12 <= seen.length; i++) expect(new Set(seen.slice(i, i + 12)).size).toBe(6);
  });

  test('crosses over without a jump', () => {
    const rota = new Rota(4, SPAN, 5);
    let before = 1;
    for (let i = 0; i < 20 * 200; i++) {
      const fresh = rota.move(1 / 20);
      if (fresh) expect(before).toBe(1);
      expect(rota.share).toBeGreaterThanOrEqual(fresh ? 0 : before);
      if (!fresh) expect(rota.share - before).toBeLessThan(0.03);
      before = rota.share;
    }
  });

  test('can be hurried, but not in the middle of a change', () => {
    const rota = new Rota(4, SPAN, 5);
    rota.move(0.05);
    expect(rota.hurry(1)).toBe(true);
    expect(rota.share).toBe(0);
    expect(rota.hurry(1)).toBe(false);
    for (let i = 0; i < 21; i++) rota.move(0.05);
    expect(rota.share).toBe(1);
  });

  test('two with other seeds go their own ways', () => {
    const [a, b] = [1, 2].map((seed) => run(new Rota(8, SPAN, seed), 600).map((x) => x.which).join());
    expect(a).not.toBe(b);
  });

  test('a list of one stays as it is', () => {
    const rota = new Rota(1, SPAN, 1);
    expect(run(rota, 300)).toEqual([]);
    expect(rota.share).toBe(1);
  });
});
