/**
 * The island and everyone on it (capy2: world/world.py plus the update half of main.py).
 */
import { Capybara, Critter, PROP, type PropKind, Piranha, deepOk, landOk, type Intent } from "./actors";
import { CAPY, COLS, ROWS, VIEW_R, WORLD } from "./config";
import { Effects } from "./fx";
import { Rng } from "./rng";
import { HEAR_RADIUS, MAX_QUEUED, type SoundCue, type SoundName } from "./sounds";
import { ALL8, CARDINALS, GRASS, SAND, Terrain, WATER, generateTerrain, mod, wrapDelta } from "./terrain";

export class World {
  readonly cols = COLS;
  readonly rows = ROWS;
  readonly rng: Rng;
  /** separate stream for looks only, so effects never change how the game plays */
  readonly fxRng: Rng;
  terrain: Terrain;
  /** prop kind per tile (PROP.*) and a look variant */
  props: Uint8Array;
  variants: Uint8Array;
  /** game time a prop appeared (for the little "pop" when broccoli sprouts); -1 = from the start */
  born: Float32Array;
  critters: Critter[] = [];
  fish: Piranha[] = [];
  player: Capybara;
  fx: Effects;
  sounds: SoundCue[] = [];
  t = 0;
  respawnTimer = 0;
  broccoliTimer = 0;
  /** screen shake left, seconds */
  shake = 0;
  /** how many animals and sprouts appeared after the start (for tests) */
  stats = { respawned: 0, sprouted: 0 };

  /**
   * A new island from a seed. Tests may pass their own `terrain` instead; then the island
   * starts bare (no props, no animals) and the test places what it needs.
   */
  constructor(seed: number, terrain?: Terrain) {
    this.rng = new Rng(seed);
    this.fxRng = new Rng(seed ^ 0x5eed);
    this.fx = new Effects(this.fxRng);
    this.props = new Uint8Array(COLS * ROWS);
    this.variants = new Uint8Array(COLS * ROWS);
    this.born = new Float32Array(COLS * ROWS).fill(-1);
    if (terrain) {
      this.terrain = terrain;
      this.player = new Capybara(CAPY.start[0], CAPY.start[1]);
      return;
    }
    const { grid, heights } = generateTerrain(COLS, ROWS, this.rng);
    this.terrain = new Terrain(grid, heights);
    this.spawnProps();
    this.seedAnimals();
    this.seedPumpkins();
    const [sx, sy] = this.safeStart();
    this.player = new Capybara(sx, sy);
  }

  /** For tests: put a prop on a tile. */
  setProp(tx: number, ty: number, kind: PropKind): void {
    this.place(tx, ty, kind);
  }

  // --- props ---------------------------------------------------------------
  private idx(tx: number, ty: number): number {
    return mod(ty, ROWS) * COLS + mod(tx, COLS);
  }
  prop(tx: number, ty: number): PropKind {
    return this.props[this.idx(tx, ty)] as PropKind;
  }
  isFood(tx: number, ty: number): boolean {
    const p = this.prop(tx, ty);
    return p === PROP.BROCCOLI || p === PROP.PUMPKIN;
  }
  isObstacle(tx: number, ty: number): boolean {
    return this.prop(tx, ty) === PROP.CACTUS;
  }
  private place(tx: number, ty: number, kind: PropKind, born = -1): void {
    const i = this.idx(tx, ty);
    this.props[i] = kind;
    this.variants[i] = this.rng.randrange(kind === PROP.BROCCOLI ? 3 : kind === PROP.CACTUS ? 2 : 1);
    this.born[i] = born;
  }
  /** Remove the prop on a tile (it was eaten) and say what it was. */
  takeProp(tx: number, ty: number): PropKind {
    const i = this.idx(tx, ty);
    const k = this.props[i] as PropKind;
    this.props[i] = PROP.NONE;
    return k;
  }

  /** Grass well inside a meadow gets broccoli or a cactus, half of the time. */
  private spawnProps(): void {
    const g = this.terrain.grid;
    for (let y = 0; y < ROWS; y++)
      for (let x = 0; x < COLS; x++) {
        if (g.get(x, y) !== GRASS) continue;
        if (g.count(CARDINALS, x, y, GRASS) >= 2 && !g.any(CARDINALS, x, y, SAND) && this.rng.random() < 0.5)
          this.place(x, y, this.rng.random() < 0.5 ? PROP.BROCCOLI : PROP.CACTUS);
      }
  }

