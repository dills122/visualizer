import { MUSIC_FIT, type Genre } from './music/fit';
import type { MusicState } from './music/tracker';
import { PALETTES } from './render/palette';

export interface Change {
  scene: string;
  /** Seconds to blend over. */
  blend: number;
  /** Index into PALETTES. */
  palette: number;
}

/** What the director needs to know about a scene. */
export interface Listing {
  name: string;
  /** Scenes of one group look alike, so they are kept apart. */
  group: string;
  /** Too gentle to answer a drop with. */
  calm?: boolean;
  /** Seconds to let this scene play out its own response before changing on a beat. */
  dropHold?: number;
}

const PHRASE_GAP = 20;
const DROP_GAP = 8;
const DRIFT_GAP = 45;
/** Enough for one more beat even at the slowest tempo we track. */
const RELEASE_WINDOW = 1;

/** Decides when to move to another scene, so that changes land where the music changes. */
export class Director {
  private automatic = true;
  private held: { until: number; beat: number | null; kick: number; snare: number } | null = null;
  private current: string;
  private queue: Listing[] = [];
  private readonly recent: string[];
  private readonly remember: number;
  private genre: Genre | null = null;
  private estimated = false;
  private turn = 0;
  private planned: { normal: string; drop: string } | null = null;
  private palette = 0;
  private since = 0;
  private lastPhrase = 0;
  private lastDrop = 0;
  private chosen: string | null = null;

  constructor(private readonly scenes: readonly Listing[], private readonly random: () => number = Math.random) {
    this.current = scenes[0].name;
    this.recent = [this.current];
    // Even a small catalog needs at least one eligible change on a drop.
    this.remember = Math.max(1, Math.min(10, scenes.filter((s) => !s.calm).length - 1));
    this.queue = this.shuffled().filter((s) => s.name !== this.current);
    this.refill();
  }

  get scene(): string {
    return this.current;
  }

  get auto(): boolean {
    return this.automatic;
  }

  set auto(enabled: boolean) {
    this.automatic = enabled;
    if (!enabled) this.cancelDrop();
  }

  /** Replan the next cut only. Keep the playing scene, musical cue and recent history across songs. */
  setGenre(genre: Genre | null, estimated = false): void {
    if (genre === this.genre && estimated === this.estimated) return;
    this.genre = genre;
    this.estimated = estimated;
    this.planned = null;
  }

  /** A seek or a new song makes the old cue irrelevant. Keep the scene and its place in the queue. */
  cancelDrop(): void {
    this.held = null;
  }

  /** What an ordinary change would bring, and what a drop would, if that is something else. */
  get upcoming(): string[] {
    return [...new Set([this.next(), this.next(true)])].filter((name) => name !== this.current);
  }

  /** The scene `by` places along from this one, as they are listed. */
  beside(by: number): string {
    const n = this.scenes.length;
    const at = this.scenes.findIndex((s) => s.name === (this.chosen ?? this.current));
    return this.scenes[(((at + by) % n) + n) % n].name;
  }

  choose(scene: string): void {
    this.cancelDrop();
    this.chosen = scene === this.current ? null : scene;
  }

  /** `elapsed` is real time since the last call; `m.dt` is capped for the scenes and runs slow on slow machines. */
  update(m: MusicState, elapsed: number): Change | null {
    this.since += elapsed;
    const newPhrase = m.locked && m.phrase !== this.lastPhrase && m.phraseBeat < 2; // a stall may skip the first beat
    const dropped = m.drop > this.lastDrop + 0.5;
    this.lastPhrase = m.phrase;
    this.lastDrop = m.drop;

    if (this.chosen) return this.change(this.chosen, 1.2);
    if (!this.auto) return null;
    if (this.held) return this.finishDrop(m);
    if (dropped && this.since >= DROP_GAP) {
      const hold = this.scenes.find((s) => s.name === this.current)?.dropHold;
      if (!hold) return this.change(this.next(true), 0.4);
      this.held = { until: this.since + hold, beat: m.locked ? m.beatCount : null, kick: m.kick, snare: m.snare };
      return null;
    }
    if (newPhrase && this.since >= PHRASE_GAP) return this.change(this.next(), 4);
    if (!m.locked && this.since >= DRIFT_GAP) return this.change(this.next(), 6);
    return null;
  }

