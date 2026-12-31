import { NodeMaterial, QuadMesh, Vector2, Vector4, type WebGPURenderer } from 'three/webgpu';
import { Break, Fn, If, Loop, abs, atan, cos, exp, float, floor, fract, length, log, max, min, mix, mod, sin, smoothstep, sqrt, square, step, uniform, uniformArray, uv, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { Feedback, afterglow } from '../render/feedback';
import type { Node } from '../render/tsl';
import { LAP, hillsAhead } from './hills';
import { Snares } from './drums';
import type { Scene, SceneFactory } from './scene';
import { Notes, heightOf } from './singer';

const TAU = Math.PI * 2;
/** Hills in sight. */
const HILLS = 6;
const HORIZON = 0.02;
/** Room for each plant. */
const STRETCH = 0.78;

/**
 * A walk that never arrives, through a poster of the kind that hung in 1967: a rainbow road over striped hills, between
 * mushrooms, to a sun that is wide awake. The hills answer the bass, and every plant grows with a pitch of its own.
 */
export const createMeadow: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const scale = quality === 'high' ? 0.66 : 0.5;
  const canvas = new Feedback();
  const fresh = uniform(1);
  const jitter = uniform(new Vector2());
  /** How far between two hills. */
  const between = uniform(0);
  /** Height of a pixel. */
  const pixel = uniform(0.002);
/** For each hill: where the road crosses it, how far that moves over by the next, how large it looks, and its number. */
  const ways = Array.from({ length: HILLS }, () => new Vector4());
  const way = uniformArray(ways);
  const time = uniform(0);
  const rays = uniform(0);
  const grow = uniform(0);
  /** Where the sun stands. It is the singer: it climbs with the tune, and opens its mouth. */
  const sunAt = uniform(new Vector2(0, 0.19));
  const sings = uniform(0);
  /** How far the sun has come up to sing. It stays up between syllables: falling and rising with each would make it flash. */
  const risen = uniform(0);
  const since = uniform(9);
  /** Which country the walk has come to, from one kind to the next and over again. */
  const country = uniform(0);
  const melt = uniform(0);
  /** The snare: every plant snaps to one side, and those of the next hill to the other. */
  const snap = uniform(0);

  const chance = (n: Node, k: number): Node => fract(sin(n.mul(12.9898).add(k * 7.31)).mul(4375.85));

  const draw = new NodeMaterial();
  draw.fragmentNode = Fn(() => {
    const p = uv().add(jitter).sub(0.5).mul(vec2(u.aspect, -1)).toVar();
    // At a drop everything runs like wet paint.
    const wet = vec2(sin(p.y.mul(5).add(time.mul(0.3))).add(sin(p.y.mul(9).sub(p.x.mul(4)).add(time.mul(0.4))).mul(0.5)),
      sin(p.x.mul(7).add(time.mul(0.5))).add(sin(p.x.mul(13).add(p.y.mul(5)).sub(time.mul(0.7))).mul(0.5))).mul(0.6).toVar();
    p.addAssign(wet.mul(vec2(0.03, 0.05)).mul(melt.add(0.12)));

    // Painted from the front to the back, and only where nothing nearer covers the paper: that saves most of the work.
    const c = vec3(0).toVar();
    const bare = float(1).toVar();
    const put = (paint: Node, cover: Node): void => {
      c.addAssign(vec3(paint).mul(cover).mul(bare));
      bare.mulAssign(float(cover).oneMinus());
    };
    const outline = u.palette(0.03).toVar();

    Loop(HILLS, ({ i }: { i: Node }) => {
      If(bare.lessThan(0.01), () => { Break(); });
      const j = float(i).toVar();
      const crossing = way.element(i).toVar();
      const t = j.add(1).sub(between).toVar();
      const size = crossing.z.toVar();
      const px = pixel.mul(1.1).div(size).toVar();
      const id = crossing.w.toVar();
      const mist = smoothstep(HILLS, HILLS - 2.5, t).toVar();
      const ink = (d: Node, w: number): Node => smoothstep(px, px.negate(), d.sub(w));
      const age = t.mul(0.1);
      const q = vec2(p.x.div(size).add(crossing.x), p.y.sub(HORIZON).div(size).add(0.42)).toVar();
      const highest = grow.add(1).mul(0.85).add(0.45);
      If(q.y.lessThan(highest), () => {
        const heave = u.bassSoftly(age).toVar();
        const hill = (x: Node): Node => sin(x.mul(1.3).add(id.mul(2.1))).mul(0.09).add(sin(x.mul(2.9).add(id)).mul(0.045))
          .add(sin(x.mul(4).sub(time.mul(1.5)).add(id)).mul(heave).mul(0.035)).sub(square(x).mul(0.02));

        // The hill itself, in stripes that follow its back, and the road over it.
        const depth = hill(q.x).sub(q.y).toVar();
        If(depth.greaterThan(-0.05), () => {
          const grain = depth.add(sin(q.x.mul(6).add(id)).mul(0.012)).mul(9).toVar();
          const stripe = fract(grain).toVar();
          const ground = u.dye(id.mul(0.4).add(floor(grain).mul(0.2))).mul(stripe.mul(0.35).add(0.42)).toVar();
          ground.mulAssign(u.heardSoftly(fract(floor(grain).mul(0.13)).mul(0.6), age).mul(0.55).add(0.6));
          // The road heads for where it crosses the next hill, and widens on its way here.
          const near = depth.div(0.26).clamp(0, 1.5).toVar();
          const lane = q.x.sub(crossing.y.mul(near)).div(near.mul(0.09).add(0.17)).toVar();
          If(abs(lane).lessThan(1.14), () => {
            // The middle stripe by our feet catches the kick before it rolls over the hills.
            const stepLight = smoothstep(0.21, 0.16, abs(lane)).mul(smoothstep(1.6, 0.6, t)).mul(u.kick).mul(u.motion);
            const paving = u.dye(floor(lane.add(1).mul(2.5)).mul(0.2)).mul(0.75).mul(u.heardSoftly(abs(lane).min(1).mul(0.6), age).mul(0.7).add(0.55).add(stepLight.mul(0.35)));
            ground.assign(mix(ground, outline, smoothstep(1.14, 1.08, abs(lane))));
            ground.assign(mix(ground, paving, smoothstep(1.01, 0.97, abs(lane))));
          });
          ground.mulAssign(smoothstep(0.95, 0, depth).mul(0.55).add(0.45));
          put(ground, ink(depth.negate(), 0).mul(mist));
          put(outline, ink(depth.negate(), 0.014).mul(mist));
        });

        // Whatever grows here. One plant to each stretch, and none on the road.
        const cell = floor(q.x.div(STRETCH)).toVar();
        const own = cell.add(id.mul(7.7)).toVar();
        const a = chance(own, 1).toVar();
        const b = chance(own, 2).toVar();
        const foot = cell.add(0.5).add(a.sub(0.5).mul(0.2)).mul(STRETCH).toVar();
        const there = step(0.45, abs(foot)).mul(step(0.12, chance(own, 4))).mul(mist).toVar();
        const voice = u.heardSoftly(a.mul(0.75).add(0.03), age).toVar();
        const tall = b.mul(0.28).add(0.3).add(voice.mul(0.2)).mul(grow.add(1)).mul(smoothstep(HILLS, HILLS - 3, t).mul(0.8).add(0.2)).toVar();
        const e = vec2(q.x.sub(foot), q.y.sub(hill(foot)).add(0.03)).toVar();
        If(bare.mul(there).greaterThan(0.01).and(e.y.lessThan(tall.add(0.34))), () => {
          // Every country grows mostly one kind of plant: mushrooms, then flowers, then spirals.
          const kind = fract(chance(own, 3).mul(0.62).add(mod(floor(id.div(10)), 3).mul(0.31))).toVar();
          const bow = sin(time.mul(0.8).add(own)).mul(0.06).add(a.sub(0.5).mul(0.12)).add(snap.mul(mod(id, 2).mul(2).sub(1)).mul(0.33)).toVar();
          e.x.subAssign(bow.mul(square(e.y.div(tall).clamp(0, 1.4))).mul(tall));
          const h = vec2(e.x, e.y.sub(tall)).toVar();
          const wide = b.mul(0.05).add(0.15).add(voice.mul(0.05)).toVar();
          const mine = own.mul(0.4).toVar();
          const round = length(h).toVar();
          const about = atan(h.y, h.x).toVar();
          // The top: a mushroom's cap, or a flower, or a spiral.
          const top = float(1).toVar();
          const paint = vec3(0).toVar();
          If(round.lessThan(wide.mul(1.6).add(0.05)), () => {
            If(kind.lessThan(0.62), () => {
              const dome = mix(0.65, 1.25, a).toVar();
              const under = h.y.add(square(h.x).div(wide).mul(0.45)).toVar();
              top.assign(max(length(h.div(vec2(1, dome))).sub(wide), under.add(0.03).negate()));
              // Spots crowd toward the rim, as they do on something round.
              const lift = h.y.div(wide.mul(dome)).clamp(0, 1).toVar();
              const across = h.x.div(max(sqrt(square(lift).oneMinus()), 0.2).mul(wide)).clamp(-0.98, 0.98).toVar();
              const dots = vec2(across.add(square(across).mul(across).mul(0.5)).mul(2.1).add(floor(lift.mul(2.6)).mul(0.5)), lift.mul(2.6));
              const spot = smoothstep(0.38, 0.32, length(fract(dots).sub(0.5)));
              const gills = sin(h.x.div(wide).mul(26)).mul(0.25).add(0.6);
              paint.assign(mix(mix(u.dye(mine), u.dye(mine.add(0.2)), lift.oneMinus()), u.palette(0.93).mul(0.66), spot).mul(voice.mul(0.6).add(0.62)));
              paint.assign(mix(u.dye(mine.add(0.4)).mul(gills), paint, step(0.012, under)));
            }).ElseIf(kind.greaterThan(0.82), () => {
              top.assign(round.sub(wide.mul(0.92)));
              const coil = fract(round.div(wide).mul(3).sub(about.div(TAU)).sub(time.div(TAU))).toVar();
              paint.assign(mix(u.dye(mine), u.dye(mine.add(0.4)), smoothstep(0.46, 0.54, coil).mul(smoothstep(1, 0.94, coil))).mul(voice.mul(0.6).add(0.6)));
            }).Else(() => {
              top.assign(round.sub(wide.mul(abs(cos(about.mul(3).add(time.mul(0.3)))).mul(0.45).add(0.72))));
              paint.assign(mix(u.dye(mine), u.dye(mine.add(0.2)), smoothstep(0.35, 0.95, round.div(wide))).mul(voice.mul(0.6).add(0.62)));
              paint.mulAssign(cos(about.mul(36)).mul(0.1).add(0.95));
              paint.assign(mix(paint, u.palette(0.8).mul(0.75), smoothstep(0.38, 0.33, round.div(wide))));
            });
            paint.mulAssign(smoothstep(-0.9, 0.7, h.y.sub(h.x.mul(0.5)).div(wide)).mul(0.7).add(0.45));
            paint.mulAssign(smoothstep(0, 0.035, top.negate()).mul(0.45).add(0.55));
          });
          put(paint, ink(top, 0).mul(there));
          put(outline, ink(top, 0.016).mul(there));

          const up = e.y.div(tall).toVar();
          const thick = mix(0.06, 0.03, smoothstep(0, 0.8, up)).add(exp(up.max(0).mul(-9)).mul(0.03));
          const stem = max(abs(e.x).sub(thick), max(e.y.negate(), h.y)).toVar();
          const rung = fract(up.mul(5).add(e.x.mul(3))).toVar();
          const bark = mix(u.palette(0.92).mul(0.55), u.dye(own.mul(0.2).add(0.6)).mul(0.8), smoothstep(0.42, 0.5, rung).mul(smoothstep(1, 0.92, rung)))
            .mul(smoothstep(0.08, -0.05, e.x).mul(0.6).add(0.45));
          put(bark, ink(stem, 0).mul(there));
          put(outline, ink(stem, 0.014).mul(there));
        });
      });

      // Clouds overhead, parted round the sun.
      If(mod(j, 2).greaterThan(0.5), () => {
        const x = p.x.div(size).add(chance(id, 5).mul(5)).toVar();
        const puff = abs(sin(x.mul(3.1).add(time.mul(0.1)))).mul(0.16).add(abs(sin(x.mul(7.3).add(id))).mul(0.07));
        const lid = float(HORIZON + 0.3).add(size.mul(0.2)).add(exp(square(p.x.sub(sunAt.x).mul(2.6)).negate()).mul(0.17));
        const deep = p.y.sub(lid).div(size).add(puff).toVar();
        If(deep.greaterThan(-0.05), () => {
          const rolled = deep.mul(5).sub(time.mul(0.1)).toVar();
          const line = fract(rolled).toVar();
          const cloud = u.dye(id.mul(0.4).add(floor(rolled).mul(0.2)).add(0.1)).mul(line.mul(0.35).add(0.42))
            .mul(u.heardSoftly(chance(id, 6).mul(0.7), age).mul(0.5).add(0.6)).toVar();
          cloud.mulAssign(smoothstep(0, 0.12, min(line, line.oneMinus())).mul(0.6).add(0.4));
          put(cloud, ink(deep.negate(), 0).mul(mist));
          put(outline, ink(deep.negate(), 0.02).mul(mist));
        });
      });
    });

    // ---- the sky: bands round the sun, and the sun ----
    If(bare.greaterThan(0.01), () => {
      const s = p.sub(sunAt).toVar();
      const r = length(s).toVar();
      const angle = atan(s.y, s.x).toVar();
      const pitch = abs(atan(s.x, s.y.negate())).div(Math.PI).toVar();
      const crown = u.heardSoftly(pitch.mul(0.8), 0).toVar();
      const wave = sin(angle.mul(8).add(time.mul(0.5))).mul(0.012).add(sin(angle.mul(13).sub(time.mul(0.4))).mul(0.008));
      const warped = r.add(wet.x.mul(0.05)).add(wave.mul(r.mul(4))).toVar();
      const bands = log(warped.add(0.05)).mul(5.5).sub(rays).add(exp(square(r.sub(since.mul(1.1)).div(0.08)).negate()).mul(exp(since.mul(-2.4))).mul(1.1)).toVar();
      const within = fract(bands).toVar();
      const heard = u.heardSoftly(float(0.06), r.mul(1.1)).toVar();
      const sky = u.dye(floor(bands).mul(0.4).add(country.mul(0.2))).mul(within.mul(0.4).add(0.45)).mul(heard.mul(0.6).add(0.55)).toVar();
      // Rays, twisted as they leave.
      const beam = sin(angle.mul(16).add(r.mul(5)).add(time)).mul(0.5).add(0.5);
      sky.assign(mix(sky, u.dye(floor(bands).mul(0.4).add(0.2).add(country.mul(0.2))).mul(heard.mul(0.6).add(0.5)), smoothstep(0.45, 0.55, beam).mul(0.75)));
      sky.mulAssign(smoothstep(0, 0.09, min(within, within.oneMinus())).mul(0.55).add(0.45));
      const size = u.heardSoftly(0.05, 0).mul(0.02).add(risen.mul(0.025)).add(0.115).toVar();
      const flame = size.add(crown.mul(0.055)).add(risen.mul(0.035)).add(exp(since.mul(-6)).mul(0.015)).add(abs(sin(angle.mul(12).add(time.mul(0.6)))).mul(0.028)).toVar();
      sky.assign(mix(sky, u.dye(0.2).mul(1.1), smoothstep(0.004, -0.004, r.sub(flame.add(0.014)))));
      sky.assign(mix(sky, u.palette(0.74).mul(0.8), smoothstep(0.004, -0.004, r.sub(flame))));
      // Its face is an eye that looks down the road. When it sings, the eye moves up to make room for a mouth.
      const face = r.div(size).toVar();
      sky.assign(mix(sky, u.palette(0.95).mul(0.62), smoothstep(1, 0.94, face)));
      const e = s.div(size).sub(vec2(0, risen.mul(0.36))).toVar();
      const eye = length(e).div(risen.mul(-0.42).add(1)).toVar();
      const around = atan(e.y, e.x).toVar();
      const iris = sin(around.mul(28).add(sin(eye.mul(9)).mul(1.5))).mul(0.5).add(0.5);
      sky.assign(mix(sky, mix(u.dye(0.6), u.dye(0.8), iris).mul(iris.mul(0.5).add(0.6)), smoothstep(0.76, 0.7, eye)));
      sky.assign(mix(sky, u.palette(0.03), smoothstep(0.36, 0.3, eye.sub(u.bass.mul(0.1)))));
      // Low notes are sung with a round mouth, high ones with a wide one, as people do.
      const mouth = length(s.div(size).add(vec2(0, 0.42)).div(vec2(u.pitch.mul(0.45).add(0.18), sings.mul(0.13).add(u.note.mul(0.2)).add(0.03)))).toVar();
      const lips = smoothstep(1.35, 1.25, mouth).mul(smoothstep(0.15, 0.4, risen));
      sky.assign(mix(sky, u.dye(0.1).mul(0.9), lips));
      sky.assign(mix(sky, u.palette(0.05), lips.mul(smoothstep(1, 0.92, mouth))));
      put(sky, float(1));
    });
    c.mulAssign(max(c.r, max(c.g, c.b)).mul(1.1).add(0.62)); // deeper darks, brighter lights
    return vec4(mix(canvas.picture.sample(uv()).rgb, c.clamp(0, 6), fresh), 1);
  })() as Node;
  const quad = new QuadMesh(draw);
  const notes = new Notes();
  const snares = new Snares();
  let walked = -1;
  let begun = false;
  let frame = 0;
  let [columns, lines] = [2, 2];

  return {
    name: 'meadow',
    get output() { return canvas.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      const calm = 0.35 + 0.65 * u.motion.value;
      if (walked < 0) walked = (((m.phrase * 7) % LAP) + LAP) % LAP;
      walked = (walked + m.dt * (0.28 + 0.32 * m.intensity + 0.15 * m.level + 0.5 * m.drop) * calm) % LAP;
      between.value = walked % 1;
      hillsAhead(walked, HILLS).forEach((h, j) => ways[j].set(h.x, h.lean, h.size, h.id));
      time.value = (time.value + m.dt * (0.5 + 0.8 * m.intensity) * calm) % (TAU * 100);
      rays.value = (rays.value + m.dt * (0.1 + 0.35 * m.level + 0.8 * m.drop) * calm) % 5;
      country.value = walked / 10;
      sings.value += (Math.min(1, m.lead * 1.6) - sings.value) * (1 - Math.exp(-m.dt * (m.lead * 1.6 > sings.value ? 10 : 3)));
      snares.strikes(m);
      snap.value = snares.jolt * calm;
      risen.value += (sings.value - risen.value) * (1 - Math.exp(-m.dt * (sings.value > risen.value ? 8 : 0.7)));
      since.value = notes.begins(m) ? 0 : Math.min(9, since.value + m.dt);
      // The road winds, so the sun is now to one side and now to the other.
      const side = 0.34 * Math.sin((walked / LAP) * TAU * 5);
      const up = HORIZON + 0.17 + 0.13 * heightOf(m.pitch) * risen.value;
      const quick = begun ? 1 - Math.exp(-m.dt * 4) : 1;
      sunAt.value.x += (side - sunAt.value.x) * quick;
      sunAt.value.y += (up - sunAt.value.y) * quick;
      const ease = 1 - Math.exp(-m.dt * 5);
      grow.value += ((0.12 * m.bass + 0.45 * m.drop) * calm - grow.value) * ease;
      melt.value += ((0.25 * m.intensity + 1.3 * m.drop) * calm - melt.value) * ease;

      frame = (frame + 1) % 8;
      jitter.value.set((((frame * 5) % 8) / 8 - 0.44) / columns, (((frame * 3) % 8) / 8 - 0.44) / lines);
      fresh.value = begun ? afterglow(m.dt, 0.08) : 1;
      begun = true;
      canvas.advance(renderer, () => quad.render(renderer));
    },
    restart() {
      begun = false;
    },
    resize(width: number, height: number) {
      ({ width: columns, height: lines } = canvas.fit(width, height, Math.round(height * scale)));
      pixel.value = 1 / lines;
      begun = false;
    },
    dispose() {
      canvas.dispose();
      draw.dispose();
    },
  };
};
