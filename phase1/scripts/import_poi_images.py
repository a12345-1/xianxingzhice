# -*- coding: utf-8 -*-
"""把「景点图片链接.txt」导入 server/seed/poi_images.csv。

用法：python scripts/import_poi_images.py [来源txt路径]
支持的每行写法（尽量宽松）：
  西湖风景名胜区  https://xxx.jpg
  西湖风景名胜区,https://xxx.jpg
  西湖风景名胜区（杭州） https://xxx.jpg
  杭州|西湖风景名胜区|https://xxx.jpg
  西湖风景名胜区：https://xxx.jpg
匹配不到城市时，会去库里按名字反查城市。
"""
import csv
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from server import db  # noqa: E402

OUT = ROOT / "server" / "seed" / "poi_images.csv"
DEFAULT_SRC = Path(r"E:\虚拟c盘\cxcy\景点图片链接.txt")
URL_RE = re.compile(r"https?://[^\s,，|;；)）]+", re.I)


def norm_name(s):
    return "".join(str(s or "").split())


def split_url(line):
    m = URL_RE.search(line)
    if not m:
        return None, None
    url = m.group(0)
    rest = (line[:m.start()] + line[m.end():]).strip(" \t,，|;；:：-—()（）[]【】")
    return rest.strip(), url


def guess_city(text):
    for c in ("北京", "上海", "广州", "成都", "杭州", "西安", "重庆", "长沙"):
        if c in text:
            return c
    return ""


def read_source(path):
    raw = Path(path).read_bytes()
    for enc in ("utf-8-sig", "utf-8", "gb18030"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", errors="ignore")


def main():
    db.init()
    src_path = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_SRC
    if not src_path.exists():
        print("找不到文件:", src_path)
        return
    text = read_source(src_path)
    lines = [x for x in text.splitlines() if x.strip()]
    if not lines:
        print("文件是空的（%d 字节），没有可导入的链接" % src_path.stat().st_size)
        return

    # 库里 城市+名称 索引
    by_name = {}
    for p in db.poi_list():
        by_name.setdefault(norm_name(p["name"]), set()).add(p["city"])

    rows, miss = [], []
    for line in lines:
        name_part, url = split_url(line)
        if not url:
            continue
        raw = re.sub(r"[,，|;；\t]+", " ", name_part).strip()
        city = guess_city(raw)
        name = norm_name(raw.replace(city, "").strip(" -—:："))
        if not name:
            continue
        cities = by_name.get(name)
        if not city and cities and len(cities) == 1:
            city = next(iter(cities))
        if not city or not cities:
            # 模糊兜底：库里名字以它开头（如「灵隐寺」→「灵隐寺(含飞来峰)」）
            cand = []
            for p in db.poi_list(city or None):
                pn = norm_name(p["name"])
                if name and (pn.startswith(name) or name.startswith(pn)):
                    cand.append(p)
            if len(cand) == 1:
                city = cand[0]["city"]
                name = norm_name(cand[0]["name"])
                cities = {city}
        if not city or not cities:
            miss.append(raw)
            continue
        # 用库里的规范名（匹配上 by_name 的那个原始名）
        canonical = next((p["name"] for p in db.poi_list(city)
                          if norm_name(p["name"]) == name), raw)
        rows.append({"name": canonical, "city": city, "url": url})

    # 去重（同名同城取第一条）
    seen, out = set(), []
    for r in rows:
        k = (r["city"], norm_name(r["name"]))
        if k in seen:
            continue
        seen.add(k)
        out.append(r)

    with OUT.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=["name", "city", "url"])
        w.writeheader()
        for r in out:
            w.writerow(r)

    print("来源 %d 行 | 成功 %d 条 | 匹配不到 %d 条" % (len(lines), len(out), len(miss)))
    for m in miss[:8]:
        print("  未匹配:", m[:50])


if __name__ == "__main__":
    main()
