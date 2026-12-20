# -*- coding: utf-8 -*-
"""把 图片链接.docx 里的 name+photoUrl 合并进 server/seed/poi_images.csv。"""
import csv
import json
import re
import sys
from pathlib import Path

from docx import Document

ROOT = Path(r"C:\Users\xzk\Documents\deepseek-harness\default-workspace\cxcy\phase1")
sys.path.insert(0, str(ROOT))

from server import db  # noqa: E402

DOCX = Path(r"C:\Users\xzk\Downloads\图片链接.docx")
CSV = ROOT / "server" / "seed" / "poi_images.csv"


def norm(s):
    return "".join(str(s or "").split())


def main():
    db.init()
    doc = Document(str(DOCX))
    text = "\n".join(p.text for p in doc.paragraphs)
    # 文档里是一个 JSON 数组（可能被换行拆开）
    items = []
    try:
        data = json.loads(text)
        items = data if isinstance(data, list) else [data]
    except Exception:
        # 兜底：正则抓 name/photoUrl 对
        for m in re.finditer(r'"name"\s*:\s*"([^"]+)"\s*,\s*"photoUrl"\s*:\s*"([^"]+)"', text):
            items.append({"name": m.group(1), "photoUrl": m.group(2)})

    print("docx 解析出 %d 条" % len(items))

    rows = {}
    if CSV.exists():
        with CSV.open(encoding="utf-8-sig", newline="") as f:
            for r in csv.DictReader(f):
                if r.get("name") and r.get("url"):
                    rows[(r["city"], r["name"])] = r["url"]

    by_name = {}
    for p in db.poi_list():
        by_name.setdefault(norm(p["name"]), []).append((p["city"], p["name"]))

    added = updated = miss = 0
    for it in items:
        name = (it.get("name") or "").strip()
        url = (it.get("photoUrl") or "").strip()
        if not name or not url:
            continue
        cand = by_name.get(norm(name)) or []
        if not cand:
            miss += 1
            print("  未匹配:", name[:24])
            continue
        for city, canon in cand:
            key = (city, canon)
            if key in rows and rows[key] == url:
                continue
            if key in rows:
                updated += 1
            else:
                added += 1
            rows[key] = url

    with CSV.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=["name", "city", "url"])
        w.writeheader()
        for (city, name), url in rows.items():
            w.writerow({"name": name, "city": city, "url": url})

    print("新增 %d，更新 %d，未匹配 %d，总表 %d 条" % (added, updated, miss, len(rows)))


if __name__ == "__main__":
    main()
