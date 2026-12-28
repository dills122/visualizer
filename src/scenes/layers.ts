/** What can lie behind, and what in front. Each listens to a part of the sound of its own. */
export interface Back { tunnel: number; sheet: number; rows: number }
export interface Front { star: number; rings: number; sparks: number }
export const LAYERS = ['tunnel', 'sheet', 'rows', 'star', 'rings', 'sparks'] as const;

export interface Arrangement {
  name: string;
  back: Back;
  front: Front;
  /** How strongly each of the two pushes the past of the other about. */
  push: [back: number, front: number];
  /** How far each moves outward and turns with every frame. Below zero is inward and the other way. */
  out: [back: number, front: number];
  turn: [back: number, front: number];
  /** How many wings the voice has. */
  wings: number;
}

const no = { tunnel: 0, sheet: 0, rows: 0, star: 0, rings: 0, sparks: 0 };
const back = (b: Partial<Back>): Back => ({ tunnel: no.tunnel, sheet: no.sheet, rows: no.rows, ...b });
const front = (f: Partial<Front>): Front => ({ star: no.star, rings: no.rings, sparks: no.sparks, ...f });

/** One follows another at every phrase. */
export const ARRANGEMENTS: Arrangement[] = [
  { name: 'comet', back: back({ tunnel: 1 }), front: front({ star: 1, sparks: 0.6 }), push: [0.7, 0.8], out: [0.7, 1], turn: [0.3, -0.4], wings: 6 },
  { name: 'trampoline', back: back({ sheet: 1 }), front: front({ rings: 1 }), push: [1, 0.6], out: [0.35, 0.5], turn: [0, 0.8], wings: 4 },
  { name: 'city', back: back({ rows: 1 }), front: front({ sparks: 1, star: 0.35 }), push: [0.4, 1], out: [0.8, 1.2], turn: [0, 0.2], wings: 6 },
  { name: 'bore', back: back({ tunnel: 1, rows: 0.35 }), front: front({ rings: 1 }), push: [1, 0.8], out: [1, -0.6], turn: [-0.5, 1], wings: 5 },
  { name: 'net', back: back({ sheet: 1, tunnel: 0.3 }), front: front({ star: 1 }), push: [0.6, 1], out: [0.4, 0.9], turn: [0.2, -0.9], wings: 5 },
  { name: 'fireworks', back: back({ rows: 0.8 }), front: front({ rings: 0.8, sparks: 1 }), push: [0.8, 0.7], out: [-0.5, 1.3], turn: [0.6, -0.3], wings: 6 },
];

/** Where a setting rests, how far and how slowly it sways from there, and how far what it listens to throws it. */
export interface DialOptions { rest: number; sway: number; every: number; jump: number }

/** A setting that is never still: moved by a slow wave, and thrown by one part of the sound. */
export class Dial {
  private at = 0;
  private thrown = 0;
  private readonly options: DialOptions;

  constructor(options: DialOptions) {
    this.options = options;
  }

  /** `heard` is 0..1. */
  move(heard: number, dt: number): number {
    const { rest, sway, every, jump } = this.options;
    this.at = (this.at + dt / every) % 1;
    this.thrown += (heard - this.thrown) * (1 - Math.exp(-dt / (heard > this.thrown ? 0.06 : 0.45)));
    return rest + sway * Math.sin(this.at * Math.PI * 2) + jump * this.thrown;
  }
}

const third = 1 / Math.sqrt(3);
const signs = [-1, 1];

/** The ways to the faces and the corners of a cube: fourteen, spread evenly. */
export const SPIKES: [x: number, y: number, z: number][] = [
  ...signs.flatMap((s) => [[s, 0, 0], [0, s, 0], [0, 0, s]] as [number, number, number][]),
  ...signs.flatMap((x) => signs.flatMap((y) => signs.map((z) => [x * third, y * third, z * third] as [number, number, number]))),
];
