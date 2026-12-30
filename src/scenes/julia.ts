import { dFdx as across, dFdy as down } from 'three/tsl';
import { NodeMaterial, QuadMesh, Vector2, type WebGPURenderer } from 'three/webgpu';
import { Fn, Break, If, Loop, abs, atan, cos, exp, float, fract, length, log, max, min, mix, pow, sin, smoothstep, square, uniform, uv, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { cycle, tameRed, turnHue } from '../render/colour';
import { Feedback, afterglow } from '../render/feedback';
import type { Node } from '../render/tsl';
import { Snares } from './drums';
import type { Scene, SceneFactory } from './scene';
import { Tune } from './tune';

const [dFdx, dFdy] = [across, down] as unknown as ((of: Node) => Node)[];
const TAU = Math.PI * 2;
/** How far out a point must get to count as gone. Large, so that the picture inside each cell is whole. */
const ESCAPE = 12;
/** Seconds of the tune that go once around the ring. */
const ONCE = 2.4;
/** Steps in which the ring and the thread are drawn, each smaller than the last. */
const SCALES = 14;

/** Places along the edge of the Mandelbrot set where the Julia set is at its most ornate: turn, and how far outside. */
const PLACES: [turn: number, out: number][] = [
  [0.31, 1.012], [0.135, 1.02], [0.42, 1.03], [0.25, 1.015], [0.58, 1.02], [0.09, 1.025], [0.366, 1.01], [0.69, 1.012], [0.2, 1.018],
];

/**
 * A Julia set that never stops changing. The sound is drawn as a ring in its plane, and the fractal carries that
 * ring to every scale. Each cell of the pattern also holds the whole picture, which holds the whole picture.
 * What is sung crosses the ring as a bright thread, further out for high notes, and bends the whole set with it.
 */
export const createJulia: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const tune = new Tune();
  const snares = new Snares();
  const rows = quality === 'high' ? 900 : 480;
  const steps = quality === 'high' ? 72 : 44;
  const canvas = new Feedback();
  const c = uniform(new Vector2(-0.7, 0.27));
  const spin = uniform(0);
  const zoom = uniform(1);
  const fresh = uniform(1);
  /** The note holds a level curve of the Julia set. A kick sends a second curve outward. */
  const note = uniform(new Vector2());
  const kick = uniform(new Vector2());
  let lastKick = 0;
  let kickAge = 1;
  let kickStrength = 0;

  const draw = new NodeMaterial();
  draw.fragmentNode = Fn(() => {
    const p = uv().sub(0.5).mul(vec2(u.aspect, 1)).mul(zoom).toVar();
    const start = vec2(p.x.mul(cos(spin)).sub(p.y.mul(sin(spin))), p.x.mul(sin(spin)).add(p.y.mul(cos(spin))));
    const z = vec2(start).toVar();
    const n = float(0).toVar();
    const gone = float(0).toVar();
    const sound = vec3(0).toVar();
    const thread = float(0).toVar();
    const nearest = float(10).toVar();
    const slope = float(1).toVar();
    const pixel = zoom.div(u.resolution.y);
    const next = (from: Node): Node => vec2(from.x.mul(from.x).sub(from.y.mul(from.y)), from.x.mul(from.y).mul(2)).add(c);
    // What is drawn into the set shows in the first few steps only, and has a loop of its own: in the long one it costs far more.
    const at = vec2(start).toVar();
    Loop(SCALES, ({ i }: { i: Node }) => {
      slope.mulAssign(length(at).mul(2));
      at.assign(next(at));
      const r = length(at).toVar();
      const step = float(i).toVar();
      // The ring of sound, as seen from here.
      const t = atan(at.y, at.x).div(TAU).add(0.5).toVar();
      const away = abs(r.sub(u.waveLoop(t).mul(0.2).mul(u.level.mul(0.6).add(0.5)).add(0.62)));
      const wide = slope.mul(pixel).mul(1.2).add(0.011).toVar();
      const line = exp(away.div(wide).mul(away.div(wide)).negate()).mul(float(0.011).div(wide).clamp(0, 1));
      sound.addAssign(cycle(u, step.mul(0.11).add(t).add(u.flow.turns(0.05))).mul(line).mul(exp(step.mul(-0.29))));
      // The thread is drawn at one place on the ring and carried around it from there.
      const age = fract(t.sub(0.25)).toVar();
      const sung = tune.at(age.mul(ONCE)).toVar();
      const off = abs(r.sub(sung.y.mul(0.34).add(0.62)));
      const core = wide.add(sung.x.mul(0.018).sub(0.007)).add(tune.justNow.mul(exp(age.mul(-9))).mul(0.03)).toVar();
      const bright = exp(square(off.div(core)).negate()).add(exp(off.div(core).mul(-0.9)).mul(0.22)).mul(float(0.026).div(core).clamp(0, 1));
      thread.addAssign(bright.mul(sung.x).mul(sung.z).mul(age.oneMinus()).mul(exp(step.mul(-0.36))).mul(step.lessThan(5).select(1, 0)));
      If(r.greaterThan(ESCAPE), () => { Break(); });
    });
    Loop(steps, () => {
      z.assign(next(z));
      const r = length(z).toVar();
      nearest.assign(min(nearest, r));
      If(r.greaterThan(ESCAPE), () => { gone.assign(1); Break(); });
      n.addAssign(1);
    });
    const r = length(z);
    const smooth = n.sub(log(log(max(r, 1.01)).div(Math.log(ESCAPE))).div(Math.LN2)).toVar();
    // The last step out always lands between ESCAPE and its square: that ring is unrolled to hold the picture.
    const inside = z.div(max(r, 1e-6)).mul(pow(max(log(max(r, 1)).div(Math.log(ESCAPE)).sub(1), 0), 0.75)).mul(0.5);
    const nested = canvas.picture.sample(inside.div(vec2(u.aspect, 1)).add(0.5)).rgb;

    const pitch = smooth.mul(0.05).clamp(0, 1);
    const heard = u.heardSoftly(pitch, smooth.mul(0.03));
    const far = exp(smooth.mul(-0.13));
    const outer = turnHue(cycle(u, smooth.mul(0.045).sub(u.flow.turns(0.06))), sin(smooth.mul(0.21)).mul(0.6))
      .mul(heard.mul(0.95).add(0.1)).mul(far.oneMinus().mul(0.8).add(0.02));
    const core = u.palette(nearest.mul(0.8)).mul(exp(nearest.mul(-3)).mul(0.6).add(0.02));
    // Let the small, nested copies keep their own detail without filling the centre with light.
    const picture = mix(core, outer.mul(0.62).add(nested.mul(far.oneMinus()).mul(0.48)), gone)
      .add(sound.mul(u.level.mul(0.32).add(0.31))).toVar();

    // Equal escape times form paired curls around the lobes. Scale the pen by the local slope so
    // a note stays legible in either lobe, and stop drawing where the folds are smaller than a pixel.
    const slopeHere = length(vec2(dFdx(smooth), dFdy(smooth))).toVar();
    const pen = slopeHere.mul(u.resolution.y).clamp(2, 60).toVar();
    const clear = smoothstep(0.3, 0.055, slopeHere).mul(gone);
    const ribbon = (level: Node, width: Node): Node => {
      const d = abs(smooth.sub(level)).div(pen.mul(width));
      return exp(square(d).negate()).add(exp(d.mul(-0.32)).mul(0.19)).mul(clear);
    };
    const lead = ribbon(note.x, tune.justNow.mul(0.0035).add(0.004));
    const singer = vec3(u.singer);
    picture.addAssign(singer.mul(lead.mul(1.35).add(thread.mul(0.53))).mul(note.y));
    const crest = ribbon(kick.x, float(0.004)).add(ribbon(kick.x.add(0.42), float(0.002)).mul(0.52));
    picture.addAssign(u.palette(0.86).mul(crest).mul(kick.y).mul(1.4));
    // Bright places are held back rather than cut off, or copies of copies would all turn white.
    picture.mulAssign(max(picture.r, max(picture.g, picture.b)).mul(1.1).add(0.55));
    const peak = max(picture.r, max(picture.g, picture.b));
    const held = picture.div(peak.sub(0.5).max(0).mul(0.55).add(1));
    return vec4(mix(canvas.picture.sample(uv()).rgb, tameRed(held), fresh), 1);
  })() as Node;
  const quad = new QuadMesh(draw);
  let place = -1;
  let from = PLACES[0];
  let to = PLACES[0];
  let morph = 1;
  let wander = 0;

  return {
    name: 'julia',
    get output() { return canvas.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      if (m.phrase !== place) {
        const now: [number, number] = [from[0] + (to[0] - from[0]) * morph, from[1] + (to[1] - from[1]) * morph];
        from = place < 0 ? PLACES[((m.phrase % PLACES.length) + PLACES.length) % PLACES.length] : now;
        to = PLACES[((m.phrase % PLACES.length) + PLACES.length) % PLACES.length];
        morph = 0;
        place = m.phrase;
      }
      morph = Math.min(1, morph + m.dt / 6);
      const k = morph * morph * (3 - 2 * morph);
      tune.hear(m);
      const motion = u.motion.value;
      note.value.set(4.5 - tune.height * 1.65 * motion, tune.sure);
      kickAge = Math.min(1, kickAge + m.dt);
      if (m.kick > 0.35 && m.kick > lastKick + 0.25 && kickAge > 0.26) {
        kickStrength = m.kick;
        kickAge = 0;
      }
      lastKick = m.kick;
      const age = Math.min(1, kickAge / 0.46);
      kick.value.set(5.6 - age * 4.3 * motion, (1 - age * age) * kickStrength * motion);
      wander += m.dt * (0.05 + 0.1 * m.intensity + 0.14 * tune.strength) * u.motion.value;
      const turn = (from[0] + (to[0] - from[0]) * k + Math.sin(wander) * 0.018 + tune.height * 0.011 * u.motion.value) * TAU;
      // Bass pushes the point away from the set, and the pattern opens up.
      const out = from[1] + (to[1] - from[1]) * k + (0.02 * m.bass + 0.03 * m.drop + 0.012 * tune.struck + 0.006 * tune.height) * u.motion.value;
      const x = (Math.cos(turn) / 2 - Math.cos(2 * turn) / 4 - 0.25) * out + 0.25;
      const y = (Math.sin(turn) / 2 - Math.sin(2 * turn) / 4) * out;
      const follow = m.dt > 0 ? 1 - Math.exp(-m.dt * 7) : 1;
      c.value.x += (x - c.value.x) * (fresh.value >= 1 ? 1 : follow);
      c.value.y += (y - c.value.y) * (fresh.value >= 1 ? 1 : follow);
      // The snare knocks the ring round which it all turns to one side.
      snares.strikes(m);
      spin.value = Math.sin(wander * 0.6) * 0.9 + (tune.height * 0.15 + snares.jolt * 0.05) * u.motion.value;
      zoom.value = 3.24 - 0.18 * Math.sin(wander * 0.9) - 0.08 * m.intensity - 0.08 * tune.struck * motion;
      fresh.value = Math.max(fresh.value >= 1 ? 1 : 0, afterglow(m.dt, 0.061));
      canvas.advance(renderer, () => quad.render(renderer));
      fresh.value = 0;
    },
    resize(width: number, height: number) {
      canvas.fit(width, height, rows);
    },
    dispose() {
      tune.dispose();
      canvas.dispose();
      draw.dispose();
    },
  };
};
