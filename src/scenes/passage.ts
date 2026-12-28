import { NodeMaterial, QuadMesh, Vector3, type WebGPURenderer } from 'three/webgpu';
import { Break, Fn, If, Loop, abs, cos, cross, dot, exp, float, floor, fract, length, log, max, min, mix, normalize, pow, sin, smoothstep, uniform, uv, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { Feedback, afterglow } from '../render/feedback';
import type { Node } from '../render/tsl';
import type { Scene, SceneFactory } from './scene';

const FOLDS = 6;
const PULSE_SPEED = 3.2; // how fast a beat's light runs down the passage, in units a second
/** The walls are the same again after this far. */
const REPEAT = 2;
/** The slow waves are not: how fast the passage winds, across and up, and how fast its colour comes and goes. */
const WINDING = [0.31, 0.23, 0.5];

const pathX = (z: number) => Math.sin(z * WINDING[0]) * 0.55;
const pathY = (z: number) => Math.cos(z * WINDING[1]) * 0.4;

/** A flight through endlessly folded architecture, lit by the beats that have already passed. */
export const createPassage: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const steps = quality === 'high' ? 72 : 48;
  const scale = quality === 'high' ? 0.75 : 0.55;
  const canvas = new Feedback();
  const fresh = uniform(1);
  const eye = uniform(new Vector3());
  const ahead = uniform(new Vector3(0, 0, 1));
  /**
   * How far each slow wave has come where the present stretch begins. After an hour of flying, the way so far is too
   * large a number for a graphics card to find a wall by, so the shader works from the start of the stretch.
   */
  const wound = uniform(new Vector3());
  const roll = uniform(0);
  const tightness = uniform(1.18);
  const clearance = uniform(0.3);

  const path = (z: Node): Node => vec2(sin(z.mul(WINDING[0]).add(wound.x)).mul(0.55), cos(z.mul(WINDING[1]).add(wound.y)).mul(0.4));

  /** Distance to the nearest wall, and how close the folding came to its own seams. */
  const map = Fn(([point]: Node[]) => {
    const p = vec3(point);
    const q = vec3(p).toVar();
    const shrink = float(1).toVar();
    const seam = float(10).toVar();
    const layer = float(10).toVar();
    for (let i = 0; i < FOLDS; i++) {
      q.assign(fract(q.mul(0.5).add(0.5)).mul(2).sub(1));
      const r2 = dot(q, q).max(0.0001).toVar();
      seam.assign(min(seam, abs(q.x).add(abs(q.z).mul(0.5))));
      layer.assign(min(layer, r2));
      const k = tightness.div(r2);
      q.mulAssign(k);
      shrink.mulAssign(k);
    }
    const wall = abs(q.y).mul(0.25).div(shrink);
    const open = clearance.sub(length(p.xy.sub(path(p.z))));
    return vec3(max(wall, open), seam, layer);
  });

  const material = new NodeMaterial();
  material.fragmentNode = Fn(() => {
    const p = uv().sub(0.5).mul(vec2(u.aspect, 1)).mul(2).toVar();
    const turned = vec2(p.x.mul(cos(roll)).sub(p.y.mul(sin(roll))), p.x.mul(sin(roll)).add(p.y.mul(cos(roll))));
    const forward = normalize(ahead.sub(eye)).toVar();
    const right = normalize(cross(vec3(0, 1, 0), forward)).toVar();
    const up = cross(forward, right);
    const ray = normalize(right.mul(turned.x).add(up.mul(turned.y)).add(forward.mul(1.25))).toVar();

    const travelled = float(0.02).toVar();
    const glow = float(0).toVar();
    const effort = float(0).toVar();
    const found = vec3(0).toVar();
    Loop(steps, () => {
      found.assign(map(eye.add(ray.mul(travelled))));
      // Light in the air near the walls, brightest where a beat is passing.
      const beat = u.heardSoftly(0.05, travelled.div(PULSE_SPEED));
      glow.addAssign(pow(beat, 3).mul(0.0011).div(found.x.add(0.006)).mul(exp(travelled.mul(-0.28))));
      If(found.x.lessThan(travelled.mul(0.0012).add(0.0004)).or(travelled.greaterThan(14)), () => { Break(); });
      travelled.addAssign(found.x.mul(0.9));
      effort.addAssign(1);
    });

    const at = eye.add(ray.mul(travelled)).toVar();
    const e = travelled.mul(0.0015).add(0.0008).toVar();
    const corner = (x: number, y: number, z: number) => vec3(x, y, z).mul(map(at.add(vec3(x, y, z).mul(e))).x);
    const n = normalize(corner(1, -1, -1).add(corner(-1, -1, 1)).add(corner(-1, 1, -1)).add(corner(1, 1, 1))).toVar();

    const crevice = float(1).sub(effort.div(steps)).clamp(0, 1).toVar();
    const lamp = max(dot(n, ray.negate()), 0);
    const side = max(dot(n, normalize(vec3(0.5, 0.8, -0.35))), 0);
    const mist = exp(travelled.mul(-0.24)).toVar();
    const seam = found.y;
    const tone = smoothstep(0.05, 1.1, found.z).mul(0.5).add(sin(at.z.mul(WINDING[2]).add(wound.z)).mul(0.1)).add(0.17);
    const beatHere = u.heardSoftly(0.05, travelled.div(PULSE_SPEED)).toVar();
    // Lines engraved at even depths of the folding. Each answers to its own pitch.
    const depth = log(found.z.add(0.02)).mul(2.6).toVar();
    const line = smoothstep(0.1, 0.02, abs(fract(depth).sub(0.5))).mul(exp(travelled.mul(-0.75)));
    const voiceHere = u.heardSoftly(fract(floor(depth).mul(0.37)).mul(0.7).add(0.2), travelled.div(PULSE_SPEED)).toVar();

    const colour = u.palette(tone).mul(pow(lamp, 1.5).mul(1.5).add(side.mul(0.75)).add(0.03)).mul(pow(crevice, 2.2)).toVar();
    colour.addAssign(u.palette(0.95).mul(pow(lamp, 24)).mul(0.3).mul(crevice));
    const inlay = exp(seam.mul(-14));
    colour.addAssign(u.palette(0.68).mul(inlay).mul(pow(beatHere, 2).mul(3.2).add(0.1)));
    colour.addAssign(u.palette(0.84).mul(line).mul(pow(voiceHere, 2).mul(2.2).add(0.05)));
    colour.mulAssign(mist);

    const far = u.palette(float(0.03).add(u.level.mul(0.05)).add(pow(max(dot(ray, forward), 0), 24).mul(0.12)));
    colour.addAssign(far.mul(float(1).sub(mist)));
    colour.addAssign(u.palette(0.62).mul(glow.min(1).mul(0.8)).mul(u.intensity.mul(0.7).add(0.3)));
    // Fine folds racing past would flicker, so each frame melts into the last.
    return vec4(mix(canvas.picture.sample(uv()).rgb, colour.clamp(0, 12), fresh), 1);
  })();

  const quad = new QuadMesh(material);
  let z = 0;
  let lastFlow: number | null = null;
  let banking = 0;

  return {
    name: 'passage',
    get output() { return canvas.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      const calm = u.motion.value;
      z += Math.min(Math.max(0, m.flow - (lastFlow ?? m.flow)) * 0.85, m.dt) * (0.4 + 0.6 * calm);
      lastFlow = m.flow;
      const along = z % REPEAT;
      wound.value.fromArray(WINDING.map((rate) => ((z - along) * rate) % (Math.PI * 2)));
      eye.value.set(pathX(z), pathY(z), along);
      ahead.value.set(pathX(z + 0.9), pathY(z + 0.9), along + 0.9);
      banking += m.dt * (0.05 + 0.1 * m.intensity) * calm;
      roll.value = Math.sin(banking) * 0.9 + (pathX(z + 0.6) - pathX(z)) * 0.8;
      const ease = 1 - Math.exp(-m.dt / 1.2);
      tightness.value += (1.27 - 0.1 * m.intensity - tightness.value) * ease;
      clearance.value += (0.2 + 0.12 * m.intensity + 0.22 * m.drop - clearance.value) * ease;

      fresh.value = afterglow(m.dt, 0.05);
      canvas.advance(renderer, () => quad.render(renderer));
    },
    resize(width: number, height: number) {
      canvas.fit(width, height, Math.round(height * scale));
    },
    dispose() {
      canvas.dispose();
      material.dispose();
    },
  };
};
