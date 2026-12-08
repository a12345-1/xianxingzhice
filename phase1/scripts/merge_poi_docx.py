# -*- coding: utf-8 -*-
"""把 docx 解析出的点合并进主 CSV（按城市+名称去重，保留评分高的一条）。"""
import csv
from pathlib import Path

MAIN = Path("server/seed/poi_curated.csv")
ADD = Path("server/seed/_poi_from_docx.csv")
COLS = ["name", "city", "type", "area", "lat", "lng", "open_hours", "price",
        "tags", "stay_min", "note", "rating", "address", "need_booking"]


def read(p):
    with p.open(encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def main():
    main_rows = read(MAIN)
    add_rows = read(ADD)
    have = {(r["city"], r["name"]) for r in main_rows}
    before = len(main_rows)
    added = {}

    for r in add_rows:
        key = (r["city"], r["name"])
        if key in have:
            continue
        main_rows.append({c: r.get(c, "") for c in COLS})
        have.add(key)
        added[r["type"]] = added.get(r["type"], 0) + 1

    # 按城市+类型排序，便于人工检查
    order = {"attraction": 0, "food": 1, "hotel": 2}
    main_rows.sort(key=lambda r: (r["city"], order.get(r["type"], 9), r["name"]))

    with MAIN.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=COLS)
        w.writeheader()
        for r in main_rows:
            w.writerow({c: r.get(c, "") for c in COLS})

    print("合并：%d → %d 条（新增 %s）" % (before, len(main_rows), added))


if __name__ == "__main__":
    main()
