# -*- coding: utf-8 -*-
"""读取 poi.docx 里的景点/餐饮行，输出成我们的 CSV 追加格式。

docx 是纯文本行，格式：
  名称,城市,经度,纬度,门票价,开放时间,标签|标签,适宜度
可能有多段（景点poi / 餐饮poi …）。
"""
import csv
import re
from pathlib import Path

from docx import Document

DOCX = Path(r"E:\虚拟c盘\poi.docx")
OUT = Path(r"C:\Users\xzk\Documents\deepseek-harness\default-workspace\cxcy\phase1\server\seed\_poi_from_docx.csv")

CITIES = {"北京", "上海", "广州", "成都", "杭州", "西安", "重庆", "长沙"}
COLS = ["name", "city", "type", "area", "lat", "lng", "open_hours", "price",
        "tags", "stay_min", "note", "rating", "address", "need_booking"]

FOOD_WORDS = ("美食", "小吃", "餐厅", "火锅", "面馆", "夜市", "烧烤", "茶")


def parse_line(line):
    parts = [x.strip() for x in line.split(",")]
    if len(parts) < 7:
        return None
    name, city = parts[0], parts[1]
    if city not in CITIES or not name:
        return None
    try:
        lng = float(parts[2])
        lat = float(parts[3])
    except ValueError:
        return None
    price = re.sub(r"[^\d.]", "", parts[4] or "0") or "0"
    hours = parts[5] or ""
    tags = parts[6].replace("|", ";")
    try:
        rating = float(parts[7]) if len(parts) > 7 else 4.5
    except ValueError:
        rating = 4.5
    kind = "food" if any(w in name or w in tags for w in FOOD_WORDS) else "attraction"
    return {
        "name": name, "city": city, "type": kind, "area": "",
        "lat": lat, "lng": lng, "open_hours": hours, "price": float(price),
        "tags": tags, "stay_min": 60 if kind == "food" else 90,
        "note": "", "rating": rating, "address": "", "need_booking": 0,
    }


def main():
    doc = Document(str(DOCX))
    rows, seen = [], set()
    for p in doc.paragraphs:
        line = (p.text or "").strip()
        if not line or line.startswith("景点") or line.startswith("名称"):
            continue
        row = parse_line(line)
        if not row:
            continue
        key = (row["city"], row["name"])
        if key in seen:
            continue
        seen.add(key)
        rows.append(row)

    with OUT.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=COLS)
        w.writeheader()
        for r in rows:
            w.writerow(r)

    kinds = {}
    for r in rows:
        kinds[r["type"]] = kinds.get(r["type"], 0) + 1
    cities = {}
    for r in rows:
        cities[r["city"]] = cities.get(r["city"], 0) + 1
    print("解析出 %d 条 → %s" % (len(rows), OUT.name))
    print("类型:", kinds)
    print("城市:", cities)


if __name__ == "__main__":
    main()
