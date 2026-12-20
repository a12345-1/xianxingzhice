/* 接口封装 —— 严格对应 docs/接口数据字段说明.md */
async function request(url, options = {}) {
  const opt = { headers: { "Content-Type": "application/json" }, ...options };
  let res;
  try {
    res = await fetch(url, opt);
  } catch (e) {
    const err = new Error("连不上服务器");
    err.status = 0;          // 0 = 网络层失败（常见于服务休眠唤醒中）
    throw err;
  }
  if (!res.ok) {
    let msg = `请求失败（${res.status}）`;
    let detail = null;
    try {
      const body = await res.json();
      const d = body.detail || body;
      detail = d;
      if (Array.isArray(d)) msg = d.map((x) => x.msg || String(x)).join("；");
      else msg = d.message || d.detail || msg;
    } catch (e) { /* ignore */ }
    const err = new Error(msg);
    err.status = res.status;
    err.detail = detail;
    throw err;
  }
  return res.json();
}

const API = {
  health: () => request("/api/health"),
  dislikeAdd: (device, poiId, name) => request("/api/dislikes",
    { method: "POST", body: JSON.stringify({ device, poi_id: poiId, name }) }),
  dislikeList: (device) => request(`/api/dislikes?device=${encodeURIComponent(device || "")}`),
  dislikeRemove: (device, poiId) => request("/api/dislikes?device=" +
    encodeURIComponent(device || "") + "&poi_id=" + poiId, { method: "DELETE" }),
  getProfile: (device) => request(`/api/profile?device=${encodeURIComponent(device || "")}`),
  saveProfile: (device, profile) => request("/api/profile",
    { method: "PUT", body: JSON.stringify({ device, profile }) }),
  inferredProfile: (device) => request(`/api/profile/inferred?device=${encodeURIComponent(device || "")}`),
  tripMap: (tripId) => request(`/api/trips/${tripId}/map`),
  mapConfig: () => request("/api/map/config"),
  buildGroup: (body) => request("/api/groups/build", { method: "POST", body: JSON.stringify(body) }),
  createGroup: (body) => request("/api/groups", { method: "POST", body: JSON.stringify(body) }),
  getGroup: (code, device) =>
    request(`/api/groups/${encodeURIComponent(code)}${device ? "?device=" + encodeURIComponent(device) : ""}`),
  joinGroup: (code, body) => request(`/api/groups/${encodeURIComponent(code)}/join`,
    { method: "POST", body: JSON.stringify(body) }),
  submitGroup: (code, device) => request(`/api/groups/${encodeURIComponent(code)}/submit`,
    { method: "POST", body: JSON.stringify({ device }) }),
  tripRoute: (tripId, day) =>
    request(`/api/trips/${tripId}/route${day ? "?day=" + day : ""}`),
  generate: (raw_text, day_count, budget_limit, city, force, daysFromUi, startDate, people, origin, profile, disliked) =>
    request("/api/trips/generate", {
      method: "POST",
      body: JSON.stringify({ profile, disliked,
        raw_text, day_count, budget_limit,
        city: city || null, force: !!force, days_from_ui: !!daysFromUi,
        start_date: startDate || null, people: people || null, origin: origin || null,
      }),
    }),
  get: (tripId) => request(`/api/trips/${tripId}`),
  patch: (tripId, itemId, action, patch = {}) =>
    request(`/api/trips/${tripId}/items/${itemId}`, {
      method: "PATCH",
      body: JSON.stringify({ action, patch }),
    }),
  save: (tripId) => request(`/api/trips/${tripId}/save`, { method: "POST" }),
  list: (limit) => request(`/api/trips${limit ? "?limit=" + limit : ""}`),
  detail: (tripId, itemId) => request(`/api/trips/${tripId}/items/${itemId}`),
  candidates: (tripId, itemId, q) =>
    request(`/api/trips/${tripId}/items/${itemId}/candidates${q ? "?q=" + encodeURIComponent(q) : ""}`),
  addCandidates: (tripId, day, type, q) =>
    request(`/api/trips/${tripId}/candidates?day=${day}&type=${encodeURIComponent(type)}&limit=12${q ? "&q=" + encodeURIComponent(q) : ""}`),
  addItem: (tripId, day, poiId) =>
    request(`/api/trips/${tripId}/items`, {
      method: "POST",
      body: JSON.stringify({ day_index: day, poi_id: poiId }),
    }),
  duplicate: (tripId) => request(`/api/trips/${tripId}/duplicate`, { method: "POST" }),
  remove: (tripId) => request(`/api/trips/${tripId}`, { method: "DELETE" }),
  reroute: (tripId, mode, item_id = null, extra_min = 60) =>
    request(`/api/trips/${tripId}/reroute`, {
      method: "POST",
      body: JSON.stringify({ mode, item_id, extra_min }),
    }),
  chat: (raw_text, answers = {}, known = {}) =>
    request("/api/chat", { method: "POST", body: JSON.stringify({ raw_text, answers, known }) }),
  cities: () => request("/api/cities"),
  refreshCity: (city) =>
    request(`/api/cities/${encodeURIComponent(city)}/refresh`, { method: "POST" }),
  command: (tripId, text, signal) =>
    request(`/api/trips/${tripId}/command`,
      { method: "POST", body: JSON.stringify({ text }), signal }),
};

let toastTimer = null;
function toast(msg) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2000);
}

function qs(name) {
  return new URLSearchParams(location.search).get(name);
}

function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

/* 字段为 null 时统一显示「—」，不显示 null */
function orDash(v) {
  return (v === null || v === undefined || v === "") ? "—" : v;
}

/* ---------- 全局主题管理（浅色 / 深色 / 跟随系统） ---------- */
const XXZC_THEME_KEY = "xianxing_theme_v1";
function getThemeMode() {
  try { return localStorage.getItem(XXZC_THEME_KEY) || "light"; } catch (e) { return "light"; }
}
function applyTheme(mode) {
  const m = mode || getThemeMode();
  try { localStorage.setItem(XXZC_THEME_KEY, m); } catch (e) {}
  let resolved = m;
  if (m === "system") {
    resolved = (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) ? "dark" : "light";
  }
  document.documentElement.dataset.theme = resolved;
}
applyTheme(getThemeMode());
if (window.matchMedia) {
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    if (getThemeMode() === "system") applyTheme("system");
  });
}
