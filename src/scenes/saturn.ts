import { NodeMaterial, QuadMesh, Vector2, type WebGPURenderer } from 'three/webgpu';
import { Fn, If, abs, atan, cos, dot, exp, length, max, mix, normalize, pow, reflect, smoothstep, square, uniform, uv, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { cycle, tameRed, turnHue } from '../render/colour';
import { Feedback, afterglow } from '../render/feedback';
import type { Node } from '../render/tsl';
import { mandelbulb } from './mandelbulb';
import { Snares } from './drums';
import type { Scene, SceneFactory } from './scene';
import { Tune } from './tune';

/** Seconds a sung note takes from the middle of the bulb to its edge. */
const ROUND = 0.42;
/** How far above the middle the highest notes are. */
const HIGH = 0.62;
/** Seconds a syllable takes to run over the skin, for each radius or so of the bulb. */
const OVER = 0.95;

/**
 * A ringed Mandelbulb. The camera holds back to show the silhouette in side light.
 * Each note raises a ridge on the surface and each kick casts off a ring.
 */
export const createSaturn: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const tune = new Tune();
  const snares = new Snares();
  const scale = quality === 'high' ? 0.7 : 0.5;
  const canvas = new Feedback();
  const { eye, power, roll, above, note, swell, slim, room, wring, trace } = mandelbulb(quality);
  const jitter = uniform(new Vector2());
  const fresh = uniform(1);
  const tint = uniform(0);
  const singing = uniform(0);
  /** Radius and strength of the ring cast off by each kick. */
  const pulse = uniform(new Vector2());

  const draw = new NodeMaterial();
  draw.fragmentNode = Fn(() => {
    const p = uv().add(jitter).sub(0.5).mul(vec2(u.aspect, -1)).mul(2).toVar();
    const { forward, right, up, ray, miss, hit, travelled, closest, found, ball, surface } = trace(p);

    const sky = length(p).toVar();
    const halo = u.palette(exp(sky.mul(-1.1)).mul(0.24).add(0.02)).mul(u.heardSoftly(0.06, sky.mul(0.35)).mul(0.65).add(0.25));
    // Ripples of bass leave the bulb behind it.
    const voice = u.heardSoftly(0.1, sky.mul(0.7));
    const colour = halo.add(cycle(u, sky.mul(0.4).sub(u.flow.turns(0.03))).mul(square(voice)).mul(0.1)).toVar();
    // Off the bulb, the belt runs on through the air.
    const singer = vec3(u.singer).toVar();
    const past = abs(p.x).mul(ROUND * 1.1).toVar();
    const sung = tune.at(past).toVar();
    colour.addAssign(singer.mul(exp(abs(p.y.mul(length(eye)).div(1.9).sub(sung.y.mul(HIGH))).mul(-30))).mul(sung.x).mul(sung.z).mul(singing).mul(exp(past.mul(-1.6))));
    colour.addAssign(cycle(u, u.flow.turns(0.03)).mul(exp(closest.mul(-70))).mul(smoothstep(ball, room.mul(1.15), miss)).mul(u.level.mul(0.18).add(0.08)));

    If(hit.greaterThan(0.5), () => {
      const { at, n, open, shade } = surface();

      // Keep the light over the left shoulder as the camera orbits. The opposite flank stays in shadow.
      const lamp = normalize(up.mul(0.74).sub(right.mul(0.86)).sub(forward.mul(0.42))).toVar();
      const key = max(dot(n, lamp), 0);
      const flank = smoothstep(-0.65, 0.65, dot(at, lamp)).toVar();
      const fill = max(dot(n, ray.negate()), 0).toVar();
      const rim = pow(fill.oneMinus().max(0), 3);
      const depth = found.y.toVar();
      const tone = turnHue(cycle(u, depth.mul(0.85).add(length(at).mul(0.35)).add(u.flow.turns(0.025))), found.z.mul(2.2).sub(0.5).add(tint));
      const metal = mix(tone, u.palette(0.76), 0.5);
      const lit = metal.mul(key.mul(1.38).add(fill.mul(0.18)).add(0.035)).mul(shade).mul(flank.mul(0.9).add(0.1)).toVar();
      lit.addAssign(u.palette(0.96).mul(pow(max(dot(reflect(ray, n), lamp), 0), 22)).mul(shade).mul(1.65));
      lit.addAssign(mix(singer, u.palette(0.86), flank).mul(rim).mul(0.28).mul(open));
      // Light from inside, where the budding runs deep. Deep and shallow answer to different pitches.
      const inside = exp(found.z.mul(-13)).mul(u.heardSoftly(depth.mul(0.75), depth.mul(0.3)).mul(1.5).add(0.06));
      lit.addAssign(u.palette(0.76).mul(inside).mul(flank.mul(0.24).add(0.05)));
      const crease = smoothstep(0.62, 0.25, depth).mul(u.heardSoftly(0.05, length(at).mul(0.25))).mul(1.1);
      lit.addAssign(u.palette(0.6).mul(crease).mul(0.14));
      past.assign(abs(atan(dot(at, right), dot(at, forward).negate())).mul(ROUND));
      sung.assign(tune.at(past));
      // Each syllable sends a wave up and down the skin. A narrow, brighter ridge follows the pitch.
      const wave = smoothstep(0.2, 0.8, tune.at(abs(dot(at, above).sub(note)).mul(OVER)).w).mul(singing);
      const off = abs(dot(at, up).sub(sung.y.mul(HIGH))).toVar();
      const ridge = exp(off.mul(-24)).add(exp(off.mul(-7)).mul(0.26)).mul(sung.x).mul(singing).toVar();
      lit.assign(mix(lit, singer.mul(open.mul(0.28).add(0.04)), wave.mul(0.72)));
      const edge = mix(singer, u.palette(1), exp(off.mul(-84)).mul(0.58));
      lit.addAssign(edge.mul(ridge).mul(open.mul(0.92).add(0.35)));
      colour.assign(lit);
    });

    // Intersect a tilted plane through the centre. Hide the far arc behind the actual folded surface.
    const axis = forward.mul(0.38).sub(up).add(right.mul(0.24));
    const distance = length(eye).mul(0.38).div(max(dot(ray, axis), 0.01)).toVar();
    const orbitPoint = eye.add(ray.mul(distance)).toVar();
    const gap = length(orbitPoint).sub(pulse.x).toVar();
    const visible = mix(1, smoothstep(-0.05, 0.05, travelled.sub(distance)), hit);
    const main = exp(square(gap.div(0.022)).negate()).add(exp(abs(gap).mul(-18)).mul(0.3));
    const angle = atan(dot(orbitPoint, right), dot(orbitPoint, forward));
    const ticks = smoothstep(-0.5, 0.4, cos(angle.mul(56)));
    const marks = exp(square(gap.add(0.1).div(0.014)).negate()).mul(ticks);
    colour.addAssign(u.palette(0.95).mul(main.add(marks.mul(0.7))).mul(pulse.y).mul(visible).mul(1.6));
    return vec4(mix(canvas.picture.sample(uv()).rgb, tameRed(colour.clamp(0, 8)), fresh), 1);
  })() as Node;
  const quad = new QuadMesh(draw);
  let orbit = 0;
  let grown = 0;
  let budding = 8;
  let leaning = 0;
  let kickAge = 1;
  let lastKick = 0;
  let kickStrength = 0;
  let frame = 0;
  let [columns, rows] = [2, 2];
  let first = true;

  return {
    name: 'saturn',
    get output() { return canvas.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      const calm = u.motion.value;
      orbit += m.dt * (0.08 + 0.12 * m.intensity) * calm;
      tune.hear(m);
      singing.value = tune.sure;
      kickAge = Math.min(1, kickAge + m.dt);
      if (m.kick > lastKick + 0.25 && m.kick > 0.35 && kickAge > 0.26) {
        kickAge = 0;
        kickStrength = m.kick;
      }
      lastKick = m.kick;
      const age = Math.min(1, kickAge / 0.48);
      const force = kickStrength * calm;
      pulse.value.set(0.94 + 0.93 * age * calm, force * (1 - age * age));
      const throb = force * age * 16 * Math.exp(-age * 7);
      // Every new note lets the buds roll on.
      grown += m.dt * (0.04 + 0.07 * m.intensity + 0.05 * tune.strength + 0.24 * tune.struck) * calm;
      const wanted = 6.4 + 2.4 * Math.sin(grown * 1.3) + (0.24 * m.bass + 1.0 * m.drop) * calm;
      budding += (wanted - budding) * (1 - Math.exp(-m.dt * 3));
      // Whoever sings takes hold of the whole body: it swells where the note is, more at each syllable, and slims elsewhere.
      // It is heavier than the belt, and glides from note to note.
      leaning += (tune.height * tune.sure - leaning) * (1 - Math.exp(-m.dt / 0.105));
      note.value = leaning * HIGH;
      swell.value = (0.24 * tune.strength + 0.18 * tune.struck) * tune.sure * calm;
      slim.value = 0.15 * tune.strength * tune.sure * calm - 0.1 * throb;
      room.value = Math.max(1, 1 - slim.value + swell.value) ** 2;
      wring.value = leaning * 1.4 * calm;
      tint.value = leaning * 0.55;
      power.value = budding + leaning * 0.9 * calm;
      // The snare makes the buds twitch sideways.
      snares.strikes(m);
      roll.value.set(Math.sin(grown * 2.1) * 0.7 + 0.12 * snares.jolt * calm, (grown * 1.6) % (Math.PI * 2));
      // Keep the silhouette in frame, even at the peak of a note.
      const distance = 3.26 - 0.17 * Math.sin(orbit * 0.7) - 0.1 * m.intensity;
      const height = Math.sin(orbit * 0.53) * 0.8;
      eye.value.set(Math.sin(orbit) * Math.cos(height), Math.sin(height), Math.cos(orbit) * Math.cos(height)).multiplyScalar(distance);
      above.value.set(-Math.sin(orbit) * Math.sin(height), Math.cos(height), -Math.cos(orbit) * Math.sin(height));
      // A different point in each pixel every frame, which the afterglow averages into smooth edges.
      frame = (frame + 1) % 8;
      jitter.value.set((((frame * 5) % 8) / 8 - 0.5) / columns, (((frame * 3) % 8) / 8 - 0.5) / rows);
      fresh.value = first ? 1 : afterglow(m.dt, 0.052);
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
