/* 闲行智策 · 二级工作台双模式切换（单人出行 ↔ 多人同游）+ 精装同行组协作引擎 */
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);

  const TASTES = ["辣", "清淡", "甜", "海鲜", "素食"];
  const PACES = [["relaxed", "慢一点"], ["balanced", "正常"], ["packed", "紧凑"]];
  const MOBILITY = [["normal", "正常"], ["less_walk", "少走路"], ["with_elder", "带长辈"], ["with_kid", "带小孩"]];
  const FALLBACK_CITIES = ["长沙", "杭州", "成都", "西安", "北京", "上海", "广州", "重庆"];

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
    tab: "create",      // create | join
    code: null,
    group: null,
    selectedCity: "杭州",
  };
  let pollTimer = null;

  function isMobile() {
    const ua = navigator.userAgent || "";
    return /Android|iPhone|iPad|iPod|Mobile|HarmonyOS/i.test(ua) || window.innerWidth < 768;
  }

  function param(k) {
    return new URLSearchParams(location.search).get(k);
  }

  function copyText(text, label) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => toast(label || "已复制")).catch(() => toast("请手动复制"));
    } else {
      toast("请手动复制");
    }
  }

  /* ---------- 双模式切换器（单人出行 ↔ 多人同游） ---------- */
  function setWorkspaceMode(mode, syncUrl = true) {
    const next = mode === "group" ? "group" : "solo";
    STATE.mode = next;

    document.querySelectorAll("#ws-mode-switch [data-ws-mode]").forEach((btn) => {
      const on = btn.dataset.wsMode === next;
      btn.classList.toggle("on", on);
      btn.setAttribute("aria-selected", on ? "true" : "false");
    });

    const soloPane = $("mode-solo-pane");
    const groupPane = $("mode-group-pane");
    if (soloPane) soloPane.style.display = next === "solo" ? "" : "none";
    if (groupPane) groupPane.style.display = next === "group" ? "" : "none";

    const titleEl = $("ws-hero-title");
    const subEl = $("ws-hero-sub");
    if (titleEl && subEl) {
      if (next === "group") {
        titleEl.innerHTML = `把大家的口味<span class="hero-accent">一起排进去</span>`;
        subEl.textContent = "填入每位成员的口味、运动量和想看的风景，一次生成兼顾所有人的行程。";
      } else {
        titleEl.innerHTML = `一句话，排好<span class="hero-accent">一趟旅行</span>`;
        subEl.textContent = "说清想去哪、几天、花多少，剩下的交给它。";
      }
    }

    if (syncUrl) {
      const url = new URL(location.href);
      url.searchParams.set("mode", next);
      if (next === "solo") url.searchParams.delete("code");
      else if (STATE.code) url.searchParams.set("code", STATE.code);
      history.replaceState(null, "", url.pathname + url.search);
    }

    if (next === "group") {
      renderMembers();
    } else {
      stopPolling();
    }
  }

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
      if (STATE.mode !== "group" || !STATE.code || document.hidden) return;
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

  /* ---------- 同行组视图 1：建组 / 加入双标签表单 ---------- */
  function renderGroupTabs(prefillCode) {
    stopPolling();
    const stage = $("group-stage");
    if (!stage) return;
    const code = prefillCode || param("code") || "";

    stage.innerHTML = `
      <section class="grp-card">
        <div class="grp-tabs" role="tablist">
          <button type="button" class="grp-tab ${STATE.tab === "create" ? "on" : ""}" id="grp-tab-create" role="tab">创建同行组</button>
          <button type="button" class="grp-tab ${STATE.tab === "join" ? "on" : ""}" id="grp-tab-join" role="tab">输入组码加入</button>
        </div>
        ${STATE.tab === "create" ? createFormHtml() : joinFormHtml(code)}
      </section>`;

    $("grp-tab-create").onclick = () => { STATE.tab = "create"; renderGroupTabs(); };
    $("grp-tab-join").onclick = () => { STATE.tab = "join"; renderGroupTabs(); };
    if ($("grp-btn-create")) $("grp-btn-create").onclick = doCreate;
    if ($("grp-btn-join")) $("grp-btn-join").onclick = doJoin;
    bindGroupChips();
  }

  function createFormHtml() {
    return `
      <div class="grp-form">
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
    return `
      <div class="grp-form">
        <div class="grp-row-2">
          <div class="grp-field">
            <label for="grp-code-in">同行组码</label>
            <input id="grp-code-in" value="${esc(code)}" placeholder="输入 6-10 位组码，如 YR9PWHHY" style="text-transform:uppercase;letter-spacing:0.08em;font-weight:600" />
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

        <div class="grp-row-2">
          <div class="grp-field">
            <label>游玩节奏</label>
            <div class="grp-chips" data-kind="pace">
              ${PACES.map(([v, l]) => `<button type="button" class="grp-chip ${(p.pace || "balanced") === v ? "on" : ""}" data-val="${v}">${l}</button>`).join("")}
            </div>
          </div>
          <div class="grp-field">
            <label>体力与同行对象</label>
            <div class="grp-chips" data-kind="mobility">
              ${MOBILITY.map(([v, l]) => `<button type="button" class="grp-chip ${(p.mobility || "normal") === v ? "on" : ""}" data-val="${v}">${l}</button>`).join("")}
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
          if (kind === "tastes") {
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
    if (p.tastes && p.tastes.length) parts.push(p.tastes.join("/"));
    if (p.pace) parts.push({ relaxed: "慢节奏", balanced: "正常节奏", packed: "紧凑节奏" }[p.pace] || p.pace);
    if (p.mobility && p.mobility !== "normal") parts.push({ less_walk: "少走路", with_elder: "带长辈", with_kid: "带小孩" }[p.mobility] || p.mobility);
    if (p.avoid_foods && p.avoid_foods.length) parts.push("不吃" + p.avoid_foods.join("、"));
    return parts.join(" · ") || "暂未填写偏好";
  }

  /* ---------- 同行组视图 2：活跃组大厅（组码/二维码 + 成员列表 + 组长确认） ---------- */
  function renderGroupLobby() {
    const stage = $("group-stage");
    const g = STATE.group;
    if (!stage || !g) return;
    const isLeader = !!g.me_is_leader || (g.leader === MY.name);
    const inviteLink = `${location.origin}/app.html?mode=group&code=${encodeURIComponent(g.code)}`;

    stage.innerHTML = `
      <section class="grp-card">
        <div class="grp-lobby-head">
          <div>
            <div class="grp-lobby-title-row">
              <h3>${esc(g.title)}</h3>
              <span class="grp-meta-pill">${esc(g.city)} · ${g.days} 天</span>
              <span class="grp-meta-pill">预算 ${g.budget ? "¥" + g.budget : "不限"}</span>
            </div>
            <p class="grp-hint" style="margin:4px 0 0">组长：${esc(g.leader)} · 全员偏好将按「最舒缓节奏 + 忌口并集」智能融合</p>
          </div>
          <div class="grp-head-ops">
            <button type="button" class="btn-outline-sm" id="grp-refresh">刷新成员</button>
            <button type="button" class="btn-outline-sm" id="grp-leave">换一个组</button>
          </div>
        </div>

        <div class="grp-lobby-grid">
          <!-- 左栏：专属组码 + 二维码 + 一键复制链接 -->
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

          <!-- 右栏：成员名单与偏好汇总 + 组长确认按钮 -->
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
      </section>`;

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
      try {
        const key = "xianxing_trip_modes_v1";
        const map = JSON.parse(localStorage.getItem(key) || "{}");
        if (r.trip_id) map[r.trip_id] = "group";
        localStorage.setItem(key, JSON.stringify(map));
      } catch (e) { /* ignore */ }
      toast("同行行程生成成功！");
      location.href = `/plan.html?trip=${encodeURIComponent(r.trip_id)}`;
    } catch (e) {
      toast(e.message || "生成失败");
      btn.innerHTML = orig;
    } finally {
      btn.disabled = false;
    }
  }

  /* ---------- 初始化启动（按 URL 独立锁定单人或多人模式，不互相干扰） ---------- */
  document.addEventListener("DOMContentLoaded", async () => {
    const soloPane = $("mode-solo-pane");
    const groupPane = $("mode-group-pane");
    if (!soloPane || !groupPane) return;

    // 加载后端支持城市列表
    try {
      const r = await API.cities();
      if (r && Array.isArray(r.cities) && r.cities.length) {
        CITIES = r.cities;
        if (!CITIES.includes(STATE.selectedCity)) STATE.selectedCity = CITIES[0];
      }
    } catch (e) { /* 保留默认城市列表 */ }

    const urlMode = param("mode");
    const urlCode = param("code");
    if (urlCode) {
      setWorkspaceMode("group", false);
      loadGroup(urlCode.trim());
    } else if (urlMode === "group") {
      setWorkspaceMode("group", false);
    } else {
      setWorkspaceMode("solo", false);
    }
  });


  /* ---------------- 成员编辑（一个人录完所有人） ---------------- */
  /* 多人页广告位：改这里就能换素材 / 关闭 */
  const GROUP_AD_CONFIG = {
    enabled: true,
    bannerImg: "",        // 放一张 16:5 左右的图，例如 "/assets/ad-group.jpg"
    tag: "推广",
    sponsor: "合作方名称（预留）",
    title: "多人同游 · 合作推广位",
    sub: "景区联票 / 包车 / 民宿套餐，适合 3 人以上一起订",
    intro: [
      "这里给合作方留一个位置：景区联票、包车、民宿套餐、团餐等，都适合放在多人页。",
      "换成真实素材时，把图片放进 web/assets/，在 GROUP_AD_CONFIG 里填 bannerImg 与文案即可。",
    ],
    externalUrl: "",
  };

  const M_TASTES = ["辣", "清淡", "甜", "海鲜", "素食"];
  const M_PACES = [["relaxed", "慢"], ["balanced", "正常"], ["packed", "紧凑"]];
  const M_MOBILITY = [["normal", "能走"], ["less_walk", "少走"], ["with_elder", "带长辈"], ["with_kid", "带小孩"]];
  const M_SPOTS = ["自然", "夜景", "人文", "美食", "拍照", "购物", "亲子"];

  function blankMember(name) {
    return { name: name || "", tastes: [], pace: "balanced",
             mobility: "normal", spot_types: [], avoid: [] };
  }

  function loadMembers() {
    try {
      const raw = JSON.parse(localStorage.getItem("xxzc_grp_members") || "null");
      if (Array.isArray(raw) && raw.length) return raw;
    } catch (e) { /* ignore */ }
    return [blankMember("我")];
  }

  function saveMembers() {
    localStorage.setItem("xxzc_grp_members", JSON.stringify(MEMBERS_LIST));
  }

  let MEMBERS_LIST = null;

  function mChip(label, on, kind, mi, val) {
    return `<button class="chip ${on ? "on" : ""}" data-mkind="${kind}" data-mi="${mi}"
             data-mval="${val != null ? val : label}">${label}</button>`;
  }

  function memberCard(m, i) {
    return `
      <div class="grp-member">
        <div class="grp-member-head">
          <input class="grp-mname" data-mi="${i}" value="${m.name || ""}" placeholder="成员 ${i + 1}" />
          ${i > 0 ? `<button class="grp-mdel" data-mi="${i}" title="移除">×</button>` : ""}
        </div>
        <div class="grp-mline"><span class="grp-mlabel">口味</span>
          <div class="grp-mchips" data-mkind="tastes" data-mi="${i}">
            ${M_TASTES.map((t) => mChip(t, (m.tastes || []).includes(t), "tastes", i, t)).join("")}
          </div>
        </div>
        <div class="grp-mline"><span class="grp-mlabel">运动量</span>
          <div class="grp-mchips" data-mkind="pace" data-mi="${i}">
            ${M_PACES.map(([v, l]) => mChip(l, (m.pace || "balanced") === v, "pace", i, v)).join("")}
          </div>
          <div class="grp-mchips" data-mkind="mobility" data-mi="${i}">
            ${M_MOBILITY.map(([v, l]) => mChip(l, m.mobility === v, "mobility", i, v)).join("")}
          </div>
        </div>
        <div class="grp-mline"><span class="grp-mlabel">想看</span>
          <div class="grp-mchips" data-mkind="spot_types" data-mi="${i}">
            ${M_SPOTS.map((t) => mChip(t, (m.spot_types || []).includes(t), "spot_types", i, t)).join("")}
          </div>
        </div>
        <div class="grp-mline"><span class="grp-mlabel">忌口</span>
          <input class="grp-mavoid" data-mi="${i}" value="${(m.avoid || []).join("，")}" placeholder="如 香菜，内脏" />
        </div>
      </div>`;
  }

  function adBlock() {
    const cfg = GROUP_AD_CONFIG;
    if (!cfg || !cfg.enabled) return "";
    const img = cfg.bannerImg
      ? `<img src="${cfg.bannerImg}" alt="${cfg.title}" />`
      : `<div class="grp-ad-ph"><span>${cfg.title}</span><em>${cfg.sub || ""}</em></div>`;
    return `
      <div class="grp-ad" id="grp-ad">
        <div class="grp-ad-tag">${cfg.tag || "推广"}</div>
        <button class="grp-ad-close" id="grp-ad-close" title="关闭">×</button>
        <div class="grp-ad-media" id="grp-ad-open">${img}</div>
        <div class="grp-ad-foot">
          <span class="grp-ad-name">${cfg.title}</span>
          <button class="grp-ad-more" id="grp-ad-more">了解详情</button>
        </div>
      </div>`;
  }

  function bindAd() {
    const close = $("grp-ad-close");
    if (close) close.onclick = () => {
      const el = $("grp-ad");
      if (el) el.remove();
      localStorage.setItem("xxzc_grp_ad_closed", "1");
    };
    const open = $("grp-ad-open");
    const more = $("grp-ad-more");
    const go = () => showAdDetail();
    if (open) open.onclick = go;
    if (more) more.onclick = go;
  }

  function showAdDetail() {
    const cfg = GROUP_AD_CONFIG;
    if (cfg.externalUrl) {
      window.open(cfg.externalUrl, "_blank", "noopener");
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
      <div class="grp-ad-dialog">
        <div class="grp-ad-dialog-head">
          <span class="grp-ad-tag">${cfg.tag || "推广"}</span>
          <button class="grp-ad-close" id="grp-ad-dclose">×</button>
        </div>
        <h3>${cfg.title}</h3>
        <p class="grp-ad-sponsor">${cfg.sponsor || ""}</p>
        ${(cfg.intro || []).map((t) => `<p class="grp-ad-p">${t}</p>`).join("")}
        <p class="grp-ad-note">广告内容由合作方提供，不影响行程推荐结果。</p>
      </div>`;
    mask.classList.add("on");
    const dc = $("grp-ad-dclose");
    if (dc) dc.onclick = () => mask.classList.remove("on");
    mask.onclick = (e) => {
      if (e.target === mask) mask.classList.remove("on");
    };
  }

  function renderMembers() {
    const box = $("group-stage");
    if (!box) return;
    if (!MEMBERS_LIST) MEMBERS_LIST = loadMembers();
    const city = localStorage.getItem("xxzc_grp_city") || STATE.selectedCity || "杭州";

    box.innerHTML = `
      <div class="grp-form">
        <div class="grp-mrow">
          <span class="grp-mlabel">去哪</span>
          <div class="grp-mchips" id="grp-mcities">
            ${CITIES.map((c) => `<button class="chip ${city === c ? "on" : ""}" data-mcity="${c}">${c}</button>`).join("")}
          </div>
        </div>
        <div class="grp-mrow">
          <span class="grp-mlabel">几天 / 预算</span>
          <input id="grp-mdays" type="number" min="1" max="15" value="${Number(localStorage.getItem("xxzc_grp_days")) || 2}" />
          <input id="grp-mbudget" type="number" min="0" step="100" value="${localStorage.getItem("xxzc_grp_budget") || ""}" placeholder="全组共用，留空不限" />
        </div>

        ${localStorage.getItem("xxzc_grp_ad_closed") ? "" : adBlock()}

        <div class="grp-members">${MEMBERS_LIST.map(memberCard).join("")}</div>

        <div class="grp-mactions">
          <button class="btn ghost" id="grp-madd">+ 加一位成员</button>
          <button class="btn" id="grp-mbuild">生成大家的行程</button>
        </div>
        <p class="grp-mtip">节奏按最慢的人排，忌口取并集，口味和景点类型取多数。</p>
      </div>`;

    bindMembers();
    bindAd();
  }

  function bindMembers() {
    document.querySelectorAll("#grp-mcities [data-mcity]").forEach((b) => {
      b.onclick = () => {
        localStorage.setItem("xxzc_grp_city", b.dataset.mcity);
        renderMembers();
      };
    });

    const dEl = $("grp-mdays");
    if (dEl) dEl.onchange = () => localStorage.setItem("xxzc_grp_days", dEl.value);
    const bEl = $("grp-mbudget");
    if (bEl) bEl.onchange = () => localStorage.setItem("xxzc_grp_budget", bEl.value);

    document.querySelectorAll(".grp-mname").forEach((inp) => {
      inp.oninput = () => {
        MEMBERS_LIST[Number(inp.dataset.mi)].name = inp.value;
        saveMembers();
      };
    });
    document.querySelectorAll(".grp-mavoid").forEach((inp) => {
      inp.onchange = () => {
        MEMBERS_LIST[Number(inp.dataset.mi)].avoid =
          inp.value.split(/[，,、\s]+/).map((x) => x.trim()).filter(Boolean);
        saveMembers();
      };
    });

    document.querySelectorAll(".grp-mchips").forEach((group) => {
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
            const arr = m[kind] || [];
            const at = arr.indexOf(val);
            if (at >= 0) arr.splice(at, 1); else arr.push(val);
            m[kind] = arr;
            b.classList.toggle("on");
          }
          saveMembers();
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
    if (add) add.onclick = () => {
      MEMBERS_LIST.push(blankMember(""));
      saveMembers();
      renderMembers();
    };

    const build = $("grp-mbuild");
    if (build) build.onclick = buildGroups;
  }

  async function buildGroups() {
    const btn = $("grp-mbuild");
    const city = localStorage.getItem("xxzc_grp_city") || "杭州";
    const days = Number($("grp-mdays")?.value) || 2;
    const budgetRaw = $("grp-mbudget")?.value || "";
    const members = MEMBERS_LIST.map((m, i) => ({
      name: (m.name || "").trim() || ("成员 " + (i + 1)),
      prefs: {
        tastes: m.tastes || [], pace: m.pace || "balanced",
        mobility: m.mobility || "normal", spot_types: m.spot_types || [],
        avoid_foods: m.avoid || [],
      },
    }));

    btn.disabled = true;
    const label = btn.textContent;
    btn.textContent = "正在综合大家的口味…";
    try {
      const r = await API.buildGroup({
        city, days, budget: budgetRaw ? Number(budgetRaw) : null, members,
      });
      if (!r.ok) { toast("生成失败，再试一次"); return; }
      location.href = `/plan.html?trip=${encodeURIComponent(r.trip_id)}`;
    } catch (e) {
      toast(e.message || "生成失败");
    } finally {
      btn.disabled = false;
      btn.textContent = label;
    }
  }

})();
