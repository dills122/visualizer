const TAU = Math.PI * 2;
export type Spot = [number, number];
/** The length of each half of an arm and of a leg, where the whole view is 1 high. */
export const ARM = 0.082;
export const LEG = 0.098;
/** How high the hips are when it stands, and from there to the chest, and from there to the middle of the head. */
const STAND = 0.18;
const BACK = 0.105;
const NECK = 0.13;
const LINKS = 5;
const STEP = 1 / 120;

/** What it hears in one frame. */
export interface Cue {
  dt: number;
  bpm: number;
  beatPhase: number;
  locked: boolean;
  /** Strength at the start of a kick or snare, zero between hits. */
  kick: number;
  clap: number;
  dropped: boolean;
  bass: number;
  high: number;
  /** Somebody sings: how strongly, 0..1, 1 as a syllable begins, and how high, -1..1. */
  sings: number;
  struck: number;
  height: number;
  level: number;
  intensity: number;
  /** Which of the moves is danced. */
  move: number;
  /** 1 normally, less for people who want less motion. */
  calm: number;
}

/** Where a dance wants the body to be: hands from the chest, feet from where it stands, with up as plus. */
interface Pose { hip: Spot; lean: number; hands: [Spot, Spot]; feet: [Spot, Spot]; tilt: number; turn: number; walk: number }

const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
const clamp = (x: number, low = 0, high = 1): number => Math.max(low, Math.min(high, x));
const smooth = (x: number): number => { const k = clamp(x); return k * k * (3 - 2 * k); };
/** 1 on the beat, when the weight goes down, and 0 between. */
const dip = (b: number): number => 1 - Math.abs(Math.sin(Math.PI * b));
/** Goes from 0 to 1 and stays there, but first a little the other way, as anybody does before they move. */
const wound = (x: number): number => { const k = clamp(x); return k * k * (2.9 * k - 1.9); };

export interface Move { name: string; pose: (b: number) => Pose }

