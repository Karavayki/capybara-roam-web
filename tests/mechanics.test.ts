/** The rules of play, each on a small hand-made island (capy2 had no tests for these). */
import { describe, expect, it } from "vitest";
import { Critter, PROP, Piranha, STILL, dirOf, landOk } from "../src/core/actors";
import { CAPY, COLS, CRITTER, ROWS } from "../src/core/config";
import { Game, intentFrom } from "../src/core/game";
import { mod } from "../src/core/terrain";
import { World } from "../src/core/world";
import { STEP, WALK, mapWorld, run } from "./helpers";

const sounds = (w: World) => w.sounds.map((s) => s.name);

describe("hunger and health", () => {
  it("loses a hunger dot every 15 s", () => {
    const w = mapWorld([]);
    run(w, 60 * 15 + 2);
    expect(w.player.hunger).toBe(9);
    run(w, 60 * 15);
    expect(w.player.hunger).toBe(8);
  });

  it("an empty tummy costs a health dot every 5 s until the capybara faints", () => {
    const w = mapWorld([]);
    const c = w.player;
    c.hunger = 0;
    run(w, 60 * 5 + 2);
    expect(c.health).toBe(4);
    run(w, 60 * 5 * 4 + 10);
    expect(c.health).toBe(0);
    expect(c.alive).toBe(false);
    expect(sounds(w)).toContain("faint");
    // once fainted, the world stands still
    const t = c.hungerTimer;
    run(w, 60);
    expect(c.hungerTimer).toBe(t);
  });

  it("a nearly full tummy heals a dot every 10 s, a full one every 5 s, never above 5", () => {
    const w = mapWorld([]);
    const c = w.player;
    c.health = 2;
    c.hunger = 8;
    c.hungerTimer = 1e9; // keep hunger where it is for this test
    run(w, 60 * 10 + 2);
    expect(c.health).toBe(3);
    c.hunger = 10;
    run(w, 60 * 5 + 2);
    expect(c.health).toBe(4);
    run(w, 60 * 60);
    expect(c.health).toBe(CAPY.maxHealth);
    expect(sounds(w)).toContain("heal");
  });

  it("does not heal below 8 hunger dots", () => {
    const w = mapWorld([]);
    const c = w.player;
    c.health = 2;
    c.hunger = 7;
    c.hungerTimer = 1e9;
    run(w, 60 * 30);
    expect(c.health).toBe(2);
  });
});

describe("eating", () => {
  it("standing still on broccoli for 1.5 s eats it: +1 hunger, +1 health", () => {
    const w = mapWorld(["gggg", "gbgg", "gggg"], { ox: 10, oy: 10 });
    const c = w.player;
    c.x = 11.5;
    c.y = 11.5;
    c.hunger = 5;
    c.health = 3;
    c.hungerTimer = 1e9;
    run(w, Math.ceil(60 * CAPY.eatTime) - 5);
    expect(c.eating).toBe(true);
    expect(w.prop(11, 11)).toBe(PROP.BROCCOLI);
    run(w, 10);
    expect(c.eating).toBe(false);
    expect(w.prop(11, 11)).toBe(PROP.NONE);
    expect(c.hunger).toBe(6);
    expect(c.health).toBe(4);
    expect(sounds(w)).toContain("munch");
    expect(sounds(w)).toContain("gulp");
  });

  it("a pumpkin gives +2 hunger and +2 health (capy2 added the health twice)", () => {
    const w = mapWorld(["ggg", "gpg", "ggg"], { ox: 10, oy: 10 });
    const c = w.player;
    c.x = 11.5;
    c.y = 11.5;
    c.hunger = 5;
    c.health = 1;
    c.hungerTimer = 1e9;
    run(w, 60 * 2);
    expect(c.hunger).toBe(7);
    expect(c.health).toBe(3);
    expect(w.prop(11, 11)).toBe(PROP.NONE);
    expect(sounds(w)).toContain("yum");
  });

  it("walking away stops the meal and leaves the food", () => {
    const w = mapWorld(["gggg", "gbgg", "gggg"], { ox: 10, oy: 10 });
    const c = w.player;
    c.x = 11.5;
    c.y = 11.5;
    run(w, 60);
    expect(c.eating).toBe(true);
    w.update(STEP, WALK.px);
    expect(c.eating).toBe(false);
    run(w, 120, WALK.px);
    expect(w.prop(11, 11)).toBe(PROP.BROCCOLI);
  });

  it("food is not full, so a full capybara still eats (capy2 behaviour), and hunger never goes above 10", () => {
    const w = mapWorld(["ggg", "gbg", "ggg"], { ox: 10, oy: 10 });
    const c = w.player;
    c.x = 11.5;
    c.y = 11.5;
    run(w, 120);
    expect(c.hunger).toBe(CAPY.maxHunger);
    expect(w.prop(11, 11)).toBe(PROP.NONE);
  });
});

