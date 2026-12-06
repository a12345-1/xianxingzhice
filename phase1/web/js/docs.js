/* ==========================================================================
   闲行智策 · 独立使用文档页交互逻辑（/?view=docs）
   包含：实时目录高亮、Command-K 全局搜索、一键复制指令、FAQ 折叠、主题同步
   ========================================================================== */
(function () {
  'use strict';

  var isDocs = document.documentElement.classList.contains('is-docs-mode');
  if (!isDocs) return;

  document.title = '使用文档 · 闲行智策';

  var shell = document.getElementById('docs-shell');
  if (!shell) return;

  var sections = Array.prototype.slice.call(shell.querySelectorAll('.doc-section[id]'));
  var navLinks = Array.prototype.slice.call(shell.querySelectorAll('.doc-nav-item[href^="#"]'));
  var tocLinks = Array.prototype.slice.call(shell.querySelectorAll('.doc-toc-link[href^="#"]'));
  var breadcrumbCur = document.getElementById('doc-breadcrumb-cur');
  var sidebar = document.getElementById('doc-sidebar');
  var menuBtn = document.getElementById('doc-menu-btn');

  // 1. 主题切换同步
  var themeBtn = document.getElementById('doc-theme-toggle');
  if (themeBtn) {
    themeBtn.addEventListener('click', function () {
      var cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
      var next = cur === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      try { localStorage.setItem('xianxing_theme', next); } catch (e) {}
    });
  }

  // 2. 移动端左侧目录抽屉
  if (menuBtn && sidebar) {
    menuBtn.addEventListener('click', function () {
      sidebar.classList.toggle('is-open');
    });
    document.addEventListener('click', function (e) {
      if (sidebar.classList.contains('is-open') &&
          !sidebar.contains(e.target) &&
          !menuBtn.contains(e.target)) {
        sidebar.classList.remove('is-open');
      }
    });
  }

  // 3. 激活态同步（左侧栏 + 右侧 TOC + 面包屑）
  function setActiveSection(id) {
    var activeLabel = '';
    navLinks.forEach(function (a) {
      var on = a.getAttribute('href') === '#' + id;
      a.classList.toggle('is-active', on);
      if (on) activeLabel = a.textContent.trim();
    });
    tocLinks.forEach(function (a) {
      a.classList.toggle('is-active', a.getAttribute('href') === '#' + id);
    });
    if (breadcrumbCur && activeLabel) {
      breadcrumbCur.textContent = activeLabel;
    }
  }

  function jumpToSection(id, flash) {
    var target = document.getElementById(id);
    if (!target) return;
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setActiveSection(id);
    if (sidebar) sidebar.classList.remove('is-open');
    if (flash) {
      target.classList.remove('is-flash');
      void target.offsetWidth;
      target.classList.add('is-flash');
    }
  }

  navLinks.concat(tocLinks).forEach(function (a) {
    a.addEventListener('click', function (e) {
      var href = a.getAttribute('href') || '';
      if (href.charAt(0) === '#') {
        e.preventDefault();
        var id = href.slice(1);
        jumpToSection(id, false);
        try { history.replaceState(null, '', '/?view=docs#' + id); } catch (err) {}
      }
    });
  });

  if ('IntersectionObserver' in window && sections.length) {
    var io = new IntersectionObserver(function (entries) {
      var visible = entries.filter(function (en) { return en.isIntersecting; });
      if (!visible.length) return;
      visible.sort(function (a, b) {
        return a.boundingClientRect.top - b.boundingClientRect.top;
      });
      setActiveSection(visible[0].target.id);
    }, {
      rootMargin: '-76px 0px -65% 0px',
      threshold: 0.01
    });
    sections.forEach(function (sec) { io.observe(sec); });
  }

  // 若 URL 带 hash（如 /?view=docs#doc-group），自动定位
  if (location.hash && location.hash.length > 1) {
    setTimeout(function () {
      jumpToSection(location.hash.slice(1), true);
    }, 80);
  }

  // 4. 一键复制示例指令
  function copyText(text, btn) {
    var done = function () {
      var prev = btn.textContent;
      btn.textContent = '已复制 ✓';
      btn.classList.add('is-copied');
      setTimeout(function () {
        btn.textContent = prev;
        btn.classList.remove('is-copied');
      }, 1500);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(function () {
        fallbackCopy(text, done);
      });
    } else {
      fallbackCopy(text, done);
    }
  }

  function fallbackCopy(text, cb) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
    if (cb) cb();
  }

  shell.querySelectorAll('.doc-copy-btn[data-copy]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      copyText(btn.getAttribute('data-copy') || '', btn);
    });
  });

  // 5. FAQ 折叠展开
  shell.querySelectorAll('.doc-faq-q').forEach(function (q) {
    q.addEventListener('click', function () {
      var item = q.closest('.doc-faq-item');
      if (!item) return;
      var open = item.classList.toggle('is-open');
      q.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  });

  // 6. 文档底部有用反馈
  var fbBtns = shell.querySelectorAll('.doc-fb-btn');
  var fbHint = document.getElementById('doc-fb-hint');
  fbBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      fbBtns.forEach(function (b) { b.classList.remove('is-active'); });
      btn.classList.add('is-active');
      if (fbHint) {
        fbHint.textContent = btn.getAttribute('data-fb') === 'yes'
          ? '感谢反馈！祝你旅途轻松愉快。'
          : '感谢建议，欢迎在 Gitee 仓库提交 Issue 帮助我们持续优化。';
      }
    });
  });

  // 7. Command-K 站内文档全局检索
  var cmdBackdrop = document.getElementById('doc-cmd-backdrop');
  var cmdInput = document.getElementById('doc-cmd-input');
  var cmdResults = document.getElementById('doc-cmd-results');
  var searchTrigger = document.getElementById('doc-search-trigger');

  var searchIndex = sections.map(function (sec) {
    var h2 = sec.querySelector('h2');
    var kicker = sec.querySelector('.doc-sec-kicker');
    var p = sec.querySelector('p');
    return {
      id: sec.id,
      title: h2 ? h2.textContent.trim() : sec.id,
      kicker: kicker ? kicker.textContent.trim() : '',
      snippet: p ? p.textContent.trim().slice(0, 88) : '',
      haystack: (sec.textContent || '').toLowerCase()
    };
  });

  var selectedIdx = 0;
  var currentMatches = searchIndex.slice();

  function renderCmdResults(q) {
    if (!cmdResults) return;
    var key = (q || '').trim().toLowerCase();
    currentMatches = !key
      ? searchIndex.slice()
      : searchIndex.filter(function (item) {
          return item.haystack.indexOf(key) !== -1;
        });

    selectedIdx = 0;
    if (!currentMatches.length) {
      cmdResults.innerHTML = '<div class="doc-cmd-empty">未找到与「' + key.replace(/</g, '&lt;') + '」相关的文档内容</div>';
      return;
    }

    cmdResults.innerHTML = currentMatches.map(function (item, idx) {
      return '<button type="button" class="doc-cmd-item' + (idx === 0 ? ' is-selected' : '') + '" data-jump="' + item.id + '">' +
        '<strong>' + item.title + '</strong>' +
        '<span>' + (item.kicker ? item.kicker + ' · ' : '') + item.snippet + '</span>' +
        '</button>';
    }).join('');

    cmdResults.querySelectorAll('.doc-cmd-item').forEach(function (btn, idx) {
      btn.addEventListener('mouseenter', function () {
        selectedIdx = idx;
        updateCmdSelection();
      });
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-jump');
        closeCmd();
        jumpToSection(id, true);
      });
    });
  }

  function updateCmdSelection() {
    if (!cmdResults) return;
    var items = cmdResults.querySelectorAll('.doc-cmd-item');
    items.forEach(function (el, i) {
      el.classList.toggle('is-selected', i === selectedIdx);
    });
  }

  function openCmd() {
    if (!cmdBackdrop) return;
    cmdBackdrop.classList.add('is-open');
    renderCmdResults('');
    if (cmdInput) {
      cmdInput.value = '';
      setTimeout(function () { cmdInput.focus(); }, 20);
    }
  }

  function closeCmd() {
    if (!cmdBackdrop) return;
    cmdBackdrop.classList.remove('is-open');
  }

  if (searchTrigger) {
    searchTrigger.addEventListener('click', openCmd);
  }
  if (cmdBackdrop) {
    cmdBackdrop.addEventListener('click', function (e) {
      if (e.target === cmdBackdrop) closeCmd();
    });
  }
  if (cmdInput) {
    cmdInput.addEventListener('input', function () {
      renderCmdResults(cmdInput.value);
    });
    cmdInput.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (currentMatches.length) {
          selectedIdx = (selectedIdx + 1) % currentMatches.length;
          updateCmdSelection();
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (currentMatches.length) {
          selectedIdx = (selectedIdx - 1 + currentMatches.length) % currentMatches.length;
          updateCmdSelection();
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (currentMatches[selectedIdx]) {
          var id = currentMatches[selectedIdx].id;
          closeCmd();
          jumpToSection(id, true);
        }
      }
    });
  }

  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (cmdBackdrop && cmdBackdrop.classList.contains('is-open')) closeCmd();
      else openCmd();
    } else if (e.key === 'Escape' && cmdBackdrop && cmdBackdrop.classList.contains('is-open')) {
      closeCmd();
    }
  });
})();
