import { BoxGeometry, HalfFloatType, InstancedMesh, MeshBasicNodeMaterial, PerspectiveCamera, RenderTarget, Scene as Graph, type WebGPURenderer } from 'three/webgpu';
import { Fn, abs, exp, float, floor, fract, instanceIndex, length, mix, mod, normalLocal, positionGeometry, pow, select, sin, smoothstep, sqrt, square, step, uniform, varying, vec2, vec3, screenUV, hash } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { tameRed, turnHue } from '../render/colour';
import { Trace } from '../render/trace';
import { heightAt } from '../render/voice';
import type { Node } from '../render/tsl';
import type { Scene, SceneFactory } from './scene';
import { Notes } from './singer';

const COLUMN = 0.36;
const ROW = 0.42;
/** Seconds of music between one row of bars and the next. */
const ROW_SECONDS = 0.16;
/** Rows that go by before the first comes round again. */
const ROUND = 4096;
/** The size of the sun, and the seconds the lights take to go as far as the screen is high. */
const SUN = 0.17;
const CROSSING = 2.2;
/** The horizon, down from the top of the view. */
const HORIZON = 0.42;

/**
 * "Bars and waves", grown into a country. Each row of bars is a moment of the music, and holds still
 * while it is carried off toward the horizon; the newest rises at your feet. The sun is the singer. Every note
 * throws a ring off it, and the tune goes out to both sides as northern lights that hang from the melody.
 */
