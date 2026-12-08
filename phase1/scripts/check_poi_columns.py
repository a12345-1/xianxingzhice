# -*- coding: utf-8 -*-
"""校验数据列有没有再错位：价格、时间、标签、评分。"""
import csv
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from server import db  # noqa: E402

db.init()

rows = db.poi_list()
print("总数", len(rows))

bad = []
for r in rows:
    name = r["name"]
    price = float(r.get("price") or 0)
    hours = (r.get("open_hours") or "").strip()
    tags = (r.get("tags") or "").strip()
    rating = float(r.get("rating") or 0)

    if price > 2000:
        bad.append((name, "价格离谱", price))
    if hours and not re.search(r"\d{1,2}:\d{2}", hours) and hours != "全天然":
        bad.append((name, "营业时间不像时间", hours))
    if re.fullmatch(r"\d+", tags):
        bad.append((name, "标签是数字", tags))
    if not (0 < rating <= 5):
        bad.append((name, "评分异常", rating))

print("异常 %d 条" % len(bad))
for b in bad[:12]:
    print("  ·", b)

# 抽查餐饮
print("\n餐饮抽样：")
for r in [x for x in rows if x["type"] == "food"][:6]:
    print("  %-16s ¥%-6s %-22s %s" % (r["name"][:16], r.get("price"), (r.get("open_hours") or "")[:22], r.get("tags")))

print("\n景点抽样：")
for r in [x for x in rows if x["type"] == "attraction"][:5]:
    print("  %-16s ¥%-6s %-22s %s | %.1f" % (r["name"][:16], r.get("price"), (r.get("open_hours") or "")[:22], r.get("tags"), float(r.get("rating") or 0)))
