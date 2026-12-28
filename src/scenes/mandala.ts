import { NodeMaterial, QuadMesh, Vector2, Vector4, type WebGPURenderer } from 'three/webgpu';
import { Fn, abs, atan, cos, dot, exp, float, floor, fract, int, length, log, max, min, mix, pow, sin, smoothstep, step, uniform, uniformArray, uv, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { kicked } from '../render/colour';
import { Feedback, afterglow } from '../render/feedback';
import type { Node } from '../render/tsl';
import { gold } from '../render/voice';
import { RECIPES, ringOf, type Ring } from './petals';
import { Click, Snares } from './drums';
import type { Scene, SceneFactory } from './scene';
import { Notes, heightOf } from './singer';

const TAU = Math.PI * 2;
/** Each ring is this much larger than the one inside it. */
const RATIO = 1.3;
const L = Math.log(RATIO);
/** How many rings a petal reaches across, at rest. */
const REACH = 2.1;
/** Rings from the smallest that can be seen to past the corners. */
const RINGS = 24;
/** Where the smallest ring begins, in heights of the picture. */
const HEART = 0.012;

/**
 * A mandala that blossoms without end. New rings of petals open in the middle and push the old ones outward, each a
 * little different, so the figure is always turning into the next one. Beats run outward through the petals.
 */
export const createMandala: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const rows = quality === 'high' ? 1080 : 540;
  const layers = quality === 'high' ? 4 : 3;
  const canvas = new Feedback();
  const fresh = uniform(1);
  const jitter = uniform(new Vector2());
  /** How far the newest ring has opened, 0..1. */
  const growth = uniform(0);
  const breath = uniform(0);
  const star = uniform(0);
  const time = uniform(0);
  /** The singer is one ring of the flower: which one, by its note, and how strongly it sings. */
  const voiceAt = uniform(8);
  const sings = uniform(0);
  const since = uniform(9);
  const shapes = Array.from({ length: RINGS }, () => new Vector4(16, 0.5, 1, 0));
  const looks = Array.from({ length: RINGS }, () => new Vector4(0, 0, 3, 0));
  const shape4 = uniformArray(shapes);
  const look4 = uniformArray(looks);

  const draw = new NodeMaterial();
  draw.fragmentNode = Fn(() => {
    const p = kicked(u, uv().add(jitter).sub(0.5).mul(vec2(u.aspect, 1)), 0.38).toVar();
    const r = max(length(p), 0.0005).toVar();
    const angle = atan(p.y, p.x).toVar();
    // Everything is measured in rings from the smallest. The whole figure swells into a star and back.
    const swell = cos(angle.mul(8).add(time.mul(0.6))).mul(star).add(cos(angle.mul(4).sub(time.mul(0.35))).mul(star).mul(0.7));
    const at = log(r.div(HEART)).div(L).add(swell).sub(growth).toVar();
    const pixel = float(1.3).div(u.resolution.y).div(r.mul(L)).toVar();
    const far = r.mul(1.1).toVar();

    // The night behind the petals, with rays.
    const ray = cos(angle.mul(16).add(time.mul(0.5))).mul(0.5).add(0.5);
    const c = u.dye(at.mul(0.08).add(time.mul(0.02))).mul(ray.mul(0.1).add(0.05)).toVar();

    // From the largest ring that reaches here to the smallest, each lying on the last.
    for (let j = 0; j < layers; j++) {
      const n = floor(at).sub(j).toVar();
      const slot = n.clamp(0, RINGS - 1);
      const s = shape4.element(int(slot)).toVar();
      const k = look4.element(int(slot)).toVar();
      const petals = s.x;
      const voice = u.heardSoftly(fract(k.x.mul(0.2).add(k.z.mul(0.09))).mul(0.75), far.mul(1.1)).toVar();
      const beat = u.heardSoftly(0.05, far.mul(1.1)).toVar();
      // Low notes are sung by the petals near the heart and high ones by those far out. They stretch, and turn to gold,
      // and every new note sends a gust outward from there.
      const off = n.add(0.6).sub(voiceAt).toVar();
      const chosen = exp(off.div(0.85).pow2().negate()).mul(sings).toVar();
      const gust = exp(off.sub(since.mul(11)).div(1.2).pow2().negate()).mul(exp(since.mul(-2.6))).toVar();
      const tall = voice.mul(0.28).add(chosen.mul(1.25)).add(gust.mul(0.7)).add(breath).add(REACH * 0.8).toVar();
      const h = at.sub(n).div(tall).toVar(); // 0 at the foot of the petal, 1 at its tip
      const half = float(Math.PI / L).div(petals).toVar();
      const lean = s.w.sub(floor(s.w.div(4).add(0.5)).mul(4)).toVar(); // the lobes are packed above the lean
      const lobes = floor(s.w.div(4).add(0.5)).mul(0.05);
      const around = angle.add(k.y).div(L).add(lean.mul(half).mul(h).mul(h).mul(1.6));
      const w = fract(around.div(half.mul(2))).sub(0.5).mul(half).mul(2).toVar();
      // The outline: rises to its widest place, and closes to a tip.
      const v = h.clamp(0.0001, 1).toVar();
      const curve = pow(v, log(0.5).div(log(s.y))).toVar();
      const wide = pow(sin(curve.mul(Math.PI)).max(1e-4), s.z.mul(step(s.y, v)).add(step(v, s.y).mul(0.45)))
        .mul(half).mul(cos(v.mul(TAU * 3.5)).mul(lobes).add(float(1).sub(lobes))).mul(0.98).toVar();
      const d = abs(w).sub(wide).mul(0.8).toVar();
      d.assign(max(d, max(h.negate(), h.sub(1)).mul(tall)));
      const inside = smoothstep(pixel, pixel.negate(), d).toVar();

      const e = d.negate().div(half).toVar(); // how far in from the edge, 0 at the edge
      const level = min(e.mul(1.5), min(h, h.oneMinus()).mul(1.8)).max(0).toVar();
      const banded = min(level.mul(k.z).mul(1.05), k.z.sub(1.01)).toVar();
      const band = floor(banded).toVar();
      const within = fract(banded).toVar();
      const soft = pixel.div(half).mul(k.z).mul(1.6).add(0.05).toVar();
      // Too small for bands: the petal is one colour, and never grey.
      const clear = smoothstep(0.8, 0.3, soft).toVar();
      const paint = mix(u.dye(k.x.mul(0.2).sub(smoothstep(0.75, 0.15, h).mul(0.2))), u.dye(k.x.add(band.mul(2)).mul(0.2)), clear).mul(smoothstep(0, 1, within).mul(0.5).add(0.5)).toVar();
      // Veins, fine and in the next dye.
      const vein = pow(abs(sin(w.div(half).mul(11).add(h.mul(3)))), 8).mul(step(band, 0.5));
      paint.assign(mix(paint, u.dye(k.x.add(1).mul(0.2)).mul(0.8), vein.mul(0.6).mul(clear)));
      paint.mulAssign(smoothstep(0, soft, min(within, within.oneMinus())).mul(0.6).add(0.4).max(clear.oneMinus()));
      // Pearls along the edge, and a jewel near the tip, lit by the ring's own pitch.
      const string = vec2(fract(h.mul(tall).mul(5)).sub(0.5).div(5), e.sub(0.12).mul(half));
      const pearl = smoothstep(0.075, 0.045, length(string)).mul(smoothstep(0.14, 0.2, h)).mul(smoothstep(0.92, 0.85, h));
      paint.assign(mix(paint, u.palette(0.9).mul(voice.mul(0.55).add(0.3)), pearl.mul(smoothstep(0.05, 0.02, pixel))));
      const jewel = length(vec2(w, h.sub(s.y.mul(0.35).add(0.38)).mul(tall))).div(half).toVar();
      const gem = u.dye(k.x.add(2.5).mul(0.2)).mul(beat.mul(1.1).add(0.35)).mul(smoothstep(0.3, 0, jewel).mul(0.8).add(0.5));
      paint.assign(mix(paint, u.palette(0.05), smoothstep(0.31, 0.29, jewel)));
      paint.assign(mix(paint, gem, smoothstep(0.24, 0.22, jewel)));
      // Gold as bright as what it lies over, since a voice changes its petals many times a second.
      const metal = gold(smoothstep(0, 1, within)).toVar();
      const light = vec3(0.2126, 0.7152, 0.0722);
      const gilt = metal.mul(dot(paint, light).div(dot(metal, light)).clamp(0.6, 1.25)).mul(vein.mul(0.3).oneMinus());
      paint.assign(mix(paint, gilt, chosen.mul(1.25).add(gust.mul(0.35)).min(0.9).mul(jewel.greaterThan(0.31).select(1, 0.2))));
      // Lit from the middle: a petal is bright at the tip and dark where it goes under the next ring.
      paint.mulAssign(h.mul(0.8).add(0.36)).mulAssign(beat.mul(0.22).add(0.86));
      paint.mulAssign(smoothstep(0, pixel.mul(1.5).add(0.05), d.negate()).mul(0.9).add(0.1));

      c.mulAssign(smoothstep(0, 0.42, d).mul(0.62).add(0.38)); // its shadow on those behind
      c.assign(mix(c, paint, inside));
    }
    // The heart, where new petals come from.
    const heart = exp(r.mul(-34)).mul(u.heardSoftly(0.06, 0).mul(0.9).add(0.3));
    c.addAssign(u.palette(0.85).mul(heart));
    c.mulAssign(max(c.r, max(c.g, c.b)).mul(1.25).add(0.55)); // deeper darks, brighter lights
    return vec4(mix(canvas.picture.sample(uv()).rgb, vec3(c).clamp(0, 6), fresh), 1);
  })() as Node;
  const quad = new QuadMesh(draw);

  /** The rings that can be seen, smallest first, with how far each has turned. */
  let rings: (Ring & { turned: number })[] = [];
  const notes = new Notes();
  const snares = new Snares();
  const clicked = new Click();
  let pushed = 0;
  let born = 0;
  let recipe = 0;
  let phrase = 0;
  let wander = 0;
  let frame = 0;
  let begun = false;
  let [columns, lines] = [2, 2];
  const add = () => { rings.unshift({ ...ringOf(born++, recipe), turned: 0 }); };

  return {
    name: 'mandala',
    get output() { return canvas.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      const calm = 0.35 + 0.65 * u.motion.value;
      if (!begun) {
        rings = [];
        recipe = ((m.phrase % RECIPES) + RECIPES) % RECIPES;
        phrase = m.phrase;
        // A finished flower to begin with, whose outer half is of an older kind.
        const now = recipe;
        recipe = (now + RECIPES - 1) % RECIPES;
        for (let i = 0; i < RINGS; i++) {
          if (i === 14) recipe = now;
          add();
        }
      }
      if (m.phrase !== phrase) {
        phrase = m.phrase;
        recipe = (recipe + 1) % RECIPES;
      }
      growth.value += m.dt * (0.22 + 0.4 * m.level + 0.28 * m.intensity + 2.6 * m.drop) * calm;
      // A new note opens a new ring in the middle, quickly but not at once.
      since.value = notes.begins(m) ? 0 : Math.min(9, since.value + m.dt);
      if (since.value === 0) pushed += 0.14 * calm;
      const push = pushed * (1 - Math.exp(-m.dt * 7));
      pushed -= push;
      growth.value += push;
      const quick = 1 - Math.exp(-m.dt * 5);
      sings.value += (Math.min(1, m.lead * 1.6) - sings.value) * (1 - Math.exp(-m.dt * (m.lead * 1.6 > sings.value ? 7 : 1.8)));
      const radius = 0.17 * 2.3 ** heightOf(m.pitch);
      voiceAt.value += (Math.log(radius / HEART) / L - growth.value - voiceAt.value) * quick;
      while (growth.value >= 1) {
        voiceAt.value += 1;
        growth.value -= 1;
        add();
        rings.length = RINGS;
      }
      wander = (wander + m.dt * (0.3 + 0.5 * m.intensity) * calm) % (TAU * 100);
      time.value = wander;
      const ease = 1 - Math.exp(-m.dt * 6);
      breath.value += ((0.35 * m.bass + 0.3 * m.drop) * calm - breath.value) * ease;
      star.value += ((0.18 + 0.3 * Math.sin(wander * 0.21) + 0.35 * m.intensity) * 0.8 * calm - star.value) * (1 - Math.exp(-m.dt));
      // The snare turns every other ring by half a petal, so that the figure clicks into another.
      if (snares.strikes(m)) clicked.owe(0.5 * calm);
      const half = clicked.take(m.dt);
      rings.forEach((ring, i) => {
        ring.turned = (ring.turned + m.dt * ring.spin * (0.05 + 0.12 * m.mid + 0.25 * m.drop) * calm + (ring.spin > 0 ? (half * TAU) / ring.petals : 0)) % TAU;
        shapes[i].set(ring.petals, ring.widest, ring.point, Math.round(ring.lobes * 20) * 4 + ring.curl);
        looks[i].set(ring.dye, ring.turned, ring.bands, 0);
      });

      frame = (frame + 1) % 8;
      jitter.value.set((((frame * 5) % 8) / 8 - 0.44) / columns, (((frame * 3) % 8) / 8 - 0.44) / lines);
      fresh.value = begun ? afterglow(m.dt, 0.05) : 1;
      begun = true;
      canvas.advance(renderer, () => quad.render(renderer));
    },
    restart() {
      begun = false;
    },
    resize(width: number, height: number) {
      ({ width: columns, height: lines } = canvas.fit(width, height, rows));
      begun = false;
    },
    dispose() {
      canvas.dispose();
      draw.dispose();
    },
  };
};
