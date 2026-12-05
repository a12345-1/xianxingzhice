# -*- coding: utf-8 -*-
"""契约回归：把新前端会调的后端接口全打一遍，确认没有 404 / 结构不符。"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from fastapi.testclient import TestClient  # noqa: E402
from server.main import app  # noqa: E402
from server import db  # noqa: E402

db.init()
c = TestClient(app, raise_server_exceptions=False)
ok = fail = 0


def check(name, cond, extra=""):
    global ok, fail
    if cond:
        ok += 1
        print("✓", name, extra)
    else:
        fail += 1
        print("✗", name, extra)


# 1) 基础
r = c.get("/api/health")
check("health", r.status_code == 200 and "keys" in r.json(), str(r.json().get("poi")))
check("cities", c.get("/api/cities").status_code == 200)

# 2) /api/chat：带 known 时不应重复反问已知项
r = c.post("/api/chat", json={"raw_text": "去杭州", "answers": {},
                              "known": {"city": "杭州", "days": 2,
                                        "budget": 1500, "people": 2}})
j = r.json()
check("chat 200", r.status_code == 200)
check("chat 结构", "need" in j or "missing" in j or "ok" in j, list(j)[:5])
missing = j.get("missing") or []
check("known 生效（不再问人数/天数）", "people" not in missing and "day_count" not in missing, missing)

# 3) 行程生成 + 读取 + 地图 + 路线
g = c.post("/api/trips/generate", json={"raw_text": "去杭州两天", "day_count": 2,
                                        "people": 2, "budget_limit": 2000})
check("generate", g.status_code == 200, g.status_code)
tid = g.json().get("trip_id")
check("有 trip_id", bool(tid), tid)
check("读行程", c.get(f"/api/trips/{tid}").status_code == 200)
check("地图", c.get(f"/api/trips/{tid}/map").status_code == 200)
check("路线", c.get(f"/api/trips/{tid}/route").status_code == 200)
check("保存", c.post(f"/api/trips/{tid}/save").status_code == 200)
check("列表", len(c.get("/api/trips?limit=10").json()["trips"]) > 0)

# 4) 同行组 4 个接口
gr = c.post("/api/groups", json={"title": "t", "city": "杭州", "days": 2,
                                 "budget": 1200, "leader_name": "A",
                                 "device": "dA", "code_len": 8}).json()
code = gr["code"]
check("建组", bool(code), code)
check("组详情", c.get(f"/api/groups/{code}?device=dA").status_code == 200)
check("加入", c.post(f"/api/groups/{code}/join",
                     json={"name": "B", "device": "dB",
                           "prefs": {"tastes": ["辣"]}}).status_code == 200)
qr = c.get(f"/api/groups/{code}/qr.png")
check("二维码", qr.status_code == 200 and qr.headers["content-type"] == "image/png")

# 5) 页面路由
for p in ("/", "/app.html", "/plan.html", "/saved.html", "/handbook.html",
          "/budget.html", "/tips.html", "/group.html"):
    check("页面 " + p, c.get(p).status_code == 200)

print("\n通过 %d，失败 %d" % (ok, fail))
sys.exit(0 if fail == 0 else 1)
