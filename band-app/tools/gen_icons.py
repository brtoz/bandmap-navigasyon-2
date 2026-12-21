#!/usr/bin/env python3
"""Draws the band app's maneuver arrows and app logo as PNGs (white on transparent / dark).

Run from band-app:  python3 tools/gen_icons.py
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


def slight_left():
    img, d = canvas()
    stroke(d, [(72, 100), (72, 66), (44, 38)])
    head(d, (41, 35), (-0.7071, -0.7071))
    return img


def sharp_left():
    img, d = canvas()
    stroke(d, [(76, 100), (76, 34), (46, 64)])
    head(d, (43, 67), (-0.7071, 0.7071))
    return img


def roundabout():
    img, d = canvas()
    d.arc([26 * S, 14 * S, 86 * S, 74 * S], start=120, end=400, fill=WHITE, width=14 * S)
    stroke(d, [(56, 104), (56, 76)], w=14)
    head(d, (74, 20), (0.94, 0.34), size=20)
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
    d.rounded_rectangle(P([(0, 0), (N, N)]), radius=28 * S, fill=(11, 128, 67, 255))
    stroke(d, [(72, 92), (72, 50), (44, 50)], w=14)
    head(d, (40, 50), (-1, 0), size=20)
    img.resize((N, N), Image.LANCZOS).save(OUT / "logo.png", optimize=True)


def marker():
    """The traveller: a white disc with a blue pointer. The map is always turned to the direction
    of travel, so the pointer always points up."""
    n = 40
    img = Image.new("RGBA", (n * S, n * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.ellipse([1 * S, 1 * S, (n - 1) * S, (n - 1) * S], fill=(255, 255, 255, 255))
    d.polygon([(20 * S, 7 * S), (31 * S, 30 * S), (20 * S, 24 * S), (9 * S, 30 * S)], fill=(47, 128, 237, 255))
    return img.resize((n, n), Image.LANCZOS)


def arrowhead(sixteenth):
    """A white arrowhead with a dark edge, pointing `sixteenth` sixteenths of a turn clockwise
    from up. One image per direction: the band cannot rotate an element after creating it."""
    n = 28
    img = Image.new("RGBA", (n * S, n * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.polygon([(14 * S, 1 * S), (27 * S, 25 * S), (1 * S, 25 * S)], fill=(14, 19, 24, 255))
    d.polygon([(14 * S, 5 * S), (23 * S, 23 * S), (5 * S, 23 * S)], fill=(255, 255, 255, 255))
    img = img.rotate(-22.5 * sixteenth, resample=Image.BICUBIC)
    return img.resize((n, n), Image.LANCZOS)


(OUT / "img").mkdir(parents=True, exist_ok=True)
marker().save(OUT / "img" / "me.png", optimize=True)
for i in range(16):
    arrowhead(i).save(OUT / "img" / f"h_{i}.png", optimize=True)
l = left()
save(straight(), "m_straight.png")
save(l, "m_left.png")
save(l.transpose(Image.FLIP_LEFT_RIGHT), "m_right.png")
save(uturn(), "m_uturn.png")
sl = slight_left()
save(sl, "m_slight_left.png")
save(sl.transpose(Image.FLIP_LEFT_RIGHT), "m_slight_right.png")
sh = sharp_left()
save(sh, "m_sharp_left.png")
save(sh.transpose(Image.FLIP_LEFT_RIGHT), "m_sharp_right.png")
save(roundabout(), "m_roundabout.png")
save(arrive(), "m_arrive.png")
logo()
print("icons written to", OUT)
