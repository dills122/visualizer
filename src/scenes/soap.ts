import { DataTexture, DataUtils, HalfFloatType, LinearFilter, NodeMaterial, QuadMesh, RGBAFormat, Vector4, type WebGPURenderer } from 'three/webgpu';
import { Fn, If, Loop, abs, atan, cos, dot, exp, float, floor, fract, hash, length, max, mix, mod, pow, sin, smoothstep, sqrt, square, texture, uniform, uniformArray, uv, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { cycle, turnHue } from '../render/colour';
import { Feedback, afterglow } from '../render/feedback';
import { Fluid } from '../render/fluid';
import { SWIRL2_ROUND, swirl2 } from '../render/noise';
import { Tide } from '../render/tide';
import type { Node } from '../render/tsl';
import { Bubbles, MOST, filmColour } from './film';
import { Notes } from './notes';
import type { Scene, SceneFactory } from './scene';

/** The longest way round through the film that is drawn, in nanometres. */
const LONGEST = 2000;
const SHADES = 512;

/**
 * Soap bubbles. The film is a real fluid: thick parts sink, thin parts rise in plumes from the edges, and the music
 * stirs it. Its thickness decides its colour, worked out from the light itself. At a drop the large one bursts into
 * a crowd of small ones, and the next is already being blown.
 */
export const createSoap: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const high = quality === 'high';
  const shades = new Uint16Array(SHADES * 4);
  for (let i = 0; i < SHADES; i++) {
    shades.set([...filmColour((i / (SHADES - 1)) * LONGEST), 1].map((v) => DataUtils.toHalfFloat(v)), i * 4);
  }
  const colours = new DataTexture(shades, SHADES, 1, RGBAFormat, HalfFloatType);
  colours.minFilter = colours.magFilter = LinearFilter;
  colours.needsUpdate = true;

  const stir = uniform(0);
  const start = uniform(1);
  const at2 = (at: Node): Node => at.sub(0.5).mul(2);
  /** Thickness, 0..1, of a film left to itself: thin at the top, thick below. */
  const rest = (at: Node): Node => smoothstep(-0.05, 1.05, at.y).mul(0.6).add(0.2);
  const film = new Fluid({
    uniforms: u, aspect: 1, rows: high ? 160 : 112, dyeRows: high ? 400 : 280, sweeps: high ? 12 : 9, curl: 0.35, drag: 0.35,
    push: ({ at, dye }) => {
      const p = at2(at);
      const heavy = dye.r.sub(rest(at)).mul(2.6);
      const beat = u.beat.mul(u.motion);
      const round = vec2(p.y.negate(), p.x);
      // The beat drives four whirls against each other; high notes ruffle the film finely.
      const whirl = vec2(sin(p.y.mul(3.1).add(stir).add(p.x)), sin(p.x.mul(2.7).sub(stir.mul(0.7)).add(p.y.mul(1.6)).add(1))).mul(beat.mul(0.8).mul(u.intensity.add(0.25)));
      const ruffle = swirl2(p.mul(2.6), u.flow.hand(0.7, SWIRL2_ROUND)).mul(u.high.mul(0.4).add(u.mid.mul(0.35)).add(0.1));
      return vec2(0, heavy).add(whirl).add(ruffle).add(round.mul(u.drop.mul(0.9)));
    },
    paint: ({ at, dye }) => {
      const p = at2(at);
      const r = length(p);
      // New film is uneven, and never uneven in the same way twice.
      const uneven = swirl2(p.mul(1.9).add(swirl2(p.mul(1.3), stir.mul(0.11)).mul(0.5)), stir.mul(0.23)).x;
      const still = rest(at).add(uneven.mul(0.17)).toVar();
      // It drains slowly back to where it was, so it never ends up all one colour.
      const h = mix(dye.r, still, u.dt.mul(u.intensity.mul(0.35).add(0.3)).add(start).min(1)).toVar();
      // Thin film is born along the rim and climbs from there; the voice of the music thickens it in places.
      const rim = smoothstep(0.8, 0.97, r).mul(smoothstep(-0.2, 0.8, p.y));
      const patch = sin(atan(p.y, p.x).mul(23).add(stir)).mul(0.5).add(0.5);
      h.subAssign(rim.mul(patch).mul(u.dt).mul(u.level.mul(1.6).add(0.5)));
      const spot = exp(square(length(p.sub(vec2(sin(stir.mul(0.83)), cos(stir.mul(1.31))).mul(0.55))).div(0.13)).negate());
      h.addAssign(spot.mul(u.kick).mul(u.dt).mul(1.4));
      return vec4(h.clamp(0.02, 1), 0, 0, 1);
    },
  });

  film.resize(1, 1);

  const canvas = new Feedback();
  const fresh = uniform(1);
  const places = Array.from({ length: MOST }, () => new Vector4());
  const states = Array.from({ length: MOST }, () => new Vector4());
  const place = uniformArray(places);
  const state = uniformArray(states);

  const shade = (path: Node): Node => (texture(colours, vec2(path.clamp(0, 1), 0.5)) as Node).level(0).rgb;

  /** The room the bubbles hang in, as they mirror it: a tall window, a long lamp, and glowing walls. */
  const room = (d: Node): Node => {
    const wall = u.palette(d.y.mul(0.22).add(d.x.div(sqrt(dot(d.xz, d.xz)).add(1e-4)).mul(0.16)).add(0.56));
    const pane = smoothstep(0.17, 0.12, abs(d.x.add(0.5))).mul(smoothstep(0.32, 0.26, abs(d.y.sub(0.5)))).mul(smoothstep(0.004, 0.016, abs(d.x.add(0.5)))).mul(smoothstep(0.004, 0.016, abs(d.y.sub(0.5))));
    const lamp = smoothstep(0.1, 0.05, abs(d.y.add(0.62))).mul(smoothstep(0.55, 0.3, abs(d.x.sub(0.25))));
    return mix(vec3(0.62), wall, 0.45).mul(u.heardSoftly(0.08, 0.02).mul(0.55).add(0.55))
      .add(mix(vec3(1), u.palette(0.95), 0.5).mul(pane.mul(2.6).add(lamp.mul(1.2))));
  };

  const draw = new NodeMaterial();
  draw.fragmentNode = Fn(() => {
    const p = uv().sub(0.5).mul(vec2(u.aspect, -1)).toVar();

    // Far away and out of focus: lights in the dark, each breathing with a pitch.
    const glow = u.palette(exp(length(p.add(vec2(0, 0.35))).mul(-1.6)).mul(0.2).add(0.03)).mul(u.heardSoftly(0.05, length(p)).mul(0.5).add(0.45)).toVar();
    for (const [scale, seed] of [[3.1, 1], [4.7, 2]]) {
      const q = p.mul(scale).add(vec2(u.clock.hand(0.012 * seed, 64), seed * 3.7)).toVar();
      const cell = floor(q).toVar();
      const pick = hash(mod(cell.x.add(64), 64).mul(57).add(cell.y.add(500).mul(131)).add(seed)).toVar();
      const off = fract(q).sub(0.5).sub(vec2(pick.sub(0.5), fract(pick.mul(7.3)).sub(0.5)).mul(0.4));
      const disc = smoothstep(0.24, 0.2, length(off)).mul(smoothstep(0.1, 0.24, length(off)).mul(0.6).add(0.4));
      glow.addAssign(u.palette(pick.mul(0.5).add(0.35)).mul(disc).mul(smoothstep(0.55, 0.9, fract(pick.mul(17.7)))).mul(u.heardSoftly(pick, 0).mul(0.3).add(0.05)));
    }
    const colour = vec3(glow).toVar();

    Loop(MOST, ({ i }: { i: Node }) => {
      const b = place.element(i).toVar();
      const s = state.element(i).toVar();
      const d = p.sub(b.xy).div(max(b.z, 1e-4)).toVar();
      If(b.z.greaterThan(0.002).and(dot(d, d).lessThan(1.4)), () => {
        // Squeezed out of round: two lobes, and three, a little behind.
        const c2 = d.x.mul(d.x).sub(d.y.mul(d.y)).toVar();
        const s2 = d.x.mul(d.y).mul(2).toVar();
        const two = c2.mul(cos(s.y)).sub(s2.mul(sin(s.y)));
        const three = d.x.mul(c2).sub(d.y.mul(s2));
        d.divAssign(two.add(three.mul(0.5)).mul(s.x).add(1));
        const r2 = dot(d, d).toVar();
        If(r2.lessThan(1), () => {
          const deep = sqrt(r2.oneMinus()).toVar();
          const thin = smoothstep(0, float(3).div(u.resolution.y).div(b.z), r2.oneMinus()).toVar();
          // Light that grazes the film goes through more of it and more comes back.
          const slant = sqrt(float(1).sub(r2.div(1.33 * 1.33))).toVar();
          const strong = pow(deep.oneMinus(), 3).mul(1.5).add(0.62).toVar();
          const burst = s.z.toVar();
          const big = smoothstep(0.12, 0.3, b.z).toVar(); // the small ones each show a part of the film
          // The singer's bubble is lit from inside, and stands out against whatever is behind it.
          colour.mulAssign(b.w.min(0.85).mul(thin).oneMinus());
          for (const side of [1, -1]) {
            const n = vec3(d, deep.mul(side)).toVar();
            // The far side is the same film seen through the bubble, turned about.
            const on = side > 0 ? d : vec2(d.x.negate(), d.y);
            const turn = s.w.add(side > 0 ? 0 : 2.2);
            const lean = sin(turn).mul(0.35);
            const seen = vec2(vec2(on.x.mul(cos(lean)).sub(on.y.mul(sin(lean))), on.x.mul(sin(lean)).add(on.y.mul(cos(lean)))).mul(mix(float(0.42), float(0.96), big)).add(vec2(sin(s.w.mul(2).add(float(i).mul(2.4))), cos(float(i).mul(1.7))).mul(0.45).mul(big.oneMinus()))).toVar();
            if (side < 0) seen.assign(seen.mul(0.72).add(vec2(0.17, -0.12)));
            // And it runs over the film in fine ripples.
            seen.addAssign(vec2(sin(seen.y.mul(38)), sin(seen.x.mul(38))).mul(u.snare).mul(u.motion).mul(0.036));
            const h = film.dye.picture.sample(vec2(seen.x, seen.y.negate()).mul(0.5).add(0.5)).r;
            const pure = shade(h.mul(slant)).toVar();
            // A little purer than life.
            const c = mix(vec3(dot(pure, vec3(0.3, 0.5, 0.2))), pure, 1.35).max(0).toVar();
            // Out through the front of a mirror ball, and round the inside of a hollow one.
            const mirror = side > 0 ? vec3(d.mul(deep).mul(2), deep.mul(deep).mul(2).sub(1)) : vec3(d.mul(deep).mul(-2), deep.mul(deep).mul(2).sub(1));
            const light = room(mirror).mul(side > 0 ? 1 : 0.5);
            const left = float(1).toVar();
            If(burst.greaterThan(0), () => {
              // A hole opens at one place and runs round the whole bubble, its edge gathering the film as it goes.
              const from = dot(n, vec3(-0.42, 0.55, 0.72)).negate().mul(0.5).add(0.5).add(swirl2(d.mul(3), s.w).x.mul(0.05)).toVar();
              const edge = burst.mul(1.15).toVar();
              left.assign(smoothstep(edge, edge.add(0.012), from));
              const seam = exp(abs(from.sub(edge).sub(0.012)).mul(-55)).mul(smoothstep(0, 0.03, burst)).mul(smoothstep(1, 0.8, burst));
              colour.addAssign(mix(vec3(1), cycle(u, from.mul(2)), 0.6).mul(seam).mul(1.3).mul(thin));
            });
            colour.addAssign(c.mul(light).mul(strong).mul(left).mul(thin));
          }
          colour.addAssign(turnHue(u.palette(0.8), 2).mul(exp(r2.mul(-2.6))).mul(b.w).mul(thin).mul(0.85));
          colour.addAssign(u.palette(0.75).mul(pow(deep.oneMinus(), 7)).mul(thin).mul(burst.oneMinus()).mul(0.5));
        });
      });
    });
    return vec4(mix(canvas.picture.sample(uv()).rgb, colour.clamp(0, 8), fresh), 1);
  })() as Node;
  const quad = new QuadMesh(draw);

  const notes = new Notes();
  const stirred = new Tide(600);
  let bubbles = new Bubbles();
  let first = true;

  return {
    name: 'soap',
    get output() { return canvas.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      const calm = u.motion.value;
      bubbles.step(m.dt * (0.5 + 0.5 * calm), u.aspect.value, {
        drop: m.drop, kick: m.kick * (0.3 + 0.7 * m.intensity) * calm, level: m.level,
        // Every other stretch of a full song is seen from close by, where the film fills the view.
        snare: m.snare * calm, lead: m.lead * (0.5 + 0.5 * calm), pitch: m.pitch, sung: notes.hear(m),
        near: m.intensity > 0.35 && Math.floor(m.phraseBeat / 16) % 2 === 1,
      });
      bubbles.all.forEach((b, i) => {
        places[i].set(b.x, b.y, b.size, i === 1 ? 0.4 + 0.8 * m.lead : 0);
        states[i].set(b.wobble, b.turn * 2, b.burst, b.turn);
      });
      stir.value = stirred.move(m.dt * (0.35 + 1.1 * m.intensity));
      start.value = first ? 1 : 0;
      film.step(renderer);
      fresh.value = first ? 1 : afterglow(m.dt, 0.07);
      first = false;
      canvas.advance(renderer, () => quad.render(renderer));
    },
    restart() {
      first = true;
      film.restart();
      bubbles = new Bubbles();
    },
    resize(w: number, h: number) {
      canvas.fit(w, h, Math.round(h * (high ? 0.7 : 0.6)));
    },
    dispose() {
      canvas.dispose();
      film.dispose();
      colours.dispose();
      draw.dispose();
    },
  };
};
