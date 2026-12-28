import { NodeMaterial, QuadMesh, Vector2, Vector4, type WebGPURenderer } from 'three/webgpu';
import { Fn, atan, cos, dot, exp, float, floor, fract, length, log, max, min, mix, normalize, pow, sin, smoothstep, square, uniform, uv, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { kicked } from '../render/colour';
import { Feedback, afterglow } from '../render/feedback';
import type { Node } from '../render/tsl';
import { gold } from '../render/voice';
import { FORMS, waves } from './forms';
import { Click, Snares } from './drums';
import type { Scene, SceneFactory } from './scene';
import { Notes, heightOf } from './singer';

const TAU = Math.PI * 2;
/** Screens one behind another: how many cells round each has. */
const SCREENS = [5, 7, 9];

/**
 * What the brain draws when it is left alone with the music. Three carved screens stand one behind another, each a
 * pattern of waves on the visual cortex, seen through the map that joins it to the eye. They melt from honeycomb to
 * spiral to cobweb with the phrases, and at a drop their cells open and the view falls through.
 */
export const createCortex: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const rows = quality === 'high' ? 1080 : 540;
  const canvas = new Feedback();
  const fresh = uniform(1);
  const jitter = uniform(new Vector2());
  const time = uniform(0);
  /** Where the view is headed, and how near the second vanishing point has come. */
  const focus = uniform(new Vector2());
  const twin = uniform(new Vector2());
  const open = uniform(0);
  /** The singer: how far out it is, on the cortex, how strongly it sings, and seconds since its last new note. */
  const voiceAt = uniform(-1.4);
  const sings = uniform(0);
  const since = uniform(9);
  const screens = SCREENS.map((n) => ({
    waves: waves(n),
    n,
    mix: uniform(new Vector4(0, 1, 1, 1)),
    phase: uniform(new Vector4()),
  }));

  const product = (a: Node, b: Node): Node => vec2(a.x.mul(b.x).sub(a.y.mul(b.y)), a.x.mul(b.y).add(a.y.mul(b.x)));

  const draw = new NodeMaterial();
  draw.fragmentNode = Fn(() => {
    const p = kicked(u, uv().add(jitter).sub(0.5).mul(vec2(u.aspect, -1)), 0.38).toVar();
    // Two vanishing points: everything runs from one to the other, and with the second far away there is only one.
    const top = p.sub(focus).toVar();
    const low = product(p, twin).add(vec2(1, 0)).toVar();
    const out = log(max(length(top), 0.002).div(max(length(low), 0.002))).toVar();
    const turn = atan(top.y, top.x).sub(atan(low.y, low.x)).toVar();
    // How much of the cortex a pixel covers: more and more toward the vanishing points.
    const spread = float(1).div(max(length(p.sub(focus)), 0.002)).add(length(twin).div(max(length(low), 0.002))).div(u.resolution.y).toVar();
    const far = exp(out.negate().mul(0.5)).toVar();

    // The cells that sing lie on a ring, a wide one for high notes. They open, and light falls through them, and each
    // new note runs on outward from there.
    const chosen = exp(square(out.sub(voiceAt).div(0.3)).negate()).mul(sings).toVar();
    const wave = exp(square(out.sub(voiceAt).sub(since.mul(2.2)).div(0.2)).negate()).mul(exp(since.mul(-2.4))).toVar();
    const c = vec3(0).toVar();
    const left = float(1).toVar();
    const shade = float(1).toVar();
    screens.forEach((screen, j) => {
      const at = (o: Node, t: Node): Node => {
        const arg = (i: number): Node => o.mul(screen.waves[i][0]).add(t.mul(screen.waves[i][1])).add([screen.phase.x, screen.phase.y, screen.phase.z, screen.phase.w][i]);
        return vec4(arg(0), arg(1), arg(2), arg(3));
      };
      const angles = at(out, turn).toVar();
      const total = dot(screen.mix, vec4(1)).max(0.5);
      const height = dot(cos(angles), screen.mix).div(total).toVar();
      const steep = sin(angles).mul(screen.mix).div(total).toVar();
      const slope = vec2(
        dot(steep, vec4(...screen.waves.map((w) => w[0]) as [number, number, number, number])),
        dot(steep, vec4(...screen.waves.map((w) => w[1]) as [number, number, number, number])),
      ).toVar();
      const px = spread.mul(length(slope)).mul(1.2).add(0.002).toVar();
      const fine = smoothstep(0.9, 0.3, spread.mul(screen.n * 2.5)).toVar();
      const rim = float(0.12).sub(open.mul(0.5)).sub(chosen.mul(0.5 - j * 0.1)).sub(wave.mul(0.45)).add(j * 0.05).toVar();
      const deep = rim.sub(height).toVar(); // above zero is the screen, below it a hole
      const solid = smoothstep(px.negate(), px, deep).toVar();
      if (j === screens.length - 1) solid.assign(1);

      // Rings of colour round every hole, one step on the colour loop from screen to screen.
      const bands = max(deep, 0).mul(5.5).toVar();
      const band = floor(bands).toVar();
      const within = fract(bands).toVar();
      const depth = out.mul(-0.33).add(j * 0.35).max(0);
      const voice = u.heardSoftly(fract(band.mul(0.23).add(j * 0.31)).mul(0.75), depth.mul(0.6)).toVar();
      const beat = u.heardSoftly(0.05, depth.mul(0.6)).toVar();
      const hue = band.mul(0.4).add(j * 0.2).add(out.mul(0.06)).add(time.mul(0.02));
      const paint = u.dye(hue).mul(voice.mul(0.42).add(0.6)).toVar();
      paint.mulAssign(within.mul(0.45).add(0.62));
      paint.mulAssign(smoothstep(0, px.mul(5.5).add(0.07), min(within, within.oneMinus())).mul(0.6).add(0.4));
      // Carved and polished: lit from the vanishing point.
      const normal = normalize(vec3(slope.mul(0.16), 1)).toVar();
      const lamp = normalize(vec3(cos(time.mul(0.3)).mul(0.6).add(0.4), sin(time.mul(0.3)).mul(0.6), 0.75));
      const lit = max(dot(normal, lamp), 0).toVar();
      paint.mulAssign(lit.mul(0.8).add(0.35));
      paint.addAssign(u.palette(0.95).mul(pow(lit, 40)).mul(0.22));
      // The edge of the hole glows with the beat that is passing.
      const lip = exp(square(deep.div(0.035)).negate()).toVar();
      paint.addAssign(u.dye(hue.add(0.3)).mul(lip).mul(square(beat).mul(1.1).add(0.12)));
      paint.assign(mix(paint, gold(within).mul(lit.mul(0.7).add(0.4)), chosen.mul(smoothstep(1.1, 0.1, deep)).add(wave.mul(lip).mul(0.7)).mul(j === 0 ? 0.95 : 0.6).min(1)));
      if (j === screens.length - 1) {
        // Through the last holes: light, with a dark pupil in it.
        const hole = smoothstep(-0.02, -0.08, deep).toVar();
        const iris = smoothstep(-0.05, -0.75, deep).toVar();
        const core = mix(u.dye(hue.add(0.5)), u.palette(0.86), iris).mul(beat.mul(0.6).add(0.45)).mul(smoothstep(0.95, 0.7, iris).mul(0.85).add(0.15));
        paint.assign(mix(paint, core, hole));
      }
      const plain = u.dye(j * 0.2 + 0.1).mul(0.3).mul(beat.mul(0.5).add(0.5));
      const seen = mix(plain, paint, fine).mul(shade);
      c.addAssign(seen.mul(solid).mul(left));
      left.mulAssign(solid.oneMinus());
      // The further through, the more shadow; deepest just inside the lip.
      shade.mulAssign(smoothstep(-0.02, -0.4, deep).mul(0.6).add(0.4).mul(0.78));
    });
    // Toward the vanishing points everything runs together into light.
    c.addAssign(u.palette(0.8).mul(exp(length(top).mul(-22))).mul(u.heardSoftly(0.06, 0.4).mul(0.8).add(0.12)));
    c.mulAssign(max(c.r, max(c.g, c.b)).mul(1.35).add(0.5)); // deeper darks, brighter lights
    c.mulAssign(far.clamp(0.8, 1.05));
    return vec4(mix(canvas.picture.sample(uv()).rgb, c.clamp(0, 6), fresh), 1);
  })() as Node;
  const quad = new QuadMesh(draw);
  const notes = new Notes();
  const snares = new Snares();
  const clicked = new Click();
  let wander = 0;
  let frame = 0;
  let begun = false;
  let [columns, lines] = [2, 2];

  return {
    name: 'cortex',
    get output() { return canvas.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      const calm = 0.35 + 0.65 * u.motion.value;
      if (!begun) wander = (((m.phrase * 5) % 40) + 40) % 40;
      wander = (wander + m.dt * (0.1 + 0.16 * m.intensity) * calm) % (TAU * 100);
      time.value = wander * 2;
      const step = m.phrase * 4 + Math.floor(m.phraseBeat / 8);
      const ease = begun ? 1 - Math.exp(-m.dt * (0.9 + 2 * m.drop)) : 1;
      const speed = (0.1 + 0.18 * m.level + 0.16 * m.intensity + 0.5 * m.drop) * calm;
      // The snare turns the screens by a third of a cell, each against the next, like the rings of a lock.
      if (snares.strikes(m)) clicked.owe(calm / 3);
      const cell = clicked.take(m.dt);
      screens.forEach((screen, j) => {
        // The front screen changes first, and the others follow it.
        const form = FORMS[(((step + 2 * j) % FORMS.length) + FORMS.length) % FORMS.length].mix;
        const now = screen.mix.value.toArray() as number[];
        screen.mix.value.fromArray(now.map((v, i) => v + (form[i] - v) * ease));
        // What is nearer goes by faster. Each wave keeps its own phase, within one turn.
        const out = -m.dt * speed * (1 - 0.27 * j);
        const round = m.dt * (0.05 + 0.12 * m.mid) * (j % 2 ? -1 : 1) * calm + (cell * TAU * (j % 2 ? -1 : 1)) / screen.n;
        const phase = screen.phase.value.toArray() as number[];
        screen.phase.value.fromArray(phase.map((v, i) => (v + out * screen.waves[i][0] + round * screen.waves[i][1]) % TAU));
      });
      sings.value += (Math.min(1, m.lead * 1.6) - sings.value) * (1 - Math.exp(-m.dt * (m.lead * 1.6 > sings.value ? 10 : 3)));
      voiceAt.value += (-1.45 + 0.75 * heightOf(m.pitch) - voiceAt.value) * (1 - Math.exp(-m.dt * 9));
      since.value = notes.begins(m) ? 0 : Math.min(9, since.value + m.dt);
      open.value += ((0.35 * m.bass + 0.75 * m.drop) * calm - open.value) * (1 - Math.exp(-m.dt * 5));
      focus.value.set(Math.sin(wander * 0.9) * 0.16, Math.sin(wander * 0.7 + 1) * 0.1);
      const apart = 0.75 * Math.max(0, Math.sin(wander * 0.5)) ** 2;
      twin.value.set(Math.cos(wander * 0.31) * apart, Math.sin(wander * 0.31) * apart);

      frame = (frame + 1) % 8;
      jitter.value.set((((frame * 5) % 8) / 8 - 0.44) / columns, (((frame * 3) % 8) / 8 - 0.44) / lines);
      fresh.value = begun ? afterglow(m.dt, 0.058) : 1;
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
