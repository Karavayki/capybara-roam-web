"""Shape descriptions of the capybara, its neighbours and the island props.

Every function returns a list of primitives in model space: origin on the
ground under the character, +x forward, +z up, units = map tiles.

The looks follow capy2's original sprites (the blocky voxel capybara, the
round spiky hedgehog, the grey opossum, the red piranha, broccoli, cactus and
pumpkin), redrawn as one family: same light, same outline, same scale.
"""
import math

import numpy as np

from .render3d import Ellipsoid, Mat, box, prism, rot_x, rot_y, rot_z, scale, tetra, transform, wave_noise


def mix(a, b, t):
    t = np.clip(t, 0, 1)[:, None]
    return a * (1 - t) + b * t


def C(*rgb):
    return np.array(rgb, dtype=np.float64) / 255.0


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def solid(rgb, **kw):
    kw.setdefault("fur", 0.0)
    return Mat(rgb, **kw)


M_SPARK = Mat((255, 255, 255), emissive=1.0, fur=0, outline=False)
M_BLACK = solid((26, 16, 14), spec=0.9, power=50, rim=0.05)


# ===========================================================================
# Capybara: a round, soft, cute capybara built from ovoids (capy2's was a voxel figure;
# An asked for it well rounded in every sense).
# ===========================================================================
CAPY = (196, 112, 54)
CAPY_TOP = (222, 146, 80)
CAPY_DEEP = (150, 76, 36)
CAPY_LEG = (140, 72, 36)
CAPY_SNOUT = (150, 76, 38)
CAPY_CREAM = (232, 184, 132)
CAPY_BLUSH = (236, 140, 120)


def _capy_fur(p, l, n):
    # warm brown, lighter on the back, with a soft fur shimmer (no blocky grain)
    base = mix(np.broadcast_to(C(*CAPY), (len(p), 3)), C(*CAPY_TOP), smooth(0.15, 0.95, n[:, 2]) * 0.5)
    nz = wave_noise(p, 60.0)
    return base * (1.0 + nz[:, None] * 0.035)


def _capy_snout(p, l, n):
    # darker muzzle with a soft pink blush on each cheek
    col = np.broadcast_to(C(*CAPY_SNOUT), (len(p), 3)).copy()
    blush = smooth(0.55, 0.2, np.hypot(l[:, 0] + 0.35, np.abs(l[:, 1]) - 0.78) + np.abs(l[:, 2] - 0.05) * 0.9)
    return mix(col, C(*CAPY_BLUSH), blush * 0.55)


M_CAPY = Mat(CAPY, pattern=_capy_fur, fur=0.04, rim=0.24, spec=0.06, power=10)
M_CAPY_DEEP = solid(CAPY_DEEP, rim=0.18)
M_CAPY_LEG = solid(CAPY_LEG, rim=0.18)
M_CAPY_SNOUT = Mat(CAPY_SNOUT, pattern=_capy_snout, fur=0.03, rim=0.2)
M_CAPY_NOSE = solid((64, 30, 20), spec=0.5, power=24)
M_CAPY_CREAM = Mat(CAPY_CREAM, fur=0.04, rim=0.22)
M_CAPY_EAR = solid((110, 54, 30), rim=0.2)
M_CAPY_EAR_IN = solid((214, 130, 110), rim=0.1, outline=False)
M_CAPY_LID = solid((96, 46, 26))
M_LEAF = Mat((110, 190, 60), pattern=lambda p, l, n: mix(np.broadcast_to(C(110, 190, 60), (len(p), 3)), C(60, 140, 40),
                                                         smooth(-0.2, 0.6, wave_noise(p, 60.0))), fur=0.0, rim=0.25)


