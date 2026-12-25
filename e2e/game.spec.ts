/**
 * Browser checks: the real build in Chromium (WebGL). Screenshots of every screen and pose
 * go to e2e-shots/ (CI saves them to the ci-shots branch).
 */
import { SAMPLES, SPRITE_DURATION } from "../src/audio/samples";
import { SOUND_NAMES } from "../src/core/sounds";
import { expect, type Page, test } from "@playwright/test";
import * as fs from "node:fs";

const OUT = "e2e-shots";
fs.mkdirSync(OUT, { recursive: true });

interface Hooks {
  game: {
    state: string;
    stateT: number;
    seed: number;
    debug: boolean;
    perf: number[];
    autopilot: unknown;
    world: {
      t: number;
      player: { x: number; y: number; dir: number; health: number; hunger: number; eaten: number; invincible: number; water: number; submerged: boolean; diving: boolean; eating: boolean; shaking: boolean; alive: boolean; hungerTimer: number; starveTimer: number };
      critters: { kind: string; x: number; y: number; scared: boolean; scare(w: unknown): void }[];
      fish: { x: number; y: number; submerged: boolean }[];
      terrain: { grid: { get(x: number, y: number): number } };
      groundZ(x: number, y: number): number;
      prop(x: number, y: number): number;
      setProp(x: number, y: number, k: number): void;
      sound(name: string, x: number): void;
    };
    handleKey(code: string): void;
  };
  renderer: {
    recordPlacements: boolean;
    placements: [string, number, number, number][];
    lastStats: { chunks: number; sprites: number; items: number; particles: number };
    atlas: { json: { res: number; frames: Record<string, { p: number; x: number; y: number; w: number; h: number; ax: number; ay: number }>; pages: { file: string }[] } };
  };
  resolution: number;
  paused: boolean;
  auditLog: string[];
  sfx: { played: string[]; recorded: string[]; muted: boolean; ctx: { state: string } | null; sprite: { duration: number } | null };
  music: { current: string };
  measureSound(name: string, step?: number, take?: number): Promise<{ peak: number; rms: number; audible: number; length: number; recorded: boolean }>;
  advance(n: number, every?: number): void;
  key(code: string): void;
  hold(code: string, on: boolean): void;
}

const errors: string[] = [];
let current: Page | null = null;

async function boot(page: Page, query = "seed=7&manual=1") {
  current = page;
  query += "&audit=1"; // every drawn frame checks that no shape strays outside its area
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.goto(`./?${query}`);
  await page.waitForFunction(() => document.body.classList.contains("ready"), null, { timeout: 120_000 });
  await page.waitForTimeout(400); // let the loading card fade away
}

const run = <T>(page: Page, fn: (h: Hooks, arg: T) => unknown, arg?: T) =>
  page.evaluate(([src, a]) => new Function("h", "a", `return (${src})(h, a)`)((window as unknown as { __capy: Hooks }).__capy, a), [fn.toString(), arg] as const);

async function shot(page: Page, name: string) {
  await page.waitForTimeout(50);
  return page.locator("#game canvas").screenshot({ path: `${OUT}/${name}.png` });
}

