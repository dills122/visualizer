import { describe, expect, test } from 'vitest';
import { LiveAnalyzer } from '../src/audio/live';
import type { FeatureFrame } from '../src/audio/types';
import { RATE, fourOnFloor, scale } from './signals';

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

/** Another tab's sound: nobody says when a song there stops or changes. */
describe('following sound from elsewhere', () => {
  function following() {
    const s = studio();
    const told: [string, number][] = [];
    s.live.onChange = (what, time) => told.push([what, time]);
    s.live.follow();
    return { ...s, told };
  }

  test('says nothing until there is sound, then that a song began and when', () => {
    const s = following();
    s.quiet(2);
    expect(s.frames).toEqual([]);
    expect(s.told).toEqual([]);
    const began = s.now();
    s.feed(fourOnFloor(124, 1));
    expect(s.told).toEqual([['song', expect.closeTo(began, 1)]]);
    expect(s.frames.length).toBeGreaterThan(70);
  });

  test('takes a silence for the end of a song, and has the tempo of the next within four seconds', () => {
    const s = following();
    s.feed(fourOnFloor(125, 12));
    s.quiet(1.5);
    const began = s.now();
    s.feed(fourOnFloor(140, 8));
    expect(s.told.map(([what]) => what)).toEqual(['song', 'song']);
    expect(s.told[1][1]).toBeCloseTo(began, 1);
    const settled = s.frames.filter((f) => f.time > began + 4);
    for (const f of settled) expect(Math.abs(60 / f.beat.period / 140 - 1)).toBeLessThan(0.02);
    expect(s.frames.filter((f) => f.time > began && f.drop)).toEqual([]);
  });

  test('a short stop within a song is not the end of it', () => {
    const s = following();
    s.feed(fourOnFloor(125, 4));
    s.quiet(0.4);
    s.feed(fourOnFloor(125, 2));
    expect(s.told.map(([what]) => what)).toEqual(['song']);
  });

  test('says once when the music has stopped, and stops counting', () => {
    const s = following();
    s.feed(fourOnFloor(125, 2));
    const stopped = s.now();
    s.quiet(10);
    expect(s.told.map(([what]) => what)).toEqual(['song', 'quiet']);
    expect(s.told[1][1] - stopped).toBeGreaterThan(2);
    expect(s.frames.at(-1)!.time - stopped).toBeLessThan(1);
  });

  test('the faint hiss that players leave between songs counts as silence', () => {
    const s = following();
    s.feed(fourOnFloor(125, 2));
    s.feed(Float32Array.from({ length: 5 * RATE }, (_, i) => 0.0003 * Math.sin(i * 1.7)));
    expect(s.told.map(([what]) => what)).toEqual(['song', 'quiet']);
  });

  test('goes back to files: silence there means nothing', () => {
    const s = following();
    s.feed(fourOnFloor(125, 2));
    s.live.unfollow();
    const before = s.frames.length;
    s.quiet(1);
    expect(s.frames.length).toBe(before); // no file is playing yet
    s.live.release();
    s.feed(fourOnFloor(125, 2));
    s.quiet(5);
    expect(s.told.map(([what]) => what)).toEqual(['song']);
    expect(s.frames.at(-1)!.time).toBeCloseTo(s.now(), 1);
  });

  test('hears where a sound stands between the speakers, though not through a microphone', () => {
    const song = fourOnFloor(124, 6);
    const [left, right] = [scale(song, 0.1), scale(song, 0.6)];
    const mono = left.map((v, i) => (v + right[i]) / 2);
    const place = (start: (live: LiveAnalyzer) => void) => {
      const live = new LiveAnalyzer(RATE);
      start(live);
      const frames: FeatureFrame[] = [];
      for (let i = 0; i + BLOCK <= mono.length; i += BLOCK) {
        const part = (sound: Float32Array) => sound.subarray(i, i + BLOCK);
        frames.push(...live.process(part(mono), i / RATE, part(left), part(right)));
      }
      const { tones } = frames.at(-1)!;
      expect(tones[1]).toBeGreaterThan(0.2);
      return tones[2];
    };
    expect(place(() => {})).toBeGreaterThan(0.6);
    expect(place((live) => live.follow())).toBeGreaterThan(0.6);
    expect(place((live) => live.listen())).toBeCloseTo(0, 5);
  });
});
