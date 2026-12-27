import { createDahlia } from './dahlia';
import { createInk } from './ink';
import { createPassage } from './passage';
import type { SceneFactory } from './scene';
import { createSwarm } from './swarm';

/** In the order they are shown. The first is also what plays before any music does. */
export const SCENES: Record<string, SceneFactory> = {
  swarm: createSwarm,
  dahlia: createDahlia,
  ink: createInk,
  passage: createPassage,
};
