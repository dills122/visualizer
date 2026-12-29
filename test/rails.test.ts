import { describe, expect, test } from 'vitest';
import { secondsToGate } from '../src/scenes/rails';

describe('Rails downbeat', () => {
  const beat = { locked: true, bpm: 120, phraseBeat: 0, beatPhase: 0 };

  test('approaches and clears the same gate across a bar or phrase boundary', () => {
    for (const end of [3, 15, 31]) {
      const start = (end + 1) % 32;
      expect(secondsToGate({ ...beat, phraseBeat: end, beatPhase: 0.8 })).toBeCloseTo(0.1);
      expect(secondsToGate({ ...beat, phraseBeat: start })).toBe(0);
      expect(secondsToGate({ ...beat, phraseBeat: start, beatPhase: 0.2 })).toBeCloseTo(-0.1);
    }
  });

  test('converts phase to elapsed seconds at different tempos', () => {
    for (const bpm of [90, 120, 174, 240]) {
      expect(secondsToGate({ ...beat, bpm, phraseBeat: 3, beatPhase: 0.5 })).toBeCloseTo(30 / bpm);
      expect(secondsToGate({ ...beat, bpm, phraseBeat: 1 })).toBeCloseTo(-60 / bpm);
    }
  });

  test('leaves the gate to the kick detector without a working clock', () => {
    expect(secondsToGate({ ...beat, locked: false })).toBeNull();
    expect(secondsToGate({ ...beat, bpm: 0 })).toBeNull();
  });
});
