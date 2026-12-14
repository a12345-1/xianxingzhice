# -*- coding: utf-8 -*-
"""把内部行程数据转换成《接口数据字段说明.md》定义的响应结构。

约定（与文档一致）：
- 金额整数元；时间 HH:mm；日期 YYYY-MM-DD
- 拿不到的字段返回 null，不省略 key
- items[].cost == cost_breakdown 四项之和
- budget.total == categories 四项之和
- days 长度 == day_count，items 允许空数组但不为 null
- source=model 的条目，前端要标「推测」
"""
import json
import math
from datetime import date, datetime, timedelta

from .agents.tips import weather_of
from .agents.plan import TASTE_KEYWORDS, SPOT_TYPE_KEYWORDS

WEEKDAY = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"]
VALID_TRANSPORT_MODES = ("walk", "bike", "bus", "subway", "taxi", "drive")
MODE_MIN_PER_KM = {"walk": 13.0, "bike": 5.0, "bus": 5.0, "subway": 3.2, "taxi": 2.8, "drive": 2.6}
MODE_EXTRA_MIN = {"walk": 0, "bike": 2, "bus": 5, "subway": 7, "taxi": 4, "drive": 4}
TYPE_MAP = {"attraction": "spot", "food": "food", "hotel": "hotel", "transport": "transport",
            "empty": "empty"}

# 参考占比：仅用于给分类标黄，不参与超支判定
REF_RATIO = {"ticket": 0.20, "transport": 0.20, "food": 0.35, "hotel": 0.25}
CAT_LABEL = {"ticket": "门票", "transport": "交通", "food": "餐饮", "hotel": "住宿"}


def _hhmm_to_min(s):
    try:
        h, m = str(s).split(":")
        return int(h) * 60 + int(m)
    except Exception:
        return 0


def _min_to_hhmm(m):
    m = max(0, min(int(m), 23 * 60 + 59))
    return f"{m // 60:02d}:{m % 60:02d}"


def _haversine_km(a, b):
    if not a or not b or None in (a[0], a[1], b[0], b[1]):
        return None
    lat1, lng1, lat2, lng2 = map(float, (a[0], a[1], b[0], b[1]))
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))


def _parse_transport_override(cur):
    raw = (cur or {}).get("transport_json")
    if not raw:
        return None
    if isinstance(raw, dict):
        return raw
    try:
        obj = json.loads(raw)
        return obj if isinstance(obj, dict) else None
    except Exception:
        return None


def _transport(prev, cur):
    """根据两点直线距离粗估耗时与路网估算里程；支持用户自定义交通方式覆盖；首项为 0。"""
    if not prev:
        return {"mode": "walk", "from_prev_min": 0, "distance_km": 0, "custom": False}
    km = _haversine_km((prev.get("lat"), prev.get("lng")), (cur.get("lat"), cur.get("lng")))
    ov = _parse_transport_override(cur) or {}
    ov_mode = ov.get("mode") if ov.get("mode") in VALID_TRANSPORT_MODES else None

    if km is None:
        if ov_mode:
            mins = int(ov["from_prev_min"]) if ov.get("from_prev_min") is not None else (15 if ov_mode != "walk" else 10)
            return {"mode": ov_mode, "from_prev_min": max(0, mins), "distance_km": 0, "custom": True}
        return {"mode": "walk", "from_prev_min": 0, "distance_km": 0, "custom": False}

    mode = ov_mode or ("walk" if km <= 1.2 else ("bus" if km <= 6 else "taxi"))
    road_km = round(km * 1.35, 1)
    auto_min = int(round(road_km * MODE_MIN_PER_KM.get(mode, 5.0) + MODE_EXTRA_MIN.get(mode, 0)))
    auto_min = max(auto_min, 5 if mode != "walk" else (3 if km > 0.1 else 0))

    if ov.get("from_prev_min") is not None:
        try:
            minutes = max(0, int(ov["from_prev_min"]))
        except (TypeError, ValueError):
            minutes = auto_min
    else:
        minutes = auto_min

    return {
        "mode": mode,
        "from_prev_min": minutes,
        "distance_km": max(0.1, road_km) if km > 0.02 else 0,
        "custom": bool(ov_mode or ov.get("from_prev_min") is not None or ov.get("fare") is not None),
    }


