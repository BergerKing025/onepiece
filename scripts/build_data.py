#!/usr/bin/env python3
"""Rebuild data.json from the One Piece Chapter Tracking spreadsheet.

Usage:  python3 scripts/build_data.py "One Piece Chapter Tracking.xlsx"

Reads the 'Chapters' sheet (the other sheets are just formulas built on it).
Your in-app ratings live on your phone, so rebuilding data never erases them.
Ratings in the spreadsheet are used as the starting values.
"""
import sys, json, re, datetime, collections
import openpyxl

src = sys.argv[1] if len(sys.argv) > 1 else "One Piece Chapter Tracking.xlsx"
out = sys.argv[2] if len(sys.argv) > 2 else "data.json"
wb = openpyxl.load_workbook(src, data_only=True)
ws = wb["Chapters"]

def split(s):
    if not s: return []
    seen, res = set(), []
    for p in str(s).split(","):
        p = re.sub(r"\s+", " ", p).strip()
        if p and p not in seen:
            seen.add(p); res.append(p)
    return res

def num(v):
    if v is None or v == "": return None
    try:
        f = float(str(v).strip()); return int(f) if f.is_integer() else f
    except ValueError: return None

chapters = []
for r in ws.iter_rows(min_row=2, values_only=True):
    date, vol, saga, arc, ch, title, rating, chars, cover, cchars = (list(r) + [None]*10)[:10]
    ch = num(ch)
    if ch is None: continue
    chapters.append({
        "n": int(ch),
        "date": date.strftime("%Y-%m-%d") if isinstance(date, (datetime.datetime, datetime.date)) else None,
        "vol": int(num(vol)) if num(vol) is not None else None,
        "saga": (saga or "").strip(), "arc": (arc or "").strip(),
        "title": (title or "").strip(),
        "rating": num(rating),
        "chars": split(chars),
        "cover": (cover or "").strip() or None,
        "coverChars": split(cchars),
    })
chapters.sort(key=lambda c: c["n"])

sagas, arcs = [], []
for c in chapters:
    if c["saga"] not in sagas: sagas.append(c["saga"])
    key = (c["saga"], c["arc"])
    if key not in [(a["saga"], a["name"]) for a in arcs]:
        arcs.append({"saga": c["saga"], "name": c["arc"]})

slug = lambda s: re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")
names = collections.Counter()
for c in chapters:
    for n in c["chars"] + c["coverChars"]: names[n] += 1
characters = [{"name": n, "slug": slug(n)} for n, _ in sorted(names.items(), key=lambda x: (-x[1], x[0]))]

json.dump({"generated": datetime.date.today().isoformat(), "sagas": sagas, "arcs": arcs,
           "characters": characters, "chapters": chapters}, open(out, "w"), separators=(",", ":"), ensure_ascii=False)
print(f"{len(chapters)} chapters, {len(sagas)} sagas, {len(arcs)} arcs, {len(characters)} characters -> {out}")
