# -*- coding: utf-8 -*-
"""清理住宿：去掉「公寓/求职/日租」这类非酒店，以及离市区 > 25 公里的远郊住宿。"""
import csv
import math
from pathlib import Path

CSV = Path("server/seed/poi_curated.csv")
COLS = ["name", "city", "type", "area", "lat", "lng", "open_hours", "price",
        "tags", "stay_min", "note", "rating", "address", "need_booking"]
BAD = ("公寓", "求职", "日租", "短租", "宿舍", "青旅公寓", "求职公寓")
MAX_KM = 35


def km(a, b):
    lat1, lng1 = a
    lat2, lng2 = b
    r = 6371.0
    d1 = math.radians(lat2 - lat1)
    d2 = math.radians(lng2 - lng1)
    h = (math.sin(d1 / 2) ** 2
         + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(d2 / 2) ** 2)
    return 2 * r * math.asin(min(1, math.sqrt(h)))


def main():
    with CSV.open(encoding="utf-8-sig", newline="") as f:
        rows = list(csv.DictReader(f))

    # 城市中心 = 该城景点坐标均值
    centers = {}
    for r in rows:
        if r["type"] != "attraction" or not r.get("lat"):
            continue
        centers.setdefault(r["city"], []).append((float(r["lat"]), float(r["lng"])))
    centers = {c: (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))
               for c, pts in centers.items() if pts}

    kept, dropped = [], []
    for r in rows:
        if r["type"] != "hotel":
            kept.append(r)
            continue
        if any(w in r["name"] for w in BAD):
            dropped.append((r["city"], r["name"], "非酒店"))
            continue
        c = centers.get(r["city"])
        if c and r.get("lat"):
            d = km(c, (float(r["lat"]), float(r["lng"])))
            if d > MAX_KM:
                dropped.append((r["city"], r["name"], "离市区 %.0f 公里" % d))
                continue
        kept.append(r)

    with CSV.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=COLS)
        w.writeheader()
        for r in kept:
            w.writerow({c: r.get(c, "") for c in COLS})

    print("住宿清理：%d → %d 条（去掉 %d）" % (len(rows), len(kept), len(dropped)))
    for c, n, why in dropped[:12]:
        print("   - %s %s（%s）" % (c, n[:16], why))


if __name__ == "__main__":
    main()
