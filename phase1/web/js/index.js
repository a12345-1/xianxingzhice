/* P1 首页 · 现代 AI Agent 工作台（保留全部原有状态变量、自动解析回填与接口调用） */
const $ = (id) => document.getElementById(id);
const state = {
  days: null,
  people: null,
  budget: null,
  daysTouched: false,
  budgetTouched: false,
  cityTouched: false,
  peopleTouched: false,
  dateTouched: false,
  city: null,
  startDate: null,
  origin: null,
};

/* ---------- 首页预留图片广告位配置（后续替换图片路径与文案即可直接上线） ---------- */
const HOME_AD_CONFIG = {
  enabled: true,
  bannerImg: "",            // 宽幅大海报图片地址，例如 "/assets/ad-poster.jpg"（建议 1520×420 px）
  detailImg: "",            // 详情页封面图（留空则自动复用 bannerImg）
  showOverlayText: true,    // 主页是否显示底部毛玻璃名称栏（若图片自带文字可设为 false）
  tag: "推广",
  sponsor: "合作方名称（预留）",
  title: "合作推广位 · 大图与名称",
  intro: [
    "这里展示合作项目、景区联票、特惠机酒或文旅专题的详细介绍。",
    "后续只需把大图放到 code/web/assets/，在 index.js 的 HOME_AD_CONFIG 中填入 bannerImg、title 和 intro 文案即可立即上线。"
  ],
  highlights: [
    "主页展示：全幅大海报图片 + 底部毛玻璃名称栏（点击即可查看本介绍弹窗）",
    "推荐宽幅大图尺寸：1520 × 420 px（约 16:4.5，支持 JPG / PNG / WebP）"
  ],
  externalUrl: "",          // 可选：填入外部跳转链接
  fillPrompt: "",           // 可选：填入一键带入指令舱的旅行提示词
};

/* ---------- 统一坐标系连续物理形变：支持中途反向、零瞬移、零文字挤压 ---------- */
let morphTimer = null;

function setAdVisible(visible, animate = true) {
  const showcase = $("bento-showcase");
  const adSlot = $("home-ad-slot");
  const restoreRow = $("ad-restore-row");
  if (!showcase || !adSlot) return;

  clearTimeout(morphTimer);
  showcase.classList.remove("is-morphing", "morph-to-row", "morph-to-ad");

  if (!HOME_AD_CONFIG.enabled) {
    adSlot.classList.add("is-disabled");
    adSlot.setAttribute("aria-hidden", "true");
    showcase.classList.add("no-ad");
    if (restoreRow) restoreRow.classList.remove("is-visible");
    return;
  }

  adSlot.classList.remove("is-disabled");

  if (!animate) {
    showcase.classList.toggle("no-ad", !visible);
    adSlot.setAttribute("aria-hidden", visible ? "false" : "true");
    if (restoreRow) restoreRow.classList.toggle("is-visible", !visible);
    return;
  }

  // 加上错峰波浪形变标记，驱动 3 张卡片与广告位在同一坐标系内连贯滑移
  showcase.classList.add("is-morphing", visible ? "morph-to-ad" : "morph-to-row");
  void showcase.offsetWidth;
  showcase.classList.toggle("no-ad", !visible);
  adSlot.setAttribute("aria-hidden", visible ? "false" : "true");
  if (restoreRow) restoreRow.classList.toggle("is-visible", !visible);

  morphTimer = setTimeout(() => {
    showcase.classList.remove("is-morphing", "morph-to-row", "morph-to-ad");
  }, 720);
}

function renderHomeAd() {
  const slot = $("home-ad-slot");
  if (!slot) return;
  if (!HOME_AD_CONFIG.enabled) {
    setAdVisible(false, false);
    return;
  }
  setAdVisible(true, false);
  const hasBannerImg = !!HOME_AD_CONFIG.bannerImg;
  const img = $("ad-banner-img");
  const art = $("ad-placeholder-art");
  const scrim = $("ad-scrim");
  const overlay = $("ad-overlay");
  if (img && art) {
    if (hasBannerImg) {
      img.src = HOME_AD_CONFIG.bannerImg;
      img.style.display = "block";
      art.style.display = "none";
      slot.classList.add("has-image");
    } else {
      img.style.display = "none";
      art.style.display = "";
      slot.classList.remove("has-image");
    }
  }
  if (overlay) overlay.style.display = HOME_AD_CONFIG.showOverlayText ? "" : "none";
  if (scrim) scrim.style.display = (hasBannerImg && HOME_AD_CONFIG.showOverlayText) ? "" : "none";

  if ($("ad-tag") && HOME_AD_CONFIG.tag) $("ad-tag").textContent = HOME_AD_CONFIG.tag;
  if ($("ad-title") && HOME_AD_CONFIG.title) $("ad-title").textContent = HOME_AD_CONFIG.title;
}

function openAdDetail() {
  closePopover();
  const modal = $("ad-detail-modal");
  if (!modal) return;
  const coverSrc = HOME_AD_CONFIG.detailImg || HOME_AD_CONFIG.bannerImg;
  const img = $("ad-modal-img");
  const ph = $("ad-modal-placeholder");
  if (img && ph) {
    if (coverSrc) {
      img.src = coverSrc;
      img.style.display = "block";
      ph.style.display = "none";
    } else {
      img.style.display = "none";
      ph.style.display = "";
    }
  }
  if ($("ad-modal-tag")) $("ad-modal-tag").textContent = HOME_AD_CONFIG.tag || "推广";
  if ($("ad-modal-sponsor")) $("ad-modal-sponsor").textContent = HOME_AD_CONFIG.sponsor || "";
  if ($("ad-modal-title")) $("ad-modal-title").textContent = HOME_AD_CONFIG.title || "";
  if ($("ad-modal-intro")) {
    $("ad-modal-intro").innerHTML = (HOME_AD_CONFIG.intro || [])
      .map((p) => `<p>${esc(p)}</p>`).join("");
  }
  if ($("ad-modal-highlights")) {
    const hs = HOME_AD_CONFIG.highlights || [];
    $("ad-modal-highlights").innerHTML = hs.map((h) => `<li>${esc(h)}</li>`).join("");
    $("ad-modal-highlights").style.display = hs.length ? "" : "none";
  }
  const fillBtn = $("ad-modal-fill");
  if (fillBtn) {
    fillBtn.style.display = HOME_AD_CONFIG.fillPrompt ? "" : "none";
    fillBtn.onclick = () => {
      closeAdDetail();
      $("text").value = HOME_AD_CONFIG.fillPrompt;
      $("text").focus();
      scheduleEcho();
    };
  }
  const extBtn = $("ad-modal-ext");
  if (extBtn) {
    if (HOME_AD_CONFIG.externalUrl) {
      extBtn.href = HOME_AD_CONFIG.externalUrl;
      extBtn.style.display = "";
    } else {
      extBtn.style.display = "none";
    }
  }
  modal.classList.add("open");
}

function closeAdDetail() {
  const modal = $("ad-detail-modal");
  if (modal) modal.classList.remove("open");
}

const PILL_TITLES = {
  city: "选择目的地",
  trip: "出发地、日期与天数",
  budget: "预算上限",
};

let activePill = null;

/* ---------- 左侧边栏展开 / 收起（PC 折叠 + 手机端抽屉） ---------- */
function isDesktop() {
  return window.innerWidth >= 768;
}

function closeMobileSidebar() {
  document.body.classList.remove("sidebar-drawer-open");
  const btn = $("sidebar-toggle");
  if (btn && !isDesktop()) btn.setAttribute("aria-expanded", "false");
}

