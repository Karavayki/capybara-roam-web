# Capybara Roam (browser edition)

**Play it at https://karavayki.github.io/capybara-roam-web/** (keyboard is best; phones and tablets get an on-screen stick).

A little capybara roams wrapping islands: it munches broccoli and pumpkins, leaps into the
water to swim, shakes itself dry, and makes friends with hedgehogs and opossums, while
steering clear of cacti and prickly hedgehog spikes. This is the browser version of
capy2, an isometric pygame game, written in
TypeScript with [PixiJS](https://pixijs.com/) (WebGL) and [Vite](https://vite.dev/). The
build is plain static files, so it can be hosted anywhere, for example GitHub Pages.

The game keeps capy2's world and rules. The sprites are redrawn from scratch to look like
capy2's (the capybara, the round hedgehog, the grey opossum, the red piranha,
broccoli, cactus and pumpkin) but as one consistent family: same light, same outline, eight
directions and real walk cycles. The capybara itself comes from four reference sheets in `art/reference/`: side, front and
back views that Andrei Kuznetsov made with Gemini for this game, and capy2's own sprite sheet
as the front-right diagonal. The left-facing views are the right-facing ones mirrored. A few bugs, mostly about sprites floating on the hills, are
fixed; [PORT_NOTES.md](PORT_NOTES.md) lists every change from the original and why.

## Play

    npm ci
    npm run dev          # http://localhost:5173
    npm run build        # static site in dist/
    npm run preview      # serve dist/ at http://localhost:4173

Controls: arrows or WASD walk · stand still on food to eat · P or Esc pause · M sound on/off ·
F or double-click for full screen · F3 shows frame rate and map details. On phones and
tablets a stick appears at the bottom left (drag it to walk, II pauses, tap the picture to
start).

The green dots are hunger (one goes every 15 seconds), the red dots are health. An empty
tummy costs health; a nearly full one slowly heals. Broccoli gives a dot of each, a pumpkin
(one on each otherwise bare island) gives two. Cacti and hedgehogs hurt to bump into;
opossums don't. Piranhas chase a swimming capybara but never bite. Broccoli patches grow a
new sprout every minute, and new hedgehogs and opossums appear now and then out of sight.

Handy URL options: `?seed=7` (the same island every time), `?res=1` / `?res=2` (force the
drawing resolution), `?touch` (show the touch stick), `?autoplay` (a simple driver plays).

## Sound and music

The intro song plays when you start; after that the two background songs take turns, each
after about two minutes of quiet play (capy2 started one every ten minutes). They are
capy2's own tracks, made by Andrei Kuznetsov with MiniMax, and they stream, so the game
never waits for them.

Sound effects are real recordings: 82 takes of water, bites, thumps, rustles and animal
voices, all CC0 (public domain), credited in [SOUND_CREDITS.md](SOUND_CREDITS.md). The
capybara squeaks and calls like its closest kin, real guinea pigs; the hedgehogs huff and
sniff, and the munching is a real hedgehog eating (all from Freesound). Only the opossum's
squeaks are voices people made, since no free recording of a real opossum turned up.
Each sound has two to five takes; the game never plays the same take twice in a row and
nudges its pitch and volume a little each time, so no splash or squeak repeats exactly.
They load as one small file (about 430 KB) after the first key press or tap; until then, and
for the few musical cues, soft tones made with the Web Audio API play instead.
`tools/build_sfx.py` trims, levels and packs the takes. M or the speaker button turns all
sound off and on, and the choice is remembered. Animals are heard only when they are about
on screen.

| Moment | Sound |
| --- | --- |
| Leaping into the water / landing in it | a soft swish / a real splash (5 takes) |
| Swimming along / climbing out into the shallows | quiet paddling in the water / a muddy slosh |
| Shaking off the water | a flap of fur |
| Chewing broccoli / a pumpkin | a real animal munching / single crunchy bites |
| Finishing broccoli / a pumpkin | a gulp and a ding / a happy run of bells (made in the browser) |
| Bumping a cactus or a hedgehog / an opossum | a padded thump and a guinea-pig squeak / a rubbery bounce |
| A health dot comes back | two soft rising bells (made in the browser) |
| Hunger getting low | a hungry "wheek" call |
| A hedgehog curls up / unrolls | a real hedgehog's huff / a little sniff |
| An opossum plays dead / gets up | a squeak / a softer squeak |
| Two neighbours bump / one hops to a free spot | a light tap (at most every few seconds) / pattering feet |
| A piranha surfaces / dives / starts a chase | bubbles / a plop / a soft swish through the water |
| New broccoli pops up | a tiny pop |
| Start, pause, go on, fainting | chimes and blips, a gentle "oh dear" (made in the browser) |