/** The picture is real: many distinct colours, not a blank or one-colour screen. */
async function colourful(page: Page, png: Buffer) {
  return page.evaluate(async (b64) => {
    const im = new Image();
    im.src = `data:image/png;base64,${b64}`;
    await im.decode();
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 160;
    const g = c.getContext("2d")!;
    g.drawImage(im, 0, 0, 256, 160);
    const d = g.getImageData(0, 0, 256, 160).data;
    const seen = new Set<number>();
    for (let i = 0; i < d.length; i += 4) seen.add(((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3));
    return seen.size;
  }, png.toString("base64"));
}

/** Put the capybara on a spot found by `find` (a function of the world, run in the page). */
async function teleport(page: Page, find: string) {
  return run(page, (h, src) => {
    const w = h.game.world;
    const at = new Function("w", `return (${src})(w)`)(w) as [number, number] | null;
    if (at) {
      w.player.x = at[0];
      w.player.y = at[1];
    }
    return at;
  }, find);
}

test.beforeEach(() => {
  errors.length = 0;
  current = null;
});
test.afterEach(async () => {
  expect(errors, "no errors in the page").toEqual([]);
  if (current) expect(await run(current, (h) => h.auditLog), "no stray shapes").toEqual([]);
});

test("title card over the island", async ({ page }) => {
  await boot(page);
  await run(page, (h) => h.advance(10));
  expect(await run(page, (h) => h.game.state)).toBe("title");
  const png = await shot(page, "01_title");
  expect(await colourful(page, png)).toBeGreaterThan(60);
  await expect(page.locator("#mute")).toBeVisible();
});

test("any key starts play and the intro song", async ({ page }) => {
  await boot(page);
  await page.keyboard.press("ArrowLeft");
  await run(page, (h) => h.advance(30));
  expect(await run(page, (h) => h.game.state)).toBe("play");
  expect(await run(page, (h) => h.music.current)).toBe("intro_song.mp3");
  const png = await shot(page, "02_play");
  expect(await colourful(page, png)).toBeGreaterThan(80);
  const stats = (await run(page, (h) => h.renderer.lastStats)) as Hooks["renderer"]["lastStats"];
  expect(stats.chunks).toBeGreaterThanOrEqual(4);
  expect(stats.items).toBeGreaterThan(10);
});

test("keys move the capybara the right way on the screen; P pauses", async ({ page }) => {
  await boot(page);
  await run(page, (h) => h.key("Enter"));
  const screenStep = async (key: string) => {
    const a = (await run(page, (h) => [h.game.world.player.x, h.game.world.player.y])) as number[];
    await run(page, (h, k) => h.hold(k, true), key);
    await run(page, (h) => h.advance(20));
    await run(page, (h, k) => h.hold(k, false), key);
    const b = (await run(page, (h) => [h.game.world.player.x, h.game.world.player.y])) as number[];
    let dx = b[0] - a[0];
    let dy = b[1] - a[1];
    if (Math.abs(dx) > 50) dx -= Math.sign(dx) * 100;
    if (Math.abs(dy) > 50) dy -= Math.sign(dy) * 100;
    return [(dx - dy) * 32, (dx + dy) * 16]; // screen movement in pixels
  };
  // in water or bumping into things the step is shorter, but the direction holds
  const right = await screenStep("ArrowRight");
  expect(right[0]).toBeGreaterThan(Math.abs(right[1]) * 3);
  const up = await screenStep("KeyW");
  expect(-up[1]).toBeGreaterThan(Math.abs(up[0]) * 3);
  const left = await screenStep("KeyA");
  expect(-left[0]).toBeGreaterThan(Math.abs(left[1]) * 3);
  const down = await screenStep("ArrowDown");
  expect(down[1]).toBeGreaterThan(Math.abs(down[0]) * 3);
  await page.keyboard.press("KeyP");
  expect(await run(page, (h) => h.game.state)).toBe("paused");
  const t = await run(page, (h) => h.game.world.t);
  await run(page, (h) => h.advance(30));
  expect(await run(page, (h) => h.game.world.t)).toBe(t);
  await shot(page, "03_paused");
  await page.keyboard.press("KeyP");
  expect(await run(page, (h) => h.game.state)).toBe("play");
});

test("everything stands on the ground: feet at the ground height under them", async ({ page }) => {
  await boot(page);
  await run(page, (h) => h.key("Enter"));
  await run(page, (h) => {
    h.renderer.recordPlacements = true;
  });
  for (let k = 0; k < 6; k++) {
    await run(page, (h) => h.advance(90, 6));
    const bad = await run(page, (h) => {
      const w = h.game.world;
      const out: string[] = [];
      for (const [kind, x, y, z] of h.renderer.placements) {
        // fish and a swimming capybara float at sea level; everything else on the ground
        const swimming = kind === "piranha" || (kind === "capybara" && w.player.submerged);
        const want = swimming ? 0 : w.groundZ(x, y);
        if (Math.abs(z - want) > 1e-6) out.push(`${kind} at ${x.toFixed(2)},${y.toFixed(2)}: z ${z} want ${want}`);
      }
      return { out, n: h.renderer.placements.length };
    });
    expect((bad as { out: string[] }).out).toEqual([]);
    expect((bad as { n: number }).n).toBeGreaterThan(5);
    // keep moving so that different ground is covered
    await run(page, (h, i) => h.hold(["KeyD", "KeyS", "KeyA", "KeyW"][i % 4], true), k);
    await run(page, (h) => h.advance(60, 6));
    await run(page, (h) => ["KeyD", "KeyS", "KeyA", "KeyW"].forEach((c) => h.hold(c, false)));
  }
});

test("every sprite's feet are at the bottom of its picture (no floating, no sinking)", async ({ page }) => {
  await boot(page);
  const report = await page.evaluate(async () => {
    const h = (window as unknown as { __capy: Hooks }).__capy;
    const { frames, pages } = h.renderer.atlas.json;
    const res = h.renderer.atlas.json.res;
    const data: Uint8ClampedArray[] = [];
    const widths: number[] = [];
    for (const pg of pages) {
      const im = new Image();
      im.src = `sprites/${pg.file}`;
      await im.decode();
      const c = document.createElement("canvas");
      c.width = im.width;
      c.height = im.height;
      const g = c.getContext("2d", { willReadFrequently: true })!;
      g.drawImage(im, 0, 0);
      data.push(g.getImageData(0, 0, im.width, im.height).data);
      widths.push(im.width);
    }
    const bad: string[] = [];
    let checked = 0;
    for (const [key, f] of Object.entries(frames)) {
      // poses that stand on the ground (not swimming, leaping, shaking or lying on their back)
      if (/\/(swim|dive|dead|shake|hurt)\//.test(key) || key.startsWith("fish/")) continue;
      const d = data[f.p];
      const W = widths[f.p];
      let lowest = -1;
      for (let y = f.h - 1; y >= 0 && lowest < 0; y--)
        for (let x = 0; x < f.w; x++)
          if (d[((f.y + y) * W + f.x + x) * 4 + 3] > 128) {
            lowest = y;
            break;
          }
      checked++;
      // the lowest solid pixel is the bottom of the front foot (or a prop's base). Seen from
      // above at an angle, a front foot is a little below the ground point under the
      // animal's middle, never above it: above would mean floating. (art/export_atlas.py
      // also checks, in 3D, that every standing model touches the ground exactly.)
      const gap = (f.ay - lowest) / res;
      if (gap > 1.5 || gap < -16) bad.push(`${key}: lowest pixel ${(-gap).toFixed(1)} px below the ground point`);
    }
    return { bad, checked };
  });
  expect(report.checked).toBeGreaterThan(200);
  expect(report.bad).toEqual([]);
});

test("water: leap in, swim, shake off; eating; frightened neighbours", async ({ page }) => {
  await boot(page);
  await run(page, (h) => h.key("Enter"));
  // a shore with at least 5 tiles of open water ahead along +x
  const spot = await teleport(
    page,
    `(w) => { const g = w.terrain.grid; const p = w.player;
      for (let r = 1; r < 60; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        const x = Math.floor(p.x) + dx, y = Math.floor(p.y) + dy;
        let ok = g.get(x - 1, y) !== 2 && g.get(x - 2, y) !== 2;
        for (let k = 0; k < 5; k++) ok = ok && g.get(x + k, y) === 2 && g.get(x + k, y - 1) === 2 && g.get(x + k, y + 1) === 2;
        if (ok) return [((x - 1.4) % 100 + 100) % 100, ((y + 0.5) % 100 + 100) % 100];
      } return null; }`,
  );
  expect(spot).not.toBeNull();
  await run(page, (h) => {
    h.hold("KeyS", true);
    h.hold("KeyD", true);
  });
  let dived = false;
  for (let i = 0; i < 20 && !dived; i++) {
    await run(page, (h) => h.advance(2, 1));
    dived = (await run(page, (h) => h.game.world.player.diving)) as boolean;
  }
  expect(dived).toBe(true);
  await shot(page, "10_leap");
  await run(page, (h) => h.advance(70, 2));
  expect(await run(page, (h) => h.game.world.player.submerged)).toBe(true);
  await shot(page, "11_swim");
  await run(page, (h) => {
    h.hold("KeyS", false);
    h.hold("KeyD", false);
  });
  // eating: stand on a broccoli
  await teleport(
    page,
    `(w) => { const p = w.player; for (let r = 1; r < 50; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const x = Math.floor(p.x) + dx, y = Math.floor(p.y) + dy; if (w.prop(x, y) === 1) return [((x + 0.5) % 100 + 100) % 100, ((y + 0.5) % 100 + 100) % 100]; } return null; }`,
  );
  await run(page, (h) => h.advance(50, 2)); // fresh out of the water it shakes first
  expect(await run(page, (h) => h.game.world.player.eating)).toBe(true);
  await shot(page, "12_eat");
  await run(page, (h) => h.advance(90, 3));
  expect(await run(page, (h) => h.game.world.player.eaten)).toBe(1);
  // neighbours: frighten every one nearby, and look
  await run(page, (h) => {
    for (const c of h.game.world.critters) c.scare(h.game.world);
    h.advance(4);
  });
  await shot(page, "13_scared");
  expect((await run(page, (h) => h.sfx.played)) as string[]).toEqual(expect.arrayContaining(["hop", "splash", "munch", "gulp"]));
});

test("game over and a fresh island after R", async ({ page }) => {
  await boot(page);
  await run(page, (h) => h.key("Enter"));
  await run(page, (h) => {
    const p = h.game.world.player;
    p.health = 1;
    p.hunger = 0;
    p.starveTimer = 0.05;
    h.advance(10);
  });
  expect(await run(page, (h) => h.game.state)).toBe("over");
  await run(page, (h) => h.advance(70, 5));
  await shot(page, "20_game_over");
  const seed = await run(page, (h) => h.game.seed);
  await page.keyboard.press("KeyR");
  await run(page, (h) => h.advance(5));
  expect(await run(page, (h) => h.game.state)).toBe("play");
  expect(await run(page, (h) => h.game.seed)).not.toBe(seed);
  expect(await run(page, (h) => h.game.world.player.health)).toBe(5);
});

test("the real-time loop runs and stays smooth enough", async ({ page }) => {
  await boot(page, "seed=3&autoplay=1&state=play&res=1");
  await page.waitForTimeout(5000);
  const perf = (await run(page, (h) => h.game.perf)) as number[];
  // software WebGL (no GPU) on a small CI machine is many times slower than any real
  // screen: just make sure the loop runs on its own and is not crawling
  expect(await run(page, (h) => h.game.world.t)).toBeGreaterThan(0.5);
  expect(perf[2]).toBeGreaterThan(8);
  // the work per frame itself is small (CPU milliseconds for update and draw calls)
  expect(perf[0]).toBeLessThan(4);
  await run(page, (h) => {
    h.game.debug = true;
  });
  await page.waitForTimeout(200);
  await shot(page, "30_debug");
});

test("a long autopilot run stays error-free (2 minutes of game time)", async ({ page }) => {
  test.setTimeout(400_000);
  await boot(page, "seed=21&manual=1&autoplay=1&state=play");
  for (let k = 0; k < 4; k++) {
    await run(page, (h) => h.advance(60 * 30, 20));
    if ((await run(page, (h) => h.game.state)) === "over") await run(page, (h) => { h.advance(60); h.key("KeyR"); });
    await shot(page, `40_autopilot_${k}`);
  }
  expect(await run(page, (h) => h.game.world.t)).toBeGreaterThan(20);
});

test.describe("touch screens", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 844, height: 390 } });
  test("the stick appears, a tap starts, and dragging the stick walks", async ({ page }) => {
    await boot(page, "seed=5&manual=1&touch=1");
    await expect(page.locator("#stick")).toBeVisible();
    await expect(page.locator("#pause")).toBeVisible();
    await page.locator("#game canvas").tap();
    expect(await run(page, (h) => h.game.state)).toBe("play");
    const a = (await run(page, (h) => [h.game.world.player.x, h.game.world.player.y])) as number[];
    const box = (await page.locator("#stick").boundingBox())!;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.dispatchEvent("#stick", "pointerdown", { pointerId: 7, clientX: cx, clientY: cy, isPrimary: true, pointerType: "touch" });
    await page.dispatchEvent("#stick", "pointermove", { pointerId: 7, clientX: cx + 50, clientY: cy, isPrimary: true, pointerType: "touch" });
    await run(page, (h) => h.advance(30));
    await shot(page, "50_touch");
    await page.dispatchEvent("#stick", "pointerup", { pointerId: 7, clientX: cx + 50, clientY: cy, pointerType: "touch" });
    const b = (await run(page, (h) => [h.game.world.player.x, h.game.world.player.y])) as number[];
    // dragging right walks screen-right: map +x and -y together (wrapping round the map)
    const wrap = (d: number) => d - Math.round(d / 100) * 100;
    expect(wrap(b[0] - a[0])).toBeGreaterThan(0.2);
    expect(wrap(b[1] - a[1])).toBeLessThan(-0.2);
    await run(page, (h) => h.advance(10));
    const c2 = (await run(page, (h) => [h.game.world.player.x])) as number[];
    expect(c2[0]).toBeCloseTo(b[0], 5); // let go: stands still
    await page.locator("#pause").dispatchEvent("pointerdown");
    expect(await run(page, (h) => h.game.state)).toBe("paused");
  });
});

