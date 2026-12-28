import { AdditiveBlending, Matrix3, Mesh, NodeMaterial, OrthographicCamera, PlaneGeometry, QuadMesh, Scene as Graph, Vector2, Vector4, type WebGPURenderer } from 'three/webgpu';
import { Fn, If, abs, atan, cos, float, floor, hash, instanceIndex, instancedArray, int, length, log, max, mix, positionGeometry, pow, select, sin, smoothstep, sqrt, uniform, uv, varying, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { turnHue } from '../render/colour';
import { Feedback, pictureTarget } from '../render/feedback';
import type { Node } from '../render/tsl';
import { Snares } from './drums';
import { GENOMES, type Genome } from './genomes';
import type { Scene, SceneFactory } from './scene';
import { Tune, singerColour } from './tune';

const TAU = Math.PI * 2;
const PARTS = 3;
/** Seconds the picture is gathered over. Long enough to be smooth, short enough to dance. */
const GATHER = 0.22;
/** Seconds of the tune along an arm of the singer's fire, and the share of the points that it may take. */
const TUNE = 1.7;
const SINGERS = 0.13;
/** How far the tune turns each part of the recipe. */
const SWAY = [0.2, -0.3, 0.38];
/** How far it moves the balance between the two bends of each part. */
const LEAN = 0.3;
/** Seconds a note takes from the middle of the fire to its edge, or thereabouts. */
const OUTWARDS = 0.5;

/** Ways to bend the plane, from Scott Draves's list. `coin` is 0 or 1 at random. */
const BENDS: ((p: Node, r2: Node, r: Node, a: Node, coin: Node) => Node)[] = [
  (p) => p,
  (p) => sin(p),
  (p, r2) => p.div(r2.add(1e-6)),
  (p, r2) => vec2(p.x.mul(sin(r2)).sub(p.y.mul(cos(r2))), p.x.mul(cos(r2)).add(p.y.mul(sin(r2)))),
  (p, _r2, r) => vec2(p.x.sub(p.y).mul(p.x.add(p.y)), p.x.mul(p.y).mul(2)).div(r.add(1e-6)),
  (_p, _r2, r, a) => vec2(a.div(Math.PI), r.sub(1)),
  (_p, _r2, r, a) => vec2(sin(a.add(r)), cos(a.sub(r))).mul(r),
  (_p, _r2, r, a) => vec2(sin(r.mul(Math.PI)), cos(r.mul(Math.PI))).mul(a.div(Math.PI)),
  (_p, _r2, r, a) => vec2(cos(a).add(sin(r)), sin(a).sub(cos(r))).div(r.add(1e-6)),
  (_p, _r2, r, a) => vec2(sin(a).div(r.add(1e-6)), cos(a).mul(r).mul(sin(a).mul(sin(a)).add(0.5))),
  (_p, _r2, r, a, coin) => vec2(cos(a.mul(0.5).add(coin.mul(Math.PI))), sin(a.mul(0.5).add(coin.mul(Math.PI)))).mul(sqrt(r)),
  (p, r2) => p.mul(float(4).div(r2.add(4))),
];

/**
 * Fractal flames, the pictures of Electric Sheep: hundreds of thousands of points, each thrown over and over
 * through one of three bends of the plane chosen by chance. Where they land most often burns brightest.
 * What is sung is a whip of fire from the middle, that swings with the pitch. The bends then copy it like all else.
 * The whole fire follows it: low and high notes have their own colours and their own balance of the bends. It gathers
 * around whoever sings, and opens with every syllable.
 */
export const createFlame: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const tune = new Tune();
  const snares = new Snares();
  const count = quality === 'high' ? 320_000 : 80_000;
  const steps = quality === 'high' ? 2 : 1;
  const states = instancedArray(count, 'vec4'); // x, y, colour, how lately it was on the whip
  const canvas = new Feedback();
  const lit = pictureTarget();

  /** Each part of the recipe now, and the bends of the old and the new recipe with their shares. */
  const parts = Array.from({ length: PARTS }, () => ({ move: uniform(new Matrix3()), bends: uniform(new Vector4()), shares: uniform(new Vector4()) }));
  const folds = uniform(new Vector2(1, 1));
  const morph = uniform(1);
  const seed = uniform(0);
  const fresh = uniform(1);
  const keep = uniform(0.9);
  /** Points that have landed on an average pixel. */
  const usual = uniform(1);
  const zoom = uniform(1);
  const turn = uniform(0);
  /** Where the whip points, and how many there are. */
  const whip = uniform(0);
  const arms = uniform(2);
  /** What is sung now, -1 for low to 1 for high, which turns every colour of the fire. */
  const tint = uniform(0);
  /** How far whoever sings has hold of the fire. */
  const hold = uniform(0);

  const bend = Fn(([kind, point, coin]: Node[]) => {
    const p = vec2(point).toVar();
    const r2 = p.dot(p).toVar();
    const r = sqrt(r2).toVar();
    const a = atan(p.x, p.y).toVar();
    const out = vec2(p).toVar();
    const k = int(kind.add(0.5)).toVar();
    let chain: Node = If(k.equal(1), () => { out.assign(BENDS[1](p, r2, r, a, coin)); });
    for (let i = 2; i < BENDS.length; i++) chain = chain.ElseIf(k.equal(i), () => { out.assign(BENDS[i](p, r2, r, a, coin)); });
    return out;
  }) as Node;

  const throwPoints = Fn(() => {
    const state = states.element(instanceIndex);
    const p = state.xy.toVar();
    const colour = state.z.toVar();
    const voice = state.w.toVar();
    const chance = (salt: number): Node => hash(instanceIndex.add(int(seed).mul(7919)).add(salt * 104_729));
    p.assign(mix(p, vec2(chance(90), chance(91)).sub(0.5), fresh));
    for (let s = 0; s < steps; s++) {
      const which = chance(s * 10 + 1).mul(PARTS).toVar();
      const pick = (of: (part: (typeof parts)[number]) => Node): Node => select(which.lessThan(1), of(parts[0]), select(which.lessThan(2), of(parts[1]), of(parts[2])));
      const bends = vec4(pick((q) => q.bends)).toVar();
      const shares = vec4(pick((q) => q.shares)).toVar();
      const q = select(which.lessThan(1), parts[0].move.mul(vec3(p, 1)), select(which.lessThan(2), parts[1].move.mul(vec3(p, 1)), parts[2].move.mul(vec3(p, 1)))).xy.toVar();
      const coin = floor(chance(s * 10 + 2).mul(2));
      const next = bend(bends.x, q, coin).mul(shares.x).add(bend(bends.y, q, coin).mul(shares.y)).toVar();
      If(morph.lessThan(1), () => { next.addAssign(bend(bends.z, q, coin).mul(shares.z).add(bend(bends.w, q, coin).mul(shares.w))); });
      colour.assign(colour.add(floor(which).div(PARTS - 1)).mul(0.5));
      const fold = select(chance(s * 10 + 3).lessThan(morph), folds.y, folds.x);
      const k = floor(chance(s * 10 + 4).mul(fold)).mul(TAU).div(fold);
      p.assign(vec2(next.x.mul(cos(k)).sub(next.y.mul(sin(k))), next.x.mul(sin(k)).add(next.y.mul(cos(k)))));
      // Points that fly off, or are divided by nothing, start again.
      const sound = abs(p.x).lessThan(500).and(abs(p.y).lessThan(500));
      p.assign(select(sound, p, vec2(chance(s * 10 + 5), chance(s * 10 + 6)).sub(0.5)));
      voice.mulAssign(0.4);
      If(chance(s * 10 + 7).lessThan(SINGERS), () => {
        const along = chance(s * 10 + 8).toVar();
        const sung = tune.at(along.mul(TUNE)).toVar();
        If(chance(s * 10 + 9).lessThan(sung.x), () => {
          const across = chance(s * 10 + 10).sub(chance(s * 10 + 11)).mul(sung.x.mul(0.03).add(0.004)).mul(along.add(0.3));
          const arm = floor(chance(s * 10 + 12).mul(arms)).mul(TAU).div(arms);
          const a = sung.y.mul(0.9).mul(along.mul(1.4).min(1)).add(whip).add(arm);
          const out = along.mul(1.25).add(0.03);
          p.assign(vec2(cos(a), sin(a)).mul(out).add(vec2(sin(a).negate(), cos(a)).mul(across)));
          voice.assign(1);
        });
      });
    }
    state.assign(vec4(p, colour, voice));
  })().compute(count);

  // Every point is one dot, a pixel wide.
  const dots = new NodeMaterial();
  const landed = states.toAttribute();
  dots.vertexNode = Fn(() => {
    // Whoever sings gathers the fire around the middle and twists it with the pitch. Every syllable opens it again.
    // All of this runs outwards, so that the last few notes are in the fire at once.
    const far = length(landed.xy);
    const sung = tune.at(far.mul(OUTWARDS).min(2));
    const wrung = sung.y.mul(sung.x).mul(hold).mul(far.mul(1.6).min(1)).mul(0.8);
    const wide = float(1).sub(sung.x.mul(hold).mul(0.24)).add(sung.w.mul(hold).mul(0.5));
    const p = vec2(landed.x.mul(cos(wrung)).sub(landed.y.mul(sin(wrung))), landed.x.mul(sin(wrung)).add(landed.y.mul(cos(wrung)))).mul(wide);
    const spun = vec2(p.x.mul(cos(turn)).sub(p.y.mul(sin(turn))), p.x.mul(sin(turn)).add(p.y.mul(cos(turn)))).mul(zoom);
    const corner = positionGeometry.xy.mul(1.25).div(vec2(u.resolution)).mul(2);
    return vec4(spun.div(vec2(u.aspect, 1)).add(corner), 0, 1);
  })() as Node;
  dots.fragmentNode = vec4(1, varying(landed.z), varying(landed.w), 1);
  dots.blending = AdditiveBlending;
  dots.transparent = true;
  dots.depthTest = dots.depthWrite = false;
  const mesh = new Mesh(new PlaneGeometry(1, 1), dots);
  (mesh as unknown as { count: number }).count = count;
  mesh.frustumCulled = false;
  const graph = new Graph();
  graph.add(mesh);
  const camera = new OrthographicCamera();

  const fade = new NodeMaterial();
  fade.fragmentNode = vec4(canvas.picture.sample(uv()).rgb.mul(keep), 1);
  const fadeQuad = new QuadMesh(fade);

  const show = new NodeMaterial();
  show.fragmentNode = Fn(() => {
    const at = uv();
    const px = vec2(1).div(vec2(u.resolution)).toVar();
    const here = canvas.picture.sample(at).rgb.toVar();
    // Where few points have landed, look around for more: grain in the thin parts, none in the fine lines.
    const wide = vec3(0).toVar();
    const near = vec3(0).toVar();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      near.addAssign(canvas.picture.sample(at.add(px.mul(vec2(Math.cos(a), Math.sin(a)).mul(1.4)))).rgb.div(6));
      wide.addAssign(canvas.picture.sample(at.add(px.mul(vec2(Math.cos(a + 0.5), Math.sin(a + 0.5)).mul(3.6)))).rgb.div(6));
    }
    const thin = near.x.div(usual).toVar();
    here.assign(mix(mix(wide, near, 0.4), mix(near, here, smoothstep(1, 12, thin)), smoothstep(0.05, 2, thin)));

    const much = here.x.div(usual);
    const light = log(much.mul(2.2).add(1)).div(Math.log(140)).toVar();
    const c = here.y.div(max(here.x, 1e-4)).toVar();
    const hue = c.mul(0.62).add(0.3).add(tint.mul(0.12)).clamp(0, 1);
    const sung = here.z.div(max(here.x, 1e-4)).toVar();
    const colour = turnHue(u.palette(hue), tint.mul(0.9).add(c.sub(0.5).mul(1.1)).add(sin(u.flow.angle(0.1)).mul(0.25))).toVar();
    colour.assign(mix(colour, singerColour(u), sung.min(1)));
    // Every syllable runs out through the fire as a wave of heat, from one filament to the next.
    const outwards = length(at.sub(0.5).mul(vec2(u.aspect, 1))).mul(2).div(zoom).mul(0.25);
    const heat = tune.at(outwards.add(c.mul(0.45)).min(2)).w.toVar();
    colour.assign(mix(colour, u.palette(1), heat.mul(0.2)).mul(heat.mul(0.75).add(1)));
    const burn = u.palette(0.97).mul(pow(max(light, 0), 4)).mul(0.8);
    const back = u.palette(smoothstep(0.8, 0, length(at.sub(0.5).mul(vec2(u.aspect, 1)))).mul(0.12)).mul(0.5);
    return vec4(back.add(colour.mul(pow(max(light, 0), 1.35)).mul(u.level.mul(0.35).add(1.3)).mul(sung.min(1).mul(0.5).add(1))).add(burn), 1);
  })() as Node;
  const showQuad = new QuadMesh(show);

  let phrase = -1;
  let old: Genome = GENOMES[0];
  let now: Genome = GENOMES[0];
  let spin = 0;
  let frame = 0;
  let pixels = 1;

  return {
    name: 'flame',
    output: lit.texture,
    update(m: MusicState, renderer: WebGPURenderer) {
      const wanted = m.phrase * 2 + Math.floor(m.phraseBeat / 16);
      if (wanted !== phrase && morph.value >= 1) {
        old = now;
        now = GENOMES[((wanted % GENOMES.length) + GENOMES.length) % GENOMES.length];
        folds.value.set(old.fold, now.fold);
        morph.value = phrase < 0 ? 1 : 0;
        phrase = wanted;
      }
      morph.value = Math.min(1, morph.value + m.dt / 3.2);
      const k = morph.value ** 2 * (3 - 2 * morph.value);
      tune.hear(m);
      spin += m.dt * (0.1 + 0.32 * m.intensity + 0.6 * m.drop + 0.4 * tune.strength) * u.motion.value;
      const heard = [m.bass, m.mid, m.high];
      tint.value = tune.height * tune.sure;
      hold.value = tune.sure * u.motion.value;
      whip.value = (-spin * 0.2) % TAU;
      arms.value = Math.max(2, now.fold);
      parts.forEach((part, i) => {
        // The two recipes are mixed number by number, so one grows out of the other.
        const [a, b, c, d, e, f] = Array.from({ length: 6 }, (_, j) => old.parts[i][j] + (now.parts[i][j] - old.parts[i][j]) * k);
        const swing = Math.sin(spin * (0.7 + i * 0.23) + i * 2) * 0.55 + ((heard[i] - 0.4) * 0.16 + tune.height * SWAY[i]) * u.motion.value;
        const grow = 1 + (0.05 * m.beatPulse + 0.12 * tune.struck) * u.motion.value;
        const [s, t] = [Math.sin(swing) * grow, Math.cos(swing) * grow];
        part.move.value.set(a * t + b * s, b * t - a * s, c, d * t + e * s, e * t - d * s, f, 0, 0, 1);
        const [, , , , , , fromA, fromB, was] = old.parts[i];
        const [, , , , , , toA, toB, is] = now.parts[i];
        const [share, share2] = [was, is].map((one) => Math.min(1, Math.max(0, one + tune.height * tune.sure * LEAN * (i % 2 ? -1 : 1) * u.motion.value)));
        part.bends.value.set(toA, toB, fromA, fromB);
        part.shares.value.set(share2 * k, (1 - share2) * k, share * (1 - k), (1 - share) * (1 - k));
      });
      seed.value = frame = (frame + 1) % 100_003;
      keep.value = Math.exp(-m.dt / GATHER);
      // One frame lands `count` points, and what is kept of all before adds up to 1 / (1 - keep) frames.
      usual.value = (count * 1.56) / pixels / (1 - keep.value + 1e-3);
      zoom.value = (0.64 + 0.05 * Math.sin(spin * 0.5)) * (1 + 0.03 * m.kick * u.motion.value);
      // The snare knocks the whole fire sideways.
      snares.strikes(m);
      turn.value = (spin * 0.12 + 0.05 * snares.jolt * u.motion.value) % TAU;

      renderer.compute(throwPoints);
      fresh.value = 0;
      canvas.advance(renderer, () => {
        fadeQuad.render(renderer);
        renderer.autoClear = false;
        renderer.render(graph, camera);
        renderer.autoClear = true;
      });
      renderer.setRenderTarget(lit);
      showQuad.render(renderer);
      renderer.setRenderTarget(null);
    },
    restart() {
      fresh.value = 1;
    },
    resize(width: number, height: number) {
      lit.setSize(width, height);
      canvas.fit(width, height, height);
      pixels = width * height;
    },
    dispose() {
      tune.dispose();
      canvas.dispose();
      lit.dispose();
      throwPoints.dispose();
      mesh.geometry.dispose();
      for (const material of [dots, fade, show]) material.dispose();
      states.value.dispose();
    },
  };
};
