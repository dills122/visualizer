import { PerspectiveCamera, Vector3 } from 'three/webgpu';
import { expect, test } from 'vitest';
import { Analyzer } from '../src/audio/analyzer';
import { SPECTRUM_BINS } from '../src/audio/types';
import { MusicTracker } from '../src/music/tracker';
import { flyArchive } from '../src/scenes/archive-camera';
import { Skyline } from '../src/scenes/skyline';
import { RATE, fourOnFloor, sine } from './signals';

const quiet = { dt: 1 / 60, mid: 0, high: 0, hat: 0, spectrum: new Float32Array(SPECTRUM_BINS), lead: 0, bpm: 120, locked: false, beatCount: 0, phrase: 0, phraseBeat: 0, snare: 0, kick: 0, note: 0, pitch: 0.47, bass: 0, level: 0, intensity: 0, drop: 0 };
const kick = { ...quiet, level: 0.8, bass: 0.9, intensity: 0.8, kick: 1 };

function added(city: Skyline): number {
  return city.towers.reduce((sum, t) => sum + t.height - t.rest, 0);
}

test('a kick builds part of the skyline over time, then the addition is forgotten in silence', () => {
  const city = new Skyline();
  city.update(kick, 1);
  const first = added(city);
  for (let i = 0; i < 50; i++) city.update(quiet, 1);
  expect(added(city)).toBeGreaterThan(first + 10);
  expect(city.towers.some((t) => t.height === t.rest)).toBe(true);
  for (let i = 0; i < 1500; i++) city.update(quiet, 1);
  expect(added(city)).toBeCloseTo(0);
});

test('a note picks out different spires by pitch, even without a beat', () => {
  for (const pitch of [0.2, 0.75]) {
    const city = new Skyline();
    city.update({ ...quiet, level: 0.5, note: 1, pitch }, 1);
    const singing = city.towers.filter((t) => t.light > 0);
    expect(singing.length).toBeGreaterThan(0);
    expect(singing.every((t) => t.voice && (pitch < 0.5 ? t.x < 0 : t.x > 0))).toBe(true);
  }
});

test('a sustained sound can build without a tempo, and reduced motion slows the climb', () => {
  const normal = new Skyline();
  const slower = new Skyline();
  for (let i = 0; i < 30; i++) {
    const pad = { ...quiet, level: 0.55, intensity: 0.4 };
    normal.update(pad, 1);
    slower.update(pad, 0.45);
  }
  expect(added(slower)).toBeGreaterThan(0);
  expect(added(slower)).toBeLessThan(added(normal));
});

test('a long fast beat still has room to raise towers', () => {
  const city = new Skyline();
  let moved = 0;
  for (let frame = 0; frame < 1800; frame++) {
    const before = added(city);
    city.update({ ...kick, dt: 1 / 30, kick: 0, locked: true, bpm: 180, beatCount: Math.floor(frame / 10) }, 1);
    if (frame >= 1500) moved += Math.abs(added(city) - before);
  }
  expect(moved).toBeGreaterThan(100);
  expect(city.towers.every((t) => t.height >= t.rest && t.height <= 19)).toBe(true);
});

test('the islands are close packed but leave air even between the widest towers', () => {
  const { towers } = new Skyline();
  const gaps = towers.map((a) => Math.min(...towers.filter((b) => a !== b).map((b) =>
    Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z)) - (a.width + b.width) / 2)));
  expect(Math.min(...gaps)).toBeGreaterThan(0);
  expect(gaps.filter((gap) => gap < 0.3).length).toBeGreaterThan(towers.length / 2);
});

test('the light climbs from the foot of the tower before the plates lift and settle', () => {
  const city = new Skyline();
  city.update(kick, 1);
  const tower = city.towers.find((t) => t.floors > t.rest)!;
  expect(tower.pulse).toBeLessThan(0);
  for (let i = 0; i < 28; i++) city.update(quiet, 1);
  expect(tower.pulse).toBeGreaterThan(0);
  expect(tower.lift).toBe(0);
  for (let i = 0; i < 46; i++) city.update(quiet, 1);
  expect(tower.lift).toBeGreaterThan(0.25);
  for (let i = 0; i < 90; i++) city.update(quiet, 1);
  expect(tower.lift).toBeLessThan(0.001);
});

