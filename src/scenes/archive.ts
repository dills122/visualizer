import {
  BoxGeometry, HalfFloatType, InstancedBufferGeometry, InstancedInterleavedBuffer, Mesh,
  NodeMaterial, PerspectiveCamera, RenderTarget, Scene as Graph, Vector3,
} from 'three/webgpu';
import {
  Fn, abs, attribute, cameraPosition, cos, dot, exp, float, fract, length, max, mix,
  mx_noise_float, normalLocal, normalize, positionGeometry, screenUV, select, sin, smoothstep, square,
  uniform, varying, vec2, vec3, vec4,
} from '../render/tsl';
import { packed } from '../render/tubes';
import { flyArchive } from './archive-camera';
import { ArchiveSignals, FLOOR, SIGNAL } from './archive-signals';
import type { SceneFactory } from './scene';
import { Skyline } from './skyline';

const LENS = 0.49;

/** Archive. Fly through the last few bars as they're written into glass. */
export const createArchive: SceneFactory = ({ uniforms: u, quality }) => {
  const graph = new Graph();
  const camera = new PerspectiveCamera(Math.atan(LENS) * 360 / Math.PI, 1, 0.1, 100);
  const target = new RenderTarget(2, 2, { type: HalfFloatType, depthBuffer: false, samples: quality === 'high' ? 4 : 0 });
  const right = uniform(new Vector3());
  const up = uniform(new Vector3());
  const back = uniform(new Vector3());
  const cold = vec3(0.27, 0.65, 1.1);
  const glass = vec3(0.65, 0.86, 1.1);
  const accent = u.palette(0.73);
  const drift = uniform(0);

  // A layer of mist well below the towers, seen through the same moving lens.
  graph.backgroundNode = Fn(() => {
    const p = screenUV.sub(0.5).mul(vec2(u.aspect, -1)).mul(2 * LENS);
    const ray = normalize(right.mul(p.x).add(up.mul(p.y)).sub(back)).toVar();
    const distance = cameraPosition.y.add(3).div(max(0.12, ray.y.negate()));
    const spot = cameraPosition.xz.add(ray.xz.mul(distance)).toVar();
    const centre = exp(dot(spot, spot).mul(-0.0017));
    const age = length(spot).mul(0.06).min(3.8);
    // Carry both sub-bass and higher bass notes out through the mist.
    const bass = max(u.heardSoftly(0.065, age), u.heardSoftly(0.18, age));
    const wind = vec2(sin(drift), cos(drift));
    const cloud = mx_noise_float(spot.mul(0.075).add(wind)).toVar();
    const wisp = mx_noise_float(spot.mul(vec2(0.14, 0.28)).add(cloud).sub(wind)).toVar();
    const mist = cloud.mul(0.34).add(wisp.mul(0.13)).add(0.47).max(0);
    const ripple = vec3(0.01, 0.052, 0.28).mul(square(bass)).mul(centre).mul(mist);
    const light = vec3(0.005, 0.033, 0.235).mul(square(mist)).mul(centre).add(ripple);
    const dusk = vec3(0.0003, 0.0005, 0.004).add(vec3(0.001, 0.003, 0.021).mul(centre));
    // Feather the floor into a bank of backlit fog at the horizon. The shafts
    // stay in the sky as the lens turns, even when looking up from the street.
    const floor = dusk.add(light).add(accent.mul(0.014).mul(centre).mul(mist));
    const horizon = exp(square(ray.y.mul(3.2)).negate());
    const azimuth = dot(ray.xz, vec2(0.86, 0.71)).div(max(length(ray.xz), 0.1));
    const shafts = square(square(cos(azimuth.mul(9).add(sin(azimuth.mul(14))).add(wind.x.mul(0.42)))));
    const glow = u.intensity.mul(0.45).add(u.lead.mul(0.25)).add(0.56);
    const sky = vec3(0.0004, 0.001, 0.011).add(vec3(0.014, 0.055, 0.31).mul(horizon))
      .add(vec3(0.01, 0.031, 0.087).mul(shafts).mul(glow).mul(horizon.mul(0.46).add(0.54)));
    return mix(floor, sky, smoothstep(-0.56, 0.04, ray.y));
  })();

  let skyline = new Skyline();
  const signals = new ArchiveSignals(skyline);
  graph.add(signals.mesh);
  const box = new BoxGeometry();
  const blocks = new InstancedBufferGeometry();
  blocks.setAttribute('position', box.getAttribute('position'));
  blocks.setAttribute('normal', box.getAttribute('normal'));
  blocks.setIndex(box.getIndex());
  const data = packed(blocks, skyline.towers.length * 3, { tower: 4, signal: 4, layer: 4, device: 4, relayLight: 3 }, InstancedInterleavedBuffer);
  const crystal = new NodeMaterial();
  crystal.transparent = true;
  crystal.depthWrite = crystal.depthTest = false;
  const tower = attribute('tower', 'vec4');
  const layer = attribute('layer', 'vec4');
  const device = attribute('device', 'vec4'); // rotation, capacitor level, transmitter strength, opacity
  const powered = varying(device.yzw);
  const relay = varying(attribute('relayLight', 'vec3'));
  const c = cos(device.x), s = sin(device.x);
  const x = positionGeometry.x, z = positionGeometry.z;
  const at = vec3(
    tower.x.add(x.mul(c).sub(z.mul(s)).mul(tower.w)),
    layer.x.add(positionGeometry.y.add(0.5).mul(tower.y)),
    tower.z.add(x.mul(s).add(z.mul(c)).mul(tower.w)),
  );
  crystal.positionNode = at;
  const world = varying(at);
  const face = varying(normalLocal);
  // Turn the surface normal with each processor slab. A narrow reflection follows the viewing angle.
  const normal = vec3(normalLocal.x.mul(c).sub(normalLocal.z.mul(s)), normalLocal.y, normalLocal.x.mul(s).add(normalLocal.z.mul(c)));
  const facing = varying(abs(dot(normal, normalize(cameraPosition.sub(at)))));
  const local = varying(positionGeometry.xz);
  const tall = varying(tower.y.add(layer.x));
  const state = varying(layer.yzw);
  const signal = varying(attribute('signal', 'vec4'));

  crystal.fragmentNode = Fn(() => {
    const [seed, lit, sung, band] = [signal.x, signal.y, signal.z, signal.w];
    const [pulse, lift, plate] = [state.x, state.y, state.z];
    const away = length(cameraPosition.sub(world)).toVar();
    const street = smoothstep(17, 5, cameraPosition.y);
    const fog = smoothstep(1.5, 6, away).mul(smoothstep(55, 20, away));
    const veil = street.mul(smoothstep(8, 32, away));
    const above = smoothstep(0, 6.8, world.y);
    const below = tall.sub(world.y).max(0).toVar();
    // The camera can see the underside of an open roof during the fly-through.
    const roof = abs(face.y);
    const side = abs(face.x);
    const line = max(away.div(u.resolution.y).mul(1.1), 0.009);
    const edge = float(0.5).sub(mix(abs(local.x), abs(local.y), side));
    const rim = smoothstep(line.mul(1.5), 0, edge);
    const hue = mix(accent, u.singer, sung);
    const tint = mix(cold, hue, lit.mul(0.87)).toVar();
    const ice = mix(vec3(0.04, 0.41, 1.18), hue, lit.mul(0.91)).toVar();
    // A bright line and a softer wake travel up inside the glass, reaching the roof as it opens.
    const delta = world.y.sub(tall.mul(pulse));
    const wave = exp(square(delta.mul(3.6)).negate()).add(exp(square(delta.add(0.52).mul(0.85)).negate()).mul(0.44));
    const centre = abs(edge.sub(0.5));
    const spine = exp(square(centre.mul(23)).negate()).add(exp(square(centre.mul(6)).negate()).mul(0.32));

    // The fine seams stay put as the next floor grows. A brighter lip travels with the roof.
    const seam = abs(fract(world.y.div(FLOOR).add(0.5)).sub(0.5));
    const joint = smoothstep(line.mul(1.4), 0, seam).mul(smoothstep(0, 0.15, below));
    const lip = smoothstep(line.mul(2).add(0.026), 0, below);
    const facet = side.mul(0.55).add(0.17).add(seed.mul(0.18)).add(face.z.mul(0.08));
    const glancing = square(facing.oneMinus());
    const inside = exp(below.mul(-0.39)).mul(0.44).add(0.11).mul(facet).mul(glancing.mul(0.75).add(0.77));
    const sides = glass.mul(inside).mul(vec3(0.19, 0.4, 0.97)).add(cold.mul(rim.mul(0.132)));
    const newlySet = exp(below.mul(-0.68)).mul(lit);
    const reflection = exp(square(edge.sub(facing.mul(0.33).add(0.05)).mul(14)).negate()).mul(0.15);
    const shine = lit.mul(0.78).add(0.05).add(band.mul(0.56));
    const rings = joint.mul(newlySet.mul(0.86).add(0.11)).add(lip.mul(1.26)).add(exp(below.mul(-3)).mul(0.55)).add(reflection);
    // Each band's strength lights a column of small inlaid squares, visible through the glass.
    const ticks = smoothstep(0.16, 0.055, abs(seam.sub(0.5))).mul(smoothstep(0.1, 0.044, centre));
    const core = spine.mul(band.mul(0.34).add(0.023).add(lit.mul(0.18))).add(ticks.mul(band.add(lit)).mul(0.52));
    const surge = wave.mul(lit).mul(spine.mul(2.8).add(joint.mul(2.2)).add(0.78));
    // Capacitors hold a bank of illuminated cells. A kick drains them to the foot of the tower.
    const level = world.y.div(tall).sub(powered.x);
    const current = smoothstep(0.015, -0.015, level).mul(smoothstep(0.08, 0.21, edge));
    const charge = vec3(0.055, 0.82, 0.87).mul(current).mul(joint.oneMinus().mul(0.18).add(ticks.mul(0.58))
      .add(exp(square(level.mul(26)).negate()).mul(0.85)));
    // Let a lit trace show through the receiver's glass and catch on the edge of each floor.
    const antenna = cold.mul(powered.y).mul(spine).add(relay.mul(spine.add(joint.mul(0.65)).add(rim.mul(0.68))));
    const walls = sides.add(charge).add(antenna).add(tint.mul(shine).mul(rings)).add(ice.mul(core.add(surge))).mul(above.mul(0.74).add(0.26));
    const inset = float(0.5).sub(max(abs(local.x), abs(local.y)));
    const frame = smoothstep(line.mul(1.3), 0, abs(inset.sub(0.085)));
    const heart = smoothstep(0.24, 0.39, inset);
    const top = mix(cold, glass, glancing.mul(0.77)).mul(seed.mul(0.12).add(0.18)).add(tint.mul(shine).mul(0.24))
      .add(ice.mul(shine.add(lift).add(0.14)).mul(frame.mul(0.88).add(heart.mul(2.3))));
    const shell = mix(walls, top.add(relay.mul(frame.add(heart.mul(0.5)))), roof).add(ice.mul(lift).mul(lip.mul(0.48).add(0.08)));
    const solid = mix(above.mul(0.51).add(0.21).add(rim.mul(0.13)).add(glancing.mul(0.12)), float(0.91), roof);
    const opacity = select(plate.greaterThan(0), smoothstep(0, 0.35, lift), 1);
    const alpha = solid.mul(fog).mul(powered.z).mul(smoothstep(0, 1.4, world.y)).mul(opacity);
    return vec4(mix(shell, vec3(0.011, 0.044, 0.22), veil.mul(0.78)), alpha);
  })();
  const city = new Mesh(blocks, crystal);
  city.frustumCulled = false;
  graph.add(city);

  let time = 0;
  return {
    name: 'archive',
    output: target.texture,
    update(m, renderer) {
      const dt = Math.min(m.dt, 0.1) * u.motion.value;
      // Keep a little drift in silence and ease into the flight with the song.
      const presence = Math.min(1, m.level * 5);
      time += dt * (0.1 + presence * (0.78 + 0.24 * m.intensity + 0.45 * m.drop));
      drift.value = (time * 0.13) % (2 * Math.PI);
      flyArchive(camera, time, u.motion.value);
      camera.updateMatrixWorld();
      camera.matrixWorld.extractBasis(right.value, up.value, back.value);

      skyline.update(m, u.motion.value);
      signals.update(skyline);
      // The towers are disjoint and upright. Order their footprints far to near for the glass.
      const b = back.value;
      skyline.towers.sort((a, c) => (a.x - c.x) * b.x + (a.z - c.z) * b.z);
      let i = 0;
      for (const t of skyline.towers) {
        // Dissolve nearby facades as a unit before they can fill the lens.
        const dx = camera.position.x - t.x, dz = camera.position.z - t.z;
        const height = skyline.height(t) * FLOOR;
        const dy = Math.max(0, camera.position.y - height - t.lift * 1.04);
        const visibility = Math.min(1, (dx * dx + dy * dy + dz * dz - 1.7) / 14);
        if (visibility <= 0) continue;
        // Draw each lifting roof with its shaft, preserving far-to-near blending in one batch.
        const processor = t.kind === 'processor';
        const layers = processor || t.lift > 0.025 ? 3 : 1;
        const slab = processor ? height * 0.29 : layers === 1 ? 0 : t.lift * 0.23;
        const gap = t.lift * 0.52 + (processor ? 0.065 + 0.18 * t.awake : 0);
        const body = height - slab * 2;
        const twist = processor ? (0.73 * t.awake + 0.7 * t.lift) * u.motion.value : 0;
        const ink = SIGNAL[skyline.circuit.channels[t.district]];
        const reflected = Math.min(t.awake, skyline.circuit.energy[t.district]) * (t.kind === 'transmitter' ? 1.25 : 0.24);
        const band = t.band;
        for (let layer = 0; layer < layers; layer++) {
          data.numbers[i++] = t.x;
          data.numbers[i++] = layer ? slab : body;
          data.numbers[i++] = t.z;
          data.numbers[i++] = t.width * (1 - layer * 0.065 * t.lift);
          data.numbers[i++] = t.seed;
          data.numbers[i++] = t.light;
          data.numbers[i++] = Number(t.voice);
          data.numbers[i++] = band;
          data.numbers[i++] = layer ? body + slab * (layer - 1) + layer * gap : 0;
          data.numbers[i++] = t.pulse;
          data.numbers[i++] = t.lift;
          data.numbers[i++] = processor ? 0 : layer;
          data.numbers[i++] = layer === 1 ? twist : layer === 2 ? -twist : 0;
          data.numbers[i++] = t.kind === 'capacitor' ? t.charge : -1;
          data.numbers[i++] = t.kind === 'transmitter' ? t.awake : 0;
          data.numbers[i++] = visibility * (t.kind === 'dormant' ? Math.min(1, 0.065 + t.awake * 1.5 + band * 0.65) : 1);
          data.numbers[i++] = ink[0] * reflected;
          data.numbers[i++] = ink[1] * reflected;
          data.numbers[i++] = ink[2] * reflected;
        }
      }
      blocks.instanceCount = i / data.stride;
      data.send();
      renderer.setRenderTarget(target);
      renderer.render(graph, camera);
      renderer.setRenderTarget(null);
    },
    restart() {
      skyline = new Skyline();
      time = 0;
    },
    resize(w, h) {
      target.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    },
    dispose() {
      signals.dispose();
      target.dispose();
      graph.backgroundNode?.dispose();
      blocks.dispose();
      crystal.dispose();
    },
  };
};
