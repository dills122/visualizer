import { Pieces } from './pieces';

/** Half the size of the space it floats in. */
export const ROOM = { x: 1.75, y: 0.98, z: 0.9 };
/** Ball, ring, two drops circling each other, a wave, and a twisted cord. */
export const FORMS = 5;

export interface Stir { kick: number; drop: number; bass: number; form: number; pace: number }

const { STEP } = Pieces;

/**
 * A litre of liquid metal with no weight. It draws itself into whatever form is asked of it, shivers with each kick,
 * and at a drop flies apart into beads, which hang for a moment and run back together.
 */
export class Quicksilver extends Pieces {
  time = 0;
  /** 0 when gathered, 1 just after flying apart. */
  loose = 0;
  private owed = 0;
  private lastDrop = 0;
  private lastKick = 0;
  private knocks = 0;
  private burst = 0;
  private knock = 0;

  constructor(count: number) {
    super(count, 0.95);
    const golden = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < count; i++) {
      const y = 1 - (2 * ((i * 0.618034) % 1));
      const side = Math.sqrt(1 - y * y);
      const r = 0.6 * Math.cbrt((i + 0.5) / count);
      this.at.set([Math.cos(i * golden) * side * r, y * r, Math.sin(i * golden) * side * r], i * 3);
    }
  }

  step(dt: number, stir: Stir): void {
    if (stir.drop > this.lastDrop + 0.3) {
      this.loose = 1;
      this.burst = 1;
    }
    this.lastDrop = stir.drop;
    if (stir.kick > this.lastKick + 0.25) {
      this.knock = stir.kick;
      this.knocks++;
    }
    this.lastKick = stir.kick;
    this.owed = Math.min(this.owed + dt * stir.pace, STEP * 5);
    while (this.owed >= STEP) {
      this.owed -= STEP;
      this.advance(stir);
    }
  }

  /** Nothing sticks while it flies: then it would all come away in one lump. */
  protected override alike(): number {
    return 1 - 0.96 * Math.min(1, this.loose * 2.2);
  }

  private advance({ bass, form }: Stir): void {
    const { at, speed, flow, count } = this;
    this.time = (this.time + STEP * (1 - 0.6 * this.loose)) % (Math.PI * 200);
    this.loose *= Math.exp(-STEP / 1.35);
    this.mingle(0.05, 0.07);
    const t = this.time;
    // Each knock comes from another side.
    const a = this.knocks * 2.39996;
    const from = [Math.cos(a) * 0.8, Math.sin(a * 1.7) * 0.6, Math.sin(a) * 0.8];
    const hold = (1 - Math.min(1, this.loose * 1.25)) ** 2;
    const drag = Math.exp(-STEP * (1.6 + 1.2 * this.loose));
    const which = ((Math.floor(form) % FORMS) + FORMS) % FORMS;
    for (let i = 0; i < count; i++) {
      const [x, y, z] = [at[i * 3], at[i * 3 + 1], at[i * 3 + 2]];
      const [gx, gy, gz] = goal(which, t, i / count, x, y, z);
      const pull = 7.5 * hold;
      let ax = (gx - x) * pull;
      let ay = (gy - y) * pull;
      let az = (gz - z) * pull;
      const r = Math.hypot(x, y, z) + 0.05;
      if (this.knock > 0) {
        // One side is struck; the other bulges.
        const side = (x * from[0] + y * from[1] + z * from[2]) / r;
        const blow = this.knock * (0.35 + 0.65 * side * side) * 13 * (1 - this.loose);
        ax += (x / r) * blow * side;
        ay += (y / r) * blow * side;
        az += (z / r) * blow * side;
      }
      // The bass keeps it swelling and flattening.
      const swell = bass * 1.7 * hold * Math.sin(t * 3.1);
      ax += x * swell;
      ay -= y * swell * 1.4;
      az += z * swell;
      // A slow turn, quicker in the middle, so that light runs over it.
      ax += -z * 1.1 * hold;
      az += x * 1.1 * hold;
      if (this.burst > 0) {
        // Every which way, and only partly outward, or a long form would all be thrown to its two ends.
        const [luck, up, turn] = [12.9898, 78.233, 37.719].map((k) => Math.abs(Math.sin(i * k + 1) * 43758.5453) % 1);
        const side = Math.sqrt(1 - (up * 2 - 1) ** 2);
        const blast = (1.4 + 3 * luck * luck) / STEP;
        ax += ((x / r) * 0.35 + Math.cos(turn * 6.283) * side) * blast * 1.45;
        ay += ((y / r) * 0.35 + up * 2 - 1) * blast;
        az += ((z / r) * 0.35 + Math.sin(turn * 6.283) * side) * blast * 0.7;
      }
      speed[i * 3] = speed[i * 3] * drag + flow[i * 3] + ax * STEP;
      speed[i * 3 + 1] = speed[i * 3 + 1] * drag + flow[i * 3 + 1] + ay * STEP;
      speed[i * 3 + 2] = speed[i * 3 + 2] * drag + flow[i * 3 + 2] + az * STEP;
    }
    this.burst = 0;
    this.knock = 0;
    this.move(6, (i) => {
      const edge = 0.06;
      [ROOM.x, ROOM.y, ROOM.z].forEach((wall, k) => {
        const v = at[i * 3 + k];
        const over = Math.abs(v) - (wall - edge);
        // Thrown back a little from the walls, so that nothing spreads out along them.
        if (over > 0) at[i * 3 + k] = Math.sign(v) * Math.max(0, wall - edge - over * 1.5);
      });
    });
  }
}

/** Where a piece at x, y, z wants to be, for each form. Only the skeleton: its own pressure gives it thickness. */
function goal(form: number, t: number, share: number, x: number, y: number, z: number): [number, number, number] {
  if (form === 1) {
    // The nearest place on a tilted, tumbling ring.
    const [c, s] = [Math.cos(t * 0.5) * 0.8, Math.sin(t * 0.37) * 0.8];
    const n = [s, Math.sqrt(Math.max(0.05, 1 - c * c * 0.6 - s * s)), c * 0.775];
    const long = Math.hypot(...n);
    const off = (x * n[0] + y * n[1] + z * n[2]) / long;
    const [px, py, pz] = [x - (off * n[0]) / long, y - (off * n[1]) / long, z - (off * n[2]) / long];
    const r = Math.hypot(px, py, pz) + 1e-3;
    return [(px / r) * 0.74, (py / r) * 0.74, (pz / r) * 0.74];
  }
  if (form === 2) {
    const [cx, cy, cz] = [Math.cos(t * 0.9) * 0.72, Math.sin(t * 0.53) * 0.24, Math.sin(t * 0.9) * 0.5];
    const near = x * cx + y * cy + z * cz > 0 ? 1 : -1;
    return [cx * near, cy * near, cz * near];
  }
  if (form === 3) {
    const wide = Math.min(1.5, Math.max(-1.5, x * 1.12 + (share - 0.5) * 0.35));
    return [wide, Math.sin(wide * 3.4 - t * 2.1) * 0.36, Math.cos(wide * 2.1 - t * 1.3) * 0.2];
  }
  if (form === 4) {
    const wide = Math.min(1.3, Math.max(-1.3, x * 1.1 + (share - 0.5) * 0.35));
    const a = wide * 3 + t * 1.5 + ((share * 997) % 1 > 0.5 ? Math.PI : 0);
    return [wide, Math.sin(a) * 0.42, Math.cos(a) * 0.42];
  }
  return [0.12 * Math.sin(t * 0.4), 0.06 * Math.sin(t * 0.6), 0];
}
