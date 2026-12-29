import type { Listing } from '../director';
import { createAlembic } from './alembic';
import { createAurora } from './aurora';
import { createBlaze } from './blaze';
import { createBulb } from './bulb';
import { createCascade } from './cascade';
import { createCoral } from './coral';
import { createCortex } from './cortex';
import { createDahlia } from './dahlia';
import { createDive } from './dive';
import { createEnsemble } from './ensemble';
import { createFacet } from './facet';
import { createFern } from './fern';
import { createFerro } from './ferro';
import { createFlame } from './flame';
import { createFrost } from './frost';
import { createGaze } from './gaze';
import { createInk } from './ink';
import { createJulia } from './julia';
import { createLava } from './lava';
import { createLumen } from './lumen';
import { createMagma } from './magma';
import { createMagnet } from './magnet';
import { createMandala } from './mandala';
import { createMarble } from './marble';
import { createMarionette } from './marionette';
import { createMeadow } from './meadow';
import { createMercury } from './mercury';
import { createNest } from './nest';
import { createOils } from './oils';
import { createPassage } from './passage';
import { createPhosphor } from './phosphor';
import { createPlasma } from './plasma';
import { createPlatter } from './platter';
import { createRails } from './rails';
import { createRange } from './range';
import { createSand } from './sand';
import { createReadout } from './readout';
import type { SceneFactory } from './scene';
import { createSaturn } from './saturn';
import { createScope } from './scope';
import { createSilk } from './silk';
import { createSlime } from './slime';
import { createSoap } from './soap';
import { createSwarm } from './swarm';
import { createTemple } from './temple';
import { createUndertow } from './undertow';
import { createWarp } from './warp';

export interface Entry extends Listing {
  /** Optional display name. The renderer and scene tools still use the stable name. */
  title?: string;
  beta?: boolean;
  group: 'Matter' | 'Classics' | 'Fractals' | 'Trips';
  make: SceneFactory;
}

/** In the order they are listed. The first is also what plays before any music does. */
export const SCENES: readonly Entry[] = [
  { name: 'swarm', group: 'Matter', make: createSwarm },
  { name: 'dahlia', group: 'Matter', make: createDahlia },
  { name: 'ink', group: 'Matter', make: createInk },
  { name: 'ferro', group: 'Matter', make: createFerro },
  { name: 'sand', group: 'Matter', make: createSand },
  { name: 'coral', group: 'Matter', make: createCoral },
  { name: 'lava', group: 'Matter', make: createLava },
  { name: 'soap', group: 'Matter', make: createSoap },
  { name: 'blaze', group: 'Matter', make: createBlaze },
  { name: 'plasma', group: 'Matter', make: createPlasma },
  { name: 'magma', group: 'Matter', make: createMagma },
  { name: 'frost', group: 'Matter', make: createFrost },
  { name: 'mercury', group: 'Matter', make: createMercury },
  { name: 'cascade', group: 'Matter', make: createCascade },
  { name: 'slime', group: 'Matter', make: createSlime },
  { name: 'silk', group: 'Matter', calm: true, make: createSilk },
  { name: 'aurora', group: 'Matter', calm: true, make: createAurora },
  { name: 'warp', group: 'Classics', make: createWarp },
  { name: 'phosphor', group: 'Classics', make: createPhosphor },
  { name: 'scope', group: 'Classics', make: createScope },
  { name: 'range', group: 'Classics', make: createRange },
  { name: 'readout', group: 'Classics', make: createReadout },
  { name: 'magnet', group: 'Classics', make: createMagnet },
  { name: 'ensemble', group: 'Classics', make: createEnsemble },
  { name: 'undertow', group: 'Classics', make: createUndertow },
  { name: 'alembic', group: 'Classics', make: createAlembic },
  { name: 'lumen', group: 'Classics', make: createLumen },
  { name: 'rails', group: 'Classics', make: createRails },
  { name: 'platter', title: 'Helix', beta: true, group: 'Classics', make: createPlatter },
  { name: 'marionette', group: 'Classics', make: createMarionette },
  { name: 'flame', group: 'Fractals', make: createFlame },
  { name: 'julia', group: 'Fractals', make: createJulia },
  { name: 'dive', group: 'Fractals', make: createDive },
  { name: 'fern', group: 'Fractals', make: createFern },
  { name: 'nest', group: 'Fractals', make: createNest },
  { name: 'bulb', group: 'Fractals', make: createBulb },
  { name: 'saturn', group: 'Fractals', make: createSaturn },
  { name: 'temple', group: 'Fractals', make: createTemple },
  { name: 'passage', group: 'Fractals', make: createPassage },
  { name: 'marble', group: 'Trips', make: createMarble },
  { name: 'gaze', group: 'Trips', make: createGaze },
  { name: 'oils', group: 'Trips', make: createOils },
  { name: 'mandala', group: 'Trips', make: createMandala },
  { name: 'meadow', group: 'Trips', make: createMeadow },
  { name: 'cortex', group: 'Trips', make: createCortex },
  { name: 'facet', group: 'Trips', make: createFacet },
];
