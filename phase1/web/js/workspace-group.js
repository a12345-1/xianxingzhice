/* 闲行智策 · 多人同游工作区（严格对齐《多人同行功能说明》）
   1. 主流程：一次录完所有成员 + 四类偏好（口味 / 运动量 / 想看 / 忌口）+ 全组共用预算 + 实时折中预览 → /api/groups/build
   2. 独立广告位：GROUP_AD_CONFIG（顶部展示、带「推广」标识、可关闭可恢复、支持自定义图片与外链）
   3. 保留流程：组码 / 二维码各自填写 → 组长确认汇总（/api/groups、/join、/qr.png、/submit） */
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);

  /* 多人页独立广告位配置：替换图片与文案只需改这里 */
  const GROUP_AD_CONFIG = {
    enabled: true,
    bannerImg: "", // 放一张 16:5 左右海报图，例如 "/assets/ad-group.jpg"
    tag: "推广",
    sponsor: "合作方名称（预留）",
    title: "多人同游 · 合作推广位",
    sub: "景区联票 / 商务包车 / 整栋民宿套餐，适合 3 人以上结伴预订",
    intro: [
      "这里为多人出行合作方预留独立推广位：景区联票、包车接送、多卧民宿套餐、特色团餐等，均适合展示在多人工作区顶部。",
      "接入真实素材时，将海报图片放进 code/web/assets/，并在 GROUP_AD_CONFIG 中填写 bannerImg、sponsor 与 externalUrl 即可生效。",
    ],
    externalUrl: "",
  };

  const TASTES = ["辣", "清淡", "甜", "海鲜", "素食"];
  const M_PACES = [["relaxed", "慢"], ["balanced", "正常"], ["packed", "紧凑"]];
  const M_MOBILITY = [["normal", "能走"], ["less_walk", "少走"], ["with_elder", "带长辈"], ["with_kid", "带小孩"]];
  const M_SPOTS = ["自然", "夜景", "人文", "美食", "拍照", "购物", "亲子"];
  const FALLBACK_CITIES = ["杭州", "成都", "长沙", "西安", "北京", "上海", "广州", "重庆"];

  const MY = {
    device: localStorage.getItem("xxzc_device") || (() => {
      const d = "dev_" + Math.random().toString(36).slice(2, 10);
      localStorage.setItem("xxzc_device", d);
      return d;
    })(),
    get name() { return localStorage.getItem("xxzc_name") || ""; },
    set name(v) { localStorage.setItem("xxzc_name", v); },
    get prefs() { try { return JSON.parse(localStorage.getItem("xxzc_prefs") || "{}"); } catch (e) { return {}; } },
    set prefs(v) { localStorage.setItem("xxzc_prefs", JSON.stringify(v || {})); },
  };

  let CITIES = FALLBACK_CITIES.slice();
  let STATE = {
    mode: "solo",       // solo | group
    submode: "quick",   // quick（一次录完所有人） | collab（组码扫码各自填）
    tab: "create",      // create | join（collab 模式下）
    code: null,
    group: null,
    selectedCity: "杭州",
  };
  let MEMBERS_LIST = null;
  let pollTimer = null;

  function isMobile() {
    const ua = navigator.userAgent || "";
    return /Android|iPhone|iPad|iPod|Mobile|HarmonyOS/i.test(ua) || window.innerWidth < 768;
  }

  function param(k) {
    return new URLSearchParams(location.search).get(k);
  }

  function markTripAsGroup(tripId) {
    if (!tripId) return;
    try {
      const key = "xianxing_trip_modes_v1";
      const map = JSON.parse(localStorage.getItem(key) || "{}");
      map[tripId] = "group";
      localStorage.setItem(key, JSON.stringify(map));
    } catch (e) { /* ignore */ }
  }

  function copyText(text, label) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => toast(label || "已复制")).catch(() => toast("请手动复制"));
    } else {
      toast("请手动复制");
    }
  }

  /* ---------- 独立广告位（顶部展示，样式与首页海报同源，可关闭可恢复） ---------- */
  function adBlockHtml() {
    const cfg = GROUP_AD_CONFIG;
    if (!cfg || !cfg.enabled) return "";
    if (localStorage.getItem("xxzc_grp_ad_closed") === "1") {
      return `
        <div class="grp-ad-restore-wrap">
          <button type="button" class="grp-ad-restore" id="grp-ad-restore">展开多人合作推荐</button>
        </div>`;
    }

    const mediaHtml = cfg.bannerImg
      ? `<img src="${esc(cfg.bannerImg)}" alt="${esc(cfg.title)}" />`
      : `<div class="grp-ad-art">
           <svg viewBox="0 0 860 220" preserveAspectRatio="xMidYMid slice" fill="none" aria-hidden="true">
             <defs>
               <linearGradient id="grpAdSky" x1="0" y1="0" x2="1" y2="1">
                 <stop offset="0%" stop-color="#1E3A4C"/>
                 <stop offset="52%" stop-color="#255B63"/>
                 <stop offset="100%" stop-color="#3E7C78"/>
               </linearGradient>
             </defs>
             <rect width="860" height="220" fill="url(#grpAdSky)"/>
             <circle cx="710" cy="64" r="34" fill="#FDF8EE" opacity="0.22"/>
             <path d="M0 150 Q180 86 380 132 T860 108 L860 220 L0 220 Z" fill="#0F766E" opacity="0.45"/>
             <path d="M0 176 Q260 124 520 162 T860 144 L860 220 L0 220 Z" fill="#0B4F4A" opacity="0.52"/>
           </svg>
           <div class="grp-ad-overlay">
             <strong>${esc(cfg.title)}</strong>
             <em>${esc(cfg.sub || "")}</em>
           </div>
         </div>`;

    return `
      <aside class="grp-ad" id="grp-ad" aria-label="多人同游合作推广">
        <span class="grp-ad-tag">${esc(cfg.tag || "推广")}</span>
        <button type="button" class="grp-ad-close" id="grp-ad-close" title="关闭推广" aria-label="关闭推广">×</button>
        <div class="grp-ad-media" id="grp-ad-open" role="button" tabindex="0">${mediaHtml}</div>
        <div class="grp-ad-foot">
          <span class="grp-ad-sponsor-line"><b>${esc(cfg.sponsor || "合作推荐")}</b><span>· ${esc(cfg.sub || "")}</span></span>
          <button type="button" class="grp-ad-more" id="grp-ad-more">了解详情 ↗</button>
        </div>
      </aside>`;
  }

  function bindAd(rerender) {
    const close = $("grp-ad-close");
    if (close) {
      close.onclick = () => {
        localStorage.setItem("xxzc_grp_ad_closed", "1");
        if (rerender) rerender();
      };
    }
    const restore = $("grp-ad-restore");
    if (restore) {
      restore.onclick = () => {
        localStorage.removeItem("xxzc_grp_ad_closed");
        if (rerender) rerender();
      };
    }
    const open = $("grp-ad-open");
    const more = $("grp-ad-more");
    if (open) open.onclick = showAdDetail;
    if (more) more.onclick = showAdDetail;
  }

  function showAdDetail() {
    const cfg = GROUP_AD_CONFIG;
    if (cfg.externalUrl) {
      window.open(cfg.externalUrl, "_blank", "noopener,noreferrer");
      return;
    }
    let mask = $("grp-ad-mask");
    if (!mask) {
      mask = document.createElement("div");
      mask.id = "grp-ad-mask";
      mask.className = "grp-ad-mask";
      document.body.appendChild(mask);
    }
    mask.innerHTML = `
      <div class="grp-ad-dialog" role="dialog" aria-modal="true">
        <div class="grp-ad-dialog-head">
          <span class="grp-ad-tag">${esc(cfg.tag || "推广")}</span>
          <button type="button" class="grp-ad-close" id="grp-ad-dclose" aria-label="关闭">×</button>
        </div>
        <h3>${esc(cfg.title)}</h3>
        <p class="grp-ad-sponsor">${esc(cfg.sponsor || "")}</p>
        ${(cfg.intro || []).map((t) => `<p class="grp-ad-p">${esc(t)}</p>`).join("")}
        <p class="grp-ad-note">广告位内容由合作方提供，不影响行程折中规则与推荐结果。</p>
      </div>`;
    mask.classList.add("on");
    const dc = $("grp-ad-dclose");
    if (dc) dc.onclick = () => mask.classList.remove("on");
    mask.onclick = (e) => { if (e.target === mask) mask.classList.remove("on"); };
  }

  /* ---------- 顶部子模式切换器（一次录完所有人 ↔ 组码扫码协作） ---------- */
  function submodeBarHtml() {
    return `
      <div class="grp-submode-bar">
        <div class="grp-submode-seg" role="tablist" aria-label="多人录入方式">
          <button type="button" class="grp-submode-btn ${STATE.submode === "quick" ? "on" : ""}" data-submode="quick" role="tab" aria-selected="${STATE.submode === "quick"}">一次录完所有人</button>
          <button type="button" class="grp-submode-btn ${STATE.submode === "collab" ? "on" : ""}" data-submode="collab" role="tab" aria-selected="${STATE.submode === "collab"}">组码 / 扫码各自填</button>
        </div>
        <span class="grp-submode-note">${STATE.submode === "quick" ? "免建组免等待 · 成员偏好自动本地保存" : "生成组码与二维码 · 同伴手机扫码提交"}</span>
      </div>`;
  }

  function bindSubmodeBar() {
    document.querySelectorAll(".grp-submode-btn[data-submode]").forEach((btn) => {
      btn.onclick = () => {
        const next = btn.dataset.submode === "collab" ? "collab" : "quick";
        if (STATE.submode === next) return;
        STATE.submode = next;
        if (next === "quick") {
          stopPolling();
          renderMembers();
        } else if (STATE.code && STATE.group) {
          renderGroupLobby();
          startPolling();
        } else {
          renderGroupTabs();
        }
      };
    });
  }

  /* ---------- 双模式入口（单人 / 多人） ---------- */
  function setWorkspaceMode(mode, syncUrl = true) {
    const next = mode === "group" ? "group" : "solo";
    STATE.mode = next;
    document.documentElement.classList.toggle("ws-is-group", next === "group");

    document.querySelectorAll("#ws-mode-switch [data-ws-mode]").forEach((btn) => {
      const on = btn.dataset.wsMode === next;
      btn.classList.toggle("on", on);
      btn.setAttribute("aria-selected", on ? "true" : "false");
    });

    const soloPane = $("mode-solo-pane");
    const groupPane = $("mode-group-pane");
    if (soloPane) soloPane.style.display = next === "solo" ? "" : "none";
    if (groupPane) groupPane.style.display = next === "group" ? "" : "none";

    if (syncUrl) {
      const url = new URL(location.href);
      url.searchParams.set("mode", next);
      if (next === "solo") url.searchParams.delete("code");
      else if (STATE.code) url.searchParams.set("code", STATE.code);
      history.replaceState(null, "", url.pathname + url.search);
    }

    if (next === "group") {
      if (STATE.submode === "collab") {
        if (STATE.code && STATE.group) { renderGroupLobby(); startPolling(); }
        else renderGroupTabs();
      } else {
        renderMembers();
      }
    } else {
      stopPolling();
    }
  }

  /* ==========================================================================
     主模式：一次录完所有成员（严格对齐 doc 第 2、3、4 节）
     ========================================================================== */
  function blankMember(name) {
    return {
      name: name || "",
      tastes: [],
      pace: "balanced",
      mobility: "normal",
      spot_types: [],
      avoid: [],
    };
  }

  function loadMembers() {
    try {
      const raw = JSON.parse(localStorage.getItem("xxzc_grp_members") || "null");
      if (Array.isArray(raw) && raw.length) return raw;
    } catch (e) { /* ignore */ }
    return [blankMember("我")];
  }

  function saveMembers() {
    try {
      localStorage.setItem("xxzc_grp_members", JSON.stringify(MEMBERS_LIST));
    } catch (e) { /* ignore */ }
  }

  /* 前端实时复现后端 merge_prefs 规则（可解释预览：最慢节奏 / 少走兜底 / 忌口并集 / 口味与想看票数前二） */
  function computeMergedPreview(list) {
    const rank = { relaxed: 0, balanced: 1, packed: 2 };
    const paceToCn = { relaxed: "慢（每日 ≤2 景点）", balanced: "正常", packed: "紧凑" };

    let slowest = "balanced";
    let hasPace = false;
    let lessWalk = false;
    const avoid = [];
    const tasteVotes = {};
    const spotVotes = {};

    (list || []).forEach((m) => {
      const p = m.pace || "balanced";
      if (p in rank) {
        if (!hasPace || rank[p] < rank[slowest]) { slowest = p; hasPace = true; }
      }
      if (["less_walk", "with_elder", "with_kid"].includes(m.mobility)) {
        lessWalk = true;
      }
      (m.avoid || []).forEach((a) => {
        const s = (a || "").trim();
        if (s && !avoid.includes(s)) avoid.push(s);
      });
      (m.tastes || []).forEach((t) => { tasteVotes[t] = (tasteVotes[t] || 0) + 1; });
      (m.spot_types || []).forEach((t) => { spotVotes[t] = (spotVotes[t] || 0) + 1; });
    });

    if (lessWalk) slowest = "relaxed";

    const top2 = (obj) => Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, 2).map((x) => x[0]);
    return {
      members: (list || []).length,
      paceLabel: paceToCn[slowest] || "正常",
      lessWalk,
      avoid,
      tastes: top2(tasteVotes),
      spot_types: top2(spotVotes),
    };
  }

  function mergedPreviewInnerHtml() {
    const m = computeMergedPreview(MEMBERS_LIST);
    const pills = [
      `共 ${m.members} 人`,
      `节奏：${m.paceLabel}`,
      m.lessWalk ? "体力：全组少走路" : "体力：正常步行",
      `口味：${m.tastes.length ? m.tastes.join(" / ") : "不限"}`,
      `想看：${m.spot_types.length ? m.spot_types.join(" / ") : "综合经典"}`,
      `忌口：${m.avoid.length ? m.avoid.join("、") : "无"}`,
    ];
    return `
      <div class="grp-merge-head">
        <strong>实时偏好折中预览</strong>
        <span>规则透明：节奏取最慢 · 任一人少走即全组照顾 · 忌口取并集 · 口味与想看取票数前二</span>
      </div>
      <div class="grp-merge-pills">${pills.map((x) => `<span>${esc(x)}</span>`).join("")}</div>`;
  }

  function pricingHintText() {
    const n = Math.max(1, (MEMBERS_LIST || []).length);
    const rooms = Math.ceil(n / 2);
    const cars = Math.ceil(n / 4);
    const warn = n > 6 ? "（建议 ≤ 6 人以保证房车估算准确）" : "";
    return `当前按 <b>${n} 人</b> 全组共用折算：门票 / 餐饮 / 公交 <b>×${n}</b> · 住宿 <b>${rooms} 间房</b>（2 人/间）· 打车 <b>${cars} 辆车</b>（4 人/车）${warn}`;
  }

  function refreshLivePanels() {
    const mp = $("grp-merge-preview");
    if (mp) mp.innerHTML = mergedPreviewInnerHtml();
    const ph = $("grp-pricing-hint");
    if (ph) ph.innerHTML = pricingHintText();
  }

  function mChip(label, on, kind, mi, val) {
    return `<button type="button" class="chip ${on ? "on" : ""}" data-mkind="${kind}" data-mi="${mi}" data-mval="${esc(val != null ? val : label)}">${esc(label)}</button>`;
  }

  function memberCardHtml(m, i) {
    const avatarChar = ((m.name || "").trim() || (i === 0 ? "我" : String(i + 1))).slice(0, 1);
    return `
      <div class="grp-member">
        <div class="grp-member-head">
          <span class="grp-mavatar" data-mavatar="${i}">${esc(avatarChar)}</span>
          <input class="grp-mname" data-mi="${i}" value="${esc(m.name || "")}" placeholder="成员 ${i + 1} 昵称，如 小夏" />
          <span class="grp-mtag">${i === 0 ? "发起人" : `成员 ${i + 1}`}</span>
          ${i > 0 ? `<button type="button" class="grp-mdel" data-mi="${i}" title="移除该成员" aria-label="移除该成员">×</button>` : ""}
        </div>
        <div class="grp-mline">
          <span class="grp-mlabel">口味</span>
          <div class="grp-mchips" data-mkind="tastes" data-mi="${i}">
            ${TASTES.map((t) => mChip(t, (m.tastes || []).includes(t), "tastes", i, t)).join("")}
          </div>
        </div>
        <div class="grp-mline">
          <span class="grp-mlabel">运动量</span>
          <div class="grp-mchips" data-mkind="pace" data-mi="${i}">
            ${M_PACES.map(([v, l]) => mChip(l, (m.pace || "balanced") === v, "pace", i, v)).join("")}
          </div>
          <span class="grp-mdivider" aria-hidden="true"></span>
          <div class="grp-mchips" data-mkind="mobility" data-mi="${i}">
            ${M_MOBILITY.map(([v, l]) => mChip(l, (m.mobility || "normal") === v, "mobility", i, v)).join("")}
          </div>
        </div>
        <div class="grp-mline">
          <span class="grp-mlabel">想看</span>
          <div class="grp-mchips" data-mkind="spot_types" data-mi="${i}">
            ${M_SPOTS.map((t) => mChip(t, (m.spot_types || []).includes(t), "spot_types", i, t)).join("")}
          </div>
        </div>
        <div class="grp-mline">
          <span class="grp-mlabel">忌口</span>
          <input class="grp-mavoid" data-mi="${i}" value="${esc((m.avoid || []).join("，"))}" placeholder="过敏或宗教禁忌全组避开，如：香菜，内脏" />
        </div>
      </div>`;
  }

  function renderMembers() {
    const box = $("group-stage");
    if (!box) return;
    if (!MEMBERS_LIST) MEMBERS_LIST = loadMembers();
    const city = localStorage.getItem("xxzc_grp_city") || STATE.selectedCity || CITIES[0] || "杭州";
    const daysVal = Number(localStorage.getItem("xxzc_grp_days")) || 2;
    const budgetVal = localStorage.getItem("xxzc_grp_budget") || "";

    box.innerHTML = `
      <div class="grp-form">
        ${adBlockHtml()}

        <section class="grp-setup-card">
          <div class="grp-mrow">
            <span class="grp-mlabel">目的地</span>
            <div class="grp-mchips" id="grp-mcities">
              ${CITIES.map((c) => `<button type="button" class="chip ${city === c ? "on" : ""}" data-mcity="${esc(c)}">${esc(c)}</button>`).join("")}
            </div>
          </div>
          <div class="grp-mrow">
            <span class="grp-mlabel">天数 / 预算</span>
            <div class="grp-inputs-grid">
              <label class="grp-input-box">
                <span>天数</span>
                <input id="grp-mdays" type="number" min="1" max="15" value="${daysVal}" />
                <span>天</span>
              </label>
              <label class="grp-input-box">
                <span>全组共用 ¥</span>
                <input id="grp-mbudget" type="number" min="0" step="100" value="${esc(budgetVal)}" placeholder="留空表示不限" />
              </label>
            </div>
          </div>
          <div class="grp-pricing-hint" id="grp-pricing-hint">${pricingHintText()}</div>
        </section>

        <div class="grp-members-head">
          <strong>同行成员偏好（共 ${MEMBERS_LIST.length} 人）</strong>
          <span>刷新页面自动记忆，不必重新填写</span>
        </div>

        <div class="grp-members">${MEMBERS_LIST.map(memberCardHtml).join("")}</div>

        <div class="grp-merge-preview" id="grp-merge-preview">${mergedPreviewInnerHtml()}</div>

        <div class="grp-mactions">
          <button type="button" class="grp-btn-add" id="grp-madd">+ 加一位成员</button>
          <button type="button" class="grp-btn-build" id="grp-mbuild">
            <span>生成大家的行程</span>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>
          </button>
        </div>
      </div>`;

    bindAd(renderMembers);
    bindMembers();
  }

  function bindMembers() {
    document.querySelectorAll("#grp-mcities [data-mcity]").forEach((b) => {
      b.onclick = () => {
        STATE.selectedCity = b.dataset.mcity;
        localStorage.setItem("xxzc_grp_city", b.dataset.mcity);
        document.querySelectorAll("#grp-mcities [data-mcity]").forEach((x) => {
          x.classList.toggle("on", x.dataset.mcity === b.dataset.mcity);
        });
      };
    });

    const dEl = $("grp-mdays");
    if (dEl) dEl.onchange = () => localStorage.setItem("xxzc_grp_days", dEl.value);
    const bEl = $("grp-mbudget");
    if (bEl) bEl.onchange = () => localStorage.setItem("xxzc_grp_budget", bEl.value);

    document.querySelectorAll(".grp-mname").forEach((inp) => {
      inp.oninput = () => {
        const i = Number(inp.dataset.mi);
        MEMBERS_LIST[i].name = inp.value;
        const av = document.querySelector(`[data-mavatar="${i}"]`);
        if (av) av.textContent = (inp.value.trim() || (i === 0 ? "我" : String(i + 1))).slice(0, 1);
        saveMembers();
      };
    });

    document.querySelectorAll(".grp-mavoid").forEach((inp) => {
      inp.oninput = () => {
        const i = Number(inp.dataset.mi);
        MEMBERS_LIST[i].avoid = inp.value.split(/[，,、\s]+/).map((x) => x.trim()).filter(Boolean);
        saveMembers();
        refreshLivePanels();
      };
    });

    document.querySelectorAll(".grp-mchips[data-mkind]").forEach((group) => {
      const kind = group.dataset.mkind;
      const mi = Number(group.dataset.mi);
      group.querySelectorAll("[data-mval]").forEach((b) => {
        b.onclick = () => {
          const m = MEMBERS_LIST[mi];
          const val = b.dataset.mval;
          if (kind === "pace" || kind === "mobility") {
            m[kind] = val;
            group.querySelectorAll("[data-mval]").forEach((x) => x.classList.remove("on"));
            b.classList.add("on");
          } else {
            const arr = Array.isArray(m[kind]) ? m[kind] : [];
            const at = arr.indexOf(val);
            if (at >= 0) arr.splice(at, 1); else arr.push(val);
            m[kind] = arr;
            b.classList.toggle("on");
          }
          saveMembers();
          refreshLivePanels();
        };
      });
    });

    document.querySelectorAll(".grp-mdel").forEach((b) => {
      b.onclick = () => {
        MEMBERS_LIST.splice(Number(b.dataset.mi), 1);
        if (!MEMBERS_LIST.length) MEMBERS_LIST = [blankMember("我")];
        saveMembers();
        renderMembers();
      };
    });

    const add = $("grp-madd");
    if (add) {
      add.onclick = () => {
        MEMBERS_LIST.push(blankMember(""));
        saveMembers();
        renderMembers();
        if (MEMBERS_LIST.length > 6) toast("已超过 6 人，建议控制在 6 人内以保证房车估算准确");
      };
    }

    const build = $("grp-mbuild");
    if (build) build.onclick = buildGroups;
  }

  async function buildGroups() {
    const btn = $("grp-mbuild");
    if (!btn) return;
    const city = document.querySelector("#grp-mcities [data-mcity].on")?.dataset.mcity
      || localStorage.getItem("xxzc_grp_city") || "杭州";
    const days = Math.max(1, Math.min(15, Number($("grp-mdays")?.value) || 2));
    const budgetRaw = ($("grp-mbudget")?.value || "").trim();
    const members = MEMBERS_LIST.map((m, i) => ({
      name: (m.name || "").trim() || ("成员 " + (i + 1)),
      prefs: {
        tastes: m.tastes || [],
        pace: m.pace || "balanced",
        mobility: m.mobility || "normal",
        spot_types: m.spot_types || [],
        avoid_foods: m.avoid || [],
      },
    }));

    btn.disabled = true;
    const origHtml = btn.innerHTML;
    btn.textContent = `正在分析 ${members.length} 位成员的偏好与忌口…`;
    const t1 = setTimeout(() => {
      if (btn.disabled) btn.textContent = "正在调用 AI 逐人细致平衡景点与口味（约需 10–25 秒）…";
    }, 1800);
    const t2 = setTimeout(() => {
      if (btn.disabled) btn.textContent = "正在核验动线距离、营业时间与多人房车预算…";
    }, 6500);
    try {
      const payload = {
        city,
        days,
        budget: budgetRaw ? Number(budgetRaw) : null,
        members,
      };
      const r = typeof API.buildGroup === "function"
        ? await API.buildGroup(payload)
        : await request("/api/groups/build", { method: "POST", body: JSON.stringify(payload) });
      if (!r || !r.ok) {
        toast((r && r.message) || "生成失败，再试一次");
        return;
      }
      markTripAsGroup(r.trip_id);
      toast("多人折中行程已生成！");
      location.href = `/plan.html?trip=${encodeURIComponent(r.trip_id)}&from=group`;
    } catch (e) {
      toast(e.message || "生成失败");
    } finally {
      clearTimeout(t1);
      clearTimeout(t2);
      btn.disabled = false;
      btn.innerHTML = origHtml;
    }
  }

  /* ==========================================================================
     保留流程：建组 → 发组码 / 二维码 → 同伴扫码各自填 → 组长确认（doc 二.6）
     ========================================================================== */
  function stopPolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  function startPolling() {
    stopPolling();
    if (!STATE.code) return;
    pollTimer = setInterval(async () => {
      if (STATE.mode !== "group" || STATE.submode !== "collab" || !STATE.code || document.hidden) return;
      try {
        const g = await API.getGroup(STATE.code, MY.device);
        if (g && JSON.stringify(g.members) !== JSON.stringify((STATE.group || {}).members)) {
          STATE.group = g;
          renderGroupLobby();
        }
      } catch (e) { /* 静默轮询 */ }
    }, 6000);
  }

  async function loadGroup(code) {
    STATE.submode = "collab";
    try {
      const g = await API.getGroup(code, MY.device);
      STATE.code = g.code || code;
      STATE.group = g;
      renderGroupLobby();
      startPolling();
    } catch (e) {
      STATE.code = null;
      STATE.group = null;
      STATE.tab = "join";
      toast("组码不对，或者这个组不存在");
      renderGroupTabs(code);
    }
  }

  function renderGroupTabs(prefillCode) {
    stopPolling();
    const stage = $("group-stage");
    if (!stage) return;
    const code = prefillCode || param("code") || "";

    stage.innerHTML = `
      <div class="grp-form">
        ${adBlockHtml()}
        ${submodeBarHtml()}
        <section class="grp-card">
          <div class="grp-tabs" role="tablist">
            <button type="button" class="grp-tab ${STATE.tab === "create" ? "on" : ""}" id="grp-tab-create" role="tab">创建同行组</button>
            <button type="button" class="grp-tab ${STATE.tab === "join" ? "on" : ""}" id="grp-tab-join" role="tab">输入组码加入</button>
          </div>
          ${STATE.tab === "create" ? createFormHtml() : joinFormHtml(code)}
        </section>
      </div>`;

    bindAd(() => renderGroupTabs(code));
    bindSubmodeBar();
    $("grp-tab-create").onclick = () => { STATE.tab = "create"; renderGroupTabs(); };
    $("grp-tab-join").onclick = () => { STATE.tab = "join"; renderGroupTabs(); };
    if ($("grp-btn-create")) $("grp-btn-create").onclick = doCreate;
    if ($("grp-btn-join")) $("grp-btn-join").onclick = doJoin;
    bindGroupChips();
  }

  function createFormHtml() {
    return `
      <div class="grp-form" style="gap:14px">
        <div class="grp-field">
          <label>选择目的地城市</label>
          <div class="grp-chips" id="grp-cities">
            ${CITIES.map((c) => `<button type="button" class="grp-chip ${c === STATE.selectedCity ? "on" : ""}" data-city="${esc(c)}">${esc(c)}</button>`).join("")}
          </div>
        </div>

        <div class="grp-row-3">
          <div class="grp-field">
            <label for="grp-name">你的昵称（组长）</label>
            <input id="grp-name" value="${esc(MY.name)}" placeholder="例如 小夏" />
          </div>
          <div class="grp-field">
            <label for="grp-days">游玩天数</label>
            <input id="grp-days" type="number" min="1" max="15" value="2" />
          </div>
          <div class="grp-field">
            <label for="grp-budget">全组共用预算（¥）</label>
            <input id="grp-budget" type="number" min="0" step="100" placeholder="留空表示不限" />
          </div>
        </div>

        <div class="grp-field">
          <label>专属组码长度</label>
          <div class="grp-chips" id="grp-codelen">
            <button type="button" class="grp-chip" data-len="6">6 位（易口头报码）</button>
            <button type="button" class="grp-chip on" data-len="8">8 位（推荐）</button>
            <button type="button" class="grp-chip" data-len="10">10 位（更高隐私）</button>
          </div>
        </div>

        <div class="grp-foot">
          <span class="grp-hint">建好后把组码或二维码发给同伴（最多 6 人），大家填完偏好后由组长一键确认。</span>
          <button type="button" class="btn-send-cmd" id="grp-btn-create">
            <span>创建并生成组码</span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>
          </button>
        </div>
      </div>`;
  }

  function joinFormHtml(code) {
    const p = MY.prefs || {};
    const tastes = p.tastes || [];
    const spotTypes = p.spot_types || [];
    return `
      <div class="grp-form" style="gap:14px">
        <div class="grp-row-2">
          <div class="grp-field">
            <label for="grp-code-in">同行组码</label>
            <input id="grp-code-in" value="${esc(code)}" placeholder="输入 6-10 位组码" style="letter-spacing:0.06em;font-weight:600" />
          </div>
          <div class="grp-field">
            <label for="grp-name2">你的昵称</label>
            <input id="grp-name2" value="${esc(MY.name)}" placeholder="例如 小马" />
          </div>
        </div>

        <div class="grp-field">
          <label>口味偏好（可多选）</label>
          <div class="grp-chips" data-kind="tastes">
            ${TASTES.map((t) => `<button type="button" class="grp-chip ${tastes.includes(t) ? "on" : ""}" data-val="${t}">${t}</button>`).join("")}
          </div>
        </div>

        <div class="grp-field">
          <label>想看风景类型（可多选）</label>
          <div class="grp-chips" data-kind="spot_types">
            ${M_SPOTS.map((t) => `<button type="button" class="grp-chip ${spotTypes.includes(t) ? "on" : ""}" data-val="${t}">${t}</button>`).join("")}
          </div>
        </div>

        <div class="grp-row-2">
          <div class="grp-field">
            <label>游玩节奏</label>
            <div class="grp-chips" data-kind="pace">
              ${M_PACES.map(([v, l]) => `<button type="button" class="grp-chip ${(p.pace || "balanced") === v ? "on" : ""}" data-val="${v}">${l}</button>`).join("")}
            </div>
          </div>
          <div class="grp-field">
            <label>体力与同行对象</label>
            <div class="grp-chips" data-kind="mobility">
              ${M_MOBILITY.map(([v, l]) => `<button type="button" class="grp-chip ${(p.mobility || "normal") === v ? "on" : ""}" data-val="${v}">${l}</button>`).join("")}
            </div>
          </div>
        </div>

        <div class="grp-field">
          <label for="grp-avoid">饮食忌口（用逗号隔开，可选）</label>
          <input id="grp-avoid" value="${esc((p.avoid_foods || []).join("，"))}" placeholder="例如 香菜，内脏，海鲜" />
        </div>

        <div class="grp-foot">
          <span class="grp-hint">${isMobile() ? "也可以直接用手机相机扫描组长二维码加入" : "提交后你的偏好会自动同步到组长页面"}</span>
          <button type="button" class="btn-send-cmd" id="grp-btn-join">
            <span>加入这个组</span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>
          </button>
        </div>
      </div>`;
  }

  function bindGroupChips() {
    const stage = $("group-stage");
    if (!stage) return;
    stage.querySelectorAll(".grp-chips[data-kind]").forEach((box) => {
      const kind = box.dataset.kind;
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
    stage.querySelectorAll("#grp-codelen [data-len]").forEach((b) => {
      b.onclick = () => {
        stage.querySelectorAll("#grp-codelen [data-len]").forEach((x) => x.classList.remove("on"));
        b.classList.add("on");
      };
    });
    stage.querySelectorAll("#grp-cities [data-city]").forEach((b) => {
      b.onclick = () => {
        STATE.selectedCity = b.dataset.city;
        stage.querySelectorAll("#grp-cities [data-city]").forEach((x) => x.classList.remove("on"));
        b.classList.add("on");
      };
    });
  }

  function collectPrefs() {
    const pick = (kind) => {
      const box = document.querySelector(`#group-stage .grp-chips[data-kind="${kind}"]`);
      if (!box) return [];
      return [...box.querySelectorAll("[data-val].on")].map((b) => b.dataset.val);
    };
    const avoidEl = $("grp-avoid");
    const avoid = avoidEl
      ? avoidEl.value.split(/[，,、\s]+/).map((s) => s.trim()).filter(Boolean)
      : (MY.prefs.avoid_foods || []);
    return {
      tastes: pick("tastes"),
      spot_types: pick("spot_types"),
      pace: pick("pace")[0] || "balanced",
      mobility: pick("mobility")[0] || "normal",
      avoid_foods: avoid,
    };
  }

  async function doCreate() {
    const city = document.querySelector("#grp-cities [data-city].on")?.dataset.city;
    if (!city) return toast("先选一个目的地城市");
    const name = ($("grp-name").value || "").trim() || "组长";
    MY.name = name;
    const btn = $("grp-btn-create");
    btn.disabled = true;
    try {
      const g = await API.createGroup({
        title: `${city} 同行组`,
        city,
        days: Number($("grp-days").value) || 2,
        budget: $("grp-budget").value ? Number($("grp-budget").value) : null,
        leader_name: name,
        device: MY.device,
        code_len: Number(document.querySelector("#grp-codelen [data-len].on")?.dataset.len) || 8,
      });
      STATE.group = g;
      STATE.code = g.code;
      history.replaceState(null, "", `/app.html?mode=group&code=${encodeURIComponent(g.code)}`);
      renderGroupLobby();
      startPolling();
      toast("同行组已创建，把组码或二维码发给同伴吧");
    } catch (e) {
      toast(e.message || "创建失败");
    } finally {
      btn.disabled = false;
    }
  }

  async function doJoin() {
    const code = ($("grp-code-in").value || "").trim();
    if (!code) return toast("请先输入同行组码");
    const name = ($("grp-name2").value || "").trim() || "同行者";
    MY.name = name;
    const prefs = collectPrefs();
    MY.prefs = prefs;
    const btn = $("grp-btn-join");
    btn.disabled = true;
    try {
      const g = await API.joinGroup(code, { name, device: MY.device, prefs });
      STATE.group = g;
      STATE.code = g.code || code;
      history.replaceState(null, "", `/app.html?mode=group&code=${encodeURIComponent(STATE.code)}`);
      renderGroupLobby();
      startPolling();
      toast("已成功加入同行组");
    } catch (e) {
      toast(e.message || "加入失败");
    } finally {
      btn.disabled = false;
    }
  }

  function prefsText(p) {
    if (!p || !Object.keys(p).length) return "暂未填写偏好";
    const parts = [];
    if (p.tastes && p.tastes.length) parts.push("口味 " + p.tastes.join("/"));
    if (p.spot_types && p.spot_types.length) parts.push("想看 " + p.spot_types.join("/"));
    if (p.pace) parts.push({ relaxed: "慢节奏", balanced: "正常节奏", packed: "紧凑节奏" }[p.pace] || p.pace);
    if (p.mobility && p.mobility !== "normal") parts.push({ less_walk: "少走路", with_elder: "带长辈", with_kid: "带小孩" }[p.mobility] || p.mobility);
    if (p.avoid_foods && p.avoid_foods.length) parts.push("忌口 " + p.avoid_foods.join("、"));
    return parts.join(" · ") || "暂未填写偏好";
  }

  function renderGroupLobby() {
    const stage = $("group-stage");
    const g = STATE.group;
    if (!stage || !g) return;
    const isLeader = !!g.me_is_leader || (g.leader === MY.name);
    const inviteLink = `${location.origin}/app.html?mode=group&code=${encodeURIComponent(g.code)}`;

    stage.innerHTML = `
      <div class="grp-form">
        ${adBlockHtml()}
        ${submodeBarHtml()}
        <section class="grp-card">
          <div class="grp-lobby-head">
            <div>
              <div class="grp-lobby-title-row">
                <h3>${esc(g.title)}</h3>
                <span class="grp-meta-pill">${esc(g.city)} · ${g.days} 天</span>
                <span class="grp-meta-pill">预算 ${g.budget ? "¥" + g.budget : "不限"}</span>
              </div>
              <p class="grp-hint" style="margin:4px 0 0">组长：${esc(g.leader)} · 全员偏好按「最慢节奏 + 忌口并集 + 口味与想看前二」自动融合</p>
            </div>
            <div class="grp-head-ops">
              <button type="button" class="btn-outline-sm" id="grp-refresh">刷新成员</button>
              <button type="button" class="btn-outline-sm" id="grp-leave">换一个组</button>
            </div>
          </div>

          <div class="grp-lobby-grid">
            <div class="grp-invite-box">
              <span class="grp-invite-label">专属邀请组码</span>
              <div class="grp-code-display" id="grp-copy-code" title="点击复制组码">${esc(g.code)}</div>
              <div class="grp-qr-wrap">
                <img src="/api/groups/${encodeURIComponent(g.code)}/qr.png" alt="同行组二维码" />
              </div>
              <div class="grp-invite-actions">
                <button type="button" class="btn-outline-sm" id="grp-btn-copy-code">复制组码</button>
                <button type="button" class="btn-outline-sm" id="grp-btn-copy-link">复制邀请链接</button>
              </div>
            </div>

            <div class="grp-roster-box">
              <div class="grp-roster-head">
                <strong>已加入成员（${(g.members || []).length}/6）</strong>
                <span class="grp-live-dot">自动同步中</span>
              </div>
              <div class="grp-member-list">
                ${(g.members || []).map((m) => `
                  <div class="grp-member-row">
                    <div class="grp-member-avatar">${esc((m.name || "友").slice(0, 1))}</div>
                    <div class="grp-member-info">
                      <div class="grp-member-name">${esc(m.name)}${m.is_leader ? `<span class="grp-leader-badge">组长</span>` : ""}</div>
                      <div class="grp-member-prefs">${esc(prefsText(m.prefs))}</div>
                    </div>
                  </div>`).join("")}
              </div>

              <div class="grp-roster-foot">
                ${isLeader ? `
                  <button type="button" class="btn-send-cmd grp-submit-btn" id="grp-btn-submit">
                    <span>${g.status === "submitted" ? "重新综合偏好并生成行程" : "确认全员偏好，生成行程"}</span>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>
                  </button>
                ` : `
                  <div class="grp-wait-banner">✓ 你的偏好已提交，等待组长「${esc(g.leader)}」确认后即可生成共同行程。</div>
                `}
              </div>
            </div>
          </div>
        </section>
      </div>`;

    bindAd(renderGroupLobby);
    bindSubmodeBar();
    $("grp-btn-copy-code").onclick = () => copyText(g.code, "已复制组码：" + g.code);
    $("grp-copy-code").onclick = () => copyText(g.code, "已复制组码：" + g.code);
    $("grp-btn-copy-link").onclick = () => copyText(inviteLink, "已复制邀请链接");
    $("grp-refresh").onclick = async () => {
      try {
        STATE.group = await API.getGroup(STATE.code, MY.device);
        renderGroupLobby();
        toast("已刷新成员状态");
      } catch (e) { toast(e.message); }
    };
    $("grp-leave").onclick = () => {
      STATE.code = null;
      STATE.group = null;
      history.replaceState(null, "", "/app.html?mode=group");
      renderGroupTabs();
    };
    if ($("grp-btn-submit")) $("grp-btn-submit").onclick = doSubmitGroup;
  }

  async function doSubmitGroup() {
    const btn = $("grp-btn-submit");
    if (!btn) return;
    btn.disabled = true;
    const orig = btn.innerHTML;
    btn.textContent = "正在融合全员偏好生成行程…";
    try {
      const r = await API.submitGroup(STATE.code, MY.device);
      if (!r.ok) {
        toast(r.message || "提交失败");
        btn.innerHTML = orig;
        return;
      }
      markTripAsGroup(r.trip_id);
      toast("同行行程生成成功！");
      location.href = `/plan.html?trip=${encodeURIComponent(r.trip_id)}&from=group`;
    } catch (e) {
      toast(e.message || "生成失败");
      btn.innerHTML = orig;
    } finally {
      btn.disabled = false;
    }
  }

  /* ---------- 初始化启动 ---------- */
  document.addEventListener("DOMContentLoaded", async () => {
    const soloPane = $("mode-solo-pane");
    const groupPane = $("mode-group-pane");
    if (!soloPane || !groupPane) return;

    // 绑定顶栏单人/多人一键切换按钮
    document.querySelectorAll("#ws-mode-switch [data-ws-mode]").forEach((btn) => {
      btn.onclick = () => {
        const target = btn.dataset.wsMode === "group" ? "group" : "solo";
        if (STATE.mode === target) return;
        setWorkspaceMode(target, true);
      };
    });

    // 立即按 URL 同步首帧模式（零闪烁，不等待城市接口返回）
    const urlMode = param("mode");
    const urlCode = param("code");
    if (urlCode) {
      STATE.submode = "collab";
      setWorkspaceMode("group", false);
      loadGroup(urlCode.trim());
    } else if (urlMode === "group") {
      STATE.submode = "quick";
      setWorkspaceMode("group", false);
    } else {
      setWorkspaceMode("solo", false);
    }

    try {
      const r = await API.cities();
      if (r && Array.isArray(r.cities) && r.cities.length) {
        CITIES = r.cities;
        if (!CITIES.includes(STATE.selectedCity)) STATE.selectedCity = CITIES[0];
        if (STATE.mode === "group" && STATE.submode === "quick") renderMembers();
      }
    } catch (e) { /* 保留默认城市列表 */ }
  });
})();
