# -*- coding: utf-8 -*-
"""错误响应统一契约（对齐 docs/接口数据字段说明.md 第六章）。

一条原则：
  code    给代码做分支，永不展示
  message 给用户，中文人话 + 说清怎么办，≤30 字
  hint    给开发，技术细节（哪个参数、缺哪个 Key）
  field   出错的字段名，用于前端就地标红
  retryable 要不要给「再试一次」
"""
import uuid

# code: (HTTP 状态码, 用户文案, 是否可重试, 字段名或 None)
SPECS = {
    "INVALID_INPUT": (400, "填的内容有点问题，检查一下标出来的地方", False, None),
    "BUDGET_TOO_LOW": (400, "这个预算玩不下来，给你两条路选", False, None),
    "UNKNOWN_CITY": (400, "没太看懂要去哪，可以直接说「去杭州两天」", False, "city"),
    "NO_DATA": (400, "这个城市还没有数据，换一个试试", False, "city"),
    "NOT_FOUND": (404, "这份行程已经不在了", False, None),
    "UPSTREAM_TIMEOUT": (504, "生成等太久了，再试一次", True, None),
    "SAVE_FAILED": (500, "没存上，再试一次", True, None),
    "NO_MODEL": (400, "这句改写得手动来，暂时用不了", False, None),
    "NO_AMAP_KEY": (400, "联网取地点这会儿用不了，先用内置的", True, None),
    "AMAP_FAILED": (502, "地图服务没响应，先用内置数据", True, None),
    "NO_RESULT": (404, "没搜到合适的地点，换个词试试", False, None),
    "DUPLICATE_OR_MISSING": (400, "这个地点已经有了，或者数据不在了", False, None),
    "DUPLICATE_ITEM": (400, "这个地点在这天已经安排过了", False, None),
    "QUOTA_FULL": (400, "该时段景点已满，可替换现有景点", False, None),
    "SERVER_ERROR": (500, "服务出了点问题，再试一次", True, None),
}

# 参数级错误的中文文案（英文名只放在 field 里）
FIELD_MESSAGES = {
    "raw_text": "先说一句想去哪，比如「去杭州两天」",
    "day_count": "天数填得不对，要在 1 到 15 天之间",
    "budget_limit": "预算填得不对，至少 100，或者选不限",
    "people": "人数填得不对，要在 1 到 10 人之间",
    "city": "城市名没认出来",
    "start_date": "日期格式不对，应该是 2026-12-01 这样",
    "origin": "出发城市没认出来",
    "action": "这个操作不认识",
    "poi_id": "地点编号不对",
    "day_index": "天数编号不对",
}


def request_id():
    return "req_" + uuid.uuid4().hex[:12]


def error(code, message=None, hint=None, field=None, retryable=None, rid=None):
    """构造统一错误体。未登记的 code 落到 SERVER_ERROR 的形态，但保留原 code。"""
    http, default_msg, default_retry, default_field = SPECS.get(code, (500, "服务出了点问题，再试一次", True, None))
    return {
        "status": "error",
        "code": code,
        "message": message or default_msg,
        "hint": hint,
        "field": field if field is not None else default_field,
        "retryable": default_retry if retryable is None else retryable,
        "request_id": rid or request_id(),
    }, http


def field_error(errors):
    """把 Pydantic 的校验错误翻译成一条人话 + 字段名。"""
    if not errors:
        return "INVALID_INPUT", None, None
    first = errors[0]
    loc = [str(x) for x in (first.get("loc") or []) if x != "body"]
    field = loc[0] if loc else None
    msg = FIELD_MESSAGES.get(field)
    if not msg:
        msg = "填的内容有点问题，检查一下标出来的地方"
    hint = "%s: %s" % (field or "body", first.get("msg") or first.get("type"))
    return "INVALID_INPUT", field, hint
