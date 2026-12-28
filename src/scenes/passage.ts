import { NodeMaterial, QuadMesh, Vector3, type WebGPURenderer } from 'three/webgpu';
import { Break, Fn, If, Loop, abs, cos, cross, dot, exp, float, floor, fract, length, log, max, min, mix, normalize, pow, sin, smoothstep, uniform, uv, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { Feedback, afterglow } from '../render/feedback';
import { Trace } from '../render/trace';
import type { Node } from '../render/tsl';
import { Snares } from './drums';
import type { Scene, SceneFactory } from './scene';
import { Tune, singerColour } from './tune';

const FOLDS = 6;
const PULSE_SPEED = 3.2; // how fast a beat's light runs down the passage, in units a second
/** The walls are the same again after this far. */
const REPEAT = 2;
/** The slow waves are not: how fast the passage winds, across and up, and how fast its colour comes and goes. */
const WINDING = [0.31, 0.23, 0.5];
/** The ribbons of what is sung: how fast they fly, how many seconds of the tune they hold, and how near they begin. */
const RIBBON_SPEED = 1.9;
const RIBBON_SECONDS = 2.6;
const NEAR = 0.17;
/** Threads in each. */
const THREADS = 6;

const pathX = (z: number) => Math.sin(z * WINDING[0]) * 0.55;
const pathY = (z: number) => Math.cos(z * WINDING[1]) * 0.4;

/**
 * A flight through endlessly folded architecture, lit by the beats that have already passed. What is sung flies ahead
 * as a pair of ribbons that rise and fall with the pitch, and lights the walls it passes.
 */
export const createPassage: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const tune = new Tune();
  const snares = new Snares();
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

  const colourOfSong = singerColour(u);
  /** How far a ribbon is above the middle of the passage. */
  const height = (tune: Node): Node => tune.y.mul(clearance).mul(0.62);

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
    // The ribbons light the stone at their own height.
    const down = turned.y.mul(cos(roll)).sub(turned.x.mul(sin(roll)));
    const sung = tune.at(travelled.sub(NEAR).max(0).div(RIBBON_SPEED)).toVar();
    const off = abs(down.mul(travelled).div(1.25).add(height(sung)));
    colour.addAssign(colourOfSong.mul(inlay.mul(1.3).add(line.mul(1.5)).add(pow(lamp, 1.5).mul(0.12))).mul(exp(off.mul(-7))).mul(sung.x).mul(crevice));
    colour.mulAssign(mist);

    const far = u.palette(float(0.03).add(u.level.mul(0.05)).add(pow(max(dot(ray, forward), 0), 24).mul(0.12)));
    colour.addAssign(far.mul(float(1).sub(mist)));
    colour.addAssign(u.palette(0.62).mul(glow.min(1).mul(0.8)).mul(u.intensity.mul(0.7).add(0.3)));
    // Fine folds racing past would flicker, so each frame melts into the last.
    // How far away it is goes along, for the ribbons to be hidden behind corners.
    return vec4(mix(canvas.picture.sample(uv()).rgb, colour.clamp(0, 12), fresh), travelled);
  })();

  const quad = new QuadMesh(material);

  /** Where a thread is on the screen, as `Trace` counts, and how far away. */
  const thread = (t: Node, copy: Node): Node => {
    const away = float(t).mul(RIBBON_SPEED * RIBBON_SECONDS).add(NEAR);
    const forward = normalize(ahead.sub(eye));
    const right = normalize(cross(vec3(0, 1, 0), forward));
    const from = vec3(path(eye.z.add(away)), eye.z.add(away)).sub(eye);
    const depth = max(dot(from, forward), 0.05);
    const at = vec2(dot(from, right), dot(from, cross(forward, right))).toVar();
    const upright = vec2(at.x.mul(cos(roll)).add(at.y.mul(sin(roll))), at.x.mul(sin(roll)).sub(at.y.mul(cos(roll))));
    // Each thread follows the tune a little later than the one above it, so that they part at every leap.
    const late = floor(copy.div(2)).div(THREADS - 1);
    const aside = copy.mod(2).mul(2).sub(1).mul(clearance).mul(late.mul(0.16).add(0.55));
    // They are strings as well, and tremble with the sound itself.
    const tremble = u.wave(float(t).mul(1.7).add(late.mul(0.1)).fract()).mul(sin(float(t).mul(1.7).fract().mul(Math.PI))).mul(clearance).mul(0.16);
    const up = height(tune.at(float(t).mul(RIBBON_SECONDS).add(late.mul(0.13)))).add(tremble).sub(late.mul(clearance).mul(0.2));
    return vec3(upright.add(vec2(aside, up)).mul(1.25 / 2).div(depth), depth);
  };
  const ribbons = new Trace({
    uniforms: u, points: 200, copies: 2 * THREADS,
    place: (t, copy) => thread(t, copy).xy,
    width: (t) => float(0.0011).div(float(t).mul(RIBBON_SPEED * RIBBON_SECONDS).add(NEAR)).add(0.0008),
    light: (t, copy) => {
      const at = thread(t, copy);
      const wall = canvas.picture.sample(at.xy.div(vec2(u.aspect, -1)).add(0.5)).a;
      return mix(colourOfSong, u.palette(1), copy.lessThan(2).select(0.7, 0.1)).mul(u.sung(float(t).mul(RIBBON_SECONDS)).x)
        .mul(smoothstep(-0.25, 0.05, wall.sub(at.z))).mul(smoothstep(1, 0.5, t)).mul(tune.justNow.mul(exp(float(t).mul(-7))).add(1.3)).mul(fresh);
    },
  });
  let z = 0;
  let lastFlow: number | null = null;
  let banking = 0;

  return {
    name: 'passage',
    get output() { return canvas.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      tune.hear(m);
      const calm = u.motion.value;
      z += Math.min(Math.max(0, m.flow - (lastFlow ?? m.flow)) * 0.85, m.dt) * (0.4 + 0.6 * calm) + m.dt * 0.55 * tune.struck * calm;
      lastFlow = m.flow;
      const along = z % REPEAT;
      wound.value.fromArray(WINDING.map((rate) => ((z - along) * rate) % (Math.PI * 2)));
      eye.value.set(pathX(z), pathY(z), along);
      ahead.value.set(pathX(z + 0.9), pathY(z + 0.9), along + 0.9);
      banking += m.dt * (0.05 + 0.1 * m.intensity) * calm;
      // The snare knocks whoever flies here off balance.
      snares.strikes(m);
      roll.value = Math.sin(banking) * 0.9 + (pathX(z + 0.6) - pathX(z)) * 0.8 + 0.06 * snares.jolt * calm;
      const ease = 1 - Math.exp(-m.dt / 1.2);
      tightness.value += (1.27 - 0.1 * m.intensity - tightness.value) * ease;
      clearance.value += (0.2 + 0.12 * m.intensity + 0.22 * m.drop - clearance.value) * ease;

      fresh.value = afterglow(m.dt, 0.05);
      canvas.advance(renderer, () => {
        quad.render(renderer);
        ribbons.draw(renderer);
      });
    },
    resize(width: number, height: number) {
      canvas.fit(width, height, Math.round(height * scale));
    },
    dispose() {
      tune.dispose();
      canvas.dispose();
      material.dispose();
      ribbons.dispose();
    },
  };
};
