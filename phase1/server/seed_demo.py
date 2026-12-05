# -*- coding: utf-8 -*-
"""预置示例行程：服务启动时如果没有已保存的行程，就生成 2 条演示数据。

为什么需要：Render 免费版每次部署都会清空 SQLite，答辩/演示时「最近行程」
一片空白很难看。这里用本地排程（不走模型）生成，启动开销 <1 秒。
"""
from datetime import datetime, timedelta

from . import db

SEED_VERSION = "demo-v1"

# 两条演示行程：一条双人短途、一条四人多天，覆盖不同预算与人数
DEMOS = [
    {"raw": "去杭州两天，两个人，预算 2000，想吃本地菜、喜欢自然风光",
     "city": "杭州", "days": 2, "budget": 2000, "people": 2},
    {"raw": "成都三天，四个人，预算 3500，节奏慢一点，带长辈",
     "city": "成都", "days": 3, "budget": 3500, "people": 4},
]


def _flag_get():
    try:
        with db.conn() as c:
            row = c.execute("SELECT value FROM meta WHERE key='demo_seed'").fetchone()
            return row["value"] if row else None
    except Exception:
        return None


def _flag_set(value):
    try:
        with db.conn() as c:
            c.execute("INSERT INTO meta(key,value) VALUES('demo_seed',?) "
                      "ON CONFLICT(key) DO UPDATE SET value=excluded.value", (value,))
    except Exception:
        pass


def _has_saved():
    try:
        with db.conn() as c:
            row = c.execute("SELECT COUNT(*) AS n FROM trips WHERE status='saved'").fetchone()
            return int(row["n"] or 0) > 0
    except Exception:
        return False


def ensure_demo_trips():
    """幂等：已灌过（版本一致）或已有已保存行程，就直接跳过。"""
    if _flag_get() == SEED_VERSION:
        return 0
    if _has_saved():
        _flag_set(SEED_VERSION)
        return 0

    from . import service
    from . import llm

    original = llm.available
    llm.available = lambda: False        # 强制走本地排程，别在启动时调模型
    made = 0
    try:
        for i, demo in enumerate(DEMOS):
            try:
                data, _ = service.generate(
                    demo["raw"], demo["days"], demo["budget"],
                    city=demo["city"], force=True, days_from_ui=True,
                    people=demo["people"],
                    start_date=(datetime.now() + timedelta(days=3 + i * 4)).strftime("%Y-%m-%d"),
                )
                tid = db.trip_by_code(data["trip_id"])
                if tid:
                    db.trip_save(tid, datetime.now().isoformat(timespec="seconds"))
                    made += 1
            except Exception:
                continue
    finally:
        llm.available = original

    if made:
        _flag_set(SEED_VERSION)
    return made
