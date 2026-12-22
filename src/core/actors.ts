/**
 * Everything that moves: the capybara, the hedgehogs and opossums, and the piranhas
 * (capy2: entities/*.py, ai/*.py, animation/walk_animator.py).
 *
 * Positions are the centre of the animal, in map tiles; tile (i, j) covers [i, i+1) x [j, j+1),
 * so an animal stands on tile (floor(x), floor(y)). capy2 mixed two conventions (the
 * capybara's x was its tile corner, the neighbours' x their centre, both then drawn half a
 * tile further), which put every neighbour on a tile corner. PORT_NOTES.md lists such fixes.
 */
import { CAPY, COLS, CRITTER, FISH, ROWS } from "./config";
import type { Rng } from "./rng";
import { ALL8, CARDINALS, GRASS, SAND, WATER, mod, wrapDelta } from "./terrain";
import type { World } from "./world";

export interface Intent {
  dx: number;
  dy: number;
  moving: boolean;
}

export const STILL: Readonly<Intent> = Object.freeze({ dx: 0, dy: 0, moving: false });

/** Which of the 8 baked directions a map-space heading points to (0 = +x, counting toward +y). */
export function dirOf(dx: number, dy: number, fallback: number): number {
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return fallback;
  return mod(Math.round(Math.atan2(dy, dx) / (Math.PI / 4)), 8);
}

/** Wrapped distance between two map points. */
export function wrapDist(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(wrapDelta(ax, bx, COLS), wrapDelta(ay, by, ROWS));
}

/**
 * The gentle procedural sway on top of the baked walk cycle (WalkAnimator, made smaller
 * because the legs now really walk). Returns screen-pixel offsets.
 */
export class Sway {
  phase = 0;
  update(dt: number, speed: number, moving: boolean): void {
    if (moving) this.phase += dt * speed * 6;
    else this.phase *= Math.pow(0.8, dt * 60); // damp at the same rate at any frame rate
  }
  offsets(amp = 1): [number, number] {
    return [Math.cos(this.phase * 0.5) * 1.0 * amp, Math.sin(this.phase) * 1.2 * amp];
  }
}

// ===========================================================================
// The capybara
// ===========================================================================
export type BumpCause = "cactus" | "hedgehog" | "opossum";

export class Capybara {
  x: number;
  y: number;
  dir = 0; // facing down-right at first, like capy2's sprite
  hunger = CAPY.maxHunger;
  health = CAPY.maxHealth;
  hungerTimer = CAPY.hungerEvery;
  starveTimer = CAPY.starveEvery;
  regenTimer = 0;
  invincible = 0;

  water = 0; // footprint share over water, this frame
  wet = false;
  shaking = false;
  shakeTimer = 0;
  diving = false;
  diveTimer = 0;
  lurching = false;
  lurchTimer = 0;
  rippleTimer = 0;
  /** was it swimming last frame (to hear it climb out) */
  private wasSubmerged = false;

  eating = false;
  eatTimer = 0;
  eatTile: [number, number] | null = null;

  bouncing = false;
  bounceTimer = 0;
  bounceVec: [number, number] = [0, 0];
  lastBump: BumpCause | null = null;

  moving = false;
  /** distance walked (tiles), drives the walk cycle */
  stride = 0;
  /** seconds in the current pose, for idle / eat / shake animation */
  clock = 0;
  sway = new Sway();
  /** how many times health went down, and food eaten (for tests and the debug view) */
  hurtCount = 0;
  eaten = 0;

  constructor(x: number, y: number) {
    this.x = x;
    this.y = y;
  }

  get alive(): boolean {
    return this.health > 0;
  }

  /** Drawn as swimming (only the head and back above water) rather than standing. */
  get submerged(): boolean {
    return this.water > CAPY.submergedAt && !this.diving;
  }

