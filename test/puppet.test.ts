import { describe, expect, test } from 'vitest';
import { ARM, LEG, MOVES, Puppet, type Cue } from '../src/scenes/puppet';

const quiet: Cue = { dt: 1 / 60, bpm: 0, beatPhase: 0, locked: false, kicked: false, clapped: false, dropped: false, bass: 0, high: 0, sings: 0, struck: 0, height: 0, level: 0.3, intensity: 0.2, move: 0, calm: 1 };
const play = (p: Puppet, seconds: number, cue: Partial<Cue> = {}, each: (t: number) => void = () => {}): void => {
  const { dt } = { ...quiet, ...cue };
  for (let t = 0; t < seconds; t += dt) {
    const beats = cue.bpm ? (t * cue.bpm) / 60 : 0;
    p.update({ ...quiet, ...cue, beatPhase: beats % 1, kicked: !!cue.bpm && beats % 1 < (dt * cue.bpm) / 60 });
    each(t);
  }
};
const dance: Partial<Cue> = { bpm: 124, locked: true, level: 0.8, intensity: 0.9, bass: 0.7 };
const far = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

describe('the puppet', () => {
  test('opens its mouth to sing, and shuts it after', () => {
    const p = new Puppet(1);
    play(p, 2);
    expect(p.mouth.open).toBeLessThan(0.05);
    play(p, 0.12, { sings: 1, struck: 1 });
    expect(p.mouth.open).toBeGreaterThan(0.5);
    play(p, 0.6);
    expect(p.mouth.open).toBeLessThan(0.05);
  });

  test('sings low notes with a round mouth and high ones with a wide one, and stretches up for them', () => {
    const [low, high] = [new Puppet(1), new Puppet(1)];
    play(low, 1.5, { sings: 1, struck: 0.5, height: -1 });
    play(high, 1.5, { sings: 1, struck: 0.5, height: 1 });
    expect(high.mouth.wide).toBeGreaterThan(low.mouth.wide + 0.2);
    expect(high.head[1]).toBeGreaterThan(low.head[1] + 0.04);
  });

  test('falls asleep when the music stops, and wakes when it starts', () => {
    const p = new Puppet(1);
    play(p, 3);
    const awake = p.head[1];
    play(p, 14, { level: 0 });
    expect(p.asleep).toBeGreaterThan(0.95);
    expect(p.eyes.open).toBeLessThan(0.05);
    expect(p.head[1]).toBeLessThan(awake - 0.07);
    play(p, 2, { level: 0.6 });
    expect(p.asleep).toBeLessThan(0.05);
    expect(p.head[1]).toBeGreaterThan(awake - 0.05);
  });

  test('brings its hands together for a clap', () => {
    const p = new Puppet(1);
    play(p, 3, dance);
    const apart = far(p.hands[0], p.hands[1]);
    p.update({ ...quiet, ...dance, clapped: true });
    let nearest = apart;
    play(p, 0.25, dance, () => { nearest = Math.min(nearest, far(p.hands[0], p.hands[1])); });
    expect(nearest).toBeLessThan(0.06);
  });

  test('jumps at a drop, and lands again', () => {
    const p = new Puppet(1);
    play(p, 3, dance);
    p.update({ ...quiet, ...dance, dropped: true });
    let highest = 0;
    play(p, 1, dance, () => { highest = Math.max(highest, Math.min(p.feet[0][1], p.feet[1][1])); });
    expect(highest).toBeGreaterThan(0.06);
    play(p, 0.6, dance);
    expect(Math.min(p.feet[0][1], p.feet[1][1])).toBeLessThan(0.02);
  });

  test('dances harder to bigger music, and hardly at all to quiet music', () => {
    const swing = (cue: Partial<Cue>) => {
      const p = new Puppet(1);
      play(p, 2, cue);
      let [low, high] = [9, -9];
      play(p, 3, cue, () => { low = Math.min(low, p.hip[0]); high = Math.max(high, p.hip[0]); });
      return high - low;
    };
    expect(swing(dance)).toBeGreaterThan(0.04);
    expect(swing({ ...dance, level: 0.3, intensity: 0.1, bass: 0.1 })).toBeLessThan(swing(dance) / 2);
  });

  test.each(MOVES.map((m, move) => ({ name: m.name, move })))('never comes apart or goes through the floor: $name', ({ move }) => {
    for (const dt of [1 / 60, 1 / 20]) {
      const p = new Puppet(move);
      let n = 0;
      play(p, 12, { ...dance, move, dt }, () => {
        n++;
        if (n % 40 === 0) p.update({ ...quiet, ...dance, move, dt, clapped: true, sings: 1, struck: 1, height: Math.sin(n) });
        if (n % 170 === 0) p.update({ ...quiet, ...dance, move, dt, dropped: true });
        for (let i = 0; i < 2; i++) {
          expect(far(p.shoulders[i], p.elbows[i])).toBeLessThan(ARM * 1.25);
          expect(far(p.elbows[i], p.hands[i])).toBeLessThan(ARM * 1.25);
          expect(far(p.hips[i], p.knees[i])).toBeLessThan(LEG * 1.25);
          expect(far(p.knees[i], p.feet[i])).toBeLessThan(LEG * 1.25);
          expect(p.feet[i][1]).toBeGreaterThan(-0.004);
        }
        const all = [...p.hip, ...p.chest, ...p.head, ...p.scarf.flat(), ...p.scarf.map((s) => s[1]), p.tilt, p.turn, p.tuft, p.hem, p.mouth.open, p.eyes.open];
        expect(all.every((v) => Number.isFinite(v) && Math.abs(v) < 2)).toBe(true);
      });
    }
  });
});