/** What it can dance, by the number of beats so far. Every move comes round after eight beats or fewer. */
export const MOVES: readonly Move[] = [
  {
    name: 'sway',
    pose: (b) => {
      const s = Math.sin(Math.PI * b);
      return {
        hip: [0.05 * s, -0.028 * dip(b + 0.5)], lean: -0.1 * s,
        hands: [[-0.085 + 0.05 * s, -0.075 + 0.045 * Math.max(0, s)], [0.085 + 0.05 * s, -0.075 + 0.045 * Math.max(0, -s)]],
        feet: [[-0.055, 0.028 * Math.max(0, s) ** 2], [0.055, 0.028 * Math.max(0, -s) ** 2]], tilt: 0.2 * s, turn: 1, walk: 0,
      };
    },
  },
  {
    name: 'knees',
    pose: (b) => {
      const [l, r] = [Math.max(0, Math.sin(Math.PI * (b + 0.5))) ** 1.5, Math.max(0, -Math.sin(Math.PI * (b + 0.5))) ** 1.5];
      return {
        hip: [0.02 * (r - l), 0.022 - 0.045 * dip(b + 0.5)], lean: 0.07 * (l - r),
        hands: [[-0.1 + 0.03 * l, -0.05 + 0.14 * r], [0.1 - 0.03 * r, -0.05 + 0.14 * l]],
        feet: [[-0.045 + 0.01 * l, 0.095 * l], [0.045 - 0.01 * r, 0.095 * r]], tilt: 0.13 * (r - l), turn: 1, walk: 0,
      };
    },
  },
  {
    name: 'reach',
    pose: (b) => {
      const s = Math.sin((Math.PI * b) / 2);
      const quick = Math.sin(Math.PI * b * 2);
      return {
        hip: [0.045 * s, -0.022 * dip(b)], lean: 0.13 * s,
        hands: [[-0.142 + 0.035 * s, 0.085 + 0.035 * quick], [0.142 + 0.035 * s, 0.085 - 0.035 * quick]],
        feet: [[-0.06, 0], [0.06, 0]], tilt: -0.16 * s, turn: 1, walk: 0,
      };
    },
  },
  {
    name: 'twist',
    pose: (b) => {
      const s = Math.sin(TAU * b);
      const low = 0.5 - 0.5 * Math.cos((TAU * b) / 8);
      return {
        hip: [0.026 * s, -0.012 - 0.06 * low], lean: -0.07 * s,
        hands: [[-0.085 - 0.03 * s, -0.01 + 0.03 * s], [0.085 - 0.03 * s, -0.01 - 0.03 * s]],
        feet: [[-0.05 - 0.014 * s, 0], [0.05 - 0.014 * s, 0]], tilt: 0.12 * s, turn: 1, walk: 0,
      };
    },
  },
  {
    name: 'kicks',
    pose: (b) => {
      const at = ((b % 4) + 4) % 4;
      const kick = (from: number) => { const x = at - from; return x > -0.5 && x < 0.9 ? Math.sin((Math.PI * (x + 0.5)) / 1.4) ** 2 : 0; };
      const [r, l] = [kick(1), kick(3)];
      return {
        hip: [0.03 * (l - r), -0.02 * dip(b)], lean: 0.17 * (r - l),
        hands: [[-0.1 + 0.02 * l, -0.04 + 0.1 * r], [0.1 - 0.02 * r, -0.04 + 0.1 * l]],
        feet: [[-0.045 - 0.1 * l, 0.085 * l], [0.045 + 0.1 * r, 0.085 * r]], tilt: 0.14 * (l - r), turn: 1, walk: 0,
      };
    },
  },
  {
    name: 'point',
    pose: (b) => {
      const at = ((b % 4) + 4) % 4;
      const up = wound((at % 2) / 0.55);
      const right = at < 2 ? 1 : -1;
      const s = at < 2 ? up * 2 - 1 : 1 - up * 2;
      const high: Spot = [0.145, 0.105];
      const low: Spot = [-0.07, -0.06];
      const hand = (k: number, side: number): Spot => [side * mix(-low[0], high[0], k), mix(low[1], high[1], k)];
      const [kr, kl] = right > 0 ? [up, 1 - up] : [1 - up, up];
      return {
        hip: [0.035 * s, -0.025 * dip(b)], lean: -0.1 * s, hands: [hand(kl, -1), hand(kr, 1)],
        feet: [[-0.06, 0.02 * Math.max(0, s) * dip(b + 0.5)], [0.06, 0.02 * Math.max(0, -s) * dip(b + 0.5)]], tilt: 0.18 * s, turn: 1, walk: 0,
      };
    },
  },
  {
    name: 'spin',
    pose: (b) => {
      const at = ((b % 8) + 8) % 8;
      // Six beats of steps, and then once round like a card on a string.
      const round = at > 5.6 ? smooth((at - 5.8) / 1.7) : 0;
      const winding = at > 5 && at < 5.8 ? Math.sin((Math.PI * (at - 5)) / 0.8) : 0;
      const s = Math.sin(Math.PI * b) * (at > 5.6 ? 0.2 : 1);
      const open = Math.sin(Math.PI * round);
      return {
        hip: [0.035 * s, -0.025 * dip(b + 0.5) - 0.03 * winding + 0.03 * open], lean: -0.08 * s - 0.14 * winding,
        hands: [[-0.085 - 0.05 * open + 0.03 * s, -0.06 + 0.1 * open], [0.085 + 0.05 * open + 0.03 * s, -0.06 + 0.1 * open]],
        feet: [[-0.05 + 0.02 * open, 0.03 * Math.max(0, s)], [0.05 - 0.02 * open, 0.03 * Math.max(0, -s) + 0.05 * open]], tilt: 0.15 * s, turn: Math.cos(TAU * round), walk: 0,
      };
    },
  },
  {
    name: 'stroll',
    pose: (b) => {
      const way = Math.sin((TAU * b) / 8);
      const s = Math.sin(TAU * b * 0.5);
      return {
        hip: [0.015 * s, 0.012 - 0.03 * dip(b + 0.5)], lean: 0.12 * Math.cos((TAU * b) / 8),
        hands: [[-0.08 + 0.055 * s, -0.06 + 0.03 * Math.abs(s)], [0.08 + 0.055 * s, -0.06 + 0.03 * Math.abs(s)]],
        feet: [[-0.04 + 0.03 * s, 0.045 * Math.max(0, Math.cos(TAU * b * 0.5))], [0.04 - 0.03 * s, 0.045 * Math.max(0, -Math.cos(TAU * b * 0.5))]],
        tilt: -0.1 * s, turn: 1, walk: 0.15 * way,
      };
    },
  },
];

