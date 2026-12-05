# -*- coding: utf-8 -*-
"""验证预置示例行程：清标记 → 灌 → 看结果与耗时。"""
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from server import db, seed_demo  # noqa: E402

db.init()
with db.conn() as c:
    c.execute("DELETE FROM meta WHERE key='demo_seed'")
    c.execute("UPDATE trips SET status='draft', saved_at=NULL")

t0 = time.time()
n = seed_demo.ensure_demo_trips()
print("灌入 %d 条，用时 %.2f 秒" % (n, time.time() - t0))

with db.conn() as c:
    rows = c.execute("SELECT id,title,city,days,people,budget_limit FROM trips "
                     "WHERE status='saved' ORDER BY id").fetchall()
for r in rows:
    print("  ", dict(r))

# 幂等性：再跑一次不应该重复灌
print("再跑一次：", seed_demo.ensure_demo_trips())
