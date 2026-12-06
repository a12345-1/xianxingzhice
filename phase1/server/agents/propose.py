# -*- coding: utf-8 -*-
"""模型提议 + 代码把关：模型只选“去哪几个点”，时间/去重/距离/预算全部由代码裁决。

设计原则：
1. 模型输出只允许引用给定候选名单里的名字，编造的名字直接丢弃；
2. 每一条被代码改动的地方都记进 fixes，答辩时可以展示“守门员做了什么”；
3. 任何异常（超时、JSON 坏掉）都退回本地排程，不阻塞出方案。
"""
import json

from .. import llm
from ..config import TIMEOUT

SYSTEM = """你是行程规划助手。只从给定的 candidates 里挑地点，禁止编造名单外的地方。

要求：
1. 按天分配，每天 2—3 个景点（type=attraction）；
2. **每天必须有 2 家餐饮**：一家当午饭（11:00—13:00 营业），一家当晚饭（17:00—20:00 营业），
   不要让两顿饭排在一起，也不要拿夜市/大排档当午饭；
3. 同一天的地点尽量在同一个 area，避免来回跑；评分（rating）高的优先；
4. 全程不能重复使用同一个地点；
5. 不要输出时间、不要输出价格，只输出名字。

只输出 JSON：
{"days":[{"day_index":1,"spots":["景点名1","景点名2"],"foods":["餐厅名"],"hotel":"酒店名"}],
 "reason":"一句话说明你这样排的思路"}"""

GROUP_SYSTEM = """你是「闲行智策」多人同行专属 AI 行程规划师。你必须综合分析 group_members 中**每一位成员**的独立画像（姓名、口味 tastes、运动量 pace、体力 mobility、想看类型 spot_types、忌口 avoid_foods）以及全组折中规则 merged_rules，只从给定的 candidates 里精挑细选最平衡、最体贴的行程，禁止编造名单外的地方。

核心规划原则：
1. **体力与节奏硬底线**：若任一成员包含 less_walk / with_elder / with_kid，或 merged_rules.pace 为 slow，每天严格安排 2 个景点，优先平缓/少爬坡/休闲/室内或交通便利的景点，绝不排高强度爬山；
2. **忌口零容忍**：merged_rules.avoid（全组忌口并集）必须在选餐厅时严格避开，并在理由中体现对忌口成员的照顾；
3. **逐人偏好雨露均沾**：仔细查看每位成员想看的类型（spot_types）与口味（tastes），在多天行程中尽量让**每一位成员**至少有明确对应的景点或餐馆被照顾到，避免只照顾一个人而忽略其他人；
4. **每日两餐与动线顺路**：每天安排午饭与晚饭 2 家餐饮（夜市/大排档只排晚餐），同天景点与餐饮尽量在同一 area、评分高、全程不重复；
5. **逐点归因标记（matches）**：为你选中的每一个景点、餐厅、酒店写 1—2 条简短具体的「为什么选它」归因标签，明确写出照顾了哪位成员的什么偏好（例如："照顾 小夏、小马 · 想看自然"、"贴合 小张 · 口味清淡"、"全组避开香菜"、"平缓少走 · 照顾长辈"）。每条标签不超过 20 字。
6. **整体折中说明（reason）**：用 2—3 句话详细说明本方案是如何平衡每位成员的不同诉求、口味、体力与预算的。
7. 不要输出时间、不要输出价格，地点名字必须与 candidates 里的 name 完全一致。

只输出严格 JSON：
{
  "days": [
    {"day_index": 1, "spots": ["景点名1", "景点名2"], "foods": ["午餐名", "晚餐名"], "hotel": "酒店名"}
  ],
  "matches": {
    "景点名1": ["照顾 小夏 · 想看自然", "平缓好走 · 照顾少走成员"],
    "午餐名": ["贴合 小马、小张 · 偏好清淡", "全组避开香菜"]
  },
  "reason": "详细说明如何平衡每位成员的偏好、节奏、口味与忌口"
}"""


def propose(need, cand):
    """让模型按天挑点；返回 (plan_dict, note) 或 (None, None)。"""
    group = need.get("group")
    is_group = bool(group and (group.get("members_detail") or group.get("merged")))

    brief = [
        {"name": p["name"], "type": p["type"], "area": p["area"],
         "price": p["price"], "stay_min": p["stay_min"], "tags": p["tags"],
         "rating": p.get("rating"),
         **({"intro": (p.get("intro") or "")[:60]} if is_group and p.get("intro") else {})}
        for p in cand
    ]
    payload = {
        "days": int(need.get("days") or 2),
        "city": need.get("city"),
        "people": int(need.get("people") or need.get("companions") or 1),
        "budget_limit": need.get("budget_limit"),
        "pace": need.get("pace"),
        "mobility": need.get("mobility"),
        "interests": need.get("interests"),
        "tastes": need.get("tastes"),
        "avoid": need.get("avoid"),
        "avoid_foods": need.get("avoid_foods"),
        "candidates": brief,
    }
    if is_group:
        payload["merged_rules"] = group.get("merged") or {}
        payload["group_members"] = group.get("members_detail") or []

    sys_prompt = GROUP_SYSTEM if is_group else SYSTEM
    req_timeout = max(TIMEOUT, 75.0) if is_group else TIMEOUT
    out = llm.complete_json(sys_prompt, json.dumps(payload, ensure_ascii=False), timeout=req_timeout)
    if not isinstance(out, dict) or not isinstance(out.get("days"), list):
        return None, None
    return out, (out.get("reason") or "").strip()
