import { NodeMaterial, QuadMesh, Vector2, Vector3, type WebGPURenderer } from 'three/webgpu';
import { Break, Fn, If, Loop, abs, acos, atan, cos, cross, dot, exp, float, length, log, max, min, mix, normalize, pow, reflect, sin, smoothstep, sqrt, square, uniform, uv, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { cycle, turnHue } from '../render/colour';
import { Feedback, afterglow } from '../render/feedback';
import type { Node } from '../render/tsl';
import type { Scene, SceneFactory } from './scene';

/** Seconds a sung note takes from the middle of the bulb to its edge. */
const ROUND = 0.9;

/**
 * The Mandelbulb: the Mandelbrot rule in three dimensions. Its power, which decides how many buds grow on every
 * bud, moves with the music, and each depth of budding glows with its own pitch. What is sung is a belt of light around
 * it, which climbs with the pitch and runs off to both sides; and high notes make it bud more finely.
 */
export const createBulb: SceneFactory = ({ uniforms: u, quality }): Scene => {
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

  /** Distance to the surface, how near the orbit came to zero, and to the plane of the equator. */
  const map = Fn(([point]: Node[]) => {
    const p = vec3(point);
    const z = vec3(p).toVar();
    const slope = float(1).toVar();
    const r = length(z).toVar();
    const near = float(4).toVar();
    const plane = float(4).toVar();
    for (let i = 0; i < folds; i++) {
      If(r.lessThan(1.6), () => {
        const theta = acos(z.y.div(max(r, 1e-6)).clamp(-1, 1)).mul(power).add(roll.x);
        const phi = atan(z.z, z.x).mul(power).add(roll.y);
        const grown = pow(max(r, 1e-6), power.sub(1)).toVar();
        slope.assign(grown.mul(power).mul(slope).add(1));
        z.assign(vec3(sin(theta).mul(cos(phi)), cos(theta), sin(theta).mul(sin(phi))).mul(grown.mul(r)).add(p));
        r.assign(length(z));
        near.assign(min(near, r));
        plane.assign(min(plane, abs(z.y)));
      });
    }
    return vec3(log(max(r, 1e-6)).mul(r).div(slope).mul(0.5), near, plane);
  });

  /** How far a point at this height is from the belt, where it holds the tune of `past` seconds ago. */
  const belt = (height: Node, sung: Node, past: Node): Node => {
    const slope = u.sung(past.add(0.04)).y.sub(sung.y).mul(1.7 * ROUND / 0.04); // or it would break where the tune leaps
    return abs(height.sub(sung.y.sub(0.45).mul(1.7))).div(sqrt(square(slope).add(1)));
  };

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
    If(miss.lessThan(1.5), () => {
      const reach = sqrt(float(1.5).sub(miss));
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
    const singer = turnHue(u.palette(0.72), 2.6).toVar();
    const past = abs(p.x).mul(ROUND * 1.1).toVar();
    const sung = u.sung(past).toVar();
    colour.addAssign(singer.mul(exp(belt(p.y.mul(length(eye)).div(1.9), sung, past).mul(-26))).mul(0.8).mul(sung.x).mul(exp(past.mul(-0.7))));
    colour.addAssign(cycle(u, u.flow.turns(0.03)).mul(exp(closest.mul(-70))).mul(smoothstep(1.5, 1.15, miss)).mul(u.level.mul(0.35).add(0.14)));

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
      const tone = turnHue(cycle(u, depth.mul(0.85).add(length(at).mul(0.35)).add(u.flow.turns(0.025))), found.z.mul(2.2).sub(0.5));
      const lit = tone.mul(key.mul(1.05).add(fill.mul(0.5)).add(0.05)).mul(shade).toVar();
      lit.addAssign(u.palette(0.96).mul(pow(max(dot(reflect(ray, n), normalize(vec3(0.6, 0.75, 0.3))), 0), 30)).mul(shade).mul(0.55));
      lit.addAssign(u.palette(0.7).mul(rim).mul(0.3).mul(open));
      // Light from inside, where the budding runs deep. Deep and shallow answer to different pitches.
      const inside = exp(found.z.mul(-13)).mul(u.heardSoftly(depth.mul(0.75), depth.mul(0.3)).mul(1.5).add(0.06));
      lit.addAssign(u.palette(0.85).mul(inside).mul(0.8));
      const crease = smoothstep(0.62, 0.25, depth).mul(u.heardSoftly(0.05, length(at).mul(0.25))).mul(1.1);
      lit.addAssign(u.palette(0.6).mul(crease).mul(0.7));
      past.assign(abs(atan(dot(at, right), dot(at, forward).negate())).mul(ROUND));
      sung.assign(u.sung(past));
      const off = belt(dot(at, up), sung, past).toVar();
      // It shines brightest out of the folds between the buds.
      const folded = exp(found.z.mul(-7)).add(smoothstep(0.7, 0.25, depth)).mul(exp(off.mul(-5)));
      lit.addAssign(mix(singer, u.palette(1), exp(off.mul(-45)).mul(0.6)).mul(sung.x).mul(exp(off.mul(-32)).mul(1.3).add(folded.mul(0.9))).mul(open.mul(0.75).add(0.25)));
      colour.assign(lit);
    });
    return vec4(mix(canvas.picture.sample(uv()).rgb, colour.clamp(0, 8), fresh), 1);
  })() as Node;
  const quad = new QuadMesh(draw);
  let orbit = 0;
  let grown = 0;
  let budding = 8;
  /** How far the tune is above or below the middle; 0 when nobody sings. */
  let tune = 0;
  let frame = 0;
  let [columns, rows] = [2, 2];
  let first = true;

  return {
    name: 'bulb',
    get output() { return canvas.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      const calm = u.motion.value;
      orbit += m.dt * (0.1 + 0.16 * m.intensity) * calm;
      grown += m.dt * (0.05 + 0.09 * m.intensity) * calm;
      const wanted = 6.4 + 2.4 * Math.sin(grown * 1.3) + (0.3 * m.bass + 1.2 * m.drop) * calm;
      budding += (wanted - budding) * (1 - Math.exp(-m.dt * 3));
      tune += ((m.pitch - 0.45) * Math.min(1, m.lead * 1.6) - tune) * (1 - Math.exp(-m.dt * 8));
      power.value = budding + tune * 2.6 * calm;
      roll.value.set(Math.sin(grown * 2.1) * 0.7, (grown * 1.6) % (Math.PI * 2));
      const distance = 2.4 - 0.5 * Math.sin(orbit * 0.7) - 0.18 * m.intensity;
      const height = Math.sin(orbit * 0.53) * 0.8;
      eye.value.set(Math.sin(orbit) * Math.cos(height), Math.sin(height), Math.cos(orbit) * Math.cos(height)).multiplyScalar(distance);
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
      canvas.dispose();
      draw.dispose();
    },
  };
};
