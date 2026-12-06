# -*- coding: utf-8 -*-
"""同行组：建组、加入、各自偏好、组长提交后合并成一份需求。

设计要点：
1. 预算由组统一（组长建组时定），个人只填偏好
2. 偏好取「最保守」的那一档：有人走不动，就按走不动排
3. 忌口取并集，口味取票数前二
4. 只有组长能提交，提交后状态变 submitted
"""
import io
import json
import random
import string
from datetime import datetime

from . import db

CODE_CHARS = string.ascii_uppercase + string.digits
TASTE_TO_TAG = {"辣": "美食", "清淡": "美食", "甜": "美食", "海鲜": "美食", "素食": "美食"}
PACE_MAP = {"relaxed": "slow", "balanced": "normal", "packed": "fast"}
PACE_RANK = {"relaxed": 0, "balanced": 1, "packed": 2}


def _now():
    return datetime.now().isoformat(timespec="seconds")


CODE_POOL = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def new_code(n=8):
    """组码：字母 + 数字，大小写混合；去掉容易看混的 0/O/1/I/l/o。"""
    n = n if n in (6, 8, 10) else 8
    for _ in range(80):
        code = "".join(random.choice(CODE_POOL) for _ in range(n))
        # 至少各含一个字母和数字，避免全是字母不好念
        if not any(c.isdigit() for c in code) or not any(c.isalpha() for c in code):
            continue
        if not db.group_by_code(code):
            return code
    raise RuntimeError("生成组码失败")


def create(title, city, days, budget, leader_name, device=None, code_len=8):
    code = new_code(code_len)
    gid = db.group_create({
        "code": code, "title": title or (city + " 同行组"), "city": city,
        "days": int(days or 2), "budget": budget, "leader": leader_name or "组长",
        "status": "draft", "created_at": _now(), "leader_device": device,
    })
    mid = db.group_member_add(gid, leader_name or "组长", device, {})
    return detail(code)


def detail(code, device=None):
    g = db.group_by_code(code)
    if not g:
        return None
    members = db.group_members(g["id"])
    return {
        "code": g["code"], "title": g["title"], "city": g["city"],
        "days": g["days"], "budget": g["budget"], "leader": g["leader"],
        "status": g["status"], "trip_code": g["trip_code"],
        "created_at": g["created_at"],
        "members": [{
            "member_id": m["id"], "name": m["name"], "device": m["device"],
            "prefs": json.loads(m["prefs"] or "{}"), "joined_at": m["joined_at"],
            "is_leader": (m["device"] == g["leader_device"]) if g["leader_device"] else (m["name"] == g["leader"]),
        } for m in members],
        "me_is_leader": bool(device and g["leader_device"] == device),
    }


def join(code, name, device, prefs=None):
    g = db.group_by_code(code)
    if not g:
        return None
    if g["status"] != "draft":
        return {"error": "已经提交过了，不能再加入"}
    members = db.group_members(g["id"])
    if len(members) >= 6:
        return {"error": "这个组已经满 6 人了"}
    # 同设备重复加入：更新偏好而不是新增
    for m in members:
        if device and m["device"] == device:
            db.group_member_prefs(m["id"], prefs or {})
            return detail(code)
    db.group_member_add(g["id"], name or "同行者", device, prefs or {})
    return detail(code)


def update_prefs(code, member_id, prefs):
    g = db.group_by_code(code)
    if not g:
        return None
    db.group_member_prefs(member_id, prefs or {})
    return detail(code)


def merge_prefs(group):
    """把成员偏好合成一份需求：最保守的节奏 + 忌口并集 + 口味票数前二。"""
    members = group["members"]
    prefs = [m["prefs"] or {} for m in members]

    paces = [p.get("pace") for p in prefs if p.get("pace") in PACE_RANK]
    pace = min(paces, key=lambda x: PACE_RANK[x]) if paces else "balanced"

    mobility = "normal"
    for p in prefs:
        if p.get("mobility") in ("less_walk", "with_elder", "with_kid"):
            mobility = "less_walk"
            break

    avoid = []
    for p in prefs:
        raw_avoid = list(p.get("avoid_foods") or []) + list(p.get("avoid") or [])
        for a in raw_avoid:
            a = (a or "").strip()
            if a and a not in avoid:
                avoid.append(a)

    votes = {}
    for p in prefs:
        for t in p.get("tastes") or []:
            votes[t] = votes.get(t, 0) + 1
    tastes = [t for t, _ in sorted(votes.items(), key=lambda kv: -kv[1])][:2]

    # 风景类型（自然 / 夜景 / 人文 …）：取票数前二
    type_votes = {}
    for p in prefs:
        for t in p.get("spot_types") or []:
            type_votes[t] = type_votes.get(t, 0) + 1
    spot_types = [t for t, _ in sorted(type_votes.items(), key=lambda kv: -kv[1])][:2]

    return {
        "pace": PACE_MAP.get(pace, "normal"),
        "mobility": mobility,
        "avoid": avoid,
        "tastes": tastes,
        "spot_types": spot_types,
        "members": len(members),
        "names": [m["name"] for m in members],
    }


def submit(code, device=None):
    g = db.group_by_code(code)
    if not g:
        return None
    info = detail(code)
    if not info:
        return None
    if g["status"] == "submitted":
        return {"error": "这个组已经提交过了", "trip_code": g["trip_code"]}
    merged = merge_prefs(info)
    return {"group": info, "merged": merged}


def mark_submitted(code, trip_code):
    db.group_set_status(code, "submitted", trip_code)


def qr_png(code, base_url):
    """生成加入链接的二维码 PNG（没装 segno 就返回 None）。"""
    try:
        import segno
    except ImportError:
        return None
    url = "%s/group.html?code=%s" % (base_url.rstrip("/"), code)
    qr = segno.make(url, micro=False, error="m")
    buf = io.BytesIO()
    qr.save(buf, kind="png", scale=7, border=2, dark="#1d2433", light="#ffffff")
    return buf.getvalue()
