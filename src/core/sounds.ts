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
  "ouch", // bumped a cactus or a hedgehog
  "boing", // bumped an opossum (no harm)
  "heal", // a health dot comes back
  "hungry", // a hunger dot is gone
  "faint", // health ran out
  // neighbours
  "curl", // a hedgehog rolls into a ball
  "playDead", // an opossum flops over
  "bloop", // a piranha surfaces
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

/** Cues waiting for the audio layer. Capped so that nothing grows when nobody drains it. */
export const MAX_QUEUED = 24;
