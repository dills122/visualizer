import { describe, expect, it } from 'vitest';
import { Bubbles, MOST, filmColour } from '../src/scenes/film';

const quiet = { drop: 0, kick: 0, level: 0.3, near: false };

describe('the colour of a film', () => {
  it('is black where the film is too thin to reflect', () => {
    expect(Math.max(...filmColour(0))).toBeLessThan(0.01);
    expect(Math.max(...filmColour(25))).toBeLessThan(0.1);
  });

  it('is nearly white, then yellow, magenta, blue and green as it thickens, as Newton saw', () => {
    const [r, g, b] = filmColour(240);
    expect(Math.min(r, g, b) / Math.max(r, g, b)).toBeGreaterThan(0.6);
    const yellow = filmColour(430);
    expect(yellow[2]).toBeLessThan(yellow[0] * 0.35);
    const magenta = filmColour(540);
    expect(magenta[1]).toBeLessThan(Math.min(magenta[0], magenta[2]) * 0.7);
    const blue = filmColour(640);
    expect(blue[2]).toBeGreaterThan(blue[0] * 2);
    const green = filmColour(770);
    expect(green[1]).toBeGreaterThan(Math.max(green[0], green[2]));
  });

  it('washes out when the film is thick', () => {
    const spread = (path: number) => { const c = filmColour(path); return (Math.max(...c) - Math.min(...c)) / Math.max(...c); };
    expect(spread(4500)).toBeLessThan(spread(900) * 0.6);
  });
});

describe('Bubbles', () => {
  const run = (b: Bubbles, seconds: number, m: Partial<typeof quiet> = {}) => {
    for (let i = 0; i < seconds * 60; i++) b.step(1 / 60, 1.78, { ...quiet, ...m });
  };

  it('has a large one from the start', () => {
    const b = new Bubbles();
    expect(b.all[0].size).toBeGreaterThan(0.3);
  });

  it('bursts the large one at a drop, throws out small ones, and blows another', () => {
    const b = new Bubbles();
    run(b, 5);
    const before = b.all.filter((x) => x.size > 0.001).length;
    b.step(1 / 60, 1.78, { ...quiet, drop: 1 });
    expect(b.all[0].burst).toBeGreaterThan(0);
    run(b, 1, { drop: 0.6 });
    expect(b.all.filter((x) => x.size > 0.001).length).toBeGreaterThan(before + 5);
    run(b, 6, { drop: 0.1 });
    expect(b.all[0].burst).toBe(0);
    expect(b.all[0].size).toBeGreaterThan(0.3);
  });

  it('never has more than the picture has room for, nor any number that is not one', () => {
    const b = new Bubbles();
    for (let i = 0; i < 60 * 120; i++) b.step(i % 9 ? 1 / 60 : 1 / 20, 1.78, { drop: i % 500 < 100 ? 1 - (i % 500) / 100 : 0, kick: i % 30 ? 0 : 1, level: 1, near: i % 2000 > 1000 });
    expect(b.all).toHaveLength(MOST);
    for (const x of b.all) expect(Number.isFinite(x.x + x.y + x.size + x.burst + x.wobble + x.turn)).toBe(true);
  });

  it('comes to rest after a kick', () => {
    const b = new Bubbles();
    run(b, 1);
    b.step(1 / 60, 1.78, { ...quiet, kick: 1 });
    run(b, 0.2);
    let most = 0;
    for (let i = 0; i < 20; i++) { run(b, 0.02); most = Math.max(most, Math.abs(b.all[0].wobble)); }
    expect(most).toBeGreaterThan(0.005);
    run(b, 8);
    expect(Math.abs(b.all[0].wobble)).toBeLessThan(0.003);
  });
});