# 交通费估算（元）：按城市常见的计价方式粗算
FARE_BASE = {"walk": 0.0, "bike": 2.0, "bus": 2.0, "subway": 3.0, "taxi": 13.0, "drive": 5.0}
FARE_PER_KM = {"walk": 0.0, "bike": 0.0, "bus": 0.6, "subway": 0.4, "taxi": 2.6, "drive": 1.0}


def _fare(prev, cur, tr, people=1):
    """一段路的交通费：支持用户手填费用；公交/地铁/骑行按人算，打车按车算（4 人一车），自驾按车算（5 人一车）。"""
    if not prev:
        return 0
    ov = _parse_transport_override(cur) or {}
    if ov.get("fare") is not None:
        try:
            return max(0, int(round(float(ov["fare"]))))
        except (TypeError, ValueError):
            pass
    mode = tr.get("mode", "walk")
    if mode == "walk":
        return 0
    km = _haversine_km((prev.get("lat"), prev.get("lng")), (cur.get("lat"), cur.get("lng"))) or 0
    km = km * 1.35           # 直线距离折算实际路网里程
    if mode == "taxi":
        cars = max(1, math.ceil(people / 4))      # 5 人就要两辆车
        per_car = FARE_BASE["taxi"] + FARE_PER_KM["taxi"] * km
        return int(round(per_car * cars))
    if mode == "drive":
        cars = max(1, math.ceil(people / 5))
        per_car = FARE_BASE["drive"] + FARE_PER_KM["drive"] * km
        return int(round(per_car * cars))
    # 骑行 / 公交 / 地铁：每人一份
    return int(round((FARE_BASE.get(mode, 0) + FARE_PER_KM.get(mode, 0) * km) * max(people, 1)))


def _compute_group_reasons(it, group_meta, llm_matches, people=1):
    """为多人行程的每个站点生成「为什么选它」归因标签（优先用模型归因，辅以精确规则匹配）。"""
    if not group_meta or not isinstance(group_meta, dict):
        return []
    reasons = []
    name = (it.get("name") or "").strip()

    # 1. 优先采用大模型逐点归因
    if isinstance(llm_matches, dict) and name:
        hit = llm_matches.get(name)
        if not hit:
            for k, v in llm_matches.items():
                if k and (k in name or name in k):
                    hit = v
                    break
        if isinstance(hit, list):
            for x in hit:
                s = str(x).strip()
                if s and s not in reasons:
                    reasons.append(s)
        if reasons:
            return reasons[:2]

    # 2. 基于每位成员原始偏好的确定性归因（本地规则模式或模型漏写时兜底）
    members = group_meta.get("members_detail") or []
    merged = group_meta.get("merged") or {}
    kind = it.get("type")
    hay = name + " " + (it.get("tags") or "") + " " + (it.get("note") or "")

    if kind == "hotel":
        rooms = max(1, math.ceil(max(1, people) / 2))
        reasons.append(f"多人住宿 · 按 {people} 人折算 {rooms} 间房")
        return reasons

    if kind == "food":
        by_taste = {}
        for idx, mem in enumerate(members):
            mname = (mem.get("name") or f"成员{idx + 1}").strip()
            for t in ((mem.get("prefs") or {}).get("tastes") or []):
                kws = TASTE_KEYWORDS.get(t, (t,))
                if any(k in hay for k in kws):
                    by_taste.setdefault(t, []).append(mname)
        for t, who in sorted(by_taste.items(), key=lambda kv: -len(kv[1]))[:1]:
            who_str = "、".join(who[:2]) + (f" 等{len(who)}人" if len(who) > 2 else "")
            reasons.append(f"照顾 {who_str} · 口味偏{t}")
        avoids = merged.get("avoid") or []
        if avoids:
            reasons.append(f"全组避开忌口：{'、'.join(avoids[:2])}")
        if not reasons:
            tastes = merged.get("tastes") or []
            if tastes:
                reasons.append(f"多人餐饮折中 · 兼顾 {'/'.join(tastes[:2])}")
            else:
                reasons.append("多人就餐折中 · 顺路口碑餐厅")
        return reasons[:2]

    if kind in ("attraction", "spot"):
        by_spot = {}
        less_walk_who = []
        for idx, mem in enumerate(members):
            mname = (mem.get("name") or f"成员{idx + 1}").strip()
            pf = mem.get("prefs") or {}
            if pf.get("mobility") in ("less_walk", "with_elder", "with_kid"):
                less_walk_who.append(mname)
            for st in (pf.get("spot_types") or []):
                kws = SPOT_TYPE_KEYWORDS.get(st, (st,))
                if st in (it.get("tags") or "") or any(k in hay for k in kws):
                    by_spot.setdefault(st, []).append(mname)
        for st, who in sorted(by_spot.items(), key=lambda kv: -len(kv[1]))[:1]:
            who_str = "、".join(who[:2]) + (f" 等{len(who)}人" if len(who) > 2 else "")
            reasons.append(f"照顾 {who_str} · 想看{st}")
        if less_walk_who and not any(w in hay for w in ("爬山", "徒步", "登高")):
            who_str = "、".join(less_walk_who[:2]) + (f" 等{len(less_walk_who)}人" if len(less_walk_who) > 2 else "")
            reasons.append(f"少走照顾 · {who_str}")
        if not reasons:
            stypes = merged.get("spot_types") or []
            if stypes:
                reasons.append(f"多人共识 · 兼顾 {'/'.join(stypes[:2])}")
            else:
                reasons.append("多人折中 · 城市经典必去")
        return reasons[:2]

    return reasons


