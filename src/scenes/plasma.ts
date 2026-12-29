import { NodeMaterial, QuadMesh, Vector2, Vector3, Vector4, type WebGPURenderer } from 'three/webgpu';
import { Fn, cos, dot, exp, float, floor, hash, length, max, mix, mod, normalize, pow, select, sin, smoothstep, sqrt, square, step, uniform, uniformArray, uv, vec2, vec3, vec4, Loop } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { turnHue } from '../render/colour';
import { Feedback, afterglow } from '../render/feedback';
import { swirl2, swirl3 } from '../render/noise';
import { Trace } from '../render/trace';
import { Tide } from '../render/tide';
import type { Node } from '../render/tsl';
import { Arcs } from './arcs';
import { Notes } from './notes';
import { heightOf } from './singer';
import type { Scene, SceneFactory } from './scene';

/** Radius of the ball in the middle, where that of the glass is 1. */
const BALL = 0.12;
const BRANCHES = 6;

/**
 * A plasma globe. Filaments grope from the ball in the middle to the glass, branch on the way, push each other apart
 * and rush to wherever a kick touches the glass. Sound runs outward along them, each hearing its own pitch. At a drop
 * they break out of the globe and reach for the edges of the view.
 */
export const createPlasma: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const high = quality === 'high';
  const mains = high ? 15 : 11;
  const arcs = new Arcs(mains);
  const ends = arcs.ends.map(() => new Vector4());
  // xyz carries the trailing direction. The spare component controls how far the branches spread.
  const trails = arcs.ends.map(() => new Vector4());
  const end = uniformArray(ends);
  const trail = uniformArray(trails);
  /** Radius of the glass, in a view 1 high. */
  const glass = uniform(0.44);
  const crawl = uniform(0);
  /** How strongly somebody sings; seconds since the last note, and how strong it was. */
  const sing = uniform(0);
  const noted = uniform(new Vector2(9, 0));
  /** How far the other filaments draw back for the singer. Slow, so that gaps between words do not show. */
  const heed = uniform(0);
  const escape = uniform(0);
  const held = uniform(0);
  const touch = uniform(new Vector3(0, 0, 1));

  const flat = (p: Node): Node => p.xy.div(p.z.mul(-0.22).add(1)).mul(glass);
  /** Which filament a line belongs to, and which of its branches it is. The first branch is the filament itself. */
  const solo = (i: Node): Node => step(i, 0.5);
  const main = (copy: Node): Node => floor(copy.div(BRANCHES).add(0.01));
  const twig = (copy: Node): Node => mod(copy, BRANCHES);
  /** A branch leaves its filament this far along. */
  const fork = (copy: Node): Node => select(twig(copy).lessThan(0.5), 0, hash(copy.add(13)).mul(0.5).add(0.22));
  const along = (t: Node, copy: Node): Node => mix(fork(copy), 1, t);

  /** A place on a filament in the globe, whose glass is 1 from the middle. */
  const spot = (t: Node, copy: Node): Node => {
    const i = main(copy);
    const s = along(t.clamp(0, 1), copy).toVar();
    const other = solo(i).oneMinus();
    const to = end.element(i.toInt()).xyz;
    const from = trail.element(i.toInt());
    const way = normalize(mix(from.xyz, to, s.mul(s))).toVar();
    const r = mix(float(BALL), escape.mul(hash(i.add(3)).mul(0.9).add(0.8)).add(1), s).toVar();
    // Loose in the middle, tied at both ends.
    const free = sin(s.mul(Math.PI)).mul(0.85).add(s.mul(0.15).mul(other)).add(escape.mul(s).mul(0.8)).toVar();
    const seed = vec3(i.mul(3.1), i.mul(1.7), crawl);
    const bend = swirl3(way.mul(r).mul(1.8).add(seed), crawl.mul(0.8)).mul(0.2);
    const crackle = swirl3(way.mul(r).mul(7.5).add(seed.yzx), crawl.mul(2.1)).mul(u.high.mul(0.05).add(0.034));
    // A snare kinks the other filaments into a zigzag, leaving the lead legible.
    const kink = vec3(sin(s.mul(41).add(i)), sin(s.mul(37).add(i.mul(2))), cos(s.mul(43))).mul(u.snare).mul(u.motion).mul(0.085).mul(other);
    // Branches spread from where they fork, and each ends on the glass by itself.
    const past = s.sub(fork(copy)).max(0);
    const aside = vec3(hash(copy.add(31)), hash(copy.add(57)), hash(copy.add(91))).sub(0.5).mul(twig(copy).min(1)).mul(past).mul(from.w);
    const p = way.mul(r).add(bend.add(crackle).add(kink).mul(free)).add(aside).toVar();
    // Whatever bends it, a filament stays between the ball and the glass, until a drop lets it out.
    return p.mul(r.div(max(length(p), 0.05)));
  };

  const lines = new Trace({
    uniforms: u, points: high ? 150 : 90, copies: mains * BRANCHES,
    place: (t, copy) => flat(spot(t, copy)),
    width: (t, copy) => {
      const s = along(t, copy);
      const i = main(copy);
      const trunk = twig(copy).lessThan(0.5);
      return end.element(i.toInt()).w.mul(0.0024).add(0.0009).mul(glass.mul(1.6).add(0.35))
        .mul(select(trunk, 1, 0.55)).mul(mix(1.35, 0.75, s))
        .mul(mix(heed.mul(-0.25).add(1), select(trunk, 3.1, 1.5), solo(i)));
    },
    light: (t, copy) => {
      const i = main(copy);
      const s = along(t, copy).toVar();
      const strength = end.element(i.toInt()).w;
      const deep = spot(t, copy).z.mul(0.4).add(0.62).clamp(0.16, 1.1);
      const voice = u.heardSoftly(i.div(mains).mul(0.8), s.mul(0.45)).mul(0.9).add(u.heard(i.div(mains).mul(0.8), s.mul(0.45)).mul(0.35)).add(0.4);
      const tone = mix(0.9, 0.52, smoothstep(0, 0.6, s)).add(smoothstep(0.75, 1, s).mul(0.22));
      const ending = select(twig(copy).lessThan(0.5), smoothstep(1, 0.92, t), smoothstep(0, 0.08, t).mul(smoothstep(1, 0.7, t).mul(0.75).add(0.25)));
      // The singer keeps its own colour and strength, independent of the bass band at index zero.
      const glow = turnHue(u.palette(tone), hash(i.add(40)).sub(0.5).mul(0.7).sub(s.mul(0.45)))
        .mul(strength.mul(2.3).add(0.2)).mul(heed.mul(-0.45).add(1)).mul(voice);
      return mix(glow, vec3(u.singer).mul(strength).mul(2.3), solo(i)).mul(deep).mul(ending)
        .mul(select(twig(copy).lessThan(0.5), 1, 0.5)).mul(smoothstep(1, 0.6, s).mul(escape).add(escape.oneMinus()).add(0.1).min(1));
    },
  });

  const back = new NodeMaterial();
  back.fragmentNode = Fn(() => {
    const p = uv().sub(0.5).mul(vec2(u.aspect, -1)).toVar();
    const q = p.div(glass).toVar();
    const r = length(q).toVar();
    const bass = u.heardSoftly(0.06, r.mul(0.25)).toVar();
    const colour = u.palette(exp(r.mul(-0.9)).mul(0.2).add(0.02)).mul(bass.mul(0.45).add(0.3)).toVar();
    // Gas: thin violet smoke, brighter toward the middle.
    const gas = swirl2(q.mul(1.5).add(swirl2(q.mul(1.1), crawl.mul(0.13)).mul(0.6)), crawl.mul(0.21)).toVar();
    const inside = smoothstep(1.005, 0.985, r).toVar();
    colour.addAssign(turnHue(u.palette(length(gas).mul(0.16).add(0.2)), gas.x.mul(0.25).sub(0.3)).mul(exp(r.mul(-1.7))).mul(inside).mul(bass.mul(0.55).add(0.35)).mul(0.5));

    // Where each filament meets the glass it lights a small patch; where the glass is touched, a large one.
    const n = vec3(q, sqrt(r.mul(r).oneMinus().max(0))).toVar();
    Loop({ start: 1, end: mains }, ({ i }: { i: Node }) => {
      const e = end.element(i).toVar();
      const near = exp(length(q.sub(flat(e.xyz).div(glass))).mul(-26)).mul(e.z.mul(0.35).add(0.65)).mul(e.w);
      colour.addAssign(turnHue(u.palette(0.68), hash(float(i).add(40)).sub(0.5).mul(0.7).sub(0.45)).mul(near).mul(inside).mul(0.95));
    });
    const finger = exp(length(n.sub(touch)).mul(-6)).mul(held).mul(inside);
    colour.addAssign(turnHue(u.palette(0.72), float(-0.4)).mul(finger).mul(0.7));

    // Each note rings the glass where the singer touches it.
    const spotted = length(q.sub(flat(end.element(0).xyz).div(glass))).toVar();
    const rung = spotted.sub(noted.x.mul(1.5)).toVar();
    const pitched = vec3(u.singer);
    colour.addAssign(pitched.mul(exp(square(rung.div(0.035)).negate())).mul(exp(noted.x.mul(-2.6))).mul(noted.y).mul(inside).mul(0.35));
    // The bolt ends in a small bright spot, as if a finger were held there.
    colour.addAssign(mix(pitched, vec3(1), exp(spotted.mul(-24)).mul(0.6)).mul(exp(square(spotted.div(0.078)).negate()).mul(1.5).add(exp(spotted.mul(-7)).mul(0.14))).mul(sing).mul(inside));

    // The glass: clear in the middle, bright at the rim, with a window and a lamp in it.
    const rim = pow(r.min(1), 14).mul(inside);
    colour.addAssign(u.palette(0.55).mul(rim).mul(bass.mul(0.35).add(0.14)));
    // A lamp across the room, bent into a thin crescent.
    const crescent = exp(square(r.sub(0.9).div(0.022)).negate()).mul(smoothstep(0.6, 0.95, dot(q, normalize(vec2(-0.62, 0.78))).div(max(r, 1e-3))));
    colour.addAssign(u.palette(0.95).mul(crescent).mul(0.16));
    const halo = exp(r.sub(1).max(0).mul(-5.5)).mul(inside.oneMinus());
    colour.addAssign(u.palette(0.4).mul(halo).mul(bass.mul(0.35).add(0.08)));

    // The ball: dark metal, glowing where the filaments leave it.
    const b = q.div(BALL).toVar();
    const br = length(b).toVar();
    const bn = vec3(b, sqrt(br.mul(br).oneMinus().max(0))).toVar();
    const metal = u.palette(0.3).mul(max(dot(bn, normalize(vec3(-0.5, 0.7, 0.6))), 0).mul(0.6).add(0.12))
      .add(u.palette(0.9).mul(pow(br, 3)).mul(u.beat.mul(0.35).mul(u.motion).add(bass.mul(0.5)).add(0.35)));
    colour.assign(mix(colour, metal, smoothstep(1.02, 0.96, br)));
    colour.addAssign(u.palette(0.85).mul(exp(br.sub(1).max(0).mul(-1.6))).mul(smoothstep(0.96, 1.02, br)).mul(bass.mul(0.5).add(0.4)).mul(0.5));
    return vec4(colour, 1);
  })() as Node;
  const backQuad = new QuadMesh(back);

  const raw = new Feedback();
  const canvas = new Feedback();
  const fresh = uniform(1);
  const show = new NodeMaterial();
  show.fragmentNode = Fn(() => {
    const now = raw.picture.sample(uv()).rgb.toVar();
    // The trails of light climb a little as they fade, like hot gas.
    const old = canvas.picture.sample(uv().add(vec2(0, u.dt.mul(0.06)))).rgb;
    const peak = max(now.r, max(now.g, now.b));
    return vec4(mix(old, now.div(square(peak.sub(3).max(0)).mul(0.05).add(1)).clamp(0, 8), fresh), 1);
  })() as Node;
  const showQuad = new QuadMesh(show);

  const crawled = new Tide(600);
  const notes = new Notes();
  let height = 0;
  let reach = 0;
  let lastLead = 0;
  let lastPitch = 0;
  let first = true;

  return {
    name: 'plasma',
    get output() { return canvas.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      const calm = u.motion.value;
      arcs.step(m.dt * (0.4 + 0.6 * calm), { kick: m.kick * (0.3 + 0.7 * m.intensity) * calm, drop: m.drop, level: m.level });
      arcs.ends.forEach((e, i) => {
        ends[i].set(...e, arcs.strength[i]);
        trails[i].set(...arcs.trails[i], 2.3);
      });
      // A sustained chord can have a strong lead level too. Listen for a syllable before taking the foreground.
      notes.hear(m);
      noted.value.set(notes.ago, notes.strength * calm);
      const singing = Math.min(1, Math.max(0, 2.4 - notes.ago));
      const lead = Math.min(1, m.lead * 1.6) * singing * (0.4 + 0.6 * calm);
      sing.value += (lead - sing.value) * afterglow(m.dt, lead > sing.value ? 0.05 : 0.2);
      heed.value += (lead - heed.value) * afterglow(m.dt, 0.6);

      // Pitch runs up the near face of the glass. Hold it through the unreliable tail of a fading vowel.
      if (singing > 0 && m.lead > 0.15 && m.lead >= lastLead - m.dt && Math.abs(m.pitch - lastPitch) < 5 * m.dt) {
        height += (heightOf(m.pitch) - height) * afterglow(m.dt * calm, 0.05);
      }
      lastLead = m.lead;
      lastPitch = m.pitch;

      // Each syllable bows the bolt and spreads its branches, even on a repeated pitch.
      const strike = notes.strength * Math.exp(-notes.ago / 0.15) * calm;
      reach += (strike - reach) * afterglow(m.dt, 0.04);
      // Keep the contact in view in portrait and when the camera moves in.
      const y = height * (0.26 + 0.5 * calm) * Math.min(1, 0.44 / glass.value);
      const side = Math.sqrt(1 - y * y);
      const x = side * (0.4 + 0.58 * reach) * Math.min(1, 0.38 * u.aspect.value / glass.value);
      const z = Math.sqrt(1 - x * x - y * y);
      ends[0].set(x, y, z, sing.value * 0.8);
      trails[0].set(x * 0.65, y * 0.5 - reach * 0.8, z, 1.1 + reach * 2.4);
      touch.value.set(...arcs.touch);
      held.value += (arcs.held - held.value) * (1 - Math.exp(-m.dt / 0.05));
      escape.value += (Math.min(1, m.drop * 1.4) * calm - escape.value) * (1 - Math.exp(-m.dt / 0.09));
      // Loud stretches are watched with the nose against the glass.
      const wanted = m.intensity > 0.35 && Math.floor(m.phraseBeat / 16) % 2 === 1 ? 0.74 : 0.44;
      glass.value += (wanted - glass.value) * (1 - Math.exp(-m.dt / 1.6));
      crawl.value = crawled.move(m.dt * (0.35 + 0.75 * m.intensity) * calm);
      raw.advance(renderer, () => {
        backQuad.render(renderer);
        lines.draw(renderer);
      });
      fresh.value = first ? 1 : afterglow(m.dt, 0.075);
      first = false;
      canvas.advance(renderer, () => showQuad.render(renderer));
    },
    restart() {
      first = true;
    },
    resize(w: number, h: number) {
      raw.fit(w, h, h);
      canvas.fit(w, h, h);
    },
    dispose() {
      raw.dispose();
      canvas.dispose();
      lines.dispose();
      back.dispose();
      show.dispose();
    },
  };
};
