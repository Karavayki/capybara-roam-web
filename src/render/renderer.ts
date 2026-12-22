/**
 * Draws a frame (capy2: the render half of main.py, rendering/entity_renderer.py,
 * rendering/prop_renderer.py, core/particle.py's render).
 *
 * Every animal and prop is placed by the same rule: its sprite's feet go to the screen
 * point of its map position, lifted by the ground height there. capy2 instead nudged each
 * sprite by hand-tuned pixel offsets, which is why things floated or sank on slopes.
 */
import type { Renderer as PixiRenderer, Texture } from "pixi.js";
import { type Capybara, type Critter, PROP, type Piranha } from "../core/actors";
import { CAPY, COLS, ROWS, SH, SW, VIEW_R } from "../core/config";
import type { Particle } from "../core/fx";
import type { Game } from "../core/game";
import { WATER, mod, wrapDelta } from "../core/terrain";
import type { World } from "../core/world";
import type { Atlas, SpriteRef } from "./atlas";
import { canvasTexture, css, makeCanvas } from "./canvas";
import { Ground, iso } from "./ground";
import { Painter } from "./painter";
import { TextRenderer } from "./text";

interface Item {
  k: number;
  ref: SpriteRef;
  x: number;
  y: number;
  alpha: number;
  scale: number;
  tint: number;
}

/** Walk-cycle length in tiles: one full cycle of the baked frames per this much ground. */
const STRIDE = { capy: 0.62, hog: 0.2, possum: 0.26 };
const PROP_NAME: Record<number, string> = { [PROP.BROCCOLI]: "broccoli", [PROP.CACTUS]: "cactus", [PROP.PUMPKIN]: "pumpkin" };

const tex = canvasTexture;

/** Soft shadow blob, white so it can be tinted. */
function shadowCanvas(res: number): HTMLCanvasElement {
  const w = 64 * res;
  const h = 32 * res;
  const c = makeCanvas(w, h);
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  grad.addColorStop(0, "rgba(0,0,0,0.42)");
  grad.addColorStop(0.6, "rgba(0,0,0,0.28)");
  grad.addColorStop(1, "rgba(0,0,0,0)");
  g.setTransform(1, 0, 0, 0.5, 0, h / 4);
  g.fillStyle = grad;
  g.beginPath();
  g.arc(w / 2, h, w / 2, 0, Math.PI * 2);
  g.fill();
  return c;
}

function dotCanvas(r: number, res: number, soft: boolean): HTMLCanvasElement {
  const s = Math.ceil(r * 2 * res) + 2;
  const c = makeCanvas(s, s);
  const g = c.getContext("2d")!;
  if (soft) {
    const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.55, "rgba(255,255,255,0.9)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
  } else g.fillStyle = "#fff";
  g.beginPath();
  g.arc(s / 2, s / 2, r * res, 0, Math.PI * 2);
  g.fill();
  return c;
}

/** A thin 2:1 ellipse ring for ripples on the water (white, tinted when drawn). */
function ringCanvas(res: number): HTMLCanvasElement {
  const w = 64 * res;
  const h = 32 * res;
  const c = makeCanvas(w, h);
  const g = c.getContext("2d")!;
  g.strokeStyle = "rgba(255,255,255,0.95)";
  g.lineWidth = 1.6 * res;
  g.beginPath();
  g.ellipse(w / 2, h / 2, w / 2 - 2 * res, h / 2 - 2 * res, 0, 0, Math.PI * 2);
  g.stroke();
  return c;
}

/** A small glinting wave line for the water's surface. */
function glintCanvas(res: number): HTMLCanvasElement {
  const w = 14 * res;
  const h = 4 * res;
  const c = makeCanvas(w, h);
  const g = c.getContext("2d")!;
  g.strokeStyle = "rgba(255,255,255,0.9)";
  g.lineWidth = 1.2 * res;
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(1 * res, 2.5 * res);
  g.quadraticCurveTo(4 * res, 0.5 * res, 7 * res, 2 * res);
  g.quadraticCurveTo(10 * res, 3.5 * res, 13 * res, 1.5 * res);
  g.stroke();
  return c;
}

