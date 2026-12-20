# -*- coding: utf-8 -*-
"""把 景点.docx 的补充信息写进 poi_curated.csv：
门票价、开放时间、标签、备注、是否需预约（保留原有 lat/lng/area/rating/stay_min）。
"""
import csv
import re
import sys
from pathlib import Path

ROOT = Path(r"C:\Users\xzk\Documents\deepseek-harness\default-workspace\cxcy\phase1")
sys.path.insert(0, str(ROOT))

from docx import Document  # noqa: E402

CSV = ROOT / "server" / "seed" / "poi_curated.csv"
CITIES = ("北京", "上海", "广州", "成都", "杭州", "西安", "重庆", "长沙")
FIELDS = ["name", "city", "type", "area", "lat", "lng", "open_hours", "price",
          "tags", "stay_min", "note", "rating", "address", "need_booking"]


def parse():
    text = "\n".join(p.text for p in Document(r"C:\Users\xzk\Downloads\景点.docx").paragraphs)
    text = text.replace("景点名称,所在城市,门票参考价(元),开放时间,单人餐饮参考(元/餐),"
                        "单人住宿参考(元/晚),单人适宜度(1-5),景点标签,单人游玩备注", "")
    chunks = re.split(r"\s+(?=[^,\s]+,(?:%s),)" % "|".join(CITIES), text)
    rows = []
    for ch in chunks:
        parts = [x.strip() for x in ch.split(",")]
        if len(parts) < 9:
            continue
        rows.append({
            "name": parts[0], "city": parts[1], "ticket": parts[2], "open_hours": parts[3],
            "meal": parts[4], "hotel": parts[5], "fit": parts[6], "tags": parts[7],
            "note": ",".join(parts[8:]).strip(),
        })
    return rows


def num(s, default="0"):
    m = re.search(r"\d+(?:\.\d+)?", str(s or ""))
    return m.group(0) if m else default


def main():
    with CSV.open(encoding="utf-8-sig", newline="") as f:
        rows = list(csv.DictReader(f))
    idx = {(r["city"], r["name"]): r for r in rows}

    upd, miss = 0, []
    for d in parse():
        r = idx.get((d["city"], d["name"]))
        if not r:
            miss.append(d["name"])
            continue
        r["price"] = num(d["ticket"], "0")
        if d["open_hours"]:
            r["open_hours"] = d["open_hours"]
        if d["tags"]:
            r["tags"] = d["tags"].replace("|", ";")
        r["note"] = d["note"]
        r["need_booking"] = "1" if ("预约" in d["note"] or "实名" in d["note"]) else (r.get("need_booking") or "0")
        upd += 1

    with CSV.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=FIELDS)
        w.writeheader()
        for r in rows:
            w.writerow({k: r.get(k, "") for k in FIELDS})

    print("更新 %d 条 | 未匹配 %d | 总行数 %d" % (upd, len(miss), len(rows)))
    print("未匹配:", miss[:8])


if __name__ == "__main__":
    main()