def _unit_mult(kind, people):
    """门票、餐饮按人份；住宿按房间（2 人一间）。"""
    if kind == "hotel":
        return max(1, math.ceil(people / 2))
    if kind in ("attraction", "food"):
        return max(people, 1)
    if kind == "transport":
        return 1          # 跨城段生成时已按人数算好总价
    return 1


def _breakdown(item, cost):
    if item["type"] == "food":
        return {"ticket": 0, "food": cost, "transport": 0, "hotel": 0}
    if item["type"] == "hotel":
        return {"ticket": 0, "food": 0, "transport": 0, "hotel": cost}
    if item["type"] == "transport":
        return {"ticket": 0, "food": 0, "transport": cost, "hotel": 0}
    return {"ticket": cost, "food": 0, "transport": 0, "hotel": 0}


def _closed_days(item):
    if "周一闭馆" in (item.get("open_hours") or ""):
        return [1]
    return []


def _quota_of_day(day_items):
    """当天时段配额：上午固定 1 个，下午 + 晚间 1—2 个（餐饮不计）。"""
    from .agents.plan import quota_of, SLOT_MORNING, SLOT_AFTERNOON, SLOT_EVENING

    try:
        q = quota_of(day_items)
    except Exception:
        return None
    m, a, e = q[SLOT_MORNING], q[SLOT_AFTERNOON], q[SLOT_EVENING]
    total = m + a + e
    ok = m == 1 and 1 <= (a + e) <= 2 and q.get("out", 0) == 0
    note = None
    if total < 2:
        note = "这天景点不足（%d 个），按现有数据安排" % total
    elif total > 3 or q.get("out", 0):
        note = "这天景点偏多或越窗，可手动调整"
    return {"morning": m, "afternoon": a, "evening": e,
            "out": q.get("out", 0), "ok": ok, "note": note}


def _walk_level(items):
    minutes = sum(int(i.get("duration_min") or 0) for i in items if i["type"] == "attraction")
    if minutes < 180:
        return "light"
    if minutes < 330:
        return "medium"
    return "heavy"


