/** Entry point: loads the art, runs the game loop, wires keyboard and touch input (capy2: main.py). */
import { Application } from "pixi.js";
import { localMuteStore } from "./audio/board";
import { Music } from "./audio/music";
import { measureSound, Sfx } from "./audio/sfx";
import { Autopilot } from "./core/autopilot";
import { SH, SW } from "./core/config";
import { Game, MOVE_KEYS } from "./core/game";
import type { SoundName } from "./core/sounds";
import { Rng } from "./core/rng";
import { Atlas } from "./render/atlas";
import { Renderer } from "./render/renderer";
import { loadFont } from "./render/text";
import { countVisit, watchPlay } from "./visits";
import "./style.css";

countVisit("/capybara-roam-web/", "Capybara Roam");

const GAME_KEYS = new Set([...Object.keys(MOVE_KEYS), "Space", "Enter", "NumpadEnter", "Escape", "KeyP", "KeyR", "F3"]);

/** Sharp on high-density screens (2x), plain 1x elsewhere; ?res=1 or ?res=2 forces it. */
function pickResolution(params: URLSearchParams): number {
  const forced = Number(params.get("res"));
  if (forced === 1 || forced === 2) return forced;
  return (window.devicePixelRatio || 1) > 1.2 ? 2 : 1;
}

async function main() {
  const params = new URLSearchParams(location.search);
  const status = document.getElementById("status")!;
  const bar = document.getElementById("bar") as HTMLDivElement;
  const setProgress = (k: number, msg: string) => {
    bar.style.width = `${Math.round(k * 100)}%`;
    status.textContent = msg;
  };
  const base = import.meta.env.BASE_URL;
  setProgress(0.1, "Loading the font...");
  await loadFont(`${base}fonts/DejaVuSans-Bold.ttf`);

  let res = pickResolution(params);
  const app = new Application();
  await app.init({
    width: SW,
    height: SH,
    background: 0x3c8cdc,
    preference: "webgl",
    antialias: true,
    resolution: res,
    autoDensity: false,
    powerPreference: "high-performance",
  });
  app.ticker.stop(); // we drive frames ourselves, like the pygame loop
  document.getElementById("game")!.appendChild(app.canvas);

  setProgress(0.4, "Waking up the capybara...");
  const atlas = new Atlas();
  await atlas.load(`${base}sprites/`);
  setProgress(0.8, "Growing the islands...");

  const seed = params.has("seed") ? Number(params.get("seed")) : undefined;
  const game = new Game(seed);
  let renderer = new Renderer(atlas, app.renderer, res);
  const touch = matchMedia("(pointer: coarse)").matches || params.has("touch");
  renderer.touch = touch;
  app.stage.addChild(renderer.p.root);
  if (params.get("state") === "play") game.handleKey("Enter");
  if (params.has("autoplay")) game.autopilot = new Autopilot(new Rng(game.seed ^ 77)).drive;

  // --- sound and music ---------------------------------------------------------
  const sfx = new Sfx(localMuteStore(), base);
  const music = new Music(`${base}music/`, () => sfx.muted);
  const muteBtn = document.getElementById("mute") as HTMLButtonElement;
  const showMute = () => {
    muteBtn.innerHTML =
      '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/>' +
      (sfx.muted
        ? '<path d="M16 9l6 6M22 9l-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
        : '<path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/>') +
      "</svg>";
    muteBtn.setAttribute("aria-pressed", String(sfx.muted));
    muteBtn.setAttribute("aria-label", sfx.muted ? "Sound off (M)" : "Sound on (M)");
    muteBtn.title = muteBtn.getAttribute("aria-label")!;
  };
  const toggleMute = () => {
    sfx.unlock();
    sfx.toggleMute();
    music.setMuted(sfx.muted);
    showMute();
  };
  muteBtn.hidden = false;
  showMute();
  muteBtn.addEventListener("pointerdown", (e) => e.stopPropagation());
  muteBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleMute();
    muteBtn.blur();
  });
  // browsers start audio only after a key press or a tap
  for (const ev of ["keydown", "pointerdown"]) window.addEventListener(ev, () => sfx.unlock(), { capture: true });

  // --- input ----------------------------------------------------------------------
  const held = new Set<string>();
  window.addEventListener("keydown", (e) => {
    if (e.code === "KeyM") {
      if (!e.repeat) toggleMute();
      return;
    }
    if (GAME_KEYS.has(e.code)) e.preventDefault();
    if (e.code === "KeyF" || e.code === "F11") {
      e.preventDefault();
      toggleFullscreen();
      return;
    }
    held.add(e.code);
    if (!e.repeat) game.handleKey(e.code);
  });
  window.addEventListener("keyup", (e) => held.delete(e.code));
  window.addEventListener("blur", () => {
    held.clear();
    if (game.state === "play") game.handleKey("KeyP"); // pause when the tab loses focus
  });
  setupTouch(game, held, touch);

  function toggleFullscreen() {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.();
  }
  app.canvas.addEventListener("dblclick", toggleFullscreen);
  app.canvas.addEventListener("pointerdown", () => {
    // a tap or click on the picture starts, goes on, or starts again
    if (game.state === "title") game.handleKey("Enter");
    else if (game.state === "paused") game.handleKey("Enter");
    else if (game.state === "over") game.handleKey("KeyR");
  });

  // --- loop -------------------------------------------------------------------------
  let updMs = 0;
  let drawMs = 0;
  let fps = 60;
  /** frames slower than this, sustained, switch a 2x screen down to 1x (unless ?res= was given) */
  let slowFor = 0;
  const frame = (dt: number) => {
    const t0 = performance.now();
    game.musicPlaying = music.playing;
    game.update(dt, held);
    sfx.drain(game.sounds);
    music.drain(game.music);
    const t1 = performance.now();
    renderer.draw(game);
    if (hooks.auditing) for (const v of renderer.p.audit()) if (hooks.auditLog.length < 50) hooks.auditLog.push(`t=${game.t.toFixed(2)} ${game.state}: ${v}`);
    app.renderer.render(app.stage);
    const t2 = performance.now();
    updMs += (t1 - t0 - updMs) * 0.05;
    drawMs += (t2 - t1 - drawMs) * 0.05;
    fps += (1 / Math.max(dt, 1e-3) - fps) * 0.05;
    game.perf = [updMs, drawMs, fps];
    if (res === 2 && !params.has("res") && game.state === "play" && !hooks.paused) {
      slowFor = fps < 40 ? slowFor + dt : 0;
      if (slowFor > 3) lowerResolution();
    }
  };

  /** Too slow at 2x (an older laptop on a sharp screen): draw at 1x from now on. */
  function lowerResolution() {
    res = 1;
    slowFor = 0;
    app.renderer.resize(SW, SH, 1);
    app.stage.removeChild(renderer.p.root);
    renderer = new Renderer(atlas, app.renderer, 1);
    renderer.touch = touch;
    hooks.renderer = renderer;
    app.stage.addChild(renderer.p.root);
  }

  // test hooks (used by the Playwright checks; harmless otherwise)
  const hooks = {
    game,
    renderer,
    sfx,
    music,
    /** measure a sound offline: a recorded take once the recordings have loaded, else the synth */
    measureSound: (name: SoundName, step = 1, take = 0) => measureSound(name, step, sfx.sprite, take),
    paused: params.has("manual"),
    /** when true, every drawn frame checks that each Graphics stays inside its declared area */
    auditing: params.has("audit"),
    auditLog: [] as string[],
    get resolution() {
      return res;
    },
    /** run n frames at exactly 1/60 s each; draw every `every`-th frame and always the last */
    advance(n: number, every = 1) {
      for (let i = 0; i < n; i++) {
        if (every > 1 && i % every !== 0 && i !== n - 1) {
          game.musicPlaying = music.playing;
          game.update(1 / 60, held);
          sfx.drain(game.sounds);
          music.drain(game.music);
        } else frame(1 / 60);
      }
    },
    key(code: string) {
      game.handleKey(code);
    },
    hold(code: string, on: boolean) {
      if (on) held.add(code);
      else held.delete(code);
    },
  };
  (window as unknown as { __capy: typeof hooks }).__capy = hooks;

  watchPlay("capybara-roam-web", "Capybara Roam", () => ({
    playing: game.state === "play",
    marks: game.state === "over" ? [["game-over", "game over"]] : [],
  }));

  let last = performance.now();
  const tick = (now: number) => {
    requestAnimationFrame(tick); // schedule first, so one bad frame can't stop the loop
    const dt = Math.min(Math.max((now - last) / 1000, 0), 1 / 20);
    last = Math.max(last, now);
    if (!hooks.paused && dt > 0) frame(dt);
  };
  frame(1 / 60);
  setProgress(1, "Ready");
  document.body.classList.add("ready");
  requestAnimationFrame(tick);
}

