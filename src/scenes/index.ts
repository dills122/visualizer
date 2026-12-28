import type { Listing } from '../director';
import { createDahlia } from './dahlia';
import { createInk } from './ink';
import { createPassage } from './passage';
import type { SceneFactory } from './scene';
import { createSwarm } from './swarm';

export interface Entry extends Listing {
  group: 'Matter' | 'Classics' | 'Fractals';
  make: SceneFactory;
}

/** In the order they are listed. The first is also what plays before any music does. */
export const SCENES: readonly Entry[] = [
  { name: 'swarm', group: 'Matter', make: createSwarm },
  { name: 'dahlia', group: 'Matter', make: createDahlia },
  { name: 'ink', group: 'Matter', make: createInk },
  { name: 'passage', group: 'Fractals', make: createPassage },
];
