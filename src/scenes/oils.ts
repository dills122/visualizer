import { NodeMaterial, QuadMesh, Vector2, Vector4, type WebGPURenderer } from 'three/webgpu';
import { Fn, atan, cos, dot, exp, float, floor, fract, length, max, mix, normalize, pow, sin, smoothstep, step, uniform, uv, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { Clock } from '../render/clock';
import { Feedback, afterglow } from '../render/feedback';
import { SWIRL2_ROUND, swirl2 } from '../render/noise';
import type { Node } from '../render/tsl';
import { gold as goldOf } from '../render/voice';
import { Click, Snares } from './drums';
import type { Scene, SceneFactory } from './scene';
import { Notes, heightOf } from './singer';

const TAU = Math.PI * 2;
const PRESSES = 3;
/** Fingers' breadths: how wide a press is, in heights of the picture. */
const FINGER = 0.09;

/**
 * A liquid light show, as thrown on the walls of the Fillmore: coloured oil and water between two clock glasses on a
 * projector, pressed to the beat. The oil draws itself into cells by its own tension, and light has to pass through
 * two layers of dye, so where they cross the colours multiply.
 */
export const createOils: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const rows = quality === 'high' ? 432 : 288;
  /** r: oil or water, 0..1. g, b: the dye, as a direction round the colour loop. a: the gold that a voice pours. */
  const glass = new Feedback();
  const lit = new Feedback();
  const start = uniform(1);
  const fresh = uniform(1);
  const size = uniform(rows);
  const time = new Clock();
  const stir = uniform(0.03);
  /** Each press: where, how hard, and the dye that comes with it. */
  const presses = Array.from({ length: PRESSES }, () => uniform(new Vector4(0, 0, 0, 0)));
  /** The singer: where, how strongly it pours, and how hard a new note presses. */
  const singer = uniform(new Vector4(0, 0, 0, 0));
  const tilt = uniform(new Vector2());
  const share = uniform(0.5);
  /** A pinch of droplets shaken over everything: which pinch, how big they have grown, and how many. */
  const spray = uniform(new Vector4(0, 1, 0, 0));
  const plate = uniform(0);
  const hue = uniform(0);
  const family = uniform(0);

  const flow = new NodeMaterial();
  flow.fragmentNode = Fn(() => {
    const p = uv().sub(0.5).mul(vec2(u.aspect, 1)).toVar();
    const px = float(1).div(size).toVar();
    const drift = swirl2(p.mul(1.15), time.hand(1, SWIRL2_ROUND)).mul(stir).add(swirl2(p.mul(3.1).add(4), time.hand(1.7, SWIRL2_ROUND)).mul(stir.mul(0.4))).add(tilt).toVar();
    const dyed = vec2(0).toVar();
    const poured = float(0).toVar();
    for (const press of presses) {
      // Squeezed liquid has nowhere to go but outward, slower the further it gets.
      const d = p.sub(press.xy).toVar();
      const far = dot(d, d).add(FINGER * FINGER).toVar();
      drift.addAssign(d.div(far).mul(press.z).mul(exp(far.mul(-9))));
      const under = exp(far.div(-FINGER * FINGER * 0.9).add(1)).mul(press.z.mul(12).min(1));
      dyed.addAssign(vec2(cos(press.w), sin(press.w)).mul(under));
      poured.addAssign(under);
    }
    const near2 = p.sub(singer.xy).toVar();
    const sungFar = dot(near2, near2).toVar();
    drift.addAssign(near2.div(sungFar.add(0.004)).mul(singer.w.add(singer.z.mul(0.012))).mul(exp(sungFar.mul(-14))));
    const back = p.sub(drift.mul(u.dt)).div(vec2(u.aspect, 1)).add(0.5).toVar();
    const texel = vec2(px.div(u.aspect), px).toVar();
    const read = (x: number, y: number, k: Node): Node => glass.picture.sample(back.add(texel.mul(vec2(x, y)).mul(k)));
    const here = read(0, 0, 1).toVar();
    // Tension: the edge of the oil shortens wherever it can.
    const near = read(1, 0, 1.5).add(read(-1, 0, 1.5)).add(read(0, 1, 1.5)).add(read(0, -1, 1.5)).mul(0.125)
      .add(read(0.7, 0.7, 2.1).add(read(-0.7, 0.7, 2.1)).add(read(0.7, -0.7, 2.1)).add(read(-0.7, -0.7, 2.1)).mul(0.0625)).add(here.mul(0.25)).toVar();
    // How much oil there is round about. Where it is crowded it thins, so it never takes all, and never dies out.
    const wide = float(0).toVar();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + 0.2;
      wide.addAssign(read(Math.cos(a), Math.sin(a), size.mul(i % 2 ? 0.2 : 0.09)).r.div(8));
    }
    const pace = u.dt.mul(30).min(1.5).toVar();
    const oil = mix(here.r, near.r, pace.mul(0.6).min(0.9)).toVar();
    const lean = share.sub(wide).mul(0.55);
    oil.addAssign(oil.mul(oil.oneMinus()).mul(oil.sub(0.5).add(lean)).mul(pace).mul(2.4));
    oil.addAssign(poured.mul(oil.oneMinus()).mul(pace).mul(0.35));
    const dye = mix(here.gb, near.gb, pace.mul(0.25)).toVar();
    dye.assign(mix(dye, dyed.div(max(poured, 1e-3)), poured.mul(pace).mul(0.3).min(1)));
    // Droplets of either liquid, each with a dye of its own, growing where they fall.
    for (const [cells, seed] of [[7, 0], [15, 5.3]] as const) {
      const grid = p.mul(cells).add(spray.x.mul(vec2(0.37, 0.71))).toVar();
      const cell = floor(grid).toVar();
      const pick = (k: number): Node => fract(sin(dot(cell, vec2(12.99, 78.23)).add(spray.x.mul(3.17)).add(seed + k)).mul(4375.85));
      const a = pick(0).toVar();
      const b = pick(1.7).toVar();
      const big = b.mul(0.24).add(0.12).toVar();
      const from = length(fract(grid).sub(vec2(a, fract(a.mul(7.3))).mul(0.3).add(0.35))).toVar();
      const falls = step(fract(a.mul(17.7)), spray.z).mul(smoothstep(big.mul(spray.y), big.mul(spray.y).sub(0.05), from)).mul(spray.w).toVar();
      oil.assign(mix(oil, step(0.5, b), falls.mul(pace).mul(0.6).min(1)));
      // Mostly like what is being poured, and now and then its opposite.
      const own = hue.add(a.sub(0.5).mul(0.9)).add(step(0.62, fract(b.mul(9.1))).mul(2.7));
      dye.assign(mix(dye, vec2(cos(own), sin(own)), falls.mul(pace).mul(0.6).min(1)));
    }
    dye.divAssign(max(length(dye), 0.05).max(length(dye).mul(0.98)));
    const gold = here.a.mul(exp(u.dt.mul(-0.6))).add(exp(sungFar.div(-0.0022)).mul(singer.z).mul(pace).mul(0.2)).toVar();

    const sown = swirl2(p.mul(2.4), float(3)).toVar();
    const seed = swirl2(p.mul(1.1).add(9), float(1));
    const angle = atan(seed.y, seed.x).mul(1.5);
    const first = vec4(smoothstep(-0.05, 0.05, sown.x.add(sown.y.mul(0.4))), cos(angle), sin(angle), 0);
    return mix(vec4(oil.clamp(0, 1), dye.clamp(-1, 1), gold.clamp(0, 1)), first, start);
  })() as Node;

  /** One plate of glass: how much of each colour gets through, and which way its edges bend the light. */
  const through = (at: Node, other: number): { colour: Node; bend: Node; edge: Node; seen: Node; sheet: Node } => {
    const place = vec2(at).div(vec2(u.aspect, 1)).add(0.5).toVar();
    const e = float(1.6).div(size).toVar();
    const step = vec2(e.div(u.aspect), e).toVar();
    const read = (x: number, y: number): Node => glass.picture.sample(place.add(step.mul(vec2(x, y))));
    const seen = read(0, 0).toVar();
    const slope = vec4(read(1, 0).ra.sub(read(-1, 0).ra), read(0, 1).ra.sub(read(0, -1).ra)).toVar();
    const bend = slope.xz;
    // Cells are thickest in the middle. Looking further afield tells the middle from the rim.
    const body = float(0).toVar();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      const far = i % 2 ? 24 : 8;
      body.addAssign(read(Math.cos(a) * far, Math.sin(a) * far).r.div(6));
    }
    const is = smoothstep(0.42, 0.58, seen.r).toVar();
    // Two families of colour at a time, one for oil and one for water. Every pour differs a little within its own.
    // A pool is never one flat colour: the hue drifts from its rim to its middle, and across the plate.
    const thick = mix(body.oneMinus(), body, is).toVar();
    const drift = thick.mul(0.16).add(sin(dot(vec2(at), vec2(3.1, 4.3 - other * 6)).add(seen.y.mul(2))).mul(0.09)).toVar();
    const oil = u.dye(family.add(seen.y.mul(0.24)).add(other * 0.38).add(drift));
    const water = u.dye(family.add(0.5).add(seen.z.mul(0.2)).add(other * 0.31).sub(drift));
    // Dye lets less light through the thicker it lies, and some pours are stronger than others.
    const strong = seen.z.mul(0.28).add(1);
    const colour = mix(water.mul(thick.mul(-0.75).add(1.05)), oil.mul(thick.mul(-0.95).add(1.5)), is).mul(strong).toVar();
    const edge = seen.r.mul(seen.r.oneMinus()).mul(4).toVar();
    return { colour, bend, edge, seen, sheet: slope.yw };
  };

  const show = new NodeMaterial();
  show.fragmentNode = Fn(() => {
    const p = uv().sub(0.5).mul(vec2(u.aspect, 1)).toVar();
    const upper = through(p.mul(0.94), 0);
    // The second plate lies turned over the first, and slides.
    const c = cos(plate);
    const s = sin(plate);
    const q = p.add(upper.bend.mul(0.05)).toVar();
    const lower = through(vec2(q.x.mul(c).sub(q.y.mul(s)), q.x.mul(s).add(q.y.mul(c)).negate()).mul(0.55).add(vec2(0.13, -0.07)), 1);
    // The lamp under the plates listens: every distance from the middle to its own pitch, a moment later.
    const r = length(p).toVar();
    const lamp = u.heardSoftly(r.mul(0.6), r.mul(0.5)).mul(0.45).add(u.heardSoftly(0.06, r.mul(0.7)).mul(0.3)).add(0.55).mul(smoothstep(1.25, 0.2, r).mul(0.6).add(0.4));
    const light = upper.colour.mul(lower.colour.mul(1.25).add(0.4)).mul(lamp).toVar();
    // Edges are lenses: a dark line where light is thrown aside, a bright one where it lands.
    const lampAt = normalize(vec2(sin(u.clock.angle(0.13)), cos(u.clock.angle(0.13))));
    const caught = dot(upper.bend, lampAt).toVar();
    light.mulAssign(upper.edge.mul(0.9).oneMinus());
    light.mulAssign(lower.edge.mul(0.5).oneMinus());
    light.addAssign(u.dye(r).add(0.12).mul(pow(max(caught, 0), 3)).mul(0.9));
    // Real dyes are purer than a product of three numbers makes them.
    light.assign(max(mix(vec3(dot(light, vec3(0.3, 0.5, 0.2))), light, 1.22), 0));
    // Gold floats on top of everything, as liquid metal: it mirrors the dyes round it and the lamp above. Its skin is
    // never still, and its outline gives way to the pools it lies on.
    const poured = upper.seen.a.add(upper.seen.r.sub(0.5).mul(0.14)).toVar();
    const film = smoothstep(0.24, 0.3, poured).toVar();
    const skin = vec2(sin(p.y.mul(17).add(upper.seen.g.mul(2)).add(time.angle(2.3))), sin(p.x.mul(15).add(upper.seen.b.mul(2)).sub(time.angle(3.1)))).mul(0.42);
    const lean = upper.sheet.mul(-6).add(skin).toVar();
    const normal = normalize(vec3(lean, 0.75)).toVar();
    const mirrored = lit.picture.sample(uv().add(normal.xy.mul(0.24))).rgb;
    const high = max(dot(normal, normalize(vec3(lampAt.mul(0.75), 0.8))), 0).toVar();
    const metal = goldOf(high.mul(high)).mul(high.mul(0.85).add(0.12)).add(mirrored.mul(vec3(0.75, 0.5, 0.2)).mul(0.5)).toVar();
    metal.addAssign(vec3(1, 0.85, 0.55).mul(pow(high, 60)).mul(0.75));
    metal.mulAssign(smoothstep(0.27, 0.46, poured).mul(0.75).add(0.25));
    light.mulAssign(smoothstep(0.1, 0.24, poured).mul(film.oneMinus()).mul(0.65).oneMinus());
    light.assign(mix(light, metal, film));
    light.mulAssign(max(light.r, max(light.g, light.b)).mul(1.3).add(0.6));
    return vec4(mix(lit.picture.sample(uv()).rgb, light.clamp(0, 6), fresh), 1);
  })() as Node;

  const flowQuad = new QuadMesh(flow);
  const showQuad = new QuadMesh(show);
  const notes = new Notes();
  const snares = new Snares();
  const clicked = new Click();
  let beat = -1;
  let count = 0;
  let since = 1;
  let early = 0;
  let lastWidth = 0;
  let turned = 0.6;

  return {
    name: 'oils',
    get output() { return lit.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      const calm = 0.35 + 0.65 * u.motion.value;
      since += m.dt;
      for (const press of presses) press.value.z *= Math.exp(-m.dt * 4.5);
      const due = beat < 0 || (m.beatCount !== beat && since > 0.33) || (!m.locked && since > 2.4 - 1.6 * m.level);
      if (due) {
        beat = m.beatCount;
        since = 0;
        count++;
        const a = count * 2.399963;
        const r = 0.12 + 0.34 * ((count * 0.618) % 1);
        // A colour far from the last, so that neighbours fight.
        hue.value = (Math.floor(count / 6) * 2.51 + (count % 6) * 0.35) % TAU;
        presses[count % PRESSES].value.set(Math.cos(a) * r * u.aspect.value, Math.sin(a) * r, (0.035 + 0.06 * m.bass + 0.03 * m.intensity) * calm, hue.value + (count % 3 === 2 ? 2.7 : 0));
      }
      if (due) spray.value.set(count % 97, 0, 0.04 + 0.1 * m.high + 0.03 * m.intensity, 1);
      // The snare raps on the glass: bubbles jump up everywhere, and the lower plate slips round a notch.
      const rap = snares.strikes(m);
      if (rap) {
        spray.value.set((count * 7 + 31) % 97, 0, 0.34, 1);
        clicked.owe(0.11 * calm);
      }
      if (m.drop > 0.97) spray.value.set((count + 40) % 97, 0, 0.6, 1);
      spray.value.y = Math.min(1, spray.value.y + m.dt * 4);
      if (spray.value.y >= 1) spray.value.w = 0;
      if (m.drop > 0.97) presses[0].value.set(0, 0, 0.24 * calm, hue.value + 2.2);
      const quick = 1 - Math.exp(-m.dt * 5);
      singer.value.x = Math.sin(u.clock.now * 0.27) * 0.3 * u.aspect.value;
      singer.value.y += (-heightOf(m.pitch) * 0.36 - singer.value.y) * quick;
      singer.value.z = Math.max(0, m.lead * 1.4 - 0.15);
      singer.value.w = notes.begins(m) ? 0.028 * calm : singer.value.w * Math.exp(-m.dt * 6);
      time.now += m.dt * (0.12 + 0.3 * m.mid);
      stir.value = (0.012 + 0.05 * m.level + 0.05 * m.intensity + 0.12 * m.drop) * calm;
      tilt.value.set(Math.sin(u.clock.now * 0.31), Math.cos(u.clock.now * 0.23)).multiplyScalar(0.012 * calm);
      tilt.value.x += 0.45 * snares.jolt * calm;
      share.value = 0.5 + 0.1 * Math.sin((m.phraseBeat / 32) * TAU) + 0.12 * m.bass;
      turned = (turned + m.dt * (0.015 + 0.03 * m.intensity + 0.1 * m.drop) * calm + clicked.take(m.dt)) % TAU;
      plate.value = turned;
      family.value = (family.value + m.dt * (0.008 + 0.012 * m.intensity + 0.12 * m.drop)) % 1;

      if (start.value === 1) {
        glass.advance(renderer, () => flowQuad.render(renderer));
        start.value = 0;
        early = 40;
        fresh.value = 1;
      } else {
        fresh.value = afterglow(m.dt, 0.035);
      }
      const steps = 1 + Math.min(early, 4);
      early = Math.max(0, early - 4);
      for (let i = 0; i < steps; i++) glass.advance(renderer, () => flowQuad.render(renderer));
      lit.advance(renderer, () => showQuad.render(renderer));
    },
    restart() {
      start.value = 1;
    },
    resize(width: number, height: number) {
      lit.fit(width, height, Math.round(height * 0.92));
      const { width: w, height: h } = glass.fit(width, height, rows);
      if (size.value !== h || Math.abs(lastWidth - w) > 1) start.value = 1;
      size.value = h;
      lastWidth = w;
    },
    dispose() {
      glass.dispose();
      lit.dispose();
      flow.dispose();
      show.dispose();
    },
  };
};
