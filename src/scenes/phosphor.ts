import { NodeMaterial, QuadMesh, Vector4, type WebGPURenderer } from 'three/webgpu';
import { Fn, abs, atan, cos, exp, float, floor, fract, length, max, mix, mod, pow, select, sin, smoothstep, square, step, uniform, uv, vec2, vec3, vec4, screenCoordinate } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { Clock } from '../render/clock';
import { turnHue } from '../render/colour';
import { Feedback, afterglow } from '../render/feedback';
import { grain } from '../render/noise';
import { Trace } from '../render/trace';
import type { Node } from '../render/tsl';
import { Snares } from './drums';
import type { Scene, SceneFactory } from './scene';
import { Notes, heightOf } from './singer';

const TAU = Math.PI * 2;
const DOTS = 6;
const SPARKS = 5;

/**
 * After Geiss: the picture is only brightness, moved through a map that says where each point came from.
 * Colour is laid on at the very end from a table that keeps turning. When a beat lands, a new map takes over.
 */
export const createPhosphor: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const canvas = new Feedback();
  const lit = new Feedback();
  const fresh = uniform(1);
  const ticks = uniform(0.5);
  const mapFrom = uniform(0);
  const mapTo = uniform(0);
  const morph = uniform(1);
  const time = new Clock();
  const tableFrom = uniform(0);
  const tableTo = uniform(0);
  const spin = uniform(1);
  const waveKind = uniform(0);
  /** Dots thrown in on the beat: x, y, size, strength. */
  const dots = Array.from({ length: DOTS }, () => uniform(new Vector4(0, 0, 0.01, 0)));

  /** The same, thrown off the singing string by each new note. */
  const sparks = Array.from({ length: SPARKS }, () => uniform(new Vector4(0, 0, 0.01, 0)));
  /** The snare is a crack across the picture: its height, its slant, how strong it is, and which one. */
  const crack = uniform(new Vector4(0, 0, 0, 0));
  /** How high the string stands, -1..1, and how far it has got up. */
  const crown = uniform(0);
  const risen = uniform(0);

  /** Seconds since the last new note. */
  const since = uniform(9);

  /** How much closer to the middle each point's past lies, and how far round. Several of these are Geiss's own. */
  const MAPS: ((p: Node, r: Node, a: Node) => [Node, Node])[] = [
    (_p, r) => [float(1.035).sub(r.mul(0.1)), float(0.02)], // drawn in at the middle, thrown out at the edge
    (p) => [float(0.965).sub(p.y.mul(0.045)), float(0)], // over a plain
    (_p, r) => [float(0.965).add(sin(r.mul(16).sub(time.angle(0.7))).mul(0.03)), float(0.008)], // ripples
    (_p, _r, a) => [float(0.965).add(sin(a.mul(5).add(time.angle(0.2))).mul(0.035)), float(0.006)], // petals
    (_p, r) => [float(0.985).sub(mod(floor(r.mul(9)), 4).mul(0.022)), float(0.004)], // rings
    (p) => [float(0.975).sub(square(p.y).mul(0.22)), float(0)], // a tunnel lying down
    (_p, r) => [float(0.965), float(0.034).div(r.mul(1.6).add(0.4))], // whirlpool
    (p) => [float(0.975).add(cos(p.y.mul(7)).mul(0.035)), sin(p.x.mul(5)).mul(0.015)], // two worlds
    (p) => [float(0.99).sub(floor(abs(p.x).mul(7)).add(floor(abs(p.y).mul(7))).mul(0.006)), float(0.003)], // cubes
  ];
  const map = (which: Node, p: Node): Node => {
    const r = length(p).toVar();
    const a = atan(p.y, p.x).toVar();
    const zoom = float(1).toVar();
    const turn = float(0).toVar();
    MAPS.forEach((m, i) => {
      const [z, t] = m(p, r, a);
      const on = step(abs(which.sub(i)), 0.5);
      zoom.addAssign(z.sub(1).mul(on));
      turn.addAssign(t.mul(on));
    });
    const pushed = pow(max(zoom.sub(u.beat.mul(0.012).mul(u.motion)), 0.5), ticks);
    const k = turn.mul(spin).mul(ticks);
    return vec2(p.x.mul(cos(k)).sub(p.y.mul(sin(k))), p.x.mul(sin(k)).add(p.y.mul(cos(k)))).mul(pushed);
  };

  const move = new NodeMaterial();
  move.fragmentNode = Fn(() => {
    const p = uv().sub(0.5).mul(2).mul(vec2(u.aspect, 1)).toVar();
    // Points change over one by one, as they did when the new map was swapped in.
    const order = grain(screenCoordinate.xy, 3);
    const chosen = select(order.lessThan(morph), mapTo, mapFrom);
    const past = map(chosen, p).toVar();
    // A new note runs out through the picture from the top of the string, and pushes everything before it.
    const off = p.sub(vec2(0, crown.mul(-0.8))).toVar();
    const apart = length(off).toVar();
    const swell = exp(square(apart.sub(since.mul(2.6)).div(0.2)).negate()).mul(exp(since.mul(-6))).mul(0.12).mul(ticks).mul(u.motion);
    past.subAssign(off.div(max(apart, 0.04)).mul(swell));
    // While the voice lasts, what the string throws off streams up and away from it.
    past.addAssign(vec2(p.x.mul(-0.02), 0.035).mul(u.lead).mul(exp(abs(p.x).mul(-1.2))).mul(ticks).mul(smoothstep(0, 0.3, crown.mul(-0.8).sub(p.y).add(0.1))));
    // Either side of a crack is knocked a little along it, one half to the left and the other to the right.
    const above = p.y.negate().sub(crack.x.mul(2)).sub(p.x.mul(crack.y)).toVar();
    past.x.addAssign(smoothstep(-0.06, 0.06, above).mul(2).sub(1).mul(crack.z).mul(ticks).mul(0.035));
    const from = past.div(vec2(u.aspect, 1)).mul(0.5).add(0.5);
    const old = canvas.picture.sample(from).toVar();
    const dust = grain(screenCoordinate.xy, u.clock.hand(60, 61).floor()).sub(0.5).mul(0.012);
    // Let bright overlaps cool faster than the faint threads. Decay follows real time even at reduced motion.
    const age = u.dt.mul(30).toVar();
    const light = old.r.mul(pow(float(0.951), age)).sub(age.mul(0.003)).add(dust.mul(old.r)).max(0).toVar();

    const beat = float(0).toVar();
    for (const dot of dots as Node[]) {
      beat.addAssign(exp(square(length(p.sub(dot.xy)).div(dot.z)).negate()).mul(dot.w));
    }
    light.addAssign(beat.mul(ticks.min(2)).mul(0.32));
    // The voice is a second picture, carried by the same currents. It fades sooner, so that a pause is a pause.
    const sung = old.g.mul(pow(float(0.89), age)).sub(age.mul(0.003)).max(0).toVar();
    for (const spark of sparks as Node[]) {
      sung.addAssign(exp(square(length(p.sub(spark.xy)).div(spark.z)).negate()).mul(spark.w));
    }
    // Two chasers, for ever after one another.
    for (let i = 0; i < 2; i++) {
      const later = i * 0.9;
      const across = sin(time.angle(1.15 * 1.31).add(later * 1.31 + i * 2));
      const up = cos(time.angle(1.15 * 1.73).add(later * 1.73 + i));
      const at = vec2(across.mul(u.aspect), up).mul(0.62);
      light.addAssign(exp(square(length(p.sub(at)).div(0.022)).negate()).mul(u.mid.mul(0.5).add(0.12)).mul(ticks));
    }
    // Red and green carry the trails. Blue is reset each pass to just this kick and the new strokes.
    const cool = (v: Node): Node => v.div(v.sub(0.24).max(0).mul(age).mul(1.4).add(1));
    return vec4(cool(light), cool(sung), beat, 1);
  })() as Node;
  const moveQuad = new QuadMesh(move);

  const sound = new Trace({
    uniforms: u, points: 256,
    place: (t) => {
      const loud = u.level.mul(0.5).add(0.6);
      const line = vec2(t.sub(0.5).mul(u.aspect).mul(1.06), u.wave(t).mul(loud).mul(0.17));
      const a = t.mul(TAU).add(time.angle(0.25));
      const ring = vec2(cos(a), sin(a)).mul(u.waveLoop(t).mul(loud).mul(0.13).add(0.2));
      return mix(line, ring, waveKind);
    },
    width: () => u.kick.mul(u.motion).mul(0.004).add(0.0032),
    light: () => vec3(ticks.min(2).mul(0.56), 0, 1).mul(u.level.mul(0.62).add(u.beat.mul(0.22)).add(0.23)),
  });

  // The singer: a string held at both ends, that a voice lifts to the height of its note and sets trembling.
  // Each pluck splits at the crown and travels down both sides of the string.
  const pluck = (t: Node): Node => {
    const d = abs(t.sub(0.5)).sub(since.mul(0.95));
    return exp(square(d.div(0.048)).negate()).mul(u.motion);
  };
  const string = new Trace({
    uniforms: u, points: 192,
    place: (t) => {
      const lifted = pow(sin(t.mul(Math.PI)).max(0), 0.8);
      const shake = u.wave(t.mul(0.6).add(0.2)).mul(0.035).add(sin(t.mul(Math.PI * 7)).mul(sin(time.angle(23))).mul(0.011))
        .mul(u.lead).mul(u.motion).add(pluck(t).mul(0.064)).mul(lifted);
      return vec2(t.sub(0.5).mul(u.aspect).mul(0.96), crown.mul(0.4).add(0.44).mul(risen).mul(lifted).sub(0.44).add(shake));
    },
    width: (t) => u.lead.mul(0.0025).add(0.0025).add(pluck(t).mul(0.007)),
    light: (t) => vec3(0, ticks.min(2).mul(0.28), pluck(t).add(1.2))
      .mul(sin(t.mul(Math.PI)).mul(0.55).add(0.45)).mul(smoothstep(0.12, 0.8, risen)),
  });

  const bolt = new Trace({
    uniforms: u, points: 160,
    place: (t) => {
      const jag = (n: number, tall: number): Node => abs(fract(t.mul(n).add(crack.w.mul(0.37 * n))).mul(2).sub(1)).sub(0.5).mul(tall);
      return vec2(t.sub(0.5).mul(u.aspect).mul(1.04), crack.x.add(t.sub(0.5).mul(u.aspect).mul(crack.y)).add(jag(7, 0.07)).add(jag(19, 0.035)));
    },
    width: () => float(0.004),
    light: () => vec3(1, 0, 0).mul(crack.z.mul(crack.z)).mul(ticks.min(2)).mul(0.65),
  });

  /** Brightness to colour. Each table is one of the ways Geiss's palettes ran. */
  const table = (which: Node, v: Node, r: Node): Node => {
    const glow = u.palette(smoothstep(0, 0.85, v)).mul(v.mul(1.5).add(0.12));
    const bands = v.mul(3.2).sub(time.turns(0.16));
    const contour = u.palette(abs(fract(bands).mul(2).sub(1)).mul(0.75).add(0.1)).mul(smoothstep(0.02, 0.3, v));
    const metal = mix(u.palette(v.mul(0.8).add(0.08)), turnHue(u.palette(float(0.9).sub(v.mul(0.5))), 0.7), smoothstep(-0.3, 0.3, sin(v.mul(11).add(r.mul(2)).sub(time.angle(0.5)))))
      .mul(smoothstep(0, 0.5, v)).mul(0.95);
    return select(which.lessThan(0.5), glow, select(which.lessThan(1.5), contour, metal));
  };
  const show = new NodeMaterial();
  show.fragmentNode = Fn(() => {
    const seen = canvas.picture.sample(uv()).toVar();
    const v = seen.r.min(1).toVar();
    const r = length(uv().sub(0.5));
    // Keep the currents behind the fresh line, even when a contour palette maps weak trails to bright colours.
    const trails = mix(table(tableFrom, v, r), table(tableTo, v, r), smoothstep(0, 1, morph));
    const now = trails.mul(v.mul(0.74).add(0.22)).add(u.palette(0.08).mul(0.16)).toVar();
    const voice = turnHue(vec3(u.singer), crown.mul(0.32)).toVar();
    now.assign(mix(now, voice.mul(0.58), seen.g.min(1)));
    const ink = mix(u.palette(0.85), voice, smoothstep(0.02, 0.14, seen.g));
    const core = seen.b.min(1.6).toVar();
    now.addAssign(ink.mul(core).mul(1.45));
    // Flashes of pure red are the most dangerous, so red always brings a little of the others along.
    now.assign(max(now, now.r.mul(0.16)));
    return vec4(mix(lit.picture.sample(uv()).rgb, now, fresh), 1);
  })() as Node;
  const showQuad = new QuadMesh(show);

  const notes = new Notes();
  const snares = new Snares();
  let cracks = 0;
  let part = -1;
  let changing = false;
  let burst = 0;
  let kickAge = 1;
  let kickStrength = 0;
  let lastKick = 0;

  return {
    name: 'phosphor',
    get output() { return lit.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      const wanted = m.phrase * 2 + Math.floor(m.phraseBeat / 16);
      if (wanted !== part) {
        const pick = (n: number, step: number) => (((wanted * step) % n) + n) % n;
        mapFrom.value = mapTo.value;
        tableFrom.value = tableTo.value;
        mapTo.value = pick(MAPS.length, 4);
        tableTo.value = pick(3, 1);
        waveKind.value = pick(2, 1);
        spin.value *= -1;
        morph.value = part < 0 ? 1 : 0;
        changing = part >= 0;
        part = wanted;
      }
      if (changing) {
        morph.value = Math.min(1, morph.value + m.dt / 1.2);
        changing = morph.value < 1;
      }
      ticks.value = m.dt * 30 * (0.45 + 0.4 * m.intensity + 0.4 * m.drop + 0.12 * m.lead) * (0.4 + 0.6 * u.motion.value);
      time.now += m.dt * (0.5 + 0.8 * m.intensity);

      // The kick sends a handful of bright tips outwards. Only their wakes enter the feedback.
      kickAge = Math.min(1, kickAge + m.dt);
      if (m.kick > 0.35 && m.kick > lastKick + 0.25 && kickAge > 0.24) {
        burst++;
        kickAge = 0;
        kickStrength = m.kick * u.motion.value;
      }
      lastKick = m.kick;
      const count = 3 + (burst % (DOTS - 2));
      const fade = Math.max(0, 1 - kickAge / 0.43);
      const radius = 0.34 + 0.52 * (1 - fade * fade) * u.motion.value;
      for (let i = 0; i < DOTS; i++) {
        const dot = dots[i].value;
        if (i >= count || !fade) { dot.w = 0; continue; }
        const a = (i / count) * TAU + burst * 1.7;
        dot.set(Math.cos(a) * radius, Math.sin(a) * radius, 0.025 + 0.028 * fade, 1.8 * kickStrength * fade);
      }

      since.value = Math.min(9, since.value + m.dt);
      const plucked = notes.begins(m);
      if (plucked) since.value = 0;
      const quick = afterglow(m.dt * u.motion.value, 0.065);
      crown.value += (heightOf(m.pitch) - crown.value) * quick;
      // Ignore weak pitch estimates from drums between phrases, but keep a held note aloft.
      const lift = Math.min(1, m.lead * 2.2) * Math.min(1, Math.max(0, 2.4 - since.value, (m.lead - 0.34) * 4));
      risen.value += (lift - risen.value) * (lift > risen.value ? quick : afterglow(m.dt, 0.22));
      for (const spark of sparks) spark.value.w = 0;
      if (snares.strikes(m)) {
        cracks = (cracks + 1) % 89;
        crack.value.set(((cracks * 0.618) % 1) * 0.5 - 0.25, (((cracks * 0.382) % 1) - 0.5) * 0.35, 0, cracks);
      }
      crack.value.z = snares.jolt * u.motion.value;
      if (plucked) {
        // Counted from the top down here, and twice as tall as the string is.
        const y = -2 * ((heightOf(m.pitch) * 0.4 + 0.44) - 0.44);
        sparks.forEach(({ value }, i) => {
          const a = Math.PI * (i / (SPARKS - 1));
          value.set(Math.cos(a) * 0.3, y - Math.sin(a) * 0.27, 0.055, 0.8);
        });
      }

      canvas.advance(renderer, () => {
        moveQuad.render(renderer);
        sound.draw(renderer);
        string.draw(renderer);
        bolt.draw(renderer);
      });
      fresh.value = afterglow(m.dt, 0.08 - 0.025 * Math.exp(-since.value * 8) * u.motion.value);
      lit.advance(renderer, () => showQuad.render(renderer));
    },
    resize(width: number, height: number) {
      lit.fit(width, height, height);
      canvas.fit(width, height, quality === 'high' ? 720 : 400);
    },
    dispose() {
      canvas.dispose();
      lit.dispose();
      sound.dispose();
      string.dispose();
      bolt.dispose();
      move.dispose();
      show.dispose();
    },
  };
};
