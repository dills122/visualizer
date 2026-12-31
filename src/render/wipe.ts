import { Vector2 } from 'three/webgpu';
import type { Scene, SceneExit } from '../scenes/scene';
import { If, abs, atan, cos, dot, exp, float, floor, fract, hash, length, max, min, mix, mx_noise_float, sin, smoothstep, square, uniform, uv, vec2, vec3 } from './tsl';
import type { Node } from './tsl';
import type { MusicUniforms } from './uniforms';

const kinds = {
  cloud: 0, ring: 1, wave: 2, crystal: 3, spiral: 4, sunset: 5, gate: 6, curtain: 7,
} satisfies Record<SceneExit['kind'] | 'cloud', number>;

type Edge = (distance: Node, shine: Node, tint?: Node) => void;

/** All the exits share the stage's two texture reads. Only one branch runs per frame. */
export class Wipe {
  private readonly kind = uniform(kinds.cloud);
  private readonly width = uniform(0.045);
  private readonly pool = uniform(new Vector2());
  private readonly gate = uniform(new Vector2());
  private readonly stripes = uniform(new Vector2());
  private readonly horizon = uniform(0);
  private readonly angle = uniform(0);

  update(scene: Scene, progress: number, seconds: number): void {
    // Follow the spinning crystal. All other exits keep their opening pose.
    if (progress !== 0 && this.kind.value !== kinds.crystal) return;
    const exit = scene.exit;
    if (progress === 0) {
      this.kind.value = kinds[exit?.kind ?? 'cloud'];
      this.width.value = Math.min(0.12, Math.max(0.045, 0.052 / seconds));
      if (exit?.kind === 'sunset') {
        this.horizon.value = exit.y;
        this.stripes.value.set(exit.stripes, exit.phase);
      }
      if (exit?.kind === 'gate') {
        this.gate.value.set(exit.x, exit.y);
        this.angle.value = exit.angle;
      }
      if (exit?.kind === 'curtain') this.horizon.value = exit.shore;
      if (exit?.kind === 'ring') this.pool.value.set(exit.y, exit.squash);
    }
    if (exit?.kind === 'spiral' || exit?.kind === 'crystal') this.angle.value = exit.angle;
  }