function toggleSidebar() {
  const btn = $("sidebar-toggle");
  if (isDesktop()) {
    const collapsed = document.body.classList.toggle("sidebar-collapsed");
    if (btn) btn.setAttribute("aria-expanded", collapsed ? "false" : "true");
  } else {
    const open = document.body.classList.toggle("sidebar-drawer-open");
    if (btn) btn.setAttribute("aria-expanded", open ? "true" : "false");
  }
}

function autoResizeTextarea() {
  const ta = $("text");
  if (!ta) return;
  ta.style.height = "auto";
  ta.style.height = Math.min(156, Math.max(32, ta.scrollHeight)) + "px";
}

function resetNewPlanning() {
  clearTimeout(echoTimer);
  state.days = null;
  state.people = null;
  state.budget = null;
  state.city = null;
  state.startDate = null;
  state.origin = null;
  state.daysTouched = false;
  state.budgetTouched = false;
  state.cityTouched = false;
  state.peopleTouched = false;
  state.dateTouched = false;
  $("text").value = "";
  autoResizeTextarea();
  $("echo").textContent = "";
  $("err").textContent = "";
  $("ask").innerHTML = "";
  if ($("origin-select")) $("origin-select").value = "";
  if ($("start-date")) $("start-date").value = "";
  if ($("budget")) $("budget").value = "";
  $("text").classList.remove("invalid");
  $("budget").classList.remove("invalid");
  if ($("btn-smart")) $("btn-smart").style.display = "";
  paintCities();
  renderDays();
  renderPeople();
  syncPills();
  highlightMissing([]);
  closePopover();
  closeMobileSidebar();
  $("text").focus();
  toast(currentLang === "en" ? "Ready for a new trip" : "已准备好新的行程规划");
}

function clearAutoFilledParams() {
  if (!state.cityTouched) { state.city = null; paintCities(); }
  if (!state.daysTouched) { state.days = null; }
  if (!state.peopleTouched) { state.people = null; }
  if (!state.budgetTouched) { state.budget = null; if ($("budget")) $("budget").value = ""; }
  if (!state.dateTouched) { state.startDate = null; if ($("start-date")) $("start-date").value = ""; }
  if ($("btn-smart")) $("btn-smart").style.display = "";
  renderDays();
  renderPeople();
  syncPills();
}

/* ---------- 多语言与设置弹窗 ---------- */
const XXZC_LANG_KEY = "xianxing_lang_v1";
let currentLang = (() => {
  try { return localStorage.getItem(XXZC_LANG_KEY) || "zh"; } catch (e) { return "zh"; }
})();

const I18N = {
  zh: {
    brand: "闲行智策",
    myTrips: "我的行程",
    newTrip: "新建行程规划",
    recentTitle: "最近行程",
    allTrips: "查看全部已保存行程",
    settings: "设置",
    heroTitle: "一句话，排好一趟旅行",
    heroSub: "说清想去哪、几天、花多少，剩下的交给它。",
    placeholder: "告诉我你想去哪儿、玩几天、预算多少或有什么偏好…",
    pillCity: "目的地",
    pillTrip: "出发/天数",
    pillBudget: "预算",
    smartParse: "自动解析",
    genBtn: "生成行程",
    ex1Tag: "2天 · 亲子慢游",
    ex1Title: "周末两天，带娃，别太累",
    ex1Desc: "安静古镇 · 舒缓不赶路",
    ex2Tag: "5天 · 预算 ¥2000",
    ex2Title: "五天四晚，成都，吃货路线",
    ex2Desc: "巷弄烟火 · 地道川味打卡",
    ex3Tag: "情侣 · 预算 ¥5000",
    ex3Title: "十一，情侣，预算 5000",
    ex3Desc: "杭州湖山 · 错峰浪漫不拥挤",
    settingsTitle: "设置",
    tabGeneral: "通用",
    tabAppearance: "外观",
    generalSub: "配置界面语言、快捷交互与本地记忆偏好。",
    langSection: "语言与地区",
    workspaceSection: "工作台交互",
    shortcutLabel: "发送行程指令",
    shortcutDesc: "在输入框内使用组合键快速生成行程",
    clearPrefLabel: "本地偏好记忆",
    clearPrefDesc: "清除浏览器保存的上次目的地、天数与预算记录",
    clearPrefBtn: "清除记录",
    langLabel: "界面语言",
    langDesc: "切换工作台显示的语言文字",
    themeLabel: "主题风格",
    themeDesc: "选择浅色、深色或跟随系统外观模式。",
    themeLight: "浅色模式",
    themeLightDesc: "温润瓷白纸感，适合白天明亮环境。",
    themeDark: "深色模式",
    themeDarkDesc: "深邃低噪暗色，夜间规划更舒适。",
    themeSystem: "跟随系统",
    themeSystemDesc: "自动同步操作系统的明暗外观。",
    docsTitle: "使用文档",
    docsSub: "查阅功能说明、指令技巧与常见问题。",
    docsPlaceholder: "使用文档内容待补充",
    done: "完成",
    pickCity: "选择",
    tbd: "待定",
    unlimited: "不限",
    adTag: "推广",
    adTitle: "合作推广位 · 大图与名称",
    adRestore: "展开合作推荐",
  },
  en: {
    brand: "XianXing AI",
    myTrips: "My Trips",
    newTrip: "New Trip Plan",
    recentTitle: "Recent Trips",
    allTrips: "View all saved trips",
    settings: "Settings",
    heroTitle: "Plan a trip in one sentence",
    heroSub: "Tell us where, how long, and your budget — we handle the rest.",
    placeholder: "Where do you want to go, for how many days, and what's your budget…",
    pillCity: "Destination",
    pillTrip: "Trip",
    pillBudget: "Budget",
    smartParse: "Auto-parse",
    genBtn: "Generate",
    ex1Tag: "2 Days · Family",
    ex1Title: "2-day calm weekend with kids",
    ex1Desc: "Quiet ancient town · Easy pace",
    ex2Tag: "5 Days · ¥2000",
    ex2Title: "5 days in Chengdu, foodie tour",
    ex2Desc: "Street food · Local flavors",
    ex3Tag: "Couple · ¥5000",
    ex3Title: "Golden Week in Hangzhou, couple",
    ex3Desc: "West Lake · Off-peak romance",
    settingsTitle: "Settings",
    tabGeneral: "General",
    tabAppearance: "Appearance",
    generalSub: "Configure language, shortcuts, and local preferences.",
    langSection: "Language & Region",
    workspaceSection: "Workspace",
    shortcutLabel: "Send prompt",
    shortcutDesc: "Generate itinerary directly from the input box",
    clearPrefLabel: "Saved preferences",
    clearPrefDesc: "Clear remembered destination, days, and budget",
    clearPrefBtn: "Clear",
    langLabel: "Language",
    langDesc: "Switch workspace display language",
    themeLabel: "Theme",
    themeDesc: "Choose light, dark, or match your device appearance.",
    themeLight: "Light",
    themeLightDesc: "Warm porcelain canvas for daylight focus.",
    themeDark: "Dark",
    themeDarkDesc: "Deep low-glare canvas for night planning.",
    themeSystem: "System",
    themeSystemDesc: "Automatically follow your OS theme setting.",
    docsTitle: "Documentation",
    docsSub: "Guides, prompt tips, and FAQs.",
    docsPlaceholder: "Documentation is coming soon.",
    done: "Done",
    pickCity: "Select",
    tbd: "TBD",
    unlimited: "Any",
    adTag: "Sponsored",
    adTitle: "Partner Spotlight",
    adRestore: "Show partner spotlight",
  },
};

