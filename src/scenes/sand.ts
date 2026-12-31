import { AdditiveBlending, Mesh, NodeMaterial, OrthographicCamera, PlaneGeometry, QuadMesh, Scene as Graph, Vector4, type WebGPURenderer } from 'three/webgpu';
import { Fn, abs, cos, dot, exp, float, floor, hash, instanceIndex, instancedArray, int, length, log, max, mix, mod, positionGeometry, sin, smoothstep, sqrt, square, uniform, uv, varying, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { cycle, turnHue } from '../render/colour';
import { Feedback, afterglow } from '../render/feedback';
import type { Node } from '../render/tsl';
import type { Scene, SceneFactory } from './scene';

const WAVES = 7;
const TAU = Math.PI * 2;

/** One wave on the plate: which way and how finely it runs, how strong, and where it starts. */
type Wave = [x: number, y: number, strength: number, start: number];

/** Chladni's square plate: two standing waves, one the other turned on its side. */
function crossed(n: number, m: number): Wave[] {
  const [a, b] = [n * Math.PI, m * Math.PI];
  return [[a, b, 0.5, 0], [a, -b, 0.5, 0], [b, a, -0.5, 0], [b, -a, -0.5, 0]];
}
/** Waves from `count` sides at once, which make stars, honeycombs and patterns that never repeat. */
const star = (count: number, fine: number, start = 0): Wave[] => Array.from({ length: count }, (_, i) => {
  const a = (i / count) * (count % 2 ? TAU : Math.PI);
  return [Math.cos(a) * fine, Math.sin(a) * fine, 1.7 / count, start];
});

const FIGURES: Wave[][] = [
  crossed(3, 5), star(5, 17), crossed(2, 7), star(3, 14, 0.4), crossed(4, 7), star(7, 22), crossed(5, 8), star(4, 19), crossed(3, 9), star(6, 21, 0.6), crossed(6, 7), star(5, 26, 0.5),
];

/**
 * Cymatics: sand on a sounding plate is shaken off wherever the plate moves and gathers along the lines where it
 * stays still. The figure changes with the music, and every kick throws the sand up to settle again.
 */
export const createSand: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const count = quality === 'high' ? 340_000 : 100_000;
  const grains = instancedArray(count, 'vec4'); // place on the plate, how fast it is moving, and height
  const canvas = new Feedback();
  const lit = new Feedback();
  const waves = Array.from({ length: WAVES }, () => uniform(new Vector4()));
  const seed = uniform(0);
  const fresh = uniform(1);
  const glow = uniform(1);
  const shake = uniform(0.5);
  const kick = uniform(0);
  const keep = uniform(0.8);
  const usual = uniform(1);
  const lean = uniform(0);
  /**
   * The singer: how fine its rings are, how strong, and how long ago the last note was. The rings stand
   * still: drifting ones would be stripes, which can do harm.
   */
  const voice = uniform(new Vector4(12, 0, 0, 9));

  /** How far the plate swings here, and its slope. */
  const plate = Fn(([place]: Node[]) => {
    const p = vec2(place);
    const sum = vec3(0).toVar();
    for (const w of waves as Node[]) {
      const at = p.x.mul(w.x).add(p.y.mul(w.y)).add(w.w).toVar();
      sum.addAssign(vec3(cos(at), sin(at).mul(w.x).negate(), sin(at).mul(w.y).negate()).mul(w.z));
    }
    // The voice stands in the middle and draws its own rings into the figure, finer the higher it sings.
    const r = length(p).toVar();
    const at = r.mul(voice.x).toVar();
    const here = exp(r.mul(r).mul(-2.1)).mul(voice.y).toVar();
    sum.mulAssign(here.mul(0.75).min(0.9).oneMinus());
    sum.addAssign(vec3(cos(at), p.mul(sin(at).mul(voice.x).negate().div(max(r, 0.05)))).mul(here).mul(1.5));
    return sum;
  });
  const half = (): Node => vec2(u.aspect.mul(1.3), 1.62);

  const settle = Fn(() => {
    const grain = grains.element(instanceIndex);
    const chance = (salt: number): Node => hash(instanceIndex.add(int(seed).mul(6151)).add(salt * 104_729));
    const p = mix(grain.xy, vec2(chance(5), chance(6)).mul(2).sub(1).mul(half()), fresh).toVar();
    const here = plate(p).toVar();
    // Shaken about in proportion to the swing, and on the whole downhill toward stillness.
    const loose = abs(here.x).toVar();
    const angle = chance(1).mul(TAU);
    const hop = vec2(cos(angle), sin(angle)).mul(sqrt(chance(2))).mul(loose.mul(shake).add(0.012).add(kick.mul(0.11)));
    const slope = here.yz;
    const down = slope.mul(here.x).negate().div(max(length(slope), 2)).mul(0.42).mul(shake.mul(0.7).add(0.3));
    // A snare rakes the sand: strips of it are jerked to the left and right by turns.
    const strip = mod(floor(p.y.mul(7)), 2).mul(2).sub(1);
    const raked = vec2(strip, 0).mul(u.snare.mul(u.snare)).mul(u.motion).mul(chance(9).mul(0.7).add(0.3)).mul(4);
    const move = hop.mul(sqrt(u.dt)).mul(0.62).add(down.add(raked).mul(u.dt)).toVar();
    p.addAssign(move);
    // Whatever leaves one side comes back at the other.
    p.assign(mod(p.add(half()), half().mul(2)).sub(half()));
    const speed = mix(grain.z, length(move).div(max(u.dt, 0.001)), 0.12);
    const jump = max(grain.w.sub(u.dt.mul(3.2)), kick.mul(loose.mul(0.8).add(0.2)).mul(chance(3)))
      // Each note lifts a ring of sand, which runs outward.
      .max(exp(square(length(p).sub(voice.w.mul(2.1)).div(0.09)).negate()).mul(exp(voice.w.mul(-2.4))).mul(voice.y.min(1)).mul(chance(8)).mul(0.9)).toVar();
    grain.assign(vec4(p, speed, jump));
  })().compute(count);

  // The plate is seen from a little to one side, so that sand thrown up can be seen to rise.
  const project = (p: Node, high: Node): Node => {
    const turned = vec2(p.x.mul(cos(lean)).sub(p.y.mul(sin(lean))), p.x.mul(sin(lean)).add(p.y.mul(cos(lean)))).toVar();
    const deep = turned.y.mul(0.34).add(1.24).toVar();
    return vec4(turned.x.div(deep).div(u.aspect).mul(1.42), turned.y.mul(0.94).add(high.mul(0.3)).div(deep).mul(1.42).sub(0.08), 0, 1);
  };
  const dots = new NodeMaterial();
  const now = grains.toAttribute();
  dots.vertexNode = Fn(() => {
    const at = project(now.xy, now.w).toVar();
    return vec4(at.xy.add(positionGeometry.xy.mul(1.4).div(vec2(u.resolution)).mul(2)), 0, 1);
  })() as Node;
  dots.fragmentNode = vec4(1, varying(now.z), varying(now.w), 1);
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
    const wide = vec3(0).toVar();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      wide.addAssign(canvas.picture.sample(at.add(px.mul(vec2(Math.cos(a), Math.sin(a)).mul(i % 2 ? 2 : 5)))).rgb.div(8));
    }
    const much = here.x.mul(0.6).add(wide.x.mul(0.4)).div(usual).toVar();
    // Heaped sand catches light on the side toward the lamp.
    const side = wide.x.sub(canvas.picture.sample(at.add(px.mul(vec2(3, -4)))).x).div(usual).clamp(-1, 1);
    const speed = wide.y.div(max(wide.x, 1e-3)).toVar();
    const thrown = wide.z.div(max(wide.x, 1e-3)).toVar();
    const light = log(much.mul(1.6).add(1)).div(Math.log(9)).toVar();
    const p = at.sub(0.5).mul(vec2(u.aspect, 1)).toVar();
    const hue = cycle(u, light.mul(0.35).add(length(p).mul(0.5)).sub(u.flow.turns(0.04)).add(thrown.mul(0.5)));
    const sand = turnHue(hue, speed.mul(1.6).min(1.2)).mul(light).mul(side.mul(0.35).add(0.95)).mul(u.level.mul(0.25).add(0.95));

    // Under the sand, the plate itself glows where it swings.
    const deep = float(1.24);
    const y = at.y.oneMinus().mul(2).sub(1).add(0.08).div(1.42).toVar();
    const x = at.x.mul(2).sub(1).mul(u.aspect).div(1.42).toVar();
    // The way back from the screen to the plate.
    const v = y.mul(deep).div(float(0.94).sub(y.mul(0.34))).toVar();
    const w = x.mul(v.mul(0.34).add(deep)).toVar();
    const q = vec2(w.mul(cos(lean)).add(v.mul(sin(lean))), v.mul(cos(lean)).sub(w.mul(sin(lean))));
    const swing = plate(q).x.toVar();
    const under = u.palette(smoothstep(-1, 1, swing).mul(0.3).add(0.08))
      .mul(square(swing).min(1).mul(u.heardSoftly(0.08, length(q).mul(0.15)).mul(0.42).add(0.08)));
    const sung = turnHue(u.palette(0.86), -0.4).mul(exp(dot(q, q).mul(-2.6))).mul(square(cos(length(q).mul(voice.x)))).mul(voice.y).mul(0.24);
    const back = u.palette(exp(length(p).mul(-1.6)).mul(0.14)).mul(0.4);
    const c = under.add(back).add(sung).add(sand.mul(1.15));
    return vec4(mix(lit.picture.sample(at).rgb, c, glow), 1);
  })() as Node;
  const showQuad = new QuadMesh(show);

  let figure = -1;
  let from: Wave[] = FIGURES[0];
  let to: Wave[] = FIGURES[0];
  let morph = 1;
  let tilt = 0;
  let diagonal = 0;
  let turn = 0;
  let frame = 0;
  let pixels = 1;
  let lastNote = 0;

  return {
    name: 'sand',
    get output() { return lit.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      const wanted = m.phrase * 4 + Math.floor(m.phraseBeat / 8);
      if (wanted !== figure && morph >= 1) {
        from = to;
        to = FIGURES[((wanted % FIGURES.length) + FIGURES.length) % FIGURES.length];
        morph = figure < 0 ? 1 : 0;
        figure = wanted;
      }
      morph = Math.min(1, morph + m.dt / 1.6);
      const k = morph * morph * (3 - 2 * morph);
      // Low and high sounds favour perpendicular waves. Mids favour the diagonals.
      // Change the weighting gently so grains can collect along the standing waves.
      const calm = u.motion.value;
      const settleBands = 1 - Math.exp(-m.dt / 0.18);
      tilt += (0.48 * (m.bass - m.high) * calm - tilt) * settleBands;
      diagonal += (0.32 * (m.mid - 0.5 * (m.bass + m.high)) * calm - diagonal) * settleBands;
      const still: Wave = [0, 0, 0, 0];
      (waves as { value: Vector4 }[]).forEach((wave, i) => {
        // A wave that is only in one of the figures swells or dies where it stands.
        const a = from[i] ?? [...(to[i] ?? still).slice(0, 2), 0, 0];
        const b = to[i] ?? [...(from[i] ?? still).slice(0, 2), 0, 0];
        const x = a[0] + (b[0] - a[0]) * k;
        const y = a[1] + (b[1] - a[1]) * k;
        // Twice the wave angle gives the same weight to a wave and its reflection through the origin.
        const weight = 1 + ((x * x - y * y) * tilt + 2 * x * y * diagonal) / Math.max(1, x * x + y * y);
        wave.value.set(x, y, (a[2] + (b[2] - a[2]) * k) * weight, a[3] + (b[3] - a[3]) * k);
      });
      turn += m.dt * (0.1 + 0.12 * m.intensity) * calm;
      lean.value = Math.sin(turn) * 0.32;
      shake.value = (0.35 + 0.9 * m.level + 0.6 * m.drop) * (0.4 + 0.6 * calm);
      kick.value = m.kick * calm;
      const v = voice.value as Vector4;
      const follow = 1 - Math.exp(-m.dt / 0.07);
      v.x += (8 + 13 * m.pitch - v.x) * follow;
      v.y += (Math.min(1.2, m.lead * 1.5) * (0.4 + 0.6 * calm) - v.y) * follow;
      v.w = Math.min(9, v.w + m.dt);
      if (m.note > lastNote + 0.2 && v.w > 0.15) v.w = 0;
      lastNote = m.note;
      seed.value = frame = (frame + 1) % 100_003;
      keep.value = Math.exp(-m.dt / 0.07);
      usual.value = (count * 1.96) / pixels / (1 - keep.value + 1e-3);

      renderer.compute(settle);
      fresh.value = 0;
      canvas.advance(renderer, () => {
        fadeQuad.render(renderer);
        renderer.autoClear = false;
        renderer.render(graph, camera);
        renderer.autoClear = true;
      });
      glow.value = afterglow(m.dt, 0.05);
      lit.advance(renderer, () => showQuad.render(renderer));
    },
    restart() {
      fresh.value = 1;
    },
    resize(width: number, height: number) {
      canvas.fit(width, height, height);
      lit.fit(width, height, height);
      pixels = width * height;
    },
    dispose() {
      canvas.dispose();
      lit.dispose();
      settle.dispose();
      mesh.geometry.dispose();
      for (const material of [dots, fade, show]) material.dispose();
      grains.value.dispose();
    },
  };
};
