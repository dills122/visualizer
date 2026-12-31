import { expect, test } from 'vitest';
import { BeatEcho } from '../src/scenes/echo';

function play(bpm = 120, dt = 1 / 60) {
  const echo = new BeatEcho();
  const m = { time: 0, dt, bpm, locked: true, level: 0.6 };
  const step = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / dt); i++) {
      m.time += dt;
      echo.update(m);
    }
  };
  step(0.5);
  return { echo, m, step };
}

test.each([[90, 1 / 3], [120, 0.25], [150, 0.2]])('the two replies at %i BPM follow musical time at different frame rates', (bpm, half) => {
  for (const fps of [30, 60, 120]) {
    const { echo } = play(bpm, 1 / fps);
    expect(echo.amount.value).toBe(1);
    expect(echo.half.value).toBeCloseTo(half);
    expect(echo.half.value * 2).toBeCloseTo(60 / bpm);
  }
});

test('corrections are gradual and settle on the new tempo', () => {
  const { echo, m, step } = play(120);
  m.bpm = 150;
  step(m.dt);
  expect(echo.half.value).toBeGreaterThan(0.2);
  expect(echo.half.value).toBeLessThan(0.25);
  step(1);
  expect(echo.half.value).toBeCloseTo(0.2, 3);
});

test.each([{ locked: false }, { level: 0 }, { bpm: 0 }, { bpm: NaN }])('replies fold into the live strand when input is lost (%o)', (lost) => {
  const { echo, m, step } = play();
  Object.assign(m, lost);
  step(0.1);
  expect(echo.amount.value).toBeGreaterThan(0);
  expect(echo.amount.value).toBeLessThan(1);
  step(0.2);
  expect(echo.half.value).toBe(0);
  expect(echo.amount.value).toBe(0);
});

test('a restart, rewind or long gap cannot carry the old timing forward', () => {
  const { m, step, echo } = play();
  for (const time of [0, 3600]) {
    m.time = time;
    m.locked = false;
    step(m.dt);
    expect(echo.amount.value).toBe(0);
    m.bpm = 90;
    m.locked = true;
    step(0.5);
    expect(echo.half.value).toBeCloseTo(1 / 3);
  }
  echo.reset();
  expect(echo.half.value).toBe(0);
  expect(echo.amount.value).toBe(0);
});
