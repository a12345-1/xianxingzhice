# -*- coding: utf-8 -*-
"""行程编辑智能体：LLM 选工具 + 代码白名单执行 + 轨迹回传。"""
import json

from .. import llm

# 允许的动作（白名单）：只能移动/搜索/替换/删除，不能改预算、人数、天数或重新生成
ALLOWED = ("move_day", "move_time", "replace", "insert", "delete", "search")
MAX_ACTIONS = 3
FORBIDDEN = ("budget", "people", "days", "regenerate", "title")

SYSTEM = """你是「行程编辑智能体」。用户给你当前行程和一句修改要求，你只输出 JSON。

可用工具（只能选这些）：
- move_day：把某个已存在的地点挪到第 N 天
- move_time：改某个地点的开始时间
- replace：把某个地点换成库里的另一个地点
- insert：在某一天加上库里的一个地点
- delete：删掉某个地点
- search：在库里搜地点（只查不改）

你的权限边界（必须遵守）：
1. 绝对不能改预算、人数、天数，不能重新生成整天，不能改行程标题；
2. 只能操作行程里已有的条目（search 除外），不能编造不存在的地点；
3. target 必须与行程里的 name 一字不差；
4. 一次最多给 3 个动作，按执行顺序排列；
5. 涉及预算/人数/天数/重新生成的要求 → 不调用任何工具，直接返回空 actions 并说明做不到。

输出格式：
{"actions":[{"action":"move_day","target":"人民公园","day_index":5,
             "message":"已把人民公园挪到第 5 天"}],
 "message":"一句总说明"}

动作字段：
- move_day: day_index（目标天）
- move_time: start_time（HH:mm）
- replace / insert: replacement（库中地点名），insert 还要 day_index
- delete: 只需 target
- search: keyword"""


def plan(text, trip, days):
    """返回 {actions: [...], message: str}；模型不可用或失败返回 None。"""
    ctx = {
        "city": trip.get("city"),
        "days": trip.get("days"),
        "budget_limit": trip.get("budget_limit"),
        "people": trip.get("people"),
        "items": [
            {"day_index": d["day_index"],
             "items": [{"name": i["name"], "start": i["start_time"], "type": i["type"]}
                       for i in d["items"]]}
            for d in days
        ],
    }
    out = llm.complete_json(SYSTEM, "行程：" + json.dumps(ctx, ensure_ascii=False) +
                            "\n修改要求：" + text)
    if not isinstance(out, dict):
        return None

    actions = out.get("actions")
    if not isinstance(actions, list):
        actions = [out] if out.get("action") else []

    clean = []
    for a in actions:
        if not isinstance(a, dict):
            continue
        act = (a.get("action") or "").strip()
        if act not in ALLOWED:
            continue
        clean.append(a)
        if len(clean) >= MAX_ACTIONS:
            break

    return {"actions": clean, "message": (out.get("message") or "").strip()}
