import type { PerspectiveCamera } from 'three/webgpu';
import { PITCH } from './skyline';

function ease(start: number, end: number, t: number): number {
  const x = Math.min(1, Math.max(0, (t - start) / (end - start)));
  return x * x * (3 - 2 * x);
}

/** Leave the orbit once per quarter turn, flying along the gap between two rows. */
export function flyArchive(camera: PerspectiveCamera, time: number, motion: number): void {
  const lap = Math.floor(time / 32);
  const t = time - lap * 32;
  const turn = lap * Math.PI / 2;
  const orbit = (t - 12) * Math.PI / 64;
  const flight = ease(0.45, 1, motion);
  const lane = flight * (ease(0, 6, t) - ease(20, 28, t));
  const descent = flight * (ease(2, 11, t) - ease(15, 24, t));
  const glance = flight * (ease(9, 13, t) - ease(13, 17, t));
  const radius = 12 + 3 * Math.cos(time * Math.PI / 16);
  const x = (1 - lane) * radius * Math.sin(orbit) + lane * PITCH * 3;
  const z = (1 - lane) * radius * Math.cos(orbit) + lane * (16 - 13 * ease(3, 22, t));
  const y = 27 - 23.6 * descent;
  const yaw = turn + orbit * (1 - lane) + lane * (0.13 + 0.2 * Math.sin((t - 12) * 0.43));
  const pitch = Math.atan2(22, radius) * (1 - descent) + 0.2 * descent - 0.46 * glance;
  const c = Math.cos(turn), s = Math.sin(turn);
  camera.position.set(x * c + z * s, y, z * c - x * s);
  const p = camera.position;
  camera.lookAt(p.x - Math.sin(yaw) * Math.cos(pitch), y - Math.sin(pitch), p.z - Math.cos(yaw) * Math.cos(pitch));
}
