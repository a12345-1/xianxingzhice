# -*- coding: utf-8 -*-
"""给 16 个缺图景点用别名去高德取图。"""
import csv
import sys
from pathlib import Path

ROOT = Path(r"C:\Users\xzk\Documents\deepseek-harness\default-workspace\cxcy\phase1")
sys.path.insert(0, str(ROOT))

from server import amap, db  # noqa: E402

CSV = ROOT / "server" / "seed" / "poi_images.csv"
ALIAS = {
    "河坊街/清河坊": ["河坊街", "清河坊"],
    "兵马俑(秦始皇帝陵博物院)": ["秦始皇帝陵博物院", "兵马俑"],
    "山城步道": ["山城步道", "第三步道"],
    "李子坝轻轨穿楼": ["李子坝单轨穿楼", "李子坝"],
    "湖南博物院": ["湖南省博物馆", "湖南博物院"],
    "夫子庙-秦淮河风光带": ["夫子庙", "秦淮河"],
    "先锋书店(五台山店)": ["先锋书店(五台山总店)", "先锋书店"],
    "东湖听涛/绿道": ["东湖听涛景区", "东湖绿道", "听涛景区"],
    "崂山(仰口线)": ["崂山风景区", "崂山仰口"],
    "苍山(感通索道)": ["大理苍山世界地质公园", "苍山"],
    "圣索菲亚大教堂": ["圣·索菲亚教堂", "索菲亚教堂"],
    "万峰林(外围/纳灰村)": ["万峰林景区", "万峰林"],
    "七彩丹霞(外部观景)": ["张掖七彩丹霞景区", "七彩丹霞"],
    "两江四湖(步行)": ["两江四湖", "桂林两江四湖"],
    "镇远古镇": ["镇远古城", "镇远古镇"],
    "三宝国际瓷谷": ["三宝国际瓷谷", "三宝村"],
    "武康路花园民宿": ["武康路", "武康路花园民宿"],
    "杭州灵隐茶园民宿": ["灵隐寺", "杭州灵隐"],
    "西湖边青年旅舍": ["西湖", "西湖青年旅舍"],
    "洪崖洞江景青旅": ["洪崖洞"],
}


def photo_from(keyword, city):
    try:
        data = amap._get_raw(city, keyword, 8)
    except Exception:
        return None, None
    for p in (data.get("pois") or []):
        pn = (p.get("name") or "").strip()
        if keyword not in pn and pn not in keyword and pn != keyword:
            continue
        photos = p.get("photos") or []
        for ph in photos:
            url = ph.get("url") if isinstance(ph, dict) else None
            if url:
                return url, pn
    return None, None


db.init()
rows = list(csv.DictReader(CSV.open(encoding="utf-8-sig", newline="")))
have = {(r["city"], r["name"]): r for r in rows}
attr = [p for p in db.poi_list() if p["type"] == "attraction"]
miss = [p for p in attr if (p["city"], p["name"]) not in have]
print("缺图景点", len(miss))

added = 0
for p in miss:
    for kw in ALIAS.get(p["name"], [p["name"]]):
        url, pn = photo_from(kw, p["city"])
        if url:
            rows.append({"name": p["name"], "city": p["city"], "url": url})
            added += 1
            print("  ✓ %s ← %s" % (p["name"], pn))
            break

with CSV.open("w", encoding="utf-8-sig", newline="") as f:
    w = csv.DictWriter(f, fieldnames=["name", "city", "url"])
    w.writeheader()
    w.writerows(rows)
print("新增图", added, "| 总表", len(rows))
