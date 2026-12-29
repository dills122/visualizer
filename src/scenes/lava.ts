import { ClampToEdgeWrapping, Data3DTexture, HalfFloatType, LinearFilter, NodeMaterial, QuadMesh, RGBAFormat, Vector2, Vector3, Vector4, type WebGPURenderer } from 'three/webgpu';
import { Break, Fn, If, Loop, abs, cross, dot, exp, float, length, max, mix, normalize, pow, reflect, sin, smoothstep, sqrt, square, texture3D, uniform, uv, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { turnHue } from '../render/colour';
import { Feedback, afterglow } from '../render/feedback';
import { SWIRL2_ROUND, grain, swirl2 } from '../render/noise';
import type { Node } from '../render/tsl';
import { Notes } from './notes';
import type { Scene, SceneFactory } from './scene';
import { Block, SKIN, TANK, Wax, hotness, type Warmth } from './wax';

const smooth = (x: number): number => x * x * (3 - 2 * x);

/**
 * A lava lamp as wide as the view. The music is its heat: each part of the floor warms to its own pitch, a kick knocks
 * the pool from below, and a drop boils it. The wax is a real simulation (see wax.ts), turned into a block of small
 * cubes every frame, and light from below is carried up through that block, so blobs glow through and cast shadows.
 */
export const createLava: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const steps = quality === 'high' ? 46 : 30;
  const scale = quality === 'high' ? 0.8 : 0.6;
  const wax = new Wax(quality === 'high' ? 420 : 280);
  const block = new Block(quality === 'high' ? 0.046 : 0.058);
  const solid = new Data3DTexture(block.data, block.across, block.up, block.deep);
  solid.format = RGBAFormat;
  solid.type = HalfFloatType;
  solid.minFilter = solid.magFilter = LinearFilter;
  solid.wrapS = solid.wrapT = solid.wrapR = ClampToEdgeWrapping;

  const canvas = new Feedback();
  const eye = uniform(new Vector3(0, 0, 3.4));
  const jitter = uniform(new Vector2());
  const fresh = uniform(1);
  const seed = uniform(0);
  const hue = uniform(0);
  const surge = uniform(0);
  /** The singer's blob, where it is and how large, and how brightly the light in it burns. */
  const singer = uniform(new Vector4(0, -1, 0, 0));
  const burning = uniform(0);

  const size = vec3(Block.half.x * 2, Block.half.y * 2, Block.half.z * 2);
  /** What is at a place in the lamp. A snare shakes the wax like jelly, in short waves to the left and right. */
  const look = (p: Node): Node => {
    const at = vec3(p);
    const shaken = at.add(vec3(sin(at.y.mul(15).add(at.z.mul(4))).mul(u.snare).mul(u.motion).mul(0.055), 0, 0));
    return (texture3D(solid, shaken.div(size).add(0.5)) as Node).level(0);
  };

  const draw = new NodeMaterial();
  draw.fragmentNode = Fn(() => {
    const p = uv().add(jitter).sub(0.5).mul(vec2(u.aspect, -1)).mul(2).toVar();
    const forward = normalize(eye.negate()).toVar();
    const right = normalize(cross(vec3(0, 1, 0), forward)).toVar();
    const up = cross(forward, right);
    const ray = normalize(right.mul(p.x).add(up.mul(p.y)).add(forward.mul(2.95))).toVar();

    // The glass is an oval seen from above. Outside it is a dark room.
    const round = vec2(1 / TANK.wide, 1 / TANK.deep);
    const o = eye.xz.mul(round).toVar();
    const d = ray.xz.mul(round).toVar();
    const dd = dot(d, d).toVar();
    const od = dot(o, d).toVar();
    const inside = od.mul(od).sub(dd.mul(dot(o, o).sub(1))).toVar();
    const colour = u.palette(exp(abs(p.x).sub(2.05).max(0).mul(-3)).mul(0.1).add(0.02)).mul(u.level.mul(0.2).add(0.3)).toVar();

    If(inside.greaterThan(0), () => {
      const near = od.negate().sub(sqrt(inside)).div(dd);
      const at = eye.add(ray.mul(near)).toVar();
      const glass = normalize(vec3(at.x.mul(round.x).mul(round.x), 0, at.z.mul(round.y).mul(round.y))).toVar();
      // Bent on the way in, as by water.
      const facing = max(dot(glass, ray.negate()), 0).toVar();
      const ratio = 0.76;
      const way = normalize(ray.mul(ratio).add(glass.mul(facing.mul(ratio).sub(sqrt(float(1).sub(square(facing).oneMinus().mul(ratio * ratio))))))).toVar();
      const o2 = at.xz.mul(round).toVar();
      const d2 = way.xz.mul(round).toVar();
      const far = dot(o2, d2).mul(-2).div(max(dot(d2, d2), 1e-5)).toVar();
      const stride = far.div(steps).toVar();
      const t = stride.mul(grain(uv().mul(u.resolution), seed)).toVar();
      const before = float(0).toVar();
      /** The most of it that was met on the way, and where: for rays that only just miss. */
      const closest = float(0).toVar();
      const nearest = float(0).toVar();
      const cover = float(1).toVar();
      const glow = float(0).toVar();
      const lifted = float(0).toVar();
      const hit = float(0).toVar();
      const q = vec3(at).toVar();
      Loop(steps, () => {
        q.assign(at.add(way.mul(t)));
        const here = look(q).toVar();
        If(here.x.greaterThan(SKIN), () => {
          // Between the last look and this one: a straight-line guess, then one correction.
          const rise = max(here.x.sub(before), 1e-3).toVar();
          t.subAssign(here.x.sub(SKIN).div(rise).clamp(0, 1).mul(stride));
          const again = look(at.add(way.mul(t))).x.sub(SKIN);
          t.subAssign(again.div(rise).clamp(-0.5, 0.5).mul(stride));
          q.assign(at.add(way.mul(t)));
          hit.assign(1);
          Break();
        });
        before.assign(here.x);
        If(before.greaterThan(closest), () => { closest.assign(before); nearest.assign(t); });
        // The liquid itself is faintly cloudy, so shafts of light show in it.
        const lit = here.z.mul(exp(q.y.add(1).mul(-0.75))).mul(stride).toVar();
        glow.addAssign(lit);
        lifted.addAssign(lit.mul(q.y));
        t.addAssign(stride);
        If(t.greaterThan(far), () => { Break(); });
      });
      // An outline is where a ray grazes. Look more closely there, between the steps, and let the last thin part fade
      // instead of ending in a stair.
      If(hit.lessThan(0.5).and(closest.greaterThan(float(SKIN).mul(0.55))), () => {
        for (const part of [0.5, -0.5, 0.25, -0.25]) {
          const there = nearest.add(stride.mul(part)).toVar();
          const more = look(at.add(way.mul(there))).x.toVar();
          If(more.greaterThan(closest), () => { closest.assign(more); nearest.assign(there); });
        }
        cover.assign(smoothstep(float(SKIN).mul(0.84), float(SKIN), closest));
        If(cover.greaterThan(0), () => { hit.assign(1); t.assign(nearest); q.assign(at.add(way.mul(t))); });
      });
      const lamp = u.heardSoftly(0.07, 0.03).mul(0.45).add(0.5).add(surge.mul(0.2)).toVar();
      const climb = q.y.add(1).mul(0.5).clamp(0, 1).toVar();
      const inner = turnHue(u.palette(0.9), 0.3).toVar();

      // The far wall, for whatever the ray did not run into.
      const drift = swirl2(vec2(q.x, q.y).mul(0.8), u.clock.hand(0.05, SWIRL2_ROUND)).x.mul(0.05).toVar();
      const wall = turnHue(u.palette(climb.oneMinus().mul(0.24).add(0.14).add(drift)), hue.mul(0.6)).mul(climb.oneMinus().mul(0.85).add(0.12)).mul(look(q).z.mul(0.8).add(0.2)).toVar();
      const seen = wall.mul(lamp).mul(0.55).toVar();

      If(hit.greaterThan(0.5), () => {
        const e = 0.065;
        const slope = (v: Node): Node => look(q.add(v)).x.sub(look(q.sub(v)).x);
        const n = vec3(slope(vec3(e, 0, 0)), slope(vec3(0, e, 0)), slope(vec3(0, 0, e))).negate().toVar();
        n.divAssign(max(sqrt(dot(n, n)), 1e-5));
        // The sound climbs the wax as fine rings, high notes the finest.
        const age = climb.mul(1.1).toVar();
        const rings = sin(q.y.mul(46).sub(u.flow.angle(5)).add(q.x.mul(3))).mul(u.heard(0.62, age))
          .add(sin(q.y.mul(21).sub(u.flow.angle(3)).sub(q.x.mul(4))).mul(u.heard(0.3, age)));
        n.assign(normalize(n.add(vec3(0, rings.mul(0.05).mul(u.motion), 0))));
        const skin = look(q.sub(n.mul(0.05))).toVar();
        const warm = skin.y.toVar();
        const sung = smoothstep(0.25, 0.75, skin.w).toVar();
        const under = look(q.add(n.mul(0.08)).sub(vec3(0, 0.05, 0))).z.toVar();
        // How much wax the light has to come through: thin necks and rims are lit right through.
        const thick = look(q.sub(n.mul(0.2))).x.add(look(q.sub(n.mul(0.1)).sub(vec3(0, 0.24, 0))).x).toVar();
        const through = exp(thick.mul(-2.1)).toVar();
        const facingEye = dot(n, way.negate()).max(0).toVar();
        const wrap = square(n.y.mul(-0.5).add(0.5)).toVar();
        const tone = mix(float(0.42), float(0.74), smoothstep(0.15, 0.95, warm)).toVar();
        const body = turnHue(u.palette(tone), hue.mul(-0.5)).toVar();
        const c = body.mul(wrap.mul(under).mul(2.6).add(through.mul(under.mul(1.2).add(0.4))).add(0.09)).mul(exp(climb.mul(-0.9)).mul(0.8).add(0.35)).mul(lamp).toVar();
        // Each blob carries the sound that was playing when the light set out from the floor.
        const voice = u.heardSoftly(sin(q.x.mul(1.7).add(q.y).add(u.clock.angle(0.1))).mul(0.3).add(0.35), age);
        c.addAssign(turnHue(u.palette(tone.add(0.12)), hue.mul(-0.5)).mul(square(voice)).mul(square(warm)).mul(0.4));
        // The singer's wax is like the rest, but a light burns inside it: brightest where one looks deepest into it.
        // That light also falls on whatever wax is near.
        const toward = singer.xyz.sub(q).toVar();
        const away = length(toward).toVar();
        const falls = dot(n, toward.div(max(away, 0.02))).mul(0.5).add(0.5);
        c.addAssign(inner.mul(falls).mul(exp(away.sub(singer.w).max(0).mul(-4.5))).mul(burning).mul(0.8));
        const own = mix(u.palette(0.62), inner, square(facingEye)).mul(square(facingEye).mul(1.05).add(0.35)).mul(burning.mul(0.6).add(0.55));
        c.assign(mix(c, own, sung.mul(0.92)));
        const rim = pow(dot(n, way.negate()).max(0).oneMinus().max(0), 3).toVar();
        c.addAssign(u.palette(0.62).mul(rim).mul(under.mul(0.5).add(0.12)).mul(lamp));
        const bounced = reflect(way, n).toVar();
        c.addAssign(u.palette(0.97).mul(pow(max(dot(bounced, normalize(vec3(0.15, -0.9, 0.45))), 0), 26)).mul(under).mul(0.5));
        c.addAssign(u.palette(0.99).mul(pow(max(dot(bounced, normalize(vec3(-0.4, 0.55, 0.75))), 0), 70)).mul(0.5));
        seen.assign(mix(seen, c, cover));
      });
      const haze = turnHue(u.palette(float(0.36).sub(lifted.div(max(glow, 1e-3)).mul(0.12))), hue.mul(0.6)).mul(glow).mul(lamp);
      seen.assign(seen.mul(exp(t.mul(-0.35))).add(haze.mul(0.95)));
      // The liquid round the singer glows with it, unless wax stands in between.
      const beside = dot(singer.xyz.sub(at), way).clamp(0, t).toVar();
      const off = length(at.add(way.mul(beside)).sub(singer.xyz)).sub(singer.w).max(0);
      seen.addAssign(inner.mul(exp(off.mul(-6.5))).mul(burning).mul(0.2));
      // The bulb under the floor.
      seen.addAssign(u.palette(0.9).mul(exp(q.y.add(1.02).max(0).mul(-7))).mul(lamp).mul(0.5));
      seen.mulAssign(pow(facing.oneMinus().max(0), 2.2).mul(0.75).oneMinus());
      colour.assign(seen);
    });
    return vec4(mix(canvas.picture.sample(uv()).rgb, colour.clamp(0, 8), fresh), 1);
  })() as Node;
  const quad = new QuadMesh(draw);

  const warmth: Warmth = { heat: (x) => 0.36 + 0.75 * loud(Math.abs(x) * 12) + 0.25 * drive, kick: 0, boil: 0, pace: 1 };
  /** How loud each pitch has been lately. Low notes heat the middle of the floor, high notes the ends. */
  const across = new Float32Array(16);
  const loud = (at: number): number => {
    const i = Math.min(14, Math.floor(at));
    return across[i] + (across[i + 1] - across[i]) * Math.min(1, at - i);
  };
  /** What the singer has: one large blob that rides up and down on the tune, and a small one let go with each note. */
  const song = Array.from({ length: 6 }, () => ({ x: 0, y: -1, z: 0.34, r: 0, vx: 0 }));
  const notes = new Notes();
  let given = 0;
  let drive = 0;
  let sway = 0;
  let frame = 0;
  let [columns, rows] = [2, 2];
  let first = true;

  return {
    name: 'lava',
    get output() { return canvas.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      const calm = u.motion.value;
      const ease = 1 - Math.exp(-m.dt / 0.5);
      for (let i = 0; i < across.length; i++) across[i] += (m.spectrum[i * 4] - across[i]) * ease;
      drive = m.intensity;
      warmth.kick = m.kick * (0.3 + 0.7 * m.intensity) * calm;
      warmth.boil = m.drop * calm;
      warmth.pace = (0.75 + 0.7 * m.intensity + 1.3 * m.drop) * (0.5 + 0.5 * calm);
      surge.value += (m.drop - surge.value) * (1 - Math.exp(-m.dt / 0.25));
      wax.step(m.dt, warmth);
      // The pool swells where the floor is hottest, jumps a little with each kick, and throws up columns at a drop.
      const time = u.clock.now;
      // One after the other, and never quite in the same places.
      const spouts = [-1.05, 0.12, 1.15].map((x, i) => [
        x + 0.35 * Math.sin(time * 0.37 + i * 2.1),
        1.45 * smooth(Math.min(1, Math.max(0, surge.value * 1.7 - 0.3))) * (1 - 0.22 * ((i * 2) % 3)) * calm,
      ]);
      const [voice, ...beads] = song;
      const quick = 1 - Math.exp(-m.dt / 0.09);
      const loudness = Math.min(1, m.lead * 1.4);
      if (voice.r < 0.03) voice.y = -0.8; // it comes up out of the pool
      voice.x = 0.75 * Math.sin(time * 0.17);
      voice.y += (-0.62 + 1.3 * m.pitch - voice.y) * (loudness > 0.1 ? quick : quick * 0.1);
      voice.r += ((loudness > 0.06 ? 0.1 + 0.15 * loudness + 0.05 * m.note * calm : 0) - voice.r) * quick;
      if (notes.hear(m)) {
        const bead = beads[given++ % beads.length];
        Object.assign(bead, { x: voice.x, y: voice.y, r: 0.1 * notes.strength, vx: (given % 2 ? 1 : -1) * (0.55 + 0.25 * m.pitch) * calm });
      }
      for (const bead of beads) {
        bead.x += bead.vx * m.dt;
        bead.vx *= Math.exp(-m.dt / 0.7);
        bead.y += 0.24 * m.dt;
        bead.r *= Math.exp(-m.dt / 0.9);
      }
      singer.value.set(voice.x, voice.y, voice.z, voice.r);
      // Each note is a pulse of that light, which swells and sinks and never jumps.
      const wanted = loudness * (0.62 + 0.5 * m.note * calm);
      burning.value += (wanted - burning.value) * (1 - Math.exp(-m.dt / 0.12));
      // A snare makes the pool stand up in small points.
      const crisp = 0.085 * m.snare * calm;
      block.fill(wax, (x, z) => {
        const lean = 0.05 * Math.sin(x * 2.3 + time * 0.31) * Math.cos(z * 3 - time * 0.23 + x);
        const hot = Math.max(0, hotness(x + 0.12 * Math.sin(z * 3 + time), wax.time));
        let thrown = 0;
        for (const [at, tall] of spouts) thrown = Math.max(thrown, tall * Math.exp(-((x - at) ** 2 + z * z) / 0.045));
        return 0.13 + lean + 0.1 * loud(Math.abs(x) * 6) + 0.1 * m.kick * calm * hot + thrown
          + crisp * Math.sin(x * 21) * Math.cos(z * 17);
      }, song);
      solid.needsUpdate = true;

      hue.value = 0.5 * Math.sin(u.clock.now * 0.05) + 0.65 * surge.value;
      sway += m.dt * 0.11 * calm;
      eye.value.set(Math.sin(sway) * 0.42, Math.sin(sway * 0.7) * 0.16, 3.4 - 0.12 * m.intensity);
      frame = (frame + 1) % 8;
      seed.value = frame;
      jitter.value.set((((frame * 5) % 8) / 8 - 0.5) / columns, (((frame * 3) % 8) / 8 - 0.5) / rows);
      fresh.value = first ? 1 : afterglow(m.dt, 0.035);
      first = false;
      canvas.advance(renderer, () => quad.render(renderer));
    },
    restart() {
      first = true;
    },
    resize(w: number, h: number) {
      const size = canvas.fit(w, h, Math.round(h * scale));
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
