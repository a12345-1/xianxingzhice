/* 闲行智策 · 一级官网动态交互引擎
   1. 首屏随鼠纸飞机 + 手绘墨青虚线航迹 + 经纬城市锚点磁吸涟漪（手机端自动巡航）
   2. 下滑特性长卷视口渐入（IntersectionObserver）
   3. 特性卡微缩指令舱自动打字与胶囊点亮演示
   4. 顶栏滚动边框 + 全局深浅色同步 */
(function () {
  "use strict";

  if (document.documentElement.classList.contains("is-docs-mode")) return;

  const $ = (id) => document.getElementById(id);

  /* ---------- 1. 顶栏滚动质感 & 全局主题切换 ---------- */
  const header = $("lp-header");
  function onScroll() {
    if (header) header.classList.toggle("scrolled", window.scrollY > 14);
  }
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  const themeBtn = $("lp-theme-toggle");
  if (themeBtn && typeof applyTheme === "function") {
    themeBtn.addEventListener("click", () => {
      const cur = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
      applyTheme(cur === "dark" ? "light" : "dark");
    });
  }

  /* ---------- 2. 首屏 Canvas：随鼠纸飞机 + 手绘虚线航迹 + 城市经纬锚点 ---------- */
  const canvas = $("flight-canvas");
  const hero = $("lp-hero");
  if (canvas && hero) {
    const ctx = canvas.getContext("2d");
    let W = 0;
    let H = 0;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    // 避开中央核心标题区的 5 个真实中国旅行城市锚点（带专属手绘地标速写联动）
    const WAYPOINTS = [
      { id: "hangzhou", name: "杭州", tag: "西湖 · 雷峰塔", coord: "30.2°N 120.1°E", rx: 0.14, ry: 0.34, glow: 0, el: null },
      { id: "shanghai", name: "上海", tag: "外滩 · 东方明珠", coord: "31.2°N 121.5°E", rx: 0.85, ry: 0.32, glow: 0, el: null },
      { id: "chengdu", name: "成都", tag: "蓉城 · 熊猫翠竹", coord: "30.6°N 104.0°E", rx: 0.14, ry: 0.76, glow: 0, el: null },
      { id: "changsha", name: "长沙", tag: "星城 · 橘子洲头", coord: "28.2°N 112.9°E", rx: 0.86, ry: 0.78, glow: 0, el: null },
      { id: "chongqing", name: "重庆", tag: "山城 · 洪崖洞", coord: "29.5°N 106.5°E", rx: 0.80, ry: 0.56, glow: 0, el: null },
    ];
    WAYPOINTS.forEach((wp) => {
      wp.el = document.querySelector(`.lp-landmark[data-city="${wp.id}"]`);
    });

    // 首屏上方天际线手绘云朵群（鼠标/纸飞机飞过时浮现手绘云线 + 穿云朦胧雾感）
    const CLOUDS = [
      { rx: 0.22, ry: 0.14, scale: 1.08, drift: 0.35, reveal: 0.22 },
      { rx: 0.44, ry: 0.11, scale: 0.92, drift: -0.28, reveal: 0.18 },
      { rx: 0.63, ry: 0.13, scale: 1.05, drift: 0.32, reveal: 0.20 },
      { rx: 0.80, ry: 0.16, scale: 0.90, drift: -0.24, reveal: 0.16 },
    ];

    const ARCS = [
      [0, 1],
      [0, 2],
      [1, 4],
      [4, 3],
      [2, 3],
    ];

    const plane = {
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      angle: -0.35,
      ready: false,
    };

    const pointer = {
      x: 0,
      y: 0,
      active: false,
      lastMove: 0,
    };

    const trail = []; // [{ x, y, life }]
    let autoPhase = 0;
    let parallaxX = 0;
    let parallaxY = 0;

    function resize() {
      const rect = hero.getBoundingClientRect();
      W = Math.max(320, Math.round(rect.width));
      H = Math.max(480, Math.round(rect.height));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      if (!plane.ready) {
        plane.x = W * 0.16;
        plane.y = H * 0.30;
        plane.ready = true;
      }
    }
    resize();
    window.addEventListener("resize", resize);

    hero.addEventListener("pointermove", (ev) => {
      if (ev.pointerType === "touch") return;
      const rect = hero.getBoundingClientRect();
      pointer.x = ev.clientX - rect.left;
      pointer.y = ev.clientY - rect.top;
      pointer.active = true;
      pointer.lastMove = performance.now();
    }, { passive: true });

    hero.addEventListener("pointerleave", () => {
      pointer.active = false;
    });

    function isDark() {
      return document.documentElement.dataset.theme === "dark";
    }

    function getWaypointPos(wp) {
      return {
        x: wp.rx * W + parallaxX * 14,
        y: wp.ry * H + parallaxY * 10,
      };
    }

    function drawPaperPlane(x, y, angle, dark, mistAmount) {
      ctx.save();
      ctx.translate(x, y);

      // 1. 纸飞机悬空投影（随高度略偏下方，营造真正立体浮空感）
      ctx.save();
      ctx.translate(2, 12);
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(15, 0);
      ctx.lineTo(-11, -7.5);
      ctx.lineTo(-6, 0);
      ctx.lineTo(-11, 7.5);
      ctx.closePath();
      ctx.fillStyle = dark
        ? `rgba(0, 0, 0, ${0.32 * (1 - mistAmount * 0.45)})`
        : `rgba(15, 42, 46, ${0.11 * (1 - mistAmount * 0.45)})`;
      ctx.filter = "blur(3px)";
      ctx.fill();
      ctx.restore();

      // 2. 高定四面立体折纸飞机（主光翼 + 折痕暗槽 + 龙骨立面 + 副翼）
      ctx.rotate(angle);
      const planeAlpha = 1 - mistAmount * 0.34;
      ctx.globalAlpha = planeAlpha;

      const strokeMain = dark ? "#5EEAD4" : "#0F766E";
      const strokeSoft = dark ? "rgba(94, 234, 212, 0.55)" : "rgba(15, 118, 110, 0.48)";

      // 左/上受光主翼（纯白亮面渐变）
      const topWingGrad = ctx.createLinearGradient(-12, -11, 17, 0);
      if (dark) {
        topWingGrad.addColorStop(0, "#E2E8F0");
        topWingGrad.addColorStop(1, "#FFFFFF");
      } else {
        topWingGrad.addColorStop(0, "#F3F8F7");
        topWingGrad.addColorStop(1, "#FFFFFF");
      }
      ctx.beginPath();
      ctx.moveTo(17, 0);
      ctx.lineTo(-12, -10.5);
      ctx.lineTo(-7.5, -1.6);
      ctx.closePath();
      ctx.fillStyle = topWingGrad;
      ctx.fill();
      ctx.lineWidth = 1.25;
      ctx.lineJoin = "round";
      ctx.strokeStyle = strokeMain;
      ctx.stroke();

      // 中央内折阴影槽（深松青，凸显 3D 折纸立体结构）
      ctx.beginPath();
      ctx.moveTo(17, 0);
      ctx.lineTo(-7.5, -1.6);
      ctx.lineTo(-6.2, 3.2);
      ctx.closePath();
      ctx.fillStyle = dark ? "#0D9488" : "#115E59";
      ctx.fill();

      // 中央龙骨折翼（中调松青，层次分明）
      ctx.beginPath();
      ctx.moveTo(17, 0);
      ctx.lineTo(-6.2, 3.2);
      ctx.lineTo(-9.5, 1.4);
      ctx.closePath();
      ctx.fillStyle = dark ? "#5EEAD4" : "#5AA89E";
      ctx.fill();

      // 右/下侧翼（柔和暖白阴影面）
      const botWingGrad = ctx.createLinearGradient(-11, 10, 17, 0);
      if (dark) {
        botWingGrad.addColorStop(0, "#CBD5E1");
        botWingGrad.addColorStop(1, "#F1F5F9");
      } else {
        botWingGrad.addColorStop(0, "#E3EEEC");
        botWingGrad.addColorStop(1, "#FAFDFC");
      }
      ctx.beginPath();
      ctx.moveTo(17, 0);
      ctx.lineTo(-6.2, 3.2);
      ctx.lineTo(-11.5, 9.5);
      ctx.closePath();
      ctx.fillStyle = botWingGrad;
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = strokeMain;
      ctx.stroke();

      // 精致折痕高光细线
      ctx.beginPath();
      ctx.moveTo(16.5, 0);
      ctx.lineTo(-7.5, -1.6);
      ctx.lineWidth = 0.85;
      ctx.strokeStyle = strokeSoft;
      ctx.stroke();

      ctx.restore();
    }

    function drawHandCloud(cx, cy, s, alpha, dark, isFrontMist) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(s, s);

      // 柔和朦胧云雾晕染（营造穿云雾感）
      const haze = ctx.createRadialGradient(0, -2, 8, 0, 0, 76);
      if (dark) {
        haze.addColorStop(0, `rgba(22, 26, 30, ${alpha * (isFrontMist ? 0.62 : 0.42)})`);
        haze.addColorStop(0.55, `rgba(45, 212, 191, ${alpha * (isFrontMist ? 0.08 : 0.05)})`);
        haze.addColorStop(1, "rgba(17, 17, 19, 0)");
      } else {
        haze.addColorStop(0, `rgba(252, 251, 248, ${alpha * (isFrontMist ? 0.72 : 0.56)})`);
        haze.addColorStop(0.58, `rgba(232, 241, 239, ${alpha * (isFrontMist ? 0.34 : 0.22)})`);
        haze.addColorStop(1, "rgba(250, 249, 245, 0)");
      }
      ctx.fillStyle = haze;
      ctx.beginPath();
      ctx.ellipse(0, 0, 78, 34, 0, 0, Math.PI * 2);
      ctx.fill();

      if (!isFrontMist) {
        // 手绘东方卷云细墨线条（主云弧 + 舒展云尾）
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.strokeStyle = dark
          ? `rgba(226, 232, 240, ${alpha * 0.42})`
          : `rgba(45, 74, 74, ${alpha * 0.34})`;
        ctx.lineWidth = 1.25;

        ctx.beginPath();
        ctx.moveTo(-46, 8);
        ctx.bezierCurveTo(-50, -6, -32, -16, -18, -8);
        ctx.bezierCurveTo(-12, -24, 14, -26, 22, -10);
        ctx.bezierCurveTo(36, -15, 50, -4, 46, 8);
        ctx.bezierCurveTo(32, 12, -28, 12, -46, 8);
        ctx.stroke();

        // 东方流动云尾轻描线
        ctx.strokeStyle = dark
          ? `rgba(94, 234, 212, ${alpha * 0.30})`
          : `rgba(15, 118, 110, ${alpha * 0.26})`;
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.moveTo(-58, 14);
        ctx.quadraticCurveTo(-18, 18, 20, 14);
        ctx.moveTo(28, 13);
        ctx.quadraticCurveTo(48, 11, 64, 15);
        ctx.stroke();
      } else {
        // 前景极轻穿过云丝（盖在纸飞机上产生朦胧穿云层次）
        ctx.lineCap = "round";
        ctx.strokeStyle = dark
          ? `rgba(244, 244, 245, ${alpha * 0.24})`
          : `rgba(255, 255, 255, ${alpha * 0.65})`;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(-36, 4);
        ctx.quadraticCurveTo(-4, -3, 30, 5);
        ctx.stroke();
      }

      ctx.restore();
    }

    function drawContourBackdrop(dark, t) {
      // 柔和的东方山水等高线背景弧，随鼠标轻微视差呼吸
      ctx.save();
      ctx.strokeStyle = dark ? "rgba(255, 255, 255, 0.032)" : "rgba(15, 118, 110, 0.045)";
      ctx.lineWidth = 1;
      for (let i = 0; i < 4; i++) {
        const cx = W * (i % 2 === 0 ? 0.14 : 0.86) + parallaxX * (8 + i * 4);
        const cy = H * (i < 2 ? 0.26 : 0.78) + parallaxY * (6 + i * 3);
        const r = 110 + i * 46 + Math.sin(t * 0.0008 + i) * 5;
        ctx.beginPath();
        ctx.ellipse(cx, cy, r * 1.35, r * 0.82, i * 0.4, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    let rafId = 0;
    let lastTime = performance.now();

    function frame(now) {
      const dt = Math.min(32, now - lastTime) / 16.667;
      lastTime = now;
      const dark = isDark();

      // 计算目标点：鼠标活跃时顺滑追随，静止超过 4.2 秒或触屏时自动沿 8 字形巡航
      const idleAuto = !pointer.active || (now - pointer.lastMove > 4200);
      let targetX;
      let targetY;
      if (idleAuto) {
        autoPhase += 0.0075 * dt;
        targetX = W * (0.5 + 0.36 * Math.cos(autoPhase));
        targetY = H * (0.48 + 0.26 * Math.sin(autoPhase * 2));
      } else {
        targetX = pointer.x;
        targetY = pointer.y;
      }

      // 视差目标平滑
      const ptx = (targetX / W - 0.5) * 2;
      const pty = (targetY / H - 0.5) * 2;
      parallaxX += (ptx - parallaxX) * 0.04 * dt;
      parallaxY += (pty - parallaxY) * 0.04 * dt;

      // 纸飞机弹簧追踪物理
      const dx = targetX - plane.x;
      const dy = targetY - plane.y;
      const dist = Math.hypot(dx, dy);
      const speedFactor = idleAuto ? 0.032 : 0.085;
      plane.vx = (plane.vx + dx * speedFactor * dt) * Math.pow(0.76, dt);
      plane.vy = (plane.vy + dy * speedFactor * dt) * Math.pow(0.76, dt);
      plane.x += plane.vx * dt;
      plane.y += plane.vy * dt;

      const speed = Math.hypot(plane.vx, plane.vy);
      if (speed > 0.25) {
        const desiredAngle = Math.atan2(plane.vy, plane.vx);
        let diff = desiredAngle - plane.angle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        plane.angle += diff * 0.18 * dt;
      }

      // 记录手绘虚线轨迹点（按间距采样，保持虚线均匀精致）
      const tailX = plane.x - Math.cos(plane.angle) * 10;
      const tailY = plane.y - Math.sin(plane.angle) * 10;
      const lastPt = trail[trail.length - 1];
      if (!lastPt || Math.hypot(tailX - lastPt.x, tailY - lastPt.y) > 7.5) {
        if (speed > 0.4 || dist > 14) {
          trail.push({ x: tailX, y: tailY, life: 1 });
          if (trail.length > 78) trail.shift();
        }
      }

      for (let i = trail.length - 1; i >= 0; i--) {
        trail[i].life -= 0.0085 * dt;
        if (trail[i].life <= 0) trail.splice(i, 1);
      }

      // 开始绘制
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);

      drawContourBackdrop(dark, now);

      // 顶部天际手绘云朵群：计算鼠标/纸飞机靠近度，先绘制背景云线层
      let mistOverlap = 0;
      const cloudStates = CLOUDS.map((cl, idx) => {
        const cx = cl.rx * W + Math.sin(now * 0.00045 + idx * 1.7) * 18 + parallaxX * (16 + idx * 3);
        const cy = cl.ry * H + Math.cos(now * 0.00038 + idx * 1.3) * 6 + parallaxY * 8;
        const dMouse = pointer.active ? Math.hypot(pointer.x - cx, pointer.y - cy) : 9999;
        const dPlane = Math.hypot(plane.x - cx, plane.y - cy);
        const dMin = Math.min(dMouse, dPlane);
        // 鼠标移入上方天际区或贴近云朵时，手绘线条云优雅浮现
        const inUpperSky = pointer.active && pointer.y < H * 0.34 ? 0.34 : 0;
        const targetReveal = Math.max(0.14, inUpperSky, dMin < 230 ? (1 - dMin / 230) * 0.96 : 0);
        cl.reveal += (targetReveal - cl.reveal) * 0.08 * dt;
        if (dPlane < 95) {
          mistOverlap = Math.max(mistOverlap, (1 - dPlane / 95) * cl.reveal);
        }
        return { cx, cy, scale: cl.scale, reveal: cl.reveal };
      });

      cloudStates.forEach((c) => {
        drawHandCloud(c.cx, c.cy, c.scale, c.reveal, dark, false);
      });

      // 宽屏下绘制 5 个城市经纬锚点与淡淡的大圆虚线航路
      const showWaypoints = W >= 640;
      if (showWaypoints) {
        // 静态极淡地图连线
        ctx.save();
        ctx.setLineDash([3, 7]);
        ctx.lineWidth = 1;
        ctx.strokeStyle = dark ? "rgba(255, 255, 255, 0.065)" : "rgba(22, 23, 26, 0.075)";
        ARCS.forEach(([aIdx, bIdx]) => {
          const a = getWaypointPos(WAYPOINTS[aIdx]);
          const b = getWaypointPos(WAYPOINTS[bIdx]);
          const mx = (a.x + b.x) / 2;
          const my = (a.y + b.y) / 2 - 28;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.quadraticCurveTo(mx, my, b.x, b.y);
          ctx.stroke();
        });
        ctx.restore();

        // 绘制城市锚点 + 靠近时的磁吸连线、涟漪与手绘地标建筑实时浮现
        WAYPOINTS.forEach((wp) => {
          const pos = getWaypointPos(wp);
          const dPlane = Math.hypot(plane.x - pos.x, plane.y - pos.y);
          const dMouse = pointer.active ? Math.hypot(pointer.x - pos.x, pointer.y - pos.y) : 9999;
          const d = Math.min(dPlane, dMouse);
          const near = d < 175;
          const targetGlow = near ? Math.max(0.32, 1 - d / 175) : 0;
          wp.glow += (targetGlow - wp.glow) * 0.12 * dt;

          // 同步更新该城市专属手绘地标建筑 SVG 位置与逐笔绘制触发状态
          if (wp.el) {
            wp.el.style.left = `${pos.x + 28}px`;
            wp.el.style.top = `${pos.y - 6}px`;
            wp.el.classList.toggle("is-active", wp.glow > 0.16);
          }

          // 磁吸细虚线
          if (wp.glow > 0.04) {
            ctx.save();
            ctx.setLineDash([4, 5]);
            ctx.lineWidth = 1.1;
            ctx.strokeStyle = dark
              ? `rgba(94, 234, 212, ${wp.glow * 0.42})`
              : `rgba(15, 118, 110, ${wp.glow * 0.36})`;
            ctx.beginPath();
            ctx.moveTo(pos.x, pos.y);
            ctx.quadraticCurveTo((pos.x + plane.x) / 2, (pos.y + plane.y) / 2 - 18, plane.x, plane.y);
            ctx.stroke();
            ctx.restore();

            // 涟漪扩散环
            const pulseR = 9 + wp.glow * 14 + Math.sin(now * 0.005) * 2;
            ctx.beginPath();
            ctx.arc(pos.x, pos.y, pulseR, 0, Math.PI * 2);
            ctx.strokeStyle = dark
              ? `rgba(94, 234, 212, ${wp.glow * 0.35})`
              : `rgba(15, 118, 110, ${wp.glow * 0.30})`;
            ctx.lineWidth = 1.2;
            ctx.stroke();
          }

          // 坐标圆点
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, 3 + wp.glow * 2.2, 0, Math.PI * 2);
          ctx.fillStyle = wp.glow > 0.1
            ? (dark ? "#5EEAD4" : "#0F766E")
            : (dark ? "rgba(255, 255, 255, 0.24)" : "rgba(22, 23, 26, 0.22)");
          ctx.fill();

          // 城市名与经纬度标注
          ctx.save();
          ctx.font = "600 12px -apple-system, 'PingFang SC', sans-serif";
          ctx.fillStyle = dark
            ? `rgba(244, 244, 245, ${0.34 + wp.glow * 0.58})`
            : `rgba(22, 23, 26, ${0.34 + wp.glow * 0.58})`;
          const label = wp.glow > 0.2 ? `${wp.name} · ${wp.tag}` : wp.name;
          ctx.fillText(label, pos.x + 11, pos.y + 4);

          ctx.font = "500 9.5px ui-monospace, SFMono-Regular, monospace";
          ctx.fillStyle = dark
            ? `rgba(152, 152, 162, ${0.24 + wp.glow * 0.45})`
            : `rgba(110, 115, 125, ${0.28 + wp.glow * 0.45})`;
          ctx.fillText(wp.coord, pos.x + 11, pos.y + 18);
          ctx.restore();
        });
      }

      // 绘制丝滑手绘墨青虚线尾迹（二次贝塞尔曲线平滑，急转弯也圆润如宣纸墨迹）
      if (trail.length > 3) {
        ctx.save();
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        for (let i = 1; i < trail.length - 1; i++) {
          if (i % 2 === 0) continue;
          const prev = trail[i - 1];
          const curr = trail[i];
          const next = trail[i + 1];
          const mx0 = (prev.x + curr.x) / 2;
          const my0 = (prev.y + curr.y) / 2;
          const mx1 = (curr.x + next.x) / 2;
          const my1 = (curr.y + next.y) / 2;
          const alpha = Math.max(0, Math.min(1, curr.life)) * (dark ? 0.54 : 0.44);
          ctx.strokeStyle = dark
            ? `rgba(94, 234, 212, ${alpha})`
            : `rgba(15, 118, 110, ${alpha})`;
          ctx.lineWidth = 1.15 + curr.life * 0.95;
          ctx.beginPath();
          ctx.moveTo(mx0, my0);
          ctx.quadraticCurveTo(curr.x, curr.y, mx1, my1);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 绘制高定立体折纸飞机（穿入云层时略带朦胧透雾感）
      drawPaperPlane(plane.x, plane.y, plane.angle, dark, mistOverlap);

      // 前景云雾轻纱层（盖在纸飞机上，营造真正穿梭于手绘云雾之间的朦胧纵深感）
      cloudStates.forEach((c) => {
        if (c.reveal > 0.25) {
          drawHandCloud(c.cx, c.cy, c.scale * 1.04, c.reveal, dark, true);
        }
      });

      rafId = requestAnimationFrame(frame);
    }

    rafId = requestAnimationFrame(frame);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) cancelAnimationFrame(rafId);
      else {
        lastTime = performance.now();
        rafId = requestAnimationFrame(frame);
      }
    });
  }

  /* ---------- 3. 特性长卷视口渐入动画 ---------- */
  const banners = document.querySelectorAll(".lp-feature-banner");
  if ("IntersectionObserver" in window && banners.length) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) {
          e.target.classList.add("is-visible");
          io.unobserve(e.target);
        }
      });
    }, { threshold: 0.14, rootMargin: "0px 0px -40px 0px" });
    banners.forEach((el) => io.observe(el));
  } else {
    banners.forEach((el) => el.classList.add("is-visible"));
  }

  /* ---------- 4. 微缩指令舱自动打字解析演示 ---------- */
  const demoTextEl = $("mock-typing-text");
  const demoPillsEl = $("mock-typing-pills");
  if (demoTextEl && demoPillsEl) {
    const DEMOS = [
      {
        text: "五天四晚，成都，吃货路线，预算 2000",
        pills: ["成都", "5 天 · 1 人", "预算 ¥2000"],
      },
      {
        text: "十一去杭州，情侣两人，预算 5000，不想太挤",
        pills: ["杭州", "3 天 · 2 人", "预算 ¥5000"],
      },
      {
        text: "周末两天长沙放松游，多看江景少走路",
        pills: ["长沙", "2 天 · 少走路", "慢节奏"],
      },
    ];
    let idx = 0;
    let charPos = 0;

    function renderPills(pills, lit) {
      demoPillsEl.innerHTML = pills.map((p) =>
        `<span class="mock-pill ${lit ? "" : "dim"}">${p}</span>`
      ).join("") + `<span class="mock-send">生成行程 ↑</span>`;
    }

    function stepTyping() {
      const cur = DEMOS[idx];
      if (charPos === 0) renderPills(["识别中…", "天数待定", "预算不限"], false);
      charPos++;
      demoTextEl.textContent = cur.text.slice(0, charPos);
      if (charPos < cur.text.length) {
        setTimeout(stepTyping, 68);
      } else {
        setTimeout(() => renderPills(cur.pills, true), 260);
        setTimeout(() => {
          idx = (idx + 1) % DEMOS.length;
          charPos = 0;
          stepTyping();
        }, 3100);
      }
    }
    stepTyping();
  }
  /* ---------- 5. 中央四字「闲行智策」逐字磁吸波浪 + 墨韵微芒 + 一字一意境 ---------- */
  const heroTitle = $("lp-hero-title");
  if (heroTitle) {
    const chars = [...heroTitle.querySelectorAll(".lp-char")];
    const states = chars.map((el) => ({
      el,
      prox: 0,
      targetProx: 0,
      tilt: 0,
      targetTilt: 0,
    }));

    let titleRaf = 0;
    let pointerOnHero = false;
    let mx = 0;
    let my = 0;

    function tickChars() {
      let moving = false;
      let bestIdx = -1;
      let bestProx = 0;

      states.forEach((st, idx) => {
        if (pointerOnHero) {
          const r = st.el.getBoundingClientRect();
          const cx = r.left + r.width / 2;
          const cy = r.top + r.height / 2;
          const dx = mx - cx;
          const dy = my - cy;
          const dist = Math.hypot(dx, dy);
          // 柔和的高斯磁吸范围（145px 内形成如丝绸波浪般的逐字起伏）
          const radius = 145;
          if (dist < radius) {
            const t = 1 - dist / radius;
            st.targetProx = t * t * (3 - 2 * t); // smoothstep 柔和曲线
            st.targetTilt = Math.max(-3.6, Math.min(3.6, (dx / radius) * 6.5));
          } else {
            st.targetProx = 0;
            st.targetTilt = 0;
          }
        } else {
          st.targetProx = 0;
          st.targetTilt = 0;
        }

        st.prox += (st.targetProx - st.prox) * 0.16;
        st.tilt += (st.targetTilt - st.tilt) * 0.16;

        if (Math.abs(st.targetProx - st.prox) > 0.002 || Math.abs(st.targetTilt - st.tilt) > 0.02 || st.prox > 0.004) {
          moving = true;
        }
        if (st.prox > bestProx) {
          bestProx = st.prox;
          bestIdx = idx;
        }

        const lift = -(st.prox * 10.5);
        const scale = 1 + st.prox * 0.075;
        st.el.style.setProperty("--prox", st.prox.toFixed(3));
        st.el.style.setProperty("--lift", `${lift.toFixed(2)}px`);
        st.el.style.setProperty("--tilt", `${st.tilt.toFixed(2)}deg`);
        st.el.style.setProperty("--scale", scale.toFixed(4));
        st.el.classList.toggle("is-lit", st.prox > 0.34);
      });

      // 仅对光标正上方最近的那 1 个字浮现「一字一意境」眉批，克制不杂乱
      states.forEach((st, idx) => {
        st.el.classList.toggle("is-focus", idx === bestIdx && bestProx > 0.56);
      });

      if (moving || pointerOnHero) {
        titleRaf = requestAnimationFrame(tickChars);
      } else {
        titleRaf = 0;
      }
    }

    function ensureTick() {
      if (!titleRaf) titleRaf = requestAnimationFrame(tickChars);
    }

    const heroSec = $("lp-hero");
    if (heroSec) {
      heroSec.addEventListener("pointermove", (ev) => {
        if (ev.pointerType === "touch") return;
        mx = ev.clientX;
        my = ev.clientY;
        pointerOnHero = true;
        ensureTick();
      }, { passive: true });

      heroSec.addEventListener("pointerleave", () => {
        pointerOnHero = false;
        ensureTick();
      });
    }

    chars.forEach((el) => {
      el.addEventListener("click", () => {
        el.classList.remove("is-tap");
        void el.offsetWidth;
        el.classList.add("is-tap");
      });
    });
  }
})();
