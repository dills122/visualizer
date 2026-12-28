/** Units between two places on the track, and how many of them lie ahead of the rider and behind. */
export const GAP = 0.6;
export const AHEAD = 190;
export const BEHIND = 24;
/** After this many places their numbers begin again. */
const ROUND = 4096;
/** How high the track lies above the water: at full tilt, how much higher in quiet music, and how far the tune moves it. */
const LOW = 9;
const HIGHER = 15;
const TUNE = 7;
/** The least height above the water from which it is worth falling. */
const FALL = 32;
/** The tightest curve, up or down. */
const TIGHT = 11;
/** Units between one loop or corkscrew and the next. */
const REST = 110;
const LOOP = 52;
const SCREW = 40;
/** Seconds in which the track gives way at a drop. */
const GIVES = 0.8;
const TAU = Math.PI * 2;

/** What plays while a piece of the track is laid. */
export interface Song {
  /** How strongly somebody sings, 0..1, and how high, -1..1. */
  lead: number;
  height: number;
  /** 1 for a wide leap of the tune up, -1 for one down, and otherwise 0. */
  leap: number;
  intensity: number;
  beat: boolean;
  country: number;
  /** 0 for people who want less motion: no loops, and gentle bends. */
  daring: number;
}

/**
 * A place on the track. Which way it faces is kept as three angles that only ever change smoothly, also through a loop,
 * so there is no place where up is not known.
 */
export interface Place {
  x: number;
  y: number;
  z: number;
  yaw: number;
  slope: number;
  roll: number;
  /** The way the ride goes on the whole, without the figures. */
  heading: number;
  /** What was sung when it was laid. */
  lead: number;
  height: number;
  gate: boolean;
  country: number;
  number: number;
  /** Whether something may stand beside it. */
  open: boolean;
}

type Three = [number, number, number];

/** Which way is ahead, up and to the right at a place. */
export function faces({ yaw, slope, roll }: Pick<Place, 'yaw' | 'slope' | 'roll'>): { ahead: Three; up: Three; side: Three } {
  const [sy, cy, ss, cs, sr, cr] = [Math.sin(yaw), Math.cos(yaw), Math.sin(slope), Math.cos(slope), Math.sin(roll), Math.cos(roll)];
  const right: Three = [cy, 0, sy];
  const over: Three = [-sy * ss, cs, cy * ss];
  return {
    ahead: [sy * cs, ss, -cy * cs],
    up: over.map((v, i) => v * cr + right[i] * sr) as Three,
    side: right.map((v, i) => v * cr - over[i] * sr) as Three,
  };
}

const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
const clamp = (x: number, low: number, high: number): number => Math.max(low, Math.min(high, x));
const smooth = (x: number): number => { const k = clamp(x, 0, 1); return k * k * (3 - 2 * k); };
const chance = (n: number, salt: number): number => { const v = Math.sin(n * 12.9898 + salt * 78.233) * 43758.5453; return v - Math.floor(v); };

/** A roller coaster that is laid at the horizon while it is ridden, out of what is being sung there and then. */
export class Track {
  /** From a little behind the rider to the horizon. */
  readonly places: Place[] = [];
  /** The height of the water. */
  sea = 0;
  /** How far the rider is past the place number `BEHIND`. */
  private past = 0;
  private count = 0;
  private bend = 0;
  private climb = 0;
  private goal = 0;
  private turnIn = 60;
  private figure: { kind: 1 | -1; way: number; at: number; from: number } | null = null;
  private rest = REST * 0.5;
  private falling = false;
  private seaGoal = 0;
  /** Where the track was before it gave way, for as long as it is on its way to where it goes now. */
  private before: Place[] = [];
  private given = 1;
  private beat = false;
  private leap = 0;

  constructor() {
    this.places.push({ x: 0, y: LOW + 8, z: 0, yaw: 0, slope: 0, roll: 0, heading: 0, lead: 0, height: 0, gate: false, country: 0, number: 0, open: true });
    // Something to ride on until the first of what is heard now has been laid.
    while (this.places.length < AHEAD + BEHIND + 2) {
      const n = this.places.length;
      this.lay({ lead: 0, height: 0.4 * Math.sin(n * 0.035), leap: 0, intensity: 0.4, beat: n % 20 === 0, country: 0, daring: 1 });
    }
  }

