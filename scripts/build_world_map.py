"""Build static/data/world-map.json for the homepage map.

Reads the TM_WORLD_BORDERS shapefile, data_mine/places_worked.csv and the
ACDI/VOCA project list. Re-run after editing places_worked.csv:

    python scripts/build_world_map.py
"""
import csv
import json
import math
import struct
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data_mine"
SHAPES = DATA / "TM_WORLD_BORDERS_SIMPL-0.3"
OUT = ROOT / "static" / "data" / "world-map.json"

WIDTH = 1000
MIN_STEP = 0.8  # drop vertices closer than this, in output units
MIN_LAT = -56   # crops Antarctica


def read_dbf(path):
    raw = path.read_bytes()
    n_records, header_len, record_len = struct.unpack("<xxxxIHH", raw[:12])
    fields, pos = [], 32
    while raw[pos] != 0x0D:
        name = raw[pos:pos + 11].split(b"\0")[0].decode("ascii")
        fields.append((name, raw[pos + 16]))
        pos += 32
    rows = []
    for i in range(n_records):
        start = header_len + i * record_len + 1
        row = {}
        for name, length in fields:
            row[name] = raw[start:start + length].decode("latin-1").strip()
            start += length
        rows.append(row)
    return rows


def read_polygons(path):
    raw = path.read_bytes()
    pos, shapes = 100, []
    while pos < len(raw):
        content_len = struct.unpack(">I", raw[pos + 4:pos + 8])[0] * 2
        body = raw[pos + 8:pos + 8 + content_len]
        pos += 8 + content_len
        if struct.unpack("<i", body[:4])[0] != 5:
            shapes.append([])
            continue
        n_parts, n_points = struct.unpack("<ii", body[36:44])
        parts = list(struct.unpack(f"<{n_parts}i", body[44:44 + 4 * n_parts])) + [n_points]
        offset = 44 + 4 * n_parts
        coords = struct.unpack(f"<{2 * n_points}d", body[offset:offset + 16 * n_points])
        points = list(zip(coords[0::2], coords[1::2]))
        shapes.append([points[a:b] for a, b in zip(parts, parts[1:])])
    return shapes


def natural_earth(lon, lat):
    """Natural Earth I projection (Savric et al.), radians in, unit coords out."""
    lam, phi = math.radians(lon), math.radians(lat)
    p2 = phi * phi
    p4 = p2 * p2
    x = lam * (0.8707 - 0.131979 * p2 + p4 * (-0.013791 + p4 * (0.003971 * p2 - 0.001529 * p4)))
    y = phi * (1.007226 + p2 * (0.015085 + p4 * (-0.044475 + 0.028874 * p2 - 0.005916 * p4)))
    return x, y


def main():
    x_max = natural_earth(180, 0)[0]
    y_top = natural_earth(0, 84)[1]
    y_bottom = natural_earth(0, MIN_LAT)[1]
    scale = WIDTH / (2 * x_max)
    height = round((y_top - y_bottom) * scale)

    def project(lon, lat):
        x, y = natural_earth(lon, max(lat, MIN_LAT))
        return (x + x_max) * scale, (y_top - y) * scale

    def ring_path(ring):
        kept = []
        for lon, lat in ring:
            pt = project(lon, lat)
            if not kept or math.dist(pt, kept[-1]) >= MIN_STEP:
                kept.append(pt)
        if len(kept) < 3:
            return ""
        return "M" + "L".join(f"{x:.1f},{y:.1f}" for x, y in kept) + "Z"

    with open(DATA / "ACDIVOCA projects", encoding="utf-8-sig", newline="") as f:
        programmes = Counter(row["Country"] for row in csv.DictReader(f))

    with open(DATA / "places_worked.csv", encoding="utf-8-sig", newline="") as f:
        places = {
            row["iso3"]: {
                "name": row["country"],
                "roles": row["roles"].split(";"),
                "programmes": programmes.get(row["project_country"], 0),
            }
            for row in csv.DictReader(f)
        }

    countries = []
    records = read_dbf(Path(f"{SHAPES}.dbf"))
    shapes = read_polygons(Path(f"{SHAPES}.shp"))
    for record, rings in zip(records, shapes):
        iso = record["ISO3"]
        if iso == "ATA":
            continue
        d = "".join(ring_path(r) for r in rings)
        if d:
            countries.append({"iso": iso, "d": d})

    missing = set(places) - {c["iso"] for c in countries}
    if missing:
        raise SystemExit(f"No shape for: {sorted(missing)}")

    OUT.write_text(
        json.dumps({"width": WIDTH, "height": height, "countries": countries, "places": places},
                   separators=(",", ":")),
        encoding="utf-8",
    )
    print(f"{OUT.name}: {OUT.stat().st_size // 1024} KB, {len(countries)} shapes, {len(places)} places")


if __name__ == "__main__":
    main()
