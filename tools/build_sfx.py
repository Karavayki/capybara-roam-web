"""Build the recorded sound effects: public/sfx/sprite.mp3, src/audio/samples.ts, SOUND_CREDITS.md.

Takes come from two places, all CC0 (public domain):
  - free-sfx-library (https://github.com/Robj1925/free-sfx-library), whose licence notes and
    copied licence texts were read for each pack used here;
  - real animal recordings on Freesound (https://freesound.org), each marked CC0 on its own
    page; the public preview of each is downloaded (no sign-in) into SFX_CACHE.

    git clone --filter=blob:none https://github.com/Robj1925/free-sfx-library
    SFX_LIB=/path/to/free-sfx-library python3 tools/build_sfx.py

Each game sound gets several takes, so a repeat never sounds the same twice in a row; the
game also nudges pitch and volume a little each time. Takes are trimmed to the sound itself,
faded in and out (no clicks), levelled to the same loudness per sound, and packed into one
small MP3 with gaps between them.
"""
import json
import os
import subprocess
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")
LIB = os.environ.get("SFX_LIB", "/home/claude/robj1925/free-sfx-library")
CACHE = os.environ.get("SFX_CACHE", os.path.join(ROOT, "build", "sfx-cache"))
RATE = 44100
GAP = 0.15          # silence between takes in the sprite (s)
MAX_TAKE = 1.2      # no take is longer than this (s)

LAV = "sounds/lavender-cc0-sounds/"
CREATURE = LAV + "80-CC0-creature-SFX/"
CREATURE2 = LAV + "80-CC0-creature-sfx-2/"
WATER = LAV + "40-cc0-water-splash-slime-sfx/"
MUD = LAV + "25-CC0-mud-sfx/"
SFX100 = LAV + "100-CC0-SFX/"
IMPACT = LAV + "kenney_impactsounds/Audio/"
RPG = LAV + "kenney_rpgaudio/Audio/"
WOOSH = LAV + "Micro Pack - Organic Wooshes/"
MELON = LAV + "Micro Pack - CaptSubtle - Melon/"
RETAIL = LAV + "BB_Retail Therapy Sample Pack/"
SOUNDKIT = "sounds/soundkit/sfx/"


def take(path, start=0.0, length=None):
    return dict(path=path, start=start, length=length)


# Freesound recordings: id -> (recordist, title, page). Every one is marked CC0 1.0 on its page.
FREESOUND = {
    "528183": ("fthgurdy", "Angry hedgehog sniffing 1", "https://freesound.org/people/fthgurdy/sounds/528183/"),
    "528187": ("fthgurdy", "Various hedgehog sounds", "https://freesound.org/people/fthgurdy/sounds/528187/"),
    "528196": ("fthgurdy", "Superworms squirming and hedgehog sniffing", "https://freesound.org/people/fthgurdy/sounds/528196/"),
    "570301": ("ffdown", "Hedgehog smell and run", "https://freesound.org/people/ffdown/sounds/570301/"),
    "541421": ("tatratank", "Hedgehog eating", "https://freesound.org/people/tatratank/sounds/541421/"),
    "583078": ("Breviceps", "Squeaking Guinea Pigs", "https://freesound.org/people/Breviceps/sounds/583078/"),
    "815837": ("TheKingOfGeeks360", "Rodents - American Guinea Pig, Squealing, Close Perspective",
               "https://freesound.org/people/TheKingOfGeeks360/sounds/815837/"),
}
# the public preview file of each (the page links it; no sign-in)
PREVIEW = {
    "528183": "https://cdn.freesound.org/previews/528/528183_3302313-hq.mp3",
    "528187": "https://cdn.freesound.org/previews/528/528187_3302313-hq.mp3",
    "528196": "https://cdn.freesound.org/previews/528/528196_3302313-hq.mp3",
    "570301": "https://cdn.freesound.org/previews/570/570301_8559194-hq.mp3",
    "541421": "https://cdn.freesound.org/previews/541/541421_661150-hq.mp3",
    "583078": "https://cdn.freesound.org/previews/583/583078_9159316-hq.mp3",
    "815837": "https://cdn.freesound.org/previews/815/815837_15895934-hq.mp3",
}


