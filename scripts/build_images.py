#!/usr/bin/env python3
"""List the picture files so the app can find them. Run from the repo root:  python3 scripts/build_images.py
(The GitHub Action in .github/workflows does this for you whenever you upload to images/.)"""
import json, os
EXT = {".jpg", ".jpeg", ".png", ".webp", ".gif"}
out = {}
for kind in ("characters", "volumes"):
    d = os.path.join("images", kind)
    os.makedirs(d, exist_ok=True)
    out[kind] = sorted(f for f in os.listdir(d) if os.path.splitext(f)[1].lower() in EXT)
json.dump(out, open(os.path.join("images", "index.json"), "w"), indent=1)
print({k: len(v) for k, v in out.items()}, "-> images/index.json")