function applyLang(lang) {
  currentLang = lang === "en" ? "en" : "zh";
  try { localStorage.setItem(XXZC_LANG_KEY, currentLang); } catch (e) {}
  const dict = I18N[currentLang];
  document.documentElement.lang = currentLang === "en" ? "en" : "zh-CN";
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const k = el.dataset.i18n;
    if (k === "heroTitle") {
      el.innerHTML = currentLang === "en"
        ? `Plan a trip in <span class="hero-accent">one sentence</span>`
        : `一句话，排好<span class="hero-accent">一趟旅行</span>`;
      return;
    }
    if (dict[k] !== undefined) el.textContent = dict[k];
  });
  if ($("text")) $("text").placeholder = dict.placeholder;
  document.querySelectorAll("#lang-seg button").forEach((b) => {
    b.classList.toggle("on", b.dataset.lang === currentLang);
  });
  syncPills();
}

function syncThemeButtons() {
  const mode = typeof getThemeMode === "function" ? getThemeMode() : "light";
  document.querySelectorAll("#theme-seg [data-theme-opt]").forEach((b) => {
    b.classList.toggle("on", b.dataset.themeOpt === mode);
  });
}

function switchSettingsTab(tab) {
  document.querySelectorAll("#settings-nav-list [data-stab]").forEach((b) => {
    const on = b.dataset.stab === tab;
    b.classList.toggle("on", on);
    b.setAttribute("aria-selected", on ? "true" : "false");
  });
  document.querySelectorAll(".settings-pane").forEach((p) => {
    p.classList.toggle("on", p.dataset.spane === tab);
  });
}

function openSettings() {
  closePopover();
  closeMobileSidebar();
  syncThemeButtons();
  const modal = $("settings-modal");
  if (modal) modal.classList.add("open");
}

function closeSettings() {
  const modal = $("settings-modal");
  if (modal) modal.classList.remove("open");
}

/* ---------- 核心胶囊（Pill）视图同步 ---------- */
function flashPill(key) {
  const mapKey = (key === "origin" || key === "date" || key === "people" || key === "days") ? "trip" : key;
  const el = $("pill-" + mapKey);
  if (!el) return;
  el.classList.remove("just-filled");
  void el.offsetWidth;
  el.classList.add("just-filled");
}

function syncPills(flashKeys = []) {
  const setPill = (key, text, isFilled) => {
    const pill = $("pill-" + key);
    const val = $("val-" + key);
    if (!pill || !val) return;
    val.textContent = text;
    pill.classList.toggle("filled", !!isFilled);
    if (isFilled) pill.classList.remove("needs");
  };

  const dict = I18N[currentLang] || I18N.zh;
  setPill("city", state.city || dict.pickCity, !!state.city);

  const tripParts = [];
  if (state.origin) tripParts.push(`${state.origin}出发`);
  if (state.startDate) tripParts.push(state.startDate.slice(5));
  if (state.days) tripParts.push(`${state.days}天`);
  if (state.people) tripParts.push(`${state.people}人`);
  setPill("trip", tripParts.length ? tripParts.join(" · ") : dict.tbd, tripParts.length > 0);

  setPill("budget", state.budget ? `¥${state.budget}` : dict.unlimited, !!state.budget);

  if ($("no-limit")) {
    $("no-limit").classList.toggle("on", state.budget === null);
  }

  document.querySelectorAll("[data-qp]").forEach((b) => {
    b.classList.toggle("on", Number(b.dataset.qp) === state.people);
  });
  document.querySelectorAll("[data-qd]").forEach((b) => {
    b.classList.toggle("on", Number(b.dataset.qd) === state.days);
  });
  document.querySelectorAll("[data-qb]").forEach((b) => {
    b.classList.toggle("on", Number(b.dataset.qb) === state.budget);
  });

  [...new Set(flashKeys)].forEach(flashPill);
}