/** Something heavy on a spring: it lags, swings past, and settles. `rate` is how often it would swing in a second. */
class Spring {
  private speed = 0;
  at: number;
  private readonly rate: number;
  private readonly damping: number;

  constructor(at: number, rate: number, damping: number) {
    [this.at, this.rate, this.damping] = [at, rate, damping];
  }

  pull(to: number, dt: number): number {
    const w = TAU * this.rate;
    this.speed += ((to - this.at) * w * w - 2 * this.damping * w * this.speed) * dt;
    this.at += this.speed * dt;
    return this.at;
  }

  knock(speed: number): void {
    this.speed += speed;
  }
}

/** Where a joint between two halves of the same length lies, bent toward `side`; and the end, if it was out of reach. */
function reach(from: Spot, to: Spot, half: number, side: number): { joint: Spot; end: Spot } {
  let [x, y] = [to[0] - from[0], to[1] - from[1]];
  const long = Math.max(1e-5, Math.hypot(x, y));
  const far = Math.min(long, half * 1.97);
  [x, y] = [x / long, y / long];
  const out = Math.sqrt(Math.max(0, half * half - (far / 2) ** 2)) * side;
  return { joint: [from[0] + x * far / 2 - y * out, from[1] + y * far / 2 + x * out], end: [from[0] + x * far, from[1] + y * far] };
}

/**
 * A string puppet with a mind of its own. A dance only says where it wants its hips, hands and feet. Between there and
 * the picture are springs, so everything has weight, starts one after the other and swings on.
 */
export class Puppet {
  hip: Spot = [0, STAND];
  chest: Spot = [0, STAND + BACK];
  head: Spot = [0, STAND + BACK + NECK];
  shoulders: [Spot, Spot] = [[0, 0], [0, 0]];
  hips: [Spot, Spot] = [[0, 0], [0, 0]];
  elbows: [Spot, Spot] = [[0, 0], [0, 0]];
  hands: [Spot, Spot] = [[0, 0], [0, 0]];
  knees: [Spot, Spot] = [[0, 0], [0, 0]];
  feet: [Spot, Spot] = [[0, 0], [0, 0]];
  /** How far the head leans, in radians, and how the whole of it is turned: 1 to us, 0 edge on, -1 away. */
  tilt = 0;
  turn = 1;
  /** The tassel on its head and the hem of its coat, as they swing. */
  tuft = 0;
  hem = 0;
  mouth = { open: 0, wide: 0.5 };
  eyes = { open: 1, x: 0, y: 0 };
  brow = 0;
  /** 0 awake, 1 fast asleep. */
  asleep = 0;
  /** From the neck to the end. */
  readonly scarf: Spot[] = Array.from({ length: LINKS }, (_, i) => [0.02 * i, STAND + BACK - 0.02 * i] as Spot);
  private readonly scarfSpeed: Spot[] = Array.from({ length: LINKS }, () => [0, 0] as Spot);