def fs(sound_id, start, length):
    """A moment of a Freesound recording."""
    return take("freesound:" + sound_id, start, length)


# name: dict(level = target RMS in dBFS of the loud part, rate = playback-rate range,
#            lowpass = optional filter in Hz, takes = [...])
SOUNDS = {
    # the capybara
    "hop": dict(level=-30, rate=(0.95, 1.08), takes=[
        take(WOOSH + "Gentle Swish.wav"), take(WOOSH + "Swish 1.wav"), take(WOOSH + "Swish 2.wav"),
        take(WOOSH + "Classic Swish 1.wav")]),
    "splash": dict(level=-24, rate=(0.92, 1.05), takes=[
        take(WATER + "splash_02.ogg"), take(WATER + "splash_05.ogg"), take(WATER + "splash_08.ogg"),
        take(WATER + "splash_13.ogg"), take(SFX100 + "splash_01.ogg")]),
    "shake": dict(level=-27, rate=(0.95, 1.1), takes=[
        take(RPG + "cloth1.ogg"), take(RPG + "cloth2.ogg"), take(RPG + "cloth3.ogg"), take(RPG + "cloth4.ogg")]),
    "wade": dict(level=-27, rate=(0.9, 1.05), lowpass=3500, takes=[
        take(MUD + "mud_02.ogg"), take(MUD + "mud_03.ogg"), take(MUD + "mud_04.ogg"), take(MUD + "mud_05.ogg")]),
    "paddle": dict(level=-29, rate=(0.85, 1.0), lowpass=2200, takes=[
        take(WATER + "splash_09.ogg"), take(WATER + "splash_10.ogg"), take(MUD + "mud_06.ogg"), take(MUD + "mud_08.ogg")]),
    "recoil": dict(level=-24, rate=(1.45, 1.7), takes=[
        take(IMPACT + "impactSoft_medium_%03d.ogg" % i) for i in range(5)]),
    # a real hedgehog chewing its supper
    "munch": dict(level=-27, rate=(0.95, 1.08), takes=[
        fs("541421", 23.28, 0.62), fs("541421", 29.52, 0.60), fs("541421", 10.37, 0.48),
        fs("541421", 37.87, 0.22)]),
    "crunch": dict(level=-26, rate=(0.85, 0.95), takes=[
        fs("541421", 21.22, 0.17), fs("541421", 39.85, 0.17), fs("541421", 38.68, 0.16),
        fs("541421", 30.94, 0.16)]),
    # the capybara's closest kin, the guinea pig: short squeals, a little lower
    "ouch": dict(level=-27, rate=(0.8, 0.9), takes=[
        fs("815837", 1.44, 0.25), fs("815837", 1.94, 0.25), fs("815837", 1.12, 0.25)]),
    "boing": dict(level=-27, rate=(0.9, 1.05), takes=[
        take(RETAIL + "Bouncy Ball 1.wav", 0.74, 0.45), take(RETAIL + "Bouncy Ball 2.wav", 0.0, 0.45),
        take(RETAIL + "Bouncy Ball 3.wav", 0.0, 0.45)]),
    "hungry": dict(level=-30, rate=(0.75, 0.82), takes=[
        fs("583078", 12.35, 0.45), fs("583078", 7.44, 0.37), fs("583078", 10.83, 0.44),
        fs("583078", 9.30, 0.32)]),
    # neighbours
    # real hedgehogs: a startled huff as it rolls up, a little sniff as it unrolls
    "curl": dict(level=-29, rate=(0.95, 1.05), takes=[
        fs("570301", 0.46, 0.22), fs("528187", 89.46, 0.32), fs("528187", 88.13, 0.26),
        fs("528183", 5.74, 0.14)]),
    "uncurl": dict(level=-29, rate=(0.95, 1.05), takes=[
        fs("528196", 9.29, 0.14), fs("528196", 7.35, 0.14), fs("528196", 7.00, 0.14),
        fs("570301", 1.02, 0.17), fs("570301", 3.95, 0.17)]),
    "playDead": dict(level=-27, rate=(1.2, 1.32), takes=[
        take(CREATURE + "cute_04.ogg"), take(CREATURE + "cute_05.ogg"), take(CREATURE + "cute_09.ogg")]),
    "getUp": dict(level=-28, rate=(1.25, 1.38), takes=[
        take(CREATURE + "cute_06.ogg"), take(CREATURE + "cute_10.ogg"), take(CREATURE + "cute_08.ogg")]),
    "nudge": dict(level=-25, rate=(0.95, 1.1), takes=[
        take(IMPACT + "impactGeneric_light_%03d.ogg" % i) for i in range(5)]),
    "scoot": dict(level=-23, rate=(1.05, 1.2), takes=[
        take(IMPACT + "footstep_grass_%03d.ogg" % i, 0.0, 0.3) for i in range(5)]),
    "bloop": dict(level=-27, rate=(0.92, 1.08), takes=[
        take(WATER + "bubble_01.ogg"), take(WATER + "bubble_02.ogg"), take(SFX100 + "plop_02.ogg"),
        take(SOUNDKIT + "low-bubble-pop.wav")]),
    "plunk": dict(level=-26, rate=(0.85, 1.0), takes=[
        take(SFX100 + "plop_01.ogg"), take(WATER + "splash_10.ogg"), take(WATER + "bubble_03.ogg")]),
    "lunge": dict(level=-31, rate=(0.65, 0.78), lowpass=2500, takes=[
        take(WOOSH + "Swish 3.wav"), take(WOOSH + "Swish 5.wav"), take(WOOSH + "Swish 6.wav")]),
    "sprout": dict(level=-26, rate=(0.95, 1.1), takes=[
        take(SOUNDKIT + "crisp-mouth-pop.wav"), take(SOUNDKIT + "clean-mouth-pop.wav"),
        take(SOUNDKIT + "pop-lip-cork.wav")]),
}