/* ---------- 轻量级 Popover / 手机端 Sheet 控制器 ---------- */
function positionPopover(triggerEl) {
  const pop = $("pill-popover");
  if (!pop || !triggerEl) return;
  if (window.innerWidth <= 767) {
    pop.style.left = "";
    pop.style.top = "";
    pop.style.width = "";
    pop.style.maxHeight = "";
    return;
  }
  const rect = triggerEl.getBoundingClientRect();
  const popW = activePill === "trip" ? Math.min(344, window.innerWidth - 24) : Math.min(308, window.innerWidth - 24);
  pop.style.width = `${popW}px`;
  let left = rect.left;
  left = Math.max(12, Math.min(window.innerWidth - popW - 12, left));
  const top = Math.round(rect.bottom + 8);
  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${top}px`;
  pop.style.maxHeight = `${Math.max(180, window.innerHeight - top - 14)}px`;
}

function openPopover(key) {
  if (activePill === key) {
    closePopover();
    return;
  }
  activePill = key;
  const pop = $("pill-popover");
  const backdrop = $("popover-backdrop");
  const trigger = $("pill-" + key);
  if (!pop || !trigger) return;

  $("popover-title").textContent = PILL_TITLES[key] || "选择参数";

  document.querySelectorAll(".param-pill").forEach((p) => {
    const on = p.dataset.pill === key;
    p.classList.toggle("active", on);
    p.setAttribute("aria-expanded", on ? "true" : "false");
  });
  document.querySelectorAll(".popover-panel").forEach((panel) => {
    panel.classList.toggle("active", panel.dataset.panel === key);
  });

  pop.classList.add("open");
  if (backdrop) backdrop.classList.add("open");
  positionPopover(trigger);

  if (key === "budget" && $("budget")) {
    setTimeout(() => $("budget").focus(), 40);
  }
}

function closePopover() {
  activePill = null;
  const pop = $("pill-popover");
  const backdrop = $("popover-backdrop");
  if (pop) pop.classList.remove("open");
  if (backdrop) backdrop.classList.remove("open");
  document.querySelectorAll(".param-pill").forEach((p) => {
    p.classList.remove("active");
    p.setAttribute("aria-expanded", "false");
  });
}

/* ---------- 解析回显：停止输入 600ms 后出现 ----------
   文本里说清楚的天数/预算会回填到控件上（用户手动改过控件则以控件为准）。 */
let echoTimer = null;
function scheduleEcho() {
  clearTimeout(echoTimer);
  const raw = $("text").value.trim();
  if (!raw) {
    $("echo").textContent = "";
    clearAutoFilledParams();
    return;
  }
  echoTimer = setTimeout(async () => {
    const text = $("text").value.trim();
    if (text.length < 2) { $("echo").textContent = ""; return; }
    try {
      const r = await API.chat(text, {}, {
        days: state.daysTouched ? state.days : null,
        budget: state.budgetTouched ? state.budget : null,
      });
      const need = (r && r.need) || {};
      const city = need.city;
      const people = need.companions || 1;
      const days = need.days;
      const budget = need.budget;
      const changed = [];

      if (city && city !== "__unknown__" && !state.cityTouched) {
        if (state.city !== city) changed.push("city");
        state.city = city;
        paintCities();
      }
      if (need.companions && !state.peopleTouched) {
        const nextPeople = Math.max(1, Math.min(10, Number(need.companions)));
        if (state.people !== nextPeople) changed.push("people");
        state.people = nextPeople;
        renderPeople();
      }
      if (days && !state.daysTouched) {
        const nextDays = Math.max(1, Math.min(15, Number(days)));
        if (state.days !== nextDays) changed.push("days");
        state.days = nextDays;
        renderDays();
      }
      if (typeof budget === "number" && !state.budgetTouched) {
        if (state.budget !== budget) changed.push("budget");
        state.budget = budget;
        $("budget").value = budget;
      }
      if (need.start_date && !state.dateTouched) {
        if (state.startDate !== need.start_date) changed.push("date");
        state.startDate = need.start_date;
        $("start-date").value = need.start_date;
      }

      // 4 项都齐了就不用再点“自动解析”
      const complete = (city && city !== "__unknown__") && state.days && state.people && (state.budgetTouched || state.budget);
      if ($("btn-smart")) {
        $("btn-smart").style.display = complete ? "none" : "";
      }

      syncPills(changed);

      const parts = [];
      if (city && city !== "__unknown__") parts.push(city);
      parts.push(`${people} 人`);
      if (state.days) parts.push(`${state.days} 天`);
      if (state.budget) parts.push(`预算 ¥${state.budget}`);
      $("echo").textContent = parts.length ? "已理解：" + parts.join(" · ") : "";
    } catch (e) { /* 回显失败不打扰用户 */ }
  }, 600);
}

/* ---------- 偏好记忆：记住上次的城市 / 人数 / 天数 / 预算 ---------- */
const XXZC_PREF = "xianxing_pref_v1";

function savePref() {
  try {
    localStorage.setItem(XXZC_PREF, JSON.stringify({
      city: state.city, people: state.people, days: state.days,
      budget: state.budget, startDate: state.startDate,
    }));
  } catch (e) { /* 隐私模式可能禁用 */ }
}

function loadPref() {
  try {
    const raw = localStorage.getItem(XXZC_PREF);
    if (!raw) { syncPills(); return; }
    const p = JSON.parse(raw);
    if (p.city) state.city = p.city;
    if (p.people) { state.people = Math.max(1, Math.min(10, p.people)); }
    if (p.days) { state.days = Math.max(1, Math.min(15, p.days)); }
    if (typeof p.budget === "number") { state.budget = p.budget; $("budget").value = p.budget; }
    if (p.startDate) { state.startDate = p.startDate; $("start-date").value = p.startDate; }
    renderPeople();
    renderDays();
    paintCities();
    syncPills();
  } catch (e) { /* ignore */ }
}

/* ---------- 服务唤醒提示（Render 免费版休眠后首次访问会慢/503） ---------- */
let coldTimer = null;

function isColdError(e) {
  const s = e && e.status;
  return s === 0 || s === 502 || s === 503 || s === 504;
}

function showColdStart() {
  let box = document.getElementById("cold");
  if (!box) {
    box = document.createElement("div");
    box.id = "cold";
    box.className = "card cold";
    const host = document.querySelector(".form-col") || document.body;
    host.insertBefore(box, host.firstChild);
  }
  let left = 40;
  const render = () => {
    box.innerHTML = `
      <strong>服务正在启动，稍等一下</strong>
      <p class="hint">免费服务器闲久了会休眠，第一次打开要 30—50 秒。
        大约还剩 <b>${left}</b> 秒，也可以直接点重试。</p>
      <button class="btn sm ghost" id="cold-retry">马上重试</button>`;
    const b = document.getElementById("cold-retry");
    if (b) b.onclick = () => { left = 0; tick(); };
  };

  const tick = async () => {
    clearTimeout(coldTimer);
    if (left <= 0) {
      try {
        await API.health();
        hideColdStart();
        loadCities();
        loadAiBadge();
        loadRecent();
        return;
      } catch (e) { left = 5; }
    }
    render();
    left = Math.max(0, left - 5);
    coldTimer = setTimeout(tick, 5000);
  };

  render();
  left = 35;
  coldTimer = setTimeout(tick, 5000);
}

function hideColdStart() {
  clearTimeout(coldTimer);
  const box = document.getElementById("cold");
  if (box) box.remove();
}

/* ---------- 人数步进器 ---------- */
function renderPeople() {
  $("people").textContent = state.people == null ? "—" : state.people;
  $("people-minus").disabled = state.people == null || state.people <= 1;
  $("people-plus").disabled = state.people != null && state.people >= 10;
  syncPills();
}

/* ---------- 天数步进器 ---------- */
function renderDays() {
  $("days").textContent = state.days == null ? "—" : state.days;
  $("minus").disabled = state.days == null || state.days <= 1;
  $("plus").disabled = state.days != null && state.days >= 15;
  syncPills();
}

/* ---------- 校验 ---------- */
function validate() {
  const text = $("text").value.trim();
  const errs = [];
  $("text").classList.remove("invalid");
  $("budget").classList.remove("invalid");

  // 目的地、天数、人数齐了就能生成，描述可以留空
  const formReady = state.city && state.days && state.people;
  if (!formReady && text.length < 4) {
    $("text").classList.add("invalid");
    errs.push("补一句想去哪，或在指令栏下方选好目的地、天数与人数");
  }
  else if (state.days != null && (state.days < 1 || state.days > 15)) errs.push("天数填 1–15 天");
  if (state.budget !== null && state.budget > 0 && state.budget < 100) {
    $("budget").classList.add("invalid");
    errs.push("预算至少 100 元，或选不限");
  }
  return errs;
}

/* ---------- 生成 ---------- */
async function submit(force, dayOverride, answers) {
  closePopover();

  if (answers) {
    if (answers.people) state.people = Number(answers.people);
    if (answers.days) { state.days = Number(answers.days); state.daysTouched = true; }
    if (answers.budget !== undefined && answers.budget !== null) {
      state.budget = Number(answers.budget);
      state.budgetTouched = true;
      $("budget").value = answers.budget;
    }
    if (answers.city) { state.city = answers.city; paintCities(); }
    renderDays();
    renderPeople();
    syncPills();
  }

  const errs = validate();
  if (errs.length) { $("err").textContent = errs[0]; return; }

  const text = $("text").value.trim();

  if (!answers) {
    try {
      const chat = await API.chat(text, {}, {
        city: state.city || null,
        days: state.days || null,
        budget: state.budget !== null ? state.budget : null,
        people: state.people || null,
      });
      if (!chat.ready) { renderAsk(chat); return; }
      const nd = chat.need || {};
      if (nd.city_explicit && nd.city && nd.city !== "__unknown__" && !state.cityTouched) {
        state.city = nd.city;
        paintCities();
      }
      if (nd.companions && !state.peopleTouched) { state.people = Math.max(1, Math.min(10, Number(nd.companions))); renderPeople(); }
      if (nd.days && !state.daysTouched) { state.days = Math.max(1, Math.min(15, Number(nd.days))); renderDays(); }
      if (typeof nd.budget === "number" && !state.budgetTouched) {
        state.budget = nd.budget;
        $("budget").value = nd.budget;
      }
      syncPills();
    } catch (e) { /* 检测失败就继续生成，交给后端兜底 */ }
  }

  const days = (answers && answers.days) || dayOverride || state.days;
  const people = (answers && answers.people) || state.people || 1;
  const budget = answers ? answers.budget : state.budget;
  const city = answers ? answers.city : null;
  const btn = $("gen");
  const origHtml = btn.innerHTML;
  btn.disabled = true;
  btn.textContent = "规划中…";
  $("err").textContent = "";
  $("ask").innerHTML = "";
  try {
    // 偏好读取失败绝不能挡住生成
    let prof = null;
    try {
      const p0 = prefCollect();
      prof = (p0 && p0.enabled && p0.has_any) ? p0 : null;
    } catch (e) {
      prof = null;
    }
    let disliked = [];
    try { disliked = JSON.parse(localStorage.getItem("xxzc_dislikes") || "[]"); } catch (e) { disliked = []; }
    const trip = await API.generate(text, days, budget, city || state.city, force,
                                    state.daysTouched || !!answers, state.startDate, people,
                                    state.origin, prof, disliked.length ? disliked : null);
    localStorage.setItem("last_trip", trip.trip_id);
    recordTripMode(trip.trip_id, "solo");
    savePref();
    location.href = `/plan.html?trip=${encodeURIComponent(trip.trip_id)}`;
  } catch (e) {
    if (isColdError(e)) { showColdStart(); btn.disabled = false; btn.innerHTML = origHtml; return; }
    const d = e.detail || {};
    if (d.code === "UNKNOWN_CITY") {
      showCityAsk(d.supported || []);
    } else if (d.code === "BUDGET_TOO_LOW") {
      showBudgetAsk(d);
    } else if (d.code === "NO_DATA") {
      showCityAsk(d.supported || [], d.message);
    } else {
      $("err").textContent = (e.message && e.message !== "连不上服务器")
        ? e.message + "（再点一次试试）"
        : "没生成出来，再试一次";
    }
  } finally {
    btn.disabled = false;
    btn.innerHTML = origHtml;
  }
}

/* 缺信息时直接问：城市给按钮、天数给步进器、预算给输入框 */
function renderAsk(chat) {
  const cities = chat.supported_cities || [];
  const qs = chat.questions || [];
  const blocks = qs.map((q) => {
    const msg = q.message ? `<span class="muted">（${esc(q.message)}）</span>` : "";
    if (q.slot === "city") {
      return `<div class="ask-row" data-slot="city">
        <label class="field">${esc(q.question)} ${msg}</label>
        <div class="chips" style="margin-top:6px">${
          cities.map((c) => `<button type="button" class="chip" data-city="${esc(c)}">${esc(c)}</button>`).join("")
        }</div>
      </div>`;
    }
    if (q.slot === "people") {
      return `<div class="ask-row" data-slot="people">
        <label class="field">${esc(q.question)} ${msg}</label>
        <input type="number" min="1" max="10" value="${state.people || ""}" placeholder="几个人" />
      </div>`;
    }
    if (q.slot === "days") {
      return `<div class="ask-row" data-slot="days">
        <label class="field">${esc(q.question)}</label>
        <input type="number" min="1" max="15" value="${state.days || 2}" />
      </div>`;
    }
    return `<div class="ask-row" data-slot="budget">
      <label class="field">${esc(q.question)}</label>
      <input type="number" min="0" step="100" placeholder="留空 = 不限" />
    </div>`;
  }).join("");

  $("ask").innerHTML = `
    <div class="card ask-card">
      <h2 style="margin-bottom:6px">还差一点信息</h2>
      ${blocks}
      <div style="display:flex;gap:10px;margin-top:14px;flex-wrap:wrap">
        <button type="button" class="btn ghost" id="ask-cancel" style="flex:1">重新说</button>
        <button type="button" class="btn" id="ask-go" style="flex:2">好，生成行程</button>
      </div>
    </div>`;

  highlightMissing(qs.map((q) => q.slot));

  $("ask").querySelectorAll("[data-city]").forEach((b) => {
    b.onclick = () => {
      $("ask").querySelectorAll("[data-city]").forEach((x) => x.classList.remove("on"));
      b.classList.add("on");
    };
  });

  $("ask-cancel").onclick = () => { $("ask").innerHTML = ""; highlightMissing([]); };
  $("ask-go").onclick = () => {
    const picked = $("ask").querySelector("[data-city].on");
    const city = picked ? picked.dataset.city : null;
    if (qs.some((q) => q.slot === "city") && !city) return toast("先选一个城市");
    const peopleEl = $("ask").querySelector('[data-slot="people"] input');
    const people = peopleEl ? (Number(peopleEl.value) || state.people) : state.people;
    if (!people) return toast("请先填几个人");
    const daysEl = $("ask").querySelector('[data-slot="days"] input');
    const budgetEl = $("ask").querySelector('[data-slot="budget"] input');
    const answers = {
      city: city,
      people: people,
      days: daysEl ? Number(daysEl.value) || state.days : state.days,
      budget: budgetEl && budgetEl.value ? Number(budgetEl.value) : null,
    };
    submit(false, null, answers);
  };
}

function showCityAsk(cities, message) {
  $("err").textContent = message || "没认出目的地，选一个城市：";
  $("ask").innerHTML = `<div class="card ask-card"><div class="chips">${
    cities.map((c) => `<button type="button" class="chip" data-city="${esc(c)}">${esc(c)}</button>`).join("")
  }</div></div>`;
  highlightMissing(["city"]);

  $("ask").querySelectorAll("[data-city]").forEach((b) => {
    b.onclick = () => {
      state.city = b.dataset.city;
      paintCities();
      syncPills(["city"]);
      $("text").value = `去${b.dataset.city}${$("text").value.replace(/^去[^\u4e00-\u9fff]*/, "")}`;
      $("ask").innerHTML = "";
      $("err").textContent = "";
    };
  });
}

function showBudgetAsk(info) {
  $("err").textContent = "";
  $("ask").innerHTML = `
    <div class="card ask-card danger-card">
      <strong style="color:var(--danger)">${esc(info.message)}</strong>
      ${(info.suggestions || []).map((s) => `<p class="hint">· ${esc(s)}</p>`).join("")}
      <button type="button" class="btn sm" id="force" style="margin-top:12px">仍然生成</button>
    </div>`;
  $("force").onclick = () => submit(true);
}

/* ---------- 智能识别：一次把城市/日期/天数/预算填好 ---------- */
async function smartFill() {
  const text = $("text").value.trim();
  if (text.length < 2) return toast("先写一句想去哪儿");
  const btn = $("btn-smart");
  const origHtml = btn.innerHTML;
  btn.disabled = true;
  btn.textContent = "解析中…";
  try {
    const r = await API.chat(text, {}, {});
    const need = (r && r.need) || {};
    const filled = [];
    const flash = [];

    if (need.city && need.city !== "__unknown__") {
      state.city = need.city;
      paintCities();
      filled.push(need.city);
      flash.push("city");
    }
    if (need.companions) {
      state.people = Math.max(1, Math.min(10, Number(need.companions)));
      renderPeople();
      filled.push(state.people + " 人");
      flash.push("people");
    }
    if (need.days) {
      state.days = Math.max(1, Math.min(15, Number(need.days)));
      renderDays();
      filled.push(state.days + " 天");
      flash.push("days");
    }
    if (typeof need.budget === "number") {
      state.budget = need.budget;
      $("budget").value = need.budget;
      filled.push("预算 ¥" + need.budget);
      flash.push("budget");
    }
    if (need.start_date) {
      state.startDate = need.start_date;
      $("start-date").value = need.start_date;
      filled.push(need.start_date);
      flash.push("date");
    }
    syncPills(flash);
    toast(filled.length ? "已回填：" + filled.join(" · ") : "这句话里没读到新信息");
  } catch (e) {
    toast(e.message);
  } finally {
    btn.disabled = false;
    btn.innerHTML = origHtml;
  }
}

function paintCities() {
  $("city-chips").querySelectorAll("[data-city]").forEach((b) => {
    b.classList.toggle("on", b.dataset.city === state.city);
  });
}

async function loadCities() {
  try {
    const r = await API.cities();
    $("city-chips").innerHTML = (r.cities || []).map(
      (c) => `<button type="button" class="chip" data-city="${esc(c)}">${esc(c)}</button>`
    ).join("");
    $("city-list").innerHTML = (r.cities || []).map((c) => `<option value="${esc(c)}"></option>`).join("");
    $("city-chips").querySelectorAll("[data-city]").forEach((b) => {
      b.onclick = () => {
        state.cityTouched = true;
        state.city = b.dataset.city;
        paintCities();
        syncPills(["city"]);
        closePopover();
      };
    });
    paintCities();
  } catch (e) { /* 城市列表拿不到不影响手填 */ }
}

/* ---------- AI 状态角标：顶栏极简小圆点徽章 ---------- */
async function loadAiBadge() {
  const el = $("ai-badge");
  if (!el) return;
  try {
    const h = await API.health();
    el.classList.remove("is-online", "is-rule");
    if (h.model) {
      el.textContent = "AI · " + h.model;
      el.title = "AI 引擎已连接：" + h.model;
      el.classList.add("is-online");
    } else {
      el.textContent = "规则模式";
      el.title = "未配置 LLM_API_KEY，当前使用本地规则模式";
      el.classList.add("is-rule");
    }
  } catch (e) {
    el.textContent = "";
    el.style.display = "none";
  }
}

/* 把缺的那几项在指令胶囊条里高亮出来 */
function highlightMissing(slots) {
  const pillMap = {
    city: "pill-city",
    days: "pill-trip",
    people: "pill-trip",
    budget: "pill-budget",
  };
  document.querySelectorAll(".param-pill.needs").forEach((el) => el.classList.remove("needs"));
  (slots || []).forEach((slot) => {
    const pill = pillMap[slot] && $(pillMap[slot]);
    if (pill) pill.classList.add("needs");
  });
}

/* ---------- 前端记录单人 / 多人归属，让两个工作台各自展示各自的最近行程 ---------- */
const XXZC_TRIP_MODES = "xianxing_trip_modes_v1";

function readTripModes() {
  try { return JSON.parse(localStorage.getItem(XXZC_TRIP_MODES) || "{}"); } catch (e) { return {}; }
}

function recordTripMode(tripId, mode) {
  if (!tripId) return;
  try {
    const map = readTripModes();
    map[tripId] = mode === "group" ? "group" : "solo";
    localStorage.setItem(XXZC_TRIP_MODES, JSON.stringify(map));
  } catch (e) { /* ignore */ }
}

function getCurrentWorkspaceMode() {
  const sp = new URLSearchParams(location.search);
  return (sp.get("mode") === "group" || !!sp.get("code")) ? "group" : "solo";
}

function detectTripMode(trip, modeMap) {
  if (trip && trip.is_group) return "group";
  if (trip && trip.trip_id && modeMap[trip.trip_id]) return modeMap[trip.trip_id];
  if (trip && (trip.title || "").includes("同行")) return "group";
  return "solo";
}

/* ---------- 左侧边栏“最近行程”列表（单人 / 多人统一展示，多人行程带专属「多人偏好*」小标记） ---------- */
async function loadRecent() {
  try {
    const titleEl = document.querySelector(".sidebar-section-title");
    if (titleEl) {
      titleEl.textContent = currentLang === "en" ? "Recent Trips" : "最近行程";
    }
    const r = await API.list(30);
    const modeMap = readTripModes();
    const rows = (r.trips || []).slice(0, 15);
    if (!rows.length) {
      $("recent").innerHTML = `<div class="sidebar-empty">还没有规划记录<br>在右侧说一句话或录入成员偏好即可开始</div>`;
      return;
    }

    $("recent").innerHTML = rows.map((t) => {
      const isGroup = detectTripMode(t, modeMap) === "group";
      const metaParts = [];
      if (isGroup && t.people) metaParts.push(`${t.people}人`);
      if (t.days) metaParts.push(`${t.days}天`);
      if (t.total_cost) metaParts.push(`¥${t.total_cost}`);
      else if (t.start_date) metaParts.push(t.start_date.slice(5));
      const initial = (t.city || t.title || "行").slice(0, 1);
      const groupBadge = isGroup
        ? `<span class="sidebar-trip-badge" title="多人偏好规划行程">多人偏好✦</span>`
        : "";
      return `
      <div class="sidebar-trip recent-item ${isGroup ? "is-group" : ""}" data-id="${esc(t.trip_id)}" data-mode="${isGroup ? "group" : "solo"}" tabindex="0" role="button">
        <span class="sidebar-trip-ico ${isGroup ? "is-group" : ""}" aria-hidden="true">${esc(initial)}</span>
        <span class="sidebar-trip-info">
          <span class="sidebar-trip-title-row">
            <span class="sidebar-trip-title">${esc(t.title || t.city || "未命名行程")}</span>
            ${groupBadge}
          </span>
          <span class="sidebar-trip-meta">${esc(metaParts.join(" · ") || "查看行程")}</span>
        </span>
        <button type="button" class="sidebar-trip-del recent-del" data-del="${esc(t.trip_id)}" title="删除这条记录" aria-label="删除这条记录">✕</button>
      </div>`;
    }).join("");

    $("recent").querySelectorAll(".recent-item").forEach((el) => {
      const openTrip = () => {
        const from = el.dataset.mode === "group" ? "group" : "solo";
        location.href = `/plan.html?trip=${encodeURIComponent(el.dataset.id)}&from=${from}`;
      };
      el.onclick = (ev) => {
        if (ev.target.closest("[data-del]")) return;
        openTrip();
      };
      el.onkeydown = (ev) => {
        if (ev.key === "Enter" || ev.key === " ") {
          if (ev.target.closest("[data-del]")) return;
          ev.preventDefault();
          openTrip();
        }
      };
    });

    $("recent").querySelectorAll("[data-del]").forEach((btn) => {
      btn.onclick = async (ev) => {
        ev.stopPropagation();
        const id = btn.dataset.del;
        if (!window.confirm("删除这条行程记录？删掉就找不回来了")) return;
        try {
          await API.remove(id);
          toast("已删除");
          loadRecent();
        } catch (e) { toast(e.message); }
      };
    });
  } catch (e) {
    $("recent").innerHTML = "";
    if (isColdError(e)) showColdStart();
  }
}

/* ---------- 事件绑定 ---------- */
document.addEventListener("DOMContentLoaded", () => {
  renderDays();
  renderPeople();

  // 侧边栏折叠与移动端抽屉、设置弹窗
  if ($("sidebar-toggle")) $("sidebar-toggle").onclick = toggleSidebar;
  if ($("sidebar-scrim")) $("sidebar-scrim").onclick = closeMobileSidebar;
  if ($("sidebar-close-mobile")) $("sidebar-close-mobile").onclick = closeMobileSidebar;
  if ($("btn-new-trip")) $("btn-new-trip").onclick = resetNewPlanning;
  const settingsWrap = $("sidebar-settings-wrap");
  const closeQuickMenu = () => {
    if (settingsWrap) settingsWrap.classList.remove("menu-open");
    if ($("btn-settings")) $("btn-settings").setAttribute("aria-expanded", "false");
  };
  if ($("btn-settings")) {
    $("btn-settings").onclick = (ev) => {
      ev.stopPropagation();
      if (!settingsWrap) { openSettings(); return; }
      const open = settingsWrap.classList.toggle("menu-open");
      $("btn-settings").setAttribute("aria-expanded", open ? "true" : "false");
    };
  }
  if ($("menu-open-settings")) {
    $("menu-open-settings").onclick = () => {
      closeQuickMenu();
      openSettings();
    };
  }
  document.addEventListener("click", (ev) => {
    if (settingsWrap && !settingsWrap.contains(ev.target)) closeQuickMenu();
  });
  if ($("settings-close")) $("settings-close").onclick = closeSettings;
  if ($("settings-modal")) {
    $("settings-modal").onclick = (ev) => {
      if (ev.target.id === "settings-modal") closeSettings();
    };
  }
  document.querySelectorAll("#lang-seg button").forEach((b) => {
    b.onclick = () => applyLang(b.dataset.lang);
  });
  document.querySelectorAll("#theme-seg [data-theme-opt]").forEach((b) => {
    b.onclick = () => {
      if (typeof applyTheme === "function") applyTheme(b.dataset.themeOpt);
      syncThemeButtons();
    };
  });
  document.querySelectorAll("#settings-nav-list [data-stab]").forEach((b) => {
    b.onclick = () => switchSettingsTab(b.dataset.stab);
  });
  if ($("settings-search")) {
    $("settings-search").addEventListener("input", () => {
      const q = $("settings-search").value.trim().toLowerCase();
      document.querySelectorAll("#settings-nav-list [data-stab]").forEach((b) => {
        const match = !q || b.textContent.toLowerCase().includes(q) || b.dataset.stab.includes(q);
        b.style.display = match ? "" : "none";
      });
    });
  }
  if ($("btn-clear-pref")) {
    $("btn-clear-pref").onclick = () => {
      try { localStorage.removeItem(XXZC_PREF); } catch (e) {}
      resetNewPlanning();
      toast(currentLang === "en" ? "Saved preferences cleared" : "已清除本地偏好记录");
    };
  }
  applyLang(currentLang);
  syncThemeButtons();

  // 首页预留图片广告位交互（点开看介绍弹窗 / FLIP 丝滑收起与弹出）
  renderHomeAd();
  if ($("ad-close")) {
    $("ad-close").onclick = (ev) => {
      ev.stopPropagation();
      setAdVisible(false, true);
    };
  }
  if ($("ad-restore-btn")) {
    $("ad-restore-btn").onclick = () => setAdVisible(true, true);
  }
  window.toggleHomeAd = (show) => {
    const showcase = $("bento-showcase");
    const next = typeof show === "boolean" ? show : (showcase && showcase.classList.contains("no-ad"));
    setAdVisible(next, true);
  };
  if ($("ad-banner-link")) {
    $("ad-banner-link").onclick = openAdDetail;
    $("ad-banner-link").onkeydown = (ev) => {
      if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        openAdDetail();
      }
    };
  }
  if ($("ad-modal-close")) $("ad-modal-close").onclick = closeAdDetail;
  if ($("ad-modal-dismiss")) $("ad-modal-dismiss").onclick = closeAdDetail;
  if ($("ad-detail-modal")) {
    $("ad-detail-modal").onclick = (ev) => {
      if (ev.target.id === "ad-detail-modal") closeAdDetail();
    };
  }

  // 胶囊点击弹出 Popover
  document.querySelectorAll(".param-pill").forEach((btn) => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      openPopover(btn.dataset.pill);
    };
  });

  if ($("popover-backdrop")) $("popover-backdrop").onclick = closePopover;
  if ($("popover-done")) $("popover-done").onclick = closePopover;
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") {
      if (activePill) closePopover();
      closeMobileSidebar();
      closeQuickMenu();
      closeSettings();
      closeAdDetail();
    }
  });
  window.addEventListener("resize", () => {
    if (activePill) positionPopover($("pill-" + activePill));
    if (isDesktop()) closeMobileSidebar();
  });

  // 快捷键 Ctrl/Cmd + Enter 发送指令
  $("text").addEventListener("keydown", (ev) => {
    if ((ev.ctrlKey || ev.metaKey) && ev.key === "Enter") {
      ev.preventDefault();
      submit(false);
    }
  });

  // 快捷人数 / 天数 / 预算按钮
  document.querySelectorAll("[data-qp]").forEach((b) => {
    b.onclick = () => {
      state.peopleTouched = true;
      state.people = Number(b.dataset.qp);
      renderPeople();
      flashPill("people");
    };
  });
  document.querySelectorAll("[data-qd]").forEach((b) => {
    b.onclick = () => {
      state.daysTouched = true;
      state.days = Number(b.dataset.qd);
      renderDays();
      flashPill("days");
    };
  });
  document.querySelectorAll("[data-qb]").forEach((b) => {
    b.onclick = () => {
      state.budgetTouched = true;
      state.budget = Number(b.dataset.qb);
      $("budget").value = state.budget;
      syncPills(["budget"]);
      closePopover();
    };
  });

  $("text").addEventListener("input", () => {
    autoResizeTextarea();
    scheduleEcho();
  });
  autoResizeTextarea();
  $("minus").onclick = () => {
    state.daysTouched = true;
    state.days = Math.max(1, (state.days || 2) - 1);
    renderDays();
  };
  $("plus").onclick = () => {
    state.daysTouched = true;
    state.days = Math.min(15, (state.days || 0) + 1);
    renderDays();
  };
  $("budget").addEventListener("input", () => {
    state.budgetTouched = true;
    const v = $("budget").value.trim();
    state.budget = v === "" ? null : Number(v);
    syncPills();
  });
  $("no-limit").onclick = () => {
    state.budgetTouched = true;
    $("budget").value = "";
    state.budget = null;
    syncPills(["budget"]);
  };
  $("gen").onclick = () => submit(false);
  $("btn-smart").onclick = smartFill;
  $("origin-select").addEventListener("input", () => {
    state.origin = $("origin-select").value.trim() || null;
    syncPills();
  });
  $("origin-select").onchange = () => {
    state.origin = $("origin-select").value.trim() || null;
    syncPills(["origin"]);
  };
  $("people-minus").onclick = () => {
    state.peopleTouched = true;
    state.people = Math.max(1, (state.people || 2) - 1);
    renderPeople();
  };
  $("people-plus").onclick = () => {
    state.peopleTouched = true;
    state.people = Math.min(10, (state.people || 0) + 1);
    renderPeople();
  };
  const today = new Date().toISOString().slice(0, 10);
  $("start-date").min = today;
  $("start-date").onchange = () => {
    state.dateTouched = true;
    state.startDate = $("start-date").value || null;
    syncPills(["date"]);
  };

  loadCities();
  loadAiBadge();
  // 未输入内容时保持空白胶囊（目的地 选择 / 出发天数 待定 / 预算 不限），不自动回填上次旧记忆
  renderPeople();
  renderDays();
  paintCities();
  syncPills();

  // 演示：/?demo=ask 直接走一遍"缺信息 → 反问"
  if (new URLSearchParams(location.search).get("demo") === "ask") {
    $("text").value = "我想出去玩";
    setTimeout(() => submit(false), 600);
  }
  document.querySelectorAll("#examples button").forEach((b) => {
    b.onclick = () => {
      state.daysTouched = false;
      state.budgetTouched = false;
      state.cityTouched = false;
      state.peopleTouched = false;
      state.dateTouched = false;
      $("text").value = b.dataset.fill;
      autoResizeTextarea();
      $("text").focus();
      scheduleEcho();
    };
  });
  loadRecent();
  prefInit();


/* ---------------- 首次打开：提醒设置偏好 ---------------- */
const PREF_PROMPT_KEY = "xxzc_pref_prompt_at";

function openPrefsPage() {
  const open = $("menu-open-settings") || $("btn-settings");
  if (open) open.click();
  setTimeout(() => {
    const tab = document.querySelector('[data-stab="prefs"]');
    if (tab) tab.click();
  }, 220);
}

function prefPromptMaybe(hasSaved) {
  if (hasSaved) return;                       // 已设置过，不再打扰
  const last = Number(localStorage.getItem(PREF_PROMPT_KEY) || 0);
  if (last && Date.now() - last < 7 * 24 * 3600 * 1000) return;   // 7 天冷却

  const host = document.querySelector(".ws-hero") || document.querySelector("main") || document.body;
  const card = document.createElement("div");
  card.className = "pref-prompt";
  card.innerHTML = `
    <div class="pref-prompt-txt">
      <b>先设一下你的偏好？</b>
      <span>口味、节奏、忌口记住一次，以后不用每次重说。</span>
    </div>
    <div class="pref-prompt-act">
      <button class="btn sm" id="pref-prompt-go">现在设置</button>
      <button class="btn sm ghost" id="pref-prompt-later">以后再说</button>
    </div>`;
  host.insertBefore(card, host.firstChild);
  card.querySelector("#pref-prompt-go").onclick = () => {
    localStorage.setItem(PREF_PROMPT_KEY, String(Date.now()));
    card.remove();
    openPrefsPage();
  };
  card.querySelector("#pref-prompt-later").onclick = () => {
    localStorage.setItem(PREF_PROMPT_KEY, String(Date.now()));
    card.remove();
  };
}

  prefPromptMaybe(!!prefRead());


/* ---------------- 偏好记忆（本地缓存 + 后端长期存储） ---------------- */
const PREF_DEVICE = (() => {
  let d = localStorage.getItem("xxzc_device");
  if (!d) {
    d = "dev_" + Math.random().toString(36).slice(2, 10);
    localStorage.setItem("xxzc_device", d);
  }
  return d;
})();
const PREF_KEY = "xxzc_profile_v1";

/* 默认偏好：大多数人适用的「普通档」，首次打开就预置，可随意修改 */
const DEFAULT_PROFILE = {
  enabled: true,
  tastes: ["清淡"],
  pace: "balanced",
  mobility: "normal",
  spot_types: ["自然", "人文"],
  avoid_foods: [],
  source: { tastes: "default", pace: "default", mobility: "default", spot_types: "default" },
};

function prefRead() {
  try {
    return JSON.parse(localStorage.getItem(PREF_KEY) || "null");
  } catch (e) { return null; }
}

function prefWrite(p) {
  localStorage.setItem(PREF_KEY, JSON.stringify(p || {}));
}

/* 把偏好写进设置面板 */
function prefRender(p) {
  const prof = p || {};
  const en = $("pref-enabled");
  if (en) en.checked = prof.enabled !== false;
  document.querySelectorAll(".pref-chips").forEach((box) => {
    const kind = box.dataset.pref;
    const val = prof[kind];
    box.querySelectorAll("[data-val]").forEach((b) => {
      const on = kind === "tastes" || kind === "spot_types"
        ? (val || []).includes(b.dataset.val)
        : val === b.dataset.val;
      b.classList.toggle("on", !!on);
    });
  });
  const avoid = $("pref-avoid");
  if (avoid) avoid.value = (prof.avoid_foods || []).join("，");
  const note = $("pref-note");
  if (note) {
    const n = prof.sample_size;
    const src = prof.source || {};
    const explicit = Object.entries(src).filter(([, v]) => v === "explicit").map(([k]) => k);
    note.textContent = [
      n ? `参考了你最近 ${n} 次行程` : "",
      explicit.length ? `已确认 ${explicit.length} 项` : "",
      prof.updated_at ? `上次保存 ${String(prof.updated_at).slice(0, 16).replace("T", " ")}` : "",
    ].filter(Boolean).join(" · ");
  }
}

/* 从面板读偏好 */
function prefCollect() {
  const out = { enabled: $("pref-enabled") ? $("pref-enabled").checked : true };
  let any = false;
  const source = {};
  document.querySelectorAll(".pref-chips").forEach((box) => {
    const kind = box.dataset.pref;
    const on = [...box.querySelectorAll("[data-val].on")].map((b) => b.dataset.val);
    if (kind === "tastes" || kind === "spot_types") {
      out[kind] = on;
      if (on.length) { any = true; source[kind] = "explicit"; }
    } else {
      out[kind] = on[0] || (kind === "pace" ? "balanced" : "normal");
      if (on.length) { any = true; source[kind] = "explicit"; }
    }
  });
  const avoidEl = $("pref-avoid");
  if (avoidEl && avoidEl.value.trim()) {
    out.avoid_foods = avoidEl.value.split(/[，,、\s]+/).map((x) => x.trim()).filter(Boolean);
    any = true;
    source.avoid_foods = "explicit";
  }
  out.source = source;
  out.has_any = any;
  return out;
}

async function prefLoad() {
  const local = prefRead();
  prefRender(local || DEFAULT_PROFILE);
  try {
    const r = await API.getProfile(PREF_DEVICE);
    if (r && r.profile) {
      const merged = { ...r.profile, updated_at: r.updated_at };
      prefWrite(merged);
      prefRender(merged);
    } else if (!local) {
      // 后端也没有 → 保持默认值（不自动写库，等用户点保存）
      prefRender(DEFAULT_PROFILE);
      const note = $("pref-note");
      if (note) note.textContent = "当前是默认偏好（普通口味 · 正常节奏 · 能走），可以直接改，改完点保存";
    }
  } catch (e) { /* 后端不可用就用本地缓存 */ }
}

async function prefSave() {
  const prof = prefCollect();
  prefWrite(prof);
  try {
    await API.saveProfile(PREF_DEVICE, prof);
    toast?.("偏好已保存");
  } catch (e) {
    toast?.("已保存在本机，服务器同步失败");
  }
  prefRender(prof);
}

function prefInit() {
  const save = $("pref-save");
  if (save) save.onclick = prefSave;

  const clear = $("pref-clear");
  if (clear) clear.onclick = async () => {
    const empty = { ...DEFAULT_PROFILE };
    prefWrite(empty);
    prefRender(empty);
    try { await API.saveProfile(PREF_DEVICE, empty); } catch (e) { /* ignore */ }
    toast?.("已恢复默认偏好");
  };

  document.querySelectorAll(".pref-chips").forEach((box) => {
    const kind = box.dataset.pref;
    box.querySelectorAll("[data-val]").forEach((b) => {
      b.onclick = () => {
        if (kind === "tastes" || kind === "spot_types") {
          b.classList.toggle("on");
        } else {
          box.querySelectorAll("[data-val]").forEach((x) => x.classList.remove("on"));
          b.classList.add("on");
        }
      };
    });
  });

  prefLoad();

  // 直接打开偏好页：/app.html#prefs（方便演示与截图）
  if (location.hash === '#prefs') {
    setTimeout(() => {
      const open = document.getElementById('menu-open-settings') || document.getElementById('btn-settings');
      if (open) open.click();
      setTimeout(() => {
        const tab = document.querySelector('[data-stab="prefs"]');
        if (tab) tab.click();
      }, 220);
    }, 320);
  }
}

});