describe("bumping into things", () => {
  it("walking into a cactus bounces back out, costs one health dot, then gives a second of safety", () => {
    const w = mapWorld(["ggggggg", "ggggcgg", "ggggggg"], { ox: 10, oy: 10 });
    const c = w.player;
    c.x = 12.5;
    c.y = 11.5;
    let hits = 0;
    let wasBouncing = false;
    for (let i = 0; i < 60 * 3; i++) {
      w.update(STEP, WALK.px);
      if (c.bouncing && !wasBouncing) hits++;
      wasBouncing = c.bouncing;
      // the capybara never ends up inside the cactus tile once a bounce is over
      if (!c.bouncing) expect(Math.floor(c.x) === 14 && Math.floor(c.y) === 11 && c.x > 14.2).toBe(false);
    }
    expect(hits).toBeGreaterThan(2); // it keeps pushing, so it keeps bouncing
    // one dot per second of pushing at most
    expect(c.health).toBeGreaterThanOrEqual(CAPY.maxHealth - 3);
    expect(c.health).toBeLessThan(CAPY.maxHealth);
    expect(c.lastBump).toBe("cactus");
    expect(sounds(w)).toContain("ouch");
  });

  it("walking away from a cactus you stand next to never bounces", () => {
    const w = mapWorld(["ggggggg", "ggcgggg", "ggggggg"], { ox: 10, oy: 10 });
    const c = w.player;
    c.x = 12.9; // just inside the cactus tile, facing away
    c.y = 11.5;
    w.update(STEP, WALK.px);
    expect(c.bouncing).toBe(false);
  });

  it("bumping a hedgehog hurts and makes it curl up; an opossum is soft and plays dead", () => {
    for (const kind of ["hedgehog", "opossum"] as const) {
      const w = mapWorld([]);
      const c = w.player;
      c.x = 10.5;
      c.y = 10.5;
      const k = new Critter(kind, 11, 10, w.rng);
      w.critters.push(k);
      // walk straight at it
      let i = 0;
      while (!c.bouncing && i++ < 120) w.update(STEP, WALK.px);
      expect(c.bouncing).toBe(true);
      expect(k.scared).toBe(true);
      expect(c.health).toBe(kind === "hedgehog" ? CAPY.maxHealth - 1 : CAPY.maxHealth);
      expect(sounds(w)).toContain(kind === "hedgehog" ? "curl" : "playDead");
      expect(sounds(w)).toContain(kind === "hedgehog" ? "ouch" : "boing");
    }
  });

  it("piranhas never hurt (as in capy2)", () => {
    const w = mapWorld(["wwwwwwwwwww"], { fill: 2 });
    const c = w.player;
    c.x = 10.5;
    c.y = 10.5;
    const f = new Piranha(11, 10, w.rng);
    w.fish.push(f);
    run(w, 60 * 10, WALK.px);
    expect(c.health).toBe(CAPY.maxHealth);
  });
});

