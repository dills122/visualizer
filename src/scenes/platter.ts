import { BufferGeometry, DoubleSide, Mesh, NodeMaterial, OrthographicCamera, QuadMesh, Scene as Graph, type WebGPURenderer } from 'three/webgpu';
import { Fn, abs, attribute, cos, exp, floor, length, max, mix, mod, positionGeometry, screenCoordinate, sin, smoothstep, sqrt, square, texture, uniform, uv, varying, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { tameRed, turnHue } from '../render/colour';
import { Feedback, pictureTarget } from '../render/feedback';
import { packed } from '../render/tubes';
import type { Node } from '../render/tsl';
import { Snares } from './drums';
import { Kit, PATTERNS, loudness, nextPattern, sharesOfVoice, type Heard } from './patterns';
import type { Scene, SceneFactory } from './scene';
import { Tune } from './tune';

/** Seconds between one look at the sound and the next, for the patterns that show earlier ones as well. */
const APART = 0.07;
const LEVELS = 48;
/** Seconds for one pattern to go and the next to come. */
const CHANGE = 0.7;
/** Shades of each colour, and rows of the picture as it was then. Between two shades the dots are mixed. */
const SHADES = 26;
const ROWS = 400;

/**
 * After the hidden picture show of the first PlayStation's CD player, and Atari's Video Music before it: hard, bright
 * shapes on black that leave long trails. Nothing is ever wiped. Each frame only takes the same little bit of light
 * away from every point, so a trail changes colour as it goes, and ends with an edge. Six groups of pitches size the
 * shapes. The one that somebody sings in grows out of its pattern in the singer's own colour, and draws longer trails.
 */
export const createPlatter: SceneFactory = ({ uniforms: u }): Scene => {
  const canvas = new Feedback({ depthBuffer: true, samples: 4 });
  const screen = pictureTarget();
  const kit = new Kit();
  const singer = vec3(u.singer);
  const tune = new Tune();
  const snares = new Snares();
  const taken = uniform(0.01);
  const larger = uniform(1);
  const turned = uniform(0);
  const dot = uniform(1);

  const graph = new Graph();
  const camera = new OrthographicCamera();
  const meshes = [kit.solid, kit.clear].map((list, n) => {
    const geometry = new BufferGeometry();
    const buffer = packed(geometry, list.numbers.length / Kit.STRIDE, { position: 3, tint: 4, cover: 1 }, undefined, list.numbers);
    const material = new NodeMaterial();
    material.side = DoubleSide;
    material.vertexNode = vec4(positionGeometry.x.div(u.aspect).mul(2), positionGeometry.y.mul(2), positionGeometry.z, 1);
    const tint = varying(attribute('tint', 'vec4'));
    const cover = varying(attribute('cover', 'float'));
    material.fragmentNode = Fn(() => {
      // Kept near the pure colours of the palette, since halfway between two of them many are grey.
      const x = tint.x.mul(0.62).add(0.17).mul(4).toVar();
      const pure = floor(x).add(smoothstep(0.2, 0.8, x.sub(floor(x)))).div(4);
      const own = tameRed(turnHue(u.palette(pure), tint.y.mul(0.6)));
      return vec4(mix(own, singer, smoothstep(0.2, 0.75, tint.w)).mul(tint.z.max(0)).min(1), cover);
    })() as Node;
    if (n > 0) [material.transparent, material.depthWrite] = [true, false];
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    graph.add(mesh);
    return { list, geometry, material, buffer, mesh };
  });

  const trail = new NodeMaterial();
  trail.depthTest = trail.depthWrite = false;
  trail.fragmentNode = Fn(() => {
    const p = uv().sub(0.5).mul(vec2(u.aspect, 1)).div(larger).toVar();
    const q = vec2(p.x.mul(cos(turned)).sub(p.y.mul(sin(turned))), p.x.mul(sin(turned)).add(p.y.mul(cos(turned))));
    // The centre clears first. Leave the old colour steps at the outer edge.
    const fade = taken.mul(smoothstep(0.46, 0.08, length(p)).mul(1.8).add(1));
    const old = canvas.picture.sample(q.div(vec2(u.aspect, 1)).add(0.5)).rgb;
    return vec4(old.sub(fade).max(0), 1);
  })() as Node;
  const trailQuad = new QuadMesh(trail);

  /** Few shades, and between them a fine check of dots, as consoles made more colours of the ones they had. */
  const ink = texture(canvas.texture) as Node;
  const print = new NodeMaterial();
  print.fragmentNode = Fn(() => {
    const cell = floor(screenCoordinate.xy.div(dot)).toVar();
    const half = (at: Node): Node => { // which comes first in a square of two by two: 0, 2, 3, 1
      const [x, y] = [mod(at.x, 2), mod(at.y, 2)];
      return x.add(y).sub(x.mul(y).mul(2)).mul(2).add(y);
    };
    const order = half(cell).mul(4).add(half(floor(cell.div(2)))).add(0.5).div(16);
    const c = sqrt(ink.sample(uv()).rgb.max(0)).toVar();
    const few = floor(c.mul(SHADES).add(order)).div(SHADES);
    // A grazing reflection reveals the grooves of a record under the pieces.
    const p = uv().sub(0.5).mul(vec2(u.aspect, 1)).toVar();
    const r = length(p).toVar();
    const axis = u.flow.angle(0.23);
    const cross = abs(p.x.mul(cos(axis)).add(p.y.mul(sin(axis)))).div(r.max(0.08));
    const reflection = exp(cross.mul(-6));
    const groove = cos(r.mul(365)).mul(0.25).add(0.75);
    const level = u.heardSoftly(r.min(1), r.mul(0.6));
    const gleam = groove.mul(reflection.add(0.22)).mul(exp(r.mul(-1.8))).mul(level.mul(0.062).add(0.04));
    const under = mix(singer, u.palette(0.7), smoothstep(0.18, 0.65, r)).mul(gleam).add(u.palette(0).mul(0.65));
    return vec4(max(square(few), 0).add(under), 1);
  })() as Node;
  const picture = new QuadMesh(print);

  const waves = [0, 1, 2].map(() => new Float32Array(256));
  const levels = new Array<number>(LEVELS).fill(0);
  let groups = new Array<number>(6).fill(0);
  let voice = new Array<number>(6).fill(0);
  let [time, sings, looked, levelled, since, turn] = [0, 0, 0, 0, 0, 0];
  let [showing, leaving] = [0, -1];
  let draws = PATTERNS[0].make();
  let left: typeof draws | null = null;
  let change = 1;
  let [half, dropped] = [NaN, 0];
  /** Every syllable pushes the whole picture outward. */
  let pushed = 0;
  let lastKick = 0;
  let kickAge = 1;
  let kick = 0;
  let begun = false;

  const follow = (now: number, to: number, dt: number, up: number, down: number) => now + (to - now) * (1 - Math.exp(-dt / (to > now ? up : down)));

  /** At a drop, with every half phrase, or every twelve seconds where there is no beat. */
  const isTime = (m: MusicState): boolean => {
    const now = m.phrase * 2 + (m.phraseBeat >= 16 ? 1 : 0);
    const turnedOver = now !== half && Number.isFinite(half);
    half = now;
    const fell = m.drop > 0.95 && dropped < 0.9;
    dropped = m.drop;
    if (fell) return since > 1;
    return since > 5 && (m.locked ? turnedOver : since > 12);
  };

  return {
    name: 'platter',
    get output() { return screen.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      const calm = u.motion.value;
      const { dt } = m;
      time = (time + dt * (0.3 + 0.9 * m.intensity * Math.min(1, m.level / 0.4) + 0.8 * sings + 1.4 * m.drop) * calm) % (Math.PI * 2000);
      if ((looked += dt) >= APART) {
        looked %= APART;
        waves[2].set(waves[1]);
        waves[1].set(waves[0]);
      }
      waves[0].set(m.waveform);
      for (levelled += dt; levelled >= 1.5 / LEVELS; levelled -= 1.5 / LEVELS) {
        levels.pop();
        levels.unshift(m.level);
      }
      const loud = loudness(m.spectrum);
      groups = groups.map((g, i) => follow(g, Math.min(1, loud[i] * 1.25), dt, 0.045, 0.4));
      kickAge = Math.min(1, kickAge + dt);
      if (m.kick > 0.35 && m.kick > lastKick + 0.25 && kickAge > 0.26) {
        kick = m.kick * calm;
        kickAge = 0;
      }
      lastKick = m.kick;
      // It leaps from group to group no more often than twice a second or so, or they would flash.
      tune.hear(m);
      sings = follow(sings, Math.min(1, m.lead * 1.5) * tune.sure, dt, 0.04, 0.26);
      const height = tune.place;
      const shares = sharesOfVoice(height, sings);
      voice = voice.map((v, i) => follow(v, shares[i], dt, 0.055, 0.2));
      const { struck } = tune;
      pushed = follow(pushed, struck, dt, 0.035, 0.1);
      snares.strikes(m);

      since += dt;
      // Give the opening spiral time to play through several phrases.
      if (isTime(m) && (PATTERNS[showing].name !== 'squares' || since >= 20)) {
        [leaving, left] = [showing, draws];
        showing = nextPattern(showing, ++turn);
        draws = PATTERNS[showing].make();
        [change, since] = [0, 0];
      }
      change = Math.min(1, change + dt / CHANGE);
      // The tunnel opens one collar at a time. Other patterns overshoot and settle.
      const [come, gone] = [change - 1, 1 - change * 2];
      const pattern = PATTERNS[showing].name;
      const entrance = pattern === 'nested' ? change : Math.max(0, 1 + 2.1 * come ** 3 + 1.1 * come ** 2);
      const meter = pattern === 'squares';
      const swell = meter ? 0.012 * m.kick + 0.016 * pushed : 0.03 * m.kick + 0.07 * pushed;
      const heard: Heard = {
        time, dt, aspect: u.aspect.value, groups, spectrum: m.spectrum, voice, waves, levels, sings, height, struck, kick, kickAge, bass: m.bass, high: m.high,
        jolt: snares.jolt * calm, intensity: m.intensity, calm, grown: entrance * (1 + swell * calm),
      };
      kit.begin();
      if (left && gone > 0) left(kit, { ...heard, grown: gone ** 0.7 });
      else left = null;
      draws(kit, heard);
      for (const { list, geometry, buffer, mesh } of meshes) {
        mesh.visible = list.count > 0;
        geometry.setDrawRange(0, list.count * 3);
        buffer.send();
      }

      const { grows = 0, turns = 0 } = PATTERNS[left ? leaving : showing];
      const tiles = pattern === 'scales' || pattern === 'nested';
      taken.value = begun ? dt * (meter ? 24 : tiles ? 6 - 0.8 * sings : 1.05 - 0.5 * sings) : 9;
      larger.value = meter ? 1 : 1 + dt * (grows * (0.4 + m.intensity) + 1.6 * m.drop + 1.1 * pushed) * calm;
      turned.value = dt * turns * calm;
      begun = true;
      canvas.advance(renderer, () => {
        trailQuad.render(renderer);
        renderer.autoClear = false;
        renderer.render(graph, camera);
        renderer.autoClear = true;
      });
      // Feedback swaps its two targets on each advance. Print the one we just drew.
      ink.value = canvas.texture;
      renderer.setRenderTarget(screen);
      picture.render(renderer);
      renderer.setRenderTarget(null);
    },
    restart() {
      kickAge = 1;
      lastKick = 0;
      begun = false;
    },
    resize(width: number, h: number) {
      canvas.fit(width, h, h);
      screen.setSize(width, h);
      dot.value = Math.max(1, Math.round(h / ROWS));
    },
    dispose() {
      tune.dispose();
      canvas.dispose();
      screen.dispose();
      trail.dispose();
      print.dispose();
      for (const { geometry, material } of meshes) {
        geometry.dispose();
        material.dispose();
      }
    },
  };
};
