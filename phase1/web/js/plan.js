/* P2 行程浏览与编辑 · Apple HIG 双端工作台
   PC 端（≥1024px）：左栏可编辑时间轴 + 右栏全高实时地图路线
   移动端（<1024px）：全屏地图 + 底部可拖拽高度的 iOS Bottom Sheet 抽屉 */
let TRIP_ID = qs("trip");
let DATA = null;
let DAY = 1;
let OPEN = null;        // 当前展开的条目
let DIRTY = false;
let pendingDelete = null;

/* ---------------- 移动端 iOS Bottom Sheet 三档 Detent 控制器 ---------------- */
const SHEET_DETENTS = {
  peek: 28,   // 重点浏览全屏地图
  half: 56,   // 默认中档：地图与时间轴均衡（Apple HIG medium detent）
  full: 88,   // 专注编辑行程时间轴
};
let sheetDetent = "half";

function applySheetDetent(name) {
  const sheet = document.getElementById("plan-sheet");
  const hint = document.getElementById("sheet-hint");
  if (!sheet) return;
  sheetDetent = name;
  const pct = SHEET_DETENTS[name] || 56;
  sheet.style.setProperty("--sheet-h", `${pct}dvh`);
  if (hint) {
    hint.textContent = name === "full"
      ? "下滑或轻点查看全屏地图"
      : (name === "peek" ? "上滑或轻点展开行程" : "拖动或轻点切换地图 / 行程高度");
  }
}

function initBottomSheet() {
  const sheet = document.getElementById("plan-sheet");
  const handle = document.getElementById("sheet-handle");
  if (!sheet || !handle) return;

  applySheetDetent("half");

  let dragging = false;
  let startY = 0;
  let startH = 0;
  let lastY = 0;
  let moved = false;

  handle.addEventListener("pointerdown", (ev) => {
    if (window.innerWidth >= 1024) return;
    dragging = true;
    moved = false;
    startY = lastY = ev.clientY;
    startH = sheet.getBoundingClientRect().height;
    sheet.classList.add("is-dragging");
    if (handle.setPointerCapture) handle.setPointerCapture(ev.pointerId);
  });

  handle.addEventListener("pointermove", (ev) => {
    if (!dragging) return;
    const dy = ev.clientY - startY;
    if (Math.abs(dy) > 4) moved = true;
    lastY = ev.clientY;
    const vh = window.innerHeight || 700;
    const minPx = Math.max(180, vh * 0.24);
    const maxPx = vh - 68;
    const nextH = Math.max(minPx, Math.min(maxPx, startH - dy));
    sheet.style.setProperty("--sheet-h", `${Math.round(nextH)}px`);
  });

  const finish = () => {
    if (!dragging) return;
    dragging = false;
    sheet.classList.remove("is-dragging");
    if (!moved) {
      // 轻点 Grabber 循环切换档位（同时照顾辅助功能用户）
      const order = ["half", "full", "peek"];
      const next = order[(order.indexOf(sheetDetent) + 1) % order.length];
      applySheetDetent(next);
      return;
    }
    const vh = window.innerHeight || 700;
    const curPct = (sheet.getBoundingClientRect().height / vh) * 100;
    const delta = startY - lastY; // 正值 = 向上拉
    if (delta > 60 && sheetDetent === "peek") { applySheetDetent("half"); return; }
    if (delta > 60 && sheetDetent === "half") { applySheetDetent("full"); return; }
    if (delta < -60 && sheetDetent === "full") { applySheetDetent("half"); return; }
    if (delta < -60 && sheetDetent === "half") { applySheetDetent("peek"); return; }

    // 按就近原则吸附
    const nearest = Object.keys(SHEET_DETENTS).reduce((a, b) =>
      Math.abs(SHEET_DETENTS[a] - curPct) <= Math.abs(SHEET_DETENTS[b] - curPct) ? a : b
    );
    applySheetDetent(nearest);
  };

  handle.addEventListener("pointerup", finish);
  handle.addEventListener("pointercancel", finish);
  handle.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" || ev.key === " ") {
      ev.preventDefault();
      const order = ["half", "full", "peek"];
      applySheetDetent(order[(order.indexOf(sheetDetent) + 1) % order.length]);
    }
  });
}

/* ---------------- 加载 ---------------- */
async function load() {
  if (!TRIP_ID) { location.href = "/app.html"; return; }

  // 顶栏「预算 / 贴士 / 导出手册」改为工作区内悬浮模态弹窗，不跳转离开当前页
  document.querySelectorAll("#top-links [data-tool-tab]").forEach((btn) => {
    btn.onclick = () => openToolModal(btn.dataset.toolTab);
  });
  const modal = document.getElementById("tool-modal");
  const mClose = document.getElementById("tool-modal-close");
  if (mClose) mClose.onclick = closeToolModal;
  if (modal) {
    modal.onclick = (ev) => { if (ev.target.id === "tool-modal") closeToolModal(); };
  }
  document.querySelectorAll("#tool-modal-tabs [data-mtab]").forEach((btn) => {
    btn.onclick = () => openToolModal(btn.dataset.mtab);
  });
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") closeToolModal();
  });

  try {
    DATA = await API.get(TRIP_ID);
    DAY = DATA.days.length ? DATA.days[0].day_index : 1;
    render();
    if (DATA.command && DATA.command.message) toast(DATA.command.message);
  } catch (e) {
    document.getElementById("items").innerHTML =
      `<div class="empty">${esc(e.message)}<br><br><a class="btn" href="/app.html">重新开始</a></div>`;
  }
}

/* ---------------- 悬浮工具模态弹窗（预算清单 / 出行贴士 / 行程手册） ---------------- */
function closeToolModal() {
  const modal = document.getElementById("tool-modal");
  if (modal) modal.classList.remove("open");
}