  update(dt: number, intent: Intent, w: World): void {
    this.clock += dt;
    this.updateNeeds(dt, w);

    // --- water: dive in, swim, shake off ------------------------------------
    const water = (this.water = w.terrain.waterShare(this.x, this.y));
    const onLand = water <= CAPY.swimAt;
    if (this.wet && onLand && !this.shaking) {
      this.shaking = true;
      this.shakeTimer = CAPY.shakeTime;
      this.wet = false;
      this.diving = false;
      this.clock = 0;
      w.sound("shake", this.x);
    }
    if (!this.wet && !this.shaking && water > CAPY.diveAt && !this.diving) {
      this.diving = true;
      this.diveTimer = CAPY.diveTime;
      w.sound("hop", this.x);
    }
    if (water > CAPY.wetAt) this.wet = true;
    // climbing out of deep water into the shallows (the shake comes later, on dry land)
    const sub = this.submerged;
    if (this.wasSubmerged && !sub && !this.diving) w.sound("wade", this.x);
    this.wasSubmerged = sub;

    let mult = 1;
    if (water > CAPY.swimAt) mult *= CAPY.swimSpeed;
    if (this.shaking) {
      mult *= CAPY.shakeSpeed;
      this.shakeTimer -= dt;
      if (this.shakeTimer <= 0) this.shaking = false;
      else if (w.fxRng.random() < 0.4 * dt * 60)
        w.fx.burst(this.x, this.y, w.groundZ(this.x, this.y), 3, [150, 210, 255], { z: 16, up: 70 });
    }
    if (this.diving) {
      mult *= CAPY.diveSpeed;
      this.diveTimer -= dt;
      if (this.diveTimer <= 0) {
        this.diving = false;
        this.lurching = true;
        this.lurchTimer = CAPY.lurchTime;
        const z = w.groundZ(this.x, this.y);
        w.fx.burst(this.x, this.y, z, 14, [160, 215, 255], { z: 4, up: 110 });
        w.fx.ring(this.x, this.y, z, 0.9, 1.0);
        w.sound("splash", this.x);
      }
    }
    if (this.lurching) {
      mult += (this.lurchTimer / CAPY.lurchTime) * CAPY.lurchBoost;
      this.lurchTimer -= dt;
      if (this.lurchTimer <= 0) this.lurching = false;
    }

    this.updateEating(dt, intent, w);

    // --- bumping into cacti and land animals ----------------------------------
    if (!this.bouncing) {
      const tx = Math.floor(this.x);
      const ty = Math.floor(this.y);
      if (w.isObstacle(tx, ty)) {
        const vx = wrapDelta(this.x, tx + 0.5, COLS);
        const vy = wrapDelta(this.y, ty + 0.5, ROWS);
        const dot = intent.dx * vx + intent.dy * vy;
        // walking into it, or somehow standing in it: bounce. Walking out of it: let go.
        if ((intent.moving && dot > 0.05) || !intent.moving) this.startBounce(intent, "cactus", w);
      }
      if (!this.bouncing && intent.moving)
        for (const c of w.critters) {
          if (wrapDist(this.x, this.y, c.x, c.y) < CAPY.bumpRadius) {
            this.startBounce(intent, c.kind, w);
            c.scare(w);
            break;
          }
        }
    }

    // --- move ------------------------------------------------------------------
    let mdx = 0;
    let mdy = 0;
    if (this.bouncing) {
      const speed = CAPY.bounceDist / CAPY.bounceTime;
      mdx = this.bounceVec[0] * speed * dt;
      mdy = this.bounceVec[1] * speed * dt;
      this.bounceTimer -= dt;
      if (this.bounceTimer <= 0) this.bouncing = false;
    } else if (intent.moving) {
      mdx = intent.dx * CAPY.speed * mult * dt;
      mdy = intent.dy * CAPY.speed * mult * dt;
    }
    this.x = mod(this.x + mdx, COLS);
    this.y = mod(this.y + mdy, ROWS);
    const wasMoving = this.moving;
    this.moving = intent.moving && !this.bouncing;
    if (this.moving !== wasMoving) this.clock = 0;
    if (intent.moving && !this.bouncing) this.dir = dirOf(intent.dx, intent.dy, this.dir);
    this.stride += Math.hypot(mdx, mdy);
    this.sway.update(dt, CAPY.speed * (water > CAPY.swimAt ? 0.33 : 1), this.moving);
    // swimming leaves soft rings behind
    if (this.submerged) {
      this.rippleTimer -= dt;
      if (this.rippleTimer <= 0) {
        this.rippleTimer = this.moving ? 0.45 : 1.3;
        w.fx.ring(this.x, this.y, 0, this.moving ? 1.0 : 1.6, this.moving ? 1.1 : 0.9);
        if (this.moving) w.sound("paddle", this.x);
      }
    }
  }