export const createRange: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const columns = quality === 'high' ? 72 : 48;
  const rows = quality === 'high' ? 44 : 34;
  const travelled = uniform(0);
  const width = columns * COLUMN;
  const far = rows * ROW;

  // Every bar twice: once standing, once hanging below as its reflection.
  const each = columns * rows;
  const index = float(instanceIndex);
  const below = step(each - 0.5, index);
  const place = mod(index, each);
  const column = mod(place, columns);
  const row = floor(place.div(columns));
  const slid = row.add(fract(travelled));
  const across = column.add(0.5).div(columns).mul(2).sub(1);
  const pitch = pow(abs(across), 0.85).mul(0.96);
  // Heard slightly before it is drawn, so the front row can grow into place.
  const age = slid.mul(ROW_SECONDS);
  const loud = u.heardSoftly(pitch, age);
  const rise = smoothstep(0, 1.6, slid);
  const valley = smoothstep(0.05, 0.45, abs(across)).mul(0.65).add(0.35);
  const rough = hash(column.add(mod(row.sub(floor(travelled)), ROUND).mul(131))).mul(0.35).add(0.75);
  const height = square(loud).mul(6.4).mul(rise).mul(valley).mul(rough).add(0.04);

  const material = new MeshBasicNodeMaterial();
  const up = positionGeometry.y.add(0.5);
  material.positionNode = vec3(
    across.mul(width / 2).add(positionGeometry.x.mul(COLUMN * 0.74)),
    up.mul(height).mul(select(below.greaterThan(0.5), -1, 1)),
    slid.negate().mul(ROW).add(positionGeometry.z.mul(ROW * 0.66)),
  );
  const tall = varying(height);
  const lift = varying(up);
  const under = varying(below);
  const deep = varying(slid.div(rows));
  const tone = varying(loud);
  const side = varying(across);
  const face = varying(normalLocal);
  const haze = u.palette(0.16).mul(0.5).add(u.palette(0.45).mul(u.heardSoftly(0.06, 0.1).mul(0.3).add(0.08)));
  material.colorNode = Fn(() => {
    const top = smoothstep(0.5, 0.9, face.y);
    const h = lift.mul(tall);
    // Close by, large bars pass quickly. There they are dimmer, and red leans to pink and orange, so as not to flash.
    const pure = turnHue(u.palette(tone.mul(0.62).add(0.24)), side.mul(0.7));
    const base = mix(tameRed(pure), pure, smoothstep(0.1, 0.25, deep)).mul(smoothstep(0, 0.2, deep).mul(0.25).add(0.75));
    // Lit from within: brightest where the bar ends, with floors of windows down the sides.
    const windows = smoothstep(0.35, 0.65, fract(h.mul(7))).mul(0.2).add(0.72);
    const glow = exp(tall.sub(h).mul(-2.6)).mul(0.95).add(0.07);
    const lit = mix(glow.mul(windows).mul(abs(face.z).mul(0.45).add(0.5)), float(0.58), top);
    const c = base.mul(lit).mul(tone.mul(0.5).add(0.28)).toVar();
    c.mulAssign(mix(1, exp(h.mul(-1.1)).mul(0.36), under));
    return mix(c, haze, smoothstep(0.12, 1, deep).mul(0.94));
  })();

  const mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), material, each * 2);
  mesh.frustumCulled = false;
  /** How long ago the lights this far `beside` the sun were sung, and how far above the horizon a pitch puts them. */
  const sungAt = (beside: Node) => sqrt(square(beside).add(SUN * SUN)).sub(SUN).mul(CROSSING);
  const above = (pitch: Node) => heightAt(pitch).mul(0.165).add(0.195);

  const notes = new Notes();
  const sinceNote = uniform(9);

  const graph = new Graph();
  graph.backgroundNode = Fn(() => {
    const p = screenUV.sub(vec2(0.5, HORIZON)).mul(vec2(u.aspect, 1)).toVar();
    const horizon = exp(abs(p.y).mul(-7));
    // A low sun that swells with the bass.
    const size = u.heardSoftly(0.05, 0.05).mul(0.06).add(SUN);
    const r = length(p.add(vec2(0, 0.075)));
    const disc = smoothstep(size.add(0.004), size.sub(0.004), r);
    const slats = smoothstep(0.35, 0.5, abs(fract(p.y.mul(34).add(u.clock.turns(0.25))).sub(0.5)).add(smoothstep(0.03, -0.16, p.y).mul(0.5)));
    const sun = mix(u.palette(0.62), u.palette(0.95), smoothstep(0.06, -0.24, p.y)).mul(disc).mul(slats).mul(0.9);
    const halo = u.palette(0.5).mul(exp(r.sub(size).max(0).mul(-6))).mul(0.35);
    const star = pow(hash(floor(screenUV.x.mul(u.resolution.x).div(2)).add(floor(screenUV.y.mul(u.resolution.y).div(2)).mul(4099))), 900).mul(smoothstep(0, -0.3, p.y)).mul(u.high.mul(0.8).add(u.snare.mul(2)).add(0.3));

    const age = sungAt(abs(p.x)).toVar();
    const tune = u.sungSmoothly(age).toVar();
    const over = p.y.negate().sub(above(tune.y)).toVar();
    // Rays go along with the sound that lit them.
    const rays = sin(u.clock.angle(8).sub(age.mul(8))).mul(sin(u.clock.angle(19).sub(age.mul(19)))).mul(0.3).add(0.7);
    const curtain = smoothstep(-0.014, 0.006, over).mul(exp(over.max(0).mul(-6))).mul(rays).mul(tune.x).mul(exp(age.mul(-0.6)));
    const lights = mix(u.palette(0.74), turnHue(u.palette(0.6), -1.2), smoothstep(0, 0.2, over)).mul(curtain).mul(0.42);
    const off = r.sub(size).sub(exp(sinceNote.mul(-2.6)).oneMinus().mul(0.36));
    const ring = u.palette(0.85).mul(exp(square(off.mul(100)).negate())).mul(exp(sinceNote.mul(-3.2)));
    return mix(u.palette(0.04), haze, horizon).add(halo).add(sun).add(star).add(lights.add(ring).mul(disc.oneMinus()));
  })();
  graph.add(mesh);

  const waves = new Trace({
    uniforms: u, points: 256, copies: 3,
    place: (t, copy) => vec2(
      t.sub(0.5).mul(u.aspect).mul(1.04),
      u.wave(t).mul(copy.mul(-0.03).add(0.12)).mul(u.level.mul(0.7).add(0.5)).mul(sin(t.mul(Math.PI))).add(0.3).add(sin(t.mul(4).add(u.clock.angle(0.3)).add(copy.mul(0.5))).mul(0.012)),
    ),
    width: () => float(0.0016),
    light: (_t, copy) => u.palette(copy.mul(0.16).add(0.55)).mul(u.level.mul(0.5).add(0.18)).mul(copy.mul(-0.28).add(1)).mul(u.lead.mul(-0.7).add(1)),
  });
  /** The lower edge of the lights, which is the tune itself. */
  const beside = (t: Node) => t.mul(u.aspect).mul(0.52);
  const tuneAt = (t: Node) => u.sungSmoothly(sungAt(beside(t)));
  const melody = new Trace({
    uniforms: u, points: 200, copies: 2,
    place: (t, copy) => vec2(beside(t).mul(copy.mul(2).sub(1)), above(tuneAt(t).y).add(0.5 - HORIZON)),
    width: (t) => tuneAt(t).x.mul(0.0025).add(0.001),
    light: (t) => {
      const loud = tuneAt(t).x;
      return u.palette(0.84).mul(loud).mul(smoothstep(0.03, 0.15, loud)).mul(exp(t.mul(-1.2)).add(u.note.mul(exp(t.mul(-6)))));
    },
  });

  const camera = new PerspectiveCamera(52, 1, 0.1, 60);
  const target = new RenderTarget(2, 2, { type: HalfFloatType, depthBuffer: true, samples: 4 });
  let sway = 0;

  return {
    name: 'range',
    output: target.texture,
    update(m: MusicState, renderer: WebGPURenderer) {
      travelled.value = (travelled.value + m.dt / ROW_SECONDS) % ROUND;
      sinceNote.value = notes.begins(m) ? 0 : Math.min(9, sinceNote.value + m.dt);
      sway += m.dt * 0.12 * u.motion.value;
      const x = Math.sin(sway) * width * 0.13;
      const y = 2.35 + Math.sin(sway * 0.7) * 0.55 + 0.25 * m.drop;
      camera.position.set(x, y, 2.6);
      camera.lookAt(x * 0.35, 0.85, -far * 0.42);
      camera.rotation.z = Math.sin(sway * 0.9) * 0.05;
      renderer.setRenderTarget(target);
      renderer.render(graph, camera);
      waves.draw(renderer);
      melody.draw(renderer);
      renderer.setRenderTarget(null);
    },
    resize(w: number, h: number) {
      target.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    },
    dispose() {
      target.dispose();
      waves.dispose();
      melody.dispose();
      material.dispose();
      mesh.geometry.dispose();
      mesh.dispose();
      graph.backgroundNode?.dispose(); // three.js does not free this with the rest
    },
  };
};