def _day_weather(start_date, day_index, city=""):
    """逐日天气：优先用和风天气真实预报，拿不到再用本地模板。"""
    from .agents import weather as weather_agent
    from .agents import qweather

    if not start_date:
        return None
    d = date.fromisoformat(start_date) + timedelta(days=day_index - 1)

    real = qweather.for_date(city, d)
    if real:
        return {
            "condition": real["text"],
            "temp_low": real["low"],
            "temp_high": real["high"],
            "rain_prob": real["rain"],
            "indoor_hint": real["indoor"],
            "source": "qweather",       # 真实预报
        }

    tpl = weather_agent.pick(f"{city}-{d.isoformat()}", day_index)
    return {
        "condition": tpl["text"],
        "temp_low": tpl["low"],
        "temp_high": tpl["high"],
        "rain_prob": tpl["rain"],
        "indoor_hint": tpl["indoor"],
        "source": "template",           # 示例天气，页面要标注
    }


def build(trip, need, items, conflicts, tips=None, agents=None, elapsed_ms=None):
    """items: 已 join 过 POI 的条目（含 open_hours/lat/lng/tags）"""
    start = trip.get("start_date")
    days_n = int(trip.get("days") or 1)
    people = int(need.get("people") or need.get("companions") or 1)

    # 按天分组
    by_day = {}
    for it in items:
        by_day.setdefault(it["day_index"], []).append(it)
    for d in by_day:
        by_day[d].sort(key=lambda x: x["seq"])

    warn_map = {}
    for c in conflicts or []:
        if c.get("item_id"):
            warn_map.setdefault(c["item_id"], []).append(c)

    days = []
    total = 0
    for d in range(1, days_n + 1):
        lst = by_day.get(d, [])
        weather = _day_weather(start, d, trip.get("city") or "")
        day_items, prev, day_cost = [], None, 0
        for idx, it in enumerate(lst, start=1):
            unit = int(round(float(it.get("cost") or 0)))      # 单价（一人/一间）
            mult = _unit_mult(it["type"], people)
            cost = unit * mult
            tr = _transport(prev, it)
            fare = _fare(prev, it, tr, people)                 # 这一段路的交通费（人数感知）
            start_min = _hhmm_to_min(it.get("start_time"))
            end_min = start_min + int(it.get("duration_min") or 0)

            warns = []
            for c in warn_map.get(it["id"], []):
                warns.append({
                    "code": "TIME_CONFLICT" if "重叠" in c.get("reason", "") else "INFO",
                    "message": c.get("reason", ""),
                })
            if "排队久" in (it.get("tags") or "") and not any("排队" in w["message"] for w in warns):
                warns.append({"code": "QUEUE", "message": f"{it['name']} 常需排队（30—60 分钟）"})
            if weather and weather["rain_prob"] >= 50 and it["type"] == "attraction":
                warns.append({"code": "RAIN_SLIP", "message": "雨天路面湿滑，注意防滑"})

            labels = []
            if cost == 0:
                labels.append("免费")
            if it.get("need_booking"):
                labels.append("需预约")
            _tags = (it.get("tags") or "").split(";")
            if "排队久" in _tags or "人多" in _tags:
                labels.append("人多")
            if it["type"] == "hotel":
                labels.append("住宿")
            src = it.get("source") or "knowledge_base"
            if src == "user":
                labels.append("已改")

            bd = _breakdown(it, cost)
            bd["transport"] = bd.get("transport", 0) + fare
            total_cost = cost + fare
            plan_info = trip.get("plan_info") or {}
            group_reasons = _compute_group_reasons(
                it, need.get("group"), plan_info.get("item_matches"), people=people
            )

            day_items.append({
                "item_id": f"it_{it['id']}",
                "seq": idx,
                "type": TYPE_MAP.get(it["type"], "spot"),
            "slot_type": (it.get("tags") if it.get("type") == "empty" else None),
                "name": it["name"],
                "start_time": _min_to_hhmm(start_min),
                "end_time": _min_to_hhmm(end_min),
                "duration_min": int(it.get("duration_min") or 0),
                "memo": it.get("note") or "",
                "meal": it.get("meal"),
                "transport": {**tr, "fare": fare},
                "group_reasons": group_reasons,
                "lat": it.get("lat"),
                "lng": it.get("lng"),
                "cost": total_cost,
                "unit_price": unit,          # 单价（一人/一间）
                "qty": mult,                 # 份数：人数 / 房间数
                "qty_label": ("房间" if it["type"] == "hotel" else "人") if mult > 1 else "",
                "cost_breakdown": bd,
                "source": "model" if src == "model" else ("user" if src == "user" else "knowledge_base"),
                "open_hours": it.get("open_hours") or None,
                "closed_days": _closed_days(it),
                "warnings": warns,
                "labels": labels,
            })
            day_cost += total_cost
            total += total_cost
            prev = it

        days.append({
            "day_index": d,
            "date": (date.fromisoformat(start) + timedelta(days=d - 1)).isoformat() if start else None,
            "weekday": WEEKDAY[(date.fromisoformat(start) + timedelta(days=d - 1)).weekday()] if start else None,
            "weather": weather,
            "walk_level": _walk_level(lst),
            "day_cost": day_cost,
            "items": day_items,
            "quota": _quota_of_day(day_items),
            # 空白天要说清是“没排到”还是“数据不够”，不要只说一句“还空着”
            "empty_reason": None if day_items else (
                f"这天没有可安排的地点了 —— {trip.get('data_note') or '该城市收录的数据已用完'}，"
                "可以考虑减少天数、换城市，或手动添加地点"
            ),
        })

    fare_total = sum(int(i["transport"].get("fare") or 0)
                     for d in days for i in d["items"])
    # 四类金额直接用排好的条目汇总（已按人数/房间数折算），不能用原始单价
    cats_total = {"ticket": 0, "transport": 0, "food": 0, "hotel": 0}
    for dd in days:
        for it_i in dd["items"]:
            for k, v in (it_i.get("cost_breakdown") or {}).items():
                cats_total[k] = cats_total.get(k, 0) + int(v or 0)
    budget = _budget(items, total, trip.get("budget_limit"), people, fare_total, cats_total)
    tips_obj = _tips(trip, days, items, tips)

    return {
        "status": "ok" if all(d["items"] for d in days) else "partial",
        "trip_id": trip.get("code") or f"tr_{trip['id']:04d}",
        "request": {
            "raw_text": trip.get("raw_text") or need.get("raw") or "",
            "destination": trip.get("city"),
            "day_count": days_n,
            "people": people,
            "budget_limit": int(float(trip["budget_limit"])) if trip.get("budget_limit") else None,
            "start_date": start,
        },
        "summary": {
            "title": f"{trip.get('city')} {days_n} 日",
            "start_date": start,
            "end_date": (date.fromisoformat(start) + timedelta(days=days_n - 1)).isoformat() if start else None,
            "people": people,
            "day_count": days_n,
            "item_count": sum(len(d["items"]) for d in days),
            "total_cost": total,
            "budget_limit": budget["limit"],
            "over_budget": budget["over_budget"],
        },
        "days": days,
        "budget": budget,
        "tips": tips_obj,
        "meta": {
            "generated_at": datetime.now().astimezone().isoformat(timespec="seconds"),
            "elapsed_ms": int(elapsed_ms or 0),
            "model": "local-rules",
            "agents": agents or [],
            "adjustments": trip.get("adjust_list") or [],
            "data_note": trip.get("data_note"),
            "plan": trip.get("plan_info") or {},
            **({"group": need["group"]} if need.get("group") else {}),
        },
    }


