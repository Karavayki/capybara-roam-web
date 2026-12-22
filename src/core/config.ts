/** Every tuning number in one place (capy2: core/constants.py plus the numbers spread over its entities). */

export type RGB = readonly [number, number, number];

// --- view -------------------------------------------------------------------
/** The picture is drawn at this size and scaled to fit the window. */
export const SW = 1024;
export const SH = 640;

// --- map --------------------------------------------------------------------
/** Isometric tile diamond, in screen pixels (2:1). */
export const TILE_W = 64;
export const TILE_H = 32;
/** The island world wraps around in both directions. */
export const COLS = 100;
export const ROWS = 100;
/** Tiles around the camera centre that are drawn and kept awake (FRUSTUM_RADIUS). */
export const VIEW_R = 22;

// --- the capybara -----------------------------------------------------------
export const CAPY = {
  speed: 3.0, // tiles per second
  start: [2.5, 2.5] as const,
  maxHunger: 10,
  maxHealth: 5,
  hungerEvery: 15, // seconds per hunger dot
  starveEvery: 5, // seconds per health dot while hunger is 0
  regenSlow: 10, // seconds per health dot at hunger 8 or 9
  regenFast: 5, // ... and at hunger 10
  regenFrom: 8,
  invincible: 1.0, // seconds of safety after getting hurt
  eatTime: 1.5,
  swimSpeed: 0.4, // speed factor in water
  shakeTime: 0.4,
  shakeSpeed: 0.3,
  diveTime: 0.7,
  diveSpeed: 1.5,
  lurchTime: 1.5, // after the dive: a burst of extra speed that fades
  lurchBoost: 2.0,
  bounceTime: 0.3,
  bounceDist: 0.32, // tiles pushed back when bumping a cactus or a hedgehog
  bumpRadius: 0.65, // touching a land critter
  /** footprint over water: >0.1 starts the dive, >0.4 is swimming, >0.8 is wet, >0.85 drawn swimming */
  diveAt: 0.1,
  swimAt: 0.4,
  wetAt: 0.8,
  submergedAt: 0.85,
};

// --- hedgehogs and opossums ----------------------------------------------------
export const CRITTER = {
  wander: 0.15,
  chase: 1.2,
  chaseRadius: 20,
  scareRadius: 1.5,
  scaredTime: 3.0,
  keepApart: 0.4,
  nudgeEvery: 3,
};

// --- piranhas ----------------------------------------------------------------
export const FISH = {
  speed: 0.2,
  attackRadius: 7,
  attackSpeed: 2.0,
  /** the capybara counts as "in the water" for the piranhas above this footprint share */
  preyInWater: 0.3,
};

// --- the world ticking along ---------------------------------------------------
export const WORLD = {
  respawnEvery: 180, // seconds between new hedgehogs / opossums
  broccoliEvery: 60, // seconds between broccoli sprouts
};

// --- music ---------------------------------------------------------------
/** seconds of quiet play between two songs (capy2 started one every ten minutes) */
export const MUSIC_GAP = 2 * 60;

// --- palette -------------------------------------------------------------
export const TILE_COLOURS: Record<number, { fill: RGB; edge: RGB }> = {
  0: { fill: [80, 180, 80], edge: [60, 140, 60] }, // grass
  1: { fill: [250, 240, 150], edge: [210, 200, 110] }, // sand
  2: { fill: [60, 140, 220], edge: [40, 110, 190] }, // water
};
