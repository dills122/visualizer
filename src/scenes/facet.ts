import { DoubleSide, DynamicDrawUsage, Float32BufferAttribute, HalfFloatType, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial, NodeMaterial, PerspectiveCamera, QuadMesh, RenderTarget, Scene as Graph, Vector2, type WebGPURenderer } from 'three/webgpu';
import { Fn, atan, attribute, cos, dot, exp, float, floor, fract, length, max, min, mix, positionGeometry, screenUV, sin, smoothstep, square, texture, uniform, uv, varying, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { Feedback, afterglow } from '../render/feedback';
import type { Node } from '../render/tsl';
import { gold } from '../render/voice';
import { AXES, EVEN, blocksIn } from './penrose';
import { Snares } from './drums';
import type { Scene, SceneFactory } from './scene';
import { Notes, heightOf } from './singer';

/** Half the width of the floor. Curled up all the way, its two edges meet overhead. */
const HALF = 13;
const FULL = Math.PI / HALF;
/** Seconds a sound takes to cross one block. */
const SLOW = 0.075;

/** Where a block is drawn, on its way to where it belongs. */
interface Glide { x: number; y: number; seen: number; gold: number }

/**
 * A floor of Penrose's tiles, raised into blocks that never repeat. On the beat the pattern shifts and blocks glide past
 * each other into a new order that fits just as well. The floor bends as it goes, and at a drop it curls right round
 * into a tunnel.
 */
export const createFacet: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const far = quality === 'high' ? 27 : 20;
  const most = quality === 'high' ? 1500 : 1100;
  const curl = uniform(0.01);
  /** How far the wave of the last kick has run, and how high it still is. */
  const struck = uniform(new Vector2(60, 0));
  const time = uniform(0);

  const geometry = blockShape();
  const places = new InstancedBufferAttribute(new Float32Array(most * 4), 4);
  const sides = new InstancedBufferAttribute(new Float32Array(most * 4), 4);
  places.setUsage(DynamicDrawUsage);
  sides.setUsage(DynamicDrawUsage);
  geometry.setAttribute('place', places);
  geometry.setAttribute('sides', sides);

  const place = attribute('place', 'vec4');
  const axes = attribute('sides', 'vec4');
  const face = attribute('face', 'float');
  const material = new MeshBasicNodeMaterial();
  material.side = DoubleSide;
  const middle = place.xy.add(axes.xy.add(axes.zw).mul(0.5));
  const away = length(middle);
  const kind = floor(place.w); // which of the ten ways a block can lie
  const own = fract(kind.mul(0.2));
  // Blocks are heavy: what they hear is spread over a second, or their edges would flicker.
  const heavy = (pitch: Node): Node => {
    const age = away.mul(SLOW);
    return [0, 0.18, 0.36, 0.54, 0.72].map((later) => u.heardSoftly(pitch, age.add(later))).reduce((a, b) => a.add(b)).div(5);
  };
  const voice = heavy(fract(kind.mul(0.137)).mul(0.75).add(0.03));
  const beat = heavy(float(0.05));
  // The singer raises the blocks it touches, further to the right for higher notes, and turns them to gold. They sink
  // again slowly, so its tune stays standing for a while.
  const raised = fract(place.w).div(0.99);
  // The kick is a wave that runs away through the floor. It lifts one ring of blocks after another, never all at once.
  const heave = struck.y.mul(u.motion).mul(exp(square(away.sub(struck.x).div(1.5)).negate()));
  const tall = heave.mul(0.8).add(smoothstep(0, 1, raised).mul(2.4).add(square(voice).mul(0.8).add(beat.mul(0.05)).add(0.3)).add(place.z));

  material.positionNode = Fn(() => {
    const at = vec2(positionGeometry.x, positionGeometry.y).sub(0.5).mul(0.955).add(0.5).toVar();
    const flat = place.xy.add(axes.xy.mul(at.x)).add(axes.zw.mul(at.y)).toVar();
    const up = tall.mul(positionGeometry.z).toVar();
    // Rolled up like paper round a line overhead.
    const reach = float(1).div(curl).toVar();
    const turn = flat.x.mul(curl).toVar();
    return vec3(sin(turn).mul(reach.sub(up)), reach.sub(cos(turn).mul(reach.sub(up))), flat.y.negate());
  })();

  const across = varying(positionGeometry.xy);
  const lift = varying(positionGeometry.z);
  const which = varying(face);
  const hue = varying(own);
  const loud = varying(voice);
  const distance = varying(away);
  const high = varying(tall);
  const gilt = varying(smoothstep(0.1, 0.5, raised));
  material.colorNode = Fn(() => {
    const edge = min(min(across.x, across.x.oneMinus()), min(across.y, across.y.oneMinus())).mul(2).clamp(0, 1).toVar(); // at the rim it can be read from just outside
    const clear = smoothstep(22, 9, distance).toVar();
    // Rhombus within rhombus, each a loud colour next to its rival.
    const bands = edge.mul(3.4).sub(time.mul(0.12)).toVar();
    const band = floor(bands).toVar();
    const within = fract(bands).toVar();
    const top = mix(u.dye(hue), u.dye(hue.add(band.mul(0.4))), clear).mul(within.mul(0.25).add(0.7)).toVar();
    top.mulAssign(smoothstep(0, 0.1, min(within, within.oneMinus())).mul(0.3).add(0.7).max(clear.oneMinus()));
    // A ball in the middle of every block, lit from one side, that swells with its pitch.
    const c = across.sub(0.5).toVar();
    const ball = length(c).div(loud.mul(0.05).add(0.22)).toVar();
    const shine = smoothstep(1.4, 0, length(c.sub(vec2(-0.05, 0.06))).div(loud.mul(0.05).add(0.22)));
    top.assign(mix(top, u.dye(hue.add(0.5)).mul(shine.mul(0.8).add(0.3)), smoothstep(1.03, 0.97, ball)));
    top.mulAssign(loud.mul(0.25).add(0.62));
    // Each side its own shade, so every block stands up.
    const shade = fract(which.mul(0.37).add(0.1)).mul(0.25).add(0.5);
    const rungs = fract(lift.mul(high).mul(3.5)).toVar();
    const wall = u.dye(hue.add(0.2).add(floor(lift.mul(high).mul(3.5)).mul(0.2))).mul(shade).mul(rungs.mul(0.25).add(0.75)).mul(lift.mul(0.55).add(0.45));
    const paint = mix(wall, top, smoothstep(0.5, 0.4, which)).toVar();
    const gilded = gold(within).mul(mix(square(shade).mul(lift.mul(0.6).add(0.4)), float(1.05), smoothstep(0.5, 0.4, which)));
    // All in all as bright as the block was, since a voice gilds many of them at once. What shines are thin polished rims.
    const light = vec3(0.2126, 0.7152, 0.0722);
    const rim = smoothstep(0.72, 0.86, within).mul(smoothstep(1, 0.95, within)).mul(clear).mul(smoothstep(0.5, 0.4, which));
    const near = gilded.mul(dot(paint, light).add(0.05).div(dot(gilded, light).add(0.02)).clamp(0.55, 1.4)).mul(rim.mul(2.2).add(0.8));
    paint.assign(mix(paint, near, gilt.mul(0.9)));
    paint.mulAssign(max(paint.r, max(paint.g, paint.b)).mul(1.3).add(0.42)); // deeper darks, brighter lights
    const night = u.dye(0.6).mul(0.06);
    return mix(night, paint, exp(square(distance.div(far * 0.62)).negate()));
  })();

  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  const graph = new Graph();
  graph.backgroundNode = Fn(() => {
    // A sky of petals round the place everything runs to.
    const p = screenUV.sub(vec2(0.5, 0.45)).mul(vec2(u.aspect, 1)).toVar();
    const r = length(p).toVar();
    const turn = atan(p.y, p.x).toVar();
    const rings = r.mul(sin(turn.mul(10).add(time.mul(1.3))).mul(0.16).add(1)).mul(6).sub(time.mul(0.9)).toVar();
    const within = fract(rings);
    const beat = u.heardSoftly(0.06, r.mul(1.2).add(0.6)).mul(0.65).add(0.35);
    const petals = u.dye(floor(rings).mul(0.4)).mul(within.mul(0.5).add(0.25)).mul(beat);
    return vec4(petals.mul(exp(r.mul(-1.3))).add(u.palette(0.8).mul(exp(r.mul(-14))).mul(beat)), 1);
  })();
  graph.add(mesh);
  const camera = new PerspectiveCamera(72, 1, 0.1, 80);
  const target = new RenderTarget(2, 2, { type: HalfFloatType, depthBuffer: true, samples: 4 });
  // Blocks going by would flicker, so each frame melts into the last.
  const canvas = new Feedback();
  const fresh = uniform(1);
  const melt = new NodeMaterial();
  melt.fragmentNode = vec4(mix(canvas.picture.sample(uv()).rgb, texture(target.texture).sample(uv()).rgb.clamp(0, 6), fresh), 1);
  const quad = new QuadMesh(melt);

  const glides = new Map<string, Glide>();
  const notes = new Notes();
  const snares = new Snares();
  let reach = 1.5;
  let lastKick = 0;
  let ahead = 0;
  let shifted = 0;
  let due = 0;
  let beatSeen = -1;
  let wander = 0;
  let stamp = 0;
  let bend = 0.02;
  let bank = 0;
  let begun = false;

  /** Slow waves, one for each set of lines, that always add up to nothing. */
  const shiftAt = (t: number): number[] => {
    const raw = EVEN.map((_, i) => 0.9 * Math.sin(t * (0.31 + 0.11 * i) + i * 1.9));
    const mean = raw.reduce((a, b) => a + b) / 5;
    return raw.map((v, i) => EVEN[i] + v - mean);
  };

  return {
    name: 'facet',
    get output() { return canvas.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      const calm = 0.35 + 0.65 * u.motion.value;
      ahead += m.dt * (0.2 + 0.24 * m.intensity + 0.08 * m.level + 0.8 * m.drop) * calm;
      wander = (wander + m.dt * (0.18 + 0.2 * m.intensity) * calm) % (Math.PI * 200);
      time.value = wander;
      if (m.kick > lastKick + 0.25 && struck.value.x > 7) struck.value.set(1.5, m.kick);
      else struck.value.set(Math.min(60, struck.value.x + m.dt * 21), struck.value.y * Math.exp(-m.dt * 2.2));
      lastKick = m.kick;
      // A new note strikes a wider patch than one that is held.
      reach = notes.begins(m) ? 2.6 : 1.5 + (reach - 1.5) * Math.exp(-m.dt * 5);
      const voice = Math.min(1, m.lead * 1.5);
      const [singerX, singerY] = [heightOf(m.pitch) * 5.5, 6 + 2.2 * Math.sin(wander * 1.7)];
      const [rise, sink] = [1 - Math.exp(-m.dt * 7), 1 - Math.exp(-m.dt * 0.55)];
      if (m.beatCount !== beatSeen) {
        beatSeen = m.beatCount;
        due += (0.012 + 0.015 * m.bass) * calm;
      }
      // The snare shuffles the floor: a whole crowd of blocks hop into each other's places.
      if (snares.strikes(m)) due += 0.16 * calm;
      due += m.dt * (0.02 + 0.35 * m.drop) * calm;
      const step = due * (1 - Math.exp(-m.dt * 9));
      due -= step;
      shifted += step;

      stamp++;
      const settle = 1 - Math.exp(-m.dt * 4);
      const blocks = blocksIn(shiftAt(shifted), { left: -HALF, right: HALF, near: ahead - 3, far: ahead + far });
      let n = 0;
      for (const b of blocks) {
        if (n >= most) break;
        let g = glides.get(b.name);
        if (!g) glides.set(b.name, g = { x: b.x, y: b.y, seen: stamp, gold: 0 });
        g.seen = stamp;
        g.x += (b.x - g.x) * settle;
        g.y += (b.y - g.y) * settle;
        const [offX, offY] = [g.x + (AXES[b.r][0] + AXES[b.s][0]) / 2 - singerX, g.y - ahead + (AXES[b.r][1] + AXES[b.s][1]) / 2 - singerY];
        const touched = voice * Math.exp(-(offX * offX + offY * offY) / (reach * reach));
        g.gold += (touched - g.gold) * (touched > g.gold ? rise : sink);
        const left = Math.min(1, Math.hypot(b.x - g.x, b.y - g.y));
        places.setXYZW(n, g.x, g.y - ahead, 3.2 * left * (1 - left), b.r + b.s + (b.s - b.r === 1 || b.s - b.r === 4 ? 0 : 5) + 0.99 * g.gold);
        sides.setXYZW(n, AXES[b.r][0], AXES[b.r][1], AXES[b.s][0], AXES[b.s][1]);
        n++;
      }
      for (const [name, g] of glides) if (g.seen !== stamp) glides.delete(name);
      geometry.instanceCount = n;
      places.needsUpdate = true;
      sides.needsUpdate = true;

      // From a wide valley to a tunnel, and right round at a drop.
      const wish = Math.min(1, Math.max(0.05, 0.62 + 0.55 * Math.sin(wander * 0.7 - 0.3) + 1.2 * m.drop));
      bend += (wish - bend) * (1 - Math.exp(-m.dt * (0.8 + 2.5 * m.drop)));
      const k = bend * FULL;
      curl.value = Math.abs(k) < 0.002 ? 0.002 : k;
      const height = 2.9 + 1.3 * Math.max(0, bend);
      camera.position.set(Math.sin(wander * 0.5) * 0.7, height, 0);
      camera.lookAt(Math.sin(wander * 0.37) * 1.2, height - 2.6 * (1 - Math.max(0, bend)) - 0.1, -8);
      // Bank by up to 18 degrees as the tunnel closes. A sudden drop must not turn the camera
      // faster just because the scene has been playing for a long time.
      const tilt = 0.31 * Math.max(0, (bend - 0.9) * 10);
      const limit = m.dt * 0.5 * calm;
      bank += Math.max(-limit, Math.min(limit, (tilt - bank) * (1 - Math.exp(-m.dt * 5))));
      camera.rotation.z += Math.sin(wander * 0.43) * 0.25 + bank;
      renderer.setRenderTarget(target);
      renderer.render(graph, camera);
      renderer.setRenderTarget(null);
      fresh.value = begun ? afterglow(m.dt, 0.028) : 1;
      begun = true;
      canvas.advance(renderer, () => quad.render(renderer));
    },
    restart() {
      begun = false;
      glides.clear();
    },
    resize(width: number, height: number) {
      target.setSize(width, height);
      canvas.fit(width, height, height);
      begun = false;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    },
    dispose() {
      target.dispose();
      canvas.dispose();
      melt.dispose();
      geometry.dispose();
      graph.backgroundNode?.dispose();
      material.dispose();
    },
  };
};

/** A block without its underside: x and y along its two axes, z up. `face` is 0 on top and 1 to 4 round the sides. */
function blockShape(): InstancedBufferGeometry {
  const at: number[] = [];
  const face: number[] = [];
  const index: number[] = [];
  const add = (which: number, ...corners: [number, number, number][]) => {
    const first = at.length / 3;
    for (const c of corners) { at.push(...c); face.push(which); }
    index.push(first, first + 1, first + 2, first, first + 2, first + 3);
  };
  add(0, [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]);
  add(1, [0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]);
  add(2, [1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]);
  add(3, [1, 1, 0], [0, 1, 0], [0, 1, 1], [1, 1, 1]);
  add(4, [0, 1, 0], [0, 0, 0], [0, 0, 1], [0, 1, 1]);
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(at, 3));
  g.setAttribute('face', new Float32BufferAttribute(face, 1));
  g.setIndex(index);
  return g;
}