  /** Moves the rider on, and lays as much new track at the far end. */
  ride(units: number, dt: number, song: Song): void {
    this.beat ||= song.beat;
    this.leap ||= song.leap;
    this.given = Math.min(1, this.given + dt / GIVES);
    if (this.given >= 1) this.before = [];
    this.sea += (this.seaGoal - this.sea) * (1 - Math.exp(-dt / 0.35));
    for (this.past += units; this.past >= GAP; this.past -= GAP) {
      this.places.shift();
      this.before.shift();
      this.lay({ ...song, beat: this.beat, leap: this.leap });
      this.beat = false;
      this.leap = 0;
    }
    const here = this.places[BEHIND];
    if (Math.hypot(here.x, here.z) > 1000 || Math.abs(this.sea) > 1000) this.move(-here.x, -this.sea, -here.z);
  }

  /** At a drop: whatever lies ahead gives way and becomes one great fall. */
  plunge(): void {
    const kept = BEHIND + 5;
    this.before = this.places.map((p, i) => this.settled(i, p));
    this.given = 0;
    const old = this.places.splice(kept);
    const from = this.places[kept - 1];
    this.seaGoal = Math.min(this.seaGoal, from.y - FALL);
    this.falling = true;
    this.figure = null;
    this.climb = this.bend = 0;
    // Gates and what stands beside the track stay with it.
    for (const { gate, country, lead, height, number, open } of old) {
      this.lay({ lead: 0, height: 0, leap: 0, intensity: 1, beat: false, country, daring: 1 });
      Object.assign(this.places[this.places.length - 1], { gate, lead, height, number, open });
    }
  }

  /** The place so many units ahead of the rider. */
  at(units: number): Place {
    const n = clamp((units + this.past) / GAP + BEHIND, 0, this.places.length - 1.001);
    const i = Math.floor(n);
    const [a, b] = [this.settled(i, this.places[i]), this.settled(i + 1, this.places[i + 1])];
    return between(a, b, n - i, a);
  }

  /** How far ahead a place is, by its position in the list. */
  distance = (i: number): number => (i - BEHIND) * GAP - this.past;

  /** Where place `i` is just now, also while the track gives way. */
  settled(i: number, p = this.places[i]): Place {
    const was = this.before[i];
    return was ? between(was, p, smooth(this.given), p) : p;
  }

  private move(x: number, y: number, z: number): void {
    this.sea += y;
    this.seaGoal += y;
    for (const p of new Set([...this.places, ...this.before])) [p.x, p.y, p.z] = [p.x + x, p.y + y, p.z + z];
  }

  private lay(song: Song): void {
    const last = this.places[this.places.length - 1];
    this.count = (this.count + 1) % ROUND;
    const p: Place = { ...last, lead: song.lead, height: song.height, gate: song.beat, country: song.country, number: this.count };
    const daring = song.daring > 0.5;
    this.rest -= GAP;
    if (!this.figure && song.leap && daring && this.rest <= 0 && !this.falling) {
      this.figure = { kind: song.leap > 0 ? 1 : -1, way: chance(this.count, 1) < 0.5 ? -1 : 1, at: 0, from: last.slope };
    }
    let drift = 0;
    if (this.figure) drift = this.turnOver(p, last);
    else this.follow(p, last, song);
    p.open = !this.figure;
    const { ahead } = faces(p);
    p.x += ahead[0] * GAP + Math.cos(p.heading) * drift;
    p.y += ahead[1] * GAP;
    p.z += ahead[2] * GAP + Math.sin(p.heading) * drift;
    this.places.push(p);
  }

