import { AdditiveBlending, Mesh, NodeMaterial, OrthographicCamera, PlaneGeometry, QuadMesh, RepeatWrapping, Scene as Graph, Vector2, Vector3, Vector4, type WebGPURenderer } from 'three/webgpu';
import { Break, Fn, If, Loop, abs, atan, cos, cross, dot, exp, float, hash, instanceIndex, instancedArray, int, length, log, max, mix, mod, normalize, positionGeometry, pow, select, sin, smoothstep, square, uniform, uv, varying, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { turnHue } from '../render/colour';
import { Feedback, afterglow } from '../render/feedback';
import type { Node } from '../render/tsl';
import { Notes } from './notes';
import type { Scene, SceneFactory } from './scene';

const TAU = Math.PI * 2;

/** Ways to crawl: how far ahead they feel, how wide apart, how sharply they turn, and how much they shun the others. */
const HABITS: [far: number, wide: number, turn: number, shun: number][] = [
  [0.018, 0.55, 11, 0.6], // veins
  [0.034, 0.4, 8, 0.9], // long cords
  [0.012, 1.1, 16, 0.4], // a mesh of small cells
  [0.026, 0.9, 13, 1.3], // three countries with borders
  [0.022, 0.32, 7, 0.25], // rivers that braid
];

/**
 * Slime mould, after Jeff Jones: each of a great many cells feels the trail ahead of it at three points, turns toward
 * the strongest, and leaves more trail. Nobody plans the veins that come of it. Three kinds live here; each follows its
 * own and shuns the rest. Kicks drop food, and a drop blows the whole net apart, after which it knits itself again.
 */
export const createSlime: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const high = quality === 'high';
  const count = high ? 130_000 : 60_000;
  const rows = high ? 400 : 340;
  /** Where, which way it faces, and how fast it is being thrown. Its number says which kind it is. */
  const cells = instancedArray(count, 'vec4');
  const trail = new Feedback({ wrapS: RepeatWrapping, wrapT: RepeatWrapping });
  const canvas = new Feedback();
  const fresh = uniform(1);
  const start = uniform(1);
  const seed = uniform(0);
  const habit = uniform(new Vector4(...HABITS[0]));
  const food = uniform(new Vector3(0, 0, 0));
  const blast = uniform(0);
  const front = uniform(9);
  /** The singer: how far to the side, how high the last note was, seconds since it, and how strong it was. */
  const singer = uniform(new Vector4(0, 0.4, 9, 0));
  const share = uniform(1);
  const pixel = uniform(new Vector2(1, 1));
  const flat = (): Node => vec2(u.aspect, 1);

  const kind = mod(float(instanceIndex), 3);
  const crawl = Fn(() => {
    const cell = cells.element(instanceIndex);
    const luck = (salt: number): Node => hash(instanceIndex.add(int(seed).mul(6151)).add(salt * 104_729));
    const own = vec3(kind.lessThan(0.5).toFloat(), abs(kind.sub(1)).lessThan(0.5).toFloat(), kind.greaterThan(1.5).toFloat()).toVar();
    const likes = own.mul(habit.w.add(1)).sub(habit.w).toVar();
    // They begin all over the dish. Now and then one lifts off and lands somewhere else, or in the end every net would
    // shrink to a few rings.
    const a0 = luck(1).mul(TAU).toVar();
    const lands = max(start, luck(9).lessThan(u.dt.mul(u.intensity.mul(0.05).add(0.075))).toFloat()).toVar();
    const spot = vec2(luck(2), luck(8)).mul(flat());
    const p = mix(cell.xy, spot, lands).toVar();
    const facing = mix(cell.z, a0, lands).toVar();
    const thrown = mix(cell.w, 0, lands).toVar();

    const feel = (turn: Node): Node => {
      const at = p.add(vec2(cos(facing.add(turn)), sin(facing.add(turn))).mul(habit.x)).toVar();
      const away = at.sub(food.xy).toVar();
      return dot(trail.picture.peek(at.div(flat())).rgb.min(2.6), likes).add(exp(dot(away, away).mul(-90)).mul(food.z).mul(7));
    };
    const ahead = feel(float(0)).toVar();
    const left = feel(habit.y).toVar();
    const right = feel(habit.y.negate()).toVar();
    const sharp = habit.z.mul(u.dt).mul(luck(3).mul(0.8).add(0.6)).mul(u.mid.mul(0.9).add(0.7));
    const either = select(luck(4).lessThan(0.5), 1, -1);
    // Straight on if that is best; either way if it is worst; else toward the better side.
    const way = select(ahead.greaterThan(left).and(ahead.greaterThan(right)), 0,
      select(ahead.lessThan(left).and(ahead.lessThan(right)), either, select(left.greaterThan(right), 1, -1)));
    facing.addAssign(way.mul(sharp).add(luck(5).sub(0.5).mul(u.high.mul(0.5).add(0.08))));

    // A drop hurls everything out from the middle; it comes to rest, and starts to look for the others.
    const out = p.sub(flat().mul(0.5)).toVar();
    const hurl = blast.mul(luck(6).mul(3.2).add(0.1));
    facing.assign(select(blast.greaterThan(0), atan(out.y, out.x).add(luck(7).sub(0.5).mul(0.9)), facing));
    thrown.assign(max(thrown.mul(exp(u.dt.mul(-2.6))), hurl));
    const pace = u.intensity.mul(0.11).add(u.bass.mul(0.08)).add(0.075).mul(u.motion).add(thrown);
    p.addAssign(vec2(cos(facing), sin(facing)).mul(pace).mul(u.dt));
    cell.assign(vec4(mod(p, flat()), mod(facing, TAU), thrown));
  })().compute(count);

  const dots = new NodeMaterial();
  const now = cells.toAttribute();
  dots.vertexNode = Fn(() => {
    // Up in the texture is down in the picture, as everywhere in these passes.
    const at = now.xy.div(flat()).mul(2).sub(1).mul(vec2(1, -1));
    return vec4(at.add(positionGeometry.xy.mul(1.5).mul(pixel).mul(2)), 0, 1);
  })() as Node;
  const which = varying(mod(float(instanceIndex), 3));
  dots.fragmentNode = Fn(() => {
    const k = which.add(0.5).floor().toVar();
    return vec4(k.lessThan(0.5).toFloat(), abs(k.sub(1)).lessThan(0.5).toFloat(), k.greaterThan(1.5).toFloat(), 1).mul(share);
  })() as Node;
  dots.blending = AdditiveBlending;
  dots.transparent = true;
  dots.depthTest = dots.depthWrite = false;
  const mesh = new Mesh(new PlaneGeometry(1, 1), dots);
  (mesh as unknown as { count: number }).count = count;
  mesh.frustumCulled = false;
  const graph = new Graph();
  graph.add(mesh);
  const camera = new OrthographicCamera();

  // The trail soaks outward and dries.
  const dry = new NodeMaterial();
  dry.fragmentNode = Fn(() => {
    const read = (x: number, y: number): Node => trail.picture.sample(uv().add(vec2(x, y).mul(pixel))).rgb;
    const soaked = read(0, 0).mul(0.36).add(read(1, 0).add(read(-1, 0)).add(read(0, 1)).add(read(0, -1)).mul(0.11)).add(read(1, 1).add(read(-1, 1)).add(read(1, -1)).add(read(-1, -1)).mul(0.05));
    return vec4(soaked.mul(exp(u.dt.mul(-2.4))).min(30).mul(start.oneMinus()), 1);
  })() as Node;
  const dryQuad = new QuadMesh(dry);

  const eye = uniform(new Vector3(0, 0.6, 0.6));
  const steps = high ? 18 : 11;
  /** How far the thickest veins stand up. */
  const TALL = 0.075;
  const thick = (c: Node): Node => log(dot(c, vec3(1)).mul(1.4).add(1));
  /** The dish seen from close above and to one side. Places on it are counted from its middle, in heights of the grid. */
  const show = new NodeMaterial();
  show.fragmentNode = Fn(() => {
    const s = uv().sub(0.5).mul(vec2(u.aspect, -1)).mul(2).toVar();
    const forward = normalize(vec3(0, 0, -0.06).sub(eye)).toVar();
    const right = normalize(cross(forward, vec3(0, 1, 0))).toVar();
    const ray = normalize(right.mul(s.x).add(cross(right, forward).mul(s.y)).add(forward.mul(2.1))).toVar();
    const down = max(ray.y.negate(), 0.05).toVar();
    // Out of focus, the trail is read more widely; the plane of focus lies through the middle of the view.
    const far = eye.y.div(down).toVar();
    const soft = far.div(length(eye)).sub(1).abs().mul(5).add(0.9).min(7).toVar();
    // A snare plucks the veins, which swing sideways in short waves.
    const spot = (q: Node): Node => q.add(vec2(sin(q.y.mul(46)), sin(q.x.mul(46))).mul(u.snare).mul(u.motion).mul(0.024)).div(flat()).add(0.5);
    const read = (q: Node, x: number, y: number): Node => trail.picture.sample(spot(q).add(vec2(x, y).mul(soft).mul(pixel))).rgb;
    const height = (q: Node): Node => smoothstep(0.1, 3, thick(trail.picture.sample(spot(q)).rgb)).mul(TALL);

    // Only the last stretch, where the veins are, needs to be walked.
    const stride = float(TALL).div(down).div(steps).toVar();
    const t = eye.y.sub(TALL).div(down).toVar();
    const over = float(TALL).toVar();
    Loop(steps, () => {
      const ahead = eye.add(ray.mul(t.add(stride)));
      const next = ahead.y.sub(height(ahead.xz)).toVar();
      // The surface lies between here and there, about where a straight line between the two would cross it.
      If(next.lessThan(0), () => { t.addAssign(stride.mul(over.div(max(over.sub(next), 1e-5)))); Break(); });
      over.assign(next);
      t.addAssign(stride);
    });
    const q = eye.xz.add(ray.xz.mul(t)).toVar();
    const r = length(q).toVar();
    const wet = read(q, 0, 0).mul(0.4).add(read(q, 1.2, 0).add(read(q, -1.2, 0)).add(read(q, 0, 1.2)).add(read(q, 0, -1.2)).mul(0.15)).toVar();
    const h = thick(wet).toVar();
    const slope = vec2(thick(read(q, 1.6, 0)).sub(thick(read(q, -1.6, 0))), thick(read(q, 0, 1.6)).sub(thick(read(q, 0, -1.6)))).toVar();
    const n = normalize(vec3(slope.x.mul(-1), 1, slope.y.mul(-1))).toVar();
    const lampAt = normalize(vec3(cos(u.clock.angle(0.17)).mul(0.7), 0.6, -0.75)).toVar();
    const lit = max(dot(n, lampAt), 0).toVar();
    const parts = wet.div(max(dot(wet, vec3(1)), 1e-3)).toVar();
    const flesh = smoothstep(0.35, 1.1, h).toVar();

    // Each kind has its own colour, and each listens to its own part of the sound, which pulses outward through it.
    // A drop sends one bright ring out over the whole dish.
    const ring = exp(square(r.sub(front).div(0.13)).negate()).mul(exp(front.mul(-1.3))).mul(3).toVar();
    const beatAt = (pitch: number): Node => square(u.heardSoftly(pitch, r.mul(0.95))).mul(2.8).add(ring).add(0.32);
    const pulse = vec3(beatAt(0.05), beatAt(0.3), beatAt(0.62)).toVar();
    const tints = [u.palette(0.5), u.palette(0.77), turnHue(u.palette(0.52), 1.1)];
    const skin = tints[0].mul(parts.x).mul(pulse.x).add(tints[1].mul(parts.y).mul(pulse.y)).add(tints[2].mul(parts.z).mul(pulse.z)).toVar();
    // The singer lights the veins themselves: a band of them, near for a low tune and far for a high one, starts to
    // shine in a colour no colony has, and the tune spreads through it to both sides. A note runs out as a ring.
    const past = abs(q.x.sub(singer.x)).mul(1.7).toVar();
    const tune = u.sung(past).toVar();
    const lane = q.y.sub(tune.y.mul(-0.8).add(0.34)).div(tune.x.mul(0.05).add(0.045)).toVar();
    const sung = exp(square(lane).negate()).mul(smoothstep(0.06, 0.45, tune.x)).mul(exp(past.mul(-0.7))).toVar();
    const from = length(q.sub(vec2(singer.x, singer.y.mul(-0.8).add(0.34)))).sub(singer.z.mul(1.25)).toVar();
    sung.addAssign(exp(square(from.div(0.035)).negate()).mul(exp(singer.z.mul(-3))).mul(singer.w));
    sung.assign(sung.min(1.3));
    const song = mix(vec3(0.75), turnHue(u.palette(0.9), 2.4), 0.9).toVar();
    // Brighter than what it lies over by a fixed share. One brightness for all of it would flash with quick singing.
    const light = vec3(0.2126, 0.7152, 0.0722);
    const near = song.mul(dot(skin, light).mul(2).add(0.35).div(dot(song, light))).min(2.4);
    skin.assign(mix(skin, near, sung.mul(0.95).min(1)));
    const c = skin.mul(lit.mul(1.45).add(0.22)).mul(flesh).mul(h.mul(0.3).add(0.55)).toVar();
    // Wherever it is thickest it glows from inside, and it is wet.
    c.addAssign(skin.mul(square(smoothstep(0.9, 2.6, h))).mul(1.8));
    const half = normalize(lampAt.sub(ray));
    c.addAssign(mix(vec3(0.8), u.palette(0.97), 0.6).mul(pow(max(dot(n, half), 0), 60)).mul(square(flesh)).mul(0.32));
    // The dish: dark, stained by the light of the veins that stand around.
    const halo = read(q, 7, 0).add(read(q, -7, 0)).add(read(q, 0, 7)).add(read(q, 0, -7)).add(read(q, 5, 5)).add(read(q, -5, -5)).div(6).min(3).toVar();
    const stain = tints[0].mul(halo.x).mul(pulse.x).add(tints[1].mul(halo.y).mul(pulse.y)).add(tints[2].mul(halo.z).mul(pulse.z)).mul(0.13);
    const dish = u.palette(0.1).mul(0.35).add(stain).toVar();
    dish.addAssign(song.mul(sung).mul(0.13));
    const all = mix(dish, c, flesh).mul(smoothstep(2.6, 0.9, far).mul(0.85).add(0.15));
    return vec4(mix(canvas.picture.sample(uv()).rgb, all.clamp(0, 8), fresh), 1);
  })() as Node;
  const showQuad = new QuadMesh(show);

  const notes = new Notes();
  let first = true;
  let lastDrop = 0;
  let lastKick = 0;
  let meals = 0;
  let size = 1;
  let sway = 0;

  return {
    name: 'slime',
    get output() { return canvas.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      const calm = u.motion.value;
      const now = m.phrase * 2 + Math.floor(m.phraseBeat / 16);
      const wanted = HABITS[((now % HABITS.length) + HABITS.length) % HABITS.length];
      const ease = 1 - Math.exp(-m.dt / 1.2);
      habit.value.fromArray(habit.value.toArray().map((v: number, i: number) => v + (wanted[i] - v) * ease));
      // Stop throwing cells immediately. On the way back, ease the force in with the rest of the motion.
      const dropped = m.drop > lastDrop + 0.3;
      blast.value = dropped && !u.reducedMotion ? calm : 0;
      front.value = dropped ? 0 : Math.min(9, front.value + m.dt * 1.1);
      lastDrop = m.drop;
      food.value.z *= Math.exp(-m.dt / 0.5);
      if (m.kick > lastKick + 0.25 && food.value.z < 0.35) {
        meals++;
        const a = meals * 2.39996;
        const r = 0.12 + 0.3 * ((meals * 0.618) % 1);
        food.value.set((0.5 + Math.cos(a) * r) * u.aspect.value, 0.5 + Math.sin(a) * r, m.kick * calm);
      }
      lastKick = m.kick;
      seed.value = (seed.value + 1) % 997;
      // So that the trail comes to about one on average, whatever the size, the number of cells and the frame rate.
      share.value = (m.dt * 2.4 * size) / count;

      // Sometimes from above, sometimes from low down among the veins.
      sway = (sway + m.dt * 0.09 * calm) % (Math.PI * 200);
      const lift = 0.78 + 0.34 * Math.sin(sway * 1.1);
      const away = 0.98 - 0.12 * m.intensity;
      eye.value.set(Math.sin(sway * 0.8) * 0.3, Math.sin(lift) * away, Math.cos(lift) * away);

      notes.hear(m);
      singer.value.set(0.35 * Math.sin(sway * 2.3), notes.pitch, notes.ago, notes.strength * calm);

      renderer.compute(crawl);
      trail.advance(renderer, () => {
        dryQuad.render(renderer);
        const clear = renderer.autoClear;
        renderer.autoClear = false;
        renderer.render(graph, camera);
        renderer.autoClear = clear;
      });
      start.value = 0;
      fresh.value = first ? 1 : afterglow(m.dt, 0.05);
      first = false;
      canvas.advance(renderer, () => showQuad.render(renderer));
    },
    restart() {
      first = true;
      start.value = 1;
    },
    resize(w: number, h: number) {
      canvas.fit(w, h, h);
      // The same grid for any view: what grows depends on it.
      const fitted = trail.fit(Math.round((rows * w) / h), rows, rows);
      pixel.value.set(1 / fitted.width, 1 / fitted.height);
      size = fitted.width * fitted.height;
    },
    dispose() {
      for (const t of [trail, canvas, mesh.geometry, dots, dry, show]) t.dispose();
      crawl.dispose();
      cells.value.dispose();
    },
  };
};
