#!/usr/bin/env python3
"""Draws BandMap's app icons: a white turn arrow on the green of the band's maneuver card.

Run from android-app:  python3 tools/gen_icons.py
Writes assets/images/{icon,android-icon-foreground,android-icon-background,
android-icon-monochrome,splash-icon,favicon}.png
"""
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "assets" / "images"
GREEN = (11, 128, 67, 255)
WHITE = (255, 255, 255, 255)
S = 4  # supersampling


def arrow(size, scale, colour=WHITE):
    """A turn-left arrow centred in a transparent square; `scale` is its share of the square."""
    n = size * S
    img = Image.new("RGBA", (n, n), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    u = n * scale / 100.0          # the arrow is designed on a 100-unit grid
    ox = (n - 100 * u) / 2
    oy = (n - 100 * u) / 2
    P = lambda pts: [(ox + x * u, oy + y * u) for x, y in pts]
    w = 16 * u
    d.line(P([(66, 92), (66, 40), (34, 40)]), fill=colour, width=int(w), joint="curve")
    for x, y in P([(66, 92)]):
        d.ellipse([x - w / 2, y - w / 2, x + w / 2, y + w / 2], fill=colour)
    d.polygon(P([(10, 40), (38, 16), (38, 64)]), fill=colour)
    return img.resize((size, size), Image.LANCZOS)


def on_green(size, radius_share, scale):
    n = size * S
    bg = Image.new("RGBA", (n, n), (0, 0, 0, 0))
    ImageDraw.Draw(bg).rounded_rectangle([0, 0, n - 1, n - 1], radius=int(n * radius_share), fill=GREEN)
    bg = bg.resize((size, size), Image.LANCZOS)
    bg.alpha_composite(arrow(size, scale))
    return bg


OUT.mkdir(parents=True, exist_ok=True)
on_green(1024, 0.22, 0.62).save(OUT / "icon.png")
Image.new("RGBA", (512, 512), GREEN).save(OUT / "android-icon-background.png")
# Adaptive icons are masked to the middle two thirds: keep the arrow inside that zone.
arrow(512, 0.42).save(OUT / "android-icon-foreground.png")
arrow(432, 0.42).save(OUT / "android-icon-monochrome.png")
on_green(288, 0.22, 0.62).save(OUT / "splash-icon.png")
on_green(48, 0.22, 0.66).save(OUT / "favicon.png")
print("icons written to", OUT)
