import { describe, expect, test } from 'vitest';
import { LiveAnalyzer } from '../src/audio/live';
import type { FeatureFrame } from '../src/audio/types';
import { RATE, fourOnFloor } from './signals';

const BLOCK = 128;

/** Feeds a live analyzer the way the browser does, in small blocks with a running clock. */
function studio() {
  const live = new LiveAnalyzer(RATE);
  const frames: FeatureFrame[] = [];
  let clock = 3;
  const feed = (samples: Float32Array) => {
    for (let i = 0; i + BLOCK <= samples.length; i += BLOCK) {
      frames.push(...live.process(samples.slice(i, i + BLOCK), clock));
      clock += BLOCK / RATE;
    }
  };
  return { live, frames, feed, quiet: (s: number) => feed(new Float32Array(s * RATE)), skip: (s: number) => { clock += s; }, now: () => clock };
}

describe('live analysis', () => {
  test('frames carry the time on the audio clock', () => {
    const s = studio();
    s.feed(fourOnFloor(124, 2));
    expect(s.frames.at(-1)!.time).toBeCloseTo(s.now(), 1);
  });

  test('catches up with the clock when the browser skips calls', () => {
    const s = studio();
    s.quiet(1);
    s.skip(0.2);
    s.feed(fourOnFloor(124, 1));
    expect(s.frames.at(-1)!.time).toBeCloseTo(s.now(), 1);
  });

  test.each([0.4, 5.5, 60])('carries on where it was after a pause of %f s', (pause) => {
    const track = fourOnFloor(125, 30);
    const cut = 12.1;
    const at = Math.floor((cut * RATE) / BLOCK) * BLOCK;
    const s = studio();
    s.feed(track.subarray(0, at));
    s.quiet(0.04); // the last silence before the page hears about the pause
    s.live.hold();
    const before = s.frames.length;
    s.quiet(pause);
    expect(s.frames.length).toBe(before);
    s.live.release();
    s.quiet(0.05); // and a moment before sound returns
    const resumed = s.now();
    s.feed(track.subarray(at));

    const after = s.frames.slice(before);
    expect(after.filter((f) => f.drop)).toEqual([]);
    const period = 60 / 125;
    for (const f of after.filter((g) => g.time > resumed + 0.1)) {
      expect(f.beat.confidence).toBeGreaterThan(0.4);
      const beats = (f.beat.anchor - resumed + at / RATE) / period;
      expect(Math.abs(beats - Math.round(beats)) * period).toBeLessThan(0.04);
    }
  });

  test('a seek while paused starts afresh', () => {
    const s = studio();
    s.feed(fourOnFloor(125, 12));
    s.live.hold();
    s.quiet(1);
    s.live.reset();
    s.live.release();
    s.feed(fourOnFloor(140, 8));
    expect(Math.abs(60 / s.frames.at(-1)!.beat.period / 140 - 1)).toBeLessThan(0.02);
  });
});