/** HUD dot: glossy and outlined, like capy2's dots but rounder. */
function hudDot(color: [number, number, number] | null, res: number): HTMLCanvasElement {
  const s = 22 * res;
  const c = makeCanvas(s, s);
  const g = c.getContext("2d")!;
  g.scale(res, res);
  g.beginPath();
  g.arc(11, 11, 9, 0, Math.PI * 2);
  g.fillStyle = "rgba(20,14,10,0.85)";
  g.fill();
  g.beginPath();
  g.arc(11, 11, 7, 0, Math.PI * 2);
  if (color) {
    const grad = g.createRadialGradient(8.5, 8, 1, 11, 11, 8);
    grad.addColorStop(0, css([Math.min(255, color[0] + 90), Math.min(255, color[1] + 90), Math.min(255, color[2] + 90)]));
    grad.addColorStop(0.5, css(color));
    grad.addColorStop(1, css([color[0] * 0.7, color[1] * 0.7, color[2] * 0.7]));
    g.fillStyle = grad;
  } else g.fillStyle = "rgba(70,64,60,0.9)";
  g.fill();
  if (color) {
    g.beginPath();
    g.ellipse(8.5, 7.5, 2.6, 1.8, -0.5, 0, Math.PI * 2);
    g.fillStyle = "rgba(255,255,255,0.75)";
    g.fill();
  }
  return c;
}

/** Shaded panel behind overlay text. */
function panelCanvas(w: number, h: number, res: number): HTMLCanvasElement {
  const c = makeCanvas(w * res, h * res);
  const g = c.getContext("2d")!;
  g.scale(res, res);
  const r = 18;
  g.beginPath();
  g.roundRect(2, 2, w - 4, h - 4, r);
  g.fillStyle = "rgba(28,22,18,0.78)";
  g.fill();
  g.lineWidth = 2;
  g.strokeStyle = "rgba(255,230,190,0.35)";
  g.stroke();
  return c;
}

export class Renderer {
  readonly p = new Painter();
  readonly ground = new Ground();
  readonly text = new TextRenderer();
  touch = false;
  private items: Item[] = [];
  private nItems = 0;
  private T: Record<string, Texture> = {};
  /** screen offset of map point (0, 0) this frame */
  ox = 0;
  oy = 0;
  camX = 0;
  camY = 0;
  /** what was drawn last frame (tests check these) */
  lastStats = { chunks: 0, sprites: 0, items: 0, particles: 0 };
  /** feet positions of everything drawn last frame: [kind, screenX, screenY, groundZ] (tests) */
  placements: [string, number, number, number][] = [];
  recordPlacements = false;

  constructor(
    readonly atlas: Atlas,
    readonly gl: PixiRenderer,
    readonly res: number,
  ) {
    this.p.snap = res;
    const r = res;
    this.T = {
      shadow: tex(shadowCanvas(r), r),
      dot: tex(dotCanvas(2, r, true), r),
      solid: tex(dotCanvas(2, r, false), r),
      ring: tex(ringCanvas(r), r),
      glint: tex(glintCanvas(r), r),
      hunger: tex(hudDot([90, 200, 70], r), r),
      health: tex(hudDot([226, 64, 70], r), r),
      empty: tex(hudDot(null, r), r),
      panel: tex(panelCanvas(560, 300, r), r),
      small: tex(panelCanvas(420, 150, r), r),
    };
    this.text.resolution = r;
  }

  // --- helpers ---------------------------------------------------------------
  /** Screen point of map point (x, y) lifted by z pixels. */
  screen(x: number, y: number, z: number): [number, number] {
    const [ix, iy] = iso(x, y);
    return [ix + this.ox, iy + this.oy - z];
  }

  /** The copy of a wrapped map point nearest the camera. */
  near(x: number, y: number): [number, number] {
    return [this.camX + wrapDelta(this.camX, x, COLS), this.camY + wrapDelta(this.camY, y, ROWS)];
  }

