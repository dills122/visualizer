import { NodeMaterial, QuadMesh, Vector2, Vector3, type WebGPURenderer } from 'three/webgpu';
import { Break, Fn, If, Loop, abs, atan, cos, cross, dot, exp, float, floor, fract, max, min, mix, mod, normalize, pow, reflect, sin, smoothstep, square, step, uniform, uv, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { cycle, turnHue } from '../render/colour';
import { Feedback, afterglow } from '../render/feedback';
import type { Node } from '../render/tsl';
import { Snares } from './drums';
import type { Scene, SceneFactory } from './scene';
import { Tune, singerColour } from './tune';

/** How fast a beat's light runs down the halls, in units a second. */
const PULSE = 2.6;
/** The same for what is sung. */
const SONG = 2.2;
/** The halls repeat every two units and their colours every hundred, so after this far the way can start again unseen. */
const ROUND = 200;
/** Panels in one unit of wall. */
const TILES = 9;

/**
 * Halls cut from halls cut from halls: a sponge with a third taken out of every cube, forever. Each smaller size of
 * cut turns a little against the last, so that the whole building refolds itself as you walk. What is sung is a seam of
 * light that runs down the hall, along the floor for low notes and up the walls to the vault for high ones.
 */
export const createTemple: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const tune = new Tune();
  const snares = new Snares();
  const steps = quality === 'high' ? 84 : 52;
  const sizes = quality === 'high' ? 5 : 4;
  const scale = quality === 'high' ? 0.7 : 0.5;
  const canvas = new Feedback();
  const eye = uniform(new Vector3());
  const facing = uniform(new Vector3(0, 0, 1));
  const lean = uniform(0);
  /** Sine and cosine of how far each size of cut is turned against the one before. */
  const turns = Array.from({ length: sizes }, () => uniform(new Vector2(0, 1)));
  const wide = uniform(1);
  const jitter = uniform(new Vector2());
  const fresh = uniform(1);
  /** Width of a pixel, one unit away. */
  const pixel = uniform(0.002);

  /** Distance to the nearest wall; which size of cut made it, 0..1; and how near an edge of that cut. */
  const map = Fn(([point, distance]: Node[]) => {
    const p = vec3(point);
    // The great halls are always open, so there is always a way through.
    const q = abs(mod(p.add(1), 2).sub(1)).toVar();
    const hall = (a: Node, half: Node): Node => half.sub(min(max(a.x, a.y), min(max(a.y, a.z), max(a.z, a.x))));
    const wall = hall(q, wide.mul(0.34)).toVar();
    const made = float(0).toVar();
    const edge = float(1).toVar();
    const small = float(1).toVar();
    for (let i = 1; i < sizes; i++) {
      const t = turns[i];
      q.assign(vec3(q.x.mul(t.y).sub(q.z.mul(t.x)), q.y, q.x.mul(t.x).add(q.z.mul(t.y))).mul(3));
      small.mulAssign(3);
      q.assign(abs(mod(q.add(1), 2).sub(1)));
      // Cuts too fine to see from here close up, or they would sparkle.
      const lost = smoothstep(0.03, 0.09, float(distance).mul(pixel).mul(small)).mul(0.4);
      const cut = hall(q, float(0.36)).sub(lost).div(small).toVar();
      const deeper = smoothstep(-0.002, 0.002, cut.sub(wall));
      made.assign(mix(made, i / (sizes - 1), deeper));
      edge.assign(min(edge, abs(cut.sub(wall)).mul(small)));
      wall.assign(max(wall, cut));
    }
    return vec3(wall, made, edge);
  });

  const draw = new NodeMaterial();
  draw.fragmentNode = Fn(() => {
    const p = uv().add(jitter).sub(0.5).mul(vec2(u.aspect, -1)).mul(2).toVar();
    p.assign(vec2(p.x.mul(cos(lean)).sub(p.y.mul(sin(lean))), p.x.mul(sin(lean)).add(p.y.mul(cos(lean)))));
    const forward = normalize(facing).toVar();
    const right = normalize(cross(vec3(0, 1, 0), forward)).toVar();
    const up = cross(forward, right);
    const ray = normalize(right.mul(p.x).add(up.mul(p.y)).add(forward.mul(1.15))).toVar();

    const travelled = float(0.01).toVar();
    const effort = float(0).toVar();
    const haze = float(0).toVar();
    const found = vec3(0).toVar();
    Loop(steps, () => {
      found.assign(map(eye.add(ray.mul(travelled)), travelled));
      const beat = u.bassSoftly(travelled.div(PULSE));
      haze.addAssign(square(beat).mul(0.0016).div(abs(found.x).add(0.012)).mul(exp(travelled.mul(-0.3))));
      If(found.x.lessThan(travelled.mul(0.0011).add(0.0003)).or(travelled.greaterThan(11)), () => { Break(); });
      travelled.addAssign(found.x.mul(0.8));
      effort.addAssign(1);
    });
    const at = eye.add(ray.mul(travelled)).toVar();
    const e = travelled.mul(0.0012).add(0.0004).toVar();
    const corner = (x: number, y: number, z: number): Node => vec3(x, y, z).mul(map(at.add(vec3(x, y, z).mul(e)), travelled).x);
    const n = normalize(corner(1, -1, -1).add(corner(-1, -1, 1)).add(corner(-1, 1, -1)).add(corner(1, 1, 1))).toVar();

    const open = effort.div(steps).oneMinus().clamp(0, 1).toVar();
    const mist = exp(travelled.mul(-0.26)).toVar();
    const level = found.y.toVar();
    const age = travelled.div(PULSE).toVar();
    const lamp = max(dot(n, ray.negate()), 0).toVar();
    // Three plain lights, so that floors, walls and ends of halls are told apart.
    const sides = abs(n).mul(vec3(0.5, 0.95, 0.7));
    const stone = turnHue(cycle(u, level.mul(0.4).add(at.z.mul(0.03)).add(0.2)), level.mul(0.8).sub(0.3));
    const c = stone.mul(sides.x.add(sides.y).add(sides.z)).mul(lamp.mul(0.5).add(0.2)).mul(pow(open, 1.8)).mul(0.62).toVar();
    // Every size of cut is lined with light, and hears its own pitch.
    const line = exp(found.z.mul(-30)).mul(smoothstep(4.5, 1, travelled).mul(0.8).add(0.2));
    // Heard over a third of a second more, since whole halls light up with it.
    const heavy = (pitch: Node): Node => [0, 0.12, 0.24, 0.36].map((later) => u.heardSoftly(pitch, age.add(later))).reduce((a, b) => a.add(b)).div(4);
    const voice = heavy(level.mul(0.75).add(0.05)).toVar();
    // Only the nearby seams catch the attack. The haze takes the slower pulse down the hall.
    const strike = u.kick.mul(u.motion).mul(smoothstep(2.5, 0.4, travelled)).mul(0.14);
    c.addAssign(turnHue(u.palette(0.82), level.mul(1.4).sub(0.5)).mul(line).mul(square(voice).mul(1.5).add(0.2).add(strike)));
    // Panels in the great halls light up with the notes that passed them.
    const tile = floor(at.mul(TILES)).toVar();
    tile.z.assign(floor(mod(tile.z.add(0.5), ROUND * TILES))); // from the middle of a tile, so rounding cannot pick its neighbour
    const pick = fract(sin(dot(tile, vec3(12.9, 78.2, 37.7))).mul(4375.5));
    const panel = smoothstep(0.75, 0.8, pick).mul(level.lessThan(0.1).select(1, 0));
    const inTile = abs(fract(at.mul(TILES)).sub(0.5));
    const face = smoothstep(0.44, 0.36, max(inTile.x.mul(float(1).sub(abs(n.x))), max(inTile.y.mul(float(1).sub(abs(n.y))), inTile.z.mul(float(1).sub(abs(n.z))))));
    c.addAssign(cycle(u, pick.mul(5)).mul(panel).mul(face).mul(square(heavy(fract(pick.mul(17)).mul(0.8)))).mul(1.6));
    // Every new note lights a few of them, softly, as many panels at once would flash.
    c.addAssign(singerColour(u).mul(panel).mul(face).mul(step(0.6, fract(pick.mul(41)))).mul(tune.justNow).mul(exp(travelled.mul(-0.6))).mul(0.4));
    c.addAssign(u.palette(0.95).mul(pow(max(dot(reflect(ray, n), forward), 0), 18)).mul(open).mul(0.12));
    c.mulAssign(max(c.r, max(c.g, c.b)).mul(2.6).add(0.12)); // deep shadows, bright edges

    // How far around the hall this is, from the middle of the floor at 0 to that of the vault at 1, on both sides alike.
    const around = atan(abs(at.x.mul(cos(lean)).add(at.y.mul(sin(lean)))), at.x.mul(sin(lean)).sub(at.y.mul(cos(lean)))).div(Math.PI);
    const sung = tune.at(at.z.sub(eye.z).max(0).div(SONG)).toVar();
    const off = abs(around.sub(sung.y.mul(0.38).add(0.5))).toVar();
    const seam = exp(off.mul(-85)).mul(tune.justNow.mul(0.3).add(1)).add(exp(off.mul(-12)).mul(line.mul(1.2).add(lamp.mul(0.05)))).mul(sung.x).mul(open);
    c.addAssign(mix(singerColour(u), u.palette(1), exp(off.mul(-90)).mul(0.6)).mul(seam));
    c.mulAssign(mist);

    // The far end is a glow the music feeds.
    const end = pow(max(dot(ray, vec3(0, 0, 1)), 0), 10);
    const away = u.palette(float(0.06).add(end.mul(0.5))).mul(end.mul(0.8).add(0.25)).mul(u.heardSoftly(0.1, 0.3).mul(0.6).add(0.5));
    c.addAssign(away.mul(mist.oneMinus()));
    c.addAssign(u.palette(0.6).mul(haze.min(1)).mul(0.4));
    return vec4(mix(canvas.picture.sample(uv()).rgb, c.clamp(0, 8), fresh), 1);
  })() as Node;
  const quad = new QuadMesh(draw);
  let z = 0;
  let wander = 0;
  let frame = 0;
  let [columns, rows] = [2, 2];
  let first = true;

  return {
    name: 'temple',
    get output() { return canvas.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      tune.hear(m);
      const calm = u.motion.value;
      z = (z + m.dt * (0.22 + 0.4 * m.intensity + 0.35 * m.drop + 0.2 * tune.strength + 0.6 * tune.struck) * (0.4 + 0.6 * calm)) % ROUND;
      wander += m.dt * (0.14 + 0.2 * m.intensity) * calm;
      const x = Math.sin(wander * 0.9) * 0.13;
      const y = Math.sin(wander * 0.63 + 1) * 0.1;
      eye.value.set(x, y, z);
      facing.value.set(Math.sin(wander * 0.71) * 0.42, Math.sin(wander * 0.47) * 0.26, 1);
      lean.value = Math.sin(wander * 0.4) * 0.8;
      // The snare makes the finer cuts jump, each size against the next.
      snares.strikes(m);
      turns.forEach((t, i) => {
        const a = Math.sin(wander * (0.5 + i * 0.17) + i * 2) * (0.1 + 0.16 * i) + (0.05 * m.bass + tune.height * 0.05 * i + snares.jolt * 0.03 * i * (i % 2 ? -1 : 1)) * calm;
        t.value.set(Math.sin(a), Math.cos(a));
      });
      wide.value += (1 + 0.12 * m.intensity + 0.3 * m.drop - wide.value) * (1 - Math.exp(-m.dt * 2));
      frame = (frame + 1) % 8;
      jitter.value.set((((frame * 5) % 8) / 8 - 0.5) / columns, (((frame * 3) % 8) / 8 - 0.5) / rows);
      fresh.value = first ? 1 : afterglow(m.dt, 0.09);
      first = false;
      canvas.advance(renderer, () => quad.render(renderer));
    },
    resize(w: number, h: number) {
      ({ width: columns, height: rows } = canvas.fit(w, h, Math.round(h * scale)));
      pixel.value = 2 / 1.15 / rows;
    },
    dispose() {
      tune.dispose();
      canvas.dispose();
      draw.dispose();
    },
  };
};
