# -*- coding: utf-8 -*-
"""并入队友的 single_travel_national.csv（167 个景点 / 49 城）：
- 8 城已有数据保持不变；
- 新城市的景点：高德补坐标/区县/评分，门票/开放时间/标签用 CSV；
- 新城市：用高德 search_city 补餐饮（前 6）与住宿（前 3），价格用 CSV 参考价兜底；
- 城市名去掉括号后缀（如「淄博(山东)」→「淄博」）。
"""
import csv
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import httpx  # noqa: E402

from server import amap  # noqa: E402
from server.agents import parse as parse_agent  # noqa: E402
from server import db  # noqa: E402

SRC = ROOT / "server" / "seed" / "single_travel_national.csv"
OURS_CSV = ROOT / "server" / "seed" / "poi_curated.csv"
OUR_CITIES = {"长沙", "杭州", "成都", "西安", "北京", "上海", "广州", "重庆"}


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


def match_poi(city, name):
    """先本地/城市范围搜，再全国兜底。返回高德 poi dict 或 None。"""
    q = name.replace("(外观)", "").replace("（外观）", "")

    def choose(pois):
        best, score0 = None, 0
        for p in pois:
            nm = (p.get("name") or "").strip()
            if not nm:
                continue
            if nm == q or nm == name:
                s = 3
            elif q in nm or nm in q:
                s = 2
            elif len(set(nm) & set(q)) >= max(2, len(q) // 2):
                s = 1
            else:
                s = 0
            if s > score0:
                best, score0 = p, s
        return best if score0 >= 2 else None

    try:
        got = choose(amap._get_raw(city, q, 10).get("pois") or [])
        if got:
            return got
    except Exception:
        pass
    try:
        got = choose(raw_search("", q, 8))
        if got:
            return got
    except Exception:
        pass
    return None


def num(s, default=0.0):
    try:
        return float(s)
    except (TypeError, ValueError):
        return default


def main():
    db.init()
    rows_in = list(csv.DictReader(SRC.open(encoding="utf-8-sig", newline="")))
    existing = list(csv.DictReader(OURS_CSV.open(encoding="utf-8-sig", newline="")))
    have = {(r["city"], r["name"]) for r in existing}

    out = list(existing)
    new_rows = []
    cities_new = {}
    for r in rows_in:
        name = r["景点名称"].strip()
        city_raw = r["所在城市"].strip()
        city = norm_city(city_raw)
        cities_new.setdefault(city, r)
        if (city, name) in have or (city_raw, name) in have:
            continue
        hit = match_poi(city, name)
        if not hit:
            print("  ✗ 景点未匹配:", city, name)
            continue
        loc = (hit.get("location") or "").split(",")
        if len(loc) != 2:
            print("  ✗ 无坐标:", name)
            continue
        lng, lat = float(loc[0]), float(loc[1])
        area = hit.get("adname") or ""
        rating = (hit.get("biz_ext") or {}).get("rating") or ""
        note = (r.get("单人游玩备注") or "").strip()
        new_rows.append({
            "name": name, "city": city, "type": "attraction", "area": area or city,
            "lat": round(lat, 4), "lng": round(lng, 4),
            "open_hours": (r.get("开放时间") or "").strip(),
            "price": num(r.get("门票参考价(元)"), 0),
            "tags": (r.get("景点标签") or "").replace("|", ";"),
            "stay_min": 150 if any(k in name for k in ("山", "湿地", "基地", "城墙", "步道")) else 90,
            "note": note, "rating": rating or "4.6", "address": f"{city}{area}",
            "need_booking": 1 if ("预约" in note or "实名" in note) else 0,
        })
        cities_new[city] = r
        time.sleep(0.1)

    print("新增景点:", len(new_rows))

    # 新城市补餐饮/住宿
    new_cities = sorted({r["city"] for r in new_rows} - OUR_CITIES)
    print("新城市数:", len(new_cities))
    added_food = added_hotel = 0
    for city in new_cities:
        ref = cities_new.get(city) or {}
        food_ref = num(ref.get("单人餐饮参考(元/餐)"), 0)
        hotel_ref = num(ref.get("单人住宿参考(元/晚)"), 0)
        try:
            got = amap.search_city(city)
        except Exception as e:
            print("  ! %s 餐饮住宿失败: %s" % (city, str(e)[:40]))
            got = []
        picks = [p for p in got if p["type"] == "food"][:6] + \
                [p for p in got if p["type"] == "hotel"][:3]
        for p in picks:
            price = p["price"] or (food_ref if p["type"] == "food" else hotel_ref)
            new_rows.append({
                "name": p["name"], "city": city, "type": p["type"], "area": p["area"],
                "lat": p["lat"], "lng": p["lng"], "open_hours": p["open_hours"],
                "price": round(price, 1), "tags": "美食" if p["type"] == "food" else "住宿",
                "stay_min": p["stay_min"], "note": "", "rating": p.get("rating") or "",
                "address": p.get("address", ""), "need_booking": 0,
            })
            if p["type"] == "food":
                added_food += 1
            else:
                added_hotel += 1
        print("  + %s: 餐饮 %d 住宿 %d" % (
            city, sum(1 for p in picks if p["type"] == "food"),
            sum(1 for p in picks if p["type"] == "hotel")))
        time.sleep(0.1)

    print("新增餐饮:", added_food, "新增住宿:", added_hotel)
    out.extend(new_rows)

    cols = ["name", "city", "type", "area", "lat", "lng", "open_hours", "price",
            "tags", "stay_min", "note", "rating", "address", "need_booking"]
    with OURS_CSV.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=cols, extrasaction="ignore")
        w.writeheader()
        for r in out:
            w.writerow({k: r.get(k, "") for k in cols})

    print("总计行数:", len(out))

    # 扩展本地城市识别列表
    all_cities = sorted({r["city"] for r in out})
    pp = ROOT / "server" / "agents" / "parse.py"
    s = pp.read_text(encoding="utf-8")
    missing = [c for c in all_cities if c not in parse_agent.CITIES]
    if missing:
        # 把 CITIES 列表整体替换成全部城市
        import re
        m = re.search(r"CITIES = \[[^\]]*\]", s, re.S)
        if m:
            newlist = "CITIES = " + repr(all_cities)
            s = s[:m.start()] + newlist + s[m.end():]
            pp.write_text(s, encoding="utf-8")
            print("已扩展 parse.CITIES，新增:", "、".join(missing))


if __name__ == "__main__":
    main()
