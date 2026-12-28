import { AdditiveBlending, DataTexture, DataUtils, HalfFloatType, LinearFilter, Matrix4, NodeMaterial, PerspectiveCamera, QuadMesh, RGBAFormat, Scene as Graph, Sprite, SpriteNodeMaterial, Vector3, Vector4, type WebGPURenderer } from 'three/webgpu';
import { Fn, abs, cameraViewMatrix, floor, fract, texture, cross, dot, exp, float, hash, instanceIndex, instancedArray, length, max, min, mix, pow, select, sign, sin, smoothstep, sqrt, square, uniform, uv, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { cycle, turnHue } from '../render/colour';
import { Feedback } from '../render/feedback';
import { SWIRL3_ROUND, swirl3 } from '../render/noise';
import { Trace } from '../render/trace';
import { heightAt, held } from '../render/voice';
import type { Node } from '../render/tsl';
import { fieldLines, type Pole } from './field';
import { Snares } from './drums';
import type { Scene, SceneFactory } from './scene';
import { Notes, heightOf } from './singer';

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
  /** The singer: a star that rises and sinks with the tune, and draws the dust along by as much as it sings. */
  const star = uniform(new Vector4());
  /** The snare plucks the lines of force: they shake from end to end, and the dust is jerked across. */
  const plucked = uniform(0);
  /** Seconds since its last note, for the shell of dust that a note throws off. */
  const burst = uniform(9);
  const starAt = uniform(new Vector3());
  const starX = uniform(0.2);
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
    const toStar = star.xyz.sub(p).toVar();
    const starFar = length(toStar).toVar();
    // Most of the dust listens to the voice, and the rest keeps to the magnets.
    const listens = smoothstep(0.2, 0.3, chance(8));
    force.assign(mix(force, force.mul(0.25), star.w.mul(listens).min(1)));
    force.addAssign(toStar.div(starFar.add(0.15)).mul(star.w).mul(listens).mul(24));
    force.addAssign(cross(vec3(0.3, 1, 0.2), toStar).div(starFar.add(0.4)).mul(star.w).mul(listens).mul(9));
    const strength = length(force);
    force.mulAssign(min(float(26).div(max(strength, 0.001)), 1));
    const winding = cross(v, field).mul(1.3);
    winding.mulAssign(min(float(30).div(max(length(winding), 0.001)), 1));
    const drift = swirl3(p.mul(0.5), u.flow.hand(0.3, SWIRL3_ROUND)).mul(u.mid.mul(1.2).add(0.25));
    const home = p.mul(max(length(p).sub(2.4), 0).mul(-0.9));
    v.addAssign(force.add(winding).add(drift).add(home).div(mass).mul(u.dt).mul(u.motion.mul(0.6).add(0.4)));
    v.subAssign(toStar.div(starFar.add(0.05)).mul(exp(starFar.mul(-1.6))).mul(exp(burst.mul(-14))).mul(u.dt).mul(u.motion).mul(420));
    v.addAssign(vec3(plucked, 0, plucked.mul(-0.6)).mul(p.y.mul(3).sign()).mul(u.dt).mul(9));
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
  // Dust that has flocked to the singer takes on the colour of the note.
  const near = exp(square(length(at.sub(star.xyz)).mul(0.9)).negate()).mul(star.w);
  motes.colorNode = vec4(mix(tint, u.dye(u.pitch.mul(0.9).add(0.1)).mul(1.15), near).mul(bright).mul(smoothstep(1, 0.4, length(uv().sub(0.5)).mul(2))), 1);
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

  const flares = new SpriteNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending });
  const voiceColour = u.dye(u.pitch.mul(0.9).add(0.1));
  flares.positionNode = starAt;
  flares.scaleNode = vec2(star.w.mul(1.6).add(exp(burst.mul(-4)).mul(2.5)).add(0.02));
  const wide = across.sub(exp(burst.mul(-9)).oneMinus().mul(0.85)).div(0.06);
  const shell = exp(square(wide).negate()).mul(exp(burst.mul(-5))).mul(0.48);
  flares.colorNode = vec4(voiceColour.mul(exp(square(across.mul(8)).negate()).mul(0.9).add(pow(max(across.oneMinus(), 0), 3).mul(0.16)).mul(smoothstep(0.05, 0.5, star.w)).add(shell)), 1);
  const flare = new Sprite(flares);
  flare.frustumCulled = false;
  // Behind the star, the tune it has just sung.
  const wake = new Trace({
    uniforms: u, points: 128,
    place: (t) => {
      const sung = u.sung(t.mul(1.8));
      return vec2(starX.sub(t.mul(0.62)), heightAt(sung.y).mul(0.33).add(sin(t.mul(11).add(u.flow.angle(2))).mul(0.012).mul(t)));
    },
    width: (t) => u.sung(t.mul(1.8)).x.mul(t.oneMinus()).mul(held(u, t.mul(1.8))).mul(0.009).add(0.0015),
    light: (t) => {
      const sung = u.sung(t.mul(1.8));
      return u.dye(sung.y.mul(0.9).add(0.1)).mul(smoothstep(0.08, 0.5, sung.x)).mul(square(t.oneMinus())).mul(held(u, t.mul(1.8))).mul(0.6);
    },
  });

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
    place: (t, line) => {
      // Each line shakes in its own time. One that has reached a magnet has all the rest of its points there in one
      // heap, which must lie still, or it would be drawn as a bright bar.
      const goes = smoothstep(0.01, 0.06, length(along(t.add(0.04), line).xyz.sub(along(t.sub(0.04), line).xyz)));
      const shake = abs(fract(t.mul(11).add(line.mul(0.37))).mul(2).sub(1)).sub(0.5).mul(plucked).mul(smoothstep(0.05, 0.3, t)).mul(goes).mul(0.036);
      return onScreen(t, line).xy.add(vec2(shake, shake.mul(0.6)));
    },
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
  graph.add(cloud, magnets, flare);
  const camera = new PerspectiveCamera(50, 1, 0.1, 60);

  const trail = new NodeMaterial();
  trail.fragmentNode = Fn(() => {
    const back = u.palette(smoothstep(0.8, 0, length(uv().sub(0.5).mul(vec2(u.aspect, 1)))).mul(0.12)).mul(u.heardSoftly(0.08, 0).mul(0.5).add(0.4));
    const old = canvas.picture.sample(uv()).rgb;
    return vec4(max(old.sub(back).mul(fade).sub(0.0006), 0).add(back), 1);
  })() as Node;
  const trailQuad = new QuadMesh(trail);

  const notes = new Notes();
  const snares = new Snares();
  const side = new Vector3();
  const up = new Vector3();
  let sings = 0;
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
      snares.strikes(m);
      plucked.value = snares.jolt * u.motion.value;
      // The star keeps to the plane through the middle that faces the camera, so that high notes are high on the screen.
      sings += (Math.min(1, m.lead * 1.5) - sings) * (1 - Math.exp(-m.dt * (m.lead * 1.5 > sings ? 10 : 3)));
      starX.value = 0.2 + 0.1 * Math.sin(orbit * 2.3);
      camera.matrixWorld.extractBasis(side, up, new Vector3());
      const tall = 2 * camera.position.length() * Math.tan((camera.fov * Math.PI) / 360);
      starAt.value.copy(side).multiplyScalar(starX.value * tall).addScaledVector(up, heightOf(m.pitch) * 0.33 * tall);
      star.value.set(starAt.value.x, starAt.value.y, starAt.value.z, sings);
      burst.value = notes.begins(m) ? 0 : Math.min(9, burst.value + m.dt);
      fade.value = Math.exp(-m.dt * 9);

      renderer.compute(move);
      fresh.value = 0;
      canvas.advance(renderer, () => {
        trailQuad.render(renderer);
        renderer.autoClear = false;
        renderer.render(graph, camera);
        renderer.autoClear = true;
        filaments.draw(renderer);
        wake.draw(renderer);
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
      flares.dispose();
      flare.geometry.dispose();
      wake.dispose();
      move.dispose();
      cloud.geometry.dispose();
      filaments.dispose();
      map.dispose();
      for (const held of [positions, velocities]) held.value.dispose(); // three.js does not free these with the rest
    },
  };
};