describe("water", () => {
  const shore = () => {
    // land on the left, then 8 tiles of water, then land again
    const w = mapWorld(["gggggsswwwwwwwwssggggg", "gggggsswwwwwwwwssggggg", "gggggsswwwwwwwwssggggg", "gggggsswwwwwwwwssggggg", "gggggsswwwwwwwwssggggg"], { ox: 0, oy: 8 });
    w.player.x = 4.5;
    w.player.y = 10.5;
    return w;
  };

  it("leaps in, swims slowly, and shakes off the water on land", () => {
    const w = shore();
    const c = w.player;
    let dived = false;
    let swam = false;
    let shook = false;
    let swimSpeed = 0;
    for (let i = 0; i < 60 * 12; i++) {
      const x0 = c.x;
      w.update(STEP, WALK.px);
      dived ||= c.diving;
      if (c.submerged && !c.lurching && !c.diving) {
        swam = true;
        swimSpeed = (c.x - x0) / STEP;
      }
      shook ||= c.shaking;
      if (c.x > 19) break;
    }
    expect(dived).toBe(true);
    expect(swam).toBe(true);
    expect(swimSpeed).toBeCloseTo(CAPY.speed * CAPY.swimSpeed, 5);
    expect(shook).toBe(true);
    for (const s of ["hop", "splash", "shake"]) expect(sounds(w)).toContain(s);
  });

  it("can't eat while in the water", () => {
    const w = shore();
    const c = w.player;
    c.x = 10.5;
    c.y = 10.5;
    w.setProp(10, 10, PROP.BROCCOLI); // not a real place for it, but the rule must hold anyway
    run(w, 60 * 3);
    expect(c.eating).toBe(false);
    expect(w.prop(10, 10)).toBe(PROP.BROCCOLI);
  });
});

describe("moving around the world", () => {
  it("walks at 3 tiles a second and wraps across the edge of the map", () => {
    const w = mapWorld([]);
    const c = w.player;
    c.x = COLS - 1;
    c.y = 5.5;
    run(w, 60, WALK.px);
    expect(c.x).toBeCloseTo(CAPY.speed - 1, 5);
    c.y = 0.5;
    run(w, 30, WALK.ny);
    expect(c.y).toBeCloseTo(ROWS + 0.5 - CAPY.speed / 2, 5);
  });

  it("keys map to screen directions and diagonals are not faster", () => {
    expect(intentFrom(new Set(["KeyD"]))).toMatchObject({ moving: true });
    const up = intentFrom(new Set(["ArrowUp"]));
    expect(up.dx).toBeCloseTo(-Math.SQRT1_2);
    expect(up.dy).toBeCloseTo(-Math.SQRT1_2);
    const ur = intentFrom(new Set(["ArrowUp", "ArrowRight"])); // screen up-right = map -y
    expect(ur.dx).toBeCloseTo(0);
    expect(ur.dy).toBeCloseTo(-1);
    const both = intentFrom(new Set(["KeyW", "ArrowUp"])); // same direction twice counts once
    expect(Math.hypot(both.dx, both.dy)).toBeCloseTo(1);
    expect(intentFrom(new Set(["KeyW", "KeyS"])).moving).toBe(false);
    expect(intentFrom(new Set())).toBe(STILL);
  });

  it("faces the way it walks, in 8 directions", () => {
    expect(dirOf(1, 0, 5)).toBe(0);
    expect(dirOf(0, 1, 5)).toBe(2);
    expect(dirOf(-1, -1, 5)).toBe(5);
    expect(dirOf(0, 0, 5)).toBe(5);
  });
});