# who made what (pack folder -> credit line); every pack's licence text is in the library
CREDITS = [
    (WATER, "40 CC0 Water Splash Slime SFX", "CC0 1.0 (collection licence, lavender.pet CC0 sounds)"),
    (MUD, "25 CC0 Mud SFX", "CC0 1.0 (collection licence, lavender.pet CC0 sounds)"),
    (SFX100, "100 CC0 SFX", "CC0 1.0 (collection licence, lavender.pet CC0 sounds)"),
    (CREATURE, "80 CC0 Creature SFX", "CC0 1.0 (collection licence, lavender.pet CC0 sounds)"),
    (CREATURE2, "80 CC0 Creature SFX 2", "CC0 1.0 (collection licence, lavender.pet CC0 sounds)"),
    (IMPACT, "Impact Sounds by Kenney (kenney.nl)", "CC0 1.0 (Kenney's License.txt)"),
    (RPG, "RPG Audio by Kenney (kenney.nl)", "CC0 1.0 (Kenney's License.txt)"),
    (WOOSH, "Micro Pack - Organic Wooshes by Ben Burnes", "CC0 1.0 (the pack's readme)"),
    (MELON, "Micro Pack - Melon by Ben Burnes with CaptSubtle", "CC0 1.0 (the pack's readme)"),
    (RETAIL, "Retail Therapy Sample Pack by Ben Burnes", "CC0 1.0 (the pack's readme)"),
    (SOUNDKIT, "SoundKit by Soundza (each sound CC0 from its creator)", "CC0 1.0 (LICENSE-AUDIO)"),
]


