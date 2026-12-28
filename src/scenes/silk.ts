import { AdditiveBlending, BufferGeometry, CustomBlending, DoubleSide, Float32BufferAttribute, InstancedMesh, MeshBasicNodeMaterial, NodeMaterial, OneFactor, OneMinusSrcAlphaFactor, PerspectiveCamera, QuadMesh, Scene as Graph, Sprite, SpriteNodeMaterial, Vector2, type WebGPURenderer } from 'three/webgpu';
import { Fn, abs, cameraPosition, cos, cross, dot, exp, float, fract, hash, instanceIndex, length, max, mix, normalize, positionGeometry, pow, select, sin, smoothstep, sqrt, square, uniform, uv, varying, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { cycle, turnHue } from '../render/colour';
import { Feedback } from '../render/feedback';
import { Past } from '../render/past';
import type { Node } from '../render/tsl';
import type { Scene, SceneFactory } from './scene';
import { MIDDLE, Notes, SPREAD } from './singer';
import { Spring } from './spring';

const RIBBONS = 3;
/** Which of them carries the tune. It hangs in front. */
const SUNG = RIBBONS - 1;
/** The cloth runs this far to each side, out of the picture. */
const LONG = 6.4;
/** Where the tune enters, and how far it is carried along in a second. */
const HEAD = 2.3;
const PACE = 1.75;
/** The height of the polished floor that shows them again. */
const FLOOR = -1.75;

/** A flat sheet: x runs -1..1 along it and y -1..1 across. */
function sheet(along: number, across: number): BufferGeometry {
  const points: number[] = [];
  const faces: number[] = [];
  for (let j = 0; j <= across; j++) for (let i = 0; i <= along; i++) points.push((i / along) * 2 - 1, (j / across) * 2 - 1, 0);
  for (let j = 0; j < across; j++) {
    for (let i = 0; i < along; i++) {
      const a = j * (along + 1) + i;
      const b = a + along + 1;
      faces.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(points, 3));
  g.setIndex(faces);
  return g;
}

/**
 * Three ribbons of thin silk, adrift in still air. The spine of the one in front is the tune of the last few seconds.
 * The bass breathes through their folds, and high sounds set off sparks. For the quiet parts.
 */
export const createSilk: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const high = quality === 'high';
  /** -1 while the mirror image is drawn. */
  const side = uniform(1);
  const sings = uniform(0);
  const hue = uniform(0.4);
  /** Every note sends a gleam along the ribbon: where it is, and how much of it is left. */
  const sent = uniform(new Vector2(HEAD, 0));
  const kind = float(instanceIndex);
  const isSung = kind.greaterThan(SUNG - 0.5);
  const LIGHT = vec3(0.2126, 0.7152, 0.0722);
  /** A colour, always equally bright. */
  const evenly = (colour: Node): Node => {
    const c = colour.add(0.015).toVar();
    return c.mul(float(0.35).div(dot(c, LIGHT))).min(1.4);
  };
  /** One value for each ribbon. */
  const each = (...values: number[]): Node => select(kind.lessThan(0.5), values[0], select(kind.lessThan(1.5), values[1], values[2]));
  const turnBy = (rate: number): Node => u.clock.angle(rate);
  const own = each(0, 2.3, 4.4);

  /** How long ago what is at x now was sung. All that lies ahead of the singer moves with the note of this moment. */
  const ago = (x: Node): Node => {
    const behind = float(HEAD).sub(x).div(PACE);
    return behind.add(sqrt(behind.mul(behind).add(0.12))).mul(0.5).min(3.3); // bends into it, where max() would leave a crease
  };
  /** How strongly it was sung, and how high. Cloth has weight, so this is the tune as a damped spring follows it. */
  const past = new Past(1);
  const tuneAt = (age: Node): Node => past.at(0, age).xy;

  /** A place in the cloth: `s` runs along it, `t` across. */
  const place = (s: Node, t: Node): Node => {
    const x = s.mul(LONG).toVar();
    // The lower edge drags behind the upper one.
    const tune = tuneAt(ago(x).add(t.mul(-0.5).add(0.5).mul(0.42))).toVar();
    const strong = smoothstep(0, 0.55, tune.x).mul(select(isSung, 1, 0)).toVar();
    // The spine: slow waves, and in one of them the tune.
    const idle = sin(x.mul(0.52).add(turnBy(0.23)).add(own)).mul(0.42).add(sin(x.mul(0.93).sub(turnBy(0.17)).add(own.mul(1.7))).mul(0.2)).add(each(0.75, -0.35, -0.05));
    const y = mix(idle, tune.y.mul(1.05).add(0.05), strong.mul(0.88));
    const z = sin(x.mul(0.44).sub(turnBy(0.19)).add(own.mul(2.1))).mul(0.5).add(each(-1.7, -0.85, 0.25));
    // It turns over slowly along the way, now showing its face and now its edge.
    const roll = sin(x.mul(0.38).add(turnBy(0.13)).add(own.mul(1.3))).mul(0.95).add(sin(x.mul(0.71).sub(turnBy(0.21)).add(own)).mul(0.45)).toVar();
    const breath = u.heardSoftly(0.05, abs(x.sub(HEAD)).mul(0.22)).toVar();
    const wide = each(1.05, 0.9, 0.62).mul(sin(x.mul(0.6).add(turnBy(0.11)).add(own)).mul(0.22).add(1)).mul(strong.mul(tune.x).mul(0.75).add(1)).toVar();
    // Folds run lengthwise, gather and part again, and swell with the bass.
    const bend = t.mul(3.1).add(sin(x.mul(0.7).add(turnBy(0.29)).add(own)).mul(1.3)).toVar();
    const deep = sin(bend.add(sin(x.mul(1.1).sub(turnBy(0.31))).mul(0.7))).mul(0.2)
      .add(sin(bend.mul(2.3).add(x.mul(0.9)).sub(turnBy(0.37))).mul(0.095))
      .add(sin(bend.mul(4.7).sub(x.mul(1.6)).add(turnBy(0.43))).mul(0.034)).mul(breath.mul(1.3).add(0.75));
    // A snare runs through the threads as a shiver.
    const shiver = sin(x.mul(9).add(t.mul(3))).mul(u.snare).mul(u.motion).mul(0.006);
    const [c, k] = [cos(roll), sin(roll)];
    const off = deep.add(shiver).toVar();
    const over = t.mul(wide).toVar();
    return vec3(x.add(k.mul(over).mul(0.25)), y.add(c.mul(over)).sub(k.mul(off)), z.add(k.mul(over)).add(c.mul(off)));
  };

  const [s, t] = [positionGeometry.x, positionGeometry.y];
  const silk = new MeshBasicNodeMaterial({ side: DoubleSide, transparent: true, depthTest: false, depthWrite: false });
  silk.blending = CustomBlending;
  silk.blendSrc = OneFactor;
  silk.blendDst = OneMinusSrcAlphaFactor;
  const e = 0.012;
  const at = place(s, t);
  const flip = vec3(1, side, 1);
  const mirrored = (p: Node): Node => vec3(p.x, select(side.lessThan(0), float(FLOOR * 2).sub(p.y), p.y), p.z);
  silk.positionNode = mirrored(at);
  const vAt = varying(mirrored(at));
  const vAlong = varying(place(s.add(e / 4), t).sub(place(s.sub(e / 4), t)).mul(flip));
  const vAcross = varying(place(s, t.add(e * 3)).sub(place(s, t.sub(e * 3))).mul(flip));
  const vPlace = varying(vec2(s, t));
  const vTune = varying(tuneAt(ago(s.mul(LONG)).add(t.mul(-0.5).add(0.5).mul(0.42))));
  const vKind = varying(kind);
  silk.fragmentNode = Fn(() => {
    const thread = normalize(vAlong).toVar();
    const weft = normalize(vAcross).toVar();
    const view = normalize(cameraPosition.sub(vAt)).toVar();
    const raw = normalize(cross(thread, weft)).toVar();
    const n = select(dot(raw, view).lessThan(0), raw.negate(), raw).toVar();
    const facing = dot(n, view).clamp(0, 1).toVar();
    // Two lights drift overhead. Each is drawn out across the thread into a long soft gleam, as silk does.
    const gleam = (toward: Node, sharp: number): Node => {
      const h = normalize(toward.add(view)).toVar();
      const alongThread = dot(thread, h);
      const acrossThread = dot(weft, h);
      return exp(alongThread.mul(alongThread).mul(-2.2).sub(acrossThread.mul(acrossThread).mul(sharp)));
    };
    const key = normalize(vec3(sin(turnBy(0.07)).mul(0.7), 0.85, 0.75)).toVar();
    const other = normalize(vec3(cos(turnBy(0.05)).mul(-0.9), -0.35, 0.6)).toVar();
    const sheen = gleam(key, 26).mul(0.75).add(gleam(key, 5).mul(0.22)).add(gleam(other, 14).mul(0.3)).toVar();
    // Shot silk: warp and weft are of two colours, and which one shows depends on the angle.
    const base = vKind.mul(0.27).add(vPlace.x.mul(0.12)).add(u.flow.turns(0.008)).toVar();
    const warp = turnHue(cycle(u, base), vKind.sub(1).mul(0.25));
    const shot = turnHue(cycle(u, base.add(0.3)), 0.35);
    const cloth = mix(shot, warp, smoothstep(0.1, 0.9, facing)).toVar();
    const strong = smoothstep(0, 0.4, vTune.x).mul(smoothstep(SUNG - 0.6, SUNG - 0.4, vKind)).toVar();
    // The singer's ribbon takes the singer's colour wherever it was sung, and gleams more there.
    // It is as light as any other, or a change of colour would be a flash.
    const voice = evenly(u.dye(hue)).toVar();
    cloth.assign(mix(cloth, voice, strong.mul(0.85)));
    const lit = pow(dot(n, key).abs(), 1.7).mul(0.85).add(0.07).toVar();
    // Seen edge-on there is more cloth in the way.
    const dense = float(1).sub(exp(float(-0.32).div(facing.max(0.07)))).toVar();
    const hem = smoothstep(0.93, 0.985, abs(vPlace.y)).toVar();
    const weave = sin(vPlace.y.mul(420)).mul(sin(vPlace.x.mul(900))).mul(0.03).add(1);
    const colour = cloth.mul(lit).mul(dense.mul(1.15).add(0.1)).mul(weave).toVar();
    colour.addAssign(cloth.mul(1.15).add(0.07).mul(sheen).mul(dense.mul(0.6).add(0.4)).mul(strong.mul(0.45).add(0.85)));
    const passing = exp(square(vPlace.x.mul(LONG).sub(sent.x).add(vPlace.y.mul(0.35)).div(0.95)).negate()).mul(sent.y).mul(smoothstep(SUNG - 0.6, SUNG - 0.4, vKind));
    colour.addAssign(voice.add(0.12).mul(passing).mul(dense).mul(sheen.add(0.25)).mul(0.4));
    // The others step back while somebody sings.
    colour.mulAssign(select(vKind.greaterThan(SUNG - 0.5), 1, sings.mul(-0.42).add(1)));
    colour.addAssign(cloth.mul(hem).mul(0.35));
    const ends = smoothstep(1, 0.82, abs(vPlace.x));
    return vec4(colour.mul(ends), dense.mul(0.68).add(hem.mul(0.1)).mul(ends).min(1));
  })();
  const ribbons = new InstancedMesh(sheet(high ? 260 : 170, high ? 40 : 28), silk, RIBBONS);
  ribbons.frustumCulled = false;

  // Sparks: a few, soft, out of focus, and each one wakes for its own high sound.
  const motes = 70;
  const spark = new SpriteNodeMaterial({ transparent: true, depthTest: false, depthWrite: false, blending: AdditiveBlending });
  const chance = (salt: number): Node => hash(instanceIndex.add(salt * 7919));
  const rise = fract(chance(1).add(u.clock.turns(1 / 47)).add(0)).toVar();
  const where = vec3(
    chance(2).sub(0.5).mul(9).add(sin(turnBy(0.15).add(chance(3).mul(6.28))).mul(0.5)),
    rise.mul(4.6).sub(2.1),
    chance(4).mul(3.4).sub(1.6),
  );
  spark.positionNode = where.mul(flip).add(vec3(0, select(side.lessThan(0), FLOOR * 2, 0), 0));
  const near = chance(5).mul(chance(5));
  spark.scaleNode = vec2(near.mul(0.12).add(0.018));
  const wakes = u.heardSoftly(chance(6).mul(0.4).add(0.55), chance(7).mul(0.7));
  const round = max(length(uv().sub(0.5)).mul(2).oneMinus(), 0);
  spark.colorNode = vec4(varying(u.palette(chance(8).mul(0.3).add(0.68)).mul(smoothstep(0, 0.15, rise)).mul(smoothstep(1, 0.8, rise)).mul(wakes.mul(2.4).add(0.05)).div(near.mul(9).add(1))).mul(smoothstep(0, 0.5, round)), 1);
  const sparks = new Sprite(spark);
  sparks.count = motes;
  sparks.frustumCulled = false;

  const graph = new Graph();
  graph.add(ribbons, sparks);
  const camera = new PerspectiveCamera(38, 1, 0.1, 40);

  const canvas = new Feedback({ samples: 4 });
  const mirror = new Feedback();
  const shine = uniform(0.5); // where the floor meets the wall, down the screen
  const draw = new NodeMaterial();
  draw.fragmentNode = Fn(() => {
    const p = uv().toVar();
    const x = p.x.sub(0.5).mul(u.aspect);
    // A quiet wall, lit from low behind the cloth.
    const glow = exp(square(x.mul(0.75).sub(sin(turnBy(0.09)).mul(0.25))).negate()).toVar();
    const down = p.y.sub(shine).div(shine.oneMinus()).toVar();
    const wall = u.palette(p.y.div(shine).clamp(0, 1).mul(0.17).add(0.04)).mul(glow.mul(0.3).add(0.12)).mul(p.y.div(shine).clamp(0, 1).mul(0.9).add(0.35)).toVar();
    const low = vec2(p.x.add(sin(p.y.mul(150)).mul(0.0015)), p.y);
    const soft = [-2.5, -1.5, -0.5, 0.5, 1.5, 2.5].map((i) => mirror.picture.sample(low.add(vec2(0, down.max(0).mul(0.013 * i)))).rgb).reduce((a, b) => a.add(b)).div(6);
    wall.assign(mix(wall, evenly(u.dye(hue)).mul(dot(wall, LIGHT).div(0.35)), sings.mul(0.75)));
    const floor = u.palette(0.14).mul(glow.mul(0.22).add(0.06)).mul(down.max(0).mul(0.8).oneMinus()).add(soft.mul(0.45).mul(exp(down.max(0).mul(-1.5))));
    return vec4(mix(wall, floor, smoothstep(-0.03, 0.03, down)), 1);
  })() as Node;
  const back = new QuadMesh(draw);

  const notes = new Notes();
  const [strength, height] = [new Spring(3.5), new Spring(4.6)];

  return {
    name: 'silk',
    get output() { return canvas.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      const strong = Math.min(1, m.lead * 1.5);
      sings.value += (strong - sings.value) * (1 - Math.exp(-m.dt * (strong > sings.value ? 6 : 1.5)));
      hue.value += (m.pitch * 0.9 + 0.1 - hue.value) * (1 - Math.exp(-m.dt * 0.9));
      if (notes.begins(m)) sent.value.set(HEAD + 1, strong);
      else sent.value.set(Math.max(-9, sent.value.x - m.dt * 5.5), sent.value.y * Math.exp(-m.dt * 1.1));
      // Nears its limits softly, so that no note leaves the picture.
      const h = (m.pitch - MIDDLE) * SPREAD;
      past.add([strength.pull(strong, m.dt), height.pull(h / Math.sqrt(1 + 0.7 * h * h), m.dt), 0, 0], m.dt);
      const t = u.clock.now;
      camera.position.set(Math.sin(t * 0.06) * 0.7, 0.1 + 0.2 * Math.sin(t * 0.047), 6.3);
      camera.lookAt(0, 0, -0.4);
      camera.updateMatrixWorld();
      // The far edge of the floor, seen from here.
      const slope = Math.atan2(camera.position.y - FLOOR, camera.position.z + 4) - Math.atan2(camera.position.y, camera.position.z + 0.4);
      shine.value = 0.5 + Math.tan(slope) / Math.tan((camera.fov * Math.PI) / 360) / 2;

      mirror.advance(renderer, () => {
        side.value = -1;
        renderer.render(graph, camera);
        side.value = 1;
      });
      canvas.advance(renderer, () => {
        back.render(renderer);
        const clear = renderer.autoClear;
        renderer.autoClear = false;
        renderer.render(graph, camera);
        renderer.autoClear = clear;
      });
    },
    resize(width: number, height: number) {
      canvas.fit(width, height, height);
      mirror.fit(width, height, Math.round(height * 0.6));
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    },
    dispose() {
      for (const held of [canvas, mirror, past, draw, silk, spark, ribbons.geometry, sparks.geometry]) held.dispose();
      ribbons.dispose();
    },
  };
};