test('successive snares lift opposite sides first, without building new floors', () => {
  const city = new Skyline();
  for (const side of [-1, 1]) {
    city.update({ ...quiet, snare: 1 }, 1);
    for (let i = 0; i < 18; i++) city.update(quiet, 1);
    const raised = city.towers.filter((t) => t.lift > 0.1);
    expect(raised.length).toBeGreaterThan(0);
    expect(raised.every((t) => t.x * side > 0)).toBe(true);
    expect(added(city)).toBe(0);
    for (let i = 0; i < 100; i++) city.update(quiet, 1);
  }
});

test('reduced motion limits plate separation and a retrigger does not snap them shut', () => {
  const full = new Skyline();
  const slow = new Skyline();
  for (let i = 0; i < 36; i++) {
    const frame = { ...quiet, snare: i === 0 ? 1 : 0 };
    full.update(frame, 1);
    slow.update(frame, 0.45);
  }
  const peak = Math.max(...full.towers.map((t) => t.lift));
  expect(peak).toBeGreaterThan(0.65);
  expect(Math.max(...slow.towers.map((t) => t.lift))).toBeCloseTo(peak * 0.45);
  const raised = full.towers.find((t) => t.lift === peak)!;
  full.update({ ...quiet, snare: 1 }, 1);
  expect(raised.lift).toBeGreaterThan(peak * 0.8);
});

test('the board has 40 grid connections and eight diagonal shortcuts with no crossings', () => {
  const { circuit, towers } = new Skyline();
  expect(new Set(towers.map((t) => t.kind))).toEqual(new Set(['processor', 'capacitor', 'transmitter', 'memory', 'dormant']));
  expect(circuit.hubs.map((t) => t.district)).toEqual(Array.from({ length: 25 }, (_, i) => i));
  expect(circuit.links).toHaveLength(48);
  const diagonals = new Set<string>();
  const edges = new Set<string>();
  for (const link of circuit.links) {
    const { a, b, path } = link;
    edges.add(a.district + '-' + b.district);
    expect(path[0]).toBe(a);
    expect(path.at(-1)).toBe(b);
    expect(path).toHaveLength(6);
    if (link.diagonal) {
      const left = Math.min(a.district % 5, b.district % 5);
      expect(Math.abs(a.district % 5 - b.district % 5)).toBe(1);
      expect(Math.floor(b.district / 5) - Math.floor(a.district / 5)).toBe(1);
      diagonals.add(left + '-' + Math.floor(a.district / 5));
      continue;
    }
    expect(b.district - a.district === 5 || (b.district === a.district + 1 && a.district % 5 < 4)).toBe(true);
  }
  expect(diagonals.size).toBe(8);
  expect(edges.size).toBe(48);
});

test('a packet wakes the first receiver, then lands on a different island just once', () => {
  const { circuit } = new Skyline();
  circuit.send(12, 'melody', 1, 1);
  const link = circuit.links.find((l) => l.progress === 0)!;
  const receiver = (link.reverse ? link.a : link.b).district;
  const end = link.destination.district;
  expect([12, receiver]).not.toContain(end);
  circuit.advance(0.45, 0.5, 1);
  expect(circuit.energy[receiver]).toBe(0);
  circuit.advance(0.1, 0.5, 1);
  expect(circuit.energy[receiver]).toBe(1);
  expect(circuit.energy[end]).toBe(0);
  circuit.advance(0.9, 0.5, 1);
  expect(circuit.energy[end]).toBe(1);
  expect(circuit.landed[end]).toBe(1);
  circuit.advance(0.01, 0.5, 1);
  expect(circuit.landed[end]).toBe(0);
});