  private push(k: number, ref: SpriteRef, x: number, y: number, alpha = 1, scale = 1, tint = 0xffffff): void {
    let it = this.items[this.nItems];
    if (!it) this.items.push((it = { k: 0, ref, x: 0, y: 0, alpha: 1, scale: 1, tint }));
    this.nItems++;
    it.k = k;
    it.ref = ref;
    it.x = x;
    it.y = y;
    it.alpha = alpha;
    it.scale = scale;
    it.tint = tint;
  }

  /** Queue a baked sprite with its feet on map point (x, y) at height z. */
  private place(kind: string, ref: SpriteRef, x: number, y: number, z: number, sortBias: number, o: { alpha?: number; scale?: number; dx?: number; dy?: number } = {}): void {
    const [sx, sy] = this.screen(x, y, z);
    const s = o.scale ?? 1;
    if (sx + (ref.w - ref.ax) * s < -40 || sx - ref.ax * s > SW + 40 || sy - ref.ay * s > SH + 40 || sy + (ref.h - ref.ay) * s < -60) return;
    this.push(x + y + sortBias, ref, sx + (o.dx ?? 0), sy + (o.dy ?? 0), o.alpha ?? 1, s);
    if (this.recordPlacements) this.placements.push([kind, x, y, z]);
  }

  private shadow(x: number, y: number, z: number, w: number): void {
    const [sx, sy] = this.screen(x, y, z);
    if (sx < -60 || sx > SW + 60 || sy < -40 || sy > SH + 40) return;
    const s = w / 64;
    this.p.sprite(this.T.shadow, sx - 32 * s, sy - 16 * s, { scale: s });
  }

  // --- frame ------------------------------------------------------------------
  draw(game: Game): void {
    const w = game.world;
    const p = this.p;
    p.begin();
    this.nItems = 0;
    this.placements.length = 0;
    this.ground.build(w.terrain);

    // camera: centred on the capybara, as in capy2 (plus a little shake when it gets hurt)
    const cap = w.player;
    this.camX = cap.x;
    this.camY = cap.y;
    const [cx, cy] = iso(cap.x, cap.y);
    let shx = 0;
    let shy = 0;
    if (w.shake > 0) {
      const a = w.shake * 4;
      shx = Math.sin(w.t * 90) * a;
      shy = Math.cos(w.t * 70) * a * 0.6;
    }
    this.ox = SW / 2 - cx + shx;
    this.oy = SH / 2 - cy + shy;

    this.lastStats.chunks = this.ground.place(this.camX, this.camY, this.ox, this.oy);
    p.root.addChild(this.ground.layer);

    this.drawWater(w);
    this.collectProps(w);
    this.collectCritters(w);
    this.collectFish(w);
    this.collectCapybara(w, cap);

    // shadows first (on the ground), then everything back to front
    this.drawShadows(w);
    const items = this.items.slice(0, this.nItems).sort((a, b) => a.k - b.k);
    for (const it of items) {
      const r = it.ref;
      p.sprite(r.tex, it.x - r.ax * it.scale, it.y - r.ay * it.scale, { scale: r.scale * it.scale, alpha: it.alpha, tint: it.tint });
    }
    this.drawParticles(w);
    this.drawHud(game);
    this.drawOverlay(game);
    this.lastStats.items = this.nItems;
    this.lastStats.sprites = p.stats().sprites;
    this.text.collect();
  }

  // --- water: glints drifting on the surface -------------------------------------
  private drawWater(w: World): void {
    const g = w.terrain.grid;
    const t = w.t + 1000; // never negative
    const x0 = Math.floor(this.camX) - VIEW_R;
    const y0 = Math.floor(this.camY) - VIEW_R;
    for (let y = y0; y <= y0 + 2 * VIEW_R; y++)
      for (let x = x0; x <= x0 + 2 * VIEW_R; x++) {
        if (g.get(x, y) !== WATER) continue;
        const tx = mod(x, COLS);
        const ty = mod(y, ROWS);
        let h = Math.imul(tx * 73856093 ^ ty * 19349663, 2654435761) >>> 0;
        if ((h & 7) > 1) continue; // about one tile in four
        h >>>= 3;
        const period = 2.2 + (h & 15) / 10;
        const ph = ((h >>> 4) & 255) / 255;
        const k = ((t / period + ph) % 1 + 1) % 1;
        const alpha = Math.sin(k * Math.PI) * 0.55;
        if (alpha < 0.05) continue;
        const fx = x + 0.25 + (((h >>> 12) & 15) / 15) * 0.5 + k * 0.12;
        const fy = y + 0.25 + (((h >>> 16) & 15) / 15) * 0.5 - k * 0.12;
        const [sx, sy] = this.screen(fx, fy, 0);
        if (sx < -20 || sx > SW + 20 || sy < -10 || sy > SH + 10) continue;
        this.p.sprite(this.T.glint, sx - 7, sy - 2, { alpha });
      }
  }