def capybara(pose="idle", phase=0.0, blink=False):
    """pose: idle | walk | eat | dive | swim | shake | hurt"""
    a = phase * 2 * math.pi
    bob = 0.0
    leg = [0.0, 0.0, 0.0, 0.0]          # front-left, front-right, back-left, back-right swing (rad)
    body_pitch = 0.0
    body_roll = 0.0
    head_pitch = 0.0
    head_dz = 0.0
    jaw = 0.0
    leaf = False
    eyes_closed = blink
    if pose == "walk":
        bob = abs(math.sin(a)) * 0.025
        s = math.sin(a) * 0.55
        leg = [s, -s, -s, s]
        body_pitch = math.sin(a * 2) * 0.025
    elif pose == "idle":
        bob = math.sin(a) * 0.008
        head_pitch = math.sin(a) * 0.03
    elif pose == "eat":
        head_pitch = 0.22
        head_dz = -0.04
        jaw = 0.5 + 0.5 * math.sin(a)
        leaf = True
        eyes_closed = phase >= 0.5
    elif pose == "dive":
        body_pitch = -0.22 + 0.44 * phase
        leg = [-1.0, -1.0, 0.9, 0.9]
        head_pitch = -0.1 + 0.25 * phase
    elif pose == "swim":
        s = math.sin(a) * 0.7
        leg = [s, -s, -s, s]
        bob = math.sin(a) * 0.01
        head_pitch = -0.08
    elif pose == "shake":
        body_roll = math.sin(a) * 0.22
        bob = 0.01
        eyes_closed = True
    elif pose == "hurt":
        body_pitch = -0.12
        head_pitch = -0.2
        eyes_closed = True

    E = Ellipsoid
    # --- legs: short round legs with little oval feet, swinging about the hip ---
    legs = []
    hips = [(0.16, 0.11), (0.16, -0.11), (-0.18, 0.115), (-0.18, -0.115)]
    for i, (hx, hy) in enumerate(hips):
        r = rot_y(leg[i])
        piece = [E((0, 0, -0.07), (0.058, 0.056, 0.09), M_CAPY_LEG),
                 E((0.018, 0, -0.145), (0.066, 0.055, 0.032), M_CAPY_DEEP)]
        legs += transform(piece, r, (hx, hy, 0.175 + bob))

    # --- body: one soft barrel, a fuller rump and a cream chest ---
    body = [
        E((0.0, 0, 0.31), (0.29, 0.185, 0.165), M_CAPY),
        E((-0.13, 0, 0.32), (0.19, 0.195, 0.175), M_CAPY),
        E((0.18, 0, 0.285), (0.1, 0.12, 0.1), M_CAPY_CREAM),
    ]
    pivot = np.array([0.0, 0, 0.2])
    rb = rot_y(body_pitch) @ rot_x(body_roll)
    body = transform(transform(body, np.eye(3), -pivot), rb, pivot + [0, 0, bob])

    # --- head: big and round, a soft muzzle, button nose, round ears, shiny eyes ---
    head = [
        E((0, 0, 0), (0.16, 0.148, 0.135), M_CAPY),
        E((0.14, 0, -0.035 - jaw * 0.01), (0.115, 0.118, 0.09), M_CAPY_SNOUT),
        E((0.245, 0, -0.005), (0.03, 0.06, 0.03), M_CAPY_NOSE),
        E((0.195, 0, -0.1 - jaw * 0.028), (0.06, 0.07, 0.03), M_CAPY_SNOUT),  # chin
    ]
    for side in (1, -1):
        ear = [E((0, 0, 0), (0.035, 0.045, 0.05), M_CAPY_EAR),
               E((0.022, 0, 0.004), (0.012, 0.03, 0.034), M_CAPY_EAR_IN)]
        head += transform(ear, rot_x(-0.35 * side) @ rot_z(0.25 * side), (-0.06, 0.105 * side, 0.135))
        ec = np.array([0.075, 0.118 * side, 0.045])
        if eyes_closed:
            head.append(E(ec + [0, 0.006 * side, -0.004], (0.026, 0.012, 0.007), M_CAPY_LID))
        else:
            head.append(E(ec, (0.03, 0.018, 0.034), M_BLACK))
            head.append(E(ec + [0.014, 0.013 * side, 0.014], (0.01, 0.006, 0.01), M_SPARK))
    if leaf:
        lf = [E((0, 0, 0), (0.05, 0.075, 0.009), M_LEAF, rot_z(0.5)),
              E((0.02, 0.045, 0.005), (0.038, 0.032, 0.009), M_LEAF, rot_z(-0.4))]
        head += transform(lf, rot_x(0.35 * math.sin(a)), (0.255, 0.035, -0.11 - jaw * 0.03))
    hp = np.array([0.29, 0, 0.47 + head_dz])
    head = transform(head, rot_y(head_pitch), hp)
    head = transform(transform(head, np.eye(3), -pivot), rb, pivot + [0, 0, bob])

    return legs + body + head


