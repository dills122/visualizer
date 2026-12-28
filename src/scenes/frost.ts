import { AdditiveBlending, BufferGeometry, ClampToEdgeWrapping, DoubleSide, Float32BufferAttribute, Mesh, NodeMaterial, OrthographicCamera, PlaneGeometry, QuadMesh, Scene as Graph, Vector4, type Texture, type WebGPURenderer } from 'three/webgpu';
import { Fn, abs, attribute, cos, dot, exp, float, floor, fract, hash, instanceIndex, length, max, min, mix, normalize, positionGeometry, pow, select, sin, smoothstep, square, step, texture, uniform, uv, varying, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { cycle, turnHue } from '../render/colour';
import { Feedback, afterglow, pictureTarget } from '../render/feedback';
import { SWIRL2_ROUND, swirl2 } from '../render/noise';
import type { Node } from '../render/tsl';
import { Notes } from './notes';
import type { Scene, SceneFactory } from './scene';
import { Growth, shards } from './shards';

/** Damp in the air around a crystal. Ice is 1 or more. */
const DAMP = 0.5;

/**
 * A snow crystal that grows to the music, by Clifford Reiter's rule: a cell next to ice keeps all the damp that
 * reaches it, and freezes when it has enough. Loud music makes broad plates and quiet music thin needles, and what
 * was playing as each ring froze stays in the ice as light. At a drop it shatters, and the next begins.
 */
export const createFrost: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const high = quality === 'high';
  const cells = high ? 340 : 260;
  const ice = new Feedback({ wrapS: ClampToEdgeWrapping, wrapT: ClampToEdgeWrapping });
  const broken = pictureTarget();
  const canvas = new Feedback();
  const start = uniform(1);
  const reach = uniform(1.6);
  const feed = uniform(0.001);
  const tone = uniform(0.5);
  const fresh = uniform(1);
  const spin = uniform(0);
  const zoom = uniform(1);
  /** The singer's halo: how wide, how strong, seconds since the last note, and how strong that was. */
  const halo = uniform(new Vector4(0.2, 0, 9, 0));
  /** Seconds since the last crystal broke. */
  const since = uniform(9);
  /** How plainly the falling ones are seen. They copy a crystal once it is worth copying. */
  const shown = uniform(0);

  // Six neighbours each: the grid is a honeycomb, pushed over into squares.
  const cell = (x: number, y: number): Node => ice.picture.sample(uv().add(vec2(x, y).mul(1 / cells)));
  const around = (): Node[] => [[1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]].map(([x, y]) => cell(x, y).toVar());

  // Red: ice and damp. Green and blue: what was heard as it froze. Alpha: 1 for ice, and for cells that touch it.
  const touch = new NodeMaterial();
  touch.fragmentNode = Fn(() => {
    const here = cell(0, 0).toVar();
    const most = around().reduce((m: Node, c) => max(m, c.r), here.r);
    return vec4(here.rgb, step(1, most));
  })() as Node;
  const touchQuad = new QuadMesh(touch);

  const grow = new NodeMaterial();
  grow.fragmentNode = Fn(() => {
    const here = cell(0, 0).toVar();
    // What touches ice holds on to its damp, so as far as the rest of the air can tell it is dry.
    const damp = around().reduce((sum: Node, c) => sum.add(c.r.mul(c.a.oneMinus())), float(0)).div(6);
    const free = here.r.mul(here.a.oneMinus()).toVar();
    const next = free.add(damp.sub(free).mul(reach.mul(0.5))).add(here.r.add(feed).mul(here.a)).min(3).toVar();
    const froze = next.greaterThanEqual(1).and(here.r.lessThan(1));
    const kept = select(froze, vec2(tone, u.level), here.gb).toVar();
    // The air at the edge of the grid never runs dry.
    const p = uv().mul(cells).floor().toVar();
    const border = step(p.x.min(p.y), 0.5).max(step(cells - 1.5, p.x.max(p.y)));
    const seed = step(length(uv().mul(cells).sub(cells / 2 + 0.5)), 0.6);
    return vec4(mix(vec3(mix(next, float(DAMP), border), kept), vec3(mix(float(DAMP), float(1.4), seed), tone, 0.5), start), 1);
  })() as Node;
  const growQuad = new QuadMesh(grow);

  /** Out of focus around the crystal: slow coloured lights in the cold. `near` is how close they are held. */
  const night = (p: Node, near: Node): Node => {
    const bend = swirl2(p.mul(0.9), u.clock.hand(0.045, SWIRL2_ROUND)).toVar();
    const q = p.add(bend.mul(0.3)).toVar();
    const c = u.palette(q.y.mul(0.1).add(bend.x.mul(0.06)).add(0.1)).mul(0.35).toVar();
    [[-0.62, 0.22, 0.05, 0.46], [0.58, -0.2, 0.3, 0.66], [0.12, 0.46, 0.6, 0.85], [-0.3, -0.42, 0.15, 0.56]].forEach(([x, y, pitch, shade], i) => {
      const d = length(q.sub(vec2(sin(u.clock.angle(0.07 + i * 0.013).add(i)).mul(0.14).add(x), y)));
      c.addAssign(turnHue(u.palette(shade), i % 2 ? 0.7 : -0.5).mul(exp(d.mul(-5).div(near))).mul(u.heardSoftly(pitch, 0.05).mul(0.8).add(0.25)).mul(near));
    });
    return c;
  };

  const back = new NodeMaterial();
  back.fragmentNode = Fn(() => vec4(night(uv().sub(0.5).mul(vec2(u.aspect, -1)), float(0.32)), 1))() as Node;
  const backQuad = new QuadMesh(back);

  /** From a place on the crystal to a place on its grid. */
  const grid = (p: Node): Node => vec2(p.x.sub(p.y.div(Math.sqrt(3))), p.y.mul(2 / Math.sqrt(3))).mul(0.475).add(0.5);

  const pieces = shards(high ? 15 : 11);
  const geometry = new BufferGeometry();
  const flat = (f: (p: (typeof pieces)[number], i: number) => number[]) => pieces.flatMap((p) => [0, 1, 2].flatMap((i) => f(p, i)));
  geometry.setAttribute('position', new Float32BufferAttribute(flat((p, i) => [...p.corners[i], 0]), 3));
  geometry.setAttribute('middle', new Float32BufferAttribute(flat((p) => [...p.middle, p.luck]), 3));
  geometry.setAttribute('corner', new Float32BufferAttribute(flat((_, i) => [0, 1, 2].map((k) => (k === i ? 1 : 0))), 3));

  /** A crystal, drawn as shards that lie together until `age` says they have flown apart. */
  const crystal = (picture: Node, age: Node, size: Node, shatters: boolean): { graph: Graph; material: NodeMaterial } => {
    const middle = attribute('middle', 'vec3');
    const luck = middle.z;
    // Only when it really breaks do its edges catch the light: at every snare that would flash.
    const apart = shatters ? smoothstep(0, 0.05, age) : float(0);
    const turnBy = age.mul(luck.sub(0.5)).mul(7);
    const roll = (v: Node, a: Node): Node => vec2(v.x.mul(cos(a)).sub(v.y.mul(sin(a))), v.x.mul(sin(a)).add(v.y.mul(cos(a))));
    const place = Fn(() => {
      const local = positionGeometry.xy.sub(middle.xy);
      // Each piece tumbles about an axis of its own.
      const axis = luck.mul(40);
      const l = roll(local, axis).toVar();
      const tip = vec3(roll(vec2(l.x, l.y.mul(cos(turnBy))), axis.negate()), l.y.mul(sin(turnBy))).toVar();
      const r = length(middle.xy).toVar();
      const out = middle.xy.div(max(r, 0.02)).mul(fract(luck.mul(17)).mul(0.9).add(0.35)).mul(float(1).sub(exp(age.mul(-1.3)))).mul(0.95);
      const p = vec3(middle.xy.add(out), 0).add(tip).toVar();
      const lie = roll(p.xy, spin).toVar();
      const near = p.z.add(fract(luck.mul(31)).sub(0.25).mul(age).mul(0.75)).toVar();
      // The whole crystal rocks a little, so that light runs over its faces.
      near.addAssign(lie.x.mul(sin(u.clock.angle(0.33))).mul(0.16).add(lie.y.mul(cos(u.clock.angle(0.27))).mul(0.16)));
      const seen = lie.mul(size).div(near.mul(-0.55).add(1).max(0.18));
      seen.y.subAssign(age.mul(age).mul(0.16));
      return vec4(seen.x.div(u.aspect).mul(2), seen.y.mul(2), 0, 1);
    });
    const material = new NodeMaterial();
    material.vertexNode = place();
    material.transparent = true;
    material.side = DoubleSide;
    material.depthTest = material.depthWrite = false;
    const on = varying(positionGeometry.xy);
    const corner = varying(attribute('corner', 'vec3'));
    const facing = varying(cos(turnBy));
    const own = varying(luck);
    material.fragmentNode = Fn(() => {
      const read = (x: number, y: number): Node => picture.sample(grid(on.add(vec2(x, y).mul(2.1 / cells)))).r.max(0.88);
      const here = picture.sample(grid(on)).toVar();
      const slopeOver = (w: number): Node => vec2(read(w, 0).sub(read(-w, 0)), read(0, w).sub(read(0, -w)));
      // Fine edges, and under them the broad bevel of each branch.
      const slope = slopeOver(1).mul(1.1).add(slopeOver(3.2).mul(1.9)).toVar();
      const n = normalize(vec3(slope.mul(-1.5), 1)).toVar();
      n.assign(normalize(vec3(roll(n.xy, spin), n.z.mul(facing).add(0.001))));
      const solid = smoothstep(0.9, 1.0, here.r).toVar();
      const r = length(on).toVar();
      const steep = n.z.abs().oneMinus().toVar();
      const p = roll(on, spin).mul(size).toVar();
      // Clear ice shows the lights behind it from somewhere else, each colour from a slightly different place.
      const aside = n.xy.add(own.sub(0.5).mul(apart)).toVar();
      const through = night(p.add(aside.mul(0.7)), float(1.2)).mul(steep.mul(1.2).add(0.2)).toVar();
      // Ice between crossed polarisers: its thickness turns into bands of colour that follow every ridge.
      const thick = read(0, 0).sub(0.88).add(read(3, 0).add(read(-3, 0)).add(read(0, 3)).add(read(0, -3)).sub(0.88 * 4).mul(0.35)).toVar();
      const band = turnHue(cycle(u, thick.mul(0.42).add(r.mul(0.55)).sub(u.flow.turns(0.035)).add(own.mul(apart).mul(0.4))), thick.mul(0.5).sub(0.45)).toVar();
      const body = through.add(band.mul(thick.min(1.3).mul(0.34).add(0.12)).mul(u.heardSoftly(0.08, r.mul(0.5)).mul(0.9).add(0.45))).toVar();
      // Rings that remember: each lights again when its own pitch comes round, running outward from the middle.
      const voice = u.heardSoftly(here.g, r.mul(0.7)).toVar();
      body.addAssign(turnHue(cycle(u, here.g.mul(0.8).add(0.1)), r.mul(1.4).sub(0.5)).mul(here.b.mul(0.7).add(0.3)).mul(square(voice)).mul(1.5));
      // Facets, under a lamp that goes round.
      const lampAt = normalize(vec3(cos(u.clock.angle(0.21)).mul(0.85), sin(u.clock.angle(0.21)).mul(0.85), 0.5)).toVar();
      const half = normalize(lampAt.add(vec3(0, 0, 1)));
      body.addAssign(mix(vec3(0.8), u.palette(0.97), 0.6).mul(pow(max(dot(n, half), 0), 24)).mul(smoothstep(0.05, 0.3, steep)).mul(0.85));
      // The growing edge, where frost is newest, is white.
      const edge = smoothstep(0.88, 0.98, here.r).mul(smoothstep(1.14, 1.0, here.r));
      body.addAssign(mix(vec3(0.7), u.palette(0.95), 0.6).mul(edge).mul(0.8));
      // Broken edges catch the light.
      const border = min(corner.x, min(corner.y, corner.z));
      body.addAssign(mix(vec3(1), cycle(u, own.mul(3)), 0.5).mul(exp(border.mul(-34))).mul(apart).mul(1.1));
      const gone = smoothstep(3.4, 1.2, age);
      const glare = facing.abs().oneMinus().mul(apart).mul(0.8);
      return vec4(body.add(u.palette(0.95).mul(glare)), solid.mul(0.9).mul(gone));
    })() as Node;
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    const graph = new Graph();
    graph.add(mesh);
    return { graph, material };
  };

  const brokenPicture = texture(broken.texture) as Node;
  /** Whole. Not a plain number: a shader compiler may work those out by rules of its own. */
  const whole = uniform(0);
  const now = crystal(ice.picture, whole, zoom, false);
  const old = crystal(brokenPicture, since, zoom, true);
  // Others like it, further off or nearer, falling and turning over.
  const few = high ? 26 : 16;
  const flakes = new NodeMaterial();
  const luck = (salt: number): Node => hash(instanceIndex.add(salt * 7919));
  const deep = luck(1);
  const wide = mix(float(0.035), 0.19, pow(deep, 3));
  flakes.vertexNode = Fn(() => {
    // Each falls and turns a whole number of times while the clock goes round once.
    const fall = fract(u.clock.turns(0.001625).mul(floor(luck(2).mul(5)).add(4)).mul(deep.add(0.5).mul(4).floor()).add(luck(3)));
    const a = u.clock.angle(0.01).mul(floor(luck(4).mul(50)).sub(25)).add(luck(5).mul(6));
    const lean = u.clock.angle(0.01).mul(floor(luck(6).mul(30)).add(15)).add(luck(7).mul(6));
    const c = positionGeometry.xy.mul(vec2(cos(lean).mul(0.75).add(0.1), 1));
    const p = vec2(c.x.mul(cos(a)).sub(c.y.mul(sin(a))), c.x.mul(sin(a)).add(c.y.mul(cos(a)))).mul(wide);
    const x = luck(8).sub(0.5).mul(u.aspect.add(0.3)).add(sin(u.clock.angle(0.2).add(luck(9).mul(6))).mul(0.06));
    return vec4(p.x.add(x).div(u.aspect).mul(2), p.y.add(fall.mul(-1.5).add(0.75)).mul(2), 0, 1);
  })();
  flakes.transparent = true;
  flakes.side = DoubleSide;
  flakes.depthTest = flakes.depthWrite = false;
  flakes.blending = AdditiveBlending;
  const spread = varying(positionGeometry.xy);
  const far = varying(deep);
  const own = varying(luck(10));
  flakes.fragmentNode = Fn(() => {
    // The nearest and the furthest are out of focus.
    const blur = abs(far.sub(0.55)).mul(0.05).add(0.004).toVar();
    const read = (x: number, y: number): Node => smoothstep(0.88, 1.02, brokenPicture.sample(grid(spread.add(vec2(x, y).mul(blur)))).r);
    const sum = read(1, 0).add(read(-1, 0)).add(read(0, 1)).add(read(0, -1)).add(read(0, 0)).div(5).toVar();
    const slope = read(1, 0.6).sub(read(-1, -0.6));
    const light = turnHue(cycle(u, own.add(length(spread).mul(0.5))), own.sub(0.5));
    return vec4(light.mul(sum).mul(slope.mul(0.7).add(0.55).max(0.1)).mul(u.heardSoftly(own, 0.1).mul(0.6).add(0.14)).mul(shown), 1);
  })() as Node;
  const card = new PlaneGeometry(2, 2);
  const fallen = new Mesh(card, flakes);
  (fallen as unknown as { count: number }).count = few;
  fallen.frustumCulled = false;
  const storm = new Graph();
  storm.add(fallen);

  const keep = new NodeMaterial();
  keep.fragmentNode = vec4(ice.picture.sample(uv()).rgb, 1);
  const keepQuad = new QuadMesh(keep);
  const camera = new OrthographicCamera();

  const raw = new Feedback();
  const show = new NodeMaterial();
  show.fragmentNode = Fn(() => {
    const now = raw.picture.sample(uv()).rgb.toVar();
    // The singer is a halo, as ice in the air draws round the moon: the higher the tune, the wider. Each note lets
    // another ring go from it, and lights two mock suns at its sides.
    const p = uv().sub(0.5).mul(vec2(u.aspect, -1)).toVar();
    const r = length(p).toVar();
    const off = r.sub(halo.x).toVar();
    const thin = halo.y.mul(0.007).add(0.004).toVar();
    // Sharp and warm on the inside, soft and blue without, as in the sky.
    const ring = exp(square(off.div(thin)).negate()).add(exp(off.max(0).mul(-24)).mul(smoothstep(-0.01, 0.004, off)).mul(0.36)).mul(halo.y);
    const hue = turnHue(u.palette(0.8), off.mul(16).clamp(-0.6, 1.4).add(1.3));
    now.addAssign(hue.mul(ring).mul(0.8));
    const gone = halo.x.add(halo.z.mul(0.42));
    now.addAssign(turnHue(u.palette(0.8), 1.9).mul(exp(square(r.sub(gone).div(0.008)).negate())).mul(exp(halo.z.mul(-3.6))).mul(halo.w).mul(0.45));
    const sun = length(vec2(abs(p.x).sub(halo.x), p.y)).toVar();
    now.addAssign(u.palette(0.95).mul(exp(sun.mul(-26))).mul(exp(halo.z.mul(-3.2))).mul(halo.w).mul(0.7));
    return vec4(mix(canvas.picture.sample(uv()).rgb, now.clamp(0, 8), fresh), 1);
  })() as Node;
  const showQuad = new QuadMesh(show);

  const notes = new Notes();
  let growth = new Growth(cells * 2.6);
  let first = true;
  let copied = false;
  let early = cells;

  return {
    name: 'frost',
    get output(): Texture { return canvas.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      const calm = u.motion.value;
      const { steps, broke } = growth.step(m.dt, m);
      since.value = Math.min(9, since.value + m.dt * (0.4 + 0.6 * calm));
      const worth = !copied && growth.grown > cells * 1.1;
      if (broke || worth) {
        renderer.setRenderTarget(broken);
        keepQuad.render(renderer);
        renderer.setRenderTarget(null);
        copied = true;
      }
      if (broke) {
        since.value = 0;
        start.value = 1;
      }
      shown.value = Math.min(1, shown.value + (copied ? m.dt / 3 : 0));
      // What the ring now freezing will remember: the loudest pitch, and how loud.
      let loudest = 0;
      for (let i = 1; i < m.spectrum.length; i++) if (m.spectrum[i] > m.spectrum[loudest]) loudest = i;
      tone.value += (loudest / 63 - tone.value) * (1 - Math.exp(-m.dt / 0.12));
      reach.value = 1.15 + 1.05 * m.level;
      feed.value = 0.0012 + 0.004 * m.bass * m.intensity;
      // The first is well on its way when the scene opens. A few steps a frame, so nothing stalls.
      const extra = Math.min(early, 12);
      early -= extra;
      growth.grown += extra;
      for (let i = 0; i < Math.max(steps + extra, start.value); i++) {
        ice.advance(renderer, () => touchQuad.render(renderer));
        ice.advance(renderer, () => growQuad.render(renderer));
        start.value = 0;
      }
      spin.value = (spin.value + m.dt * (0.04 + 0.1 * m.intensity) * calm) % (Math.PI * 2);
      const wanted = 0.68 + 0.16 * Math.sin(u.clock.now * 0.11) + 0.05 * m.beatPulse * calm;
      zoom.value += (wanted - zoom.value) * (1 - Math.exp(-m.dt / 0.15));
      notes.hear(m);
      const h = halo.value as Vector4;
      const quick = 1 - Math.exp(-m.dt / 0.16);
      h.set(h.x + (0.13 + 0.33 * m.pitch - h.x) * quick, h.y + (Math.min(1, m.lead * 1.4) - h.y) * quick, notes.ago, notes.strength * calm);
      // A snare cracks the crystal: its pieces start apart by a hair, and close again.
      whole.value = 0.026 * m.snare * calm;
      raw.advance(renderer, () => {
        backQuad.render(renderer);
        const clear = renderer.autoClear;
        renderer.autoClear = false;
        renderer.render(storm, camera);
        renderer.render(now.graph, camera);
        renderer.render(old.graph, camera);
        renderer.autoClear = clear;
      });
      fresh.value = first ? 1 : afterglow(m.dt, 0.04);
      first = false;
      canvas.advance(renderer, () => showQuad.render(renderer));
    },
    restart() {
      first = true;
      copied = false;
      early = cells;
      shown.value = 0;
      start.value = 1;
      since.value = 9;
      growth = new Growth(cells * 2.6);
    },
    resize(w: number, h: number) {
      const rows = Math.round(h * (high ? 1 : 0.8));
      raw.fit(w, h, rows);
      canvas.fit(w, h, rows);
      ice.fit(cells, cells, cells);
      broken.setSize(cells, cells);
    },
    dispose() {
      for (const t of [ice, broken, canvas, raw, geometry, touch, grow, back, keep, show, flakes, card, now.material, old.material]) t.dispose();
    },
  };
};
