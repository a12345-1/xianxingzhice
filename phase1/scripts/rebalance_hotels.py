# -*- coding: utf-8 -*-
"""新城市住宿重选：按离景点最近挑 3 家（原来按评分挑，酒店离景点太远会被守卫删景点）。"""
import csv
import math
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import httpx  # noqa: E402

from server import amap  # noqa: E402

CSV = ROOT / "server" / "seed" / "poi_curated.csv"
NAT = ROOT / "server" / "seed" / "single_travel_national.csv"
OLD = {"长沙", "杭州", "成都", "西安", "北京", "上海", "广州", "重庆"}


def dist(a, b):
    lat1, lng1, lat2, lng2 = map(math.radians, [a[0], a[1], b[0], b[1]])
    dlat, dlng = lat2 - lat1, lng2 - lng1
    h = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlng / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(h))


def num(s, d=0.0):
    try:
        return float(s)
    except (TypeError, ValueError):
        return d


def raw(city, keyword, types, offset=25):
    d = httpx.get("https://restapi.amap.com/v3/place/text", params={
        "key": amap.AMAP_KEY, "keywords": keyword, "city": city, "citylimit": "true",
        "types": types, "offset": offset, "page": 1, "extensions": "all"}, timeout=15).json()
    return d.get("pois", []) if str(d.get("status")) == "1" else []


def main():
    rows = list(csv.DictReader(CSV.open(encoding="utf-8-sig", newline="")))
    by_city = {}
    for r in rows:
        by_city.setdefault(r["city"], []).append(r)

    ref_price = {}
    for s in csv.DictReader(NAT.open(encoding="utf-8-sig", newline="")):
        c = s["所在城市"].split("(")[0].split("（")[0]
        ref_price.setdefault(c, num(s.get("单人住宿参考(元/晚)"), 0))

    new_cities = sorted(set(by_city) - OLD)
    new_rows_keep = []
    for r in rows:
        if r["city"] in new_cities and r["type"] == "hotel":
            continue
        new_rows_keep.append(r)

    added = 0
    for city in new_cities:
        attrs = [r for r in by_city[city] if r["type"] == "attraction"]
        if not attrs:
            continue
        acts = [(float(r["lat"]), float(r["lng"])) for r in attrs if r.get("lat") and r.get("lng")]
        if not acts:
            continue
        pois = []
        seen = set()
        for kw in ("酒店", "民宿", "宾馆"):
            for p in raw(city, kw, "100000"):
                nm = (p.get("name") or "").strip()
                if not nm or nm in seen:
                    continue
                rating = (p.get("biz_ext") or {}).get("rating") or ""
                if rating and float(rating) < 4.2:
                    continue
                loc = (p.get("location") or "").split(",")
                if len(loc) != 2:
                    continue
                seen.add(nm)
                pois.append((p, float(loc[1]), float(loc[0])))
                time.sleep(0.05)
            time.sleep(0.1)
        # 按离最近景点的距离排序
        pois.sort(key=lambda x: min(dist((x[1], x[2]), a) for a in acts))
        picks = pois[:3]
        for p, lat, lng in picks:
            rating = (p.get("biz_ext") or {}).get("rating") or ""
            price = (p.get("biz_ext") or {}).get("cost") or ref_price.get(city, 150)
            new_rows_keep.append({
                "name": p["name"], "city": city, "type": "hotel",
                "area": p.get("adname") or city, "lat": round(lat, 4), "lng": round(lng, 4),
                "open_hours": "全天", "price": num(price, 150), "tags": "住宿",
                "stay_min": 0, "note": "", "rating": rating or "4.5",
                "address": p.get("address") or f"{city}{p.get('adname') or ''}",
                "need_booking": 0,
            })
            added += 1
        print("  %s: 住宿 %d 家，最近 %.1f km" % (
            city, len(picks), min(dist((p[1], p[2]), a) for p, a in [(x, acts[0]) for x in picks]) if picks else -1))

    cols = ["name", "city", "type", "area", "lat", "lng", "open_hours", "price",
            "tags", "stay_min", "note", "rating", "address", "need_booking"]
    with CSV.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=cols, extrasaction="ignore")
        w.writeheader()
        for r in new_rows_keep:
            w.writerow({k: r.get(k, "") for k in cols})
    print("重选住宿", added, "| 总行数", len(new_rows_keep))


if __name__ == "__main__":
    main()
