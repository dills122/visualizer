import { ClampToEdgeWrapping, Data3DTexture, HalfFloatType, LinearFilter, NodeMaterial, QuadMesh, RedFormat, Vector2, Vector3, Vector4, type WebGPURenderer } from 'three/webgpu';
import { Break, Fn, If, Loop, abs, atan, cos, cross, dot, exp, float, length, max, min, mix, normalize, pow, reflect, sin, smoothstep, texture3D, uniform, uv, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { turnHue } from '../render/colour';
import { Feedback, afterglow } from '../render/feedback';
import { SWIRL3_ROUND, swirl3 } from '../render/noise';
import type { Node } from '../render/tsl';
import { HALF, melt, type Grid } from './pieces';
import { FORMS, Quicksilver, ROOM } from './quicksilver';
import { Notes } from './notes';
import type { Scene, SceneFactory } from './scene';

/** Where in the block the surface of the metal lies: for large drops, and for the smallest beads, which are thinner. */
const SKIN = 0.17;
const BEADS = 0.05;

/**
 * Liquid metal without weight. It gathers into a ball, a ring, two drops circling, a wave or a twisted cord, a new one
 * every sixteen beats, and mirrors a dark studio and itself. A drop throws it apart into beads. The metal is a real
 * simulation (see quicksilver.ts); every colour in it belongs to the lights around it, and each light has a pitch.
 */
export const createMercury: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const high = quality === 'high';
  const steps = high ? 52 : 34;
  const metal = new Quicksilver(high ? 380 : 260);
  const size = { x: ROOM.x + 0.1, y: ROOM.y + 0.07, z: ROOM.z + 0.08 };
  const cell = high ? 0.043 : 0.056;
  const grid: Grid = { across: Math.round((size.x * 2) / cell), up: Math.round((size.y * 2) / cell), deep: Math.round((size.z * 2) / cell), half: size };
  const much = new Float32Array(grid.across * grid.up * grid.deep);
  const packed = new Uint16Array(much.length);
  const solid = new Data3DTexture(packed, grid.across, grid.up, grid.deep);
  solid.format = RedFormat;
  solid.type = HalfFloatType;
  solid.minFilter = solid.magFilter = LinearFilter;
  solid.wrapS = solid.wrapT = solid.wrapR = ClampToEdgeWrapping;
  solid.unpackAlignment = 2; // two bytes a cube, and rows of any length

  const canvas = new Feedback();
  const eye = uniform(new Vector3(0, 0.2, 3.4));
  const jitter = uniform(new Vector2());
  const fresh = uniform(1);
  const around = uniform(0);
  const surge = uniform(0);
  const skin = uniform(SKIN);
  /** The singer's own metal: where each drop is, and how large. */
  const golds = [0, 1].map(() => uniform(new Vector4(0, -0.5, 0.5, 0)));

  const box = vec3(size.x, size.y, size.z);
  /** How much metal is at a place. A snare sends short waves through it, sideways. */
  const look = (p: Node): Node => {
    const at = vec3(p);
    const shaken = at.add(vec3(sin(at.y.mul(17).add(at.z.mul(5))).mul(u.snare).mul(u.motion).mul(0.06), 0, 0));
    return (texture3D(solid, shaken.div(box).mul(0.5).add(0.5)) as Node).level(0).r;
  };
  /** Which way is out of the metal. */
  const outward = (p: Node): Node => {
    const e = 0.055;
    const slope = (v: Node): Node => look(p.sub(v)).sub(look(p.add(v)));
    const n = vec3(slope(vec3(e, 0, 0)), slope(vec3(0, e, 0)), slope(vec3(0, 0, e))).toVar();
    return n.div(max(length(n), 1e-5));
  };
  /** How far a ray goes before it is inside the block, and before it leaves. */
  const through = (from: Node, way: Node): Node => {
    const inverse = vec3(1).div(way.add(vec3(1e-5)));
    const [a, b] = [box.negate().sub(from).mul(inverse), box.sub(from).mul(inverse)];
    const [low, far] = [min(a, b), max(a, b)];
    return vec2(max(low.x, max(low.y, low.z)), min(far.x, min(far.y, far.z)));
  };

  /** A black studio: a ring of light overhead, tall lamps all round, and a glowing floor far below. */
  const studio = (d: Node): Node => {
    const turn = atan(d.x, d.z).add(around).toVar();
    const light = u.palette(d.y.mul(-0.16).add(0.16)).mul(0.22).toVar();
    // Horizon: what is above mirrors cool, what is below warm.
    light.addAssign(turnHue(u.palette(0.5), sin(turn).mul(0.6)).mul(exp(abs(d.y.add(0.12)).mul(-9))).mul(u.heardSoftly(0.06, 0.02).mul(0.9).add(0.35)));
    // Below lies a floor of light, with the bass running out over it in rings.
    const down = smoothstep(-0.12, -0.5, d.y).toVar();
    const across = length(d.xz).div(max(d.y.negate(), 0.12)).toVar();
    const rings = sin(across.mul(7).sub(u.flow.angle(1.6))).mul(0.5).add(0.5).toVar();
    const floor = u.palette(rings.mul(0.42).add(0.24)).mul(rings.mul(rings).mul(1.1).add(0.1)).mul(u.heardSoftly(0.07, across.mul(0.22)).mul(1.15).add(0.25));
    light.addAssign(turnHue(floor, across.mul(0.35).sub(0.7)).mul(down));
    light.addAssign(mix(vec3(0.9), u.palette(0.96), 0.6).mul(smoothstep(0.075, 0.03, abs(length(d.xz).sub(0.46)))).mul(smoothstep(0, 0.4, d.y)).mul(1.7));
    [[0.35, 0.16, 0.05, 0.42], [1.5, 0.09, 0.24, 0.62], [2.6, 0.2, 0.4, 0.5], [-0.95, 0.08, 0.58, 0.88], [-2.1, 0.13, 0.75, 0.72]].forEach(([angle, wide, pitch, tone], i) => {
      const off = abs(atan(sin(turn.sub(angle)), cos(turn.sub(angle))));
      const lamp = smoothstep(wide, wide * 0.7, off).mul(smoothstep(-0.32, -0.2, d.y)).mul(smoothstep(0.62, 0.5, d.y));
      light.addAssign(turnHue(u.palette(tone), i % 2 ? 0.45 : -0.35).mul(lamp).mul(u.heardSoftly(pitch, 0).mul(2.4).add(0.5)));
    });
    return light;
  };

  const draw = new NodeMaterial();
  draw.fragmentNode = Fn(() => {
    const p = uv().add(jitter).sub(0.5).mul(vec2(u.aspect, -1)).mul(2).toVar();
    const forward = normalize(eye.negate()).toVar();
    const right = normalize(cross(forward, vec3(0, 1, 0))).toVar();
    const up = cross(right, forward);
    const ray = normalize(right.mul(p.x).add(up.mul(p.y)).add(forward.mul(2.7))).toVar();

    const r = length(p).toVar();
    const colour = u.palette(exp(r.mul(-0.9)).mul(0.16).add(0.03)).mul(u.heardSoftly(0.06, r.mul(0.3)).mul(0.5).add(0.35))
      .add(turnHue(u.palette(0.4), sin(p.x.mul(1.3).add(around)).mul(0.5)).mul(exp(abs(p.y.add(0.55)).mul(-3.2))).mul(u.heardSoftly(0.1, abs(p.x).mul(0.4)).mul(0.16).add(0.05))).toVar();

    // The tall lamps, out of focus behind it all.
    const bearing = atan(ray.x, ray.z).add(around).toVar();
    [[0.35, 0.05, 0.42], [1.5, 0.24, 0.62], [2.6, 0.4, 0.5], [-0.95, 0.58, 0.88], [-2.1, 0.75, 0.72]].forEach(([angle, pitch, tone], i) => {
      const off = atan(sin(bearing.sub(angle)), cos(bearing.sub(angle)));
      const lamp = exp(off.mul(off).mul(-150)).mul(smoothstep(-0.3, 0.05, ray.y)).mul(smoothstep(0.42, 0.12, ray.y));
      colour.addAssign(turnHue(u.palette(tone), i % 2 ? 0.45 : -0.35).mul(lamp).mul(u.heardSoftly(pitch, 0).mul(0.3).add(0.05)));
    });

    const span = through(eye, ray).toVar();
    If(span.y.greaterThan(max(span.x, 0)), () => {
      const t = max(span.x, 0).toVar();
      const stride = span.y.sub(t).div(steps).toVar();
      const before = float(0).toVar();
      /** The most of it that was met on the way, and where: for rays that only just miss. */
      const closest = float(0).toVar();
      const nearest = float(0).toVar();
      const cover = float(1).toVar();
      const hit = float(0).toVar();
      const q = vec3(0).toVar();
      Loop(steps, () => {
        t.addAssign(stride);
        q.assign(eye.add(ray.mul(t)));
        const here = look(q).toVar();
        If(here.greaterThan(skin), () => {
          const rise = max(here.sub(before), 1e-3).toVar();
          t.subAssign(here.sub(skin).div(rise).clamp(0, 1).mul(stride));
          t.subAssign(look(eye.add(ray.mul(t))).sub(skin).div(rise).clamp(-0.5, 0.5).mul(stride));
          hit.assign(1);
          Break();
        });
        before.assign(here);
        If(before.greaterThan(closest), () => { closest.assign(before); nearest.assign(t); });
      });
      // An outline is where a ray grazes. Look more closely there, between the steps, and let the last thin part fade
      // instead of ending in a stair.
      If(hit.lessThan(0.5).and(closest.greaterThan(skin.mul(0.55))), () => {
        for (const part of [0.5, -0.5, 0.25, -0.25]) {
          const there = nearest.add(stride.mul(part)).toVar();
          const more = look(eye.add(ray.mul(there))).toVar();
          If(more.greaterThan(closest), () => { closest.assign(more); nearest.assign(there); });
        }
        cover.assign(smoothstep(skin.mul(0.84), skin, closest));
        If(cover.greaterThan(0), () => { hit.assign(1); t.assign(nearest); q.assign(eye.add(ray.mul(t))); });
      });
      If(hit.greaterThan(0.5), () => {
        q.assign(eye.add(ray.mul(t)));
        const n = outward(q).toVar();
        // The sound itself shivers across the skin, low notes in long waves and high ones in fine ones.
        const shiver = swirl3(q.mul(5.5), u.flow.hand(1.6, SWIRL3_ROUND)).mul(u.heardSoftly(0.16, length(q).mul(0.3)).mul(0.12).add(0.02))
          .add(swirl3(q.mul(15), u.flow.hand(2.6, SWIRL3_ROUND)).mul(u.heardSoftly(0.6, length(q).mul(0.3)).mul(0.05)));
        n.assign(normalize(n.add(shiver.mul(u.motion))));
        const bounced = reflect(ray, n).toVar();
        const facing = max(dot(n, ray.negate()), 0).toVar();

        // What it mirrors may be more of itself: follow the light on, and once more from there.
        const from = q.add(n.mul(0.06)).toVar();
        const reach = through(from, bounced).y.min(1.9).toVar();
        const s = float(0).toVar();
        const again = float(0).toVar();
        const second = high ? 16 : 10;
        Loop(second, () => {
          s.addAssign(reach.div(second));
          If(look(from.add(bounced.mul(s))).greaterThan(skin), () => { again.assign(1); Break(); });
        });
        const seen = vec3(0).toVar();
        If(again.greaterThan(0.5), () => {
          const n2 = outward(from.add(bounced.mul(s.sub(reach.div(second * 2))))).toVar();
          seen.assign(studio(reflect(bounced, n2)).mul(0.72));
        }).Else(() => { seen.assign(studio(bounced)); });
        const gold = float(0).toVar();
        for (const g of golds as Node[]) gold.assign(max(gold, smoothstep(1.55, 1.05, length(q.sub(g.xyz)).div(max(g.w, 0.02))).mul(smoothstep(0.02, 0.05, g.w))));
        const tint = turnHue(u.palette(0.7), 2).toVar();
        seen.assign(mix(seen, tint.mul(dot(seen, vec3(0.4)).mul(1.5).add(0.22)), gold.mul(0.9)));
        const sheen = pow(facing.oneMinus(), 5).mul(0.3).add(0.78);
        const c = seen.mul(sheen).toVar();
        // Darker where metal closes in on itself.
        c.mulAssign(smoothstep(0.42, 0.05, look(q.add(n.mul(0.2)))).mul(0.6).add(0.4));
        c.addAssign(u.palette(0.6).mul(pow(facing.oneMinus(), 3)).mul(surge.mul(0.6).add(u.heardSoftly(0.08, 0).mul(0.25)).add(0.06)));
        colour.assign(mix(colour, c, cover));
      });
    });
    return vec4(mix(canvas.picture.sample(uv()).rgb, colour.clamp(0, 8), fresh), 1);
  })() as Node;
  const quad = new QuadMesh(draw);

  const notes = new Notes();
  /** Which side the singer's drop is on, and whether it is gone for now. */
  let away = 1;
  let gone = true;
  let first = true;
  let orbit = 0;
  let frame = 0;
  let [columns, rows] = [2, 2];

  return {
    name: 'mercury',
    get output() { return canvas.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      const calm = u.motion.value;
      metal.step(m.dt, {
        kick: m.kick * (0.3 + 0.7 * m.intensity) * calm, drop: m.drop, bass: m.bass * calm,
        form: (m.phrase * 2 + Math.floor(m.phraseBeat / 16)) % FORMS, pace: (0.7 + 0.5 * m.intensity) * (0.5 + 0.5 * calm),
      });
      much.fill(0);
      melt(metal, grid, much);
      // The singer is a drop of another metal, in front of the silver: as high as the tune, as large as it is loud. A small one leaves it
      // with each note.
      const quick = 1 - Math.exp(-m.dt / 0.08);
      const lead = Math.min(1, m.lead * 1.4) * (0.4 + 0.6 * calm);
      const [voice, bead] = golds.map((g) => g.value as Vector4);
      if (voice.w < 0.03) { // it comes back on the other side, once it has gone
        voice.y = 0;
        if (!gone) away *= -1;
      }
      gone = voice.w < 0.03;
      const turn = orbit * 3;
      voice.set(eye.value.x * 0.25 + (0.9 + 0.08 * Math.sin(turn)) * away, voice.y + (1.2 * m.pitch - 0.6 - voice.y) * (lead > 0.1 ? quick : 0), 0.66,
        voice.w + ((lead > 0.06 ? 0.1 + 0.13 * lead + 0.05 * m.note * calm : 0) - voice.w) * quick);
      if (notes.hear(m)) {
        bead.set(voice.x, voice.y, voice.z, 0.11 * notes.strength);
      }
      bead.x -= away * m.dt * 1.1 * Math.exp(-notes.ago / 0.6);
      bead.y = Math.min(2, bead.y + m.dt * 0.3);
      bead.w *= Math.exp(-m.dt / 0.55);
      for (const { x, y, z, w: r } of [voice, bead]) {
        if (r < 0.02) continue;
        const reach = r * 1.7; // it fades out softly, so that it draws a neck where it meets the silver
        const cells = (at: number, size: number, many: number) => [
          Math.max(0, Math.floor(((at - reach) / size + 1) * many / 2)), Math.min(many - 1, Math.ceil(((at + reach) / size + 1) * many / 2)),
        ];
        const [a0, a1] = cells(x, size.x, grid.across);
        const [b0, b1] = cells(y, size.y, grid.up);
        const [c0, c1] = cells(z, size.z, grid.deep);
        for (let c = c0; c <= c1; c++) for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) {
          const dx = ((a + 0.5) / grid.across * 2 - 1) * size.x - x;
          const dy = ((b + 0.5) / grid.up * 2 - 1) * size.y - y;
          const dz = ((c + 0.5) / grid.deep * 2 - 1) * size.z - z;
          const k = 1 - (dx * dx + dy * dy + dz * dz) / (reach * reach);
          if (k > 0) much[(c * grid.up + b) * grid.across + a] += k * k * 0.8;
        }
      }
      for (let i = 0; i < much.length; i++) {
        const thick = much[i] * 2048;
        packed[i] = HALF[thick > 4096 ? 4096 : thick | 0];
      }
      solid.needsUpdate = true;
      const scattered = Math.min(1, metal.loose * 1.7);
      skin.value += (SKIN + (BEADS - SKIN) * scattered - skin.value) * (1 - Math.exp(-m.dt / 0.12));

      orbit = (orbit + m.dt * (0.08 + 0.1 * m.intensity) * calm) % (Math.PI * 200);
      around.value = (around.value + m.dt * (0.12 + 0.3 * m.intensity) * calm) % (Math.PI * 2);
      surge.value += (m.drop - surge.value) * (1 - Math.exp(-m.dt / 0.1));
      const far = 3.45 - 0.25 * m.intensity;
      eye.value.set(Math.sin(Math.sin(orbit) * 0.5) * far, 0.35 * Math.sin(orbit * 0.7) + 0.12, Math.cos(Math.sin(orbit) * 0.5) * far);
      frame = (frame + 1) % 8;
      jitter.value.set((((frame * 5) % 8) / 8 - 0.5) / columns, (((frame * 3) % 8) / 8 - 0.5) / rows);
      fresh.value = first ? 1 : afterglow(m.dt, 0.085);
      first = false;
      canvas.advance(renderer, () => quad.render(renderer));
    },
    restart() {
      first = true;
    },
    resize(w: number, h: number) {
      const size = canvas.fit(w, h, Math.round(h * (high ? 0.72 : 0.6)));
      columns = size.width;
      rows = size.height;
      if (size.resized) first = true;
    },
    dispose() {
      canvas.dispose();
      solid.dispose();
      draw.dispose();
    },
  };
};
