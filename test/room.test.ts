import { describe, expect, test } from 'vitest';
import { Analyzer } from '../src/audio/analyzer';
import { LiveAnalyzer } from '../src/audio/live';
import type { FeatureFrame } from '../src/audio/types';
import { RATE, acrossTheRoom, breakbeat, concat, fourOnFloor, mixed, noise, pad, roomNoise, scale, slowHop } from './signals';

const BLOCK = 128;
const still = (seconds: number) => new Float32Array(Math.round(seconds * RATE));
const bpm = (f: FeatureFrame) => 60 / f.beat.period;

/** Listens the way the page does through a microphone. */
function listening() {
  const live = new LiveAnalyzer(RATE);
  const frames: FeatureFrame[] = [];
  const told: [string, number][] = [];
  live.onChange = (what, time) => told.push([what, time]);
  live.listen();
  let clock = 0;
  const feed = (samples: Float32Array) => {
    for (let i = 0; i + BLOCK <= samples.length; i += BLOCK) {
      frames.push(...live.process(samples.slice(i, i + BLOCK), clock));
      clock += BLOCK / RATE;
    }
  };
  return { live, frames, told, feed, what: () => told.map(([what]) => what) };
}

describe('telling music from the noise of a room', () => {
  test.each([-80, -60, -40])('a quiet room is not music, whatever its level (%i dB)', (db) => {
    const s = listening();
    s.feed(roomNoise(40, db));
    expect(s.told).toEqual([]);
    expect(s.frames.length).toBeLessThan(86);
  });

  test('nor is a microphone that is switched off', () => {
    const s = listening();
    s.feed(still(10));
    expect(s.told).toEqual([]);
    expect(s.frames).toEqual([]);
  });

  test.each([20, 10, 5])('music is, %i dB above the noise, and its end is noticed', (above) => {
    const s = listening();
    const song = concat(still(6), acrossTheRoom(concat(breakbeat(120, 15), still(9))));
    s.feed(mixed(song, roomNoise(30, -45 - above)));
    expect(s.what()).toEqual(['song', 'quiet']);
    expect(s.told[0][1]).toBeGreaterThan(5.9);
    expect(s.told[0][1]).toBeLessThan(7);
    expect(s.told[1][1]).toBeGreaterThan(21);
    expect(s.told[1][1]).toBeLessThan(26);
    expect(s.frames.at(-1)!.time).toBeLessThan(26);
  });

  test('the visuals need not wait until it is sure', () => {
    const s = listening();
    s.feed(mixed(concat(still(4), acrossTheRoom(fourOnFloor(124, 2))), roomNoise(6, -65)));
    expect(s.told).toEqual([]);
    expect(s.frames[0].time).toBeLessThan(4.6);
  });

  test('music that was already on when we began to listen is heard as well', () => {
    const s = listening();
    s.feed(mixed(acrossTheRoom(breakbeat(120, 6)), roomNoise(6, -60)));
    expect(s.what()).toEqual(['song']);
  });

  test('a door that slams is not music', () => {
    const s = listening();
    const slam = noise(1, 0.3).map((v, i) => v * Math.exp(-i / RATE / 0.09));
    s.feed(mixed(concat(still(6), slam), roomNoise(14, -60)));
    expect(s.told).toEqual([]);
  });

  test('nor is a fan being switched on', () => {
    const s = listening();
    s.feed(concat(roomNoise(8, -65), roomNoise(20, -45)));
    expect(s.told).toEqual([]);
  });

  test('the next song is found afresh', () => {
    const s = listening();
    const evening = concat(acrossTheRoom(concat(fourOnFloor(125, 12), still(8))), acrossTheRoom(fourOnFloor(140, 10)));
    s.feed(mixed(evening, roomNoise(30, -60)));
    expect(s.what()).toEqual(['song', 'quiet', 'song']);
    expect(Math.abs(bpm(s.frames.at(-1)!) / 140 - 1)).toBeLessThan(0.02);
  });
});

