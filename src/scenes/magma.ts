import { AdditiveBlending, NodeMaterial, PerspectiveCamera, QuadMesh, Scene as Graph, Sprite, SpriteNodeMaterial, Vector2, Vector3, Vector4, type WebGPURenderer } from 'three/webgpu';
import { Break, Fn, If, Loop, abs, cos, cross, dot, exp, float, floor, fract, hash, instanceIndex, length, log, max, min, mix, mod, mx_noise_float, normalize, pow, reflect, select, sin, smoothstep, square, uniform, uv, varying, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { turnHue } from '../render/colour';
import { Feedback, afterglow } from '../render/feedback';
import { SWIRL2_ROUND, swirl2 } from '../render/noise';
import { Tide } from '../render/tide';
import type { Node } from '../render/tsl';
import { Notes } from './notes';
import type { Scene, SceneFactory } from './scene';

/** How far the ground is worked out, in plates from the eye. */
const FAR = 8.2;
/** The smaller this is, the more of the map goes to what is close. */
const CLOSE = 0.9;
/** The pattern of plates repeats after this many, far more than are ever in view. */
const REPEAT = 64;
const TOP = 0.75;

/** Two steady random numbers for each cell of a grid that repeats. */
const chance2 = (cell: Node, salt: number): Node => {
  const c = mod(cell, REPEAT);
  const a = fract(vec3(c.x, c.y, c.x).mul(vec3(0.1031, 0.103, 0.0973)).add(salt * 0.317)).toVar();
  a.addAssign(dot(a, a.yzx.add(33.33)));
  return fract(vec2(a.x.add(a.y), a.x.add(a.z)).mul(vec2(a.z, a.y)));
};

/**
 * Like `swirl2`, but it repeats exactly every `REPEAT` plates, as the plates do, so the ground can roll by for ever.
 * Each wave is how many times it fits in that length each way, and how much it pushes.
 */
const churn = (point: Node, t: Node, waves: [number, number, number][]): Node => {
  const p = vec2(point).toVar();
  const v = vec2(0).toVar();
  waves.forEach(([x, y, amount], i) => {
    const long = Math.hypot(x, y);
    const turn = dot(p, vec2(x, y).mul((Math.PI * 2) / REPEAT)).add(t.mul(0.6 + i * 0.23)).add(i * 1.9);
    const push = vec2(-y / long, x / long).mul(cos(turn).mul(amount)).toVar();
    v.addAssign(push);
    p.addAssign(push.mul(0.5));
  });
  return v;
};

/**
 * A lake of magma under a broken crust. The plates drift, tilt and grind; the cracks between them open to the bass
 * and carry each kick outward as light; and a drop shatters the crust and heaves the pieces up. The ground is drawn
 * from above into a map first, so that looking across it costs little.
 */
export const createMagma: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const high = quality === 'high';
  const steps = high ? 64 : 44;
  const map = new Feedback();
  const canvas = new Feedback();
  const eye = uniform(new Vector3(0, 1.4, 0));
  const aim = uniform(new Vector3(0, 0.2, -3));
  const jitter = uniform(new Vector2());
  /** Where the middle of the map lies in the world, in plates. */
  const over = uniform(new Vector2());
  const grind = uniform(0);
  const shatter = uniform(0);
  /** How far the wave let loose by a drop has run. */
  const front = uniform(0);
  const fresh = uniform(1);
  /** The singer: how far to the side, which way it flies, how strong, and seconds since the last note. */
  const singer = uniform(new Vector4(0, 1, 0, 9));
  const noted = uniform(0);

  // The map is as wide as the view at every distance, and finest close by, so that none of it is wasted.
  const broad = (d: Node): Node => d.mul(1.5).add(1.5).mul(max(u.aspect.div(1.78), 0.7));
  const stretch = Math.log(1 + FAR / CLOSE);
  /** From a place on the ground, sideways and away from the eye, to a place on the map, and back. */
  const toMap = (at: Node): Node => vec2(at.x.div(broad(at.y)).mul(0.5).add(0.5), log(at.y.max(0).div(CLOSE).add(1)).div(stretch));
  const fromMap = (at: Node): Node => {
    const d = exp(at.y.mul(stretch)).sub(1).mul(CLOSE).toVar();
    return vec2(at.x.sub(0.5).mul(2).mul(broad(d)), d);
  };

  /** Nearest plate: its middle, how far to its edge, and two random numbers for it. */
  const plates = (p: Node, salt: number, loose: Node): { edge: Node; from: Node; luck: Node } => {
    const cell = floor(p).toVar();
    const nearest = float(9).toVar();
    const from = vec2(0).toVar();
    const luck = vec2(0).toVar();
    const seed = (at: Node): Node => {
      const c = chance2(at, salt);
      return at.add(0.5).add(sin(c.mul(Math.PI * 2).add(loose)).mul(0.36));
    };
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const at = cell.add(vec2(i, j)).toVar();
        const to = seed(at).sub(p).toVar();
        const d = dot(to, to).toVar();
        If(d.lessThan(nearest), () => {
          nearest.assign(d);
          from.assign(to);
          luck.assign(chance2(at, salt + 5));
        });
      }
    }
    // The border is half way to the next middle along, so measure to that and not to the middle itself.
    const edge = float(9).toVar();
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const to = seed(cell.add(vec2(i, j))).sub(p).toVar();
        const apart = to.sub(from).toVar();
        const wide = dot(apart, apart).toVar();
        If(wide.greaterThan(1e-4), () => { edge.assign(min(edge, dot(to.add(from).mul(0.5), apart.div(wide.sqrt())))); });
      }
    }
    return { edge, from, luck };
  };

  // Red: height of the ground. Green: heat showing. Blue: light from the nearest crack. Alpha: roughness.
  const survey = new NodeMaterial();
  survey.fragmentNode = Fn(() => {
    const here = fromMap(uv()).toVar();
    const p = here.mul(vec2(1, -1)).add(over).toVar();
    const away = length(here.sub(vec2(0, 4.3))).toVar();
    const bend = churn(p, float(2), [[52, 31, 0.5], [-38, 77, 0.42], [101, -44, 0.3], [60, 125, 0.22]]).mul(0.1).toVar();
    const big = plates(p.add(bend), 1, grind);
    // Heat runs outward through the cracks with the bass, from in front of the eye.
    const pulse = u.heardSoftly(0.05, away.mul(0.16)).toVar();
    const wave = exp(square(away.sub(front).div(0.9)).negate()).mul(shatter).toVar();
    const wide = churn(p, grind.mul(0.35), [[9, 5, 0.5], [-6, 13, 0.4], [17, -8, 0.3]]).x.mul(0.05).add(0.05).add(pulse.mul(0.05)).add(shatter.mul(0.035)).max(0.012).toVar();
    const gap = big.edge.sub(wide).toVar();

    const slab = vec2(big.from).toVar();
    const small = plates(slab.mul(2.6).add(bend.mul(1.5)).add(big.luck.mul(40).floor()), 9, float(1.3));
    const split = shatter.mul(0.045).add(pulse.mul(0.012)).add(0.004).mul(smoothstep(0.1, 0.8, small.luck.x.add(shatter))).toVar();
    const crack = small.edge.div(2.6).sub(split).toVar();

    const tilt = dot(slab, big.luck.sub(0.5)).mul(0.42);
    const rough = mx_noise_float(vec3(slab.mul(5), big.luck.x.mul(9))).mul(0.6).add(mx_noise_float(vec3(slab.mul(13), 3)).mul(0.4)).toVar();
    const ropes = sin(length(slab.add(big.luck)).mul(38).add(rough.mul(5))).mul(0.012);
    const heave = wave.mul(big.luck.y.mul(0.35).add(small.luck.y.mul(0.2)).add(0.08)).add(shatter.mul(small.luck.x.sub(0.3)).mul(0.2))
      // A snare makes loose stones hop, each by itself, while the plates lie still.
      .add(smoothstep(0.42, 0.5, small.luck.x).mul(u.snare).mul(u.motion).mul(small.luck.y.mul(0.32).add(0.14)));
    const bob = sin(grind.mul(1.7).add(big.luck.x.mul(20))).mul(0.03).add(u.heardSoftly(0.05, away.mul(0.16).add(0.05)).mul(0.06));
    const crust = big.luck.y.mul(0.13).add(0.13).add(tilt).add(rough.mul(0.05)).add(ropes).add(heave).add(bob).max(0.03).toVar();
    // Edges are pushed up where plates have ground together.
    crust.addAssign(exp(gap.max(0).mul(-13)).mul(0.07));
    const solid = smoothstep(0, 0.045, gap).mul(smoothstep(-0.012, 0.028, crack).mul(0.8).add(0.2)).toVar();
    const height = mix(float(-0.06), crust, solid);
    const heat = smoothstep(0.03, -0.03, gap).max(smoothstep(0.02, -0.01, crack).mul(shatter.mul(1.2).add(pulse.mul(0.5)).add(0.1).min(1)));
    const near = exp(min(gap, crack.add(shatter.mul(0.1).oneMinus().mul(0.1))).max(0).mul(-11));
    return vec4(height.clamp(-0.1, TOP), heat, near.mul(pulse.mul(0.7).add(wave).add(0.35)), rough);
  })() as Node;
  const surveyQuad = new QuadMesh(survey);

  /** The ground at a place. A snare is a short quake, which runs through it in zigzags. */
  const ground = (at: Node): Node => {
    const p = vec2(at);
    return map.picture.peek(toMap(p.add(vec2(sin(p.y.mul(8)).mul(u.snare).mul(u.motion).mul(0.1), 0))));
  };

  const draw = new NodeMaterial();
  draw.fragmentNode = Fn(() => {
    const p = uv().add(jitter).sub(0.5).mul(vec2(u.aspect, -1)).mul(2).toVar();
    const forward = normalize(aim.sub(eye)).toVar();
    const right = normalize(cross(forward, vec3(0, 1, 0))).toVar();
    const up = cross(right, forward);
    const ray = normalize(right.mul(p.x).add(up.mul(p.y)).add(forward.mul(1.5))).toVar();

    // Smoke over the lake, lit from below.
    const drift = swirl2(vec2(ray.x.mul(2.2), ray.y.mul(4.5)), u.clock.hand(0.06, SWIRL2_ROUND)).x;
    const glow = u.heardSoftly(0.06, 0.5).mul(0.5).add(0.3).add(shatter.mul(0.25)).toVar();
    const sky = u.palette(exp(abs(ray.y).mul(-2.4)).mul(0.3).add(0.05).add(drift.mul(0.09))).mul(exp(ray.y.max(0).mul(-2.2)).mul(0.75)).mul(glow).toVar();
    const colour = vec3(sky).toVar();
    const haze = float(0).toVar();
    If(ray.y.lessThan(-0.012), () => {
      const t = max(eye.y.sub(TOP).div(ray.y.negate()), 0).toVar();
      const last = eye.y.add(0.1).div(ray.y.negate()).toVar();
      const g = vec4(0).toVar();
      const at = vec3(0).toVar();
      const gone = float(0).toVar();
      Loop(steps, () => {
        at.assign(eye.add(ray.mul(t)));
        If(eye.z.sub(at.z).greaterThan(FAR), () => { gone.assign(1); Break(); });
        g.assign(ground(vec2(at.x, eye.z.sub(at.z))));
        const over = at.y.sub(g.x).toVar();
        haze.addAssign(g.y.mul(exp(at.y.mul(-4))).mul(0.011));
        If(over.lessThan(t.mul(0.0015)).or(t.greaterThan(last)), () => { Break(); });
        t.addAssign(max(over.mul(0.42), t.mul(0.0035)));
      });
      If(gone.lessThan(0.5), () => {
        const place = vec2(at.x, eye.z.sub(at.z)).toVar();
        const e = t.mul(0.002).add(0.004).toVar();
        const hx = ground(place.add(vec2(e, 0))).x.sub(ground(place.sub(vec2(e, 0))).x);
        const hz = ground(place.add(vec2(0, e))).x.sub(ground(place.sub(vec2(0, e))).x);
        const n = normalize(vec3(hx.negate(), e.mul(2), hz)).toVar();
        const away = length(place.sub(vec2(0, 4.3)));
        const pulse = u.heardSoftly(0.05, away.mul(0.16)).toVar();

        // Crust: nearly black, glassy where it bends, lit by the cracks beside it and faintly by the sky.
        const w = place.mul(vec2(1, -1)).add(over).toVar();
        const stone = u.palette(g.w.mul(0.05).add(0.13)).mul(g.w.mul(0.35).add(0.5)).mul(n.y.mul(0.35).add(0.12)).toVar();
        const side = n.y.oneMinus().clamp(0, 1).toVar();
        stone.addAssign(u.palette(g.z.mul(0.32).add(0.34)).mul(square(g.z)).mul(side.mul(1.9).add(0.22)));
        // Cold light from the sky on what faces it, against all that heat.
        stone.addAssign(turnHue(u.palette(0.36), -1.1).mul(square(n.y)).mul(g.w.mul(0.5).add(0.6).max(0.1)).mul(0.075));
        const shine = pow(max(dot(reflect(ray, n), normalize(vec3(0.2, 0.35, -0.9))), 0), 18);
        stone.addAssign(u.palette(0.5).mul(shine).mul(glow).mul(0.7));

        // Magma: a slow skin of darker wrinkles over white heat.
        const flow = churn(w, grind.mul(0.7), [[16, 8, 0.5], [-11, 24, 0.42], [33, -14, 0.3], [30, 44, 0.22]]).toVar();
        const skin = churn(w.add(flow.mul(0.2)), grind.mul(0.5), [[40, 21, 0.4], [-34, 52, 0.36], [77, -40, 0.3], [58, 90, 0.24]]).x.mul(0.62).add(0.5).clamp(0, 1).toVar();
        const hot = pulse.mul(0.3).add(shatter.mul(0.14)).add(0.3).add(skin.mul(0.5)).min(1).toVar();
        const melt = turnHue(u.palette(hot.mul(0.6).add(0.27)), flow.x.mul(0.18)).mul(hot.mul(hot).mul(1.7).add(0.12));
        const c = mix(stone, melt, smoothstep(0.15, 0.75, g.y)).toVar();
        // Its light falls on the ground below it, and each note runs out from there through the cracks.
        const under = length(place.sub(vec2(singer.x, 2.6))).toVar();
        const cool = turnHue(u.palette(0.7), 2.1).toVar();
        c.addAssign(cool.mul(exp(under.mul(-1.9))).mul(n.y.mul(0.5).add(0.3)).mul(singer.z).mul(0.55));
        const ring = exp(square(under.sub(singer.w.mul(3.4)).div(0.24)).negate()).mul(exp(singer.w.mul(-2))).mul(noted);
        c.addAssign(cool.mul(ring).mul(g.y.mul(2.2).add(g.z.mul(0.5)).add(0.12)));
        const far = smoothstep(2.6, FAR, t).toVar();
        colour.assign(mix(c, sky, far));
      });
    });
    // The singer is a light that flies over the lake, as high as the tune, and draws the last seconds of it behind.
    const flame = float(0).toVar();
    const beads = 26;
    Loop(beads, ({ i }: { i: Node }) => {
      const age = float(i).div(beads).mul(1.5).toVar();
      const tune = u.sung(age).toVar();
      const at = vec3(singer.x.sub(age.mul(singer.y).mul(1.7)), tune.y.mul(1.05).add(0.28), age.mul(-0.5).sub(2.1));
      const near = length(cross(ray, at.sub(eye))).toVar();
      const size = tune.x.mul(0.05).add(0.03).mul(age.mul(-0.35).add(1));
      flame.addAssign(exp(square(near.div(size)).negate()).mul(0.75).add(exp(near.mul(-13)).mul(0.08)).mul(smoothstep(0.05, 0.4, tune.x)).mul(exp(age.mul(-1.5))));
    });
    colour.addAssign(turnHue(u.palette(0.8), 2.1).mul(flame).mul(0.8));
    colour.addAssign(u.palette(0.5).mul(haze.div(haze.add(0.8))).mul(glow.add(0.25)));
    return vec4(mix(canvas.picture.sample(uv()).rgb, colour.clamp(0, 8), fresh), 1);
  })() as Node;
  const quad = new QuadMesh(draw);

  // Sparks: most drift up out of the cracks on the hot air; at a drop, fountains of melt are thrown from a few vents.
  const sparks = high ? 900 : 420;
  const luck = (salt: number): Node => hash(instanceIndex.add(salt * 7919));
  const since = uniform(9);
  const thrown = luck(1).lessThan(0.6);
  const age = fract(u.clock.turns(1 / 50).mul(floor(luck(2).mul(6)).add(5)).add(luck(3)));
  const wind = vec2(sin(u.clock.angle(0.41).add(luck(13).mul(20))), cos(u.clock.angle(0.33).add(luck(14).mul(20)))).mul(0.45).mul(age);
  const risen = vec3(luck(4).sub(0.5).mul(7).add(wind.x.mul(0.7)), age.mul(luck(6).mul(1.4).add(0.6)), luck(5).mul(-6).sub(0.6).add(wind.y.mul(0.5)));
  const vent = floor(luck(7).mul(5));
  const start = vec3(vec2(vent.sub(2).mul(1.15), 0).x.add(hash(vent.add(3)).sub(0.5)), 0, hash(vent.add(11)).mul(-3.4).sub(1.7));
  const wait = since.sub(hash(vent.add(19)).mul(0.5)).sub(luck(8).mul(0.9));
  const turn = luck(9).mul(Math.PI * 2);
  const flown = start.add(vec3(cos(turn).mul(luck(10)).mul(0.75).mul(wait), wait.mul(luck(11).mul(1.5).add(1.7)).sub(wait.mul(wait).mul(1.55)), sin(turn).mul(luck(10)).mul(0.75).mul(wait)));
  const shown = select(thrown, smoothstep(0, 0.05, wait).mul(smoothstep(-0.02, 0.1, flown.y)), smoothstep(0, 0.1, age).mul(smoothstep(1, 0.55, age)).mul(u.high.mul(0.7).add(0.3)));
  const place = select(thrown, flown, risen);
  const spark = new SpriteNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending });
  const distance = length(place.sub(eye));
  const wanted = select(thrown, luck(12).mul(luck(12)).mul(0.012).add(0.004), luck(12).mul(0.004).add(0.002));
  const least = distance.div(u.resolution.y).mul(1.1);
  spark.positionNode = place;
  spark.scaleNode = vec2(max(wanted, least).mul(2)).mul(shown.greaterThan(0.001).toFloat());
  const strong = varying(shown.mul(square(wanted.div(max(wanted, least)))).mul(smoothstep(8, 3, distance)));
  const tone = varying(select(thrown, float(0.98).sub(wait.mul(0.22)).max(0.45), 0.72));
  spark.colorNode = vec4(u.palette(tone).mul(strong).mul(smoothstep(1, 0.2, length(uv().sub(0.5)).mul(2))).mul(1.9), 1);
  spark.opacityNode = float(1);
  const sprite = new Sprite(spark);
  sprite.count = sparks;
  sprite.frustumCulled = false;
  const graph = new Graph();
  graph.add(sprite);
  const camera = new PerspectiveCamera((Math.atan(1 / 1.5) * 360) / Math.PI, 1, 0.05, 40);

  const notes = new Notes();
  const grinding = new Tide(400);
  let first = true;
  let sway = 0;
  let frame = 0;
  let lastDrop = 0;
  let [columns, rows] = [2, 2];

  return {
    name: 'magma',
    get output() { return canvas.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      const calm = u.motion.value;
      grind.value = grinding.move(m.dt * (0.12 + 0.3 * m.intensity + 0.5 * m.drop) * calm);
      sway = (sway + m.dt * 0.1 * calm) % (Math.PI * 200);
      over.value.y = (((over.value.y - m.dt * (0.12 + 0.35 * m.intensity + 0.5 * m.drop) * calm) % REPEAT) + REPEAT) % REPEAT;
      over.value.x = 1.2 * Math.sin(sway * 0.6);
      if (m.drop > lastDrop + 0.3) front.value = since.value = 0;
      lastDrop = m.drop;
      since.value = Math.min(9, since.value + m.dt);
      front.value = Math.min(12, front.value + m.dt * 5.5);
      shatter.value += (Math.min(1, m.drop * 1.3) * calm - shatter.value) * (1 - Math.exp(-m.dt / 0.12));
      eye.value.set(0.35 * Math.sin(sway * 1.3), 1.25 + 0.3 * Math.sin(sway) + 0.15 * m.drop, 0.5);
      aim.value.set(0.5 * Math.sin(sway * 0.9 + 1), 0.05, -2.4);
      map.advance(renderer, () => surveyQuad.render(renderer));
      frame = (frame + 1) % 8;
      jitter.value.set((((frame * 5) % 8) / 8 - 0.5) / columns, (((frame * 3) % 8) / 8 - 0.5) / rows);
      fresh.value = first ? 1 : afterglow(m.dt, 0.05);
      first = false;
      notes.hear(m);
      noted.value = notes.strength * calm;
      const v = singer.value as Vector4;
      const lead = Math.min(1, m.lead * 1.4) * (0.4 + 0.6 * calm);
      v.set(1.1 * Math.sin(sway * 2.2), Math.cos(sway * 2.2), v.z + (lead - v.z) * (1 - Math.exp(-m.dt / 0.08)), notes.ago);
      camera.position.copy(eye.value);
      camera.lookAt(aim.value);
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
    },
    resize(w: number, h: number) {
      ({ width: columns, height: rows } = canvas.fit(w, h, Math.round(h * (high ? 0.7 : 0.55))));
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      map.fit(high ? 720 : 480, high ? 480 : 320, high ? 480 : 320);
    },
    dispose() {
      map.dispose();
      canvas.dispose();
      survey.dispose();
      draw.dispose();
      spark.dispose();
    },
  };
};
