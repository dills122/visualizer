import { NodeMaterial, QuadMesh, Vector4, type WebGPURenderer } from 'three/webgpu';
import { Fn, If, abs, atan, cos, dot, exp, float, fract, length, max, mix, pow, sin, smoothstep, square, step, uniform, uv, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { Clock } from '../render/clock';
import { cycle, turnHue } from '../render/colour';
import { Feedback, afterglow } from '../render/feedback';
import { Trace } from '../render/trace';
import { heightAt, held } from '../render/voice';
import type { Node } from '../render/tsl';
import { Snares } from './drums';
import type { Scene, SceneFactory } from './scene';
import { MIDDLE, Notes, SPREAD, heightOf } from './singer';

const TAU = Math.PI * 2;

/** How the last frame is moved before the next is drawn over it, per thirtieth of a second, as MilkDrop's presets put it. */
const STILL = {
  zoom: 1, zoomExp: 1, rot: 0, warp: 0, warpScale: 1, dx: 0, dy: 0, sx: 1, sy: 1, decay: 0.97,
  /** Zoom and turn that change with the distance from the middle, and zoom that changes with the angle. */
  zoomOut: 0, rotOut: 0, rotWave: 0, petals: 0, petalCount: 5,
  /** A second, larger or smaller copy laid over the first. */
  echo: 0, echoZoom: 1, mirrorX: 0, mirrorY: 0,
  /** Turns the colour of what is already there a little each frame. */
  shift: 0,
  /** Relief Mix lights the ridges of the finished picture from one side. */
  relief: 0,
};
type Motion = typeof STILL;
interface Preset extends Partial<Motion> { wave: number }

const RING = 0;
const SCRIBBLE = 1;
const LINE = 2;
const PAIR = 3;
const STAR = 4;
const ORBIT = 5;

/** How far above and below the middle the singer goes. */
const TALL = 0.36;

const PRESETS: Preset[] = [
  { wave: RING, zoom: 1.035, rot: 0.012, warp: 1.1, warpScale: 1.4, decay: 0.975, shift: 0.02, relief: 1 },
  { wave: LINE, zoom: 1.02, zoomOut: 0.05, rot: 0.02, warp: 0.5, echo: 0.5, echoZoom: 1, mirrorX: 1, decay: 0.972 },
  { wave: STAR, zoom: 0.985, rot: -0.03, petals: 0.02, petalCount: 6, decay: 0.965, warp: 0.4, shift: 0.05 },
  { wave: ORBIT, zoom: 1.015, rotWave: 0.05, warp: 2.4, warpScale: 0.8, decay: 0.98, shift: 0.015, relief: 0.95 },
  { wave: PAIR, zoom: 1, dy: 0.006, sy: 1.012, warp: 1.6, warpScale: 2.2, decay: 0.975, echo: 0.5, mirrorY: 1 },
  { wave: SCRIBBLE, zoom: 1.055, zoomOut: -0.03, rotOut: 0.045, decay: 0.965, echo: 0.35, echoZoom: 2, shift: 0.03, relief: 0.85 },
  { wave: RING, zoom: 0.97, rot: 0.045, rotOut: -0.05, decay: 0.972, warp: 0.7, echo: 0.45, echoZoom: 1.6, mirrorX: 1 },
  { wave: STAR, zoom: 1.03, petals: 0.035, petalCount: 5, rot: 0.01, decay: 0.975, shift: 0.04, relief: 1 },
  { wave: LINE, sx: 1.03, sy: 0.985, rot: 0.035, warp: 1.2, decay: 0.972, echo: 0.5, mirrorX: 1, mirrorY: 1 },
  { wave: ORBIT, zoom: 1.05, zoomExp: 2.2, rot: -0.018, warp: 0.6, warpScale: 1.8, decay: 0.97, shift: 0.02 },
];

/**
 * MilkDrop's machine, rebuilt: warp the last frame, dim it, draw the sound over it, and lay a mirrored
 * copy on top. The presets are new; the order of work and the sums for the warp are the original's.
 */
export const createWarp: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const rows = quality === 'high' ? 900 : 480;
  const canvas = new Feedback();
  const lit = new Feedback();
  const fresh = uniform(1);
  const now = Object.fromEntries(Object.entries(STILL).map(([k, v]) => [k, uniform(v)])) as Record<keyof Motion, Node>;
  /** Thirtieths of a second in this frame. */
  const ticks = uniform(0.5);
  const waveFrom = uniform(0);
  const waveTo = uniform(0);
  const morph = uniform(1);
  const time = new Clock();

  /** Where the singer is: x, y with up above zero, and how strongly it sings. */
  const voice = uniform(new Vector4(0, 0, 0, 0));
  /** The snare tears the picture into strips that slide apart, every other one the other way. */
  const torn = uniform(0);
  /** Seconds since its last note. */
  const since = uniform(9);

  const warp = new NodeMaterial();
  warp.fragmentNode = Fn(() => {
    // MilkDrop counts -1..1 both ways from the middle.
    const pos = uv().mul(2).sub(1).toVar();
    const p = pos.mul(vec2(u.aspect, 1)).toVar();
    const rad = length(p).mul(0.6).toVar();
    const ang = atan(p.y, p.x);
    const beat = u.beat.mul(u.motion);

    const petal = cos(ang.mul(now.petalCount).add(time.angle(0.35))).mul(now.petals).mul(rad);
    const zoom = max(now.zoom.add(now.zoomOut.mul(rad)).add(petal).add(beat.mul(0.018).mul(now.zoom.sub(1).sign())), 0.5);
    const zoomed = pow(zoom, pow(max(now.zoomExp, 0.01), rad.mul(2).sub(1)).mul(ticks));
    const at = p.mul(0.5).div(zoomed).toVar();
    at.divAssign(vec2(pow(now.sx, ticks), pow(now.sy, ticks)));

    const [a, b, c, d] = [[11.68, 1.413, 10], [8.77, 1.113, 7], [10.54, 1.233, 3], [11.49, 0.933, 5]]
      .map(([base, speed, phase]) => cos(time.angle(speed).add(phase)).mul(4).add(base));
    const amount = now.warp.mul(0.0035).mul(ticks).mul(u.mid.mul(1.2).add(0.6));
    const scale = float(1).div(now.warpScale);
    at.addAssign(vec2(
      sin(time.angle(0.333).add(scale.mul(p.x.mul(a).sub(p.y.mul(d))))).add(cos(time.angle(0.753).sub(scale.mul(p.x.mul(b).sub(p.y.mul(c)))))),
      cos(time.angle(0.375).sub(scale.mul(p.x.mul(c).add(p.y.mul(b))))).add(sin(time.angle(0.825).add(scale.mul(p.x.mul(a).add(p.y.mul(d)))))),
    ).mul(amount));

    const turn = now.rot.add(now.rotOut.mul(rad)).add(now.rotWave.mul(sin(rad.mul(9).sub(time.angle(0.8))))).mul(ticks);
    // The picture is wound round whoever sings, and every new note sends a swell through it.
    const near = at.sub(vec2(voice.x, voice.y.negate())).toVar();
    const apart = length(near).toVar();
    const wound = voice.z.mul(exp(square(apart.div(0.24)).negate())).mul(0.075).mul(ticks);
    const swell = exp(square(apart.sub(since.mul(1.3)).div(0.09)).negate()).mul(exp(since.mul(-6))).mul(0.045).mul(ticks).mul(u.motion);
    at.addAssign(vec2(near.y.negate(), near.x).mul(wound).sub(near.div(max(apart, 0.02)).mul(swell)));
    const strip = smoothstep(-0.25, 0.25, sin(at.y.mul(38).add(sin(at.x.mul(5)).mul(0.6)))).mul(2).sub(1);
    at.x.addAssign(strip.mul(torn).mul(ticks).mul(0.03));
    const spun = vec2(at.x.mul(cos(turn)).sub(at.y.mul(sin(turn))), at.x.mul(sin(turn)).add(at.y.mul(cos(turn))));
    const from = spun.sub(vec2(now.dx, now.dy).mul(ticks)).div(vec2(u.aspect, 1)).add(0.5);

    const old = canvas.picture.sample(from).rgb.toVar();
    old.assign(turnHue(old, now.shift.mul(ticks)));
    // Dimming by a little as well as by a share keeps grey haze from building up.
    old.assign(old.mul(pow(now.decay, ticks)).sub(ticks.mul(0.0012)).max(0));
    // The original had 8 bits a colour, so nothing could pile up past white. Here the hue is kept as well.
    const peak = max(old.r, max(old.g, old.b));
    return vec4(old.div(peak.sub(0.42).max(0).mul(ticks).mul(0.55).add(1)), 1);
  })() as Node;

  /** The shapes MilkDrop could bend the sound into. */
  const shape = (which: Node, t: Node): Node => {
    const loud = u.level.mul(0.6).add(0.55);
    const w = u.wave(t).mul(loud);
    const other = u.wave(fract(t.add(0.125))).mul(loud);
    const around = t.mul(TAU);

    const round = u.waveLoop(t).mul(loud).mul(0.16).add(0.24);
    const ring = vec2(cos(around.add(time.angle(0.2))), sin(around.add(time.angle(0.2)))).mul(round);
    const scribbleAngle = other.mul(Math.PI / 2).add(time.angle(2.3)).add(around);
    const scribble = vec2(cos(scribbleAngle), sin(scribbleAngle)).mul(w.mul(0.2).add(0.2));
    const across = t.sub(0.5).mul(u.aspect).mul(1.1);
    const line = vec2(across, w.mul(0.2));
    const half = fract(t.mul(2));
    const side = step(0.5, t).mul(2).sub(1);
    const pair = vec2(half.sub(0.5).mul(u.aspect).mul(1.1), side.mul(0.16).add(u.wave(half).mul(loud).mul(0.13)));
    const pitch = abs(fract(t.mul(3)).mul(2).sub(1));
    const spike = u.heard(pitch, 0).mul(0.24).add(0.09);
    const star = vec2(cos(around.sub(time.angle(0.3))), sin(around.sub(time.angle(0.3)))).mul(spike);
    // The sound against itself an eighth of the way on, which draws loops.
    const orbit = vec2(w.mul(other).mul(2), w.mul(w).sub(other.mul(other))).mul(0.34)
      .add(vec2(sin(time.angle(0.7)).mul(0.3).mul(u.aspect), cos(time.angle(0.53)).mul(0.26)));

    const is = (n: number) => step(abs(which.sub(n)), 0.5);
    return ring.mul(is(RING)).add(scribble.mul(is(SCRIBBLE))).add(line.mul(is(LINE)))
      .add(pair.mul(is(PAIR))).add(star.mul(is(STAR))).add(orbit.mul(is(ORBIT)));
  };
  const sound = new Trace({
    uniforms: u, points: 384,
    place: (t) => mix(shape(waveFrom, t), shape(waveTo, t), smoothstep(0, 1, morph)),
    width: () => u.beat.mul(0.0012).add(0.0029),
    light: (t) => {
      // The two halves of the pair must not be joined by a line.
      const joint = smoothstep(0, 0.012, abs(t.sub(0.5))).max(step(0.5, abs(mix(waveFrom, waveTo, step(0.5, morph)).sub(PAIR))));
      return turnHue(cycle(u, abs(t.mul(2).sub(1)).mul(0.5).add(time.turns(0.11))), sin(time.angle(0.23)).mul(0.5))
        .mul(u.level.mul(0.55).add(u.beat.mul(0.14)).add(0.38)).mul(joint).mul(ticks.min(2));
    },
  });
  // The singer: a ribbon that writes the tune across the picture, high notes high. The last frame carries it off like
  // everything else, and each new note bursts from the end of it as a star.
  const height = (pitch: Node): Node => heightAt(pitch).mul(TALL);
  const singer = uniform(0);
  const rings = Array.from({ length: 2 }, () => uniform(new Vector4(0, 0, 0, 0)));
  const voiceColour = (pitch: Node): Node => mix(turnHue(u.palette(0.7), heightAt(pitch).mul(0.7).add(2.6)), u.palette(0.95), 0.08).mul(0.8);
  const ribbon = new Trace({
    uniforms: u, points: 160,
    place: (t) => {
      const sung = u.sung(t.mul(1.5));
      return vec2(singer.sub(t.mul(0.8)), height(sung.y).add(sin(t.mul(16).sub(time.angle(7))).mul(sung.x).mul(0.008)));
    },
    width: (t) => u.sung(t.mul(1.5)).x.mul(t.oneMinus()).mul(held(u, t.mul(1.5))).mul(0.022).add(0.002),
    light: (t) => {
      const sung = u.sung(t.mul(1.5));
      return voiceColour(sung.y).mul(smoothstep(0.08, 0.5, sung.x)).mul(t.oneMinus()).mul(held(u, t.mul(1.5))).mul(ticks.min(2)).mul(0.6);
    },
  });
  const called = new Trace({
    uniforms: u, points: 224, copies: rings.length,
    place: (t, copy) => {
      const at = mix(rings[0], rings[1], copy);
      const a = t.mul(TAU);
      // A star with seven points, that opens at once and then slowly.
      return at.xy.add(vec2(cos(a), sin(a)).mul(cos(a.mul(7)).mul(0.28).add(0.8)).mul(exp(at.z.mul(-9)).oneMinus().mul(0.17).add(at.z.mul(0.1))));
    },
    width: () => float(0.0075),
    light: (_t, copy) => {
      const at = mix(rings[0], rings[1], copy);
      return voiceColour(at.y.div(TALL * SPREAD).add(MIDDLE)).mul(at.w).mul(ticks.min(2)).mul(0.8);
    },
  });
  const warpQuad = new QuadMesh(warp);

  const show = new NodeMaterial();
  show.fragmentNode = Fn(() => {
    const at = uv();
    const c = canvas.picture.sample(at).rgb.toVar();
    If(now.echo.greaterThan(0), () => {
      const flip = mix(at, at.oneMinus(), vec2(now.mirrorX, now.mirrorY));
      const second = canvas.picture.sample(flip.sub(0.5).div(max(now.echoZoom, 0.2)).add(0.5)).rgb;
      c.assign(mix(c, second, now.echo));
    });
    const p = at.sub(0.5).mul(vec2(u.aspect, 1));
    // A dark dot in the middle, as the original had, keeps a zoom from burning a hole there.
    c.mulAssign(exp(square(length(p).div(0.035)).negate()).mul(0.5).oneMinus());
    c.mulAssign(max(c.r, max(c.g, c.b)).mul(1.5).add(0.6)); // deeper darks, brighter lights
    // Only the display is embossed. Two taps along the light direction give a
    // signed slope, so moving highlights never get fed back into the warp.
    If(now.relief.greaterThan(0), () => {
      const side = vec2(float(0.004).div(u.aspect), -0.005);
      const rise = canvas.picture.sample(at.add(side)).rgb.sub(canvas.picture.sample(at.sub(side)).rgb);
      const slope = dot(rise, vec3(0.32, 0.44, 0.24)).mul(17).toVar();
      const light = slope.div(abs(slope).add(1)).mul(now.relief).toVar();
      c.mulAssign(light.mul(0.78).add(1).sub(now.relief.mul(0.21)));
      c.addAssign(vec3(1, 0.54, 0.26).mul(square(light.max(0))).mul(0.7));
    });
    return vec4(mix(lit.picture.sample(uv()).rgb, c.add(u.palette(0.12).mul(0.25)), fresh), 1);
  })() as Node;
  const showQuad = new QuadMesh(show);

  const notes = new Notes();
  const snares = new Snares();
  let calls = 0;
  let preset = -1;
  let from: Motion = STILL;
  let to: Motion = STILL;

  return {
    name: 'warp',
    get output() { return lit.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      const wanted = m.phrase * 2 + Math.floor(m.phraseBeat / 16);
      if (wanted !== preset) {
        const next = PRESETS[((wanted % PRESETS.length) + PRESETS.length) % PRESETS.length];
        from = Object.fromEntries(Object.entries(now).map(([k, v]) => [k, v.value])) as Motion;
        to = { ...STILL, ...next };
        waveFrom.value = waveTo.value;
        waveTo.value = next.wave;
        morph.value = preset < 0 ? 1 : 0;
        preset = wanted;
      }
      morph.value = Math.min(1, morph.value + m.dt / 2.7);
      const k = morph.value ** 2 * (3 - 2 * morph.value);
      for (const key of Object.keys(STILL) as (keyof Motion)[]) now[key].value = from[key] + (to[key] - from[key]) * k;
      ticks.value = m.dt * 30 * (0.55 + 0.45 * m.intensity + 0.6 * m.drop + 0.12 * m.lead) * (0.4 + 0.6 * u.motion.value);
      time.now += m.dt * (0.6 + 0.7 * m.intensity);

      singer.value = 0.3 + 0.12 * Math.sin(time.now * 0.21);
      snares.strikes(m);
      torn.value = snares.jolt * u.motion.value;
      since.value = Math.min(9, since.value + m.dt);
      if (notes.begins(m)) {
        since.value = 0;
        rings[calls++ % rings.length].value.set(singer.value, heightOf(m.pitch) * TALL, 0, 1);
      }
      voice.value.set(singer.value, heightOf(m.pitch) * TALL, Math.min(1, m.lead * 1.6) * (0.4 + 0.6 * u.motion.value), 0);
      for (const ring of rings) {
        ring.value.z += m.dt * (0.4 + 0.6 * u.motion.value);
        ring.value.w *= Math.exp(-m.dt * 6);
      }

      canvas.advance(renderer, () => {
        warpQuad.render(renderer);
        sound.draw(renderer);
        ribbon.draw(renderer);
        called.draw(renderer);
      });
      fresh.value = afterglow(m.dt, 0.15 - 0.05 * Math.exp(-since.value * 8)); // a new note is seen at once
      lit.advance(renderer, () => showQuad.render(renderer));
    },
    resize(width: number, height: number) {
      lit.fit(width, height, height);
      canvas.fit(width, height, rows);
    },
    dispose() {
      canvas.dispose();
      lit.dispose();
      sound.dispose();
      ribbon.dispose();
      called.dispose();
      warp.dispose();
      show.dispose();
    },
  };
};