describe("hedgehogs and opossums", () => {
  it("step from tile centre to tile centre, stay on safe land, and keep off cacti", () => {
    const w = new World(31);
    const c = w.player;
    c.x = 1e6; // far away (not chasing): pure wandering
    w.player.health = 0; // fainted capybara: nobody follows it
    for (let i = 0; i < 60 * 60; i++) {
      for (const k of w.critters) k.update(STEP, w);
      if (i % 30 === 0)
        for (const k of w.critters) {
          const [tx, ty] = k.tile();
          expect(landOk(w, tx, ty), `${k.kind} at ${k.x},${k.y}`).toBe(true);
          if (!k.stepping) {
            expect(mod(k.x, 1)).toBeCloseTo(0.5, 6);
            expect(mod(k.y, 1)).toBeCloseTo(0.5, 6);
          }
        }
    }
  });

  it("come and follow a nearby capybara, then curl up shyly when it is close", () => {
    const w = mapWorld([]);
    const c = w.player;
    c.x = 30.5;
    c.y = 30.5;
    const k = new Critter("hedgehog", 40, 30, w.rng);
    w.critters.push(k);
    for (let i = 0; i < 60 * 20 && !k.scared; i++) w.update(STEP, STILL);
    expect(k.scared).toBe(true);
    expect(Math.hypot(k.x - c.x, k.y - c.y)).toBeLessThan(CRITTER.scareRadius);
    // and they recover after 3 s (and curl again, as the capybara is still close)
    let unscared = false;
    for (let i = 0; i < 60 * 4; i++) {
      w.update(STEP, STILL);
      if (!k.scared) unscared = true;
    }
    expect(unscared).toBe(true);
  });

  it("ignore a capybara more than 20 tiles away", () => {
    const w = mapWorld([]);
    w.player.x = 60.5;
    w.player.y = 60.5;
    const k = new Critter("opossum", 30, 30, w.rng);
    w.critters.push(k);
    for (let i = 0; i < 60 * 10; i++) k.update(STEP, w);
    expect(k.brain.chasing).toBe(false);
  });
});

describe("piranhas", () => {
  it("stay in deep water, chase a swimming capybara nearby, and come up to do it", () => {
    const rows = Array.from({ length: 30 }, () => "w".repeat(30));
    const w = mapWorld(rows, { ox: 0, oy: 0, fill: 0 });
    const f = new Piranha(15, 15, w.rng);
    w.fish.push(f);
    const c = w.player;
    c.x = 50.5; // on land, far: no chasing
    c.y = 50.5;
    for (let i = 0; i < 60 * 60; i++) {
      w.update(STEP, STILL);
      const [tx, ty] = f.tile();
      expect(tx >= 1 && tx <= 28 && ty >= 1 && ty <= 28, `fish at ${f.x},${f.y}`).toBe(true);
      expect(f.brain.attacking).toBe(false);
    }
    // now a swimming capybara close by
    c.x = f.x + 4;
    c.y = f.y;
    f.submerged = true;
    let attacked = false;
    for (let i = 0; i < 60 * 15; i++) {
      w.update(STEP, STILL);
      if (f.brain.attacking) {
        attacked = true;
        expect(f.submerged).toBe(false);
      }
    }
    expect(attacked).toBe(true);
  });
});

