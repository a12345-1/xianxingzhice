# -*- coding: utf-8 -*-
"""一次性：清理补数据带来的近似重复（如「杭州西湖风景名胜区」与「西湖风景名胜区」）。"""
import csv
import re
from pathlib import Path

CSV = Path("server/seed/poi_curated.csv")
COLS = ["name", "city", "type", "area", "lat", "lng", "open_hours", "price",
        "tags", "stay_min", "note", "rating", "address", "need_booking"]


def norm(name):
    s = re.sub(r"[（(].*?[）)]", "", name or "")
    s = s.replace("杭州", "").replace("长沙", "").replace("成都", "")
    s = s.replace("西安", "").replace("北京", "").replace("上海", "")
    s = s.replace("广州", "").replace("重庆", "")
    return re.sub(r"[\s·\-—景区景点]", "", s)


def main():
    with CSV.open(encoding="utf-8-sig", newline="") as f:
        rows = list(csv.DictReader(f))

    kept, dropped = [], []
    seen = {}          # (city, type) -> [normalized names]
    for r in rows:
        key = (r["city"], r["type"])
        n = norm(r["name"])
        bucket = seen.setdefault(key, [])
        dup = None
        for i, exist in enumerate(bucket):
            if not n or not exist:
                continue
            # 只有“几乎同名”才算重复：长度差 ≤ 2 且互为包含
            if not n or not exist:
                continue
            if (n in exist or exist in n) and abs(len(n) - len(exist)) <= 2:
                dup = i
                break
        if dup is None:
            bucket.append(n)
            kept.append(r)
        else:
            # 保留评分更高的那个
            other = kept[[k for k in range(len(kept))
                          if (kept[k]["city"], kept[k]["type"]) == key][dup]] \
                if False else None
            dropped.append(r)

    # 兜底：把 dropped 里评分明显更高、且库里那个评分更低的替换掉
    if dropped:
        for d in list(dropped):
            for i, k in enumerate(kept):
                if (k["city"], k["type"]) != (d["city"], d["type"]):
                    continue
                if norm(k["name"]) and (norm(d["name"]) in norm(k["name"])
                                        or norm(k["name"]) in norm(d["name"])):
                    try:
                        if float(d.get("rating") or 0) > float(k.get("rating") or 0) + 0.15:
                            kept[i] = d
                            dropped.remove(d)
                    except ValueError:
                        pass
                    break

    with CSV.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=COLS)
        w.writeheader()
        for r in kept:
            w.writerow({c: r.get(c, "") for c in COLS})

    print("去重：%d → %d 条（去掉 %d 条近似重复）" % (len(rows), len(kept), len(rows) - len(kept)))
    for d in dropped[:10]:
        print("   -", d["city"], d["name"])


if __name__ == "__main__":
    main()
