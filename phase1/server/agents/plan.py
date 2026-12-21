# -*- coding: utf-8 -*-
"""② 行程生成：候选 POI → 按天结构化行程。

铁律：模型只能在候选里选，不能新增景点；
本地模式用"按区域 + 按时长"的确定性排法，保证不重叠、不超时。
"""
import json
import re

from .. import llm

PACE_POINTS = {"slow": 2, "normal": 3, "fast": 4}
BUFFER_MIN = 30          # 景点间通勤缓冲
LUNCH_EARLIEST = 11 * 60 + 45
DAY_START = 9 * 60
DAY_END = 21 * 60

SYSTEM = """你是短途行程规划师。基于候选地点生成 {days} 天行程。
硬约束：
1. 只能从候选里选，不得新增；
2. 每天 {n} 个景点 + 午餐 +（可选）晚餐；
3. 上午一个、午餐、下午一到两个，按区域就近安排；
4. 避开 avoid 里的标签；
5. 时间用 24 小时制 HH:MM，duration_min 是分钟。
只输出 JSON：
{{"days":[{{"day":1,"theme":"","items":[{{"name":"","type":"attraction",
"start":"09:30","duration_min":90,"cost":0}}]}}]}}"""


HOTEL_TIERS = [
    (("青旅", "青年旅舍", "床位"), 80),
    (("民宿", "客栈", "公寓"), 220),
    (("快捷", "连锁", "如家", "汉庭", "7天", "锦江"), 180),
    (("精品", "设计师", "轻住", "精选"), 320),
    (("大酒店", "国际", "希尔顿", "万豪", "洲际", "凯悦", "喜来登"), 620),
]


def estimate_hotel_price(poi):
    """没有报价时按名字判断档次给个估价（标 estimated）。"""
    price = float(poi.get("price") or 0)
    if price > 0:
        return price, False
    name = poi.get("name") or ""
    for words, value in HOTEL_TIERS:
        if any(w in name for w in words):
            return float(value), True
    rating = float(poi.get("rating") or 4.5)
    base = 200 if rating < 4.6 else 280 if rating < 4.8 else 360
    return float(base), True


def _fill_missing_hotels(picked, days, fixes):
    """3 天 2 晚就该有两晚住宿：缺的晚上沿用同一家酒店，并注明天数。"""
    last = None
    for p in picked:
        if p.get("hotel"):
            last = p["hotel"]
        elif last and p["day"] < days:
            p["hotel"] = last
            fixes.append("第 %d 晚没有住宿，沿用「%s」" % (p["day"], last["name"]))
    return picked


def plan_days(need: dict, pois: list):
    """返回 (按天的条目列表, 规划说明)。

    先让模型提议（propose.py），再由 _guard 用代码裁决：去重、补足、距离、
    预算、时间。模型不可用或输出不可用时退回本地排程。
    """
    days = int(need.get("days") or 2)
    if llm.available():
        out = _plan_guarded(need, pois, days)
        if out:
            plan, info = out
            if plan:
                return plan, info
    return _plan_local(need, pois, days), {"source": "local", "fixes": [], "note": ""}


# ---------------------------------------------------------------- 本地
def _fmt(minutes: int) -> str:
    minutes = max(0, min(minutes, 23 * 60 + 59))
    return f"{minutes // 60:02d}:{minutes % 60:02d}"


TASTE_KEYWORDS = {
    "辣": ("辣", "川", "湘", "火锅", "串串", "钵钵鸡", "毛血旺", "小龙虾", "江湖菜", "冒菜"),
    "清淡": ("清淡", "杭帮", "粤", "本帮", "早茶", "茶", "粥", "面", "素", "江鲜", "汤", "煲"),
    "甜": ("甜", "糖水", "点心", "糕", "茶点", "奶茶", "冰", "豆花"),
    "海鲜": ("海鲜", "鱼", "虾", "蟹", "生蚝", "贝", "水产"),
    "素食": ("素", "斋", "茶馆", "禅", "蔬"),
}


def _match(poi: dict, need: dict) -> bool:
    tags = set((poi.get("tags") or "").split(";"))
    if tags & set(need.get("avoid") or []):
        return False
    # 饮食忌口过滤：过敏与忌口出现一次即全组避开
    avoid_foods = [a.strip() for a in (need.get("avoid_foods") or []) if a and a.strip()]
    if avoid_foods and poi.get("type") == "food":
        hay = (poi.get("name") or "") + " " + (poi.get("tags") or "")
        for a in avoid_foods:
            if a in hay:
                return False
    return True


def _food_taste_bonus(poi: dict, tastes: list) -> float:
    """按合并后的口味偏好（前二）给餐厅加分，排在第一的权重更高。"""
    if not tastes:
        return 0.0
    hay = (poi.get("name") or "") + " " + (poi.get("tags") or "")
    score = 0.0
    for idx, t in enumerate(tastes[:2]):
        kws = TASTE_KEYWORDS.get(t, (t,))
        if any(k in hay for k in kws):
            score += 2.2 if idx == 0 else 1.2
    return score


def parse_hours(text: str):
    """'10:00-21:00' → (600, 1260)；'全天' 或无法解析 → None。"""
    text = (text or "").strip()
    if not text or "全天" in text:
        return None
    m = re.search(r"(\d{1,2}):(\d{2})\s*[-—~]\s*(\d{1,2}):(\d{2})", text)
    if not m:
        return None
    return int(m.group(1)) * 60 + int(m.group(2)), int(m.group(3)) * 60 + int(m.group(4))


