import { AdditiveBlending, HalfFloatType, PerspectiveCamera, RenderTarget, Scene as Graph, Sprite, SpriteNodeMaterial, type WebGPURenderer } from 'three/webgpu';
import { Fn, abs, atan, cos, cross, exp, float, floor, fract, hash, instanceIndex, instancedArray, length, max, min, mix, mod, pow, select, sin, smoothstep, sqrt, square, uniform, uv, varying, vec2, vec3, vec4, cameraViewMatrix, screenUV } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { turnHue } from '../render/colour';
import { SWIRL3_ROUND, swirl3 } from '../render/noise';
import type { Node } from '../render/tsl';
import { BeatEcho } from './echo';
import type { Scene, SceneFactory } from './scene';

const TAU = Math.PI * 2;
const SHAPES = 5;
const REACH = 9;

/** A cloud of light that keeps gathering into new forms, and is knocked apart by the kick. */
export const createSwarm: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const count = quality === 'high' ? 260_000 : 65_000;
  // Keep the singer's light in w. The four corners of a sprite can then
  // share the tune lookups the simulation already made for that particle.
  const positions = instancedArray(count, 'vec4');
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
  /** The cloud winds up as the rhythm falls away, then pours through a vortex at the drop. */
  const gather = uniform(0);
  const rotation = uniform(0);
  const vortex = smoothstep(0.06, 0.48, u.drop);

  /** Three steady random numbers for each particle. */
  const chance = (salt: number): Node => hash(instanceIndex.add(salt * 7919));

  /**
   * One in twenty leaves the crowd when somebody sings, and joins a ribbon that flies round it: as high as the tune,
   * as broad as it is loud, and as long as the last few seconds.
   */
  const echo = new BeatEcho();
  const part = chance(12).div(quality === 'high' ? 0.05 : 0.075);
  const soloist = part.lessThan(1);
  // Stable membership, so a spark never jumps between the lead and either
  // answer. Shorten only the answering tails to keep all reads within 4 s.
  const reply = select(part.lessThan(0.16), 2, select(part.lessThan(0.4), 1, 0));
  const split = reply.min(1).mul(echo.amount);
  const since = pow(chance(13), 1.25).mul(split.mul(-1.6).add(3.4));
  const age = since.add(reply.mul(echo.half));
  const tune = u.sungSmoothly(age);
  // The smooth history already spans syllable gaps. Two samples cover the
  // join without having to look up four separate moments for each particle.
  const strong = tune.x.add(u.sungSmoothly(age.add(0.16)).x).mul(0.5);
  const joined = select(soloist, smoothstep(0.06, 0.4, strong), 0);

  /** Where particle (a, b, c) belongs in each form. */
  const home = (which: Node, a: Node, b: Node, c: Node, disc: Node): Node => {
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
    const particle = positions.element(instanceIndex);
    const p = particle.xyz.toVar();
    const v = velocities.element(instanceIndex);
    const a = chance(1).toVar();
    const b = chance(2).toVar();
    const c = chance(3).toVar();
    // A spiral disc. Sound runs out along the arms. Use the same distance and strand
    // for the funnel and the spiral so each thread survives the turn.
    const stream = floor(a.mul(3)).mul(TAU / 3).toVar();
    const out = pow(b, 0.6).mul(3.7).add(0.15).toVar();
    const arm = stream.add(out.mul(1.52)).add(rotation).add(fract(a.mul(3)).sub(0.5).mul(c.mul(0.85).add(0.05))).toVar();
    const wave = u.heard(0.06, out.mul(0.32)).mul(0.9);
    const crest = sin(out.mul(2.6).sub(u.flow.angle(1.3))).mul(wave).mul(0.54);
    const height = crest.add(wave.mul(c.sub(0.35))).add(c.sub(0.5).mul(exp(out.negate())).mul(1.6));
    const disc = vec3(cos(arm).mul(out), height, sin(arm).mul(out)).toVar();
    // Stragglers set off later, so one form pours into the next.
    const k = smoothstep(c.mul(0.55), c.mul(0.55).add(0.45), morph);
    const goal = mix(home(shapeFrom, a, b, c, disc), home(shapeTo, a, b, c, disc), k).toVar();
    // Three plaited streams follow the melody in a breakdown.
    const turnAt = b.mul(TAU).add(rotation);
    const braid = turnAt.mul(3).add(stream).add(c.sub(0.5).mul(0.55)).toVar();
    const radius = cos(braid).mul(0.43).add(2.05).add(fract(a.mul(3)).mul(0.26));
    const hoop = vec3(cos(turnAt).mul(radius), sin(braid).mul(0.7).add(sin(turnAt.mul(2)).mul(u.pitch)), sin(turnAt).mul(radius));
    const thread = smoothstep(1, 1.12, c.add(gather.mul(0.7)));
    goal.assign(mix(goal, hoop, thread));
    const windup = arm.add(vortex.mul(out.mul(0.73).sub(2.5))).toVar();
    const rise = out.sub(2).mul(0.7).add(sin(windup.mul(2)).mul(0.42)).add(c.sub(0.5).mul(0.46));
    const funnel = vec3(cos(windup).mul(out), rise, sin(windup).mul(out));
    goal.assign(mix(goal, funnel, vortex));
    const solo = joined.toVar();
    const turn = ahead.add(0.85).sub(since.mul(0.95)).sub(reply.mul(echo.half).mul(0.45));
    const broad = vec3(chance(14), chance(15), chance(16)).sub(0.5).mul(tune.x.mul(0.34).add(0.12)).mul(echo.amount.mul(-0.3).add(1).sub(split.mul(0.42)));
    const heightOfNote = tune.y.sub(0.45).mul(2.5).add(cos(turn).mul(0.5));
    const offset = reply.mul(2).sub(3).mul(split).mul(u.motion).mul(0.42);
    const ribbon = vec3(sin(turn).mul(2.15), heightOfNote.add(offset), cos(turn).mul(2.15)).add(broad);
    goal.assign(mix(goal, ribbon, solo));
    p.assign(mix(p, goal.mul(1.3), fresh));
    v.assign(mix(v, vec3(0), fresh));

    const loose = u.drop.mul(0.38).oneMinus().mul(u.intensity.mul(0.35).add(0.65));
    const pull = goal.sub(p).mul(mix(loose.mul(24).add(1.2), 26, solo));
    const wind = swirl3(p.mul(0.55), u.flow.hand(0.4, SWIRL3_ROUND)).mul(u.mid.mul(1.35).add(u.drop.mul(2.2)).add(0.55));
    const r = length(p).max(0.05).toVar();
    const front = exp(square(r.sub(shock).div(0.4)).negate()).mul(shockPower);
    const push = p.div(r).mul(front.mul(chance(7).mul(chance(7)).mul(46).add(9))).mul(u.motion);
    // Fast near the eye and slow on the rim, so adjacent rings slide past each other.
    const spin = cross(p, vec3(0, 1, 0)).mul(vortex.mul(5.5).div(r.add(0.8))).mul(u.motion);
    // Every new note shakes the head of the ribbon out into sparks.
    const shaken = vec3(chance(17), chance(18), chance(19)).sub(0.5).mul(u.note).mul(split.oneMinus()).mul(exp(since.mul(-2.5))).mul(solo).mul(60);
    v.addAssign(pull.add(mix(wind.add(push).add(spin), shaken, solo)).mul(u.dt));
    v.mulAssign(exp(u.dt.mul(-4.2)));
    p.addAssign(v.mul(u.dt).mul(2.2));
    // Nothing may leave the stage, whatever the music does.
    const far = length(p);
    const bounded = select(far.lessThan(REACH), p, p.mul(float(REACH).div(max(far, 0.001))));
    particle.assign(vec4(bounded, solo.mul(strong).mul(exp(since.mul(-0.4)))));
  })().compute(count);

  const material = new SpriteNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending });
  const particle = positions.toAttribute();
  const at = particle.xyz;
  const velocity = velocities.toAttribute();
  const speed = length(velocity);
  const depth = cameraViewMatrix.mul(vec4(at, 1)).z.negate();
  // Out of focus, a point becomes a larger, fainter disc.
  const blur = abs(depth.sub(focus)).div(max(depth, 0.3)).mul(0.055);
  const pixel = depth.div(u.resolution.y).mul(1.1);
  const size = max(float(0.0085).add(chance(8).mul(0.006)).mul(quality === 'high' ? 1 : 1.6), pixel).add(blur.mul(chance(9).mul(0.6).add(0.4)));
  // A snare cuts the crowd into slices, which slide past each other for a moment and close again.
  const cut = floor(at.y.mul(2.6)).toVar();
  const slip = u.snare.mul(u.motion).mul(mod(cut, 2).mul(2).sub(1)).mul(0.34);
  material.positionNode = at.add(vec3(cos(ahead), 0, sin(ahead).negate()).mul(slip));
  // Stretch the fastest grains along their projected velocity, sharing their light along
  // the streak. A motionless grain remains a round point, including in a head-on view.
  const drift = cameraViewMatrix.mul(vec4(velocity, 0)).xy;
  const streak = length(drift).mul(0.024).mul(u.motion).min(size.mul(5));
  material.scaleNode = vec2(size.add(streak), size);
  material.rotationNode = atan(drift.y, drift.x.add(0.00001));
  const glint = pow(chance(10), 30).mul(u.hat).mul(pow(hash(instanceIndex.add(floor(u.clock.hand(18, 4096)).mul(31))), 3)).mul(30);
  const tone = min(speed.mul(0.07), 0.22).add(sin(length(at).mul(2.1).sub(u.flow.angle(0.9))).mul(0.21)).add(chance(11).mul(0.12)).add(0.48);
  const singing = particle.w;
  const sharp = float(0.011).div(size);
  const energy = sharp.mul(sharp).mul(quality === 'high' ? 0.42 : 0.7).mul(u.level.mul(0.16).add(0.58)).mul(smoothstep(0.4, 1.4, depth));
  const disc = smoothstep(1, 0.55, length(uv().sub(0.5)).mul(2));
  // Pure red that comes and goes is the riskiest light there is, and kicks send the whole crowd through it. So the reds
  // lean toward crimson by just enough, and what is gold or paler stays as it is. For the same reason a kick moves the
  // crowd far more than it lights or colours it.
  const silk = turnHue(u.palette(tone.add(0.08)), floor(chance(1).mul(3)).sub(1).mul(1.15));
  const colour = mix(u.palette(tone), silk, gather.max(vortex).mul(0.67).add(0.24));
  const lead = mix(turnHue(u.palette(0.72), 2.2), u.palette(0.98), echo.amount.mul(0.62));
  const thread = mix(lead, vec3(u.singer).mul(1.45), split);
  const pure = mix(colour, thread, singing.mul(1.6).min(1));
  const safe = vec3(pure.r, pure.g, max(pure.b, pure.r.mul(0.5).sub(pure.g)));
  const exposure = size.div(size.add(streak.mul(0.64)));
  const light = varying(safe.mul(energy.mul(glint.add(1)).mul(singing.mul(0.5).add(1))).mul(exposure));
  material.colorNode = vec4(light.mul(disc), 1);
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
  let lift = 0;

  return {
    name: 'swarm',
    exit: { kind: 'spiral', get angle() { return rotation.value - ahead.value; } },
    output: target.texture,
    update(m: MusicState, renderer: WebGPURenderer) {
      echo.update(m);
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
      shock.value = Math.min(REACH + 2, shock.value + m.dt * 7);
      shockPower.value *= Math.exp(-m.dt * 2.5);

      const quiet = Math.max(0, 1 - 2.2 * m.intensity - m.bass) * Math.min(1, 2 * m.level);
      gather.value += (quiet - gather.value) * (1 - Math.exp(-m.dt / 0.95));
      rotation.value = (rotation.value + m.dt * (0.21 + 0.34 * m.intensity + 1.15 * m.drop) * u.motion.value) % TAU;
      orbit += m.dt * (0.07 + 0.1 * m.intensity) * u.motion.value;
      lift += (m.drop - lift) * (1 - Math.exp(-m.dt / 0.24));
      const distance = 5.65 - 0.45 * m.intensity + 1.9 * lift - 0.12 * m.beatPulse * u.motion.value;
      const altitude = 2.1 + Math.sin(orbit * 0.7) * 1.1 + 3.2 * lift * u.motion.value;
      camera.position.set(Math.sin(orbit) * distance, altitude, Math.cos(orbit) * distance);
      camera.lookAt(0, 0, 0);
      ahead.value = orbit % TAU;
      focus.value = Math.hypot(distance, altitude) - 0.9;

      renderer.compute(move);
      fresh.value = 0;
      renderer.setRenderTarget(target);
      renderer.render(graph, camera);
      renderer.setRenderTarget(null);
    },
    restart() {
      echo.reset();
      fresh.value = 1;
      gather.value = 0;
      rotation.value = 0;
      shock.value = 0;
      shockPower.value = 0;
      lift = 0;
      phrase = -1;
      morph.value = 1;
    },
    resize(width: number, height: number) {
      target.setSize(width, height);
      camera.aspect = width / height;
      camera.zoom = Math.min(1, 0.25 + 0.61 * camera.aspect);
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