  private readonly at = {
    x: new Spring(0, 1.1, 0.9), hx: new Spring(0, 3.6, 0.62), hy: new Spring(STAND, 4.2, 0.55), lean: new Spring(0, 2.8, 0.5),
    neck: new Spring(NECK, 3.2, 0.48), tilt: new Spring(0, 2.4, 0.42), turn: new Spring(1, 5, 0.9),
    hands: [0, 1].map((i) => [new Spring(i ? 0.09 : -0.09, 3.1 - 0.35 * i, 0.5), new Spring(-0.08, 3.1 - 0.35 * i, 0.5)]),
    feet: [0, 1].map((i) => [new Spring(i ? 0.05 : -0.05, 6, 0.85), new Spring(0, 7, 0.8)]),
    tuft: new Spring(0, 1.9, 0.16), hem: new Spring(0, 2.2, 0.24), open: new Spring(0, 9, 0.85), wide: new Spring(0.5, 5, 0.9),
    lookX: new Spring(0, 5, 1), lookY: new Spring(0, 5, 1), brow: new Spring(0, 4, 0.7),
  };
  private beats = 0;
  private energy = 0;
  private quietFor = 0;
  private clap = 9;
  private clapStrength = 0;
  private jump = 9;
  private stamp = 9;
  private stampStrength = 0;
  private foot = 0;
  private woke = 9;
  private blinkIn = 2;
  private blink = 9;
  private glanceIn = 1;
  private glance: Spot = [0, 0];
  private breath = 0;
  private old = 0;
  private now = 0;
  private changed = 1;
  private random: number;
  private readonly delay: number;

  /** Each one keeps time a little differently, and is mirrored or not. */
  constructor(private readonly seed: number) {
    this.random = seed * 7.77 + 0.31;
    this.delay = (seed % 3) * 0.045;
  }

  private chance(): number {
    this.random = (this.random * 16.807 + 0.123) % 1;
    return this.random;
  }

  /** The beat it dances to. Where no tempo is known it goes by a slow one of its own. */
  private count(cue: Cue): void {
    this.beats += (cue.dt * (cue.locked && cue.bpm > 0 ? (cue.bpm > 150 ? cue.bpm / 2 : cue.bpm) : 58)) / 60;
    if (!cue.locked || cue.bpm <= 0) return;
    const phase = cue.bpm > 150 ? (cue.beatPhase / 2) : cue.beatPhase;
    const whole = cue.bpm > 150 ? 0.5 : 1; // at half the tempo, either of two beats is as good
    const off = phase - this.beats;
    this.beats += (off - Math.round(off / whole) * whole) * (1 - Math.exp(-cue.dt * 6));
    this.beats %= 4096;
  }

  private wants(cue: Cue): Pose {
    const side = this.seed % 2 ? -1 : 1;
    const b = this.beats - this.delay;
    const [from, to] = [MOVES[this.old].pose(b), MOVES[this.now].pose(b)];
    const k = smooth(this.changed);
    // The dance grows with the music, and what is left of it in quiet music is a gentle sway.
    const big = this.energy * (0.35 + 0.65 * cue.calm);
    const rest: Pose = { hip: [0.012 * Math.sin(this.breath * 0.5), 0], lean: 0.03 * Math.sin(this.breath * 0.5), hands: [[-0.075, -0.1], [0.075, -0.1]], feet: [[-0.045, 0], [0.045, 0]], tilt: 0.06 * Math.sin(this.breath * 0.37), turn: 1, walk: 0 };
    const blend = (get: (p: Pose) => number, sign = 1) => sign * mix(get(rest), mix(get(from), get(to), k), big);
    const pair = (get: (p: Pose) => [Spot, Spot]): [Spot, Spot] => [0, 1].map((i) => {
      const j = side > 0 ? i : 1 - i;
      return [blend((p) => get(p)[j][0], side), blend((p) => get(p)[j][1])];
    }) as [Spot, Spot];
    return {
      hip: [blend((p) => p.hip[0], side) * (0.7 + 0.8 * cue.bass), blend((p) => p.hip[1])], lean: blend((p) => p.lean, side),
      hands: pair((p) => p.hands), feet: pair((p) => p.feet), tilt: blend((p) => p.tilt, side), turn: big > 0.35 && cue.calm > 0.6 ? mix(from.turn, to.turn, k) : 1, walk: blend((p) => p.walk, side),
    };
  }