def open_at(poi: dict, minutes: int) -> bool:
    rng = parse_hours(poi.get("open_hours"))
    if not rng:
        return True
    start, end = rng
    if end < start:                      # 跨夜营业
        return minutes >= start or minutes <= end
    return start <= minutes <= end


def earliest(poi: dict) -> int:
    """能开始的最早时间（分钟）。全天/无法解析视为 0。"""
    rng = parse_hours(poi.get("open_hours"))
    return rng[0] if rng else 0


SPOT_TYPE_KEYWORDS = {
    "自然": ("自然", "湖", "山", "公园", "湿地", "植物", "江", "海", "溪", "园", "风景区", "森林", "岛"),
    "夜景": ("夜景", "夜游", "灯光", "江景", "古街", "步行街", "塔", "夜市", "外滩", "洪崖洞", "大唐不夜城"),
    "人文": ("人文", "历史", "古迹", "博物馆", "寺", "书院", "故居", "古镇", "老街", "城墙", "遗迹", "祠", "堂"),
    "美食": ("美食", "小吃", "老字号", "街", "夜市", "茶馆", "餐"),
    "拍照": ("拍照", "网红", "打卡", "艺术", "美术馆", "古镇", "文创", "街区", "观景", "塔"),
    "购物": ("购物", "商圈", "步行街", "太古里", "春熙路", "市集", "百货", "老街"),
    "亲子": ("亲子", "动物", "熊猫", "公园", "科技", "海洋", "乐园", "博物馆", "休闲"),
}


def _score(poi: dict, need: dict) -> float:
    if poi["id"] in (need.get("disliked") or ()):
        return -999          # 不感兴趣：直接压到最后
    """候选排序分：兴趣匹配（含多人全体成员偏好加权） + 高德评分（评分越高越靠前）。"""
    tags_raw = (poi.get("tags") or "")
    tags = set(tags_raw.split(";"))
    hay = (poi.get("name") or "") + " " + tags_raw + " " + (poi.get("intro") or "")
    hit = sum(2.2 for t in need.get("interests") or [] if t in tags or any(k in hay for k in SPOT_TYPE_KEYWORDS.get(t, (t,))))

    # 多人行程：额外统计每位成员的独立想看偏好，让少数人偏好也有机会脱颖而出
    grp = need.get("group") or {}
    members = grp.get("members_detail") or []
    if members and poi.get("type") == "attraction":
        member_hits = 0
        for mem in members:
            stypes = ((mem.get("prefs") or {}).get("spot_types") or [])
            if any(st in tags or any(k in hay for k in SPOT_TYPE_KEYWORDS.get(st, (st,))) for st in stypes):
                member_hits += 1
        hit += min(member_hits * 1.1, 4.5)
        if need.get("mobility") == "less_walk":
            if any(w in hay for w in ("平缓", "休闲", "室内", "博物馆", "艺术", "古镇", "公园", "游船")):
                hit += 1.2

    rating = float(poi.get("rating") or 0)
    # 评分 4.0 起算，最多加 3 分，避免评分把兴趣完全压掉
    bonus = max(0.0, min((rating - 4.0) * 3, 3.0)) if rating else 0.0
    return hit + bonus


def _plan_local(need: dict, pois: list, days: int) -> list:
    usable = [p for p in pois if _match(p, need)]
    attractions = [p for p in usable if p["type"] == "attraction"]
    foods = [p for p in usable if p["type"] == "food"]
    hotels = [p for p in usable if p["type"] == "hotel"]

    # 区域排序：兴趣匹配多、景点多的区域优先
    areas = {}
    for p in attractions:
        areas.setdefault(p["area"], []).append(p)
    ranked = sorted(areas.items(), key=lambda kv: sum(_score(p, need) for p in kv[1]), reverse=True)
    if not ranked:
        ranked = [("", [])]

    used, out = set(), []
    n_points = PACE_POINTS.get(need.get("pace", "normal"), 3)
    if need.get("mobility") == "less_walk":
        n_points = min(n_points, 2)
    tastes = need.get("tastes") or []
    avoid_foods = [a for a in (need.get("avoid_foods") or []) if a]

    for d in range(1, days + 1):
        area, cands = ranked[(d - 1) % len(ranked)]
        picks = sorted([p for p in cands if p["id"] not in used],
                       key=lambda p: _score(p, need), reverse=True)[:max(n_points, 2)]

        if not picks:
            out.append({"day": d, "theme": "自由安排", "items": []})
            continue

        area_foods = [p for p in foods if p["area"] == area and p["id"] not in used] or \
                     [p for p in foods if p["id"] not in used]
        # 离当天第一个景点近的餐馆优先，同时兼顾多人合并后的口味偏好（前二）
        anchor = picks[0]
        area_foods = sorted(
            area_foods,
            key=lambda p: _km(anchor, p) - _food_taste_bonus(p, tastes) * 1.4,
        )
        lunch_pool = [p for p in area_foods if open_at(p, 12 * 60)] or area_foods
        dinner_pool = [p for p in area_foods if open_at(p, 18 * 60)]

        items, t = [], DAY_START
        t = max(t, earliest(picks[0]))
        items.append(_entry(picks[0], t))
        t += picks[0]["stay_min"] + BUFFER_MIN
        lunch = lunch_pool[0] if lunch_pool else None
        if lunch:
            lt = max(t, LUNCH_EARLIEST, earliest(lunch))
            le = _entry(lunch, lt, meal="lunch")
            if avoid_foods and not le["note"]:
                le["note"] = "全组点餐避开：" + "、".join(avoid_foods)
            items.append(le)
            t = lt + lunch["stay_min"] + BUFFER_MIN
        for p in picks[1:]:
            start = max(t, earliest(p))
            if start + p["stay_min"] > 17 * 60 + 30:
                break
            items.append(_entry(p, start))
            t = start + p["stay_min"] + BUFFER_MIN
        dinner = next((p for p in dinner_pool if not lunch or p["id"] != lunch["id"]), None)
        if dinner:
            dt = max(t, 18 * 60, earliest(dinner))
            if dt <= 20 * 60:
                de = _entry(dinner, dt, meal="dinner")
                if avoid_foods and not de["note"]:
                    de["note"] = "全组点餐避开：" + "、".join(avoid_foods)
                items.append(de)
                t = dt + dinner["stay_min"]

        if d < days and hotels:
            # 选离当天最后一个点最近的酒店，避免出现“民宿在 250 分钟车程外”
            last_poi = next((p for p in reversed(items) if p.get("poi_id")), None)
            anchor = None
            if last_poi:
                anchor = next((p for p in usable if p["id"] == last_poi["poi_id"]), None)

            def _hotel_score(h):
                if anchor and anchor.get("lat") and h.get("lat"):
                    return _km(anchor, h)
                return 0 if h["area"] == area else 1

            hotel = min(hotels, key=_hotel_score)
            ht = max(t + BUFFER_MIN, 19 * 60)
            if ht <= DAY_END:
                items.append({"type": "hotel", "name": hotel["name"], "start": _fmt(ht),
                              "duration_min": 0, "cost": hotel["price"], "poi_id": hotel["id"],
                              "area": hotel["area"], "tags": hotel["tags"], "note": "住宿"})
                used.add(hotel["id"])

        for it in items:
            if it["poi_id"]:
                used.add(it["poi_id"])
        out.append({
            "day": d,
            "theme": f"{area or '市区'} · {'、'.join((need.get('interests') or ['经典路线'])[:2])}",
            "items": items,
        })
    return _clamp_durations(out)


