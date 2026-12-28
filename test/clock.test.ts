import { describe, expect, test } from 'vitest';
import { Clock } from '../src/render/clock';
import { SWIRL2_RATES, SWIRL2_ROUND, SWIRL3_RATES, SWIRL3_ROUND } from '../src/render/noise';

const TAU = Math.PI * 2;

describe('a clock for shaders', () => {
  test('moves as smoothly after twelve hours as at the start', () => {
    const clock = new Clock();
    const hand = clock.angle(1.7);
    for (const hours of [0, 1, 4, 12, 100]) {
      const steps = Array.from({ length: 200 }, (_, i) => {
        clock.now = hours * 3600 + i / 60;
        return Math.fround(hand.value); // as the graphics card sees it
      });
      const moved = steps.slice(1).map((v, i) => (v - steps[i] + TAU) % TAU);
      for (const by of moved) expect(by, `after ${hours} hours`).toBeCloseTo(1.7 / 60, 5);
    }
  });

  test('begins a new round where the last one ends', () => {
    const clock = new Clock();
    const [angle, turns] = [clock.angle(0.31), clock.turns(0.03)];
    for (let t = 0; t < 200; t += 0.1) {
      clock.now = t;
      expect(Math.sin(angle.value)).toBeCloseTo(Math.sin(t * 0.31), 9);
      expect(turns.value % 1).toBeCloseTo((t * 0.03) % 1, 9);
      expect(angle.value).toBeLessThan(TAU);
      expect(turns.value).toBeLessThan(1);
    }
  });

  test('gives the time at once to a shader that is built late, and the same hand to all who ask', () => {
    const clock = new Clock();
    clock.now = 5000;
    expect(clock.turns(0.05).value).toBeCloseTo(0, 9);
    expect(clock.turns(0.03).value).toBeCloseTo(0, 9);
    expect(clock.angle(1).value).toBeCloseTo(5000 % TAU, 9);
    expect(clock.angle(1)).toBe(clock.angle(1));
    expect(clock.angle(1)).not.toBe(clock.turns(1));
  });
});

test.each([[SWIRL2_RATES, SWIRL2_ROUND], [SWIRL3_RATES, SWIRL3_ROUND]])('a swirl is back where it began after its round', (rates, round) => {
  for (const rate of rates) expect(Math.cos(round * rate)).toBeCloseTo(1, 9);
});
