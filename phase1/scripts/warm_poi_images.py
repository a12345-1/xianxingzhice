# -*- coding: utf-8 -*-
"""批量预热：给库里所有地点取一张高德实景图，写入 server/seed/poi_images.csv。

用法：python scripts/warm_poi_images.py [limit]
特点：
- 已有本地图片的不再请求（断点续跑）
- 每 20 条存一次盘，中途断开也不丢
- 每次请求之间 sleep(0.15) 控制频率
"""
import csv
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from server import amap, db  # noqa: E402

OUT = ROOT / "server" / "seed" / "poi_images.csv"
TYPES = ("attraction", "food", "hotel")


def load_existing():
    if not OUT.exists():
        return {}
    out = {}
    with OUT.open(encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            if r.get("name") and r.get("url"):
                out[(r.get("city", ""), r["name"])] = r["url"]
    return out


def save(rows):
    with OUT.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=["name", "city", "url"])
        w.writeheader()
        for (city, name), url in rows.items():
            w.writerow({"name": name, "city": city, "url": url})


def main():
    db.init()
    limit = int(sys.argv[1]) if len(sys.argv) > 1 else 0

    existing = load_existing()
    print("已有本地图片 %d 条" % len(existing))

    targets = []
    for p in db.poi_list():
        if p["type"] not in TYPES:
            continue
        key = (p["city"], p["name"])
        if key in existing:
            continue
        targets.append(key)
    if limit:
        targets = targets[:limit]

    print("待获取 %d 条" % len(targets))
    found = miss = 0
    for i, (city, name) in enumerate(targets, 1):
        url = amap.photo_of(name, city)
        if url:
            existing[(city, name)] = url
            found += 1
        else:
            miss += 1
        if i % 20 == 0:
            save(existing)
            print("  进度 %d/%d（成功 %d / 未找到 %d）" % (i, len(targets), found, miss), flush=True)
        time.sleep(0.15)

    save(existing)
    print("完成：新增 %d 条，未找到 %d 条，本地图片共 %d 条" % (found, miss, len(existing)))


if __name__ == "__main__":
    main()
