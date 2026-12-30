import { AdditiveBlending, HalfFloatType, NodeMaterial, PerspectiveCamera, QuadMesh, Scene as Graph, Sprite, SpriteNodeMaterial, Vector2, Vector3, type WebGPURenderer } from 'three/webgpu';
import { Fn, abs, atan, cameraViewMatrix, cos, dot, exp, float, floor, fract, hash, instanceIndex, instancedArray, length, max, min, mix, mod, pow, select, sin, smoothstep, sqrt, square, texture, uniform, uv, varying, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { cycle, turnHue } from '../render/colour';
import { Feedback, afterglow, pictureTarget } from '../render/feedback';
import { SWIRL2_ROUND, swirl2 } from '../render/noise';
import { Past } from '../render/past';
import type { Node } from '../render/tsl';
import { Snares } from './drums';
import { COLUMNS, Eruption, GRAVITY, Pressure, Programme, RINGS, flightOf, speedTo, tuneTop } from './jets';
import type { Scene, SceneFactory } from './scene';
import { Notes } from './singer';

const TAU = Math.PI * 2;
/** The pool reaches this far each way. */
const POOL = 5.6;
/** How fast ripples run. */
const WAVES = 2;
/** The longest any water is followed, from the nozzle to the end of its splash. */
const LIFE = 4;
/** Seconds the shutter is open, as it were. */
const SHUTTER = 0.034;
/** Seconds that the geyser gushes. */
const GUSH = 1.1;
/** Seconds over which a frame melts into those before. */
const MELT = 0.075;
const [PATTERN, SHAPE, LEAN, SINGER] = [0, 1, 2, 3].map((i) => RINGS.length + i);

/**
 * A fountain that plays the song. Every ring of jets stands for a part of the sound, low in the middle and high at the
 * rim. Water that has left a jet is on its own: how it flies was settled by the pressure at that moment, so every sound
 * is seen going up, turning over and coming down into a real pool. The singer is the jet in the middle.
 */
export const createCascade: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const high = quality === 'high';
  const drops = high ? 30_000 : 13_000;
  const past = new Past(COLUMNS);
  /** -1 while the mirror image is drawn. */
  const side = uniform(1);
  /** How strongly the singer sings, eased, and how high the jet stands. */
  const sings = uniform(0);
  const top = uniform(2.5);
  /** Seconds since the last drop. */
  const erupted = uniform(9);
  const power = uniform(0);
  const bearing = uniform(0);
  /** The singer's colour, which follows the tune more slowly than the jet does. */
  const hue = uniform(0.4);
  /** Every note sends a ring of the singer's light out over the pool: how far it has got, and how much of it is left. */
  const called = uniform(new Vector2(0, 0));
  const ringed = (r: Node): Node => exp(square(r.sub(called.x).div(called.x.mul(0.16).add(0.38))).negate()).mul(called.y);
  /** A snare is a gust: all the water in the air leans to one side, the higher the further, and swings back. */
  const gust = uniform(new Vector2());
  const chance = (salt: number, of: Node = instanceIndex): Node => hash(of.add(salt * 7919));
  // The same air carries the spray and the haze behind the fountain.
  const breeze = u.clock.hand(0.35, SWIRL2_ROUND);

  const byRing = (value: (ring: number) => number, ring: Node): Node =>
    RINGS.reduceRight<Node>((rest, _, i) => (i === RINGS.length - 1 ? float(value(i)) : select(ring.lessThan(i + 0.5), value(i), rest)), float(0));

  /** The colour of the lamp under each ring, and how bright it is. */
  const lampColour = (ring: Node): Node => turnHue(cycle(u, ring.mul(0.115).add(u.flow.turns(0.012))), ring.sub(2.5).mul(0.16));
  const lamp = (ring: Node): Node => u.heardSoftly(ring.mul(0.15).add(0.03), 0).mul(0.75).add(0.3);
  const voice = (): Node => u.dye(hue);
  const LIGHT = vec3(0.2126, 0.7152, 0.0722);
  /** The same light in the singer's colour. No brighter and no darker, or every note would flash over half the picture. */
  const dyed = (colour: Node, amount: Node): Node => {
    const own = voice().add(0.03).toVar();
    return mix(colour, own.mul(dot(colour, LIGHT).div(dot(own, LIGHT))).min(6), amount);
  };

  /**
   * Where a drop of the jets is, and in w whether it is there at all: 1 on its flight, less as it splashes.
   * `share` says which ring it belongs to.
   */
  const ofJets = (index: Node, share: Node) => {
    let before = 0;
    const edges = RINGS.map((r) => (before += r.share));
    const ring = edges.reduceRight<Node>((rest, edge, i) => (i === RINGS.length - 1 ? float(i) : select(share.lessThan(edge), i, rest)), float(0)).toVar();
    // Low rings land sooner, and so begin again sooner.
    const life = byRing((i) => Math.min(LIFE, flightOf(speedTo(RINGS[i].top * 1.25)) + 0.45), ring).toVar();
    const phase = RINGS.reduceRight<Node>((rest, r, i) => {
      const turns = u.clock.turns(1 / Math.min(LIFE, flightOf(speedTo(r.top * 1.25)) + 0.45));
      return i === RINGS.length - 1 ? turns : select(ring.lessThan(i + 0.5), turns, rest);
    }, float(0));
    const age = fract(phase.add(chance(1, index))).mul(life).toVar();
    const turn = past.at(PATTERN, age).toVar(); // cosine and sine of how far it had turned, arms, lag
    const shape = past.at(SHAPE, age).toVar(); // fan, petals, depth, sway
    const more = past.at(LEAN, age).toVar(); // lean, mirrored
    const arms = select(turn.z.lessThan(0.5), byRing((i) => RINGS[i].jets, ring), floor(turn.z.add(0.5))).toVar();
    const arm = floor(chance(2, index).mul(arms)).toVar();
    const way = mix(1, mod(arm, 2).mul(-2).add(1), more.y);
    const spun = atan(turn.y, turn.x).toVar();
    const angle = arm.div(arms).mul(TAU).add(spun.mul(way)).add(ring.mul(turn.w).mul(way))
      .add(chance(3, index).sub(0.5).mul(shape.x).mul(TAU / 2).mul(select(ring.lessThan(0.5), 0.4, 1)))
      .add(sin(ring.mul(1.1).sub(u.clock.angle(1.9)).add(age.mul(1.9))).mul(shape.w).mul(ring.mul(0.2))).toVar();
    const petals = floor(shape.y.add(0.5));
    // The innermost ring plays always, whatever the pattern: the bass goes through it.
    const gate = mix(1, smoothstep(-0.35, 0.75, cos(angle.mul(petals).sub(spun.mul(petals).mul(2)))), shape.z.mul(smoothstep(0.2, 1, ring)));
    const speed = past.at(ring, age).x.mul(sqrt(gate.max(0.02))).mul(chance(4, index).mul(0.09).add(0.93)).toVar();
    const out = vec2(cos(angle), sin(angle)).toVar();
    const sideways = vec2(chance(5, index), chance(6, index)).sub(0.5).mul(chance(7, index)).mul(0.075).add(out.mul(more.x)).mul(speed);
    const start = out.mul(byRing((i) => RINGS[i].radius, ring));
    // Between the upright jets, ten curved streams carry the sound out to the rim.
    // Work from the angle and pressure at launch, so each arc holds its shape in flight.
    const arch = chance(12, index).lessThan(0.32);
    const nozzle = floor(chance(2, index).mul(10)).mul(TAU / 10).add(spun).add(chance(3, index).sub(0.5).mul(0.04));
    const wayOut = vec2(cos(nozzle), sin(nozzle)).toVar();
    const lift = speed.mul(0.48).add(1.85).min(life.sub(0.25).mul(GRAVITY / 2));
    return {
      ring, age, index, speed: select(arch, lift, speed),
      start: select(arch, wayOut.mul(0.68), start),
      sideways: select(arch, wayOut.mul(chance(5, index).mul(0.18).add(1.86)), sideways),
    };
  };

  type Water = ReturnType<typeof ofJets>;
  /** The singer's own: straight up in the middle, and at the top it opens like an umbrella and falls through all the rest. */
  const ofSinger = (index: Node): Water => {
    const age = fract(u.clock.turns(1 / 3.4).add(chance(1, index))).mul(3.4).toVar();
    const then = past.at(SINGER, age).toVar(); // strength, height
    const way = chance(2, index).mul(TAU).toVar();
    const out = vec2(cos(way), sin(way)).toVar();
    const there = smoothstep(0.02, 0.1, then.x.sub(chance(3, index).mul(0.55)));
    // What is on its way up is lifted by the voice of this moment, or the tune would be seen only when it is over.
    const rises = smoothstep(0.62, 0.42, age.mul(GRAVITY).div(sqrt(then.y.mul(2 * GRAVITY)).max(0.1)).mul(0.5));
    const height = mix(then.y, top, rises.mul(0.85));
    const speed = sqrt(height.mul(2 * GRAVITY)).mul(there).mul(chance(4, index).mul(0.05).add(0.96)).toVar();
    const opens = smoothstep(0.6, 1.15, age.mul(GRAVITY).div(speed.max(0.1))).mul(chance(5, index).mul(0.55).add(0.35));
    return { ring: float(0), age, speed, start: out.mul(chance(6, index).mul(sings.mul(0.07).add(0.02))), sideways: out.mul(opens.mul(then.x.mul(0.8).add(0.65)).add(chance(7, index).mul(0.02))), index };
  };

  /** At a drop, a white column with a crown of twelve jets. The outer jets launch in
   * sequence, and land further out when the bass hits harder. */
  const ofGeyser = (index: Node): Water => {
    const crown = chance(12, index).lessThan(0.62);
    const jet = floor(chance(2, index).mul(12));
    const wait = chance(1, index).mul(GUSH).add(select(crown, jet.mul(0.024), 0)).toVar();
    const age = select(erupted.greaterThan(wait), erupted.sub(wait), 9).toVar();
    const angle = jet.mul(TAU / 12).add(bearing).add(chance(3, index).sub(0.5).mul(0.075));
    const way = select(crown, angle, chance(2, index).mul(TAU));
    const out = vec2(cos(way), sin(way)).toVar();
    const strong = wait.mul(-0.3 / GUSH).add(1).mul(chance(4, index).mul(0.22).add(0.8));
    const column = strong.mul(speedTo(5.35)).mul(power.mul(0.15).add(0.85));
    const arch = wait.mul(-0.52).add(4.6).add(power.mul(1.2)).add(chance(4, index).mul(0.28));
    const spread = power.mul(0.46).add(1.18).add(chance(5, index).mul(0.18));
    return {
      ring: float(0), age, index, speed: select(crown, arch, column).toVar(),
      start: out.mul(select(crown, 0.55, chance(3, index).mul(0.18))),
      sideways: out.mul(select(crown, spread, chance(5, index).mul(0.88))),
    };
  };

  /** Where it is at an age: on its flight, and then in a small splash of its own. */
  const along = ({ speed, start, sideways, index }: Water, age: Node) => {
    const lands = speed.mul(2 / GRAVITY).toVar();
    const flies = min(age, lands);
    const after = max(age.sub(lands), 0).toVar();
    const hop = chance(8, index).mul(0.9).add(0.25).mul(speed.mul(0.09).add(0.45));
    const off = chance(9, index).mul(TAU);
    const y = speed.mul(flies).sub(flies.mul(flies).mul(GRAVITY / 2)).max(0).add(hop.mul(after).sub(after.mul(after).mul(GRAVITY / 2)).max(0));
    const ground = start.add(sideways.mul(flies)).add(vec2(cos(off), sin(off)).mul(after).mul(hop).mul(0.6)).add(gust.mul(y));
    const alive = select(after.greaterThan(hop.mul(2 / GRAVITY)), 0, select(after.greaterThan(0), 0.55, 1));
    return { at: vec3(ground.x, y, ground.y), alive, lands };
  };

  /** The lamps stand under the water, so it is brightest low down, and what is near the singer takes the singer's colour. */
  const lit = (at: Node, water: Water): Node => {
    const own = lampColour(water.ring).mul(lamp(water.ring)).mul(exp(at.y.mul(-0.5)).mul(1.7).add(0.3));
    const ring = ringed(length(at.xz)).toVar();
    const near = exp(dot(at.xz, at.xz).mul(-0.42)).mul(sings).mul(0.8).max(ring.min(1));
    const rim = turnHue(u.palette(0.64), water.ring.mul(0.28).add(1.4));
    const arc = smoothstep(0.04, 0.48, at.y).mul(chance(12, water.index).lessThan(0.32).select(1, 0));
    return mix(dyed(own, near), rim, arc).add(u.palette(0.96).mul(pow(chance(11, water.index), 10)).mul(u.high.mul(0.6).add(0.4)));
  };
  const litBySinger = (at: Node, { index }: Water): Node =>
    voice().mul(exp(at.y.mul(-0.12)).mul(0.9).add(0.35)).add(u.palette(0.97).mul(pow(chance(11, index), 10)).mul(0.9));

  const additive = () => new SpriteNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending });
  const sprite = (material: SpriteNodeMaterial, count: number): Sprite => {
    const s = new Sprite(material);
    s.count = count;
    s.frustumCulled = false;
    return s;
  };

  /** Many drops. Where each is gets worked out once a frame, for the picture, its mirror image and the pool. */
  const shower = (count: number, water: Water, thick: number, amount: number, tint: (at: Node, water: Water) => Node, dent: number) => {
    const [here, was, light, lands] = Array.from({ length: 4 }, () => instancedArray(count, 'vec4'));
    const follow = Fn(() => {
      const now = along(water, water.age);
      const at = now.at.toVar();
      const since = water.age.sub(now.lands);
      const landing = since.greaterThan(0).and(since.lessThan(0.034)).and(water.speed.greaterThan(0.6));
      here.element(instanceIndex).assign(vec4(at, now.alive));
      was.element(instanceIndex).assign(vec4(along(water, water.age.sub(SHUTTER).max(0)).at, chance(10)));
      light.element(instanceIndex).assign(vec4(tint(at, water).mul(now.alive).mul(amount), 1));
      lands.element(instanceIndex).assign(vec4(along(water, now.lands).at.xz, water.speed, landing.select(1, 0)));
    })().compute(count);

    // Drawn as an open shutter sees them: as streaks along their way.
    const streaks = additive();
    const [a, b] = [here.toAttribute(), was.toAttribute()];
    const flip = vec3(1, side, 1);
    const [seen, before] = [cameraViewMatrix.mul(vec4(a.xyz.mul(flip), 1)).toVar(), cameraViewMatrix.mul(vec4(b.xyz.mul(flip), 1)).toVar()];
    const deep = seen.z.negate().max(0.3).toVar();
    const trail = seen.xy.sub(before.xy.mul(deep).div(before.z.negate().max(0.3))).toVar();
    // Fine beads at the back, larger glints in front of the central column.
    const wide = b.w.mul(0.9).add(0.55).mul(thick).mul(smoothstep(12, 4, deep).mul(0.65).add(0.68)).toVar();
    const drawn = max(wide, deep.div(u.resolution.y).mul(1.1)).toVar();
    streaks.positionNode = a.xyz.add(b.xyz).mul(0.5).mul(flip);
    streaks.scaleNode = vec2(length(trail).add(drawn), drawn).mul(a.w.greaterThan(0).select(1, 0));
    streaks.rotationNode = atan(trail.y, trail.x);
    // One too small to draw is drawn fainter instead, and one drawn out to a streak spreads its light along it.
    const faint = square(wide.div(drawn)).mul(wide.div(length(trail).mul(0.2).add(wide)));
    const p = uv().sub(0.5).mul(2);
    streaks.colorNode = vec4(varying(light.toAttribute().rgb.mul(faint)).mul(smoothstep(1, 0.1, abs(p.x))).mul(smoothstep(1, 0, abs(p.y))), 1);

    // On the pool, every third drop knocks the water up a little at the moment it lands. (A dent would be cut off: light cannot be negative.)
    const dents = additive();
    const spot = lands.toAttribute();
    dents.positionNode = vec3(spot.x, spot.y.negate(), 0);
    dents.scaleNode = vec2(0.17).mul(spot.w);
    dents.colorNode = vec4(0, square(max(length(uv().sub(0.5)).mul(2).oneMinus(), 0)).mul(varying(spot.z)).mul(dent), 0, 1);
    return {
      follow, drawn: sprite(streaks, count), dented: sprite(dents, Math.round(count / 3)),
      dispose() {
        for (const held of [follow, streaks, dents]) held.dispose();
        for (const held of [here, was, light, lands]) held.value.dispose(); // three.js does not free these with the rest
      },
    };
  };
  const jets = shower(drops, ofJets(instanceIndex, chance(0)), 0.017, high ? 2.3 : 4, lit, high ? 0.16 : 0.32);
  const singer = shower(high ? 13_000 : 5500, ofSinger(instanceIndex), 0.018, high ? 2.6 : 4.4, litBySinger, high ? 0.2 : 0.4);

  const plume = (at: Node, { index }: Water): Node => {
    const edge = smoothstep(0.25, 3.3, at.y);
    const rim = mix(turnHue(u.palette(0.65), 1.7), u.palette(0.87), edge);
    const column = mix(lampColour(float(1)), u.palette(0.98), chance(9, index).mul(0.52).add(0.3));
    return select(chance(12, index).lessThan(0.62), rim, column).mul(edge.mul(0.96).add(0.37));
  };
  const geyser = shower(high ? 14_000 : 7000, ofGeyser(instanceIndex), 0.021, high ? 1.85 : 3.2, plume, high ? 0.13 : 0.26);

  /** Spray too fine to see each drop of: large, soft and faint, and it hangs a little behind the water it came from. */
  const spray = (count: number, water: Water, amount: number, tint: (at: Node, water: Water) => Node) => {
    const material = additive();
    const at = along(water, water.age.mul(0.9)).at.toVar();
    // Let the lit mist drift away from the jets, breaking up in the wind as it rises.
    const wind = swirl2(at.xz.mul(0.65), breeze).mul(water.age).mul(u.motion);
    material.positionNode = at.add(vec3(wind.x.mul(0.4), water.age.mul(0.16), wind.y.mul(0.4))).mul(vec3(1, side, 1));
    material.scaleNode = vec2(1.3, 0.75).mul(water.age.mul(0.5).add(0.25));
    const soft = max(length(uv().sub(0.5)).mul(2).oneMinus(), 0);
    const thick = exp(at.y.mul(-0.45)).mul(1.5).mul(smoothstep(0, 0.5, water.age)).mul(smoothstep(2.8, 0.9, water.age)).mul(water.speed.mul(0.1)).mul(amount);
    const light = mix(tint(at, water), u.palette(0.52), 0.46);
    material.colorNode = vec4(varying(light.mul(thick)).mul(square(soft)), 1);
    return { drawn: sprite(material, count), dispose: () => material.dispose() };
  };
  const mist = spray(high ? 420 : 240, ofJets(instanceIndex, chance(0).mul(0.8)), high ? 0.085 : 0.15, lit);
  const veil = spray(high ? 200 : 120, ofSinger(instanceIndex), high ? 0.1 : 0.17, litBySinger);
  const cloud = spray(high ? 260 : 160, ofGeyser(instanceIndex), high ? 0.15 : 0.24, plume);

  const graph = new Graph();
  graph.add(mist.drawn, veil.drawn, cloud.drawn, jets.drawn, singer.drawn, geyser.drawn);
  const falls = new Graph();
  falls.add(jets.dented, singer.dented, geyser.dented);

  // The pool: a sheet of water that drops fall on. Red is how high it stands, green how fast it rises.
  const cells = high ? 320 : 224;
  const pool = new Feedback({ type: HalfFloatType });
  pool.fit(cells, cells, cells);
  const fresh = uniform(1);
  const step = uniform(1 / 120);
  const heave = uniform(0);
  const ripple = new NodeMaterial();
  ripple.fragmentNode = Fn(() => {
    const at = uv();
    const e = 1 / cells;
    const here = pool.picture.sample(at).toVar();
    const round = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, y]) => pool.picture.sample(at.add(vec2(x * e, y * e))).x).reduce((a, b) => a.add(b)).toVar();
    const pull = round.sub(here.x.mul(4)).mul(square(float((WAVES * cells) / (POOL * 2))));
    const speed = here.y.add(pull.mul(step)).mul(exp(step.mul(-1.1))).toVar();
    // A note is a push from below the middle, and runs out as a wave.
    speed.addAssign(exp(square(length(at.sub(0.5)).mul(POOL * 2 / 0.4)).negate()).mul(heave));
    const height = here.x.add(speed.mul(step)).add(round.sub(here.x.mul(4)).mul(0.012));
    const shore = smoothstep(0.5, 0.42, length(at.sub(0.5)));
    return vec4(vec2(height, speed).clamp(-4, 4).mul(mix(0.94, 1, shore)).mul(exp(step.mul(-0.35))).mul(fresh.oneMinus()), 0, 1);
  })() as Node;
  const rippleQuad = new QuadMesh(ripple);
  // What falls into it is seen from straight above.
  const above = new PerspectiveCamera(90, 1, 0.1, 100);
  above.position.z = POOL; // at a right angle, it sees the pool from edge to edge
  above.updateMatrixWorld();

  const mirror = new Feedback();
  const canvas = new Feedback();
  const eye = uniform(new Vector3());
  const [right, up, ahead] = [uniform(new Vector3()), uniform(new Vector3()), uniform(new Vector3())];
  const zoom = uniform(1);
  const draw = new NodeMaterial();
  draw.fragmentNode = Fn(() => {
    const at = uv().toVar();
    const p = vec2(at.x.sub(0.5).mul(2).mul(u.aspect), at.y.sub(0.5).mul(-2)).mul(zoom);
    const ray = ahead.add(right.mul(p.x)).add(up.mul(p.y)).toVar();
    ray.assign(ray.div(length(ray)));
    const bass = u.heardSoftly(0.05, 0).toVar();
    // Night, with the light of the fountain hanging in the damp air.
    const glow = exp(length(p.sub(vec2(0, -0.12)).mul(vec2(0.8, 1.2))).mul(-3.4)).toVar();
    const damp = swirl2(p.mul(2.2), breeze).x.mul(0.22).add(1);
    const night = u.palette(glow.mul(0.3).add(0.05)).mul(glow.mul(bass.mul(0.5).add(0.4)).mul(damp).mul(0.42).add(0.03)).toVar();
    night.assign(dyed(night, sings.mul(0.6)));
    const far = eye.y.negate().div(min(ray.y, -0.004)).toVar();
    const ground = eye.xz.add(ray.xz.mul(far)).toVar();
    const spot = ground.div(POOL * 2).add(0.5).toVar();
    const wet = smoothstep(POOL, POOL * 0.8, length(ground)).toVar();
    const e = 1.5 / cells;
    const rise = (x: number, y: number): Node => pool.picture.peek(spot.add(vec2(x * e, y * e))).x;
    const [w0, w1, w2, w3, middle] = [rise(1, 0).toVar(), rise(-1, 0).toVar(), rise(0, 1).toVar(), rise(0, -1).toVar(), rise(0, 0).toVar()];
    const slope = vec2(w0.sub(w1), w2.sub(w3)).mul((cells / 3) / (POOL * 2)).mul(wet).toVar();
    // Ripples bend what is mirrored, mostly up and down as seen from so low.
    const across = dot(slope, right.xz);
    const toward = dot(slope, ahead.xz);
    const bent = at.add(vec2(across.mul(0.22).div(u.aspect), toward.mul(0.45)).clamp(-0.11, 0.11)).toVar();
    const fresnel = pow(ray.y.abs().oneMinus().clamp(0, 1), 3).mul(0.62).add(0.22);
    const sees = mirror.picture.sample(vec2(bent.x, bent.y)).rgb.add(mirror.picture.sample(bent.add(vec2(0, 0.012))).rgb).mul(0.5);
    // Each lamp lights the water round its ring, drawn into bright threads where the ripples act as lenses.
    const lens = w0.add(w1).add(w2).add(w3).sub(middle.mul(4)).mul(-26).add(1).clamp(0.15, 4);
    const under = vec3(0).toVar();
    const r = length(ground).toVar();
    RINGS.forEach((ring, i) => {
      const off = r.sub(ring.radius).div(0.3 + 0.05 * i);
      under.addAssign(lampColour(float(i)).mul(lamp(float(i))).mul(exp(off.mul(off).negate())).mul(0.42));
    });
    under.assign(dyed(under, ringed(r).mul(1.6).max(sings.mul(exp(r.mul(-0.6)))).min(0.95)));
    // A crest of light runs out under the arches, catching the actual ripples on the way.
    const crest = r.sub(erupted.mul(WAVES)).toVar();
    const sheen = exp(square(crest.div(0.14)).negate()).add(exp(square(crest.div(0.58)).negate()).mul(0.28));
    under.addAssign(u.palette(0.76).mul(sheen).mul(power).mul(0.85));
    const floorLight = night.mul(0.35).add(sees.mul(fresnel)).add(under.mul(lens).mul(wet)).toVar();
    floorLight.assign(mix(night.mul(0.8), floorLight, exp(far.sub(8).max(0).mul(-0.16))));
    const horizon = smoothstep(0.004, -0.012, ray.y);
    return vec4(mix(night, floorLight, horizon), 1);
  })() as Node;
  const drawQuad = new QuadMesh(draw);
  // Single drops glitter. Each frame melts into the last few, which turns them into threads of water.
  const sharp = pictureTarget();
  const share = uniform(1);
  const melt = new NodeMaterial();
  melt.fragmentNode = Fn(() => vec4(mix(canvas.picture.sample(uv()).rgb, (texture(sharp.texture) as Node).sample(uv()).rgb.min(6), share), 1))() as Node;
  const meltQuad = new QuadMesh(melt);

  const camera = new PerspectiveCamera(40, 1, 0.1, 60);
  const pressure = new Pressure();
  const programme = new Programme();
  const snares = new Snares();
  const notes = new Notes();
  const record = new Float32Array(COLUMNS * 4);
  let orbit = 0;
  let first = true;
  let eruption = new Eruption();

  return {
    name: 'cascade',
    get output() { return canvas.texture; },
    get exit() {
      // The foot of the center jet, not the point the camera looks at.
      const foot = new Vector3().project(camera);
      return { kind: 'ring' as const, y: (1 - foot.y) / 2, squash: camera.position.y / camera.position.length() };
    },
    update(m: MusicState, renderer: WebGPURenderer, _exitProgress, phase) {
      const calm = u.motion.value;
      pressure.step(m);
      programme.step(m, calm);
      const { pattern, turned } = programme;
      const strong = Math.min(1, m.lead * 1.5);
      sings.value += (strong - sings.value) * (1 - Math.exp(-m.dt * (strong > sings.value ? 14 : 1.8)));
      hue.value += (m.pitch * 0.9 + 0.1 - hue.value) * (1 - Math.exp(-m.dt * 3));
      top.value += (tuneTop(m.pitch) - top.value) * (1 - Math.exp(-m.dt * 12));
      const begins = notes.begins(m);
      if (begins) called.value.set(0.25, strong * (0.4 + 0.6 * calm));
      else called.value.set(called.value.x + m.dt * 7.5, called.value.y * Math.exp(-m.dt * 2.6));
      if (called.value.y < 1e-3) called.value.set(0, 0);
      heave.value = begins ? 2.4 * strong * calm : 0;
      // While somebody sings, the other jets bow.
      const bow = 1 - 0.3 * sings.value;
      pressure.speeds.forEach((speed, ring) => { record[ring * 4] = speed * bow; });
      record.set([Math.cos(turned), Math.sin(turned), pattern.arms, pattern.lag], PATTERN * 4);
      record.set([pattern.fan, pattern.petals, pattern.depth, pattern.sway * calm], SHAPE * 4);
      record.set([pattern.lean, pattern.mirrored ? 1 : 0, 0, 0], LEAN * 4);
      record.set([strong, top.value, 0, 0], SINGER * 4);
      if (first) past.fill(record);
      else past.add(record, m.dt);

      // Close to the water, and further back and lower when the geyser goes up.
      orbit += m.dt * (0.05 + 0.07 * m.intensity) * calm;
      eruption.step(m, turned);
      erupted.value = eruption.age;
      power.value = eruption.power;
      bearing.value = eruption.angle;
      const raised = eruption.lift;
      const distance = 8.2 - 0.5 * m.intensity + 2.3 * raised;
      const tall = 2.15 + 0.7 * Math.sin(orbit * 0.9) - 0.55 * raised * calm;
      camera.position.set(Math.sin(orbit) * distance, tall, Math.cos(orbit) * distance);
      camera.lookAt(0, 1.4 + 0.95 * raised, 0);
      camera.updateMatrixWorld();
      eye.value.copy(camera.position);
      const back = new Vector3();
      camera.matrixWorld.extractBasis(right.value, up.value, back);
      ahead.value.copy(back).negate();
      snares.strikes(m);
      gust.value.set(right.value.x, right.value.z).multiplyScalar(snares.jolt * 0.2 * calm);
      zoom.value = Math.tan((camera.fov * Math.PI) / 360) / camera.zoom;

      renderer.compute(jets.follow);
      renderer.compute(singer.follow);
      // Compile the spray and its reflection offscreen without triggering a drop or moving the camera.
      const showGeyser = phase === 'rehearsal' || erupted.value < LIFE + 1;
      if (showGeyser) renderer.compute(geyser.follow);
      for (const part of [geyser.drawn, geyser.dented, cloud.drawn]) part.visible = showGeyser;
      const clear = renderer.autoClear;
      step.value = Math.min(m.dt, 1 / 45) / 2;
      fresh.value = first ? 1 : 0;
      for (let i = 0; i < 2; i++) {
        pool.advance(renderer, () => {
          rippleQuad.render(renderer);
          if (i) return;
          renderer.autoClear = false;
          renderer.render(falls, above);
          renderer.autoClear = clear;
        });
      }
      share.value = first ? 1 : afterglow(m.dt, MELT);
      first = false;
      mirror.advance(renderer, () => {
        side.value = -1;
        renderer.render(graph, camera);
        side.value = 1;
      });
      renderer.setRenderTarget(sharp);
      drawQuad.render(renderer);
      renderer.autoClear = false;
      renderer.render(graph, camera);
      renderer.autoClear = clear;
      renderer.setRenderTarget(null);
      canvas.advance(renderer, () => meltQuad.render(renderer));
    },
    restart() {
      first = true;
      eruption = new Eruption();
      erupted.value = 9;
    },
    resize(width: number, height: number) {
      canvas.fit(width, height, height);
      sharp.setSize(width, height);
      mirror.fit(width, height, Math.round(height * 0.5));
      camera.aspect = width / height;
      camera.zoom = Math.min(1, 0.38 + 0.54 * camera.aspect);
      camera.updateProjectionMatrix();
    },
    dispose() {
      for (const held of [canvas, sharp, melt, mirror, pool, past, draw, ripple, mist, veil, cloud, jets, singer, geyser]) held.dispose();
      jets.drawn.geometry.dispose(); // which all of them share
    },
  };
};