  /** Hunger ticks down; an empty tummy hurts; a full one heals. */
  private updateNeeds(dt: number, w: World): void {
    this.hungerTimer -= dt;
    if (this.hungerTimer <= 0) {
      this.hungerTimer = CAPY.hungerEvery;
      if (this.hunger > 0) {
        this.hunger--;
        if (this.hunger <= 3) w.sound("hungry", this.x, this.hunger);
      }
    }
    if (this.hunger <= 0) {
      this.starveTimer -= dt;
      if (this.starveTimer <= 0) {
        this.starveTimer = CAPY.starveEvery;
        this.hurt(w);
      }
    } else this.starveTimer = CAPY.starveEvery;

    if (this.invincible > 0) this.invincible = Math.max(0, this.invincible - dt);

    if (this.hunger >= CAPY.regenFrom) {
      const every = this.hunger < CAPY.maxHunger ? CAPY.regenSlow : CAPY.regenFast;
      this.regenTimer += dt;
      if (this.regenTimer >= every) {
        this.regenTimer = 0;
        if (this.health < CAPY.maxHealth) {
          this.health++;
          w.sound("heal", this.x, this.health);
        }
      }
    } else this.regenTimer = 0;
  }

  private hurt(w: World): void {
    if (this.health <= 0) return;
    this.health--;
    this.hurtCount++;
    if (this.health <= 0) w.sound("faint", this.x);
    else w.sound("ouch", this.x);
  }

  /** Stand still on food (dry feet) to eat it; walking, swimming or shaking stops the meal. */
  private updateEating(dt: number, intent: Intent, w: World): void {
    const busy = intent.moving || this.shaking || this.diving || this.water > CAPY.diveAt;
    if (busy) {
      if (this.eating) this.clock = 0;
      this.eating = false;
      this.eatTimer = 0;
      this.eatTile = null;
      return;
    }
    const tx = mod(Math.floor(this.x), COLS);
    const ty = mod(Math.floor(this.y), ROWS);
    if (!this.eating) {
      if (w.isFood(tx, ty)) {
        this.eating = true;
        this.eatTimer = CAPY.eatTime;
        this.eatTile = [tx, ty];
        this.clock = 0;
      }
      return;
    }
    // the food may have gone meanwhile (it never does today, but stay safe)
    if (!this.eatTile || !w.isFood(this.eatTile[0], this.eatTile[1])) {
      this.eating = false;
      this.eatTile = null;
      return;
    }
    const before = this.eatTimer;
    this.eatTimer -= dt;
    const z = w.groundZ(this.x, this.y);
    if (w.fxRng.random() < 0.3 * dt * 60) {
      const g = w.fxRng.randint(100, 200);
      w.fx.burst(this.x, this.y, z, 2, [40, g, 40], { kind: "bit", z: 14, up: 50, spread: 0.6 });
    }
    // a munch sound on every bite (three bites per meal)
    if (Math.floor(before / 0.5) !== Math.floor(this.eatTimer / 0.5) && this.eatTimer > 0)
      w.sound(w.prop(this.eatTile[0], this.eatTile[1]) === PROP.PUMPKIN ? "crunch" : "munch", this.x);
    if (this.eatTimer <= 0) {
      const [ex, ey] = this.eatTile;
      const kind = w.takeProp(ex, ey);
      this.eating = false;
      this.eatTile = null;
      this.clock = 0;
      this.eaten++;
      // capy2 meant +1 / +1 for broccoli and +2 / +2 for a pumpkin, but added the health twice
      const big = kind === PROP.PUMPKIN;
      this.hunger = Math.min(CAPY.maxHunger, this.hunger + (big ? 2 : 1));
      this.health = Math.min(CAPY.maxHealth, this.health + (big ? 2 : 1));
      w.fx.burst(this.x, this.y, z, big ? 18 : 10, [255, 255, 200], { kind: "spark", z: 18, up: 90 });
      w.sound(big ? "yum" : "gulp", this.x);
    }
  }

