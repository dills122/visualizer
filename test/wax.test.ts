import { describe, expect, it } from 'vitest';
import { DataUtils } from 'three/webgpu';
import { Block, FloorHeat, SKIN, TANK, Wax, type Warmth } from '../src/scenes/wax';

const still: Warmth = { heat: () => 0.25, kick: 0, boil: 0, pace: 1 };
const hot: Warmth = { heat: () => 1, kick: 0, boil: 0, pace: 1 };

function run(wax: Wax, seconds: number, warmth: Warmth): void {
  for (let i = 0; i < seconds * 60; i++) wax.step(1 / 60, warmth);
}
const height = (wax: Wax) => wax.at.reduce((sum, v, i) => sum + (i % 3 === 1 ? v : 0), 0) / wax.count;
const meanHeat = (wax: Wax) => wax.warm.reduce((a, b) => a + b, 0) / wax.count;

describe('music across the floor', () => {
  it('hears all four pitches in each band, from the centre to both ends', () => {
    for (let bin = 0; bin < 64; bin++) {
      const heat = new FloorHeat();
      const spectrum = new Float32Array(64);
      spectrum[bin] = 1;
      heat.step(spectrum, 0.5);
      const x = Math.floor(bin / 4) / 16;
      expect(heat.at(x)).toBeCloseTo((1 - Math.exp(-1)) / 4);
      expect(heat.at(-x)).toBe(heat.at(x));
      expect(heat.at(1)).toBe(bin >= 60 ? heat.at(x) : 0);
      expect(heat.at(-1)).toBe(heat.at(1));
      expect(heat.at(1.03)).toBe(heat.at(1));
    }
  });
});

describe('Wax', () => {
  it('stays inside the lamp and stays finite, even when boiled and kicked for a minute', () => {
    const wax = new Wax(200);
    for (let i = 0; i < 60 * 60; i++) wax.step(i % 7 ? 1 / 60 : 1 / 20, { heat: () => 1, kick: i % 20 ? 0 : 1, boil: i % 600 < 200 ? 1 : 0, pace: 1.6 });
    for (let i = 0; i < wax.count; i++) {
      const [x, y, z] = wax.at.subarray(i * 3, i * 3 + 3);
      expect(Number.isFinite(x + y + z + wax.warm[i])).toBe(true);
      expect(Math.abs(y)).toBeLessThanOrEqual(TANK.high);
      expect((x / TANK.wide) ** 2 + (z / TANK.deep) ** 2).toBeLessThan(1.01);
    }
  });

  it('is warmed by the floor of the lamp and cooled at the top', () => {
    const wax = new Wax(200);
    run(wax, 10, hot);
    let [low, lows, high, highs] = [0, 0, 0, 0];
    for (let i = 0; i < wax.count; i++) {
      if (wax.at[i * 3 + 1] < -0.6) { low += wax.warm[i]; lows++; }
      if (wax.at[i * 3 + 1] > 0.6) { high += wax.warm[i]; highs++; }
    }
    expect(lows).toBeGreaterThan(0);
    expect(highs).toBeGreaterThan(0);
    expect(meanHeat(wax)).toBeGreaterThan(0.3);
    expect(meanHeat(wax)).toBeLessThan(1.2);
  });

  it('keeps going round for as long as the lamp is on', () => {
    const wax = new Wax(300);
    run(wax, 60, still);
    let [up, down] = [0, 0];
    for (let n = 0; n < 40; n++) {
      run(wax, 0.5, still);
      for (let i = 0; i < wax.count; i++) {
        if (Math.abs(wax.at[i * 3 + 1]) > 0.6) continue;
        if (wax.speed[i * 3 + 1] > 0.05) up++;
        if (wax.speed[i * 3 + 1] < -0.05) down++;
      }
    }
    expect(up).toBeGreaterThan(100);
    expect(down).toBeGreaterThan(100);
  });

  it('sinks when there is no heat at all', () => {
    const wax = new Wax(200);
    run(wax, 40, { ...still, heat: () => -0.6 });
    expect(height(wax)).toBeLessThan(-0.2);
  });

  it('holds together: nearly every piece has neighbours', () => {
    const wax = new Wax(300);
    run(wax, 30, still);
    let alone = 0;
    for (let i = 0; i < wax.count; i++) {
      let near = 0;
      for (let j = 0; j < wax.count; j++) {
        const d = Math.hypot(...[0, 1, 2].map((k) => wax.at[i * 3 + k] - wax.at[j * 3 + k]));
        if (i !== j && d < wax.reach) near++;
      }
      if (near < 3) alone++;
    }
    expect(alone / wax.count).toBeLessThan(0.05);
  });

  it('begins the same way every time it is settled', () => {
    const wax = new Wax(100);
    const start = wax.at.slice();
    run(wax, 2, hot);
    wax.settle();
    expect(wax.at).toEqual(start);
  });
});

describe('Block', () => {
  const at = (block: Block, x: number, y: number, z: number, what: number) => {
    const cell = (v: number, half: number, many: number) => Math.min(many - 1, Math.floor(((v / half + 1) / 2) * many));
    const [a, b, c] = [cell(x, Block.half.x, block.across), cell(y, Block.half.y, block.up), cell(z, Block.half.z, block.deep)];
    return DataUtils.fromHalfFloat(block.data[((c * block.up + b) * block.across + a) * 4 + what]);
  };

  it('has wax where the pieces are, and lets less light past above them than beside them', () => {
    const wax = new Wax(80);
    for (let i = 0; i < 80; i++) wax.at.set([Math.sin(i * 2.4) * 0.03 * Math.sqrt(i), Math.cos(i * 1.7) * 0.2, Math.cos(i * 2.4) * 0.03 * Math.sqrt(i)], i * 3);
    const block = new Block(0.05);
    block.fill(wax, () => 0);
    expect(at(block, 0, 0, 0, 0)).toBeGreaterThan(SKIN);
    expect(at(block, 1.2, 0, 0, 0)).toBe(0);
    expect(at(block, 0, 0.6, 0, 2)).toBeLessThan(at(block, 1.2, 0.6, 0, 2) * 0.7);
  });

  it.each([0.046, 0.058])('packs dense, cold and hot wax and clears the singer at cell size %s', (cell) => {
    const wax = new Wax(280);
    wax.at.fill(0);
    wax.warm.fill(-0.3);
    const block = new Block(cell);
    block.fill(wax, () => 0, [{ x: 1, y: 0, z: 0, r: 0.2 }]);
    expect(at(block, 0, 0, 0, 0)).toBe(1);
    expect(at(block, 0, 0, 0, 1)).toBe(0);
    expect(at(block, 1, 0, 0, 3)).toBe(1);

    wax.warm.fill(1.4);
    block.fill(wax, () => 0);
    expect(at(block, 0, 0, 0, 1)).toBe(1);
    expect(at(block, 1, 0, 0, 2)).toBe(1);
    expect(at(block, 1, 0, 0, 3)).toBe(0);
  });

  it('starts its light at the top of the pool', () => {
    const wax = new Wax(1);
    wax.at.set([1.5, 0.8, 0]);
    const block = new Block(0.05);
    block.fill(wax, () => 0.3);
    expect(at(block, 0, -0.95, 0, 0)).toBeGreaterThan(SKIN);
    expect(at(block, 0, 0, 0, 0)).toBeLessThan(SKIN / 2);
    expect(at(block, 0, -0.4, 0, 2)).toBeGreaterThan(0.95);
  });
});
