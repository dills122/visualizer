import { NodeMaterial, QuadMesh, Vector2, type RenderTarget, type WebGPURenderer } from 'three/webgpu';
import { Fn, abs, atan, cos, exp, float, floor, fract, hash, length, max, min, mix, pow, screenCoordinate, select, sin, smoothstep, sqrt, square, step, uniform, uv, texture, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { Clock } from '../render/clock';
import { turnHue } from '../render/colour';
import { Feedback, afterglow, pictureTarget } from '../render/feedback';
import { Rota } from '../render/rota';
import { Trace } from '../render/trace';
import type { Node } from '../render/tsl';
import { CURRENTS, placeAt } from './currents';
import { Snares } from './drums';
import type { Scene, SceneContext } from './scene';
import { Tune } from './tune';

const TAU = Math.PI * 2;
/** How fast the voice draws everything in from the edge, in half heights of the picture a second. */
const PULL = 1.75;
/** Seconds of the tune that hang in the picture on either side. */
const REACH = 1;
/** How far above and below the middle the singer goes, in half heights. */
const TALL = 0.8;
const BEADS = 48;

/** For looking at one combination: whatever is named here never changes. */
export interface Fixed { flow?: number; shape?: number; guest?: number; table?: number }

/**
 * After the first iTunes visualizer, G-Force, Geiss, Cthugha and Windows Media Player's Ambience and Battery. Each frame
 * is the last one, moved through a map, blurred, dimmed and drawn over with the sound. It holds brightness only, and gets
 * its colours last, from a table. Flow, shape, guest and colours each change on a clock of their own.
 *
 * The edge is where the paint comes from, and the singer has it: a voice turns the current inward and is carried by it,
 * from both sides and at the height of its note, until the whole picture has its colour.
 */
export const createUndertow = ({ uniforms: u, quality }: SceneContext, fixed: Fixed = {}): Scene => {
  const canvas = new Feedback();
  /** What is shown. It glows on for a moment, as on the screen of an oscilloscope: fresh in each frame, the bright line would flicker. */
  const tube = new Feedback();
  const fresh = uniform(1);
  const maps = [pictureTarget(), pictureTarget()];
  const time = new Clock();
  /** How fast that clock runs. */
  const pace = uniform(1);
  /** Thirtieths of a second in this frame, as fast as the current runs. */
  const ticks = uniform(0.5);
  const flowing = uniform(0.5);
  const tune = new Tune();
  const snares = new Snares();
  const sings = uniform(0);
  const height = uniform(0);
  const knock = uniform(0);
  const swell = uniform(0);
  /** The level without its jolts. */
  const brightness = uniform(0);

  // What each flow is, worked out once for every point and kept.
  const which = uniform(0);
  const chart = new NodeMaterial();
  chart.fragmentNode = Fn(() => {
    const p = uv().sub(0.5).mul(vec2(2, -2)).mul(vec2(u.aspect, 1)).toVar();
    const at = placeAt(p);
    const is = (i: number): Node => step(abs(which.sub(i)), 0.5);
    const [from, sand] = [vec2(0).toVar(), float(0).toVar()];
    CURRENTS.forEach((current, i) => {
      from.addAssign(vec2(current.from(at)).mul(is(i)));
      sand.addAssign(is(i).mul(current.sand));
    });
    const grain = floor(screenCoordinate.x).add(floor(screenCoordinate.y).mul(4099));
    from.addAssign(vec2(hash(grain), hash(grain.add(7919))).sub(0.5).mul(sand));
    return vec4(from, 0, 1);
  })() as Node;
  const chartQuad = new QuadMesh(chart);
  const [mapFrom, mapTo] = maps.map((map) => texture(map.texture) as Node);
  const flowShare = uniform(1);
  const blur = uniform(new Vector2(0.001, 0.001));
  const lasts = uniform(3);
  const inward = uniform(0);

  /** Light and dark streams along the edge, for the current to draw in. */
  const edging = (p: Node): Node => {
    const a = atan(p.y, p.x).toVar();
    const streams = sin(a.mul(5).add(time.angle(0.31))).add(sin(a.mul(11).sub(time.angle(0.47)))).add(sin(a.mul(23).add(time.angle(0.73))).mul(0.7));
    const loud = u.heardSoftly(abs(a.div(Math.PI)).mul(0.6), 0);
    return smoothstep(0.1, 1.1, streams).mul(loud.mul(0.9).add(u.level.mul(0.25)));
  };

  const move = new NodeMaterial();
  move.fragmentNode = Fn(() => {
    const p = uv().sub(0.5).mul(vec2(2, -2)).mul(vec2(u.aspect, 1)).toVar();
    const r = length(p).toVar();
    const past = mix(mapFrom.sample(uv()).xy, mapTo.sample(uv()).xy, flowShare).mul(ticks).toVar();
    // Kicks draw the flow tighter for a moment, and the snare turns it, one way and then the other.
    past.addAssign(p.mul(u.beat.mul(u.motion).mul(0.012).mul(ticks)));
    past.addAssign(vec2(p.y.negate(), p.x).mul(knock.mul(exp(r.mul(-1.2))).mul(0.05).mul(ticks)));
    // The undertow. It is strongest at the height of the note.
    const level = exp(square(p.y.sub(height.mul(TALL)).div(0.4)).negate());
    const pull = sings.mul(PULL).mul(u.motion.mul(0.7).add(0.3)).mul(level.mul(0.7).add(0.5)).mul(tune.justNow.mul(1.6).mul(u.motion).add(0.85)).mul(u.dt);
    past.addAssign(vec2(p.x.div(abs(p.x).add(0.25)), p.y.sub(height.mul(TALL * 0.4)).mul(0.5)).mul(pull));

    // High notes turn the water one way and deep ones the other.
    past.addAssign(vec2(p.y.negate(), p.x).mul(height.mul(u.dt).mul(u.motion).mul(0.55)));

    const from = p.add(past).toVar();
    const at = from.div(vec2(u.aspect, 1)).mul(vec2(0.5, -0.5)).add(0.5);
    const old = canvas.picture.soft(at, blur.mul(1.3).mul(sqrt(ticks)).mul(vec2(float(1).div(u.aspect), 1))).toVar();

    const side = u.aspect.sub(abs(from.x)).toVar();
    const rim = smoothstep(0.05, 0, min(side, abs(from.y).oneMinus())).toVar();
    const light = old.x.mul(exp(ticks.negate().div(lasts.mul(30)))).sub(ticks.mul(0.0011)).max(0).toVar();
    light.assign(mix(light, edging(from), rim.mul(inward.max(sings))));

    // The voice is a second light in the same water. Beside how much there is of it, it carries how high it was sung.
    const fade = exp(u.dt.negate().div(mix(float(0.55), 2.6, sings))).toVar();
    // Dimmed by a little as well as by a share, or its last trace would never go.
    const sung = old.yz.mul(old.y.mul(fade).sub(u.dt.mul(0.03)).max(0).div(old.y.max(1e-4))).toVar();
    // It is combed as it comes in, so that what is drawn along are threads and not a flood.
    // What comes from further out has crossed the edge a moment later, or the threads would come in steps.
    const later = side.min(0).mul(-1 / PULL).mul(pace).toVar();
    const sway = sin(time.angle(5.2).add(later.mul(5.2))).mul(0.6).add(sin(time.angle(8.3).add(later.mul(8.3))).mul(0.4)).mul(0.15).add(from.y).toVar();
    const comb = sin(sway.mul(24).add(sin(time.angle(0.9)).mul(2))).mul(0.5).add(sin(sway.mul(11).sub(time.angle(1.7))).mul(0.5)).toVar();
    const threads = smoothstep(-0.5, 0.45, comb).mul(0.9).add(0.1).mul(sin(time.angle(7).add(later.mul(7))).mul(0.36).add(0.8)).toVar();
    const enters = exp(square(from.y.sub(height.mul(TALL)).div(0.62)).negate()).mul(threads).mul(sings).mul(tune.justNow.mul(0.6).add(0.55));
    sung.assign(mix(sung, vec2(1, height.mul(0.5).add(0.5)).mul(enters.min(1)), rim.mul(sings)));
    // Every syllable is a breath of it, which is well inside the picture at once.
    const breath = exp(square(side.div(0.75)).add(square(from.y.sub(height.mul(TALL)).div(0.5))).negate()).mul(tune.justNow).mul(threads).mul(u.dt).mul(9);
    sung.addAssign(vec2(1, height.mul(0.5).add(0.5)).mul(breath));
    light.divAssign(light.sub(0.8).max(0).mul(ticks).add(1));
    sung.divAssign(sung.x.sub(0.8).max(0).mul(ticks).add(1));
    return vec4(light, sung, 1);
  })() as Node;
  const moveQuad = new QuadMesh(move);

  const shapeFrom = uniform(0);
  const shapeTo = uniform(0);
  const shapeShare = uniform(1);
  /** The forms that the live wave is bent into. Three lines each, of which some lie idle. Up is above zero. */
  const loud = u.level.mul(0.5).add(0.6);
  const wave = (t: Node): Node => u.wave(t).mul(loud);
  const loop = (t: Node): Node => u.waveLoop(t).mul(loud);
  const turned = (p: Node, a: Node): Node => vec2(p.x.mul(cos(a)).sub(p.y.mul(sin(a))), p.x.mul(sin(a)).add(p.y.mul(cos(a))));
  const round = (a: Node, r: Node): Node => vec2(cos(a), sin(a)).mul(r);
  const across = (t: Node): Node => t.sub(0.5).mul(u.aspect).mul(1.2);
  const SHAPES: { lines: number; at: (t: Node, c: Node) => Node }[] = [
    { lines: 1, at: (t) => turned(vec2(across(t), wave(t).mul(0.17)), sin(time.angle(0.11)).mul(0.5)) },
    { lines: 2, at: (t, c) => vec2(across(t), c.min(1).sub(0.5).mul(0.5).add(wave(t).mul(c.min(1).mul(2).sub(1)).mul(0.13))) },
    { lines: 1, at: (t) => round(t.mul(TAU).add(time.angle(0.13)), loop(t).mul(0.1).add(0.27)) },
    { lines: 3, at: (t, c) => round(t.mul(TAU).add(time.angle(0.17)), loop(t.add(c.mul(0.21))).mul(0.055).add(c.mul(0.115).add(0.12))) },
    { lines: 1, at: (t) => round(t.mul(TAU), abs(fract(t.mul(28)).mul(2).sub(1)).mul(abs(loop(t)).mul(0.36).add(0.05)).add(0.13)) },
    { lines: 2, at: (t, c) => turned(vec2(across(t), wave(t).mul(0.12)), c.min(1).mul(2).sub(1).mul(sin(time.angle(0.09)).mul(0.25).add(0.6))) },
    { lines: 2, at: (t, c) => vec2(across(t), sin(t.mul(TAU * 1.5).add(time.angle(0.6)).add(c.min(1).mul(Math.PI))).mul(0.17).add(wave(t).mul(0.09))) },
    { lines: 1, at: (t) => round(t.mul(TAU).add(time.angle(0.09)), cos(t.mul(TAU * 5)).mul(0.13).add(0.24).add(loop(t).mul(0.08))) },
    { lines: 2, at: (t, c) => vec2(c.min(1).mul(2).sub(1).mul(abs(wave(t)).mul(0.22).add(0.02)), t.sub(0.5).mul(1.1)) },
    { lines: 1, at: (t) => {
      // Eight arms, each drawn out along one side of itself and back along the other.
      const arm = fract(t.mul(8)).toVar();
      const out = float(1).sub(abs(arm.mul(2).sub(1)));
      return turned(vec2(out.mul(0.42).add(0.03), wave(out.mul(0.8).add(0.1)).mul(step(0.5, arm).mul(2).sub(1)).mul(0.12).mul(sin(out.mul(Math.PI)))), floor(t.mul(8).min(7.999)).mul(TAU / 8).add(time.angle(0.1)));
    } },
  ];
  const oneOf = <T>(list: readonly T[], n: Node, pick: (one: T) => Node): Node =>
    list.slice(0, -1).reduceRight((rest, one, i) => select(n.lessThan(i + 0.5), pick(one), rest), pick(list[list.length - 1]));
  const lines = {
    uniforms: u, points: 320, copies: 3,
    // A voice lifts them to its note.
    place: (t: Node, c: Node) => mix(oneOf(SHAPES, shapeFrom, (s) => s.at(t, c)), oneOf(SHAPES, shapeTo, (s) => s.at(t, c)), shapeShare).add(vec2(0, height.mul(0.2))),
  };
  const drawn = (c: Node): Node => mix(step(c, oneOf(SHAPES, shapeFrom, (s) => float(s.lines - 0.5))), step(c, oneOf(SHAPES, shapeTo, (s) => float(s.lines - 0.5))), shapeShare);
  const thick = u.kick.mul(0.0022).add(swell.mul(0.004)).add(0.0021);
  /** What the current gets of the line, and the line itself, which is never blurred. */
  const wake = new Trace({ ...lines, width: () => thick.mul(1.3), light: (_t, c) => vec3(1, 0, 0).mul(drawn(c)).mul(brightness.mul(0.27).add(swell.mul(0.2)).add(0.05)).mul(ticks.min(2)) });
  const line = new Trace({ ...lines, width: () => thick, light: (_t, c) => u.palette(0.97).mul(drawn(c)).mul(brightness.mul(0.9).add(0.25)).mul(sings.mul(0.35).oneMinus()).mul(fresh) });

  const guest = uniform(0);
  const guestThere = uniform(0);
  /** Visitors, made of short strokes: now and then one of them joins in. */
  const GUESTS: ((t: Node, c: Node) => Node)[] = [
    // A floor of dots that glides by, seen at a slant.
    (t, c) => {
      const row = fract(floor(c.div(8)).add(time.turns(0.35)).div(6));
      const deep = float(0.16).div(row.mul(0.9).add(0.14));
      return vec2(fract(c.div(8)).mul(8).sub(3.5).mul(deep).mul(0.42), float(0.32).sub(deep.mul(0.68))).add(round(t.mul(TAU), deep.mul(0.012)));
    },
    // A spirograph.
    (t, c) => {
      const a = c.add(t).div(BEADS).mul(TAU * 7);
      const big = u.heardSoftly(0.08, 0).mul(0.12).add(0.2);
      return round(a.add(time.angle(0.2)), big).add(round(a.mul(-13 / 7).add(time.angle(0.5)), big.mul(0.62)));
    },
    // Bows to either side, one for each pitch, thrown outward by it.
    (t, c) => {
      const pitch = floor(c.div(4)).div(BEADS / 4).toVar();
      const strong = u.heardSoftly(pitch.mul(0.8), 0).toVar();
      const y = c.mod(2).add(t).sub(1).toVar();
      const x = pitch.mul(0.62).add(0.1).add(strong.mul(0.1)).sub(square(y).mul(0.13));
      return vec2(x.mul(step(1.5, c.mod(4)).mul(2).sub(1)).mul(u.aspect.mul(0.6)), y.mul(strong.mul(0.34).add(0.03)));
    },
    // A string of beads that go round each other.
    (t, c) => {
      const a = c.mul(0.17);
      return vec2(sin(time.angle(0.9).add(a)).mul(u.aspect.mul(0.36)), cos(time.angle(0.63).add(a.mul(1.4))).mul(0.33)).add(round(t.mul(TAU), float(0.006)));
    },
  ];
  const visitor = new Trace({
    uniforms: u, points: 14, copies: BEADS,
    place: (t, c) => oneOf(GUESTS, guest, (g) => g(t, c)),
    width: () => float(0.0026),
    light: (_t, c) => vec3(1, 0, 0).mul(guestThere).mul(u.heardSoftly(c.div(BEADS).mul(0.8), 0).mul(0.5).add(0.1)).mul(ticks.min(2)),
  });

  /** The tune, coming in from both sides at the height it is sung. */
  const tongue = {
    uniforms: u, points: 120, copies: 2,
    place: (t: Node, c: Node) => {
      const sung = tune.at(t.mul(REACH));
      const ripple = sin(t.mul(19).sub(time.angle(5))).mul(0.012).mul(sung.x).mul(t.mul(3).min(1));
      return vec2(u.aspect.mul(0.5).add(0.01).sub(t.mul(REACH * PULL * 0.5)).mul(c.mul(2).sub(1)), sung.y.mul(TALL * 0.5).add(ripple));
    },
  };
  const singer = (t: Node): Node => {
    const sung = tune.at(t.mul(REACH));
    return smoothstep(0.08, 0.4, sung.x).mul(sung.z).mul(smoothstep(1, 0.5, t));
  };
  const width = (t: Node): Node => tune.at(t.mul(REACH)).x.mul(0.016).mul(tune.justNow.mul(exp(t.mul(-5))).add(1)).add(0.002);
  const voice = new Trace({ ...tongue, width, light: (t) => vec3(0, 1, tune.at(t.mul(REACH)).y.mul(0.5).add(0.5)).mul(singer(t)).mul(ticks.min(2)).mul(0.5) });

  const tableFrom = uniform(0);
  const tableTo = uniform(1);
  const tableShare = uniform(1);
  /** Brightness to colour. Nearly all of them begin in black, and several come back to it on the way up. */
  const TABLES: ((v: Node) => Node)[] = [
    // One hue, up to white.
    (v) => u.palette(0.5).mul(pow(v, 1.5)).mul(1.25).add(u.palette(1).mul(smoothstep(0.5, 1, v)).mul(0.8)),
    // The same with black between: lines of equal height, as on a map.
    (v) => u.palette(v.mul(0.8).add(0.2)).mul(smoothstep(0.15, 0.75, abs(sin(v.mul(Math.PI * 4))))).mul(v.mul(1.1).add(0.12)).mul(smoothstep(0.03, 0.12, v)),
    // Two hues that never touch.
    (v) => u.palette(0.36).mul(smoothstep(0.04, 0.26, v).mul(smoothstep(0.52, 0.34, v))).mul(1.5).add(u.palette(0.74).mul(smoothstep(0.46, 0.8, v)).mul(1.1)),
    // Metal.
    (v) => mix(u.palette(0.42), u.palette(0.98), sin(v.mul(10).sub(1)).mul(0.5).add(0.5).mul(v)).mul(smoothstep(0, 0.4, v)).mul(sin(v.mul(10).sub(1)).mul(0.36).add(0.64)).mul(1.1),
    // The other half of the palette, up to white.
    (v) => u.palette(0.3).mul(smoothstep(0, 0.4, v)).mul(0.9).add(u.palette(0.68).mul(smoothstep(0.35, 0.8, v)).mul(0.9)).add(u.palette(1).mul(smoothstep(0.75, 1, v)).mul(0.5)),
    // A single white outline.
    (v) => u.palette(0.98).mul(exp(square(v.sub(0.42).div(0.07)).negate())).add(u.palette(0.45).mul(v).mul(0.55)),
  ];
  const show = new NodeMaterial();
  show.fragmentNode = Fn(() => {
    const seen = canvas.picture.sample(uv()).toVar();
    const v = seen.x.toVar();
    const c = mix(oneOf(TABLES, tableFrom, (f) => vec3(f(v))), oneOf(TABLES, tableTo, (f) => vec3(f(v))), tableShare).toVar();
    // Whatever the voice has reached is in its colour, light and shade of the picture included.
    const high = seen.z.div(seen.y.max(0.02)).mul(2).sub(1).clamp(-1, 1);
    const own = turnHue(u.palette(0.72), high.mul(0.8).add(2.6));
    const cover = smoothstep(0.08, 0.32, seen.y);
    c.assign(mix(c, own.mul(v.mul(0.95).add(seen.y.mul(seen.y).mul(1.35)).add(0.04)), cover.mul(0.95)));
    c.addAssign(u.palette(0.12).mul(0.05));
    c.assign(max(c, c.r.mul(0.16)));
    return vec4(mix(tube.picture.sample(uv()).rgb, c, fresh), 1);
  })() as Node;
  const showQuad = new QuadMesh(show);
  // Begun anew each time the scene comes on, from wherever the music is, so that no two visits are alike.
  const rotas = (seed: number) => ({
    flows: new Rota(CURRENTS.length, { hold: [14, 18], cross: [4, 15] }, seed),
    shapes: new Rota(SHAPES.length, { hold: [6, 14], cross: [4, 11] }, seed + 1),
    tables: new Rota(TABLES.length, { hold: [7, 14], cross: [4, 11] }, seed + 2),
    guests: new Rota(GUESTS.length + 2, { hold: [8, 14], cross: [5, 5] }, seed + 3),
  });
  let going: ReturnType<typeof rotas> | null = null;
  let charted = false;
  let begun = false;
  let dropped = 0;
  let phrase: number | null = null;

  const chartFlow = (renderer: WebGPURenderer, map: RenderTarget, flow: number) => {
    which.value = flow;
    renderer.setRenderTarget(map);
    chartQuad.render(renderer);
    renderer.setRenderTarget(null);
  };

  return {
    name: 'undertow',
    get output() { return tube.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      const calm = 0.4 + 0.6 * u.motion.value;
      const { flows, shapes, tables, guests } = going ??= rotas(Math.floor(m.time) * 4);
      // Each clock sets a minimum hold. Once it expires, wait for a phrase if we can hear one.
      const cue = !m.locked || m.bpm <= 0 || (phrase !== null && m.phrase > phrase);
      phrase = m.phrase;
      if (m.drop > dropped + 0.3) {
        if (flows.hurry(1)) charted = false;
        tables.hurry(1.2);
      }
      dropped = m.drop;
      const changed = flows.move(m.dt, cue) || !charted;
      const [before, after] = fixed.flow === undefined ? [flows.from, flows.to] : [fixed.flow, fixed.flow];
      if (changed) {
        chartFlow(renderer, maps[0], before);
        chartFlow(renderer, maps[1], after);
        charted = true;
      }
      flowShare.value = flows.share;
      const [old, now] = [CURRENTS[before], CURRENTS[after]];
      const between = (a: number, b: number) => a + (b - a) * flows.share;
      blur.value.set(between(old.blur[0], now.blur[0]) / 1000, between(old.blur[1], now.blur[1]) / 1000);
      lasts.value = between(old.lasts, now.lasts) * 1.25;
      inward.value = between(Number(old.inward), Number(now.inward));

      shapes.move(m.dt, cue);
      [shapeFrom.value, shapeTo.value, shapeShare.value] = fixed.shape === undefined ? [shapes.from, shapes.to, shapes.share] : [fixed.shape, fixed.shape, 1];
      tables.move(m.dt, cue);
      [tableFrom.value, tableTo.value, tableShare.value] = fixed.table === undefined ? [tables.from, tables.to, tables.share] : [fixed.table, fixed.table, 1];
      guests.move(m.dt);
      // One guest leaves before the next comes. Past the end of the list is nobody.
      const half = guests.share * 2 - 1;
      const who = fixed.guest ?? (half < 0 ? guests.from : guests.to);
      guest.value = Math.min(who, GUESTS.length - 1);
      guestThere.value = who < GUESTS.length ? (fixed.guest === undefined ? Math.abs(half) : 1) : 0;

      flowing.value += ((0.14 + 0.16 * m.level + 0.7 * m.intensity + 0.9 * m.drop) * calm - flowing.value) * (1 - Math.exp(-m.dt * 4));
      ticks.value = m.dt * 30 * flowing.value;
      pace.value = (0.28 + 0.8 * m.intensity + 0.8 * tune.strength) * calm;
      time.now += m.dt * pace.value;
      brightness.value += (m.level - brightness.value) * afterglow(m.dt, 0.3);
      tune.hear(m);
      sings.value = Math.min(1, tune.strength * 1.7);
      height.value = tune.height;
      snares.strikes(m);
      knock.value = snares.jolt * u.motion.value;
      swell.value += (Math.min(1, m.drop + 0.4 * tune.struck) - swell.value) * (1 - Math.exp(-m.dt * 8));

      canvas.advance(renderer, () => {
        moveQuad.render(renderer);
        wake.draw(renderer);
        if (guestThere.value > 0) visitor.draw(renderer);
        if (sings.value > 0.01) voice.draw(renderer);
      });
      // A new note is seen at once.
      fresh.value = begun ? afterglow(m.dt, 0.1 - 0.06 * tune.struck) : 1;
      begun = true;
      tube.advance(renderer, () => {
        showQuad.render(renderer);
        line.draw(renderer);
      });
    },
    restart() {
      going = null;
      phrase = null;
      dropped = 0;
      begun = charted = false;
    },
    resize(w: number, h: number) {
      tube.fit(w, h, h);
      const size = canvas.fit(w, h, quality === 'high' ? 720 : 400);
      for (const map of maps) map.setSize(size.width, size.height);
      begun = charted = false;
    },
    dispose() {
      canvas.dispose();
      tube.dispose();
      for (const map of maps) map.dispose();
      for (const trace of [wake, line, visitor, voice]) trace.dispose();
      tune.dispose();
      for (const material of [chart, move, show]) material.dispose();
    },
  };
};