  private startBounce(intent: Intent, cause: BumpCause, w: World): void {
    this.bouncing = true;
    this.bounceTimer = CAPY.bounceTime;
    this.lastBump = cause;
    this.clock = 0;
    if (intent.moving) this.bounceVec = [-intent.dx, -intent.dy];
    else {
      const a = w.rng.uniform(0, Math.PI * 2);
      this.bounceVec = [Math.cos(a), Math.sin(a)];
    }
    this.eating = false;
    this.eatTile = null;
    // an opossum is soft; a cactus or a hedgehog's spikes hurt
    if (cause === "opossum") w.sound("boing", this.x);
    else w.sound("recoil", this.x);
    if (cause !== "opossum" && this.invincible <= 0) {
      this.invincible = CAPY.invincible;
      this.hurt(w);
      w.shake = Math.max(w.shake, 0.25);
    }
  }
}

// ===========================================================================
// Props (the original's Broccoli / Cactus / Pumpkin classes are just kinds now)
// ===========================================================================
export const PROP = { NONE: 0, BROCCOLI: 1, CACTUS: 2, PUMPKIN: 3 } as const;
export type PropKind = (typeof PROP)[keyof typeof PROP];

// ===========================================================================
// Hedgehogs and opossums: they step from tile centre to tile centre like a chess rook
// ===========================================================================
export type CritterKind = "hedgehog" | "opossum";

/** May a land animal stand on this tile? Dry land with no water around it and no cactus. */
export function landOk(w: World, tx: number, ty: number): boolean {
  const t = w.terrain.grid.get(tx, ty);
  if (t !== GRASS && t !== SAND) return false;
  for (const [dy, dx] of ALL8) if (w.terrain.grid.get(tx + dx, ty + dy) === WATER) return false;
  return !w.isObstacle(tx, ty);
}

/** Wander, idle, follow the capybara around, turn away from trouble (ai/hedgehog_ai.py). */
export class WanderBrain {
  timer: number;
  moving = false;
  dx = 0;
  dy = 0;
  chasing = false;
  avoid = 0;

  constructor(private rng: Rng) {
    this.timer = rng.uniform(2, 5);
  }

  think(dt: number, c: Critter, w: World): Intent {
    if (this.avoid > 0) {
      this.avoid -= dt;
      if (this.blocked(c, w)) this.turnAway(c, w);
      return this.intent();
    }
    // every hedgehog and opossum is a friend: they come and follow the capybara
    const p = w.player;
    this.chasing = !!p && p.alive && wrapDist(c.x, c.y, p.x, p.y) <= CRITTER.chaseRadius;
    if (this.chasing) this.follow(c, w);
    else {
      this.timer -= dt;
      if (this.timer <= 0) this.newState(c, w);
      if (this.moving && this.blocked(c, w)) this.turnAway(c, w);
    }
    return this.intent();
  }

  intent(): Intent {
    return { dx: this.dx, dy: this.dy, moving: this.moving };
  }

