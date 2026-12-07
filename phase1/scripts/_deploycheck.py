# -*- coding: utf-8 -*-
"""检查线上是否已部署偏好记忆版本。"""
import httpx

B = "https://xianxing-zhice.onrender.com"
c = httpx.Client(timeout=120)
print("首页", c.get(B + "/").status_code)
html = c.get(B + "/app.html").text
print("app.html 有 prefs 面板:", "data-stab=\"prefs\"" in html)
print("prefs.css:", c.get(B + "/css/prefs.css").status_code)
print("api/profile:", c.get(B + "/api/profile?device=probe").status_code)