# ===========================================================================
# Hedgehog: round and upright, cream face and tummy, a coat of brown spikes.
# ===========================================================================
SPIKE = (120, 74, 46)
SPIKE_DARK = (78, 44, 28)
SPIKE_TIP = (214, 182, 140)
HOG_FACE = (244, 218, 172)


def _spike_pat(p, l, n):
    nz = wave_noise(p, 90.0)
    col = mix(np.broadcast_to(C(*SPIKE), (len(p), 3)), C(*SPIKE_DARK), smooth(0.0, -0.6, nz))
    return mix(col, C(*SPIKE_TIP), smooth(0.45, 0.9, nz) * 0.6)


M_SPIKES = Mat(SPIKE, pattern=_spike_pat, fur=0.0, rim=0.25)
M_SPIKE = solid(SPIKE_DARK, rim=0.2)
M_SPIKE_TIP = solid(SPIKE_TIP, rim=0.2)


def _hog_face(p, l, n):
    col = np.broadcast_to(C(*HOG_FACE), (len(p), 3)).copy()
    cheek = smooth(0.42, 0.15, np.hypot(l[:, 0] - 0.55, np.abs(l[:, 1]) - 0.62) + np.abs(l[:, 2] + 0.1) * 0.8)
    return mix(col, C(240, 140, 140), cheek * 0.75)


M_HOG_FACE = Mat(HOG_FACE, pattern=_hog_face, fur=0.04, rim=0.22)
M_HOG_FEET = solid((92, 52, 34), rim=0.15)
M_HOG_NOSE = solid((40, 24, 22), spec=1.0, power=50)


def _spike_coat(center, radii, rng, n, back_only=True, length=0.07):
    """Little cone spikes sticking out of an ellipsoid, mostly over its back."""
    prims = []
    cx, cy, cz = center
    golden = math.pi * (3 - math.sqrt(5))
    for i in range(n):
        t = (i + 0.5) / n
        zc = 1 - 2 * t
        r = math.sqrt(max(0.0, 1 - zc * zc))
        th = i * golden + rng.uniform(-0.2, 0.2)
        d = np.array([r * math.cos(th), r * math.sin(th), zc])
        if back_only and (d[0] > 0.25 or d[2] < -0.45):
            continue
        base = np.array(center) + d * np.array(radii) * 0.92
        tip = base + d * length * rng.uniform(0.8, 1.2) + np.array([-0.025, 0, 0.012])
        side = np.cross(d, [0, 0, 1.0])
        if np.linalg.norm(side) < 1e-6:
            side = np.array([0, 1.0, 0])
        side /= np.linalg.norm(side)
        up = np.cross(side, d)
        w = 0.022
        prims.append(tetra([base + side * w, base - side * w * 0.5 + up * w, base - side * w * 0.5 - up * w, tip],
                           M_SPIKE_TIP if rng.random() < 0.3 else M_SPIKE))
    return prims