  /** Head for the capybara along the better axis, but keep away from the other followers. */
  private follow(c: Critter, w: World): void {
    const p = w.player;
    let ax = wrapDelta(c.x, p.x, COLS);
    let ay = wrapDelta(c.y, p.y, ROWS);
    const d = Math.hypot(ax, ay);
    if (d > 0) {
      ax /= d;
      ay /= d;
    }
    let sx = 0;
    let sy = 0;
    for (const o of w.critters) {
      if (o === c) continue;
      const ox = wrapDelta(o.x, c.x, COLS);
      const oy = wrapDelta(o.y, c.y, ROWS);
      const d2 = ox * ox + oy * oy;
      if (d2 > 0 && d2 < 4) {
        const dd = Math.sqrt(d2);
        sx += ox / dd;
        sy += oy / dd;
      }
    }
    const tx = ax + sx * 2.5;
    const ty = ay + sy * 2.5;
    const primary: [number, number] = Math.abs(tx) >= Math.abs(ty) ? [tx > 0 ? 1 : -1, 0] : [0, ty > 0 ? 1 : -1];
    const secondary: [number, number] = Math.abs(tx) >= Math.abs(ty) ? [0, ty > 0 ? 1 : -1] : [tx > 0 ? 1 : -1, 0];
    for (const [dx, dy] of [primary, secondary, ...CARDINALS.map(([a, b]) => [b, a] as [number, number])]) {
      if (c.canStep(dx, dy, w)) {
        this.dx = dx;
        this.dy = dy;
        this.moving = true;
        return;
      }
    }
    this.moving = false;
  }

  private newState(c: Critter, w: World): void {
    this.timer = this.rng.uniform(2, 5);
    if (this.moving) {
      if (this.rng.random() < 0.6) {
        this.moving = false;
        this.dx = this.dy = 0;
      } else if (this.rng.random() < 0.2) this.randomDir(c, w);
    } else if (this.rng.random() < 0.3) {
      this.moving = true;
      this.randomDir(c, w);
    } else if (this.rng.random() < 0.3) this.randomDir(c, w); // just look around
  }

  randomDir(c: Critter, w: World): void {
    const dirs = this.otherDirs();
    for (const [dx, dy] of dirs)
      if (c.canStep(dx, dy, w)) {
        this.dx = dx;
        this.dy = dy;
        return;
      }
    this.dx = this.dy = 0;
    this.moving = false;
  }

  turnAway(c: Critter, w: World): void {
    this.timer = this.rng.uniform(1, 3);
    this.avoid = 0.8;
    for (const [dx, dy] of this.otherDirs())
      if (c.canStep(dx, dy, w)) {
        this.dx = dx;
        this.dy = dy;
        return;
      }
    this.dx = -this.dx;
    this.dy = -this.dy;
  }

  private otherDirs(): [number, number][] {
    const dirs: [number, number][] = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ].filter(([dx, dy]) => !(dx === this.dx && dy === this.dy)) as [number, number][];
    this.rng.shuffle(dirs);
    return dirs;
  }

  private blocked(c: Critter, w: World): boolean {
    return !c.canStep(this.dx, this.dy, w);
  }
}

export class Critter {
  readonly kind: CritterKind;
  x: number;
  y: number;
  target: [number, number];
  stepping = false;
  stepDir: [number, number] = [0, 0];
  scared = false;
  scaredTimer = 0;
  /** seconds before this one makes another bump sound with a neighbour */
  nudgeCool = 0;
  dir: number;
  brain: WanderBrain;
  stride = 0;
  clock = 0;
  moving = false;
  sway = new Sway();

  constructor(kind: CritterKind, tx: number, ty: number, rng: Rng) {
    this.kind = kind;
    this.x = tx + 0.5;
    this.y = ty + 0.5;
    this.target = [this.x, this.y];
    this.dir = rng.randrange(4) * 2;
    this.brain = new WanderBrain(rng);
    this.clock = rng.uniform(0, 3);
  }

  get speed(): number {
    return this.brain.chasing ? CRITTER.chase : CRITTER.wander;
  }

