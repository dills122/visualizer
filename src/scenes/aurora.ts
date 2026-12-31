import { NodeMaterial, QuadMesh, Vector2, Vector4, type WebGPURenderer } from 'three/webgpu';
import { Fn, Loop, abs, cos, dot, exp, float, floor, fract, hash, length, max, mix, normalize, pow, sin, smoothstep, square, uniform, uv, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { Clock } from '../render/clock';
import { turnHue } from '../render/colour';
import { Feedback, afterglow } from '../render/feedback';
import type { Node } from '../render/tsl';
import type { Scene, SceneFactory } from './scene';

/** Where the line between sky and water is, up the screen. */
const SHORE = 0.3;
/** How far the sky drifts before it is the same again: every wave in it fits into this a whole number of times. */
const DRIFT = (40 * Math.PI) / 1.05;

/**
 * Northern lights over still water, for the quiet parts. Curtains hang where a slow flow folds, each stretch of
 * curtain is one pitch, and what was heard travels up its rays.
 */
export const createAurora: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const layers = quality === 'high' ? 34 : 20;
  const canvas = new Feedback();
  const time = new Clock();
  const jitter = uniform(0);
  const drift = uniform(new Vector2());
  const fresh = uniform(1);
  /** Seconds since the singer's last note, and how much of it is left. */
  const noted = uniform(new Vector2(9, 0));
  /** The last shooting star: where it began, which way it flies, and how long ago that was. */
  const star = uniform(new Vector4(0, 0.5, 1, 9));

  /** The folds: bright along the lines where this is zero. */
  const fold = (p: Node): Node => {
    const q = p.add(vec2(sin(p.y.mul(0.9).add(time.angle(0.31))), sin(p.x.mul(0.7).sub(time.angle(0.23)))).mul(0.75)).toVar();
    q.addAssign(vec2(sin(q.y.mul(2.1).sub(time.angle(0.4))), cos(q.x.mul(1.7).add(time.angle(0.35)))).mul(0.28));
    return sin(q.y.mul(1.15).add(q.x.mul(0.35))).add(sin(q.x.mul(0.6).sub(q.y.mul(0.5)).add(time.angle(0.15))).mul(0.45));
  };

  const sky = Fn(([screen, soft]: Node[]) => {
    const p = vec2(screen);
    const ray = normalize(vec3(p.x, p.y.add(0.04), 1.05)).toVar();
    const sum = vec3(0).toVar();
    const rise = max(ray.y.add(0.05), 0.02);
    Loop(layers, ({ i }: { i: Node }) => {
      // Sheets of sky, one above another. Together they make the curtains stand.
      const h = float(i).add(jitter).div(layers).toVar();
      const at = ray.xz.div(rise).mul(h.mul(0.62).add(0.55)).add(drift).mul(1.05).toVar();
      const f = fold(at).toVar();
      const thin = exp(square(f.mul(2.7)).negate()).toVar();
      // Rays run up the curtain. Neighbouring ones belong to neighbouring pitches.
      const along = at.x.mul(1.3).add(sin(at.y.mul(0.8)).mul(0.6)).toVar();
      const streak = sin(along.mul(31)).mul(sin(along.mul(17.3).add(1))).mul(0.5).add(0.5);
      const pitch = abs(fract(along.mul(0.11)).mul(2).sub(1)).mul(0.8);
      const heard = u.heardSoftly(pitch, h.mul(1.1)).toVar();
      const foot = smoothstep(0, 0.1, h).mul(exp(h.mul(mix(3.4, 1.3, heard)).negate()));
      const tone = u.palette(mix(0.62, 0.3, h).add(heard.mul(0.14)));
      const colour = turnHue(tone, h.mul(1.1).sub(0.3));
      sum.addAssign(colour.mul(thin).mul(foot).mul(mix(1, streak, float(0.55).mul(soft))).mul(heard.mul(1.7).add(0.35)));
    });
    sum.mulAssign(smoothstep(0, 0.16, ray.y).mul(10.5 / layers));
    const night = u.palette(exp(max(p.y, 0).mul(-3.2)).mul(0.15).add(0.02)).mul(0.55);
    return sum.add(night);
  });

  /** Ridge of hills, by how far across: a few waves, each half the size of the last. */
  const hills = (x: Node, seed: number, rough: number): Node => {
    let sum: Node = float(0);
    for (let i = 0; i < 6; i++) sum = sum.add(sin(x.mul(1.3 * 2.07 ** i).add(seed * (i + 1) * 1.7)).mul(rough * 0.52 ** i));
    return sum;
  };

  const draw = new NodeMaterial();
  draw.fragmentNode = Fn(() => {
    const at = vec2(uv().x, uv().y.oneMinus()).toVar();
    const x = at.x.sub(0.5).mul(u.aspect).toVar();
    const y = at.y.sub(SHORE).toVar();
    const water = smoothstep(0.0015, -0.0015, y).toVar();
    // In the water, the same sky upside down, pulled about by ripples that widen toward us.
    const near = max(y.negate(), 0).toVar();
    const wave = sin(near.pow(0.55).mul(95).sub(time.angle(5))).mul(sin(x.mul(7).div(near.add(0.18)).add(time.angle(2.3)))).mul(near.mul(0.05)).toVar();
    const seen = vec2(x.add(wave.mul(0.6).mul(water)), abs(y).mul(mix(1, 1.12, water)).add(wave.mul(water))).toVar();

    const c = sky(vec2(seen.x, seen.y.max(0)), water.oneMinus()).toVar();
    // Stars, which twinkle with the treble.
    const cell = floor(vec2(seen.x, seen.y).mul(150)).toVar();
    const pick = hash(cell.x.add(cell.y.mul(613)).add(40_000)).toVar();
    const point = exp(dot(fract(seen.mul(150)).sub(0.5), fract(seen.mul(150)).sub(0.5)).mul(-22));
    const twinkle = sin(time.angle(6).add(pick.mul(900))).mul(0.3).add(0.7);
    c.addAssign(vec3(0.85, 0.92, 1).mul(smoothstep(0.991, 1, pick)).mul(point).mul(twinkle).mul(water.oneMinus()).mul(u.high.mul(0.6).add(0.5)));

    // The singer is a curtain of its own: the tune starts in the middle, as high as it is sung, and drifts out to
    // both sides. Its foot is sharp and its rays stand on it.
    const past = abs(seen.x).mul(1.9).toVar();
    const tune = u.sung(past).toVar();
    const foot = seen.y.sub(tune.y.mul(0.42).add(0.13)).add(sin(seen.x.mul(9).add(time.angle(1.1))).mul(0.008)).toVar();
    // Each new note runs out along it from the middle, and the rays shoot up as it passes.
    const surge = exp(square(past.sub(noted.x.mul(3.2)).div(0.2)).negate()).mul(noted.y).toVar();
    const rays = sin(seen.x.mul(130)).mul(sin(seen.x.mul(71).add(2))).mul(0.3).add(0.7);
    const hang = exp(foot.max(0).mul(float(-10).add(surge.mul(6)))).mul(rays).mul(0.6).add(exp(foot.max(0).mul(-42)).mul(1.1)).mul(smoothstep(-0.014, 0.004, foot));
    const strong = smoothstep(0.06, 0.5, tune.x).mul(exp(past.mul(-0.7))).toVar();
    strong.mulAssign(surge.mul(0.8).add(1));
    const sung = turnHue(u.palette(float(0.92).sub(foot.max(0).mul(1.6)).max(0.45)), past.mul(0.5).sub(0.2)).mul(hang).mul(strong);
    c.addAssign(sung.mul(mix(1, 0.75, water)).mul(0.95));
    // Each new note lets go of a star, which spreads along the foot as it fades.
    const knot = vec2(past.mul(0.35), seen.y.sub(u.pitch.mul(0.42).add(0.13)));
    c.addAssign(u.palette(0.95).mul(exp(length(knot).mul(-34))).mul(u.note).mul(u.lead.min(1)).mul(1.3));

    // Each snare is a shooting star: over in a third of a second, and nowhere twice.
    const flown = vec2(seen.x, seen.y).sub(star.xy).toVar();
    const heading = vec2(-0.86, -0.51).mul(vec2(star.z, 1));
    const gone = star.w.mul(1.35).toVar();
    const along = dot(flown, heading).toVar();
    const beside = abs(flown.x.mul(heading.y).sub(flown.y.mul(heading.x)));
    const tail = smoothstep(gone.sub(0.24), gone, along).mul(smoothstep(gone.add(0.004), gone, along)).mul(smoothstep(-0.02, 0.03, along));
    c.addAssign(vec3(1, 0.96, 0.88).mul(tail).mul(exp(beside.mul(-420)).mul(1.8).add(exp(beside.mul(-90)).mul(0.25))).mul(smoothstep(0.38, 0.2, star.w)));

    const behind = hills(x.add(3), 1.3, 0.034).add(0.052);
    const front = hills(x, 2.9, 0.026).add(0.018).add(square(x).mul(0.05));
    const glow = u.palette(0.35).mul(u.heardSoftly(0.1, 0.1).mul(0.05).add(0.022));
    c.assign(mix(c, glow.add(u.palette(0.06).mul(0.35)), smoothstep(0.002, -0.002, seen.y.sub(behind))));
    c.assign(mix(c, u.palette(0.03).mul(0.22), smoothstep(0.002, -0.002, seen.y.sub(front))));
    c.assign(mix(c, c.mul(vec3(0.62, 0.7, 0.78)).add(u.palette(0.1).mul(0.05)), water));
    // The sound itself lies on the water as a line of light.
    const line = abs(y.add(0.105).sub(u.wave(at.x).mul(u.level.mul(0.6).add(0.3)).mul(0.045).mul(sin(at.x.mul(Math.PI)))));
    c.addAssign(u.palette(0.66).mul(exp(line.mul(-190)).add(exp(line.mul(-26)).mul(0.14))).mul(u.level.mul(0.35).add(0.1)).mul(pow(sin(at.x.mul(Math.PI)).max(0), 0.7)));
    c.addAssign(u.palette(0.5).mul(exp(abs(y).mul(-60))).mul(0.06));
    return vec4(mix(canvas.picture.sample(uv()).rgb, c.max(0), fresh), 1);
  })() as Node;
  const quad = new QuadMesh(draw);
  let first = true;
  let frame = 0;
  let lastNote = 0;
  let lastSnare = 0;
  let stars = 0;

  return {
    name: 'aurora',
    exit: { kind: 'curtain', shore: 1 - SHORE },
    get output() { return canvas.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      const calm = 0.4 + 0.6 * u.motion.value;
      time.now += m.dt * (0.22 + 0.4 * m.intensity) * calm;
      drift.value.set(Math.sin(time.now * 0.05) * 1.6, (time.now * 0.06) % DRIFT);
      const note = noted.value as Vector2;
      if (m.note > lastNote + 0.2 && note.x > 0.15) note.set(0, Math.min(1, m.lead * 1.4) * calm);
      lastNote = m.note;
      note.x = Math.min(9, note.x + m.dt);
      note.y *= Math.exp(-m.dt / 0.3);
      const s = star.value as Vector4;
      s.w = Math.min(9, s.w + m.dt);
      if (m.snare > lastSnare + 0.25 && s.w > 0.12 && m.snare > 0.3) {
        stars++;
        const way = stars % 2 ? 1 : -1;
        s.set((0.1 + 0.36 * ((stars * 0.618) % 1)) * u.aspect.value * way, 0.4 + 0.24 * ((stars * 0.37) % 1), way, 0);
      }
      lastSnare = m.snare;
      frame = (frame + 1) % 4;
      jitter.value = ((frame * 0.5) % 1) + (frame > 1 ? 0.25 : 0);
      fresh.value = first ? 1 : afterglow(m.dt, 0.12);
      first = false;
      canvas.advance(renderer, () => quad.render(renderer));
    },
    resize(width: number, height: number) {
      canvas.fit(width, height, quality === 'high' ? 900 : 480);
    },
    dispose() {
      canvas.dispose();
      draw.dispose();
    },
  };
};
