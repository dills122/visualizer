import { AdditiveBlending, DataTexture, DataUtils, HalfFloatType, NearestFilter, NodeMaterial, OrthographicCamera, QuadMesh, RGBAFormat, Scene as Graph, Sprite, SpriteNodeMaterial, Vector4, type WebGPURenderer } from 'three/webgpu';
import { Fn, abs, cos, dot, exp, float, floor, hash, instanceIndex, instancedArray, int, ivec2, length, max, mix, mod, pow, select, sin, smoothstep, square, texture, textureLoad, uniform, uv, varying, vec2, vec3, vec4 } from '../render/tsl';
import { TONES } from '../audio/types';
import type { MusicState } from '../music/tracker';
import { Feedback, pictureTarget } from '../render/feedback';
import { Trace } from '../render/trace';
import type { Node } from '../render/tsl';
import { Snares } from './drums';
import type { Scene, SceneFactory } from './scene';
import { Seats, amongTones, heightOnStage } from './seats';
import { Notes } from './singer';

/** What becomes of the light that the tones leave behind. Each phrase of the music has one of these. */
const AFTERLIVES = 3;
/** Alignment can put the music just before phrase zero. The trails still need a decay mode. */
export const trailMode = (phrase: number): number => ((phrase % AFTERLIVES) + AFTERLIVES) % AFTERLIVES;
/** Feathers in each wing. The nth is as long as the nth overtone of the voice is loud. */
const FEATHERS = 11;
/** Stands in the place of a width, on sparks that are the singer's. */
const HERS = -1;

/**
 * After Synaesthesia: every tone in the music is a star, as high as it sounds, and standing where its instrument
 * stands between the speakers. A flute draws a line, a drum throws a cloud, and the singer is a bird of light.
 */