  tile(): [number, number] {
    return [mod(Math.floor(this.x), COLS), mod(Math.floor(this.y), ROWS)];
  }

  /** Is the neighbouring tile (dx, dy) a safe place to step to? */
  canStep(dx: number, dy: number, w: World): boolean {
    if (dx === 0 && dy === 0) return false;
    const [tx, ty] = this.tile();
    return landOk(w, tx + dx, ty + dy);
  }

  scare(w: World): void {
    if (!this.scared) w.soundAt(this.kind === "hedgehog" ? "curl" : "playDead", this.x, this.y);
    this.scared = true;
    this.scaredTimer = CRITTER.scaredTime;
    this.stepping = false;
    this.target = [this.x, this.y];
    this.clock = 0;
  }

  update(dt: number, w: World): void {
    this.clock += dt;
    let move: [number, number] | null = null;

    if (!this.scared) {
      if (!this.stepping) {
        const it = this.brain.think(dt, this, w);
        if (it.dx || it.dy) this.dir = dirOf(it.dx, it.dy, this.dir);
        if (it.moving && this.canStep(it.dx, it.dy, w)) {
          const [tx, ty] = this.tile();
          this.stepping = true;
          this.target = [tx + it.dx + 0.5, ty + it.dy + 0.5];
          this.stepDir = [it.dx, it.dy];
        }
      }
      if (this.stepping) {
        const dx = wrapDelta(this.x, this.target[0], COLS);
        const dy = wrapDelta(this.y, this.target[1], ROWS);
        const d = Math.hypot(dx, dy);
        const step = this.speed * dt;
        if (d <= step * 1.1) {
          // arrived: snap to the tile centre (wrapped)
          this.x = mod(this.target[0], COLS);
          this.y = mod(this.target[1], ROWS);
          this.stepping = false;
          this.stride += d;
        } else move = [(dx / d) * step, (dy / d) * step];
      }
    }

    // safety net: a land animal must never end up in the water
    if (w.terrain.waterShare(this.x, this.y) > 0.1) this.rescue(w);

    // the capybara coming close is scary
    const p = w.player;
    if (p && p.alive && !this.scared && wrapDist(this.x, this.y, p.x, p.y) < CRITTER.scareRadius) this.scare(w);

    if (this.scared) {
      this.scaredTimer -= dt;
      this.unstack(w);
      if (this.scaredTimer <= 0) {
        this.scared = false;
        w.soundAt(this.kind === "hedgehog" ? "uncurl" : "getUp", this.x, this.y);
        this.clock = 0;
        this.brain.randomDir(this, w);
        this.brain.avoid = 1.0;
        this.brain.moving = true;
        const [tx, ty] = this.tile();
        if (!landOk(w, tx, ty)) this.hopToFreeTile(w, 2);
      }
      this.moving = false;
      this.sway.update(dt, this.speed, false);
      return;
    }

    // bumping into another neighbour: turn away calmly (with a soft tap, now and then)
    this.nudgeCool -= dt;
    for (const o of w.critters)
      if (o !== this && wrapDist(this.x, this.y, o.x, o.y) < CRITTER.keepApart) {
        this.brain.turnAway(this, w);
        if (this.nudgeCool <= 0 && o.nudgeCool <= 0) {
          w.soundAt("nudge", this.x, this.y);
          this.nudgeCool = o.nudgeCool = CRITTER.nudgeEvery;
        }
        break;
      }

    if (move) {
      this.x = mod(this.x + move[0], COLS);
      this.y = mod(this.y + move[1], ROWS);
      this.stride += Math.hypot(move[0], move[1]);
    }
    const was = this.moving;
    this.moving = !!move;
    if (was !== this.moving) this.clock = 0;
    this.sway.update(dt, this.speed, this.moving);
  }

