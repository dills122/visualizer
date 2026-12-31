import { expect, test } from 'vitest';
import { Burners } from '../src/scenes/blaze';

test.each([100, 120, 160])('Blaze answers every kick at %i BPM while spacing large puffs', (bpm) => {
  const burners = new Burners();
  const dt = 1 / 60;
  const hits = new Set(Array.from({ length: 16 }, (_, i) => Math.round(i * 3600 / bpm)));
  let puffs = 0;
  let boosts = 0;
  for (let i = 0; i < Math.round(16 * 3600 / bpm); i++) {
    const hit = hits.has(i);
    const { spot, boost } = burners;
    burners.step({ dt, intensity: 1, kick: hit ? 1 : 0 }, 1);
    const puff = spot !== burners.spot;
    const boosted = burners.boost > boost;
    expect(Number(puff) + Number(boosted)).toBe(hit ? 1 : 0);
    if (puff) puffs++;
    if (boosted) boosts++;
  }
  expect(puffs).toBe(bpm === 100 ? 16 : 8);
  expect(boosts).toBe(16 - puffs);
});

test('a kick roll cannot stack fuel, and smaller accents fade under reduced motion', () => {
  const roll = (calm: number) => {
    const burners = new Burners();
    const strike = (kick: number) => burners.step({ dt: 1 / 60, intensity: 1, kick }, calm);
    for (let i = 0; i < 10; i++) {
      strike(1);
      strike(0);
    }
    const { boost } = burners;
    expect(boost).toBeGreaterThan(0);
    expect(boost).toBeLessThanOrEqual(1);
    for (let i = 0; i < 30; i++) strike(0);
    expect(burners.boost).toBeLessThan(0.01);
    return boost;
  };
  expect(roll(0.45)).toBeCloseTo(roll(1) * 0.45);
});
