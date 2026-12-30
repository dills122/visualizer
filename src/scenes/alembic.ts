import { NodeMaterial, QuadMesh, Vector4, type WebGPURenderer } from 'three/webgpu';
import { Fn, If, abs, atan, cos, dot, exp, float, floor, fract, length, max, min, mix, mod, pow, select, sin, smoothstep, sqrt, square, step, uniform, uv, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { Clock } from '../render/clock';
import { turnHue } from '../render/colour';
import { Feedback, afterglow } from '../render/feedback';
import { SWIRL2_ROUND, swirl2 } from '../render/noise';
import { Rota } from '../render/rota';
import { Trace } from '../render/trace';
import type { Node } from '../render/tsl';
import { Snares } from './drums';
import { MIRRORS, Spring, starStep, type Mirror } from './mirrors';
import type { Scene, SceneContext } from './scene';
import { Tune, singerColour } from './tune';

const TAU = Math.PI * 2;
const BALLS = 3;
/** How many sung flowers are there at once. */
const FLOWERS = 4;

/** How much of each way to bend the picture before it is folded again. */
const STILL = { stretch: 0, spin: 0, combs: 0, rings: 0, melt: 0.5, out: 0 };
type Bend = typeof STILL;
const BENDS: Bend[] = [
  { ...STILL, spin: 1, out: 0.5 },
  { ...STILL, combs: 1, out: 0.7 },
  { ...STILL, stretch: 1, melt: 0.8, out: 0.3 },
  { ...STILL, rings: 1, spin: 0.3, out: 0.5 },
  { ...STILL, melt: 2.2, out: 0.6 },
  { ...STILL, combs: 0.6, spin: -0.8, out: 0.2 },
  { ...STILL, stretch: -0.8, rings: 0.6, out: 1 },
];

/** For looking at one combination: whatever is named here never changes. */
export interface Fixed { mirror?: number; bend?: number }

/**
 * After Alchemy in Windows Media Player: a picture that keeps its colours from frame to frame, is bent a little in each,
 * and is seen in mirrors. Rays, a star and soft balls are thrown in. All that ever counts is one wedge, and the mirrors
 * turn whatever happens there into a figure.
 *
 * The singer draws in that wedge too. Every syllable opens as a flower, slender for a high note and
 * broad for a deep one, one inside the other, and the picture takes their colour and melts them down.
 */
export const createAlembic = ({ uniforms: u, quality }: SceneContext, fixed: Fixed = {}): Scene => {
  const canvas = new Feedback();
  /** What is shown, which follows within a tenth of a second. */
  const seen = new Feedback();
  const fresh = uniform(1);
  const time = new Clock();
  const ticks = uniform(0.5);
  const tune = new Tune();
  const snares = new Snares();
  const sings = uniform(0);
  const knock = uniform(0);

  /** Sides, rim, copies and chess of the mirrors on their way out and on their way in, and their petals. */
  const [glassFrom, glassTo] = [uniform(new Vector4(4, 0, 0, 0)), uniform(new Vector4(4, 0, 0, 0))];
  const [petalsFrom, petalsTo] = [uniform(8), uniform(8)];
  const glassShare = uniform(1);
  const facing = uniform(0);

  /** Folds everything into the first wedge. The third number is 1 in every other square of a chess board. */
  const folded = (p: Node, glass: Node): Node => {
    const r = length(p).max(1e-4).toVar();
    // Beyond the rim lies the inside, turned inside out.
    const rim = glass.y.max(1e-3);
    const q = select(glass.y.greaterThan(0.01).and(r.greaterThan(rim)), p.mul(square(rim.div(r))), p).toVar();
    const size = glass.z.max(1e-3);
    const small = fract(p.div(size).add(0.5)).sub(0.5).mul(2.1).mul(size);
    q.assign(select(glass.z.greaterThan(0.01).and(r.greaterThan(size)), small, q));
    const half = float(Math.PI).div(glass.x);
    const a = abs(mod(atan(q.y, q.x).add(half), half.mul(2)).sub(half));
    const cell = floor(p.div(0.5).add(0.5));
    const odd = mod(abs(cell.x).add(abs(cell.y)), 2);
    return vec3(vec2(cos(a), sin(a)).mul(length(q)), mix(1, odd.mul(2), glass.w));
  };
  const turned = (p: Node, a: Node): Node => vec2(p.x.mul(cos(a)).sub(p.y.mul(sin(a))), p.x.mul(sin(a)).add(p.y.mul(cos(a))));
  const toUv = (p: Node): Node => p.div(vec2(u.aspect, 1)).mul(vec2(0.5, -0.5)).add(0.5);
  const fromUv = (): Node => uv().sub(0.5).mul(vec2(2, -2)).mul(vec2(u.aspect, 1));

  const bend = Object.fromEntries(Object.keys(STILL).map((k) => [k, uniform(0)])) as Record<keyof Bend, Node>;
  /** Where in the wedge it is bent. */
  const spot = vec2(sin(time.angle(0.23)).mul(0.22).add(0.5), cos(time.angle(0.31)).mul(0.12).add(0.2));
  const balls = Array.from({ length: BALLS }, () => uniform(new Vector4(0, 0, 0.1, 0)));

  /** The colour of the singer, by the height of a note. */
  const own = (high: Node): Node => turnHue(singerColour(u), high.mul(0.7));
  /** The flowers that were sung last: how long and how wide their petals are, how strong they still are, and whether they stand in the gaps of the one before. */
  const flowers = Array.from({ length: FLOWERS }, () => uniform(new Vector4(0, 0.5, 0, 0)));
  const heights = Array.from({ length: FLOWERS }, () => uniform(0));
  /** What is sung at a place in the picture: its colour, and in w how much it covers. The outline is added to the colour. */
  const flower = (p: Node, petals: Node): Node => {
    const r = length(p).toVar();
    const half = float(Math.PI).div(petals);
    // 0 along the middle of a petal, 1 halfway to the next
    const a = abs(mod(atan(p.y, p.x).add(half), half.mul(2)).sub(half)).div(half).toVar();
    // The voice itself runs along the edge.
    const tremble = u.wave(r.mul(0.7).add(0.1)).mul(sings).mul(0.1).toVar();
    const all = vec4(0).toVar();
    (flowers as Node[]).forEach((one, i) => {
      const up = r.div(max(one.x, 0.02)).toVar();
      const around = mix(a, a.oneMinus(), one.w).toVar();
      const reach = one.y.add(tremble).mul(pow(sin(pow(up.min(1), 0.8).mul(Math.PI)).max(1e-4), 0.75)).toVar();
      const apart = around.sub(reach).mul(r.min(0.7)).mul(half).toVar();
      const on = step(up, 1).mul(one.z).toVar();
      const inside = smoothstep(0.008, -0.008, apart).mul(on).toVar();
      // Dark at the heart of a petal and light toward its edge.
      const fill = square(around.div(reach.add(0.05)).min(1)).mul(0.36).add(up.mul(up).mul(0.2)).add(0.02);
      const line = exp(square(apart.div(0.007)).negate()).add(exp(abs(apart).mul(-38)).mul(0.22)).mul(on).mul(smoothstep(0.08, 0.5, up));
      const colour = own(heights[i]).toVar();
      all.assign(vec4(mix(all.rgb, colour.mul(fill), inside.mul(0.8)).add(mix(colour, u.palette(0.97), 0.3).mul(line).mul(0.75)), max(all.w, inside)));
    });
    return all;
  };

  /** The deeper half of the palette, to and fro. */
  const jewel = (x: Node | number): Node => u.palette(abs(fract(time.turns(0.045).add(x)).mul(2).sub(1)).mul(0.44).add(0.3));

  const move = new NodeMaterial();
  move.fragmentNode = Fn(() => {
    const p = fromUv().toVar();
    const r = length(p).toVar();
    const strength = folded(turned(p, facing), glassTo).z.toVar();
    const past = vec2(0).toVar();
    const off = p.sub(spot).toVar();
    const near = exp(dot(off, off).mul(-5)).toVar();
    // A stretch along one line, a spin, bands that slide against each other like the teeth of two combs, and rings.
    past.addAssign(vec2(off.x, off.y.negate()).mul(near).mul(bend.stretch).mul(0.06));
    past.addAssign(vec2(off.y.negate(), off.x).mul(near).mul(bend.spin).mul(0.07));
    const tooth = sin(p.x.mul(0.8).add(p.y).mul(9).add(time.angle(0.2)));
    past.addAssign(vec2(0.78, -0.62).mul(tooth.div(abs(tooth).add(0.25))).mul(bend.combs).mul(0.0105));
    past.addAssign(p.div(r.add(0.05)).mul(sin(r.mul(11).sub(time.angle(0.6)))).mul(bend.rings).mul(0.013));
    past.addAssign(swirl2(p.mul(1.1), time.hand(0.35, SWIRL2_ROUND)).mul(bend.melt).mul(0.006));
    past.mulAssign(strength.mul(u.mid.mul(0.7).add(0.65)));
    // The snare slides the bands apart, one way and then the other.
    past.addAssign(vec2(0.62, 0.78).mul(tooth).mul(knock).mul(0.02));
    // Everything drifts outward, a little faster with each kick, and much faster while somebody sings.
    past.addAssign(p.mul(bend.out.mul(-0.007).sub(u.beat.mul(u.motion).mul(0.009))));
    past.mulAssign(ticks);
    past.subAssign(p.div(r.add(0.25)).mul(sings).mul(tune.justNow.mul(2).add(0.36)).mul(u.motion).mul(u.dt).mul(0.8));

    const at = p.add(past);
    const old = canvas.picture.soft(toUv(mix(folded(at, glassFrom).xy, folded(at, glassTo).xy, step(0.5, glassShare))), vec2(float(0.0011).div(u.aspect), 0.0011).mul(sqrt(ticks))).rgb.toVar();
    old.assign(turnHue(old, ticks.mul(0.006)));
    // Under a rim the light cannot leave, so there it dies sooner.
    old.assign(old.mul(exp(ticks.mul(glassTo.y.greaterThan(0.01).select(-0.06, -0.034)))).sub(ticks.mul(0.002)).max(0));
    const peak = max(old.r, max(old.g, old.b));
    old.divAssign(peak.sub(0.3).max(0).mul(ticks).mul(0.6).add(1));

    // Soft balls, in pairs through the middle.
    (balls as Node[]).forEach((ball, i) => {
      const d = min(length(p.sub(ball.xy)), length(p.add(ball.xy))).div(ball.z);
      old.addAssign(jewel(i * 0.31).mul(exp(square(d).mul(-1.6))).mul(ball.w).mul(ticks));
    });
    const sung = flower(p, petalsTo).toVar();
    old.addAssign(sung.rgb.mul(ticks).mul(0.04));
    return vec4(old, 1);
  })() as Node;
  const moveQuad = new QuadMesh(move);

  const points = uniform(5);
  const skip = uniform(2);
  const starThere = uniform(1);
  const treble = uniform(0);
  const loud = u.level.mul(0.5).add(0.5);
  const rays = new Trace({
    uniforms: u, points: 200, copies: 2,
    place: (t, c) => {
      const way = turned(vec2(t, u.wave(t.mul(0.9).add(0.05)).mul(loud).mul(0.09).mul(smoothstep(0, 0.2, t))), sin(time.angle(0.4).add(c.mul(2.1))).mul(0.5).add(c.mul(0.35)).add(0.35));
      return way.mul(1.05);
    },
    width: () => u.kick.mul(0.003).add(0.0035),
    light: (t, c) => jewel(t.mul(0.3).add(c.mul(0.4))).mul(u.level.mul(0.3).add(0.12)).mul(smoothstep(0, 0.12, t)).mul(ticks.min(2)).mul(0.5),
  });
  const star = new Trace({
    uniforms: u, points: 420,
    place: (t) => {
      const n = t.mul(points);
      const corner = (i: Node): Node => {
        const a = mod(i.mul(skip), points).div(points).mul(TAU).add(treble);
        return vec2(cos(a), sin(a));
      };
      const [a, b] = [corner(floor(n)), corner(floor(n).add(1))];
      const edge = b.sub(a);
      const along = fract(n);
      const wavy = u.waveLoop(t).mul(loud).mul(0.09).mul(along.mul(along.oneMinus()).mul(4));
      return mix(a, b, along).add(vec2(edge.y.negate(), edge.x).mul(wavy)).mul(u.heardSoftly(0.07, 0).mul(0.2).add(0.2)).mul(starThere);
    },
    width: () => float(0.0035),
    light: (t) => jewel(t.mul(0.5).add(0.5)).mul(u.level.mul(0.4).add(0.12)).mul(starThere).mul(ticks.min(2)).mul(0.5),
  });

  const show = new NodeMaterial();
  show.fragmentNode = Fn(() => {
    const p = turned(fromUv(), facing).toVar();
    const look = (glass: Node, petals: Node): Node => {
      const q = folded(p, glass).xy.toVar();
      const c = canvas.picture.sample(toUv(q)).rgb.toVar();
      // What is no brighter than all around it sinks, so that wide bright places keep their drawing.
      const about = canvas.picture.soft(toUv(q), vec2(float(0.035).div(u.aspect), 0.035)).rgb;
      c.assign(c.mul(1.9).sub(about.mul(1.05)).max(c.mul(0.1)));
      const light = max(c.r, max(c.g, c.b)).toVar();
      // Deeper darks, purer colours and a glint on the brightest, like cut stones.
      const grey = dot(c, vec3(0.3, 0.5, 0.2));
      c.assign(mix(vec3(grey), c, 1.5).max(0).mul(light.mul(2.6).add(0.06).min(1.5)));
      c.divAssign(max(c.r, max(c.g, c.b)).sub(0.45).max(0).mul(0.9).add(1));
      const sung = flower(q, petals).toVar();
      c.assign(c.mul(sung.w.mul(-0.4).add(1)).add(sung.rgb));
      // A dark seam where glass meets glass.
      const ring = max(glass.y, glass.z);
      c.mulAssign(smoothstep(0.004, 0.03, abs(length(p).sub(ring))).mul(0.75).add(0.25).max(step(ring, 0.01)));
      return c;
    };
    const c = look(glassTo, petalsTo).toVar();
    If(glassShare.lessThan(1), () => { c.assign(mix(look(glassFrom, petalsFrom), c, glassShare)); });
    c.assign(max(c, c.r.mul(0.14)));
    return vec4(mix(seen.picture.sample(uv()).rgb, c, fresh), 1);
  })() as Node;
  const showQuad = new QuadMesh(show);

  const springs = [new Spring(7, 0.22), new Spring(5, 0.18), new Spring(9, 0.25)];
  const rotas = (seed: number) => ({
    mirrors: new Rota(MIRRORS.length, { hold: [11, 20], cross: [2.5, 5] }, seed),
    bends: new Rota(BENDS.length, { hold: [6, 13], cross: [3, 7] }, seed + 1),
    stars: new Rota(8, { hold: [8, 16], cross: [3, 3] }, seed + 2),
  });
  let going: ReturnType<typeof rotas> | null = null;
  let begun = false;
  let dropped = 0;
  let newest = 0;
  let turn = 0;
  let since = 9;
  let sustained = false;
  const CORNERS = [5, 7, 3, 8, 12, 6, 14, 9];
  const set = (glass: Node, { sides, rim, copies, chess }: Mirror) => glass.value.set(sides, rim, copies, Number(chess));

  return {
    name: 'alembic',
    get output() { return seen.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      const calm = 0.4 + 0.6 * u.motion.value;
      const { mirrors, bends, stars } = going ??= rotas(Math.floor(m.time) * 3);
      if (m.drop > dropped + 0.3) {
        mirrors.hurry(1);
        bends.hurry(1);
      }
      dropped = m.drop;
      mirrors.move(m.dt);
      const [before, after] = fixed.mirror === undefined ? [MIRRORS[mirrors.from], MIRRORS[mirrors.to]] : [MIRRORS[fixed.mirror], MIRRORS[fixed.mirror]];
      set(glassFrom, before);
      set(glassTo, after);
      [petalsFrom.value, petalsTo.value, glassShare.value] = [before.petals, after.petals, mirrors.share];
      bends.move(m.dt);
      const [old, now] = fixed.bend === undefined ? [BENDS[bends.from], BENDS[bends.to]] : [BENDS[fixed.bend], BENDS[fixed.bend]];
      for (const key of Object.keys(STILL) as (keyof Bend)[]) bend[key].value = old[key] + (now[key] - old[key]) * bends.share;
      // One star draws itself together before the next one opens.
      stars.move(m.dt);
      const half = stars.share * 2 - 1;
      points.value = CORNERS[half < 0 ? stars.from : stars.to];
      skip.value = starStep(points.value);
      starThere.value = Math.abs(half);

      ticks.value = m.dt * 30 * (0.3 + 0.25 * m.level + 0.6 * m.intensity + 0.9 * m.drop) * calm;
      time.now += m.dt * (0.35 + 0.75 * m.intensity) * calm;
      facing.value = (facing.value + m.dt * (0.03 + 0.07 * m.intensity) * calm) % TAU;
      treble.value = (treble.value + m.dt * (0.1 + 1.3 * m.high) * calm) % TAU;
      tune.hear(m);
      sings.value = Math.min(1, tune.strength * 1.6);
      // A smooth entrance may have no note attack. Wait for a breath before another swell.
      const swell = !sustained && sings.value > 0.3;
      if (swell) sustained = true;
      if (sings.value < 0.15) sustained = false;
      if ((tune.struck === 1 || swell) && since >= 0.4) {
        // Each syllable is a flower of its own, that opens inside the last one and in its gaps. High ones are slender.
        since = 0;
        turn = 1 - turn;
        newest = (newest + 1) % FLOWERS;
        flowers[newest].value.set(0.05, 0.78 - 0.24 * tune.height, 0.25 + 0.75 * sings.value ** 2, turn);
        heights[newest].value = tune.height;
      }
      since += m.dt;
      flowers.forEach(({ value }, i) => {
        // The newest petals follow a held note's volume and pitch. Older flowers drift out.
        const held = i === newest && value.z > 0;
        const drift = held ? (0.8 + 0.5 * sings.value - value.x) * 0.6 : 0.32;
        value.x = Math.min(3, value.x + m.dt * (3.6 * Math.exp(-value.x * 3) + drift) * calm);
        if (held) {
          const follow = 1 - Math.exp(-m.dt / 0.22);
          value.y += (0.78 - 0.24 * tune.height - value.y) * follow;
          heights[i].value += (tune.height - heights[i].value) * follow;
          value.z += (0.5 * sings.value ** 2 - value.z) * (1 - Math.exp(-m.dt / 0.75));
        } else value.z *= Math.exp(-m.dt / 0.75);
      });
      snares.strikes(m);
      knock.value = snares.jolt * u.motion.value;
      springs.forEach((spring, i) => {
        spring.move(m.bass * calm, m.dt);
        const a = 0.35 + 0.3 * Math.sin(time.now * (0.17 + 0.05 * i) + i * 2);
        const out = 0.22 + 0.24 * i + 0.3 * spring.at;
        balls[i].value.set(Math.cos(a) * out, Math.sin(a) * out, 0.07 + 0.05 * Math.abs(spring.at), 0.014 + 0.03 * m.level);
      });

      canvas.advance(renderer, () => {
        moveQuad.render(renderer);
        rays.draw(renderer);
        star.draw(renderer);
      });
      fresh.value = begun ? afterglow(m.dt, 0.1 - 0.05 * tune.struck) : 1;
      begun = true;
      seen.advance(renderer, () => showQuad.render(renderer));
    },
    restart() {
      going = null;
      begun = false;
    },
    resize(w: number, h: number) {
      seen.fit(w, h, h);
      canvas.fit(w, h, quality === 'high' ? 720 : 400);
      begun = false;
    },
    dispose() {
      canvas.dispose();
      seen.dispose();
      rays.dispose();
      star.dispose();
      tune.dispose();
      move.dispose();
      show.dispose();
    },
  };
};