def _budget(items, total, limit, people, fare_total=0, cats=None):
    if cats:
        amounts = {k: int(v or 0) for k, v in cats.items()}
    else:
        amounts = {"ticket": 0, "transport": int(fare_total or 0), "food": 0, "hotel": 0}
        for it in items:
            cost = int(round(float(it.get("cost") or 0)))
            key = {"food": "food", "hotel": "hotel", "transport": "transport"}.get(it["type"], "ticket")
            amounts[key] += cost

    lim = None
    try:
        if limit:
            lim = int(float(limit))
    except (TypeError, ValueError):
        lim = None

    over = lim is not None and total > lim
    cats = []
    for key in ("ticket", "transport", "food", "hotel"):
        amt = amounts[key]
        cats.append({
            "key": key,
            "label": CAT_LABEL[key],
            "amount": amt,
            "ratio": round(amt / total, 3) if total else 0,
            "over": bool(total) and (amt / total) > REF_RATIO[key],
        })

    suggestions = []
    if over:
        # 规则 1：换掉最贵的收费景点
        spots = [i for i in items if i["type"] == "attraction" and float(i.get("cost") or 0) > 0]
        if spots:
            top = max(spots, key=lambda x: float(x["cost"]))
            suggestions.append({
                "code": "SWAP_SPOT",
                "message": f"把「{top['name']}」换成免费景点，可省 {int(top['cost'])} 元",
                "save_amount": int(top["cost"]),
                "target": {"day_index": top["day_index"], "item_id": f"it_{top['id']}"},
            })

        # 规则 2：降住宿档次（按住宿费的三成估）
        hotels = [i for i in items if i["type"] == "hotel" and float(i.get("cost") or 0) > 0]
        if hotels:
            save = int(sum(float(h.get("cost") or 0) for h in hotels) * 0.3)
            if save > 0:
                suggestions.append({
                    "code": "DOWNGRADE_HOTEL",
                    "message": f"降到经济型/青旅单间，住宿可省约 {save} 元",
                    "save_amount": save,
                    "target": {"day_index": hotels[0]["day_index"], "item_id": f"it_{hotels[0]['id']}"},
                })

        # 规则 3：少玩一天
        days = len({i["day_index"] for i in items})
        if days >= 2 and total:
            per_day = int(round(total / days))
            if per_day > 0 and per_day >= (total - lim):
                suggestions.append({
                    "code": "CUT_DAY",
                    "message": f"砍掉一天约省 {per_day} 元（当前 {days} 天）",
                    "save_amount": per_day,
                    "target": {"day_index": days, "item_id": None},
                })

    return {
        "limit": lim,
        "total": total,
        "remaining": (lim - total) if lim is not None else None,
        "over_budget": over,
        "over_amount": (total - lim) if over else 0,
        "per_person": total // max(people, 1),
        "categories": cats,
        "suggestions": suggestions,
    }


