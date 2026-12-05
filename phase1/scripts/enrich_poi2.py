# -*- coding: utf-8 -*-
"""第二轮补充：扩关键词，只收评分 ≥ 4.5 的新点位。

用法：python scripts/enrich_poi2.py [每城景点数] [每城餐饮数]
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

SPOT_KW = ["风景区", "古镇", "寺庙", "纪念馆", "艺术馆", "植物园", "动物园", "观景台", "步行街", "公园"]
FOOD_KW = ["本地菜", "火锅", "小吃街", "面馆", "茶馆", "夜市", "烤肉"]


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
    spot_n = int(sys.argv[1]) if len(sys.argv) > 1 else 6
    food_n = int(sys.argv[2]) if len(sys.argv) > 2 else 4

    rows = load()
    have = {(r["city"], r["name"]) for r in rows}
    before = len(rows)
    added = {"attraction": 0, "food": 0}

    for city in CITIES:
        print("== %s" % city, flush=True)
        for type_, kws, want in (("attraction", SPOT_KW, spot_n), ("food", FOOD_KW, food_n)):
            got = 0
            for kw in kws:
                if got >= want:
                    break
                try:
                    data = amap._get_raw(city, kw, offset=10, types=amap.TYPES[type_])
                except Exception as e:
                    print("   %s 失败：%s" % (kw, e), flush=True)
                    continue
                for poi in (data or {}).get("pois", []) or []:
                    row = amap._to_row(poi, city, type_)
                    if not row:
                        continue
                    name = row["name"]
                    if (city, name) in have:
                        continue
                    if any(w in name for w in amap.BAD_WORDS):
                        continue
                    if float(row.get("rating") or 0) < MIN_RATING:
                        continue
                    if not row.get("lat"):
                        continue
                    rows.append({
                        "name": name, "city": city, "type": type_,
                        "area": row.get("area") or "", "lat": row.get("lat"), "lng": row.get("lng"),
                        "open_hours": row.get("open_hours") or "",
                        "price": row.get("price") or 0,
                        "tags": row.get("tags") or "",
                        "stay_min": row.get("stay_min") or (60 if type_ == "food" else 90),
                        "note": "", "rating": row.get("rating") or "",
                        "address": row.get("address") or "", "need_booking": 0,
                    })
                    have.add((city, name))
                    added[type_] += 1
                    got += 1
                    print("   + %-10s %-18s %.1f" % (type_, name[:18], float(row["rating"])), flush=True)
                    if got >= want:
                        break

    save(rows)
    print("完成：%d → %d 条 %s（评分门槛 %.1f）" % (before, len(rows), added, MIN_RATING))


if __name__ == "__main__":
    main()