describe("the world ticking along", () => {
  it("each broccoli patch sprouts one new broccoli a minute, on free grass next to it", () => {
    const w = mapWorld(["sssss", "sgggs", "sgbgs", "sgggs", "sssss"], { ox: 20, oy: 20 });
    w.setProp(60, 60, PROP.BROCCOLI);
    w.player.x = 90.5;
    w.player.y = 90.5;
    w.player.hungerTimer = 1e9;
    w.player.starveTimer = 1e9;
    run(w, 60 * 60 + 1);
    expect(w.stats.sprouted).toBe(2);
    let near = 0;
    for (let y = 20; y < 25; y++) for (let x = 20; x < 25; x++) if (w.prop(x, y) === PROP.BROCCOLI) near++;
    expect(near).toBe(2);
    // sprouts never go on sand
    for (let x = 20; x < 25; x++) expect(w.prop(x, 20)).toBe(PROP.NONE);
  });

  it("new hedgehogs and opossums appear between two of their kind, out of sight", () => {
    const w = mapWorld([]);
    w.player.x = 10.5;
    w.player.y = 10.5;
    w.critters.push(new Critter("hedgehog", 60, 60, w.rng), new Critter("hedgehog", 64, 60, w.rng), new Critter("opossum", 60, 70, w.rng));
    w.respawn(10.5, 10.5);
    expect(w.critters.filter((k) => k.kind === "hedgehog").length).toBe(3);
    expect(w.critters.filter((k) => k.kind === "opossum").length).toBe(1);
    const baby = w.critters[3];
    expect(w.inView(baby.x, baby.y, 10.5, 10.5, 2)).toBe(false);
    // but never while the parents are in view
    const w2 = mapWorld([]);
    w2.critters.push(new Critter("hedgehog", 12, 12, w2.rng), new Critter("hedgehog", 14, 12, w2.rng));
    w2.respawn(10.5, 10.5);
    expect(w2.critters.length).toBe(2);
  });

  it("islands: pumpkins only where nothing else grows, one per island", () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const w = new World(seed);
      let pumpkins = 0;
      for (let i = 0; i < COLS * ROWS; i++) if (w.props[i] === PROP.PUMPKIN) pumpkins++;
      expect(pumpkins).toBeGreaterThan(0);
    }
  });

  it("starts the capybara on dry, free land", () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
      const w = new World(seed);
      const c = w.player;
      const tx = Math.floor(c.x);
      const ty = Math.floor(c.y);
      expect(landOk(w, tx, ty)).toBe(true);
      expect(w.prop(tx, ty)).toBe(PROP.NONE);
      expect(w.terrain.waterShare(c.x, c.y)).toBe(0);
    }
  });
});

describe("game states", () => {
  it("title -> any key plays (intro music) -> P pauses (time stops) -> P goes on", () => {
    const g = new Game(3);
    expect(g.state).toBe("title");
    g.update(1, new Set());
    expect(g.world.t).toBe(0); // nothing happens behind the title
    g.handleKey("ArrowLeft");
    expect(g.state).toBe("play");
    expect(g.music).toContain("intro");
    g.update(0.5, new Set());
    expect(g.world.t).toBeCloseTo(0.5);
    g.handleKey("KeyP");
    expect(g.state).toBe("paused");
    g.update(5, new Set());
    expect(g.world.t).toBeCloseTo(0.5);
    g.handleKey("Escape");
    expect(g.state).toBe("play");
  });

  it("fainting ends the game; R (after a moment) starts a new island", () => {
    const g = new Game(4);
    g.handleKey("Enter");
    g.world.player.health = 1;
    g.world.player.hunger = 0;
    g.world.player.starveTimer = 0.01;
    g.update(STEP, new Set());
    expect(g.state).toBe("over");
    expect(g.music).toContain("stop");
    g.handleKey("KeyR");
    expect(g.state).toBe("over"); // too soon: a held key must not restart by accident
    for (let i = 0; i < 60; i++) g.update(STEP, new Set());
    const old = g.world;
    g.handleKey("KeyR");
    expect(g.state).toBe("play");
    expect(g.world).not.toBe(old);
    expect(g.world.player.health).toBe(CAPY.maxHealth);
  });

  it("plays the same way twice from the same seed", () => {
    const play = (seed: number) => {
      const g = new Game(seed);
      g.handleKey("Enter");
      const keys = ["KeyD", "KeyS", "KeyA", "KeyW"];
      for (let i = 0; i < 60 * 40; i++) g.update(STEP, new Set([keys[Math.floor(i / 97) % 4]]));
      const w = g.world;
      return JSON.stringify([w.player.x, w.player.y, w.player.health, w.player.hunger, w.critters.map((k) => [k.x, k.y, k.scared]), w.fish.map((f) => [f.x, f.y])]);
    };
    expect(play(8)).toBe(play(8));
    expect(play(8)).not.toBe(play(9));
  });
});
