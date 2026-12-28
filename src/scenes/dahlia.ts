import { BufferAttribute, BufferGeometry, DoubleSide, HalfFloatType, InstancedMesh, LatheGeometry, Mesh, MeshBasicNodeMaterial, PerspectiveCamera, RenderTarget, Scene as Graph, Vector2, type WebGPURenderer } from 'three/webgpu';
import { Fn, abs, cameraPosition, cos, cross, dot, exp, float, fract, instanceIndex, length, max, mix, normalize, positionGeometry, pow, screenUV, select, sin, smoothstep, sqrt, square, uniform, varying, vec3 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import { turnHue } from '../render/colour';
import type { Node } from '../render/tsl';
import type { Scene, SceneFactory } from './scene';

const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const TAU = Math.PI * 2;
const RADIUS = 3.2;
const DOME = 1.15;

/** A flat grid: x runs -1..1 across a petal, y runs 0..1 from base to tip. */
function petalGrid(across: number, along: number): BufferGeometry {
  const points: number[] = [];
  const faces: number[] = [];
  for (let j = 0; j <= along; j++) for (let i = 0; i <= across; i++) points.push((i / across) * 2 - 1, j / along, 0);
  for (let j = 0; j < along; j++) {
    for (let i = 0; i < across; i++) {
      const a = j * (across + 1) + i;
      const b = a + across + 1;
      faces.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
  g.setIndex(faces);
  return g;
}

/**
 * A flower that never stops growing: petals are born at the centre in golden-angle order and
 * drift to the rim. Sound makes the same journey, so every beat is a ripple.
 */
export const createDahlia: SceneFactory = ({ uniforms: u, quality }): Scene => {
  const count = quality === 'high' ? 1300 : 900;
  const newest = uniform(0); // angle of the youngest petal
  const growing = uniform(0); // how far the next one has come, 0..1
  const open = uniform(0.3);

  const age = float(instanceIndex).add(growing).div(count);
  const out = sqrt(age);
  const angle = fract(newest.sub(float(instanceIndex).mul(GOLDEN)).div(TAU)).mul(TAU);
  const chance = fract(angle.mul(13.37));

  // Every petal that moves shows a bright tip against a dark base, so quick movement flickers.
  const kick = u.heardSoftly(float(0.05), out.mul(0.95));
  const voice = u.heardSoftly(chance.mul(0.7).add(0.2), out.mul(0.6));
  const swing = kick.mul(0.22);

  // The singer is a ring of petals that lift a little and change colour: near the heart for a high tune, out at the rim for
  // a low one, and broader the more strongly it is sung. Each note sends a thinner ring outward from there.
  const sungAt = uniform(0.5);
  const sungBy = uniform(0);
  /** Where the ring let go by the last note has got to, and how much of it is left. */
  const shed = uniform(new Vector2(2, 0));
  const raised = exp(square(out.sub(sungAt).div(sungBy.mul(0.05).add(0.035).mul(sungAt.mul(-0.55).add(1.15)))).negate()).mul(sungBy);
  const singing = raised.add(exp(square(out.sub(shed.x).div(0.03)).negate()).mul(shed.y)).min(1.2);

  // A snare turns the rings of the flower against each other by a little, and back. Each petal keeps its slant, so that
  // the light on it stays as it is.
  const turned = angle.add(sin(out.mul(26)).mul(u.snare).mul(u.motion).mul(0.075));
  const radial = vec3(cos(turned), 0, sin(turned));
  const sideways = vec3(sin(turned).negate(), 0, cos(turned));
  // From a closed bud at the heart to flat petals at the rim.
  const lift = mix(2.7, 0.08, smoothstep(0, 1, pow(out, mix(2.4, 0.58, open)))).add(swing.mul(out.add(0.25)).mul(u.motion)).add(raised.mul(u.motion).mul(0.2));
  const alongDirection = radial.mul(cos(lift)).add(vec3(0, 1, 0).mul(sin(lift)));
  const faceDirection = vec3(0, 1, 0).mul(cos(lift)).sub(radial.mul(sin(lift)));
  const base = radial.mul(out.mul(RADIUS)).add(vec3(0, 1, 0).mul(float(1).sub(out.mul(out)).mul(DOME)));
  const size = mix(0.4, 1.35, smoothstep(0, 0.7, out)).mul(kick.mul(0.08).add(voice.mul(0.06)).add(0.92)).mul(smoothstep(0, 0.02, age)).mul(raised.mul(0.14).add(1));

  const petal = (s: Node, t: Node): Node => {
    // Broad toward the end, then rounding quickly to a small point.
    const width = sqrt(t.max(0)).mul(sqrt(float(1).sub(pow(t.clamp(0, 1), 5)))).mul(0.3);
    const curl = t.mul(t).mul(mix(-0.12, 0.34, open)).sub(t.mul(0.05));
    const cup = s.mul(s).mul(width).mul(mix(1.3, 0.85, open));
    const crease = float(1).sub(abs(s)).mul(-0.02);
    return base
      .add(alongDirection.mul(t.mul(size)))
      .add(sideways.mul(s.mul(width).mul(size)))
      .add(faceDirection.mul(cup.sub(curl).add(crease).mul(size)));
  };

  // Not positionLocal, which holds the finished position by the time a varying reads it.
  const s = positionGeometry.x;
  const t = positionGeometry.y;
  const place = petal(s, t);
  const e = 0.04;
  const facing = cross(petal(s, t.add(e)).sub(petal(s, t.sub(e))), petal(s.add(e), t).sub(petal(s.sub(e), t)));

  const material = new MeshBasicNodeMaterial({ side: DoubleSide });
  material.positionNode = place;
  const vNormal = varying(facing);
  const vPlace = varying(place);
  // Multisampling reads slightly past a triangle's edge, so clamp anything raised to a power.
  const vAlong = varying(t).clamp(0, 1);
  const vAcross = varying(s).clamp(-1, 1);
  const vOut = varying(out).clamp(0, 1);
  const vKick = varying(kick).clamp(0, 1);
  const vVoice = varying(voice).clamp(0, 1);
  const vChance = varying(chance);
  const vSinging = varying(singing).clamp(0, 1.2);

  material.colorNode = Fn(() => {
    const view = normalize(cameraPosition.sub(vPlace)).toVar();
    const raw = normalize(vNormal);
    const n = select(dot(raw, view).lessThan(0), raw.negate(), raw).toVar();
    const key = normalize(vec3(sin(u.clock.angle(0.13)).mul(0.8), 0.75, cos(u.clock.angle(0.13)).mul(0.8)));
    const facingKey = dot(n, key);
    const diffuse = smoothstep(-0.35, 1, facingKey);
    const through = pow(max(dot(view.negate(), key), 0), 2).mul(0.35).add(smoothstep(0.1, -0.8, facingKey).mul(0.18));
    const gloss = pow(max(dot(n, normalize(key.add(view))), 0), 42);
    const edge = pow(float(1).sub(max(dot(n, view), 0)), 3);
    // Little light reaches the base of a petal, or the heart of the flower.
    const shade = pow(vAlong, 3.4).mul(0.97).add(0.03).mul(smoothstep(0, 0.3, vOut).mul(0.4).add(0.6)).toVar();
    const rim = smoothstep(0.72, 1, abs(vAcross).max(vAlong.mul(1.02))).mul(vAlong);
    const veins = sin(vAcross.mul(16).add(vAlong.mul(3))).mul(0.5).add(0.5).mul(0.07);

    const tone = pow(vAlong, 2.5).mul(0.4).add(vOut.mul(0.1)).add(vChance.mul(0.1)).add(0.17).sub(veins);
    const colour = u.palette(tone).mul(pow(diffuse, 1.8).mul(1.75).add(0.09)).mul(shade).toVar();
    colour.addAssign(u.palette(tone.add(0.18)).mul(through).mul(shade));
    colour.addAssign(u.palette(0.92).mul(gloss.mul(0.5).add(edge.mul(0.1))).mul(shade));
    colour.addAssign(u.palette(0.8).mul(rim).mul(diffuse.mul(0.3).add(0.05)));
    // The ripple itself: light gathered at the tips as it passes.
    const tip = smoothstep(0.35, 1, vAlong);
    colour.addAssign(u.palette(0.74).mul(pow(vKick, 3)).mul(tip).mul(u.intensity.mul(0.9).add(0.25)));
    colour.addAssign(u.palette(0.9).mul(pow(vVoice, 4)).mul(pow(vAlong, 5)).mul(1.4));
    // The singer's petals change their hue and not their brightness: a ring that lit up as it moved would flash.
    const usual = colour.mul(u.intensity.mul(0.45).add(0.55)).toVar();
    const light = vec3(0.2126, 0.7152, 0.0722);
    const turned = turnHue(usual, 2.1).toVar();
    const song = turned.mul(dot(usual, light).div(max(dot(turned, light), 1e-3)).min(2)).toVar();
    return mix(usual, song, smoothstep(0.05, 0.6, vSinging).mul(0.92));
  })();

  const mesh = new InstancedMesh(petalGrid(6, 9), material, count);
  mesh.frustumCulled = false;
  const graph = new Graph();
  const glowAt = length(screenUV.sub(0.5));
  graph.backgroundNode = u.palette(smoothstep(0.8, 0.1, glowAt).mul(0.16)).mul(u.level.mul(0.4).add(0.6));
  // A dark heart under the petals, so the background never shows between them.
  const profile = Array.from({ length: 20 }, (_, i) => new Vector2((i / 19) * RADIUS, (1 - (i / 19) ** 2) * DOME - 0.03));
  const heart = new Mesh(new LatheGeometry(profile, 48), new MeshBasicNodeMaterial({ side: DoubleSide }));
  (heart.material as MeshBasicNodeMaterial).colorNode = u.palette(0.1).mul(0.5);
  graph.add(mesh, heart);
  const camera = new PerspectiveCamera(42, 1, 0.1, 40);
  const target = new RenderTarget(2, 2, { type: HalfFloatType, samples: 4 });
  let grown = 0;
  let orbit = 0;
  let lastFlow: number | null = null;
  let started = false;
  let lastNote = 0;
  let since = 9;

  return {
    name: 'dahlia',
    output: target.texture,
    update(m: MusicState, renderer: WebGPURenderer) {
      grown += Math.min(Math.max(0, m.flow - (lastFlow ?? m.flow)) * 24, m.dt * 8); // any faster and passing petals flicker
      lastFlow = m.flow;
      newest.value = (Math.floor(grown) * GOLDEN) % TAU;
      growing.value = grown % 1;
      const wanted = Math.min(0.8, 0.05 + 0.85 * m.intensity + 0.3 * m.drop); // fully flat, every petal would glare
      open.value += (wanted - open.value) * (started ? 1 - Math.exp(-m.dt / 0.8) : 1);
      started = true;

      const calm = u.motion.value;
      const follow = 1 - Math.exp(-m.dt / 0.4);
      sungAt.value += (0.64 - 0.47 * m.pitch - sungAt.value) * follow;
      sungBy.value += (Math.min(1, m.lead * 1.35) - sungBy.value) * follow;
      since += m.dt;
      if (m.note > lastNote + 0.2 && since > 0.45) {
        since = 0;
        shed.value.set(sungAt.value, 0.6 * Math.min(1, m.lead * 1.35));
      }
      lastNote = m.note;
      shed.value.x = Math.min(2, shed.value.x + m.dt * 0.7);
      shed.value.y *= Math.exp(-m.dt / 0.35);
      orbit += m.dt * (0.05 + 0.09 * m.intensity) * calm;
      const tilt = 0.62 + Math.sin(orbit * 1.3) * 0.28;
      const distance = 6.3 - 1.1 * m.intensity + 0.9 * m.drop - 0.1 * m.beatPulse * calm;
      camera.position.set(Math.sin(orbit) * Math.sin(tilt) * distance, 0.7 + Math.cos(tilt) * distance, Math.cos(orbit) * Math.sin(tilt) * distance);
      camera.up.set(Math.sin(orbit * 0.6), 1, 0);
      camera.lookAt(0, 0.7, 0);

      renderer.setRenderTarget(target);
      renderer.render(graph, camera);
      renderer.setRenderTarget(null);
    },
    resize(width: number, height: number) {
      target.setSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    },
    dispose() {
      target.dispose();
      material.dispose();
      mesh.geometry.dispose();
      mesh.dispose();
      graph.backgroundNode?.dispose(); // three.js does not free this with the rest
      heart.geometry.dispose();
      (heart.material as MeshBasicNodeMaterial).dispose();
    },
  };
};