  mix(colour: Node, next: Node, t: Node, u: MusicUniforms, seed: Node): void {
    const w = this.width;
    // Quick changes need a wider blend, but keep individual filaments fine.
    const filament = w.min(0.055);
    const moving = smoothstep(0.45, 1, u.motion);
    const fade = smoothstep(0, 0.12, t).mul(smoothstep(0.75, 1, t).oneMinus());
    const edge: Edge = (distance, shine, tint = u.palette(0.8)) => {
      const light = tint.mul(u.beat.mul(0.22).add(0.58));
      const inside = smoothstep(w.negate(), w, distance).oneMinus();
      colour.assign(mix(colour, next, mix(t, inside, moving)));
      colour.addAssign(light.mul(shine).mul(fade).mul(moving));
    };
    const p = uv().sub(0.5).mul(vec2(u.aspect, -1));
    const corner = length(vec2(u.aspect, 1)).mul(0.5);
    const radius = (limit: Node) => mix(w.negate(), limit.add(w), t);

    If(this.kind.equal(kinds.ring), () => {
      // A final ripple opens out from the pool, with a narrow crest and its wake.
      const pool = this.pool;
      const squash = mix(pool.y, 1, smoothstep(0, 0.75, t));
      const at = uv().sub(vec2(0.5, pool.x)).mul(vec2(u.aspect, float(1).div(squash)));
      const far = length(vec2(u.aspect.mul(0.5), pool.x.max(pool.x.oneMinus())));
      const distance = length(at).sub(radius(far)).toVar();
      const d = square(distance.div(w));
      edge(distance, exp(d.mul(-58)).add(exp(d.mul(-4)).mul(0.22)));
    }).ElseIf(this.kind.equal(kinds.wave), () => {
      // The two halves of Scope part along the sound. The outer strings trail behind.
      const x = uv().x;
      const phase = x.mul(9).sub(t.mul(5)).toVar();
      const bend = sin(phase).mul(0.044).add(sin(phase.mul(2.2).add(t.mul(7))).mul(0.018));
      const opened = sin(t.mul(Math.PI));
      const signal = u.wave(x).mul(0.012).add(bend).mul(opened);
      const bow = sin(x.mul(Math.PI)).sub(0.52).mul(u.heardSoftly(0.1, x.mul(0.38)).mul(0.08).add(0.2));
      const distance = abs(p.y.sub(signal)).sub(bow.mul(opened)).sub(radius(float(0.5))).toVar();
      const d = distance.div(filament).toVar();
      const gap = sin(phase.mul(1.6)).mul(0.35).add(0.57).mul(fade).add(0.08);
      const echo = exp(square(d.sub(gap)).mul(-115)).mul(0.52)
        .add(exp(square(d.sub(gap.mul(2))).mul(-135)).mul(0.28))
        .add(exp(square(d.sub(gap.mul(3))).mul(-165)).mul(0.16));
      const strings = mix(u.palette(0.52), u.palette(0.93), smoothstep(-0.5, 0.5, sin(phase)));
      edge(distance, exp(square(d).mul(-110)).add(exp(square(d).mul(-1.6)).mul(0.14)));
      colour.addAssign(strings.mul(echo).mul(moving).mul(fade));
    }).ElseIf(this.kind.equal(kinds.crystal), () => {
      // Fold onto the nearest of the crystal's six spokes. Short side branches
      // run at sixty degrees to the spine, as on Frost's growth grid.
      const a = this.angle;
      const q = abs(vec2(dot(p, vec2(cos(a), sin(a))), dot(p, vec2(sin(a).negate(), cos(a))))).toVar();
      const h = Math.sqrt(3) / 2;
      const along = max(q.x, q.x.mul(0.5).add(q.y.mul(h)));
      const across = min(q.y, abs(q.x.mul(h).sub(q.y.mul(0.5))));
      const root = along.sub(across.div(Math.sqrt(3))).mul(10);
      const rib = abs(fract(root.add(0.5)).sub(0.5));
      const branch = across.mul(1.7).add(rib.mul(0.32));
      const arm = along.add(min(across.mul(4.1), branch));
      const distance = mix(arm, length(p), smoothstep(0.43, 0.98, t)).sub(radius(corner)).toVar();
      const d = distance.div(filament).toVar();
      const bevel = exp(square(d.add(0.6)).mul(-50)).mul(0.55);
      const shine = exp(square(d).mul(-16)).add(exp(square(d).mul(-0.8)).mul(0.21));
      edge(distance, shine.mul(mix(0.75, 1.6, rib)));
      colour.addAssign(u.palette(0.49).mul(bevel).mul(fade).mul(moving));
    }).ElseIf(this.kind.equal(kinds.spiral), () => {
      // Three streams unwind from Swarm's orbit. Bright grains are the last to go.
      const r = length(p).div(corner).toVar();
      const turn = atan(p.y, p.x.add(0.00001)).sub(this.angle).sub(r.mul(3.25));
      const arm = cos(turn.mul(3).add(sin(r.mul(17)).mul(0.26))).mul(0.5).add(0.5);
      const trail = arm.mul(smoothstep(0, 0.32, r)).mul(0.42);
      const grains = dot(colour, vec3(0.2, 0.55, 0.25)).min(1);
      const distance = r.mul(0.58).add(trail).add(grains.mul(0.11).mul(fade)).sub(radius(float(1))).toVar();
      const d = distance.div(w).toVar();
      // Spots drift outwards in the wake, with a different center in each cell.
      const field = p.mul(t.mul(-58).add(195)).add(1200).toVar();
      const id = dot(floor(field), vec2(1, 4096));
      const luck = hash(id).toVar();
      const center = vec2(fract(luck.mul(61)), fract(luck.mul(719))).mul(0.6).add(0.2);
      const mote = fract(field).sub(center);
      const dust = exp(dot(mote, mote).mul(-26)).mul(square(luck));
      const sparks = dust.mul(exp(square(d).mul(-0.28))).mul(u.kick.add(1.6));
      edge(distance, exp(square(d).mul(-1.65)).mul(0.22).add(sparks));
    }).ElseIf(this.kind.equal(kinds.sunset), () => {
      this.sunset(u, radius(float(1)), edge);
    }).ElseIf(this.kind.equal(kinds.gate), () => {
      this.throughGate(u, t, edge);
    }).ElseIf(this.kind.equal(kinds.curtain), () => {
      this.curtain(u, t, radius(float(1)), edge);
    }).Else(() => {
      // Other scenes soak in through a cloudy edge, brightest parts first.
      const q = uv().mul(vec2(u.aspect, 1)).mul(2.2);
      const cloud = mx_noise_float(vec3(q, seed)).add(mx_noise_float(vec3(q.mul(2.7), seed)).mul(0.5));
      const lead = cloud.mul(0.35).add(0.5).add(dot(next, vec3(0.2, 0.5, 0.1)).min(1).mul(0.25)).clamp(0, 1);
      const front = t.mul(1.5).sub(0.25);
      const k = smoothstep(front.add(0.25), front.sub(0.25), lead.oneMinus());
      colour.assign(mix(colour, next, k));
    });
  }