  /** Hedgehogs and opossums near broccoli (2 : 1), piranhas in open water. */
  private seedAnimals(): void {
    const g = this.terrain.grid;
    const taken = new Set<number>();
    for (let y = 0; y < ROWS; y++)
      for (let x = 0; x < COLS; x++) {
        if (g.get(x, y) !== GRASS || this.prop(x, y) !== PROP.NONE) continue;
        let deep = true;
        for (const [dy, dx] of ALL8) if (g.get(x + dx, y + dy) !== GRASS) deep = false;
        if (!deep || taken.has(this.idx(x, y))) continue;
        let broccoli = false;
        for (const [dy, dx] of ALL8) if (this.prop(x + dx, y + dy) === PROP.BROCCOLI) broccoli = true;
        if (!broccoli || this.rng.random() >= 0.25) continue;
        let near = 0;
        for (const c of this.critters) if (Math.abs(wrapDelta(c.x, x + 0.5, COLS)) <= 5 && Math.abs(wrapDelta(c.y, y + 0.5, ROWS)) <= 5) near++;
        if (near >= 6) continue;
        this.critters.push(new Critter(this.rng.random() < 0.66 ? "hedgehog" : "opossum", x, y, this.rng));
        taken.add(this.idx(x, y));
      }
    for (let y = 0; y < ROWS; y++)
      for (let x = 0; x < COLS; x++) {
        if (!deepOk(this, x, y) || this.rng.random() >= 0.05) continue;
        let near = 0;
        for (const f of this.fish) if (Math.abs(wrapDelta(f.x, x + 0.5, COLS)) <= 8 && Math.abs(wrapDelta(f.y, y + 0.5, ROWS)) <= 8) near++;
        if (near < 2) this.fish.push(new Piranha(x, y, this.rng));
      }
  }

  /** Every island with grass and nothing else on it gets one pumpkin. */
  private seedPumpkins(): void {
    const g = this.terrain.grid;
    const seen = new Uint8Array(COLS * ROWS);
    for (let y = 0; y < ROWS; y++)
      for (let x = 0; x < COLS; x++) {
        if (seen[this.idx(x, y)] || g.get(x, y) === WATER) continue;
        const island: [number, number][] = [];
        const queue: [number, number][] = [[x, y]];
        seen[this.idx(x, y)] = 1;
        while (queue.length) {
          const [cx, cy] = queue.pop()!;
          island.push([cx, cy]);
          for (const [dy, dx] of CARDINALS) {
            const nx = mod(cx + dx, COLS);
            const ny = mod(cy + dy, ROWS);
            if (!seen[this.idx(nx, ny)] && g.get(nx, ny) !== WATER) {
              seen[this.idx(nx, ny)] = 1;
              queue.push([nx, ny]);
            }
          }
        }
        // sort so the pick does not depend on the flood-fill order
        island.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
        const grass = island.filter(([tx, ty]) => g.get(tx, ty) === GRASS);
        if (grass.length && !island.some(([tx, ty]) => this.prop(tx, ty) !== PROP.NONE)) {
          const [px, py] = this.rng.choice(grass);
          this.place(px, py, PROP.PUMPKIN);
        }
      }
  }