def hedgehog(pose="idle", phase=0.0, blink=False):
    """pose: idle | walk"""
    rng = np.random.default_rng(11)
    a = phase * 2 * math.pi
    bob = 0.0
    steps = [0.0, 0.0]
    if pose == "walk":
        bob = abs(math.sin(a)) * 0.018
        steps = [math.sin(a) * 0.035, -math.sin(a) * 0.035]
    else:
        bob = math.sin(a) * 0.004
    prims = []
    for i, side in enumerate((1, -1)):
        prims.append(Ellipsoid((0.04 + steps[i], 0.07 * side, 0.03 + max(0, steps[i]) * 0.5),
                               (0.06, 0.04, 0.032), M_HOG_FEET))
    body_c = (-0.03, 0, 0.2 + bob)
    prims.append(Ellipsoid(body_c, (0.16, 0.16, 0.19), M_SPIKES))
    prims += _spike_coat(body_c, (0.16, 0.16, 0.19), rng, 54, length=0.055)
    # a big cream face and tummy in front
    prims.append(Ellipsoid((0.07, 0, 0.19 + bob), (0.115, 0.135, 0.16), M_HOG_FACE))
    prims.append(Ellipsoid((0.19, 0, 0.2 + bob), (0.06, 0.05, 0.045), M_HOG_FACE, rot_y(0.15)))
    prims.append(Ellipsoid((0.245, 0, 0.198 + bob), (0.022, 0.024, 0.022), M_HOG_NOSE))
    for side in (1, -1):
        # tiny arms
        prims.append(Ellipsoid((0.13, 0.085 * side, 0.1 + bob), (0.03, 0.025, 0.04), M_HOG_FACE, rot_x(0.4 * side)))
        # ears
        prims.append(Ellipsoid((0.03, 0.105 * side, 0.34 + bob), (0.024, 0.032, 0.032), M_HOG_FACE))
        ec = np.array([0.15, 0.068 * side, 0.25 + bob])
        if blink:
            prims.append(Ellipsoid(ec, (0.01, 0.022, 0.006), solid((60, 36, 28))))
        else:
            prims.append(Ellipsoid(ec, (0.018, 0.018, 0.024), M_BLACK))
            prims.append(Ellipsoid(ec + [0.015, -0.004 * side, 0.01], (0.006, 0.006, 0.006), M_SPARK))
    return scale(prims, 1.0)


def hedgehog_ball(phase=0.0):
    """Curled up: a spiky ball with the face hidden inside."""
    rng = np.random.default_rng(12)
    c = (0, 0, 0.14)
    prims = [Ellipsoid(c, (0.15, 0.14, 0.13), M_SPIKES, rot_z(phase))]
    prims += _spike_coat(c, (0.15, 0.14, 0.13), rng, 90, back_only=False, length=0.06)
    prims.append(Ellipsoid((0.12, 0, 0.07), (0.05, 0.08, 0.04), M_HOG_FACE))
    return prims


# ===========================================================================
# Opossum: grey coat, white face, pink nose, ears, toes and a long bare tail.
# ===========================================================================
POS_GREY = (150, 140, 138)
POS_DARK = (96, 86, 86)
POS_FACE = (246, 238, 226)
POS_PINK = (244, 160, 160)


def _pos_coat(p, l, n):
    nz = wave_noise(p, 80.0)
    col = mix(np.broadcast_to(C(*POS_GREY), (len(p), 3)), C(196, 192, 184), smooth(0.2, 0.9, nz) * 0.6)
    return mix(col, C(*POS_DARK), smooth(0.0, -0.7, n[:, 2]) * 0.5)


M_POS = Mat(POS_GREY, pattern=_pos_coat, fur=0.0, rim=0.25)
M_POS_DARK = solid(POS_DARK, rim=0.18)
M_POS_FACE = Mat(POS_FACE, fur=0.04, rim=0.2)
M_POS_PINK = solid(POS_PINK, rim=0.22, spec=0.2, power=16)
M_POS_EAR = solid((40, 34, 36), rim=0.2)


def _tail(points, r0, r1, mat):
    out = []
    n = len(points)
    for k, pt in enumerate(points):
        t = k / max(1, n - 1)
        r = r0 + (r1 - r0) * t
        out.append(Ellipsoid(pt, (r, r, r), mat))
    return out


