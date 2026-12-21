# -*- coding: utf-8 -*-
"""把 poi_images.csv 里的外链图片下载成本地缩略图（240px WebP），改成 /img/poi/xxx.webp。

用 bundled python 跑（需要 Pillow）：
  python.exe scripts/download_poi_images.py
"""
import csv
import hashlib
import io
import os
import urllib.parse
import urllib.request
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
CSV = ROOT / "server" / "seed" / "poi_images.csv"
OUT_DIR = ROOT / "web" / "img" / "poi"
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"}


def unwrap(url):
    """wsrv.nl 代理链接 → 原始图片地址。"""
    if "wsrv.nl" in url:
        q = urllib.parse.urlsplit(url).query
        params = urllib.parse.parse_qs(q)
        if params.get("url"):
            return urllib.parse.unquote(params["url"][0])
    return url


def fetch(url):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=10) as r:
        return r.read()


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    with CSV.open(encoding="utf-8-sig", newline="") as f:
        rows = list(csv.DictReader(f))

    ok = fail = 0
    fails = []
    for i, r in enumerate(rows, 1):
        url = (r.get("url") or "").strip()
        if not url or url.startswith("/img/"):
            continue
        src = unwrap(url)
        if "wikimedia.org" in src:
            fail += 1
            fails.append((r["name"], "wikimedia"))
            continue
        try:
            raw = fetch(src)
            im = Image.open(io.BytesIO(raw)).convert("RGB")
            im.thumbnail((240, 180))
            h = hashlib.md5((r["city"] + "|" + r["name"]).encode("utf-8")).hexdigest()[:12]
            fn = h + ".webp"
            im.save(OUT_DIR / fn, "WEBP", quality=72, method=4)
            r["url"] = "/img/poi/" + fn
            ok += 1
        except Exception as e:
            fail += 1
            fails.append((r["name"], type(e).__name__))
        if i % 30 == 0:
            print("  %d/%d  成功 %d 失败 %d" % (i, len(rows), ok, fail), flush=True)

    with CSV.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=["name", "city", "url"])
        w.writeheader()
        for r in rows:
            w.writerow({"name": r["name"], "city": r["city"], "url": r["url"]})

    total = sum(f.stat().st_size for f in OUT_DIR.glob("*.webp")) / 1024
    print("完成：成功 %d，失败 %d，目录 %d 张 / %.1f KB" % (ok, fail, len(list(OUT_DIR.glob('*.webp'))), total))
    print("失败示例:", fails[:8])


if __name__ == "__main__":
    main()
