import { createDahlia } from './dahlia';
import { createInk } from './ink';
import { createPassage } from './passage';
import type { SceneFactory } from './scene';
import { createSwarm } from './swarm';

export const SCENES: Record<string, SceneFactory> = {
  ink: createInk,
  swarm: createSwarm,
  dahlia: createDahlia,
  passage: createPassage,
};
