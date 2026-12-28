export type Way = [x: number, y: number, z: number];

export interface Spark { kick: number; drop: number; level: number }

const unit = (v: Way): Way => {
  const r = Math.hypot(...v) || 1;
  return [v[0] / r, v[1] / r, v[2] / r];
};

/**
 * Where the filaments of a plasma globe meet the glass. They push each other away, climb because they are hot, wander,
 * and rush to wherever the glass is touched, which every kick does somewhere new. Directions from the middle, y up,
 * z toward the eye.
 */
export class Arcs {
  readonly ends: Way[];
  /** The same a moment ago. A filament leaves the middle toward this, and so bends. */
  readonly trails: Way[];
  /** 0..1, how bright each burns. */
  readonly strength: number[];
  touch: Way = [0.5, 0.2, 0.84];
  /** 1 as the glass is touched, then fading. */
  held = 0;
  private readonly speed: Way[];
  private time = 0;
  private touches = 0;
  private lastKick = 0;

  constructor(count: number) {
    const golden = Math.PI * (3 - Math.sqrt(5));
    this.ends = Array.from({ length: count }, (_, i) => {
      const y = 1 - (2 * (i + 0.5)) / count;
      const r = Math.sqrt(1 - y * y);
      return [Math.cos(i * golden) * r, y, Math.sin(i * golden) * r];
    });
    this.trails = this.ends.map((e) => [...e]);
    this.speed = this.ends.map(() => [0, 0, 0]);
    this.strength = this.ends.map(() => 1);
  }

  step(dt: number, { kick, drop, level }: Spark): void {
    this.time = (this.time + dt * (0.5 + 0.4 * level)) % (Math.PI * 20);
    if (kick > this.lastKick + 0.25 && this.held < 0.45) {
      const a = this.touches * 2.39996 + 0.6;
      const r = 0.45 + 0.4 * ((this.touches * 0.618) % 1);
      this.touch = [Math.cos(a) * r, Math.sin(a) * r, Math.sqrt(1 - r * r)];
      this.held = kick;
      this.touches++;
    }
    this.lastKick = kick;
    this.held *= Math.exp(-dt / 0.45);

    const many = this.ends.length;
    this.ends.forEach((e, i) => {
      const push: Way = [0, 0.5, 0];
      for (let j = 0; j < many; j++) {
        if (j === i) continue;
        const o = this.ends[j];
        const [dx, dy, dz] = [e[0] - o[0], e[1] - o[1], e[2] - o[2]];
        const near = 1 / (dx * dx + dy * dy + dz * dz + 0.02);
        // Those that share a touch may crowd.
        const force = near * near * 0.11 * (1 - 0.85 * this.held);
        push[0] += dx * force;
        push[1] += dy * force;
        push[2] += dz * force;
      }
      const t = this.time + i * 7.3;
      push[0] += Math.sin(t * 1.3) * 1.1;
      push[1] += Math.sin(t * 0.9 + 2) * 1.1;
      push[2] += Math.cos(t * 1.1 + 4) * 1.1;
      // Only those already on that side are caught by a touch.
      const facing = e[0] * this.touch[0] + e[1] * this.touch[1] + e[2] * this.touch[2];
      const pull = this.held * Math.max(0, facing + 0.35) * 26;
      const v = this.speed[i];
      const drag = Math.exp(-dt * 3.5);
      for (let k = 0; k < 3; k++) v[k] = (v[k] + (Math.min(12, Math.max(-12, push[k])) + (this.touch[k] - e[k]) * pull) * dt) * drag;
      const moved = unit([e[0] + v[0] * dt, e[1] + v[1] * dt, e[2] + v[2] * dt]);
      e.splice(0, 3, ...moved);
      const trail = this.trails[i];
      const ease = 1 - Math.exp(-dt / 0.22);
      for (let k = 0; k < 3; k++) trail[k] += (e[k] - trail[k]) * ease;
      // Never quite through the middle, where a direction means nothing.
      const long = Math.hypot(...trail);
      if (long < 0.55) for (let k = 0; k < 3; k++) trail[k] = e[k];
      const wanted = Math.min(1, 0.45 + 0.35 * Math.sin(t * 0.7) + this.held * Math.max(0, facing) + drop);
      this.strength[i] += (Math.max(0.12, wanted) - this.strength[i]) * (1 - Math.exp(-dt / 0.15));
    });
  }
}
