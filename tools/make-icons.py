#!/usr/bin/env python3
"""Writes the launcher icon (the Legally Distinct Studios mark) into the generated Android project: adaptive + legacy, all densities."""
import os
from PIL import Image, ImageDraw

here = os.path.dirname(os.path.abspath(__file__))
res = os.path.join(os.path.dirname(here), "android", "app", "src", "main", "res")
assert os.path.isdir(res), "run after `npx cap add android`"
mark = Image.open(os.path.join(here, "lds-mark.png")).convert("RGB")      # black square with the LD mark

def rounded(size):
    im = mark.resize((size, size), Image.LANCZOS).convert("RGBA")
    m = Image.new("L", (size * 4, size * 4), 0); ImageDraw.Draw(m).rounded_rectangle([0, 0, size * 4 - 1, size * 4 - 1], size * 4 // 5, fill=255)
    im.putalpha(m.resize((size, size), Image.LANCZOS)); return im

def circle(size):
    im = mark.resize((size, size), Image.LANCZOS).convert("RGBA")
    m = Image.new("L", (size * 4, size * 4), 0); ImageDraw.Draw(m).ellipse([0, 0, size * 4 - 1, size * 4 - 1], fill=255)
    im.putalpha(m.resize((size, size), Image.LANCZOS)); return im

sizes = {"mdpi": (48, 108), "hdpi": (72, 162), "xhdpi": (96, 216), "xxhdpi": (144, 324), "xxxhdpi": (192, 432)}
for dens, (legacy, adaptive) in sizes.items():
    d = os.path.join(res, "mipmap-" + dens)
    if not os.path.isdir(d): continue
    rounded(legacy).save(os.path.join(d, "ic_launcher.png"))
    circle(legacy).save(os.path.join(d, "ic_launcher_round.png"))
    # adaptive: the mark sits inside the central safe zone (about 61% of the canvas) on a black background
    fg = Image.new("RGBA", (adaptive, adaptive), (0, 0, 0, 255)); inner = int(adaptive * 0.70)
    fg.paste(mark.resize((inner, inner), Image.LANCZOS), ((adaptive - inner) // 2, (adaptive - inner) // 2)); fg.save(os.path.join(d, "ic_launcher_foreground.png"))
open(os.path.join(res, "values", "ic_launcher_background.xml"), "w").write(
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#000000</color>\n</resources>\n')
print("launcher icons written")