function openToolModal(tab) {
  if (!DATA) return;
  const modal = document.getElementById("tool-modal");
  const body = document.getElementById("tool-modal-body");
  const titleEl = document.getElementById("tool-modal-title");
  const subEl = document.getElementById("tool-modal-sub");
  if (!modal || !body) return;

  const titles = { budget: "预算清单", tips: "出行贴士", handbook: "行程手册预览" };
  if (titleEl) titleEl.textContent = titles[tab] || "行程工具";
  if (subEl) {
    const t = DATA.request || {};
    const s = DATA.summary || {};
    subEl.textContent = `${t.destination || ""} · ${s.day_count || 0} 天 · ${s.people || 1} 人`;
  }
  document.querySelectorAll("#tool-modal-tabs [data-mtab]").forEach((b) => {
    b.classList.toggle("on", b.dataset.mtab === tab);
  });

  if (tab === "budget") {
    body.innerHTML = renderBudgetModalHtml();
  } else if (tab === "tips") {
    body.innerHTML = renderTipsModalHtml();
  } else if (tab === "handbook") {
    const url = `/handbook.html?trip=${encodeURIComponent(TRIP_ID)}`;
    body.innerHTML = `
      <div class="tm-handbook-bar">
        <span class="tm-hb-note">支持浏览器直接打印或「另存为 PDF」离线随身携带</span>
        <div class="tm-hb-ops">
          <a class="btn-outline-sm" href="${url}" target="_blank" style="text-decoration:none;display:inline-flex;align-items:center">新窗口打开 ↗</a>
          <button type="button" class="btn-send-cmd" id="tm-hb-print" style="height:32px;padding:0 14px;font-size:12.5px">打印 / 存为 PDF</button>
        </div>
      </div>
      <iframe class="tm-handbook-frame" id="tm-handbook-frame" src="${url}" title="行程手册预览"></iframe>`;
    const pBtn = document.getElementById("tm-hb-print");
    if (pBtn) {
      pBtn.onclick = () => {
        const f = document.getElementById("tm-handbook-frame");
        if (f && f.contentWindow) f.contentWindow.print();
      };
    }
  }

  modal.classList.add("open");
}

function renderBudgetModalHtml() {
  const b = DATA.budget || {};
  const cats = b.categories || [];
  const colors = { ticket: "#0F766E", food: "#D97706", transport: "#0284C7", hotel: "#6366F1" };
  const pct = b.limit ? Math.round((b.total / b.limit) * 100) : 0;
  const barPct = Math.min(100, pct);
  const daysHtml = (DATA.days || []).map((d) => `
    <div class="tm-day-row">
      <span><b>D${d.day_index}</b> · ${esc((d.date || "").slice(5))} ${esc(d.weekday || "")}</span>
      <span class="tm-day-meta">${(d.items || []).length} 个站点</span>
      <strong>${yuan(d.day_cost)}</strong>
    </div>`).join("");

  const catHtml = cats.map((c) => `
    <div class="tm-cat-card">
      <div class="tm-cat-top">
        <span class="tm-cat-name"><i style="background:${colors[c.key] || "#0F766E"}"></i>${esc(c.label || c.key)}</span>
        <strong class="tm-cat-amt">${yuan(c.amount)}</strong>
      </div>
      <div class="tm-cat-track"><div style="width:${Math.min(100, Math.round((c.ratio || 0) * 100))}%;background:${colors[c.key] || "#0F766E"}"></div></div>
      <div class="tm-cat-foot">
        <span>占比 ${Math.round((c.ratio || 0) * 100)}%</span>
        ${c.high ? `<span class="tm-cat-high">占比偏高</span>` : ""}
      </div>
    </div>`).join("");

  const sugHtml = (b.suggestions || []).length
    ? `<div class="tm-sug-box"><h4>省钱与优化建议</h4><ul>${b.suggestions.map((s) => `<li>${esc(s)}</li>`).join("")}</ul></div>`
    : "";

  return `
    <div class="tm-budget-hero">
      <div>
        <div class="tm-k">全程预估总花销</div>
        <div class="tm-big ${b.over_budget ? "over" : ""}">${yuan(b.total)}${
          b.limit ? `<small> / 上限 ${yuan(b.limit)}（${pct}%）</small>` : `<small> · 预算不限</small>`}</div>
      </div>
      ${b.over_budget ? `<span class="dock-over-pill">超出约 ${yuan(b.total - b.limit)}</span>` : `<span class="tm-ok-pill">预算可控</span>`}
    </div>
    ${b.limit ? `<div class="sum-bar-track" style="height:6px;margin:12px 0 18px"><div class="sum-bar-fill ${b.over_budget ? "over" : ""}" style="width:${barPct}%"></div></div>` : `<div style="height:14px"></div>`}
    <div class="tm-cat-grid">${catHtml}</div>
    ${sugHtml}
    <div class="tm-sec-title">逐日花销明细</div>
    <div class="tm-day-list">${daysHtml}</div>`;
}

function renderTipsModalHtml() {
  const raw = DATA.tips || [];
  if (!raw.length) {
    return `<div class="tm-empty">当前行程暂无额外提醒，出发前留意实时天气与预约信息即可。</div>`;
  }
  const icons = { weather: "🌤", dress: "🧥", rain: "🌧", booking: "🎫", spot: "📍", general: "✦" };
  return `<div class="tm-tips-list">${raw.map((t) => {
    const title = typeof t === "string" ? "出行提醒" : (t.title || t.category || "出行贴士");
    const content = typeof t === "string" ? t : (t.content || t.text || t.message || "");
    const ico = typeof t === "string" ? "✦" : (icons[t.type || t.category] || "✦");
    return `
      <div class="tm-tip-card">
        <span class="tm-tip-ico" aria-hidden="true">${ico}</span>
        <div>
          <div class="tm-tip-title">${esc(title)}</div>
          <div class="tm-tip-desc">${esc(content)}</div>
        </div>
      </div>`;
  }).join("")}</div>`;
}

function markDirty() {
  DIRTY = true;
  document.getElementById("dirty").style.display = "";
}

/* ---------------- 渲染 ---------------- */
function render(opts = {}) {
  const t = DATA.request, s = DATA.summary;
  document.getElementById("title").textContent = (t.destination || "") + " " + s.day_count + " 日";
  document.getElementById("meta").textContent = `${s.people} 人 · ${s.item_count} 个地点`;

  const pct = s.budget_limit ? Math.min(100, Math.round((s.total_cost / s.budget_limit) * 100)) : 0;
  document.getElementById("summary").innerHTML = `
    <div class="sum-kpi">
      <span class="sum-k">出发与周期</span>
      <span class="sum-v">${esc((s.start_date || "待定").slice(5))} 起 · ${s.day_count} 天</span>
    </div>
    <div class="sum-kpi sum-kpi-budget">
      <div class="sum-k-row">
        <span class="sum-k">预算消耗</span>
        <span class="amount ${s.over_budget ? "over" : ""}">${yuan(s.total_cost)}${
          s.budget_limit ? `<small> / ${yuan(s.budget_limit)}</small>` : ""}</span>
      </div>
      ${s.budget_limit ? `<div class="sum-bar-track"><div class="sum-bar-fill ${s.over_budget ? "over" : ""}" style="width:${pct}%"></div></div>` : ""}
    </div>
    <div class="sum-kpi sum-kpi-stops">
      <span class="sum-k">日程站点</span>
      <span class="sum-v">${s.item_count} 处</span>
    </div>`;

  renderPlanNote();
  if (!opts.skipMap) loadMap();
  renderDayNav();
  renderDayHead();
  renderItems();
  renderSide();
  renderBottom();
}

