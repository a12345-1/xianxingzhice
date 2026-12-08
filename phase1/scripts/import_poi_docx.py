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


TIME_RE = re.compile(r"^\s*\d{1,2}:\d{2}\s*[-—~至]\s*(\d{1,2}:\d{2}|次日\s*\d{1,2}:\d{2})")


def _is_time(v):
    return bool(TIME_RE.match((v or "").strip()))


def parse_line(line):
    """按列内容判断是景点行还是餐饮行，避免把营业时间当价格。"""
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

    f4, f5, f6 = parts[4], parts[5], parts[6]
    f7 = parts[7] if len(parts) > 7 else ""

    # 第 5 列是时间 → 餐饮行：营业时间, 菜系, 人均, 单人原因
    if _is_time(f4):
        price = re.sub(r"[^\d.]", "", f6 or "0") or "0"
        row = {
            "type": "food",
            "open_hours": f4,
            "tags": (f5 or "").replace("|", ";").replace("/", ";"),
            "price": float(price),
            "stay_min": 60,
            "rating": 4.5,          # 餐饮行没有评分，用默认
            "note": f7[:40],
        }
    else:
        # 景点行：门票价, 开放时间, 类型标签, 适宜度
        price = re.sub(r"[^\d.]", "", f4 or "0") or "0"
        try:
            rating = float(f7) if f7 else 4.5
        except ValueError:
            rating = 4.5
        row = {
            "type": "attraction",
            "open_hours": f5,
            "tags": (f6 or "").replace("|", ";"),
            "price": float(price),
            "stay_min": 90,
            "rating": rating,
            "note": "",
        }

    return {
        "name": name, "city": city, "type": row["type"], "area": "",
        "lat": lat, "lng": lng, "open_hours": row["open_hours"],
        "price": row["price"], "tags": row["tags"], "stay_min": row["stay_min"],
        "note": row["note"], "rating": row["rating"],
        "address": "", "need_booking": 0,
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
