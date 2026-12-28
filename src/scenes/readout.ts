import { ClampToEdgeWrapping, DataTexture, DataUtils, HalfFloatType, LinearFilter, NearestFilter, NodeMaterial, QuadMesh, RGBAFormat, RepeatWrapping, Vector4, type WebGPURenderer } from 'three/webgpu';
import { Fn, If, Loop, abs, cos, dot, exp, float, floor, fract, hash, length, log, max, min, mix, mod, sin, smoothstep, sqrt, square, texture, uniform, uv, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { tameRed, turnHue } from '../render/colour';
import { pictureTarget } from '../render/feedback';
import { Trace } from '../render/trace';
import type { Node } from '../render/tsl';
import { APART, BEND, Bars, CENTRE, MOST, OCTAVE, OUTLINES, PARTS, POINTS, Ridge, TOP, TUNE_SPAN, countFor, placeOf, soundsAt } from './columns';
import { Snares } from './drums';
import type { Scene, SceneFactory } from './scene';
import { Notes } from './singer';

/** One way to show the sound. Everything here may be mixed, so that each style can become the next. */
interface Style {
  /** How much there is of each kind of drawing: bars, one smooth ridge, the voiceprint, round lamps. */
  bars?: number; ridge?: number; print?: number; lamps?: number;
  /** Bars: whether each is split in two, and whether they join up into one line. */
  thin?: number; join?: number;
  /** Their colours belong to the screen, unless they move with the tip of the bar, or tell its height. */
  tip?: number; whole?: number;
  /** The ridge: burning, or cut out of stripes. */
  fire?: number; stripes?: number;
}
const STYLES: Style[] = [
  { bars: 1 },
  { bars: 1, thin: 1, tip: 1 },
  { ridge: 1, thin: 1, tip: 1, join: 1 },
  { ridge: 1, thin: 1, tip: 1, join: 1, fire: 1 },
  { ridge: 1, thin: 1, join: 1, stripes: 1 },
  { print: 1, thin: 1 },
  { lamps: 1, thin: 1 },
  { bars: 1, whole: 1 },
];
/** Seconds for one to become the next. The change runs from the low notes to the high ones. */
const CHANGE = 2.6;
const FRONT = 0.45;

/** Around the display, as a share of the height of the window. */
const MARGIN = 0.055;
/** Seconds that the thread of the tune stays. */
const THREAD = 2.6;
/** Where on the display it begins: just over the caps of the bars that sing. */
const FOOT = TOP - 0.015;
/** The voiceprint: moments kept, how many a second, and where in it the present is. */
const MOMENTS = 512;
const RATE = 26;
const NOW = 0.13;
/** How bright a bar's echo is next to the bar. */
const ECHO = 0.5;
/** How much each colour gives to the brightness. */
const LIGHT = vec3(0.2126, 0.7152, 0.0722);

/**
 * After the small displays of the old players: bars with falling caps, a ridge that leaves mist or flames behind, a hill
 * cut from coloured stripes, a voiceprint, a wall of lamps. It is all one display that takes these forms in turn. Every
 * column is a pitch, so what is heard is where it is seen. Whoever sings has a colour of their own: the bars that sound
 * with the voice rise above the rest, and the tune goes up from them as a thread.
 */
export const createReadout: SceneFactory = ({ uniforms: u }): Scene => {
  const target = pictureTarget();
  const count = uniform(countFor(16 / 9));
  let thin = new Bars(count.value);
  let thick = new Bars(count.value / 2);
  const ridge = new Ridge();
  const snares = new Snares();
  const notes = new Notes();

  const cells = new Uint16Array(MOST * 2 * 4);
  const cellMap = new DataTexture(cells, MOST, 2, RGBAFormat, HalfFloatType);
  cellMap.minFilter = cellMap.magFilter = NearestFilter;
  const lines = new Uint16Array(POINTS * (OUTLINES + 1) * 4);
  const lineMap = new DataTexture(lines, POINTS, OUTLINES + 1, RGBAFormat, HalfFloatType);
  lineMap.minFilter = lineMap.magFilter = LinearFilter;
  const print = new Uint16Array(MOST * MOMENTS * 4);
  const printMap = new DataTexture(print, MOST, MOMENTS, RGBAFormat, HalfFloatType);
  printMap.minFilter = printMap.magFilter = LinearFilter;
  printMap.wrapS = ClampToEdgeWrapping;
  printMap.wrapT = RepeatWrapping;
  let written = 0;
  let pending = 0;

  // Two styles, and how far the one has become the other.
  const [kindFrom, kindTo, shapeFrom, shapeTo, ridgeFrom, ridgeTo] = Array.from({ length: 6 }, () => uniform(new Vector4()));
  const morph = uniform(1);
  /** How far the display has turned on its side, where low notes are at the bottom and the past goes off to the left. */
  const turned = uniform(0);
  /** Which outline is the newest, and seconds since it was left; and how far the voiceprint has got. */
  const newest = uniform(1);
  const since = uniform(0);
  const head = uniform(0);
  const slipped = uniform(0);
  /** Which dots of the grid the hats light. */
  const glint = uniform(0);
  /** Seconds since the last note was sung, how strongly, and where it stands. */
  const rung = uniform(9);
  const ringing = uniform(0);
  const ringAt = uniform(0.5);

  const lean = (): [Node, Node] => [cos(turned.mul(Math.PI / 2)), sin(turned.mul(Math.PI / 2))];
  /** How long the row of columns is, and how high the display, on its way from standing to lying. */
  const sizeAt = (c: Node, s: Node): Node => vec2(mix(float(1), u.aspect, c.mul(c)), mix(float(1), u.aspect, s.mul(s))).sub(MARGIN * 2);
  const px = float(1).div(u.resolution.y);
  /** 1 inside a shape and 0 outside, given how far outside it is. */
  const inside = (away: Node): Node => away.div(px).oneMinus().sub(0.5).clamp(0, 1);
  /** Whether a place takes the colour of the singer. A half mixed one would be grey. */
  const sings = (share: Node): Node => smoothstep(0.27, 0.36, share);
  /**
   * The same light in the colour of the singer, or a little more of it. A tune leaps about, and columns that grew bright
   * and dark with every note would flash.
   */
  const sungIn = (colour: Node, k: Node): Node => {
    const light = dot(colour, LIGHT);
    return mix(colour, vec3(u.singer).mul(light.mul(1.1).add(0.03).div(dot(vec3(u.singer), LIGHT))), k);
  };
  const placeAt = (pitch: Node): Node => pitch.add(sin(pitch.sub(CENTRE).mul(2 * Math.PI)).add(Math.sin(2 * Math.PI * CENTRE)).mul(BEND));

  const picture = Fn(() => {
    // The display is flat, and fills the window but for a margin. For the voiceprint it lies on its side.
    const flat = uv().sub(0.5).mul(vec2(u.aspect, -1));
    const [c, s] = lean();
    const size = sizeAt(c, s).toVar();
    const along = flat.x.mul(c).add(flat.y.mul(s));
    // A kick lifts the whole row, which is the same wherever it stands.
    const up = flat.y.mul(c).sub(flat.x.mul(s)).div(size.y).add(0.5).sub(u.kick.mul(u.motion).mul(0.012)).toVar();
    const wide = size.x.div(count).toVar();
    // The snare knocks rows of bars to either side, and sends a ripple up through a ridge.
    const slice = up.mul(size.y).div(wide.mul(2)).toVar();
    const ripple = max(kindFrom.y.mul(morph.oneMinus()), kindTo.y.mul(morph));
    const slip = mix(mod(floor(slice), 2).mul(2).sub(1).mul(0.7), sin(slice.mul(Math.PI)).mul(0.55), ripple).mul(slipped).mul(wide);
    const across = along.add(slip).div(size.x).add(0.5).toVar();
    const onDisplay = inside(max(abs(across.sub(0.5)).sub(0.5).mul(size.x), up.negate().mul(size.y))).toVar();

    // One pair of columns after another.
    const pair = floor(across.clamp(0, 0.999).mul(count).div(2)).add(0.5).mul(2).div(count);
    const k = smoothstep(0, 1, morph.mul(1 + FRONT).sub(pair).div(FRONT)).toVar();
    const kind = mix(kindFrom, kindTo, k).toVar();
    const shape = mix(shapeFrom, shapeTo, k).toVar();
    const sort = mix(ridgeFrom, ridgeTo, k).toVar();
    const present = max(kindFrom, kindTo).toVar();
    const side = across.sub(0.5).mul(0.75);
    const singer = (vec3(u.singer) as Node).toVar();
    const light = vec3(0).toVar();
    /** How much of what lies behind is hidden. */
    const hidden = float(0).toVar();

    // Where in its column this point is, for thin ones and for pairs.
    const which = floor(across.mul(count)).clamp(0, float(count).sub(1)).toVar();
    const off = fract(across.mul(count)).sub(0.5).mul(wide).toVar();
    const offPair = abs(fract(across.mul(count).div(2)).sub(0.5)).mul(2).mul(wide).toVar();
    const cell = (at: Node, row: number): Node => (texture(cellMap, vec2(at.add(0.5).div(MOST), (row + 0.5) / 2)) as Node).level(0);
    const slim = cell(which, 0).toVar();
    const heard = mix(cell(floor(which.div(2)), 1), slim, shape.x).toVar();
    slim.z.assign(sings(slim.z));
    heard.z.assign(sings(heard.z));
    const curve = (texture(lineMap, vec2(across.clamp(0, 1).mul((POINTS - 1) / POINTS).add(0.5 / POINTS), 0.5 / (OUTLINES + 1))) as Node).level(0).toVar();
    curve.z.assign(sings(curve.z));

    /** Between a bar and its cap, paler toward the cap. */
    const echoAt = (bar: Node): Node => mix(ECHO, ECHO * 0.3, up.sub(bar.x).div(bar.y.sub(bar.x).max(0.02)).clamp(0, 1));
    // The voice runs up through the bars that sing it, syllable by syllable.
    const voice = smoothstep(0.08, 0.6, u.sung(up.max(0).div(1.7)).x).mul(0.4).add(0.7).toVar();
    /** The colours of the screen, low to high. */
    const screen = (at: Node): Node => {
      const colour = turnHue(u.palette(at.mul(0.72).add(0.27)), side).toVar();
      return mix(colour, tameRed(colour), 0.6);
    };

    // The grid, which hats set sparkling.
    const row = floor(up.mul(size.y).div(wide)).toVar();
    const offRow = fract(up.mul(size.y).div(wide)).sub(0.5).mul(wide).toVar();
    const spot = length(vec2(off, offRow)).toVar();
    const lucky = hash(which.add(row.mul(131)).add(glint.mul(7919))).toVar();
    const sparkle = smoothstep(0.955, 0.965, lucky).mul(u.hat).mul(smoothstep(0.25, 0.75, across));
    // Every note that is sung rings out through it, from the bar that sings.
    const centre = vec2(which.add(0.5).div(count).sub(ringAt).mul(size.x), row.add(0.5).mul(wide).sub(size.y.mul(TOP - 0.06)));
    const apart = length(centre).toVar();
    const burst = exp(square(apart.div(0.24)).negate()).mul(exp(rung.mul(-9)));
    const ring = exp(square(apart.sub(rung.mul(1.5).add(0.04)).div(0.06)).negate()).mul(exp(rung.mul(-2.6))).mul(1.1).max(burst).mul(ringing).toVar();
    const dot0 = inside(spot.sub(max(wide.mul(sparkle.mul(0.14).add(ring.mul(0.19)).add(0.045)), px.mul(0.6))));
    const grid = mix(mix(u.palette(0.36).mul(0.4), singer, ring.mul(1.6).min(1)), u.palette(0.97), sparkle).mul(dot0).mul(kind.w.oneMinus()).mul(mix(kind.z.mul(0.7).oneMinus(), 1, ring.min(1)));

    If(present.x.greaterThan(0), () => {
      const gap = shape.y.oneMinus().mul(wide).mul(0.13);
      const beside = max(offPair.sub(wide.sub(gap)), gap.mul(shape.x).sub(offPair).sub(shape.x.oneMinus().mul(wide)));
      const stands = mix(heard.x, curve.x, shape.y);
      const over = up.sub(stands).mul(size.y);
      const round = wide.mul(0.24).mul(shape.y.oneMinus());
      const box = (x: Node, y: Node, r: Node): Node => length(max(vec2(x, y).add(r), 0)).add(min(max(x, y).add(r), 0)).sub(r);
      const body = inside(box(beside, over, round));
      const reach = heard.w.div(TOP); // follows slowly, or whole bars would flicker with their colour
      const bright = mix(mix(up.div(TOP), up.div(stands.max(0.02)).min(1).mul(reach.mul(0.7).add(0.3)), shape.z), reach.add(up.div(TOP).sub(0.6).mul(0.16)), shape.w);
      const tint = sungIn(screen(bright), heard.z);
      // Under a cap that still hangs, an echo of the bar that threw it. It also keeps fast bars from flashing.
      const echo = inside(max(beside, up.sub(heard.y).mul(size.y))).mul(shape.y.oneMinus()).mul(echoAt(heard));
      light.addAssign(tint.mul(mix(1, voice, heard.z)).mul(mix(echo, 1, body)).mul(shape.w.mul(-0.02).add(0.525)).mul(kind.x));
      hidden.addAssign(max(body, echo).mul(kind.x));
      const cap = inside(box(beside, abs(up.sub(heard.y).mul(size.y).sub(0.012)).sub(0.0042), float(0.003)));
      light.addAssign(mix(u.palette(0.93), singer.mul(1.3), heard.z).mul(cap).mul(shape.y.oneMinus()).mul(kind.x));
    });

    If(present.y.greaterThan(0), () => {
      /** How far off the line is, given how far below this point it runs here. A steep one does not go on climbing for ever. */
      const toLine = (above: Node, slope: Node): Node => {
        const rise = abs(slope.mul(size.y).div(size.x));
        return above.div(sqrt(square(rise).add(1))).max(above.sub(rise.mul(0.014)));
      };
      const over = up.sub(curve.x).mul(size.y).toVar();
      const away = toLine(over, curve.y).toVar();
      const under = inside(away).toVar();
      // Stripes of dye that lean, and wander on with the music.
      const lane = along.mul(8).add(up.mul(2.4)).sub(u.flow.hand(0.6, 5)).toVar();
      const edge = smoothstep(0, px.mul(5), fract(lane).min(fract(lane).oneMinus()));
      const stripe = u.dye(floor(lane).mul(0.2)).mul(edge.mul(0.75).add(0.25)).toVar();
      const mist = u.palette(0.5).mul(exp(over.mul(9)).mul(0.5).add(0.05));
      const flame = u.palette(exp(over.mul(4)).mul(0.45).add(0.33)).mul(exp(over.mul(1.4))).mul(0.42);
      const filled = mix(mix(mist, flame, sort.x), stripe.mul(0.62), sort.y).mul(mix(1, voice, curve.z));
      const sums = vec3(0).toVar();
      Loop(OUTLINES, ({ i }: { i: Node }) => {
        const slot = float(i).add(1);
        const age = since.add(mod(newest.sub(slot).add(OUTLINES), OUTLINES).mul(APART)).toVar();
        const old = age.div(OUTLINES * APART).toVar();
        const lick = sin(across.mul(70).add(age.mul(9))).mul(age).mul(0.009).mul(sort.x);
        const was = (texture(lineMap, vec2(across.add(lick).clamp(0, 1).mul((POINTS - 1) / POINTS).add(0.5 / POINTS), slot.add(0.5).div(OUTLINES + 1))) as Node).level(0).toVar();
        was.z.assign(sings(was.z));
        // Mist stays where it is, flames drip, and what leaves the hill of stripes drifts up.
        const moved = square(age).mul(-0.3).sub(age.mul(0.05)).mul(sort.x).add(age.mul(0.085).mul(sort.y));
        const d = toLine(up.sub(was.x.add(moved)).mul(size.y), was.y).toVar();
        const soft = age.mul(0.011).mul(sort.x.mul(0.6).add(1)).add(0.0016).toVar();
        const line = exp(square(d.div(soft)).negate()).mul(sqrt(float(0.0016).div(soft)));
        const veil = smoothstep(0.004, -0.004, d).mul(mix(exp(d.mul(13)).mul(0.1), exp(d.mul(3)).mul(0.3), sort.x));
        const tint = mix(mix(u.palette(old.mul(-0.42).add(0.86)), u.palette(old.mul(-0.6).add(0.74)).mul(1.5), sort.x), stripe, sort.y);
        sums.addAssign(sungIn(tint, was.z).mul(line.mul(sort.x.mul(-0.8).add(1)).add(veil)).mul(square(old.oneMinus())));
      });
      hidden.addAssign(under.mul(kind.y));
      const crest = exp(square(away.div(0.0028)).negate());
      const halo = exp(max(away, 0).mul(-26)).mul(under.oneMinus());
      const tip = mix(mix(u.palette(0.9), u.palette(0.98), sort.x), vec3(1), sort.y.mul(0.6));
      light.addAssign(mix(sums.mul(under.mul(0.8).oneMinus()), sungIn(filled, curve.z), under)
        .add(mix(tip, singer.mul(1.3), curve.z).mul(crest.mul(0.95)))
        .add(mix(mix(tip, stripe, sort.y), singer, curve.z).mul(halo).mul(sort.y.mul(0.28).add(0.1))).mul(kind.y));
    });

    If(present.z.greaterThan(0), () => {
      // The present stands at one edge as bars. Behind them the paper runs on, and each pitch has drawn its line.
      const age = up.sub(NOW).div(1 - NOW).mul(MOMENTS - 4).toVar();
      const drawn = (texture(printMap, vec2(which.add(0.5).div(MOST), head.sub(age.max(0)).sub(1).div(MOMENTS))) as Node).level(0).toVar();
      const half = drawn.x.mul(wide).mul(0.47).add(px.mul(0.35));
      const ink = inside(abs(off).sub(half)).mul(smoothstep(0, 0.006, age)).mul(smoothstep(1, 0.86, up));
      const fresh = exp(age.mul(-0.035));
      light.addAssign(mix(screen(drawn.x.mul(0.85).add(0.06)), singer.mul(1.05), drawn.y).mul(ink).mul(fresh.mul(0.5).add(0.62)).mul(kind.z));
      const ahead = float(NOW).sub(up).div(NOW).toVar();
      const bar = inside(max(abs(off).sub(wide.mul(0.36)), ahead.sub(slim.x.div(TOP).pow(0.8).mul(0.95)).mul(NOW).mul(size.y))).mul(inside(ahead.negate().mul(NOW).mul(size.y)));
      light.addAssign(mix(screen(ahead.mul(0.5).add(0.5)), singer.mul(1.2), slim.z).mul(bar).mul(0.85).mul(kind.z));
    });

    If(present.w.greaterThan(0), () => {
      const at = row.add(0.5).mul(wide).div(size.y);
      const lit = smoothstep(wide.mul(2.2), wide.mul(-0.4), at.sub(slim.x).mul(size.y)).max(at.lessThan(slim.y).select(echoAt(slim), 0)).toVar();
      const capped = smoothstep(wide.mul(0.75), wide.mul(0.35), abs(at.sub(slim.y).mul(size.y).sub(wide.mul(0.5))));
      const big = max(max(lit.mul(0.385), capped.mul(0.32)), max(sparkle.mul(0.26), ring.mul(0.2))).add(0.05);
      const lamp = inside(spot.sub(wide.mul(big)));
      const tint = sungIn(mix(screen(at.div(TOP)), u.palette(0.95), capped), slim.z).mul(mix(1, voice, slim.z));
      light.addAssign(mix(mix(u.palette(0.36).mul(0.4), singer, ring.mul(1.6).min(1)), tint, max(max(lit, capped), sparkle)).mul(lamp).mul(0.565).mul(kind.w));
    });

    hidden.assign(hidden.min(1).mul(onDisplay));
    light.addAssign(grid.mul(hidden.oneMinus()));
    light.mulAssign(onDisplay);

    // The floor, which the bass bends.
    const thickness = u.kick.mul(exp(across.mul(-3))).mul(0.007).add(0.0014);
    const floorAt = up.sub(kind.z.mul(NOW)).mul(size.y).add(0.004);
    const within = inside(abs(across.sub(0.5)).sub(0.5).mul(size.x));
    light.addAssign(u.palette(0.62).mul(inside(abs(floorAt).sub(thickness))).mul(within).mul(u.kick.mul(exp(across.mul(-3))).add(0.4)));

    const back = u.palette(0.2).mul(exp(up.max(0).mul(-3.2))).mul(u.heardSoftly(0.08, 0).mul(0.2).add(0.1)).mul(hidden.mul(0.8).oneMinus());
    return vec4(light.max(0).add(back).add(u.palette(0).mul(0.4)), 1);
  });

  /** How clearly each part of the voice is drawn: the note itself, and then its overtones. */
  const clearness = (part: Node): Node => part.mul(-0.45).exp().mul(0.98);

  const material = new NodeMaterial();
  material.fragmentNode = picture() as Node;
  const quad = new QuadMesh(material);

  // The tune goes up from the bars that sing it, with its overtones beside it. It is bold where a note is held, and thin
  // on the way to the next.
  const tuneAt = (t: Node): Node => {
    const pitch = (away: number): Node => u.sungSmoothly(t.mul(THREAD).add(away).max(0)).y;
    return pitch(0).mul(2).add(pitch(0.035).add(pitch(0.07)).mul(1.5)).add(pitch(0.11)).div(6);
  };
  const rests = (t: Node): Node => {
    const pitch = (away: number): Node => u.sungSmoothly(t.mul(THREAD).add(away).max(0)).y;
    return exp(abs(pitch(0.05).sub(pitch(-0.05))).mul(-14));
  };
  const thread = new Trace({
    uniforms: u, points: 220, copies: PARTS.length,
    place: (t, part) => {
      const pitch = tuneAt(t).mul(TUNE_SPAN).add(soundsAt(0)).add(log(part.add(1)).mul(OCTAVE / Math.LN2));
      const [c, s] = lean();
      const at = vec2(placeAt(pitch).sub(0.5), t.mul(1 - FOOT).add(FOOT - 0.5)).mul(sizeAt(c, s));
      return vec2(at.x.mul(c).sub(at.y.mul(s)), at.x.mul(s).add(at.y.mul(c)));
    },
    width: (t, part) => u.sungSmoothly(t.mul(THREAD)).x.min(0.8).mul(rests(t)).mul(0.0105).add(0.0014).mul(clearness(part)),
    light: (t, part) => {
      const strong = smoothstep(0.12, 0.5, u.sungSmoothly(t.mul(THREAD)).x);
      return vec3(u.singer).mul(strong).mul(square(t.oneMinus())).mul(square(clearness(part))).mul(rests(t).mul(0.8).add(0.2)).mul(turned.oneMinus()).mul(1.3);
    },
  });

  const half = DataUtils.toHalfFloat;
  const putCells = (bars: Bars, row: number) => {
    for (let c = 0; c < bars.count; c++) cells.set([half(bars.level[c]), half(bars.cap[c]), half(bars.sung[c]), half(bars.usual[c])], (row * MOST + c) * 4);
  };
  const putLine = (back: number) => {
    const { height, slope, sung } = ridge.outline(back);
    const from = ridge.slot(back) * POINTS;
    for (let i = 0; i < POINTS; i++) lines.set([half(height[i]), half(slope[i]), half(sung[i]), 0], (from + i) * 4);
  };
  const dress = (style: Style, kind: Vector4, shape: Vector4, sort: Vector4) => {
    kind.set(style.bars ?? 0, style.ridge ?? 0, style.print ?? 0, style.lamps ?? 0);
    shape.set(style.thin ?? 0, style.join ?? 0, style.tip ?? 0, style.whole ?? 0);
    sort.set(style.fire ?? 0, style.stripes ?? 0, 0, 0);
  };
  let style = -1;
  let phrase = 0;
  let hat = 0;

  return {
    name: 'readout',
    output: target.texture,
    update(m: MusicState, renderer: WebGPURenderer) {
      if (style < 0) {
        style = ((m.phrase % STYLES.length) + STYLES.length) % STYLES.length;
        phrase = m.phrase;
        dress(STYLES[style], kindTo.value, shapeTo.value, ridgeTo.value);
        for (const [from, to] of [[kindFrom, kindTo], [shapeFrom, shapeTo], [ridgeFrom, ridgeTo]]) from.value.copy(to.value);
        turned.value = STYLES[style].print ?? 0;
      } else if (m.phrase !== phrase && morph.value >= 1) {
        phrase = m.phrase;
        dress(STYLES[style], kindFrom.value, shapeFrom.value, ridgeFrom.value);
        style = (style + 1) % STYLES.length;
        dress(STYLES[style], kindTo.value, shapeTo.value, ridgeTo.value);
        morph.value = 0;
      }
      morph.value = Math.min(1, morph.value + m.dt / CHANGE);
      const [was, is] = [kindFrom.value.z, kindTo.value.z];
      const eased = morph.value * morph.value * (3 - 2 * morph.value);
      turned.value = was + (is - was) * eased;

      thin.update(m);
      thick.update(m);
      putCells(thin, 0);
      putCells(thick, 1);
      cellMap.needsUpdate = true;
      if (ridge.update(m)) putLine(1);
      putLine(0);
      lineMap.needsUpdate = true;
      newest.value = ridge.slot(1);
      since.value = ridge.outline(1).age;

      pending += m.dt * RATE;
      while (pending >= 1) {
        pending -= 1;
        written = (written + 1) % MOMENTS;
        for (let c = 0; c < thin.count; c++) print.set([half(thin.loud[c] ** 1.5), half(thin.sung[c]), 0, 0], (written * MOST + c) * 4);
        if (was + is > 0) printMap.needsUpdate = true;
      }
      head.value = written + 0.5 + pending;

      rung.value = Math.min(9, rung.value + m.dt * u.motion.value);
      if (notes.begins(m)) {
        rung.value = 0;
        ringing.value = Math.min(1, m.lead * 2);
        ringAt.value = placeOf(soundsAt(m.pitch));
      }
      snares.strikes(m);
      slipped.value = snares.jolt * u.motion.value;
      if (m.hat > hat + 0.15) glint.value = (glint.value + 1) % 64;
      hat = m.hat;

      renderer.setRenderTarget(target);
      quad.render(renderer);
      thread.draw(renderer);
      renderer.setRenderTarget(null);
    },
    restart() {
      style = -1;
    },
    resize(width: number, height: number) {
      target.setSize(width, height);
      const bars = countFor(width / height);
      if (bars === count.value) return;
      count.value = bars;
      thin = new Bars(bars);
      thick = new Bars(bars / 2);
      print.fill(0);
      printMap.needsUpdate = true;
    },
    dispose() {
      target.dispose();
      material.dispose();
      thread.dispose();
      for (const map of [cellMap, lineMap, printMap]) map.dispose();
    },
  };
};