  /** Wait through the gesture, including the phrase the drop itself starts. A late cut in silence is worse than none. */
  private finishDrop(m: MusicState): Change | null {
    const held = this.held!;
    const late = this.since - held.until;
    if (late > RELEASE_WINDOW) {
      this.cancelDrop();
      return null;
    }
    const accent = m.locked
      ? held.beat !== null && m.beatCount > held.beat && m.beatPhase < 0.25 && m.beatPulse > 0.1
      : m.kick > held.kick + 0.25 || m.snare > held.snare + 0.25;
    held.beat = m.locked ? m.beatCount : null;
    held.kick = m.kick;
    held.snare = m.snare;
    if (late < 0 || !accent) return null;
    this.cancelDrop();
    return this.change(this.next(true), 0.4);
  }

  /** Stage.prepare polls for both possibilities. Draw once so a poll cannot change the winner. */
  private next(atDrop = false): string {
    if (!this.planned) {
      const normal = this.pick(false);
      this.planned = { normal: normal.name, drop: normal.calm ? this.pick(true).name : normal.name };
    }
    return atDrop ? this.planned.drop : this.planned.normal;
  }

  private pick(drop: boolean): Listing {
    const eligible = (s: Listing) => !this.recent.includes(s.name) && !(drop && s.calm);
    // A tiny catalog may have no other scene that can answer a drop.
    const ordinary = () => this.queue.find(eligible) ?? this.scenes.find((s) => s.name === this.current)!;
    const genre = this.genre;
    if (!genre || (this.estimated && this.turn === 1)) return ordinary();

    const group = this.scenes.find((s) => s.name === this.current)?.group;
    const rank = (s: Listing) => MUSIC_FIT[s.name]?.genres.indexOf(genre) ?? -1;
    // Every fourth turn goes looking beyond the suggestions. Use the shuffle for variety there too.
    if (this.turn === 3) {
      const other = (s: Listing) => eligible(s) && rank(s) === -1;
      const fresh = this.queue.find((s) => other(s) && s.group !== group) ?? this.queue.find(other);
      if (fresh) return fresh;
      const rest = this.scenes.filter(other);
      return rest.length ? rest[Math.floor(this.random() * rest.length)] : ordinary();
    }

    const matches = this.scenes.filter((s) => eligible(s) && rank(s) >= 0);
    if (!matches.length) return ordinary();
    const apart = matches.filter((s) => s.group !== group);
    const choices = apart.length ? apart : matches;
    const weight = (s: Listing) => [6, 3, 1][rank(s)];
    let ticket = this.random() * choices.reduce((total, s) => total + weight(s), 0);
    for (const scene of choices) {
      ticket -= weight(scene);
      if (ticket < 0) return scene;
    }
    return choices[choices.length - 1];
  }

  /** Every scene once, in a new order. */
  private shuffled(): Listing[] {
    const left = [...this.scenes];
    const order: Listing[] = [];
    while (left.length > 0) {
      const before = order.at(-1)?.group ?? this.queue.at(-1)?.group;
      const apart = left.filter((s) => s.group !== before);
      const from = apart.length > 0 ? apart : left;
      const pick = from[Math.floor(this.random() * from.length)];
      order.push(pick);
      left.splice(left.indexOf(pick), 1);
    }
    return order;
  }

  /** Keep a drop candidate on hand. Repeated drops can leave calm scenes waiting across cycles. */
  private refill(): void {
    if (!this.queue.some((s) => !this.recent.includes(s.name) && !s.calm)) {
      const more = this.shuffled();
      const last = this.queue.at(-1)?.name ?? this.current;
      if (more[0].name === last) more.push(more.shift()!);
      const waiting = new Set(this.queue.map((s) => s.name));
      this.queue.push(...more.filter((s) => !waiting.has(s.name)));
    }
  }

  private change(scene: string, blend: number): Change | null {
    if (scene === this.current) return null;
    if (!this.chosen && this.genre) this.turn = (this.turn + 1) % 4;
    this.planned = null;
    this.current = scene;
    this.recent.unshift(scene);
    if (this.recent.length > this.remember) this.recent.pop();
    const shown = this.queue.findIndex((s) => s.name === scene);
    if (shown >= 0) this.queue.splice(shown, 1);
    this.refill();
    this.chosen = null;
    this.since = 0;
    this.palette = (this.palette + 1) % PALETTES.length;
    return { scene, blend, palette: this.palette };
  }
}
