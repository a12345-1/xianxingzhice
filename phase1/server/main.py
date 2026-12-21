# -*- coding: utf-8 -*-
"""闲行智策 v1（单人 MVP）· API

严格按 docs/接口数据字段说明.md 输出：
- POST /api/trips/generate
- PATCH /api/trips/{trip_id}/items/{item_id}
- POST /api/trips/{trip_id}/save
另外提供演示需要：GET 行程、景点详情、突发重规划、多轮补槽。
"""
import time
from contextlib import asynccontextmanager
from datetime import datetime

from starlette.exceptions import HTTPException as StarletteHTTPException
from fastapi import FastAPI, Request
from fastapi import Response, HTTPException
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import db, service, errors, groups
from . import amap
from . import llm
from .config import WEB_DIR, use_mock


@asynccontextmanager
async def lifespan(app):
    db.init()
    try:
        from . import seed_demo
        n = seed_demo.ensure_demo_trips()
        if n:
            print("[seed] 已预置 %d 条示例行程" % n)
    except Exception as e:                      # 预置失败不影响服务启动
        print("[seed] 预置失败：%s" % e)
    yield


app = FastAPI(title="闲行智策 API v1", version="1.0.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


@app.exception_handler(RequestValidationError)
async def _on_invalid(request, exc):
    """参数校验失败：翻译成人话，英文字段名只放进 field / hint。"""
    code, field, hint = errors.field_error(exc.errors())
    body, status = errors.error(code, field=field, hint=hint)
    return JSONResponse(status_code=status, content=body)


@app.exception_handler(StarletteHTTPException)
async def _on_http(request, exc):
    """统一成顶层结构：业务代码里 detail 是字典就摊平，否则包一层。"""
    detail = exc.detail
    if isinstance(detail, dict) and detail.get("code"):
        body, status = errors.error(
            detail["code"],
            message=detail.get("message"),
            hint=detail.get("hint"),
            field=detail.get("field"),
            retryable=detail.get("retryable"),
        )
        # 业务附加字段（建议清单、最低预算、可选城市…）原样带回，前端要用
        for k, v in detail.items():
            if k not in ("status", "code", "message", "hint", "field", "retryable"):
                body[k] = v
        return JSONResponse(status_code=exc.status_code, content=body)
    body, status = errors.error("SERVER_ERROR", message=str(detail) if exc.status_code < 500 else None,
                                hint="HTTP %d" % exc.status_code)
    return JSONResponse(status_code=exc.status_code, content=body)


@app.exception_handler(Exception)
async def _on_any(request, exc):
    body, status = errors.error("SERVER_ERROR", hint="%s: %s" % (type(exc).__name__, exc))
    return JSONResponse(status_code=status, content=body)


# ---------------------------------------------------------------- 请求体
class GenerateIn(BaseModel):
    raw_text: str = ""
    day_count: int = 2
    budget_limit: int | None = None      # 接口文档：int | null
    city: str | None = None              # 反问流程里用户选的城市，优先于文本解析
    force: bool = False                  # 预算不够时仍要生成
    days_from_ui: bool = False           # 用户手动改过天数控件，此时以控件为准
    start_date: str | None = None        # 出发日期 YYYY-MM-DD，空则取下个周六
    people: int | None = None            # 人数，手动填的优先于文本解析
    origin: str | None = None            # 出发城市，有值就生成跨城交通段
    profile: dict | None = None          # 个人偏好（口味/节奏/体力/想看/忌口）
    disliked: list[int] | None = None    # 不感兴趣的地点 id


class PatchIn(BaseModel):
    action: str = "update"
    patch: dict = {}


class RerouteIn(BaseModel):
    mode: str = "rain"          # rain | late
    item_id: str | None = None
    extra_min: int = 60


class ChatIn(BaseModel):
    raw_text: str = ""
    answers: dict = {}
    known: dict = {}          # 前端已经填好的字段，有值就不再反问


class CommandIn(BaseModel):
    text: str = ""


def _trip_id(trip_id: str) -> int:
    tid = db.trip_by_code(trip_id)
    if tid is None and str(trip_id).isdigit():
        tid = int(trip_id)
    if not tid or not db.trip_get(tid):
        raise HTTPException(404, detail={"status": "error", "code": "NOT_FOUND",
                                         "message": "这份行程已经不在了"})
    return tid


# ---------------------------------------------------------------- 生成
@app.post("/api/trips/generate")
def generate(body: GenerateIn):
    text = (body.raw_text or "").strip()
    if not text:
        raise HTTPException(400, detail={"status": "error", "code": "INVALID_INPUT",
                                         "message": "先说一句想去哪，比如「去杭州两天」",
                                         "hint": "raw_text 为空", "field": "raw_text",
                                         "retryable": False})
    if not (1 <= int(body.day_count) <= 15):
        raise HTTPException(400, detail={"status": "error", "code": "INVALID_INPUT",
                                         "message": "天数填得不对，要在 1 到 15 天之间",
                                         "hint": "day_count=%s，超出 [1,15]" % body.day_count,
                                         "field": "day_count", "retryable": False})

    t0 = time.perf_counter()
    try:
        data, timings = service.generate(text, int(body.day_count), body.budget_limit,
                                         city=(body.city or None), force=bool(body.force),
                                         days_from_ui=bool(body.days_from_ui),
                                         start_date=(body.start_date or None),
                                         people=(body.people or None),
                                         origin=(body.origin or None),
                                         profile_meta=(body.profile or None),
                                         disliked=(body.disliked or None))
    except service.BudgetTooLow as e:
        per_day = max(1, round(e.need_min / max(e.days, 1)))
        fit_days = max(1, min(e.days - 1, e.budget // per_day)) if e.days > 1 else 0
        suggestions = [f"把预算加到 ¥{e.need_min} 以上（当前 ¥{e.budget}）"]
        if fit_days:
            suggestions.append(f"把天数减到 {fit_days} 天左右")
        suggestions.append("换一个周边低成本目的地")
        raise HTTPException(400, detail={
            "status": "error", "code": "BUDGET_TOO_LOW",
            "message": f"{e.budget} 块玩 {e.days} 天不够，最少也要 {e.need_min}",
            "budget": e.budget, "days": e.days, "minimum": e.need_min,
            "suggestions": suggestions, "allow_force": True,
        })
    except service.UnknownCity:
        raise HTTPException(400, detail={
            "status": "error", "code": "UNKNOWN_CITY",
            "message": "没太看懂要去哪，可以直接说「去杭州两天」",
            "hint": "目前收录：" + "、".join(db.cities()),
            "supported": db.cities(),
        })
    except service.NoCityData as e:
        raise HTTPException(400, detail={
            "status": "error", "code": "NO_DATA",
            "message": f"{e.city} 还没有数据，换一个城市试试",
            "hint": "目前收录：" + "、".join(e.cities),
            "supported": e.cities,
        })
        raise HTTPException(500, detail={
            "code": "SERVER_ERROR",
            "message": "生成的时候出了点问题，再试一次",
            "hint": "%s: %s" % (type(e).__name__, str(e)[:180]),
            "retryable": True,
        })

    data["meta"]["elapsed_ms"] = int((time.perf_counter() - t0) * 1000)
    data["meta"]["elapsed_ms"] = int((time.perf_counter() - t0) * 1000)
    data["meta"]["agents"] = timings
    return data


# ---------------------------------------------------------------- 读
@app.get("/api/trips/{trip_id}")
def get_trip(trip_id: str):
    return service.spec_payload(_trip_id(trip_id))


# ---------------------------------------------------------------- 编辑
@app.patch("/api/trips/{trip_id}/items/{item_id}")
def patch_item(trip_id: str, item_id: str, body: PatchIn):
    tid = _trip_id(trip_id)
    if body.action == "replace":
        ok = service.replace_item(tid, item_id, (body.patch or {}).get("poi_id"))
    else:
        ok = service.apply_patch(tid, item_id, body.action, body.patch or {})
    if not ok:
        raise HTTPException(404, detail={"status": "error", "code": "NOT_FOUND",
                                         "message": "这条安排已经不在了"})
    if isinstance(ok, dict) and ok.get("ok") is False and ok.get("code"):
        raise HTTPException(400, detail={"code": ok["code"], "message": ok.get("message")})

    data = service.spec_payload(tid)
    data["item"] = service.spec_item(tid, item_id)
    data["moved"] = ok.get("moved", True) if isinstance(ok, dict) else True
    data["day_cost"] = next((d["day_cost"] for d in data["days"]
                             if any(i["item_id"] == item_id for i in d["items"])), 0)
    return data


# ---------------------------------------------------------------- 同行组
class GroupIn(BaseModel):
    title: str = ""
    city: str = ""
    days: int = 2
    budget: int | None = None
    leader_name: str = "组长"
    device: str | None = None
    code_len: int = 8          # 组码长度：6 / 8 / 10


class JoinIn(BaseModel):
    name: str = ""
    device: str | None = None
    prefs: dict | None = None


class PrefsIn(BaseModel):
    prefs: dict | None = None


class SubmitIn(BaseModel):
    device: str | None = None


class BuildMember(BaseModel):
    name: str = ""
    prefs: dict | None = None


class BuildIn(BaseModel):
    city: str = ""
    days: int = 3
    budget: int | None = None
    title: str = ""
    members: list[BuildMember] = []


@app.post("/api/groups/build")
def build_group(body: BuildIn):
    """一个人把所有成员和偏好录完，直接生成行程（不建组、不发组码）。"""
    if not body.city:
        raise HTTPException(400, detail={"code": "INVALID_INPUT",
                                         "message": "先选一个城市",
                                         "field": "city", "retryable": False})
    members = [{"name": (m.name or "同行者").strip(), "prefs": m.prefs or {}}
               for m in (body.members or [])]
    if not members:
        members = [{"name": "我", "prefs": {}}]

    merged = groups.merge_prefs({"members": members})
    kinds = "、".join(merged.get("spot_types") or [])
    tastes = "、".join(merged.get("tastes") or [])
    need_text = (
        "%s 同行 %d 人" % (body.city, merged["members"])
        + ("，想看" + kinds if kinds else "")
        + ("，口味偏" + tastes if tastes else "")
        + ("，少走路慢节奏" if merged.get("mobility") == "less_walk" or merged.get("pace") == "slow" else "")
    )
    group_meta = {
        "mode": "build",
        "merged": merged,
        "members": [m["name"] for m in members],
        "members_detail": members,
    }
    data, _timings = service.generate(
        need_text, int(body.days or 3), body.budget,
        city=body.city, people=merged["members"], start_date=None,
        days_from_ui=True, group_meta=group_meta,
    )
    data["meta"]["group"] = group_meta
    return {"ok": True, "trip_id": data["trip_id"], "merged": merged, "data": data}


@app.post("/api/groups")
def create_group(body: GroupIn):
    if not body.city:
        raise HTTPException(400, detail={"code": "INVALID_INPUT",
                                         "message": "先说去哪，才能建组",
                                         "field": "city", "retryable": False})
    return groups.create(body.title, body.city, body.days, body.budget,
                         body.leader_name, body.device, body.code_len)


@app.get("/api/groups/{code}")
def get_group(code: str, device: str = None):
    data = groups.detail(code, device)
    if not data:
        raise HTTPException(404, detail={"code": "NOT_FOUND", "message": "这个组不存在，检查一下组码"})
    return data


@app.post("/api/groups/{code}/join")
def join_group(code: str, body: JoinIn):
    r = groups.join(code, body.name, body.device, body.prefs)
    if r is None:
        raise HTTPException(404, detail={"code": "NOT_FOUND", "message": "这个组不存在，检查一下组码"})
    if isinstance(r, dict) and r.get("error"):
        raise HTTPException(400, detail={"code": "QUOTA_FULL", "message": r["error"]})
    return r


@app.patch("/api/groups/{code}/members/{member_id}")
def patch_member(code: str, member_id: int, body: PrefsIn):
    r = groups.update_prefs(code, member_id, body.prefs)
    if r is None:
        raise HTTPException(404, detail={"code": "NOT_FOUND", "message": "这个组不存在"})
    return r


@app.get("/api/groups/{code}/qr.png")
def group_qr(code: str, request: Request):
    png = groups.qr_png(code, str(request.base_url))
    if not png:
        raise HTTPException(500, detail={"code": "SERVER_ERROR", "message": "二维码这会儿生成不了"})
    return Response(content=png, media_type="image/png",
                    headers={"Cache-Control": "public, max-age=300"})


@app.post("/api/groups/{code}/submit")
def submit_group(code: str, body: SubmitIn):
    """组长确认：把所有人的偏好合成一份，直接生成行程。"""
    r = groups.submit(code, body.device)
    if r is None:
        raise HTTPException(404, detail={"code": "NOT_FOUND", "message": "这个组不存在"})
    if r.get("error"):
        return {"ok": False, "message": r["error"], "trip_code": r.get("trip_code")}

    info, merged = r["group"], r["merged"]
    kinds = "、".join(merged.get("spot_types") or [])
    tastes = "、".join(merged.get("tastes") or [])
    need_text = (
        "%s 多人同行 %d 人" % (info["city"], merged["members"])
        + ("，想看" + kinds if kinds else "")
        + ("，口味偏" + tastes if tastes else "")
        + ("，少走路慢节奏" if merged.get("mobility") == "less_walk" or merged.get("pace") == "slow" else "")
    )
    group_meta = {
        "mode": "collab",
        "code": code,
        "merged": merged,
        "members": [m["name"] for m in info["members"]],
        "members_detail": [{"name": m["name"], "prefs": m.get("prefs") or {}} for m in info["members"]],
    }
    data, timings = service.generate(
        need_text, int(info["days"] or 2), info["budget"],
        city=info["city"], people=merged["members"], start_date=None,
        days_from_ui=True, group_meta=group_meta,
    )
    groups.mark_submitted(code, data["trip_id"])
    data["meta"]["group"] = group_meta
    return {"ok": True, "trip_id": data["trip_id"], "merged": merged, "data": data}


# ---------------------------------------------------------------- 保存
@app.post("/api/trips/{trip_id}/save")
def save_trip(trip_id: str):
    tid = _trip_id(trip_id)
    stamp = datetime.now().astimezone().isoformat(timespec="seconds")
    db.trip_save(tid, stamp)
    return {"trip_id": trip_id, "saved_at": stamp, "status": "saved"}


@app.get("/api/trips")
def list_trips(limit: int = 50):
    import json as _json
    rows = db.trips_recent(limit)
    out = []
    for r in rows:
        need = {}
        try:
            need = _json.loads(r.get("need_json") or "{}")
        except Exception:
            need = {}
        grp = need.get("group") if isinstance(need, dict) else None
        is_group = bool(grp)
        group_members = (grp.get("members") or []) if isinstance(grp, dict) else []
        item = {
            "trip_id": r["code"], "title": r["title"], "city": r["city"],
            "days": r["days"], "start_date": r["start_date"],
            "people": r["people"] or 1, "total_cost": int(r["total_cost"] or 0),
            "budget_limit": r["budget_limit"], "status": r["status"] or "draft",
            "saved_at": r["saved_at"], "updated_at": r["saved_at"],
            "is_group": is_group,
            "group_members": group_members,
        }
        # 带一份消费明细，列表里能直接展开看钱花在哪
        try:
            spec = service.spec_payload(r["id"])
            if spec:
                b = spec["budget"]
                item["total_cost"] = b["total"]
                item["breakdown"] = {
                    "ticket": next((c["amount"] for c in b["categories"] if c["key"] == "ticket"), 0),
                    "food": next((c["amount"] for c in b["categories"] if c["key"] == "food"), 0),
                    "transport": next((c["amount"] for c in b["categories"] if c["key"] == "transport"), 0),
                    "hotel": next((c["amount"] for c in b["categories"] if c["key"] == "hotel"), 0),
                    "per_person": b["per_person"],
                }
        except Exception:
            pass
        out.append(item)
    return {"trips": out, "total_count": len(out)}


@app.post("/api/trips/{trip_id}/duplicate")
def duplicate_trip(trip_id: str):
    tid = _trip_id(trip_id)
    trip = db.trip_get(tid)
    start = (trip.get("start_date") or "").replace("-", "")

    def _code(new_id):
        return f"tr_{start}_{new_id:04d}"

    new_id = db.trip_clone(tid, _code)
    if not new_id:
        raise HTTPException(404, detail={"status": "error", "code": "NOT_FOUND",
                                         "message": "复制失败，行程不存在"})
    return {"trip_id": db.trip_get(new_id)["code"], "status": "draft"}


@app.delete("/api/trips/{trip_id}")
def delete_trip(trip_id: str):
    tid = _trip_id(trip_id)
    db.trip_delete(tid)
    return {"trip_id": trip_id, "status": "deleted"}


@app.get("/api/trips/{trip_id}/items/{item_id}/candidates")
def item_candidates(trip_id: str, item_id: str, q: str = None):
    tid = _trip_id(trip_id)
    return {"candidates": service.candidates(tid, item_id, q=(q or None))}


class AddItemIn(BaseModel):
    day_index: int
    poi_id: int


@app.post("/api/trips/{trip_id}/items")
def add_item(trip_id: str, body: AddItemIn):
    """加一个地点：同区域候选，加完重排当天时间。"""
    tid = _trip_id(trip_id)
    if not service.add_item(tid, int(body.day_index), int(body.poi_id)):
        raise HTTPException(400, detail={"status": "error", "code": "DUPLICATE_OR_MISSING",
                                         "message": "这个地点在这天已经存在，或数据不存在"})
    data = service.spec_payload(tid)
    return data


@app.get("/api/trips/{trip_id}/candidates")
def day_candidates(trip_id: str, day: int = 1, type: str = "attraction",
                   limit: int = 6, q: str = None):
    tid = _trip_id(trip_id)
    return {"candidates": service.day_candidates(tid, day, type, limit, q=(q or None))}


# ---------------------------------------------------------------- 景点详情
@app.get("/api/trips/{trip_id}/items/{item_id}")
def item_detail(trip_id: str, item_id: str):
    tid = _trip_id(trip_id)
    detail = service.item_detail(tid, item_id)
    if not detail:
        raise HTTPException(404, detail={"status": "error", "code": "NOT_FOUND",
                                         "message": "找不到这个地点"})
    return detail


# ---------------------------------------------------------------- 突发重规划
@app.post("/api/trips/{trip_id}/reroute")
def reroute(trip_id: str, body: RerouteIn):
    tid = _trip_id(trip_id)
    service.reroute(tid, body.mode, body.item_id, int(body.extra_min or 60))
    return service.spec_payload(tid)


# ---------------------------------------------------------------- 多轮补槽
@app.post("/api/chat")
def chat(body: ChatIn):
    return service.clarify(body.raw_text or "", body.answers or {}, body.known or {})


@app.post("/api/trips/{trip_id}/command")
def command(trip_id: str, body: CommandIn):
    """一句话改行程：模型理解 → 代码执行。"""
    tid = _trip_id(trip_id)
    if not (body.text or "").strip():
        raise HTTPException(400, detail={"status": "error", "code": "INVALID_INPUT",
                                         "message": "说说要改什么，例如「把第二天下午删掉」"})
    try:
        result = service.apply_command(tid, body.text)
    except service.NoModel:
        raise HTTPException(400, detail={
            "status": "error", "code": "NO_MODEL",
            "message": "没配模型 Key，一句话改行程用不了；可以先手动改条目",
        })
    data = service.spec_payload(tid)
    data["command"] = result
    return data


# ---------------------------------------------------------------- 城市数据
@app.get("/api/cities")
def list_cities():
    return {"cities": db.cities()}


@app.post("/api/cities/{city}/refresh")
def refresh_city(city: str):
    """联网从高德拉取该城市的 POI，写入本地库（source=amap）。"""
    if not amap.enabled():
        raise HTTPException(400, detail={
            "status": "error", "code": "NO_AMAP_KEY",
            "message": "还没配置高德 Key：在 phase1/.env 里加一行 AMAP_KEY=你的Key，然后重启服务",
        })
    try:
        rows = amap.search_city(city)
    except amap.AmapError as e:
        raise HTTPException(502, detail={"status": "error", "code": "AMAP_FAILED",
                                         "message": str(e)})
    if not rows:
        raise HTTPException(404, detail={"status": "error", "code": "NO_RESULT",
                                         "message": f"高德没有返回「{city}」的地点，换个城市名试试"})
    n = db.import_city(city, rows)
    return {"city": city, "imported": n, "source": "amap"}


# ---------------------------------------------------------------- 静态页
app.mount("/css", StaticFiles(directory=str(WEB_DIR / "css")), name="css")
app.mount("/js", StaticFiles(directory=str(WEB_DIR / "js")), name="js")
app.mount("/img", StaticFiles(directory=str(WEB_DIR / "img")), name="img")


@app.get("/")
def index():
    return FileResponse(str(WEB_DIR / "index.html"))


@app.get("/app.html")
def app_page():
    return FileResponse(str(WEB_DIR / "app.html"))


@app.get("/group.html")
def group_page():
    return FileResponse(str(WEB_DIR / "group.html"))


@app.get("/handbook.html")
def handbook_page():
    return FileResponse(str(WEB_DIR / "handbook.html"))


@app.get("/plan.html")
def plan_page():
    return FileResponse(str(WEB_DIR / "plan.html"))


@app.get("/budget.html")
def budget_page():
    return FileResponse(str(WEB_DIR / "budget.html"))


@app.get("/tips.html")
def tips_page():
    return FileResponse(str(WEB_DIR / "tips.html"))


@app.get("/saved.html")
def saved_page():
    return FileResponse(str(WEB_DIR / "saved.html"))


@app.get("/api/trips/{trip_id}/route")
def trip_route(trip_id: str, day: int = None):
    tid = _trip_id(trip_id)
    return service.route_payload(tid, day)


@app.get("/api/map/config")
def map_config():
    """前端地图初始化参数。JS API 的 Key 天生在浏览器里，靠域名白名单与安全密钥保护。"""
    from .config import AMAP_JS_KEY, AMAP_JS_SECRET
    return {
        "enabled": bool(AMAP_JS_KEY),
        "key": AMAP_JS_KEY,
        "security": AMAP_JS_SECRET,
        "reason": None if AMAP_JS_KEY else "NO_JS_KEY",
    }


@app.get("/api/trips/{trip_id}/map")
def trip_map(trip_id: str):
    tid = _trip_id(trip_id)
    return service.map_payload(tid)


@app.get("/api/trips/{trip_id}/day-map.png")
def trip_day_basemap(trip_id: str, lng: float, lat: float, zoom: int = 12,
                     w: int = 680, h: int = 268):
    """同源代理高德高清静态底图，供行程手册预览、PDF 打印和 2x PNG 长图导出无跨域绘制。"""
    _trip_id(trip_id)
    png = amap.static_basemap(lng, lat, zoom, w, h)
    if not png:
        return Response(status_code=204)
    return Response(
        content=png,
        media_type="image/png",
        headers={"Cache-Control": "public, max-age=1800"},
    )


@app.get("/api/health")
def health():
    with db.conn() as c:
        trips = len(c.execute("SELECT id FROM trips").fetchall())
    from .config import AMAP_KEY, AMAP_JS_KEY
    from .agents import qweather

    return {"ok": True, "mock": use_mock(), "poi": len(db.poi_list()), "trips": trips,
            "version": "v1-single",
        "commit": (__import__("os").environ.get("RENDER_GIT_COMMIT") or "")[:7], "cities": db.cities(),
            "model": llm.model_name() if (not use_mock() and llm.available()) else None,
            # 只报“有没有读到”，不暴露具体值，方便排查环境变量
            "keys": {
                "llm": bool(llm.available()),
                "amap": bool(AMAP_KEY),
                "qweather": qweather.available(),
                "amap_js": bool(AMAP_JS_KEY),
            }}

# ---------------------------------------------------------------- 偏好记忆
class ProfileIn(BaseModel):
    device: str = ""
    profile: dict | None = None


class DislikeIn(BaseModel):
    device: str = ""
    poi_id: int = 0
    name: str = ""


@app.post("/api/dislikes")
def add_dislike(body: DislikeIn):
    if not body.device or not body.poi_id:
        raise HTTPException(400, detail={"code": "INVALID_INPUT",
                                         "message": "缺少地点信息，刷新后重试", "retryable": False})
    db.dislike_add(body.device, body.poi_id, body.name)
    return {"ok": True, "poi_id": body.poi_id}


@app.get("/api/dislikes")
def list_dislikes(device: str = ""):
    return {"ok": True, "items": [{"poi_id": r["poi_id"], "name": r["name"]}
                                  for r in db.dislike_list(device)]}


@app.delete("/api/dislikes")
def remove_dislike(device: str = "", poi_id: int = 0):
    db.dislike_remove(device, poi_id)
    return {"ok": True}


@app.get("/api/poi/photo")
def poi_photo(name: str = "", city: str = "", poi_id: int = 0):
    """实景图：本地图片表 → 库缓存 → 高德 API（拿到写回缓存）。"""
    from . import amap as _amap
    from . import images as _images

    if poi_id:
        p = db.poi_by_id(poi_id)
        if p:
            name, city = name or p["name"], city or p["city"]

    # 1) 本地图片表优先（poi_images.csv）
    if name and city:
        local_url = _images.lookup(city, name)
        if local_url:
            return {"ok": True, "url": local_url, "source": "local"}

    # 2) 库缓存
    if poi_id:
        p = db.poi_by_id(poi_id)
        if p and p.get("photo"):
            return {"ok": True, "url": p["photo"], "cached": True, "source": "cache"}

    # 3) 高德 API
    url = _amap.photo_of(name, city) if (name and city) else None
    if url and poi_id:
        db.poi_set_photo(poi_id, url)
    return {"ok": bool(url), "url": url, "source": "amap" if url else None}


@app.get("/api/profile")
def get_profile(device: str = ""):
    row = db.profile_get(device)
    return {"ok": True, "device": device,
            "profile": (row or {}).get("profile") or None,
            "updated_at": (row or {}).get("updated_at")}


@app.put("/api/profile")
def put_profile(body: ProfileIn):
    if not body.device:
        raise HTTPException(400, detail={"code": "INVALID_INPUT",
                                         "message": "缺少设备编号，刷新页面再试",
                                         "retryable": False})
    db.profile_save(body.device, body.profile or {})
    return {"ok": True, "device": body.device}


@app.get("/api/profile/inferred")
def inferred_profile(device: str = ""):
    """从已保存行程里推断偏好（只作为参考，不覆盖你说的）。"""
    rows = db.trip_saved_recent(5)
    tastes, spot_types, names = {}, {}, []
    for r in rows:
        items = db.items_get(r["id"])
        names.append(r["id"])
        for it in items:
            if it["type"] == "food":
                tastes[it["name"]] = 1
            elif it["type"] in ("spot", "attraction"):
                for tag in (it.get("tags") or "").split(";"):
                    if tag:
                        spot_types[tag] = spot_types.get(tag, 0) + 1
    top_types = [t for t, _ in sorted(spot_types.items(), key=lambda kv: -kv[1])][:3]
    return {"ok": True, "sample_size": len(rows),
            "spot_types": top_types,
            "food_count": len(tastes)}
