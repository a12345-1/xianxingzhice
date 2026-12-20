# -*- coding: utf-8 -*-
"""本地景点图片表：name,city,url。留空则回退到高德 API。"""
import csv
from pathlib import Path

CSV_PATH = Path(__file__).resolve().parent / "seed" / "poi_images.csv"

_CACHE = {"mtime": None, "map": {}}


def _norm(s):
    return "".join(str(s or "").split())


def load():
    """读取本地图片表（按文件 mtime 缓存）。返回 {(city, name): url}。"""
    try:
        m = CSV_PATH.stat().st_mtime
    except OSError:
        _CACHE["mtime"] = None
        _CACHE["map"] = {}
        return {}

    if _CACHE["mtime"] == m:
        return _CACHE["map"]

    out = {}
    try:
        with CSV_PATH.open(encoding="utf-8-sig", newline="") as f:
            for row in csv.DictReader(f):
                name = _norm(row.get("name"))
                city = (row.get("city") or "").strip()
                url = (row.get("url") or "").strip()
                if name and url:
                    out[(city, name)] = url
    except Exception:
        out = {}

    _CACHE["mtime"] = m
    _CACHE["map"] = out
    return out


def lookup(city, name):
    """按城市 + 名称查本地图片；名称做去空白匹配。"""
    table = load()
    if not table:
        return None
    key = ((city or "").strip(), _norm(name))
    url = table.get(key)
    if url and url.startswith("http://"):
        url = "https://" + url[len("http://"):]
    return url


def count():
    return len(load())
