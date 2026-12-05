/* P5 已保存行程：全宽贴边工作台风格 + 精致旅行卡片画廊与空态 */
const $ = (id) => document.getElementById(id);

function emptyStateHtml() {
  return `
    <section class="saved-empty-card">
      <div class="saved-empty-art" aria-hidden="true">
        <svg viewBox="0 0 220 124" fill="none">
          <ellipse cx="110" cy="96" rx="76" ry="18" fill="rgba(15, 118, 110, 0.08)"/>
          <path d="M26 88 C62 42, 116 98, 152 46 C164 30, 178 24, 192 22" stroke="#0F766E" stroke-width="1.6" stroke-dasharray="5 5" stroke-linecap="round" opacity="0.65"/>
          <circle cx="34" cy="82" r="4" fill="#0F766E"/>
          <circle cx="112" cy="70" r="3.5" fill="#94A3B8"/>
          <g transform="translate(184 22) rotate(-18)">
            <path d="M12 0 L-10 -8 L-5 -1 Z" fill="#FFFFFF" stroke="#0F766E" stroke-width="1.3" stroke-linejoin="round"/>
            <path d="M12 0 L-5 -1 L-4 3 Z" fill="#115E59"/>
            <path d="M12 0 L-4 3 L-9 8 Z" fill="#E6F2F0" stroke="#0F766E" stroke-width="1.2" stroke-linejoin="round"/>
          </g>
        </svg>
      </div>
      <h2>还没有保存的行程</h2>
      <p>去单人工作台说一句想去哪儿，或和朋友发起多人同游，生成的路线与预算都会收纳在这里。</p>
      <div class="saved-empty-actions">
        <a class="btn-send-cmd" href="/app.html?mode=solo" style="text-decoration:none">
          <span>开始单人规划</span>
          <span aria-hidden="true">↗</span>
        </a>
        <a class="btn-outline-sm" href="/app.html?mode=group" style="text-decoration:none;height:36px;padding:0 18px;display:inline-flex;align-items:center">发起多人同游</a>
      </div>
    </section>`;
}

function updateCount(n) {
  const el = $("count");
  if (!el) return;
  if (n > 0) {
    el.textContent = `共 ${n} 条`;
    el.style.display = "inline-flex";
  } else {
    el.textContent = "";
    el.style.display = "none";
  }
}

async function load() {
  const box = $("list");
  try {
    const r = await API.list(50);
    const rows = r.trips || [];
    updateCount(rows.length);
    if (!rows.length) {
      box.className = "saved-empty-wrap";
      box.innerHTML = emptyStateHtml();
      return;
    }
    box.className = "saved-grid";
    box.innerHTML = rows.map((t, idx) => {
      const over = t.budget_limit && t.total_cost > t.budget_limit;
      const saved = t.status === "saved";
      return `
      <article class="trip-card" data-id="${esc(t.trip_id)}">
        <div class="wallet-cover tone-${idx % 4}">
          <div class="wallet-cover-top">
            <div class="wallet-badges">
              <span class="wallet-badge">${t.days || "—"} 天</span>
              <span class="wallet-badge">${t.people || 1} 人</span>
              <span class="wallet-badge">${saved ? "已保存" : "草稿"}</span>
            </div>
          </div>
          <div>
            <div class="wallet-title">${esc(t.title || t.city || "未命名行程")}</div>
            <div class="wallet-date">${esc(t.start_date || "待定")} 出发</div>
          </div>
        </div>
        <div class="trip-card-body">
          <div class="amt ${over ? "over" : ""}">${yuan(t.total_cost)}${
            t.budget_limit ? ` <span class="muted" style="font-weight:400">/ ${yuan(t.budget_limit)}</span>` : ""}</div>
          <div class="ops">
            <button type="button" class="btn sm ghost" data-op="edit">打开</button>
            <button type="button" class="btn sm ghost" data-op="dup">复制</button>
            <button type="button" class="btn sm danger" data-op="del">删除</button>
          </div>
        </div>
      </article>`;
    }).join("");

    box.querySelectorAll(".trip-card").forEach((card) => {
      const id = card.dataset.id;
      card.onclick = async (e) => {
        const op = e.target.dataset.op;
        if (!op || op === "edit") {
          location.href = `/plan.html?trip=${encodeURIComponent(id)}`;
          return;
        }
        e.stopPropagation();
        if (op === "dup") {
          try {
            const nr = await API.duplicate(id);
            toast("已复制一份");
            location.href = `/plan.html?trip=${encodeURIComponent(nr.trip_id)}`;
          } catch (err) { toast(err.message); }
          return;
        }
        if (op === "del") {
          if (!confirm("删掉这份行程？删掉就找不回来了")) return;
          try {
            await API.remove(id);
            card.remove();
            const n = box.querySelectorAll(".trip-card").length;
            updateCount(n);
            if (n === 0) {
              box.className = "saved-empty-wrap";
              box.innerHTML = emptyStateHtml();
            }
            toast("已删除");
          } catch (err) { toast(err.message); }
          return;
        }
      };
    });
  } catch (e) {
    box.className = "saved-empty-wrap";
    box.innerHTML = `<section class="saved-empty-card"><h2>加载失败</h2><p>${esc(e.message)}</p></section>`;
  }
}

document.addEventListener("DOMContentLoaded", load);