/* 生成过程说明：模型提议了什么、代码改了什么 */
function renderPlanNote() {
  const box = document.getElementById("plan-note");
  if (!box) return;
  const p = (DATA.meta && DATA.meta.plan) || {};
  const fixes = p.fixes || [];
  if (!p.source) { box.innerHTML = ""; return; }

  const modelUsed = p.source === "llm+guard";
  const head = modelUsed
    ? `方案由 <b>模型提议</b>，<b>代码校验</b>${fixes.length ? `，修正 ${fixes.length} 处` : "，未发现问题"}`
    : "方案由本地规则生成（未启用模型）";
  const note = p.note ? `<div class="muted" style="margin-top:4px">模型思路：${esc(p.note)}</div>` : "";
  const list = fixes.length
    ? `<ul class="hint" style="margin:6px 0 0 16px;padding:0">${
        fixes.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>`
    : "";

  box.innerHTML = `
    <div class="plan-note-card">
      <div>${head}</div>
      ${note}${list}
    </div>`;
}

function currentDay() {
  return DATA.days.find((d) => d.day_index === DAY) || DATA.days[0];
}

function renderDayNav() {
  const tabs = DATA.days.map((d) => `
    <button type="button" role="tab" aria-selected="${d.day_index === DAY ? "true" : "false"}" data-day="${d.day_index}" class="${d.day_index === DAY ? "on" : ""}">
      D${d.day_index} · ${esc((d.date || "").slice(5))}
    </button>`).join("");
  document.getElementById("dayTabs").innerHTML = tabs;

  document.getElementById("dayList").innerHTML = DATA.days.map((d) => `
    <div class="day-item ${d.day_index === DAY ? "on" : ""}" data-day="${d.day_index}">
      <div class="d">D${d.day_index} · ${esc((d.date || "").slice(5))}</div>
      <div class="m">${esc(d.weekday || "")} · ${yuan(d.day_cost)}</div>
    </div>`).join("");

  document.querySelectorAll("[data-day]").forEach((el) => {
    el.onclick = () => {
      DAY = Number(el.dataset.day);
      OPEN = null;
      const mapReady = window.XXMap && (MAP_MODE === "js" || MAP_MODE === "vector");
      render({ skipMap: mapReady });
      if (mapReady) {
        window.XXMap.focusDay(DAY);
        updateMapDayLabel();
      }
      const scroller = document.getElementById("plan-sheet-scroll");
      if (scroller) scroller.scrollTo({ top: 0, behavior: "smooth" });
    };
  });
}

function renderDayHead() {
  const d = currentDay();
  const w = d.weather;
  const wtext = w ? `${esc(w.condition)} ${w.temp_low}~${w.temp_high}° · 雨${w.rain_prob}%` : "";
  const qtext = quotaText(d);
  document.getElementById("dayHead").innerHTML = `
    <div class="day-bar-main">
      <div class="day-bar-left">
        <span class="big">Day ${d.day_index} · ${esc(d.weekday || "")}</span>
        ${wtext ? `<span class="day-meta-txt">${wtext}</span>` : ""}
        <span class="day-meta-sep" aria-hidden="true">·</span>
        <span class="day-meta-txt">体力${WALK_LABEL[d.walk_level] || "适中"}</span>
      </div>
      <div class="day-bar-cost">今日 <strong>${yuan(d.day_cost)}</strong></div>
    </div>
    ${qtext ? `<div class="day-bar-notice">${esc(qtext)}</div>` : ""}`;
}

function quotaText(d) {
  const q = d.quota;
  if (!q) return "";
  const later = q.afternoon + q.evening;
  const warn = q.ok ? "" : "⚠ ";
  const note = q.note ? ` · ${q.note}` : "";
  return `${warn}上午 ${q.morning} · 下午晚间 ${later}${note}`;
}

function renderItems() {
  const d = currentDay();
  const box = document.getElementById("items");
  if (!d.items.length) {
    box.innerHTML = `
      <div class="card ask-card">
        <strong>这天没有可安排的地点</strong>
        <p class="hint" style="margin-top:6px">${esc(d.empty_reason || "该城市收录的数据已用完")}</p>
      </div>
      <div class="add-item" id="add-item">＋ 手动加一个地点</div>`;
    const b = box.querySelector("#add-item");
    if (b) b.onclick = openAddPlace;
    return;
  }
  box.innerHTML = d.items.map((it) => itemCard(it)).join("") +
    `<div class="add-item" id="add-item">＋ 加一个地点</div>`;
  box.querySelectorAll(".item").forEach((el) => {
    bindDrag(el);
  });
  const cards = [...box.querySelectorAll(".item")];
  cards.forEach((el, i) => {
    const up = el.querySelector('[data-act="up"]');
    const down = el.querySelector('[data-act="down"]');
    if (up) up.disabled = i === 0;
    if (down) down.disabled = i === cards.length - 1;
  });
  box.querySelectorAll("[data-act]").forEach((b) => {
    b.onclick = (ev) => { ev.stopPropagation(); onAct(b.dataset.act, b.dataset.id, ev); };
  });
  box.querySelectorAll("[data-time-for]").forEach((inp) => {
    inp.onclick = (ev) => ev.stopPropagation();
    inp.onchange = async () => {
      const id = inp.dataset.timeFor;
      const v = inp.value;
      if (!v) return;
      try {
        DATA = await API.patch(TRIP_ID, id, "update", { start_time: v });
        markDirty();
        render();
        toast("时间改好了，后面的安排已顺延");
      } catch (e) { toast(e.message); }
    };
  });
  box.querySelectorAll("[data-cost-for]").forEach((inp) => {
    inp.onclick = (ev) => ev.stopPropagation();
    const commit = async () => {
      const id = inp.dataset.costFor;
      const v = Math.max(0, Math.round(Number(inp.value) || 0));
      const it = currentDay().items.find((x) => x.item_id === id);
      if (it && itemBaseCost(it) === v) return;
      try {
        DATA = await API.patch(TRIP_ID, id, "update", { cost: v });
        markDirty();
        render();
        toast(`「${(it && it.name) || "这一项"}」改为 ¥${v}`);
      } catch (e) {
        toast(e.message);
      }
    };
    inp.onchange = commit;
    inp.onblur = commit;
    inp.onkeydown = (ev) => { if (ev.key === "Enter") { ev.preventDefault(); inp.blur(); } };
  });
  const addBtn = box.querySelector("#add-item");
  if (addBtn) addBtn.onclick = openAddPlace;
}

