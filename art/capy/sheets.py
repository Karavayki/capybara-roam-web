"""The capybara from An's reference sheets (art/reference/capybara-*.jpeg).

Each sheet is a 5 x 5 grid of one view: side (facing right, a little toward the viewer),
front-right (the three-quarter diagonal, capybara-front-right.png), front (facing the viewer,
with a slight tilt to the right on purpose, to look more expressive) and back. Rows 1-4 are standing, walking and running frames; row 5 holds special
poses (lying, sitting, eating a leaf, lying flat, stretching).

For every frame this module:
  1. cuts it out of its grid cell and lifts the white background into proper alpha
     (only background that touches the cell border, so the cream chest stays; edge pixels
     are un-mixed from white, so there is no light halo),
  2. scales it (one scale for all three sheets, so every view is the same size),
  3. adds the same thin dark outline as every other sprite in the game,
  4. anchors it: the ground point under the middle of the body.

Directions (d faces yaw d * 45 degrees, d = 0 = screen down-right):

    d  screen        view
    0  down-right    front-right
    1  down          front (its slight tilt kept)
    2  down-left     front-right, mirrored
    3  left          side, mirrored
    4  up-left       side, mirrored (no back three-quarter sheet; on screen this way is
                     mostly sideways, 2:1, so the side view reads best)
    5  up            back
    6  up-right      side
    7  right         side
"""
import os

import numpy as np
from PIL import Image

from . import render3d

HERE = os.path.dirname(os.path.abspath(__file__))
REF = os.path.join(HERE, "..", "reference")
RES = render3d.RES

# standing height of the capybara in the atlas, at 1x (the blocky capy2 sprite was 55 px)
STAND_H = 55
# the ground point under the body sits this far above the lowest foot, at 1x
FOOT_DROP = 7
OUTLINE = (46, 30, 30)

VIEW = {0: "front-right", 1: "front", 2: "front-right_m", 3: "side_m", 4: "side_m", 5: "back", 6: "side", 7: "side"}
# capy2's small sheet has a light anti-aliased rim baked in: peel one source pixel off it
PEEL = {"front-right": 1}
FILES = {"side": "capybara-side.jpeg", "front": "capybara-front.jpeg", "back": "capybara-back.jpeg",
         "front-right": "capybara-front-right.png"}

# pose -> list of (row, column) frames, 1-based like the sheets
POSES = {
    "idle": [(1, 1), (1, 2), (1, 3), (1, 4)],
    "walk": [(2, 1), (2, 2), (2, 3), (2, 4), (3, 1), (3, 2), (3, 3), (3, 4)],
    "eat": [(5, 3), (5, 3), (5, 3), (5, 3)],
    "dive": [(4, 1), (4, 2), (4, 3), (4, 4)],
    "swim": [(1, 1), (1, 2), (1, 3), (1, 4)],
    "shake": [(1, 1), (1, 3), (1, 1), (1, 3)],
    "hurt": [(5, 4)],
}
# how much of the standing height stays above the water when swimming
SWIM_SHOW = 0.55


def _runs(v):
    out, start = [], None
    for i, x in enumerate(v):
        if x and start is None:
            start = i
        if not x and start is not None:
            out.append((start, i))
            start = None
    if start is not None:
        out.append((start, len(v)))
    return out


def _flood_border(mask):
    """Pixels of `mask` connected to the image border (4-neighbour flood fill)."""
    h, w = mask.shape
    seen = np.zeros_like(mask)
    stack = [(y, x) for y in range(h) for x in (0, w - 1) if mask[y, x]]
    stack += [(y, x) for x in range(w) for y in (0, h - 1) if mask[y, x]]
    for y, x in stack:
        seen[y, x] = True
    while stack:
        y, x = stack.pop()
        for ny, nx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
            if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not seen[ny, nx]:
                seen[ny, nx] = True
                stack.append((ny, nx))
    return seen


def _matte(rgb):
    """RGB on white -> RGBA (float 0..1, straight alpha)."""
    c = rgb.astype(np.float32)
    d = (255.0 - c).max(axis=2)
    lo, hi = 10.0, 60.0
    bg = _flood_border(d < hi)
    a = np.where(bg, np.clip((d - lo) / (hi - lo), 0, 1), 1.0).astype(np.float32)
    # un-mix the white: c = a * fg + (1 - a) * 255
    safe = np.maximum(a, 1e-3)[..., None]
    fg = np.clip((c - (1 - a[..., None]) * 255.0) / safe, 0, 255) / 255.0
    return np.dstack([fg, a])


