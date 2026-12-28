import { NodeMaterial, QuadMesh, Vector2, type WebGPURenderer } from 'three/webgpu';
import { Fn, Break, If, Loop, abs, atan, cos, dot, exp, float, floor, length, log, max, min, mix, mod, select, sin, smoothstep, uniform, uv, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { cycle, turnHue } from '../render/colour';
import { Feedback, afterglow } from '../render/feedback';
import type { Node } from '../render/tsl';
import { Snares } from './drums';
import type { Scene, SceneFactory } from './scene';
import { Tune, singerColour } from './tune';

const TAU = Math.PI * 2;
/** Each world is this much smaller than the one around it. */
const HOLE = 0.16;
const WORLDS = 4;
/** How far each world is turned from the last, in radians, and its colours too, in rounds. */
const TWIST = 0.37;
/** Seconds by which what is sung comes later one world further in. */
const ECHO = 0.35;

/**
 * Fractals in fractals in fractals. Every world is a ring of one kind of fractal; its cells hold Julia sets, whose
 * cells hold another pattern again; and in the middle of the ring is the next world. The fall never ends.
 * What is sung is a bright ring in the lace, wide for high notes and narrow for low ones, with an echo in every world.
 */
export const createNest: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const tune = new Tune();
  const snares = new Snares();
  const rows = quality === 'high' ? 900 : 440;
  const canvas = new Feedback();
  const fresh = uniform(1);
  /** How far into the present world, 0..1, and how many are behind us. */
  const fall = uniform(0);
  const passed = uniform(0);
  /** How far those have turned the pattern, which is not the same again until long after its colours are. */
  const twisted = uniform(0);
  const spin = uniform(0);
  const bend = uniform(1.15);
  const c = uniform(new Vector2(-0.75, 0.15));

  const turn = (p: Node, a: Node): Node => vec2(p.x.mul(cos(a)).sub(p.y.mul(sin(a))), p.x.mul(sin(a)).add(p.y.mul(cos(a))));
  /** Folds the plane back and forth over -1..1 without a seam. */
  const mirror = (p: Node): Node => abs(mod(p.add(1), 4).sub(2)).sub(1);

  const draw = new NodeMaterial();
  draw.fragmentNode = Fn(() => {
    const p = uv().sub(0.5).mul(vec2(u.aspect, 1)).mul(2 / Math.hypot(1, 16 / 9)).mul(float(HOLE).pow(fall)).toVar();
    const pixel = float(HOLE).pow(fall).div(u.resolution.y).mul(1.6).toVar();
    const level = float(passed).toVar();
    // How many worlds deep, counted from the corner of the view.
    const depth = log(length(p).div(float(HOLE).pow(fall)).max(1e-4)).div(Math.log(HOLE)).toVar();
    // The tune turns the outside before the inside.
    const heard = tune.at(depth.max(0).mul(ECHO)).toVar();
    p.assign(turn(p, float(spin).add(heard.y.mul(heard.x.mul(1.6).min(1)).mul(0.07))));
    // Down through the worlds until this pixel is in the ring of one.
    Loop(WORLDS, () => {
      If(length(p).greaterThan(HOLE), () => { Break(); });
      p.assign(turn(p.div(HOLE), float(1.1)));
      pixel.divAssign(HOLE);
      level.addAssign(1);
    });
    const r = length(p).toVar();
    const angle = atan(p.y, p.x);
    const kind = mod(level, 3);
    const own = level.mul(TWIST);
    const twist = level.sub(passed).mul(TWIST).add(twisted);

    // First fractal: folds and inversions. The number of folds and their strength differ from world to world.
    const q = vec2(log(r).mul(1.2), angle.mul(3 / Math.PI)).toVar();
    q.assign(select(kind.lessThan(0.5), p.mul(2.2), select(kind.lessThan(1.5), q.mul(1.4), mirror(p.mul(3).add(vec2(0.5, 0.2))).mul(1.5))));
    const scale = pixel.mul(select(kind.lessThan(1.5).and(kind.greaterThan(0.5)), float(2).div(r), float(3))).toVar();
    const light = vec3(0).toVar();
    const nearest = float(4).toVar();
    const cross = float(4).toVar();
    for (let i = 0; i < 7; i++) {
      const next = mirror(q).toVar();
      const k = bend.add(twist.mul(3).sin().mul(0.08)).div(max(dot(next, next), 0.11)).toVar();
      const clear = smoothstep(0.5, 0.1, scale);
      const fine = smoothstep(0.5, 0.1, scale.mul(k)).toVar();
      q.assign(mix(q, turn(next.mul(k), twist.add(0.35)), smoothstep(0, 0.2, fine)));
      scale.mulAssign(mix(1, k, smoothstep(0, 0.2, fine)));
      const d = length(next);
      nearest.assign(min(nearest, mix(4, d, clear)));
      cross.assign(min(cross, mix(4, min(abs(next.x), abs(next.y)).mul(2), clear)));
      // Each step listens to its own pitch.
      const ring = exp(abs(d.sub(0.72)).mul(-16)).mul(fine);
      light.addAssign(cycle(u, own.add(i * 0.13).add(u.flow.turns(0.03))).mul(ring).mul(u.heardSoftly(i / 7, i * 0.05).mul(0.9).add(0.08)).mul(0.85 ** i));
    }

    // Second fractal: a Julia set in each cell of the first.
    const z = mirror(q).mul(1.35).toVar();
    const n = float(0).toVar();
    const gone = float(0).toVar();
    const trap = float(4).toVar();
    Loop(quality === 'high' ? 26 : 18, () => {
      scale.mulAssign(max(length(z).mul(2), 1));
      z.assign(vec2(z.x.mul(z.x).sub(z.y.mul(z.y)), z.x.mul(z.y).mul(2)).add(c));
      trap.assign(min(trap, abs(length(z).sub(0.6))));
      If(dot(z, z).greaterThan(30), () => { gone.assign(1); Break(); });
      If(scale.greaterThan(0.6), () => { Break(); });
      n.addAssign(1);
    });
    const still = smoothstep(0.6, 0.08, scale);
    const julia = turnHue(cycle(u, n.mul(0.07).add(own).sub(u.flow.turns(0.05))), n.mul(0.12).sin().mul(0.7))
      .mul(exp(trap.mul(-9)).mul(gone.mul(0.6).add(0.15)).add(n.mul(0.022).mul(gone))).mul(still.mul(0.75).add(0.25));

    // Third: in the cells of the Julia set, stars of the first kind again.
    const w = mirror(z.div(max(length(z), 0.4)).mul(log(max(length(z), 1.1))).mul(1.6)).toVar();
    const star = float(4).toVar();
    for (let i = 0; i < 4; i++) {
      w.assign(turn(mirror(w.mul(1.25).div(max(dot(w, w), 0.12))), float(0.5)));
      star.assign(min(star, min(abs(w.x), abs(w.y))));
    }
    const dust = u.palette(0.9).mul(exp(star.mul(-26))).mul(smoothstep(0.35, 0.05, scale)).mul(u.high.mul(0.5).add(0.25));

    const body = u.palette(nearest.min(1).mul(0.5).add(0.05)).mul(0.2);
    const lace = u.palette(0.8).mul(exp(cross.mul(-30))).mul(0.35).toVar();
    const world = floor(depth.sub(0.1).max(0)).toVar();
    const sung = tune.at(world.mul(ECHO)).toVar();
    const inward = depth.sub(world).add(nearest.min(1).mul(0.14)).sub(mix(0.93, 0.33, sung.y.mul(0.5).add(0.5))).toVar();
    const off = abs(inward);
    const near = exp(off.div(sung.x.mul(0.06).add(tune.justNow.mul(0.05)).add(0.02)).negate()).mul(sung.x);
    const singer = singerColour(u);
    lace.addAssign(mix(singer, u.palette(1), 0.25).mul(exp(cross.mul(-18))).mul(near).mul(1.4));
    lace.addAssign(singer.mul(exp(off.mul(-50))).mul(sung.x));
    // Every note sends a ripple outwards from there.
    const ripple = abs(inward.negate().sub(tune.justNow.oneMinus().mul(0.7)));
    lace.addAssign(singer.mul(exp(ripple.mul(-22))).mul(exp(cross.mul(-6)).add(0.15)).mul(tune.justNow).mul(world.oneMinus().max(0)));
    const all = body.add(light).add(julia.mul(smoothstep(0.08, 0.5, nearest).mul(0.7).add(0.25))).add(lace).add(dust).toVar();
    // The gate to the next world, and the sound around it.
    const wave = u.waveLoop(angle.div(TAU).add(0.5)).mul(u.level.mul(0.7).add(0.3)).mul(0.1);
    for (const [at, strong] of [[HOLE, 1], [1, 0.8]] as const) {
      const away = abs(log(r.div(at)).sub(wave.mul(at === 1 ? -1 : 1).sub(at === 1 ? 0.1 : -0.1)));
      all.addAssign(cycle(u, own.add(angle.div(TAU).abs())).mul(exp(away.mul(-34))).mul(u.beat.mul(0.5).add(u.level.mul(0.4)).add(0.35)).mul(strong));
      all.mulAssign(smoothstep(0, 0.12, abs(log(r.div(at)))).mul(0.6).add(0.4));
    }
    all.mulAssign(max(all.r, max(all.g, all.b)).mul(1.9).add(0.35));
    const peak = max(all.r, max(all.g, all.b));
    all.divAssign(peak.sub(0.6).max(0).mul(0.6).add(1));
    // The far end of the fall comes out of the dark.
    all.mulAssign(exp(level.sub(passed).sub(fall).sub(1).max(0).mul(-0.5)));
    return vec4(mix(canvas.picture.sample(uv()).rgb, all, fresh), 1);
  })() as Node;
  const quad = new QuadMesh(draw);
  let depth = 0;
  let wander = 0;
  let first = true;

  return {
    name: 'nest',
    get output() { return canvas.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      tune.hear(m);
      depth += m.dt * (0.035 + 0.045 * m.intensity + 0.05 * m.drop + 0.03 * tune.strength + 0.11 * tune.struck) * (0.35 + 0.65 * u.motion.value);
      wander += m.dt * (0.1 + 0.15 * m.intensity) * u.motion.value;
      fall.value = depth % 1;
      // Worlds repeat in threes, and their colours in hundreds, so the count can start again unseen.
      passed.value = Math.floor(depth) % 300;
      twisted.value = (Math.floor(depth) * TWIST) % TAU;
      // The snare knocks the worlds around, and they spring back.
      snares.strikes(m);
      spin.value = (wander * 0.5 + Math.floor(depth) * 1.1 + 0.06 * snares.jolt * u.motion.value) % TAU;
      bend.value = 1.12 + 0.1 * Math.sin(wander * 0.8) + (0.05 * m.bass + 0.05 * tune.struck) * u.motion.value;
      const a = 1.9 + Math.sin(wander * 0.37) * 0.35;
      c.value.set((Math.cos(a) / 2 - Math.cos(2 * a) / 4) * 1.03, (Math.sin(a) / 2 - Math.sin(2 * a) / 4) * 1.03);
      fresh.value = first ? 1 : afterglow(m.dt, 0.07);
      first = false;
      canvas.advance(renderer, () => quad.render(renderer));
    },
    resize(width: number, height: number) {
      canvas.fit(width, height, rows);
    },
    dispose() {
      tune.dispose();
      canvas.dispose();
      draw.dispose();
    },
  };
};
