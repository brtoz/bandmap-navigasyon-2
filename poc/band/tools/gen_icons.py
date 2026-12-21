#!/usr/bin/env python3
"""Draws the PoC's maneuver arrows and app logo as PNGs (white on transparent / dark).

Run from poc/band:  python3 tools/gen_icons.py
Output: src/common/img/m_<maneuver>.png (112 x 112) and src/common/logo.png.
PNG is one of the two formats Xiaomi documents for <image> (png, jpg).
"""
from pathlib import Path
from PIL import Image, ImageDraw

S = 4            # supersampling factor
N = 112          # final size in band px
OUT = Path(__file__).resolve().parent.parent / "src" / "common"
WHITE = (255, 255, 255, 255)


def canvas():
    img = Image.new("RGBA", (N * S, N * S), (0, 0, 0, 0))
    return img, ImageDraw.Draw(img)


def P(pts):
    return [(x * S, y * S) for x, y in pts]


def stroke(d, pts, w=18):
    d.line(P(pts), fill=WHITE, width=w * S, joint="curve")
    r = w * S / 2
    for x, y in P(pts[:1]):
        d.ellipse([x - r, y - r, x + r, y + r], fill=WHITE)


def head(d, tip, direction, size=26):
    x, y = tip
    dx, dy = direction
    px, py = -dy, dx
    d.polygon(P([(x + dx * size, y + dy * size),
                 (x - dx * 4 + px * size, y - dy * 4 + py * size),
                 (x - dx * 4 - px * size, y - dy * 4 - py * size)]), fill=WHITE)


def save(img, name):
    img.resize((N, N), Image.LANCZOS).save(OUT / "img" / name, optimize=True)


def straight():
    img, d = canvas()
    stroke(d, [(56, 100), (56, 40)])
    head(d, (56, 36), (0, -1))
    return img


def left():
    img, d = canvas()
    stroke(d, [(78, 100), (78, 46), (40, 46)])
    head(d, (36, 46), (-1, 0))
    return img


def uturn():
    img, d = canvas()
    stroke(d, [(80, 100), (80, 44)])
    # half ring joining the two verticals (centre line radius 24, stroke 18)
    d.arc([23 * S, 11 * S, 89 * S, 77 * S], start=180, end=360, fill=WHITE, width=18 * S)
    stroke(d, [(32, 44), (32, 66)])
    head(d, (32, 70), (0, 1))
    return img


def arrive():
    img, d = canvas()
    d.ellipse(P([(24, 12), (88, 76)]), fill=WHITE)
    d.polygon(P([(30, 60), (82, 60), (56, 104)]), fill=WHITE)
    d.ellipse(P([(44, 32), (68, 56)]), fill=(0, 0, 0, 0))
    return img


def logo():
    img = Image.new("RGBA", (N * S, N * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle(P([(0, 0), (N, N)]), radius=28 * S, fill=(20, 110, 255, 255))
    stroke(d, [(72, 92), (72, 50), (44, 50)], w=14)
    head(d, (40, 50), (-1, 0), size=20)
    img.resize((N, N), Image.LANCZOS).save(OUT / "logo.png", optimize=True)


(OUT / "img").mkdir(parents=True, exist_ok=True)
l = left()
save(straight(), "m_straight.png")
save(l, "m_left.png")
save(l.transpose(Image.FLIP_LEFT_RIGHT), "m_right.png")
save(uturn(), "m_uturn.png")
save(arrive(), "m_arrive.png")
logo()
print("icons written to", OUT)