  // --- props ---------------------------------------------------------------------
  private collectProps(w: World): void {
    const x0 = Math.floor(this.camX) - VIEW_R;
    const y0 = Math.floor(this.camY) - VIEW_R;
    for (let y = y0; y <= y0 + 2 * VIEW_R; y++)
      for (let x = x0; x <= x0 + 2 * VIEW_R; x++) {
        const i = mod(y, ROWS) * COLS + mod(x, COLS);
        const kind = w.props[i];
        if (!kind) continue;
        const ref = this.atlas.prop(PROP_NAME[kind], w.variants[i]);
        let scale = 1;
        const born = w.born[i];
        if (born >= 0 && w.t - born < 0.45) {
          // a new sprout pops up
          const k = (w.t - born) / 0.45;
          scale = k < 0.7 ? (k / 0.7) * 1.15 : 1.15 - ((k - 0.7) / 0.3) * 0.15;
        }
        const px = x + 0.5;
        const py = y + 0.5;
        this.place(PROP_NAME[kind], ref, px, py, w.groundZ(px, py), 0, { scale });
      }
  }

  // --- hedgehogs and opossums --------------------------------------------------------
  critterSprite(c: Critter): SpriteRef {
    const name = c.kind === "hedgehog" ? "hog" : "possum";
    if (c.scared) return this.atlas.pose(name, c.kind === "hedgehog" ? "ball" : "dead", 0, c.dir);
    if (c.moving) {
      const n = 6;
      const f = Math.floor((c.stride / (c.kind === "hedgehog" ? STRIDE.hog : STRIDE.possum)) * n) % n;
      return this.atlas.pose(name, "walk", f, c.dir);
    }
    return this.atlas.pose(name, "idle", idleFrame(c.clock), c.dir);
  }

  private collectCritters(w: World): void {
    for (const c of w.critters) {
      const [x, y] = this.near(c.x, c.y);
      if (Math.abs(x - this.camX) > VIEW_R + 1 || Math.abs(y - this.camY) > VIEW_R + 1) continue;
      const [swx, swy] = c.sway.offsets(c.moving ? 0.6 : 0);
      let dy = swy;
      if (c.scared && c.kind === "hedgehog") dy += -Math.abs(Math.sin(c.clock * 9)) * 2 * Math.max(0, 1 - c.clock * 2);
      this.place(c.kind, this.critterSprite(c), x, y, w.groundZ(x, y), 0, { dx: swx, dy });
    }
  }

  // --- piranhas ---------------------------------------------------------------------
  private collectFish(w: World): void {
    for (const f of w.fish) {
      const [x, y] = this.near(f.x, f.y);
      if (Math.abs(x - this.camX) > VIEW_R + 1 || Math.abs(y - this.camY) > VIEW_R + 1) continue;
      if (f.submerged) continue; // under water: only its bubbles show
      this.place("piranha", this.fishSprite(f), x, y, 0, -0.1, { dy: Math.sin(f.clock * 3) * 1 });
    }
  }

  fishSprite(f: Piranha): SpriteRef {
    return this.atlas.pose("fish", "swim", Math.floor(f.clock * (f.moving ? 7 : 3)) % 4, f.dir);
  }

