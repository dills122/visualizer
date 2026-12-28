import { describe, expect, test } from 'vitest';
import { Click, Snares } from '../src/scenes/drums';

const hit = (snare: number, dt = 0.05) => ({ snare, dt });

describe('the snare', () => {
  test('is told once for each hit, first to one side and then to the other', () => {
    const snares = new Snares();
    const heard = [0, 1, 0.7, 0.4, 0.2, 0.1, 0, 0, 0, 1, 0.6].map((v) => snares.strikes(hit(v)));
    expect(heard).toEqual([0, 1, 0, 0, 0, 0, 0, 0, 0, -1, 0]);
  });

  test('a roll never sets off more than three jolts a second', () => {
    const snares = new Snares();
    let jolts = 0;
    for (let i = 0; i < 600; i++) if (snares.strikes(hit(i % 5 === 0 ? 1 : 0.3, 1 / 60))) jolts++;
    expect(jolts).toBeGreaterThan(20);
    expect(jolts).toBeLessThanOrEqual(30);
  });

  test('a jolt is strongest at the hit and is over before the next beat', () => {
    const snares = new Snares();
    snares.strikes(hit(0));
    snares.strikes(hit(1));
    expect(snares.jolt).toBeCloseTo(1);
    for (let i = 0; i < 8; i++) snares.strikes(hit(0));
    expect(Math.abs(snares.jolt)).toBeLessThan(0.05);
  });
});

describe('a click', () => {
  test('goes the whole way, most of it at once, and never beyond', () => {
    const click = new Click();
    click.owe(2);
    const steps = Array.from({ length: 60 }, () => click.take(1 / 60));
    expect(steps.reduce((a, b) => a + b)).toBeCloseTo(2, 3);
    expect(steps.slice(0, 6).reduce((a, b) => a + b)).toBeGreaterThan(1.4);
    for (const s of steps) expect(s).toBeGreaterThanOrEqual(0);
  });
});