test('a predicted beat cannot swallow a late kick or reroute a signal in flight', () => {
  const city = new Skyline();
  city.update({ ...quiet, level: 0.7, locked: true, beatCount: 1 }, 1);
  const inFlight = city.circuit.links.find((l) => l.progress === 0)!;
  const end = inFlight.destination;
  city.update({ ...kick, locked: true, beatCount: 1 }, 1);
  expect(city.circuit.links.filter((l) => l.channel === 'bass' && l.progress === 0)).toHaveLength(2);
  const source = inFlight.reverse ? inFlight.b : inFlight.a;
  for (const link of city.circuit.links.filter((l) => l.progress === 0)) {
    expect(link.reverse ? link.b : link.a).toBe(source);
  }
  expect(inFlight.channel).toBe('mid');
  expect(inFlight.destination).toBe(end);
  expect(inFlight.progress).toBeGreaterThan(0);
});

test('bass charges the capacitor banks, and a kick drains them', () => {
  const city = new Skyline();
  for (let i = 0; i < 60; i++) city.update({ ...quiet, level: 0.8, bass: 0.9 }, 1);
  const capacitor = city.towers.find((t) => t.kind === 'capacitor')!;
  expect(capacitor.charge).toBeGreaterThan(0.8);
  expect(city.towers.every((t) => t.kind === 'capacitor' || !t.charge)).toBe(true);
  city.update(kick, 1);
  expect(capacitor.charge).toBeLessThan(0.2);
});

test('a busy network stays bounded, slows with reduced motion and goes dark in silence', () => {
  const city = new Skyline();
  const { circuit } = city;
  city.update(kick, 0.45);
  city.update(quiet, 0.45);
  const launched = circuit.links.find((l) => l.strength > 0)!;
  expect(launched.progress).toBeCloseTo(quiet.dt * 0.45 / 0.55);
  for (let i = 0; i < 450; i++) {
    const hit = i % 6 ? 0 : 1;
    city.update({ ...kick, dt: 0.1, kick: hit, snare: hit, note: hit, locked: true, bpm: 180 }, 0.45);
  }
  expect(circuit.links).toHaveLength(48);
  expect(circuit.links.every((l) => Number.isFinite(l.progress) && l.progress >= 0 && l.progress <= 4)).toBe(true);
  for (let i = 0; i < 150; i++) city.update({ ...quiet, dt: 0.1 }, 0.45);
  expect(Math.max(...circuit.energy)).toBeLessThan(0.001);
  expect(city.towers.every((t) => t.awake < 0.001 && t.charge < 0.001)).toBe(true);
});

test('every signal continues on a physical trace through the receiver in either direction', () => {
  const { circuit } = new Skyline();
  const traces = new Set(circuit.links.map((l) => l.path));
  for (const hub of circuit.hubs) {
    circuit.send(hub.district, 'drums', 2, 0.7, 8);
    const sent = circuit.links.filter((l) => l.progress === 0);
    expect(sent.length).toBe(circuit.links.filter((l) => l.a === hub || l.b === hub).length);
    for (const link of sent) {
      const receiver = link.reverse ? link.a : link.b;
      expect(link.reverse ? link.b : link.a).toBe(hub);
      expect(traces.has(link.relay)).toBe(true);
      expect(link.relay).not.toBe(link.path);
      const ends = [link.relay[0], link.relay.at(-1)];
      expect(ends).toContain(receiver);
      expect(ends).toContain(link.destination);
      expect(link.destination).not.toBe(hub);
    }
    circuit.advance(2, 0.5, 1);
  }
});

test('a signal carries its colour to both receivers without tinting the whole board', () => {
  const { circuit } = new Skyline();
  circuit.send(12, 'melody', 0, 0.8);
  const link = circuit.links.find((l) => l.progress === 0)!;
  const via = (link.reverse ? link.a : link.b).district;
  const end = link.destination.district;
  expect(circuit.channels[12]).toBe('melody');
  circuit.advance(0.52, 0.5, 1);
  expect(circuit.channels[via]).toBe('melody');
  expect(circuit.energy[end]).toBe(0);
  circuit.advance(0.92, 0.5, 1);
  expect(circuit.channels[end]).toBe('melody');
  expect(circuit.energy[end]).toBeCloseTo(0.8);
  expect(circuit.channels.filter((c) => c === 'melody')).toHaveLength(3);
  circuit.advance(5, 0.5, 1);
  expect(Math.max(...circuit.energy)).toBeLessThan(0.001);
});

