import { describe, expect, test } from 'vitest';
import { ARRANGEMENTS, Dial, LAYERS, SPIKES } from '../src/scenes/layers';

describe('a dial', () => {
  test('sways slowly around its place, and never leaves its range', () => {
    const dial = new Dial({ rest: 0.5, sway: 0.2, every: 20, jump: 0.3 });
    const seen = Array.from({ length: 4000 }, (_, i) => dial.move(i % 50 < 5 ? 1 : 0, 0.05));
    expect(Math.min(...seen)).toBeGreaterThanOrEqual(0.3 - 1e-9);
    expect(Math.max(...seen)).toBeLessThanOrEqual(1 + 1e-9);
    expect(Math.max(...seen)).toBeGreaterThan(0.8);
  });

  test('jumps with what it listens to and falls back slowly', () => {
    const dial = new Dial({ rest: 0, sway: 0, every: 10, jump: 1 });
    dial.move(0, 0.02);
    for (let i = 0; i < 8; i++) dial.move(1, 0.02);
    const top = dial.move(0, 0.02);
    expect(top).toBeGreaterThan(0.7);
    expect(dial.move(0, 0.1)).toBeGreaterThan(top * 0.6);
    let last = 1;
    for (let i = 0; i < 100; i++) last = dial.move(0, 0.05);
    expect(last).toBeLessThan(0.01);
  });
});

describe('the arrangements', () => {
  test.each(ARRANGEMENTS.map((a) => [a.name, a] as const))('%s has something behind and something in front', (_, { back, front }) => {
    expect(Object.values(back).some((v) => v > 0)).toBe(true);
    expect(Object.values(front).some((v) => v > 0)).toBe(true);
  });

  test('use every layer, each more than once', () => {
    for (const layer of LAYERS) {
      const uses = ARRANGEMENTS.filter(({ back, front }) => ({ ...back, ...front } as Record<string, number>)[layer] > 0);
      expect(uses.length, layer).toBeGreaterThan(1);
    }
  });

  test('no two that follow each other have the same thing in front', () => {
    const front = ARRANGEMENTS.map((a) => Object.entries(a.front).sort((x, y) => y[1] - x[1])[0][0]);
    front.forEach((name, i) => expect(name).not.toBe(front[(i + 1) % front.length]));
  });
});

test('the spikes of the star point every way alike', () => {
  const sum = SPIKES.reduce<number[]>((a, d) => a.map((v, i) => v + d[i]), [0, 0, 0]);
  for (const v of sum) expect(v).toBeCloseTo(0);
  for (const d of SPIKES) expect(Math.hypot(...d)).toBeCloseTo(1);
});
