import { NodeMaterial, QuadMesh, Vector2, Vector3, type WebGPURenderer } from 'three/webgpu';
import { Break, Fn, If, Loop, abs, atan, cos, cross, dot, exp, float, length, max, mix, normalize, pow, reflect, sin, smoothstep, square, uniform, uv, vec2, vec3, vec4 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { turnHue } from '../render/colour';
import { Feedback, afterglow } from '../render/feedback';
import type { Node } from '../render/tsl';
import type { Scene, SceneFactory } from './scene';

const MAGNETS = 3;
const TOP = 1.35;
/** The tallest that the spire of the singer can stand on top of that. */
const SPIRE = 1.15;

/**
 * Ferrofluid: black liquid iron over magnets nobody can see. The stronger the field, the taller the spikes, and
 * each ring of spikes stands as high as a pitch was loud a moment ago. All its colour is the lights it reflects.
 */
export const createFerro: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const steps = quality === 'high' ? 130 : 84;
  const scale = quality === 'high' ? 0.75 : 0.5;
  const canvas = new Feedback();
  const eye = uniform(new Vector3(0, 2, 5));
  /** Where each magnet is on the plate, and how strong. */
  const magnets = Array.from({ length: MAGNETS }, () => uniform(new Vector3()));
  /** A magnet of the singer's own: where it is, and how tall a spire it draws up. */
  const singer = uniform(new Vector3());
  /** How slender it is: a low note draws up a broad hill, a high one a needle. */
  const sharp = uniform(8);
  /** Seconds since the last note, and how strong it was. */
  const noted = uniform(new Vector2(9, 0));
  const lattice = uniform(new Vector2(1, 0));
  const jitter = uniform(new Vector2());
  const fresh = uniform(1);

  const height = Fn(([place]: Node[]) => {
    const p = vec2(place).toVar();
    // A snare makes the whole surface shudder sideways in fine zigzags, which bends every spike.
    p.addAssign(vec2(sin(p.y.mul(13)), sin(p.x.mul(13).add(1))).mul(u.snare).mul(u.motion).mul(0.075));
    const field = float(0).toVar();
    for (const magnet of magnets as Node[]) {
      const d = p.sub(magnet.xy);
      field.addAssign(exp(dot(d, d).mul(-0.62)).mul(magnet.z));
    }
    const r = length(p).toVar();
    // Three sets of waves crossing at sixty degrees make the honeycomb that real spikes settle into.
    const q = vec2(p.x.mul(lattice.x).sub(p.y.mul(lattice.y)), p.x.mul(lattice.y).add(p.y.mul(lattice.x))).mul(field.mul(1.5).add(15)).toVar();
    const comb = cos(q.x).add(cos(q.x.mul(0.5).add(q.y.mul(0.866)))).add(cos(q.x.mul(-0.5).add(q.y.mul(0.866)))).add(1.5).div(4.5).clamp(0, 1).toVar();
    const loud = u.heardSoftly(r.mul(0.27).min(1), r.mul(0.2)).mul(0.6).add(u.heard(r.mul(0.27).min(1), r.mul(0.2)).mul(0.25)).toVar();
    const spikes = pow(comb, 1.7).mul(field).mul(loud.mul(0.95).add(0.16));
    const ripple = sin(r.mul(9).sub(u.clock.angle(3))).mul(0.012).mul(u.heardSoftly(0.08, r.mul(0.25))).mul(smoothstep(0.6, 2, r));
    // However strong the field, the liquid runs out before the spikes reach the ceiling.
    const all = field.mul(0.26).add(spikes).add(ripple).toVar();
    // The voice draws up one smooth spire, ringed like something turned on a lathe, and each note runs out from it.
    const from = p.sub(singer.xy).toVar();
    const off = length(from).toVar();
    const cone = exp(off.mul(off).mul(sharp.negate())).mul(0.72).add(exp(off.mul(-3.4)).mul(0.28)).mul(singer.z).toVar();
    const ring = exp(square(off.sub(noted.x.mul(1.9)).div(0.085)).negate()).mul(noted.y).mul(exp(noted.x.mul(-1.7))).mul(0.24);
    return all.div(all.max(0).div(TOP).add(1)).add(cone).add(ring);
  });

  /** A dark studio: a wide lamp above, and tall coloured ones around, each lit by its own pitch. */
  const studio = (d: Node): Node => {
    const around = atan(d.x, d.z);
    const light = u.palette(0.05).mul(smoothstep(-0.3, 0.8, d.y)).mul(0.5).toVar();
    // A wide wash of colour that turns with the direction, so that no side of a spike is ever quite black.
    light.addAssign(u.palette(sin(around).mul(0.2).add(d.y.mul(0.3)).add(0.42)).mul(smoothstep(-0.2, 0.5, d.y)).mul(u.level.mul(0.16).add(0.13)));
    light.addAssign(u.palette(0.93).mul(smoothstep(0.9, 0.99, d.y)).mul(u.level.mul(0.5).add(0.9)));
    [[0.4, 0.34, 0.06, 0.32], [2.3, 0.22, 0.3, 0.62], [-1.5, 0.3, 0.55, 0.46], [-2.8, 0.16, 0.8, 0.8]].forEach(([angle, wide, pitch, tone]) => {
      const off = abs(atan(sin(around.sub(angle)), cos(around.sub(angle))));
      const box = smoothstep(wide, wide * 0.6, off).mul(smoothstep(0.02, 0.12, d.y)).mul(smoothstep(0.75, 0.6, d.y));
      light.addAssign(u.palette(tone).mul(box).mul(u.heardSoftly(pitch, 0).mul(1.5).add(0.3)));
    });
    // A thin line of light at the horizon draws the edges of the spikes.
    light.addAssign(u.palette(0.55).mul(exp(abs(d.y.sub(0.03)).mul(-34))).mul(0.5));
    return light;
  };

  const draw = new NodeMaterial();
  draw.fragmentNode = Fn(() => {
    const p = uv().add(jitter).sub(0.5).mul(vec2(u.aspect, -1)).mul(2).toVar();
    const forward = normalize(vec3(0, 0.32, 0).sub(eye)).toVar();
    const right = normalize(cross(vec3(0, 1, 0), forward)).toVar();
    const up = cross(forward, right);
    const ray = normalize(right.mul(p.x).add(up.mul(p.y)).add(forward.mul(2.1))).toVar();

    const back = u.palette(exp(abs(ray.y.add(0.02)).mul(-6)).mul(0.22).add(0.02)).mul(u.heardSoftly(0.06, 0.05).mul(0.5).add(0.35)).toVar();
    const colour = vec3(back).toVar();
    If(ray.y.lessThan(-0.001), () => {
      const t = max(float(TOP + SPIRE).sub(eye.y).div(ray.y), 0).toVar();
      const floor = eye.y.negate().div(ray.y).toVar();
      const over = float(0).toVar();
      Loop(steps, () => {
        const at = eye.add(ray.mul(t));
        over.assign(at.y.sub(height(at.xz)));
        If(over.lessThan(t.mul(0.0008)).or(t.greaterThan(floor.add(0.2))), () => { Break(); });
        t.addAssign(max(over.mul(0.24), 0.0015));
      });
      const at = eye.add(ray.mul(t)).toVar();
      const e = t.mul(0.0011).toVar();
      const h = height(at.xz).toVar();
      const n = normalize(vec3(h.sub(height(at.xz.add(vec2(e, 0)))), e, h.sub(height(at.xz.add(vec2(0, e)))))).toVar();
      const bounced = reflect(ray, n).toVar();
      const facing = max(dot(n, ray.negate()), 0).toVar();
      const sheen = pow(facing.oneMinus(), 4).mul(0.75).add(0.25);
      // Between spikes a reflection mostly shows another spike, which is black.
      const valley = smoothstep(-0.75, 0.3, bounced.y).mul(smoothstep(0.02, 0.45, h).mul(0.985).add(0.015));
      const metal = studio(bounced).mul(sheen).mul(valley).mul(3.1).toVar();
      metal.addAssign(u.palette(0.98).mul(pow(max(dot(bounced, normalize(vec3(0.35, 0.85, 0.4))), 0), 90)).mul(1.6));
      const edge = pow(facing.oneMinus(), 2.5).mul(smoothstep(0.05, 0.5, h));
      metal.addAssign(u.palette(h.mul(0.45).add(0.3)).mul(edge).mul(u.heardSoftly(0.12, 0).mul(0.5).add(0.28)));
      // The spire glows with the singer, from its tip down.
      const by = exp(length(at.xz.sub(singer.xy)).mul(-3.6)).toVar();
      metal.addAssign(turnHue(u.palette(at.y.mul(0.3).add(0.5).min(0.95)), -0.5).mul(by).mul(edge.mul(2.2).add(0.16)).mul(singer.z).mul(1.5));
      metal.addAssign(u.palette(0.85).mul(exp(square(length(at.xz.sub(singer.xy)).sub(noted.x.mul(1.9)).div(0.1)).negate())).mul(noted.y).mul(exp(noted.x.mul(-1.9))).mul(sheen).mul(0.8));
      const far = smoothstep(2.4, 6, length(at.xz)).toVar();
      colour.assign(mix(metal, back, far));
    });
    const old = canvas.picture.sample(uv()).rgb;
    return vec4(mix(old, colour.clamp(0, 6), fresh), 1);
  })() as Node;
  const quad = new QuadMesh(draw);
  let wander = 0;
  let orbit = 0;
  let frame = 0;
  let [columns, rows] = [2, 2];
  let first = true;
  const pull = [0, 0, 0];
  let lastNote = 0;

  return {
    name: 'ferro',
    get output() { return canvas.texture; },
    update(m: MusicState, renderer: WebGPURenderer) {
      const calm = u.motion.value;
      wander += m.dt * (0.2 + 0.4 * m.intensity) * calm;
      orbit += m.dt * (0.07 + 0.09 * m.intensity) * calm;
      const heard = [m.bass, m.mid, m.high];
      (magnets as { value: Vector3 }[]).forEach((magnet, i) => {
        // Quick to rise and slow to fall, like something heavy.
        const wanted = 0.45 + 0.85 * heard[i] + (i === 0 ? 0.35 * m.beatPulse * calm + 0.3 * m.drop : 0);
        pull[i] += (wanted - pull[i]) * (1 - Math.exp(-m.dt * (wanted > pull[i] ? 14 : 3.5)));
        const a = wander * (0.7 - i * 0.12) + i * 2.1;
        const r = i === 0 ? 0.25 : 1.25 + 0.35 * Math.sin(wander * 0.8 + i);
        magnet.value.set(Math.cos(a) * r, Math.sin(a) * r, pull[i] * (i === 0 ? 1 : 0.8));
      });
      // In front of the others, where it can be seen; quick enough to follow a tune.
      const side = orbit + 0.55 + 0.3 * Math.sin(wander * 0.5);
      const tall = Math.min(SPIRE, m.lead * (0.5 + 0.7 * m.pitch + 0.25 * m.note)) * (0.4 + 0.6 * calm);
      sharp.value += (3.6 + 12 * m.pitch - sharp.value) * (1 - Math.exp(-m.dt / 0.1));
      singer.value.set(Math.sin(side) * 1.35, Math.cos(side) * 1.35, singer.value.z + (tall - singer.value.z) * (1 - Math.exp(-m.dt / 0.045)));
      noted.value.x = Math.min(9, noted.value.x + m.dt);
      if (m.note > lastNote + 0.2 && noted.value.x > 0.15) noted.value.set(0, m.lead * calm);
      lastNote = m.note;
      lattice.value.set(Math.cos(wander * 0.13), Math.sin(wander * 0.13));
      const far = 3.7 - 0.35 * m.intensity;
      const lift = 0.42 + 0.2 * Math.sin(orbit * 0.9);
      eye.value.set(Math.sin(orbit) * Math.cos(lift) * far, Math.sin(lift) * far + 0.3, Math.cos(orbit) * Math.cos(lift) * far);
      frame = (frame + 1) % 8;
      jitter.value.set((((frame * 5) % 8) / 8 - 0.5) / columns, (((frame * 3) % 8) / 8 - 0.5) / rows);
      fresh.value = first ? 1 : afterglow(m.dt, 0.045);
      first = false;
      canvas.advance(renderer, () => quad.render(renderer));
    },
    resize(w: number, h: number) {
      ({ width: columns, height: rows } = canvas.fit(w, h, Math.round(h * scale)));
    },
    dispose() {
      canvas.dispose();
      draw.dispose();
    },
  };
};