def load_sheet(name):
    """name: a key of FILES -> {(row, col): RGBA float array at source size}."""
    rgb = np.asarray(Image.open(os.path.join(REF, FILES[name])).convert("RGB"))
    d = (255 - rgb.astype(int)).max(axis=2) > 40
    size = rgb.shape[1]
    cols = [r for r in _runs(d.sum(0) > 0) if r[1] - r[0] > size / 40]
    rows = [r for r in _runs(d.sum(1) > 0) if r[1] - r[0] > size / 40]
    if len(cols) != 5 or len(rows) != 5:
        raise SystemExit("%s: expected a 5 x 5 grid, found %d x %d" % (FILES[name], len(rows), len(cols)))
    out = {}
    pad = max(3, size // 170)
    for ri, (y0, y1) in enumerate(rows):
        for ci, (x0, x1) in enumerate(cols):
            cell = rgb[max(0, y0 - pad):y1 + pad, max(0, x0 - pad):x1 + pad]
            img = _matte(cell)
            for _ in range(PEEL.get(name, 0)):
                a = img[..., 3]
                e = a.copy()
                e[1:] = np.minimum(e[1:], a[:-1])
                e[:-1] = np.minimum(e[:-1], a[1:])
                e[:, 1:] = np.minimum(e[:, 1:], a[:, :-1])
                e[:, :-1] = np.minimum(e[:, :-1], a[:, 1:])
                img[..., 3] = e
            out[(ri + 1, ci + 1)] = img
    return out


def _resize(img, k):
    """Scale an RGBA float image by k, in premultiplied alpha (no dark or light fringes).
    A whole-number enlargement of a small pixel sheet keeps its crisp pixels."""
    if k >= 2 and abs(k - round(k)) < 1e-9:
        n = int(round(k))
        return np.repeat(np.repeat(img, n, axis=0), n, axis=1)
    h, w = img.shape[:2]
    nw, nh = max(1, round(w * k)), max(1, round(h * k))
    pre = img.copy()
    pre[..., :3] *= pre[..., 3:4]
    chans = [np.asarray(Image.fromarray(pre[..., i].astype(np.float32), "F").resize((nw, nh), Image.LANCZOS)) for i in range(4)]
    out = np.clip(np.dstack(chans), 0, 1)
    a = np.maximum(out[..., 3:4], 1e-4)
    out[..., :3] = np.clip(out[..., :3] / a, 0, 1)
    out[..., :3] *= out[..., 3:4] > 1e-3
    return out


def _outline(img, px):
    """Put a dark outline `px` wide behind the sprite (like the baked sprites have)."""
    a = img[..., 3]
    grown = a.copy()
    for _ in range(px):
        g = grown.copy()
        g[1:] = np.maximum(g[1:], grown[:-1])
        g[:-1] = np.maximum(g[:-1], grown[1:])
        g[:, 1:] = np.maximum(g[:, 1:], grown[:, :-1])
        g[:, :-1] = np.maximum(g[:, :-1], grown[:, 1:])
        grown = g
    ol = np.zeros_like(img)
    ol[..., :3] = np.array(OUTLINE, np.float32) / 255.0
    ol[..., 3] = grown * 0.9
    # the sprite over its outline
    out = img.copy()
    out[..., 3] = a + ol[..., 3] * (1 - a)
    s = np.maximum(out[..., 3:4], 1e-4)
    out[..., :3] = (img[..., :3] * a[..., None] + ol[..., :3] * ol[..., 3:4] * (1 - a[..., None])) / s
    return out


def _body_centre_x(img):
    """Middle of the body: the mean x of the opaque pixels in the upper 70 % of the sprite."""
    a = img[..., 3]
    ys, xs = np.nonzero(a > 0.5)
    top, bottom = ys.min(), ys.max()
    keep = ys <= top + 0.7 * (bottom - top)
    return float(xs[keep].mean())


class Frames:
    """All capybara frames as RGBA uint8 arrays with their anchors, at the atlas resolution."""

    def __init__(self):
        self.sheets = {n: load_sheet(n) for n in FILES}
        # the three big sheets share one scale, set by the side view's first standing frame;
        # the front-right sheet is capy2's own size (84 px cells, drawn 1:1 in capy2), so it
        # is simply doubled for the 2x atlas
        stand = self.sheets["side"][(1, 1)]
        ys = np.nonzero(stand[..., 3] > 0.5)[0]
        side_k = STAND_H * RES / float(ys.max() - ys.min() + 1)
        self.k = {"side": side_k, "front": side_k, "back": side_k, "front-right": float(RES)}
        self._cache = {}

    def _frame(self, view, rc):
        key = (view, rc)
        if key not in self._cache:
            sheet = view[:-2] if view.endswith("_m") else view
            img = _resize(self.sheets[sheet][rc], self.k[sheet])
            if view.endswith("_m"):
                img = img[:, ::-1].copy()
            self._cache[key] = img
        return self._cache[key]

    def get(self, pose, f, d):
        """-> (RGBA uint8 array, (ax, ay)) for task ("capy", pose, f, d)."""
        img = self._frame(VIEW[d], POSES[pose][f]).copy()
        if pose == "eat":
            # chewing: a tiny squash and stretch on the same frame
            sy = (1.0, 0.975, 1.0, 1.02)[f]
            h, w = img.shape[:2]
            img = np.clip(np.asarray(Image.fromarray((img * 255).astype(np.uint8)).resize((w, round(h * sy)), Image.LANCZOS)) / 255.0, 0, 1)
        a = img[..., 3]
        ys = np.nonzero(a > 0.5)[0]
        bottom = float(ys.max()) + 1
        ax = _body_centre_x(img)
        ay = bottom - FOOT_DROP * RES
        if pose == "swim":
            # only the top shows above the water; the anchor is the water surface
            top = float(ys.min())
            cut = int(round(top + SWIM_SHOW * (bottom - top)))
            img = img[:cut].copy()
            # a soft wet band just above the waterline
            band = 4 * RES
            for i in range(band):
                y = cut - 1 - i
                if y >= 0:
                    k = 0.35 * (1 - i / band)
                    img[y, :, :3] = img[y, :, :3] * (1 - k) + np.array([0.55, 0.75, 0.9]) * k
            ay = float(cut) - 2 * RES
        img = _outline(img, RES)
        pad = 2 * RES + 2
        img = np.pad(img, ((pad, pad), (pad, pad), (0, 0)))
        return (img * 255 + 0.5).astype(np.uint8), (ax + pad, ay + pad)
