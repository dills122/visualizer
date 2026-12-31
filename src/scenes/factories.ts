import type { SceneName } from './index';
import { createAlembic } from './alembic';
import { createArchive } from './archive';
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

/** All scene factories must be available before the director starts switching. */
const factories: Record<SceneName, SceneFactory> = {
  swarm: createSwarm,
  dahlia: createDahlia,
  ink: createInk,
  ferro: createFerro,
  sand: createSand,
  coral: createCoral,
  lava: createLava,
  soap: createSoap,
  blaze: createBlaze,
  plasma: createPlasma,
  magma: createMagma,
  frost: createFrost,
  mercury: createMercury,
  cascade: createCascade,
  slime: createSlime,
  silk: createSilk,
  aurora: createAurora,
  warp: createWarp,
  phosphor: createPhosphor,
  scope: createScope,
  range: createRange,
  archive: createArchive,
  readout: createReadout,
  magnet: createMagnet,
  ensemble: createEnsemble,
  undertow: createUndertow,
  alembic: createAlembic,
  lumen: createLumen,
  rails: createRails,
  platter: createPlatter,
  marionette: createMarionette,
  flame: createFlame,
  julia: createJulia,
  dive: createDive,
  fern: createFern,
  nest: createNest,
  bulb: createBulb,
  saturn: createSaturn,
  temple: createTemple,
  passage: createPassage,
  marble: createMarble,
  gaze: createGaze,
  oils: createOils,
  mandala: createMandala,
  meadow: createMeadow,
  cortex: createCortex,
  facet: createFacet,
};

export const FACTORIES: ReadonlyMap<string, SceneFactory> = new Map(Object.entries(factories));
