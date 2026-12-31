import { ClampToEdgeWrapping, DataTexture, DataUtils, HalfFloatType, LinearFilter, NodeMaterial, QuadMesh, RGFormat, RepeatWrapping, type WebGPURenderer } from 'three/webgpu';
import { Fn, If, abs, cos, exp, float, fract, length, max, mix, pow, select, sin, smoothstep, square, texture, uniform, uv, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { Clock } from '../render/clock';
import { cycle, tameRed, turnHue } from '../render/colour';
import { Feedback } from '../render/feedback';
import { Trace } from '../render/trace';
import { heightAt } from '../render/voice';
import type { Node } from '../render/tsl';
import { BEND, CENTRE, TUNE_SPAN, soundsAt } from './columns';
import { Snares } from './drums';
import { BeatEcho } from './echo';
import { FORMS, formAt, type Form } from './figures';
import { ACROSS, MOMENTS, Net, RATE, SPAN } from './net';
import type { Scene, SceneFactory } from './scene';
import { Notes } from './singer';

const TAU = Math.PI * 2;
const COPIES = 40;
const EYE = 3.4;
/** The voice: how many strands, how many seconds of it are seen, and how fast it flies round, in radians a second. */
const STRANDS = 5;
const TAIL = 2.4;
const FLIGHT = 2.2;
/** The nets: how many wires run back through time. */
const WIRES = 34;
/** How bright what is close may get. The near edge of a net leaps with every beat, and brighter lines would flash. */
const NEAREST = 1.2;

/** Asked again for the same place, it gives the same node, and the graphics card does the sum only once. */
function once(sum: (t: Node, copy: Node) => Node): (t: Node, copy: Node) => Node {
  const known = new Map<Node, Map<Node, Node>>();
  return (t, copy) => {
    if (!known.has(t)) known.set(t, new Map());
    const those = known.get(t)!;
    if (!those.has(copy)) those.set(copy, sum(t, copy));
    return those.get(copy)!;
  };
}

/**
 * After the superscope in Winamp's AVS, where a formula said where each point of a line went. Here every
 * formula draws forty lines at once in three dimensions. Several begin from the examples that came with it.
 * Each of the forty is a pitch, and a voice plucks the one it sings. It also flies round them all, as high as its
 * tune, and leaves what it sang behind it in the air.
 *
 * Some forms are nets instead, after WhiteCap: their near edge is the sound itself, which runs away along them, and wires
 * tie one moment to the next. There whoever sings lifts a ridge of their own.
 */
export const createScope: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const canvas = new Feedback();
  const formFrom = uniform(0);
  const formTo = uniform(0);
  /** Whether each of the two is a net. */
  const netFrom = uniform(0);
  const netTo = uniform(0);
  const morph = uniform(1);
  const time = new Clock();
  const yaw = uniform(0);
  const tilt = uniform(0);
  const fade = uniform(0.9);
  const flight = new Clock();
  const notes = new Notes();
  const echo = new BeatEcho();
  /** 1 when a note or syllable begins, then dying away. */
  const struck = uniform(0);
  const snares = new Snares();
  /** The snare rattles the lines, as it does its own wires. */
  const rattled = uniform(0);

  const woven = new Uint16Array(ACROSS * MOMENTS * 2);
  const net = new Net((rows, start) => {
    for (let i = start; i < start + ACROSS * 2; i++) woven[i] = DataUtils.toHalfFloat(rows[i]);
  });
  const cloth = new DataTexture(woven, ACROSS, MOMENTS, RGFormat, HalfFloatType);
  cloth.minFilter = cloth.magFilter = LinearFilter;
  cloth.wrapS = ClampToEdgeWrapping;
  cloth.wrapT = RepeatWrapping;
  const head = uniform(0);
  /** How far the lips are open. */
  const mouth = uniform(0.1);
  /** How high the net is at `t`, 0..1 from left to right, `c` of the way back, and how much of it is sung. */
  const lifted = (t: Node, c: Node): Node => {
    const row = head.sub(float(c).clamp(0, 1).mul(SPAN * RATE)).add(0.5).div(MOMENTS);
    return (texture(cloth, vec2(float(t).clamp(0, 1).mul((ACROSS - 1) / ACROSS).add(0.5 / ACROSS), row)) as Node).level(0);
  };

  /** A place in space for step `t` along line `c`, both 0..1. */
  const form = Fn(([which, t, c]: Node[]) => {
    const a = t.mul(TAU).toVar();
    const loud = u.level.mul(0.6).add(0.5);
    const beatWave = u.waveLoop(t).mul(loud).toVar();
    // The bass goes from line to line as a wave. If all of them swelled at once, their crossings would flash.
    const thump = u.heard(0.06, c.mul(0.45)).toVar();
    const pitch = abs(fract(t.mul(3)).mul(2).sub(1)).toVar();

    // For the nets: across from -1 on the left to 1, as an angle that begins and ends at the top, and how high. The live
    // edge also shakes with the sound itself.
    const s = t.mul(2).sub(1).toVar();
    const turn = s.mul(Math.PI).toVar();
    const high = lifted(t, c).x.add(beatWave.mul(exp(c.mul(-26))).mul(0.09)).toVar();

    const shapes: Record<string, () => Node> = {
      // A globe of rings, each one a pitch.
      globe: () => {
        const up = c.sub(0.5).mul(Math.PI);
        const swell = u.heard(abs(c.mul(2).sub(1)), abs(c.sub(0.5)).mul(0.4)).mul(0.55).add(0.75).add(beatWave.mul(0.14).mul(cos(up)));
        return vec3(cos(a).mul(cos(up)), sin(up), sin(a).mul(cos(up))).mul(swell);
      },
      // Rings coming down a tunnel, bent by what was heard as each one set out.
      tunnel: () => {
        const deep = fract(c.add(time.turns(0.06)));
        const bore = u.heard(pitch, deep.oneMinus().mul(1.6)).mul(0.75).add(0.55);
        const bend = deep.mul(2);
        return vec3(cos(a.add(deep.mul(1.5))).mul(bore).add(sin(bend.add(time.angle(0.5))).mul(0.25)), sin(a.add(deep.mul(1.5))).mul(bore).add(cos(bend.mul(0.8).add(time.angle(0.4))).mul(0.2)), deep.mul(5.2).sub(2.7));
      },
      // "Spiral graph fun".
      graph: () => {
        const r = a.mul(9).add(time.angle(1));
        const small = c.mul(0.55).add(0.08).add(thump.mul(0.12));
        return vec3(cos(a).mul(0.85).add(sin(r).mul(small)), sin(a).mul(0.85).add(cos(r).mul(small)), sin(a.mul(3).add(c.mul(4)).add(time.angle(1))).mul(0.35).add(beatWave.mul(0.15)));
      },
      // "Rotating bow thing", forty times over.
      bow: () => {
        const bowSize = sin(a.mul(3)).add(beatWave.mul(0.4)).mul(0.95);
        const lag = c.mul(1.1);
        return vec3(cos(time.angle(0.6).add(a).add(lag)).mul(bowSize), sin(time.angle(0.6).sub(a).add(lag)).mul(bowSize), c.sub(0.5).mul(1.4));
      },
      // "3D scope dish": a bowl that fills with ripples.
      dish: () => {
        const out = c.mul(1.25).add(0.05);
        const wave = u.heard(0.08, c.mul(0.9)).mul(0.5).add(u.heard(pitch, c.mul(0.5)).mul(0.28));
        return vec3(cos(a).mul(out), wave.sub(0.55).add(out.mul(out).mul(0.4)), sin(a).mul(out));
      },
      // A ribbon tied in a knot.
      knot: () => {
        const k = a.mul(2);
        const thick = c.sub(0.5).mul(0.55);
        const radius = cos(k.mul(1.5)).mul(0.34).add(0.78).add(beatWave.mul(0.12));
        return vec3(cos(k).mul(radius), sin(k.mul(1.5)).mul(0.5), sin(k).mul(radius))
          .add(vec3(sin(k.mul(1.5).add(time.angle(1))), cos(k.add(time.angle(1))), cos(k.mul(1.5).add(time.angle(1)))).mul(thick).mul(thump.mul(0.5).add(0.6)));
      },

      // Hills that run away to the horizon.
      hills: () => vec3(s.mul(c.mul(1.1).add(1.5)), high.mul(0.95).sub(0.48).add(sin(c.mul(5).sub(time.angle(0.5))).mul(c).mul(0.12)), c.mul(-4.2).add(1.1)),
      // A ring round a black hole. What was heard spreads from it, and the far side is bent up over the hole.
      hole: () => {
        const out = c.mul(1.5).add(0.62);
        const behind = smoothstep(0.1, 1, cos(turn).negate());
        return vec3(sin(turn).mul(out), high.mul(0.6).sub(0.12).add(behind.mul(exp(c.mul(-2.4))).mul(0.62)), cos(turn).mul(out));
      },
      // A cloth that twists as it blows away.
      cloth: () => {
        const q = c.mul(2.7).add(sin(time.angle(0.5)).mul(0.4)).sub(0.3).toVar();
        const off = s.mul(1.3);
        const drift = sin(c.mul(3).sub(time.angle(0.7))).mul(c).mul(0.35);
        return vec3(off.mul(cos(q)).sub(high.mul(sin(q)).mul(0.75)).add(drift), off.mul(sin(q)).add(high.sub(0.25).mul(cos(q)).mul(0.75)), c.mul(-3.4).add(1));
      },
      // A pair of lips, which open when somebody sings. Their inner edge is the present.
      lips: () => {
        const [side, up] = [sin(turn).toVar(), cos(turn).negate().toVar()];
        const over = c.mul(Math.PI * 0.95);
        const bow = exp(square(side.div(0.24)).negate()).mul(0.42).mul(smoothstep(0, 0.4, up)).oneMinus();
        const full = pow(abs(up).add(0.001), 0.7).mul(mix(float(0.62), 0.5, smoothstep(-0.2, 0.2, up))).mul(bow).add(0.05);
        const outward = full.mul(cos(over).oneMinus().mul(0.5)).add(high.mul(0.34));
        return vec3(side.mul(c.mul(0.16).add(1.42)).add(side.mul(high).mul(0.12)), up.mul(mouth.add(outward)).add(square(side).mul(0.1)), sin(over).mul(full).mul(1.1).add(high.mul(0.3)));
      },
      // A funnel. The sound goes round its rim, and down.
      funnel: () => {
        const round = turn.add(c.mul(1.5));
        const wide = pow(c.oneMinus(), 2.3).mul(1.3).add(0.13).add(high.mul(0.28).mul(c.oneMinus()));
        return vec3(sin(round).mul(wide), c.mul(-2.3).add(0.5).add(high.mul(0.5)), cos(round).mul(wide));
      },
      // A tube seen from inside, which goes where the tune went.
      tube: () => {
        const wide = float(0.93).sub(high.mul(0.5));
        const tune = heightAt(u.sungSmoothly(c.mul(SPAN)).y).mul(square(c)).mul(1.3);
        return vec3(sin(turn).mul(wide).mul(1.25).add(sin(c.mul(4).sub(time.angle(0.5))).mul(square(c)).mul(1.4)), cos(turn).negate().mul(wide).add(tune), c.mul(-6.5).add(0.9));
      },
    };
    const place = vec3(0).toVar();
    FORMS.forEach(({ name }, i) => If(abs(which.sub(i)).lessThan(0.5), () => { place.assign(shapes[name]()); }));
    return place;
  }).setLayout({ name: 'scopeForm', type: 'vec3', inputs: ['which', 't', 'c'].map((name) => ({ name, type: 'float' })) }) as Node;

  /** Where the tune lies between the lowest line, 0, and the highest, 1. */
  const lineOf = (pitch: Node) => heightAt(pitch).mul(0.5).add(0.5);
  /** How strongly line `c` is sung at `t`. The bend runs round it both ways, and meets itself on the far side. */
  const sung = (t: Node, c: Node): Node => {
    const tune = u.sungSmoothly(abs(t.sub(0.5)).mul(-1.4).add(0.7));
    return exp(square(c.sub(lineOf(tune.y)).mul(7)).negate()).mul(tune.x).mul(struck.mul(0.9).add(0.35));
  };

  /** Where a place in space is seen, and how far off. */
  const view = (p: Node): Node => {
    const x = p.x.mul(cos(yaw)).add(p.z.mul(sin(yaw)));
    const z = p.z.mul(cos(yaw)).sub(p.x.mul(sin(yaw)));
    const y = p.y.mul(cos(tilt)).sub(z.mul(sin(tilt)));
    const near = z.mul(cos(tilt)).add(p.y.mul(sin(tilt)));
    const away = max(float(EYE).sub(near), 0.12);
    return vec3(x.div(away).mul(1.35), y.div(away).mul(1.35), away);
  };
  /** Nearer is brighter, but not what is about to hit the eye. */
  const nearness = (away: Node, most: Node | number = 2.2) => exp(away.sub(EYE).mul(-0.75)).min(most).mul(smoothstep(0.12, 0.7, away));

  /** The forms change from the near lines, or the low ones, to the others. */
  const ahead = (c: Node): Node => smoothstep(c.mul(0.5), c.mul(0.5).add(0.5), morph);
  /** How much of a net there is so far along. */
  const netted = (c: Node): Node => mix(netFrom, netTo, ahead(c));
  /**
   * The place of step `t` on a line that is `wound` along the old forms and `back` along the nets, and how far off it is
   * seen. Of the two forms, only those are worked out that are seen.
   */
  const spot = Fn(([t, wound, back, plucked]: Node[]) => {
    const k = ahead(wound).toVar();
    const isNet = mix(netFrom, netTo, k).toVar();
    const p = vec3(0).toVar();
    If(k.lessThan(1), () => { p.addAssign(form(formFrom, t, mix(wound, back, netFrom)).mul(k.oneMinus())); });
    If(k.greaterThan(0), () => { p.addAssign(form(formTo, t, mix(wound, back, netTo)).mul(k)); });
    // The snare knocks a net to and fro along its length.
    return view(p.mul(mix(plucked, 1, isNet)).add(vec3(sin(back.mul(TAU * 7)).mul(rattled).mul(isNet).mul(0.07), 0, 0)));
  }).setLayout({ name: 'scopeSpot', type: 'vec3', inputs: ['t', 'wound', 'back', 'plucked'].map((name) => ({ name, type: 'float' })) }) as Node;
  const woundAt = (copy: Node): Node => copy.add(0.5).div(COPIES);
  /** The lines of a net are closest where they are nearest. The first is the live sound. */
  // The last two lines of a net are normally lost in the distance. Bring
  // them to the exact rows where the live edge was half a beat and a beat ago.
  const netReply = (copy: Node): Node => copy.sub(COPIES - 3).max(0);
  const backAt = (copy: Node): Node => mix(pow(copy.div(COPIES - 1), 1.12),
    netReply(copy).mul(echo.half).div(SPAN), netReply(copy).min(1).mul(echo.amount));

  const seen = once((t: Node, copy: Node): Node => {
    const c = woundAt(copy);
    return spot(t, c, backAt(copy), sung(t, c).mul(0.5).add(sin(t.mul(TAU * 40).add(copy.mul(2))).mul(rattled).mul(0.07)).add(1));
  });
  /** A net has two colours, one near and one far, and whoever sings has another. */
  const netLight = (t: Node, back: Node, replyLight: Node = float(0)): Node => {
    const here = lifted(t, back).toVar();
    const pure = cycle(u, back.mul(0.3).add(time.turns(0.04)));
    const own = smoothstep(0.12, 0.6, here.y);
    return mix(mix(pure, tameRed(pure), 0.6).mul(here.x.mul(0.95).add(0.11)), vec3(u.singer).mul(here.x.mul(0.7).add(0.3)), own).mul(pow(back.oneMinus(), 1.3))
      .add(vec3(u.singer).mul(replyLight).mul(here.x));
  };
  const lines = new Trace({
    uniforms: u, points: quality === 'high' ? 360 : 200, copies: COPIES,
    place: (t, copy) => seen(t, copy).xy,
    width: (t, copy) => float(0.0042).div(seen(t, copy).z),
    light: (t, copy) => {
      const c = woundAt(copy);
      const isNet = netted(c).toVar();
      const loud = u.heardSoftly(abs(c.mul(2).sub(1)), 0).mul(0.75).add(0.35);
      const runs = pow(max(cos(t.mul(TAU).mul(2).sub(time.angle(2)).add(c.mul(9))), 0), 12).mul(u.high.mul(1.4));
      const pure = turnHue(cycle(u, c.mul(0.5).add(time.turns(0.04))), c.sub(0.5).mul(0.9));
      const wound = mix(pure, tameRed(pure), 0.85).mul(loud.add(runs).add(sung(t, c).mul(1.4))).mul(0.5);
      const edge = select(copy.lessThan(0.5), 1, 0);
      const live = mix(u.palette(0.93), vec3(u.singer).mul(1.2), smoothstep(0.12, 0.6, lifted(t, 0).y)).mul(0.75);
      const n = netReply(copy);
      const answer = n.mul(-0.22).add(0.96).mul(n.min(1)).mul(echo.amount);
      return mix(wound, netLight(t, backAt(copy), answer).mul(0.8).add(live.mul(edge)), isNet).mul(nearness(seen(t, copy).z, mix(1.7, NEAREST, isNet)));
    },
  });
  /** What ties the lines of a net together: each wire is one pitch, from now to long ago. */
  const along = once((t: Node, wire: Node): Node => spot(wire.add(0.5).div(WIRES), t, t, 1));
  const wires = new Trace({
    uniforms: u, points: quality === 'high' ? 110 : 70, copies: WIRES,
    place: (t, wire) => along(t, wire).xy,
    width: (t, wire) => float(0.0034).div(along(t, wire).z),
    light: (t, wire) => netLight(wire.add(0.5).div(WIRES), t).mul(0.62).mul(nearness(along(t, wire).z, NEAREST)).mul(netted(t)),
  });
  /** The tune itself, along the top of the ridge that it lifts on either side. */
  const crest = (t: Node, side: Node): Node => {
    const pitch = u.sungSmoothly(t.mul(SPAN)).y.mul(TUNE_SPAN).add(soundsAt(0));
    const out = pitch.add(sin(pitch.sub(CENTRE).mul(TAU)).add(Math.sin(TAU * CENTRE)).mul(BEND));
    return out.mul(side.mul(2).sub(1)).mul(0.5).add(0.5);
  };
  const risen = once((t: Node, side: Node): Node => spot(crest(t, side), t, t, 1));
  const tune = new Trace({
    uniforms: u, points: quality === 'high' ? 200 : 120, copies: 2,
    place: (t, side) => risen(t, side).xy,
    width: (t, side) => float(0.0075).mul(struck.mul(exp(t.mul(-9))).add(1)).div(risen(t, side).z),
    light: (t, side) => vec3(u.singer).mul(smoothstep(0.08, 0.5, u.sungSmoothly(t.mul(SPAN)).x)).mul(square(t.oneMinus()))
      .mul(nearness(risen(t, side).z, NEAREST)).mul(netted(t)).mul(struck.mul(exp(t.mul(-9))).mul(0.7).add(0.9)),
  });

  // Keep three strands on the live note. The outer two follow the same
  // pitch contour, with a little space between the lines even on a held note.
  const answer = (strand: Node): Node => select(strand.lessThan(0.5), 1, select(strand.greaterThan(STRANDS - 1.5), 2, 0));
  const flown = once((t: Node, strand: Node): Node => {
    const lag = answer(strand).mul(echo.half);
    const age = t.mul(TAIL);
    const tune = u.sungSmoothly(age.add(lag));
    const a = flight.angle(FLIGHT).sub(age.add(lag.mul(0.28)).mul(u.motion).mul(FLIGHT));
    const spread = strand.sub((STRANDS - 1) / 2);
    const apart = spread.mul(tune.x.mul(struck.mul(0.05).add(0.04)).add(0.006));
    const split = answer(strand).min(1).mul(echo.amount);
    const y = heightAt(tune.y).mul(0.7).add(0.15).add(mix(apart, spread.mul(0.105), split.mul(u.motion)));
    return view(vec3(cos(a).mul(1.15), y, sin(a).mul(1.15)));
  });
  const voice = new Trace({
    uniforms: u, points: quality === 'high' ? 240 : 160, copies: STRANDS,
    place: (t, strand) => flown(t, strand).xy,
    width: (t, strand) => float(0.0055).div(flown(t, strand).z),
    light: (t, strand) => {
      const n = answer(strand);
      const split = n.min(1).mul(echo.amount);
      const loud = u.sungSmoothly(t.mul(TAIL).add(n.mul(echo.half))).x;
      const head = mix(struck.mul(1.5), n.mul(-0.5).add(1.65), split).mul(exp(t.mul(-14)));
      const live = mix(u.palette(0.92), u.palette(0.7), t.mul(2).min(1));
      const other = mix(vec3(u.singer), live, 0.17).mul(n.mul(-0.54).add(1.91));
      const colour = mix(live, other, split);
      return colour.mul(loud).mul(square(t.oneMinus()).add(head))
        .mul(nearness(flown(t, strand).z).min(1.3)).mul(0.7).mul(mix(netFrom, netTo, morph).oneMinus());
    },
  });

  const trail = new NodeMaterial();
  trail.fragmentNode = Fn(() => {
    const p = uv().sub(0.5);
    const old = canvas.picture.sample(p.mul(u.motion.mul(-0.006).add(1)).add(0.5)).rgb;
    const back = u.palette(smoothstep(0.75, 0, length(p.mul(vec2(u.aspect, 1)))).mul(0.12)).mul(0.5);
    return vec4(max(old.sub(back).mul(fade), 0).add(back), 1);
  })() as Node;
  const trailQuad = new QuadMesh(trail);
  let phrase = -1;
  let ready = false;

  return {
    name: 'scope',
    exit: { kind: 'wave' },
    get output() { return canvas.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      if (m.phrase !== phrase && morph.value >= 1) {
        const was = formTo.value;
        formTo.value = formAt(m.phrase);
        formFrom.value = phrase < 0 ? formTo.value : was;
        [netFrom.value, netTo.value] = [formFrom, formTo].map(({ value }) => (FORMS[value].net ? 1 : 0));
        morph.value = phrase < 0 ? 1 : 0;
        phrase = m.phrase;
      }
      morph.value = Math.min(1, morph.value + m.dt / 3);
      time.now += m.dt * (0.35 + 1.1 * m.intensity + 0.4 * m.lead + 1.5 * m.drop) * u.motion.value;
      flight.now += m.dt * u.motion.value;
      echo.update(m);
      snares.strikes(m);
      rattled.value = snares.jolt * u.motion.value;
      struck.value = notes.begins(m) ? 1 : struck.value * Math.exp(-m.dt / 0.22);
      // Some are seen from the front, the rest are walked around.
      const [from, to] = [FORMS[formFrom.value], FORMS[formTo.value]];
      const between = (of: (form: Form) => number) => of(from) + (of(to) - of(from)) * morph.value;
      const facing = between((form) => (form.sway === undefined ? 0 : 1));
      yaw.value = (yaw.value + m.dt * (0.12 + 0.3 * m.intensity) * u.motion.value * (1 - facing)) % TAU;
      const turned = ((yaw.value + Math.PI) % TAU) - Math.PI;
      const front = between((form) => form.sway ?? 0) * Math.sin(time.now * 0.3);
      if (facing > 0) yaw.value = front + (turned - front) * Math.exp(-m.dt * 3 * facing);
      tilt.value = between((form) => form.tilt ?? 0.42 + 0.3 * Math.sin(time.now * 0.21));
      mouth.value += (0.07 + 0.34 * m.lead + 0.12 * struck.value - mouth.value) * (1 - Math.exp(-m.dt / 0.07));

      net.update(m);
      cloth.needsUpdate = true;
      head.value = net.head;
      fade.value = Math.exp(-m.dt * 17);

      canvas.advance(renderer, () => { // all of it the first time, so that no shader is left to be built on a beat
        trailQuad.render(renderer);
        lines.draw(renderer);
        if (!ready || netFrom.value + netTo.value > 0) for (const part of [wires, tune]) part.draw(renderer);
        voice.draw(renderer);
      });
      ready = true;
    },
    restart() { echo.reset(); },
    resize(width: number, height: number) {
      canvas.fit(width, height, height);
    },
    dispose() {
      canvas.dispose();
      for (const part of [lines, wires, tune, voice]) part.dispose();
      cloth.dispose();
      trail.dispose();
    },
  };
};