test('a strong downbeat adds one shortcut and leaves the following beats clear', () => {
  const city = new Skyline();
  const beat = { ...kick, locked: true, beatCount: 4, phraseBeat: 4 };
  city.update(beat, 1);
  const launched = city.circuit.links.filter((l) => l.progress === 0);
  expect(launched).toHaveLength(3);
  expect(launched.some((l) => l.diagonal)).toBe(true);
  city.update(beat, 1);
  expect(city.circuit.links.every((l) => l.progress > 0)).toBe(true);
  city.update({ ...beat, kick: 0, dt: 0.1 }, 1);
  city.update({ ...beat, beatCount: 5, phraseBeat: 5 }, 1);
  expect(city.circuit.links.filter((l) => l.progress === 0)).toHaveLength(2);
});

test('districts rise and recede together across sections without changing the stored floors', () => {
  const city = new Skyline(), calm = new Skyline();
  const scale = (sky: Skyline, d: number) => sky.height(sky.circuit.hubs[d]) / sky.circuit.hubs[d].height;
  for (let i = 0; i < 150; i++) {
    const m = { ...kick, kick: 0, locked: true, phrase: -8, phraseBeat: 3 };
    city.update(m, 1);
    calm.update(m, 0.45);
  }
  expect(scale(city, 14)).toBeGreaterThan(1.1);
  expect(scale(city, 10)).toBeLessThan(0.7);
  expect(scale(calm, 10)).toBeGreaterThan(scale(city, 10));
  for (const t of city.towers) expect(city.height(t) / t.height).toBeCloseTo(scale(city, t.district));
  const before = scale(city, 14);
  const next = { ...kick, kick: 0, locked: true, phraseBeat: 16 };
  city.update(next, 1);
  expect(scale(city, 14)).toBeCloseTo(before, 1);
  for (let i = 0; i < 180; i++) city.update(next, 1);
  expect(scale(city, 14)).toBeLessThan(0.7);
  expect(scale(city, 10)).toBeGreaterThan(1.1);
  for (let i = 0; i < 600; i++) city.update(quiet, 1);
  for (const t of city.towers) expect(city.height(t)).toBeCloseTo(t.height);
});

test('the camera glides through open lanes, looks up and joins the next orbit smoothly', () => {
  const camera = new PerspectiveCamera(), dir = new Vector3();
  const { towers } = new Skyline();
  let tightest = Infinity;
  for (let lap = 0; lap < 4; lap++) {
    const start = lap * 32;
    for (let i = 0; i < 320; i++) {
      flyArchive(camera, start + i / 10, 1);
      const { x, y, z } = camera.position;
      if (y >= 16) continue;
      for (const t of towers) {
        const half = t.width * (t.kind === 'processor' ? Math.SQRT2 : 1) / 2;
        tightest = Math.min(tightest, Math.max(Math.abs(t.x - x), Math.abs(t.z - z)) - half);
      }
    }
    flyArchive(camera, start + 13, 1);
    expect(camera.position.y).toBeLessThan(4);
    expect(camera.getWorldDirection(dir).y).toBeGreaterThan(0.2);
    flyArchive(camera, start + 32 - 0.001, 1);
    const before = camera.position.clone(), heading = camera.getWorldDirection(dir).clone();
    flyArchive(camera, start + 32, 1);
    expect(camera.position.distanceTo(before)).toBeLessThan(0.002);
    expect(camera.getWorldDirection(dir).distanceTo(heading)).toBeLessThan(0.001);
  }
  expect(tightest).toBeGreaterThan(0);
});

test('reduced motion stays above the skyline throughout the flight', () => {
  const camera = new PerspectiveCamera(), dir = new Vector3();
  for (let i = 0; i < 32; i++) {
    flyArchive(camera, i, 0.45);
    expect(camera.position.y).toBeGreaterThan(24);
    expect(camera.getWorldDirection(dir).y).toBeLessThan(-0.8);
  }
});

