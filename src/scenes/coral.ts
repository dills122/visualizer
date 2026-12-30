import { NodeMaterial, QuadMesh, Vector4, type WebGPURenderer } from 'three/webgpu';
import { Fn, abs, atan, cos, dot, exp, float, length, max, mix, normalize, pow, reflect, sin, smoothstep, square, uniform, uv, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { cycle, turnHue } from '../render/colour';
import { Feedback, afterglow } from '../render/feedback';
import { SWIRL2_ROUND, swirl2 } from '../render/noise';
import type { Node } from '../render/tsl';
import type { Scene, SceneFactory } from './scene';

/** Steps of growth a second, whatever the frame rate. */
const PACE = 620;

/** Rates of feeding and dying that grow different things. */
const KINDS: [feed: number, die: number][] = [
  [0.0545, 0.062], // coral
  [0.03, 0.057], // mazes
  [0.0367, 0.0649], // cells that divide
  [0.039, 0.058], // worms and holes
  [0.026, 0.0545], // restless waves
  [0.046, 0.063], // threads
];

/** Radius scale for a fresh growth ring. Between counted beats, only an isolated kick without a grid can seed one. */
export class ReefSeeds {
  private beat: number | null = null;
  private lastKick = 0;
  private since = 9;

  step(m: Pick<MusicState, 'beatCount' | 'kick' | 'dt' | 'locked'>, motion: number): number {
    const counted = this.beat !== m.beatCount;
    const hit = m.kick > 0.4 && m.kick > this.lastKick + 0.25;
    this.lastKick = m.kick;
    this.beat = m.beatCount;
    this.since = Math.min(9, this.since + m.dt);
    if (!counted && (m.locked || !hit || this.since < 0.34)) return 0;
    this.since = 0;
    return counted ? 1 : (0.5 + 0.35 * m.kick) * motion;
  }
}

/**
 * Living coral: two chemicals, one eating the other, by Gray and Scott's rule. Which creature grows depends on two
 * numbers that the music moves. The whole dish slowly spreads outward, so there is always new room to grow into.
 */
export const createCoral: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const rows = quality === 'high' ? 432 : 270;
  const most = quality === 'high' ? 14 : 10;
  // Holds what has been eaten, not what is left: near zero, small numbers keep more digits.
  const dish = new Feedback();
  const lit = new Feedback();
  const kind = uniform(new Vector4(0.0545, 0.062, 0.03, 0.057));
  const spread = uniform(1);
  const spin = uniform(0);
  const drop = uniform(new Vector4(0, 0, 0, 0));
  /** Where the singer's last note fell, how strong it was, and how wide. */
  const sown = uniform(new Vector4(0, 0, 0, 0));
  /** Where along the reef the voice is now. */
  const stand = uniform(0);
  const start = uniform(1);
  const fresh = uniform(1);
  const size = uniform(rows);

  const grow = new NodeMaterial();
  grow.fragmentNode = Fn(() => {
    const at = uv().sub(0.5).mul(vec2(u.aspect, 1)).toVar();
    const px = float(1).div(size).toVar();
    // Everything drifts outward and round.
    const from = vec2(at.x.sub(at.y.mul(spin)), at.y.add(at.x.mul(spin))).mul(spread).toVar();
    const read = (x: number, y: number): Node => dish.picture.sample(from.add(vec2(x, y).mul(px)).div(vec2(u.aspect, 1)).add(0.5)).rg;
    const here = read(0, 0).toVar();
    const around = read(1, 0).add(read(-1, 0)).add(read(0, 1)).add(read(0, -1)).mul(0.2)
      .add(read(1, 1).add(read(-1, 1)).add(read(1, -1)).add(read(-1, -1)).mul(0.05)).sub(here).toVar();
    // Two kinds share the dish, and the border between them wanders.
    const share = smoothstep(-0.35, 0.35, swirl2(at.mul(1.1), u.clock.hand(0.05, SWIRL2_ROUND)).x);
    const rates = mix(kind.xy, kind.zw, share).toVar();
    const eaten = here.x.oneMinus().mul(square(here.y)).toVar();
    const next = here.add(vec2(
      around.x.add(eaten).sub(rates.x.mul(here.x)),
      around.y.mul(0.5).add(eaten).sub(rates.x.add(rates.y).mul(here.y)),
    )).clamp(0, 1).toVar();
    // A beat sows a ring of new life.
    const ring = exp(square(length(at.sub(drop.xy)).sub(drop.w).div(px.mul(2.2))).negate()).mul(drop.z);
    const bud = exp(square(length(at.sub(sown.xy)).sub(sown.w).div(px.mul(2.6))).negate()).mul(sown.z);
    next.y.assign(max(next.y, max(ring, bud).mul(0.5)));
    const first = vec2(0.5, smoothstep(0.62, 0.7, sin(at.x.mul(23)).mul(sin(at.y.mul(19).add(at.x.mul(7)))).add(swirl2(at.mul(5), float(3)).x.mul(0.5))).mul(0.5));
    return vec4(mix(next, first.mul(vec2(first.y.mul(2), 1)), start), 0, 1);
  })() as Node;
  const growQuad = new QuadMesh(grow);

  const show = new NodeMaterial();
  show.fragmentNode = Fn(() => {
    // A snare shakes the dish like jelly, in quick narrow waves.
    const still = uv().sub(0.5).mul(vec2(u.aspect, 1)).toVar();
    const at = uv().add(vec2(sin(still.y.mul(44)), sin(still.x.mul(44))).mul(u.snare).mul(u.motion).mul(0.011)).toVar();
    const p = at.sub(0.5).mul(vec2(u.aspect, 1)).toVar();
    const px = vec2(1.2).div(size).div(vec2(u.aspect, 1)).toVar();
    const read = (x: number, y: number): Node => dish.picture.sample(at.add(px.mul(vec2(x, y)))).rg;
    const here = read(0, 0).toVar();
    const slope = vec2(read(1, 0).y.sub(read(-1, 0).y), read(0, 1).y.sub(read(0, -1).y)).toVar();
    const n = normalize(vec3(slope.mul(-5.5), 1)).toVar();
    const lampAt = normalize(vec3(cos(u.clock.angle(0.25)).mul(0.7), sin(u.clock.angle(0.25)).mul(0.7), 0.65)).toVar();
    const lamp = max(dot(n, lampAt), 0).toVar();
    const flesh = smoothstep(0.08, 0.32, here.y).toVar();
    const r = length(p).toVar();
    // Sound spreads through the reef from the middle.
    const voice = u.heardSoftly(abs(atan(p.y, p.x)).div(Math.PI).mul(0.75), r.mul(0.9)).toVar();
    const deep = here.x.toVar();
    const skin = turnHue(cycle(u, deep.mul(0.75).add(r.mul(0.35)).sub(u.flow.turns(0.03))), here.y.mul(2.4).sub(0.5));
    const c = skin.mul(lamp.mul(0.85).add(0.12)).mul(flesh).mul(voice.mul(0.8).add(0.55)).toVar();
    c.addAssign(u.palette(0.96).mul(pow(max(reflect(vec3(0, 0, -1), n).dot(lampAt), 0), 22)).mul(flesh).mul(0.5));
    // Growing tips are where the food is still fresh.
    const tip = smoothstep(0.12, 0.3, here.y).mul(smoothstep(0.62, 0.35, deep));
    c.addAssign(u.palette(0.82).mul(tip).mul(u.heardSoftly(0.06, r.mul(0.6)).mul(0.9).add(0.12)));
    const water = u.palette(deep.mul(0.22).add(0.03)).mul(u.heardSoftly(0.1, r.mul(0.8)).mul(0.5).add(0.35)).mul(flesh.oneMinus());
    c.addAssign(water);
    // The tune swims over the reef: it starts where the voice stands, as high as it is sung, and spreads to both sides,
    // and whatever lives under it lights up in a colour of its own.
    const past = abs(p.x.sub(stand)).mul(1.8).toVar();
    const tune = u.sung(past).toVar();
    const lane = p.y.add(tune.y.sub(0.45).mul(0.82)).add(sin(p.x.mul(8).add(u.clock.angle(0.9))).mul(0.012)).div(tune.x.mul(0.05).add(0.035)).toVar();
    const lit2 = smoothstep(0.06, 0.45, tune.x).mul(exp(past.mul(-0.75))).toVar();
    const swim = exp(square(lane).negate()).mul(lit2).toVar();
    const song = turnHue(u.palette(0.86), past.mul(0.7).add(2.1)).toVar();
    // In its own colour, but hardly brighter than before, or a quick tune would flash.
    const light = vec3(0.2126, 0.7152, 0.0722);
    const hued = song.mul(dot(c, light).mul(1.2).add(0.05).div(max(dot(song, light), 0.05)));
    c.assign(mix(c, hued, swim.mul(flesh).mul(0.95)));
    c.addAssign(song.mul(exp(abs(lane).mul(-1.1))).mul(lit2).mul(0.09));
    const burst = exp(square(length(p.sub(vec2(stand, u.pitch.sub(0.45).mul(-0.82)))).sub(u.note.oneMinus().mul(0.34)).div(0.028)).negate());
    c.addAssign(song.mul(burst).mul(u.note).mul(u.lead.min(1)).mul(0.4));
    c.mulAssign(smoothstep(1.15, 0.3, r).mul(0.5).add(0.5));
    return vec4(mix(lit.picture.sample(at).rgb, c, fresh), 1);
  })() as Node;
  const showQuad = new QuadMesh(show);

  let owed = 0;
  /** Steps still to take before the dish looks alive. A few a frame, so nothing stalls. */
  let early = 0;
  let lastWidth = 0;
  const seeds = new ReefSeeds();
  let phrase = -1;
  let sowed = 0;
  let lastNote = 0;
  let since = 9;
  let sway = 0;
  let target: number[] = [...KINDS[0], ...KINDS[1]];

  return {
    name: 'coral',
    get output() { return lit.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      const wanted = m.phrase * 2 + Math.floor(m.phraseBeat / 16);
      if (wanted !== phrase) {
        const pick = (i: number) => KINDS[((i % KINDS.length) + KINDS.length) % KINDS.length];
        target = [...pick(wanted), ...pick(wanted + 2)];
        if (phrase < 0) kind.value.fromArray(target);
        phrase = wanted;
      }
      const ease = 1 - Math.exp(-m.dt / 1.5);
      const now: number[] = kind.value.toArray();
      kind.value.fromArray(now.map((v, i) => v + (target[i] - v) * ease));
      drop.value.z = 0;
      const scale = seeds.step(m, u.motion.value);
      if (scale > 0) {
        sowed++;
        const a = sowed * 2.39996;
        const r = 0.12 + 0.3 * ((sowed * 0.618) % 1);
        drop.value.set(Math.cos(a) * r * u.aspect.value, Math.sin(a) * r, 0.5 + 0.5 * m.level, (0.02 + 0.06 * m.bass) * scale);
      }
      sway = (sway + m.dt * 0.35 * u.motion.value) % (Math.PI * 2);
      stand.value = 0.3 * Math.sin(sway) * u.aspect.value;
      sown.value.z = 0;
      since += m.dt;
      if (m.note > lastNote + 0.2 && since > 0.15) {
        since = 0;
        sown.value.set(stand.value, (0.45 - m.pitch) * 0.82, Math.min(1, m.lead * 1.4), 0.025);
      }
      lastNote = m.note;
      if (start.value === 1) {
        dish.advance(renderer, () => growQuad.render(renderer));
        start.value = 0;
        spread.value = 1;
        spin.value = 0;
        early = 260;
      }
      owed = Math.min(owed + m.dt * PACE * (0.6 + 0.6 * m.intensity), most);
      const due = Math.floor(owed);
      owed -= due;
      const extra = Math.min(early, 20);
      early -= extra;
      const steps = due + extra;
      const calm = u.motion.value;
      spread.value = 1 - (m.dt / Math.max(1, steps)) * (0.012 + 0.05 * m.intensity + 0.08 * m.drop) * calm;
      spin.value = (m.dt / Math.max(1, steps)) * 0.02 * Math.sin(u.clock.now * 0.1) * calm;
      for (let i = 0; i < steps; i++) {
        dish.advance(renderer, () => growQuad.render(renderer));
        drop.value.z = 0;
        sown.value.z = 0;
      }
      fresh.value = afterglow(m.dt, 0.05);
      lit.advance(renderer, () => showQuad.render(renderer));
    },
    restart() {
      start.value = 1;
    },
    resize(width: number, height: number) {
      lit.fit(width, height, height);
      const { width: w, height: h } = dish.fit(width, height, rows);
      if (size.value !== h || Math.abs(lastWidth - w) > 1) start.value = 1;
      size.value = h;
      lastWidth = w;
    },
    dispose() {
      dish.dispose();
      lit.dispose();
      grow.dispose();
      show.dispose();
    },
  };
};
