#!/usr/bin/env python3
# Readies a photo map exported by scripts/maps/export-photo-maps.mjs for
# mapping: each photo turned upright (EXIF), as photo-<i>.jpg, whatever it
# was sent as (HEIC included, with pillow-heif), and the size of each
# (.claude/skills/map-photo/SKILL.md).
#
#   python3 scripts/maps/photo-kit/prep.py <photo map folder>
import json, os, sys
from PIL import Image, ImageOps
try:
    import pillow_heif
    pillow_heif.register_heif_opener()
except ImportError:
    pass

d = sys.argv[1]
m = json.load(open(os.path.join(d, "map.json")))
for i, p in enumerate(m.get("plans") or []):
    if not p.get("file"):
        continue
    im = ImageOps.exif_transpose(Image.open(os.path.join(d, p["file"]))).convert("RGB")
    out = f"photo-{i}.jpg"
    im.save(os.path.join(d, out), quality=95)
    p["photo"] = out
    p["size"] = [im.width, im.height]
    print(f"{out}: {im.width} x {im.height}, floor {p.get('floor')}, {p.get('label')!r}")
json.dump(m, open(os.path.join(d, "map.json"), "w"), indent=2)
