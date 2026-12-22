/**
 * Sound cues: the game logic only says *what happened*; the audio layer (src/audio) decides
 * how it sounds, whether it is muted, and drops repeats that come too fast.
 */
export const SOUND_NAMES = [
  // the capybara
  "hop", // jumps into the water
  "splash", // lands in the water
  "shake", // shakes the water off on land
  "munch", // chewing a bite
  "gulp", // finished eating broccoli
  "yum", // finished eating a pumpkin
  "wade", // climbs out of deep water into the shallows
  "paddle", // a soft stroke while swimming along
  "recoil", // bounces back from whatever it bumped
  "crunch", // chewing a bite of pumpkin
  "ouch", // bumped a cactus or a hedgehog
  "boing", // bumped an opossum (no harm)
  "heal", // a health dot comes back
  "hungry", // a hunger dot is gone
  "faint", // health ran out
  // neighbours
  "curl", // a hedgehog rolls into a ball
  "playDead", // an opossum flops over
  "uncurl", // a hedgehog unrolls again
  "getUp", // an opossum stops playing dead
  "nudge", // two neighbours bump into each other
  "scoot", // a neighbour hops over to a free tile
  "bloop", // a piranha surfaces
  "plunk", // a piranha dives
  "lunge", // a piranha starts chasing the capybara
  "sprout", // new broccoli pops up nearby
  // screens
  "start",
  "pause",
  "unpause",
] as const;
export type SoundName = (typeof SOUND_NAMES)[number];

export interface SoundCue {
  name: SoundName;
  /** stereo position, -1 (left) .. 1 (right) */
  pan: number;
  /** a step that some sounds use to change pitch */
  step: number;
}

/** Neighbours are heard only this close to the capybara (tiles): about what the screen shows. */
export const HEAR_RADIUS = 11;

/** Cues waiting for the audio layer. Capped so that nothing grows when nobody drains it. */
export const MAX_QUEUED = 24;
