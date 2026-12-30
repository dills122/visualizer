import { NodeMaterial, QuadMesh, Vector4, type WebGPURenderer } from 'three/webgpu';
import { Fn, Loop, abs, atan, cos, dot, exp, float, floor, fract, hash, int, length, max, min, mix, select, sin, smoothstep, square, uniform, uniformArray, uv, varying, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { tameRed } from '../render/colour';
import { pictureTarget } from '../render/feedback';
import type { Node } from '../render/tsl';
import { Snares } from './drums';
import { MOVES, Puppet, type Cue } from './puppet';
import type { Scene, SceneFactory } from './scene';
import { Notes, heightOf } from './singer';
import { singerColour } from './tune';

/** The boards, up from the middle of the view. */
const FLOOR = -0.33;
/** The one in the middle comes last, as it stands before the other two. */
const CAST = [{ x: -0.5, size: 0.8 }, { x: 0.5, size: 0.8 }, { x: 0, size: 1.2 }] as const;
const PARTS = 18;
/** Little lanterns that the songs turn into, and the seconds they fly. */
const LANTERNS = 9;
const FLIES = 4.5;
/** Seconds after which the others go home when the music has become quiet. */
const HOME = 3;

/**
 * A little theatre of cut paper, after the dancers of the old players. A string puppet with a lantern for a head dances
 * to whatever plays: its feet take the kick, its hips the bass, its hands the snare. When somebody sings it sings
 * along, and the light inside comes out of its mouth, falls on the stage, and flies off as small lanterns, each as high
 * as its note. It falls asleep in a silence, and at a drop two friends come down on their strings.
 */
export const createMarionette: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const scale = quality === 'high' ? 0.7 : 0.6;
  const target = pictureTarget();
  const pixel = uniform(0.002);
  const sings = uniform(0);
  const height = uniform(0);
  const struck = uniform(0);
  const sleep = uniform(0);
  const sea = uniform(0);
  const parts = Array.from({ length: CAST.length * PARTS }, () => new Vector4());
  const part = uniformArray(parts);
  const flying = Array.from({ length: LANTERNS }, () => new Vector4(0, 0, 9, 0));
  const lantern = uniformArray(flying);

  const capsule = (p: Node, a: Node, b: Node, from: number, to: number): Node => {
    const [pa, ba] = [p.sub(a), b.sub(a)];
    const h = dot(pa, ba).div(max(dot(ba, ba), 1e-6)).clamp(0, 1);
    return length(pa.sub(ba.mul(h))).sub(mix(from, to, h));
  };
  const oval = (p: Node, wide: Node, high: Node): Node => {
    const k = length(p.div(vec2(wide, high)));
    return k.sub(1).mul(min(wide, high));
  };
  const block = (p: Node, wide: Node | number, high: Node | number, round: number): Node => {
    const q = abs(p).sub(vec2(float(wide), float(high)));
    return length(max(q, 0)).add(min(max(q.x, q.y), 0)).sub(round);
  };
  const turnedBy = (p: Node, a: Node): Node => vec2(p.x.mul(cos(a)).sub(p.y.mul(sin(a))), p.x.mul(sin(a)).add(p.y.mul(cos(a))));

  /** Does `what` only where it is needed. Some drivers work through both sides of an `If`, and none goes round a loop of no rounds. */
  const only = (where: Node, what: () => void): void => {
    Loop({ start: int(0), end: select(where, int(1), int(0)), type: 'int', name: 'once' }, what);
  };

  const draw = new NodeMaterial();
  draw.fragmentNode = Fn(() => {
    const p = uv().sub(0.5).mul(vec2(u.aspect, -1)).toVar();
    const c = vec3(0).toVar();
    const fine = pixel.toVar();
    // The same all over the picture, so they are worked out at its corners only.
    const all = (colour: Node): Node => varying(vec3(colour));
    const singer = all(singerColour(u));
    const [paper, dark, lamp] = [all(u.palette(0.91)), all(u.palette(0.06)), all(u.palette(0.79))];
    const fibre = hash(floor(p.x.mul(460)).add(floor(p.y.mul(460)).mul(1013)).add(500000)).sub(0.5).mul(0.05).add(1).toVar();
    /** Lays a sheet of paper on the picture, with a lit edge, over the shadow that it throws on what lies below. */
    const lay = (shape: (at: Node) => Node, at: Node, paint: Node, drop = 0.011, shade = 0.5): Node => {
      if (shade > 0) {
        const off = shape(at.sub(vec2(drop * 0.55, -drop)));
        c.mulAssign(smoothstep(drop * 0.9, -drop * 0.6, off).mul(-shade).add(1));
      }
      const d = shape(at).toVar();
      const edge = smoothstep(-0.0045, -0.001, d).mul(0.22).add(1);
      c.assign(mix(c, vec3(paint).mul(edge).mul(fibre), smoothstep(fine, fine.negate(), d)));
      return d;
    };
    const mark = (d: Node, paint: Node, cover: Node | number = 1): void => {
      c.assign(mix(c, vec3(paint), smoothstep(fine, fine.negate(), d).mul(cover)));
    };

    // ---- the painted cloth, with a moon that shines as the singer does ----
    const night = all(u.palette(0.12).mul(0.2).add(u.palette(0.03).mul(0.6)));
    c.assign(mix(all(u.palette(0.28).mul(0.22)), night, smoothstep(-0.25, 0.45, p.y)));
    const moonAt = vec2(0, height.mul(0.045).mul(sings).add(0.07));
    const moon = length(p.sub(moonAt)).sub(sings.mul(0.05).add(struck.mul(0.01)).add(0.29)).toVar();
    const glow = exp(moon.max(0).mul(-5.5)).toVar();
    c.addAssign(mix(vec3(0), singer.mul(struck.mul(0.05).add(0.09)), sings).mul(glow));
    // While somebody sings, broad soft rays turn round it, and open wider with every syllable.
    const ray = atan(p.x.sub(moonAt.x), p.y.sub(moonAt.y)).mul(8).add(sea.mul(0.9)).sin();
    c.addAssign(singer.mul(smoothstep(-0.25, 0.55, ray.add(struck.mul(0.35)))).mul(exp(moon.max(0).mul(-1.9))).mul(sings).mul(struck.mul(0.05).add(0.085)));
    // It is cut from four sheets, each brighter than the one in front of it.
    const pale = all(mix(u.palette(0.42).mul(0.2), u.palette(0.55).mul(0.34), u.heardSoftly(0.06, 0)));
    for (let i = 0; i < 4; i++) {
      const lit = singer.mul(struck.mul(0.06).add(0.2 + i * 0.12));
      const inner = (q: Node): Node => length(q.sub(moonAt).sub(vec2(sin(sea.mul(0.3).add(i)).mul(i * 0.006), i * 0.004))).sub(sings.mul(0.05).add(struck.mul(0.01)).add(0.3 - i * 0.05));
      const [off, d] = [inner(p.sub(vec2(0.005, -0.009))), inner(p)];
      const inset = i === 0 ? float(1) : smoothstep(0.004, -0.014, off).mul(0.45).add(0.55);
      c.assign(mix(c, mix(pale.mul(0.55 + i * 0.2), lit, sings.mul(0.95)).mul(inset).mul(fibre), smoothstep(fine, fine.negate(), d)));
    }
    // A paper sea rolls behind the boards, moved by the bass.
    for (let i = 0; i < 3; i++) {
      const wave = (q: Node): Node => {
        const x = q.x.mul(5.2 - i * 0.9).add(sin(sea.mul(i % 2 ? 1 : -1).add(i * 2)).mul(0.9)).add(i * 1.7);
        // Round crests that meet in a point, as a child would cut them.
        return q.y.sub(abs(sin(x)).mul(0.05).add(-0.17 - i * 0.055)).sub(sin(sea.mul(1).add(i * 1.9)).mul(0.014)).mul(0.8);
      };
      lay(wave, p, all(mix(u.palette(0.24 + i * 0.05), u.dye(i * 0.2 + 0.5), 0.35).mul(0.24 - i * 0.055)).add(singer.mul(sings).mul(0.05 - i * 0.01)), 0.014, 0.4);
    }
    // The boards, in a pool of light.
    const boards = p.y.sub(FLOOR + 0.035).toVar();
    const pool = exp(square(p.x.mul(1.35)).add(square(p.y.sub(FLOOR - 0.04).mul(4.6))).negate()).toVar();
    const away = float(0.12).div(max(boards.negate().add(0.1), 0.02));
    const plank = abs(fract(p.x.mul(away).mul(5.5)).sub(0.5));
    const wood = all(mix(u.palette(0.34), u.palette(0.55), 0.45)).mul(pool.mul(0.42).add(0.03)).mul(smoothstep(0.5, 0.47, plank).mul(0.3).add(0.7)).add(mix(vec3(0), singer, sings).mul(pool).mul(struck.mul(0.06).add(0.13)));
    lay((q) => q.y.sub(FLOOR + 0.035), p, wood, 0.012, 0.4);

    // ---- the cast ----
    const cast = (which: Node): void => {
      const get = (k: number): Node => part.element(which.mul(PARTS).add(k));
      const place = get(17).toVar(); // where it stands, how large it is, and 1 and how far it has moved from there, or 0 if it is not there
      const q = p.sub(place.xy).div(place.z).toVar();
      only(place.w.greaterThan(0.001).and(abs(q.x.sub(place.w.sub(1))).lessThan(0.27)).and(q.y.greaterThan(-0.05)), () => {
        fine.assign(pixel.div(place.z));
        const [a, b, d, e] = [get(0).toVar(), get(1).toVar(), get(2).toVar(), get(3).toVar()];
        const [f, g, turn, face] = [get(4).toVar(), get(5).toVar(), get(6).toVar(), get(7).toVar()];
        const [eyes, more, stems] = [get(8).toVar(), get(9).toVar(), get(10).toVar()];
        const own = more.w;
        const [coat, wool, sock] = [u.dye(own).toVar(), u.dye(own.add(0.4)).toVar(), u.dye(own.add(0.2)).toVar()];
        const flat = max(abs(turn.x), 0.14).toVar();
        const loose = more.z; // the strings go slack as it sleeps

        // Its shadow on the boards.
        c.mulAssign(smoothstep(1, 0.1, length(vec2(q.x.sub(a.x).div(0.15), q.y.add(0.012).div(0.022)))).mul(-0.55).add(1));
        // Strings, from a cross that is out of sight.
        const thread = (from: Node, far: number): void => {
          const up = q.y.sub(from.y).div(1.1).clamp(0, 1);
          const x = mix(from.x, a.x.mul(0.4).add(far), up).add(sin(up.mul(Math.PI)).mul(loose).mul(0.05)).add(sin(up.mul(40)).mul(loose).mul(0.004));
          const line = smoothstep(fine.mul(1.6), fine.mul(0.3), abs(q.x.sub(x)).sub(0.0008)).mul(smoothstep(from.y, from.y.add(0.01), q.y));
          c.addAssign(paper.mul(line).mul(0.13));
        };
        thread(f.xy, -0.09);
        thread(g.xy, 0.09);

        only(q.y.lessThan(max(b.y.add(0.03), max(d.w, e.w).add(0.05))).and(abs(q.x.sub(a.z)).lessThan(0.235)), () => {
        // Behind: the long end of the scarf, legs in striped socks, boots.
        const scarf = (at: Node): Node => {
          const links = [get(11), get(12), get(13), get(14), get(15)];
          return links.slice(1).map((l, i) => capsule(at, links[i].xy, l.xy, 0.0125 + i * 0.001, 0.0135 + i * 0.001)).reduce((x, y) => min(x, y));
        };
        lay(scarf, q, wool.mul(0.72), 0, 0);
        for (const [hip, knee, foot, side] of [[stems.xy, f.xy, f.zw, -1], [stems.zw, g.xy, g.zw, 1]] as const) {
          const ankle = vec2(foot).add(vec2(0, 0.016));
          const rings = smoothstep(0.35, 0.5, abs(fract(length(q.sub(ankle)).mul(30)).sub(0.5)).mul(2));
          lay((at) => min(capsule(at, hip, knee, 0.0165, 0.0135), capsule(at, knee, ankle, 0.0135, 0.0125)), q, mix(sock.mul(0.62), paper.mul(0.52), rings), 0, 0);
          // Boots with round toes, that point outward.
          lay((at) => min(oval(at.sub(vec2(foot)).sub(vec2(flat.mul(side * 0.012), 0.0165)), 0.031, 0.0185), block(at.sub(ankle).sub(vec2(0, 0.007)), 0.008, 0.01, 0.008)), q, mix(coat, dark, 0.5).mul(0.7));
        }

        // The neck is a paper spring, which stretches for high notes.
        const folds = abs(fract(q.y.sub(b.y).mul(62).sub(b.w.mul(4))).sub(0.5));
        lay((at) => capsule(at, a.zw.add(vec2(0, 0.03)), b.xy.sub(vec2(0, 0.06)), 0.019, 0.017), q, paper.mul(folds.mul(0.7).add(0.3)), 0, 0);

        // The coat: a bell that swings.
        const bell = (at: Node): Node => {
          const y = at.y.sub(a.y).add(0.052).div(a.w.sub(a.y).add(0.052 + 0.046)).toVar(); // 0 at the hem, 1 at the shoulders
          const middle = mix(a.x.add(turn.z.mul(0.055)), a.z, smoothstep(-0.1, 0.75, y));
          const wide = mix(0.083, 0.04, smoothstep(-0.15, 0.95, y).pow(0.8)).mul(flat.mul(0.75).add(0.25));
          const hem = sin(at.x.sub(middle).mul(75)).mul(0.0045);
          return max(abs(at.x.sub(middle)).sub(wide), max(y.sub(1).mul(0.19), y.negate().mul(0.19).add(hem))).sub(0.008);
        };
        lay(bell, q, coat.mul(smoothstep(-0.03, 0.09, q.y.sub(a.y)).mul(0.3).add(0.42)));
        const trim = q.y.sub(a.y).add(0.034);
        only(turn.x.greaterThan(0.1), () => {
          for (let i = 0; i < 3; i++) {
            const at = mix(a.xy, a.zw, i * 0.36).sub(vec2(0, 0.004));
            const lit = u.heardSoftly(float(0.72 + i * 0.1), 0).toVar();
            mark(length(q.sub(at)).sub(0.0085), lamp.mul(lit.mul(0.75).add(0.22)));
          }
        });
        c.mulAssign(smoothstep(0.004, 0, abs(trim)).mul(smoothstep(0.001, -0.001, bell(q).add(0.004))).mul(-0.3).add(1));

        // Arms, and mittens.
        for (const [shoulder, elbow, hand, side] of [[get(16).xy, d.xy, d.zw, -1], [get(16).zw, e.xy, e.zw, 1]] as const) {
          lay((at) => min(capsule(at, shoulder, elbow, 0.0185, 0.0165), capsule(at, elbow, hand, 0.0165, 0.02)), q, coat.mul(0.68));
          const along = vec2(hand).sub(vec2(elbow)).div(max(length(vec2(hand).sub(vec2(elbow))), 1e-4));
          const thumb = vec2(hand).add(vec2(along.y, along.x.negate()).mul(side * -0.017)).add(along.mul(0.007));
          lay((at) => min(length(at.sub(vec2(hand).add(along.mul(0.011)))).sub(0.0215), length(at.sub(thumb)).sub(0.0095)), q, wool.mul(0.85));
        }
        lay((at) => block(turnedBy(at.sub(a.zw).sub(vec2(0, 0.05)), b.z.mul(0.4)), flat.mul(0.032), 0.006, 0.013), q, wool.mul(0.88));

        });

        // ---- the lantern ----
        thread(d.zw, -0.17);
        thread(e.zw, 0.17);
        thread(b.xy.add(vec2(0, 0.11)), 0);
        only(length(q.sub(b.xy)).lessThan(0.185), () => {
        const h = turnedBy(q.sub(b.xy), b.z).toVar();
        const wide = vec2(flat, 1);
        const shine = face.w.toVar(); // how much light there is inside
        // A tassel on top, and lids of dark paper above and below.
        const tip = vec2(sin(turn.w), cos(turn.w)).mul(0.062).add(vec2(0, 0.1));
        lay((at) => min(capsule(at, vec2(0, 0.098), tip, 0.0045, 0.0045), capsule(at, mix(vec2(0, 0.1), tip, 0.72), tip.mul(vec2(1.12, 1.05)), 0.0095, 0.0175)), h, wool.mul(0.9), 0, 0);
        lay((at) => block(at.div(wide).sub(vec2(0, 0.09)), 0.034, 0.006, 0.008), h, mix(coat, dark, 0.55).mul(0.75), 0, 0);
        lay((at) => block(at.div(wide).add(vec2(0, 0.082)), 0.03, 0.004, 0.007), h, mix(coat, dark, 0.55).mul(0.75), 0, 0);
        const skin = (at: Node): Node => block(at.div(wide), 0.05, 0.026, 0.056).mul(flat);
        const bow = h.y.div(square(h.x.div(flat).mul(8.6)).oneMinus().max(0.2).sqrt());
        const ribs = smoothstep(0.36, 0.5, abs(fract(bow.mul(34).add(0.5)).sub(0.5))).mul(0.13);
        const warm = mix(vec3(1.05, 0.54, 0.2), paper, 0.1);
        const inside = exp(dot(h, h).mul(-95)).toVar();
        const skinTone = warm.mul(float(0.36).sub(ribs.mul(0.6))).mul(inside.mul(0.75).add(0.5)).add(mix(warm, singer, 0.2).mul(shine).mul(inside.mul(0.17).add(0.03))).toVar();
        lay(skin, h, skinTone, 0.014, 0.5);
        only(turn.x.greaterThan(0.02).and(skin(h).lessThan(0.01)), () => {
          const m = h.div(vec2(flat, 1)).toVar();
          const ink = dark.mul(0.5);
          for (const side of [-1, 1]) {
            // Cheeks, eyes that look about, and lids.
            c.assign(mix(c, vec3(0.8, 0.2, 0.14), smoothstep(0.021, 0.004, length(m.sub(vec2(side * 0.066, -0.021)))).mul(shine.mul(0.2).add(0.3))));
            const k = m.sub(vec2(side * 0.041, 0.017)).sub(eyes.xy.mul(vec2(0.009, 0.007))).toVar();
            const open = eyes.z;
            const ball = oval(k, float(0.0145), open.mul(0.0215).add(0.002));
            mark(ball, ink, smoothstep(0.12, 0.3, open));
            mark(length(k.sub(vec2(0.0045, open.mul(0.009)))).sub(0.0042), vec3(0.95), smoothstep(0.4, 0.7, open));
            mark(length(k.add(vec2(0.005, open.mul(0.008)))).sub(0.0022), vec3(0.6), smoothstep(0.4, 0.7, open));
            // Shut, an eye is an arc: hanging in sleep, and bent up when it sings from the heart.
            const lid = abs(length(k.mul(vec2(1, mix(1, -1, shine.step(0.5)))).sub(vec2(0, 0.011))).sub(0.016)).sub(0.0022);
            mark(max(lid, k.y.mul(mix(1, -1, shine.step(0.5))).sub(0.003)), ink, smoothstep(0.3, 0.12, open));
            const brow = m.sub(vec2(side * 0.041, eyes.w.mul(0.016).add(0.054))).toVar();
            mark(capsule(brow, vec2(-0.012, float(side).mul(eyes.w).mul(0.0045)), vec2(0.012, float(side).mul(eyes.w).mul(-0.0045)), 0.0032, 0.0032), ink, 0.85);
          }
          // The mouth: a smile when it is shut, and a window into the lantern when it sings.
          const lips = m.sub(vec2(eyes.x.mul(0.004), -0.031)).toVar();
          const smile = max(abs(length(lips.sub(vec2(0, 0.022))).sub(0.026)).sub(0.0024), abs(lips.x).sub(0.015));
          mark(max(smile, lips.y.sub(0.004)), ink, smoothstep(0.26, 0.18, face.x));
          const [w, t] = [mix(0.0185, 0.042, face.y).mul(face.x.mul(0.35).add(0.65)), face.x.mul(mix(0.038, 0.027, face.y)).add(0.002)];
          const gape = oval(lips.add(vec2(0, 0.006)), w, t).toVar();
          mark(gape.sub(0.0035), ink, smoothstep(0.19, 0.27, face.x));
          mark(gape, mix(singer, vec3(1, 0.93, 0.8), 0.6).mul(1.25), smoothstep(0.2, 0.28, face.x));
          mark(max(gape, length(lips.add(vec2(0, t.mul(1.25).add(0.006)))).sub(w.mul(0.62))), vec3(0.75, 0.2, 0.16), smoothstep(0.3, 0.6, face.x));
        });
        });
        // The light that falls out of it.
        const from = b.xy.sub(vec2(0, 0.035));
        c.addAssign(singer.mul(exp(length(q.sub(from)).mul(-9))).mul(face.x).mul(0.09));
        fine.assign(pixel);
      });
    };
    Loop({ start: int(0), end: int(CAST.length), type: 'int' }, ({ i }: { i: Node }) => cast(i));

    // ---- what was sung, on its way up ----
    Loop({ start: int(0), end: int(LANTERNS), type: 'int' }, ({ i }: { i: Node }) => {
      const l = lantern.element(i).toVar();
      only(l.z.lessThan(FLIES).and(length(p.sub(l.xy)).lessThan(0.27)), () => {
        const life = l.z.div(FLIES).toVar();
        const at = p.sub(l.xy).toVar();
        const size = smoothstep(0, 0.07, life).mul(0.45).add(0.55);
        const lit = smoothstep(1, 0.6, life).toVar();
        const tone = mix(singer, paper, l.w.mul(0.3).add(0.25));
        c.addAssign(tone.mul(exp(length(at).mul(-17))).mul(lit).mul(0.3));
        const body = (x: Node): Node => block(x.div(size), 0.0095, 0.007, 0.0105).mul(size);
        c.assign(mix(c, tone.mul(exp(dot(at, at).mul(-1500)).mul(0.5).add(0.45)), smoothstep(pixel, pixel.negate(), body(at)).mul(lit)));
        c.assign(mix(c, dark, smoothstep(pixel, pixel.negate(), block(vec2(at.x, abs(at.y).sub(size.mul(0.019))), size.mul(0.007), 0.0008, 0.0014)).mul(lit)));
      });
    });

    // ---- the house: curtains, a border with a scalloped edge, and lamps along the front ----
    const half = u.aspect.mul(0.5);
    const open = half.sub(0.115).add(exp(p.y.add(0.5).mul(-2.2)).mul(-0.02)).add(square(p.y.sub(0.1)).mul(0.13));
    const pleat = sin(abs(p.x).sub(half).mul(95).add(sin(p.y.mul(7)).mul(0.8)).add(sin(sea.mul(0.6).add(p.y.mul(3))).mul(0.5))).toVar();
    const velvet = all(mix(u.palette(0.36), u.dye(0.1), 0.25));
    const cloth = velvet.mul(pleat.mul(0.13).add(0.165)).add(singer.mul(sings).mul(0.03).mul(smoothstep(0.4, 0, half.sub(abs(p.x)))));
    lay((q) => open.sub(abs(q.x)).add(sin(q.y.mul(9)).mul(0.004)), p, cloth, 0.02, 0.5);
    const swag = abs(sin(p.x.div(u.aspect).mul(Math.PI * 7)));
    lay((q) => float(0.435).sub(swag.mul(0.045)).sub(q.y), p, velvet.mul(sin(p.x.mul(70)).mul(0.05).add(0.2)), 0.02, 0.5);
    mark(abs(p.y.sub(0.435).add(swag.mul(0.045)).sub(0.008)).sub(0.0028), lamp.mul(0.4));
    const front = p.y.add(0.462).toVar();
    lay((q) => q.y.add(0.462), p, night.mul(0.6), 0.01, 0.4);
    const across = p.x.div(u.aspect).add(0.5).mul(16).toVar();
    const bulb = vec2(fract(across).sub(0.5).mul(u.aspect).div(16), front.sub(0.004));
    const loud = u.heardSoftly(abs(floor(across).add(0.5).div(8).sub(1)).mul(0.85).add(0.03), 0).toVar();
    c.addAssign(lamp.mul(exp(length(bulb).mul(-75))).mul(square(loud)).mul(0.6));
    mark(length(bulb).sub(0.009), lamp.mul(loud.mul(0.85).add(0.1)));

    c.mulAssign(max(c.r, max(c.g, c.b)).mul(1.25).add(0.52)); // deeper darks, brighter lights
    c.mulAssign(sleep.mul(-0.5).add(1));
    return vec4(tameRed(c).clamp(0, 6), 1);
  })() as Node;
  const quad = new QuadMesh(draw);

  const cast = CAST.map((_, i) => new Puppet([1, 5, 3][i]));
  const present = [0, 0, 1];
  const notes = new Notes();
  const snares = new Snares();
  let [move, phrase, quiet, lively] = [0, NaN, 0, 0];
  let company = false;
  /** How much room there is to the sides: the others need some, and on a phone held upright all is smaller. */
  let [room, fit] = [1, 1];
  let [kicked, dropped, next] = [0, 0, 0];

  const follow = (now: number, to: number, dt: number, up: number, down: number) => now + (to - now) * (1 - Math.exp(-dt / (to > now ? up : down)));

  /** Writes down where every joint is, for the shader. */
  const pose = (i: number): void => {
    const p = cast[i];
    const { x, size } = CAST[i];
    const at = parts.slice(i * PARTS);
    const glow = p.mouth.open * 0.8 + 0.2 * (1 - p.asleep);
    at[0].set(...p.hip, ...p.chest);
    at[1].set(...p.head, p.tilt, Math.hypot(p.head[0] - p.chest[0], p.head[1] - p.chest[1]) * 10);
    at[2].set(...p.elbows[0], ...p.hands[0]);
    at[3].set(...p.elbows[1], ...p.hands[1]);
    at[4].set(...p.knees[0], ...p.feet[0]);
    at[5].set(...p.knees[1], ...p.feet[1]);
    at[6].set(p.turn, 0, p.hem, p.tuft);
    at[7].set(p.mouth.open, p.mouth.wide, 0, glow);
    at[8].set(p.eyes.x, p.eyes.y, p.eyes.open, p.brow);
    at[9].set(0, 0, p.asleep, [0.4, 0.8, 0][i]);
    at[10].set(...p.hips[0], ...p.hips[1]);
    p.scarf.forEach((s, k) => at[11 + k].set(...s, 0, 0));
    at[16].set(...p.shoulders[0], ...p.shoulders[1]);
    // The others come down from the flies and swing a little as they stop.
    const down = 1 - (1 - present[i]) ** 3;
    at[17].set(x * room, FLOOR + (1 - down) * 1.1, size * fit, present[i] > 0 ? 1 + p.hip[0] : 0);
  };

  return {
    name: 'marionette',
    output: target.texture,
    update(m: MusicState, renderer: WebGPURenderer) {
      const { dt } = m;
      const calm = u.motion.value;
      if (m.phrase !== phrase) { // every phrase another dance
        if (Number.isFinite(phrase)) move = (move + 1 + (Math.abs(m.phrase * 5) % (MOVES.length - 1))) % MOVES.length;
        phrase = m.phrase;
      }
      const fell = m.drop > 0.95 && dropped < 0.9;
      dropped = m.drop;
      const kick = m.kick > kicked + 0.2 && m.kick > 0.45 ? m.kick : 0;
      kicked = m.kick;
      const clap = snares.strikes(m) ? m.snare : 0;
      const note = notes.begins(m);
      struck.value = note ? 1 : struck.value * Math.exp(-dt / 0.22);
      sings.value = follow(sings.value, Math.min(1, m.lead * 1.5), dt, 0.05, 0.4);
      if (m.lead > 0.12) height.value = follow(height.value, heightOf(m.pitch), dt, 0.06, 0.06);
      sea.value = (sea.value + dt * (0.12 + 1.7 * m.bass + 0.6 * m.intensity * Math.min(1, m.level * 2) + 1.3 * sings.value) * calm) % (Math.PI * 200);

      const cue: Cue = {
        dt, bpm: m.bpm, beatPhase: m.beatPhase, locked: m.locked, kick, clap, dropped: fell, bass: m.bass, high: m.high,
        sings: Math.min(1, m.lead * 1.5), struck: struck.value, height: height.value, level: m.level, intensity: m.intensity, move, calm,
      };
      // The others are there for the big parts only.
      quiet = m.intensity < 0.45 && !fell ? quiet + dt : 0;
      lively = m.intensity > 0.7 && m.level > 0.3 ? lively + dt : 0;
      company = room > 0.72 && quiet < HOME && (company || fell || lively > 10);
      cast.forEach((p, i) => {
        // The friends sing along only when it is loud.
        p.update(i === 2 ? cue : { ...cue, sings: cue.sings * 0.6 });
        if (i < 2) present[i] = Math.min(1, Math.max(0, present[i] + (company ? dt / 0.75 : -dt / 1.6)));
        pose(i);
      });
      sleep.value = cast[2].asleep;

      for (const l of flying) {
        l.z = Math.min(9, l.z + dt);
        // Up, each in its own time, and swaying as they go.
        l.y += dt * (0.06 + 0.05 * l.w + 0.16 * Math.exp(-l.z * 1.6));
        l.x += dt * (0.07 * Math.sin(l.z * 1.9 + l.w * 9) + (l.x < 0 ? -0.03 : 0.03));
      }
      if (note && m.lead > 0.2) {
        const { head } = cast[2];
        const side = next % 2 ? -1 : 1;
        flying[next].set((head[0] * 1.2 + side * 0.15) * fit, FLOOR + (head[1] - 0.05 + 0.05 * height.value) * 1.2 * fit, 0, (height.value + 1) / 2);
        next = (next + 1) % LANTERNS;
      }
      renderer.setRenderTarget(target);
      quad.render(renderer);
      renderer.setRenderTarget(null);
    },
    resize(width: number, h: number) {
      const rows = Math.max(2, Math.round(h * scale));
      target.setSize(Math.max(2, Math.round((rows * width) / h)), rows);
      pixel.value = 0.75 / rows;
      room = Math.min(1, width / h / 1.7);
      fit = Math.min(1, width / h / 0.9);
    },
    dispose() {
      target.dispose();
      draw.dispose();
    },
  };
};
