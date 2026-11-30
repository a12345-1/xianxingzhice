# -*- coding: utf-8 -*-
"""和风天气（QWeather）真实预报接入。

设计要点：
1. 有 Key 且日期在可预报范围内 → 用真实预报（source=qweather）
2. 没有 Key / 超出范围 / 请求失败 → 自动回退到本地模板（source=template）
3. 城市 ID 与预报结果都做内存缓存，避免每次生成都打接口
"""
import time
from datetime import date, datetime

try:
    import httpx
except ImportError:          # 没装 httpx 时不影响主流程
    httpx = None

from ..config import QW_KEY, QW_HOST

# 新版：一个项目一个专属域名；老版：devapi / geoapi 两个公共域名
LEGACY_HOST = "https://devapi.qweather.com"
LEGACY_GEO = "https://geoapi.qweather.com"


def _host():
    return QW_HOST or LEGACY_HOST


def _geo_candidates():
    """城市查询的候选地址：新版是 <host>/geo/v2/city/lookup，老版是 geoapi 域名。"""
    if QW_HOST:
        return [QW_HOST + "/geo/v2/city/lookup"]
    return [LEGACY_GEO + "/v2/city/lookup"]

CACHE_TTL = 30 * 60          # 30 分钟
_geo_cache = {}              # city -> (ts, location_id)
_fc_cache = {}               # (city, horizon) -> (ts, {date: data})


def available() -> bool:
    return bool(QW_KEY) and httpx is not None


def _get(url, params):
    try:
        r = httpx.get(url, params=params, timeout=8)
        return r.json()
    except Exception:
        return None


def city_id(city: str):
    """城市名 -> 和风 LocationID（失败返回 None）。"""
    if not available() or not city:
        return None
    hit = _geo_cache.get(city)
    if hit and time.time() - hit[0] < CACHE_TTL:
        return hit[1]
    data = None
    for url in _geo_candidates():
        data = _get(url, {"location": city, "number": 1, "lang": "zh", "key": QW_KEY})
        if data and data.get("code") == "200" and data.get("location"):
            break
        data = None
    if not data or not data.get("location"):
        return None
    lid = data["location"][0]["id"]
    _geo_cache[city] = (time.time(), lid)
    return lid


def _daily(city: str, horizon: int):
    """取 7 天或 30 天预报，返回 {date_iso: {...}}。"""
    ck = (city, horizon)
    hit = _fc_cache.get(ck)
    if hit and time.time() - hit[0] < CACHE_TTL:
        return hit[1]

    lid = city_id(city)
    if not lid:
        return None
    data = _get("%s/v7/weather/%dd" % (_host(), horizon),
                {"location": lid, "key": QW_KEY})
    if not data or data.get("code") != "200" or not data.get("daily"):
        return None

    out = {}
    for d in data["daily"]:
        try:
            rain = int(d.get("pop") or d.get("precip") or 0)
        except (TypeError, ValueError):
            rain = 0
        try:
            tmax = int(d.get("tempMax"))
            tmin = int(d.get("tempMin"))
        except (TypeError, ValueError):
            continue
        out[d["fxDate"]] = {
            "text": d.get("textDay") or "多云",
            "low": tmin,
            "high": tmax,
            "rain": rain,
            "icon": d.get("iconDay"),
        }
    _fc_cache[ck] = (time.time(), out)
    return out


def for_date(city: str, day: date):
    """取某天的真实预报；拿不到返回 None（调用方回退模板）。"""
    if not available():
        return None
    today = date.today()
    gap = (day - today).days
    if gap < 0:
        return None
    horizon = 7 if gap <= 7 else 30 if gap <= 30 else None
    if not horizon:
        return None

    daily = _daily(city, horizon)
    if not daily:
        return None
    d = daily.get(day.isoformat())
    if not d:
        return None

    return {
        "text": d["text"],
        "low": d["low"],
        "high": d["high"],
        "rain": d["rain"],
        "indoor": d["rain"] >= 60 or d["high"] >= 33,
        "source": "qweather",
    }


def status() -> dict:
    """给健康检查用：是否接了真实天气。"""
    return {"qweather": available(), "host": _host(),
            "cache": len(_geo_cache) + len(_fc_cache)}
