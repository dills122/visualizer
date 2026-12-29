import { Vector2, Vector3 } from 'three/webgpu';
import { Break, Fn, If, Loop, abs, acos, atan, cos, cross, dot, exp, float, length, log, max, min, normalize, pow, sin, smoothstep, sqrt, square, uniform, vec3 } from '../render/tsl';
import type { Node } from '../render/tsl';
import type { SceneContext } from './scene';

/** Bulb and Saturn share the same folded surface. Each scene owns its own camera and deformation. */
export function mandelbulb(quality: SceneContext['quality']) {
  const steps = quality === 'high' ? 80 : 48;
  const folds = quality === 'high' ? 7 : 5;
  const eye = uniform(new Vector3(0, 0, 3));
  const power = uniform(8);
  /** Turns the angles a little at each step, so that the buds roll over one another. */
  const roll = uniform(new Vector2());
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

  function trace(p: Node) {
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

    // Only pay for the four extra samples where the ray hits the surface.
    function surface() {
      const at = eye.add(ray.mul(travelled)).toVar();
      const e = travelled.mul(0.0012).toVar();
      const corner = (x: number, y: number, z: number): Node => vec3(x, y, z).mul(map(at.add(vec3(x, y, z).mul(e))).x);
      const n = normalize(corner(1, -1, -1).add(corner(-1, -1, 1)).add(corner(-1, 1, -1)).add(corner(1, 1, 1))).toVar();
      const open = effort.div(steps).oneMinus().clamp(0, 1).toVar();
      const shade = pow(open, 1.6).mul(smoothstep(0.35, 1, found.y).mul(0.6).add(0.4)).toVar();
      return { at, n, open, shade };
    }
    return { forward, right, up, ray, miss, hit, travelled, closest, found, ball, surface };
  }

  return { eye, power, roll, above, note, swell, slim, room, wring, trace };
}