  /** Two frightened animals on the same spot: the newer one shuffles to a free neighbour tile. */
  private unstack(w: World): void {
    for (const o of w.critters) {
      if (o === this || !o.scared) continue;
      if (wrapDist(this.x, this.y, o.x, o.y) < 0.15) {
        const [tx, ty] = this.tile();
        for (const [dy, dx] of CARDINALS)
          if (landOk(w, tx + dx, ty + dy)) {
            this.x = mod(tx + dx + 0.5, COLS);
            this.y = mod(ty + dy + 0.5, ROWS);
            this.target = [this.x, this.y];
            w.soundAt("scoot", this.x, this.y);
            return;
          }
      }
    }
  }

  private rescue(w: World): void {
    this.stepping = false;
    this.brain.turnAway(this, w);
    this.brain.avoid = 1.5;
    this.hopToFreeTile(w, 4);
  }

  private hopToFreeTile(w: World, radius: number): void {
    const [tx, ty] = this.tile();
    for (let r = 1; r <= radius; r++)
      for (const [dy, dx] of CARDINALS)
        if (landOk(w, tx + dx * r, ty + dy * r)) {
          this.x = mod(tx + dx * r + 0.5, COLS);
          this.y = mod(ty + dy * r + 0.5, ROWS);
          this.target = [this.x, this.y];
          w.soundAt("scoot", this.x, this.y);
          return;
        }
  }
}

// ===========================================================================
// Piranhas: deep water only; they dive and surface, and chase a swimming capybara
// ===========================================================================
/** Deep water: the tile and all 8 around it are water. */
export function deepOk(w: World, tx: number, ty: number): boolean {
  if (w.terrain.grid.get(tx, ty) !== WATER) return false;
  for (const [dy, dx] of ALL8) if (w.terrain.grid.get(tx + dx, ty + dy) !== WATER) return false;
  return true;
}

export class FishBrain {
  timer: number;
  moving = false;
  dx = 0;
  dy = 0;
  attacking = false;

  constructor(private rng: Rng) {
    this.timer = rng.uniform(1, 3);
  }

  think(dt: number, f: Piranha, w: World): Intent {
    const p = w.player;
    this.attacking =
      !!p && p.alive && !f.submerged && w.terrain.waterShare(p.x, p.y) >= FISH.preyInWater && wrapDist(f.x, f.y, p.x, p.y) <= FISH.attackRadius;
    if (this.attacking) {
      const dx = wrapDelta(f.x, p.x, COLS);
      const dy = wrapDelta(f.y, p.y, ROWS);
      const d = Math.hypot(dx, dy);
      if (d > 0) {
        this.dx = dx / d;
        this.dy = dy / d;
        this.moving = true;
      } else this.moving = false;
    } else {
      this.timer -= dt;
      if (this.timer <= 0) {
        this.timer = this.rng.uniform(1, 3);
        if (this.moving) {
          if (this.rng.random() < 0.4) this.moving = false;
          else if (this.rng.random() < 0.3) this.randomDir(f, w);
        } else if (this.rng.random() < 0.6) {
          this.moving = true;
          this.randomDir(f, w);
        } else if (this.rng.random() < 0.3) this.randomDir(f, w);
      }
      if (this.moving && !f.canSwim(this.dx, this.dy, w)) this.turnAway(f, w);
    }
    return { dx: this.dx, dy: this.dy, moving: this.moving };
  }

  private randomDir(f: Piranha, w: World): void {
    const dirs: [number, number][] = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ].filter(([dx, dy]) => !(dx === this.dx && dy === this.dy)) as [number, number][];
    this.rng.shuffle(dirs);
    for (const [dx, dy] of dirs)
      if (f.canSwim(dx, dy, w)) {
        this.dx = dx;
        this.dy = dy;
        return;
      }
    this.dx = this.dy = 0;
    this.moving = false;
  }

  private turnAway(f: Piranha, w: World): void {
    this.randomDir(f, w);
    if (!this.moving) return;
    this.timer = this.rng.uniform(1, 2);
  }
}

