#!/usr/bin/env python3
# A piece of the photo, enlarged, with its own pixel coordinates along the top
# and left edges, so positions can be read off it exactly
# (.claude/skills/map-photo/SKILL.md).
#
#   python3 scripts/maps/photo-kit/crop.py <photo> <out.png> <x0> <y0> <x1> <y1> [scale] [tick]
#
# x0..y1: the piece, in the photo's pixels (after EXIF turning). scale: how
# much to enlarge it (default 2). tick: label every so many photo pixels
# (default 40); faint lines every tick across the picture.
import sys
from PIL import Image, ImageDraw, ImageFont, ImageOps

src, out = sys.argv[1], sys.argv[2]
x0, y0, x1, y1 = map(int, sys.argv[3:7])
k = float(sys.argv[7]) if len(sys.argv) > 7 else 2.0
tick = int(sys.argv[8]) if len(sys.argv) > 8 else 40
im = ImageOps.exif_transpose(Image.open(src)).convert("RGB")
x1, y1 = min(x1, im.width), min(y1, im.height)
piece = im.crop((x0, y0, x1, y1)).resize((round((x1 - x0) * k), round((y1 - y0) * k)), Image.LANCZOS)
M = 34
canvas = Image.new("RGB", (piece.width + M, piece.height + M), "white")
canvas.paste(piece, (M, M))
dr = ImageDraw.Draw(canvas, "RGBA")
try: font = ImageFont.truetype("DejaVuSans.ttf", 11)
except OSError: font = ImageFont.load_default()
for v in range((x0 // tick + 1) * tick, x1, tick):
    X = M + (v - x0) * k
    dr.line([(X, M), (X, canvas.height)], fill=(0, 0, 255, 40))
    dr.line([(X, M - 6), (X, M)], fill=(0, 0, 200))
    dr.text((X - 10, 4), str(v), fill=(0, 0, 200), font=font)
for v in range((y0 // tick + 1) * tick, y1, tick):
    Y = M + (v - y0) * k
    dr.line([(M, Y), (canvas.width, Y)], fill=(255, 0, 0, 40))
    dr.line([(M - 6, Y), (M, Y)], fill=(200, 0, 0))
    dr.text((1, Y - 6), str(v), fill=(200, 0, 0), font=font)
canvas.save(out)
print(out, canvas.size, f"photo {im.width}x{im.height}")