  update(heard: Cue): void {
    // After a pause it goes on from where it was, and does not dance through all of it in one frame.
    const cue = { ...heard, dt: Math.min(heard.dt, 0.1) };
    const { dt, sings, height } = cue;
    this.count(cue);
    // Without a beat there is little to dance to, except for a song.
    const lively = clamp(cue.intensity * 1.15) * clamp(cue.level * 2.2) * (cue.locked ? 1 : 0.3);
    this.energy += (Math.max(lively, 0.6 * clamp(sings)) - this.energy) * (1 - Math.exp(-dt / 0.35));
    if (cue.move !== this.now && this.changed >= 1) [this.old, this.now, this.changed] = [this.now, cue.move % MOVES.length, 0];
    this.changed = Math.min(1, this.changed + dt / 0.6);
    this.breath = (this.breath + dt * mix(2.1, 1.25, this.asleep)) % (TAU * 100);
    for (const key of ['clap', 'jump', 'stamp', 'woke', 'blink'] as const) this[key] = Math.min(9, this[key] + dt);

    // Drowsy after a few seconds of nothing, and wide awake at the first sound.
    this.quietFor = cue.level > 0.05 ? 0 : this.quietFor + dt;
    if (this.quietFor > 2.5) this.asleep = Math.min(1, this.asleep + dt / 5);
    else if (this.asleep > 0) {
      if (this.asleep > 0.6) this.woke = 0;
      this.asleep = Math.max(0, this.asleep - dt * 3);
    }
    const sleep = smooth(this.asleep);

    if (cue.clap && this.clap > 0.3 && sleep < 0.2) {
      this.clap = 0;
      this.clapStrength = cue.clap;
    }
    if (cue.dropped && this.jump > 1 && cue.calm > 0.6) this.jump = 0;
    if (cue.kick && this.stamp > 0.25) {
      this.stamp = 0;
      this.stampStrength = cue.kick;
      this.foot = 1 - this.foot;
    }
    if (cue.kick) this.at.tuft.knock((this.foot ? 2.2 : -2.2) * cue.kick * cue.calm);
    if (cue.struck > 0.95) this.at.neck.knock(0.35 * cue.calm);

    const want = this.wants(cue);
    const s = clamp(sings);
    // Arms tell the song as well: one goes out as high as the note, unless both are busy.
    const tells = s * (1 - 0.55 * this.energy);
    const teller = this.seed % 2 ? 0 : 1;
    want.hands[teller] = [mix(want.hands[teller][0], (teller ? 1 : -1) * 0.145, tells), mix(want.hands[teller][1], 0.03 + 0.11 * height, tells)];
    want.hands[1 - teller] = [mix(want.hands[1 - teller][0], (teller ? -1 : 1) * 0.02, tells * 0.8), mix(want.hands[1 - teller][1], -0.02, tells * 0.8)];
    want.tilt += 0.1 * s * height * (teller ? -1 : 1);
    // A light tap interrupts less of the dance than a full clap at the chest.
    if (this.clap < 0.17) {
      const reach = this.clapStrength * cue.calm;
      for (let i = 0; i < 2; i++) {
        const hand = want.hands[i];
        hand[0] = mix(hand[0], i ? 0.013 : -0.013, reach);
        hand[1] = mix(hand[1], -0.04, reach);
      }
    }
    // Land on the kick, then let that foot rebound before the next step.
    if (this.stamp < 0.24) {
      const weight = this.stampStrength * cue.calm;
      const stamp = weight * Math.max(0, 1 - this.stamp / 0.12);
      const rebound = weight * Math.max(0, 1 - Math.abs(this.stamp - 0.16) / 0.08);
      want.hip[1] -= 0.016 * stamp * (0.4 + cue.bass);
      const foot = want.feet[this.foot];
      foot[1] = foot[1] * (1 - stamp) + 0.028 * rebound;
    }
    // A jump: down, up with everything flung out, and down on bent knees.
    const air = this.jump > 0.1 && this.jump < 0.72 ? Math.sin((Math.PI * (this.jump - 0.1)) / 0.62) : 0;
    if (this.jump < 0.1) want.hip[1] -= 0.09;
    if (this.jump > 0.72 && this.jump < 0.86) want.hip[1] -= 0.06;
    want.hip[1] += 0.14 * air;
    if (air > 0) {
      want.hands = [[-0.15, 0.09], [0.15, 0.09]];
      want.feet = [[-0.1, 0.14 * air], [0.1, 0.14 * air]];
    }
    // Just woken, it stretches.
    const yawn = this.woke > 0.05 && this.woke < 0.9 ? Math.sin((Math.PI * (this.woke - 0.05)) / 0.85) : 0;
    if (yawn > 0) want.hands = want.hands.map(([x, y], i) => [mix(x, (i ? 1 : -1) * 0.15, yawn), mix(y, 0.1, yawn)]) as [Spot, Spot];
    // Asleep, it sits on the floor with its legs before it and its head on its chest.
    want.hip = [mix(want.hip[0], 0, sleep), mix(want.hip[1], -0.125, sleep)];
    want.lean = mix(want.lean, 0.14, sleep);
    want.hands = want.hands.map(([x, y], i) => [mix(x, (i ? 1 : -1) * 0.075, sleep), mix(y, -0.115, sleep)]) as [Spot, Spot];
    want.feet = want.feet.map(([x, y], i) => [mix(x, (i ? 1 : -1) * 0.13, sleep), mix(y, 0, sleep)]) as [Spot, Spot];
    want.tilt = mix(want.tilt, 0.38 + 0.04 * Math.sin(this.breath), sleep);

    const breathes = 0.004 * Math.sin(this.breath) * (1 + sleep);
    const neck = NECK + breathes + 0.075 * height * s * (0.5 + 0.5 * cue.calm) + 0.012 * s - 0.045 * sleep + 0.02 * yawn;
    for (let left = dt; left > 1e-6; left -= STEP) this.swing(want, neck, breathes, Math.min(STEP, left));
    this.join();
    this.face(cue, sleep);
  }

