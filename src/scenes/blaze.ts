import { AdditiveBlending, NodeMaterial, OrthographicCamera, QuadMesh, Scene as Graph, Sprite, SpriteNodeMaterial, Vector4, type WebGPURenderer } from 'three/webgpu';
import { Fn, abs, exp, float, fract, hash, instanceIndex, instancedArray, length, max, min, mix, pow, select, sin, smoothstep, square, uniform, uv, varying, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { turnHue } from '../render/colour';
import { Feedback, afterglow } from '../render/feedback';
import { Fluid } from '../render/fluid';
import { swirl2 } from '../render/noise';
import { Tide } from '../render/tide';
import type { Node } from '../render/tsl';
import { Notes } from './notes';
import type { Scene, SceneFactory } from './scene';

/** How much of the view, from the bottom, is the wet floor that mirrors the fire. */
const FLOOR = 0.15;
const JETS = 21;

/** Space the large puffs to avoid flicker. Faster kicks briefly feed the existing bass burners. */
export class Burners {
  private lastKick = 0;
  private kicks = 0;
  private puffAgo = 9;
  spot = 0.5;
  fuel = 0;
  boost = 0;

  step({ dt, kick, intensity }: Pick<MusicState, 'dt' | 'kick' | 'intensity'>, calm: number): void {
    this.puffAgo += dt;
    this.fuel *= Math.exp(-dt / 0.13);
    this.boost *= Math.exp(-dt / 0.09);
    if (kick > this.lastKick + 0.25) {
      const strength = kick * (0.25 + 0.75 * intensity) * calm;
      if (this.puffAgo > 0.55) {
        this.spot = 0.1 + 0.8 * ((this.kicks++ * 0.618034) % 1);
        this.puffAgo = 0;
        this.fuel = strength;
      } else {
        this.boost = Math.max(this.boost, strength);
      }
    }
    this.lastKick = kick;
  }
}

/**
 * A row of burners in the dark, each playing its own pitch, as in a Rubens tube. The fire is a real fluid: hot gas
 * swells, rises, curls and cools into smoke that the flames light from below. Kicks send up puffs of fuel, and a drop
 * sets off one great fireball.
 */
export const createBlaze: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const high = quality === 'high';
  const burners = new Burners();
  const fuel = uniform(0);
  const boost = uniform(0);
  const ball = uniform(0);
  const spot = uniform(0.5);
  /** The singer's flame: where along the row, how tall, how strong, and seconds since the last note. */
  const voice = uniform(new Vector4(0.5, 0, 0, 9));
  const drift = uniform(0);

  /** Low notes a quarter of the way in from each side, high ones in the middle and at the ends. */
  const pitchAt = (x: Node): Node => abs(fract(x.mul(2)).sub(0.5)).mul(2);
  // Both kinds of kick lift and light the same two bass regions, even when the larger puff wanders.
  const kickAt = (at: Node): Node => max(fuel, boost).mul(square(pitchAt(at.x).oneMinus())).mul(smoothstep(0.55, 0.94, at.y));
  const fire = new Fluid({
    // Red: heat. Green: smoke. Blue: heat times the pitch it came from, which decides its colour.
    uniforms: u, aspect: u.aspect, rows: high ? 192 : 120, dyeRows: high ? 640 : 360, sweeps: high ? 16 : 11, curl: 0.8, drag: 0.6, open: true,
    push: ({ at, dye }) => {
      const lift = dye.r.mul(-1.7).sub(dye.g.mul(0.12)).sub(dye.r.min(1).mul(kickAt(at)).mul(7));
      const p = at.mul(vec2(u.aspect, 1));
      const air = swirl2(p.mul(3.2).add(vec2(0, drift.mul(0.9))), drift).mul(u.high.mul(1.1).add(0.35)).mul(dye.r.min(1).add(0.08));
      const blast = p.sub(vec2(u.aspect.mul(0.5), 0.86));
      const burst = blast.div(length(blast).add(0.05)).mul(exp(length(blast).mul(-7))).mul(ball).mul(12);
      // Let the fire leave the pipe before the snare tears it into ribbons. At the pipe the sine always pushes right.
      const wind = smoothstep(0.02, 0.34, at.y.oneMinus()).mul(16).add(1.5);
      const shear = vec2(sin(at.y.mul(34)).mul(u.snare).mul(dye.r.min(1).add(0.1)).mul(wind), 0);
      return vec2(0, lift).add(air).add(burst).add(shear).mul(u.motion.mul(0.5).add(0.5));
    },
    swell: ({ dye }) => dye.r.sub(0.5).max(0).mul(0.9),
    paint: ({ at, dye }) => {
      const dt = u.dt;
      // Hot fire gives its heat away fast, and what is nearly out goes out for good: that is what gives flames edges.
      const grain = swirl2(vec2(at.x.mul(u.aspect).mul(13), at.y.mul(6).add(drift.mul(0.7))), drift.mul(1.4)).toVar();
      const cooled = dye.r.sub(dt.mul(dye.r.mul(grain.x.mul(0.9).add(0.95)).add(0.13))).max(0).toVar();
      const smoke = dye.g.add(dye.r.sub(cooled).mul(0.5)).mul(exp(dt.mul(-0.55))).toVar();
      const tone = dye.b.mul(cooled.div(max(dye.r, 1e-3))).toVar();
      const pitch = pitchAt(at.x).toVar();
      const loud = u.heard(pitch.mul(0.9), 0).mul(0.12).add(u.heardSoftly(pitch.mul(0.9), 0).mul(1.05)).toVar();
      const jet = pow(sin(at.x.mul(Math.PI * JETS)).abs(), 3).toVar();
      const mouth = exp(square(at.y.sub(0.975).div(0.022)).negate()).toVar();
      const sway = swirl2(vec2(at.x.mul(9), drift.mul(0.6)), drift).x.mul(0.5).add(0.75);
      const extra = square(pitch.oneMinus()).mul(boost).mul(2.2);
      const burn = mouth.mul(jet).mul(loud.mul(loud).mul(20).add(loud.mul(7)).add(3.2).add(extra)).mul(sway).toVar();
      // The larger puffs take turns along the row.
      const puff = at.sub(vec2(spot, 0.965)).mul(vec2(u.aspect, 1)).toVar();
      burn.addAssign(exp(square(puff.x.div(0.13)).add(square(puff.y.div(0.03))).negate()).mul(fuel).mul(4.5));
      const middle = at.sub(vec2(0.5, 0.97)).mul(vec2(u.aspect, 1)).toVar();
      // The singer is one flame by itself, as tall as the tune is high, that burns in another colour. Each note throws
      // a ring of fire off its tip.
      const own = at.sub(vec2(voice.x, 0.97)).mul(vec2(u.aspect, 1)).toVar();
      const tip = voice.y.toVar();
      const tall = own.y.negate().div(max(tip, 0.02)).toVar();
      const lit = exp(square(own.x.add(swirl2(vec2(tall.mul(3), drift), drift.mul(2)).x.mul(0.02).mul(tall)).div(tall.oneMinus().max(0).mul(0.02).add(0.008))).negate())
        .mul(smoothstep(1.05, 0.9, tall)).mul(smoothstep(-0.05, 0.02, tall)).mul(voice.z).toVar();
      const puffed = exp(square(length(own.add(vec2(0, tip))).sub(voice.w.mul(0.38)).div(0.016)).negate()).mul(exp(voice.w.mul(-7))).mul(voice.z).toVar();
      const song = lit.mul(7.5).add(puffed.mul(10)).toVar();
      const core = length(middle.add(vec2(0, 0.1))).toVar();
      burn.addAssign(smoothstep(0.23, 0.06, core).mul(ball).mul(9));
      // Fuel comes in gulps, not evenly, and each gulp is drawn out into a streak on its way up.
      burn.addAssign(song);
      const added = burn.mul(dt).mul(grain.y.mul(1.7).add(0.9).max(0.05)).toVar();
      const heat = min(cooled.add(added), 1.5).toVar();
      // Its heat is marked with a pitch that no other flame has.
      const mark = mix(mix(pitch, float(0.1), ball.min(1)), 3.4, song.div(burn.add(1e-3)).clamp(0, 1));
      return vec4(heat, smoke.min(1.5), min(tone.add(added.mul(mark)), heat.mul(3.4)), 1);
    },
  });

  const canvas = new Feedback();
  const fresh = uniform(1);
  const embers = high ? 320 : 220;
  const sparks = instancedArray(embers, 'vec4'); // where, how long it has left, and how bright it began
  const seed = uniform(0);
  const chance = (salt: number): Node => hash(instanceIndex.add(salt * 7919).add(seed.mul(131)));
  const settle = Fn(() => {
    const s = sparks.element(instanceIndex);
    const v = fire.flow.picture.peek(s.xy).xy;
    const own = swirl2(s.xy.mul(vec2(u.aspect, 1)).mul(9).add(hash(instanceIndex).mul(20)), drift.mul(2)).mul(0.22);
    const next = s.xy.add(v.mul(0.85).add(own).add(vec2(0, -0.05)).mul(u.dt).div(vec2(u.aspect, 1)));
    const left = s.z.sub(u.dt.mul(hash(instanceIndex.add(77)).mul(0.5).add(0.3)));
    // A new one starts where there is fire, and only as many as the music is worth.
    const x = chance(1).toVar();
    const born = u.heard(pitchAt(x).mul(0.9), 0).mul(0.55).add(ball.mul(0.6)).add(fuel.mul(0.2)).greaterThan(chance(2).mul(chance(3)).add(0.12));
    const start = vec4(mix(x, chance(4).mul(0.24).add(0.38), ball.min(1)), float(0.985).sub(chance(5).mul(ball.mul(0.2).add(0.05))), select(born, 1, -0.2), chance(6));
    s.assign(select(left.lessThanEqual(0).or(next.y.lessThan(0.01)), start, vec4(next, left, s.w)));
  })().compute(embers);

  const graph = new Graph();
  const camera = new OrthographicCamera(0, 1, 1, 0, -1, 1);
  const glint = new SpriteNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending });
  const s = sparks.toAttribute();
  glint.positionNode = vec3(s.x.mul(u.aspect), s.y.oneMinus().mul(1 - FLOOR).add(FLOOR), 0);
  const size = s.w.mul(s.w).mul(0.0022).add(0.0009);
  const least = float(0.8).div(u.resolution.y);
  glint.scaleNode = vec2(max(least, size).mul(2));
  // One too small to draw is drawn fainter instead, or a crowd of them would glitter.
  const faint = varying(square(size.div(max(least, size))));
  const life = varying(s.z);
  const round = smoothstep(1, 0.1, length(uv().sub(0.5)).mul(2));
  glint.colorNode = vec4(u.palette(life.mul(0.45).add(0.5)).mul(round).mul(smoothstep(0, 0.35, life)).mul(varying(s.w).mul(1.2).add(0.4)).mul(faint), 1);
  glint.opacityNode = float(1);
  const sprite = new Sprite(glint);
  sprite.count = embers;
  sprite.frustumCulled = false;
  graph.add(sprite);

  /** The fire as light, at a place in the fluid. */
  const flames = (at: Node): Node => {
    const f = fire.dye.picture.sample(at).toVar();
    const px = vec2(float(1.6).div(high ? 640 : 360).div(u.aspect), 0);
    const heat = f.r.toVar();
    const pitch = f.b.div(max(heat, 0.02)).toVar();
    // A flame is brightest in its skin, where it meets the air, and clearer inside.
    const skin = exp(square(heat.sub(0.16).div(0.09)).negate()).toVar();
    const tone = smoothstep(-0.25, 1.25, heat).mul(0.8).add(0.1).add(skin.mul(0.06)).min(0.86);
    const c = turnHue(u.palette(tone), pitch.sub(0.2).mul(0.55)).mul(pow(heat, 1.45).mul(u.drop.mul(1.1).add(0.8)).div(heat.mul(0.35).add(1)).add(skin.mul(0.15))).toVar();
    // Smoke, rounded by its own slope and lit from the fire below it.
    const side = fire.dye.picture.sample(at.add(px.mul(3))).g.sub(fire.dye.picture.sample(at.sub(px.mul(3))).g);
    const under = fire.dye.picture.sample(at.add(vec2(0, 0.035))).g.sub(f.g).negate().mul(2.2).add(0.45).clamp(0, 1.3);
    const near = exp(at.y.oneMinus().mul(-1.35)).mul(u.heardSoftly(pitchAt(at.x).mul(0.5), 0.12).mul(0.9).add(0.22));
    c.addAssign(u.palette(side.mul(0.5).add(0.32).clamp(0.12, 0.6)).mul(f.g.mul(1.1).min(1)).mul(under).mul(near).mul(0.8));
    return c;
  };

  const draw = new NodeMaterial();
  draw.fragmentNode = Fn(() => {
    const at = uv().toVar();
    const x = at.x;
    const line = 1 - FLOOR;
    const above = at.y.lessThan(line);
    const depth = at.y.sub(line).div(FLOOR).max(0).toVar();
    // The floor is wet: it mirrors the fire, drawn out downward and shaken more the nearer it is.
    const shake = sin(at.y.mul(420).div(depth.add(0.35)).add(drift.mul(3))).mul(0.0035).add(swirl2(vec2(x.mul(14), at.y.mul(60)), drift).x.mul(0.006)).mul(depth.add(0.25));
    const place = select(above, vec2(x, at.y.div(line)), vec2(x.add(shake), float(1).sub(depth.mul(0.62)).sub(abs(shake).mul(2))));
    const light = flames(place).toVar();
    // More fire behind this one: the same, turned round, further off and dimmer.
    const behind = vec2(place.x.oneMinus().sub(0.5).mul(0.78).add(0.47), place.y.oneMinus().mul(1.25).oneMinus());
    light.addAssign(flames(behind).mul(smoothstep(0, 0.1, behind.y)).mul(0.22));
    // Catch the lower folds on the attack, including in the wet floor. Leave gaps in the fire dark.
    const heat = fire.dye.picture.sample(place).r.toVar();
    const fold = smoothstep(0.04, 0.42, heat).mul(float(1).sub(smoothstep(0.55, 1.5, heat).mul(0.65)));
    light.addAssign(u.palette(float(0.83)).mul(fold).mul(kickAt(place)).mul(1.4));
    const wet = mix(float(0.62), float(0.22), depth);
    light.mulAssign(select(above, 1, wet));
    // Warm air and a dark wall behind, brighter where the fire below is loud.
    const height = at.y.div(line).oneMinus().max(0);
    const warm = u.heardSoftly(pitchAt(x).mul(0.6), height.mul(0.5));
    light.addAssign(u.palette(float(0.2).sub(height.mul(0.12))).mul(exp(height.mul(-1.8))).mul(warm.mul(0.4).add(0.12)).mul(select(above, 1, depth.oneMinus().mul(0.6))));
    // The pipe with its row of small mouths.
    const pipe = smoothstep(0.006, 0.003, abs(at.y.sub(line)));
    const mouth = pow(sin(x.mul(Math.PI * JETS)).abs(), 14);
    light.assign(mix(light, u.palette(mouth.mul(0.6).add(0.12)).mul(mouth.mul(1.1).add(0.12)), pipe));
    // The afterglow moves along with the fire, or anything quick would leave a row of copies behind. But where
    // the fire is broad and hot it lags a little, so that whole sheets of it do not flicker. The torn tongues stay sharp.
    const carried = fire.flow.picture.sample(place).xy.mul(mix(1, 0.5, smoothstep(0.35, 0.8, heat))).mul(u.dt).div(vec2(u.aspect, 1)).mul(vec2(1, select(above, line, 0)));
    return vec4(mix(canvas.picture.sample(at.sub(carried)).rgb, light.clamp(0, 8), fresh), 1);
  })() as Node;
  const quad = new QuadMesh(draw);

  const drifted = new Tide(900);
  let first = true;
  const notes = new Notes();
  let lastDrop = 0;
  let sinceDrop = 9;

  return {
    name: 'blaze',
    get output() { return canvas.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      const calm = u.motion.value;
      drift.value = drifted.move(m.dt * (0.5 + 0.9 * m.intensity) * calm);
      burners.step(m, calm);
      spot.value = burners.spot;
      fuel.value = burners.fuel;
      boost.value = burners.boost;
      sinceDrop = m.drop > lastDrop + 0.3 ? 0 : Math.min(9, sinceDrop + m.dt);
      lastDrop = m.drop;
      // Half a second of fuel, let in quickly and shut off slowly.
      ball.value = Math.exp(-((sinceDrop / 0.45) ** 2)) * (sinceDrop < 1.2 ? 1 : 0) * calm;
      notes.hear(m);
      const now = voice.value as Vector4;
      const quick = 1 - Math.exp(-m.dt / 0.18);
      const lead = Math.min(1, m.lead * 1.4) * (0.4 + 0.6 * calm);
      now.set(0.5 + 0.2 * Math.sin(drift.value * 0.11), now.y + ((0.14 + 0.66 * m.pitch) * lead - now.y) * quick, now.z + (lead - now.z) * quick, notes.ago);
      seed.value = (seed.value + 1) % 997;
      fire.step(renderer);
      renderer.compute(settle);
      fresh.value = first ? 1 : afterglow(m.dt, 0.12);
      first = false;
      canvas.advance(renderer, () => {
        quad.render(renderer);
        const clear = renderer.autoClear;
        renderer.autoClear = false;
        renderer.render(graph, camera);
        renderer.autoClear = clear;
      });
    },
    restart() {
      first = true;
      fire.restart();
    },
    resize(w: number, h: number) {
      canvas.fit(w, h, Math.round(h * (high ? 0.85 : 0.7)));
      fire.resize(w, h);
      camera.right = w / h;
      camera.updateProjectionMatrix();
    },
    dispose() {
      canvas.dispose();
      fire.dispose();
      draw.dispose();
      glint.dispose();
      settle.dispose();
      sparks.value.dispose();
    },
  };
};
