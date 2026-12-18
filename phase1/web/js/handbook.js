/* 闲行智策 · 行程手册（编辑风 A4 印刷 + 每日专属路线图 + 圆周旅迹式提示卡 + 一键导出高清长图 PNG） */
(function () {
  "use strict";

  const QS = new URLSearchParams(location.search);
  const TRIP_ID = QS.get("trip") || "";
  const IS_EMBED = QS.get("embed") === "1" || (window.self !== window.top);
  if (IS_EMBED) document.body.classList.add("is-embed");

  const TYPE_LABEL = { spot: "游玩", food: "用餐", hotel: "住宿", transport: "交通" };
  const MODE_LABEL = { walk: "步行", bike: "骑行", bus: "公交", subway: "地铁", train: "地铁", taxi: "打车", drive: "自驾" };
  const MODE_COLOR = { walk: "#0F766E", bike: "#059669", bus: "#0284C7", subway: "#4F46E5", train: "#4F46E5", taxi: "#D97706", drive: "#B45309" };
  const WALK_LABEL = { light: "步速轻松", medium: "体力适中", heavy: "步行偏多" };
  const PACE_CN = { slow: "慢节奏", normal: "正常节奏", fast: "紧凑节奏" };
  const CAT_COLORS = { ticket: "#0F766E", food: "#D97706", transport: "#0284C7", hotel: "#6366F1" };

  let DATA = null;
  let ROUTE = {};      // day -> [{from, to, mode, real, path}]
  let MAP_PTS = {};    // day -> [{name, type, lng, lat}]
  let ROUTE_AMAP = false;
  const DAY_BASEMAPS = {}; // day -> { url, img, ok, promise }
  const MAP_W = 680;
  const MAP_H = 268;

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
  const yuan = (n) => "¥" + Math.round(Number(n) || 0);

  function dmy(iso) {
    if (!iso) return "";
    const parts = String(iso).split("-");
    return parts.length >= 3 ? `${Number(parts[1])}.${parts[2]}` : iso;
  }

  function nights(days) {
    return Math.max(0, (Number(days) || 1) - 1);
  }

  function fmtDur(min) {
    const m = Math.round(Number(min) || 0);
    if (!m) return "";
    const h = Math.floor(m / 60);
    const r = m % 60;
    if (h && r) return `${h} 小时 ${r} 分`;
    if (h) return `${h} 小时`;
    return `${r} 分钟`;
  }

  function trimLabel(s, maxLen) {
    const str = String(s || "").replace(/\([^)]*\)|（[^）]*）/g, "").trim() || String(s || "");
    return str.length > maxLen ? str.slice(0, maxLen - 1) + "…" : str;
  }

  function todayStr() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  function lastDate() {
    const days = (DATA && DATA.days) || [];
    return days.length ? (days[days.length - 1].date || "") : "";
  }

  function themeOf() {
    const g = DATA && DATA.meta && DATA.meta.group && DATA.meta.group.merged;
    if (g) {
      const st = (g.spot_types || []).slice(0, 2).join(" · ");
      return st ? `多人同游 · ${st}` : "多人同游折中方案";
    }
    const d = ((DATA && DATA.days) || [])[0];
    if (d && d.theme) return d.theme;
    const raw = (DATA && DATA.request && DATA.request.raw_text) || "";
    if (/吃|美食|火锅|小吃/.test(raw)) return "城市寻味慢游";
    if (/情侣|浪漫/.test(raw)) return "双人慢游指南";
    if (/亲子|带娃|长辈/.test(raw)) return "舒缓安心行程";
    return "精选定制行程";
  }

  function dayTheme(d) {
    if (d.theme) return d.theme;
    const spots = (d.items || []).filter((x) => x.type === "spot").slice(0, 2).map((x) => trimLabel(x.name, 7));
    return spots.length ? spots.join(" · ") : "当日行程安排";
  }

  function typeIconSvg(type) {
    if (type === "food") {
      return `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/></svg>`;
    }
    if (type === "hotel") {
      return `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 20v-8a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v8"/><path d="M4 10V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v4"/><path d="M2 16h20"/></svg>`;
    }
    if (type === "transport") {
      return `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="14" rx="3"/><path d="M4 11h16"/><path d="M8 21l2-4"/><path d="M16 21l-2-4"/></svg>`;
    }
    return `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>`;
  }

  function modeIconSvg(mode) {
    if (mode === "walk") {
      return `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="13" cy="4" r="2"/><path d="M7 21l3-7 2 2v5"/><path d="M10 14l2-5 4 3 3-1"/></svg>`;
    }
    if (mode === "bus") {
      return `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="15" rx="2"/><path d="M4 11h16"/><circle cx="8" cy="15" r="1"/><circle cx="16" cy="15" r="1"/></svg>`;
    }
    return `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 16H9m10 0h3v-3.15a1 1 0 0 0-.84-.99L16 11l-2.7-3.6a1 1 0 0 0-.8-.4H5.24a2 2 0 0 0-1.8 1.1l-.8 1.63A6 6 0 0 0 2 12.42V16h2"/><circle cx="6.5" cy="16.5" r="2.5"/><circle cx="16.5" cy="16.5" r="2.5"/></svg>`;
  }

  /* --------------------------------------------------------------------------
     数据加载：行程明细 + /route 真实路网折线 + /map 兜底坐标
     -------------------------------------------------------------------------- */
  async function loadRouteAndPoints() {
    ROUTE = {};
    MAP_PTS = {};
    ROUTE_AMAP = false;
    const [rRes, mRes] = await Promise.allSettled([
      fetch(`/api/trips/${encodeURIComponent(TRIP_ID)}/route`),
      fetch(`/api/trips/${encodeURIComponent(TRIP_ID)}/map`),
    ]);
    if (rRes.status === "fulfilled" && rRes.value.ok) {
      try {
        const j = await rRes.value.json();
        ROUTE_AMAP = Boolean(j.amap);
        (j.segments || []).forEach((seg) => {
          (ROUTE[seg.day] = ROUTE[seg.day] || []).push(seg);
        });
      } catch (e) { /* ignore */ }
    }
    if (mRes.status === "fulfilled" && mRes.value.ok) {
      try {
        const m = await mRes.value.json();
        (m.points || []).forEach((p) => {
          (MAP_PTS[p.day] = MAP_PTS[p.day] || []).push(p);
        });
      } catch (e) { /* ignore */ }
    }
  }

  /* Web Mercator（EPSG:3857）精确投影：与高德静态底图 v3/staticmap 像素级对齐 */
  function mercXY(lng, lat, z) {
    const scale = 256 * Math.pow(2, z);
    const x = ((Number(lng) + 180) / 360) * scale;
    const clamped = Math.max(-85.0511, Math.min(85.0511, Number(lat)));
    const s = Math.sin((clamped * Math.PI) / 180);
    const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * scale;
    return [x, y];
  }

  function invMerc(x, y, z) {
    const scale = 256 * Math.pow(2, z);
    const lng = (x / scale) * 360 - 180;
    const n = Math.PI - (2 * Math.PI * y) / scale;
    const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
    return [lng, lat];
  }

  function calcMercatorView(coords, W, H, padX, padY) {
    let bestZ = 12;
    for (let z = 16; z >= 5; z--) {
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (let i = 0; i < coords.length; i++) {
        const [mx, my] = mercXY(coords[i][0], coords[i][1], z);
        if (mx < minX) minX = mx;
        if (mx > maxX) maxX = mx;
        if (my < minY) minY = my;
        if (my > maxY) maxY = my;
      }
      if ((maxX - minX) <= (W - padX * 2) && (maxY - minY) <= (H - padY * 2)) {
        bestZ = z;
        break;
      }
    }
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < coords.length; i++) {
      const [mx, my] = mercXY(coords[i][0], coords[i][1], bestZ);
      if (mx < minX) minX = mx;
      if (mx > maxX) maxX = mx;
      if (my < minY) minY = my;
      if (my > maxY) maxY = my;
    }
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const [cLng, cLat] = invMerc(cx, cy, bestZ);
    const rLng = Number(cLng.toFixed(6));
    const rLat = Number(cLat.toFixed(6));
    const [rcx, rcy] = mercXY(rLng, rLat, bestZ);
    return {
      lng: rLng,
      lat: rLat,
      zoom: bestZ,
      px: (lng) => W / 2 + (mercXY(lng, rLat, bestZ)[0] - rcx),
      py: (lat) => H / 2 + (mercXY(rLng, lat, bestZ)[1] - rcy),
    };
  }

  function basemapUrlFor(view) {
    return `/api/trips/${encodeURIComponent(TRIP_ID)}/day-map.png?lng=${view.lng}&lat=${view.lat}&zoom=${view.zoom}&w=${MAP_W}&h=${MAP_H}`;
  }

  function ensureDayBasemap(dayIndex, view) {
    if (!ROUTE_AMAP || !view) return null;
    const url = basemapUrlFor(view);
    const existing = DAY_BASEMAPS[dayIndex];
    if (existing && existing.url === url) return existing;
    const entry = { url, img: null, ok: false, promise: null };
    entry.promise = new Promise((resolve) => {
      const im = new Image();
      im.onload = () => {
        if (im.naturalWidth > 64) {
          entry.img = im;
          entry.ok = true;
        }
        resolve(entry);
      };
      im.onerror = () => resolve(entry);
      im.src = url;
    });
    DAY_BASEMAPS[dayIndex] = entry;
    return entry;
  }

  /* 计算折线总像素长度与 50% 弧长中点（彻底解决高德真实路网百点折线相邻点过近导致箭头/交通胶囊丢失的问题） */
  function polylineMidpoint(pts) {
    if (!pts || pts.length < 2) return null;
    let total = 0;
    const lens = [];
    for (let i = 1; i < pts.length; i++) {
      const seg = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      lens.push(seg);
      total += seg;
    }
    if (total < 1) return { x: pts[0][0], y: pts[0][1], ang: 0, total: 0 };
    const half = total * 0.5;
    let acc = 0;
    for (let i = 0; i < lens.length; i++) {
      const seg = lens[i];
      if (acc + seg >= half || i === lens.length - 1) {
        const t = seg > 0 ? Math.max(0, Math.min(1, (half - acc) / seg)) : 0;
        const a = pts[i], b = pts[i + 1];
        // 取前后稍宽一点的切线窗口让箭头方向稳定
        const pPrev = pts[Math.max(0, i - 1)];
        const pNext = pts[Math.min(pts.length - 1, i + 2)];
        const ang = Math.atan2(pNext[1] - pPrev[1], pNext[0] - pPrev[0]);
        return {
          x: a[0] + (b[0] - a[0]) * t,
          y: a[1] + (b[1] - a[1]) * t,
          ang,
          total,
        };
      }
      acc += seg;
    }
    return null;
  }

  /* 提取某天用于绘图的标准化点位与路段（优先 /route 真实路网，自动补齐站点名与类型） */
  function getDayGeometry(d) {
    const day = d.day_index;
    const segs = ROUTE[day] || [];
    const ptsFallback = MAP_PTS[day] || [];
    const itemByName = {};
    (d.items || []).forEach((it) => { itemByName[it.name] = it; });

    let segments = [];
    let stops = [];
    let hasRealRoad = false;

    if (segs.length) {
      segs.forEach((s, idx) => {
        const path = Array.isArray(s.path) ? s.path.filter((p) => p && p.length >= 2) : [];
        if (path.length < 2) return;
        if (s.real) hasRealRoad = true;
        const it1 = itemByName[s.to] || {};
        const tr1 = it1.transport || {};
        segments.push({
          mode: s.mode || tr1.mode || "bus",
          from_prev_min: s.from_prev_min != null ? Number(s.from_prev_min) : Number(tr1.from_prev_min || 0),
          path,
        });
        if (idx === 0) {
          const it0 = itemByName[s.from] || {};
          stops.push({
            lng: Number(path[0][0]), lat: Number(path[0][1]),
            name: s.from || "起点", type: it0.type || "spot",
            stopSeq: Number(s.from_seq) || null,
          });
        }
        stops.push({
          lng: Number(path[path.length - 1][0]), lat: Number(path[path.length - 1][1]),
          name: s.to || `第${idx + 2}站`, type: it1.type || "spot",
          stopSeq: Number(s.to_seq) || null,
        });
      });
    } else if (ptsFallback.length >= 2) {
      for (let i = 0; i < ptsFallback.length; i++) {
        const p = ptsFallback[i];
        const t = p.type === "attraction" ? "spot" : (p.type || "spot");
        stops.push({ lng: Number(p.lng), lat: Number(p.lat), name: p.name, type: t });
        if (i > 0) {
          const prev = ptsFallback[i - 1];
          const it1 = itemByName[p.name] || {};
          const tr1 = it1.transport || {};
          segments.push({
            mode: tr1.mode || "bus",
            from_prev_min: Number(tr1.from_prev_min || 0),
            path: [[Number(prev.lng), Number(prev.lat)], [Number(p.lng), Number(p.lat)]],
          });
        }
      }
    }

    // 补充各站点坐标集
    const allCoords = [];
    segments.forEach((s) => s.path.forEach((p) => allCoords.push([Number(p[0]), Number(p[1])])));
    stops.forEach((st) => allCoords.push([st.lng, st.lat]));

    return { segments, stops, allCoords, hasRealRoad };
  }

  /* 计算当日交通统计文案（步行 X 段 · 公交/地铁/打车 Y 段 · 约 N.N 公里 · 路上约 M 分钟） */
  function dayLegSummary(d) {
    const counts = { walk: 0, bike: 0, bus: 0, subway: 0, taxi: 0, drive: 0 };
    let totalMin = 0;
    let totalKm = 0;
    (d.items || []).forEach((it, idx) => {
      if (idx === 0 || !it.transport) return;
      const m = Number(it.transport.from_prev_min) || 0;
      const km = Number(it.transport.distance_km) || 0;
      if (m > 0 || it.transport.custom) {
        const mode = it.transport.mode || "walk";
        counts[mode] = (counts[mode] || 0) + 1;
        totalMin += m;
      }
      if (km > 0) totalKm += km;
    });
    const parts = [];
    if (counts.walk) parts.push(`步行 ${counts.walk} 段`);
    if (counts.bike) parts.push(`骑行 ${counts.bike} 段`);
    if (counts.bus) parts.push(`公交 ${counts.bus} 段`);
    if (counts.subway) parts.push(`地铁 ${counts.subway} 段`);
    if (counts.taxi) parts.push(`打车 ${counts.taxi} 段`);
    if (counts.drive) parts.push(`自驾 ${counts.drive} 段`);
    if (totalKm > 0) parts.push(`约 ${totalKm.toFixed(1)} 公里`);
    if (totalMin > 0) parts.push(`路上约 ${totalMin} 分钟`);
    return parts.length ? parts.join(" · ") : `共 ${(d.items || []).length} 个站点，按顺路游览排布`;
  }

  /* 智能标签避让：避免相邻站点文字重叠或超出边界 */
  function placeLabels(projectedStops, W, H) {
    const placed = [];
    return projectedStops.map((st, idx) => {
      const label = trimLabel(st.name, 8);
      const estW = label.length * 10.5 + 12;
      const estH = 16;
      const candidates = [
        { dx: 0, dy: -20, anchor: "middle" },
        { dx: 0, dy: 26, anchor: "middle" },
        { dx: 18, dy: 4, anchor: "start" },
        { dx: -18, dy: 4, anchor: "end" },
        { dx: 0, dy: -34, anchor: "middle" },
        { dx: 0, dy: 38, anchor: "middle" },
      ];
      let best = candidates[idx % 2];
      for (const c of candidates) {
        const lx = st.x + c.dx;
        const ly = st.y + c.dy;
        const x1 = c.anchor === "middle" ? lx - estW / 2 : (c.anchor === "start" ? lx : lx - estW);
        const x2 = x1 + estW;
        const y1 = ly - estH + 3;
        const y2 = ly + 3;
        if (x1 < 12 || x2 > W - 12 || y1 < 14 || y2 > H - 22) continue;
        const overlap = placed.some((b) => !(x2 < b.x1 || x1 > b.x2 || y2 < b.y1 || y1 > b.y2));
        if (!overlap) {
          best = c;
          placed.push({ x1, x2, y1, y2 });
          return { ...st, label, lx, ly, anchor: c.anchor };
        }
      }
      const lx = Math.max(46, Math.min(W - 46, st.x + best.dx));
      const ly = Math.max(22, Math.min(H - 26, st.y + best.dy));
      return { ...st, label, lx, ly, anchor: best.anchor };
    });
  }

  /* --------------------------------------------------------------------------
     每日专属路线地图（有高德 Key 时叠放高德真实城市底图 + Web Mercator 像素级对齐路网；
     无 Key / 离线时自动回退至暖宣纸编辑风矢量路线图）
     -------------------------------------------------------------------------- */
  function dayMapHtml(d) {
    const geo = getDayGeometry(d);
    if (geo.stops.length < 2 || geo.allCoords.length < 2) return "";

    const W = MAP_W, H = MAP_H, PAD_X = 72, PAD_Y = 46;
    let px, py, view = null;
    if (ROUTE_AMAP) {
      view = calcMercatorView(geo.allCoords, W, H, PAD_X, PAD_Y);
      px = view.px;
      py = view.py;
      ensureDayBasemap(d.day_index, view);
    } else {
      const lngs = geo.allCoords.map((p) => p[0]);
      const lats = geo.allCoords.map((p) => p[1]);
      const minLng = Math.min(...lngs), maxLng = Math.max(...lngs);
      const minLat = Math.min(...lats), maxLat = Math.max(...lats);
      const spanX = Math.max(maxLng - minLng, 0.002);
      const spanY = Math.max(maxLat - minLat, 0.002);
      const scale = Math.min((W - PAD_X * 2) / spanX, (H - PAD_Y * 2) / spanY);
      const ox = (W - spanX * scale) / 2;
      const oy = (H - spanY * scale) / 2;
      px = (lng) => ox + (lng - minLng) * scale;
      py = (lat) => H - (oy + (lat - minLat) * scale);
    }

    const useRealMap = Boolean(ROUTE_AMAP && view);
    const gridId = `hb-grid-d${d.day_index}`;
    const contourY = 72 + ((d.day_index * 37) % 90);

    // 路段折线 + 50% 弧长中点方向箭头 + 交通方式胶囊（支持高德百点真实路网）
    const linePaths = [];
    const arrows = [];
    const legBadges = [];
    const placedLegBadges = [];
    geo.segments.forEach((seg) => {
      const pts = seg.path.map((pt) => [px(pt[0]), py(pt[1])]);
      const dAttr = pts.map((p, i) => `${i === 0 ? "M" : "L"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
      const isWalk = seg.mode === "walk";
      const segCol = MODE_COLOR[seg.mode] || "#0F766E";
      linePaths.push(
        useRealMap
          ? `<path d="${dAttr}" fill="none" stroke="rgba(255,255,255,0.92)" stroke-width="6.2" stroke-linecap="round" stroke-linejoin="round"/>`
          : `<path d="${dAttr}" fill="none" stroke="${segCol}" stroke-opacity="0.16" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/>`,
        `<path d="${dAttr}" fill="none" stroke="${segCol}" stroke-width="${isWalk ? "2.4" : "3.1"}" ` +
        `${isWalk || seg.mode === "bus" || seg.mode === "bike" ? 'stroke-dasharray="6 4"' : ""} stroke-linecap="round" stroke-linejoin="round"/>`
      );
      const mid = polylineMidpoint(pts);
      if (mid && mid.total > 22) {
        const angDeg = (mid.ang * 180) / Math.PI;
        arrows.push(
          `<g transform="translate(${mid.x.toFixed(1)},${mid.y.toFixed(1)}) rotate(${angDeg.toFixed(1)})">` +
          `<path d="M-4,-3.5 L3.2,0 L-4,3.5" fill="none" stroke="#FFFFFF" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>` +
          `<path d="M-4,-3.5 L3.2,0 L-4,3.5" fill="none" stroke="${segCol}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></g>`
        );
        if (mid.total > 46) {
          let bx = mid.x, by = mid.y - 13;
          bx = Math.max(42, Math.min(W - 42, bx));
          by = Math.max(18, Math.min(H - 28, by));
          for (const pb of placedLegBadges) {
            if (Math.hypot(bx - pb.x, by - pb.y) < 30) by = Math.min(H - 26, by + 20);
          }
          placedLegBadges.push({ x: bx, y: by });
          const txt = `${MODE_LABEL[seg.mode] || "交通"}${seg.from_prev_min ? " " + seg.from_prev_min + "分" : ""}`;
          const bw = Math.max(48, txt.length * 7.2 + 14);
          legBadges.push(
            `<g transform="translate(${bx.toFixed(1)},${by.toFixed(1)})">` +
            `<rect x="${(-bw / 2).toFixed(1)}" y="-9" width="${bw.toFixed(1)}" height="18" rx="9" fill="rgba(255,255,255,0.96)" stroke="${segCol}" stroke-opacity="0.55" stroke-width="1"/>` +
            `<text x="0" y="3.2" text-anchor="middle" font-size="9.5" font-weight="650" fill="${segCol}">${esc(txt)}</text></g>`
          );
        }
      }
    });

    // 站点圆标 + 避让站名（真实底图下采用高对比实心圆标 + 白描边，与主工作台图二视觉统一）
    const projStops = geo.stops.map((st, idx) => ({
      ...st, idx: Number.isFinite(st.stopSeq) && st.stopSeq ? st.stopSeq : idx + 1,
      x: px(st.lng), y: py(st.lat),
    }));
    const labeled = placeLabels(projStops, W, H);

    const nodes = labeled.map((st) => {
      const isHotel = st.type === "hotel";
      const isFood = st.type === "food";
      const col = isHotel ? "#4F46E5" : (isFood ? "#D97706" : "#0F766E");
      const marker = useRealMap
        ? (isHotel
            ? `<rect x="${(st.x - 11).toFixed(1)}" y="${(st.y - 11).toFixed(1)}" width="22" height="22" rx="5" fill="${col}" stroke="#FFFFFF" stroke-width="2.2"/>` +
              `<text x="${st.x.toFixed(1)}" y="${(st.y + 3.8).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#FFFFFF">住</text>`
            : `<circle cx="${st.x.toFixed(1)}" cy="${st.y.toFixed(1)}" r="11.5" fill="${col}" stroke="#FFFFFF" stroke-width="2.2"/>` +
              `<text x="${st.x.toFixed(1)}" y="${(st.y + 3.8).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#FFFFFF">${st.idx}</text>`)
        : (isHotel
            ? `<rect x="${(st.x - 10.5).toFixed(1)}" y="${(st.y - 10.5).toFixed(1)}" width="21" height="21" rx="4" fill="#FCFBF8" stroke="${col}" stroke-width="2"/>` +
              `<text x="${st.x.toFixed(1)}" y="${(st.y + 3.8).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="700" fill="${col}">住</text>`
            : `<circle cx="${st.x.toFixed(1)}" cy="${st.y.toFixed(1)}" r="11" fill="#FCFBF8" stroke="${col}" stroke-width="2.1"/>` +
              `<text x="${st.x.toFixed(1)}" y="${(st.y + 3.8).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="${col}">${st.idx}</text>`);

      const haloCol = useRealMap ? "#FFFFFF" : "#F3F1EA";
      const textEl = `<text x="${st.lx.toFixed(1)}" y="${st.ly.toFixed(1)}" text-anchor="${st.anchor}" ` +
        `font-size="10.8" font-weight="700" fill="#0F172A" stroke="${haloCol}" stroke-width="3.8" paint-order="stroke">${esc(st.label)}</text>`;

      return `<g>${marker}${textEl}</g>`;
    }).join("");

    const badgeText = useRealMap
      ? `D${d.day_index} 专属路线图 · 高德真实底图与路网`
      : (geo.hasRealRoad ? `D${d.day_index} 专属路线图 · 按真实路网连线` : `D${d.day_index} 专属路线示意 · 按游览序号连线`);

    const bgImgHtml = useRealMap
      ? `<img class="hb-map-bg" src="${esc(basemapUrlFor(view))}" alt="第 ${d.day_index} 天城市地图底图" onerror="this.style.display='none'" />`
      : "";

    const offlineBackdrop = useRealMap
      ? ""
      : `<defs>
           <pattern id="${gridId}" width="34" height="34" patternUnits="userSpaceOnUse">
             <path d="M34 0H0V34" fill="none" stroke="#E5E2D8" stroke-width="0.9"/>
           </pattern>
         </defs>
         <rect width="${W}" height="${H}" fill="#F3F1EA"/>
         <rect width="${W}" height="${H}" fill="url(#${gridId})"/>
         <path d="M-10 ${contourY} C 120 ${contourY - 36}, 230 ${contourY + 34}, 370 ${contourY - 10} S 560 ${contourY + 26}, ${W + 10} ${contourY - 14}"
               fill="none" stroke="#D3E0DC" stroke-width="18" stroke-linecap="round" opacity="0.55"/>`;

    return `
      <figure class="hb-map-wrap">
        <div class="hb-map-box">
          ${bgImgHtml}
          <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="第 ${d.day_index} 天路线图">
            ${offlineBackdrop}
            <g transform="translate(${W - 30}, 26)" opacity="${useRealMap ? "0.86" : "0.55"}">
              <circle r="11" fill="#FCFBF8" stroke="#CBD5E1" stroke-width="1"/>
              <path d="M0,-6 L2.5,2 L0,0.5 L-2.5,2 Z" fill="#0F766E"/>
              <text x="0" y="-13" text-anchor="middle" font-size="8" font-weight="700" fill="#475569">N</text>
            </g>
            ${linePaths.join("")}
            ${arrows.join("")}
            <g font-family="-apple-system,PingFang SC,Microsoft YaHei,sans-serif">${nodes}${legBadges.join("")}</g>
          </svg>
          <span class="hb-map-badge">${badgeText}</span>
        </div>
        <figcaption class="hb-map-caption">
          <span><strong>当日动线：</strong>${esc(dayLegSummary(d))}</span>
          <span class="hb-map-legend">
            <span><i></i>游玩</span>
            <span><i class="food"></i>餐饮</span>
            <span><i class="hotel"></i>住宿</span>
          </span>
        </figcaption>
      </figure>`;
  }

  /* --------------------------------------------------------------------------
     封面页（彻底移除总览抽象地图，直接呈现行程摘要 + 多人折中结果 + 逐日目录）
     -------------------------------------------------------------------------- */
  function coverSheet() {
    const r = DATA.request || {};
    const s = DATA.summary || {};
    const days = DATA.days || [];
    const dest = r.destination || "";
    const origin = (DATA.meta && DATA.meta.origin) || r.origin || "";
    const route = origin ? `<em>${esc(origin)}</em> → <em>${esc(dest)}</em>` : `<em>${esc(dest)}</em>`;
    const year = (r.start_date || todayStr()).slice(0, 4);
    const totalPages = days.length + 2;

    const grp = DATA.meta && DATA.meta.group && DATA.meta.group.merged;
    let groupHtml = "";
    if (grp) {
      const tags = [
        `${grp.members || s.people} 人同行`,
        `节奏：${PACE_CN[grp.pace] || "正常节奏"}`,
        grp.mobility === "less_walk" ? "体力：少走路优先" : "体力：正常步行",
      ];
      if (grp.tastes && grp.tastes.length) tags.push(`口味：${grp.tastes.join(" / ")}`);
      if (grp.spot_types && grp.spot_types.length) tags.push(`想看：${grp.spot_types.join(" / ")}`);
      if (grp.avoid && grp.avoid.length) tags.push(`全组忌口：${grp.avoid.join("、")}`);
      const names = (grp.names || (DATA.meta.group.members || [])).filter(Boolean);
      groupHtml = `
        <div class="cover-group-box">
          <div class="cover-group-head">
            <strong>多人同行 · 偏好折中方案</strong>
            ${names.length ? `<span>成员：${esc(names.join("、"))}</span>` : ""}
          </div>
          <div class="cover-group-tags">${tags.map((t) => `<i>${esc(t)}</i>`).join("")}</div>
        </div>`;
    }

    const indexRows = days.map((d) => {
      const spotsPreview = (d.items || []).slice(0, 4).map((x) => trimLabel(x.name, 8)).join(" → ");
      return `
        <div class="cover-index-row">
          <span class="d">D${d.day_index}</span>
          <span class="th">${esc(dayTheme(d))}<em>${esc(dmy(d.date))} ${esc(d.weekday || "")} · ${esc(spotsPreview || "自由安排")}</em></span>
          <span class="n">${(d.items || []).length} 个地点<br/>${yuan(d.day_cost)}</span>
        </div>`;
    }).join("");

    return `
      <section class="sheet cover" id="sheet-cover">
        <div class="cover-kicker">
          <span>闲行智策 · 行程手册</span>
          <i>ITINERARY · ${esc(year)}</i>
        </div>

        <h1>${esc(dest)} ${s.day_count} 日<small>${esc(themeOf())}</small></h1>
        <p class="cover-route">${route} · 共 ${s.item_count} 个精选地点</p>

        <div class="cover-meta">
          <div>
            <span>出行日期</span>
            <strong>${esc(dmy(r.start_date))} — ${esc(dmy(lastDate()))}</strong>
          </div>
          <div>
            <span>行程周期</span>
            <strong>${s.day_count} 天 ${nights(s.day_count)} 晚</strong>
          </div>
          <div>
            <span>人数与预算</span>
            <strong>${s.people} 人 · 合计 ${yuan(s.total_cost)}<small>${s.budget_limit ? `预算上限 ${yuan(s.budget_limit)}` : "预算不限"} · 人均约 ${yuan((DATA.budget && DATA.budget.per_person) || Math.round(s.total_cost / Math.max(1, s.people)))}</small></strong>
          </div>
        </div>

        ${groupHtml}

        <p class="cover-lede">
          每天独立一页，页首附当日专属路线图；图上数字编号与下方时间轴一一对应，沿途标注推荐交通与实用贴士，打开即走，省心不赶路。
        </p>

        <div class="cover-index">${indexRows}</div>

        <div class="cover-foot">
          <div><b>每天一页 · 附当日专属路线图</b>共 ${totalPages} 页（封面 + D1–D${days.length} + 预算与贴士）</div>
          <div style="text-align:right">门票与价格为参考价，以现场为准<br/>生成于 ${todayStr()}</div>
        </div>
      </section>`;
  }

  /* --------------------------------------------------------------------------
     每日详情页（当日路线图 + 圆周旅迹式时间轴与实用提示卡）
     -------------------------------------------------------------------------- */
  function buildStopTipText(it) {
    const pieces = [];
    if (it.memo) pieces.push(it.memo);
    if (it.open_hours) pieces.push(`参考开放：${it.open_hours}`);
    if (!pieces.length) {
      if (it.type === "food") pieces.push("建议避开正餐高峰提前 15 分钟到店，按人均参考价估算。");
      else if (it.type === "hotel") pieces.push("建议携带有效身份证件办理入住，提前确认前台行李寄存时间。");
      else if (it.type === "transport") pieces.push("请提前 30–40 分钟抵达车站办理安检候车。");
      else pieces.push("沿当日推荐路线顺路游览，具体门票与开放状态以现场公告为准。");
    }
    return pieces.join(" · ");
  }

  function daySheet(d, totalDays) {
    const items = d.items || [];
    const w = d.weather;
    const weatherChip = w
      ? `<span class="day-pill ${w.rain_prob >= 50 ? "warn" : ""}">${w.rain_prob >= 50 ? "🌧" : "🌤"} ${esc(w.condition)} ${w.temp_low}–${w.temp_high}°${w.rain_prob >= 50 ? " · 建议带伞" : ""}</span>`
      : "";
    const walkChip = d.walk_level
      ? `<span class="day-pill">${esc(WALK_LABEL[d.walk_level] || "体力适中")}</span>`
      : "";

    let stopNum = 0;
    const rowsHtml = items.map((it, idx) => {
      const isFirst = idx === 0;
      const isLast = idx === items.length - 1;
      const isHotel = it.type === "hotel";
      if (!isHotel) stopNum += 1;

      let legHtml = "";
      if (idx > 0 && it.transport && (it.transport.from_prev_min || it.transport.distance_km || it.transport.custom)) {
        const mode = it.transport.mode || "walk";
        const modeText = MODE_LABEL[mode] || mode;
        const kmPart = it.transport.distance_km ? `约 ${it.transport.distance_km} 公里` : "";
        const minPart = it.transport.from_prev_min ? `${it.transport.from_prev_min} 分钟` : "";
        const farePart = it.transport.fare ? `<span class="hb-leg-fare">${yuan(it.transport.fare)}</span>` : "";
        const legPieces = [esc(modeText), kmPart, minPart, farePart].filter(Boolean);
        legHtml = `
          <div class="hb-leg-row">
            <div></div>
            <div class="hb-leg-rail"></div>
            <div class="hb-leg-pill">
              ${modeIconSvg(mode)}
              <span>${legPieces.join(" · ")}</span>
            </div>
          </div>`;
      }

      const kind = TYPE_LABEL[it.type] || "游玩";
      const titlePrefix = isHotel ? "宿 · " : `${stopNum}. `;
      const timeRange = it.duration_min
        ? `${it.start_time} – ${it.end_time} · 建议停留 ${fmtDur(it.duration_min)}`
        : (isHotel ? `${it.start_time} 起办理入住` : `${it.start_time} 出发`);

      // 纯条目花销（不含前段交通费，避免和交通条重复）
      const bd = it.cost_breakdown || {};
      const itemPureCost = (Number(bd.ticket) || 0) + (Number(bd.food) || 0) + (Number(bd.hotel) || 0)
        + (it.type === "transport" ? (Number(bd.transport) || 0) : 0);
      const qtySub = it.qty > 1 && itemPureCost > 0
        ? `<small>${yuan(it.unit_price)} × ${it.qty}${esc(it.qty_label || "人")}</small>`
        : "";

      const tipTags = [];
      (it.group_reasons || []).forEach((gr) => {
        if (gr) tipTags.push(`<span class="hb-tip-tag group">✦ ${esc(gr)}</span>`);
      });
      (it.labels || []).forEach((lb) => {
        if (lb !== "住宿" && lb !== "已改") tipTags.push(`<span class="hb-tip-tag">${esc(lb)}</span>`);
      });
      (it.warnings || []).forEach((wn) => {
        if (wn && wn.message) tipTags.push(`<span class="hb-tip-tag warn">⚠ ${esc(wn.message)}</span>`);
      });

      return `
        ${legHtml}
        <div class="hb-stop is-${esc(it.type)} ${isFirst ? "is-first" : ""} ${isLast ? "is-last" : ""}">
          <div class="hb-stop-time">${esc(it.start_time)}${it.duration_min ? `<span>${esc(it.end_time)}</span>` : `<span>${isHotel ? "入住" : ""}</span>`}</div>
          <div class="hb-stop-rail"><span class="hb-stop-dot"></span></div>
          <div class="hb-stop-body">
            <div class="hb-stop-head">
              <div class="hb-stop-ico" aria-hidden="true">${typeIconSvg(it.type)}</div>
              <div class="hb-stop-title-wrap">
                <div class="hb-stop-kind">${esc(kind)}</div>
                <div class="hb-stop-name">${titlePrefix}${esc(it.name)}</div>
              </div>
              <div class="hb-stop-cost">${yuan(itemPureCost)}${qtySub}</div>
            </div>
            <div class="hb-tip-box">
              <div class="hb-tip-time">${esc(timeRange)}</div>
              <div class="hb-tip-text">${esc(buildStopTipText(it))}</div>
              ${tipTags.length ? `<div class="hb-tip-tags">${tipTags.join("")}</div>` : ""}
            </div>
          </div>
        </div>`;
    }).join("");

    return `
      <section class="sheet day-sheet" id="sheet-d${d.day_index}">
        <div class="day-head">
          <span class="d">D${d.day_index}</span>
          <span class="when"><b>${esc(dmy(d.date))} · ${esc(d.weekday || "")}</b></span>
          <span class="day-head-pills">${weatherChip}${walkChip}</span>
          <span class="count">${items.length} 个地点</span>
        </div>

        <div class="day-title-row">
          <h2 class="day-title">${esc(dayTheme(d))}</h2>
          <span class="day-sub-tip">当日路线与逐项贴士</span>
        </div>

        ${dayMapHtml(d)}

        <div class="hb-timeline">${rowsHtml || `<p style="color:#94A3B8;font-size:13px">当日暂无固定安排，可自由探索。</p>`}</div>

        <div class="sheet-foot">
          <span class="sum">当日 ${yuan(d.day_cost)}</span>
          <span class="note">门票与价格为参考价，以现场为准</span>
          <span class="page">D${d.day_index} / ${totalDays}</span>
        </div>
      </section>`;
  }

  /* --------------------------------------------------------------------------
     末页：预算总览 + 行前准备清单 + 贴士提醒
     -------------------------------------------------------------------------- */
  function tipsAndBudgetSheet(totalDays) {
    const b = DATA.budget || {};
    const cats = b.categories || [];
    const tips = DATA.tips || {};
    const packing = tips.packing || ["身份证 / 学生证等优惠证件", "充电宝与数据线", "舒适防滑步行鞋", "晴雨两用伞", "常用个人药品"];
    const weatherTips = tips.weather_tips || [];
    const seasonNotes = tips.season_notes || [];

    const barSegs = cats.map((c) => {
      const pct = Math.max(0, Math.round((c.ratio || 0) * 100));
      return pct > 0 ? `<div style="width:${pct}%;background:${CAT_COLORS[c.key] || "#0F766E"}"></div>` : "";
    }).join("");

    const catCards = cats.map((c) => `
      <div class="hb-bcat">
        <div class="hb-bcat-k"><i style="background:${CAT_COLORS[c.key] || "#0F766E"}"></i>${esc(c.label || c.key)}</div>
        <div class="hb-bcat-v">${yuan(c.amount)}<span class="hb-bcat-p">${Math.round((c.ratio || 0) * 100)}%</span></div>
      </div>`).join("");

    const allNotes = [];
    weatherTips.forEach((wt) => {
      if (wt && wt.message) allNotes.push(`D${wt.day_index}（${dmy(wt.date)}）：${wt.message}`);
    });
    seasonNotes.forEach((sn) => {
      const m = typeof sn === "string" ? sn : (sn && sn.message);
      if (m) allNotes.push(m);
    });
    if (!allNotes.length) {
      allNotes.push("热门博物馆与景区建议提前 1–3 天在官方小程序预约，周一多为闭馆日。");
      allNotes.push("行程中时间与价格均为参考估算，请根据当日天气与排队情况灵活调整。");
    }

    return `
      <section class="sheet" id="sheet-tips">
        <div class="day-head">
          <span class="d" style="font-size:28px">TIPS</span>
          <span class="when"><b>预算总览与行前贴士</b></span>
          <span class="count">出发前速查</span>
        </div>

        <div class="hb-budget-card">
          <div class="hb-budget-top">
            <div>
              <div style="font-size:11px;color:#64748B;margin-bottom:3px">全程预估总花销</div>
              <strong>${yuan(b.total)}</strong>
            </div>
            <span>${b.limit ? `预算上限 ${yuan(b.limit)}${b.over_budget ? `（超约 ${yuan(b.over_amount)}）` : "（预算可控）"}` : "预算不限"} · 人均约 ${yuan(b.per_person || b.total)}</span>
          </div>
          <div class="hb-budget-bar">${barSegs}</div>
          <div class="hb-budget-grid">${catCards}</div>
        </div>

        <h3 class="hb-sec-h3">行前物品清单（可勾选携带）</h3>
        <div class="hb-pack-grid">
          ${packing.map((p) => `<div class="hb-pack-item"><span class="hb-pack-box"></span><span>${esc(p)}</span></div>`).join("")}
        </div>

        <h3 class="hb-sec-h3">天气与避坑提醒</h3>
        <ul class="hb-notes-list">
          ${allNotes.map((n) => `<li>${esc(n)}</li>`).join("")}
        </ul>

        ${tips.note ? `<div class="hb-ai-note"><strong>出行寄语：</strong>${esc(tips.note)}</div>` : ""}

        <div class="sheet-foot">
          <span class="sum">全程 ${yuan(b.total)}</span>
          <span class="note">闲行智策 · 把松弛留给风景</span>
          <span class="page">末页 / 共 ${totalDays + 2} 页</span>
        </div>
      </section>`;
  }

  /* --------------------------------------------------------------------------
     顶部按天快捷标签栏（屏幕预览专用）
     -------------------------------------------------------------------------- */
  function renderDayTabs() {
    const bar = document.getElementById("hb-day-tabs");
    if (!bar || !DATA) return;
    const days = DATA.days || [];
    const tabs = [
      { id: "sheet-cover", label: "总览" },
      ...days.map((d) => ({
        id: `sheet-d${d.day_index}`,
        label: `D${d.day_index} · ${dmy(d.date)} ${d.weekday || ""}`.trim(),
      })),
      { id: "sheet-tips", label: "预算与贴士" },
    ];
    bar.innerHTML = tabs.map((t, i) =>
      `<button type="button" class="hb-tab ${i === 0 ? "on" : ""}" data-target="${t.id}">${esc(t.label)}</button>`
    ).join("");

    bar.querySelectorAll(".hb-tab").forEach((btn) => {
      btn.onclick = () => {
        bar.querySelectorAll(".hb-tab").forEach((x) => x.classList.remove("on"));
        btn.classList.add("on");
        const el = document.getElementById(btn.dataset.target);
        if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
      };
    });
  }

  /* --------------------------------------------------------------------------
     一键导出高清长图（1:1 完整复刻行程手册预览全部 UI · 2-Pass 精准测高 · 2× Retina）
     -------------------------------------------------------------------------- */
  function wrapLines(ctx, text, maxW, maxLines) {
    const chars = Array.from(String(text || ""));
    const lines = [];
    let cur = "";
    for (const ch of chars) {
      if (ctx.measureText(cur + ch).width > maxW && cur) {
        lines.push(cur);
        cur = ch;
        if (maxLines && lines.length >= maxLines) break;
      } else {
        cur += ch;
      }
    }
    if (cur && (!maxLines || lines.length < maxLines)) lines.push(cur);
    return lines;
  }

  function roundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function drawPill(ctx, x, y, text, opts) {
    const o = opts || {};
    ctx.save();
    ctx.font = o.font || "500 11px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
    const padX = o.padX || 9;
    const h = o.h || 22;
    const w = ctx.measureText(text).width + padX * 2;
    if (!o.measure) {
      roundRect(ctx, x, y, w, h, h / 2);
      ctx.fillStyle = o.bg || "#F5F4EE";
      ctx.fill();
      if (o.border) {
        ctx.strokeStyle = o.border;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.fillStyle = o.color || "#334155";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(text, x + padX, y + h / 2 + 0.5);
    }
    ctx.restore();
    return w;
  }

  function drawPillFlow(ctx, x, y, maxW, items, measure) {
    let cx = x;
    let cy = y;
    const rowH = 26;
    items.forEach((it) => {
      const text = typeof it === "string" ? it : it.text;
      const warn = typeof it === "object" && it.warn;
      const group = typeof it === "object" && it.group;
      const pw = drawPill(ctx, cx, cy, text, { measure: true, h: 21, padX: 8, font: "500 10.5px -apple-system,PingFang SC,Microsoft YaHei,sans-serif" });
      if (cx > x && cx + pw > x + maxW) {
        cx = x;
        cy += rowH;
      }
      if (!measure) {
        drawPill(ctx, cx, cy, text, {
          h: 21,
          padX: 8,
          font: (group ? "600 " : "500 ") + "10.5px -apple-system,PingFang SC,Microsoft YaHei,sans-serif",
          bg: warn ? "#FFFBEB" : (group ? "rgba(15,118,110,0.08)" : "#FCFBF8"),
          border: warn ? "rgba(217,119,6,0.34)" : (group ? "rgba(15,118,110,0.26)" : "#E2DFD7"),
          color: warn ? "#92400E" : (group ? "#0F766E" : "#334155"),
        });
      }
      cx += pw + 6;
    });
    return (cy - y) + 22;
  }

  function drawCategoryIcon(ctx, type, x, y, size) {
    const palette = {
      spot: { bg: "rgba(15,118,110,0.10)", fg: "#0F766E" },
      food: { bg: "rgba(217,119,6,0.10)", fg: "#B45309" },
      hotel: { bg: "rgba(99,102,241,0.10)", fg: "#4F46E5" },
      transport: { bg: "rgba(2,132,199,0.10)", fg: "#0284C7" },
    }[type] || { bg: "rgba(15,118,110,0.10)", fg: "#0F766E" };

    ctx.save();
    roundRect(ctx, x, y, size, size, 10);
    ctx.fillStyle = palette.bg;
    ctx.fill();

    const cx = x + size / 2;
    const cy = y + size / 2;
    ctx.strokeStyle = palette.fg;
    ctx.lineWidth = 1.75;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    if (type === "food") {
      // 餐具简标
      ctx.beginPath();
      ctx.moveTo(cx - 4, cy - 6); ctx.lineTo(cx - 4, cy + 6);
      ctx.moveTo(cx - 6.5, cy - 6); ctx.lineTo(cx - 6.5, cy - 1); ctx.quadraticCurveTo(cx - 4, cy + 1, cx - 1.5, cy - 1); ctx.lineTo(cx - 1.5, cy - 6);
      ctx.moveTo(cx + 4.5, cy - 6); ctx.lineTo(cx + 4.5, cy + 6);
      ctx.moveTo(cx + 4.5, cy - 6); ctx.quadraticCurveTo(cx + 7.5, cy - 3, cx + 4.5, cy + 0.5);
      ctx.stroke();
    } else if (type === "hotel") {
      // 住宿床位简标
      ctx.beginPath();
      ctx.moveTo(cx - 7, cy - 3); ctx.lineTo(cx - 7, cy + 5);
      ctx.moveTo(cx - 7, cy + 2); ctx.lineTo(cx + 7, cy + 2); ctx.lineTo(cx + 7, cy + 5);
      ctx.moveTo(cx - 4, cy - 1); ctx.lineTo(cx + 4, cy - 1); ctx.quadraticCurveTo(cx + 7, cy - 1, cx + 7, cy + 2);
      ctx.stroke();
    } else if (type === "transport") {
      // 交通简标
      roundRect(ctx, cx - 6, cy - 6, 12, 9.5, 2.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - 6, cy - 0.5); ctx.lineTo(cx + 6, cy - 0.5);
      ctx.moveTo(cx - 3.5, cy + 6); ctx.lineTo(cx - 2, cy + 3.5);
      ctx.moveTo(cx + 3.5, cy + 6); ctx.lineTo(cx + 2, cy + 3.5);
      ctx.stroke();
    } else {
      // 景点定位图钉简标
      ctx.beginPath();
      ctx.arc(cx, cy - 2, 5.5, Math.PI * 0.85, Math.PI * 2.15);
      ctx.lineTo(cx, cy + 7);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy - 2, 1.8, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
  }

  function drawCanvasDayMap(ctx, d, x, y, w, h) {
    const geo = getDayGeometry(d);
    if (geo.stops.length < 2 || geo.allCoords.length < 2) return 0;

    const PAD_X = 72, PAD_Y = 46;
    const bm = DAY_BASEMAPS[d.day_index];
    const useRealMap = Boolean(ROUTE_AMAP && bm && bm.ok && bm.img);

    ctx.save();
    roundRect(ctx, x, y, w, h, 10);
    ctx.fillStyle = "#F3F1EA";
    ctx.fill();
    ctx.strokeStyle = "#E2DFD7";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.clip();

    // 在 680×268 标准坐标系内等比缩放绘制，保证与高德静态底图（680×268 @2x）像素级重合
    ctx.translate(x, y);
    ctx.scale(w / MAP_W, h / MAP_H);

    if (useRealMap) {
      ctx.drawImage(bm.img, 0, 0, MAP_W, MAP_H);
    } else {
      // 1. 建筑坐标格
      ctx.strokeStyle = "#E5E2D8";
      ctx.lineWidth = 0.9;
      for (let gx = 34; gx < MAP_W; gx += 34) {
        ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, MAP_H); ctx.stroke();
      }
      for (let gy = 34; gy < MAP_H; gy += 34) {
        ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(MAP_W, gy); ctx.stroke();
      }
      // 2. 柔和地形水系弧线
      const contourY = 72 + ((d.day_index * 37) % 90);
      ctx.strokeStyle = "rgba(211, 224, 220, 0.62)";
      ctx.lineWidth = 18;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(-10, contourY);
      ctx.bezierCurveTo(MAP_W * 0.22, contourY - 34, MAP_W * 0.42, contourY + 34, MAP_W * 0.62, contourY - 8);
      ctx.bezierCurveTo(MAP_W * 0.80, contourY + 26, MAP_W * 0.92, contourY - 12, MAP_W + 10, contourY - 10);
      ctx.stroke();
    }

    // 3. 右上角指北针 N
    ctx.save();
    ctx.translate(MAP_W - 30, 26);
    ctx.globalAlpha = useRealMap ? 0.88 : 0.68;
    ctx.fillStyle = "#FCFBF8";
    ctx.strokeStyle = "#CBD5E1";
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(0, 0, 11, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#0F766E";
    ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(2.6, 2); ctx.lineTo(0, 0.5); ctx.lineTo(-2.6, 2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#475569";
    ctx.font = "700 8px -apple-system,sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("N", 0, -13);
    ctx.restore();

    let px, py;
    if (useRealMap) {
      const view = calcMercatorView(geo.allCoords, MAP_W, MAP_H, PAD_X, PAD_Y);
      px = view.px;
      py = view.py;
    } else {
      const lngs = geo.allCoords.map((p) => p[0]);
      const lats = geo.allCoords.map((p) => p[1]);
      const minLng = Math.min(...lngs), maxLng = Math.max(...lngs);
      const minLat = Math.min(...lats), maxLat = Math.max(...lats);
      const spanX = Math.max(maxLng - minLng, 0.002);
      const spanY = Math.max(maxLat - minLat, 0.002);
      const scale = Math.min((MAP_W - PAD_X * 2) / spanX, (MAP_H - PAD_Y * 2) / spanY);
      const ox = (MAP_W - spanX * scale) / 2;
      const oy = (MAP_H - spanY * scale) / 2;
      px = (lng) => ox + (lng - minLng) * scale;
      py = (lat) => MAP_H - (oy + (lat - minLat) * scale);
    }

    // 4. 折线、50% 弧长方向箭头与沿线交通方式胶囊
    const pngPlacedLegBadges = [];
    geo.segments.forEach((seg) => {
      const pts = seg.path.map((pt) => [px(pt[0]), py(pt[1])]);
      const segCol = MODE_COLOR[seg.mode] || "#0F766E";
      ctx.beginPath();
      pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
      ctx.strokeStyle = useRealMap ? "rgba(255,255,255,0.92)" : segCol;
      ctx.globalAlpha = useRealMap ? 1 : 0.16;
      ctx.lineWidth = useRealMap ? 6.2 : 6.5;
      ctx.setLineDash([]);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.stroke();
      ctx.globalAlpha = 1;

      ctx.beginPath();
      pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
      ctx.strokeStyle = segCol;
      ctx.lineWidth = seg.mode === "walk" ? 2.4 : 3.1;
      ctx.setLineDash(seg.mode === "walk" || seg.mode === "bus" || seg.mode === "bike" ? [6, 4] : []);
      ctx.stroke();

      const mid = polylineMidpoint(pts);
      if (mid && mid.total > 22) {
        ctx.save();
        ctx.setLineDash([]);
        ctx.translate(mid.x, mid.y);
        ctx.rotate(mid.ang);
        ctx.strokeStyle = "#FFFFFF";
        ctx.lineWidth = 3.2;
        ctx.beginPath(); ctx.moveTo(-4, -3.5); ctx.lineTo(3.2, 0); ctx.lineTo(-4, 3.5); ctx.stroke();
        ctx.strokeStyle = segCol;
        ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.moveTo(-4, -3.5); ctx.lineTo(3.2, 0); ctx.lineTo(-4, 3.5); ctx.stroke();
        ctx.restore();

        if (mid.total > 46) {
          let bx = Math.max(42, Math.min(MAP_W - 42, mid.x));
          let by = Math.max(18, Math.min(MAP_H - 28, mid.y - 13));
          for (const pb of pngPlacedLegBadges) {
            if (Math.hypot(bx - pb.x, by - pb.y) < 30) by = Math.min(MAP_H - 26, by + 20);
          }
          pngPlacedLegBadges.push({ x: bx, y: by });
          const txt = `${MODE_LABEL[seg.mode] || "交通"}${seg.from_prev_min ? " " + seg.from_prev_min + "分" : ""}`;
          const pw = drawPill(ctx, 0, 0, txt, { measure: true, h: 18, padX: 7, font: "600 9.5px -apple-system,PingFang SC,Microsoft YaHei,sans-serif" });
          drawPill(ctx, bx - pw / 2, by - 9, txt, {
            h: 18, padX: 7,
            font: "600 9.5px -apple-system,PingFang SC,Microsoft YaHei,sans-serif",
            bg: "rgba(255,255,255,0.96)", border: segCol, color: segCol,
          });
        }
      }
    });
    ctx.setLineDash([]);

    // 5. 节点与智能避让站名
    const proj = geo.stops.map((st, idx) => ({ ...st, idx: idx + 1, x: px(st.lng), y: py(st.lat) }));
    const labeled = placeLabels(proj, MAP_W, MAP_H);
    labeled.forEach((st) => {
      const sx = st.x, sy = st.y;
      const isHotel = st.type === "hotel";
      const isFood = st.type === "food";
      const col = isHotel ? "#4F46E5" : (isFood ? "#D97706" : "#0F766E");
      ctx.fillStyle = useRealMap ? col : "#FCFBF8";
      ctx.strokeStyle = useRealMap ? "#FFFFFF" : col;
      ctx.lineWidth = 2.2;
      if (isHotel) {
        roundRect(ctx, sx - 11, sy - 11, 22, 22, 5);
        ctx.fill(); ctx.stroke();
      } else {
        ctx.beginPath(); ctx.arc(sx, sy, 11.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
      ctx.fillStyle = useRealMap ? "#FFFFFF" : col;
      ctx.font = "700 10.5px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(isHotel ? "住" : String(st.idx), sx, sy + 0.5);

      ctx.font = "700 10.8px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
      ctx.textAlign = st.anchor === "middle" ? "center" : (st.anchor === "start" ? "left" : "right");
      ctx.textBaseline = "alphabetic";
      ctx.strokeStyle = useRealMap ? "#FFFFFF" : "#F3F1EA";
      ctx.lineWidth = 3.8;
      ctx.strokeText(st.label, st.lx, st.ly);
      ctx.fillStyle = "#0F172A";
      ctx.fillText(st.label, st.lx, st.ly);
    });

    // 6. 左下角徽章胶囊
    const badge = useRealMap
      ? `D${d.day_index} 专属路线图 · 高德真实底图与路网`
      : (geo.hasRealRoad ? `D${d.day_index} 专属路线图 · 按真实路网连线` : `D${d.day_index} 专属路线示意 · 按游览序号连线`);
    drawPill(ctx, 10, MAP_H - 26, badge, {
      h: 19, padX: 8,
      font: "500 9.5px -apple-system,PingFang SC,Microsoft YaHei,sans-serif",
      bg: "rgba(252,251,248,0.92)", border: "rgba(26,26,28,0.10)", color: "#334155",
    });
    ctx.restore();
    return h;
  }

  function renderPosterPass(ctx, W, measure) {
    const OUTER_PAD = 22;
    const CARD_X = OUTER_PAD;
    const CARD_W = W - OUTER_PAD * 2;
    const IN_PAD = 32;
    const IX = CARD_X + IN_PAD;
    const IW = CARD_W - IN_PAD * 2;

    const r = DATA.request || {};
    const s = DATA.summary || {};
    const days = DATA.days || [];
    const totalDays = days.length;
    const totalPages = totalDays + 2;
    const grp = DATA.meta && DATA.meta.group && DATA.meta.group.merged;

    const drawCardFrame = (yStart, cardH) => {
      if (measure) return;
      ctx.save();
      ctx.shadowColor = "rgba(15, 23, 42, 0.10)";
      ctx.shadowBlur = 24;
      ctx.shadowOffsetY = 8;
      roundRect(ctx, CARD_X, yStart, CARD_W, cardH, 12);
      ctx.fillStyle = "#FCFBF8";
      ctx.fill();
      ctx.restore();
      ctx.save();
      roundRect(ctx, CARD_X, yStart, CARD_W, cardH, 12);
      ctx.strokeStyle = "rgba(26, 26, 28, 0.08)";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    };

    let y = OUTER_PAD;

    // =========================================================================
    // 卡 1：封面总览卡（1:1 复刻 coverSheet）
    // =========================================================================
    const drawCover = (y0, dry) => {
      let cy = y0 + 28;
      const year = (r.start_date || todayStr()).slice(0, 4);
      if (!dry) {
        ctx.fillStyle = "#94A3B8";
        ctx.font = "500 10.5px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
        ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
        ctx.fillText("闲行智策 · 行程手册", IX, cy);
        ctx.fillStyle = "#64748B";
        ctx.textAlign = "right";
        ctx.fillText(`ITINERARY · ${year}`, IX + IW, cy);
        ctx.textAlign = "left";
        ctx.strokeStyle = "#E2DFD7"; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(IX, cy + 10); ctx.lineTo(IX + IW, cy + 10); ctx.stroke();
      }
      cy += 58;

      if (!dry) {
        ctx.fillStyle = "#1A1A1C";
        ctx.font = "600 42px 'Noto Serif SC',Songti SC,SimSun,serif";
        ctx.fillText(`${r.destination || ""} ${s.day_count} 日`, IX, cy);
        ctx.fillStyle = "#0F766E";
        ctx.font = "500 13.5px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
        ctx.fillText(themeOf(), IX, cy + 24);

        const origin = (DATA.meta && DATA.meta.origin) || r.origin || "";
        const routeTxt = origin ? `${origin} → ${r.destination || ""}` : (r.destination || "");
        ctx.fillStyle = "#64748B";
        ctx.font = "500 13.5px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
        ctx.fillText(`${routeTxt} · 共 ${s.item_count} 个精选地点`, IX, cy + 48);
      }
      cy += 70;

      // 三格元数据带（日期 | 行程周期 | 人数与预算）
      const metaH = 74;
      if (!dry) {
        ctx.strokeStyle = "#E2DFD7"; ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(IX, cy); ctx.lineTo(IX + IW, cy);
        ctx.moveTo(IX, cy + metaH); ctx.lineTo(IX + IW, cy + metaH);
        ctx.stroke();

        const c1 = IW * 0.31, c2 = IW * 0.26;
        ctx.beginPath();
        ctx.moveTo(IX + c1, cy); ctx.lineTo(IX + c1, cy + metaH);
        ctx.moveTo(IX + c1 + c2, cy); ctx.lineTo(IX + c1 + c2, cy + metaH);
        ctx.stroke();

        const cols = [
          { x: IX, k: "出行日期", v: `${dmy(r.start_date)} — ${dmy(lastDate())}`, sub: "" },
          { x: IX + c1 + 16, k: "行程周期", v: `${s.day_count} 天 ${nights(s.day_count)} 晚`, sub: "" },
          {
            x: IX + c1 + c2 + 16, k: "人数与预算",
            v: `${s.people} 人 · 合计 ${yuan(s.total_cost)}`,
            sub: `${s.budget_limit ? `预算上限 ${yuan(s.budget_limit)}` : "预算不限"} · 人均约 ${yuan((DATA.budget && DATA.budget.per_person) || Math.round(s.total_cost / Math.max(1, s.people)))}`,
          },
        ];
        cols.forEach((col) => {
          ctx.fillStyle = "#94A3B8";
          ctx.font = "500 10px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
          ctx.fillText(col.k, col.x, cy + 20);
          ctx.fillStyle = "#1A1A1C";
          ctx.font = "600 18px 'Noto Serif SC',Songti SC,SimSun,serif";
          ctx.fillText(col.v, col.x, cy + 46);
          if (col.sub) {
            ctx.fillStyle = "#64748B";
            ctx.font = "400 11px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
            ctx.fillText(col.sub, col.x, cy + 64);
          }
        });
      }
      cy += metaH + 18;

      // 多人偏好折中卡（仅多人行程）
      if (grp) {
        const tags = [
          `${grp.members || s.people} 人同行`,
          `节奏：${PACE_CN[grp.pace] || "正常节奏"}`,
          grp.mobility === "less_walk" ? "体力：少走路优先" : "体力：正常步行",
        ];
        if (grp.tastes && grp.tastes.length) tags.push(`口味：${grp.tastes.join(" / ")}`);
        if (grp.spot_types && grp.spot_types.length) tags.push(`想看：${grp.spot_types.join(" / ")}`);
        if (grp.avoid && grp.avoid.length) tags.push(`全组忌口：${grp.avoid.join("、")}`);
        const tagH = drawPillFlow(ctx, IX + 14, cy + 32, IW - 28, tags, true);
        const boxH = 38 + tagH + 8;
        if (!dry) {
          roundRect(ctx, IX, cy, IW, boxH, 10);
          ctx.fillStyle = "rgba(15, 118, 110, 0.08)";
          ctx.fill();
          ctx.strokeStyle = "rgba(15, 118, 110, 0.22)";
          ctx.lineWidth = 1; ctx.stroke();

          ctx.fillStyle = "#0F766E";
          ctx.font = "700 12px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
          ctx.fillText("多人同行 · 偏好折中方案", IX + 14, cy + 20);
          const names = (grp.names || (DATA.meta.group.members || [])).filter(Boolean);
          if (names.length) {
            ctx.fillStyle = "#64748B"; ctx.font = "400 11px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
            ctx.textAlign = "right";
            ctx.fillText(`成员：${names.join("、")}`, IX + IW - 14, cy + 20);
            ctx.textAlign = "left";
          }
          drawPillFlow(ctx, IX + 14, cy + 32, IW - 28, tags, false);
        }
        cy += boxH + 18;
      }

      // 引文
      ctx.font = "400 13.5px 'Noto Serif SC',Songti SC,SimSun,serif";
      const ledeLines = wrapLines(ctx, "每天独立一页，页首附当日专属路线图；图上数字编号与下方时间轴一一对应，沿途标注推荐交通与实用贴士，打开即走，省心不赶路。", IW, 3);
      if (!dry) {
        ctx.fillStyle = "#3F3F46";
        ledeLines.forEach((ln, li) => ctx.fillText(ln, IX, cy + 16 + li * 24));
      }
      cy += ledeLines.length * 24 + 22;

      // 封面逐日目录索引
      if (!dry) {
        ctx.strokeStyle = "#E2DFD7"; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(IX, cy); ctx.lineTo(IX + IW, cy); ctx.stroke();
      }
      days.forEach((d) => {
        const rowH = 52;
        if (!dry) {
          ctx.fillStyle = "#0F766E";
          ctx.font = "600 13px 'Noto Serif SC',Songti SC,serif";
          ctx.fillText(`D${d.day_index}`, IX, cy + 22);

          ctx.fillStyle = "#1A1A1C";
          ctx.font = "600 13px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
          ctx.fillText(dayTheme(d), IX + 46, cy + 22);

          const preview = (d.items || []).slice(0, 4).map((x) => trimLabel(x.name, 8)).join(" → ") || "自由安排";
          ctx.fillStyle = "#64748B";
          ctx.font = "400 11.5px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
          ctx.fillText(`${dmy(d.date)} ${d.weekday || ""} · ${preview}`, IX + 46, cy + 40);

          ctx.textAlign = "right";
          ctx.fillText(`${(d.items || []).length} 个地点`, IX + IW, cy + 22);
          ctx.fillText(yuan(d.day_cost), IX + IW, cy + 40);
          ctx.textAlign = "left";

          ctx.strokeStyle = "#ECEAE3"; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(IX, cy + rowH); ctx.lineTo(IX + IW, cy + rowH); ctx.stroke();
        }
        cy += rowH;
      });

      // 封面底栏
      cy += 22;
      if (!dry) {
        ctx.fillStyle = "#1A1A1C";
        ctx.font = "600 12.5px 'Noto Serif SC',Songti SC,serif";
        ctx.fillText("每天一页 · 附当日专属路线图", IX, cy + 12);
        ctx.fillStyle = "#94A3B8";
        ctx.font = "400 10.5px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
        ctx.fillText(`共 ${totalPages} 页（封面 + D1–D${totalDays} + 预算与贴士）`, IX, cy + 28);
        ctx.textAlign = "right";
        ctx.fillText("门票与价格为参考价，以现场为准", IX + IW, cy + 12);
        ctx.fillText(`生成于 ${todayStr()}`, IX + IW, cy + 28);
        ctx.textAlign = "left";
      }
      return (cy + 50) - y0;
    };

    const coverH = drawCover(y, true);
    drawCardFrame(y, coverH);
    if (!measure) drawCover(y, false);
    y += coverH + 18;

    // =========================================================================
    // 卡 2..N+1：逐日行程卡（1:1 复刻 daySheet）
    // =========================================================================
    days.forEach((d) => {
      const drawDay = (y0, dry) => {
        const items = d.items || [];
        let cy = y0 + 26;

        // 1. 页眉：D1 + 日期星期 + 天气/体力胶囊 + 右侧站点数
        if (!dry) {
          ctx.fillStyle = "#0F766E";
          ctx.font = "600 34px 'Noto Serif SC',Songti SC,serif";
          ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
          const dLabel = `D${d.day_index}`;
          ctx.fillText(dLabel, IX, cy + 24);
          let hx = IX + ctx.measureText(dLabel).width + 14;

          ctx.fillStyle = "#1A1A1C";
          ctx.font = "650 13px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
          const dateTxt = `${dmy(d.date)} · ${d.weekday || ""}`;
          ctx.fillText(dateTxt, hx, cy + 22);
          hx += ctx.measureText(dateTxt).width + 12;

          const w = d.weather;
          if (w) {
            const wWarn = w.rain_prob >= 50;
            const wTxt = `${wWarn ? "🌧" : "🌤"} ${w.condition} ${w.temp_low}–${w.temp_high}°${wWarn ? " · 带伞" : ""}`;
            hx += drawPill(ctx, hx, cy + 6, wTxt, {
              h: 21, padX: 8,
              bg: wWarn ? "rgba(217,119,6,0.10)" : "#F5F4EE",
              border: wWarn ? "rgba(217,119,6,0.28)" : "#ECEAE3",
              color: wWarn ? "#B45309" : "#334155",
              font: "500 10.5px -apple-system,PingFang SC,Microsoft YaHei,sans-serif",
            }) + 6;
          }
          if (d.walk_level) {
            drawPill(ctx, hx, cy + 6, WALK_LABEL[d.walk_level] || "体力适中", {
              h: 21, padX: 8, bg: "#F5F4EE", border: "#ECEAE3", color: "#334155",
              font: "500 10.5px -apple-system,PingFang SC,Microsoft YaHei,sans-serif",
            });
          }

          ctx.fillStyle = "#94A3B8";
          ctx.font = "400 11.5px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
          ctx.textAlign = "right";
          ctx.fillText(`${items.length} 个地点`, IX + IW, cy + 22);
          ctx.textAlign = "left";

          ctx.strokeStyle = "#E2DFD7"; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(IX, cy + 36); ctx.lineTo(IX + IW, cy + 36); ctx.stroke();
        }
        cy += 64;

        // 2. 当日主题行
        if (!dry) {
          ctx.fillStyle = "#1A1A1C";
          ctx.font = "600 19px 'Noto Serif SC',Songti SC,serif";
          ctx.fillText(dayTheme(d), IX, cy);
          ctx.fillStyle = "#64748B";
          ctx.font = "400 11.5px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
          ctx.textAlign = "right";
          ctx.fillText("当日路线与逐项贴士", IX + IW, cy);
          ctx.textAlign = "left";
        }
        cy += 16;

        // 3. 当日专属矢量路线地图（按 680:268 严格同比例，无损叠放高德真实底图）
        const geo = getDayGeometry(d);
        if (geo.stops.length >= 2 && geo.allCoords.length >= 2) {
          const mapH = Math.round((IW * MAP_H) / MAP_W);
          if (!dry) {
            drawCanvasDayMap(ctx, d, IX, cy, IW, mapH);
            ctx.fillStyle = "#1A1A1C";
            ctx.font = "600 11.5px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
            ctx.fillText("当日动线：", IX, cy + mapH + 18);
            const kw = ctx.measureText("当日动线：").width;
            ctx.fillStyle = "#64748B";
            ctx.font = "400 11.5px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
            ctx.fillText(dayLegSummary(d), IX + kw, cy + mapH + 18);

            // 右侧颜色图例
            const lgItems = [
              { label: "游玩", col: "#0F766E", sq: false },
              { label: "餐饮", col: "#B45309", sq: false },
              { label: "住宿", col: "#4F46E5", sq: true },
            ];
            let lx = IX + IW;
            ctx.font = "400 10.5px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
            for (let li = lgItems.length - 1; li >= 0; li--) {
              const lg = lgItems[li];
              const tw = ctx.measureText(lg.label).width;
              lx -= tw;
              ctx.fillStyle = "#94A3B8";
              ctx.fillText(lg.label, lx, cy + mapH + 18);
              lx -= 13;
              ctx.fillStyle = "#FCFBF8"; ctx.strokeStyle = lg.col; ctx.lineWidth = 1.6;
              if (lg.sq) {
                roundRect(ctx, lx, cy + mapH + 10.5, 8, 8, 2);
                ctx.fill(); ctx.stroke();
              } else {
                ctx.beginPath(); ctx.arc(lx + 4, cy + mapH + 14.5, 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
              }
              lx -= 12;
            }
          }
          cy += mapH + 34;
        }

        // 4. 时间轴 + 圆周旅迹式站点提示卡
        const TIME_W = 58;
        const RAIL_X = IX + TIME_W + 10;
        const BODY_X = IX + TIME_W + 24;
        const BODY_W = IW - (TIME_W + 24);
        let stopNum = 0;

        items.forEach((it, idx) => {
          const isFirst = idx === 0;
          const isLast = idx === items.length - 1;
          const isHotel = it.type === "hotel";
          if (!isHotel) stopNum += 1;

          // 段间交通连接行
          if (idx > 0 && it.transport && (it.transport.from_prev_min || it.transport.distance_km || it.transport.custom)) {
            const legH = 26;
            if (!dry) {
              ctx.strokeStyle = "#D4D1C7"; ctx.lineWidth = 1.5;
              ctx.beginPath(); ctx.moveTo(RAIL_X, cy); ctx.lineTo(RAIL_X, cy + legH); ctx.stroke();

              const mode = it.transport.mode || "walk";
              const mText = MODE_LABEL[mode] || mode;
              const kmPart = it.transport.distance_km ? `约 ${it.transport.distance_km} 公里` : "";
              const minPart = it.transport.from_prev_min ? `${it.transport.from_prev_min} 分钟` : "";
              const farePart = it.transport.fare ? yuan(it.transport.fare) : "";
              const legPieces = [mText, kmPart, minPart, farePart].filter(Boolean);
              ctx.fillStyle = "#64748B";
              ctx.font = "500 11.5px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
              ctx.fillText(`↳ ${legPieces.join(" · ")}`, BODY_X, cy + 16);
            }
            cy += legH;
          }

          // 计算提示卡与标签高度
          const tipText = buildStopTipText(it);
          ctx.font = "400 11.5px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
          const tipLines = wrapLines(ctx, tipText, BODY_W - 68, 4);
          const tagItems = [];
          (it.group_reasons || []).forEach((gr) => {
            if (gr) tagItems.push({ text: `✦ ${gr}`, group: true });
          });
          (it.labels || []).forEach((lb) => {
            if (lb !== "住宿" && lb !== "已改") tagItems.push({ text: lb, warn: false });
          });
          (it.warnings || []).forEach((wn) => {
            if (wn && wn.message) tagItems.push({ text: `⚠ ${wn.message}`, warn: true });
          });
          const tagsH = tagItems.length ? drawPillFlow(ctx, BODY_X + 56, 0, BODY_W - 68, tagItems, true) + 6 : 0;
          const tipBoxH = 30 + tipLines.length * 18 + tagsH + 8;
          const stopH = 42 + tipBoxH + 12;

          if (!dry) {
            const dotColor = it.type === "food" ? "#B45309" : (isHotel ? "#4F46E5" : (it.type === "transport" ? "#0284C7" : "#0F766E"));
            // 左侧叠放时间列
            ctx.fillStyle = "#1A1A1C";
            ctx.font = "600 12px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
            ctx.fillText(it.start_time || "", IX, cy + 16);
            ctx.fillStyle = "#94A3B8";
            ctx.font = "400 10.5px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
            ctx.fillText(it.duration_min ? (it.end_time || "") : (isHotel ? "入住" : ""), IX, cy + 31);

            // 中央时间轴竖线 + 空心圆点/方块
            ctx.strokeStyle = "#D4D1C7"; ctx.lineWidth = 1.5;
            const railTop = isFirst ? cy + 16 : cy;
            const railBot = isLast ? cy + 16 : cy + stopH;
            if (railBot > railTop) {
              ctx.beginPath(); ctx.moveTo(RAIL_X, railTop); ctx.lineTo(RAIL_X, railBot); ctx.stroke();
            }
            ctx.fillStyle = "#FCFBF8"; ctx.strokeStyle = dotColor; ctx.lineWidth = 2;
            if (isHotel) {
              roundRect(ctx, RAIL_X - 5.5, cy + 10.5, 11, 11, 3);
              ctx.fill(); ctx.stroke();
            } else {
              ctx.beginPath(); ctx.arc(RAIL_X, cy + 16, 5.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            }

            // 分类 34×34 圆角图标
            drawCategoryIcon(ctx, it.type, BODY_X, cy + 4, 34);

            // 分类眉标 + 编号名称
            const titleX = BODY_X + 44;
            ctx.fillStyle = dotColor;
            ctx.font = "600 10px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
            ctx.fillText(TYPE_LABEL[it.type] || "游玩", titleX, cy + 14);
            ctx.fillStyle = "#1A1A1C";
            ctx.font = "700 14.5px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
            const prefix = isHotel ? "宿 · " : `${stopNum}. `;
            ctx.fillText(trimLabel(prefix + it.name, 26), titleX, cy + 32);

            // 右侧价格 + 人数/房数拆解
            const bd = it.cost_breakdown || {};
            const pure = (Number(bd.ticket) || 0) + (Number(bd.food) || 0) + (Number(bd.hotel) || 0)
              + (it.type === "transport" ? (Number(bd.transport) || 0) : 0);
            ctx.textAlign = "right";
            ctx.fillStyle = "#1A1A1C";
            ctx.font = "650 13px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
            ctx.fillText(yuan(pure), IX + IW, cy + 22);
            if (it.qty > 1 && pure > 0) {
              ctx.fillStyle = "#94A3B8";
              ctx.font = "400 10px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
              ctx.fillText(`${yuan(it.unit_price)} × ${it.qty}${it.qty_label || "人"}`, IX + IW, cy + 35);
            }
            ctx.textAlign = "left";

            // 柔和圆角提示卡（与预览 .hb-tip-box 完全一致）
            const bx = BODY_X + 44;
            const by = cy + 42;
            const bw = BODY_W - 44;
            roundRect(ctx, bx, by, bw, tipBoxH, 10);
            ctx.fillStyle = "#F5F4EE";
            ctx.fill();
            ctx.strokeStyle = "#ECEAE3"; ctx.lineWidth = 1; ctx.stroke();

            const tRange = it.duration_min
              ? `${it.start_time} – ${it.end_time} · 建议停留 ${fmtDur(it.duration_min)}`
              : (isHotel ? `${it.start_time} 起办理入住` : `${it.start_time} 出发`);
            ctx.fillStyle = "#334155";
            ctx.font = "650 11.5px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
            ctx.fillText(tRange, bx + 12, by + 20);

            ctx.fillStyle = "#64748B";
            ctx.font = "400 11.5px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
            tipLines.forEach((ln, li) => ctx.fillText(ln, bx + 12, by + 39 + li * 18));

            if (tagItems.length) {
              drawPillFlow(ctx, bx + 12, by + 30 + tipLines.length * 18 + 4, bw - 24, tagItems, false);
            }
          }
          cy += stopH;
        });

        // 5. 三列页脚
        cy += 10;
        if (!dry) {
          ctx.strokeStyle = "#E2DFD7"; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(IX, cy); ctx.lineTo(IX + IW, cy); ctx.stroke();
          ctx.fillStyle = "#0F766E";
          ctx.font = "700 13px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
          ctx.fillText(`当日 ${yuan(d.day_cost)}`, IX, cy + 22);
          ctx.fillStyle = "#94A3B8";
          ctx.font = "400 10px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
          ctx.textAlign = "center";
          ctx.fillText("门票与价格为参考价，以现场为准", IX + IW / 2, cy + 21);
          ctx.textAlign = "right";
          ctx.fillText(`D${d.day_index} / ${totalDays}`, IX + IW, cy + 21);
          ctx.textAlign = "left";
        }
        return (cy + 42) - y0;
      };

      const dh = drawDay(y, true);
      drawCardFrame(y, dh);
      if (!measure) drawDay(y, false);
      y += dh + 18;
    });

    // =========================================================================
    // 末卡：预算总览与行前贴士卡（1:1 复刻 tipsAndBudgetSheet）
    // =========================================================================
    const drawTipsCard = (y0, dry) => {
      const b = DATA.budget || {};
      const cats = b.categories || [];
      const tips = DATA.tips || {};
      const packing = tips.packing || ["身份证 / 学生证等优惠证件", "充电宝与数据线", "舒适防滑步行鞋", "晴雨两用伞", "常用个人药品"];
      const allNotes = [];
      (tips.weather_tips || []).forEach((wt) => {
        if (wt && wt.message) allNotes.push(`D${wt.day_index}（${dmy(wt.date)}）：${wt.message}`);
      });
      (tips.season_notes || []).forEach((sn) => {
        const m = typeof sn === "string" ? sn : (sn && sn.message);
        if (m) allNotes.push(m);
      });
      if (!allNotes.length) {
        allNotes.push("热门博物馆与景区建议提前 1–3 天在官方小程序预约，周一多为闭馆日。");
        allNotes.push("行程中时间与价格均为参考估算，请根据当日天气与排队情况灵活调整。");
      }

      let cy = y0 + 26;
      if (!dry) {
        ctx.fillStyle = "#0F766E";
        ctx.font = "600 26px 'Noto Serif SC',Songti SC,serif";
        ctx.fillText("TIPS", IX, cy + 20);
        ctx.fillStyle = "#1A1A1C";
        ctx.font = "650 13.5px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
        ctx.fillText("预算总览与行前贴士", IX + 76, cy + 18);
        ctx.fillStyle = "#94A3B8";
        ctx.font = "400 11.5px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
        ctx.textAlign = "right";
        ctx.fillText("出发前速查", IX + IW, cy + 18);
        ctx.textAlign = "left";
        ctx.strokeStyle = "#E2DFD7"; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(IX, cy + 32); ctx.lineTo(IX + IW, cy + 32); ctx.stroke();
      }
      cy += 48;

      // 预算四类仪表面板
      const bCardH = 148;
      if (!dry) {
        roundRect(ctx, IX, cy, IW, bCardH, 12);
        ctx.fillStyle = "#F5F4EE"; ctx.fill();
        ctx.strokeStyle = "#ECEAE3"; ctx.lineWidth = 1; ctx.stroke();

        ctx.fillStyle = "#64748B";
        ctx.font = "400 11px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
        ctx.fillText("全程预估总花销", IX + 16, cy + 22);
        ctx.fillStyle = "#1A1A1C";
        ctx.font = "700 24px 'Noto Serif SC',Songti SC,serif";
        ctx.fillText(yuan(b.total), IX + 16, cy + 50);

        const rightSub = `${b.limit ? `预算上限 ${yuan(b.limit)}${b.over_budget ? `（超约 ${yuan(b.over_amount)}）` : "（预算可控）"}` : "预算不限"} · 人均约 ${yuan(b.per_person || b.total)}`;
        ctx.fillStyle = "#64748B";
        ctx.font = "400 12px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
        ctx.textAlign = "right";
        ctx.fillText(rightSub, IX + IW - 16, cy + 48);
        ctx.textAlign = "left";

        // 四色占比进度条
        const barX = IX + 16, barY = cy + 64, barW = IW - 32;
        roundRect(ctx, barX, barY, barW, 8, 4);
        ctx.fillStyle = "#ECEAE3"; ctx.fill();
        let bx = barX;
        cats.forEach((c) => {
          const sw = Math.max(0, Math.round((c.ratio || 0) * barW));
          if (sw > 1) {
            roundRect(ctx, bx, barY, Math.max(4, sw - 2), 8, 4);
            ctx.fillStyle = CAT_COLORS[c.key] || "#0F766E";
            ctx.fill();
            bx += sw;
          }
        });

        // 四类白色小卡
        const gap = 10;
        const cw = (barW - gap * 3) / 4;
        cats.slice(0, 4).forEach((c, ci) => {
          const cx0 = barX + ci * (cw + gap);
          const cy0 = cy + 84;
          roundRect(ctx, cx0, cy0, cw, 50, 9);
          ctx.fillStyle = "#FCFBF8"; ctx.fill();
          ctx.strokeStyle = "#ECEAE3"; ctx.lineWidth = 1; ctx.stroke();

          ctx.fillStyle = CAT_COLORS[c.key] || "#0F766E";
          ctx.beginPath(); ctx.arc(cx0 + 14, cy0 + 17, 3.5, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "#64748B";
          ctx.font = "400 11px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
          ctx.fillText(c.label || c.key, cx0 + 23, cy0 + 21);

          ctx.fillStyle = "#1A1A1C";
          ctx.font = "700 14px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
          const amtTxt = yuan(c.amount);
          ctx.fillText(amtTxt, cx0 + 11, cy0 + 40);
          const aw = ctx.measureText(amtTxt).width;
          ctx.fillStyle = "#94A3B8";
          ctx.font = "400 10.5px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
          ctx.fillText(`${Math.round((c.ratio || 0) * 100)}%`, cx0 + 16 + aw, cy0 + 40);
        });
      }
      cy += bCardH + 26;

      // 行前物品清单（两列）
      if (!dry) {
        ctx.fillStyle = "#1A1A1C";
        ctx.font = "600 15.5px 'Noto Serif SC',Songti SC,serif";
        ctx.fillText("行前物品清单（可勾选携带）", IX, cy);
      }
      cy += 14;
      const colW = (IW - 14) / 2;
      const rowsN = Math.ceil(packing.length / 2);
      for (let ri = 0; ri < rowsN; ri++) {
        for (let ci = 0; ci < 2; ci++) {
          const item = packing[ri * 2 + ci];
          if (!item) continue;
          const px0 = IX + ci * (colW + 14);
          const py0 = cy + ri * 34;
          if (!dry) {
            roundRect(ctx, px0, py0, colW, 28, 8);
            ctx.fillStyle = "#F5F4EE"; ctx.fill();
            roundRect(ctx, px0 + 10, py0 + 8, 12, 12, 3);
            ctx.strokeStyle = "#64748B"; ctx.lineWidth = 1.4; ctx.stroke();
            ctx.fillStyle = "#334155";
            ctx.font = "400 12px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
            ctx.fillText(trimLabel(item, 22), px0 + 30, py0 + 18.5);
          }
        }
      }
      cy += rowsN * 34 + 22;

      // 天气与避坑提醒
      if (!dry) {
        ctx.fillStyle = "#1A1A1C";
        ctx.font = "600 15.5px 'Noto Serif SC',Songti SC,serif";
        ctx.fillText("天气与避坑提醒", IX, cy);
      }
      cy += 16;
      ctx.font = "400 12px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
      allNotes.forEach((n) => {
        const lns = wrapLines(ctx, n, IW - 16, 3);
        if (!dry) {
          ctx.fillStyle = "#0F766E";
          ctx.beginPath(); ctx.arc(IX + 4, cy + 5, 2.2, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "#334155";
          lns.forEach((ln, li) => ctx.fillText(ln, IX + 14, cy + 9 + li * 19));
        }
        cy += lns.length * 19 + 6;
      });

      // 出行寄语
      if (tips.note) {
        cy += 8;
        ctx.font = "400 12px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
        const nLns = wrapLines(ctx, `出行寄语：${tips.note}`, IW - 28, 5);
        const nh = 20 + nLns.length * 19;
        if (!dry) {
          roundRect(ctx, IX, cy, IW, nh, 10);
          ctx.fillStyle = "rgba(15, 118, 110, 0.08)"; ctx.fill();
          ctx.fillStyle = "#0F766E";
          ctx.fillRect(IX, cy, 3.5, nh);
          ctx.fillStyle = "#334155";
          nLns.forEach((ln, li) => ctx.fillText(ln, IX + 14, cy + 20 + li * 19));
        }
        cy += nh + 10;
      }

      // 末页底栏
      cy += 14;
      if (!dry) {
        ctx.strokeStyle = "#E2DFD7"; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(IX, cy); ctx.lineTo(IX + IW, cy); ctx.stroke();
        ctx.fillStyle = "#0F766E";
        ctx.font = "700 13px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
        ctx.fillText(`全程 ${yuan(b.total)}`, IX, cy + 22);
        ctx.fillStyle = "#94A3B8";
        ctx.font = "400 10px -apple-system,PingFang SC,Microsoft YaHei,sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("闲行智策 · WanderWise · 把松弛留给风景", IX + IW / 2, cy + 21);
        ctx.textAlign = "right";
        ctx.fillText(`末页 / 共 ${totalPages} 页`, IX + IW, cy + 21);
        ctx.textAlign = "left";
      }
      return (cy + 42) - y0;
    };

    const tipsH = drawTipsCard(y, true);
    drawCardFrame(y, tipsH);
    if (!measure) drawTipsCard(y, false);
    y += tipsH + OUTER_PAD;

    return y;
  }

  async function exportLongPng() {
    if (!DATA) return;
    const btn = document.getElementById("export-png");
    const prevTxt = btn ? btn.textContent : "";
    if (btn) { btn.disabled = true; btn.textContent = "正在生成高清长图…"; }

    try {
      // 确保所有高德真实底图已加载完成再绘制长图
      if (ROUTE_AMAP) {
        const waits = (DATA.days || []).map((d) => {
          const geo = getDayGeometry(d);
          if (geo.stops.length < 2 || geo.allCoords.length < 2) return null;
          const view = calcMercatorView(geo.allCoords, MAP_W, MAP_H, 72, 46);
          const entry = ensureDayBasemap(d.day_index, view);
          return entry && entry.promise;
        }).filter(Boolean);
        if (waits.length) await Promise.all(waits);
      }

      const W = 760;
      const DPR = 2;

      // Pass 1：精确测算总高度（保证零裁切、零多余留白）
      const probe = document.createElement("canvas").getContext("2d");
      const totalH = Math.ceil(renderPosterPass(probe, W, true));

      // Pass 2：2× Retina 高清绘制（完整复刻预览界面所有 UI 卡片）
      const canvas = document.createElement("canvas");
      const cappedH = Math.min(totalH, 15500);
      canvas.width = W * DPR;
      canvas.height = cappedH * DPR;
      const ctx = canvas.getContext("2d");
      ctx.scale(DPR, DPR);

      // 暖灰外衬背景（与手册预览一致，衬托每页宣纸卡片）
      ctx.fillStyle = "#EBE9E2";
      ctx.fillRect(0, 0, W, cappedH);

      renderPosterPass(ctx, W, false);

      const link = document.createElement("a");
      link.download = `闲行智策-${DATA.request.destination || "行程"}${DATA.summary.day_count}日手册.png`;
      link.href = canvas.toDataURL("image/png");
      link.click();
    } catch (e) {
      alert("导出长图失败，请改用「打印 / 存为 PDF」：" + (e.message || e));
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = prevTxt; }
    }
  }

  window.HB_EXPORT_PNG = exportLongPng;

  async function load() {
    const sheetsEl = document.getElementById("sheets");
    if (!TRIP_ID) {
      sheetsEl.innerHTML = `<section class="sheet"><p>缺少行程编号，请从行程详情页进入。</p></section>`;
      return;
    }
    try {
      const res = await fetch(`/api/trips/${encodeURIComponent(TRIP_ID)}`);
      if (!res.ok) throw new Error("行程不存在或已被删除");
      DATA = await res.json();
      await loadRouteAndPoints();

      const dest = (DATA.request && DATA.request.destination) || "";
      const totalDays = (DATA.days || []).length;
      document.title = `${dest} ${DATA.summary.day_count} 日 · 行程手册 · 闲行智策`;

      sheetsEl.innerHTML =
        coverSheet() +
        (DATA.days || []).map((d) => daySheet(d, totalDays)).join("") +
        tipsAndBudgetSheet(totalDays);

      renderDayTabs();

      const planHref = `/plan.html?trip=${encodeURIComponent(TRIP_ID)}`;
      const back = document.getElementById("back");
      const backBrand = document.getElementById("back-brand");
      if (back) back.href = planHref;
      if (backBrand) backBrand.href = planHref;
    } catch (e) {
      sheetsEl.innerHTML = `<section class="sheet"><p>加载失败：${esc(e.message)}</p></section>`;
    }
  }

  const askRate = () => {
    try {
      const label = (DATA && DATA.summary && DATA.summary.title) || "";
      if (window.WW_FEEDBACK && window.WW_FEEDBACK.openExportRating) {
        setTimeout(() => window.WW_FEEDBACK.openExportRating(label), 400);
      }
    } catch (e) { /* 评分弹窗失败不影响导出 */ }
  };

  const printBtn = document.getElementById("print");
  if (printBtn) printBtn.onclick = () => { window.print(); askRate(); };
  const pngBtn = document.getElementById("export-png");
  if (pngBtn) pngBtn.onclick = async () => { await exportLongPng(); askRate(); };

  load();
})();
