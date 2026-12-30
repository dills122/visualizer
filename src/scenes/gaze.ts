import { NodeMaterial, QuadMesh, Vector2, Vector4, type WebGPURenderer } from 'three/webgpu';
import { Break, Fn, If, Loop, abs, atan, cos, dot, exp, float, floor, fract, length, max, min, mix, mod, sin, smoothstep, sqrt, uniform, uv, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { kicked } from '../render/colour';
import { Feedback, afterglow } from '../render/feedback';
import type { Node } from '../render/tsl';
import { gold, heightAt, held } from '../render/voice';
import { View, tiling } from './hyperbolic';
import { Click, Snares } from './drums';
import type { Scene, SceneFactory } from './scene';
import { Notes, heightOf } from './singer';

const TAU = Math.PI * 2;
/** Sides of a tile, phrase by phrase. The lids close over each change. */
const SIDES = [6, 5, 8, 7];
/** Contour lines between one colour and its return, in fifths of the colour loop. */
const ROUND = 5;
/** How far above and below the middle of the disc the singer goes. */
const TALL = 0.5;

/**
 * A plane with room for endlessly many eyes and flowers, squeezed into view the way Escher did it. Every eye, however
 * small, watches the same wandering point. When the music drops they all open wide and look at you.
 */
export const createGaze: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const rows = quality === 'high' ? 1080 : 540;
  const folds = quality === 'high' ? 22 : 14;
  const canvas = new Feedback();
  const fresh = uniform(1);
  const jitter = uniform(new Vector2());
  const sides = uniform(6);
  const far = uniform(1);
  const radius = uniform(1);
  /** The view as in hyperbolic.ts: a, b; then its marks; then whether it is mirrored. */
  const move = uniform(new Vector4(1, 0, 0, 0));
  const marks = uniform(new Vector4(0, 0, 0, 0));
  const mirrored = uniform(0);
  const zoom = uniform(1);
  /** How far the disc is unrolled toward an endless band. */
  const unroll = uniform(0);
  const look = uniform(new Vector2());
  const stare = uniform(0);
  /** The snare makes half of the eyes blink, and the other half the next time; and flowers click round by a petal. */
  const wink = uniform(0);
  const petal = uniform(0);
  /** The singer is the point they watch: how strongly it sings, and seconds since its last new note. */
  const sings = uniform(0);
  const since = uniform(9);
  const open = uniform(0.6);
  const rush = uniform(0);
  const time = uniform(0);

  const product = (a: Node, b: Node): Node => vec2(a.x.mul(b.x).sub(a.y.mul(b.y)), a.x.mul(b.y).add(a.y.mul(b.x)));
  const bar = (a: Node): Node => vec2(a.x, a.y.negate());
  const over = (a: Node, b: Node): Node => product(a, bar(b)).div(max(dot(b, b), 1e-9));

  /** From the screen into the disc: z, and how much smaller things are there. */
  const enter = (screen: Node): Node => {
    // tanh takes an endless band to the disc. The less of it is used, the nearer this is to nothing at all.
    const k = max(unroll, 0.02).toVar();
    const w = vec2(screen).mul(zoom).mul(k).toVar();
    const e = exp(w.x.mul(2)).toVar();
    const top = vec2(e.mul(cos(w.y.mul(2))).sub(1), e.mul(sin(w.y.mul(2))));
    const z = over(top, top.add(vec2(2, 0))).toVar();
    const slope = product(z, z).negate().add(vec2(1, 0));
    return vec4(z.div(k), length(slope).mul(zoom), 0);
  };
  const slide = (z: Node): Node => {
    const seen = vec2(z.x, mix(z.y, z.y.negate(), mirrored));
    const [a, b] = [move.xy, move.zw];
    return vec4(over(product(a, seen).add(b), product(bar(b), seen).add(bar(a))), dot(product(bar(b), seen).add(bar(a)), product(bar(b), seen).add(bar(a))), 0);
  };

  const draw = new NodeMaterial();
  draw.fragmentNode = Fn(() => {
    const screen = kicked(u, uv().add(jitter).sub(0.5).mul(vec2(u.aspect, 1)), 0.34).toVar();
    const first = enter(screen).toVar();
    const z = first.xy.toVar();
    const scale = first.z.div(u.resolution.y).toVar();
    // Outside the disc lies its own reflection.
    const flat = vec2(z).toVar();
    const r2 = dot(z, z).toVar();
    const beyond = smoothstep(1, 1.0001, r2).toVar();
    If(r2.greaterThan(1), () => { z.divAssign(r2); scale.divAssign(r2); });
    const moved = slide(z).toVar();
    z.assign(moved.xy);
    scale.divAssign(max(moved.z, 1e-6));
    const aim = slide(look).xy.toVar();
    const kind = vec4(marks).toVar();
    const wedge = float(TAU).div(sides).toVar();
    Loop(folds, () => {
      const k = floor(atan(z.y, z.x).div(wedge).add(0.5)).toVar();
      const c = vec2(cos(k.mul(wedge)), sin(k.mul(wedge))).mul(far).toVar();
      const d = z.sub(c).toVar();
      const d2 = dot(d, d).toVar();
      const pull = radius.mul(radius).div(max(d2, 1e-9)).toVar();
      If(pull.lessThanEqual(1), () => { Break(); });
      z.assign(c.add(d.mul(pull)));
      scale.mulAssign(pull);
      const t = aim.sub(c).toVar();
      aim.assign(c.add(t.mul(radius.mul(radius).div(max(dot(t, t), 1e-9)))));
      const which = mod(k.add(sides), sides).mod(4);
      kind.assign(abs(kind.sub(vec4(which.lessThan(0.5), which.greaterThan(0.5).and(which.lessThan(1.5)), which.greaterThan(1.5).and(which.lessThan(2.5)), which.greaterThan(2.5)).select(vec4(1), vec4(0)))));
    });
    // Every new note runs out from the singer as a ring, and lifts the lids and the lines it passes.
    const ring = exp(length(flat.sub(look)).sub(since.mul(1.5)).div(0.16).pow2().negate()).mul(exp(since.mul(-2.2))).toVar();
    const inner = far.sub(radius).toVar();
    const t = z.div(inner).toVar();
    const px = scale.div(inner).mul(1.5).toVar();
    // Too small to draw: melt into plain colour, instead of sparkling.
    const fine = smoothstep(0.45, 0.1, px).toVar();
    const parity = mod(dot(kind, vec4(1)), 2).toVar();
    const own = dot(kind, vec4(0.13, 0.29, 0.47, 0.71)).toVar();
    const edge = (d: Node, soft = 1): Node => smoothstep(px.mul(soft), px.mul(-soft), d);

    // ---- the ground: contour lines round every eye, running on from tile to tile ----
    const angle = atan(t.y, t.x).toVar();
    const lens = (p: Node, wide: Node, high: Node): Node => {
      const h = max(high, 0.02).toVar();
      const R = wide.mul(wide).add(h.mul(h)).div(h.mul(2)).toVar();
      const up = R.sub(h);
      return max(length(p.add(vec2(0, up))), length(p.sub(vec2(0, up)))).sub(R);
    };
    const around = lens(t, float(0.72), float(0.42)).toVar();
    const lines = around.mul(7).add(sin(angle.mul(sides).add(time)).mul(0.25)).sub(rush).add(ring.mul(0.5)).toVar();
    const line = floor(lines).toVar();
    const within = fract(lines).toVar();
    const heard = u.heardSoftly(fract(line.mul(0.171)).mul(0.7), max(around, 0).mul(0.7)).toVar();
    const colour = u.dye(line.mul(2 / ROUND)).mul(heard.mul(0.55).add(0.42)).toVar();
    colour.mulAssign(within.mul(within.oneMinus()).mul(1.8).add(0.6));
    colour.mulAssign(smoothstep(0, px.mul(7).add(0.05), min(within, within.oneMinus())).mul(0.6).add(0.4));

    // ---- flowers ----
    const petals = sides;
    const flower = vec3(colour).toVar();
    const lift = u.mid.mul(0.1).add(open.mul(0.12)).add(ring.mul(0.2));
    for (let i = 0; i < 4; i++) {
      const size = lift.add(0.78 - i * 0.17);
      const spin = time.mul(i % 2 ? 0.4 : -0.3).add(petal.div(petals).mul(i % 2 ? TAU : -TAU)).add(i * 0.5);
      const a = angle.mul(petals.mul(0.5)).add(spin.mul(petals).mul(0.5));
      const rim = size.mul(sqrt(abs(cos(a))).mul(0.55).add(0.45));
      const d = length(t).sub(rim).toVar();
      const inside = edge(d);
      const depth = length(t).div(max(rim, 0.01)).toVar();
      const vein = cos(a.mul(8)).mul(0.12).add(0.95);
      const shade = depth.mul(0.75).add(0.35).mul(vein);
      const paint = mix(u.dye(own.add(i * 0.4)), u.dye(own.add(i * 0.4 + 0.2)), smoothstep(0.35, 0.95, depth)).mul(shade).mul(0.85);
      flower.assign(mix(flower, paint.mul(smoothstep(0, px.mul(2).add(0.045), d.negate()).mul(0.85).add(0.15)), inside));
      // The shadow of this whorl on the one below.
      flower.mulAssign(mix(smoothstep(0, 0.16, d).mul(0.55).add(0.45), 1, inside));
    }
    const heart = length(t).toVar();
    const seeds = sin(heart.mul(60).add(angle.mul(petals))).mul(sin(heart.mul(60).sub(angle.mul(petals)))).mul(0.5).add(0.5);
    flower.assign(mix(flower, u.dye(own.add(0.2)).mul(seeds.mul(0.6).add(0.3)), edge(heart.sub(0.17))));

    // ---- eyes ----
    const blink = smoothstep(0.985, 1, sin(time.mul(0.9).add(own.mul(17)))).oneMinus();
    const turnToBlink = kind.x.mul(2).sub(1).mul(wink).max(0);
    // A drop takes precedence over both an idle blink and a simultaneous snare.
    const awake = max(u.drop, blink.mul(smoothstep(0.05, 0.6, turnToBlink).mul(0.95).oneMinus()));
    const gap = open.mul(awake).mul(u.heardSoftly(fract(own.mul(1.7)).mul(0.7), 0).mul(0.45).add(0.75)).add(ring.mul(0.35)).clamp(0.05, 1.2).mul(0.42).toVar();
    const lid = lens(t, float(0.72), gap).toVar();
    // Skin of the lids: the same almond, painted.
    const socket = edge(around.sub(0.03));
    const fold = fract(lid.mul(9)).toVar();
    const skin = u.dye(own.add(0.1)).mul(fold.mul(0.35).add(0.4)).mul(u.heardSoftly(0.1, 0).mul(0.4).add(0.6));
    const eye = mix(colour, skin, socket).toVar();
    // Where the shared point lies from here, bent by the plane.
    const wish = aim.div(inner).toVar();
    const reach = length(wish).toVar();
    const turn = wish.div(max(reach, 1e-4)).mul(smoothstep(0, 1.4, reach)).mul(vec2(0.3, 0.13)).mul(stare.oneMinus());
    const ball = t.sub(turn).toVar();
    const out = length(ball).toVar();
    const iris = float(0.36);
    const white = u.palette(0.92).mul(0.54).mul(smoothstep(0.95, 0.2, length(t)).mul(0.75).add(0.25)).mul(smoothstep(0, 0.16, lid.negate()).mul(0.6).add(0.4));
    const bearing = atan(ball.y, ball.x).toVar();
    const pupil = u.bass.mul(0.05).add(sings.mul(0.05)).add(stare.mul(0.07)).add(0.12).toVar();
    const ringAt = out.sub(pupil).div(iris.sub(pupil)).clamp(0, 1).toVar();
    const fibre = sin(bearing.mul(24).add(sin(ringAt.mul(9)).mul(1.3))).mul(0.5).add(0.5);
    const tone = mix(u.dye(own.add(0.55)), u.dye(own.add(0.8)), smoothstep(0.35, 0.75, ringAt.add(fibre.mul(0.22)))).mul(fibre.mul(0.6).add(0.75));
    const circle = tone.mul(smoothstep(1, 0.82, ringAt).mul(0.85).add(0.15)).toVar();
    // The whole picture lies in every pupil.
    const mirror = canvas.picture.sample(ball.div(pupil.mul(2)).mul(0.8).add(0.5)).rgb.mul(0.55).mul(smoothstep(1, 0.4, out.div(pupil)));
    circle.assign(mix(circle, mirror, edge(out.sub(pupil))));
    const seenEye = mix(white, circle, edge(out.sub(iris))).toVar();
    seenEye.addAssign(u.palette(1).mul(edge(length(ball.sub(vec2(-0.1, 0.12))).sub(0.045), 1.5)).mul(0.8));
    eye.assign(mix(eye, seenEye, edge(lid)));
    eye.mulAssign(smoothstep(0, px.mul(2).add(0.03), abs(lid)).mul(0.9).add(0.1));

    const drawn = mix(flower, eye, parity).toVar();
    const plain = u.dye(own.mul(0.3).add(time.div(TAU).mul(0.2))).mul(0.3);
    drawn.assign(mix(plain, drawn, fine));
    // The rim of the disc, where everything is, glows a little with the bass.
    const rim = exp(abs(sqrt(r2).sub(1)).mul(-70));
    drawn.mulAssign(mix(1, 0.72, beyond));
    drawn.mulAssign(exp(abs(sqrt(r2).sub(1)).mul(-22)).mul(0.7).oneMinus());
    drawn.addAssign(u.dye(time.div(TAU).mul(0.2).add(0.3)).mul(rim).mul(u.heardSoftly(0.06, 0).mul(0.9).add(0.35)));
    // The firefly itself, and the tune it has just written behind it.
    const age = look.x.sub(flat.x).div(0.55).toVar();
    const sung = u.sung(max(age, 0)).toVar();
    const wrote = heightAt(sung.y).mul(-TALL); // y runs downward here
    const trail = exp(flat.y.sub(wrote).div(sung.x.mul(0.035).add(0.008)).pow2().negate()).mul(smoothstep(0.1, 0.5, sung.x)).mul(held(u, max(age, 0)))
      .mul(smoothstep(0, 0.02, age)).mul(smoothstep(1.6, 0.4, age));
    const fly = length(flat.sub(look)).toVar();
    const body = exp(fly.div(sings.mul(0.08).add(0.03)).pow2().negate()).add(exp(fly.mul(-7)).mul(0.4)).mul(sings);
    const glow = gold(0.9);
    drawn.mulAssign(trail.add(body).min(1).mul(0.7).oneMinus());
    drawn.addAssign(glow.mul(trail.mul(0.8).add(body)));
    drawn.mulAssign(max(drawn.r, max(drawn.g, drawn.b)).mul(1).add(0.62)); // deeper darks, brighter lights
    return vec4(mix(canvas.picture.sample(uv()).rgb, drawn.clamp(0, 6), fresh), 1);
  })() as Node;
  const quad = new QuadMesh(draw);

  let view = new View(tiling(6));
  const notes = new Notes();
  const snares = new Snares();
  const clicked = new Click();
  let height = 0;
  let step = -1;
  /** Seconds since a new tiling was asked for, while the lids are closing over the old one. */
  let closing = -1;
  let wander = 0;
  let frame = 0;
  let [columns, lines] = [2, 2];
  let begun = false;

  const take = (sidesNow: number) => {
    view = new View(tiling(sidesNow));
    sides.value = sidesNow;
    far.value = view.tiling.far;
    radius.value = view.tiling.radius;
  };

  return {
    name: 'gaze',
    get output() { return canvas.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      const calm = 0.35 + 0.65 * u.motion.value;
      const wanted = ((m.phrase % SIDES.length) + SIDES.length) % SIDES.length;
      const dropping = m.drop > 0.3;
      if (step < 0) {
        take(SIDES[wanted]);
        wander = wanted * 4.1; // not always the same beginning
      } else if (dropping) {
        // Interrupt a blink even if the phrase just changed. Keep the view if it already switched.
        closing = -1;
        if (sides.value !== SIDES[wanted]) take(SIDES[wanted]);
      } else if (wanted !== step) closing = 0;
      step = wanted;
      if (closing >= 0) {
        closing += m.dt;
        if (closing > 0.55 && sides.value !== SIDES[step]) take(SIDES[step]);
        if (closing > 1.1) closing = -1;
      }
      wander = (wander + m.dt * (0.14 + 0.25 * m.intensity) * calm) % (TAU * 100);
      // Every speed below is a hundredth of a whole number, so the wandering joins up where it wraps.
      const speed = m.dt * (0.05 + 0.13 * m.intensity + 0.1 * m.lead + 0.25 * m.drop) * calm;
      const course = wander * 0.31 + Math.sin(wander * 0.7) * 1.4;
      view.slide(Math.cos(course) * speed, Math.sin(course) * speed, Math.sin(wander * 0.43) * 0.12 * m.dt * calm);
      move.value.set(view.a[0], view.a[1], view.b[0], view.b[1]);
      marks.value.set(...view.kind);
      mirrored.value = view.mirrored;
      time.value = wander * 2;
      // Between songs the point wanders; as soon as something sings, it goes where the tune goes.
      sings.value += (Math.min(1, m.lead * 1.6) - sings.value) * (1 - Math.exp(-m.dt * (m.lead * 1.6 > sings.value ? 9 : 2)));
      if (snares.strikes(m)) clicked.owe(calm);
      wink.value = snares.jolt * calm;
      petal.value = (petal.value + clicked.take(m.dt)) % 2;
      since.value = notes.begins(m) ? 0 : Math.min(9, since.value + m.dt);
      const soft = 1 - Math.exp(-m.dt * 6);
      height += (-heightOf(m.pitch) * TALL - height) * soft;
      const wish = Math.sin(wander * 1.37 + 1) * 0.6;
      look.value.set(Math.sin(wander * 1.9) * (0.6 - 0.2 * sings.value) + 0.1 * sings.value, wish + (height - wish) * sings.value);

      const ease = 1 - Math.exp(-m.dt * 3);
      const lids = closing >= 0 ? 0.04 : Math.min(1.1, 0.42 + 0.5 * m.intensity + 0.3 * m.level + 0.5 * m.drop);
      open.value += (lids - open.value) * (closing >= 0 || dropping ? 1 - Math.exp(-m.dt * 9) : ease);
      stare.value += (Math.min(1, m.drop * 1.6) - stare.value) * ease;
      unroll.value = 0.785 * (0.5 - 0.5 * Math.cos(wander * 0.23)) ** 2;
      zoom.value = 1.5 + 0.35 * Math.sin(wander * 0.61) - 0.55 * unroll.value + 0.05 * m.bass * calm;
      rush.value = (rush.value + m.dt * (0.12 + 0.28 * m.level + 0.9 * m.drop) * calm) % ROUND;

      frame = (frame + 1) % 8;
      jitter.value.set((((frame * 5) % 8) / 8 - 0.44) / columns, (((frame * 3) % 8) / 8 - 0.44) / lines);
      fresh.value = begun ? afterglow(m.dt, 0.11) : 1;
      begun = true;
      canvas.advance(renderer, () => quad.render(renderer));
    },
    restart() {
      begun = false;
    },
    resize(width: number, height: number) {
      ({ width: columns, height: lines } = canvas.fit(width, height, rows));
      begun = false;
    },
    dispose() {
      canvas.dispose();
      draw.dispose();
    },
  };
};
