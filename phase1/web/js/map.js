/* 高德 JS 地图：可缩放拖动、点标记看详情、切天自动飞到当天路线
   没有 JS Key 时自动回退到静态图（plan.js 负责兜底） */
(function () {
  const COLOR = { attraction: "#34C759", spot: "#34C759", food: "#FF9500", hotel: "#AF52DE", transport: "#007AFF" };
  const LABEL = { spot: "游玩", attraction: "游玩", food: "用餐", hotel: "住宿", transport: "交通" };

  let map = null;
  let markers = [];
  let lines = [];
  let segments = [];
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
    lines.forEach((l) => map.remove(l));
    lines = [];
    if (info) { info.close(); info = null; }
  }

  function draw() {
    clear();
    const list = pickPoints();
    if (!list.length) return;

    const path = list.map((p) => [p.lng, p.lat]);

    list.forEach((p, i) => {
      const color = COLOR[p.type] || "#007AFF";
      const marker = new window.AMap.Marker({
        position: [p.lng, p.lat],
        offset: new window.AMap.Pixel(-14, -14),
        content: `<div style="background:${color};color:#fff;width:28px;height:28px;border-radius:50%;
                   display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;
                   box-shadow:0 3px 10px rgba(0,0,0,.22);border:2.5px solid #fff">${i + 1}</div>`,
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

    const segs = (currentDay == null ? segments : segments.filter((s2) => s2.day === currentDay));
    if (segs.length) {
      segs.forEach((seg) => {
        if (!seg.path || seg.path.length < 2) return;
        const pl = new window.AMap.Polyline({
          path: seg.path,
          strokeColor: seg.mode === "walk" ? "#5AC8FA" : "#007AFF",
          strokeWeight: seg.mode === "walk" ? 3.5 : 5,
          strokeOpacity: 0.88,
          lineJoin: "round",
          lineCap: "round",
          showDir: true,
        });
        lines.push(pl);
        map.add(pl);
      });
    } else if (path.length > 1) {
      const pl = new window.AMap.Polyline({
        path,
        strokeColor: "#007AFF",
        strokeWeight: 5,
        strokeOpacity: 0.85,
        lineJoin: "round",
        lineCap: "round",
        showDir: true,
      });
      lines.push(pl);
      map.add(pl);
    }

    map.setFitView(markers, false, [60, 60, 60, 60]);
  }

  /* ---------- 离线/无高德 Key 时的旗舰级矢量路线沙盘（基于真实经纬度自动绘线） ---------- */
  let vecHost = null;
  let vecCity = "";
  let vecSelectedIdx = -1;
  let vecLastDay = 1;

  const VEC_COLOR = {
    attraction: "#0F766E",
    spot: "#0F766E",
    food: "#D97706",
    hotel: "#4F46E5",
    transport: "#0369A1",
  };

  function escHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
  }

  function renderVector() {
    if (!vecHost) return;
    const list = pickPoints();
    const allCount = points.length;
    const dayLabel = currentDay == null ? `全程 · ${allCount} 站` : `第 ${currentDay} 天 · ${list.length} 站`;

    if (!list.length) {
      vecHost.innerHTML = `<div class="map-card vec-atlas-card"><div class="map-empty"><p class="muted">当天暂无带坐标的地点</p></div></div>`;
      return;
    }

    const W = 760;
    const H = 560;
    const padX = 96;
    const padY = 86;

    const lngs = list.map((p) => Number(p.lng));
    const lats = list.map((p) => Number(p.lat));
    let minLng = Math.min(...lngs);
    let maxLng = Math.max(...lngs);
    let minLat = Math.min(...lats);
    let maxLat = Math.max(...lats);
    if (maxLng - minLng < 0.006) { minLng -= 0.004; maxLng += 0.004; }
    if (maxLat - minLat < 0.006) { minLat -= 0.004; maxLat += 0.004; }

    const proj = list.map((p, i) => {
      const nx = (Number(p.lng) - minLng) / (maxLng - minLng);
      const ny = 1 - (Number(p.lat) - minLat) / (maxLat - minLat);
      return {
        ...p,
        idx: i,
        x: Math.round((padX + nx * (W - padX * 2)) * 10) / 10,
        y: Math.round((padY + ny * (H - padY * 2)) * 10) / 10,
      };
    });

    // 平滑二次贝塞尔路径串起每日真实经纬度动线
    let pathD = "";
    if (proj.length >= 2) {
      pathD = `M ${proj[0].x} ${proj[0].y}`;
      for (let i = 1; i < proj.length; i++) {
        const prev = proj[i - 1];
        const curr = proj[i];
        const mx = (prev.x + curr.x) / 2;
        const my = (prev.y + curr.y) / 2;
        const bend = ((i % 2 === 0 ? 1 : -1) * Math.min(22, Math.hypot(curr.x - prev.x, curr.y - prev.y) * 0.14));
        pathD += ` Q ${mx + bend * 0.4} ${my - bend} ${curr.x} ${curr.y}`;
      }
    }

    const pinsSvg = proj.map((p, i) => {
      const col = VEC_COLOR[p.type] || "#0F766E";
      const active = i === vecSelectedIdx;
      const labelAbove = p.y > H * 0.65 || (i % 2 === 1 && p.y > 110);
      const ly = labelAbove ? p.y - 22 : p.y + 30;
      const shortName = p.name.length > 10 ? p.name.slice(0, 9) + "…" : p.name;
      return `
        <g class="vec-pin ${active ? "is-active" : ""}" data-vec-idx="${i}" style="cursor:pointer">
          ${active ? `<circle cx="${p.x}" cy="${p.y}" r="22" fill="${col}" opacity="0.16"/>` : ""}
          <circle cx="${p.x}" cy="${p.y}" r="${active ? 15 : 13}" fill="${col}" stroke="#FFFFFF" stroke-width="2.5"/>
          <text x="${p.x}" y="${p.y + 4}" text-anchor="middle" fill="#FFFFFF" font-size="11" font-weight="700">${i + 1}</text>
          <g transform="translate(${p.x}, ${ly})">
            <rect x="${-(shortName.length * 6.2 + 12)}" y="-11" width="${shortName.length * 12.4 + 24}" height="22" rx="11" class="vec-label-bg"/>
            <text x="0" y="3.5" text-anchor="middle" class="vec-label-txt">${escHtml(shortName)}</text>
          </g>
        </g>`;
    }).join("");

    const sel = vecSelectedIdx >= 0 && proj[vecSelectedIdx] ? proj[vecSelectedIdx] : null;
    const centerCoord = `${((minLat + maxLat) / 2).toFixed(2)}°N · ${((minLng + maxLng) / 2).toFixed(2)}°E`;

    vecHost.innerHTML = `
      <div class="map-card vec-atlas-card">
        <div class="vec-atlas-top">
          <div class="vec-atlas-controls">
            <button type="button" class="vec-ctrl-btn ${currentDay != null ? "on" : ""}" id="vec-btn-day">当天路线</button>
            <button type="button" class="vec-ctrl-btn ${currentDay == null ? "on" : ""}" id="vec-btn-all">看全程</button>
            <span class="vec-atlas-stat" id="map-day-label">${escHtml(dayLabel)}</span>
          </div>
          <div class="vec-atlas-coord">${escHtml(vecCity ? vecCity + " · " : "")}${centerCoord}</div>
        </div>

        <svg class="vec-atlas-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="行程矢量路线沙盘">
          <defs>
            <pattern id="vecGrid" width="48" height="48" patternUnits="userSpaceOnUse">
              <path d="M 48 0 L 0 0 0 48" fill="none" class="vec-grid-line" stroke-width="0.7"/>
            </pattern>
          </defs>
          <rect width="${W}" height="${H}" fill="url(#vecGrid)"/>
          <!-- 东方淡墨等高线底纹 -->
          <ellipse cx="140" cy="120" rx="170" ry="95" class="vec-contour"/>
          <ellipse cx="140" cy="120" rx="115" ry="62" class="vec-contour"/>
          <ellipse cx="630" cy="445" rx="190" ry="108" class="vec-contour"/>
          <ellipse cx="630" cy="445" rx="125" ry="70" class="vec-contour"/>
          <!-- 指北针细线水印 -->
          <g transform="translate(706 72)" opacity="0.45">
            <circle cx="0" cy="0" r="16" fill="none" stroke="currentColor" stroke-width="1"/>
            <path d="M0 -11 L3.5 0 L0 -2.5 L-3.5 0 Z" fill="#0F766E"/>
            <text x="0" y="-21" text-anchor="middle" font-size="9" font-weight="600" fill="currentColor">N</text>
          </g>
          ${pathD ? `<path d="${pathD}" fill="none" stroke="rgba(15, 118, 110, 0.14)" stroke-width="9" stroke-linecap="round"/>` : ""}
          ${pathD ? `<path d="${pathD}" fill="none" stroke="#0F766E" stroke-width="2.4" stroke-dasharray="6 6" stroke-linecap="round" class="vec-route-line"/>` : ""}
          ${pinsSvg}
        </svg>

        ${sel ? `
          <div class="vec-info-card">
            <div class="vec-info-head">
              <strong>${sel.idx + 1}. ${escHtml(sel.name)}</strong>
              <span class="vec-info-tag">${escHtml(LABEL[sel.type] || sel.type)} · 第 ${sel.day} 天${sel.time ? " · " + escHtml(sel.time) : ""}</span>
            </div>
            ${sel.memo ? `<p class="vec-info-memo">${escHtml(sel.memo)}</p>` : ""}
          </div>
        ` : ""}

        <div class="vec-atlas-foot">
          <div class="vec-legend">
            <span><i style="background:#0F766E"></i>景点</span>
            <span><i style="background:#D97706"></i>餐饮</span>
            <span><i style="background:#4F46E5"></i>住宿</span>
          </div>
          <span class="vec-hint">矢量路线沙盘 · 配置高德 Key 可切真实底图</span>
        </div>
      </div>`;

    const btnAll = vecHost.querySelector("#vec-btn-all");
    const btnDay = vecHost.querySelector("#vec-btn-day");
    if (btnAll) btnAll.onclick = () => { currentDay = null; vecSelectedIdx = -1; renderVector(); };
    if (btnDay) btnDay.onclick = () => {
      currentDay = vecLastDay || (points.length ? points[0].day : 1);
      vecSelectedIdx = -1;
      renderVector();
    };
    vecHost.querySelectorAll("[data-vec-idx]").forEach((el) => {
      el.onclick = () => {
        vecSelectedIdx = Number(el.dataset.vecIdx);
        renderVector();
      };
    });
  }

  window.XXMap = {
    async init(el, opts) {
      vecHost = null;
      await ensureSDK(opts.key, opts.security);
      points = opts.points || [];
      segments = opts.segments || [];
      map = new window.AMap.Map(el, {
        zoom: 12,
        viewMode: "2D",
        resizeEnable: true,
        center: points.length ? [points[0].lng, points[0].lat] : [120.15, 30.28],
      });
      draw();
    },
    initVector(el, opts) {
      if (map) { map.destroy(); map = null; markers = []; lines = []; info = null; }
      vecHost = el;
      vecCity = (opts && opts.city) || "";
      points = (opts && opts.points) || [];
      currentDay = opts && opts.day != null ? opts.day : (points.length ? points[0].day : null);
      if (currentDay != null) vecLastDay = currentDay;
      vecSelectedIdx = -1;
      renderVector();
    },
    focusDay(day) {
      currentDay = day;
      if (day != null) vecLastDay = day;
      if (map) {
        draw();
      } else if (vecHost) {
        vecSelectedIdx = -1;
        renderVector();
      }
    },
    hasDay(day) {
      return points.some((p) => p.day === day);
    },
    destroy() {
      if (map) { map.destroy(); map = null; markers = []; lines = []; info = null; }
      vecHost = null;
    },
  };
})();
