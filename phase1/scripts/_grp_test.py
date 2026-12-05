# -*- coding: utf-8 -*-
"""测试同行组：建组 → 两人加入 → 合并偏好 → 组长提交生成行程 → 二维码。"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from fastapi.testclient import TestClient  # noqa: E402
from server.main import app  # noqa: E402
from server import db  # noqa: E402

db.init()
c = TestClient(app, raise_server_exceptions=False)

r = c.post("/api/groups", json={"title": "周末杭州", "city": "杭州", "days": 2,
                                "budget": 2000, "leader_name": "小夏", "device": "devA"})
g = r.json()
print("建组:", r.status_code, g["code"], "| 成员", len(g["members"]))

code = g["code"]
c.post(f"/api/groups/{code}/join",
       json={"name": "小马", "device": "devB",
             "prefs": {"tastes": ["辣"], "pace": "packed", "mobility": "normal"}})
c.post(f"/api/groups/{code}/join",
       json={"name": "小张", "device": "devC",
             "prefs": {"tastes": ["清淡", "辣"], "pace": "relaxed",
                       "mobility": "with_elder", "avoid_foods": ["香菜"]}})

g2 = c.get(f"/api/groups/{code}").json()
print("成员:", [(m["name"], m["prefs"]) for m in g2["members"]])

from server import groups  # noqa: E402
print("合并:", groups.merge_prefs(g2))

qr = c.get(f"/api/groups/{code}/qr.png")
print("二维码:", qr.status_code, qr.headers.get("content-type"), len(qr.content), "字节")

sub = c.post(f"/api/groups/{code}/submit", json={"device": "devA"})
print("提交:", sub.status_code, sub.json().get("ok"), sub.json().get("trip_id"))
if sub.json().get("ok"):
    print("merged:", sub.json().get("merged"))
