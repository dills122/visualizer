import { AdditiveBlending, BufferGeometry, DoubleSide, Float32BufferAttribute, Matrix4, Mesh, NodeMaterial, NormalBlending, PerspectiveCamera, QuadMesh, Scene as Graph, Sprite, SpriteNodeMaterial, Vector3, Vector4, type WebGPURenderer } from 'three/webgpu';
import { Fn, abs, atan, cameraProjectionMatrix, cameraViewMatrix, cross, dot, exp, float, floor, fract, hash, instanceIndex, length, max, mix, mod, normalize, positionGeometry, pow, select, sin, smoothstep, square, texture, uniform, uv, varying, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { cycle, turnHue } from '../render/colour';
import { Feedback, afterglow } from '../render/feedback';
import { SWIRL2_ROUND, swirl2 } from '../render/noise';
import { Past } from '../render/past';
import { Trace } from '../render/trace';
import type { Node } from '../render/tsl';
import { createDust } from './dust';
import { Constellation, LAYERS, Moods, POLES, Wardrobe, type Layer } from './motes';
import type { Scene, SceneFactory } from './scene';
import { Snares } from './drums';

/** How large the magnets are. */
const BALL = 0.34;
/** Points along each hair-thin tail. */
const TAIL = 12;
/** Zigzags in each wire blade, and points along its lines, so that every corner falls on one. */
const LATTICE = 13;

/**
 * After Magnetosphere, which became the iTunes visualizer: one constellation of charged motes, each tied to a pitch of
 * its own, that swarms round wandering magnets, and seven ways to draw it. Every phrase brings another.
 */
export const createMagnet: SceneFactory = (context): Scene => {
  const { uniforms: u, quality } = context;
  const high = quality === 'high';
  const count = high ? 420 : 260;
  const blades = high ? 150 : 96;
  const dust = createDust(context);
  const motes = new Constellation(count);
  const wardrobe = new Wardrobe();
  const moods = new Moods();
  const snares = new Snares();
  const past = new Past(count, 1);
  const weight = Object.fromEntries(LAYERS.map((layer) => [layer, uniform(0)])) as unknown as Record<Layer, Node>;
  const magnets = Array.from({ length: POLES }, () => uniform(new Vector4()));
  const poles = uniform(4);
  const view = uniform(new Matrix4());
  /** How large the magnets that are in use have grown. */
  const sizes = Array.from({ length: POLES }, () => uniform(0));
  const sings = uniform(0);
  const hue = uniform(0.4);
  const jolt = uniform(0);
  /** How far off things are sharp. */
  const focus = uniform(5);

  const chance = (of: Node, salt: number): Node => hash(float(of).add(salt * 7919));
  const one = (of: Node, all: Node[]): Node => all.reduceRight((rest, value, i) => (i === all.length - 1 ? value : select(of.lessThan(i + 0.5), value, rest)), all[0]);
  const mote = (i: Node, age: Node | number): Node => past.at(i, age);
  const magnetOf = (i: Node): Node => one(mod(i, poles), magnets);
  /** The colour of a mote. All that hangs on one magnet is of one family. */
  const tint = (i: Node): Node => turnHue(cycle(u, mod(i, poles).mul(0.19).add(chance(i, 1).mul(0.16)).add(u.flow.turns(0.01))), chance(i, 2).sub(0.5).mul(0.7));
  const voice = u.dye(hue);
  /** How much the singer has woken it: these take the singer's colour. */
  const woken = (loud: Node): Node => smoothstep(0.35, 0.9, loud).mul(sings);
  const LIGHT = vec3(0.2126, 0.7152, 0.0722);
  /** That colour in place of another, no brighter and no darker, or every word would be a flash. */
  const sungOver = (colour: Node, amount: Node): Node => {
    const own = voice.add(0.03).toVar();
    return mix(colour, own.mul(dot(colour, LIGHT).div(dot(own, LIGHT))).min(1.6), amount);
  };
  const dressed = (i: Node, loud: Node): Node => sungOver(tint(i), woken(loud).mul(0.9));

  const additive = () => new SpriteNodeMaterial({ transparent: true, depthWrite: false, depthTest: true, blending: AdditiveBlending });
  const sprite = (material: SpriteNodeMaterial, n: number, order: number): Sprite => {
    const s = new Sprite(material);
    s.count = n;
    s.frustumCulled = false;
    s.renderOrder = order;
    return s;
  };
  const index = float(instanceIndex);
  const radius = length(uv().sub(0.5)).mul(2);
  const depthOf = (at: Node): Node => cameraViewMatrix.mul(vec4(at, 1)).z.negate();

  // Motes: small suns in all sizes. What is near is large and out of focus.
  const glow = additive();
  {
    const m = mote(index, 0).toVar();
    const deep = depthOf(m.xyz).toVar();
    const own = pow(chance(index, 3), 3).mul(0.1).add(0.022).mul(m.w.mul(1.15).add(0.85));
    const blur = abs(deep.sub(focus)).div(max(deep, 0.4)).mul(0.13);
    const size = max(own.add(blur), deep.div(u.resolution.y).mul(1.4)).toVar();
    glow.positionNode = m.xyz;
    glow.scaleNode = vec2(size.mul(2.2)).mul(weight.mote.greaterThan(0.004).select(1, 0));
    const soft = varying(blur.div(own.add(blur)));
    const light = varying(dressed(index, m.w).mul(square(own.div(size))).mul(m.w.mul(0.35).add(0.85)).mul(weight.mote).mul(smoothstep(0.4, 1.2, deep)));
    // Sharp ones have a white heart, blurred ones are even discs.
    const heart = exp(square(radius.mul(2.6)).negate()).mul(2.4).add(square(max(radius.oneMinus(), 0)).mul(0.5));
    glow.colorNode = vec4(light.mul(mix(heart, smoothstep(1, 0.75, radius).mul(0.8), soft)).add(light.mul(exp(square(radius.mul(5)).negate())).mul(soft.oneMinus()).mul(2)), 1);
  }

  // Three white-hot balls of light with wide halos, on the first three magnets. The third is the singer's, and swells.
  const suns = additive();
  {
    const at = one(index, magnets.slice(0, 3)).toVar();
    suns.positionNode = at.xyz;
    const sung = smoothstep(1.5, 1.6, index).mul(sings).toVar();
    suns.scaleNode = vec2(at.w.mul(0.5).add(1.5).add(sung.mul(1.5))).mul(weight.sun.greaterThan(0.004).select(1, 0)).mul(2.2);
    const core = smoothstep(0.125, 0.085, radius).mul(1.7);
    const halo = exp(radius.mul(-7)).mul(1.2).add(square(max(radius.oneMinus(), 0)).mul(0.13)).mul(smoothstep(1, 0.7, radius));
    suns.colorNode = vec4(mix(u.palette(0.97), vec3(1), 0.5).mul(core).add(sungOver(cycle(u, varying(index).mul(0.3).add(u.flow.turns(0.01))), varying(sung)).mul(halo)).mul(weight.sun), 1);
  }

  // The magnets: black balls that mirror what is round them, or in the paper style flat discs in a dotted ring.
  const balls = new SpriteNodeMaterial({ transparent: true, depthWrite: true, depthTest: true, blending: NormalBlending, alphaTest: 0.02 });
  const shows = weight.ball.max(weight.paper);
  {
    const at = one(index, magnets).toVar();
    const wide = one(index, sizes).mul(BALL);
    balls.positionNode = at.xyz;
    balls.scaleNode = vec2(wide.mul(at.w.mul(0.35).add(1)).mul(2)).mul(shows.greaterThan(0.02).select(1, 0));
    const rim = pow(radius.min(1), 7);
    const dark = u.palette(0.1).mul(0.05).add(cycle(u, varying(mod(index, poles)).mul(0.19).add(u.flow.turns(0.01))).mul(rim).mul(0.35));
    const flat = mix(u.palette(0.03).mul(0.5), u.palette(0.95), smoothstep(0.62, 0.6, radius));
    balls.colorNode = vec4(mix(dark, flat, weight.paper), smoothstep(1, 0.96, radius).mul(shows));
  }

  // What the balls mirror: every mote once more, on the nearest ball, squeezed and bent toward its rim.
  const gleams = additive();
  gleams.depthTest = false;
  {
    const m = mote(index, 0).toVar();
    const ball = magnetOf(index).toVar();
    const wide = one(mod(index, poles), sizes).mul(BALL).mul(ball.w.mul(0.35).add(1)).toVar();
    const centre = cameraViewMatrix.mul(vec4(ball.xyz, 1)).xyz.toVar();
    const toward = normalize(cameraViewMatrix.mul(vec4(m.xyz, 1)).xyz.sub(centre)).toVar();
    // It is seen where the ball's face looks halfway between the mote and the eye.
    const face = normalize(toward.add(normalize(centre.negate()))).toVar();
    const side = max(length(face.xy), 1e-4).toVar();
    const reach = wide.mul(0.93);
    // The basis of the camera, from the rows of its matrix, to go from the view back to the world.
    const [right, up] = [vec3(cameraViewMatrix.element(0).x, cameraViewMatrix.element(1).x, cameraViewMatrix.element(2).x), vec3(cameraViewMatrix.element(0).y, cameraViewMatrix.element(1).y, cameraViewMatrix.element(2).y)];
    gleams.positionNode = ball.xyz.add(right.mul(face.x.mul(reach))).add(up.mul(face.y.mul(reach)));
    const size = m.w.mul(0.05).add(0.022).mul(chance(index, 3).add(0.6));
    gleams.scaleNode = vec2(size.mul(face.z.clamp(0.16, 1)), size.mul(side.mul(1.9).add(1))).mul(2).mul(weight.ball.greaterThan(0.004).select(1, 0));
    gleams.rotationNode = atan(face.y, face.x);
    gleams.colorNode = vec4(varying(dressed(index, m.w).mul(m.w.mul(0.5).add(0.6)).mul(weight.ball).mul(smoothstep(0, 0.15, face.z))).mul(square(max(radius.oneMinus(), 0))).mul(1.6), 1);
  }

  /** Whether something that is behind a ball at this place on the screen can be seen, for lines, which have no depth. */
  const onScreen = (at: Node): Node => {
    const p = view.mul(vec4(at, 1)).toVar();
    return vec3(p.xy.div(max(p.w, 0.05)).mul(vec2(u.aspect, 1)).mul(0.5), p.w);
  };
  const fades = (w: Node): Node => smoothstep(0.5, 1.4, w).mul(exp(w.sub(5).mul(-0.22)).min(1.4));

  // Each mote draws a hair-thin tail after it.
  const tails = new Trace({
    uniforms: u, points: TAIL, copies: count,
    place: (t, i) => onScreen(mote(i, float(t).clamp(0, 1).mul(0.85)).xyz).xy,
    width: () => float(0.0011),
    light: (t, i) => {
      const m = mote(i, float(t).clamp(0, 1).mul(0.85)).toVar();
      return dressed(i, m.w).mul(square(t.oneMinus())).mul(m.w.mul(0.5).add(0.65)).mul(fades(onScreen(m.xyz).z)).mul(weight.tail);
    },
  });
  // A thin ray from the magnet through every mote, as on the head of a dandelion.
  const rays = new Trace({
    uniforms: u, points: 4, copies: count,
    place: (t, i) => {
      const m = mote(i, 0).toVar();
      return onScreen(mix(magnetOf(i).xyz, m.xyz, t)).xy;
    },
    width: () => float(0.0012),
    light: (t, i) => {
      const m = mote(i, 0).toVar();
      return dressed(i, m.w).mul(m.w.mul(0.5).add(0.5)).mul(float(t).mul(0.75).add(0.25)).mul(fades(onScreen(m.xyz).z)).mul(smoothstep(0.1, 0.3, t)).mul(weight.ray);
    },
  });

  /** The motes that carry blades are spread evenly among all. */
  const carrier = (blade: Node): Node => floor(blade.mul(count / blades));
  /**
   * A place on a blade: from the magnet out to its mote, bent the way the mote came, and shaped like a leaf. Blades grow as
   * their style comes on and wither as it goes, since half-faded ones would look like dirt.
   */
  const onBlade = (blade: Node, t: Node, side: Node, grown: Node) => {
    const i = carrier(blade).toVar();
    const m = mote(i, 0).toVar();
    const then = mote(i, 0.55).xyz;
    const root = magnetOf(i).xyz.toVar();
    const tip = root.add(m.xyz.sub(root).mul(m.w.mul(0.45).add(1.12)).mul(grown)).toVar();
    const bend = root.add(then.sub(root).mul(0.62)).toVar();
    const at = mix(mix(root, bend, t), mix(bend, tip, t), t);
    const along = mix(bend.sub(root), tip.sub(bend), t);
    const axis = normalize(vec3(chance(i, 5), chance(i, 6), chance(i, 7)).sub(0.5).add(vec3(0.01, 0.02, 0.03)));
    const flat = cross(along, axis).toVar();
    const wide = pow(float(t).clamp(0, 1), 0.75).mul(float(t).clamp(0, 1).oneMinus()).mul(m.w.mul(0.5).add(0.62)).mul(chance(i, 8).mul(0.5).add(0.6)).mul(0.95).mul(grown);
    return { at: at.add(flat.div(max(length(flat), 1e-3)).mul(wide).mul(side)), m, i };
  };
  const grown = (layer: Layer): Node => smoothstep(0, 1, weight[layer]);
  const leaf = strip(high ? 22 : 16);
  const shape = (material: NodeMaterial, layer: 'glass' | 'paper') => {
    const [t, side] = [positionGeometry.x, positionGeometry.y];
    const { at, m, i } = onBlade(index, t, side, grown(layer));
    material.vertexNode = cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(at, 1));
    // Multisampling reads slightly past a triangle's edge, and on a sliver far past it.
    return { t: varying(t).clamp(0, 1), side: varying(side).clamp(-1, 1), loud: varying(m.w).clamp(0, 1.3), colour: varying(dressed(i, m.w)).clamp(0, 2), i: varying(i) };
  };
  const petals = (material: NodeMaterial, order: number): Mesh => {
    const mesh = new Mesh(leaf, material);
    (mesh as unknown as { count: number }).count = blades;
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    return mesh;
  };

  // Clear glass: hardly there in the middle, bright along the rim and the rib, and white where many lie over each other.
  const glass = new NodeMaterial();
  glass.transparent = true;
  glass.side = DoubleSide;
  glass.blending = AdditiveBlending;
  glass.depthWrite = false;
  {
    const { t, side, loud, colour } = shape(glass, 'glass');
    const edge = abs(side);
    const rim = pow(edge, 9).mul(0.75).add(smoothstep(0.05, 0, edge).mul(0.12));
    const fill = smoothstep(0, 0.5, t).mul(0.09).add(0.05).add(edge.mul(0.05));
    const sheen = pow(sin(t.mul(3.1).add(side.mul(0.9)).add(u.clock.angle(0.35))).mul(0.5).add(0.5).max(0), 9).mul(0.22);
    glass.fragmentNode = vec4(colour.mul(rim.add(fill).add(sheen)).mul(loud.mul(0.25).add(0.65)).mul(weight.glass), 1);
  }
  // Cut from paper: the same blades flat and opaque, in three plain colours.
  const paper = new NodeMaterial();
  paper.side = DoubleSide;
  paper.depthWrite = true;
  {
    const { side, loud, i } = shape(paper, 'paper');
    const kind = floor(chance(floor(i.add(0.5)), 9).mul(4));
    const sheet = select(kind.lessThan(0.5), u.palette(0.95), select(kind.lessThan(1.5), u.palette(0.06).mul(0.6), select(kind.lessThan(2.5), u.palette(0.72), u.palette(0.32))));
    // One half of every leaf lies in the shade of its fold.
    const fold = mix(0.78, 1, smoothstep(-0.03, 0.03, side));
    paper.fragmentNode = vec4(sungOver(sheet, woken(loud)).mul(fold).mul(0.62), 1);
  }

  // The motes of the paper style: plain discs inside dotted rings.
  const discs = new SpriteNodeMaterial({ transparent: true, depthWrite: true, depthTest: true, blending: NormalBlending, alphaTest: 0.3 });
  {
    const i = floor(index.mul(count / Math.floor(count / 3)));
    const m = mote(i, 0).toVar();
    discs.positionNode = m.xyz;
    const size = chance(i, 3).mul(0.06).add(0.05).mul(m.w.mul(1.5).add(0.8));
    discs.scaleNode = vec2(size.mul(2)).mul(grown('paper'));
    const p = uv().sub(0.5);
    const dots = smoothstep(0.35, 0.45, abs(fract(atan(p.y, p.x).mul(14 / (Math.PI * 2)).add(u.clock.turns(0.12))).sub(0.5)).oneMinus().sub(0.3)).mul(smoothstep(0.09, 0.07, abs(radius.sub(0.88))));
    const dot0 = smoothstep(0.52, 0.48, radius);
    discs.colorNode = vec4(sungOver(mix(u.palette(0.95), u.palette(0.05), varying(floor(chance(i, 4).add(0.5)))).mul(0.62), varying(woken(m.w))), dot0.max(dots));
  }

  // Bent from wire: the two edges of each blade, and one long zigzag between them.
  const wires = new Trace({
    uniforms: u, points: LATTICE * 2, copies: blades * 3,
    place: (t, copy) => {
      const kind = mod(copy, 3);
      const zigzag = abs(fract(float(t).mul(LATTICE).add(0.5)).mul(2).sub(1)).mul(2).sub(1);
      const side = select(kind.lessThan(0.5), 1, select(kind.lessThan(1.5), -1, zigzag));
      return onScreen(onBlade(floor(copy.div(3)), float(t).clamp(0, 1), side, grown('wire')).at).xy;
    },
    width: () => float(0.0011),
    light: (t, copy) => {
      const { m, i, at } = onBlade(floor(copy.div(3)), float(t).clamp(0, 1), float(0), grown('wire'));
      return dressed(i, m.w).mul(m.w.mul(0.5).add(0.6)).mul(fades(onScreen(at).z)).mul(weight.wire).mul(0.75);
    },
  });

  const graph = new Graph();
  const layers: [Mesh | Sprite, () => number][] = [
    [sprite(balls, POLES, 0), () => Math.max(weight.ball.value, weight.paper.value)],
    [petals(paper, 1), () => weight.paper.value],
    [sprite(discs, Math.floor(count / 3), 2), () => weight.paper.value],
    [sprite(gleams, count, 3), () => weight.ball.value],
    [petals(glass, 4), () => weight.glass.value],
    [sprite(suns, 3, 5), () => weight.sun.value],
    [sprite(glow, count, 6), () => weight.mote.value],
  ];
  graph.add(...layers.map(([thing]) => thing));

  const canvas = new Feedback({ depthBuffer: true, samples: 4 });
  const behind = new NodeMaterial();
  behind.depthTest = behind.depthWrite = false;
  const under: Node = texture(dust.output);
  behind.fragmentNode = Fn(() => {
    const p = uv().sub(0.5).mul(vec2(u.aspect, 1)).toVar();
    // Wide, dim fog in one hue, that hangs still behind it all.
    const drift = swirl2(p.mul(1.6), u.clock.hand(0.25, SWIRL2_ROUND)).toVar();
    const cloud = exp(square(length(p.add(drift.mul(0.16)))).mul(-3.4)).mul(drift.x.mul(0.35).add(0.8));
    const fog = u.palette(cloud.mul(0.26).add(0.06)).mul(cloud.mul(0.34).add(0.03)).mul(weight.fog);
    // The ground that paper lies on: one strong plain colour, a little lighter in the middle.
    const plain = turnHue(cycle(u, u.flow.turns(0.006).add(0.42)), 0.5);
    const even = plain.mul(float(0.17).div(dot(plain, vec3(0.2126, 0.7152, 0.0722)).max(0.06))).min(0.8).mul(length(p).mul(-0.35).add(1.1));
    return vec4(mix(fog.add(under.sample(uv()).rgb.mul(weight.dust)), even, weight.ground), 1);
  })() as Node;
  const behindQuad = new QuadMesh(behind);

  // Bright motes that jump at every word would flicker, so each frame melts a little into the last. Only where they wear
  // their tails: paper, wire and glass keep their edges.
  const shown = new Feedback();
  const share = uniform(1);
  const melt = new NodeMaterial();
  melt.fragmentNode = Fn(() => vec4(mix(shown.picture.sample(uv()).rgb, canvas.picture.sample(uv()).rgb.min(8), share), 1))() as Node;
  const meltQuad = new QuadMesh(melt);

  const camera = new PerspectiveCamera(46, 1, 0.1, 40);
  const eased = { round: 0, up: 0.35, near: 1 };
  const [right, up] = [new Vector3(), new Vector3()];
  let orbit = 0;
  let first = true;
  let worn = 1;

  return {
    name: 'magnet',
    get output() { return shown.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      const calm = u.motion.value;
      wardrobe.step(m);
      moods.step(m);
      for (const layer of LAYERS) weight[layer].value = wardrobe.weight[layer];
      worn = wardrobe.weight.dust;
      if (worn > 0) {
        dust.update(m, renderer);
        under.value = dust.output;
      }
      // It keeps going unseen while only the dust is on show, since that takes hardly any time.
      motes.poles = moods.poles;
      motes.step(m, m.dt * moods.pace * (0.55 + 0.45 * calm));
      if (first) past.fill(motes.state);
      else past.add(motes.state, m.dt);
      share.value = first ? 1 : afterglow(m.dt, Math.max(1e-4, 0.07 * wardrobe.weight.tail));
      first = false;
      poles.value = motes.poles;
      motes.magnets.forEach((magnet, i) => {
        magnets[i].value.set(...magnet);
        sizes[i].value += ((i < motes.poles ? 1 : 0) - sizes[i].value) * (1 - Math.exp(-m.dt / 0.4));
      });
      const strong = Math.min(1, m.lead * 1.5);
      sings.value += (strong - sings.value) * (1 - Math.exp(-m.dt * (strong > sings.value ? 12 : 3)));
      hue.value += (m.pitch * 0.9 + 0.1 - hue.value) * (1 - Math.exp(-m.dt * 4));

      const follow = 1 - Math.exp(-m.dt / 0.9);
      for (const key of ['round', 'up', 'near'] as const) eased[key] += (moods.stand[key] - eased[key]) * follow;
      orbit += m.dt * (0.06 + 0.1 * m.intensity) * calm;
      snares.strikes(m);
      jolt.value = snares.jolt * calm;
      const turn = orbit + eased.round * calm + 0.03 * jolt.value;
      const distance = (5.6 - 0.5 * m.intensity + 0.7 * m.drop) * eased.near;
      camera.position.set(Math.sin(turn) * distance, eased.up * 2.2, Math.cos(turn) * distance);
      camera.up.set(0.035 * jolt.value, 1, 0);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld();
      camera.matrixWorld.extractBasis(right, up, new Vector3());
      view.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      focus.value = distance;

      for (const [thing, how] of layers) thing.visible = how() > 0.004;
      canvas.advance(renderer, () => {
        behindQuad.render(renderer);
        const clear = renderer.autoClear;
        renderer.autoClear = false;
        renderer.render(graph, camera);
        renderer.autoClear = clear;
        if (weight.tail.value > 0) tails.draw(renderer);
        if (weight.ray.value > 0) rays.draw(renderer);
        if (weight.wire.value > 0) wires.draw(renderer);
      });
      shown.advance(renderer, () => meltQuad.render(renderer));
    },
    restart() {
      dust.restart?.();
      first = true;
    },
    resize(width: number, height: number) {
      dust.resize(width, height);
      canvas.fit(width, height, height);
      shown.fit(width, height, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    },
    dispose() {
      for (const held of [dust, canvas, shown, melt, behind, past, glow, suns, balls, gleams, glass, paper, discs, tails, rays, wires, leaf]) held.dispose();
      (layers[0][0] as Sprite).geometry.dispose(); // which all sprites share
    },
  };
};

/** A strip with x running 0..1 along it and y -1..1 across. */
function strip(points: number): BufferGeometry {
  const at: number[] = [];
  const faces: number[] = [];
  const across = 6;
  for (let i = 0; i <= points; i++) for (let j = 0; j <= across; j++) at.push(i / points, (j / across) * 2 - 1, 0);
  for (let i = 0; i < points; i++) {
    for (let j = 0; j < across; j++) {
      const a = i * (across + 1) + j;
      const b = a + across + 1;
      faces.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(at, 3));
  g.setIndex(faces);
  return g;
}