/* ---------------- 丝滑跟手拖拽排序（浮空卡片 1:1 跟随鼠标 + 邻居顺滑让位 + 落位回弹） ---------------- */
const DRAG = {
  timer: null,
  active: false,
  el: null,
  ghost: null,
  id: null,
  from: 0,
  to: 0,
  startY: 0,
  startX: 0,
  lastX: 0,
  lastY: 0,
  rect: null,
};
let JUST_DRAGGED = false;

function beginDrag(el, ev, immediate) {
  DRAG.el = el;
  DRAG.id = el.dataset.id;
  DRAG.startY = DRAG.lastY = ev.clientY;
  DRAG.startX = DRAG.lastX = ev.clientX;
  DRAG.active = false;
  DRAG.to = DRAG.from = [...document.querySelectorAll("#items .item")].indexOf(el);

  const activate = () => {
    DRAG.active = true;
    const rect = el.getBoundingClientRect();
    DRAG.rect = rect;

    // 克隆一张真实浮空卡片跟随指针 1:1 移动
    const ghost = el.cloneNode(true);
    ghost.classList.add("item-drag-ghost");
    ghost.style.left = `${rect.left}px`;
    ghost.style.top = `${rect.top}px`;
    ghost.style.width = `${rect.width}px`;
    ghost.style.height = `${rect.height}px`;
    ghost.style.margin = "0";
    document.body.appendChild(ghost);
    DRAG.ghost = ghost;

    // 触发浮起微缩动画
    requestAnimationFrame(() => {
      if (DRAG.ghost) DRAG.ghost.classList.add("is-lifted");
    });

    // 原位置保留虚线落点占位槽
    el.classList.add("dragging", "is-drag-slot");
    document.body.classList.add("drag-lock");
    if (navigator.vibrate) navigator.vibrate(12);
  };

  clearTimeout(DRAG.timer);
  if (immediate) activate();
  else DRAG.timer = setTimeout(activate, 320);
}

function bindDrag(el) {
  const handle = el.querySelector(".drag-handle");
  if (handle) {
    handle.addEventListener("pointerdown", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      beginDrag(el, ev, true);
    });
  }
  el.addEventListener("contextmenu", (ev) => {
    if (DRAG.active) ev.preventDefault();
  });
  el.addEventListener("pointerdown", (ev) => {
    if (ev.button && ev.button !== 0) return;
    if (ev.target.closest("button") || ev.target.closest("input") || ev.target.closest(".drag-handle")) return;
    beginDrag(el, ev, false);
  });
}

document.addEventListener("pointermove", (ev) => {
  if (!DRAG.el) return;
  const dy = Math.abs(ev.clientY - DRAG.startY);
  const dx = Math.abs(ev.clientX - DRAG.startX);
  if (!DRAG.active) {
    if (dy > 8 || dx > 12) {
      clearTimeout(DRAG.timer);
      DRAG.el = null;
    }
    return;
  }
  if (ev.cancelable) ev.preventDefault();

  // 浮空卡片 1:1 跟手移动 + 极轻方向倾角
  if (DRAG.ghost) {
    const moveY = ev.clientY - DRAG.startY;
    const moveX = (ev.clientX - DRAG.startX) * 0.18;
    const vx = ev.clientX - DRAG.lastX;
    const tilt = Math.max(-1.6, Math.min(1.6, vx * 0.12));
    DRAG.ghost.style.transform = `translate3d(${moveX.toFixed(1)}px, ${moveY.toFixed(1)}px, 0) scale(1.02) rotate(${tilt.toFixed(2)}deg)`;
  }
  DRAG.lastX = ev.clientX;
  DRAG.lastY = ev.clientY;

  // 拖近时间轴上下边缘时柔和自动滚屏
  const scroller = document.getElementById("plan-sheet-scroll");
  if (scroller) {
    const sr = scroller.getBoundingClientRect();
    if (ev.clientY < sr.top + 60) scroller.scrollTop -= 10;
    else if (ev.clientY > sr.bottom - 60) scroller.scrollTop += 10;
  }

  placeAt(ev.clientY);
}, { passive: false });

document.addEventListener("touchmove", (ev) => {
  if (DRAG.active && ev.cancelable) ev.preventDefault();
}, { passive: false });

document.addEventListener("pointerup", endDrag);
document.addEventListener("pointercancel", endDrag);