def opossum(pose="idle", phase=0.0, blink=False):
    """pose: idle | walk | dead (playing dead on its back)"""
    a = phase * 2 * math.pi
    bob = 0.0
    leg = [0.0, 0.0, 0.0, 0.0]
    tail_sw = math.sin(a) * 0.15
    if pose == "walk":
        bob = abs(math.sin(a)) * 0.012
        s = math.sin(a) * 0.5
        leg = [s, -s, -s, s]
    else:
        bob = math.sin(a) * 0.004
    dead = pose == "dead"
    prims = []
    # legs
    hips = [(0.11, 0.07), (0.11, -0.07), (-0.11, 0.075), (-0.11, -0.075)]
    for i, (hx, hy) in enumerate(hips):
        r = rot_y(leg[i])
        piece = [Ellipsoid((0, 0, -0.045), (0.03, 0.028, 0.05), M_POS_DARK),
                 Ellipsoid((0.015, 0, -0.088), (0.032, 0.026, 0.016), M_POS_PINK)]
        prims += transform(piece, r, (hx, hy, 0.1 + bob))
    # body
    prims.append(Ellipsoid((-0.02, 0, 0.15 + bob), (0.2, 0.115, 0.1), M_POS))
    prims.append(Ellipsoid((0.1, 0, 0.16 + bob), (0.1, 0.1, 0.09), M_POS))
    # head: white wedge with a pointy pink-tipped snout
    head = [Ellipsoid((0, 0, 0), (0.085, 0.08, 0.07), M_POS_FACE),
            Ellipsoid((0.085, 0, -0.018), (0.07, 0.042, 0.038), M_POS_FACE, rot_y(0.12)),
            Ellipsoid((0.152, 0, -0.026), (0.018, 0.02, 0.016), M_POS_PINK)]
    for side in (1, -1):
        head.append(Ellipsoid((-0.03, 0.06 * side, 0.06), (0.018, 0.04, 0.042), M_POS_EAR, rot_x(0.3 * side)))
        ec = np.array([0.05, 0.05 * side, 0.02])
        if dead:
            for sgn in (1, -1):
                head.append(Ellipsoid(ec, (0.004, 0.02, 0.004), M_BLACK, rot_x(sgn * 0.8)))
        elif blink:
            head.append(Ellipsoid(ec, (0.008, 0.016, 0.005), solid((50, 40, 40))))
        else:
            head.append(Ellipsoid(ec, (0.014, 0.014, 0.017), M_BLACK))
            head.append(Ellipsoid(ec + [0.012, -0.003 * side, 0.008], (0.005, 0.005, 0.005), M_SPARK))
    if dead:
        head.append(Ellipsoid((0.11, 0.025, -0.06), (0.02, 0.012, 0.03), M_POS_PINK))      # tongue out
    prims += transform(head, rot_y(-0.05), (0.2, 0, 0.2 + bob))
    # long bare pink tail with a curl at the tip
    pts = []
    for k in range(14):
        t = k / 13
        ang = tail_sw * t
        x = -0.2 - 0.3 * t
        y = math.sin(ang) * 0.3 * t + 0.06 * math.sin(t * 3.5) * t
        z = 0.14 - 0.11 * t + 0.05 * smooth(0.75, 1.0, np.array([t]))[0]
        pts.append((x, y, max(0.02, z)))
    prims += _tail(pts, 0.026, 0.011, M_POS_PINK)
    if dead:
        # flop over: on its back with the legs in the air
        prims = transform(prims, rot_x(math.pi * 0.92), (0, 0, 0.22))
    return prims


# ===========================================================================
# Piranha: a red fish with a darker tail fin, a white eye and little teeth.
# Model z = 0 is the water surface; the baker cuts away what is under it.
# ===========================================================================
FISH = (200, 52, 52)
FISH_DARK = (146, 28, 30)


def _fish_pat(p, l, n):
    col = mix(np.broadcast_to(C(*FISH), (len(p), 3)), C(*FISH_DARK), smooth(0.2, 0.9, l[:, 2]) * 0.6)
    return mix(col, C(236, 120, 96), smooth(-0.1, -0.8, l[:, 2]) * 0.6)


M_FISH = Mat(FISH, pattern=_fish_pat, fur=0.0, rim=0.3, spec=0.35, power=24)
M_FIN = solid(FISH_DARK, rim=0.25)
M_EYE_WHITE = solid((250, 250, 245), spec=0.5, power=30)
M_TOOTH = solid((255, 255, 248), rim=0.3, outline=False)