  /** Hills made of the tune, and bends. */
  private follow(p: Place, last: Place, song: Song): void {
    const turns = Math.round(last.slope / TAU) * TAU;
    const slope = last.slope - turns;
    const steep = this.falling ? 1.2 : song.daring > 0.5 ? 0.75 : 0.35;
    const wanted = this.falling ? 5 : LOW + HIGHER * (1 - song.intensity) + TUNE * song.height * song.lead * mix(0.5, 1, song.daring);
    const up = this.seaGoal + wanted - last.y;
    // As steep as may be, but so that it comes out level where it wants to be.
    const lean = Math.min(steep, Math.acos(Math.max(-1, 1 - Math.abs(up) / (TIGHT * 1.5))), Math.abs(up) / 5);
    const rate = clamp((Math.sign(up) * lean - slope) / 2.5, -1 / TIGHT, 1 / TIGHT);
    this.climb = mix(this.climb, rate, 0.4);
    p.slope = last.slope + this.climb * GAP;
    if (this.falling && Math.abs(up) < 1.5 && Math.abs(slope) < 0.15) [this.falling, this.rest] = [false, 12];

    this.turnIn -= GAP;
    if (this.turnIn <= 0) {
      this.goal = (chance(this.count, 2) * 2 - 1) * 0.95;
      this.turnIn = 40 + 50 * chance(this.count, 3);
    }
    // A note that is held is a straight.
    const sharp = (this.falling ? 0 : 1 / 22) * (1 - 0.6 * song.lead) * mix(0.4, 1, song.daring);
    this.bend = mix(this.bend, clamp((this.goal - last.heading) / 12, -sharp, sharp), 0.08);
    p.heading = p.yaw = last.heading + this.bend * GAP;
    const upright = Math.round(last.roll / TAU) * TAU;
    p.roll = mix(last.roll, upright + this.bend * 17, 0.12);
  }

  /** The next bit of a loop or a corkscrew. Returns how far to go aside, so that a loop does not run into itself. */
  private turnOver(p: Place, last: Place): number {
    const f = this.figure!;
    const long = f.kind > 0 ? LOOP : SCREW;
    const before = f.at / long;
    f.at = Math.min(long, f.at + GAP);
    const now = f.at / long;
    p.yaw = p.heading = last.heading;
    if (now >= 1) [this.figure, this.rest, this.climb, this.bend] = [null, REST, 0, 0];
    if (f.kind > 0) {
      // Tightest at the top, as they are built, since that is where it is slow.
      const turned = (x: number) => mix(x, smooth(x), 0.65);
      const from = Math.round(f.from / TAU) * TAU;
      p.slope = mix(f.from, from + TAU, turned(now));
      p.roll = mix(last.roll, Math.round(last.roll / TAU) * TAU, 0.2);
      return f.way * 0.26 * Math.sin(Math.PI * now) ** 2 * GAP;
    }
    // Round a line two units above the rails.
    const turned = (x: number) => x - Math.sin(TAU * x) / TAU;
    const angle = TAU * turned(now);
    const pull = 2.1 * TAU * (1 - Math.cos(TAU * now)) / long;
    const level = Math.round(f.from / TAU) * TAU;
    p.slope = mix(f.from, level, smooth(now * 3)) + Math.atan(pull * Math.sin(angle));
    p.yaw = last.heading + Math.atan(pull * Math.cos(angle)) * f.way;
    p.roll = last.roll - f.way * TAU * (turned(now) - turned(before));
    return 0;
  }
}

/** Part of the way from one place to another, with the shorter way round for each angle. */
function between(a: Place, b: Place, k: number, rest: Place): Place {
  const round = (from: number, to: number) => from + (to - from - Math.round((to - from) / TAU) * TAU) * k;
  return {
    ...rest, x: mix(a.x, b.x, k), y: mix(a.y, b.y, k), z: mix(a.z, b.z, k),
    yaw: round(a.yaw, b.yaw), slope: round(a.slope, b.slope), roll: round(a.roll, b.roll), heading: round(a.heading, b.heading),
  };
}

/** The speed after `dt` seconds on a slope: weight pulls, and the music drives toward `wanted`. In units a second. */
export function pace(speed: number, slope: number, wanted: number, dt: number): number {
  const pulled = speed - Math.sin(slope) * Math.min(20, wanted * 1.3) * dt;
  return clamp(wanted + (pulled - wanted) * Math.exp(-dt * (pulled > wanted + 6 ? 3 : 1.5)), wanted * 0.45, wanted * 1.6 + 3);
}

/** How much faster or slower to go so that the next gate is passed on a beat. Too little to feel. */
export function inStep(toGate: number, speed: number, beatPhase: number, bpm: number): number {
  if (bpm <= 0 || toGate <= 0) return 1;
  const beats = (toGate / speed) * (bpm / 60) + beatPhase;
  const off = beats - Math.round(beats);
  const left = Math.max(0.6, beats - beatPhase);
  return 1 + clamp(off / left, -0.16, 0.16);
}