  private swing(want: Pose, neck: number, breathes: number, dt: number): void {
    const { at } = this;
    const x = at.x.pull(want.walk, dt);
    const before = at.hx.at;
    this.hip = [x + at.hx.pull(want.hip[0], dt), Math.max(0.035, at.hy.pull(STAND + want.hip[1], dt))];
    const lean = at.lean.pull(want.lean, dt);
    this.chest = [this.hip[0] + Math.sin(lean) * BACK, this.hip[1] + Math.cos(lean) * BACK + breathes];
    this.tilt = at.tilt.pull(want.tilt, dt);
    const up = at.neck.pull(neck, dt);
    this.head = [this.chest[0] + Math.sin(lean * 0.6 + this.tilt * 0.55) * up, this.chest[1] + Math.cos(lean * 0.6 + this.tilt * 0.55) * up];
    this.turn = clamp(at.turn.pull(want.turn, dt), -1, 1);
    for (let i = 0; i < 2; i++) {
      this.hands[i] = [this.chest[0] + at.hands[i][0].pull(want.hands[i][0], dt), this.chest[1] + at.hands[i][1].pull(want.hands[i][1], dt)];
      this.feet[i] = [x + at.feet[i][0].pull(want.feet[i][0], dt), Math.max(0, at.feet[i][1].pull(want.feet[i][1], dt))];
    }
    // Cloth and tassel hang from what moves, and come after.
    const rush = (at.hx.at - before) / dt;
    this.hem = clamp(at.hem.pull(-rush * 0.09 - lean * 0.3, dt), -0.7, 0.7);
    this.tuft = clamp(at.tuft.pull(-this.tilt * 0.9 - rush * 0.5, dt), -1.4, 1.4);
    this.trail(dt);
  }

