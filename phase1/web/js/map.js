/* 高德 JS 地图：可缩放拖动、点标记看详情、切天自动飞到当天路线
   没有 JS Key 时自动回退到静态图（plan.js 负责兜底） */
(function () {
  const COLOR = { attraction: "#34C759", spot: "#34C759", food: "#FF9500", hotel: "#AF52DE", transport: "#007AFF" };
  const LABEL = { spot: "游玩", attraction: "游玩", food: "用餐", hotel: "住宿", transport: "交通" };
  const TR_META = {
    walk:   { label: "步行", stroke: "#0F766E", dash: "4 5",   weight: 2.2 },
    bike:   { label: "骑行", stroke: "#059669", dash: "7 4",   weight: 2.4 },
    bus:    { label: "公交", stroke: "#0284C7", dash: "8 5",   weight: 2.6 },
    subway: { label: "地铁", stroke: "#4F46E5", dash: "",      weight: 2.8 },
    train:  { label: "地铁", stroke: "#4F46E5", dash: "",      weight: 2.8 },
    taxi:   { label: "打车", stroke: "#D97706", dash: "",      weight: 2.6 },
    drive:  { label: "自驾", stroke: "#B45309", dash: "10 4",  weight: 2.6 },
  };
  function trInfo(mode) {
    return TR_META[mode] || TR_META.bus;
  }

  let map = null;
  let markers = [];
  let lines = [];
  let segments = [];
  let points = [];
  let currentDay = null;
  let info = null;
  let onSelectCb = null;

  function amapMarkerUrl(p) {
    if (p && p.lng && p.lat) {
      return `https://uri.amap.com/marker?position=${encodeURIComponent(p.lng + "," + p.lat)}&name=${encodeURIComponent(p.name || "")}&src=WanderWise&coordinate=gaode&callnative=1`;
    }
    return `https://uri.amap.com/search?keyword=${encodeURIComponent((p && p.name) || "")}&src=WanderWise&callnative=1`;
  }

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
      const color = p.color || COLOR[p.type] || "#007AFF";
      const marker = new window.AMap.Marker({
        position: [p.lng, p.lat],
        offset: new window.AMap.Pixel(-14, -14),
        content: `<div style="background:${color};color:#fff;width:28px;height:28px;border-radius:50%;
                   display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;
                   box-shadow:0 3px 10px rgba(0,0,0,.22);border:2.5px solid #fff">${i + 1}</div>`,
      });
      marker.on("click", () => {
        if (info) info.close();
        const grpLine = (p.group_reasons && p.group_reasons.length)
          ? `<div style="margin-top:4px;color:#0F766E;font-size:12px;font-weight:600">✦ ${escHtml(p.group_reasons.join(" · "))}</div>`
          : "";
        info = new window.AMap.InfoWindow({
          content: `<div style="font-size:13px;line-height:1.65;min-width:170px;padding:2px 2px 0">
            <b style="color:#18181B">${escHtml(p.name)}</b><br/>
            <span style="color:#6b7485;font-size:12px">${escHtml(LABEL[p.type] || p.type)} · 第 ${p.day} 天${p.time ? " · " + escHtml(p.time) : ""}</span>
            ${grpLine}
            ${p.memo ? `<div style="color:#6b7485;font-size:12px;margin-top:2px">${escHtml(p.memo)}</div>` : ""}
            <div style="margin-top:8px;padding-top:6px;border-top:1px solid #eceae3;display:flex;gap:10px;align-items:center">
              <a href="${amapMarkerUrl(p)}" target="_blank" rel="noopener noreferrer"
                 style="color:#0F766E;font-size:12px;font-weight:600;text-decoration:none">高德地图查看详情 ↗</a>
            </div>
          </div>`,
          offset: new window.AMap.Pixel(0, -18),
        });
        info.open(map, [p.lng, p.lat]);
        if (typeof onSelectCb === "function") onSelectCb(p);
      });
      markers.push(marker);
      map.add(marker);
    });

    const segs = (currentDay == null ? segments : segments.filter((s2) => s2.day === currentDay));
    if (segs.length) {
      segs.forEach((seg, si) => {
        if (!seg.path || seg.path.length < 2) return;
        const meta = trInfo(seg.mode);
        const pl = new window.AMap.Polyline({
          path: seg.path,
          strokeColor: meta.stroke,
          strokeWeight: seg.mode === "walk" ? 3.5 : 5,
          strokeOpacity: 0.88,
          strokeStyle: meta.dash ? "dashed" : "solid",
          lineJoin: "round",
          lineCap: "round",
          showDir: true,
          zIndex: 300 + (segs.length - si),
        });
        lines.push(pl);
        map.add(pl);

        // 在路线中点标注交通方式与耗时胶囊
        const midPt = seg.path[Math.floor(seg.path.length / 2)];
        const txt = `${meta.label}${seg.from_prev_min ? " " + seg.from_prev_min + "分" : ""}`;
        if (midPt && txt) {
          const badge = new window.AMap.Marker({
            position: midPt,
            offset: new window.AMap.Pixel(-28, -11),
            zIndex: 110,
            content: `<div style="background:rgba(255,255,255,0.95);color:${meta.stroke};border:1px solid ${meta.stroke}55;
                       border-radius:999px;padding:2px 8px;font-size:11px;font-weight:600;white-space:nowrap;
                       box-shadow:0 2px 8px rgba(15,23,42,.12)">${txt}</div>`,
          });
          markers.push(badge);
          map.add(badge);
        }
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
  let vecSelectedLeg = -1;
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

    // 逐段绘制两点间贝塞尔曲线 + 方向箭头 + 段中交通方式胶囊（仅连接同一天的相邻站点）
    const legs = [];
    for (let i = 1; i < proj.length; i++) {
      const prev = proj[i - 1];
      const curr = proj[i];
      if (prev.day !== curr.day) continue;
      const dx = curr.x - prev.x;
      const dy = curr.y - prev.y;
      const distPx = Math.hypot(dx, dy);
      const mx = (prev.x + curr.x) / 2;
      const my = (prev.y + curr.y) / 2;
      const bend = ((i % 2 === 0 ? 1 : -1) * Math.min(26, distPx * 0.16));
      const cpx = mx + bend * 0.4;
      const cpy = my - bend;
      // 二次贝塞尔 t=0.5 处的真实中点与切线角
      const bx = 0.25 * prev.x + 0.5 * cpx + 0.25 * curr.x;
      const by = 0.25 * prev.y + 0.5 * cpy + 0.25 * curr.y;
      const ang = Math.atan2(curr.y - prev.y, curr.x - prev.x) * (180 / Math.PI);
      const tr = curr.transport || {};
      const mode = tr.mode || "bus";
      const meta = trInfo(mode);
      const mins = Number(tr.from_prev_min || 0);
      const km = Number(tr.distance_km || 0);
      const fare = Number(tr.fare || 0);
      const pillTxt = `${meta.label}${mins > 0 ? " " + mins + "分" : ""}`;
      legs.push({
        idx: legs.length,
        from: prev,
        to: curr,
        d: `M ${prev.x} ${prev.y} Q ${cpx.toFixed(1)} ${cpy.toFixed(1)} ${curr.x} ${curr.y}`,
        bx, by, ang, distPx,
        mode, meta, mins, km, fare,
        custom: !!tr.custom,
        pillTxt,
      });
    }

    const legsLineSvg = legs.map((lg) => `
      <g class="vec-leg-line">
        <path d="${lg.d}" fill="none" stroke="${lg.meta.stroke}" stroke-opacity="0.14" stroke-width="8" stroke-linecap="round"/>
        <path d="${lg.d}" fill="none" stroke="${lg.meta.stroke}" stroke-width="${lg.meta.weight}" ${lg.meta.dash ? `stroke-dasharray="${lg.meta.dash}"` : ""} stroke-linecap="round" class="vec-route-line"/>
      </g>`).join("");

    // 避免相邻交通徽章彼此重叠：若两个徽章距离太近，轻微上下错位
    const placedBadges = [];
    const legsBadgeSvg = legs.map((lg) => {
      if (lg.distPx < 36) return "";
      let tx = lg.bx;
      let ty = lg.by;
      for (const pb of placedBadges) {
        if (Math.hypot(tx - pb.x, ty - pb.y) < 34) {
          ty += (ty >= pb.y ? 20 : -20);
        }
      }
      placedBadges.push({ x: tx, y: ty });
      const active = lg.idx === vecSelectedLeg;
      const w = Math.max(54, lg.pillTxt.length * 7.6 + 18);
      return `
        <g class="vec-leg-badge ${active ? "is-active" : ""}" data-vec-leg="${lg.idx}" transform="translate(${tx.toFixed(1)}, ${ty.toFixed(1)})" style="cursor:pointer">
          <rect x="${(-w / 2).toFixed(1)}" y="-10.5" width="${w.toFixed(1)}" height="21" rx="10.5" class="vec-leg-pill-bg" stroke="${lg.meta.stroke}" stroke-opacity="${active ? "0.95" : "0.45"}" stroke-width="${active ? "1.6" : "1"}"/>
          <text x="0" y="3.5" text-anchor="middle" fill="${lg.meta.stroke}" class="vec-leg-pill-txt">${escHtml(lg.pillTxt)}</text>
        </g>`;
    }).join("");

    const pinsSvg = proj.map((p, i) => {
      const col = p.color || VEC_COLOR[p.type] || "#0F766E";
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
    const selLeg = vecSelectedLeg >= 0 && legs[vecSelectedLeg] ? legs[vecSelectedLeg] : null;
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
          ${legsLineSvg}
          ${pinsSvg}
          ${legsBadgeSvg}
        </svg>

        ${selLeg ? `
          <div class="vec-info-card">
            <div class="vec-info-head">
              <strong>${escHtml(selLeg.from.name)} → ${escHtml(selLeg.to.name)}</strong>
              <span class="vec-info-tag" style="color:${selLeg.meta.stroke}">${escHtml(selLeg.meta.label)}${selLeg.custom ? "（已改）" : ""}</span>
            </div>
            <p class="vec-info-memo">${selLeg.km ? `约 ${selLeg.km} km · ` : ""}${selLeg.mins ? `预计 ${selLeg.mins} 分钟` : "短途衔接"} · ${selLeg.fare > 0 ? `交通费约 ¥${selLeg.fare}` : "免费"}（可在左侧两地之间点击修改方式）</p>
          </div>
        ` : (sel ? `
          <div class="vec-info-card">
            <div class="vec-info-head">
              <strong>${sel.idx + 1}. ${escHtml(sel.name)}</strong>
              <span class="vec-info-tag">${escHtml(LABEL[sel.type] || sel.type)} · 第 ${sel.day} 天${sel.time ? " · " + escHtml(sel.time) : ""}</span>
            </div>
            ${sel.group_reasons && sel.group_reasons.length ? `<p class="vec-info-memo" style="color:#0F766E;font-weight:600">✦ ${escHtml(sel.group_reasons.join(" · "))}</p>` : ""}
            ${sel.memo ? `<p class="vec-info-memo">${escHtml(sel.memo)}</p>` : ""}
            <div style="margin-top:6px"><a href="${amapMarkerUrl(sel)}" target="_blank" rel="noopener noreferrer" style="color:#0F766E;font-size:12px;font-weight:600;text-decoration:none">高德地图查看详情 ↗</a></div>
          </div>
        ` : "")}

        <div class="vec-atlas-foot">
          <div class="vec-legend">
            <span><i style="background:#0F766E"></i>景点</span>
            <span><i style="background:#D97706"></i>餐饮</span>
            <span><i style="background:#4F46E5"></i>住宿</span>
          </div>
          <span class="vec-hint">矢量路线沙盘 · 沿线标注两地交通方式，点击可查看详情</span>
        </div>
      </div>`;

    const btnAll = vecHost.querySelector("#vec-btn-all");
    const btnDay = vecHost.querySelector("#vec-btn-day");
    if (btnAll) btnAll.onclick = () => { currentDay = null; vecSelectedIdx = -1; vecSelectedLeg = -1; renderVector(); };
    if (btnDay) btnDay.onclick = () => {
      currentDay = vecLastDay || (points.length ? points[0].day : 1);
      vecSelectedIdx = -1;
      vecSelectedLeg = -1;
      renderVector();
    };
    vecHost.querySelectorAll("[data-vec-idx]").forEach((el) => {
      el.onclick = (ev) => {
        ev.stopPropagation();
        const nextIdx = Number(el.dataset.vecIdx);
        vecSelectedLeg = -1;
        vecSelectedIdx = vecSelectedIdx === nextIdx ? -1 : nextIdx;
        renderVector();
        if (vecSelectedIdx >= 0 && typeof onSelectCb === "function" && proj[vecSelectedIdx]) {
          onSelectCb(proj[vecSelectedIdx]);
        }
      };
    });
    vecHost.querySelectorAll("[data-vec-leg]").forEach((el) => {
      el.onclick = (ev) => {
        ev.stopPropagation();
        const nextLeg = Number(el.dataset.vecLeg);
        vecSelectedIdx = -1;
        vecSelectedLeg = vecSelectedLeg === nextLeg ? -1 : nextLeg;
        renderVector();
      };
    });
    // 点击地图空白区域自动收起详情浮卡并取消站点选中
    const vecSvg = vecHost.querySelector(".vec-atlas-svg");
    if (vecSvg) {
      vecSvg.onclick = (ev) => {
        if (ev.target.closest("[data-vec-idx]") || ev.target.closest("[data-vec-leg]")) return;
        if (vecSelectedIdx >= 0 || vecSelectedLeg >= 0) {
          vecSelectedIdx = -1;
          vecSelectedLeg = -1;
          renderVector();
        }
      };
    }
  }

  window.XXMap = {
    async init(el, opts) {
      vecHost = null;
      onSelectCb = (opts && typeof opts.onSelectPoint === "function") ? opts.onSelectPoint : null;
      await ensureSDK(opts.key, opts.security);
      points = opts.points || [];
      segments = opts.segments || [];
      map = new window.AMap.Map(el, {
        zoom: 12,
        viewMode: "2D",
        resizeEnable: true,
        center: points.length ? [points[0].lng, points[0].lat] : [120.15, 30.28],
      });
      // 点击高德地图空白处自动关闭站点详情气泡
      map.on("click", () => {
        if (info) { info.close(); info = null; }
      });
      draw();
    },
    initVector(el, opts) {
      if (map) { map.destroy(); map = null; markers = []; lines = []; info = null; }
      vecHost = el;
      onSelectCb = (opts && typeof opts.onSelectPoint === "function") ? opts.onSelectPoint : null;
      vecCity = (opts && opts.city) || "";
      points = (opts && opts.points) || [];
      currentDay = opts && opts.day != null ? opts.day : (points.length ? points[0].day : null);
      if (currentDay != null) vecLastDay = currentDay;
      vecSelectedIdx = -1;
      vecSelectedLeg = -1;
      renderVector();
    },
    focusDay(day) {
      currentDay = day;
      if (day != null) vecLastDay = day;
      if (map) {
        draw();
      } else if (vecHost) {
        vecSelectedIdx = -1;
        vecSelectedLeg = -1;
        renderVector();
      }
    },
    focusIndex(i) {
      if (vecHost) { vecSelectedIdx = i; renderVector(); return; }
      if (!map) return;
      const list = currentDay == null ? points : points.filter((p) => p.day === currentDay);
      const p = list[i];
      if (!p) return;
      try { map.setZoomAndCenter(15, [p.lng, p.lat]); } catch (e) { /* ignore */ }
      if (markers[i] && markers[i].emit) markers[i].emit("click");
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
