import { NodeMaterial, QuadMesh, Vector2, Vector3, type WebGPURenderer } from 'three/webgpu';
import { Break, Fn, If, Loop, abs, acos, atan, cos, cross, dot, exp, float, length, log, max, min, mix, normalize, pow, reflect, sin, smoothstep, sqrt, square, uniform, uv, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { cycle, turnHue } from '../render/colour';
import { Feedback, afterglow } from '../render/feedback';
import type { Node } from '../render/tsl';
import { Snares } from './drums';
import type { Scene, SceneFactory } from './scene';
import { Tune, singerColour } from './tune';

/** Seconds a sung note takes from the middle of the bulb to its edge. */
const ROUND = 0.9;
/** How far above the middle the highest notes are. */
const HIGH = 0.5;
/** Seconds a syllable takes to run over the skin, for each radius or so of the bulb. */
const OVER = 0.95;

/**
 * The Mandelbulb: the Mandelbrot rule in three dimensions. Its power, which decides how many buds grow on every
 * bud, moves with the music, and each depth of budding glows with its own pitch. Whoever sings has hold of the whole
 * body: it swells where the note is, a bell for low notes and a crown for high ones, and changes its colours with the
 * pitch. A belt of light marks the note itself, and every syllable runs over the skin from there.
 */
export const createBulb: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const tune = new Tune();
  const snares = new Snares();
  const steps = quality === 'high' ? 80 : 48;
  const folds = quality === 'high' ? 7 : 5;
  const scale = quality === 'high' ? 0.7 : 0.5;
  const canvas = new Feedback();
  const eye = uniform(new Vector3(0, 0, 3));
  const power = uniform(8);
  /** Turns the angles a little at each step, so that the buds roll over one another. */
  const roll = uniform(new Vector2());
  const jitter = uniform(new Vector2());
  const fresh = uniform(1);
  /** Up in the picture, along which the notes are laid out. */
  const above = uniform(new Vector3(0, 1, 0));
  /** Where the body swells for the note that is sung, how much, and how much slimmer it is everywhere else. */
  const note = uniform(0);
  const swell = uniform(0);
  const slim = uniform(0);
  /** How much larger, squared, that makes the ball in which all of it lies. */
  const room = uniform(1);
  /** How far the tune wrings the buds: one way for low notes, and the other way for high ones. */
  const wring = uniform(0);
  const tint = uniform(0);

  /** Distance to the surface, how near the orbit came to zero, and to the plane of the equator. */
  const map = Fn(([point]: Node[]) => {
    const wide = float(1).sub(slim).add(exp(square(dot(point, above).sub(note)).mul(-9)).mul(swell)).toVar();
    const p = vec3(point).div(wide).toVar();
    const z = vec3(p).toVar();
    const slope = float(1).toVar();
    const r = length(z).toVar();
    const near = float(4).toVar();
    const plane = float(4).toVar();
    for (let i = 0; i < folds; i++) {
      If(r.lessThan(1.6), () => {
        const theta = acos(z.y.div(max(r, 1e-6)).clamp(-1, 1)).mul(power).add(roll.x);
        const phi = atan(z.z, z.x).mul(power).add(roll.y).add(z.y.mul(wring));
        const grown = pow(max(r, 1e-6), power.sub(1)).toVar();
        slope.assign(grown.mul(power).mul(slope).add(1));
        z.assign(vec3(sin(theta).mul(cos(phi)), cos(theta), sin(theta).mul(sin(phi))).mul(grown.mul(r)).add(p));
        r.assign(length(z));
        near.assign(min(near, r));
        plane.assign(min(plane, abs(z.y)));
      });
    }
    return vec3(log(max(r, 1e-6)).mul(r).div(slope).mul(0.5).mul(wide), near, plane);
  });

  const draw = new NodeMaterial();
  draw.fragmentNode = Fn(() => {
    const p = uv().add(jitter).sub(0.5).mul(vec2(u.aspect, -1)).mul(2).toVar();
    const forward = normalize(eye.negate()).toVar();
    const right = normalize(cross(vec3(0, 1, 0), forward)).toVar();
    const up = cross(forward, right);
    const ray = normalize(right.mul(p.x).add(up.mul(p.y)).add(forward.mul(1.9))).toVar();

    // Nothing is further out than this ball, so start at its edge or not at all.
    const toward = dot(eye, ray).negate().toVar();
    const miss = dot(eye, eye).sub(square(toward)).toVar();
    const hit = float(0).toVar();
    const travelled = float(0).toVar();
    const closest = float(1).toVar();
    const effort = float(0).toVar();
    const found = vec3(1, 1, 1).toVar();
    const ball = room.mul(1.5);
    If(miss.lessThan(ball), () => {
      const reach = sqrt(ball.sub(miss));
      travelled.assign(max(toward.sub(reach), 0.01));
      const far = toward.add(reach).toVar();
      Loop(steps, () => {
        found.assign(map(eye.add(ray.mul(travelled))));
        closest.assign(min(closest, found.x.div(travelled)));
        If(found.x.lessThan(travelled.mul(0.0011)), () => { hit.assign(1); Break(); });
        travelled.addAssign(found.x.mul(0.92));
        effort.addAssign(1);
        If(travelled.greaterThan(far), () => { Break(); });
      });
      // Out of steps, but as good as there.
      If(travelled.lessThan(far).and(found.x.lessThan(travelled.mul(0.006))), () => { hit.assign(1); });
    });

    const sky = length(p).toVar();
    const halo = u.palette(exp(sky.mul(-1.1)).mul(0.24).add(0.02)).mul(u.heardSoftly(0.06, sky.mul(0.35)).mul(0.65).add(0.25));
    // Ripples of bass leave the bulb behind it.
    const voice = u.heardSoftly(0.1, sky.mul(0.7));
    const colour = halo.add(cycle(u, sky.mul(0.4).sub(u.flow.turns(0.03))).mul(square(voice)).mul(0.1)).toVar();
    // Off the bulb, the belt runs on through the air.
    const singer = square(singerColour(u)).mul(1.4).toVar();
    const past = abs(p.x).mul(ROUND * 1.1).toVar();
    const sung = tune.at(past).toVar();
    colour.addAssign(singer.mul(exp(abs(p.y.mul(length(eye)).div(1.9).sub(sung.y.mul(HIGH))).mul(-30))).mul(sung.x).mul(sung.z).mul(exp(past.mul(-0.8))));
    colour.addAssign(cycle(u, u.flow.turns(0.03)).mul(exp(closest.mul(-70))).mul(smoothstep(ball, room.mul(1.15), miss)).mul(u.level.mul(0.35).add(0.14)));

    If(hit.greaterThan(0.5), () => {
      const at = eye.add(ray.mul(travelled)).toVar();
      const e = travelled.mul(0.0012).toVar();
      const corner = (x: number, y: number, z: number): Node => vec3(x, y, z).mul(map(at.add(vec3(x, y, z).mul(e))).x);
      const n = normalize(corner(1, -1, -1).add(corner(-1, -1, 1)).add(corner(-1, 1, -1)).add(corner(1, 1, 1))).toVar();
      const open = effort.div(steps).oneMinus().clamp(0, 1).toVar();
      const shade = pow(open, 1.6).mul(smoothstep(0.35, 1, found.y).mul(0.6).add(0.4)).toVar();

      const key = max(dot(n, normalize(vec3(0.6, 0.75, 0.3))), 0);
      const fill = max(dot(n, ray.negate()), 0).toVar();
      const rim = pow(fill.oneMinus().max(0), 3);
      const depth = found.y.toVar();
      const tone = turnHue(cycle(u, depth.mul(0.85).add(length(at).mul(0.35)).add(u.flow.turns(0.025))), found.z.mul(2.2).sub(0.5).add(tint));
      const lit = tone.mul(key.mul(1.05).add(fill.mul(0.5)).add(0.05)).mul(shade).toVar();
      lit.addAssign(u.palette(0.96).mul(pow(max(dot(reflect(ray, n), normalize(vec3(0.6, 0.75, 0.3))), 0), 30)).mul(shade).mul(0.55));
      lit.addAssign(u.palette(0.7).mul(rim).mul(0.3).mul(open));
      // Light from inside, where the budding runs deep. Deep and shallow answer to different pitches.
      const inside = exp(found.z.mul(-13)).mul(u.heardSoftly(depth.mul(0.75), depth.mul(0.3)).mul(1.5).add(0.06));
      lit.addAssign(u.palette(0.85).mul(inside).mul(0.8));
      const crease = smoothstep(0.62, 0.25, depth).mul(u.heardSoftly(0.05, length(at).mul(0.25))).mul(1.1);
      lit.addAssign(u.palette(0.6).mul(crease).mul(0.7));
      past.assign(abs(atan(dot(at, right), dot(at, forward).negate())).mul(ROUND));
      sung.assign(tune.at(past));
      // Every syllable sends a wave over the whole skin, up and down from where the note is. It brings the singer's
      // colour and hardly any light of its own, so that many of them do not flash.
      const wave = smoothstep(0.25, 0.8, tune.at(abs(dot(at, above).sub(note)).mul(OVER)).w).toVar();
      const luminance = (of: Node): Node => dot(of, vec3(0.2126, 0.7152, 0.0722));
      lit.assign(mix(lit, singer.mul(luminance(lit).mul(1.35).add(0.02)).div(luminance(singer).add(0.02)), wave.mul(0.85)));
      const off = abs(dot(at, up).sub(sung.y.mul(HIGH))).toVar();
      // It shines brightest out of the folds between the buds, and dims what it covers so as to keep its own colour.
      const folded = exp(found.z.mul(-11)).add(smoothstep(0.6, 0.2, depth)).mul(exp(off.mul(-4))).min(1);
      const bright = exp(off.mul(-26)).mul(0.6).add(folded.mul(0.9)).mul(sung.x).toVar();
      lit.mulAssign(bright.min(1).mul(-0.75).add(1));
      lit.addAssign(mix(singer, u.palette(1), exp(off.mul(-60)).mul(0.6)).mul(bright).mul(open.mul(0.7).add(0.5)).mul(1.1));
      colour.assign(lit);
    });
    return vec4(mix(canvas.picture.sample(uv()).rgb, colour.clamp(0, 8), fresh), 1);
  })() as Node;
  const quad = new QuadMesh(draw);
  let orbit = 0;
  let grown = 0;
  let budding = 8;
  let leaning = 0;
  let frame = 0;
  let [columns, rows] = [2, 2];
  let first = true;

  return {
    name: 'bulb',
    get output() { return canvas.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      const calm = u.motion.value;
      orbit += m.dt * (0.1 + 0.16 * m.intensity) * calm;
      tune.hear(m);
      // Every new note lets the buds roll on.
      grown += m.dt * (0.05 + 0.09 * m.intensity + 0.1 * tune.strength + 0.35 * tune.struck) * calm;
      const wanted = 6.4 + 2.4 * Math.sin(grown * 1.3) + (0.3 * m.bass + 1.2 * m.drop) * calm;
      budding += (wanted - budding) * (1 - Math.exp(-m.dt * 3));
      // Whoever sings takes hold of the whole body: it swells where the note is, more at each syllable, and slims elsewhere.
      // It is heavier than the belt, and glides from note to note.
      leaning += (tune.height * tune.sure - leaning) * (1 - Math.exp(-m.dt / 0.14));
      note.value = leaning * HIGH;
      swell.value = (0.22 * tune.strength + 0.16 * tune.struck) * tune.sure * calm;
      slim.value = 0.12 * tune.strength * tune.sure * calm;
      room.value = Math.max(1, 1 - slim.value + swell.value) ** 2;
      wring.value = leaning * 1.4 * calm;
      tint.value = leaning * 1.1;
      power.value = budding + leaning * 0.9 * calm;
      // The snare makes the buds twitch sideways.
      snares.strikes(m);
      roll.value.set(Math.sin(grown * 2.1) * 0.7 + 0.12 * snares.jolt * calm, (grown * 1.6) % (Math.PI * 2));
      const distance = 2.4 - 0.5 * Math.sin(orbit * 0.7) - 0.18 * m.intensity;
      const height = Math.sin(orbit * 0.53) * 0.8;
      eye.value.set(Math.sin(orbit) * Math.cos(height), Math.sin(height), Math.cos(orbit) * Math.cos(height)).multiplyScalar(distance);
      above.value.set(-Math.sin(orbit) * Math.sin(height), Math.cos(height), -Math.cos(orbit) * Math.sin(height));
      // A different point in each pixel every frame, which the afterglow averages into smooth edges.
      frame = (frame + 1) % 8;
      jitter.value.set((((frame * 5) % 8) / 8 - 0.5) / columns, (((frame * 3) % 8) / 8 - 0.5) / rows);
      fresh.value = first ? 1 : afterglow(m.dt, 0.06);
      first = false;
      canvas.advance(renderer, () => quad.render(renderer));
    },
    resize(w: number, h: number) {
      ({ width: columns, height: rows } = canvas.fit(w, h, Math.round(h * scale)));
    },
    dispose() {
      tune.dispose();
      canvas.dispose();
      draw.dispose();
    },
  };
};
