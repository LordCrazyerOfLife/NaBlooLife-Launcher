#!/usr/bin/env python3
"""Writes the launcher icon into the generated Android project (adaptive + legacy, all densities)."""
import os, sys
from PIL import Image, ImageDraw, ImageFont

res = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "android", "app", "src", "main", "res")
assert os.path.isdir(res), "run after `npx cap add android`"
BG, A, B = (14, 20, 36), (77, 141, 255), (138, 91, 255)

def font(size):
    for p in ("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"):
        if os.path.exists(p): return ImageFont.truetype(p, size)
    try: return ImageFont.load_default(size=size)
    except TypeError: return ImageFont.load_default()

def glyph(size, rounded):
    """gradient tile with a white N"""
    im = Image.new("RGBA", (size, size), (0, 0, 0, 0)); px = im.load()
    for y in range(size):
        for x in range(size):
            t = (x + y) / (2 * size); px[x, y] = tuple(int(A[i] * (1 - t) + B[i] * t) for i in range(3)) + (255,)
    if rounded:
        m = Image.new("L", (size, size), 0); ImageDraw.Draw(m).rounded_rectangle([0, 0, size - 1, size - 1], size // 4, fill=255); im.putalpha(m)
    d = ImageDraw.Draw(im); f = font(int(size * 0.62)); w, h = d.textbbox((0, 0), "N", font=f)[2:]
    d.text(((size - w) / 2, (size - h) / 2 - size * 0.06), "N", font=f, fill=(255, 255, 255, 255))
    return im

sizes = {"mdpi": (48, 108), "hdpi": (72, 162), "xhdpi": (96, 216), "xxhdpi": (144, 324), "xxxhdpi": (192, 432)}
for dens, (legacy, adaptive) in sizes.items():
    d = os.path.join(res, "mipmap-" + dens)
    if not os.path.isdir(d): continue
    glyph(legacy, True).save(os.path.join(d, "ic_launcher.png"))
    glyph(legacy, True).save(os.path.join(d, "ic_launcher_round.png"))
    fg = Image.new("RGBA", (adaptive, adaptive), (0, 0, 0, 0)); g = glyph(int(adaptive * 0.62), True)
    fg.paste(g, ((adaptive - g.width) // 2, (adaptive - g.height) // 2), g); fg.save(os.path.join(d, "ic_launcher_foreground.png"))
bg = os.path.join(res, "values", "ic_launcher_background.xml")
open(bg, "w").write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#0E1424</color>\n</resources>\n')
print("launcher icons written")