describe('the beat across a room', () => {
  test.each([
    ['80 BPM', 80, 0, fourOnFloor(80, 20)],
    ['124 BPM', 124, 0, fourOnFloor(124, 20)],
    ['174 BPM', 174, 0, fourOnFloor(174, 20)],
    ['a broken beat', 130, 0, breakbeat(130, 20)],
    ['slow hip-hop', 80, 14, slowHop(80, 20)],
  ])('is found through echo and noise: %s', (_, truth, from, song) => {
    const s = listening();
    s.feed(mixed(acrossTheRoom(song), roomNoise(20, -55)));
    const settled = s.frames.filter((f) => f.time > Math.max(8, from));
    expect(settled.length).toBeGreaterThan(400);
    for (const f of settled) {
      expect(Math.abs(bpm(f) / truth - 1), `heard ${bpm(f).toFixed(1)} at ${f.time.toFixed(1)} s`).toBeLessThan(0.02);
      expect(f.beat.confidence).toBeGreaterThan(0.4);
      if (truth !== 124) continue;
      const beats = f.beat.anchor / f.beat.period;
      expect(Math.abs(beats - Math.round(beats)) * f.beat.period).toBeLessThan(0.03);
    }
  });

  test('is found from a very quiet microphone too, and from a loud line in with nothing in between', () => {
    for (const sound of [mixed(acrossTheRoom(fourOnFloor(124, 14), -70), roomNoise(14, -85)), mixed(fourOnFloor(124, 14), roomNoise(14, -80))]) {
      const s = listening();
      s.feed(sound);
      const f = s.frames.at(-1)!;
      expect(Math.abs(bpm(f) / 124 - 1)).toBeLessThan(0.02);
      expect(f.beat.confidence).toBeGreaterThan(0.6);
      expect(Math.max(...s.frames.slice(-86).map((g) => g.level))).toBeGreaterThan(0.7);
    }
  });

  test('a microphone whose silence is not quite zero, as with cheap ones, hears the same', () => {
    const song = mixed(acrossTheRoom(fourOnFloor(124, 10)), roomNoise(10, -65));
    const heard = [0, 0.01].map((offset) => {
      const s = listening();
      s.feed(song.map((v) => v + offset));
      return s.frames.slice(-200).reduce((sum, f) => sum + f.bass, 0) / 200;
    });
    expect(heard[1]).toBeCloseTo(heard[0], 1);
  });

  test('is found under long chords, whose echoes cover the drums', () => {
    const song = mixed(fourOnFloor(100, 16), scale(pad(16), 4));
    const s = listening();
    s.feed(mixed(acrossTheRoom(song, -45, 0.8), roomNoise(16, -55)));
    for (const f of s.frames.filter((g) => g.time > 9)) {
      expect(Math.abs(bpm(f) / 100 - 1)).toBeLessThan(0.02);
      expect(f.beat.confidence).toBeGreaterThan(0.6);
    }
  });

  test('every kick is heard, from the first seconds on', () => {
    const s = listening();
    s.feed(mixed(acrossTheRoom(fourOnFloor(120, 10)), roomNoise(10, -60)));
    const kicks = s.frames.filter((f) => f.kick > 0 && f.time > 1.9);
    expect(kicks.length).toBe(16);
    for (const { time } of kicks) expect(Math.abs(time / 0.5 - Math.round(time / 0.5)) * 0.5).toBeLessThan(0.1);
  });

  test('noise has none, even if it were taken for music', () => {
    const frames = new Analyzer(RATE, 0, true).push(roomNoise(30, -10));
    for (const f of frames) expect(f.beat.confidence).toBeLessThan(0.3);
  });
});

test('a shared tab is followed as before, even after the microphone', () => {
  const s = listening();
  s.live.follow();
  s.feed(concat(fourOnFloor(125, 2), still(1.5), fourOnFloor(125, 2), still(4)));
  expect(s.what()).toEqual(['song', 'song', 'quiet']);
});