/**
 * On-screen stick for phones and tablets: drag from the stick's centre to walk that way
 * (8 directions, the same as the arrow keys), II pauses, a tap on the picture starts.
 */
function setupTouch(game: Game, held: Set<string>, show: boolean) {
  const pad = document.getElementById("touch")!;
  if (!show) {
    pad.remove();
    return;
  }
  pad.hidden = false;
  const stick = document.getElementById("stick")!;
  const knob = document.getElementById("knob")!;
  const dirs = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];
  let id: number | null = null;
  const set = (e: PointerEvent) => {
    const r = stick.getBoundingClientRect();
    let dx = e.clientX - (r.left + r.width / 2);
    let dy = e.clientY - (r.top + r.height / 2);
    const len = Math.hypot(dx, dy);
    const max = r.width / 2 - 20;
    if (len > max) {
      dx = (dx / len) * max;
      dy = (dy / len) * max;
    }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    for (const d of dirs) held.delete(d);
    if (len < 14) return; // dead zone
    // one of 8 screen directions: each 45 degree slice holds one or two arrows
    const a = Math.atan2(dy, dx);
    const slice = Math.round(a / (Math.PI / 4)) & 7;
    const keys = [["ArrowRight"], ["ArrowRight", "ArrowDown"], ["ArrowDown"], ["ArrowDown", "ArrowLeft"], ["ArrowLeft"], ["ArrowLeft", "ArrowUp"], ["ArrowUp"], ["ArrowUp", "ArrowRight"]][slice];
    for (const k of keys) held.add(k);
  };
  const end = () => {
    id = null;
    knob.style.transform = "";
    for (const d of dirs) held.delete(d);
  };
  stick.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    id = e.pointerId;
    try {
      stick.setPointerCapture(e.pointerId);
    } catch {
      /* the stick still works without capture, as long as the finger stays on it */
    }
    if (game.state === "title") game.handleKey("Enter");
    set(e);
  });
  stick.addEventListener("pointermove", (e) => {
    if (e.pointerId === id) set(e);
  });
  stick.addEventListener("pointerup", end);
  stick.addEventListener("pointercancel", end);
  const pause = document.getElementById("pause")!;
  pause.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    game.handleKey("KeyP");
  });
}

main().catch((err) => {
  const s = document.getElementById("status");
  if (s) s.textContent = `Sorry, the game could not start: ${err instanceof Error ? err.message : String(err)}`;
  console.error(err);
});
