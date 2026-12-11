#!/usr/bin/env python3
# Lines the photo of a sign up with OpenStreetMap: an affine fit from photo
# pixels to metres east and north of osm.py's origin, through points both
# show (a named building's middle or corner, an entrance OpenStreetMap maps)
# (.claude/skills/map-photo/SKILL.md).
#
#   python3 scripts/maps/photo-kit/fit.py <pairs.json> <fit.json>
#       pairs.json: [{"px": [u, v], "m": [x, y], "note": "Main Entrance, node 123"}, ...]
#       prints each point's miss in metres; fit.json keeps the six numbers.
#   python3 scripts/maps/photo-kit/fit.py blend <fit.json> <photo> <overview.png> <x0> <x1> <y0> <y1> <px per m> <out.png>
#       lays the photo, through the fit, over an overview.py drawing made with
#       the same x0 x1 y0 y1 and scale (unturned), to see it sits right.
#
# In a generator: a = json.load(open("fit.json"))["a"];
#   x = a[0]*u + a[1]*v + a[2];  y = a[3]*u + a[4]*v + a[5]
# Four points at least, spread over the sign; more is better. A miss over
# about 10 m means a wrong pair or a sign drawn out of proportion: then fit
# each part of the sign on its own points.
import json, sys
import numpy as np


def solve(pairs):
    M, b = [], []
    for p in pairs:
        u, v = p["px"]; x, y = p["m"]
        M += [[u, v, 1, 0, 0, 0], [0, 0, 0, u, v, 1]]; b += [x, y]
    return np.linalg.lstsq(np.array(M, float), np.array(b, float), rcond=None)[0]


def main():
    if sys.argv[1] == "blend":
        from PIL import Image, ImageOps
        a = np.array(json.load(open(sys.argv[2]))["a"])
        photo = ImageOps.exif_transpose(Image.open(sys.argv[3])).convert("RGB")
        ov = Image.open(sys.argv[4]).convert("RGB")
        X0, X1, Y0, Y1, S = map(float, sys.argv[5:10])
        # Output pixel (X, Y) is metres (X/S + X0, Y1 - Y/S); the photo pixel
        # there is the fit run backwards.
        Mi = np.linalg.inv(np.array([[a[0], a[1]], [a[3], a[4]]]))
        c = np.array([X0 - a[2], Y1 - a[5]])
        L = Mi @ np.array([[1 / S, 0], [0, -1 / S]])
        t = Mi @ c
        warped = photo.transform(ov.size, Image.AFFINE, (L[0, 0], L[0, 1], t[0], L[1, 0], L[1, 1], t[1]), resample=Image.BILINEAR, fillcolor=(255, 255, 255))
        Image.blend(ov, warped, 0.45).save(sys.argv[10])
        print(sys.argv[10], ov.size)
        return
    pairs = json.load(open(sys.argv[1]))
    a = solve(pairs)
    worst = 0
    for p in pairs:
        u, v = p["px"]
        x, y = a[0] * u + a[1] * v + a[2], a[3] * u + a[4] * v + a[5]
        miss = float(np.hypot(x - p["m"][0], y - p["m"][1])); worst = max(worst, miss)
        print(f"{miss:6.1f} m  {p.get('note', '')}")
    scale = float(np.sqrt(abs(a[0] * a[4] - a[1] * a[3])))
    print(f"{scale:.4f} m per photo pixel; worst miss {worst:.1f} m")
    json.dump({"a": [float(v) for v in a], "pairs": pairs, "worst_m": round(worst, 2)}, open(sys.argv[2], "w"), indent=1)


main()