  /**
   * capy2 always started at map point (2, 2), which could be in the sea or on a cactus.
   * Start on the nearest dry, free tile to it instead.
   */
  private safeStart(): [number, number] {
    const [cx, cy] = [Math.floor(CAPY.start[0]), Math.floor(CAPY.start[1])];
    for (let r = 0; r < Math.max(COLS, ROWS); r++)
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const tx = mod(cx + dx, COLS);
          const ty = mod(cy + dy, ROWS);
          if (landOk(this, tx, ty) && this.prop(tx, ty) === PROP.NONE && !this.critters.some((c) => c.tile()[0] === tx && c.tile()[1] === ty))
            return [tx + 0.5, ty + 0.5];
        }
    return [CAPY.start[0], CAPY.start[1]];
  }

  // --- queries ------------------------------------------------------------
  /** Ground height (pixels) at a map point: where anything standing there touches the ground. */
  groundZ(x: number, y: number): number {
    return this.terrain.heightAt(x, y);
  }

  /** Is a map point inside the drawn window around (cx, cy)? (wrapped; `margin` extra tiles) */
  inView(x: number, y: number, cx: number, cy: number, margin = 1): boolean {
    return Math.abs(wrapDelta(cx, x, COLS)) <= VIEW_R + margin && Math.abs(wrapDelta(cy, y, ROWS)) <= VIEW_R + margin;
  }

  /**
   * A sound made by a neighbour at (x, y): heard only near the capybara (about the size of the
   * screen), so animals moving about out of sight never make noise.
   */
  soundAt(name: SoundName, x: number, y: number): void {
    const p = this.player;
    if (p && Math.hypot(wrapDelta(p.x, x, COLS), wrapDelta(p.y, y, ROWS)) > HEAR_RADIUS) return;
    this.sound(name, x);
  }

  sound(name: SoundName, x: number, step = 0): void {
    if (this.sounds.length >= MAX_QUEUED) return;
    const p = this.player;
    const pan = p ? Math.max(-1, Math.min(1, wrapDelta(p.x, x, COLS) / 12)) : 0;
    this.sounds.push({ name, pan, step });
  }

  // --- a step of play -------------------------------------------------------
  update(dt: number, intent: Intent): void {
    this.t += dt;
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt);
    const p = this.player;
    if (p.alive) {
      p.update(dt, intent, this);
      // only the neighbours near the camera are awake (as in capy2)
      for (const c of this.critters) if (this.inView(c.x, c.y, p.x, p.y)) c.update(dt, this);
      for (const f of this.fish) if (this.inView(f.x, f.y, p.x, p.y)) f.update(dt, this);
      this.respawnTimer += dt;
      if (this.respawnTimer >= WORLD.respawnEvery) {
        this.respawnTimer = 0;
        this.respawn(p.x, p.y);
      }
      this.broccoliTimer += dt;
      if (this.broccoliTimer >= WORLD.broccoliEvery) {
        this.broccoliTimer = 0;
        this.growBroccoli(p.x, p.y);
      }
    }
    this.fx.update(dt);
  }

  /**
   * New hedgehogs and opossums: two of a kind within 10 tiles of each other, both out of
   * sight, get a youngster between them (also out of sight, on safe dry land).
   */
  respawn(cx: number, cy: number): void {
    const g = this.terrain.grid;
    for (const kind of ["hedgehog", "opossum"] as const) {
      const group = this.critters.filter((c) => c.kind === kind);
      this.rng.shuffle(group);
      let done = false;
      for (let i = 0; i < group.length && !done; i++)
        for (let j = i + 1; j < group.length && !done; j++) {
          const a = group[i];
          const b = group[j];
          const vx = wrapDelta(a.x, b.x, COLS);
          const vy = wrapDelta(a.y, b.y, ROWS);
          if (Math.hypot(vx, vy) >= 10) continue;
          if (this.inView(a.x, a.y, cx, cy, 2) || this.inView(b.x, b.y, cx, cy, 2)) continue;
          const mx = mod(a.x + vx * 0.5 + this.rng.uniform(-1, 1), COLS);
          const my = mod(a.y + vy * 0.5 + this.rng.uniform(-1, 1), ROWS);
          if (this.inView(mx, my, cx, cy, 2)) continue;
          const tx = Math.floor(mx);
          const ty = Math.floor(my);
          if (g.get(tx, ty) === WATER || this.prop(tx, ty) !== PROP.NONE || !landOk(this, tx, ty)) continue;
          this.critters.push(new Critter(kind, tx, ty, this.rng));
          this.stats.respawned++;
          done = true;
        }
    }
  }

  /** Each patch of broccoli grows one sprout on a free grass tile next to it. */
  growBroccoli(cx: number, cy: number): void {
    const g = this.terrain.grid;
    const seen = new Uint8Array(COLS * ROWS);
    const sprouts: [number, number][] = [];
    for (let y = 0; y < ROWS; y++)
      for (let x = 0; x < COLS; x++) {
        if (seen[this.idx(x, y)] || this.prop(x, y) !== PROP.BROCCOLI) continue;
        const free = new Map<number, [number, number]>();
        const queue: [number, number][] = [[x, y]];
        seen[this.idx(x, y)] = 1;
        while (queue.length) {
          const [qx, qy] = queue.pop()!;
          for (const [dy, dx] of CARDINALS) {
            const nx = mod(qx + dx, COLS);
            const ny = mod(qy + dy, ROWS);
            const k = this.props[this.idx(nx, ny)];
            if (k === PROP.BROCCOLI && !seen[this.idx(nx, ny)]) {
              seen[this.idx(nx, ny)] = 1;
              queue.push([nx, ny]);
            } else if (k === PROP.NONE && g.get(nx, ny) === GRASS) free.set(this.idx(nx, ny), [nx, ny]);
          }
        }
        if (free.size) {
          const spots = [...free.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]);
          sprouts.push(this.rng.choice(spots));
        }
      }
    for (const [sx, sy] of sprouts) {
      this.place(sx, sy, PROP.BROCCOLI, this.t);
      this.stats.sprouted++;
      if (this.inView(sx + 0.5, sy + 0.5, cx, cy, -8)) this.sound("sprout", sx + 0.5);
    }
  }
}
