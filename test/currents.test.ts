import { describe, expect, test } from 'vitest';
import { CURRENTS } from '../src/scenes/currents';

describe('the currents', () => {
  test('each has a name of its own', () => {
    expect(new Set(CURRENTS.map((c) => c.name)).size).toBe(CURRENTS.length);
  });

  test('every third or so draws in from the edge, so that marbling is never long in coming', () => {
    const share = CURRENTS.filter((c) => c.inward).length / CURRENTS.length;
    expect(share).toBeGreaterThan(0.28);
    expect(share).toBeLessThan(0.6);
  });

  test('none keeps light so long that the picture fills up, or lets it go before it has been anywhere', () => {
    for (const { name, lasts } of CURRENTS) {
      expect(lasts, name).toBeGreaterThan(1.5);
      expect(lasts, name).toBeLessThan(4.5);
    }
  });

  test('the sand stays finer than the flow, or it would tear the picture up', () => {
    for (const { name, sand } of CURRENTS) expect(sand, name).toBeLessThan(0.02);
  });
});
