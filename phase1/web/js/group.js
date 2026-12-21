(function () {
'use strict';
/* 同行组：建组 / 加入 / 各自偏好 / 组长确认 */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g,
  (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* 自带 toast，避免依赖 render.js */
function toast(msg) {
  let el = document.getElementById("g-toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "g-toast";
    el.style.cssText = "position:fixed;left:50%;bottom:28px;transform:translateX(-50%);" +
      "background:rgba(29,36,51,.92);color:#fff;padding:8px 14px;border-radius:8px;" +
      "font-size:13px;z-index:99;transition:opacity .2s";
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.style.opacity = "1";
  clearTimeout(el._t);
  el._t = setTimeout(() => { el.style.opacity = "0"; }, 2400);
}

const TASTES = ["辣", "清淡", "甜", "海鲜", "素食"];
const PACES = [["relaxed", "慢一点"], ["balanced", "正常"], ["packed", "紧凑"]];
const MOBILITY = [["normal", "正常"], ["less_walk", "少走路"], ["with_elder", "带长辈"], ["with_kid", "带小孩"]];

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

/* 手机 / 电脑判断：UA 为主，屏幕宽度兜底 */
function isMobile() {
  const ua = navigator.userAgent || "";
  const byUA = /Android|iPhone|iPad|iPod|Mobile|HarmonyOS/i.test(ua);
  return byUA || window.innerWidth < 768;
}

let STATE = { code: null, group: null, tab: "create" };

function param(k) { return new URLSearchParams(location.search).get(k); }

async function loadGroup(code) {
  try {
    const g = await API.getGroup(code, MY.device);
    STATE.code = code;
    STATE.group = g;
    renderGroup();
  } catch (e) {
    STATE.code = null;
    toast("组码不对，或者这个组不存在");
    renderTabs();
  }
}

function renderTabs() {
  const code = param("code") || STATE.code;
  $("g-main").innerHTML = `
    <div class="g-tabs">
      <button class="btn ${STATE.tab === "create" ? "" : "ghost"}" id="tab-create">建一个组</button>
      <button class="btn ${STATE.tab === "join" ? "" : "ghost"}" id="tab-join">加入别人的组</button>
    </div>
    ${STATE.tab === "create" ? createForm() : joinForm(code)}`;

  if ($("tab-create")) $("tab-create").onclick = () => { STATE.tab = "create"; renderTabs(); };
  if ($("tab-join")) $("tab-join").onclick = () => { STATE.tab = "join"; renderTabs(); };
  if ($("g-create")) $("g-create").onclick = doCreate;
  if ($("g-join")) $("g-join").onclick = doJoin;
  bindPrefChips();
}

function createForm() {
  const cities = ["长沙", "杭州", "成都", "西安", "北京", "上海", "广州", "重庆"];
  return `
    <div class="card">
      <div class="g-row"><label>这次去哪</label>
        <div class="chips" id="g-cities">${cities.map((c) => `<button class="chip" data-city="${c}">${c}</button>`).join("")}</div>
      </div>
      <div class="g-row"><label>你的名字（组里显示）</label>
        <input id="g-name" value="${esc(MY.name)}" placeholder="比如 小夏" />
      </div>
      <div class="g-row"><label>玩几天 / 大家共用这个预算</label>
        <div style="display:flex;gap:10px">
          <input id="g-days" type="number" min="1" max="15" value="2" style="width:90px" />
          <input id="g-budget" type="number" min="0" step="100" placeholder="预算，留空=不限" style="flex:1" />
        </div>
      </div>
      <div class="g-row"><label>组码长度</label>
        <div class="g-prefs" id="g-codelen">
          <button class="chip" data-len="6">6 位（好念）</button>
          <button class="chip on" data-len="8">8 位（推荐）</button>
          <button class="chip" data-len="10">10 位（更难猜）</button>
        </div>
      </div>
      <button class="btn block" id="g-create">创建并生成组码</button>
      <p class="g-note" style="margin-top:8px">建好后把组码或二维码发给同伴，他们填完偏好你就能确认生成。</p>
    </div>`;
}

function joinForm(code) {
  return `
    <div class="card">
      <div class="g-row"><label>组码</label>
        <input id="g-code-in" value="${esc(code || "")}" placeholder="组码，比如 yr9PWhhy" style="text-transform:uppercase" />
      </div>
      <div class="g-row"><label>你的名字</label>
        <input id="g-name2" value="${esc(MY.name)}" placeholder="比如 小马" />
      </div>
      ${prefsForm()}
      <button class="btn block" id="g-join">加入这个组</button>
      <p class="g-note" style="margin-top:8px">${isMobile()
        ? "也可以用手机扫码直接进来" : "电脑上请手动输入组长给你的组码"}</p>
    </div>`;
}

function prefsForm() {
  const p = MY.prefs || {};
  const tastes = p.tastes || [];
  return `
    <div class="g-row"><label>口味（可多选）</label>
      <div class="g-prefs" data-kind="tastes">
        ${TASTES.map((t) => `<button class="chip ${tastes.includes(t) ? "on" : ""}" data-val="${t}">${t}</button>`).join("")}
      </div>
    </div>
    <div class="g-row"><label>节奏</label>
      <div class="g-prefs" data-kind="pace">
        ${PACES.map(([v, label]) => `<button class="chip ${p.pace === v ? "on" : ""}" data-val="${v}">${label}</button>`).join("")}
      </div>
    </div>
    <div class="g-row"><label>体力</label>
      <div class="g-prefs" data-kind="mobility">
        ${MOBILITY.map(([v, label]) => `<button class="chip ${p.mobility === v ? "on" : ""}" data-val="${v}">${label}</button>`).join("")}
      </div>
    </div>
    <div class="g-row"><label>不吃什么（用逗号隔开）</label>
      <input id="g-avoid" value="${esc((p.avoid_foods || []).join("，"))}" placeholder="比如 香菜，内脏" />
    </div>`;
}

function bindPrefChips() {
  document.querySelectorAll(".g-prefs").forEach((box) => {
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
  document.querySelectorAll("#g-codelen [data-len]").forEach((b) => {
    b.onclick = () => {
      document.querySelectorAll("#g-codelen [data-len]").forEach((x) => x.classList.remove("on"));
      b.classList.add("on");
    };
  });
  const bindCityChips = () => {
    document.querySelectorAll("#g-cities [data-city]").forEach((b) => {
      b.onclick = () => {
        document.querySelectorAll("#g-cities [data-city]").forEach((x) => x.classList.remove("on"));
        b.classList.add("on");
      };
    });
  };
  bindCityChips();

  // 城市列表从后台读（新增城市不用改前端）
  const gc = document.getElementById("g-cities");
  if (gc && window.API && API.cities) {
    API.cities().then((r) => {
      const list = r.cities || [];
      if (!list.length) return;
      gc.innerHTML = list.map((c) => `<button type="button" class="chip" data-city="${esc(c)}">${esc(c)}</button>`).join("");
      bindCityChips();
    }).catch(() => {});
  }
}

function collectPrefs() {
  const pick = (kind) => {
    const box = document.querySelector(`.g-prefs[data-kind="${kind}"]`);
    if (!box) return [];
    return [...box.querySelectorAll("[data-val].on")].map((b) => b.dataset.val);
  };
  const avoidEl = $("g-avoid");
  const avoid = avoidEl
    ? avoidEl.value.split(/[，,、\s]+/).map((s) => s.trim()).filter(Boolean)
    : (MY.prefs.avoid_foods || []);
  const pace = pick("pace")[0] || "balanced";
  const mobility = pick("mobility")[0] || "normal";
  return { tastes: pick("tastes"), pace, mobility, avoid_foods: avoid };
}

async function doCreate() {
  const city = document.querySelector("#g-cities [data-city].on")?.dataset.city;
  if (!city) return toast("先选一个城市");
  const name = $("g-name").value.trim() || "组长";
  MY.name = name;
  try {
    const g = await API.createGroup({
      title: city + " 同行组", city,
      days: Number($("g-days").value) || 2,
      budget: $("g-budget").value ? Number($("g-budget").value) : null,
      leader_name: name, device: MY.device,
      code_len: Number(document.querySelector("#g-codelen [data-len].on")?.dataset.len) || 8,
    });
    STATE.group = g;
    STATE.code = g.code;
    history.replaceState(null, "", `/group.html?code=${g.code}`);
    renderGroup();
    toast("组建好了，把组码发给同伴");
  } catch (e) { toast(e.message); }
}

async function doJoin() {
  const code = ($("g-code-in").value || "").trim();
  if (!code) return toast("先填组码");
  const name = $("g-name2").value.trim() || "同行者";
  MY.name = name;
  const prefs = collectPrefs();
  MY.prefs = prefs;
  try {
    const g = await API.joinGroup(code, { name, device: MY.device, prefs });
    STATE.group = g;
    STATE.code = code;
    history.replaceState(null, "", `/group.html?code=${code}`);
    renderGroup();
    toast("加入成功");
  } catch (e) { toast(e.message); }
}

function renderGroup() {
  const g = STATE.group;
  const isLeader = !!g.me_is_leader || (g.leader === MY.name);
  const mobile = isMobile();
  const link = `${location.origin}/group.html?code=${g.code}`;

  $("g-main").innerHTML = `
    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:baseline">
        <h2 style="margin:0;font-size:17px">${esc(g.title)}</h2>
        <span class="tag">${esc(g.city)} · ${g.days} 天</span>
      </div>
      <p class="g-note">预算 ${g.budget ? "¥" + g.budget : "不限"}（全组共用） · 组长 ${esc(g.leader)}</p>

      <div class="g-code" style="font-size:${g.code.length > 8 ? 24 : 30}px">${g.code}</div>
      <div class="g-qr">
        <img src="/api/groups/${g.code}/qr.png" alt="组码二维码" />
        <p class="g-note">${mobile
          ? "同伴用手机相机扫这个码就能加入"
          : "同伴没有扫码的话，把组码或链接发给他们"}</p>
      </div>
      <input readonly value="${esc(link)}" style="width:100%;font-size:12px" />

      <h2 style="font-size:14px;margin:16px 0 4px">成员（${g.members.length}/6）</h2>
      <div class="g-members">
        ${g.members.map((m) => `
          <div class="m">
            <span><b>${esc(m.name)}</b>${m.is_leader ? " · 组长" : ""}</span>
            <span class="g-note">${prefsText(m.prefs)}</span>
          </div>`).join("")}
      </div>

      ${isLeader ? `
        <button class="btn block" id="g-submit" style="margin-top:14px">
          ${g.status === "submitted" ? "已提交，重新生成" : "确认大家的偏好，生成行程"}
        </button>
        <p class="g-note" style="margin-top:6px">只有组长能确认；生成后会按「最保守的节奏 + 忌口并集」综合安排。</p>
      ` : `
        <p class="g-note" style="margin-top:14px">等组长确认后生成行程。你的偏好已经记下了。</p>
      `}
    </div>`;

  if ($("g-submit")) $("g-submit").onclick = doSubmit;
}

function prefsText(p) {
  if (!p || !Object.keys(p).length) return "还没填偏好";
  const parts = [];
  if (p.tastes && p.tastes.length) parts.push(p.tastes.join("/"));
  if (p.pace) parts.push({ relaxed: "慢", balanced: "正常", packed: "紧凑" }[p.pace] || p.pace);
  if (p.mobility && p.mobility !== "normal") parts.push({ less_walk: "少走路", with_elder: "带长辈", with_kid: "带小孩" }[p.mobility] || p.mobility);
  if (p.avoid_foods && p.avoid_foods.length) parts.push("不吃" + p.avoid_foods.join("、"));
  return parts.join(" · ") || "还没填偏好";
}

async function doSubmit() {
  const btn = $("g-submit");
  btn.disabled = true;
  btn.textContent = "正在综合大家的偏好…";
  try {
    const r = await API.submitGroup(STATE.code, MY.device);
    if (!r.ok) { toast(r.message || "提交失败"); return; }
    toast("生成成功");
    location.href = `/plan.html?trip=${encodeURIComponent(r.trip_id)}`;
  } catch (e) {
    toast(e.message);
  } finally {
    btn.disabled = false;
  }
}

/* 启动 */
(function boot() {
  const code = param("code");
  if (code) { loadGroup(code.trim()); }
  else { renderTabs(); }
})();

})();
