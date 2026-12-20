# -*- coding: utf-8 -*-
"""排查：AI 改行程无响应 + 图片没显示。"""
import time

import httpx

B = "https://xianxing-zhice.onrender.com"
c = httpx.Client(timeout=180)

trip = c.get(B + "/api/trips?limit=1").json()["trips"][0]["trip_id"]
print("trip:", trip)

t0 = time.time()
try:
    r = c.post(f"{B}/api/trips/{trip}/command", json={"text": "把宽窄巷子挪到第二天"})
    print("command:", r.status_code, "%.1fs" % (time.time() - t0))
    j = r.json()
    print("  cmd:", str(j.get("command"))[:200])
except Exception as e:
    print("command 异常:", type(e).__name__, str(e)[:120], "%.1fs" % (time.time() - t0))

# 图片
spec = c.get(B + f"/api/trips/{trip}").json()
item = next((x for d in spec["days"] for x in d["items"] if x.get("poi_id")), None)
print("\nitem:", item["name"], "| city:", spec["request"]["destination"])
ph = c.get(B + "/api/poi/photo", params={"poi_id": item.get("poi_id") or 0,
                                         "name": item["name"],
                                         "city": spec["request"]["destination"]}).json()
print("photo api:", ph)
url = ph.get("url")
if url:
    try:
        img = httpx.get(url, timeout=30, follow_redirects=True)
        print("图片直取:", img.status_code, img.headers.get("content-type"), len(img.content))
    except Exception as e:
        print("图片直取异常:", type(e).__name__, str(e)[:100])