def source_file(path):
    if not path.startswith("freesound:"):
        return os.path.join(LIB, path)
    sid = path.split(":", 1)[1]
    os.makedirs(CACHE, exist_ok=True)
    local = os.path.join(CACHE, "freesound-%s.mp3" % sid)
    if not os.path.exists(local):
        subprocess.run(["curl", "-s", "-f", "-L", "-A", "capybara-roam-sfx-builder", "-m", "60", "-o", local, PREVIEW[sid]],
                       check=True)
    return local


def decode(path):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-ac", "1", "-ar", str(RATE), "-f", "f32le", "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).astype(np.float64)


def lowpass(x, hz):
    """A gentle one-pole low-pass, run twice (12 dB/octave)."""
    a = np.exp(-2 * np.pi * hz / RATE)
    for _ in range(2):
        y = np.empty_like(x)
        acc = 0.0
        for i, v in enumerate(x):
            acc = (1 - a) * v + a * acc
            y[i] = acc
        x = y
    return x


def clean_field_recording(x):
    """Field recordings carry room hiss and rumble: cut the rumble (high-pass at ~120 Hz) and
    gently push down the hiss between the animal's sounds (a soft downward expander)."""
    x = x - lowpass(x, 120)
    hop = int(0.005 * RATE)
    n = max(1, len(x) // hop)
    env = np.array([np.sqrt(np.mean(x[i * hop:(i + 1) * hop] ** 2) + 1e-12) for i in range(n)])
    floor = np.percentile(env, 15)
    g = np.clip((env - 1.5 * floor) / (3.0 * floor), 0.0, 1.0) ** 0.7
    g = 0.15 + 0.85 * g
    # smooth the gain (fast to open, slower to close) so nothing pumps or clicks
    sm = np.empty_like(g)
    acc = g[0]
    for i, v in enumerate(g):
        acc = v if v > acc else acc * 0.85 + v * 0.15
        sm[i] = acc
    gain = np.repeat(sm, hop)[:len(x)]
    if len(gain) < len(x):
        gain = np.pad(gain, (0, len(x) - len(gain)), mode="edge")
    return x * gain


def prepare(spec, t):
    x = decode(source_file(t["path"]))
    s = int(t["start"] * RATE)
    x = x[s:s + int(t["length"] * RATE)] if t["length"] else x[s:]
    if spec.get("lowpass"):
        x = lowpass(x, spec["lowpass"])
    if t["path"].startswith("freesound:"):
        x = clean_field_recording(x)
    env = np.convolve(np.abs(x), np.ones(128) / 128, "same")
    peak = env.max()
    if peak <= 0:
        raise SystemExit("silent take: %s" % t["path"])
    loud = np.nonzero(env > peak * 0.02)[0]
    a = max(0, loud[0] - int(0.004 * RATE))
    b = min(len(x), loud[-1] + int(0.03 * RATE), a + int(MAX_TAKE * RATE))
    x = x[a:b].copy()
    # level: the RMS of the loud part to the sound's target, then keep peaks well under full scale
    core = x[np.convolve(np.abs(x), np.ones(128) / 128, "same") > peak * 0.1]
    rms = np.sqrt(np.mean(core ** 2)) if len(core) else 1e-6
    x *= 10 ** (spec["level"] / 20) / max(rms, 1e-9)
    p = np.abs(x).max()
    if p > 0.4:
        x *= 0.4 / p
    fi, fo = int(0.004 * RATE), min(int(0.04 * RATE), len(x) // 3)
    x[:fi] *= np.linspace(0, 1, fi)
    x[-fo:] *= np.linspace(1, 0, fo) ** 2
    return x


def main():
    if not os.path.isdir(LIB):
        raise SystemExit("free-sfx-library not found at %s (set SFX_LIB)" % LIB)
    pieces = [np.zeros(int(GAP * RATE))]
    t = GAP
    manifest = {}
    used = []
    for name, spec in SOUNDS.items():
        takes = []
        for tk in spec["takes"]:
            x = prepare(spec, tk)
            takes.append([round(t, 4), round(len(x) / RATE, 4)])
            pieces += [x, np.zeros(int(GAP * RATE))]
            t += len(x) / RATE + GAP
            used.append(tk["path"])
        entry = dict(rate=list(spec["rate"]), takes=takes)
        manifest[name] = entry
        print("%-9s %d takes" % (name, len(takes)))
    audio = np.concatenate(pieces).astype(np.float32)
    out_dir = os.path.join(ROOT, "public", "sfx")
    os.makedirs(out_dir, exist_ok=True)
    mp3 = os.path.join(out_dir, "sprite.mp3")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", "-",
                    "-c:a", "libmp3lame", "-b:a", "96k", mp3], input=audio.tobytes(), check=True)
    duration = round(len(audio) / RATE, 4)
    ts = ['/**',
          ' * Recorded sound effects (CC0): where each take sits in public/sfx/sprite.mp3, in seconds,',
          ' * and how far its pitch may wander. Made by tools/build_sfx.py; do not edit by hand.',
          ' */',
          'import type { SoundName } from "../core/sounds";',
          '',
          'export interface SampleSpec {',
          '  /** playback-rate range: a random rate in it each time */',
          '  rate: [number, number];',
          '  /** [start, length] of each take in the sprite */',
          '  takes: [number, number][];',
          '}',
          '',
          'export const SPRITE_FILE = "sfx/sprite.mp3";',
          'export const SPRITE_DURATION = %s;' % duration,
          '',
          'export const SAMPLES: Partial<Record<SoundName, SampleSpec>> = {']
    for name, e in manifest.items():
        ts.append('  %s: { rate: %s, takes: %s },' % (name, json.dumps(e["rate"]), json.dumps(e["takes"]).replace("],[", "], [").replace(",", ", ").replace(",  ", ", ")))
    ts += ['};', '']
    with open(os.path.join(ROOT, "src", "audio", "samples.ts"), "w") as fh:
        fh.write("\n".join(ts))
    lines = ["# Sound credits", "",
             "Every recorded sound effect in `public/sfx/sprite.mp3` is CC0 1.0 (public domain): free to use,",
             "change and share, with no credit required. They are credited here anyway, with thanks.",
             "Most were taken from [free-sfx-library](https://github.com/Robj1925/free-sfx-library), which copies",
             "each pack's own licence text next to it; those texts were read for every pack below.",
             "`tools/build_sfx.py` trims, levels and packs them.", "",
             "| Pack | Licence | Files used |", "|---|---|---|"]
    for folder, title, lic in CREDITS:
        files = sorted({os.path.basename(p) for p in used if p.startswith(folder)})
        if files:
            lines.append("| %s | %s | %s |" % (title, lic, ", ".join(files)))
    fs_used = sorted({p.split(":", 1)[1] for p in used if p.startswith("freesound:")}, key=int)
    if fs_used:
        lines += ["", "Real animal recordings from [Freesound](https://freesound.org), each marked CC0 1.0 on its own page",
                  "(the public preview of each was used; short moments were cut from it):", "",
                  "| Recording | Recordist | Licence |", "|---|---|---|"]
        for sid in fs_used:
            user, title, page = FREESOUND[sid]
            lines.append("| [%s](%s) | %s | CC0 1.0 |" % (title, page, user))
    lines += ["", "The opossum's two little squeaks are still voices people made (from 80 CC0 Creature SFX):",
              "no recording of a real opossum with a clear free licence turned up.", "",
              "The music (`public/music/`) was made by Andrei Kuznetsov with MiniMax. A few short tones",
              "(the start and pause chimes, the health and meal jingles, fainting) are still made in the",
              "browser with the Web Audio API.", ""]
    with open(os.path.join(ROOT, "SOUND_CREDITS.md"), "w") as fh:
        fh.write("\n".join(lines))
    print("sprite: %.1f s, %d takes, %d KB" % (duration, len(used), os.path.getsize(mp3) // 1024))


if __name__ == "__main__":
    sys.exit(main())
