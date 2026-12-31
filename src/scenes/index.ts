import type { Listing } from '../director';

export interface Entry extends Listing {
  /** Optional display name. The renderer and scene tools still use the stable name. */
  title?: string;
  beta?: boolean;
  group: 'Matter' | 'Classics' | 'Fractals' | 'Trips';
}

/** In the order they are listed. The first is also what plays before any music does. */
const entries = [
  { name: 'swarm', group: 'Matter', dropHold: 4 },
  { name: 'dahlia', group: 'Matter' },
  { name: 'ink', group: 'Matter' },
  { name: 'ferro', group: 'Matter' },
  { name: 'sand', group: 'Matter' },
  { name: 'coral', group: 'Matter' },
  { name: 'lava', group: 'Matter' },
  { name: 'soap', group: 'Matter' },
  { name: 'blaze', group: 'Matter' },
  { name: 'plasma', group: 'Matter' },
  { name: 'magma', group: 'Matter' },
  { name: 'frost', group: 'Matter', dropHold: 4 },
  { name: 'mercury', group: 'Matter' },
  { name: 'cascade', group: 'Matter', dropHold: 4 },
  { name: 'slime', group: 'Matter' },
  { name: 'silk', group: 'Matter', calm: true },
  { name: 'aurora', group: 'Matter', calm: true },
  { name: 'warp', group: 'Classics' },
  { name: 'phosphor', group: 'Classics' },
  { name: 'scope', group: 'Classics' },
  { name: 'range', group: 'Classics' },
  { name: 'archive', beta: true, group: 'Classics' },
  { name: 'readout', group: 'Classics' },
  { name: 'magnet', group: 'Classics' },
  { name: 'ensemble', group: 'Classics' },
  { name: 'undertow', group: 'Classics' },
  { name: 'alembic', group: 'Classics' },
  { name: 'lumen', group: 'Classics' },
  { name: 'rails', group: 'Classics' },
  { name: 'platter', title: 'Helix', beta: true, group: 'Classics' },
  { name: 'marionette', group: 'Classics' },
  { name: 'flame', group: 'Fractals' },
  { name: 'julia', group: 'Fractals' },
  { name: 'dive', group: 'Fractals' },
  { name: 'fern', group: 'Fractals' },
  { name: 'nest', group: 'Fractals' },
  { name: 'bulb', group: 'Fractals' },
  { name: 'saturn', group: 'Fractals' },
  { name: 'temple', group: 'Fractals' },
  { name: 'passage', group: 'Fractals' },
  { name: 'marble', group: 'Trips' },
  { name: 'gaze', group: 'Trips' },
  { name: 'oils', group: 'Trips' },
  { name: 'mandala', group: 'Trips' },
  { name: 'meadow', group: 'Trips' },
  { name: 'cortex', group: 'Trips' },
  { name: 'facet', group: 'Trips' },
] as const satisfies readonly Entry[];

export type SceneName = (typeof entries)[number]['name'];
export const SCENES: readonly Entry[] = entries;
