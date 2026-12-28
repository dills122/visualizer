import { NodeMaterial, QuadMesh, type WebGPURenderer } from 'three/webgpu';
import { Fn, abs, cos, exp, float, fract, length, max, mix, pow, select, sin, smoothstep, uniform, uv, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { Clock } from '../render/clock';
import { cycle, tameRed, turnHue } from '../render/colour';
import { Feedback } from '../render/feedback';
import { Trace } from '../render/trace';
import type { Node } from '../render/tsl';
import type { Scene, SceneFactory } from './scene';

const TAU = Math.PI * 2;
const COPIES = 40;
const FORMS = 6;
const EYE = 3.4;

/**
 * After the superscope in Winamp's AVS, where a formula said where each point of a line went. Here every
 * formula draws forty lines at once in three dimensions. Several begin from the examples that came with it.
 */
export const createScope: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const canvas = new Feedback();
  const formFrom = uniform(0);
  const formTo = uniform(0);
  const morph = uniform(1);
  const time = new Clock();
  const yaw = uniform(0);
  const tilt = uniform(0);
  const fade = uniform(0.9);

  /** A place in space for step `t` along line `c`, both 0..1. */
  const form = (which: Node, t: Node, c: Node): Node => {
    const a = t.mul(TAU);
    const loud = u.level.mul(0.6).add(0.5);
    const beatWave = u.waveLoop(t).mul(loud);
    // The bass goes from line to line as a wave. If all of them swelled at once, their crossings would flash.
    const thump = u.heard(0.06, c.mul(0.45));

    // A globe of rings, each one a pitch.
    const up = c.sub(0.5).mul(Math.PI);
    const swell = u.heard(abs(c.mul(2).sub(1)), abs(c.sub(0.5)).mul(0.4)).mul(0.55).add(0.75).add(beatWave.mul(0.14).mul(cos(up)));
    const globe = vec3(cos(a).mul(cos(up)), sin(up), sin(a).mul(cos(up))).mul(swell);

    // Rings coming down a tunnel, bent by what was heard as each one set out.
    const deep = fract(c.add(time.turns(0.06)));
    const pitch = abs(fract(t.mul(3)).mul(2).sub(1));
    const bore = u.heard(pitch, deep.oneMinus().mul(1.6)).mul(0.75).add(0.55);
    const bend = deep.mul(2);
    const tunnel = vec3(cos(a.add(deep.mul(1.5))).mul(bore).add(sin(bend.add(time.angle(0.5))).mul(0.25)), sin(a.add(deep.mul(1.5))).mul(bore).add(cos(bend.mul(0.8).add(time.angle(0.4))).mul(0.2)), deep.mul(5.2).sub(2.7));

    // "Spiral graph fun".
    const r = a.mul(9).add(time.angle(1));
    const small = c.mul(0.55).add(0.08).add(thump.mul(0.12));
    const graph = vec3(cos(a).mul(0.85).add(sin(r).mul(small)), sin(a).mul(0.85).add(cos(r).mul(small)), sin(a.mul(3).add(c.mul(4)).add(time.angle(1))).mul(0.35).add(beatWave.mul(0.1)));

    // "Rotating bow thing", forty times over.
    const bowSize = sin(a.mul(3)).add(beatWave.mul(0.4)).mul(0.95);
    const lag = c.mul(1.1);
    const bow = vec3(cos(time.angle(0.6).add(a).add(lag)).mul(bowSize), sin(time.angle(0.6).sub(a).add(lag)).mul(bowSize), c.sub(0.5).mul(1.4));

    // "3D scope dish": a bowl that fills with ripples.
    const out = c.mul(1.25).add(0.05);
    const wave = u.heard(0.08, c.mul(0.9)).mul(0.5).add(u.heard(pitch, c.mul(0.5)).mul(0.28));
    const dish = vec3(cos(a).mul(out), wave.sub(0.55).add(out.mul(out).mul(0.4)), sin(a).mul(out));

    // A ribbon tied in a knot.
    const k = a.mul(2);
    const thick = c.sub(0.5).mul(0.55);
    const radius = cos(k.mul(1.5)).mul(0.34).add(0.78).add(beatWave.mul(0.12));
    const knot = vec3(cos(k).mul(radius), sin(k.mul(1.5)).mul(0.5), sin(k).mul(radius))
      .add(vec3(sin(k.mul(1.5).add(time.angle(1))), cos(k.add(time.angle(1))), cos(k.mul(1.5).add(time.angle(1)))).mul(thick).mul(thump.mul(0.5).add(0.6)));

    const list = [globe, tunnel, graph, bow, dish, knot];
    return list.slice(0, -1).reduceRight((rest, value, i) => select(which.lessThan(i + 0.5), value, rest), list[FORMS - 1]);
  };

  /** Where that is seen, and how far off. */
  const seen = (t: Node, copy: Node): Node => {
    const c = copy.add(0.5).div(COPIES);
    const k = smoothstep(c.mul(0.5), c.mul(0.5).add(0.5), morph);
    const p = mix(form(formFrom, t, c), form(formTo, t, c), k);
    const x = p.x.mul(cos(yaw)).add(p.z.mul(sin(yaw)));
    const z = p.z.mul(cos(yaw)).sub(p.x.mul(sin(yaw)));
    const y = p.y.mul(cos(tilt)).sub(z.mul(sin(tilt)));
    const near = z.mul(cos(tilt)).add(p.y.mul(sin(tilt)));
    const away = max(float(EYE).sub(near), 0.12);
    return vec3(x.div(away).mul(1.35), y.div(away).mul(1.35), away);
  };
  const lines = new Trace({
    uniforms: u, points: quality === 'high' ? 360 : 200, copies: COPIES,
    place: (t, copy) => seen(t, copy).xy,
    width: (t, copy) => float(0.0042).div(seen(t, copy).z),
    light: (t, copy) => {
      const c = copy.add(0.5).div(COPIES);
      const away = seen(t, copy).z;
      const near = exp(away.sub(EYE).mul(-0.75)).min(2.2).mul(smoothstep(0.12, 0.7, away));
      const loud = u.heardSoftly(abs(c.mul(2).sub(1)), 0).mul(0.75).add(0.35);
      const runs = pow(max(cos(t.mul(TAU).mul(2).sub(time.angle(2)).add(c.mul(9))), 0), 12).mul(u.high.mul(1.4));
      return tameRed(turnHue(cycle(u, c.mul(0.5).add(time.turns(0.04))), c.sub(0.5).mul(0.9))).mul(loud.add(runs)).mul(near).mul(0.44);
    },
  });

  const trail = new NodeMaterial();
  trail.fragmentNode = Fn(() => {
    const p = uv().sub(0.5);
    const old = canvas.picture.sample(p.mul(u.motion.mul(-0.006).add(1)).add(0.5)).rgb;
    const back = u.palette(smoothstep(0.75, 0, length(p.mul(vec2(u.aspect, 1)))).mul(0.12)).mul(0.5);
    return vec4(max(old.sub(back).mul(fade), 0).add(back), 1);
  })() as Node;
  const trailQuad = new QuadMesh(trail);
  let phrase = -1;

  return {
    name: 'scope',
    get output() { return canvas.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      if (m.phrase !== phrase && morph.value >= 1) {
        formFrom.value = formTo.value;
        formTo.value = ((m.phrase % FORMS) + FORMS) % FORMS;
        morph.value = phrase < 0 ? 1 : 0;
        phrase = m.phrase;
      }
      morph.value = Math.min(1, morph.value + m.dt / 3);
      time.now += m.dt * (0.35 + 1.1 * m.intensity + 1.5 * m.drop) * u.motion.value;
      // The tunnel is looked down, the rest are walked around.
      const down = formTo.value === 1 ? morph.value : formFrom.value === 1 ? 1 - morph.value : 0;
      yaw.value = (yaw.value + m.dt * (0.12 + 0.3 * m.intensity) * u.motion.value * (1 - down)) % TAU;
      const turn = ((yaw.value + Math.PI) % TAU) - Math.PI;
      if (down > 0) yaw.value = turn * Math.exp(-m.dt * 3 * down);
      tilt.value = (0.42 + 0.3 * Math.sin(time.now * 0.21)) * (1 - down);
      fade.value = Math.exp(-m.dt * 14);

      canvas.advance(renderer, () => {
        trailQuad.render(renderer);
        lines.draw(renderer);
      });
    },
    resize(width: number, height: number) {
      canvas.fit(width, height, height);
    },
    dispose() {
      canvas.dispose();
      lines.dispose();
      trail.dispose();
    },
  };
};
