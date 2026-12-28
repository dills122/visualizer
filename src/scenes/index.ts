import type { Listing } from '../director';
import { createDahlia } from './dahlia';
import { createFlame } from './flame';
import { createInk } from './ink';
import { createMagnet } from './magnet';
import { createPassage } from './passage';
import { createPhosphor } from './phosphor';
import { createRange } from './range';
import type { SceneFactory } from './scene';
import { createScope } from './scope';
import { createSwarm } from './swarm';
import { createWarp } from './warp';

export interface Entry extends Listing {
  group: 'Matter' | 'Classics' | 'Fractals';
  make: SceneFactory;
}

/** In the order they are listed. The first is also what plays before any music does. */
export const SCENES: readonly Entry[] = [
  { name: 'swarm', group: 'Matter', make: createSwarm },
  { name: 'dahlia', group: 'Matter', make: createDahlia },
  { name: 'ink', group: 'Matter', make: createInk },
  { name: 'warp', group: 'Classics', make: createWarp },
  { name: 'phosphor', group: 'Classics', make: createPhosphor },
  { name: 'scope', group: 'Classics', make: createScope },
  { name: 'range', group: 'Classics', make: createRange },
  { name: 'magnet', group: 'Classics', make: createMagnet },
  { name: 'flame', group: 'Fractals', make: createFlame },
  { name: 'passage', group: 'Fractals', make: createPassage },
];