def _tips(trip, days, items, tips):
    base = tips or {}
    packing = list(base.get("packing") or [])
    weather_tips, spot_notes = [], []

    for d in days:
        w = d.get("weather")
        if not w:
            continue
        level = "warn" if w["rain_prob"] >= 50 or w["temp_high"] >= 32 else "info"
        actions = []
        if w["rain_prob"] >= 50:
            actions.append("带伞")
            actions.append("防滑鞋")
        if w["temp_high"] >= 30:
            actions.append("防晒")
        msg = f"{w['condition']} {w['temp_low']}—{w['temp_high']}℃"
        if actions:
            msg += "，" + "、".join(actions)
        if w.get("indoor_hint"):
            msg += "；建议减少室外活动，优先室内场馆"
        weather_tips.append({
            "day_index": d["day_index"], "date": d["date"], "level": level,
            "condition": w["condition"], "message": msg, "actions": actions,
        })

    for d in days:
        for it in d["items"]:
            for w in it["warnings"]:
                spot_notes.append({
                    "name": it["name"], "day_index": d["day_index"], "item_id": it["item_id"],
                    "level": "warn" if w["code"] in ("RAIN_SLIP", "TIME_CONFLICT") else "info",
                    "message": w["message"], "source": "knowledge_base",
                })

    return {
        "source": "mixed",
        "packing": packing[:8],
        "weather_tips": weather_tips,
        "spot_notes": spot_notes,
        "season_notes": base.get("pitfalls") and [
            {"message": m, "level": "info", "source": "knowledge_base"} for m in base["pitfalls"]
        ] or [],
        "note": base.get("note"),
        "note_source": base.get("note_source"),
    }

