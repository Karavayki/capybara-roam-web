"""Run the original capy2 headless and save a frame, for side-by-side comparisons.

    CAPY2=/path/to/capy2 python3 tools/original_shot.py SEED OUT.png [MOVES]

MOVES is a string of w/a/s/d/. (half a second each). Needs pygame. capy2 itself is not changed.
"""
import os, sys, random
os.environ["SDL_VIDEODRIVER"] = "dummy"
os.environ["SDL_AUDIODRIVER"] = "dummy"
SRC = os.environ.get("CAPY2", os.path.expanduser("~/capy2"))  # a checkout of Karavayki/capy2
os.chdir(SRC); sys.path.insert(0, SRC)
import pygame
seed = int(sys.argv[1]) if len(sys.argv) > 1 else 7
out = sys.argv[2] if len(sys.argv) > 2 else "/tmp/capy/orig/o.png"
moves = sys.argv[3] if len(sys.argv) > 3 else ""
random.seed(seed)
pygame.init()
from core.constants import SCREEN_WIDTH, SCREEN_HEIGHT, FRUSTUM_RADIUS
screen = pygame.display.set_mode((SCREEN_WIDTH, SCREEN_HEIGHT))
from core.camera import Camera
from core.math_utils import cartesian_to_iso, iso_to_cartesian
from entities.capybara import Capybara
from input.input_handler import MovementIntent
from rendering.entity_renderer import EntityRenderer
from rendering.terrain_renderer import TerrainRenderer
from rendering.prop_renderer import PropRenderer
from world.world import World
from core.particle import ParticleSystem
world = World(100, 100); cap = Capybara(2.0, 2.0); world.player = cap
cam = Camera(SCREEN_WIDTH, SCREEN_HEIGHT); tr = TerrainRenderer(); er = EntityRenderer(); pr = PropRenderer(); ps = ParticleSystem.get_instance()
dirs = {"d": (1, -1), "s": (1, 1), "a": (-1, 1), "w": (-1, -1), ".": (0, 0)}
import math
frames = [c for c in moves for _ in range(30)] or ["."] * 30
for f, m in enumerate(frames):
    dx, dy = dirs[m]; L = math.hypot(dx, dy)
    intent = MovementIntent(dx / L, dy / L) if L else MovementIntent.stationary()
    dt = 1 / 60
    cap.update(dt, intent, world); ps.update(dt)
    ix, iy = cartesian_to_iso(cap.x + 0.5, cap.y + 0.5); cam.follow(ix, iy)
    screen.fill((30, 30, 30)); tr.render(world, screen, cam)
    cx, cy = iso_to_cartesian(cam.offset_x + cam.width / 2, cam.offset_y + cam.height / 2)
    sx, ex = int(cx) - FRUSTUM_RADIUS, int(cx) + FRUSTUM_RADIUS
    sy, ey = int(cy) - FRUSTUM_RADIUS, int(cy) + FRUSTUM_RADIUS
    items = [(p, wx, wy, wx + wy + p.depth_bias, "p") for p, wx, wy in world.get_props_in_range(sx, ex, sy, ey)]
    pwx = sx + (cap.x - sx) % world.cols; pwy = sy + (cap.y - sy) % world.rows
    items.append((cap, pwx, pwy, pwx + pwy + cap.depth_bias, "a"))
    for h in world.npcs:
        hx = sx + (h.x - sx) % world.cols; hy = sy + (h.y - sy) % world.rows
        if sx - 1 <= hx <= ex + 1 and sy - 1 <= hy <= ey + 1:
            h.update(dt, MovementIntent.stationary(), world)
            items.append((h, hx, hy, hx + hy + h.depth_bias, "a"))
    items.sort(key=lambda i: i[3])
    for e, x, y, k, t in items:
        (pr if t == "p" else er).render(e, screen, cam, world.query, x, y)
    ps.render(screen, cam)
pygame.image.save(screen, out)
print("saved", out, "player", cap.x, cap.y, "hp", cap.health)
