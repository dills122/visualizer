import { DataTexture, DataUtils, HalfFloatType, LinearFilter, NodeMaterial, QuadMesh, RedFormat, Vector2, type WebGPURenderer } from 'three/webgpu';
import { Fn, If, abs, atan, cos, dot, exp, float, floor, fract, hash, length, max, min, mix, mod, sin, smoothstep, sqrt, square, step, texture, uniform, uv, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { Clock } from '../render/clock';
import { cycle, turnHue } from '../render/colour';
import { Feedback, afterglow } from '../render/feedback';
import { Lights } from '../render/lights';
import { Trace } from '../render/trace';
import type { Node } from '../render/tsl';
import { Snares } from './drums';
import { ARRANGEMENTS, Dial, LAYERS } from './layers';
import type { Scene, SceneContext } from './scene';
import { ACROSS, DOWN, Sheet } from './sheet';
import { Star } from './star';
import { Tune, singerColour } from './tune';

const TAU = Math.PI * 2;
const WINGS = 6;
const STRANDS = 7;
/** Seconds of the tune along a wing. */
const REACH = 0.65;
const RINGS = 5;
const DOTS = 24;
const SPARKS = 220;
/** Lines of the sheet: along it, across it, and the same again above. */
const LINES = DOWN + ACROSS / 2;

/** For looking at one arrangement: it then never changes. */
export interface Fixed { arrangement?: number }

/**
 * After the light synthesizers of Jeff Minter. Nothing here but light added to black, in two pictures drawn from their own
 * last frames. Each pushes the past of the other about by its colours, and turns its hue where it is bright, so that light
 * blooms wherever two layers cross. Every layer hears its own part of the sound.
 *
 * The voice is the layer that bends all the others. It opens wings from the middle, that sweep up with a high note and
 * down with a deep one, and the whole picture leans after them and takes on their colour.
 */
export const createLumen = ({ uniforms: u, quality }: SceneContext, fixed: Fixed = {}): Scene => {
  const behind = new Feedback();
  const before = new Feedback();
  const seen = new Feedback();
  const fresh = uniform(1);
  const time = new Clock();
  const ticks = uniform(0.5);
  const there = Object.fromEntries(LAYERS.map((name) => [name, uniform(0)])) as Record<(typeof LAYERS)[number], Node>;
  /** For the picture behind in x and the one in front in y: how far they are pushed about, drawn out and turned. */
  const push = uniform(new Vector2());
  const out = uniform(new Vector2());
  const turn = uniform(new Vector2());
  const bend = uniform(0.3);
  const wings = uniform(4);
  const facing = uniform(0);
  const tune = new Tune();
  const sings = uniform(0);
  const lean = uniform(0);
  /** How far the colour of the voice has spread from the middle. */
  const spread = uniform(0);
  const knock = uniform(0);

  const turned = (p: Node, a: Node): Node => vec2(p.x.mul(cos(a)).sub(p.y.mul(sin(a))), p.x.mul(sin(a)).add(p.y.mul(cos(a))));
  const toUv = (p: Node): Node => p.div(vec2(u.aspect, 1)).mul(vec2(0.5, -0.5)).add(0.5);
  const fromUv = (): Node => uv().sub(0.5).mul(vec2(2, -2)).mul(vec2(u.aspect, 1));

  /** The last frame of `own`, pushed about by the colours of `other`, a little dimmer. */
  const past = (p: Node, own: Feedback, other: Feedback, by: Node, outward: Node, round: Node, lasts: number): Node => {
    const force = other.picture.sample(uv()).rgb.toVar();
    const r = length(p).toVar();
    const k = round.mul(0.012).add(lean.mul(r.mul(0.5).add(0.2)).mul(0.055)).add(knock.mul(0.03)).mul(ticks);
    const at = turned(p.mul(float(1).sub(outward.mul(0.014).add(sings.mul(0.012)).mul(ticks))), k).toVar();
    // Red and green say where to; grey light has no say.
    at.subAssign(vec2(force.r.sub(force.g), force.g.sub(force.b)).clamp(-1, 1).mul(by).mul(ticks).mul(0.05));
    const old = own.picture.soft(toUv(at), vec2(float(0.0012).div(u.aspect), 0.0012).mul(sqrt(ticks))).rgb.toVar();
    old.assign(old.mul(exp(ticks.mul(-1 / lasts))).sub(ticks.mul(0.002)).max(0));
    return old.div(max(old.r, max(old.g, old.b)).sub(0.55).max(0).mul(ticks).mul(0.7).add(1));
  };

  /** A tunnel whose bend travels along it. Its walls are what was heard, going by. */
  const tunnel = (p: Node): Node => {
    const q = p.toVar();
    const deep = float(1).toVar();
    for (let i = 0; i < 2; i++) {
      deep.assign(float(1.5).div(max(length(q), 0.05)));
      q.assign(p.sub(vec2(sin(deep.mul(0.45).sub(time.angle(0.7))), cos(deep.mul(0.37).sub(time.angle(0.53)))).mul(deep.min(6).mul(0.4)).mul(bend).mul(0.17)));
    }
    const r = length(q).toVar();
    deep.assign(float(1.5).div(max(r, 0.05)));
    const a = atan(q.y, q.x).div(TAU).toVar();
    // The walls are tiled with lamps, one for each pitch, and what was heard goes by on them. Threads wind round between.
    const tile = vec2(a.mul(24), deep.mul(1.7).sub(time.turns(0.55))).toVar();
    const which = abs(floor(tile.x).add(0.5).div(12)).toVar();
    const sound = u.heardSoftly(which.mul(0.85), deep.mul(0.2).min(3.8)).toVar();
    const off = abs(fract(tile).sub(0.5)).toVar();
    const lamps = square(smoothstep(0.47, 0.06, max(off.x, off.y))).mul(square(sound).mul(1.7).add(0.07));
    const thread = sin(a.mul(TAU * 5).sub(deep.mul(1.5)).add(time.angle(0.6))).mul(0.5).add(0.5);
    const threads = square(square(square(thread))).mul(sound.mul(0.7).add(0.15));
    const far = smoothstep(0.05, 0.55, r);
    return u.dye(deep.mul(0.055).sub(time.turns(0.05))).mul(lamps).add(u.dye(deep.mul(0.055).sub(time.turns(0.05)).add(0.35)).mul(threads).mul(sin(time.angle(0.19)).mul(0.3).add(0.5))).mul(far);
  };

  /** Rows of lamps, low notes in the middle and high ones outside, and what they showed runs up and down from there. */
  const rows = (p: Node): Node => {
    const cells = vec2(p.x.div(u.aspect).mul(11), p.y.mul(8)).toVar();
    const cell = floor(cells.abs()).toVar();
    const loud = u.heardSoftly(cell.x.add(0.5).div(12), cell.y.mul(0.11)).toVar();
    const q = abs(fract(cells.abs()).sub(0.5)).toVar();
    const lamp = smoothstep(0.5, 0.18, max(q.x, q.y.mul(1.5)).add(loud.oneMinus().mul(0.22)));
    return cycle(u, cell.x.div(14).add(cell.y.mul(0.05)).sub(time.turns(0.04))).mul(lamp).mul(loud.mul(0.9).add(0.12)).mul(exp(cell.y.mul(-0.13)));
  };

  const drawBehind = new NodeMaterial();
  drawBehind.fragmentNode = Fn(() => {
    const p = fromUv().toVar();
    const c = past(p, behind, before, push.x, out.x, turn.x, 5).toVar();
    If(there.tunnel.greaterThan(0.01), () => { c.addAssign(tunnel(p).mul(there.tunnel).mul(ticks).mul(0.3)); });
    If(there.rows.greaterThan(0.01), () => { c.addAssign(rows(p).mul(there.rows).mul(ticks).mul(0.55)); });
    return vec4(c, 1);
  })() as Node;
  const behindQuad = new QuadMesh(drawBehind);
  const drawBefore = new NodeMaterial();
  drawBefore.fragmentNode = Fn(() => vec4(past(fromUv().toVar(), before, behind, push.y, out.y, turn.y, 6), 1))() as Node;
  const beforeQuad = new QuadMesh(drawBefore);

  // The sheet on its springs, seen from above its near edge, and once more as a ceiling.
  const sheet = new Sheet();
  const knots = new Uint16Array(ACROSS * DOWN);
  const net = new DataTexture(knots, ACROSS, DOWN, RedFormat, HalfFloatType);
  net.magFilter = net.minFilter = LinearFilter;
  net.needsUpdate = true;
  const heightOn = (at: Node): Node => (texture(net, at.mul(vec2(ACROSS - 1, DOWN - 1)).add(0.5).div(vec2(ACROSS, DOWN))) as Node).level(0).r;
  /** Where on the sheet step `t` of line `n` lies, 0..1 both ways. */
  const onSheet = (t: Node, n: Node): Node => {
    const line = mod(n, LINES);
    const lengthwise = step(DOWN - 0.5, line);
    return mix(vec2(t, line.div(DOWN - 1)), vec2(line.sub(DOWN).div(ACROSS / 2 - 1), t), lengthwise).clamp(0, 1);
  };
  const mesh = new Trace({
    uniforms: u, points: 54, copies: LINES * 2,
    place: (t, n) => {
      const at = onSheet(t, n).toVar();
      const away = at.y.mul(1.7).add(0.62);
      const below = heightOn(at).mul(0.62).sub(0.47).div(away);
      return vec2(at.x.sub(0.5).mul(u.aspect).mul(1.75).div(away), below.mul(step(LINES - 0.5, n).mul(-2).add(1)));
    },
    width: (t, n) => float(0.0022).div(onSheet(t, n).y.mul(1.2).add(0.6)),
    light: (t, n) => {
      const at = onSheet(t, n).toVar();
      const high = heightOn(at).toVar();
      return u.dye(high.mul(0.55).add(at.y.mul(0.25)).add(time.turns(0.03))).mul(abs(high).mul(1.9).add(0.2)).mul(at.y.mul(0.75).oneMinus())
        .mul(there.sheet).mul(ticks.min(2)).mul(0.8);
    },
  });

  const star = new Star(u, (at) => cycle(u, at.add(time.turns(0.05))), time.angle(1.3));
  /** Rings of dots that turn against each other, each as wide as its pitch is loud. */
  const rings = new Lights({
    uniforms: u, count: RINGS * DOTS,
    place: (i) => {
      const ring = floor(i.div(DOTS)).toVar();
      const loud = u.heardSoftly(ring.div(RINGS).mul(0.8).add(0.05), 0).toVar();
      const a = i.div(DOTS).mul(TAU).add(time.angle(0.3).mul(mod(ring, 2).mul(2).sub(1)));
      const r = ring.mul(0.1).add(0.09).add(loud.mul(0.09)).mul(sin(a.mul(3).add(time.angle(0.4)).add(ring)).mul(0.13).add(1));
      return vec3(cos(a).mul(r), sin(a).mul(r), loud.mul(0.009).add(0.0045));
    },
    light: (i) => cycle(u, floor(i.div(DOTS)).mul(0.13).add(time.turns(0.06))).mul(u.heardSoftly(floor(i.div(DOTS)).div(RINGS).mul(0.8).add(0.05), 0).mul(1.1).add(0.18)).mul(there.rings).mul(ticks.min(2)).mul(0.9),
  });
  const depthOf = (i: Node): Node => fract(hash(i.add(7)).sub(time.turns(0.22))).mul(0.97).add(0.03);
  /** Sparks that fly out of the deep, for the highs. */
  const sparks = new Lights({
    uniforms: u, count: SPARKS,
    place: (i) => {
      const deep = depthOf(i).toVar();
      const at = vec2(hash(i.add(331)), hash(i.add(977))).sub(0.5).mul(vec2(u.aspect, 1)).mul(0.5);
      return vec3(at.div(deep), float(0.0016).div(deep).min(0.022));
    },
    light: (i) => {
      const deep = depthOf(i);
      const loud = u.heardSoftly(hash(i.add(53)).mul(0.4).add(0.6), 0).mul(1.6).add(0.1);
      return mix(u.palette(0.95), u.dye(hash(i.add(71))), 0.55).mul(smoothstep(1, 0.6, deep)).mul(smoothstep(0.03, 0.09, deep)).mul(loud).mul(there.sparks).mul(ticks.min(2));
    },
  });

  const own = singerColour(u);
  /** The voice: wings of light from the middle, bent by the tune that runs out along them. */
  const strands = {
    uniforms: u, points: 90, copies: WINGS * STRANDS,
    place: (t: Node, c: Node) => {
      const sung = tune.at(t.mul(REACH)).toVar();
      const strand = mod(c, STRANDS).sub((STRANDS - 1) / 2).div((STRANDS - 1) / 2);
      const a = floor(c.div(STRANDS)).div(wings).mul(TAU).add(facing).add(sung.y.mul(1.15).mul(t)).add(strand.mul(sung.x.mul(0.34).add(0.03)).mul(sin(t.mul(Math.PI * 0.8).add(0.3))));
      return vec2(cos(a), sin(a)).mul(t.mul(1.05).add(0.02).add(u.wave(t).mul(0.02)));
    },
  };
  const sung = (t: Node, c: Node): Node => own.mul(smoothstep(0.06, 0.45, tune.at(t.mul(REACH)).x)).mul(step(floor(c.div(STRANDS)), wings.sub(0.5)))
    .mul(smoothstep(1, 0.55, t)).mul(smoothstep(0, 0.12, t));
  /** What the feedback gets of it, to carry off, and the strands themselves. */
  const wake = new Trace({ ...strands, width: () => float(0.003), light: (t, c) => sung(t, c).mul(ticks.min(2)).mul(0.24) });
  const voice = new Trace({
    ...strands,
    width: (t) => tune.at(t.mul(REACH)).x.mul(0.0022).mul(tune.justNow.mul(0.8).add(1)).add(0.0008),
    light: (t, c) => mix(sung(t, c), sung(t, c).add(u.palette(0.9).mul(sung(t, c))), 0.6).mul(exp(square(t.sub(tune.justNow.oneMinus().mul(1.1)).div(0.22)).negate()).mul(tune.justNow).mul(1.8).add(0.75)).mul(fresh),
  });

  const show = new NodeMaterial();
  show.fragmentNode = Fn(() => {
    const p = fromUv().toVar();
    const r = length(p).toVar();
    // The whole picture leans the way the voice goes, and comes a little nearer.
    const at = turned(p, lean.mul(u.motion).mul(0.24).mul(smoothstep(1.9, 0, r).add(0.3))).mul(sings.mul(-0.08).sub(tune.justNow.mul(0.13)).mul(u.motion).add(1)).toVar();
    const a = behind.picture.sample(toUv(at)).rgb.toVar();
    const b = before.picture.sample(toUv(at)).rgb.toVar();
    const [la, lb] = [a, b].map((c) => dot(c, vec3(0.3, 0.5, 0.2)).toVar());
    // Where one is bright, the other turns its hue.
    const c = turnHue(a, lb.min(1).mul(2.1)).add(turnHue(b, la.min(1).mul(-1.5))).toVar();
    // The tunnel is drawn afresh as well, or its walls would be a blur. The light in front of it bends it like glass.
    If(there.tunnel.greaterThan(0.01), () => { c.addAssign(turnHue(tunnel(at.add(vec2(b.r.sub(b.g), b.g.sub(b.b)).clamp(-1, 1).mul(0.16))), lb.min(1).mul(2.1)).mul(there.tunnel).mul(1.15)); });
    c.addAssign(a.mul(b).mul(1.6));
    c.addAssign(before.picture.soft(toUv(at), vec2(float(0.03).div(u.aspect), 0.03)).rgb.mul(0.3));
    // The voice runs out from the middle, and all that is lit turns its hue as it passes.
    const taken = smoothstep(spread, spread.sub(0.45), r).mul(sings).toVar();
    c.assign(turnHue(c, taken.mul(1.7)).mul(taken.mul(-0.4).add(1)));
    const peak = max(c.r, max(c.g, c.b)).toVar();
    c.mulAssign(min(peak.mul(1.9).add(0.22), 1.3)).divAssign(peak.sub(0.5).max(0).mul(0.75).add(1));
    c.assign(max(c, c.r.mul(0.12)));
    return vec4(mix(seen.picture.sample(uv()).rgb, c, fresh), 1);
  })() as Node;
  const showQuad = new QuadMesh(show);

  const snares = new Snares();
  /** Every setting sways by itself and is thrown by a part of the sound. */
  const dials = {
    outBehind: new Dial({ rest: 0.8, sway: 0.4, every: 23, jump: 0.7 }),
    outBefore: new Dial({ rest: 0.8, sway: 0.5, every: 31, jump: 0.9 }),
    turnBehind: new Dial({ rest: 0.6, sway: 0.8, every: 37, jump: 0.5 }),
    turnBefore: new Dial({ rest: 0.7, sway: 0.7, every: 29, jump: 0.8 }),
    push: new Dial({ rest: 0.75, sway: 0.35, every: 19, jump: 0.8 }),
    bend: new Dial({ rest: 0.5, sway: 0.35, every: 17, jump: 0.5 }),
    flare: new Dial({ rest: 0.02, sway: 0.02, every: 13, jump: 0.42 }),
  };
  let arrangement = -1;
  let phrase = 0;
  let stayed = 0;
  let begun = false;
  let kicked = 0;

  return {
    name: 'lumen',
    get output() { return seen.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      const calm = 0.4 + 0.6 * u.motion.value;
      stayed += m.dt;
      // At every phrase, and by itself where there is no beat to count.
      if (arrangement < 0) arrangement = ((m.phrase % ARRANGEMENTS.length) + ARRANGEMENTS.length) % ARRANGEMENTS.length;
      else if ((m.phrase !== phrase && stayed > 5) || stayed > 26) [arrangement, stayed] = [(arrangement + 1) % ARRANGEMENTS.length, 0];
      phrase = m.phrase;
      const now = ARRANGEMENTS[fixed.arrangement ?? arrangement];
      const ease = begun ? afterglow(m.dt, 1.1) : 1;
      const wanted: Record<string, number> = { ...now.back, ...now.front };
      for (const name of LAYERS) there[name].value += (wanted[name] - there[name].value) * ease;
      const follow = (to: Node, x: number, y: number) => to.value.set(to.value.x + (x - to.value.x) * ease, to.value.y + (y - to.value.y) * ease);
      const pushing = dials.push.move(m.mid, m.dt);
      follow(push, now.push[0] * pushing, now.push[1] * pushing);
      out.value.set(now.out[0] * dials.outBehind.move(m.bass, m.dt), now.out[1] * dials.outBefore.move(m.beatPulse, m.dt)).multiplyScalar(calm);
      turn.value.set(now.turn[0] * dials.turnBehind.move(m.mid, m.dt), now.turn[1] * dials.turnBefore.move(m.high, m.dt)).multiplyScalar(calm);
      bend.value = dials.bend.move(m.bass, m.dt) * calm;
      if (tune.strength < 0.05) wings.value = now.wings;

      ticks.value = m.dt * 30 * (0.45 + 0.2 * m.level + 0.45 * m.intensity + 0.8 * m.drop) * calm;
      time.now += m.dt * (0.35 + 0.8 * m.intensity + 0.9 * m.drop) * calm;
      facing.value = (facing.value + m.dt * 0.12 * calm) % TAU;
      tune.hear(m);
      sings.value = Math.min(1, tune.strength * 1.6);
      lean.value = tune.height * sings.value * calm;
      spread.value = tune.strength < 0.04 ? 0 : Math.min(2.6, spread.value + m.dt * (2.2 + 2.5 * tune.struck));
      snares.strikes(m);
      knock.value = snares.jolt * u.motion.value;

      star.yaw.value = (star.yaw.value + m.dt * (0.25 + 0.6 * m.intensity) * calm) % TAU;
      star.tilt.value = 0.5 * Math.sin(time.now * 0.31);
      star.flare.value = dials.flare.move(Math.max(m.snare, m.drop), m.dt) * calm;
      star.strength.value = there.star.value * Math.min(2, ticks.value) * 0.42;
      if (m.kick > 0.5 && kicked <= 0.5) sheet.hit(0, 0, 0.9 * m.kick * calm);
      kicked = m.kick;
      // A new note lands on both sides of it.
      if (tune.struck === 1) for (const side of [-0.55, 0.55]) sheet.hit(side, tune.height * 0.6, 0.6 * calm);
      sheet.move(m.dt);
      for (let i = 0; i < knots.length; i++) knots[i] = DataUtils.toHalfFloat(sheet.heights[i]);
      net.needsUpdate = true;

      behind.advance(renderer, () => {
        behindQuad.render(renderer);
        if (there.sheet.value > 0.01) mesh.draw(renderer);
      });
      before.advance(renderer, () => {
        beforeQuad.render(renderer);
        if (there.star.value > 0.01) star.draw(renderer);
        if (there.rings.value > 0.01) rings.draw(renderer);
        if (there.sparks.value > 0.01) sparks.draw(renderer);
        wake.draw(renderer);
      });
      fresh.value = begun ? afterglow(m.dt, 0.09 - 0.045 * tune.struck) : 1;
      begun = true;
      seen.advance(renderer, () => {
        showQuad.render(renderer);
        voice.draw(renderer);
      });
    },
    restart() {
      begun = false;
      arrangement = -1;
      stayed = 0;
    },
    resize(w: number, h: number) {
      seen.fit(w, h, h);
      for (const picture of [behind, before]) picture.fit(w, h, quality === 'high' ? 540 : 360);
      begun = false;
    },
    dispose() {
      for (const picture of [behind, before, seen]) picture.dispose();
      for (const thing of [mesh, star, rings, sparks, wake, voice, tune, net, drawBehind, drawBefore, show]) thing.dispose();
    },
  };
};