def piranha(pose="swim", phase=0.0, z0=0.0):
    a = phase * 2 * math.pi
    wag = math.sin(a) * 0.35
    prims = [Ellipsoid((0, 0, 0), (0.19, 0.065, 0.13), M_FISH)]
    # tail fin swings with the stroke
    tail = [prism([(0, 0, 0), (-0.13, 0.012, 0.1), (-0.13, 0.012, -0.1),
                   (0, -0.012, 0), (-0.13, -0.012, 0.1), (-0.13, -0.012, -0.1)], M_FIN)]
    prims += transform(tail, rot_z(wag), (-0.16, 0, 0))
    # dorsal fin
    prims.append(prism([(0.04, 0.008, 0.12), (-0.1, 0.008, 0.11), (-0.06, 0.008, 0.2),
                        (0.04, -0.008, 0.12), (-0.1, -0.008, 0.11), (-0.06, -0.008, 0.2)], M_FIN))
    for side in (1, -1):
        ec = np.array([0.1, 0.05 * side, 0.04])
        prims.append(Ellipsoid(ec, (0.032, 0.016, 0.032), M_EYE_WHITE))
        prims.append(Ellipsoid(ec + [0.012, 0.012 * side, 0.002], (0.015, 0.008, 0.016), M_BLACK))
        # side fin
        prims.append(Ellipsoid((0.02, 0.07 * side, -0.03), (0.05, 0.012, 0.025), M_FIN, rot_x(0.6 * side)))
        for k in range(3):
            prims.append(tetra([(0.15 + 0.012 * k, (0.015 + 0.018 * k) * side, -0.05),
                                (0.165 + 0.012 * k, (0.027 + 0.018 * k) * side, -0.05),
                                (0.155 + 0.012 * k, (0.02 + 0.018 * k) * side, -0.045 + 0.0),
                                (0.158 + 0.012 * k, (0.021 + 0.018 * k) * side, -0.085)], M_TOOTH))
    # under-bite jaw
    prims.append(Ellipsoid((0.12, 0, -0.07), (0.07, 0.05, 0.03), M_FISH))
    return transform(prims, np.eye(3), (0, 0, z0))


# ===========================================================================
# Props
# ===========================================================================
def _leafy(base, dark, light, freq=30.0):
    base, dark, light = C(*base), C(*dark), C(*light)

    def pat(p, l, n):
        nz = wave_noise(p, freq) * 0.6 + wave_noise(p * 2.1, freq) * 0.4
        col = mix(np.broadcast_to(base, (len(p), 3)), dark, smooth(0.1, -0.5, nz))
        col = mix(col, light, smooth(0.35, 0.8, nz) * smooth(-0.2, 0.6, n[:, 2]))
        return col
    return pat


def broccoli(seed):
    """A small broccoli tree: pale stalk, dark bumpy florets."""
    rng = np.random.default_rng(seed)
    stalk = Mat((120, 182, 80), pattern=lambda p, l, n: mix(np.broadcast_to(C(124, 186, 84), (len(p), 3)), C(84, 140, 56),
                                                            smooth(0.3, 0.9, np.sin(np.arctan2(l[:, 1], l[:, 0]) * 7) * 0.5 + 0.5) * 0.5),
                fur=0.0, rim=0.2)
    base, dark, light = [((40, 120, 46), (14, 66, 26), (96, 170, 76)),
                         ((34, 108, 44), (12, 58, 24), (86, 158, 70)),
                         ((48, 128, 42), (18, 72, 24), (110, 178, 74))][seed % 3]
    floret = Mat(base, pattern=_leafy(base, dark, light, 70.0), fur=0.0, rim=0.3)
    h = rng.uniform(0.92, 1.08)
    prims = [Ellipsoid((0, 0, 0.2 * h), (0.058, 0.054, 0.22 * h), stalk),
             Ellipsoid((0, 0, 0.02), (0.075, 0.07, 0.03), stalk)]
    for side in (1, -1):
        prims.append(Ellipsoid((0.0, 0.045 * side, 0.36 * h), (0.03, 0.026, 0.08), stalk, rot_x(-0.6 * side)))
    for _ in range(9):
        th = rng.uniform(0, 2 * math.pi)
        rr = rng.uniform(0.04, 0.11)
        r = rng.uniform(0.07, 0.095)
        prims.append(Ellipsoid((math.cos(th) * rr, math.sin(th) * rr, 0.46 * h + rng.uniform(-0.04, 0.05)), (r, r, r * 0.85), floret))
    prims.append(Ellipsoid((0, 0, 0.54 * h), (0.1, 0.1, 0.08), floret))
    return scale(prims, 1.05)