test.describe("high-density screens", () => {
  test.use({ deviceScaleFactor: 2 });
  test("draw at twice the pixels, sharp", async ({ page }) => {
    await boot(page, "seed=7&manual=1&state=play");
    expect(await run(page, (h) => h.resolution)).toBe(2);
    await run(page, (h) => h.advance(20));
    const size = await page.evaluate(() => {
      const c = document.querySelector("#game canvas") as HTMLCanvasElement;
      return [c.width, c.height];
    });
    expect(size).toEqual([2048, 1280]);
    await shot(page, "60_retina");
  });
});

test("every sound renders in the browser: audible, soft and short (synth stand-ins)", async ({ page }) => {
  await boot(page);
  const peaks: number[] = [];
  for (const n of SOUND_NAMES) {
    const m = (await run(page, (h, name) => h.measureSound(name, 2), n)) as { peak: number; audible: number; recorded: boolean };
    expect(m.recorded, n).toBe(false); // nothing has loaded before the first key press
    expect(m.peak, n).toBeGreaterThan(0.01);
    expect(m.peak, n).toBeLessThan(0.6);
    expect(m.audible, n).toBeLessThan(1.7);
    peaks.push(m.peak);
  }
  // balanced: the loudest is not much louder than the quietest
  expect(Math.max(...peaks) / Math.min(...peaks)).toBeLessThan(10);
});