export class Piranha {
  x: number;
  y: number;
  target: [number, number];
  swimming = false;
  submerged = false;
  submergeTimer: number;
  bubbleTimer = 0;
  dir: number;
  brain: FishBrain;
  clock = 0;
  moving = false;

  constructor(tx: number, ty: number, rng: Rng) {
    this.x = tx + 0.5;
    this.y = ty + 0.5;
    this.target = [this.x, this.y];
    this.submergeTimer = rng.uniform(1, 4);
    this.dir = rng.randrange(8);
    this.brain = new FishBrain(rng);
    this.clock = rng.uniform(0, 2);
  }

  get speed(): number {
    return FISH.speed * (this.brain.attacking ? FISH.attackSpeed : 1);
  }

  tile(): [number, number] {
    return [mod(Math.floor(this.x), COLS), mod(Math.floor(this.y), ROWS)];
  }

  /** May the fish head (dx, dy) from its tile? dx, dy may be fractional while chasing. */
  canSwim(dx: number, dy: number, w: World): boolean {
    if (dx === 0 && dy === 0) return false;
    const [tx, ty] = this.tile();
    return deepOk(w, Math.floor(tx + 0.5 + dx), Math.floor(ty + 0.5 + dy));
  }

  update(dt: number, w: World): void {
    this.clock += dt;
    this.submergeTimer -= dt;
    if (this.submergeTimer <= 0) {
      this.submerged = !this.submerged;
      this.submergeTimer = w.rng.uniform(4, 7);
      this.wake(w);
    }
    if (this.submerged) {
      if (this.brain.attacking) {
        this.submerged = false;
        this.submergeTimer = w.rng.uniform(4, 7);
        this.wake(w);
      } else {
        this.bubbleTimer -= dt;
        if (this.bubbleTimer <= 0) {
          this.bubbleTimer = w.fxRng.uniform(0.1, 0.3);
          w.fx.bubble(this.x, this.y);
        }
      }
    }

    if (!this.swimming) {
      const chasing = this.brain.attacking;
      const it = this.brain.think(dt, this, w);
      if (this.brain.attacking && !chasing) w.soundAt("lunge", this.x, this.y);
      if (it.moving && this.canSwim(it.dx, it.dy, w)) {
        const [tx, ty] = this.tile();
        this.swimming = true;
        this.target = [tx + 0.5 + it.dx, ty + 0.5 + it.dy];
      }
    }
    let moved = false;
    if (this.swimming) {
      const dx = wrapDelta(this.x, this.target[0], COLS);
      const dy = wrapDelta(this.y, this.target[1], ROWS);
      const d = Math.hypot(dx, dy);
      const step = this.speed * dt;
      this.dir = dirOf(dx, dy, this.dir);
      if (d <= step * 1.1) {
        this.x = mod(this.target[0], COLS);
        this.y = mod(this.target[1], ROWS);
        this.swimming = false;
      } else {
        const nx = mod(this.x + (dx / d) * step, COLS);
        const ny = mod(this.y + (dy / d) * step, ROWS);
        // the path between two deep-water tiles stays in water; check anyway
        if (w.terrain.grid.get(Math.floor(nx), Math.floor(ny)) === WATER) {
          this.x = nx;
          this.y = ny;
          moved = true;
        } else this.swimming = false;
      }
    }
    this.moving = moved;
  }

  private wake(w: World): void {
    if (this.submerged) {
      for (const [life, size] of [
        [1.5, 0.7],
        [1.2, 0.95],
        [0.9, 1.2],
      ])
        w.fx.ring(this.x, this.y, 0, life, size);
      w.soundAt("plunk", this.x, this.y);
    } else {
      w.fx.burst(this.x, this.y, 0, 10, [200, 230, 255], { z: 2, up: 80 });
      w.fx.ring(this.x, this.y, 0, 0.8, 0.8);
      w.soundAt("bloop", this.x, this.y);
    }
  }
}