async function endDrag() {
  clearTimeout(DRAG.timer);
  if (!DRAG.el) return;
  const el = DRAG.el;
  const ghost = DRAG.ghost;
  const moved = DRAG.active && DRAG.to !== DRAG.from;
  const wasActive = DRAG.active;
  const dragId = DRAG.id;
  const dragTo = DRAG.to;

  document.body.classList.remove("drag-lock");
  DRAG.el = null;
  DRAG.ghost = null;
  DRAG.active = false;

  if (!wasActive) {
    el.classList.remove("dragging", "is-drag-slot");
    if (ghost) ghost.remove();
    return;
  }

  // 浮空卡片平滑落回目标槽位（170ms 弹性回弹）
  if (ghost && DRAG.rect) {
    const dest = el.getBoundingClientRect();
    const tx = dest.left - DRAG.rect.left;
    const ty = dest.top - DRAG.rect.top;
    ghost.style.transition = "transform 0.18s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.18s ease, opacity 0.18s ease";
    ghost.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(1) rotate(0deg)`;
    await new Promise((r) => setTimeout(r, 175));
    ghost.remove();
  }
  el.classList.remove("dragging", "is-drag-slot");

  if (!moved) { renderItems(); return; }

  JUST_DRAGGED = true;
  setTimeout(() => { JUST_DRAGGED = false; }, 350);
  try {
    DATA = await API.patch(TRIP_ID, dragId, "reorder", { seq: dragTo + 1 });
    markDirty();
    render();
    toast("已挪动，时间已重排");
  } catch (err) {
    toast(err.message);
    render();
  }
}

function placeAt(y) {
  const box = document.getElementById("items");
  const items = [...box.querySelectorAll(".item")];
  let target = items.findIndex((el) => {
    const r = el.getBoundingClientRect();
    return y < r.top + r.height / 2;
  });
  if (target === -1) target = items.length - 1;
  const cur = items.indexOf(DRAG.el);
  if (target === cur) { DRAG.to = cur; return; }

  // FLIP 记录邻居旧位置，让邻居卡片丝滑让位不瞬移
  const siblings = items.filter((x) => x !== DRAG.el);
  const firstTops = new Map(siblings.map((x) => [x, x.getBoundingClientRect().top]));

  if (target > cur) items[target].after(DRAG.el);
  else items[target].before(DRAG.el);
  DRAG.to = [...box.querySelectorAll(".item")].indexOf(DRAG.el);

  siblings.forEach((sib) => {
    const oldTop = firstTops.get(sib);
    const newTop = sib.getBoundingClientRect().top;
    const delta = oldTop - newTop;
    if (Math.abs(delta) > 1 && typeof sib.animate === "function") {
      sib.animate(
        [{ transform: `translate3d(0, ${delta}px, 0)` }, { transform: "translate3d(0, 0, 0)" }],
        { duration: 220, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
      );
    }
  });
}

function durationText(it) {
  if (it.type === "hotel") return "住宿";
  const n = Number(it.duration_min || 0);
  if (!n) return "即到即走";
  if (n >= 60) {
    const h = Math.floor(n / 60), m = n % 60;
    return m ? `${h} 小时 ${m} 分` : `${h} 小时`;
  }
  return `${n} 分钟`;
}

function itemBaseCost(it) {
  if (it.unit_price != null) return Math.round(it.unit_price);
  const fare = (it.transport && it.transport.fare) || 0;
  const qty = it.qty || 1;
  return Math.max(0, Math.round(((it.cost || 0) - fare) / qty));
}

function qtyText(it) {
  const q = it.qty || 1;
  if (q <= 1) return "";
  return ` × ${q} ${it.qty_label || "人"}`;
}

function itemCard(it) {
  const conflict = (it.warnings || []).some((w) => w.code !== "INFO");
  const warns = (it.warnings || []).map((w) => esc(w.message)).join("；");
  const tags = (it.labels || []).map((l) => `<span class="tag${l === "已改" ? " warn" : ""}">${esc(l)}</span>`).join("");
  const src = it.source === "model" ? `<span class="tag warn">推测</span>` : "";
  const hours = (it.open_hours || it.type === "transport") ? "" : `<span class="tag warn">待核实</span>`;
  const tr = it.transport && it.transport.from_prev_min
    ? `${MODE_LABEL[it.transport.mode] || it.transport.mode} ${it.transport.from_prev_min} 分`
    : "";
  const open = OPEN === it.item_id;
  const otherDays = (DATA.days || []).filter((dd) => dd.day_index !== currentDay().day_index);
  return `
  <div class="item ${conflict ? "conflict" : ""} ${open ? "open" : ""}" data-id="${esc(it.item_id)}" data-type="${esc(it.type || "attraction")}">
    <div class="item-head-row">
      <span class="drag-handle" title="按住拖动排序" aria-label="拖动排序">⠿</span>
      <div class="time">${esc(it.start_time)}</div>
      <div class="body">
        <div class="name">${esc(it.name)}<span class="type type-${esc(it.type || "attraction")}">${TYPE_LABEL[it.type] || it.type}</span></div>
        <div class="sub">${durationText(it)} · ¥${itemBaseCost(it)}${qtyText(it)}${tr ? " · " + tr : ""}</div>
        ${tags || src || hours ? `<div class="tags">${tags}${src}${hours}</div>` : ""}
        ${warns && conflict ? `<div class="warnline">⚠ ${warns}</div>` : ""}
      </div>
      <div class="item-right-ops">
        <div class="hover-ops">
          <button type="button" data-act="up" data-id="${esc(it.item_id)}" title="上移" aria-label="上移">↑</button>
          <button type="button" data-act="down" data-id="${esc(it.item_id)}" title="下移" aria-label="下移">↓</button>
        </div>
        <button type="button" class="item-edit-toggle ${open ? "is-open" : ""}" data-act="toggle-edit" data-id="${esc(it.item_id)}" aria-expanded="${open ? "true" : "false"}">
          <span>${open ? "收起" : "编辑"}</span>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
        </button>
      </div>
    </div>

    ${open ? `
    <div class="item-edit-panel">
      <div class="iep-grid">
        <div class="iep-cell">
          <span class="iep-label">开始时间</span>
          <input class="iep-input" type="time" value="${esc(it.start_time)}" data-time-for="${esc(it.item_id)}" />
        </div>
        ${it.type !== "hotel" ? `
        <div class="iep-cell">
          <span class="iep-label">停留时长</span>
          <div class="iep-stepper">
            <button type="button" data-act="dur-15" data-id="${esc(it.item_id)}">−15分</button>
            <span>${durationText(it)}</span>
            <button type="button" data-act="dur+15" data-id="${esc(it.item_id)}">+15分</button>
          </div>
        </div>` : `
        <div class="iep-cell">
          <span class="iep-label">类型</span>
          <span class="iep-static">夜间住宿安排</span>
        </div>`}
        <div class="iep-cell">
          <span class="iep-label">费用单价${it.qty_label ? "（每" + esc(it.qty_label) + "）" : ""}</span>
          <div class="iep-money">
            <span>¥</span>
            <input type="number" min="0" step="10" inputmode="numeric" value="${itemBaseCost(it)}" data-cost-for="${esc(it.item_id)}" />
          </div>
        </div>
        <div class="iep-cell">
          <span class="iep-label">挪到其他天</span>
          <div class="iep-days">
            ${otherDays.length
              ? otherDays.map((dd) => `<button type="button" data-act="move" data-id="${esc(it.item_id)}" data-day="${dd.day_index}">D${dd.day_index}</button>`).join("")
              : `<span class="iep-static">仅 1 天</span>`}
          </div>
        </div>
      </div>

      <div class="iep-foot">
        <div class="iep-foot-l">
          <button type="button" class="iep-btn" data-act="swap" data-id="${esc(it.item_id)}">替换地点</button>
          <button type="button" class="iep-btn is-danger" data-act="del" data-id="${esc(it.item_id)}">删除该项</button>
        </div>
        <button type="button" class="iep-btn is-done" data-act="toggle-edit" data-id="${esc(it.item_id)}">完成收起</button>
      </div>
    </div>` : ""}
  </div>`;
}

function renderSide() {
  const d = currentDay();
  const b = DATA.budget;
  const dayCats = { ticket: 0, transport: 0, food: 0, hotel: 0 };
  d.items.forEach((it) => {
    for (const k of Object.keys(it.cost_breakdown || {})) dayCats[k] = (dayCats[k] || 0) + it.cost_breakdown[k];
  });
  const warnList = [];
  d.items.forEach((it) => (it.warnings || []).forEach((w) => warnList.push(it.name + "：" + w.message)));

  const days = (DATA.days || []).length || 1;
  const dayLimit = b.limit ? Math.round(b.limit / days) : 0;
  const rawPct = dayLimit ? Math.round(d.day_cost / dayLimit * 100) : 0;
  const dayPct = rawPct;
  const barPct = Math.min(100, rawPct);
  const dayOver = dayLimit && d.day_cost > dayLimit;
  const dayTotal = d.day_cost || 1;
  const catRow = (label, key) => {
    const amt = dayCats[key] || 0;
    const ratio = Math.round(amt / dayTotal * 100);
    return `<div class="stat"><span>${label}</span><span>${yuan(amt)}${
      amt ? ` <span class="muted">${ratio}%</span>` : ""}</span></div>`;
  };

  const DOCK_COLORS = {
    ticket: "#0F766E",
    food: "#D97706",
    transport: "#0284C7",
    hotel: "#6366F1",
  };
  const catTile = (label, key) => {
    const amt = dayCats[key] || 0;
    const ratio = d.day_cost ? Math.round(amt / dayTotal * 100) : 0;
    return `
      <div class="dock-cat">
        <span class="dock-cat-k"><i style="background:${DOCK_COLORS[key]}"></i>${label}</span>
        <strong class="dock-cat-v">${yuan(amt)}</strong>
        <span class="dock-cat-p">${ratio}%</span>
      </div>`;
  };

  document.getElementById("side").innerHTML = `
    <div class="dock-budget-card">
      <div class="dock-budget-head">
        <div class="dock-budget-left">
          <span class="dock-budget-title">当天预算</span>
          <strong class="dock-budget-main">${yuan(d.day_cost)}</strong>
          ${dayLimit ? `<span class="dock-budget-sub">/ 日均 ${yuan(dayLimit)} (${dayPct}%)</span>` : ""}
          ${dayOver ? `<span class="dock-over-pill">超出约 ${yuan(d.day_cost - dayLimit)}</span>` : ""}
        </div>
        <div class="dock-budget-total">
          <span>全程合计</span>
          <b class="${b.over_budget ? "over" : ""}">${yuan(b.total)}${
            b.limit ? ` / ${yuan(b.limit)}` : ""}</b>
        </div>
      </div>

      <div class="dock-stacked">
        ${["ticket", "food", "transport", "hotel"].map((k) => {
          const amt = dayCats[k] || 0;
          return amt ? `<span title="${k}: ¥${amt}" style="width:${(amt / (d.day_cost || 1) * 100).toFixed(1)}%;background:${DOCK_COLORS[k]}"></span>` : "";
        }).join("")}
      </div>

      <div class="dock-cats-grid">
        ${catTile("门票", "ticket")}
        ${catTile("餐饮", "food")}
        ${catTile("交通", "transport")}
        ${catTile("住宿", "hotel")}
      </div>

      ${warnList.length ? `<div class="dock-warn-strip">⚠ ${esc(warnList[0])}${warnList.length > 1 ? ` 等 ${warnList.length} 项提示` : ""}</div>` : ""}
    </div>`;
}

function renderBottom() {
  const d = currentDay();
  const b = DATA.budget;
  document.getElementById("bottom").innerHTML = `
    <span class="muted">今日 ${yuan(d.day_cost)}</span>
    <span class="amount ${b.over_budget ? "over" : ""}">合计 ${yuan(b.total)}${
      b.limit ? "/" + yuan(b.limit) : ""}</span>
    <span class="spacer"></span>
    <button type="button" class="btn sm ghost" data-open-tool="handbook">手册</button>
    <button type="button" class="btn sm ghost" data-open-tool="budget">预算</button>
    <button type="button" class="btn sm ghost" data-open-tool="tips">贴士</button>`;
  document.querySelectorAll("#bottom [data-open-tool]").forEach((btn) => {
    btn.onclick = () => openToolModal(btn.dataset.openTool);
  });
}

/* ---------------- 地图 ---------------- */
let MAP_MODE = null;      // "js" 交互地图 / "static" 静态图
let MAP_POINTS = [];

function updateMapDayLabel() {
  const cnt = document.getElementById("map-day-label");
  if (!cnt) return;
  const n = MAP_POINTS.filter((p) => p.day === DAY).length;
  cnt.textContent = `D${DAY} · ${n} 个点`;
}

async function loadMap() {
  const box = document.getElementById("map-card");
  if (!box) return;
  try {
    if (MAP_MODE !== "static") {
      const cfg = await API.mapConfig();
      if (cfg.enabled) {
        MAP_MODE = "js";
        await renderJsMap(box);
        return;
      }
    }
    MAP_MODE = "static";
    await renderStaticMap(box);
  } catch (e) {
    box.innerHTML = `<div class="map-card"><div class="map-empty"><p class="muted">地图暂时不可用</p></div></div>`;
  }
}

async function renderJsMap(box) {
  const cfg = await API.mapConfig();
  const m = await API.tripMap(TRIP_ID);
  const points = (m.points || []).map((p) => ({ ...p }));
  MAP_POINTS = points;

  (DATA.days || []).forEach((d) => d.items.forEach((it) => {
    const hit = points.find((p) => p.name === it.name && p.day === d.day_index);
    if (hit) { hit.time = it.start_time; hit.memo = it.memo || ""; }
  }));

  if (window.XXMap) window.XXMap.destroy();

  box.innerHTML = `
    <div class="map-card">
      <div id="js-map">地图加载中…</div>
      <div class="map-ops-floating">
        <div class="map-ops-pill">
          <button type="button" class="btn sm ghost" id="map-all">看全程</button>
          <span class="badge" id="map-day-label">D${DAY}</span>
          <span class="muted">点圆点看详情 · 切天自动飞往当天</span>
        </div>
      </div>
    </div>`;

  let segments = [];
  try {
    const route = await API.tripRoute(TRIP_ID);
    segments = route.segments || [];
  } catch (e) { /* 路线拿不到就用直线 */ }

  const el = document.getElementById("js-map");
  if (el) el.textContent = "";
  try {
    await window.XXMap.init(el, {
      key: cfg.key, security: cfg.security, points, segments,
    });
    window.XXMap.focusDay(DAY);
    updateMapDayLabel();
  } catch (e) {
    box.innerHTML = `<div class="map-card"><div class="map-empty">
      <p class="muted">地图没加载出来，可能是网络或 Key 的问题</p>
      <button type="button" class="btn sm ghost" id="map-retry">重试</button>
    </div></div>`;
    const rb = document.getElementById("map-retry");
    if (rb) rb.onclick = () => { MAP_MODE = null; loadMap(); };
    return;
  }

  const all = document.getElementById("map-all");
  if (all) all.onclick = () => {
    window.XXMap.focusDay(null);
    const cnt = document.getElementById("map-day-label");
    if (cnt) cnt.textContent = `全程 · ${points.length} 个点`;
    toast("已切换到全程路线");
  };
}

async function renderStaticMap(box) {
  const m = await API.tripMap(TRIP_ID);
  if (!m.layers || !m.layers.length) {
    const pts = (m.points || []).map((p) => ({ ...p }));
    (DATA.days || []).forEach((d) => d.items.forEach((it) => {
      const hit = pts.find((p) => p.name === it.name && p.day === d.day_index);
      if (hit) { hit.time = it.start_time; hit.memo = it.memo || ""; }
    }));
    if (pts.length && window.XXMap && typeof window.XXMap.initVector === "function") {
      MAP_MODE = "vector";
      MAP_POINTS = pts;
      window.XXMap.initVector(box, { points: pts, city: DATA.city || "", day: DAY });
      return;
    }
    const why = m.reason === "NO_AMAP_KEY" || m.reason === "NO_JS_KEY"
      ? "配置 AMAP_KEY（服务端）或 AMAP_JS_KEY（前端）后将在此显示实时路线地图"
      : "这条行程还没有坐标数据";
    box.innerHTML = `<div class="map-card"><div class="map-empty"><p class="muted">${why}</p></div></div>`;
    return;
  }
  const layers = m.layers.map((u, k) => `
    <img src="${u}" alt="行程地图" loading="lazy"
         style="opacity:${k === 0 ? 1 : 0.99}" />`).join("");
  const legend = m.points.map((p, k) => `<span><span class="map-dot">${k + 1}</span>${esc(p.name)}</span>`).join("");

  box.innerHTML = `
    <div class="map-card">
      <div class="map-canvas" id="map-canvas">${layers}</div>
      <div class="map-ops-floating">
        <div class="map-ops-pill">
          <button type="button" class="btn sm ghost" id="map-export">导出路线图</button>
          <span class="muted">第 1—${m.points.length} 站按行程顺序标注</span>
        </div>
      </div>
      <div class="map-legend-floating">${legend}</div>
    </div>`;

  const btn = document.getElementById("map-export");
  if (btn) btn.onclick = () => exportMap(m);
}

/* 把各层图叠到画布上导出一张 PNG */
async function exportMap(m) {
  try {
    toast("正在合成图片…");
    const imgs = await Promise.all(m.layers.map((u) => new Promise((res, rej) => {
      const im = new Image();
      im.crossOrigin = "anonymous";
      im.onload = () => res(im);
      im.onerror = rej;
      im.src = u;
    })));
    const c = document.createElement("canvas");
    c.width = imgs[0].naturalWidth;
    c.height = imgs[0].naturalHeight;
    const ctx = c.getContext("2d");
    imgs.forEach((im) => ctx.drawImage(im, 0, 0, c.width, c.height));
    const a = document.createElement("a");
    a.href = c.toDataURL("image/png");
    a.download = "闲行智策_路线图.png";
    a.click();
    toast("已导出路线图");
  } catch (e) {
    toast("导出失败：地图是跨域图片，可右键另存");
  }
}

/* ---------------- 交互 ---------------- */
async function onAct(act, itemId, ev) {
  try {
    if (act === "toggle-edit") {
      OPEN = OPEN === itemId ? null : itemId;
      renderItems();
      return;
    }
    if (act === "del") return doDelete(itemId);
    if (act === "dur") return doDuration(itemId);
    if (act === "swap") return openSwap(itemId);
    if (act === "dur-15" || act === "dur+15") {
      const d = currentDay();
      const it = d.items.find((x) => x.item_id === itemId);
      const n = Math.max(15, Math.min(300, Number(it.duration_min || 0) + (act === "dur+15" ? 15 : -15)));
      DATA = await API.patch(TRIP_ID, itemId, "update", { duration_min: n });
      markDirty(); render();
      return;
    }
    if (act === "move") {
      const targetEl = (ev && ev.currentTarget) || (ev && ev.target);
      const day = Number((targetEl && targetEl.dataset.day) || 0);
      const res = await API.patch(TRIP_ID, itemId, "move_day", { day_index: day });
      DATA = res;
      if (res.moved === false) { toast("已经在这一天了"); return; }
      markDirty(); render();
      toast("已挪到 D" + day + "，两天的时间都重排了");
      return;
    }
    if (act === "up" || act === "down") {
      const d = currentDay();
      const idx = d.items.findIndex((x) => x.item_id === itemId);
      const target = idx + (act === "up" ? 0 : 2);
      const res = await API.patch(TRIP_ID, itemId, "reorder", { seq: target });
      DATA = res;
      if (res.moved === false) {
        toast(act === "up" ? "已经是第一个了" : "已经是最后一个了");
        return;
      }
      markDirty(); render();
    }
  } catch (e) { toast(e.message); }
}

/* 加一个地点：本页抽屉，同区域候选，餐饮/景点切换 */
async function openAddPlace() {
  try {
    const r = await API.addCandidates(TRIP_ID, DAY, "attraction");
    renderAddDrawer(r.candidates || [], "attraction");
  } catch (e) { toast(e.message); }
}

function renderAddDrawer(list, type) {
  const tabs = `
    <div class="chips" style="margin-bottom:12px">
      <button type="button" class="chip ${type === "attraction" ? "on" : ""}" data-ptype="attraction">景点</button>
      <button type="button" class="chip ${type === "food" ? "on" : ""}" data-ptype="food">餐饮</button>
    </div>`;
  const rows = list.length
    ? list.map((c) => `
      <div class="cand" data-poi="${c.poi_id}">
        <span><b>${esc(c.name)}</b><br><small class="muted">${esc(c.area || "")} · ${yuan(c.price)} · ${c.stay_min} 分钟</small></span>
        <span style="color:var(--brand-text);font-weight:600">加上 ›</span>
      </div>`).join("")
    : `<p class="empty">这一带没有可加的地点了</p>`;

  document.getElementById("drawer-body").innerHTML = `
    <h2 style="margin-top:0">加一个地点</h2>
    <p class="muted" style="margin-top:-4px;margin-bottom:12px">优先同区域，加完会自动重排当天时间</p>
    ${tabs}${rows}`;
  document.getElementById("drawer").classList.add("open");

  document.querySelectorAll("[data-ptype]").forEach((b) => {
    b.onclick = async () => {
      const t = b.dataset.ptype;
      try {
        const r = await API.addCandidates(TRIP_ID, DAY, t);
        renderAddDrawer(r.candidates || [], t);
      } catch (e) { toast(e.message); }
    };
  });
  document.querySelectorAll("[data-poi]").forEach((el) => {
    el.onclick = async () => {
      try {
        DATA = await API.addItem(TRIP_ID, DAY, Number(el.dataset.poi));
        document.getElementById("drawer").classList.remove("open");
        markDirty(); render();
        toast("已加入，时间已重排");
      } catch (e) { toast(e.message); }
    };
  });
}

function doDelete(itemId) {
  const d = currentDay();
  const idx = d.items.findIndex((x) => x.item_id === itemId);
  if (idx < 0) return;
  const backup = JSON.parse(JSON.stringify(d.items[idx]));
  d.items.splice(idx, 1);
  OPEN = null;
  render();
  pendingDelete = { itemId, backup, dayIndex: DAY };
  const box = document.getElementById("undo");
  document.getElementById("undo-text").textContent = `已删除「${backup.name}」`;
  box.classList.add("show");
  clearTimeout(pendingDelete.timer);
  pendingDelete.timer = setTimeout(async () => {
    box.classList.remove("show");
    try {
      DATA = await API.patch(TRIP_ID, itemId, "delete");
      markDirty(); render();
    } catch (e) { toast(e.message); }
    pendingDelete = null;
  }, 3000);
}

document.getElementById("undo-btn").onclick = () => {
  if (!pendingDelete) return;
  clearTimeout(pendingDelete.timer);
  const d = DATA.days.find((x) => x.day_index === pendingDelete.dayIndex);
  d.items.splice(0, 0, pendingDelete.backup);
  d.items.sort((a, b) => (a.start_time > b.start_time ? 1 : -1));
  d.items.forEach((x, i) => { x.seq = i + 1; });
  pendingDelete = null;
  document.getElementById("undo").classList.remove("show");
  render();
};

async function doDuration(itemId) {
  const d = currentDay();
  const it = d.items.find((x) => x.item_id === itemId);
  const v = window.prompt("调整时长（分钟，15—300）", it.duration_min);
  if (v === null) return;
  const n = Math.max(15, Math.min(300, Number(v) || it.duration_min));
  try {
    DATA = await API.patch(TRIP_ID, itemId, "update", { duration_min: n });
    it.duration_min = n;
    markDirty(); render();
  } catch (e) { toast(e.message); }
}

async function openSwap(itemId) {
  const body = document.getElementById("drawer-body");

  body.innerHTML = `
    <h2 style="margin-top:0">换一个</h2>
    <input id="swap-q" placeholder="搜关键词，如「博物馆」「夜市」" />
    <p class="muted" id="swap-tip">同城同类，优先同区域</p>
    <div id="swap-list" class="muted">正在加载…</div>`;
  document.getElementById("drawer").classList.add("open");

  const list = document.getElementById("swap-list");

  const renderList = (items) => {
    if (!items.length) {
      list.innerHTML = `<p class="empty">没搜到可替换的地点，换个关键词试试</p>`;
      return;
    }
    list.innerHTML = items.map((c) => `
      <div class="cand" data-poi="${c.poi_id}">
        <span><b>${esc(c.name)}</b><br><small class="muted">${esc(c.area || "")} · ${yuan(c.price)} · ${c.stay_min} 分钟</small></span>
        <span style="color:var(--brand-text);font-weight:600">选它 ›</span>
      </div>`).join("");
    list.querySelectorAll("[data-poi]").forEach((el) => {
      el.onclick = async () => {
        try {
          DATA = await API.patch(TRIP_ID, itemId, "replace", { poi_id: Number(el.dataset.poi) });
          document.getElementById("drawer").classList.remove("open");
          markDirty(); render();
          toast("已替换");
        } catch (e) { toast(e.message); }
      };
    });
  };

  const loadCands = async (q) => {
    try {
      const r = await API.candidates(TRIP_ID, itemId, q || "");
      renderList(r.candidates || []);
      document.getElementById("swap-tip").textContent = q
        ? `搜索「${q}」的结果` : "同城同类，优先同区域";
    } catch (e) { toast(e.message); }
  };

  await loadCands("");

  const input = document.getElementById("swap-q");
  let timer = null;
  input.oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(() => loadCands(input.value.trim()), 300);
  };
}

document.getElementById("drawer-close").onclick = () =>
  document.getElementById("drawer").classList.remove("open");
document.getElementById("drawer").onclick = (e) => {
  if (e.target.id === "drawer") e.target.classList.remove("open");
};

document.getElementById("save").onclick = async () => {
  try {
    const r = await API.save(TRIP_ID);
    DIRTY = false;
    document.getElementById("dirty").style.display = "none";
    toast(`已保存（${r.saved_at.slice(11, 16)}）`);
  } catch (e) { toast(e.message); }
};

document.getElementById("back").onclick = (e) => {
  if (DIRTY && !confirm("有未保存的改动，放弃？")) e.preventDefault();
};

document.addEventListener("DOMContentLoaded", () => {
  initBottomSheet();
  load();
});
