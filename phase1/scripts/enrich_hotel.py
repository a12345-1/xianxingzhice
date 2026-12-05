# -*- coding: utf-8 -*-
"""补充住宿：每城补到 6—8 家，新增只收评分 ≥ 4.5。

用法：python scripts/enrich_poi3.py [每城住宿数]
"""
import csv
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from server import amap  # noqa: E402

CSV = Path(__file__).resolve().parent.parent / "server" / "seed" / "poi_curated.csv"
CITIES = ["长沙", "杭州", "成都", "西安", "北京", "上海", "广州", "重庆"]
MIN_RATING = 4.5
COLS = ["name", "city", "type", "area", "lat", "lng", "open_hours", "price",
        "tags", "stay_min", "note", "rating", "address", "need_booking"]

HOTEL_KW = ["酒店", "民宿", "青年旅舍", "宾馆", "精品酒店"]
BAD_HOTEL = ("公寓", "求职", "日租", "短租", "宿舍", "农家", "农庄", "客栈")
MAX_KM = 35


def km(a, b):
    import math
    lat1, lng1 = a
    lat2, lng2 = b
    r = 6371.0
    d1 = math.radians(lat2 - lat1)
    d2 = math.radians(lng2 - lng1)
    h = (math.sin(d1 / 2) ** 2
         + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(d2 / 2) ** 2)
    return 2 * r * math.asin(min(1, math.sqrt(h)))


def centers(rows):
    acc = {}
    for r in rows:
        if r["type"] == "attraction" and r.get("lat"):
            acc.setdefault(r["city"], []).append((float(r["lat"]), float(r["lng"])))
    return {c: (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))
            for c, pts in acc.items() if pts}


def load():
    with CSV.open(encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def save(rows):
    with CSV.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=COLS)
        w.writeheader()
        for r in rows:
            w.writerow({c: r.get(c, "") for c in COLS})


def main():
    want = int(sys.argv[1]) if len(sys.argv) > 1 else 6
    rows = load()
    CENTERS = centers(rows)
    have = {(r["city"], r["name"]) for r in rows}
    before = len(rows)
    added = 0

    # 现有住宿数
    cur = {}
    for r in rows:
        if r["type"] == "hotel":
            cur[r["city"]] = cur.get(r["city"], 0) + 1

    for city in CITIES:
        need = max(0, want - cur.get(city, 0))
        print("== %s（现有 %d，目标 +%d）" % (city, cur.get(city, 0), need), flush=True)
        if not need:
            continue
        got = 0
        for kw in HOTEL_KW:
            if got >= need:
                break
            try:
                data = amap._get_raw(city, kw, offset=10, types=amap.TYPES["hotel"])
            except Exception as e:
                print("   %s 失败：%s" % (kw, e), flush=True)
                continue
            for poi in (data or {}).get("pois", []) or []:
                row = amap._to_row(poi, city, "hotel")
                if not row:
                    continue
                name = row["name"]
                if (city, name) in have or any(w in name for w in amap.BAD_WORDS):
                    continue
                if any(w in name for w in BAD_HOTEL):
                    continue
                c0 = CENTERS.get(city)
                if c0 and row.get("lat"):
                    try:
                        if km(c0, (float(row["lat"]), float(row["lng"]))) > MAX_KM:
                            continue
                    except (TypeError, ValueError):
                        continue
                if float(row.get("rating") or 0) < MIN_RATING or not row.get("lat"):
                    continue
                rows.append({
                    "name": name, "city": city, "type": "hotel",
                    "area": row.get("area") or "", "lat": row.get("lat"), "lng": row.get("lng"),
                    "open_hours": row.get("open_hours") or "周一至周日 00:00-24:00",
                    "price": row.get("price") or 0,
                    "tags": row.get("tags") or "住宿",
                    "stay_min": 0, "note": "", "rating": row.get("rating") or "",
                    "address": row.get("address") or "", "need_booking": 0,
                })
                have.add((city, name))
                added += 1
                got += 1
                print("   + %-18s %.1f" % (name[:18], float(row["rating"])), flush=True)
                if got >= need:
                    break

    save(rows)
    print("完成：%d → %d 条（新增住宿 %d）" % (before, len(rows), added))


if __name__ == "__main__":
    main()
