import { expect, it } from 'vitest';
import { CROWDED, Pieces, melt } from '../src/scenes/pieces';

it('matches the spherical density and heat kernels at the centre, overlaps and clipped edges', () => {
  const pieces = new Pieces(4, 0.027);
  pieces.at.set([-0.97, 0.46, 0.22, 0.95, -0.39, -0.25, 0.02, 0, 0.06, 0.19, -0.1, 0.02]);
  const weights = Float32Array.of(0.4, 1.1, 0.5, 0.9);
  const grid = { across: 17, up: 8, deep: 7, half: { x: 1, y: 0.5, z: 0.3 } };
  const { across, up, deep, half } = grid;
  const cells = across * up * deep;
  const density = new Float32Array(cells);
  const weighted = new Float32Array(cells);
  const heat = new Float32Array(cells);
  melt(pieces, grid, density);
  melt(pieces, grid, weighted, weights, heat);

  // Directly sample every cell in world space, without the renderer’s row bounds or distance tables.
  const radius = pieces.reach * 1.2;
  const scale = (pieces.reach / CROWDED / radius) ** 3 / (4 * Math.PI * 0.0508);
  const expected = new Float32Array(cells);
  const energy = new Float32Array(cells);
  for (let c = 0; c < deep; c++) for (let b = 0; b < up; b++) for (let a = 0; a < across; a++) {
    const index = (c * up + b) * across + a;
    for (let i = 0; i < pieces.count; i++) {
      const x = ((2 * a + 1) / across - 1) * half.x - pieces.at[3 * i];
      const y = ((2 * b + 1) / up - 1) * half.y - pieces.at[3 * i + 1];
      const z = ((2 * c + 1) / deep - 1) * half.z - pieces.at[3 * i + 2];
      const k = Math.max(0, 1 - (x * x + y * y + z * z) / (radius * radius));
      const contribution = k ** 3 * scale;
      expected[index] += contribution;
      energy[index] += contribution * weights[i];
    }
  }
  expect(density).toEqual(expected);
  expect(weighted).toEqual(expected);
  expect(heat).toEqual(energy);
});

it('reuses the same pieces across changing grid sizes without carrying old distances forward', () => {
  const pieces = new Pieces(2, 0.02);
  for (const [across, up] of [[7, 5], [13, 5], [13, 9], [7, 5]]) {
    const grid = { across, up, deep: 5, half: { x: 1, y: 0.5, z: 0.3 } };
    pieces.at.set([0.05 * up, 0.02, 0.1, -0.03 * across, -0.1, 0.22]);
    const fresh = new Pieces(2, 0.02);
    fresh.at.set(pieces.at);
    const reused = new Float32Array(across * up * grid.deep);
    const expected = new Float32Array(reused.length);
    melt(pieces, grid, reused);
    melt(fresh, grid, expected);
    expect(reused).toEqual(expected);
  }
});
