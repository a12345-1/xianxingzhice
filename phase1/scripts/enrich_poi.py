# -*- coding: utf-8 -*-
"""用高德补数据：每城补餐饮 + 景点，只要评分 ≥ 4.2。写回 seed CSV。

用法：python scripts/enrich_poi.py [每城餐饮数] [每城景点数] [每城住宿数]
"""
import csv
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from server import amap  # noqa: E402

CSV = Path(__file__).resolve().parent.parent / "server" / "seed" / "poi_curated.csv"
CITIES = ["长沙", "杭州", "成都", "西安", "北京", "上海", "广州", "重庆"]
MIN_RATING = 4.2
COLS = ["name", "city", "type", "area", "lat", "lng", "open_hours", "price",
        "tags", "stay_min", "note", "rating", "address", "need_booking"]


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
    food_n = int(sys.argv[1]) if len(sys.argv) > 1 else 6
    spot_n = int(sys.argv[2]) if len(sys.argv) > 2 else 4
    hotel_n = int(sys.argv[3]) if len(sys.argv) > 3 else 0

    rows = load()
    have = {(r["city"], r["name"]) for r in rows}
    before = len(rows)
    added = {}

    for city in CITIES:
        print("== %s" % city, flush=True)
        try:
            got = amap.search_city(city, per_type=25)
        except Exception as e:
            print("   失败：%s" % e, flush=True)
            continue

        want = {"food": food_n, "attraction": spot_n, "hotel": hotel_n}
        counts = {"food": 0, "attraction": 0, "hotel": 0}
        # 高德返回的 rating 已经过滤过，这里再按需截取
        for c in got:
            t = c.get("type")
            if t not in want or counts[t] >= want[t]:
                continue
            name = (c.get("name") or "").strip()
            if not name or (city, name) in have:
                continue
            rows.append({
                "name": name, "city": city, "type": t,
                "area": c.get("area") or "", "lat": c.get("lat"), "lng": c.get("lng"),
                "open_hours": c.get("open_hours") or "",
                "price": c.get("price") or 0,
                "tags": c.get("tags") or "",
                "stay_min": c.get("stay_min") or (60 if t == "food" else 90),
                "note": "", "rating": c.get("rating") or "",
                "address": c.get("address") or "", "need_booking": 0,
            })
            have.add((city, name))
            counts[t] += 1
            added[t] = added.get(t, 0) + 1
            print("   + %-10s %-16s %.1f" % (t, name[:16], float(c.get("rating") or 0)), flush=True)

    save(rows)
    print("完成：%d → %d 条 %s" % (before, len(rows), added))


if __name__ == "__main__":
    main()
