/**
 * Little visual effects that live in the world: water droplets, leaf bits, sparkles,
 * bubbles and ripple rings (capy2: core/particle.py).
 *
 * capy2 moved its particles in flat map coordinates and drew them at sea level, so on
 * a hill they appeared under the ground. Here every particle has a real height above
 * the ground point it was born on, and falls back to that ground.
 */
import type { RGB } from "./config";
import type { Rng } from "./rng";

export type ParticleKind = "drop" | "bit" | "spark" | "bubble" | "ring";

export interface Particle {
  kind: ParticleKind;
  /** map position (tiles) */
  x: number;
  y: number;
  /** height above the ground it started on (pixels, up is positive) */
  z: number;
  /** ground height under the particle (pixels) */
  ground: number;
  vx: number;
  vy: number;
  vz: number;
  /** gravity in pixels / s^2 (0 = floats) */
  g: number;
  life: number;
  max: number;
  color: RGB;
  size: number;
}

/** Plenty for every effect at once; older particles give way when it is full. */
export const MAX_PARTICLES = 600;

export class Effects {
  list: Particle[] = [];
  constructor(private rng: Rng) {}

  private add(p: Particle): void {
    if (this.list.length >= MAX_PARTICLES) this.list.shift();
    this.list.push(p);
  }

  /** A spray of drops thrown up and out (splashes, water shaken off, chewed leaves). */
  burst(x: number, y: number, ground: number, count: number, color: RGB, o: { kind?: ParticleKind; up?: number; spread?: number; z?: number; size?: number } = {}): void {
    const r = this.rng;
    for (let i = 0; i < count; i++) {
      const a = r.uniform(0, Math.PI * 2);
      const s = r.uniform(0.2, 1) * (o.spread ?? 1.2);
      this.add({
        kind: o.kind ?? "drop",
        x: x + r.uniform(-0.08, 0.08),
        y: y + r.uniform(-0.08, 0.08),
        z: o.z ?? 10,
        ground,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s,
        vz: r.uniform(0.5, 1) * (o.up ?? 90),
        g: 320,
        life: 0,
        max: r.uniform(0.35, 0.65),
        color,
        size: o.size ?? r.uniform(1.6, 2.6),
      });
    }
  }

  /** Bubbles that rise from under the water and pop. */
  bubble(x: number, y: number, color: RGB = [220, 240, 255]): void {
    const r = this.rng;
    this.add({ kind: "bubble", x: x + r.uniform(-0.15, 0.15), y: y + r.uniform(-0.15, 0.15), z: 0, ground: 0, vx: 0, vy: 0, vz: r.uniform(6, 12), g: 0, life: 0, max: r.uniform(0.5, 0.9), color, size: r.uniform(1.2, 2.2) });
  }

  /** An expanding ripple ring on the water surface. */
  ring(x: number, y: number, ground: number, life: number, size: number, color: RGB = [200, 230, 255]): void {
    this.add({ kind: "ring", x, y, z: 0, ground, vx: 0, vy: 0, vz: 0, g: 0, life: 0, max: life, color, size });
  }

  update(dt: number): void {
    let w = 0;
    for (const p of this.list) {
      p.life += dt;
      if (p.life >= p.max) continue;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vz -= p.g * dt;
      p.z += p.vz * dt;
      if (p.g > 0 && p.z < 0) {
        // landed: rest on the ground and fade out quickly
        p.z = 0;
        p.vx = p.vy = p.vz = 0;
        p.life = Math.max(p.life, p.max - 0.08);
      }
      this.list[w++] = p;
    }
    this.list.length = w;
  }

  clear(): void {
    this.list.length = 0;
  }
}