def _clamp_durations(plan):
    """把每条景点的时长压进所属时段窗（本地排程用，规则同 _schedule_day）。"""
    for day in plan:
        has_lunch = any(x["type"] == "food" and _to_min_hhmm(x.get("start")) < 15 * 60
                        for x in day["items"])
        has_dinner = any(x["type"] == "food" and _to_min_hhmm(x.get("start")) >= 15 * 60
                         for x in day["items"])
        am_end = LUNCH_ANCHOR[0] if has_lunch else MORNING[1]
        ev_start = DINNER_ANCHOR[1] if has_dinner else EVENING[0]
        for it in day["items"]:
            if it.get("type") not in ("spot", "attraction"):
                continue
            start = _to_min_hhmm(it.get("start"))
            dur = int(it.get("duration_min") or 0)
            if start < am_end:
                limit = am_end
            elif start < ev_start:
                # 午饭后的景点必须落在 13:30 之后
                if start < AFTERNOON[0]:
                    start = AFTERNOON[0]
                    it["start"] = _fmt(start)
                limit = AFTERNOON[1]
            else:
                # 晚间景点不早于 19:00（有晚餐 19:30）
                if start < ev_start:
                    start = ev_start
                    it["start"] = _fmt(start)
                limit = EVENING[1]
            it["duration_min"] = max(30, min(dur, max(30, limit - start)))
    return plan


def _weather_for(need, day):
    """取某一天的天气模板（用于“下雨减少室外活动”这类约束）。"""
    from datetime import date, timedelta
    from . import weather
    start = need.get("start_date")
    if not start:
        return None
    try:
        d = date.fromisoformat(start) + timedelta(days=int(day) - 1)
    except (TypeError, ValueError):
        return None
    return weather.pick("%s-%s" % (need.get("city"), d.isoformat()), day)


def _km(a, b):
    """两点直线距离（公里），用于给酒店排序。"""
    import math
    try:
        lat1, lng1, lat2, lng2 = map(float, (a["lat"], a["lng"], b["lat"], b["lng"]))
    except (TypeError, ValueError, KeyError):
        return 999
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lng2 - lng1)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(h))


def _entry(poi: dict, start_min: int, meal=None) -> dict:
    return {
        "type": poi["type"],
        "name": poi["name"],
        "start": _fmt(start_min),
        "duration_min": int(poi["stay_min"] or 60),
        "cost": float(poi["price"] or 0),
        "poi_id": poi["id"],
        "area": poi["area"],
        "tags": poi["tags"],
        "note": "",
        "meal": meal,
    }

# ---------------------------------------------------------------- 模型提议 + 代码把关
MAX_HOP_KM = 15          # 同一天两点直线距离超过它，视为“来回跑”
LUNCH_T = 11 * 60 + 45
DINNER_T = 17 * 60 + 30
HOTEL_T = 19 * 60