export const createEnsemble: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const count = quality === 'high' ? 36_000 : 12_000;
  /** What sounds at this moment, the trails that it leaves, and both together. */
  const now = pictureTarget();
  const trails = new Feedback();
  const shown = pictureTarget();
  const seats = new Seats();
  /** For each tone: across and up, -1..1, how loud, and how wide. */
  const seated = new Uint16Array(TONES * 4);
  const plan = new DataTexture(seated, TONES, 1, RGBAFormat, HalfFloatType);
  plan.magFilter = plan.minFilter = NearestFilter;
  const tone = (index: Node): Node => textureLoad(plan, ivec2(int(index), 0));
  const stage = (place: Node): Node => vec2(place.x.mul(u.aspect).mul(0.46), place.y.mul(0.5));

  const ways = Array.from({ length: AFTERLIVES }, (_, i) => uniform(i === 0 ? 1 : 0));
  const [stars, fire, water] = ways as Node[];
  const throwDice = uniform(0);
  const fresh = uniform(1);
  /** The snare's knock to one side. */
  const jolt = uniform(0);
  /** The singer: across, up, how strongly, and how far the wings are raised. */
  const bird = uniform(new Vector4(0, 0, 0, 0));
  const lean = uniform(0);
  /** Seconds since the last syllable, for the ring that it sends out. */
  const since = uniform(9);

  /** One pure colour for what comes from a point, another for what fills the room, and a shade for the height. */
  const tint = (width: Node, height: Node): Node => u.dye(float(width).mul(0.42).add(float(height).mul(0.16)).add(u.flow.turns(0.012)));

  const here = vec2(bird.x.mul(u.aspect).mul(0.46), bird.y.mul(0.5));
  /** While someone sings, the band steps back. */
  const band = mix(float(1), 0.5, bird.z);
  const plumage = mix(u.dye(u.pitch.mul(0.9).add(0.1)), u.palette(1), 0.35);

  /** The angle at which a feather leaves the body, from the topmost at 0 to the lowest at 1. A syllable raises them. */
  const raised = (through: Node): Node => mix(float(1.2), -0.75, through).add(bird.w.mul(mix(float(0.3), 0.95, through)));

  /** The ring that a syllable sends out, at so far from the singer. */
  const called = (range: Node): Node => exp(square(range.sub(since.mul(0.75)).mul(30)).negate()).mul(exp(since.mul(-2.2))).mul(bird.z);

  // The picture so far, on its way.
  const old = new NodeMaterial();
  old.fragmentNode = Fn(() => {
    const p = uv().sub(0.5).mul(vec2(u.aspect, 1)).toVar();
    const waver = sin(p.y.mul(17).add(u.clock.angle(2.1)).add(sin(p.x.mul(9).sub(u.clock.angle(1.3))).mul(1.4)));
    const far = length(p.add(vec2(0, 0.12)));
    const ripple = sin(far.mul(34).sub(u.clock.angle(7))).mul(u.bass.mul(0.8).add(0.2));
    const out = p.sub(here).toVar();
    const range = length(out).toVar();
    const ring = called(range).toVar();
    const away = p.mul(0.34).mul(stars)
      .add(vec2(waver.mul(0.035), float(-0.3)).mul(fire).mul(u.level.mul(0.7).add(0.5)))
      .add(p.div(far.add(0.05)).mul(ripple).mul(water).mul(0.075))
      .add(vec2(jolt.mul(0.35), 0))
      .sub(p.mul(u.kick).mul(0.5))
      .sub(out.div(range.add(0.05)).mul(ring).mul(0.7))
      // The wings leave their likeness behind, which spreads out into the room.
      .sub(out.mul(exp(range.mul(-2.5))).mul(bird.z).mul(bird.w.mul(2.6).add(0.8)));
    const from = p.add(away.mul(u.dt).mul(u.motion)).div(vec2(u.aspect, 1)).add(0.5);
    const before = trails.picture.sample(from).rgb;
    const stay = exp(u.dt.mul(stars.mul(-2.3).add(fire.mul(-2.9)).add(water.mul(-1.9))));
    return vec4(before.mul(stay).sub(u.dt.mul(0.02)).max(0)
      .add(texture(now.texture).sample(uv()).rgb.mul(6).add(plumage.mul(ring).mul(0.35)).mul(u.dt)), 1);
  })() as Node;
  const oldQuad = new QuadMesh(old);
  const both = new NodeMaterial();
  both.fragmentNode = Fn(() => {
    const range = length(uv().sub(0.5).mul(vec2(u.aspect, 1)).sub(here));
    const aura = exp(square(range).mul(-6)).mul(bird.w.mul(0.24).add(0.03)).add(exp(range.mul(-2.5)).mul(bird.w.mul(0.12).add(0.02))).mul(bird.z).add(called(range).mul(0.2));
    return vec4(trails.picture.sample(uv()).rgb.add(texture(now.texture).sample(uv()).rgb).add(plumage.mul(aura)), 1);
  })() as Node;
  const bothQuad = new QuadMesh(both);

  const flat = () => new SpriteNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending });

  // The tones themselves. One from a single point is a sharp star, and one that fills the room a bank of mist.
  const lamps = flat();
  const mine = tone(instanceIndex);
  const height = mine.y.mul(0.5).add(0.5);
  const loud = varying(mine.z);
  const wide = varying(mine.w);
  const size = mix(float(0.2), 0.07, height).mul(mine.z.mul(0.8).add(0.35));
  lamps.positionNode = vec3(stage(mine), 0);
  lamps.scaleNode = vec2(size.mul(mine.w.mul(2.2).add(1)), size);
  const at = uv().sub(0.5).mul(2);
  // Light that falls off by the same share with every step sideways or up makes a star with four points.
  const steps = abs(at.x).add(abs(at.y));
  const points = exp(abs(at.x).mul(abs(at.y)).mul(-150)).mul(exp(length(at).mul(-5)));
  const edge = smoothstep(1, 0.7, length(at));
  const star = exp(steps.mul(-13)).mul(1.5).add(points.mul(0.55)).mul(edge);
  const mist = exp(square(length(at)).mul(-5)).mul(0.22).mul(edge);
  const shine = mix(star, mist, smoothstep(0.05, 0.6, wide)).mul(pow(loud, 1.5));
  lamps.colorNode = vec4(mix(tint(varying(mine.w), varying(height)), u.palette(1), exp(steps.mul(-26)).mul(0.7)).mul(shine).mul(band).mul(0.62), 1);
  const lampSprites = new Sprite(lamps);
  lampSprites.count = TONES;
  lampSprites.frustumCulled = false;

  // Sparks. Whenever one has gone out it asks a tone to be lit again, and the louder that is, the sooner it is.
  const bodies = instancedArray(count, 'vec4'); // across, up, and its speed
  const lives = instancedArray(count, 'vec4'); // age, life, how wide its tone was or `HERS`, and how high
  const chance = (salt: number): Node => hash(instanceIndex.add(int(throwDice)).add(salt * 6151));
  const move = Fn(() => {
    const body = bodies.element(instanceIndex);
    const life = lives.element(instanceIndex);
    const from = tone(floor(square(chance(1)).mul(TONES))).toVar();
    const lit = life.x.greaterThanEqual(life.y).or(fresh.greaterThan(0.5));
    const lucky = chance(2).lessThan(square(from.z).mul(u.dt).mul(9)).and(fresh.lessThan(0.5));
    const turn = chance(3).mul(Math.PI * 2);
    const speed = pow(chance(4), 2.5).mul(from.z.mul(0.32).add(0.03)).mul(u.kick.mul(0.5).add(u.snare.mul(1.4)).add(0.8));
    // Some of them belong to the singer. They fall from the wings, most of all at the start of a syllable.
    const hers = chance(7).lessThan(bird.z.mul(0.15));
    const shed = chance(2).lessThan(bird.z.mul(bird.w.mul(5).add(0.15)).mul(u.dt)).and(fresh.lessThan(0.5));
    const wing = select(chance(8).lessThan(0.5), -1, 1);
    const fan = raised(chance(5)).sub(chance(3).mul(0.6));
    const fallen = vec4(here.add(vec2(cos(fan).mul(wing), sin(fan)).mul(pow(chance(3), 0.6)).mul(bird.z).mul(0.47)), vec2(cos(fan).mul(wing).mul(0.05), chance(4).mul(-0.09)));
    const start = stage(from).add(vec2(cos(turn), sin(turn)).mul(chance(5)).mul(vec2(from.w.mul(0.16).add(0.006), from.w.mul(0.03).add(0.006))));
    const p = body.xy;
    const swirl = vec2(sin(p.y.mul(6).add(u.clock.angle(0.7))), cos(p.x.mul(6).sub(u.clock.angle(0.6)))).mul(0.05);
    const pull = swirl.add(vec2(0, 0.16).mul(fire)).sub(vec2(0, 0.05).mul(water)).add(p.mul(0.12).mul(stars)).add(vec2(jolt.mul(0.5), 0));
    const v = body.zw.mul(exp(u.dt.mul(-1.7))).add(pull.mul(u.dt).mul(1.7)).mul(1).toVar();
    const flying = vec4(p.add(v.mul(u.dt).mul(u.motion)), v);
    const born = vec4(start, vec2(cos(turn), sin(turn)).mul(speed));
    const dark = vec4(0, 0, 0, 0);
    body.assign(select(lit, select(hers, select(shed, fallen, dark), select(lucky, born, dark)), flying));
    const lasts = chance(6).mul(1.6).add(0.5);
    const lived = select(hers, select(shed, vec4(0, lasts, HERS, 0), dark), select(lucky, vec4(0, lasts, from.w, from.y.mul(0.5).add(0.5)), dark));
    life.assign(select(lit, lived, vec4(life.x.add(u.dt), life.yzw)));
  })().compute(count);

  const sparks = flat();
  const body = bodies.toAttribute();
  const life = lives.toAttribute();
  const alive = life.y.greaterThan(0).and(life.x.lessThan(life.y));
  const left = float(1).sub(life.x.div(max(life.y, 0.01))).clamp(0, 1);
  const grain = max(float(0.0042), float(1.6).div(u.resolution.y));
  sparks.positionNode = vec3(select(alive, body.xy, vec2(9)), 0);
  sparks.scaleNode = vec2(grain.mul(left.mul(0.7).add(0.5)));
  const spark = varying(select(life.z.lessThan(0), plumage, tint(life.z, life.w).mul(band)).mul(square(left)).mul(quality === 'high' ? 0.5 : 0.8));
  sparks.colorNode = vec4(spark.mul(smoothstep(1, 0.2, length(at))), 1);
  const sparkSprites = new Sprite(sparks);
  sparkSprites.count = count;
  sparkSprites.frustumCulled = false;

  // The singer.
  const feather = (copy: Node): { side: Node; which: Node } => ({ side: mod(copy, 2).mul(2).sub(1), which: floor(copy.div(2)) });
  const overtone = (which: Node, age: Node): Node => u.heard(u.pitch.mul(amongTones(1) - amongTones(0)).add(amongTones(0)).add(which.add(1).log2().mul(amongTones(0, 2) - amongTones(0))), age);
  const wings = new Trace({
    uniforms: u, points: 40, copies: FEATHERS * 2,
    place: (t, copy) => {
      const { side, which } = feather(copy);
      const through = which.div(FEATHERS - 1);
      const angle = raised(through).sub(t.mul(mix(float(0.95), 0.25, through)));
      const long = overtone(which, t.mul(0.09)).mul(0.3).add(0.29).mul(bird.z).mul(mix(float(1.25), 0.75, through));
      const tremble = u.wave(t.mul(0.5).add(which.mul(0.05))).mul(0.012).mul(t);
      return here.add(vec2(cos(angle).mul(side).add(lean.mul(t).mul(0.35)), sin(angle).add(tremble.div(max(long, 0.02)))).mul(t).mul(long));
    },
    width: (t) => t.oneMinus().mul(0.0042).add(0.0011).mul(bird.z.mul(0.6).add(0.4)),
    light: (t, copy) => plumage.mul(smoothstep(0.05, 0.4, bird.z)).mul(smoothstep(1, 0.3, t)).mul(overtone(feather(copy).which, t.mul(0.09)).mul(0.6).add(0.3)),
  });
  const heart = flat();
  heart.positionNode = vec3(here, 0);
  heart.scaleNode = vec2(bird.z.mul(0.2).add(bird.w.mul(0.08)));
  heart.colorNode = vec4(plumage.mul(exp(square(length(at).mul(5)).negate()).add(exp(dot(at, at).mul(-7)).mul(0.12))).mul(smoothstep(0.05, 0.4, bird.z)).mul(edge).mul(0.7), 1);
  const heartSprite = new Sprite(heart);
  heartSprite.frustumCulled = false;

  const graph = new Graph();
  graph.add(lampSprites, sparkSprites, heartSprite);
  const camera = new OrthographicCamera(-1, 1, 0.5, -0.5, 0, 10);
  camera.position.set(0, 0, 5);

  const notes = new Notes();
  const snares = new Snares();
  let beat = 0;

  return {
    name: 'ensemble',
    get output() { return shown.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      const glide = (seconds: number): number => 1 - Math.exp(-m.dt / seconds);
      seats.seat(m);
      for (let i = 0; i < seated.length; i++) seated[i] = DataUtils.toHalfFloat(seats.places[i]);
      plan.needsUpdate = true;
      const mode = trailMode(m.phrase);
      const fade = glide(0.8);
      ways.forEach((way, i) => { way.value += ((mode === i ? 1 : 0) - way.value) * fade; });
      snares.strikes(m);
      jolt.value = snares.jolt;
      throwDice.value = (throwDice.value + 104_729) % 16_777_216;

      const begins = notes.begins(m);
      beat = begins ? 1 : beat * Math.exp(-m.dt / 0.22);
      since.value = begins ? 0 : Math.min(9, since.value + m.dt);
      const b = bird.value;
      const sings = Math.min(1, m.lead * 1.5);
      const before = b.x;
      b.x += (Math.max(-0.8, Math.min(0.8, seats.singer)) - b.x) * glide(0.35);
      b.y += (heightOnStage(amongTones(m.pitch)) * 1.25 + 0.12 - b.y) * glide(0.09);
      b.z += (sings - b.z) * glide(sings > b.z ? 0.1 : 0.35);
      b.w += (beat - b.w) * glide(0.03);
      lean.value += ((m.dt > 0 ? (before - b.x) / m.dt : 0) - lean.value) * glide(0.2);

      renderer.compute(move);
      fresh.value = 0;
      renderer.setRenderTarget(now);
      renderer.render(graph, camera);
      wings.draw(renderer);
      trails.advance(renderer, () => oldQuad.render(renderer));
      renderer.setRenderTarget(shown);
      bothQuad.render(renderer);
      renderer.setRenderTarget(null);
    },
    restart() {
      fresh.value = 1;
    },
    resize(width: number, height: number) {
      const size = trails.fit(width, height, height);
      for (const target of [now, shown]) target.setSize(size.width, size.height);
      camera.left = -(camera.right = width / height / 2);
      camera.updateProjectionMatrix();
    },
    dispose() {
      for (const target of [now, trails, shown]) target.dispose();
      plan.dispose();
      for (const material of [old, both, lamps, sparks, heart]) material.dispose();
      lampSprites.geometry.dispose();
      wings.dispose();
      move.dispose();
      for (const held of [bodies, lives]) held.value.dispose(); // three.js does not free these with the rest
    },
  };
};
