import { NodeMaterial, QuadMesh, Vector4, type WebGPURenderer } from 'three/webgpu';
import { Fn, abs, cos, dot, exp, float, length, max, mix, select, sin, smoothstep, step, uniform, uv, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { cycle, turnHue } from '../render/colour';
import { Feedback, afterglow } from '../render/feedback';
import { Trace } from '../render/trace';
import type { Node } from '../render/tsl';
import type { Scene, SceneFactory } from './scene';

const COPIES = 6;
const TAU = Math.PI * 2;

/** One smaller copy of the whole: how large, turned how far, and where its middle goes. `sway` is how far music turns it. */
interface Copy { size: number; turn: number; x: number; y: number; sway: number }
interface Plan { copies: Copy[]; seed: number }
const ROOT = -0.42;
/** A branch that grows from the top of a trunk reaching from the bottom of the picture to `top`. */
const branch = (size: number, turn: number, top: number, sway: number): Copy => ({
  size, turn, sway, x: Math.sin(turn) * ROOT * size, y: top - Math.cos(turn) * ROOT * size,
});
const around = (count: number, size: number, radius: number, sway: number, start = 0): Copy[] => Array.from({ length: count }, (_, i) => {
  const a = start + (i / count) * TAU;
  return { size, turn: a, x: Math.sin(a) * radius, y: Math.cos(a) * radius, sway };
});

const TRUNK = 0;
const RING = 1;
const LINE = 2;

const PLANS: Plan[] = [
  { seed: TRUNK, copies: [branch(0.72, 0.44, -0.16, 0.12), branch(0.7, -0.5, -0.16, -0.1), branch(0.42, 0.05, -0.05, 0.2)] },
  { seed: RING, copies: [...around(6, 0.36, 0.31, 0.5)] },
  { seed: LINE, copies: [{ size: 0.7, turn: 0.785, x: -0.2, y: 0.12, sway: 0.16 }, { size: 0.7, turn: -0.785, x: 0.2, y: 0.12, sway: -0.16 }] },
  { seed: RING, copies: [{ size: 0.86, turn: 0.34, x: 0, y: 0, sway: 0.22 }, ...around(3, 0.3, 0.36, -0.8, 0.4)] },
  { seed: TRUNK, copies: [{ ...branch(0.85, 0.07, -0.34, 0.07) }, branch(0.36, 1.05, -0.3, 0.14), branch(0.36, -1.0, -0.25, -0.14)] },
  { seed: RING, copies: [...around(5, 0.4, 0.29, -0.5), { size: 0.4, turn: Math.PI, x: 0, y: 0, sway: 1 }] },
  { seed: LINE, copies: [...around(3, 0.5, 0.25, 0.25)] },
];

/**
 * Each frame is made of several smaller copies of the frame before, with the live sound drawn over it. That rule
 * alone grows ferns, trees, snowflakes and dragons, and any change in the sound runs down through all the copies.
 */
export const createFern: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const rows = quality === 'high' ? 1000 : 540;
  const canvas = new Feedback();
  const lit = new Feedback();
  const fresh = uniform(1);
  /** For each copy: the way back from the copy to the whole, as a turn with a scale (x, y), and where its middle is (z, w). */
  const back = Array.from({ length: COPIES }, () => uniform(new Vector4()));
  const shares = Array.from({ length: COPIES }, () => uniform(0));
  const seedFrom = uniform(0);
  const seedTo = uniform(0);
  const morph = uniform(1);
  const carry = uniform(0.9);

  const grow = new NodeMaterial();
  grow.fragmentNode = Fn(() => {
    const p = uv().sub(0.5).mul(vec2(u.aspect, 1)).toVar();
    const px = float(1).div(u.resolution.y);
    const all = vec3(0).toVar();
    back.forEach((b: Node, i) => {
      const q = p.sub(b.zw).toVar();
      const at = vec2(q.x.mul(b.x).sub(q.y.mul(b.y)), q.x.mul(b.y).add(q.y.mul(b.x))).toVar();
      // A small copy covers several pixels with each of its own, so it is the average of four.
      const reach = length(b.xy).mul(px).mul(0.25);
      const seen = vec3(0).toVar();
      for (const [x, y] of [[1, 0.4], [-0.4, 1], [-1, -0.4], [0.4, -1]]) {
        seen.addAssign(canvas.picture.sample(at.add(vec2(x, y).mul(reach)).div(vec2(u.aspect, 1)).add(0.5)).rgb.div(4));
      }
      // The edge of the picture would show as a line in every copy.
      const edge = smoothstep(0.5, 0.44, abs(at.y)).mul(smoothstep(0.5, 0.44, abs(at.x.div(u.aspect))));
      // Averaging dulls colours a little at every step down, which this makes good.
      seen.assign(mix(vec3(dot(seen, vec3(1 / 3))), seen, 1.09).max(0));
      const copy = turnHue(seen, 0.13 + i * 0.05).mul(shares[i]).mul(edge).toVar();
      // Only the brightest copy counts. Mixing them would turn everything white.
      all.assign(select(dot(copy, vec3(1)).greaterThan(dot(all, vec3(1))), copy, all));
    });
    all.assign(all.mul(carry).sub(0.0008).max(0));
    // Small copies are lit more than their share, as thin lines fade when shrunk; this is where that stops.
    const peak = max(all.r, max(all.g, all.b));
    return vec4(all.div(peak.sub(0.6).max(0).mul(1.2).add(1)), 1);
  })() as Node;
  const growQuad = new QuadMesh(grow);

  const shape = (which: Node, t: Node): Node => {
    const loud = u.level.mul(0.7).add(0.45);
    const w = u.wave(t).mul(loud);
    const trunk = vec2(w.mul(0.035).mul(sin(t.mul(Math.PI))), t.mul(0.27).add(ROOT));
    const a = t.mul(TAU).add(u.flow.mul(0.08));
    const ring = vec2(sin(a), cos(a)).mul(u.waveLoop(t).mul(loud).mul(0.05).add(0.115));
    const line = vec2(t.sub(0.5).mul(0.62), w.mul(0.07).mul(sin(t.mul(Math.PI))).sub(0.12));
    const is = (n: number): Node => step(abs(which.sub(n)), 0.5);
    return trunk.mul(is(TRUNK)).add(ring.mul(is(RING))).add(line.mul(is(LINE)));
  };
  const seed = new Trace({
    uniforms: u, points: 200,
    place: (t) => mix(shape(seedFrom, t), shape(seedTo, t), smoothstep(0, 1, morph)),
    width: () => u.beat.mul(0.002).add(0.0052),
    light: (t) => cycle(u, abs(t.mul(2).sub(1)).mul(0.35).add(u.flow.mul(0.035))).mul(u.level.mul(0.45).add(u.beat.mul(0.35)).add(0.4)),
  });

  const show = new NodeMaterial();
  show.fragmentNode = Fn(() => {
    // A little closer, so that the pattern reaches the edges.
    const at = uv().sub(0.5).mul(0.86).add(0.5).toVar();
    const seen = canvas.picture.sample(at).rgb.toVar();
    // A soft glow, from the same picture a little out of focus.
    const glow = vec3(0).toVar();
    for (let i = 0; i < 10; i++) {
      const a = i * 2.4;
      const r = 0.004 + 0.022 * (i / 10);
      glow.addAssign(canvas.picture.sample(at.add(vec2(Math.cos(a), Math.sin(a)).mul(r).div(vec2(u.aspect, 1)))).rgb.mul(0.1));
    }
    const p = at.sub(0.5).mul(vec2(u.aspect, 1));
    const ground = u.palette(exp(length(p).mul(-2.2)).mul(0.2)).mul(u.heardSoftly(0.08, length(p).mul(0.4)).mul(0.6).add(0.3));
    const c = seen.mul(1.35).add(glow.mul(0.9)).add(ground);
    return vec4(mix(lit.picture.sample(uv()).rgb, c, fresh), 1);
  })() as Node;
  const showQuad = new QuadMesh(show);

  let plan = -1;
  let old = PLANS[0];
  let now = PLANS[0];
  let sway = 0;

  return {
    name: 'fern',
    get output() { return lit.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      const wanted = m.phrase * 2 + Math.floor(m.phraseBeat / 16);
      if (wanted !== plan && morph.value >= 1) {
        old = now;
        now = PLANS[((wanted % PLANS.length) + PLANS.length) % PLANS.length];
        seedFrom.value = seedTo.value;
        seedTo.value = now.seed;
        morph.value = plan < 0 ? 1 : 0;
        if (plan < 0) old = now;
        plan = wanted;
      }
      morph.value = Math.min(1, morph.value + m.dt / 3);
      const k = morph.value ** 2 * (3 - 2 * morph.value);
      sway += m.dt * (0.25 + 0.75 * m.intensity) * u.motion.value;
      const nothing: Copy = { size: 0.3, turn: 0, x: 0, y: 0, sway: 0 };
      for (let i = 0; i < COPIES; i++) {
        const a = old.copies[i] ?? { ...(now.copies[i] ?? nothing), size: 0.12 };
        const b = now.copies[i] ?? { ...(old.copies[i] ?? nothing), size: 0.12 };
        const blend = (key: keyof Copy) => a[key] + (b[key] - a[key]) * k;
        const swing = blend('sway') * (Math.sin(sway * (0.6 + i * 0.13) + i) + 0.5 * (m.bass - 0.4) * u.motion.value);
        const size = blend('size') * (1 + 0.025 * m.beatPulse * u.motion.value + 0.05 * m.drop * Math.sin(sway * 2));
        const turn = blend('turn') + swing;
        back[i].value.set(Math.cos(turn) / size, Math.sin(turn) / size, blend('x'), blend('y'));
        shares[i].value = ((old.copies[i] ? 1 - k : 0) + (now.copies[i] ? k : 0)) * size ** -0.12;
      }
      // One step down the copies each frame, so how much is lost must not depend on the frame rate.
      carry.value = 0.93;
      canvas.advance(renderer, () => {
        growQuad.render(renderer);
        seed.draw(renderer);
      });
      fresh.value = plan < 0 ? 1 : afterglow(m.dt, 0.06);
      lit.advance(renderer, () => showQuad.render(renderer));
    },
    resize(width: number, height: number) {
      lit.fit(width, height, height);
      canvas.fit(width, height, rows);
    },
    dispose() {
      canvas.dispose();
      lit.dispose();
      seed.dispose();
      grow.dispose();
      show.dispose();
    },
  };
};
