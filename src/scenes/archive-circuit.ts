import type { Tower } from './skyline';

export type Channel = 'bass' | 'drums' | 'melody' | 'mid';
interface Point { x: number; z: number }
export type Trace = readonly Point[];

export interface Link {
  a: Tower;
  b: Tower;
  diagonal: boolean;
  path: Trace;
  relay: Trace;
  channel: Channel;
  reverse: boolean;
  /** In beats. Light the first trace, pause at the receiver and continue along the next trace. */
  progress: number;
  destination: Tower;
  strength: number;
}

function connect(a: Tower, b: Tower): Link {
  const dx = b.district % 5 - a.district % 5;
  const dz = Math.floor(b.district / 5) - Math.floor(a.district / 5);
  const diagonal = dx !== 0 && dz !== 0;
  const bend = (a.district % 2 ? 1 : -1) * 0.95;
  // Shortcuts start and finish at 45 degrees. Keep the same number of segments
  // on every route so a moving signal can relay in either direction in one batch.
  const path = diagonal ? [
    a,
    { x: a.x + dx * 1.65, z: a.z + 1.65 },
    { x: a.x + dx * 3.8, z: a.z + 2.65 },
    { x: b.x - dx * 2.65, z: b.z - 3.8 },
    { x: b.x - dx * 1.65, z: b.z - 1.65 },
    b,
  ] : [
    a,
    { x: a.x + dx * 2, z: a.z + dz * 2 },
    { x: a.x + dx * 3 + dz * bend, z: a.z + dz * 3 + dx * bend },
    { x: b.x - dx * 3 + dz * bend, z: b.z - dz * 3 + dx * bend },
    { x: b.x - dx * 2, z: b.z - dz * 2 },
    b,
  ];
  return { a, b, diagonal, path, relay: path, channel: 'bass', reverse: false, progress: END, destination: b, strength: 0 };
}

export const RECEIVE = 1;
export const RELAY = 1.6;
export const ARRIVE = 2.85;
export const END = 3.45;

/** Each signal keeps its two traces until it finishes, even if the second carries another beat. */
export class ArchiveCircuit {
  readonly hubs: Tower[];
  readonly links: Link[] = [];
  private readonly exits: Link[][] = Array.from({ length: 25 }, () => []);
  readonly landed = new Uint8Array(25);
  readonly channels = new Array<Channel>(25).fill('mid');
  readonly energy = new Float32Array(25);

  constructor(towers: Tower[]) {
    this.hubs = towers.filter((t) => t.kind === 'transmitter').sort((a, b) => a.district - b.district);
    for (const hub of this.hubs) {
      const d = hub.district;
      if (d % 5 < 4) this.wire(d, d + 1);
      if (d < 20) this.wire(d, d + 5);
    }
    // Four spokes from the centre. Each can turn and continue to the outer ring.
    for (const [a, b] of [[6, 12], [8, 12], [12, 16], [12, 18], [2, 6], [8, 14], [10, 16], [18, 22]]) {
      this.wire(a, b);
    }
  }

  private wire(a: number, b: number): void {
    const link = connect(this.hubs[a], this.hubs[b]);
    this.links.push(link);
    this.exits[a].push(link);
    this.exits[b].push(link);
  }

  private excite(district: number, channel: Channel, strength: number): void {
    if (strength < this.energy[district]) return;
    this.channels[district] = channel;
    this.energy[district] = strength;
  }

  send(from: number, channel: Channel, choice: number, strength: number, branches = 1, route: 'any' | 'diagonal' = 'any'): void {
    const exits = this.exits[from];
    for (let i = 0; i < exits.length && branches > 0; i++) {
      const link = exits[(i + choice) % exits.length];
      if (link.progress < END || (route === 'diagonal' && !link.diagonal)) continue;
      link.reverse = link.b.district === from;
      link.progress = 0;
      link.channel = channel;
      link.strength = strength;
      const via = link.reverse ? link.a : link.b;
      // The relay travels along a neighbouring trace without doubling back.
      const next = this.exits[via.district];
      const exit = (next.indexOf(link) + 1 + choice % (next.length - 1)) % next.length;
      link.relay = next[exit].path;
      link.destination = next[exit].a === via ? next[exit].b : next[exit].a;
      this.excite(from, channel, strength);
      branches--;
    }
  }

  advance(dt: number, period: number, motion: number): void {
    this.landed.fill(0);
    const decay = Math.exp(-dt * 2.3);
    for (let i = 0; i < this.energy.length; i++) this.energy[i] *= decay;
    for (const link of this.links) {
      if (link.progress >= END) continue;
      const prev = link.progress;
      link.progress = Math.min(END, prev + dt * motion / period);
      if (prev < RECEIVE && link.progress >= RECEIVE) {
        const d = (link.reverse ? link.a : link.b).district;
        this.excite(d, link.channel, link.strength);
      }
      if (prev < ARRIVE && link.progress >= ARRIVE) {
        const d = link.destination.district;
        if (link.channel !== 'drums') this.landed[d] = 1;
        this.excite(d, link.channel, link.strength);
      }
    }
  }
}