  /** Widen the gaps in Range's sun, one strip of the spectrum per slat. */
  private sunset(u: MusicUniforms, front: Node, edge: Edge): void {
    const row = uv().y.mul(this.stripes.x).add(this.stripes.y);
    const slat = smoothstep(0.1, 0.42, abs(fract(row).sub(0.5)));
    const pitch = floor(row).sub(this.stripes.y).div(this.stripes.x).clamp(0, 1);
    const sound = u.heardSoftly(pitch, 0);
    const p = uv().sub(vec2(0.5, this.horizon)).mul(vec2(u.aspect, 1));
    const far = length(vec2(u.aspect.mul(0.5), this.horizon.oneMinus()));
    const reach = length(p).div(far);
    const when = reach.mul(0.8).add(slat.mul(0.2)).sub(sound.mul(0.1).mul(reach));
    const d = when.sub(front).toVar();
    const rim = exp(square(d.div(this.width.min(0.06))).mul(-7));
    const glint = rim.mul(sound.mul(0.92).add(0.52)).mul(slat.mul(-0.55).add(1));
    edge(d, glint, u.palette(pitch.mul(0.32).add(0.61)));
  }

  /** Fly through Rails' paired octagons. The bank eases away as the rim passes the camera. */
  private throughGate(u: MusicUniforms, t: Node, edge: Edge): void {
    const centre = mix(this.gate, vec2(0.5), smoothstep(0.15, 0.85, t));
    const at = uv().sub(centre).mul(vec2(u.aspect, -1));
    const a = this.angle.mul(t.oneMinus());
    const p = abs(vec2(dot(at, vec2(cos(a), sin(a))), dot(at, vec2(sin(a).negate(), cos(a))))).toVar();
    const octagon = (v: Node) => max(max(v.x, v.y), v.x.add(v.y).mul(Math.SQRT1_2));
    const far = octagon(vec2(u.aspect, 1)).mul(0.5);
    const open = mix(this.width.negate(), far.add(this.width), t.mul(t.mul(0.42).add(0.58))).toVar();
    const d = octagon(p).sub(open).toVar();
    const lip = d.div(this.width.min(0.055));
    const echo = d.sub(open.mul(0.12));
    const rim = exp(square(lip).mul(-45)).add(exp(square(lip).mul(-2)).mul(0.24));
    const rail = exp(square(echo).mul(-45000)).mul(0.66);
    const tip = abs(p.x.sub(open.mul(0.72)).sub(p.y));
    const chevron = exp(square(tip).mul(-9200)).mul(smoothstep(0.015, 0.06, open.sub(p.x)));
    const metal = mix(u.palette(0.59), u.palette(0.95), smoothstep(-0.015, 0.012, d.negate()));
    edge(d, rim.mul(1.35).add(rail).add(chevron.mul(u.beat.add(0.85))), metal);
  }

  /** A curtain of light sweeps across the sky, mirrored in the rippling water. */
  private curtain(u: MusicUniforms, t: Node, front: Node, edge: Edge): void {
    const sweep = sin(t.mul(Math.PI));
    const y = uv().y.sub(this.horizon);
    const depth = y.max(0);
    const wave = sin(depth.mul(145).sub(t.mul(11))).mul(sin(uv().x.mul(21).add(depth.mul(38))));
    const x = uv().x.add(wave.mul(depth).mul(0.09).mul(sweep));
    const h = abs(y);
    const fold = sin(h.mul(7.6).add(t.mul(4))).mul(0.089).add(h.mul(0.18)).sub(0.05);
    const rays = sin(x.mul(97).add(t.mul(3))).mul(sin(x.mul(223))).mul(0.5).add(0.5);
    const tune = u.sungSmoothly(h.mul(1.75));
    const lift = tune.y.sub(0.5).mul(tune.x).mul(0.052);
    const d = x.add(fold.add(lift).mul(sweep)).sub(front).toVar();
    const sheet = exp(square(d.mul(6.5)).negate()).mul(rays).mul(tune.x.mul(0.48).add(0.49));
    const foot = exp(square(d.mul(33)).negate()).mul(0.85);
    const tint = mix(vec3(0.41, 0.19, 1), vec3(0.08, 1, 0.68), smoothstep(-0.08, 0.04, d));
    const light = mix(tint, u.palette(0.74), 0.32);
    edge(d.mul(sweep.mul(-0.45).add(1)), sheet.add(foot).mul(depth.mul(-1.75).add(1)), light);
  }
}
