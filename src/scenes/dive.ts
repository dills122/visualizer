import { dFdx as acrossScreen, dFdy as downScreen } from 'three/tsl';
import { DataTexture, FloatType, Matrix3, Mesh, NearestFilter, NodeMaterial, OrthographicCamera, PlaneGeometry, QuadMesh, RGFormat, Scene as Graph, Vector2, type WebGPURenderer } from 'three/webgpu';
import { Break, Fn, If, Loop, abs, atan, cos, dot, exp, float, floor, fract, int, ivec2, length, log, max, min, mix, mod, positionGeometry, pow, sin, smoothstep, sqrt, square, texture, textureLoad, uniform, uv, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { cycle, tameRed } from '../render/colour';
import { pictureTarget } from '../render/feedback';
import type { Node } from '../render/tsl';
import { PLACES, diveTo, orbit, type Dive } from './mandelbrot';
import { Snares } from './drums';
import type { Scene, SceneFactory } from './scene';
import { Tune } from './tune';

// Built rather than typed, like the rest of the shader.
const [dFdx, dFdy] = [acrossScreen, downScreen] as unknown as ((of: Node) => Node)[];
const TAU = Math.PI * 2;
const ORBIT_WIDTH = 512;
const ORBIT_ROWS = 8;
/** Half the width of the first still of a dive. The whole set is about 1.2 across, measured the same way. */
const WIDEST = 8;
/** One dive fades into the next while the view shrinks from the first of these to the second, in halvings since WIDEST. */
const HANDOVER = [1, 1.8];
/** After that the view slides over to the next place, until here. */
const SETTLED = 3.6;
const STILLS = 6;
/** Seconds a sung note takes from the middle of the view to its upper edge. */
const RISE = 0.65;
/** Start on the first open branch of each path, beyond the narrow gaps between the large bulbs. */
const ENTRANCE = [9.6, 10.4, 5.7, 9.3, 6, 8.6, 10.5, 10.6];

/** A square picture of the set, each half as wide as the one before. */
interface Still { dive: number; halvings: number }

/**
 * A fall into the Mandelbrot set. Every dive ends at a tiny copy of the whole set, where the next begins.
 * Drawing it takes too long for one frame, so stills are drawn ahead, a strip at a time, each at twice the
 * size of the last. What is shown is a blend of the nearest three, coloured afresh for every frame.
 * The melody follows the coastline. A high note reaches further out to sea.
 */
export const createDive: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const tune = new Tune();
  const snares = new Snares();
  const size = quality === 'high' ? 1152 : 640;
  const output = pictureTarget();
  const stills = Array.from({ length: STILLS }, () => {
    const target = pictureTarget();
    target.setSize(size, size);
    return target;
  });

  // ---- drawing a still ----
  const path = new Float32Array(ORBIT_WIDTH * ORBIT_ROWS * 2);
  const pathTexture = new DataTexture(path, ORBIT_WIDTH, ORBIT_ROWS, RGFormat, FloatType);
  pathTexture.magFilter = pathTexture.minFilter = NearestFilter;
  const pathEnd = uniform(1);
  const half = uniform(WIDEST);
  const steps = uniform(300);
  const closer = uniform(1);
  const strip = uniform(new Vector2(0, 1));
  const pathAt = (n: Node): Node => textureLoad(pathTexture, ivec2(int(mod(n, ORBIT_WIDTH)), int(floor(n.div(ORBIT_WIDTH))))).xy;

  const plot = new NodeMaterial();
  plot.depthTest = plot.depthWrite = false;
  plot.vertexNode = vec4(positionGeometry.x.mul(2), mix(strip.x, strip.y, positionGeometry.y.add(0.5)).mul(2).sub(1), 0, 1) as Node;
  plot.fragmentNode = Fn(() => {
    // Across the still, -1..1. A QuadMesh counts from the top down, on both backends, and this from the bottom up.
    const at = vec2(uv().x, mix(strip.x, strip.y, uv().y)).mul(2).sub(1).mul(vec2(1, -1)).toVar();
    const apart = at.mul(half).toVar();
    const e = vec2(0).toVar();
    const slope = vec2(0).toVar();
    const z = vec2(0).toVar();
    const near = vec2(0).toVar();
    const m = float(0).toVar();
    const n = float(0).toVar();
    const gone = float(0).toVar();
    const nearest = float(4).toVar();
    Loop({ start: int(0), end: int(steps), type: 'int', condition: '<' }, () => {
      slope.assign(vec2(z.x.mul(slope.x).sub(z.y.mul(slope.y)), z.x.mul(slope.y).add(z.y.mul(slope.x))).mul(2).add(vec2(1, 0)));
      const twice = near.mul(2).add(e).toVar();
      e.assign(vec2(twice.x.mul(e.x).sub(twice.y.mul(e.y)), twice.x.mul(e.y).add(twice.y.mul(e.x))).add(apart));
      m.addAssign(1);
      n.addAssign(1);
      near.assign(pathAt(m));
      z.assign(near.add(e));
      const r2 = dot(z, z).toVar();
      nearest.assign(min(nearest, r2));
      If(r2.greaterThan(1600), () => { gone.assign(1); Break(); });
      // Once the orbit passes closer to zero than to the one it is measured against, measure from the start again.
      If(r2.lessThan(dot(e, e)).or(m.greaterThanEqual(pathEnd.sub(1))), () => {
        e.assign(z);
        m.assign(0);
        near.assign(vec2(0));
      });
    });
    const r = length(z).toVar();
    const smooth = n.sub(log(log(max(r, 1.01)).div(Math.log(40))).div(Math.LN2)).toVar();
    // Distance to the set, in pixels of this still.
    const away = r.mul(log(max(r, 1.01))).div(max(length(slope), 1e-20)).mul(2).div(half.mul(2).div(size));
    // The slope of the ground, if the set is a plateau with a lamp to one side.
    const down = vec2(z.x.mul(slope.x).add(z.y.mul(slope.y)), z.y.mul(slope.x).sub(z.x.mul(slope.y))).toVar();
    down.divAssign(max(length(down), 1e-20));
    const lamp = dot(down, vec2(0.6, 0.8)).add(1.2).div(2.2).clamp(0, 1);
    const phase = smooth.mul(TAU / 26);
    // Inside the set there is no distance to show, but how near each orbit comes to zero draws rings in every bulb.
    return mix(vec4(0, 0, 0, sqrt(nearest).mul(closer).min(2)), vec4(cos(phase), sin(phase), pow(away.clamp(0, 400).div(400), 0.3), lamp), gone);
  })() as Node;
  const sheet = new Mesh(new PlaneGeometry(1, 1), plot);
  sheet.frustumCulled = false;
  const graph = new Graph();
  graph.add(sheet);
  const camera = new OrthographicCamera();

  // ---- showing them ----
  /** For the present dive and the coming one: three stills each, coarse to fine, and how the view maps onto them. */
  // Each has to begin with a texture of its own: three joins those that are the same when the shader is made, for good.
  const layers = stills.map((still) => ({
    map: texture(still.texture) as Node, view: uniform(new Matrix3()), there: uniform(0), scale: uniform(1),
  }));
  const next = uniform(0);
  const singing = uniform(0);
  /** Radius of the kick front in view heights and its remaining strength. */
  const pulse = uniform(new Vector2());
  let lastKick = 0;
  let kickAge = 1;
  let kickStrength = 0;
  const show = new NodeMaterial();
  show.fragmentNode = Fn(() => {
    const p = uv().sub(0.5).mul(vec2(u.aspect, 1)).toVar();
    const radius = length(p).toVar();
    const front = radius.sub(pulse.x).toVar();
    const push = exp(square(front.div(0.074)).negate()).mul(pulse.y).toVar();
    const lens = p.mul(push.mul(-0.075).add(1)).toVar();
    const reading = (three: typeof layers): Node => {
      const sum = vec4(0).toVar();
      for (const { map, view, there, scale } of three) {
        const at = (view as Node).mul(vec3(lens, 1)).xy.toVar();
        const inside = smoothstep(1, 0.9, max(abs(at.x), abs(at.y))).mul(there);
        // Blue holds distance to the shore raised to 0.3. Put all three stills on the same scale before mixing.
        const sample = map.sample(at.mul(0.5).add(0.5)).toVar();
        sum.assign(mix(sum, vec4(sample.xy, sample.z.mul(scale), sample.w), inside));
      }
      return sum;
    };
    const seen = mix(reading(layers.slice(0, 3)), reading(layers.slice(3)), next).toVar();

    const turn = atan(seen.y, seen.x).div(TAU).add(1);
    // Where lines are finer than a pixel their colours cancel out, and this falls to zero.
    const pure = length(seen.xy).clamp(0, 1);
    const band = abs(fract(turn).mul(2).sub(1));
    const heard = u.heardSoftly(band.mul(0.75), band.mul(0.5)).toVar();
    const wave = u.heardSoftly(0.07, band.mul(0.8));
    const sung = tune.at(radius.mul(2 * RISE)).toVar();
    // All bands swing with the tune a little, besides the contour that is drawn into them.
    const c = cycle(u, turn.add(u.flow.turns(0.045)).sub(sung.x.mul(sung.y).mul(0.07))).mul(mix(0.55, 1, pure)).toVar();
    c.mulAssign(seen.z.min(1).mul(0.6).add(0.08).mul(seen.w.mul(0.92).add(0.08)));
    c.mulAssign(heard.mul(0.7).add(wave.mul(0.45)).add(0.55));
    // The shore glows.
    const shore = exp(seen.z.mul(-8)).mul(smoothstep(0, 0.075, seen.z)).toVar();
    c.addAssign(u.palette(0.84).mul(shore).mul(square(seen.w).mul(0.85).add(0.20)));
    const land = smoothstep(0.06, 0, seen.z).mul(smoothstep(0.3, 0, pure));
    const ring = seen.w.mul(1.5).toVar();
    const inner = cycle(u, ring.mul(0.7).add(0.4).add(u.flow.turns(0.045)))
      .mul(square(u.heardSoftly(ring.min(1).mul(0.8), ring.mul(0.7))).mul(0.75).add(exp(ring.mul(-5)).mul(0.1)).add(0.03));
    c.assign(mix(c, inner, land));
    c.mulAssign(max(c.r, max(c.g, c.b)).mul(1.5).add(0.42)); // deeper darks

    // Pitch sets the distance from the coast. Broaden the ribbon by a few pixels on steep gradients.
    const height = sung.y.mul(0.135).mul(u.motion).add(0.39);
    const field = mix(seen.z, ring.mul(0.46), land).sub(height).toVar();
    const gradient = length(vec2(dFdx(field), dFdy(field))).toVar();
    const width = gradient.mul(u.resolution.y).clamp(0.35, 3).mul(sung.w.mul(0.006).add(0.0045));
    const off = abs(field).div(width).toVar();
    const thread = exp(square(off).negate()).add(exp(off.mul(-0.28)).mul(0.23));
    const line = thread.mul(sung.z).mul(sung.x).mul(singing).mul(smoothstep(0.11, 0.02, gradient));
    const wash = exp(abs(field).mul(-13)).mul(sung.w).mul(singing);
    const voice = vec3(u.singer);
    c.assign(mix(c, voice.mul(0.36), wash.mul(0.85)));
    c.addAssign(voice.mul(line).mul(1.05));
    // The kick bends the view locally and picks out the ridges that its front is crossing.
    const glint = exp(square(front.div(0.012)).negate()).mul(pulse.y);
    c.addAssign(u.palette(0.91).mul(glint).mul(shore.mul(1.15).add(seen.w.mul(0.22))));
    return vec4(tameRed(c), 1);
  })() as Node;
  const showQuad = new QuadMesh(show);

  // ---- the journey ----
  const dives = new Map<number, Dive>();
  const dive = (i: number): Dive => {
    let d = dives.get(i);
    if (!d) dives.set(i, d = diveTo(PLACES[i % PLACES.length]));
    return d;
  };
  /** Halvings from the start of a dive to the start of the next. */
  const length2 = (i: number): number => -Math.log2(dive(i).size);
  const lastStill = (i: number): number => Math.ceil(length2(i) + HANDOVER[1]);
  const after = ({ dive: d, halvings }: Still): Still => (halvings < lastStill(d) ? { dive: d, halvings: halvings + 1 } : { dive: d + 1, halvings: 0 });
  const slots: (Still | null)[] = Array.from({ length: STILLS }, () => null);
  let present = -1;
  /** The dive before this one, whose copy of the set the view still has to slide away from. */
  let came: Dive | null = null;
  let deep = HANDOVER[1];
  let turned = 0;
  let whole = 0;
  let onPath = -1;
  let drawing: { still: Still; slot: number; done: number } | null = null;

  const find = (d: number, halvings: number): number => slots.findIndex((s) => s?.dive === d && s.halvings === halvings);
  /** The next still not yet drawn, and a slot that is free for it. */
  function plan(): typeof drawing {
    const first = Math.max(0, Math.floor(deep) - 1);
    const wanted: Still[] = [{ dive: present, halvings: first }];
    while (wanted.length < STILLS) wanted.push(after(wanted[wanted.length - 1]));
    const still = wanted.find((w) => find(w.dive, w.halvings) < 0);
    const slot = slots.findIndex((s) => !s || !wanted.some((w) => w.dive === s.dive && w.halvings === s.halvings));
    return still && slot >= 0 ? { still, slot, done: 0 } : null;
  }
  function draw(renderer: WebGPURenderer, share: number): void {
    drawing ??= plan();
    if (!drawing) return;
    const { still, slot } = drawing;
    slots[slot] = null;
    const d = dive(still.dive);
    if (onPath !== still.dive) {
      pathEnd.value = orbit(d.target, path);
      pathTexture.needsUpdate = true;
      onPath = still.dive;
    }
    half.value = WIDEST * 0.5 ** still.halvings;
    steps.value = Math.round(260 + (d.period * 14 * still.halvings) / length2(still.dive));
    // Near the end, the only land in sight is the copy.
    closer.value = still.halvings > length2(still.dive) - 8 ? d.closer : 1;
    const to = Math.min(1, drawing.done + Math.max(share, 8 / size));
    strip.value.set(drawing.done, to);
    renderer.setRenderTarget(stills[slot]);
    renderer.autoClear = drawing.done === 0;
    renderer.render(graph, camera);
    renderer.autoClear = true;
    renderer.setRenderTarget(null);
    drawing.done = to;
    if (to >= 1) {
      slots[slot] = still;
      drawing = null;
    }
  }
  /** Points the three layers from `from` at the stills around `depth` in dive `d`, seen from `x`, `y` off its target. */
  function aim(from: number, d: number, depth: number, angle: number, x: number, y: number): void {
    const wide = WIDEST * 0.5 ** depth;
    for (let i = 0; i < 3; i++) {
      const halvings = Math.floor(depth) - 1 + i;
      const slot = find(d, halvings);
      const layer = layers[from + i];
      // The finest fades in as the view closes on it.
      layer.there.value = slot < 0 ? 0 : i < 2 ? 1 : Math.min(1, (depth % 1) * 1.6);
      if (slot < 0) continue;
      layer.map.value = stills[slot].texture;
      const across = WIDEST * 0.5 ** halvings;
      layer.scale.value = (across / wide) ** 0.3;
      // The screen is as wide as the still from corner to corner.
      const k = (wide / across) * (2 / Math.hypot(u.aspect.value, 1));
      const [s, c] = [Math.sin(angle) * k, Math.cos(angle) * k];
      layer.view.value.set(c, -s, x / across, s, c, y / across, 0, 0, 1);
    }
  }

  return {
    name: 'dive',
    output: output.texture,
    update(m: MusicState, renderer: WebGPURenderer) {
      tune.hear(m);
      if (present < 0) {
        present = ((m.phrase % PLACES.length) + PLACES.length) % PLACES.length;
        deep = ENTRANCE[present] ?? HANDOVER[1];
        whole = 3;
      }
      // The first few stills are wanted at once, but one a frame is soon enough.
      if (whole > 0) {
        whole--;
        draw(renderer, 1);
      }
      kickAge = Math.min(1, kickAge + m.dt);
      if (m.kick > lastKick + 0.25 && m.kick > 0.35 && kickAge > 0.26) {
        kickAge = 0;
        kickStrength = m.kick;
      }
      lastKick = m.kick;
      const age = Math.min(1, kickAge / 0.48);
      pulse.value.set(0.055 + age * (0.25 + 0.5 * u.motion.value), kickStrength * (1 - age ** 2) * u.motion.value);
      singing.value = tune.sure;
      const calm = 0.35 + 0.65 * u.motion.value;
      const usual = (0.44 + 0.38 * m.intensity + 0.4 * m.drop) * calm;
      // Every note gives a push. The stills are drawn at the usual pace, or frames would cost more while someone sings.
      // Linger over the first curl, then let each syllable carry the view further in.
      const curl = (ENTRANCE[present % PLACES.length] ?? HANDOVER[1]) + 1.5;
      const linger = Math.exp(-((deep - curl) ** 2) / 1.5);
      const speed = usual * (0.83 - 0.35 * linger) + 0.55 * tune.struck * calm;
      // Never fall further than what has been drawn.
      const [d, halvings] = deep + 0.05 >= length2(present) + HANDOVER[1] ? [present + 1, 2] : [present, Math.floor(deep + 0.05) + 1];
      const ready = find(d, halvings) >= 0 || halvings > lastStill(present);
      deep += m.dt * speed * (ready ? 1 : 0);
      turned += m.dt * (0.03 + 0.06 * m.intensity) * u.motion.value;
      // Spread each still over most of the time there is before it is needed.
      draw(renderer, Math.max(m.dt, 1 / 120) * usual * 1.7);

      const end = length2(present);
      if (deep >= end + HANDOVER[1]) {
        turned -= dive(present).turn;
        deep -= end;
        came = dive(present);
        dives.delete(present);
        present++;
      }
      const [x0, y0] = came && deep < SETTLED ? came.target : dive(present).target;
      const slide = Math.min(1, Math.max(0, (deep - HANDOVER[1]) / (SETTLED - HANDOVER[1])));
      const left = 1 - slide * slide * (3 - 2 * slide);
      const [x, y] = dive(present).target;
      // The snare knocks the view askew, and it swings back.
      snares.strikes(m);
      const askew = turned + 0.03 * snares.jolt * u.motion.value;
      aim(0, present, deep, askew, (x0 - x) * left, (y0 - y) * left);
      const over = deep - end;
      next.value = Math.min(1, Math.max(0, (over - HANDOVER[0]) / (HANDOVER[1] - HANDOVER[0])));
      if (next.value > 0) {
        const [nx, ny] = dive(present + 1).target;
        aim(3, present + 1, over, askew - dive(present).turn, x - nx, y - ny);
      } else {
        for (const layer of layers.slice(3)) layer.there.value = 0;
      }
      renderer.setRenderTarget(output);
      showQuad.render(renderer);
      renderer.setRenderTarget(null);
    },
    restart() {
      present = onPath = -1;
      deep = HANDOVER[1];
      drawing = null;
      kickAge = 1;
      lastKick = 0;
      slots.fill(null);
    },
    resize(width: number, height: number) {
      output.setSize(width, height);
    },
    dispose() {
      tune.dispose();
      output.dispose();
      for (const still of stills) still.dispose();
      pathTexture.dispose();
      sheet.geometry.dispose();
      plot.dispose();
      show.dispose();
    },
  };
};