## How it is built

| capy2 (Python) | Port (TypeScript) | Notes |
|---|---|---|
| `world/terrain_generator.py`, `terrain_query.py` | `src/core/terrain.ts` | Same cellular-automaton pipeline on flat byte grids; ground height follows the drawn triangles. |
| `world/world.py` | `src/core/world.ts` | Props, seeding, pumpkins per island, broccoli growth, new animals out of sight. |
| `entities/*.py`, `ai/*.py`, `animation/walk_animator.py` | `src/core/actors.ts` | Capybara, one class for hedgehogs and opossums, piranhas, their brains. |
| `core/particle.py` | `src/core/fx.ts` | Drops, leaf bits, sparkles, bubbles, ripples, with real height. |
| `main.py`, `input/input_handler.py` | `src/core/game.ts`, `src/main.ts` | States, keys, touch stick, the frame loop. |
| `rendering/*.py` | `src/render/` | Ground chunks on the GPU, depth-sorted sprites, HUD, cards. |
| `assets/*.png` | `art/capy/models.py` → `public/sprites/` | Every sprite redrawn as a small 3D model and baked offline. |

The live site counts visits anonymously with [GoatCounter](https://www.goatcounter.com/) (`src/visits.ts`, no
cookies). Local copies and automated tests send nothing.

### Sprites

`art/capy/` holds the sprite painter from
[puppy-home](https://github.com/Karavayki/puppy-home) (a small numpy ray-caster for soft
3D shapes: shaded, outlined and anti-aliased from the fixed isometric view) and new models
for this game. `npm run atlas` (or `python3 art/export_atlas.py`, needs only numpy and
Pillow) paints all 446 sprites (8 directions, walk, idle, eat, dive, swim, shake, hurt;
props in a few variants) at twice the game's size, so they stay sharp on high-density
screens, and packs them into `public/sprites/`. The atlas is committed, so building the
game never needs Python. The baker also checks that every standing model touches the
ground exactly.

`tools/compare_sprites.py` puts capy2's original sprites next to the new ones, and
`tools/original_shot.py` takes a screenshot of the original game (needs pygame and a capy2
checkout).

## Tests

    npm test             # rules, islands, sounds, and a short soak (4 islands x 3 minutes)
    npm run test:soak    # long soak: 12 islands x 10 minutes of autopilot play
    npm run e2e          # the real build in Chromium: screens, controls, placement, sound

- `tests/terrain.test.ts`: every island rule capy2's own tests asked for (no lone cells,
  no grass at the water, no corner-only water, no spits or bays), on 8 seeds; ground heights
  follow the drawn triangles, are continuous and wrap; hills are gentle enough that nothing
  ever hides behind them.
- `tests/mechanics.test.ts`: hunger, starving, healing, eating broccoli and pumpkins, cactus
  and animal bumps, leaping, swimming and shaking, wrapping round the map, the neighbours'
  tile-to-tile walking, following and shyness, piranhas staying in deep water, broccoli
  growth, new animals out of sight, pumpkins, a safe start, game states, same seed same game.
- `tests/soak.test.ts`: minutes of play on many islands, checking every frame that nothing
  impossible happens (nobody leaves the map, land animals never touch water, fish never
  touch land, no NaN, stats in range, never stuck in a cactus) and that it stays fast.
- `tests/sounds.test.ts`: the right cue for each event, the sound board (mute, cooldowns,
  crowd cap), and every sound short, soft and fading out.
- `e2e/game.spec.ts`: every screen, keys moving the right way on screen, every sprite's feet
  on the ground under it, leaping, swimming, eating, frightened neighbours, game over and
  restart, the touch stick, high-density screens, a 3-minute autopilot run with every frame
  checked for stray shapes, sounds rendered and measured, mute remembered.

CI runs all of these on every push and saves the browser screenshots to the `ci-shots`
branch; after a deploy, the browser tests run again against the live site.

## Credits

Game and code by Andrei Kuznetsov. Music from capy2. Font: DejaVu Sans Bold (see
`public/fonts/LICENSE-DejaVu.txt`). Code under the MIT licence (see `LICENSE`).