  // --- the capybara --------------------------------------------------------------------
  /** Pose, frame and extra screen offset for the capybara this frame. */
  capyPose(c: Capybara): { pose: string; frame: number; dx: number; dy: number; z: number } {
    let [dx, dy] = c.sway.offsets(c.submerged ? 0.4 : 0.8);
    if (c.diving) {
      const t = 1 - c.diveTimer / CAPY.diveTime;
      dy += -4 * 40 * t * (1 - t); // a happy leap into the water
      return { pose: "dive", frame: Math.min(3, Math.floor(t * 4)), dx, dy, z: -1 };
    }
    if (c.bouncing) {
      const t = 1 - c.bounceTimer / CAPY.bounceTime;
      dy += -4 * 12 * t * (1 - t);
      return { pose: "hurt", frame: 0, dx, dy, z: -1 };
    }
    if (c.shaking) {
      dx += Math.sin(c.clock * 80) * 2.5;
      return { pose: "shake", frame: Math.floor(c.clock * 20) % 4, dx, dy, z: -1 };
    }
    if (c.submerged) return { pose: "swim", frame: Math.floor(c.clock * (c.moving ? 7 : 3)) % 4, dx, dy, z: 0 };
    if (c.eating) {
      dy += Math.sin(c.clock * 35 * 5) * 0.6;
      return { pose: "eat", frame: Math.floor(c.clock * 8) % 4, dx, dy, z: -1 };
    }
    if (c.moving) return { pose: "walk", frame: Math.floor((c.stride / STRIDE.capy) * 8) % 8, dx, dy, z: -1 };
    return { pose: "idle", frame: idleFrame(c.clock), dx, dy, z: -1 };
  }

  private collectCapybara(w: World, c: Capybara): void {
    const pose = this.capyPose(c);
    // swimming: the waterline of the swim sprites is the sea surface (height 0)
    const z = pose.z >= 0 ? pose.z : w.groundZ(c.x, c.y);
    const alpha = c.invincible > 0 && Math.floor(c.invincible * 10) % 2 === 0 ? 0.4 : 1;
    this.place("capybara", this.atlas.pose("capy", pose.pose, pose.frame, c.dir), c.x, c.y, z, 0.1, { dx: pose.dx, dy: pose.dy, alpha });
  }

  private drawShadows(w: World): void {
    const c = w.player;
    if (!c.submerged) {
      // the shadow stays on the ground while the capybara leaps
      this.shadow(c.x, c.y, w.groundZ(c.x, c.y), 50);
    }
    for (const k of w.critters) {
      const [x, y] = this.near(k.x, k.y);
      if (Math.abs(x - this.camX) > VIEW_R || Math.abs(y - this.camY) > VIEW_R) continue;
      this.shadow(x, y, w.groundZ(x, y), k.kind === "hedgehog" ? 26 : 32);
    }
  }

  // --- particles -------------------------------------------------------------------------
  private drawParticles(w: World): void {
    let n = 0;
    for (const q of w.fx.list) {
      const [x, y] = this.near(q.x, q.y);
      const [sx, sy] = this.screen(x, y, q.ground + q.z);
      if (sx < -40 || sx > SW + 40 || sy < -40 || sy > SH + 40) continue;
      this.particle(q, sx, sy);
      n++;
    }
    this.lastStats.particles = n;
  }

  private particle(q: Particle, sx: number, sy: number): void {
    const k = q.life / q.max;
    const tint = (q.color[0] << 16) | (q.color[1] << 8) | q.color[2];
    if (q.kind === "ring") {
      const s = (0.25 + k * 0.75) * q.size;
      this.p.sprite(this.T.ring, sx - 32 * s, sy - 16 * s, { scale: s, alpha: (1 - k) * 0.7, tint });
      return;
    }
    const fade = q.kind === "spark" ? 1 - k * k : 1 - k;
    const s = q.size / 2;
    const texr = q.kind === "spark" || q.kind === "bubble" ? this.T.dot : this.T.solid;
    this.p.sprite(texr, sx - 3 * s, sy - 3 * s, { scale: s, alpha: Math.max(0, fade) * (q.kind === "bubble" ? 0.8 : 1), tint });
  }