test("the recordings load after a key press; every take is audible, soft, short and different", async ({ page }) => {
  await boot(page);
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => !!(window as unknown as { __capy: Hooks }).__capy.sfx.sprite, null, { timeout: 20000 });
  expect(await run(page, (h) => Math.round(h.sfx.sprite!.duration))).toBe(Math.round(SPRITE_DURATION));
  const peaks: number[] = [];
  for (const [n, spec] of Object.entries(SAMPLES)) {
    const shapes: string[] = [];
    for (let k = 0; k < spec!.takes.length; k++) {
      const m = (await run(page, (h, [name, take]) => h.measureSound(name as string, 1, take as number), [n, k] as [string, number])) as { peak: number; rms: number; audible: number; recorded: boolean };
      expect(m.recorded, n).toBe(true);
      expect(m.peak, `${n} #${k}`).toBeGreaterThan(0.01);
      expect(m.peak, `${n} #${k}`).toBeLessThan(0.6);
      expect(m.audible, `${n} #${k}`).toBeLessThan(1.7);
      // loudness while it sounds (the render is 2 s long)
      peaks.push(m.rms * Math.sqrt(2 / Math.max(m.audible, 0.02)));
      shapes.push(`${m.rms.toFixed(5)}/${m.audible.toFixed(3)}`);
    }
    // the takes really are different recordings
    expect(new Set(shapes).size, n).toBe(shapes.length);
  }
  // balanced: no take is much louder than another while it sounds
  expect(Math.max(...peaks) / Math.min(...peaks)).toBeLessThan(10);
  // and the game plays them: the same sound six times in a row never repeats a take
  for (let i = 0; i < 6; i++) {
    await run(page, (h) => {
      h.game.world.sound("nudge", h.game.world.player.x);
      h.advance(1);
    });
    await page.waitForTimeout(650); // past the sound's cooldown (real time)
  }
  const takes = ((await run(page, (h) => h.sfx.recorded)) as string[]).filter((r) => r.startsWith("nudge#"));
  expect(takes.length).toBe(6);
  for (let i = 1; i < takes.length; i++) expect(takes[i]).not.toBe(takes[i - 1]);
});

test("sounds play on real key presses, and M mutes them (remembered after a reload)", async ({ page }) => {
  await boot(page);
  await page.keyboard.press("Enter");
  await run(page, (h) => h.advance(2));
  expect(await run(page, (h) => h.sfx.ctx?.state)).toBe("running");
  expect((await run(page, (h) => h.sfx.played)) as string[]).toContain("start");
  await page.keyboard.press("KeyM");
  expect(await run(page, (h) => h.sfx.muted)).toBe(true);
  await expect(page.locator("#mute")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("KeyP");
  await run(page, (h) => h.advance(2));
  expect((await run(page, (h) => h.sfx.played)) as string[]).not.toContain("pause");
  await page.reload();
  await page.waitForFunction(() => document.body.classList.contains("ready"));
  expect(await run(page, (h) => h.sfx.muted)).toBe(true);
  await page.locator("#mute").click();
  expect(await run(page, (h) => h.sfx.muted)).toBe(false);
});
