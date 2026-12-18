/* 闲行智策 · 反馈与 1-10 一键评分组件（独立轻量模块，支持顶栏反馈 / 设置面板 / 导出手册后自动评分） */
(function () {
  const STORAGE_KEY = "ww_feedback_records_v1";
  const TAGS = ["路线不顺", "预算不准", "地点有误", "交互建议", "其他问题"];

  function readRecords() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  }

  function saveRecord(rec) {
    const list = readRecords();
    list.unshift({
      id: "fb_" + Date.now(),
      createdAt: new Date().toLocaleString("zh-CN", { hour12: false }),
      ...rec,
    });
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, 50)));
    } catch (_) { /* ignore quota */ }
    return list;
  }

  function showToast(msg) {
    if (typeof window.toast === "function") {
      window.toast(msg);
      return;
    }
    let el = document.getElementById("ww-fb-toast");
    if (!el) {
      el = document.createElement("div");
      el.id = "ww-fb-toast";
      el.className = "ww-fb-toast";
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove("show"), 2400);
  }

  function escHtml(s) {
    return String(s || "").replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
  }

  function ensureModal() {
    let modal = document.getElementById("ww-feedback-modal");
    if (modal) return modal;
    modal = document.createElement("div");
    modal.id = "ww-feedback-modal";
    modal.className = "ww-fb-backdrop";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.innerHTML = `
      <div class="ww-fb-dialog">
        <button type="button" class="ww-fb-close" id="ww-fb-close" aria-label="关闭反馈窗口">×</button>
        <div class="ww-fb-head">
          <div class="ww-fb-badge" id="ww-fb-badge">问题反馈</div>
          <h3 class="ww-fb-title" id="ww-fb-title">欢迎告诉我们你的想法</h3>
          <p class="ww-fb-sub" id="ww-fb-sub">你的每一条建议都会帮助「闲行智策」变得更好用。</p>
        </div>

        <div class="ww-fb-section" id="ww-fb-rate-section">
          <div class="ww-fb-label" id="ww-fb-rate-label">为此次规划打分（点击数字即可一键评分）</div>
          <div class="ww-fb-scores" id="ww-fb-scores">
            ${Array.from({ length: 10 }, (_, i) => `<button type="button" class="ww-fb-score-btn" data-score="${i + 1}">${i + 1}</button>`).join("")}
          </div>
          <div class="ww-fb-score-scale"><span>1 分 · 不太满意</span><span>10 分 · 非常省心</span></div>
        </div>

        <div class="ww-fb-rated-banner" id="ww-fb-rated-banner" style="display:none"></div>

        <div class="ww-fb-section" id="ww-fb-form-section">
          <div class="ww-fb-label">问题类型（选填）</div>
          <div class="ww-fb-tags" id="ww-fb-tags">
            ${TAGS.map((t) => `<button type="button" class="ww-fb-tag" data-tag="${t}">${t}</button>`).join("")}
          </div>
          <textarea class="ww-fb-textarea" id="ww-fb-text" rows="3" placeholder="欢迎补充遇到的具体问题、期望改进的地方…"></textarea>
          <div class="ww-fb-actions">
            <button type="button" class="ww-fb-btn-ghost" id="ww-fb-cancel">暂不提交</button>
            <button type="button" class="ww-fb-btn-primary" id="ww-fb-submit">提交反馈</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(modal);

    const close = () => {
      modal.classList.remove("open");
    };
    modal.querySelector("#ww-fb-close").onclick = close;
    modal.querySelector("#ww-fb-cancel").onclick = close;
    modal.addEventListener("click", (e) => {
      if (e.target === modal) close();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && modal.classList.contains("open")) close();
    });

    modal.querySelectorAll(".ww-fb-tag").forEach((btn) => {
      btn.onclick = () => btn.classList.toggle("on");
    });

    modal.querySelectorAll(".ww-fb-score-btn").forEach((btn) => {
      btn.onclick = () => {
        const score = Number(btn.dataset.score);
        modal._score = score;
        modal.querySelectorAll(".ww-fb-score-btn").forEach((b) => {
          b.classList.toggle("on", Number(b.dataset.score) === score);
        });
        if (modal._mode === "export-rate") {
          saveRecord({
            source: "导出手册评分",
            trip: modal._tripLabel || "",
            score,
            tags: [],
            content: "",
          });
          const banner = modal.querySelector("#ww-fb-rated-banner");
          if (banner) {
            banner.style.display = "block";
            banner.textContent = `已为你记录 ${score} 分评价，感谢支持！你也可以顺手补充一句建议，或直接关闭窗口。`;
          }
          showToast(`感谢你的 ${score} 分评价！`);
          renderSettingsHistory();
        }
      };
    });

    modal.querySelector("#ww-fb-submit").onclick = () => {
      const content = (modal.querySelector("#ww-fb-text").value || "").trim();
      const tags = Array.from(modal.querySelectorAll(".ww-fb-tag.on")).map((b) => b.dataset.tag);
      const score = modal._score || null;
      if (!content && !tags.length && !score) {
        showToast("请先点选评分或填写反馈内容");
        return;
      }
      saveRecord({
        source: modal._mode === "export-rate" ? "导出手册补充反馈" : "顶栏问题反馈",
        trip: modal._tripLabel || "",
        score,
        tags,
        content,
      });
      showToast("反馈已收到，感谢你的建议！");
      renderSettingsHistory();
      close();
    };

    return modal;
  }

  function openFeedbackModal(opts = {}) {
    const modal = ensureModal();
    const mode = opts.mode || "feedback";
    modal._mode = mode;
    modal._tripLabel = opts.tripLabel || "";
    modal._score = null;

    modal.querySelectorAll(".ww-fb-score-btn").forEach((b) => b.classList.remove("on"));
    modal.querySelectorAll(".ww-fb-tag").forEach((b) => b.classList.remove("on"));
    const ta = modal.querySelector("#ww-fb-text");
    if (ta) ta.value = "";
    const banner = modal.querySelector("#ww-fb-rated-banner");
    if (banner) banner.style.display = "none";

    const badge = modal.querySelector("#ww-fb-badge");
    const title = modal.querySelector("#ww-fb-title");
    const sub = modal.querySelector("#ww-fb-sub");
    const cancel = modal.querySelector("#ww-fb-cancel");

    if (mode === "export-rate") {
      badge.textContent = "手册已导出 · 行程评分";
      title.textContent = "给此次行程规划打个分吧";
      sub.textContent = "点击下方 1–10 任意数字即可一键评分，随时可关闭。";
      cancel.textContent = "暂不评分";
    } else {
      badge.textContent = "问题反馈";
      title.textContent = "遇到问题或有好建议？";
      sub.textContent = "随时反馈路线、预算或交互问题，帮助我们持续优化。";
      cancel.textContent = "取消";
    }
    modal.classList.add("open");
  }

  function renderSettingsHistory() {
    const box = document.getElementById("settings-fb-history");
    if (!box) return;
    const list = readRecords();
    if (!list.length) {
      box.innerHTML = `<div class="ww-fb-empty">暂无已提交的反馈记录</div>`;
      return;
    }
    box.innerHTML = list.slice(0, 6).map((item) => `
      <div class="ww-fb-hist-item">
        <div class="ww-fb-hist-top">
          <span class="ww-fb-hist-src">${escHtml(item.source || "反馈")}</span>
          ${item.score ? `<span class="ww-fb-hist-score">${item.score} / 10 分</span>` : ""}
          <span class="ww-fb-hist-time">${escHtml(item.createdAt || "")}</span>
        </div>
        ${(item.tags && item.tags.length) ? `<div class="ww-fb-hist-tags">${item.tags.map((t) => `<span>${escHtml(t)}</span>`).join("")}</div>` : ""}
        ${item.content ? `<div class="ww-fb-hist-body">${escHtml(item.content)}</div>` : ""}
      </div>
    `).join("");
  }

  function initSettingsFeedbackPane() {
    const pane = document.querySelector('[data-spane="feedback"]');
    if (!pane) return;
    let selectedScore = null;
    pane.querySelectorAll(".ww-fb-score-btn").forEach((btn) => {
      btn.onclick = () => {
        selectedScore = Number(btn.dataset.score);
        pane.querySelectorAll(".ww-fb-score-btn").forEach((b) => {
          b.classList.toggle("on", Number(b.dataset.score) === selectedScore);
        });
      };
    });
    pane.querySelectorAll(".ww-fb-tag").forEach((btn) => {
      btn.onclick = () => btn.classList.toggle("on");
    });
    const submitBtn = document.getElementById("settings-fb-submit");
    if (submitBtn) {
      submitBtn.onclick = () => {
        const ta = document.getElementById("settings-fb-text");
        const content = (ta && ta.value || "").trim();
        const tags = Array.from(pane.querySelectorAll(".ww-fb-tag.on")).map((b) => b.dataset.tag);
        if (!content && !tags.length && !selectedScore) {
          showToast("请先选择评分或填写反馈内容");
          return;
        }
        saveRecord({
          source: "设置页反馈",
          trip: "",
          score: selectedScore,
          tags,
          content,
        });
        if (ta) ta.value = "";
        selectedScore = null;
        pane.querySelectorAll(".ww-fb-score-btn.on, .ww-fb-tag.on").forEach((b) => b.classList.remove("on"));
        renderSettingsHistory();
        showToast("反馈已提交，感谢支持！");
      };
    }
    renderSettingsHistory();
  }

  window.WW_FEEDBACK = {
    open: openFeedbackModal,
    openExportRating: (tripLabel) => openFeedbackModal({ mode: "export-rate", tripLabel }),
    initSettingsPane: initSettingsFeedbackPane,
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initSettingsFeedbackPane);
  } else {
    initSettingsFeedbackPane();
  }
})();
