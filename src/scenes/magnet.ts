import { AdditiveBlending, DataTexture, DataUtils, HalfFloatType, LinearFilter, Matrix4, NodeMaterial, PerspectiveCamera, QuadMesh, RGBAFormat, Scene as Graph, Sprite, SpriteNodeMaterial, Vector4, type WebGPURenderer } from 'three/webgpu';
import { Fn, abs, cameraViewMatrix, floor, texture, cross, dot, exp, float, hash, instanceIndex, instancedArray, length, max, min, mix, pow, select, sign, smoothstep, sqrt, square, uniform, uv, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { cycle, turnHue } from '../render/colour';
import { Feedback } from '../render/feedback';
import { SWIRL3_ROUND, swirl3 } from '../render/noise';
import { Trace } from '../render/trace';
import type { Node } from '../render/tsl';
import { fieldLines, type Pole } from './field';
import type { Scene, SceneFactory } from './scene';

const POLES = 7;
const REACH = 7;
/** Every other magnet sends lines out, and the rest take them in. */
const SOURCES = Math.ceil(POLES / 2);
const POINTS = 64;
/** Seconds for a sound to run the length of a line. */
const RUN = 1.3;

/**
 * After Magnetosphere, which became the iTunes visualizer: wandering magnets, the lines of force between them,
 * and charged dust. Each magnet listens to its own pitch, and what it hears runs out along its lines as light.
 */
export const createMagnet: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const count = quality === 'high' ? 60_000 : 20_000;
  const positions = instancedArray(count, 'vec3');
  const velocities = instancedArray(count, 'vec3');
  const canvas = new Feedback();
  /** Where each magnet is, and how hard it pulls (or, below zero, pushes). */
  const poles = Array.from({ length: POLES }, () => uniform(new Vector4()));
  const fresh = uniform(1);
  const fade = uniform(0.9);
  const chance = (salt: number): Node => hash(instanceIndex.add(salt * 6151));

  const move = Fn(() => {
    const p = positions.element(instanceIndex);
    const v = velocities.element(instanceIndex);
    const start = vec3(chance(1), chance(2), chance(3)).sub(0.5);
    p.assign(mix(p, start.div(max(length(start), 0.05)).mul(chance(4).mul(2.5).add(0.6)), fresh));
    v.assign(mix(v, cross(vec3(0.2, 1, 0), p).mul(0.8), fresh));

    const mass = chance(5).mul(1.2).add(0.5);
    const force = vec3(0).toVar();
    const field = vec3(0).toVar();
    poles.forEach((pole, i) => {
      const away = (pole as Node).xyz.sub(p);
      const d2 = dot(away, away).add(0.09);
      const near = float(1).div(d2.mul(sqrt(d2)));
      force.addAssign(away.mul(near).mul((pole as Node).w));
      // Each magnet also has a direction, and motes wind around it.
      const axis = vec3(Math.sin(i * 2.4), Math.cos(i * 1.7), Math.sin(i * 1.1 + 1)).normalize();
      field.addAssign(vec3(axis.x, axis.y, axis.z).mul(near).mul(i % 2 ? 1 : -1));
    });
    const strength = length(force);
    force.mulAssign(min(float(26).div(max(strength, 0.001)), 1));
    const winding = cross(v, field).mul(1.3);
    winding.mulAssign(min(float(30).div(max(length(winding), 0.001)), 1));
    const drift = swirl3(p.mul(0.5), u.flow.hand(0.3, SWIRL3_ROUND)).mul(u.mid.mul(1.2).add(0.25));
    const home = p.mul(max(length(p).sub(2.4), 0).mul(-0.9));
    v.addAssign(force.add(winding).add(drift).add(home).div(mass).mul(u.dt).mul(u.motion.mul(0.6).add(0.4)));
    v.mulAssign(exp(u.dt.mul(-0.85)));
    v.mulAssign(min(float(7).div(max(length(v), 0.001)), 1));
    p.addAssign(v.mul(u.dt));
    p.mulAssign(min(float(REACH).div(max(length(p), 0.001)), 1));
  })().compute(count);

  const motes = new SpriteNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending });
  const at = positions.toAttribute();
  const speed = length(velocities.toAttribute());
  const depth = cameraViewMatrix.mul(vec4(at, 1)).z.negate();
  const size = max(float(quality === 'high' ? 0.0075 : 0.011), depth.div(u.resolution.y).mul(1.1));
  motes.positionNode = at;
  motes.scaleNode = vec2(size);
  const tint = turnHue(cycle(u, speed.mul(0.11).add(chance(6).mul(0.12)).add(u.flow.turns(0.02))), chance(7).sub(0.5).mul(0.8));
  const bright = float(quality === 'high' ? 0.07 : 0.14).mul(speed.mul(0.3).add(0.1)).mul(u.level.mul(0.5).add(0.6)).mul(smoothstep(0.5, 1.6, depth));
  motes.colorNode = vec4(tint.mul(bright).mul(smoothstep(1, 0.4, length(uv().sub(0.5)).mul(2))), 1);
  const cloud = new Sprite(motes);
  cloud.count = count;
  cloud.frustumCulled = false;

  // The magnets themselves: small suns, each as bright as its pitch.
  const suns = new SpriteNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending });
  const which = float(instanceIndex);
  const pole = poles.reduceRight<Node>((rest, value, i) => (i === POLES - 1 ? value : select(which.lessThan(i + 0.5), value, rest)), poles[POLES - 1]);
  const strongly = abs(pole.w).mul(0.16);
  suns.positionNode = pole.xyz;
  suns.scaleNode = vec2(strongly.mul(0.6).add(0.3));
  const across = length(uv().sub(0.5)).mul(2);
  const sun = exp(square(across.mul(7)).negate()).mul(1.4).add(pow(max(across.oneMinus(), 0), 3).mul(0.14));
  suns.colorNode = vec4(mix(u.palette(0.75), u.palette(0.98), smoothstep(-0.5, 0.5, sign(pole.w))).mul(sun).mul(strongly.add(0.1)).mul(0.22), 1);
  const magnets = new Sprite(suns);
  magnets.count = POLES;
  magnets.frustumCulled = false;

  const lines = quality === 'high' ? 200 : 120;
  const traced = new Float32Array(lines * POINTS * 4);
  const packed = new Uint16Array(traced.length);
  const map = new DataTexture(packed, POINTS, lines, RGBAFormat, HalfFloatType);
  map.magFilter = map.minFilter = LinearFilter;
  const view = uniform(new Matrix4());
  const mapped: Node = texture(map);
  const along = (t: Node, line: Node): Node => mapped.sample(vec2(float(t).clamp(0, 1).mul(POINTS - 1).add(0.5).div(POINTS), line.add(0.5).div(lines))).level(0);
  const onScreen = (t: Node, line: Node): Node => {
    const p = view.mul(vec4(along(t, line).xyz, 1));
    return vec3(p.xy.div(max(p.w, 0.05)).mul(vec2(u.aspect, 1)).mul(0.5), p.w);
  };
  const filaments = new Trace({
    uniforms: u, points: POINTS - 1, copies: lines,
    place: (t, line) => onScreen(t, line).xy,
    width: (t, line) => float(0.0062).div(max(onScreen(t, line).z, 0.3)),
    light: (t, line) => {
      const source = floor(line.div(lines / SOURCES));
      const pitch = source.mul(2).add(0.6).div(POLES).mul(0.8);
      const pulse = u.heard(pitch, t.mul(RUN));
      const w = onScreen(t, line).z;
      return turnHue(cycle(u, source.mul(0.23).add(t.mul(0.3)).add(u.flow.turns(0.02))), source.sub(1.5).mul(0.35))
        .mul(square(pulse).mul(1.5).add(0.1)).mul(along(t, line).w).mul(smoothstep(0.3, 1.5, w)).mul(exp(w.sub(4).mul(-0.3))).mul(0.62);
    },
  });

  const graph = new Graph();
  graph.add(cloud, magnets);
  const camera = new PerspectiveCamera(50, 1, 0.1, 60);

  const trail = new NodeMaterial();
  trail.fragmentNode = Fn(() => {
    const back = u.palette(smoothstep(0.8, 0, length(uv().sub(0.5).mul(vec2(u.aspect, 1)))).mul(0.12)).mul(u.heardSoftly(0.08, 0).mul(0.5).add(0.4));
    const old = canvas.picture.sample(uv()).rgb;
    return vec4(max(old.sub(back).mul(fade).sub(0.0006), 0).add(back), 1);
  })() as Node;
  const trailQuad = new QuadMesh(trail);

  let orbit = 0;

  return {
    name: 'magnet',
    get output() { return canvas.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      const t = m.flow * 0.45;
      const placed: Pole[] = [];
      for (let i = 0; i < POLES; i++) {
        const heard = m.spectrum[Math.round(((i + 0.3) / POLES) * 50)];
        const r = (0.75 + 0.2 * i) * (1 + 0.5 * m.drop);
        const pole: Pole = [
          Math.sin(t * (1.1 - i * 0.09) + i * 2.4) * r * 1.25,
          Math.cos(t * (0.8 + i * 0.05) + i * 1.3) * r * 0.8,
          Math.cos(t * (0.9 - i * 0.06) + i * 2.4) * r,
          (i % 2 ? -1 : 1) * (0.9 + 1.6 * heard + 0.35 * m.beatPulse),
        ];
        placed.push(pole);
        // The dust feels them all as pulling, until a drop throws it outward.
        poles[i].value.set(pole[0], pole[1], pole[2], (1 + 4 * heard) * (1 - 2.4 * Math.min(1, m.drop * 1.3)));
      }
      fieldLines(placed, lines, POINTS, 5.5, traced);
      for (let i = 0; i < traced.length; i++) packed[i] = DataUtils.toHalfFloat(traced[i]);
      map.needsUpdate = true;
      orbit += m.dt * (0.06 + 0.12 * m.intensity) * u.motion.value;
      const distance = 4.9 - 0.5 * m.intensity + 0.7 * m.drop;
      camera.position.set(Math.sin(orbit) * distance, 1.2 + Math.sin(orbit * 0.6) * 1.6, Math.cos(orbit) * distance);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld();
      view.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      fade.value = Math.exp(-m.dt * 9);

      renderer.compute(move);
      fresh.value = 0;
      canvas.advance(renderer, () => {
        trailQuad.render(renderer);
        renderer.autoClear = false;
        renderer.render(graph, camera);
        renderer.autoClear = true;
        filaments.draw(renderer);
      });
    },
    restart() {
      fresh.value = 1;
    },
    resize(width: number, height: number) {
      canvas.fit(width, height, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    },
    dispose() {
      canvas.dispose();
      trail.dispose();
      motes.dispose();
      suns.dispose();
      move.dispose();
      cloud.geometry.dispose();
      filaments.dispose();
      map.dispose();
      for (const held of [positions, velocities]) held.value.dispose(); // three.js does not free these with the rest
    },
  };
};
