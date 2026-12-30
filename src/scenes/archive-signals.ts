import {
  AdditiveBlending, DoubleSide, InstancedBufferGeometry, InstancedInterleavedBuffer, Mesh,
  NodeMaterial, PlaneGeometry,
} from 'three/webgpu';
import { attribute, cameraPosition, cross, exp, length, max, mix, positionGeometry, square, varying, vec4 } from '../render/tsl';
import { packed } from '../render/tubes';
import { ARRIVE, RECEIVE, RELAY, type Channel, type Trace } from './archive-circuit';
import type { Skyline } from './skyline';

type Ink = readonly [number, number, number];
const BLUE: Ink = [0.075, 0.44, 1];
export const SIGNAL: Record<Channel, Ink> = {
  bass: [0.04, 0.86, 1.6], drums: [1.5, 0.25, 0.62], melody: [1.6, 0.75, 0.19], mid: [0.55, 0.32, 1.6],
};
const BOARD = 0.36;
export const FLOOR = 0.82;

/** A wide band of colour that washes along the copper, fading at both ends of the journey. */
function wash(position: number, time: number): number {
  const d = (position - time) * 2.2;
  return Math.max(0, 1 - d * d) ** 2 * Math.min(1, time * 5, (1 - time) * 5);
}

/** A single batch of light strips behind the glass, anchored to the board or a transmitter. */
export class ArchiveSignals {
  private readonly geometry = new InstancedBufferGeometry();
  private readonly material = new NodeMaterial();
  readonly mesh = new Mesh(this.geometry, this.material);
  private readonly data: ReturnType<typeof packed>;
  private used = 0;

  constructor(sky: Skyline) {
    const quad = new PlaneGeometry(2, 2);
    this.geometry.setAttribute('position', quad.getAttribute('position'));
    this.geometry.setIndex(quad.getIndex());
    // Two permanent lanes and at most one moving band per signal, plus two strips per tower.
    const capacity = sky.circuit.links.reduce((n, link) => n + (link.path.length - 1) * 3, 0) + sky.towers.length * 2;
    this.data = packed(this.geometry, capacity, { startAt: 4, endAt: 4, ink: 4 }, InstancedInterleavedBuffer);
    const start = attribute('startAt', 'vec4'), end = attribute('endAt', 'vec4');
    const ink = attribute('ink', 'vec4');
    const p = positionGeometry.xy;
    const axis = end.xyz.sub(start.xyz);
    const normal = cross(axis, cameraPosition.sub(start.xyz));
    const along = p.x.mul(0.5).add(0.5);
    const mid = start.xyz.add(end.xyz).mul(0.5);
    const away = length(cameraPosition.sub(mid));
    const size = max(ink.w, away.mul(0.002));
    const offset = normal.mul(p.y).div(max(length(normal), 0.0001));
    this.material.positionNode = mix(start.xyz, end.xyz, along).add(offset.mul(size));
    const opacity = mix(start.w, end.w, along).mul(ink.w.div(size)).mul(away.sub(3).div(8).clamp(0, 1)).mul(away.mul(-0.033).add(1.8).clamp(0, 1));
    const colour = varying(ink.rgb.mul(opacity));
    const radius = square(varying(p.y));
    const profile = exp(radius.mul(-34)).add(exp(radius.mul(-5)).mul(0.2));
    this.material.fragmentNode = vec4(colour.mul(profile), 1);
    this.material.depthWrite = this.material.depthTest = false;
    this.material.transparent = this.material.forceSinglePass = true;
    this.material.side = DoubleSide;
    this.material.blending = AdditiveBlending;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
  }

  private strip(x: number, y: number, z: number, u: number, v: number, w: number, width: number, ink: Ink, power: number, end = power): void {
    const buf = this.data.numbers;
    let i = this.used++ * this.data.stride;
    buf[i++] = x; buf[i++] = y; buf[i++] = z; buf[i++] = power;
    buf[i++] = u; buf[i++] = v; buf[i++] = w; buf[i++] = end;
    buf[i++] = ink[0]; buf[i++] = ink[1]; buf[i++] = ink[2]; buf[i] = width;
  }

  private light(path: Trace, reverse: boolean, time: number, ink: Ink, power: number): void {
    const progress = reverse ? 1 - time : time;
    let start = wash(0, progress);
    for (let n = 1; n < path.length; n++) {
      const a = path[n - 1], b = path[n];
      const end = wash(n / (path.length - 1), progress);
      if (start || end) this.strip(a.x, BOARD, a.z, b.x, BOARD, b.z, 0.25, ink, start * power, end * power);
      start = end;
    }
  }

  update(sky: Skyline): void {
    this.used = 0;
    for (const link of sky.circuit.links) {
      const row = link.a.district + 1 === link.b.district;
      const dx = row ? 0 : 0.17, dz = row ? 0.17 : 0;
      for (let n = 1; n < link.path.length; n++) {
        const a = link.path[n - 1], b = link.path[n];
        this.strip(a.x, BOARD, a.z, b.x, BOARD, b.z, 0.155, BLUE, link.diagonal ? 0.18 : 0.19);
        if (!link.diagonal) this.strip(a.x + dx, BOARD, a.z + dz, b.x + dx, BOARD, b.z + dz, 0.095, BLUE, 0.095);
      }
      const ink = SIGNAL[link.channel];
      if (link.progress < RECEIVE) {
        this.light(link.path, link.reverse, link.progress / RECEIVE, ink, link.strength * 2.4);
      } else if (link.progress > RELAY && link.progress < ARRIVE) {
        const reverse = link.relay[0] === link.destination;
        this.light(link.relay, reverse, (link.progress - RELAY) / (ARRIVE - RELAY), ink, link.strength * 1.75);
      }
    }
    for (const t of sky.towers) {
      const { x, z, awake } = t;
      const ink = SIGNAL[sky.circuit.channels[t.district]];
      if (t.kind === 'transmitter') {
        const y = sky.height(t) * FLOOR + t.lift * 1.04;
        this.strip(x, y, z, x, y + 1.1 + awake * 6.2, z, 0.09, BLUE, 0.2 + awake * 1.35, 0);
        this.strip(x, y, z, x, y + 1.5 + awake * 8, z, 0.68, ink, awake * 0.35, 0);
      } else {
        const hub = sky.circuit.hubs[t.district];
        const dx = hub.x - x, dz = hub.z - z;
        const bevel = Math.min(Math.abs(dx), Math.abs(dz));
        const bx = x + Math.sign(dx) * bevel, bz = z + Math.sign(dz) * bevel;
        const power = 0.075 + 0.42 * awake;
        if (bevel) this.strip(x, BOARD, z, bx, BOARD, bz, 0.074, BLUE, power);
        if (bx !== hub.x || bz !== hub.z) this.strip(bx, BOARD, bz, hub.x, BOARD, hub.z, 0.074, BLUE, power);
      }
    }
    this.geometry.instanceCount = this.used;
    this.data.send();
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