  /** The scarf: a chain that hangs from the neck, in a light draught. */
  private trail(dt: number): void {
    const link = 0.034;
    this.scarf[0] = [this.chest[0] - 0.012, this.chest[1] + 0.052];
    for (let i = 1; i < LINKS; i++) {
      const [p, v] = [this.scarf[i], this.scarfSpeed[i]];
      v[0] = (v[0] + (-0.35 + 0.25 * Math.sin(this.breath * 1.7 - i * 0.9)) * dt) * Math.exp(-dt * 2.6);
      v[1] = (v[1] - 1.5 * dt) * Math.exp(-dt * 2.6);
      const next: Spot = [p[0] + v[0] * dt, Math.max(0.006, p[1] + v[1] * dt)];
      const from = this.scarf[i - 1];
      const long = Math.max(1e-5, Math.hypot(next[0] - from[0], next[1] - from[1]));
      const held: Spot = [from[0] + ((next[0] - from[0]) * link) / long, from[1] + ((next[1] - from[1]) * link) / long];
      this.scarfSpeed[i] = [clamp((held[0] - p[0]) / dt, -3, 3), clamp((held[1] - p[1]) / dt, -3, 3)];
      this.scarf[i] = held;
    }
  }

  /** Elbows and knees go where the rest leaves room for them. */
  private join(): void {
    const lean = Math.atan2(this.chest[0] - this.hip[0], this.chest[1] - this.hip[1]);
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      this.shoulders[i] = [this.chest[0] + side * 0.04 * Math.cos(lean) * this.turn, this.chest[1] + 0.022 - side * 0.04 * Math.sin(lean) * this.turn];
      this.hips[i] = [this.hip[0] + side * 0.026 * this.turn, this.hip[1]];
      const arm = reach(this.shoulders[i], this.hands[i], ARM, side);
      const leg = reach(this.hips[i], this.feet[i], LEG, side);
      [this.elbows[i], this.hands[i], this.knees[i]] = [arm.joint, arm.end, leg.joint];
      this.feet[i] = [leg.end[0], Math.max(0, leg.end[1])];
    }
  }

  private face(cue: Cue, sleep: number): void {
    const { dt, sings, struck, height } = cue;
    const steps = Math.max(1, Math.ceil(dt / STEP));
    const pull = (spring: Spring, to: number): number => { for (let i = 0; i < steps; i++) spring.pull(to, dt / steps); return spring.at; };
    // It shuts a little between two syllables, or it would only gape.
    const open = sings < 0.06 ? 0 : clamp(sings * (0.42 + 0.75 * struck));
    this.mouth = { open: clamp(pull(this.at.open, open)), wide: clamp(pull(this.at.wide, 0.5 + 0.45 * height * clamp(sings * 3))) };

    if ((this.blinkIn -= dt) <= 0) [this.blink, this.blinkIn] = [0, this.chance() < 0.2 ? 0.25 : 1.6 + 3.4 * this.chance()];
    const shut = this.blink < 0.14 ? Math.sin((Math.PI * this.blink) / 0.14) : 0;
    // High notes that last are sung with eyes half closed. After waking up they are wide open.
    const feeling = clamp(sings * 1.2 - 0.5) * clamp(height + 0.2) * (1 - struck) * 0.75;
    this.eyes.open = clamp((1 - shut) * (1 - feeling) * (1 - sleep) * (this.woke < 1 ? 1.15 : 1), 0, 1.15);
    if ((this.glanceIn -= dt) <= 0) {
      const r = this.chance();
      // At us, at one of its hands, or into the wings.
      const hand = this.hands[r < 0.3 ? 0 : 1];
      this.glance = r < 0.45 ? [0, 0] : r < 0.75 ? [clamp((hand[0] - this.head[0]) * 6, -1, 1), clamp((hand[1] - this.head[1]) * 6, -1, 1)] : [this.chance() * 2 - 1, this.chance() - 0.4];
      this.glanceIn = 0.5 + 2 * this.chance();
    }
    this.eyes.x = pull(this.at.lookX, this.glance[0] * (1 - sings * 0.6));
    this.eyes.y = pull(this.at.lookY, mix(this.glance[1], height * 0.7, clamp(sings)));
    this.brow = pull(this.at.brow, sings * (0.35 + 0.65 * height) + (this.woke < 1 ? 0.8 : 0) + 0.5 * cue.struck * sings);
  }
}
