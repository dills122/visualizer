import { AdditiveBlending, HalfFloatType, PerspectiveCamera, RenderTarget, Scene as Graph, Sprite, SpriteNodeMaterial, type WebGPURenderer } from 'three/webgpu';
import { Fn, abs, cos, cross, exp, float, floor, fract, hash, instanceIndex, instancedArray, length, max, min, mix, mod, pow, select, sin, smoothstep, sqrt, square, uniform, uv, vec2, vec3, vec4, cameraViewMatrix, screenUV } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { turnHue } from '../render/colour';
import { SWIRL3_ROUND, swirl3 } from '../render/noise';
import type { Node } from '../render/tsl';
import type { Scene, SceneFactory } from './scene';

const TAU = Math.PI * 2;
const SHAPES = 5;
const REACH = 9;

/** A cloud of light that keeps gathering into new forms, and is knocked apart by the kick. */
export const createSwarm: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const count = quality === 'high' ? 260_000 : 65_000;
  const positions = instancedArray(count, 'vec3');
  const velocities = instancedArray(count, 'vec3');

  const shapeFrom = uniform(0);
  const shapeTo = uniform(0);
  const morph = uniform(1);
  const shock = uniform(0); // radius of the wave let loose by the last kick
  const shockPower = uniform(0);
  const focus = uniform(6);
  const fresh = uniform(1);
  /** Which way the camera looks from, so that the singer stays in front of the crowd. */
  const ahead = uniform(0);

  /** Three steady random numbers for each particle. */
  const chance = (salt: number): Node => hash(instanceIndex.add(salt * 7919));

  /**
   * One in twenty leaves the crowd when somebody sings, and joins a ribbon that flies round it: as high as the tune,
   * as broad as it is loud, and as long as the last few seconds.
   */
  const soloist = chance(12).lessThan(quality === 'high' ? 0.05 : 0.075);
  const since = pow(chance(13), 1.25).mul(3.4);
  const tune = u.sung(since);
  // Judged over a third of a second, or breaks between words would scatter and gather it all the time.
  const strong = tune.x.add(u.sung(since.add(0.11)).x).add(u.sung(since.add(0.22)).x).add(u.sung(since.add(0.33)).x).div(4);
  const joined = select(soloist, smoothstep(0.06, 0.4, strong), 0);

  /** Where particle (a, b, c) belongs in each form. */
  const home = (which: Node, a: Node, b: Node, c: Node): Node => {
    const turn = a.mul(TAU);

    // A shell whose bands of latitude swell with the pitches they stand for.
    const up = b.mul(2).sub(1);
    const across = sqrt(max(float(1).sub(up.mul(up)), 0));
    const swell = u.heard(abs(up), c.mul(0.12)).mul(1.1).add(1.55).add(pow(c, 8).mul(0.9));
    const sphere = vec3(cos(turn).mul(across), up, sin(turn).mul(across)).mul(swell);

    // A knot of tube.
    const k = turn.mul(2);
    const ring = cos(k.mul(1.5)).mul(0.75).add(1.75);
    const core = vec3(cos(k).mul(ring), sin(k.mul(1.5)).mul(0.95), sin(k).mul(ring));
    const tube = u.heard(abs(fract(a.mul(6)).mul(2).sub(1)), b.mul(0.2)).mul(0.45).add(0.1).mul(sqrt(c));
    const knot = core.add(vec3(cos(b.mul(TAU)), sin(b.mul(TAU)), sin(b.mul(TAU).add(1.6))).mul(tube));

    // A spiral disc. Sound leaves the centre and runs out along the arms.
    const out = pow(b, 0.6).mul(3.7).add(0.15);
    const arm = floor(a.mul(3)).div(3).mul(TAU).add(out.mul(1.15)).add(fract(a.mul(3)).sub(0.5).mul(1.1).mul(c));
    const wave = u.heard(0.06, out.mul(0.32)).mul(0.9);
    const disc = vec3(cos(arm).mul(out), wave.mul(c.sub(0.35)).mul(1.5).add(c.sub(0.5).mul(exp(out.negate())).mul(1.6)), sin(arm).mul(out));

    // A landscape: pitch across, the last few seconds running away into the distance.
    const deep = b.mul(8).sub(3);
    const height = u.heard(abs(a.mul(2).sub(1)), b.mul(3.2)).mul(1.9);
    const land = vec3(a.sub(0.5).mul(9), height.mul(smoothstep(0, 0.12, b)).sub(1.1).add(c.mul(0.05)), deep.negate().add(1.5));

    // Two strands wound around each other, with rungs.
    const along = b.sub(0.5).mul(8.5);
    const twist = along.mul(1.25).add(select(a.lessThan(0.5), 0, Math.PI));
    const rung = select(c.greaterThan(0.82), fract(a.mul(2)).mul(2).sub(1), 1);
    const radius = u.heard(b, 0.02).mul(0.8).add(0.95).mul(rung);
    const strand = vec3(along, sin(twist).mul(radius), cos(twist).mul(radius))
      .add(vec3(chance(4), chance(5), chance(6)).sub(0.5).mul(0.16));

    return select(which.lessThan(0.5), sphere, select(which.lessThan(1.5), knot,
      select(which.lessThan(2.5), disc, select(which.lessThan(3.5), land, strand))));
  };

  const move = Fn(() => {
    const p = positions.element(instanceIndex);
    const v = velocities.element(instanceIndex);
    const a = chance(1).toVar();
    const b = chance(2).toVar();
    const c = chance(3).toVar();
    // Stragglers set off later, so one form pours into the next.
    const k = smoothstep(c.mul(0.55), c.mul(0.55).add(0.45), morph);
    const goal = mix(home(shapeFrom, a, b, c), home(shapeTo, a, b, c), k).toVar();
    const solo = joined.toVar();
    const turn = ahead.add(0.85).sub(since.mul(0.95));
    const broad = vec3(chance(14), chance(15), chance(16)).sub(0.5).mul(tune.x.mul(0.34).add(0.12));
    const ribbon = vec3(sin(turn).mul(2.15), tune.y.sub(0.45).mul(2.5).add(cos(turn).mul(0.5)), cos(turn).mul(2.15)).add(broad);
    goal.assign(mix(goal, ribbon, solo));
    p.assign(mix(p, goal.mul(1.3), fresh));
    v.assign(mix(v, vec3(0), fresh));

    const loose = u.drop.mul(0.92).oneMinus().mul(u.intensity.mul(0.35).add(0.65));
    const pull = goal.sub(p).mul(mix(loose.mul(24).add(1.2), 26, solo));
    const wind = swirl3(p.mul(0.55), u.flow.hand(0.4, SWIRL3_ROUND)).mul(u.mid.mul(1.5).add(u.drop.mul(7)).add(0.6));
    const r = length(p).max(0.05).toVar();
    const front = exp(square(r.sub(shock).div(0.4)).negate()).mul(shockPower);
    const push = p.div(r).mul(front.mul(chance(7).mul(chance(7)).mul(46).add(9))).mul(u.motion);
    const spin = cross(vec3(0, 1, 0), p).mul(u.drop.mul(1.6));
    // Every new note shakes the head of the ribbon out into sparks.
    const shaken = vec3(chance(17), chance(18), chance(19)).sub(0.5).mul(u.note).mul(exp(since.mul(-2.5))).mul(solo).mul(60);
    v.addAssign(pull.add(mix(wind.add(push).add(spin), shaken, solo)).mul(u.dt));
    v.mulAssign(exp(u.dt.mul(-4.2)));
    p.addAssign(v.mul(u.dt).mul(2.2));
    // Nothing may leave the stage, whatever the music does.
    const far = length(p);
    p.assign(select(far.lessThan(REACH), p, p.mul(float(REACH).div(max(far, 0.001)))));
  })().compute(count);

  const material = new SpriteNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending });
  const at = positions.toAttribute();
  const speed = length(velocities.toAttribute());
  const depth = cameraViewMatrix.mul(vec4(at, 1)).z.negate();
  // Out of focus, a point becomes a larger, fainter disc.
  const blur = abs(depth.sub(focus)).div(max(depth, 0.3)).mul(0.055);
  const pixel = depth.div(u.resolution.y).mul(1.1);
  const size = max(float(0.0085).add(chance(8).mul(0.006)).mul(quality === 'high' ? 1 : 1.6), pixel).add(blur.mul(chance(9).mul(0.6).add(0.4)));
  // A snare cuts the crowd into slices, which slide past each other for a moment and close again.
  const cut = floor(at.y.mul(2.6)).toVar();
  const slip = u.snare.mul(u.motion).mul(mod(cut, 2).mul(2).sub(1)).mul(0.34);
  material.positionNode = at.add(vec3(cos(ahead), 0, sin(ahead).negate()).mul(slip));
  material.scaleNode = vec2(size);
  const glint = pow(chance(10), 30).mul(u.hat).mul(pow(hash(instanceIndex.add(floor(u.clock.hand(18, 4096)).mul(31))), 3)).mul(30);
  const tone = min(speed.mul(0.1), 0.3).add(sin(length(at).mul(1.7).sub(u.flow.angle(0.6))).mul(0.17)).add(chance(11).mul(0.14)).add(0.42);
  const singing = joined.mul(strong).mul(exp(since.mul(-0.4)));
  const sharp = float(0.011).div(size);
  const energy = sharp.mul(sharp).mul(quality === 'high' ? 0.42 : 0.7).mul(u.level.mul(0.16).add(0.58)).mul(smoothstep(0.4, 1.4, depth));
  const disc = smoothstep(1, 0.55, length(uv().sub(0.5)).mul(2));
  // Pure red that comes and goes is the riskiest light there is, and kicks send the whole crowd through it. So the reds
  // lean toward crimson by just enough, and what is gold or paler stays as it is. For the same reason a kick moves the
  // crowd far more than it lights or colours it.
  const pure = mix(u.palette(tone), turnHue(u.palette(0.72), 2.2), singing.mul(1.6).min(1));
  const safe = vec3(pure.r, pure.g, max(pure.b, pure.r.mul(0.5).sub(pure.g)));
  material.colorNode = vec4(safe.mul(energy.mul(glint.add(1)).mul(singing.mul(0.5).add(1))).mul(disc), 1);
  material.opacityNode = float(1);

  const sprite = new Sprite(material);
  sprite.count = count;
  sprite.frustumCulled = false;
  const graph = new Graph();
  graph.backgroundNode = u.palette(smoothstep(0.75, 0, length(screenUV.sub(0.5))).mul(0.13)).mul(u.level.mul(0.4).add(0.6));
  graph.add(sprite);
  const camera = new PerspectiveCamera(50, 1, 0.1, 60);
  const target = new RenderTarget(2, 2, { type: HalfFloatType, depthBuffer: false });
  let phrase = -1;
  let orbit = 0;

  return {
    name: 'swarm',
    output: target.texture,
    update(m: MusicState, renderer: WebGPURenderer) {
      const now = m.phrase;
      if (now !== phrase && morph.value >= 1) {
        shapeTo.value = ((now % SHAPES) + SHAPES) % SHAPES;
        if (phrase < 0) shapeFrom.value = shapeTo.value;
        else morph.value = 0;
        phrase = now;
      }
      if (morph.value < 1) {
        morph.value = Math.min(1, morph.value + m.dt / 3.5);
        if (morph.value === 1) shapeFrom.value = shapeTo.value;
      }
      if (m.kick > 0.65 && shock.value > 0.9) {
        shock.value = 0;
        shockPower.value = m.kick * (0.35 + 0.65 * m.intensity);
      }
      shock.value += m.dt * 7;
      shockPower.value *= Math.exp(-m.dt * 2.5);

      orbit += m.dt * (0.07 + 0.1 * m.intensity) * u.motion.value;
      const distance = 5 - 0.9 * m.intensity + 0.9 * m.drop - 0.12 * m.beatPulse * u.motion.value;
      camera.position.set(Math.sin(orbit) * distance, 1.5 + Math.sin(orbit * 0.7) * 1.3, Math.cos(orbit) * distance);
      camera.lookAt(0, 0, 0);
      ahead.value = orbit % TAU;
      focus.value = distance - 0.6;

      renderer.compute(move);
      fresh.value = 0;
      renderer.setRenderTarget(target);
      renderer.render(graph, camera);
      renderer.setRenderTarget(null);
    },
    restart() {
      fresh.value = 1;
    },
    resize(width: number, height: number) {
      target.setSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    },
    dispose() {
      target.dispose();
      material.dispose();
      move.dispose();
      sprite.geometry.dispose();
      // three.js does not free these with the rest.
      for (const held of [positions, velocities]) held.value.dispose();
      graph.backgroundNode?.dispose();
    },
  };
};