test('every frequency band reaches its own group of towers even after depth sorting', () => {
  const city = new Skyline();
  const spectrum = new Float32Array(SPECTRUM_BINS);
  for (let i = 0; i < spectrum.length; i++) {
    spectrum.fill(0);
    spectrum[i] = 0.8;
    city.towers.reverse();
    city.update({ ...quiet, spectrum }, 1);
    const lit = city.towers.filter((t) => t.band > 0);
    expect(lit.length).toBeGreaterThanOrEqual(3);
    expect(lit.every((t) => t.bin === i && t.band === spectrum[i])).toBe(true);
  }
});

test('hi-hats catch only the treble glass and do not launch a bass or beat signal', () => {
  const city = new Skyline();
  const hit = { ...quiet, level: 0.25, high: 0.7, hat: 1 };
  for (let i = 0; i < 100; i++) city.update(quiet, 1);
  city.update(hit, 1);
  const lit = city.towers.filter((t) => t.band > 0);
  expect(lit.length).toBeGreaterThan(0);
  expect(lit.length).toBeLessThan(city.towers.length / 5);
  expect(lit.every((t) => t.bin >= 0.78 * SPECTRUM_BINS)).toBe(true);
  expect(city.circuit.links.every((l) => !l.strength)).toBe(true);
  city.update(quiet, 1);
  expect(city.towers.every((t) => t.band === 0)).toBe(true);
});

test('sustained sound follows swells without inventing a periodic beat', () => {
  const city = new Skyline();
  let builds = 0;
  const pad = { ...quiet, level: 0.42, mid: 0.7, intensity: 1 };
  for (let i = 0; i < 600; i++) {
    city.update(pad, 1);
    builds += city.circuit.links.filter((l) => !l.progress).length;
  }
  expect(builds).toBe(1);
  expect(city.towers.every((t) => t.charge === 0)).toBe(true);
  city.update({ ...pad, level: 0.85 }, 1);
  expect(city.circuit.links.filter((l) => !l.progress && l.channel === 'mid')).toHaveLength(1);
});

test('a stronger snare lifts the roof farther and sends a brighter signal', () => {
  function respond(snare: number) {
    const city = new Skyline();
    city.update({ ...quiet, snare }, 1);
    const signal = city.circuit.links.find((l) => !l.progress)!;
    for (let i = 0; i < 30; i++) city.update(quiet, 1);
    return [signal.strength, Math.max(...city.towers.map((t) => t.lift))];
  }
  const soft = respond(0.4), loud = respond(1);
  expect(loud[0]).toBeGreaterThan(soft[0]);
  expect(loud[1]).toBeGreaterThan(soft[1]);
});

test('the analyzer and tracker carry bass, treble and drum hits to the scene', () => {
  function play(audio: Float32Array) {
    const city = new Skyline();
    const tracker = new MusicTracker({ reducedMotion: false });
    tracker.add(new Analyzer(RATE).push(audio));
    const channels = new Set<string>();
    let treble = 0, charge = 0;
    for (let i = 0; i < audio.length / RATE * 60; i++) {
      city.update(tracker.update(i / 60, 1 / 60), 1);
      for (const t of city.towers) {
        if (t.bin >= 56) treble = Math.max(treble, t.band);
        charge = Math.max(charge, t.charge);
      }
      for (const link of city.circuit.links) if (link.progress === 0) channels.add(link.channel);
    }
    return { treble, charge, channels };
  }
  const bass = play(sine(65, 2)), high = play(sine(13000, 2));
  expect(bass.charge).toBeGreaterThan(0.8);
  expect(bass.treble).toBeLessThan(0.05);
  expect(high.charge).toBeLessThan(0.05);
  expect(high.treble).toBeGreaterThan(0.8);
  const groove = play(fourOnFloor(120, 6));
  expect(groove.channels.has('bass')).toBe(true);
  expect(groove.channels.has('drums')).toBe(true);
});
