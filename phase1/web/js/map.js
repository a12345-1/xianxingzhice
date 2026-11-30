/* 高德 JS 地图：可缩放拖动、点标记看详情、切天自动飞到当天路线
   没有 JS Key 时自动回退到静态图（plan.js 负责兜底） */
(function () {
  const COLOR = { attraction: "#2E7D32", food: "#F29D00", hotel: "#7B61FF", transport: "#2B4A8B" };
  const LABEL = { spot: "游玩", food: "用餐", hotel: "住宿", transport: "交通" };

  let map = null;
  let markers = [];
  let line = null;
  let points = [];
  let currentDay = null;
  let info = null;

  function pickPoints() {
    if (currentDay == null) return points;
    return points.filter((p) => p.day === currentDay);
  }

  async function ensureSDK(key, security) {
    if (window.AMap) return;
    if (security) window._AMapSecurityConfig = { securityJsCode: security };
    await new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = `https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(key)}`;
      s.onload = resolve;
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }

  function clear() {
    markers.forEach((m) => map.remove(m));
    markers = [];
    if (line) { map.remove(line); line = null; }
    if (info) { info.close(); info = null; }
  }

  function draw() {
    clear();
    const list = pickPoints();
    if (!list.length) return;

    const path = list.map((p) => [p.lng, p.lat]);

    list.forEach((p, i) => {
      const color = COLOR[p.type] || "#2E7D32";
      const marker = new window.AMap.Marker({
        position: [p.lng, p.lat],
        offset: new window.AMap.Pixel(-13, -13),
        content: `<div style="background:${color};color:#fff;width:26px;height:26px;border-radius:50%;
                   display:flex;align-items:center;justify-content:center;font-size:12px;
                   box-shadow:0 2px 6px rgba(0,0,0,.25);border:2px solid #fff">${i + 1}</div>`,
      });
      marker.on("click", () => {
        if (info) info.close();
        info = new window.AMap.InfoWindow({
          content: `<div style="font-size:13px;line-height:1.7">
            <b>${p.name}</b><br/>
            <span style="color:#6b7485">${LABEL[p.type] || p.type} · 第 ${p.day} 天${p.time ? " · " + p.time : ""}</span>
            ${p.memo ? `<br/><span style="color:#6b7485">${p.memo}</span>` : ""}
          </div>`,
          offset: new window.AMap.Pixel(0, -18),
        });
        info.open(map, [p.lng, p.lat]);
      });
      markers.push(marker);
      map.add(marker);
    });

    if (path.length > 1) {
      line = new window.AMap.Polyline({
        path,
        strokeColor: "#2B4A8B",
        strokeWeight: 4,
        strokeOpacity: 0.75,
        showDir: true,
      });
      map.add(line);
    }

    map.setFitView(markers, false, [60, 60, 60, 60]);
  }

  window.XXMap = {
    async init(el, opts) {
      await ensureSDK(opts.key, opts.security);
      points = opts.points || [];
      map = new window.AMap.Map(el, {
        zoom: 12,
        viewMode: "2D",
        resizeEnable: true,
        center: points.length ? [points[0].lng, points[0].lat] : [120.15, 30.28],
      });
      draw();
    },
    focusDay(day) {
      if (!map) return;
      currentDay = day;
      draw();
    },
    hasDay(day) {
      return points.some((p) => p.day === day);
    },
    destroy() {
      if (map) { map.destroy(); map = null; markers = []; line = null; info = null; }
    },
  };
})();