def cactus(seed):
    """A saguaro with two arms on a little patch of sand."""
    rng = np.random.default_rng(seed)

    def green(p, l, n):
        ang = np.arctan2(l[:, 1], l[:, 0])
        rib = np.cos(ang * 8) * 0.5 + 0.5
        col = mix(np.broadcast_to(C(92, 160, 58), (len(p), 3)), C(52, 112, 44), smooth(0.35, 0.0, rib))
        col = mix(col, C(146, 200, 90), smooth(0.85, 1.0, rib) * 0.6)
        spines = smooth(0.92, 1.0, rib) * smooth(0.55, 0.9, np.sin(p[:, 2] * 140) * 0.5 + 0.5)
        return mix(col, C(250, 246, 210), spines * 0.8)
    skin = Mat((92, 160, 58), pattern=green, fur=0.0, rim=0.25, spec=0.12, power=14)
    sand = Mat((228, 204, 140), pattern=lambda p, l, n: np.broadcast_to(C(228, 204, 140), (len(p), 3)) * (1 + 0.08 * wave_noise(p, 120.0))[:, None],
               fur=0.0, rim=0.1)
    h = rng.uniform(0.95, 1.1)
    prims = [Ellipsoid((0, 0, 0.012), (0.2, 0.17, 0.03), sand),
             Ellipsoid((0, 0, 0.3 * h), (0.085, 0.085, 0.31 * h), skin)]
    arms = [(1, 0.24 * h, 0.16), (-1, 0.32 * h, 0.12)] if seed % 2 == 0 else [(1, 0.3 * h, 0.13), (-1, 0.22 * h, 0.17)]
    for side, z, up in arms:
        prims.append(Ellipsoid((0.0, 0.11 * side, z), (0.045, 0.08, 0.045), skin))
        prims.append(Ellipsoid((0.0, 0.17 * side, z + up * 0.55), (0.045, 0.045, up * 0.75), skin))
    return prims


def pumpkin(seed):
    """A big ribbed orange pumpkin with a curly stem and two leaves."""
    def orange(p, l, n):
        col = mix(np.broadcast_to(C(246, 128, 28), (len(p), 3)), C(206, 82, 18), smooth(0.4, 1.0, np.abs(l[:, 1])) * 0.7)
        return mix(col, C(255, 170, 60), smooth(0.4, 0.9, l[:, 2]) * 0.35)
    skin = Mat((246, 128, 28), pattern=orange, fur=0.0, rim=0.25, spec=0.3, power=18)
    stem = solid((110, 78, 40), rim=0.2)
    leaf = Mat((70, 140, 50), pattern=_leafy((70, 140, 50), (40, 96, 36), (130, 190, 80)), fur=0.0, rim=0.2)
    prims = []
    n = 8
    for k in range(n):
        th = k * 2 * math.pi / n
        prims.append(Ellipsoid((math.cos(th) * 0.09, math.sin(th) * 0.09, 0.16), (0.13, 0.075, 0.15), skin, rot_z(th)))
    prims.append(Ellipsoid((0, 0, 0.16), (0.16, 0.16, 0.155), skin))
    prims.append(Ellipsoid((0.0, 0, 0.33), (0.024, 0.024, 0.05), stem, rot_y(0.3)))
    prims.append(Ellipsoid((0.03, 0, 0.375), (0.02, 0.02, 0.02), stem))
    prims.append(Ellipsoid((-0.06, 0.06, 0.31), (0.07, 0.035, 0.012), leaf, rot_z(0.8) @ rot_x(0.3)))
    prims.append(Ellipsoid((0.06, -0.05, 0.31), (0.06, 0.03, 0.012), leaf, rot_z(-0.6) @ rot_x(-0.3)))
    return scale(prims, 1.15)