def _plan_guarded(need: dict, pois: list, days: int):
    """模型挑点 -> 代码校验修复 -> 生成带时间的条目。

    返回 (plan, info)；模型不可用返回 None。
    info = {"source": "llm+guard", "note": ..., "fixes": [...]}
    """
    from . import propose

    cand = [p for p in pois if _match(p, need)]
    if not cand:
        return None
    raw, note = propose.propose(need, cand)
    if not raw:
        return None

    fixes = []
    by_name = {p["name"]: p for p in cand}

    def lookup(name):
        name = (name or "").strip()
        if not name:
            return None
        if name in by_name:
            return by_name[name]
        for p in cand:
            if name in p["name"] or p["name"] in name:
                return p
        return None

    used = set()
    picked = []
    for idx in range(1, days + 1):
        d = next((x for x in raw["days"] if int(x.get("day_index") or 0) == idx), None)
        if d is None and idx - 1 < len(raw["days"]):
            d = raw["days"][idx - 1]
        d = d or {}

        max_spots = 2 if (need.get("pace") == "slow" or need.get("mobility") == "less_walk") else 3
        spots, foods, hotel = [], [], None
        for name in (d.get("spots") or [])[:max_spots]:
            poi = lookup(name)
            if not poi:
                if name:
                    fixes.append("模型提到的「%s」不在候选库，已忽略" % name)
                continue
            if poi["type"] != "attraction":
                continue
            if poi["id"] in used:
                fixes.append("「%s」被重复安排，只保留第一次" % poi["name"])
                continue
            spots.append(poi)
            used.add(poi["id"])

        for name in (d.get("foods") or [])[:2]:
            poi = lookup(name)
            if not poi or poi["type"] != "food" or poi["id"] in used:
                continue
            foods.append(poi)
            used.add(poi["id"])

        h = lookup(d.get("hotel"))
        if h and h["type"] == "hotel" and h["id"] not in used:
            hotel = h
            used.add(h["id"])

        # 住宿别选太远的：离最后一个景点超过 15 公里就换最近的
        if hotel and spots:
            far = _km(spots[-1], hotel)
            if far > MAX_HOP_KM:
                closer = [x for x in cand if x["type"] == "hotel" and x["id"] != hotel["id"]]
                closer.sort(key=lambda x: _km(spots[-1], x))
                if closer and _km(spots[-1], closer[0]) < far:
                    fixes.append("住宿「%s」离当天最后一个点约 %.0f 公里，换成「%s」"
                                 % (hotel["name"], far, closer[0]["name"]))
                    used.discard(hotel["id"])
                    hotel = closer[0]
                    used.add(hotel["id"])

        picked.append({"day": idx, "spots": spots, "foods": foods, "hotel": hotel})

    # 模型可能漏排景点（小城市更常见）：每天至少补 1 个，免得当天只有吃饭
    for p in picked:
        if p["spots"]:
            continue
        rest = [x for x in cand if x["type"] == "attraction" and x["id"] not in used]
        if not rest:
            continue
        rest.sort(key=lambda x: -(_score(x, need) or 0))
        p["spots"].append(rest[0])
        used.add(rest[0]["id"])
        fixes.append("第 %d 天模型没排景点，补了「%s」" % (p["day"], rest[0]["name"]))

    # 天气约束：下雨/高温这类模板下，减少室外活动（优先室内，最多留 1 个室外）
    from . import weather as weather_agent
    for p in picked:
        tpl = _weather_for(need, p["day"])
        p["weather"] = tpl
        if not tpl or not tpl.get("indoor"):
            continue
        indoor = [x for x in p["spots"] if weather_agent.is_indoor(x)]
        outdoor = [x for x in p["spots"] if not weather_agent.is_indoor(x)]
        if outdoor and len(outdoor) > 1:
            keep = outdoor[0]
            dropped = outdoor[1:]
            for x in dropped:
                p["spots"].remove(x)
                used.discard(x["id"])
            fixes.append("第 %d 天%s（降雨 %d%%），减少室外活动，去掉「%s」"
                         % (p["day"], tpl["text"], tpl["rain"],
                            "」「".join(x["name"] for x in dropped)))

    # 补足：每天至少 2 个景点（下雨天只补室内的，宁可不补也不违背天气约束）
    for p in picked:
        tpl = p.get("weather") or {}
        pool = [x for x in cand if x["type"] == "attraction" and x["id"] not in used]
        if tpl.get("indoor"):
            pool = [x for x in pool if weather_agent.is_indoor(x)]
        # ④ 锚点 + 顺路：以旅店（没有就用已有景点）为锚，近的优先、评分高的加权
        anchor = p.get("hotel") or (p["spots"][0] if p["spots"] else None)

        def _anchor_key(x, _a=anchor):
            d = _km(_a, x) if _a else 0.0
            return d - _score(x, need) * 0.6

        pool.sort(key=_anchor_key)
        while len(p["spots"]) < 2 and pool:
            extra = pool.pop(0)
            p["spots"].append(extra)
            used.add(extra["id"])
            why = "景点不足" if not tpl.get("indoor") else "下雨，补一个室内点"
            fixes.append("第 %d 天%s，补了「%s」" % (p["day"], why, extra["name"]))

    # 距离：同一天相邻两点太远就换近的，换不到就删
    for p in picked:
        i = 0
        while i < len(p["spots"]) - 1:
            a, b = p["spots"][i], p["spots"][i + 1]
            km = _km(a, b)
            if km <= MAX_HOP_KM:
                i += 1
                continue
            pool = [x for x in cand if x["type"] == "attraction" and x["id"] not in used]
            pool.sort(key=lambda x: (_km(a, x), -_score(x, need)))
            if pool and _km(a, pool[0]) < km:
                new = pool[0]
                fixes.append("「%s」到「%s」约 %.0f 公里，把后者换成「%s」"
                             % (a["name"], b["name"], km, new["name"]))
                p["spots"][i + 1] = new
                used.add(new["id"])
            else:
                fixes.append("「%s」到「%s」约 %.0f 公里且无更近替代，删掉后者"
                             % (a["name"], b["name"], km))
                p["spots"].pop(i + 1)
            i += 1

    # 饭点补位：模型经常只给 1 家餐厅，导致没有午饭（或只有夜市当午饭）
    def _steal_meal(target, at, latest):
        """本城可用的餐厅用完了，就从别的一天“借”一家——但不能把别人的饭点借空。"""
        for other in picked:
            if other is target or len(other["foods"]) <= 1:
                continue
            for f in list(other["foods"]):
                if not _pick_meal([f], at, latest):
                    continue
                rest = [x for x in other["foods"] if x is not f]
                # 借走之后，原那一天还得能吃上饭
                if not any(_pick_meal([x], at, latest) for x in rest):
                    continue
                other["foods"].remove(f)
                fixes.append("第 %d 天缺饭点，把「%s」从第 %d 天挪过来"
                             % (target["day"], f["name"], other["day"]))
                return f
        return None

    for p in picked:
        pool = [x for x in cand if x["type"] == "food" and x["id"] not in used]
        pool = [x for x in pool if x not in p["foods"]]
        has_lunch = any(_pick_meal([f], LUNCH_AT, 13 * 60 + 30) for f in p["foods"])
        if not has_lunch:
            f = _pick_meal(pool, LUNCH_AT, 13 * 60 + 30) or _steal_meal(p, LUNCH_AT, 13 * 60 + 30)
            if f:
                p["foods"].insert(0, f)
                used.add(f["id"])
                pool = [x for x in pool if x["id"] != f["id"]]
                fixes.append("第 %d 天没有午饭，补了「%s」" % (p["day"], f["name"]))
        if not any(_pick_meal([f], LUNCH_AT, 13 * 60 + 30) for f in p["foods"]):
            fixes.append("第 %d 天附近没有做午市的餐厅，午饭请自行安排" % p["day"])
        has_dinner = any(_pick_meal([f], DINNER_AT, 19 * 60 + 30) for f in p["foods"])
        if not has_dinner:
            f = _pick_meal(pool, DINNER_AT, 19 * 60 + 30) or _steal_meal(p, DINNER_AT, 19 * 60 + 30)
            if f:
                p["foods"].append(f)
                used.add(f["id"])
                fixes.append("第 %d 天没有晚饭，补了「%s」" % (p["day"], f["name"]))

    # 预算：超支先砍最贵的收费景点，再降住宿
    limit = need.get("budget_limit")
    try:
        limit = int(limit) if limit not in (None, "", "low") else None
    except (TypeError, ValueError):
        limit = None

    party = max(1, int(need.get("companions") or need.get("people") or 1))
    rooms = max(1, (party + 1) // 2)

    def total_of(ps):
        """按人数折算总额：门票/餐饮 × 人数，住宿 × 房间数。"""
        s = 0.0
        for p in ps:
            for x in p["spots"]:
                s += float(x["price"] or 0) * party
            for x in p["foods"]:
                s += float(x["price"] or 0) * party
            if p["hotel"]:
                s += float(p["hotel"]["price"] or 0) * rooms
        return s

    if limit:
        guard = 0
        while total_of(picked) > limit and guard < 6:
            paid = [(p["day"], x) for p in picked for x in p["spots"] if float(x["price"] or 0) > 0]
            if paid:
                day_i, worst = max(paid, key=lambda t: float(t[1]["price"] or 0))
                for p in picked:
                    if p["day"] == day_i and worst in p["spots"]:
                        p["spots"].remove(worst)
                        fixes.append("超出预算，去掉最贵的「%s」（¥%d）"
                                     % (worst["name"], int(worst["price"])))
                        break
            else:
                hotels = [p for p in picked if p["hotel"]]
                if not hotels:
                    break
                p0 = hotels[0]
                old = p0["hotel"]
                old_price = float(old.get("price") or 0)
                # 只能往更便宜的方向走，否则会来回换、死循环
                cheaper = [x for x in cand if x["type"] == "hotel"
                           and x["id"] not in used
                           and float(x["price"] or 0) < old_price]
                cheaper.sort(key=lambda x: float(x["price"] or 0))
                if not cheaper:
                    break
                used.discard(old["id"])
                p0["hotel"] = cheaper[0]
                used.add(cheaper[0]["id"])
                fixes.append("超出预算，住宿从「%s」降为「%s」" % (old["name"], cheaper[0]["name"]))
            guard += 1

    _anchor_hotel(picked, cand, used, fixes)
    _anchor_meals(picked, cand, used, fixes)

    # 按时间窗排一天：上午景点 -> 午饭 -> 下午景点 -> 晚饭 -> 住宿
    plan = []
    for p in picked:
        items = _schedule_day(p["spots"], p["foods"], p["hotel"], p["day"], days)
        plan.append({"day": p["day"],
                     "theme": (p["spots"][0]["area"] if p["spots"] else "市区"),
                     "items": items})

    _fill_missing_hotels(picked, days, fixes)
    plan = []
    for p in picked:
        items = _schedule_day(p["spots"], p["foods"], p["hotel"], p["day"], days)
        plan.append({"day": p["day"],
                     "theme": (p["spots"][0]["area"] if p["spots"] else "市区"),
                     "items": items})

    # ---- 回炉重排：配额不合格就重排当天，最多 2 轮，再兜底 ----
    for _round in range(2):
        changed = False
        for p, day in zip(picked, plan):
            q = quota_of(day["items"])
            morning = q[SLOT_MORNING]
            later = q[SLOT_AFTERNOON] + q[SLOT_EVENING]
            if morning == 1 and 1 <= later <= 2 and q.get("out", 0) == 0:
                continue

            # 超量：按评分砍到 3 个
            if len(p["spots"]) > 3:
                p["spots"].sort(key=lambda x: -(x.get("rating") or 0))
                for drop in p["spots"][3:]:
                    fixes.append("第 %d 天景点超过 3 个，回炉砍掉「%s」"
                                 % (p["day"], drop["name"]))
                p["spots"] = p["spots"][:3]
                changed = True

            # 不足 2 个：从候选池按综合分补
            if len(p["spots"]) < 2:
                pool = [x for x in cand if x["type"] == "attraction" and x["id"] not in used]
                pool.sort(key=lambda x: _score(x, need), reverse=True)
                while len(p["spots"]) < 2 and pool:
                    add = pool.pop(0)
                    p["spots"].append(add)
                    used.add(add["id"])
                    fixes.append("第 %d 天景点不足，回炉补了「%s」" % (p["day"], add["name"]))
                    changed = True

            if changed:
                day["items"] = _schedule_day(p["spots"], p["foods"], p["hotel"],
                                             p["day"], days)
                day["theme"] = p["spots"][0]["area"] if p["spots"] else "市区"
        if not changed:
            break

    # 兜底：还是不合格就如实标注，不硬凑
    for day in plan:
        q = quota_of(day["items"])
        morning = q[SLOT_MORNING]
        later = q[SLOT_AFTERNOON] + q[SLOT_EVENING]
        if morning != 1 or not (1 <= later <= 2):
            total = morning + later
            day["quota_note"] = ("这天景点不足（%d 个），已按现有数据安排" % total
                                 if total < 2 else "这天景点偏多（%d 个），可手动调整" % total)


    plan, extra = _fix_food_clash(plan)
    fixes.extend(extra)

    # 用最终条目重算一次总额，超了要如实说
    if limit:
        real = sum(float(i.get("cost") or 0) for d in plan for i in d["items"])
        if real > limit:
            fixes.append("预算 ¥%d 仍压不到 ¥%d 以内（约 ¥%d），建议加预算或减少天数"
                         % (int(real), limit, int(real)))

    # 保留模型输出的逐点多人归因标签（matches: {地点名: [理由1, ...]}）
    item_matches = {}
    if isinstance(raw.get("matches"), dict):
        for k, v in raw["matches"].items():
            if not k:
                continue
            if isinstance(v, list):
                cleaned = [str(x).strip() for x in v if str(x).strip()]
            elif isinstance(v, str) and v.strip():
                cleaned = [v.strip()]
            else:
                cleaned = []
            if cleaned:
                item_matches[str(k).strip()] = cleaned[:3]

    return plan, {"source": "llm+guard", "note": note, "fixes": fixes, "item_matches": item_matches}


# ---- 一天的固定时间窗 ----
LUNCH_AT = 11 * 60 + 45      # 午饭
DINNER_AT = 18 * 60          # 晚饭
AFTERNOON_AT = 13 * 60 + 15  # 午饭后第一站


NIGHT_WORDS = ("夜市", "大排档", "夜宵", "深夜食堂", "烧烤街", "排档")


def is_night_food(poi):
    """夜市 / 大排档 / 夜宵：只适合晚间，不能当午饭。"""
    name = poi.get("name") or ""
    if any(w in name for w in NIGHT_WORDS):
        return True
    hours = poi.get("open_hours") or ""
    first = parse_hours(hours)
    if first and first[0] >= 15 * 60:
        return True
    return False


def _pick_meal(foods, at, latest, allow_night=True):
    """挑一个在目标时段确实营业的餐厅；都不营业就返回 None。

    allow_night=False 用于午饭：夜市大排档一律不参加。
    """
    ok = []
    for f in foods:
        if not allow_night and is_night_food(f):
            continue
        e = earliest(f)
        if e <= latest and (open_at(f, at) or e <= at):
            ok.append(f)
    if not ok:
        return None
    ok.sort(key=lambda f: abs(earliest(f) - at))
    return ok[0]


# ---- 住宿锚定 & 餐饮就近 ----
MAX_HOTEL_KM = 12        # 景点离住宿超过这个距离，视为"每天来回跑"
MAX_MEAL_KM = 3.5        # 午饭/晚饭离当天路线的参考距离


def _centroid(spots):
    pts = [(p.get("lat"), p.get("lng")) for p in spots if p.get("lat") and p.get("lng")]
    if not pts:
        return None
    return (sum(x[0] for x in pts) / len(pts), sum(x[1] for x in pts) / len(pts))


def _km_pt(pt, poi):
    if not pt or not poi.get("lat"):
        return 999
    return _km({"lat": pt[0], "lng": pt[1]}, poi)


def _anchor_hotel(picked, cand, used, fixes):
    """景点必须围绕住宿：离酒店太远的换成近的，换不到就删。"""
    for p in picked:
        hotel = p.get("hotel")
        if not hotel or not p["spots"]:
            continue
        i = 0
        while i < len(p["spots"]):
            spot = p["spots"][i]
            km = _km(hotel, spot)
            if km <= MAX_HOTEL_KM:
                i += 1
                continue
            pool = [x for x in cand if x["type"] == "attraction" and x["id"] not in used]
            pool = [x for x in pool if _km(hotel, x) <= MAX_HOTEL_KM]
            pool.sort(key=lambda x: _km(hotel, x))
            if pool:
                new = pool[0]
                fixes.append("第 %d 天「%s」离住宿 %.0f 公里，换成近的「%s」"
                             % (p["day"], spot["name"], km, new["name"]))
                p["spots"][i] = new
                used.add(new["id"])
                i += 1
            else:
                fixes.append("第 %d 天「%s」离住宿 %.0f 公里且没有更近的替代，已删除"
                             % (p["day"], spot["name"], km))
                p["spots"].pop(i)


def _anchor_meals(picked, cand, used, fixes):
    """午饭跟着上午路线走、晚饭跟着下午路线走，别让人跨城去吃一顿。"""
    for p in picked:
        foods = p.get("foods") or []
        if not foods or not p["spots"]:
            continue
        mid = len(p["spots"]) // 2 or 1
        morning = _centroid(p["spots"][:mid])
        afternoon = _centroid(p["spots"][mid:]) or _centroid(p["spots"])

        def nearest_meal(ref, at, latest):
            pool = [x for x in cand if x["type"] == "food"]
            ok = [x for x in pool if open_at(x, at) or earliest(x) <= at]
            ok.sort(key=lambda x: _km_pt(ref, x))
            return ok[0] if ok else None

        for idx, ref in ((0, morning), (1, afternoon)):
            if idx >= len(foods) or not ref:
                continue
            cur = foods[idx]
            best = nearest_meal(ref, LUNCH_AT if idx == 0 else DINNER_AT,
                                13 * 60 + 30 if idx == 0 else 19 * 60 + 30)
            if not best or best["id"] == cur["id"]:
                continue
            if _km_pt(ref, cur) > MAX_MEAL_KM and _km_pt(ref, best) < _km_pt(ref, cur):
                if best["id"] in used:
                    continue
                fixes.append("第 %d 天%s离路线 %.0f 公里，换成更近的「%s」"
                             % (p["day"], "午饭" if idx == 0 else "晚饭",
                                _km_pt(ref, cur), best["name"]))
                used.discard(cur["id"])
                used.add(best["id"])
                foods[idx] = best


def _nn_order(spots, hotel=None):
    """顺路排序：从酒店（没有就从第一个点）出发，每次走最近的下一站。"""
    rest = list(spots)
    if not rest:
        return rest
    out = []
    if hotel:
        cur = hotel
        while rest:
            rest.sort(key=lambda x: _km(cur, x))
            cur = rest.pop(0)
            out.append(cur)
    else:
        cur = rest.pop(0)
        out.append(cur)
        while rest:
            rest.sort(key=lambda x: _km(cur, x))
            cur = rest.pop(0)
            out.append(cur)
    # 2-opt：含「回酒店」的总路程更短就交换（消除来回折返）
    if len(out) > 2 and out:
        def total(seq):
            pts = ([hotel] if hotel else []) + seq + ([hotel] if hotel else [])
            return sum(_km(a, b) for a, b in zip(pts, pts[1:]))
        improved = True
        while improved:
            improved = False
            for i in range(len(out) - 1):
                for j in range(i + 1, len(out)):
                    cand = out[:i] + list(reversed(out[i:j + 1])) + out[j + 1:]
                    if total(cand) + 1e-9 < total(out):
                        out = cand
                        improved = True
    return out


# ---------------- 时段配额（产品规则，见 docs/时段配额规则.md） ----------------
LUNCH_ANCHOR = (11 * 60 + 30, 13 * 60 + 30)   # 午餐锚点（有午餐时上午窗止 11:30）
DINNER_ANCHOR = (17 * 60 + 30, 19 * 60 + 30)  # 晚餐锚点（有晚餐时晚间窗起 19:30）
MORNING = (9 * 60, 12 * 60)                 # 上午：固定 1 个游览点
AFTERNOON = (13 * 60 + 30, 17 * 60 + 30)    # 下午：0—2 个
EVENING = (19 * 60, 21 * 60 + 30)           # 晚间：0—1 个
SLOT_MORNING, SLOT_AFTERNOON, SLOT_EVENING = "morning", "afternoon", "evening"


def _to_min_hhmm(v):
    try:
        h, m = str(v).split(":")
        return int(h) * 60 + int(m)
    except (ValueError, AttributeError):
        return 9 * 60


def slot_of_item(it, has_lunch=False, has_dinner=False):
    """按起止时间判断这条景点落在哪个窗；越窗返回 None（规则 R-QUOTA-00）。"""
    start = _to_min_hhmm(it.get("start") or it.get("start_time"))
    dur = int(it.get("duration_min") or it.get("duration_min") or 0)
    end = start + dur
    am_end = LUNCH_ANCHOR[0] if has_lunch else MORNING[1]
    ev_start = DINNER_ANCHOR[1] if has_dinner else EVENING[0]

    if MORNING[0] <= start and end <= am_end:
        return SLOT_MORNING
    if AFTERNOON[0] <= start and end <= AFTERNOON[1]:
        return SLOT_AFTERNOON
    if ev_start <= start and end <= EVENING[1]:
        return SLOT_EVENING
    return None


def quota_of(items):
    """统计各时段「游览类」数量；餐饮/住宿/交通不计，越窗单独计数。"""
    has_lunch = any(it.get("meal") == "lunch" for it in items)
    has_dinner = any(it.get("meal") == "dinner" for it in items)
    out = {SLOT_MORNING: 0, SLOT_AFTERNOON: 0, SLOT_EVENING: 0, "out": 0}
    for it in items:
        if it.get("type") not in ("attraction", "spot"):
            continue
        slot = slot_of_item(it, has_lunch, has_dinner)
        if slot is None:
            out["out"] += 1
        else:
            out[slot] += 1
    return out


def _schedule_day(spots, foods, hotel, day_index, days):
    """按时段配额排一天。

    上午 1 个 → 午饭 → 下午 0—2 个 → 晚饭 → 晚间 0—1 个 → 住宿。
    下午和晚间合计不超过 2 个；餐饮单独插入，不占景点名额。
    """
    spots = _nn_order(spots, hotel)[:3]
    items = []
    pool = list(foods)
    # 午饭：夜市/大排档不参加
    lunch = _pick_meal(pool, LUNCH_AT, 13 * 60 + 30, allow_night=False)
    if lunch:
        pool.remove(lunch)

    # 晚饭只选正经餐馆；夜市留给晚间窗口，不用它顶晚饭
    dinner = _pick_meal([f for f in pool if not is_night_food(f)], DINNER_AT, 19 * 60 + 30)
    if dinner:
        pool.remove(dinner)

    # 夜市单独排：只有晚间窗口（19:00—21:30），不占景点名额
    night = _pick_meal([f for f in pool if is_night_food(f)], 19 * 60 + 30, 21 * 60 + 30)
    if night:
        pool.remove(night)

    def put(poi, at, meal=None, end_limit=None):
        start = min(max(int(at), earliest(poi)), 21 * 60 + 30)
        stay = int(poi["stay_min"] or 60)
        if end_limit:
            room = int(end_limit) - start
            if room < 30:
                return None              # 窗口塞不下，交给调用方处理
            stay = min(stay, room)       # 压缩时长，保证不越窗
        entry = _entry(poi, start, meal)
        entry["duration_min"] = stay
        items.append(entry)
        return start + stay + BUFFER_MIN

    # 上午：固定 1 个（有午餐就 11:30 前结束）
    am_end = LUNCH_ANCHOR[0] if lunch else MORNING[1]
    t = MORNING[0]
    if spots:
        # 优先挑上午开门的；都开得晚就按原顺序试
        idx = next((i for i, x in enumerate(spots) if earliest(x) <= 10 * 60 + 30), 0)
        nxt = put(spots[idx], t, end_limit=am_end)
        if nxt is not None:
            spots.pop(idx)
            t = nxt

    # 午饭：接在上午景点之后
    if lunch:
        t = put(lunch, max(t, LUNCH_AT), "lunch")

    # 下午：最多 2 个
    t = max(t, AFTERNOON[0])
    left = 2
    while spots and left > 0 and t < AFTERNOON[1]:
        nxt = put(spots[0], t, end_limit=AFTERNOON[1])
        if nxt is None:
            break
        spots.pop(0)
        t = nxt
        left -= 1

    # 晚饭：接在下午之后
    if dinner:
        t = put(dinner, max(t, DINNER_AT), "dinner")

    # 晚间：有晚餐就 19:30 起，否则 19:00 起
    t = max(t, DINNER_ANCHOR[1] if dinner else EVENING[0])
    if night:
        t = put(night, t, "night")

    # 然后再放剩余景点（下午 + 晚间合计仍不超 2）
    while spots and left > 0 and t < EVENING[1]:
        nxt = put(spots[0], t, end_limit=EVENING[1])
        if nxt is None:
            break
        spots.pop(0)
        t = nxt
        left -= 1

    # 住宿
    if hotel and day_index < days:
        price, est = estimate_hotel_price(hotel)
        items.append({
            "type": "hotel", "name": hotel["name"], "start": _fmt(max(t, HOTEL_T)),
            "duration_min": 0, "cost": price, "poi_id": hotel["id"],
            "note": "住宿（价格为估算）" if est else "住宿",
            "area": hotel["area"], "tags": hotel["tags"], "note": "住宿",
        })
    return items


def _to_min(hhmm):
    try:
        h, m = str(hhmm).split(":")
        return int(h) * 60 + int(m)
    except (ValueError, AttributeError):
        return None


def _fix_food_clash(plan):
    """同一天里两顿餐饮挨着，就把后一顿推到晚饭时段；推不动就顺延后面的条目。"""
    fixes = []
    for day in plan:
        items = day["items"]
        i = 1
        while i < len(items):
            prev, cur = items[i - 1], items[i]
            if prev["type"] == "food" and cur["type"] == "food":
                prev_end = (_to_min(prev["start"]) or 0) + int(prev["duration_min"] or 0)
                want = max(DINNER_T, prev_end + 120)
                if want <= 21 * 60:
                    delta = want - (_to_min(cur["start"]) or 0)
                    if delta > 0:
                        for j in range(i, len(items)):
                            jt = _to_min(items[j]["start"])
                            if jt is not None:
                                items[j]["start"] = _fmt(min(jt + delta, 23 * 60))
                        fixes.append("第 %d 天两顿饭排在一起，把「%s」挪到 %s"
                                     % (day["day"], cur["name"], cur["start"]))
                else:
                    fixes.append("第 %d 天两顿饭排在一起且没空位，去掉了「%s」"
                                 % (day["day"], cur["name"]))
                    items.pop(i)
                    continue
            i += 1
    return plan, fixes

