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


def lost():
    """No link with the phone: an exclamation mark, which cannot be taken for a direction."""
    img, d = canvas()
    d.rounded_rectangle(P([(47, 14), (65, 72)]), radius=9 * S, fill=WHITE)
    d.ellipse(P([(46, 82), (66, 102)]), fill=WHITE)
    return img


def logo():
    img = Image.new("RGBA", (N * S, N * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle(P([(0, 0), (N, N)]), radius=28 * S, fill=(11, 128, 67, 255))
    stroke(d, [(72, 92), (72, 50), (44, 50)], w=14)
    head(d, (40, 50), (-1, 0), size=20)
    img.resize((N, N), Image.LANCZOS).save(OUT / "logo.png", optimize=True)


def marker():
    """The traveller: the same blue arrow with a white edge as on the phone. The map is always
    turned to the direction of travel, so the arrow always points up."""
    n = 56
    k = n * S / 72
    img = Image.new("RGBA", (n * S, n * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    def shape(points, color, edge):
        p = [(x * k, y * k) for x, y in points]
        d.polygon(p, fill=color)
        d.line(p + p[:2], fill=color, width=int(edge * k), joint="curve")

    shape([(36, 5), (63, 63), (36, 51), (9, 63)], (14, 19, 24, 255), 10)
    shape([(36, 6), (62, 62), (36, 50), (10, 62)], (255, 255, 255, 255), 5)
    shape([(36, 16), (54, 54), (36, 46), (18, 54)], (30, 111, 255, 255), 2)
    return img.resize((n, n), Image.LANCZOS)


def arrowhead(sixteenth):
    """A white arrowhead with a dark edge, pointing `sixteenth` sixteenths of a turn clockwise
    from up. One image per direction: the band cannot rotate an element after creating it."""
    n = 40
    img = Image.new("RGBA", (n * S, n * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.polygon([(20 * S, 3 * S), (37 * S, 31 * S), (3 * S, 31 * S)], fill=(13, 63, 143, 255))
    d.polygon([(20 * S, 8 * S), (32 * S, 28 * S), (8 * S, 28 * S)], fill=(255, 255, 255, 255))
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
save(lost(), "m_lost.png")
logo()
print("icons written to", OUT)
