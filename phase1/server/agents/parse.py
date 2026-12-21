# -*- coding: utf-8 -*-
"""① 需求解析：自然语言 → 结构化需求。

有模型就用模型，没有就用关键词规则；两条路输出同一个 schema，
前端不需要区分（need["source"] 里会标 local / llm）。
"""
import re
from datetime import date, timedelta

from .. import llm

CITIES = ['长沙', '西安', '成都', '重庆', '杭州', '武汉', '广州', '深圳', '南京', '苏州', '厦门', '青岛', '大理', '丽江', '北京', '上海', '张家界', '凤凰', '三亚', '丹东', '乐山', '兰州', '兴义', '北海', '哈尔滨', '大连', '天水', '天津', '太原', '巍山', '建水', '开封', '张掖', '扬州', '昆明', '景德镇', '柳州', '桂林', '沈阳', '泉州', '洛阳', '淄博', '漳州', '潮州', '绍兴', '西宁', '西昌', '贵阳', '赣州', '郴州', '镇江', '镇远', '阆中', '集安']

INTEREST_WORDS = {
    "自然": ["自然", "风景", "公园", "山", "江", "湖", "湿地"],
    "美食": ["吃", "美食", "小吃", "夜宵", "奶茶", "湘菜"],
    "拍照": ["拍照", "出片", "打卡", "艺术", "文艺"],
    "人文": ["人文", "历史", "博物馆", "书院", "故居", "古镇"],
    "夜景": ["夜景", "夜游", "灯"],
    "购物": ["购物", "逛街", "商场", "买"],
    "亲子": ["亲子", "带娃", "小孩", "老人"],
}

AVOID_WORDS = {
    "爬山": ["爬山", "登山", "爬不动"],
    "人多": ["人多", "拥挤", "排队"],
    "早起": ["早起", "不想早"],
    "长距离步行": ["走不动", "太远", "脚"],
    "商业化": ["商业化", "网红店", "宰客"],
}

NUM = {"一": 1, "两": 2, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7}

SYSTEM = """你是旅行需求解析器。用户用一句话描述出行计划，你抽取结构化字段。
规则：
1. 只输出 JSON，不要解释；
2. 没说的一律填 null，不要编造；
3. days 没说默认 2；budget 说"不贵/便宜"填 low，"随便"填 null，具体金额填数字；
4. interests 只能从 [自然,美食,拍照,人文,夜景,购物,亲子] 里选，最多 3 个；
5. avoid 只能从 [爬山,人多,早起,长距离步行,商业化] 里选；
6. pace 只能是 slow / normal / fast。
输出：{"city":"","days":2,"start_date":null,"budget":null,"pace":"normal",
"interests":[],"avoid":[],"companions":1,"confidence":0.0}"""


def _explicit(text: str) -> dict:
    """文本里**明确写出来**的数字：天、预算、人数。

    模型有时会把「5天4晚」读成 3 天，或者漏掉预算；只要文本里有明确数字，
    就以文本为准，覆盖模型结果。
    """
    out = {}
    if re.search(r"\d{1,2}\s*(天|晚|日)|[一二两三四五六七八九十]{1,2}\s*(天|晚)", text) \
            or "周末" in text:
        out["days"] = _days(text)
    if re.search(r"预算|(\d{2,5})\s*(元|块)|[一二三四五六七八九十]{1,3}\s*[千百]|\d+\s*[kK]", text):
        b = _budget(text)
        if b is not None:
            out["budget"] = b
    if re.search(r"\d{1,2}\s*个?人|[一二两三四五]\s*个?人|独自|一个人|一家三口|情侣|闺蜜", text):
        out["companions"] = _people(text)
    return out


def parse_need(text: str, profile: dict = None) -> dict:
    text = (text or "").strip()
    out = llm.complete_json(SYSTEM, text)
    if out and isinstance(out, dict) and out.get("city") is not None:
        need = _normalize(out, text)
        need.update(_explicit(text))      # 文本里写明的数字优先
        need["source"] = "llm"
        return need

    need = _heuristic(text)
    need["source"] = "local"
    return need


def _normalize(d: dict, raw: str) -> dict:
    city = d.get("city") or _city(raw)
    return {
        "city": city,
        "city_explicit": any(c in raw for c in CITIES) or city in CITIES,
        "city_unknown": city == UNKNOWN,
        "days": int(d.get("days") or _days(raw)),
        "start_date": d.get("start_date") or _next_weekend(),
        "budget": d.get("budget") if d.get("budget") is not None else _budget(raw),
        "pace": d.get("pace") if d.get("pace") in ("slow", "normal", "fast") else "normal",
        "interests": [x for x in (d.get("interests") or []) if x in INTEREST_WORDS][:3],
        "avoid": [x for x in (d.get("avoid") or []) if x in AVOID_WORDS],
        "companions": int(d.get("companions") or _people(raw)),
        "raw": raw,
    }


UNKNOWN = "__unknown__"

# “去霍格沃茨玩两天”这类：去 + 2~5 个汉字
_PLACE = re.compile(r"去\s*([\u4e00-\u9fff]{2,5}?)(?=玩|游|逛|旅|度|一|两|三|四|五|六|七|天|日|，|,|\s|$)")
# “霍格沃茨2天”“三亚玩三天”这类：地名直接跟天数/动词（没有“去”字）
_PLACE_DAYS = re.compile(r"([\u4e00-\u9fff]{2,6}?)(?=\d\s*[天日]|[天日]|玩|游|旅|度)")

