# -*- coding: utf-8 -*-
"""二次兜底：对没取到图的地点，用去掉括号/取前几个字的简化名再试一次。"""
import csv
import re
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from server import amap, db  # noqa: E402

OUT = ROOT / "server" / "seed" / "poi_images.csv"


def load():
    with OUT.open(encoding="utf-8-sig", newline="") as f:
        return {(r["city"], r["name"]): r["url"] for r in csv.DictReader(f) if r.get("url")}


def save(rows):
    with OUT.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=["name", "city", "url"])
        w.writeheader()
        for (city, name), url in rows.items():
            w.writerow({"name": name, "city": city, "url": url})


def variants(name):
    out = [name]
    short = re.sub(r"[（(].*?[）)]", "", name).strip()
    if short and short != name:
        out.append(short)
    # 去掉后缀词
    for suf in ("店", "总店", "分店", "店)", "馆"):
        if name.endswith(suf) and len(name) > 3:
            out.append(name[:-len(suf)])
    # 取前 4 个字
    if len(name) > 4:
        out.append(name[:4])
    return list(dict.fromkeys([x for x in out if x]))


def main():
    db.init()
    rows = load()
    miss = [(p["city"], p["name"]) for p in db.poi_list()
            if (p["city"], p["name"]) not in rows and p["type"] in ("attraction", "food", "hotel")]
    print("待补 %d 条" % len(miss))

    got = 0
    for city, name in miss:
        for v in variants(name):
            url = amap.photo_of(v, city)
            if url:
                rows[(city, name)] = url
                got += 1
                print("  +", city, name[:18], "←", v[:14])
                break
            time.sleep(0.1)
        if got % 10 == 0 and got:
            save(rows)

    save(rows)
    print("补到 %d 条，本地图片共 %d 条" % (got, len(rows)))


if __name__ == "__main__":
    main()
