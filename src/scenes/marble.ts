import { NodeMaterial, QuadMesh, Vector2, Vector4, type WebGPURenderer } from 'three/webgpu';
import { Break, Fn, If, Loop, abs, cos, dot, exp, float, floor, fract, int, length, max, mix, select, sin, smoothstep, sqrt, square, uniform, uniformArray, uv, vec2, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { Feedback, afterglow } from '../render/feedback';
import type { Node } from '../render/tsl';
import { gold } from '../render/voice';
import { Bath, DROP, OPS, comb, drop, place, swirl, wave, type Op } from './marbling';
import { Snares } from './drums';
import type { Scene, SceneFactory } from './scene';
import { Notes, heightOf } from './singer';

/** Seconds from one fall of paint to the next, at the least. */
const LEAST = 0.6;

/** The paint a voice pours: no other drop has it. */
const GOLD = -1;
/** How far above and below the middle the voice goes. */
const TALL = 0.36;

/** A rule still being carried out: paint spreads and combs travel over a moment, not at once. */
interface Stroke { op: Op; full: number; seconds: number; age: number }

/**
 * Marbled paper that is never finished. Beats let paint fall into the bath, the tune is combed through it, and
 * since every line is worked out from the rules and not from a picture, it stays sharp however often it is folded.
 */
export const createMarble: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const rows = quality === 'high' ? 1080 : 540;
  const canvas = new Feedback();
  const fresh = uniform(1);
  const jitter = uniform(new Vector2());
  const count = uniform(1, 'int');
  /** Where a beat last struck the water, how far its ripple has run, and how high it is. */
  const ripple = uniform(new Vector4(0, 0, 9, 0));
  const view = uniform(new Vector4(1, 0, 0, 0));
  const first4 = Array.from({ length: OPS }, () => new Vector4());
  const last4 = Array.from({ length: OPS }, () => new Vector4());
  const a4 = uniformArray(first4);
  const b4 = uniformArray(last4);

  const draw = new NodeMaterial();
  draw.fragmentNode = Fn(() => {
    const flat = uv().add(jitter).sub(0.5).mul(vec2(u.aspect, 1)).toVar();
    // The rings a beat sends across the water bend what lies under them.
    const out = flat.sub(ripple.xy).toVar();
    const far = length(out).toVar();
    const ring = far.sub(ripple.z).div(0.05).toVar();
    const height = exp(square(ring).negate()).mul(ripple.w).toVar();
    const slope = out.div(max(far, 0.01)).mul(height).mul(ring).toVar();
    const seen = flat.sub(slope.mul(0.02)).toVar();
    const p = vec2(seen.x.mul(view.x).sub(seen.y.mul(view.y)), seen.x.mul(view.y).add(seen.y.mul(view.x))).add(view.zw).toVar();

    const ink = float(0).toVar();
    const seed = float(0).toVar();
    const share = float(1).toVar();
    const depth = float(1).toVar();
    const wide = float(0).toVar();
    Loop({ start: int(0), end: count, type: 'int', condition: '<' }, ({ i }: { i: Node }) => {
      const a = a4.element(i).toVar();
      const b = b4.element(i).toVar();
      const d = p.sub(a.xy).toVar();
      If(a.w.lessThan(0.5), () => {
        const d2 = dot(d, d).toVar();
        If(d2.lessThan(a.z), () => {
          ink.assign(b.z);
          wide.assign(a.z);
          seed.assign(b.w);
          share.assign(d2.div(a.z));
          depth.assign(float(i).div(OPS));
          Break();
        });
        p.assign(a.xy.add(d.mul(sqrt(float(1).sub(a.z.div(max(d2, 1e-9)))))));
      }).Else(() => {
        If(a.w.greaterThan(2.5), () => {
          const turn = a.z.mul(exp(dot(d, d).div(square(b.x)).negate())).negate().toVar();
          p.assign(a.xy.add(vec2(d.x.mul(cos(turn)).sub(d.y.mul(sin(turn))), d.x.mul(sin(turn)).add(d.y.mul(cos(turn))))));
        }).Else(() => {
          const across = p.y.mul(a.x).sub(p.x.mul(a.y)).toVar();
          const apart = abs(fract(across.add(b.y).div(max(b.x, 1e-4))).sub(0.5)).mul(2);
          const pull = select(a.w.lessThan(1.5), exp(sqrt(apart.mul(apart).add(0.006)).mul(-3.2)), sin(across.add(b.y).div(b.x)));
          p.subAssign(a.xy.mul(pull.mul(a.z)));
        });
      });
    });

    // Each drop is a few rings of paint of equal area, dark at its rim, as when colour is dropped into colour.
    const bands = select(wide.greaterThan(4), float(90), floor(square(seed).mul(6.99)).add(1)).toVar();
    const band = share.mul(bands).toVar();
    const which = floor(band).toVar();
    const within = fract(band).toVar();
    const pick = ink.add(which.mul(2)).toVar();
    const voice = u.heardSoftly(fract(ink.mul(0.137)).mul(0.8), depth.mul(0.8)).toVar();
    const colour = u.dye(pick.mul(0.2)).toVar();
    // Now and then a ring of bare paper or of black, to rest the eye.
    const rest = fract(ink.mul(0.381).add(which.mul(0.27)).add(seed)).toVar();
    colour.assign(mix(colour, u.palette(0.93).mul(0.52), smoothstep(0.84, 0.85, rest)));
    const dark = smoothstep(0.2, 0.19, rest).toVar();
    colour.assign(mix(colour, u.palette(0.14).mul(0.6), dark));
    // The dark paint is veined with thin rings of a dye, as if it had been dropped there a drip at a time.
    const drip = share.mul(bands).mul(3).add(sin(share.mul(19)).mul(0.3)).toVar();
    const vein = smoothstep(0.34, 0.5, abs(fract(drip).sub(0.5))).mul(dark);
    colour.addAssign(u.dye(ink.mul(0.2).add(0.4).add(floor(drip.add(0.5)).mul(0.13))).mul(vein).mul(0.8));
    // Paint is thinner in the middle of a ring and gathers at the rim.
    colour.mulAssign(within.mul(within.oneMinus()).mul(1.9).add(0.72));
    const rim = smoothstep(0.93, 1, within).add(smoothstep(0.03, 0, within).mul(0.5));
    colour.mulAssign(rim.mul(0.75).oneMinus());
    colour.mulAssign(voice.mul(0.4).add(0.66));
    // What the voice pours is gold, in rings of its own, and no other paint is.
    const sheen = sin(share.mul(15).add(seed.mul(9))).mul(0.5).add(0.5);
    const poured = mix(gold(1), gold(0.1), smoothstep(0.45, 0.75, sheen)).mul(0.95)
      .mul(smoothstep(0.98, 0.9, share).mul(0.85).add(0.15));
    colour.assign(mix(colour, poured, smoothstep(-0.4, -0.6, ink)));
    // Light on the water.
    const light = dot(slope, vec2(0.5, -0.8));
    colour.mulAssign(light.mul(0.7).add(1));
    colour.addAssign(u.palette(0.95).mul(light.max(0)).mul(0.12));
    return vec4(mix(canvas.picture.sample(uv()).rgb, colour.clamp(0, 6), fresh), 1);
  })() as Node;
  const quad = new QuadMesh(draw);

  let bath: Bath | null = null;
  let strokes: Stroke[] = [];
  const notes = new Notes();
  const snares = new Snares();
  /** A fine comb stamped into the paint by the snare, which springs back. */
  const stamp: Op = comb(0, 0, 0.07, 0);
  let stamps = 0;
  /** The drop being sung, and how long it has been. */
  let song: Op | null = null;
  let sung = 0;
  let beat = -1;
  let lastPhrase = -1;
  let owed = 0;
  let since = 0;
  let falls = 0;
  let wander = 0;
  let frame = 0;
  let hit = false;
  let dropped = 0;
  let columns = 2;
  let lines = 2;

  const start = (op: Op, seconds: number, wait = 0) => {
    strokes.push({ op, full: op[2], seconds, age: -wait });
    op[2] = 0;
    bath!.ops.unshift(op);
  };
  const somewhere = (n: number, spread = 1): [number, number] => place(n, u.aspect.value, 0.88 * spread);
  /** The pitch that stands out most, 0..1. */
  const tune = (m: MusicState): number => {
    let best = 6;
    for (let i = 6; i < 48; i++) if (m.spectrum[i] > m.spectrum[best]) best = i;
    return (best - 6) / 42;
  };

  function onBeat(m: MusicState, calm: number): void {
    falls++;
    since = 0;
    const [x, y] = somewhere(falls);
    const big = 0.075 + 0.075 * m.bass + 0.03 * m.intensity;
    const colour = falls + Math.floor(falls / 5);
    // Several colours into the same place, so that they lie in rings.
    const rings = 1 + (falls % 3);
    for (let i = 0; i < rings; i++) start(drop(x, y, big * (1 - i * 0.18), colour + i * 2), 1.1 / calm, i * 0.12);
    ripple.value.set(x, y, 0, (0.35 + 0.65 * m.bass) * calm);
    start(drop(...somewhere(falls + 0.5), big * (0.35 + 0.5 * m.mid), colour + 3), 0.7 / calm, 0.12);
    // The tune holds the comb: high notes take a fine one, and turn it.
    const note = tune(m);
    const step = Math.floor(falls) % 8;
    const along = (Math.floor(falls / 8) % 2) * (Math.PI / 2) + (note - 0.4) * 0.9;
    if (step === 3) start(comb(along, falls * 0.31, 0.15 - 0.09 * note, 0.2 + 0.16 * m.intensity), 3 / calm);
    if (step === 5) start(wave(along + 1.2, 0.03 + 0.03 * m.mid, 0.05 - 0.025 * note, falls * 0.1), 2.6 / calm);
    if (step === 7) start(comb(along + Math.PI, falls * 0.17, 0.11 - 0.06 * note, 0.14 + 0.12 * m.intensity), 3 / calm);
  }

  return {
    name: 'marble',
    get output() { return canvas.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      const calm = 0.35 + 0.65 * u.motion.value;
      bath ??= new Bath(Math.max(1, u.aspect.value), Math.abs(m.phrase) % 17);
      if (beat < 0) beat = m.beatCount;
      since += m.dt;
      // At fast tempos every second beat is enough: the sheet is all colour, and must not churn.
      if (m.beatCount !== beat && since > LEAST) {
        beat = m.beatCount;
        owed = 0;
        onBeat(m, calm);
      }
      // Without a beat paint still falls, slowly, and faster for louder playing.
      owed += m.dt * (m.locked ? 0 : 0.35 + 1.1 * m.level) * calm;
      if (owed >= 1) {
        owed = 0;
        onBeat(m, calm);
      }
      // Fine spray for the hats.
      if (m.hat > 0.75 && !hit && since > 0.25 && since < 0.4) {
        falls += 0.5;
        const [x, y] = somewhere(falls * 3.7 + 0.31);
        start(drop(x, y, 0.025 + 0.03 * m.high, falls * 2), 0.25);
      }
      hit = m.hat > 0.6;
      // Each new note is a drop of gold. While it lasts it swells, and goes up and down with the tune, and all the
      // paint round it has to make way.
      if (notes.begins(m)) {
        sung = 0;
        song = drop(0, 0, 0.02, GOLD);
        bath.ops.unshift(song);
      }
      if (song) {
        sung += m.dt;
        const goal = m.lead > 0.12 ? 0.05 + 0.075 * Math.min(1, m.lead * 1.3) + 0.03 * Math.min(1, sung) : 0;
        if (goal === 0) song = null;
        else {
          const quick = 1 - Math.exp(-m.dt * 9);
          const y = -heightOf(m.pitch) * TALL;
          song[0] = Math.sin(wander * 2.1) * 0.3 * u.aspect.value;
          song[1] = sung <= m.dt ? y : song[1] + (y - song[1]) * quick;
          const size = Math.sqrt(song[2]);
          song[2] = (size + Math.max(0, goal - size) * quick) ** 2;
        }
      }
      if (m.phrase !== lastPhrase) {
        if (lastPhrase >= 0) start(swirl(...somewhere(falls * 1.3, 0.6), falls % 2 ? 3.2 : -3.2, 0.34), 4 / calm);
        lastPhrase = m.phrase;
      }
      if (m.drop > dropped + 0.5) {
        // The whole sheet turns to rings around one place, and those are stirred.
        const [x, y] = somewhere(falls + 5, 0.45);
        for (let i = 0; i < 9; i++) start(drop(x, y, 0.27, falls + i * 2 + (i % 3)), 0.9 / calm, i * 0.16);
        start(swirl(x, y, 5.5 * (falls % 2 ? 1 : -1), 0.42), 5 / calm, 0.5);
        ripple.value.set(x, y, 0, 1.4 * calm);
      }
      dropped = m.drop;

      strokes = strokes.filter((s) => {
        s.age += m.dt;
        const k = Math.min(1, Math.max(0, s.age / s.seconds));
        s.op[2] = s.full * (s.op[3] === DROP ? 1 - (1 - k) ** 3 : k * k * (3 - 2 * k));
        return k < 1;
      });
      bath.forget();
      if (snares.strikes(m)) {
        // Across the way the last one went.
        stamps++;
        const angle = (stamps % 2) * (Math.PI / 2) + 0.35;
        stamp[0] = Math.cos(angle);
        stamp[1] = Math.sin(angle);
      }
      stamp[2] = 0.085 * snares.jolt * calm;
      const ops = Math.abs(stamp[2]) > 0.001 ? [stamp, ...bath.ops].slice(0, OPS) : bath.ops;
      ripple.value.z += m.dt * 0.75;
      ripple.value.w *= Math.exp(-m.dt * 1.5);

      wander += m.dt * (0.05 + 0.1 * m.intensity) * calm;
      const turn = Math.sin(wander * 0.7) * 0.05;
      const zoom = 0.97 + 0.02 * Math.sin(wander);
      view.value.set(Math.cos(turn) * zoom, Math.sin(turn) * zoom, Math.sin(wander * 1.3) * 0.012, Math.cos(wander) * 0.012);
      count.value = ops.length;
      ops.forEach((op, i) => {
        first4[i].set(op[0], op[1], op[2], op[3]);
        last4[i].set(op[4], op[5], op[6], op[7]);
      });
      frame = (frame + 1) % 8;
      jitter.value.set((((frame * 5) % 8) / 8 - 0.44) / columns, (((frame * 3) % 8) / 8 - 0.44) / lines);
      fresh.value = Math.max(fresh.value >= 1 ? 1 : 0, afterglow(m.dt, 0.06));
      canvas.advance(renderer, () => quad.render(renderer));
      fresh.value = 0;
    },
    restart() {
      fresh.value = 1;
    },
    resize(width: number, height: number) {
      ({ width: columns, height: lines } = canvas.fit(width, height, rows));
      bath = null;
      strokes = [];
      song = null;
    },
    dispose() {
      canvas.dispose();
      draw.dispose();
    },
  };
};
