import type { FeatureFrame } from '../audio/types';
import { GENRES, type Genre } from './fit';

const [pop, hipHop, electronic, rock, jazz, acoustic, classical, ambient] = GENRES;

/** Map common labels to the same broad choices as the scene picker. Ignore unfamiliar tags. */
const names: [Genre, RegExp][] = [
  [hipHop, /\b(hip *hop|rap|trap|drill|boom bap|grime)\b/],
  [jazz, /\b(jazz|funk|swing|big band|bebop|fusion)\b/],
  [classical, /\b(classical|orchestral?|symphon(y|ic)|opera|chamber|baroque|solo piano)\b/],
  [ambient, /\b(ambient|drone|new age|meditation|chill ?out|soundscape)\b/],
  [rock, /\b(rock|metal|metalcore|deathcore|punk|grunge|hardcore|shoegaze|emo)\b/],
  [acoustic, /\b(acoustic|folk|country|singer songwriter|bluegrass|taiko|americana)\b/],
  [electronic, /\b(electro(nic|nica)?|edm|dance|house|techno|trance|dubstep|drum (and )?bass|dnb|chiptune|industrial|synthwave|breakbeat)\b/],
  [pop, /\b(pop|r ?n? ?b|rhythm (and )?blues|soul|disco)\b/],
  [jazz, /\bblues\b/],
];

// Numeric ID3 content types still turn up in TCON frames, sometimes in parentheses before a name.
const numeric: Record<number, Genre> = {
  0: jazz, 2: acoustic, 3: electronic, 4: pop, 5: jazz, 7: hipHop, 8: jazz, 9: rock, 10: ambient,
  13: pop, 14: pop, 15: hipHop, 17: rock, 18: electronic, 26: ambient, 32: classical, 34: acoustic,
  35: electronic, 38: electronic, 40: rock, 42: pop, 52: electronic, 80: acoustic, 115: acoustic,
};

export function genreOf(tag?: string): Genre | null {
  if (!tag) return null;
  const text = tag.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const exact = GENRES.find((g) => g.toLowerCase() === tag.toLowerCase().trim());
  if (exact) return exact;
  for (const [genre, pattern] of names) if (pattern.test(text)) return genre;
  const code = tag.trim().match(/^(?:\((\d{1,3})\)|(\d{1,3})$)/);
  return code ? numeric[Number(code[1] ?? code[2])] ?? null : null;
}

function empty() {
  return { seconds: 0, level: 0, square: 0, sub: 0, bass: 0, mid: 0, high: 0, lead: 0,
    locked: 0, tempo: 0, kicks: 0, onBeat: 0, snares: 0, hats: 0, notes: 0 };
}

/** A cue for the next rotation, not a permanent label. Ambiguous stretches keep the regular shuffle. */
function estimate(w: ReturnType<typeof empty>): Genre | null {
  const t = w.seconds;
  const kicks = w.kicks / t, snares = w.snares / t, hats = w.hats / t;
  const sub = w.sub / t, bass = w.bass / t, mid = w.mid / t;
  const spread = Math.sqrt(Math.max(0, w.square / t - (w.level / t) ** 2));
  const tempo = w.locked ? w.tempo / w.locked : 0;

  if (w.locked < t * 0.3) {
    if (kicks + snares > 1.25 || (spread < 0.025 && w.notes < 3)) return null;
    if (kicks + snares < 0.3 && hats < 0.5 && spread > 0.13 && w.level < t * 0.52 && w.notes >= 3) return classical;
    if (snares < 0.2 && spread < 0.24 && sub < 0.18) return ambient;
    if (w.lead > t * 0.24 && sub < 0.16 && w.notes > t) return acoustic;
    return null;
  }

  // A sparse kick under busy hats, or deep sub-bass and a much slower backbeat.
  if (kicks > 0.3 && kicks < 2 && hats > 2.5 && sub > 0.14 && (tempo < 112 || mid < 0.38) &&
    (sub > 1.5 * bass || (hats > 4.5 && mid < 0.4 && w.onBeat < w.kicks * 0.65))) return hipHop;
  if (kicks > 2 && snares > 1 && hats < 3 && w.high < t * 0.22 && w.lead < t * 0.22) return acoustic;
  if (kicks > 1.8 && snares > 1 && hats > 2 && bass > sub && spread < 0.21 && tempo > 115) return rock;
  if (kicks < 1.4 && sub < 0.14 && mid > 0.28 && w.high > t * 0.2 && w.lead > t * 0.22) return jazz;
  if (sub < 0.16 && w.lead > t * 0.28 && hats < 2 && snares < 1 && w.notes > t) return acoustic;
  if (w.lead > t * 0.36 && mid > 0.4 && snares >= 0.45 && kicks < 2 && hats < 4.5 && tempo < 118) return pop;
  if (hats >= 4.5 && w.notes >= t * 4 && kicks >= 1) return electronic;
  if (kicks >= 1 && hats >= 1.3 && (w.onBeat >= w.kicks * 0.5 || tempo >= 115 || kicks >= 2.4)) return electronic;
  return null;
}

/** Use the existing analysis frames, independent of display refresh rate. Never store the audio. */
export class GenreListener {
  private window = empty();
  private lastTime: number | null = null;
  private quiet = 0;
  private pending: Genre | null = null;
  private current: Genre | null = null;

  reset(): void {
    this.window = empty();
    this.lastTime = null;
    this.pending = this.current = null;
    this.quiet = 0;
  }

  listen(frames: readonly FeatureFrame[]): Genre | null {
    for (const f of frames) {
      const dt = this.lastTime === null ? 0 : Math.min(0.05, Math.max(0, f.time - this.lastTime));
      this.lastTime = f.time;
      if (f.level < 0.03) {
        if (this.quiet < 5 && this.quiet + dt >= 5) {
          this.current = this.pending = null;
          this.window = empty();
        }
        this.quiet += dt;
        continue;
      }
      this.quiet = 0;
      const w = this.window;
      w.seconds += dt;
      w.level += f.level * dt;
      w.square += f.level * f.level * dt;
      w.mid += f.mid * dt;
      w.high += f.high * dt;
      w.lead += f.lead * dt;
      for (let i = 0; i < 7; i++) w.sub += f.spectrum[i] * dt / 7;
      for (let i = 8; i < 16; i++) w.bass += f.spectrum[i] * dt / 8;
      if (f.kick > 0.35) w.kicks++;
      if (f.snare > 0.35) w.snares++;
      if (f.hat > 0.35) w.hats++;
      if (f.note > 0.35) w.notes++;
      if (f.beat.period > 0 && f.beat.confidence > 0.35) {
        w.locked += dt;
        w.tempo += 60 * dt / f.beat.period;
        const beat = (f.time - f.beat.anchor) / f.beat.period;
        if (f.kick > 0.35 && Math.abs(beat - Math.round(beat)) < 0.14) w.onBeat++;
      }
      if (w.seconds < 10) continue;
      const guess = estimate(w);
      // One short breakdown cannot replace an established style. Two agreeing windows can.
      if (!this.current || this.pending === guess) this.current = guess;
      this.pending = guess;
      this.window = empty();
    }
    return this.current;
  }
}
