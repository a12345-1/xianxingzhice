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
      ${coverMap()}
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
      ${items}
      <div class="foot">当日 ${yuan(d.day_cost)} · 闲行智策</div>
    </section>`;
}

let MAP_LAYERS = [];

function coverMap() {
  if (!MAP_LAYERS.length) return "";
  const imgs = MAP_LAYERS.map((u, k) => `
    <img src="${u}" alt="路线图" style="position:absolute;inset:0;width:100%;height:100%;opacity:${k === 0 ? 1 : 0.99}" />`).join("");
  return `<div class="hb-map" style="position:relative;width:100%;padding-bottom:42%;margin-top:22px;border-radius:10px;overflow:hidden;background:#eef1f5">${imgs}</div>`;
}

async function loadMapLayers() {
  try {
    const r = await fetch(`/api/trips/${encodeURIComponent(TRIP_ID)}/map`);
    if (!r.ok) return;
    const m = await r.json();
    MAP_LAYERS = m.layers || [];
  } catch (e) { /* 没地图也能正常导出 */ }
}

async function load() {
  try {
    const res = await fetch(`/api/trips/${encodeURIComponent(TRIP_ID)}`);
    if (!res.ok) throw new Error("行程不存在");
    DATA = await res.json();
    await loadMapLayers();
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
