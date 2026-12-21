# -*- coding: utf-8 -*-
"""补 7 个高德没匹配到的景点：用别名再搜，仍不行用人工坐标。"""
import csv
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import httpx  # noqa: E402

from server import amap  # noqa: E402
from server.agents import parse as parse_agent  # noqa: E402

SRC = ROOT / "server" / "seed" / "single_travel_national.csv"
CSV = ROOT / "server" / "seed" / "poi_curated.csv"

ALIAS = {
    "先锋书店(五台山店)": ["先锋书店", "南京先锋书店"],
    "东湖听涛/绿道": ["东湖听涛", "武汉东湖绿道", "东湖绿道"],
    "崂山(仰口线)": ["崂山风景区", "崂山", "仰口"],
    "苍山(感通索道)": ["苍山", "苍山世界地质公园", "感通索道"],
    "圣索菲亚大教堂": ["圣索菲亚教堂", "圣·索菲亚大教堂", "哈尔滨圣索菲亚大教堂"],
    "万峰林(外围/纳灰村)": ["万峰林", "万峰林景区", "纳灰村"],
    "七彩丹霞(外部观景)": ["七彩丹霞", "张掖七彩丹霞", "张掖国家地质公园七彩丹霞景区"],
}
MANUAL = {
    "先锋书店(五台山店)": ("南京", 32.0567, 118.7730, "鼓楼区"),
    "东湖听涛/绿道": ("武汉", 30.5570, 114.4100, "武昌区"),
    "崂山(仰口线)": ("青岛", 36.2150, 120.6360, "崂山区"),
    "苍山(感通索道)": ("大理", 25.6300, 100.1960, "大理市"),
    "圣索菲亚大教堂": ("哈尔滨", 45.7690, 126.6210, "道里区"),
    "万峰林(外围/纳灰村)": ("兴义", 25.0170, 104.9150, "兴义市"),
    "七彩丹霞(外部观景)": ("张掖", 38.9000, 100.1400, "临泽县"),
}


def norm_city(c):
    return c.split("(")[0].split("（")[0].strip()


def raw_search(city, keyword, offset=8):
    params = {"key": amap.AMAP_KEY, "keywords": keyword, "offset": offset, "page": 1,
              "extensions": "all"}
    if city:
        params["city"] = city
        params["citylimit"] = "true"
    d = httpx.get("https://restapi.amap.com/v3/place/text", params=params, timeout=15).json()
    return (d.get("pois") or []) if str(d.get("status")) == "1" else []


rows = list(csv.DictReader(CSV.open(encoding="utf-8-sig", newline="")))
have = {(r["city"], r["name"]) for r in rows}
src = list(csv.DictReader(SRC.open(encoding="utf-8-sig", newline="")))
missing = [s for s in src if (norm_city(s["所在城市"]), s["景点名称"]) not in have]

added = 0
for s in missing:
    name = s["景点名称"].strip()
    city = norm_city(s["所在城市"])
    loc = None
    # 先按别名在高德搜
    for kw in ALIAS.get(name, []):
        for p in (amap._get_raw(city, kw, 8).get("pois") or []) + raw_search("", kw, 5):
            pn = (p.get("name") or "").strip()
            if kw in pn or pn in kw or len(set(pn) & set(kw)) >= 2:
                lo = (p.get("location") or "").split(",")
                if len(lo) == 2:
                    loc = (city, float(lo[1]), float(lo[0]), p.get("adname") or city,
                           (p.get("biz_ext") or {}).get("rating") or "")
                    print("高德别名命中:", name, "←", pn, p.get("adname"))
                    break
        if loc:
            break
    if not loc:
        m = MANUAL.get(name)
        if not m:
            print("仍无坐标，跳过:", name)
            continue
        loc = (m[0], m[1], m[2], m[3], "")
        print("人工坐标:", name)

    c2, lat, lng, area, rating = loc
    note = (s.get("单人游玩备注") or "").strip()
    rows.append({
        "name": name, "city": c2, "type": "attraction", "area": area,
        "lat": round(lat, 4), "lng": round(lng, 4),
        "open_hours": (s.get("开放时间") or "").strip(),
        "price": float(s.get("门票参考价(元)") or 0),
        "tags": (s.get("景点标签") or "").replace("|", ";"),
        "stay_min": 90, "note": note, "rating": rating or "4.6",
        "address": f"{c2}{area}", "need_booking": 1 if "预约" in note else 0,
    })
    added += 1

cols = ["name", "city", "type", "area", "lat", "lng", "open_hours", "price",
        "tags", "stay_min", "note", "rating", "address", "need_booking"]
with CSV.open("w", encoding="utf-8-sig", newline="") as f:
    w = csv.DictWriter(f, fieldnames=cols, extrasaction="ignore")
    w.writeheader()
    for r in rows:
        w.writerow({k: r.get(k, "") for k in cols})
print("补齐", added, "条 | 总计", len(rows))