# 这些不是地名，出现在上面两个模式里要忽略
_NOT_PLACE = ("周末", "春节", "国庆", "五一", "中秋", "清明", "端午", "寒假", "暑假",
              "假期", "明天", "后天", "下周", "这周", "今天", "我们", "自己", "一个人",
              "两个人", "家人", "朋友", "同学", "预算", "便宜", "附近", "周边", "国内",
              "国外", "省内", "出发", "来回", "往返")


def _looks_like_place(name: str) -> bool:
    if not name or name in _NOT_PLACE:
        return False
    if any(w in name for w in _NOT_PLACE):
        return False
    if re.fullmatch(r"[一二三四五六七八九十两几天日玩游逛旅行度假]+", name):
        return False
    return True


def _city(text: str) -> str:
    for c in CITIES:
        if c in text:
            return c
    m = _PLACE.search(text)
    if m and _looks_like_place(m.group(1)):
        return UNKNOWN
    m = _PLACE_DAYS.search(text)
    if m and _looks_like_place(m.group(1)):
        return UNKNOWN
    return "长沙"


def _next_weekend() -> str:
    today = date.today()
    delta = (5 - today.weekday()) % 7      # 下个周六
    return (today + timedelta(days=delta)).isoformat()


CN_NUM = {"一": 1, "两": 2, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6,
          "七": 7, "八": 8, "九": 9, "十": 10, "十一": 11, "十二": 12,
          "十三": 13, "十四": 14, "十五": 15}


def _num(s):
    s = (s or "").strip()
    if s.isdigit():
        return int(s)
    return CN_NUM.get(s)


def _days(text: str) -> int:
    """天数：支持「5天」「五天」「5天4晚」「四晚」「3日游」。"""
    m = re.search(r"(\d{1,2}|[一二两三四五六七八九十]{1,2})\s*天", text)
    if m and _num(m.group(1)):
        return max(1, min(_num(m.group(1)), 15))
    m = re.search(r"(\d{1,2}|[一二两三四五六七八九十]{1,2})\s*(晚|夜)", text)
    if m and _num(m.group(1)):           # 只说了几晚：天数 = 晚数 + 1
        return max(1, min(_num(m.group(1)) + 1, 15))
    m = re.search(r"(\d{1,2})\s*(日|天)\s*游", text)
    if m and _num(m.group(1)):
        return max(1, min(_num(m.group(1)), 15))
    if "周末" in text:
        return 2
    if "小长假" in text:
        return 3
    if "一天" in text or "一日" in text:
        return 1
    return 2


def _budget(text: str):
    """预算：支持「预算 3000」「预算三千」「三千块」「1.5k」「不贵」。"""
    m = re.search(r"预算\s*([0-9]{2,5})", text)
    if m:
        return int(m.group(1))
    m = re.search(r"([0-9]{2,5})\s*(元|块|块钱)", text)
    if m:
        return int(m.group(1))
    m = re.search(r"([一二三四五六七八九十]{1,3})\s*(千|百)", text)
    if m:
        base = _num(m.group(1)) or 0
        val = base * (1000 if m.group(2) == "千" else 100)
        if val >= 100:
            return val
    m = re.search(r"(\d+(?:\.\d+)?)\s*[kK]", text)
    if m:
        return int(float(m.group(1)) * 1000)
    if any(w in text for w in ("不贵", "便宜", "省钱", "预算有限")):
        return "low"
    return None


def _people(text: str) -> int:
    # “我和一个朋友”=2、“我们三个”=3 这类口语说法先处理
    m = re.search(r"我们\s*([0-9]|[一二三四五六七八九十])\s*(个|个人)", text)
    if m:
        v = int(m.group(1)) if m.group(1).isdigit() else CN_NUM.get(m.group(1))
        if v:
            return max(1, v)
    if re.search(r"我和.{0,4}(朋友|同学|对象|男友|女友|老公|老婆|家人)", text):
        return 2
    if "我们" in text and not re.search(r"[0-9一二三四五六七八九十]\s*个?人", text):
        return 2
    m = re.search(r"(\d{1,2}|[一二两三四五])\s*个?人", text)
    if m and _num(m.group(1)):
        return _num(m.group(1))
    if "一家三口" in text:
        return 3
    if "独自" in text or "一个人" in text or "自己" in text:
        return 1
    if any(w in text for w in ("和朋友", "闺蜜", "情侣", "对象", "两个人")):
        return 2
    return 1


def _heuristic(text: str) -> dict:
    city = _city(text)
    need = {
        "city": city,
        "city_explicit": any(c in text for c in CITIES),
        "city_unknown": city == UNKNOWN,
        "days": _days(text),
        "start_date": _next_weekend(),
        "budget": _budget(text),
        "pace": "normal",
        "interests": [],
        "avoid": [],
        "companions": _people(text),
        "raw": text,
    }

    # 节奏
    if any(w in text for w in ("慢", "悠闲", "轻松", "躺平", "不赶")):
        need["pace"] = "slow"
    elif any(w in text for w in ("特种兵", "暴走", "紧凑", "多逛", "打卡多")):
        need["pace"] = "fast"

    # 兴趣
    for tag, words in INTEREST_WORDS.items():
        if any(w in text for w in words):
            need["interests"].append(tag)
    need["interests"] = need["interests"][:3]

    # 避雷
    for tag, words in AVOID_WORDS.items():
        if any(w in text for w in words):
            need["avoid"].append(tag)

    return need
