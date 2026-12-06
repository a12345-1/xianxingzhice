/* 行程手册：封面 + 目录 + 逐日明细（A4 打印友好） */
const TRIP_ID = new URLSearchParams(location.search).get("trip") || "";
const TYPE_LABEL = { spot: "游玩", food: "用餐", hotel: "住宿", transport: "交通" };
const MODE_LABEL = { walk: "步行", bus: "公交", taxi: "打车", drive: "驾车" };

let DATA = null;

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => (
  { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const yuan = (n) => "¥" + Math.round(Number(n) || 0);

function dmy(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  return `${Number(m)}.${d}`;
}

function nights(days) {
  return Math.max(0, days - 1);
}

function cover() {
  const r = DATA.request, s = DATA.summary;
  const dest = r.destination || "";
  const origin = (DATA.meta && DATA.meta.origin) || r.origin || "";
  const route = origin ? `${origin} → ${dest}` : dest;
  return `
    <section class="sheet cover">
      <h1>${esc(dest)} ${s.day_count} 日 · ${esc(themeOf())}</h1>
      <div class="sub">${esc(route)} · 共 ${s.item_count} 个地点</div>
      <div class="big">
        ${esc(r.start_date || "")} — ${esc(lastDate())} · ${s.day_count} 天 ${nights(s.day_count)} 晚<br/>
        人数 ${s.people} 人 · 预算 ${s.budget_limit ? yuan(s.budget_limit) : "不限"} · 合计 ${yuan(s.total_cost)}
      </div>
      <div class="badge">闲行智策 · 行程手册</div>
    </section>`;
}

function themeOf() {
  const d = (DATA.days || [])[0];
  return (d && d.theme) ? d.theme : "自由行";
}

function lastDate() {
  const days = DATA.days || [];
  return days.length ? days[days.length - 1].date : "";
}

function toc() {
  const rows = (DATA.days || []).map((d) => `
    <div class="toc-day">
      <h3>D${d.day_index} · ${esc(dmy(d.date))} ${esc(d.weekday || "")}</h3>
      <div class="muted">${esc(d.theme || "")} · ${d.items.length} 个地点</div>
      <ol>${d.items.map((i) => `<li>${esc(i.name)}</li>`).join("")}</ol>
    </div>`).join("");
  return `<section class="sheet"><h2 style="margin:0 0 6px;font-size:18px">目录</h2>
    <div class="muted" style="font-size:12px">${esc(DATA.request.start_date || "")} — ${esc(lastDate())} · ${DATA.summary.day_count} 天 ${nights(DATA.summary.day_count)} 晚</div>
    ${rows}</section>`;
}

function daySheet(d) {
  const legs = [];
  let prev = null;
  const items = d.items.map((it) => {
    if (prev && it.transport && it.transport.from_prev_min) {
      const mode = MODE_LABEL[it.transport.mode] || it.transport.mode;
      const fare = it.transport.fare ? ` · ${yuan(it.transport.fare)}` : "";
      legs.push(`<div class="leg">${esc(mode)} · ${it.transport.from_prev_min} 分钟${fare}</div>`);
    } else {
      legs.push("");
    }
    prev = it;

    const time = it.duration_min
      ? `${it.start_time} 至 ${it.end_time}`
      : it.start_time;
    const kind = TYPE_LABEL[it.type] || it.type;
    const memo = it.memo ? `<div class="memo">${esc(it.memo)}</div>` : "";
    return `
      ${legs[legs.length - 1]}
      <div class="it ${it.type === "transport" ? "transport" : ""}">
        <div class="time">${esc(time)}</div>
        <div class="body">
          <div class="name">${esc(it.name)}<span class="kind">${esc(kind)}</span></div>
          ${memo}
        </div>
      </div>`;
  }).join("");

  return `
    <section class="sheet">
      <div class="day-head">
        <span class="d">D${d.day_index}</span>
        <span class="t">${esc(d.date)} · ${esc(d.weekday || "")} · ${d.items.length} 个地点</span>
      </div>
      <h2 style="margin:0 0 10px;font-size:17px">${esc(d.theme || "当日安排")}</h2>
      ${dayMapSvg(d.day_index)}
      ${items}
      <div class="foot">当日 ${yuan(d.day_cost)} · 闲行智策</div>
    </section>`;
}

/* 每天的路线（来自 /route 的真实折线），按天分组后画成 SVG */
let ROUTE = {};

async function loadRoute() {
  try {
    const r = await fetch(`/api/trips/${encodeURIComponent(TRIP_ID)}/route`);
    if (!r.ok) return;
    const j = await r.json();
    (j.segments || []).forEach((seg) => {
      (ROUTE[seg.day] = ROUTE[seg.day] || []).push(seg);
    });
  } catch (e) { /* 没有路线就只列文字 */ }
}

function dayMapSvg(day) {
  const segs = ROUTE[day] || [];
  if (!segs.length) return "";

  const pts = [];
  segs.forEach((s) => (s.path || []).forEach((pt) => pts.push(pt)));
  if (pts.length < 2) return "";

  const lngs = pts.map((p) => p[0]);
  const lats = pts.map((p) => p[1]);
  const minLng = Math.min(...lngs), maxLng = Math.max(...lngs);
  const minLat = Math.min(...lats), maxLat = Math.max(...lats);
  const W = 640, H = 300, PAD = 26;
  const spanX = Math.max(maxLng - minLng, 1e-6);
  const spanY = Math.max(maxLat - minLat, 1e-6);
  const scale = Math.min((W - PAD * 2) / spanX, (H - PAD * 2) / spanY);
  const ox = (W - spanX * scale) / 2;
  const oy = (H - spanY * scale) / 2;
  const px = (lng) => ox + (lng - minLng) * scale;
  const py = (lat) => H - (oy + (lat - minLat) * scale);

  // 每个路段的折线
  const lines = segs.map((s) => {
    const d = (s.path || []).map((pt, i) =>
      `${i === 0 ? "M" : "L"}${px(pt[0]).toFixed(1)},${py(pt[1]).toFixed(1)}`).join(" ");
    return `<path d="${d}" fill="none" stroke="#2B4A8B" stroke-width="2.6"
             stroke-linecap="round" stroke-linejoin="round" opacity="0.75"/>`;
  }).join("");

  // 点位：当天起点 + 每段终点
  const stops = [];
  segs.forEach((s, i) => {
    if (i === 0 && s.path && s.path.length) stops.push({ p: s.path[0], n: s.from_seq });
    if (s.path && s.path.length) stops.push({ p: s.path[s.path.length - 1], n: s.to_seq });
  });
  const dots = stops.map((stop, i) => {
    const pt = stop.p;
    const label = Number.isFinite(stop.n) ? stop.n : i + 1;
    return `
    <circle cx="${px(pt[0]).toFixed(1)}" cy="${py(pt[1]).toFixed(1)}" r="11" fill="#2f6bd8" />
    <text x="${px(pt[0]).toFixed(1)}" y="${(py(pt[1]) + 4).toFixed(1)}" text-anchor="middle"
          font-size="11" font-weight="700" fill="#fff">${label}</text>`;
  }).join("");

  return `
    <div class="daymap">
      <svg viewBox="0 0 ${W} ${H}" width="100%" preserveAspectRatio="xMidYMid meet"
           style="display:block;border-radius:10px;background:#f3f6fa">
        ${lines}${dots}
      </svg>
    </div>`;
}

async function load() {
  try {
    const res = await fetch(`/api/trips/${encodeURIComponent(TRIP_ID)}`);
    if (!res.ok) throw new Error("行程不存在");
    DATA = await res.json();
    await loadRoute();
    document.title = `${DATA.request.destination} ${DATA.summary.day_count} 日 · 行程手册`;
    document.getElementById("sheets").innerHTML =
      cover() + toc() + (DATA.days || []).map(daySheet).join("");
    document.getElementById("back").href = `/plan.html?trip=${encodeURIComponent(TRIP_ID)}`;
  } catch (e) {
    document.getElementById("sheets").innerHTML =
      `<section class="sheet"><p>加载失败：${esc(e.message)}</p></section>`;
  }
}

document.getElementById("print").onclick = () => window.print();
load();