  // --- HUD -----------------------------------------------------------------------------------
  private drawHud(game: Game): void {
    if (game.state === "title") return;
    const c = game.world.player;
    for (let i = 0; i < CAPY.maxHunger; i++) this.p.sprite(i < c.hunger ? this.T.hunger : this.T.empty, 9 + i * 25, 9);
    for (let i = 0; i < CAPY.maxHealth; i++) this.p.sprite(i < c.health ? this.T.health : this.T.empty, 9 + i * 25, 34);
    if (game.debug) {
      const [upd, draw, fps] = game.perf;
      const w = game.world;
      const lines = [
        `${fps.toFixed(0)} fps   update ${upd.toFixed(2)} ms   draw ${draw.toFixed(2)} ms`,
        `sprites ${this.lastStats.sprites}  chunks ${this.lastStats.chunks}  particles ${this.lastStats.particles}`,
        `map ${c.x.toFixed(2)}, ${c.y.toFixed(2)}  ground ${w.groundZ(c.x, c.y).toFixed(1)} px  water ${(c.water * 100).toFixed(0)}%`,
        `animals ${w.critters.length} + ${w.fish.length} fish   seed ${game.seed}`,
      ];
      lines.forEach((s, i) => {
        const im = this.text.render(s, 13, { color: [255, 255, 220], ow: 1, shadow: false });
        this.p.sprite(im.tex, 10, 64 + i * 18);
      });
    }
  }

  private center(s: string, size: number, y: number, color: [number, number, number] = [255, 255, 255], alpha = 1): void {
    const im = this.text.render(s, size, { color, ow: Math.max(2, Math.round(size / 14)) });
    this.p.sprite(im.tex, Math.round(SW / 2 - im.w / 2), Math.round(y - im.h / 2), { alpha });
  }

  private drawOverlay(game: Game): void {
    const t = game.stateT;
    const tap = this.touch;
    if (game.state === "title") {
      const a = Math.min(1, game.t * 2);
      this.p.sprite(this.T.panel, SW / 2 - 280, SH / 2 - 150, { alpha: a });
      this.center("Capybara Roam", 54, SH / 2 - 92, [255, 214, 120], a);
      this.center("Roam the islands, munch broccoli, swim with care.", 17, SH / 2 - 38, [240, 226, 200], a);
      this.center(tap ? "Move with the stick. Stand still on food to eat." : "Arrows or WASD to walk. Stand still on food to eat.", 17, SH / 2 - 6, [240, 226, 200], a);
      this.center("Mind the cacti and the prickly hedgehogs.", 17, SH / 2 + 24, [240, 226, 200], a);
      const blink = 0.55 + 0.45 * Math.sin(game.t * 3.2);
      this.center(tap ? "Tap to start" : "Press any key to start", 26, SH / 2 + 88, [255, 255, 255], a * blink);
    } else if (game.state === "paused") {
      this.p.sprite(this.T.small, SW / 2 - 210, SH / 2 - 75);
      this.center("Paused", 44, SH / 2 - 22, [255, 214, 120]);
      this.center(tap ? "Tap to go on" : "P, Esc or Enter to go on", 18, SH / 2 + 34, [240, 226, 200]);
    } else if (game.state === "over") {
      const a = Math.min(1, t * 1.5);
      const g = this.p.gfx([0, 0, SW, SH]);
      g.rect(0, 0, SW, SH).fill({ color: 0x000000, alpha: 0.7 * a });
      this.center("YOU DIED", 80, SH / 2 - 50, [255, 70, 70], a);
      const c = game.world.player;
      this.center(`Meals eaten: ${c.eaten}`, 20, SH / 2 + 12, [240, 226, 200], a);
      if (t > 0.8) this.center(tap ? "Tap to restart" : "Press R to restart", 28, SH / 2 + 56, [255, 255, 255], a);
    }
  }
}

/** Idle: breathe through frames 0-2 and blink (frame 3) for a moment every few seconds. */
export function idleFrame(clock: number): number {
  if (clock % 3.7 > 3.55) return 3;
  return Math.floor(clock * 2.5) % 3;
}
