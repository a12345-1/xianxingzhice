# -*- coding: utf-8 -*-
"""排查：AI 移回第一天是否生效 + 卡片图片为什么还是灰框。"""
import httpx

B = "https://xianxing-zhice.onrender.com"
c = httpx.Client(timeout=120, trust_env=False)

tid = "tr_20261226_0003"
spec = c.get(f"{B}/api/trips/{tid}").json()
for d in spec["days"]:
    spots = [(i["name"], i["item_id"]) for i in d["items"] if i["type"] == "spot"]
    if any("宽窄" in n for n, _ in spots):
        print("宽窄巷子在 D%d:" % d["day_index"], spots)

item = next((i for d in spec["days"] for i in d["items"] if i["name"] == "宽窄巷子"), None)
print("item:", item and item["name"], item and item.get("item_id"), "| 当前天:",
      next((d["day_index"] for d in spec["days"] if any(i["name"] == "宽窄巷子" for i in d["items"])), None))

# 模拟前端拉图：带 name/city/poi_id
city = spec["request"]["destination"]
print("city:", city, "| poi_id:", item and item.get("poi_id"))
ph = c.get(f"{B}/api/poi/photo", params={
    "poi_id": item.get("poi_id") or 0 if item else 0,
    "name": item["name"] if item else "",
    "city": city}).json()
print("photo api:", ph.get("ok"), ph.get("source"), (ph.get("url") or "")[:90])
if ph.get("url"):
    try:
        r = httpx.get(ph["url"], timeout=20, follow_redirects=True, trust_env=False)
        print("图片直取:", r.status_code, r.headers.get("content-type"), len(r.content))
    except Exception as e:
        print("图片直取失败:", type(e).__name__, str(e)[:80])
