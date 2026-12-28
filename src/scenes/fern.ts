import { NodeMaterial, QuadMesh, Vector4, type WebGPURenderer } from 'three/webgpu';
import { Fn, abs, cos, dot, exp, float, length, max, mix, select, sin, smoothstep, step, uniform, uv, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { cycle, turnHue } from '../render/colour';
import { Feedback, afterglow } from '../render/feedback';
import { Trace } from '../render/trace';
import type { Node } from '../render/tsl';
import { COPIES, LINE, LINE_HALF, LINE_HEIGHT, PLANS, RING, ROOT, TAU, TRUNK, TRUNK_HEIGHT, moved, type Copy } from './plants';
import { Snares } from './drums';
import type { Scene, SceneFactory } from './scene';
import { Tune, singerColour } from './tune';

const SHOOTS = 6;
/** Steps in which the way along a shoot is added up. */
const BENDS = 14;

/**
 * Each frame is made of several smaller copies of the frame before, with the live sound drawn over it. That rule
 * alone grows ferns, trees, snowflakes and dragons, and any change in the sound runs down through all the copies.
 * What is sung is the young shoots on it: they lie curled up, and unroll to each note, the further the higher it is.
 */
export const createFern: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const tune = new Tune();
  const snares = new Snares();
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
    // Up is up here, as it is for the sound's line. Over a full screen, `uv` runs down.
    const p = uv().sub(0.5).mul(vec2(u.aspect, -1)).toVar();
    const px = float(1).div(u.resolution.y);
    const all = vec3(0).toVar();
    back.forEach((b: Node, i) => {
      const q = p.sub(b.zw).toVar();
      const at = vec2(q.x.mul(b.x).sub(q.y.mul(b.y)), q.x.mul(b.y).add(q.y.mul(b.x))).toVar();
      // A small copy covers several pixels with each of its own, so it is the average of four.
      const reach = length(b.xy).mul(px).mul(0.25);
      const seen = vec3(0).toVar();
      for (const [x, y] of [[1, 0.4], [-0.4, 1], [-1, -0.4], [0.4, -1]]) {
        seen.addAssign(canvas.picture.sample(at.add(vec2(x, y).mul(reach)).div(vec2(u.aspect, -1)).add(0.5)).rgb.div(4));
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
    const trunk = vec2(w.mul(0.035).mul(sin(t.mul(Math.PI))), t.mul(TRUNK_HEIGHT).add(ROOT));
    const a = t.mul(TAU).add(u.flow.angle(0.08));
    const ring = vec2(sin(a), cos(a)).mul(u.waveLoop(t).mul(loud).mul(0.05).add(0.115));
    const line = vec2(t.sub(0.5).mul(2 * LINE_HALF), w.mul(0.07).mul(sin(t.mul(Math.PI))).add(LINE_HEIGHT));
    const is = (n: number): Node => step(abs(which.sub(n)), 0.5);
    return trunk.mul(is(TRUNK)).add(ring.mul(is(RING))).add(line.mul(is(LINE)));
  };
  const seed = new Trace({
    uniforms: u, points: 200,
    place: (t) => mix(shape(seedFrom, t), shape(seedTo, t), smoothstep(0, 1, morph)),
    width: () => u.beat.mul(0.002).add(0.0052),
    light: (t) => cycle(u, abs(t.mul(2).sub(1)).mul(0.35).add(u.flow.turns(0.035))).mul(u.level.mul(0.45).add(u.beat.mul(0.35)).add(0.4)),
  });

  /** Where shoot `i` grows from, in x and y, which way it leans, and to which side it is curled. */
  const root = (which: Node, i: Node): Node => {
    const side = i.mod(2).mul(2).sub(1);
    const trunk = vec4(0, float(ROOT + TRUNK_HEIGHT).sub(i.mul(0.042)), side.mul(select(i.lessThan(0.5), 0.15, 0.85)), side);
    const a = i.add(0.5).div(SHOOTS).mul(TAU).add(u.flow.angle(0.08));
    const ring = vec4(sin(a).mul(0.115), cos(a).mul(0.115), a, 1);
    const line = vec4(i.add(0.5).div(SHOOTS).sub(0.5).mul(2 * LINE_HALF), LINE_HEIGHT, side.mul(0.2), side);
    const is = (n: number): Node => step(abs(which.sub(n)), 0.5);
    return trunk.mul(is(TRUNK)).add(ring.mul(is(RING))).add(line.mul(is(LINE)));
  };
  const shoots = new Trace({
    uniforms: u, points: 70, copies: SHOOTS,
    place: (t, i) => {
      const from = mix(root(seedFrom, i), root(seedTo, i), smoothstep(0, 1, morph));
      // The tune runs up the shoot, so that it unrolls from below.
      const sung = tune.at(float(t).mul(0.3));
      const curl = mix(8, 0.6, sung.y.mul(0.5).add(0.5).mul(sung.x.mul(1.5).min(1)).add(tune.justNow.mul(0.15)).min(1));
      const long = sung.x.mul(sung.y.mul(0.07).add(0.17)).add(tune.justNow.mul(0.06)).add(0.02);
      const ways = Array.from({ length: BENDS }, (_, k) => {
        const s = float(t).mul((k + 0.5) / BENDS);
        const a = from.z.add(from.w.mul(curl).mul(s).mul(s));
        return vec2(sin(a), cos(a));
      });
      return from.xy.add(ways.reduce((sum, way) => sum.add(way)).mul(t).mul(long).div(BENDS));
    },
    width: (t) => float(0.0062).sub(float(t).mul(0.0035)).mul(tune.justNow.mul(0.5).add(1)),
    light: (t) => mix(singerColour(u), u.palette(1), float(t).mul(0.5)).mul(u.sung(float(t).mul(0.3)).x).mul(1.3),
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
      tune.hear(m);
      sway += m.dt * (0.25 + 0.75 * m.intensity + 0.8 * tune.strength) * u.motion.value;
      const nothing: Copy = { size: 0.3, turn: 0, x: 0, y: 0, sway: 0, holdX: 0, holdY: 0 };
      snares.strikes(m);
      for (let i = 0; i < COPIES; i++) {
        const a = old.copies[i] ?? { ...(now.copies[i] ?? nothing), size: 0.12 };
        const b = now.copies[i] ?? { ...(old.copies[i] ?? nothing), size: 0.12 };
        const blend = (key: keyof Copy) => a[key] + (b[key] - a[key]) * k;
        // At a snare the leaves quiver, each against the next.
        const quiver = 0.05 * snares.jolt * (i % 2 ? -1 : 1) * u.motion.value;
        const swing = quiver + blend('sway') * (Math.sin(sway * (0.6 + i * 0.13) + i) + (0.5 * (m.bass - 0.4) + 0.75 * tune.height) * u.motion.value);
        const scale = 1 + 0.025 * m.beatPulse * u.motion.value + 0.05 * m.drop * Math.sin(sway * 2) + 0.03 * tune.struck * u.motion.value;
        const between: Copy = {
          size: blend('size'), turn: blend('turn'), x: blend('x'), y: blend('y'), sway: 0, holdX: blend('holdX'), holdY: blend('holdY'),
        };
        const { size, turn, x, y } = moved(between, swing, scale);
        back[i].value.set(Math.cos(turn) / size, Math.sin(turn) / size, x, y);
        shares[i].value = ((old.copies[i] ? 1 - k : 0) + (now.copies[i] ? k : 0)) * size ** -0.12;
      }
      // One step down the copies each frame, so how much is lost must not depend on the frame rate.
      carry.value = 0.93;
      canvas.advance(renderer, () => {
        growQuad.render(renderer);
        seed.draw(renderer);
        shoots.draw(renderer);
      });
      fresh.value = plan < 0 ? 1 : afterglow(m.dt, 0.09);
      lit.advance(renderer, () => showQuad.render(renderer));
    },
    resize(width: number, height: number) {
      lit.fit(width, height, height);
      canvas.fit(width, height, rows);
    },
    dispose() {
      tune.dispose();
      canvas.dispose();
      lit.dispose();
      seed.dispose();
      shoots.dispose();
      grow.dispose();
      show.dispose();
    },
  };
};
