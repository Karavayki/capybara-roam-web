# Port notes: what changed from capy2, and why

The browser game keeps capy2's rules, numbers and world. Where capy2's code had a bug,
or a hand-tuned value hid one, the port does the right thing instead. Each such change is
listed here, with the test that holds it in place.

## Heights and placement (the "floating sprites" problem)

capy2's world has rolling hills: every grid corner has a height in pixels (0 at the sea,
a little for sand, more for grass), and the tiles are drawn as polygons between those
corners. Sprites did not follow that ground correctly:

- **Two position conventions.** The capybara's `x, y` was the corner of its tile, while
  the hedgehogs', opossums' and piranhas' `x, y` was the centre of theirs. The renderer then
  added half a tile to both, so every neighbour was drawn standing on a tile corner, and
  the ground height was read there too.
  *Port:* every position is the animal's centre; it stands on tile `(floor(x), floor(y))`.
- **Hand-tuned pixel nudges.** Each sprite had its own `sprite_y_offset`
  (12 px for the capybara, 28 px when seen from behind, 10, 13, 14 ...) to make up for
  the empty margins in its picture. On a slope these offsets no longer matched, so things
  floated or sank.
  *Port:* sprites are baked from 3D models with the exact feet point recorded, and every
  sprite's feet go to its map position lifted by the ground height there. The baker refuses
  any standing model whose lowest point is not exactly on the ground, and "plants" every
  walking frame so a stride never lifts the animal off the ground.
- **Ground height between corners.** capy2 used a bilinear blend of the four corners, but
  drew each tile as one flat polygon, so the two disagreed inside the tile.
  *Port:* each tile is drawn as two triangles (split along its left-right diagonal, shaded
  by the same light as the sprites) and `Terrain.heightAt` follows exactly those two planes.
- **Particles at sea level.** Drops and leaf bits were drawn at height 0, so on a hill they
  appeared under the ground. *Port:* every particle remembers the ground height where it
  started and falls back to it.
- **Swimming.** capy2 cut a fixed 60 % off the sprite and pushed it down. *Port:* the swim
  poses are cut at the waterline in 3D (with a wet band), and drawn at sea level.

Tests: `e2e` "everything stands on the ground" (every drawn sprite's feet are at the ground
height under them, or at sea level when swimming), "every sprite's feet are at the bottom of
its picture", `art/export_atlas.py` (3D check), `tests/terrain.test.ts` "ground height"
(heights follow the drawn triangles, are continuous and wrap) and "gentle hills" (no ground
ever rises in front of something standing behind it, so drawing the ground first is right).

## Rules

| capy2 | Port | Why |
|---|---|---|
| Broccoli gave +2 health, a pumpkin +4 (`on_eat` added the health twice) | +1 / +2, as its comments and docstring say | double counting |
| The capybara always started at map point (2, 2): sometimes in the sea or on a cactus | starts on the nearest dry, free tile | a fair start |
| A bump moved the capybara back 0.1-0.2 tiles, often still inside the cactus tile, and its hop was cut off at 34 px high when the bounce ended | pushed back 0.32 tiles (always out), a full 12 px hop | the bounce looked like a glitch |
| Neighbours walking toward a tile after being frightened mid-step could miss its centre and walk on forever | they walk straight to the target tile centre | stuck movement |
| The AI's decision timer ran down several times per frame (it was asked up to three times) | asked once per frame | wander timing as written (2-5 s) |
| Piranha checks mixed "tile of x" and "tile of x + 0.5" | one tile rule everywhere | consistency |
| `mod` could return exactly 100.0 for a tiny negative number (also in Python), putting an animal one past the map edge | always in `[0, 100)` | found by the soak test |
| The terrain pipeline left sand spits with water on three sides, which capy2's own tests said must not exist | the clean-up stages repeat until nothing changes | its own invariant |
| The piranha's `scare()` was never called by anything | removed | dead code |
| Escape quit the game | Escape and P pause; there is a title card (browsers need a key press or tap before sound) | browser |
| A background song every ten minutes of play, picked at random (so the same one could repeat) | the two songs take turns, each after about two minutes of quiet play (asked for by An) | long silences |
| The capybara was a small voxel figure in one view plus a back view | cut from An's four reference sheets (side, front-right = capy2's own sheet, front, back; 25 frames each): white lifted to clean alpha, one shared scale, the game's outline, anchored on the ground under the body; left-facing frames mirrored; up-left and up-right use the side views (there is no back three-quarter sheet, and those ways are mostly sideways on screen). Swimming shows the top 55 % above the water | asked for by An, to keep capy2's look and proportions |
| Sounds only for a few events (capy2 had music only) | a sound for every action (dives, paddling, climbing out, bumps, recoils, bites, neighbours bumping, piranhas diving and surfacing), from real CC0 recordings with several takes each, never the same take twice in a row | asked for by An: realistic and varied; neighbours are heard only near the capybara |
| `YOU DIED` / R to restart | same, plus a tap on touch screens and a short pause so a held key doesn't restart at once | |

Unchanged on purpose: piranhas chase a swimming capybara but never hurt it; hedgehogs and
opossums are friends that come and follow the capybara, then curl up or play dead when it is
close; bumping a hedgehog hurts, an opossum doesn't; only neighbours near the camera move.

## Code

- One `Critter` class for hedgehogs and opossums (capy2 had two copies of the same 90 lines),
  no `getattr`/`hasattr` checks, no imports inside functions, no singletons.
- Logic (`src/core`) has no drawing code and runs in Node for the tests; drawing
  (`src/render`) only reads the game state.
- Seeded random numbers: the same seed plays the same way, which the tests rely on. Visual
  effects use their own random stream, so they never change how the game plays.
- capy2's own tests (`tests/`, `test_ca.py`, `test_submersion.py`) no longer ran (15 failed
  on imports and changed return types); they are rewritten and extended in `tests/`.

## Speed

- The ground is built once per island as GPU geometry in 20 x 20 tile chunks; each frame
  only places the chunks near the camera (capy2 redrew about 1,900 polygons every frame).
- The water-share footprint (37 samples) answers at once when its 2 x 2 tiles are all land
  or all water, which is almost always.
- Sprites come from one atlas page, so the GPU draws them in very few batches.
- On a high-density screen the game draws at 2x; if that holds the frame rate under 40 fps
  for 3 seconds, it switches to 1x by itself (`?res=1` or `?res=2` forces either).
