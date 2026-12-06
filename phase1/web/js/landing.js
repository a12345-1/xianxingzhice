/* 闲行智策 · 一级官网动态交互引擎
   1. 首屏纸飞机沿固定环线航路匀速巡航（杭州→上海→重庆→长沙→成都）+ 手绘墨青虚线航迹 + 城市锚点掠过浮现手绘地标
   2. 下滑特性长卷视口渐入（IntersectionObserver）
   3. 特性卡微缩指令舱自动打字与胶囊点亮演示
   4. 顶栏滚动边框 + 全局深浅色同步
   5. 自定义「罗盘墨点」光标（悬停墨晕、按下收紧、点击涟漪） */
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

    // 纸飞机沿固定环线航路匀速巡航：途经杭州→上海→重庆→长沙→成都，绕开中央标题区
    const plane = {
      x: 0,
      y: 0,
      s: 0,          // 沿航路已飞过的累积弧长（px）
      angle: -0.2,
      bank: 0,
      boost: 0,      // 点击触发双发加力喷气强度（0..1）
      wiggle: 0,     // 点击轻快摇翼回弹（0..1）
      hover: 0,      // 鼠标悬停靠近度（0..1）
      ready: false,
    };

    const jetPuffs = [];     // 双发喷出的蓬松气团与星火粒子
    const sonicRings = [];   // 点击瞬间的倾斜音爆气浪环
    const planeToasts = [];  // 点击客机后上方轻盈浮现的旅行彩蛋短语
    const BOOST_PHRASES = [
      "加力推进 · 顺风万里",
      "全速巡航 · 向风景出发",
      "冲破云层 · 下一站见",
      "引擎全开 · 轻松启程",
    ];
    let boostCount = 0;
    let puffAccum = 0;

    function spawnEngineExhaust(isBurst) {
      const cosA = Math.cos(plane.angle);
      const sinA = Math.sin(plane.angle);
      const scaleAll = 1.32 + plane.boost * 0.14;
      const bankY = Math.max(0.76, 1 - Math.abs(plane.bank) * 0.22);
      // 从左右两台翼下发动机精确算出喷口世界坐标
      [-7.2, 7.2].forEach((ey) => {
        const lx = -5.5 * scaleAll;
        const ly = ey * scaleAll * bankY;
        const ex = plane.x + lx * cosA - ly * sinA;
        const eyW = plane.y + lx * sinA + ly * cosA;
        const n = isBurst ? 6 : 1;
        for (let k = 0; k < n; k++) {
          const spread = (Math.random() - 0.5) * (isBurst ? 0.55 : 0.24);
          const backAng = plane.angle + Math.PI + spread;
          const spd = (isBurst ? 95 : 65) + Math.random() * (isBurst ? 115 : 55);
          const spark = isBurst && k % 3 === 0;
          jetPuffs.push({
            x: ex + (Math.random() - 0.5) * 3,
            y: eyW + (Math.random() - 0.5) * 3,
            vx: Math.cos(backAng) * spd,
            vy: Math.sin(backAng) * spd,
            r: spark ? (1.8 + Math.random() * 1.4) : (3.6 + Math.random() * 3.4),
            grow: spark ? 0.6 : (16 + Math.random() * 14),
            age: 0,
            dur: spark ? (0.45 + Math.random() * 0.25) : (0.72 + Math.random() * 0.42),
            spark,
          });
        }
      });
      if (jetPuffs.length > 140) jetPuffs.splice(0, jetPuffs.length - 140);
    }

    const pointer = {
      x: 0,
      y: 0,
      active: false,
      lastMove: 0,
    };

    // 固定航路（相对坐标闭合环线，Catmull-Rom 样条平滑，首尾自然衔接）
    const ROUTE_CTRL = [
      [0.14, 0.76], // 成都
      [0.07, 0.56],
      [0.14, 0.34], // 杭州
      [0.30, 0.16],
      [0.50, 0.09],
      [0.70, 0.16],
      [0.85, 0.32], // 上海
      [0.91, 0.45],
      [0.80, 0.56], // 重庆
      [0.88, 0.68],
      [0.86, 0.78], // 长沙
      [0.68, 0.86],
      [0.50, 0.89],
      [0.30, 0.86],
    ];
    let routePts = [];   // 稠密采样点 [{x, y}]
    let routeCum = [];   // 对应累积弧长
    let routeLen = 1;
    const FLIGHT_SPEED = 78;   // px / 秒，匀速悠然
    const TRAIL_LEN = 300;     // 尾迹可见长度（px）
    const DASH_PERIOD = 17;
    const DASH_ON = 9;

    let parallaxX = 0;
    let parallaxY = 0;

    // 鼠标柔和探照灯平滑坐标（驱动精密经纬十字阵局部点亮与微尘轻拂）
    const spot = { x: 0, y: 0, alpha: 0 };

    // 浮金 / 松青宣纸微尘粒子（28 颗，独立呼吸漂浮 + 鼠标轻拂避让）
    const MOTES = Array.from({ length: 28 }, (_, i) => ({
      rx: ((i * 37 + 13) % 97) / 97,
      ry: ((i * 53 + 29) % 89) / 89,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      r: 0.95 + (i % 4) * 0.34,
      gold: i % 3 === 0,
      phase: i * 1.17,
      speed: 7 + (i % 5) * 2.2,
    }));
    let motesReady = false;

    // 首屏点击产生的宣纸水墨等高涟漪
    const bgRipples = [];

    hero.addEventListener("pointerdown", (ev) => {
      if (ev.target && ev.target.closest && ev.target.closest("a, button")) return;
      const rect = hero.getBoundingClientRect();
      const cx = ev.clientX - rect.left;
      const cy = ev.clientY - rect.top;

      // 点击客机本体（放宽至 56px 命中半径，移动中也能轻松点到）：触发双发加力喷气 + 音爆气浪 + 加速巡航
      if (Math.hypot(cx - plane.x, cy - plane.y) <= 56) {
        plane.boost = 1.0;
        plane.wiggle = 1.0;
        spawnEngineExhaust(true);
        sonicRings.push({
          x: plane.x,
          y: plane.y,
          angle: plane.angle,
          age: 0,
          dur: 0.72,
        });
        if (sonicRings.length > 4) sonicRings.shift();
        planeToasts.push({
          x: plane.x,
          y: plane.y - 28,
          text: BOOST_PHRASES[boostCount % BOOST_PHRASES.length],
          age: 0,
          dur: 1.45,
        });
        boostCount++;
        if (planeToasts.length > 3) planeToasts.shift();
        return;
      }

      if (ev.pointerType === "touch") return;
      bgRipples.push({
        x: cx,
        y: cy,
        age: 0,
        dur: 1.55,
      });
      if (bgRipples.length > 6) bgRipples.shift();
    });

    function buildRoute() {
      const n = ROUTE_CTRL.length;
      const pts = [];
      const SEG_SAMPLES = 40;
      for (let i = 0; i < n; i++) {
        const p0 = ROUTE_CTRL[(i - 1 + n) % n];
        const p1 = ROUTE_CTRL[i];
        const p2 = ROUTE_CTRL[(i + 1) % n];
        const p3 = ROUTE_CTRL[(i + 2) % n];
        for (let k = 0; k < SEG_SAMPLES; k++) {
          const t = k / SEG_SAMPLES;
          const t2 = t * t;
          const t3 = t2 * t;
          const rx = 0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
          const ry = 0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
          pts.push({ x: rx * W, y: ry * H });
        }
      }
      routePts = pts;
      routeCum = [0];
      for (let i = 1; i <= pts.length; i++) {
        const a = pts[i - 1];
        const b = pts[i % pts.length];
        routeCum.push(routeCum[i - 1] + Math.hypot(b.x - a.x, b.y - a.y));
      }
      routeLen = routeCum[routeCum.length - 1] || 1;
    }

    // 取航路上弧长 s 处的位置（二分查找 + 线性插值，s 自动环绕）
    function routeAt(s) {
      let u = s % routeLen;
      if (u < 0) u += routeLen;
      let lo = 0;
      let hi = routeCum.length - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (routeCum[mid] <= u) lo = mid; else hi = mid;
      }
      const a = routePts[lo % routePts.length];
      const b = routePts[(lo + 1) % routePts.length];
      const span = routeCum[hi] - routeCum[lo] || 1;
      const f = (u - routeCum[lo]) / span;
      return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
    }

    function resize() {
      const rect = hero.getBoundingClientRect();
      W = Math.max(320, Math.round(rect.width));
      H = Math.max(480, Math.round(rect.height));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      const keepRatio = plane.ready ? (plane.s / routeLen) : 0.02;
      buildRoute();
      plane.s = keepRatio * routeLen;
      plane.ready = true;
      if (!motesReady) {
        MOTES.forEach((m) => { m.x = m.rx * W; m.y = m.ry * H; });
        spot.x = W * 0.5;
        spot.y = H * 0.48;
        motesReady = true;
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

    // 沿航路外环点缀的 8 处高定水彩手绘旅行风物（雪山、松林、翠竹、热气球、灯塔、古亭、拱桥、帆影）
    // 尺寸与色彩饱和度充分拉开，打开首屏即呈千里江山×旅行地图画卷质感；客机掠过或鼠标靠近时更显灵动
    const ROUTE_SCENES = [
      { kind: "mountain", rx: 0.27, ry: 0.19, scale: 1.18, glow: 0 },
      { kind: "balloon", rx: 0.74, ry: 0.17, scale: 1.15, glow: 0 },
      { kind: "lighthouse", rx: 0.92, ry: 0.45, scale: 1.12, glow: 0 },
      { kind: "pavilion", rx: 0.08, ry: 0.54, scale: 1.16, glow: 0 },
      { kind: "bamboo", rx: 0.11, ry: 0.68, scale: 1.12, glow: 0 },
      { kind: "forest", rx: 0.24, ry: 0.86, scale: 1.18, glow: 0 },
      { kind: "bridge", rx: 0.39, ry: 0.87, scale: 1.12, glow: 0 },
      { kind: "sailboat", rx: 0.67, ry: 0.86, scale: 1.15, glow: 0 },
    ];

    // 辅助：绘制饱满的三层松树（带柔和填充色块 + 树干）
    function drawPineTree(tx, ty, s, fillA, fillB, strokeCol) {
      ctx.save();
      ctx.translate(tx, ty);
      ctx.scale(s, s);
      // 树干
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, 0); ctx.lineTo(0, -6);
      ctx.stroke();
      // 底层松冠
      ctx.fillStyle = fillA;
      ctx.beginPath();
      ctx.moveTo(-9, -4); ctx.lineTo(0, -16); ctx.lineTo(9, -4); ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = strokeCol; ctx.lineWidth = 1.0; ctx.stroke();
      // 中层松冠
      ctx.fillStyle = fillB;
      ctx.beginPath();
      ctx.moveTo(-7.2, -11); ctx.lineTo(0, -22); ctx.lineTo(7.2, -11); ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // 顶层松冠
      ctx.fillStyle = fillA;
      ctx.beginPath();
      ctx.moveTo(-5, -17.5); ctx.lineTo(0, -27); ctx.lineTo(5, -17.5); ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 辅助：绘制真实竹叶水滴形叶片
    function drawBambooLeaf(x, y, ang, len, col) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(ang);
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(len * 0.45, -len * 0.24, len, 0);
      ctx.quadraticCurveTo(len * 0.45, len * 0.24, 0, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    function drawSingleVignette(sc, cx, cy, dark, t) {
      const a = 0.84 + sc.glow * 0.16;
      const lift = -sc.glow * 5;
      const pop = sc.scale * (1 + sc.glow * 0.07);

      const ink = dark ? `rgba(241, 245, 249, ${(a * 0.92).toFixed(3)})` : `rgba(22, 34, 42, ${(a * 0.85).toFixed(3)})`;
      const brand = dark ? `rgba(45, 212, 191, ${a.toFixed(3)})` : `rgba(15, 118, 110, ${a.toFixed(3)})`;
      const brandDeep = dark ? `rgba(13, 148, 136, ${(a * 0.9).toFixed(3)})` : `rgba(17, 94, 89, ${(a * 0.88).toFixed(3)})`;
      const tealFill = dark ? `rgba(45, 212, 191, ${(0.24 + sc.glow * 0.14).toFixed(3)})` : `rgba(15, 118, 110, ${(0.20 + sc.glow * 0.12).toFixed(3)})`;
      const tealMid = dark ? `rgba(20, 184, 166, ${(0.36 + sc.glow * 0.14).toFixed(3)})` : `rgba(20, 134, 125, ${(0.34 + sc.glow * 0.14).toFixed(3)})`;
      const ochre = dark ? `rgba(232, 194, 132, ${(a * 0.92).toFixed(3)})` : `rgba(205, 146, 78, ${(a * 0.92).toFixed(3)})`;
      const ochreFill = dark ? `rgba(232, 194, 132, ${(0.24 + sc.glow * 0.12).toFixed(3)})` : `rgba(228, 182, 120, ${(0.36 + sc.glow * 0.14).toFixed(3)})`;
      const terra = dark ? `rgba(248, 132, 108, ${(a * 0.9).toFixed(3)})` : `rgba(196, 86, 62, ${(a * 0.86).toFixed(3)})`;
      const snow = dark ? "rgba(248, 250, 252, 0.86)" : "rgba(255, 254, 250, 0.94)";

      ctx.save();
      ctx.translate(cx, cy + lift);
      ctx.scale(pop, pop);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      // 柔和宣纸水彩底晕（更大更通透，衬托插画立体层次）
      const bgGlow = ctx.createRadialGradient(0, 6, 4, 0, 6, 46);
      bgGlow.addColorStop(0, dark ? `rgba(45, 212, 191, ${(0.14 + sc.glow * 0.14).toFixed(3)})` : `rgba(15, 118, 110, ${(0.11 + sc.glow * 0.11).toFixed(3)})`);
      bgGlow.addColorStop(1, "rgba(15, 118, 110, 0)");
      ctx.fillStyle = bgGlow;
      ctx.beginPath();
      ctx.ellipse(0, 6, 48, 22, 0, 0, Math.PI * 2);
      ctx.fill();

      if (sc.kind === "mountain") {
        // 雄伟青绿雪山群峰 + 暖金旭日 + 山麓苍松群
        const sunG = ctx.createRadialGradient(22, -20, 2, 22, -20, 16);
        sunG.addColorStop(0, ochre);
        sunG.addColorStop(0.65, ochreFill);
        sunG.addColorStop(1, "rgba(228,182,120,0)");
        ctx.fillStyle = sunG;
        ctx.beginPath(); ctx.arc(22, -20, 16, 0, Math.PI * 2); ctx.fill();

        // 远副峰（右）
        ctx.fillStyle = tealFill;
        ctx.beginPath();
        ctx.moveTo(-2, 16); ctx.lineTo(20, -14); ctx.lineTo(44, 16); ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = brand; ctx.lineWidth = 1.4; ctx.stroke();

        // 远副峰（左）
        ctx.fillStyle = tealFill;
        ctx.beginPath();
        ctx.moveTo(-46, 16); ctx.lineTo(-27, -11); ctx.lineTo(-8, 16); ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // 主雪峰：左阳面 + 右阴面立体分色
        ctx.fillStyle = tealMid;
        ctx.beginPath();
        ctx.moveTo(-34, 16); ctx.lineTo(-6, -26); ctx.lineTo(22, 16); ctx.closePath();
        ctx.fill();
        ctx.fillStyle = dark ? "rgba(15, 23, 42, 0.35)" : "rgba(15, 62, 60, 0.20)";
        ctx.beginPath();
        ctx.moveTo(-6, -26); ctx.lineTo(2, 16); ctx.lineTo(22, 16); ctx.closePath();
        ctx.fill();

        // 主峰雪冠
        ctx.fillStyle = snow;
        ctx.beginPath();
        ctx.moveTo(-6, -26);
        ctx.lineTo(-15.5, -11.5);
        ctx.lineTo(-10, -8.5);
        ctx.lineTo(-5.5, -13);
        ctx.lineTo(-1, -8);
        ctx.lineTo(4, -11.5);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = ink; ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(-34, 16); ctx.lineTo(-6, -26); ctx.lineTo(22, 16);
        ctx.stroke();

        // 山麓三株饱满松树
        drawPineTree(-28, 18, 0.62, tealMid, brandDeep, ink);
        drawPineTree(18, 18, 0.72, tealMid, brandDeep, ink);
        drawPineTree(31, 18, 0.56, tealFill, tealMid, brand);
      } else if (sc.kind === "forest") {
        // 丰茂青绿针叶松林群 + 暖赭丘陵坡
        ctx.fillStyle = ochreFill;
        ctx.beginPath();
        ctx.moveTo(-46, 16); ctx.quadraticCurveTo(-12, 3, 22, 13); ctx.quadraticCurveTo(36, 17, 48, 14);
        ctx.lineTo(48, 22); ctx.lineTo(-46, 22); ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = ochre; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(-44, 16); ctx.quadraticCurveTo(-12, 3, 22, 13); ctx.stroke();

        drawPineTree(-30, 15, 0.85, tealFill, tealMid, brand);
        drawPineTree(-16, 14, 1.16, tealMid, brandDeep, ink);
        drawPineTree(-1, 16, 0.96, tealMid, brand, ink);
        drawPineTree(14, 15, 1.24, brandDeep, tealMid, ink);
        drawPineTree(29, 16, 0.82, tealFill, tealMid, brand);
      } else if (sc.kind === "balloon") {
        // 双热气球（主球：暖陶红/奶白/松青彩条纹 + 远景伴飞小球）
        const bob1 = Math.sin(t * 0.0018 + 1.0) * 4.5;
        const bob2 = Math.sin(t * 0.0015 + 3.1) * 3.2;

        // 远景伴飞小热气球
        ctx.save();
        ctx.translate(24, -12 + bob2);
        ctx.scale(0.56, 0.56);
        ctx.fillStyle = tealMid;
        ctx.beginPath();
        ctx.moveTo(-5, 6); ctx.bezierCurveTo(-16, -2, -15, -22, 0, -22); ctx.bezierCurveTo(15, -22, 16, -2, 5, 6); ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = ink; ctx.lineWidth = 1.4; ctx.stroke();
        ctx.fillStyle = ochre; ctx.fillRect(-3.5, 10, 7, 5);
        ctx.restore();

        // 主彩纹热气球
        ctx.save();
        ctx.translate(-4, bob1);
        ctx.fillStyle = snow;
        ctx.beginPath();
        ctx.moveTo(-7, 10);
        ctx.bezierCurveTo(-22, 0, -21, -28, 0, -28);
        ctx.bezierCurveTo(21, -28, 22, 0, 7, 10);
        ctx.closePath();
        ctx.fill();

        // 左右两侧陶红/暖金彩瓣 + 中央松青彩瓣
        ctx.fillStyle = terra;
        ctx.beginPath();
        ctx.moveTo(-7, 10);
        ctx.bezierCurveTo(-22, 0, -21, -28, 0, -28);
        ctx.bezierCurveTo(-9, -20, -10, -2, -3.2, 10);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(7, 10);
        ctx.bezierCurveTo(22, 0, 21, -28, 0, -28);
        ctx.bezierCurveTo(9, -20, 10, -2, 3.2, 10);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = tealMid;
        ctx.beginPath();
        ctx.moveTo(-3.2, 10);
        ctx.bezierCurveTo(-7, -4, -6, -20, 0, -28);
        ctx.bezierCurveTo(6, -20, 7, -4, 3.2, 10);
        ctx.closePath();
        ctx.fill();

        // 外轮廓
        ctx.strokeStyle = ink; ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(-7, 10);
        ctx.bezierCurveTo(-22, 0, -21, -28, 0, -28);
        ctx.bezierCurveTo(21, -28, 22, 0, 7, 10);
        ctx.closePath();
        ctx.stroke();

        // 吊绳与藤编吊篮
        ctx.strokeStyle = ink; ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(-4.5, 10); ctx.lineTo(-3.8, 17);
        ctx.moveTo(4.5, 10); ctx.lineTo(3.8, 17);
        ctx.stroke();
        ctx.fillStyle = ochre;
        ctx.fillRect(-5.2, 17, 10.4, 7.2);
        ctx.strokeRect(-5.2, 17, 10.4, 7.2);
        ctx.restore();
      } else if (sc.kind === "pavilion") {
        // 江南双层飞檐古亭 + 朱砂灯笼 + 迎客苍松
        // 石阶底座
        ctx.fillStyle = ochreFill;
        ctx.fillRect(-26, 13, 38, 6);
        ctx.strokeStyle = ink; ctx.lineWidth = 1.3;
        ctx.strokeRect(-26, 13, 38, 6);

        // 亭柱
        ctx.strokeStyle = ochre; ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(-19, 13); ctx.lineTo(-19, -3);
        ctx.moveTo(-7, 13); ctx.lineTo(-7, -3);
        ctx.moveTo(5, 13); ctx.lineTo(5, -3);
        ctx.stroke();

        // 朱红小灯笼
        ctx.fillStyle = terra;
        ctx.beginPath(); ctx.arc(-7, 1.5, 2.8, 0, Math.PI * 2); ctx.fill();

        // 下层飞檐屋顶
        ctx.fillStyle = tealMid;
        ctx.beginPath();
        ctx.moveTo(-29, -2);
        ctx.quadraticCurveTo(-7, -14, 15, -2);
        ctx.lineTo(10, -9);
        ctx.quadraticCurveTo(-7, -15, -24, -9);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = ink; ctx.lineWidth = 1.4; ctx.stroke();

        // 上层攒尖飞檐宝顶
        ctx.fillStyle = brandDeep;
        ctx.beginPath();
        ctx.moveTo(-21, -11);
        ctx.quadraticCurveTo(-7, -23, 7, -11);
        ctx.quadraticCurveTo(-7, -14, -21, -11);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.beginPath(); ctx.moveTo(-7, -21); ctx.lineTo(-7, -27); ctx.stroke();

        // 右侧苍翠迎客松
        drawPineTree(25, 18, 1.15, tealMid, brandDeep, ink);
      } else if (sc.kind === "bamboo") {
        // 摇曳翠竹五竿 + 真实水滴竹叶簇
        const sway = Math.sin(t * 0.0017 + 0.4) * 2.2;
        const stalks = [
          [-20, 20, -24 + sway * 0.8, -14, 1.6],
          [-10, 20, -11 + sway, -24, 2.1],
          [1, 20, 3 + sway * 1.2, -28, 2.3],
          [12, 20, 15 + sway, -20, 1.9],
          [22, 20, 26 + sway * 0.8, -12, 1.5],
        ];
        stalks.forEach(([x0, y0, x1, y1, lw], idx) => {
          ctx.strokeStyle = idx % 2 === 0 ? brand : brandDeep;
          ctx.lineWidth = lw;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.quadraticCurveTo((x0 + x1) / 2, (y0 + y1) / 2, x1, y1);
          ctx.stroke();

          // 竹节横纹
          for (let k = 1; k <= 3; k++) {
            const f = k / 4;
            const nx = x0 + (x1 - x0) * f;
            const ny = y0 + (y1 - y0) * f;
            ctx.strokeStyle = ink; ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(nx - 2.2, ny); ctx.lineTo(nx + 2.2, ny); ctx.stroke();
          }

          // 饱满竹叶簇
          const leafCol = idx % 2 === 0 ? tealMid : brand;
          drawBambooLeaf(x1, y1 + 3, -0.55, 13, leafCol);
          drawBambooLeaf(x1, y1 + 4, -2.4, 12, brandDeep);
          drawBambooLeaf(x1 - 1, y1 + 10, 0.35, 11, leafCol);
          drawBambooLeaf(x1 + 1, y1 + 11, 2.75, 10, tealMid);
        });
      } else if (sc.kind === "bridge") {
        // 江南石拱桥 + 碧水倒影 + 垂柳
        // 水面底色
        ctx.fillStyle = tealFill;
        ctx.beginPath(); ctx.ellipse(0, 14, 42, 8, 0, 0, Math.PI * 2); ctx.fill();

        // 桥体石拱
        ctx.fillStyle = ochreFill;
        ctx.beginPath();
        ctx.moveTo(-36, 12);
        ctx.quadraticCurveTo(0, -16, 36, 12);
        ctx.lineTo(22, 12);
        ctx.quadraticCurveTo(0, -4, -22, 12);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = ink; ctx.lineWidth = 1.5; ctx.stroke();

        // 桥栏小石柱
        ctx.strokeStyle = ink; ctx.lineWidth = 1.2;
        [-24, -12, 0, 12, 24].forEach((bx) => {
          const by = -2 + (bx * bx) / 96;
          ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx, by - 4.5); ctx.stroke();
        });

        // 水波纹与拱洞倒影
        ctx.strokeStyle = brand; ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(-26, 15); ctx.quadraticCurveTo(-8, 13, 8, 15);
        ctx.moveTo(-12, 19); ctx.quadraticCurveTo(6, 17, 24, 19);
        ctx.stroke();

        // 桥头小树
        drawPineTree(-36, 13, 0.62, tealMid, brand, ink);
      } else if (sc.kind === "sailboat") {
        // 江面暖帆画舫（随波轻摇）
        const rock = Math.sin(t * 0.0017) * 0.045;
        ctx.save();
        ctx.rotate(rock);

        // 主暖金风帆
        ctx.fillStyle = ochreFill;
        ctx.beginPath();
        ctx.moveTo(-1, -26);
        ctx.quadraticCurveTo(18, -10, 17, 8);
        ctx.lineTo(-1, 8);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = ink; ctx.lineWidth = 1.4; ctx.stroke();

        // 前松青副帆
        ctx.fillStyle = tealMid;
        ctx.beginPath();
        ctx.moveTo(-4, -20);
        ctx.quadraticCurveTo(-18, -6, -16, 8);
        ctx.lineTo(-4, 8);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // 桅杆与小旗
        ctx.strokeStyle = ink; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(-2.5, -28); ctx.lineTo(-2.5, 11); ctx.stroke();
        ctx.fillStyle = terra;
        ctx.beginPath(); ctx.moveTo(-2.5, -28); ctx.lineTo(-10, -25.5); ctx.lineTo(-2.5, -23); ctx.closePath(); ctx.fill();

        // 船身
        ctx.fillStyle = brandDeep;
        ctx.beginPath();
        ctx.moveTo(-22, 10); ctx.lineTo(23, 10); ctx.lineTo(16, 17); ctx.lineTo(-16, 17); ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = ink; ctx.lineWidth = 1.4; ctx.stroke();
        ctx.restore();

        // 江面水波纹
        ctx.strokeStyle = brand; ctx.lineWidth = 1.15;
        ctx.beginPath();
        ctx.moveTo(-28, 20); ctx.quadraticCurveTo(0, 18, 28, 20);
        ctx.moveTo(-18, 24); ctx.quadraticCurveTo(2, 22.5, 20, 24);
        ctx.stroke();
      } else if (sc.kind === "lighthouse") {
        // 海滨红白灯塔 + 礁石 + 柔和旋转金光束
        const beamSwing = Math.sin(t * 0.0014) * 0.5 + 0.5;
        const beamGrad = ctx.createLinearGradient(0, -18, -46, -24);
        beamGrad.addColorStop(0, dark ? `rgba(232, 194, 132, ${(0.34 + beamSwing * 0.22).toFixed(3)})` : `rgba(220, 162, 82, ${(0.32 + beamSwing * 0.22).toFixed(3)})`);
        beamGrad.addColorStop(1, "rgba(220, 162, 82, 0)");
        ctx.fillStyle = beamGrad;
        ctx.beginPath();
        ctx.moveTo(-2, -18); ctx.lineTo(-48, -32); ctx.lineTo(-48, -6); ctx.closePath();
        ctx.fill();

        // 海岸礁石基座
        ctx.fillStyle = tealFill;
        ctx.beginPath();
        ctx.moveTo(-22, 20); ctx.quadraticCurveTo(-8, 10, 10, 13); ctx.lineTo(22, 20); ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = brand; ctx.lineWidth = 1.2; ctx.stroke();

        // 灯塔白身
        ctx.fillStyle = snow;
        ctx.beginPath();
        ctx.moveTo(-9, 15); ctx.lineTo(-5.5, -13); ctx.lineTo(5.5, -13); ctx.lineTo(9, 15); ctx.closePath();
        ctx.fill();

        // 陶红彩带
        ctx.fillStyle = terra;
        ctx.beginPath(); ctx.moveTo(-7.8, 5); ctx.lineTo(-6.8, -2); ctx.lineTo(6.8, -2); ctx.lineTo(7.8, 5); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.moveTo(-6, -8); ctx.lineTo(-5.5, -13); ctx.lineTo(5.5, -13); ctx.lineTo(6, -8); ctx.closePath(); ctx.fill();

        // 外框与灯室穹顶
        ctx.strokeStyle = ink; ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(-9, 15); ctx.lineTo(-5.5, -13); ctx.lineTo(5.5, -13); ctx.lineTo(9, 15); ctx.closePath();
        ctx.stroke();

        ctx.fillStyle = ochre;
        ctx.fillRect(-4.5, -21, 9, 8);
        ctx.strokeRect(-4.5, -21, 9, 8);
        ctx.fillStyle = brandDeep;
        ctx.beginPath(); ctx.moveTo(-6, -21); ctx.lineTo(0, -28); ctx.lineTo(6, -21); ctx.closePath(); ctx.fill(); ctx.stroke();
      }

      ctx.restore();
    }

    function drawRouteVignettes(dark, t, dtf) {
      if (W < 640) return;
      const offX = parallaxX * 14;
      const offY = parallaxY * 10;
      ROUTE_SCENES.forEach((sc) => {
        const cx = sc.rx * W + offX;
        const cy = sc.ry * H + offY;
        const dPlane = Math.hypot(plane.x - cx, plane.y - cy);
        const dMouse = pointer.active ? Math.hypot(pointer.x - cx, pointer.y - cy) : 9999;
        const dMin = Math.min(dPlane, dMouse);
        const targetGlow = dMin < 175 ? (1 - dMin / 175) : 0;
        sc.glow += (targetGlow - sc.glow) * 0.10 * dtf;
        drawSingleVignette(sc, cx, cy, dark, t);
      });
    }

    function drawAirliner(x, y, angle, bank, boost, wiggle, hover, dark, mistAmount, t) {
      ctx.save();
      ctx.translate(x, y);

      const boostEase = boost * boost;
      const wig = Math.sin(wiggle * Math.PI * 3) * wiggle * 0.22;
      const scaleAll = 1.32 + boostEase * 0.14 + hover * 0.06;
      const bankScaleY = Math.max(0.70, 1 - Math.abs(bank + wig) * 0.24);
      const planeAlpha = 1 - mistAmount * 0.28;

      // 悬停柔光提示环（轻柔提醒用户：客机可点击互动）
      if (hover > 0.04) {
        ctx.save();
        ctx.strokeStyle = dark
          ? `rgba(94, 234, 212, ${(0.28 * hover).toFixed(3)})`
          : `rgba(15, 118, 110, ${(0.24 * hover).toFixed(3)})`;
        ctx.lineWidth = 1.1;
        ctx.setLineDash([4, 5]);
        ctx.beginPath();
        ctx.arc(0, 0, 32 + hover * 4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      function traceAirlinerSilhouette() {
        // 现代流线型航空客机俯视轮廓（机头朝 +X，放大至 1.32× 清晰大气）
        ctx.beginPath();
        ctx.moveTo(21, 0);
        ctx.quadraticCurveTo(18.5, 2.7, 12, 2.8);
        ctx.lineTo(4.5, 2.9);
        ctx.lineTo(-4.5, 19.2);
        ctx.quadraticCurveTo(-5.8, 20.5, -7.2, 19.2);
        ctx.lineTo(-4.4, 2.8);
        ctx.lineTo(-13.2, 2.1);
        ctx.lineTo(-18.2, 8.2);
        ctx.lineTo(-19.8, 7.6);
        ctx.lineTo(-17.4, 1.3);
        ctx.lineTo(-20.4, 0);
        ctx.lineTo(-17.4, -1.3);
        ctx.lineTo(-19.8, -7.6);
        ctx.lineTo(-18.2, -8.2);
        ctx.lineTo(-13.2, -2.1);
        ctx.lineTo(-4.4, -2.8);
        ctx.lineTo(-7.2, -19.2);
        ctx.quadraticCurveTo(-5.8, -20.5, -4.5, -19.2);
        ctx.lineTo(4.5, -2.9);
        ctx.lineTo(12, -2.8);
        ctx.quadraticCurveTo(18.5, -2.7, 21, 0);
        ctx.closePath();
      }

      // 1. 高空柔和投影（加速爬升时投影略微拉远，立体高度感更强）
      ctx.save();
      ctx.translate(8 + boostEase * 5, 18 + boostEase * 8);
      ctx.rotate(angle);
      ctx.scale(scaleAll * 0.94, scaleAll * 0.94 * Math.max(0.58, bankScaleY));
      traceAirlinerSilhouette();
      const shadowAlpha = (dark ? 0.34 : 0.12) * (1 - mistAmount * 0.45) * (1 - boostEase * 0.2);
      ctx.fillStyle = dark ? `rgba(0, 0, 0, ${shadowAlpha})` : `rgba(15, 42, 46, ${shadowAlpha})`;
      ctx.fill();
      ctx.restore();

      // 2. 双发动机高空凝结尾气 + 点击触发的加力喷焰
      ctx.rotate(angle);
      ctx.scale(scaleAll, scaleAll * bankScaleY);
      ctx.globalAlpha = planeAlpha;

      const plumeLen = 44 + boost * 34;
      [-7.2, 7.2].forEach((ey) => {
        const plume = ctx.createLinearGradient(-2, ey, -plumeLen, ey);
        plume.addColorStop(0, dark
          ? `rgba(226, 232, 240, ${(0.48 + boost * 0.36).toFixed(3)})`
          : `rgba(15, 118, 110, ${(0.32 + boost * 0.34).toFixed(3)})`);
        plume.addColorStop(1, dark ? "rgba(226, 232, 240, 0)" : "rgba(15, 118, 110, 0)");
        ctx.strokeStyle = plume;
        ctx.lineWidth = 2.2 + boost * 1.6;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(-2, ey);
        ctx.lineTo(-plumeLen + 2, ey * 1.07);
        ctx.stroke();

        // 加力喷气光焰（点击飞机时从双发尾喷口喷出暖金×松青流光焰尾）
        if (boost > 0.04) {
          const flick = 0.85 + 0.3 * Math.sin(t * 0.045 + ey);
          const fLen = (11 + boost * 18) * flick;
          const outerG = ctx.createLinearGradient(-2.5, ey, -2.5 - fLen, ey);
          outerG.addColorStop(0, `rgba(245, 158, 11, ${(0.92 * boost).toFixed(3)})`);
          outerG.addColorStop(0.55, `rgba(45, 212, 191, ${(0.65 * boost).toFixed(3)})`);
          outerG.addColorStop(1, "rgba(45, 212, 191, 0)");
          ctx.fillStyle = outerG;
          ctx.beginPath();
          ctx.moveTo(-2.5, ey - 2.3 * boost);
          ctx.lineTo(-2.5 - fLen, ey);
          ctx.lineTo(-2.5, ey + 2.3 * boost);
          ctx.closePath();
          ctx.fill();

          // 内核白金高热喷芯
          ctx.fillStyle = `rgba(255, 251, 235, ${(0.95 * boost).toFixed(3)})`;
          ctx.beginPath();
          ctx.moveTo(-2.5, ey - 1.1 * boost);
          ctx.lineTo(-2.5 - fLen * 0.52, ey);
          ctx.lineTo(-2.5, ey + 1.1 * boost);
          ctx.closePath();
          ctx.fill();
        }
      });

      // 3. 客机机身与机翼主体
      const bodyGrad = ctx.createLinearGradient(-20, -16, 21, 16);
      if (dark) {
        bodyGrad.addColorStop(0, "#CBD5E1");
        bodyGrad.addColorStop(0.55, "#F8FAFC");
        bodyGrad.addColorStop(1, "#FFFFFF");
      } else {
        bodyGrad.addColorStop(0, "#DCECE9");
        bodyGrad.addColorStop(0.5, "#FFFFFF");
        bodyGrad.addColorStop(1, "#F2F8F7");
      }
      const strokeMain = dark ? "#5EEAD4" : "#0F766E";

      traceAirlinerSilhouette();
      ctx.fillStyle = bodyGrad;
      ctx.fill();
      ctx.lineWidth = 1.3;
      ctx.lineJoin = "round";
      ctx.strokeStyle = strokeMain;
      ctx.stroke();

      // 4. 翼下双发涡扇发动机短舱
      ctx.fillStyle = dark ? "#14B8A6" : "#0F766E";
      [-7.2, 7.2].forEach((ey) => {
        ctx.beginPath();
        ctx.roundRect ? ctx.roundRect(-2.6, ey - 1.5, 6.4, 3.0, 1.4) : ctx.rect(-2.6, ey - 1.5, 6.4, 3.0);
        ctx.fill();
      });

      // 5. 驾驶舱弧形风挡玻璃 + 机身垂尾松青涂装线
      ctx.strokeStyle = dark ? "#0F172A" : "#0F3D3A";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(14.5, 0, 2.3, -0.95, 0.95);
      ctx.stroke();

      ctx.strokeStyle = strokeMain;
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      ctx.moveTo(-11.5, 0);
      ctx.lineTo(-19.5, 0);
      ctx.stroke();

      // 6. 翼梢航行微光灯
      const navPulse = 0.5 + 0.5 * Math.sin(t * 0.005);
      ctx.fillStyle = `rgba(217, 119, 6, ${(0.92 * navPulse).toFixed(2)})`;
      ctx.beginPath(); ctx.arc(-6, -19.2, 1.4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = `rgba(16, 185, 129, ${(0.92 * navPulse).toFixed(2)})`;
      ctx.beginPath(); ctx.arc(-6, 19.2, 1.4, 0, Math.PI * 2); ctx.fill();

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
      // 1. 柔和的东方山水等高线背景弧，随鼠标轻微视差呼吸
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

    function drawCartoGrid(dark) {
      // 2. 精密测绘经纬十字点阵 + 鼠标柔和探照点亮（避开中央核心文字区，保持宣纸通透）
      const step = W < 640 ? 64 : 84;
      const cx0 = W * 0.5;
      const cy0 = H * 0.48;
      const clearRx = Math.min(W * 0.34, 340);
      const clearRy = Math.min(H * 0.28, 220);

      // 鼠标柔光光晕（极轻，如宣纸上的晨曦）
      if (spot.alpha > 0.01) {
        const g = ctx.createRadialGradient(spot.x, spot.y, 6, spot.x, spot.y, 240);
        if (dark) {
          g.addColorStop(0, `rgba(45, 212, 191, ${(0.065 * spot.alpha).toFixed(4)})`);
          g.addColorStop(0.55, `rgba(45, 212, 191, ${(0.018 * spot.alpha).toFixed(4)})`);
          g.addColorStop(1, "rgba(45, 212, 191, 0)");
        } else {
          g.addColorStop(0, `rgba(15, 118, 110, ${(0.052 * spot.alpha).toFixed(4)})`);
          g.addColorStop(0.55, `rgba(200, 155, 98, ${(0.022 * spot.alpha).toFixed(4)})`);
          g.addColorStop(1, "rgba(15, 118, 110, 0)");
        }
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(spot.x, spot.y, 240, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.save();
      ctx.lineWidth = 1;
      const ox = (W % step) / 2 + parallaxX * 4;
      const oy = (H % step) / 2 + parallaxY * 3;
      for (let gx = ox; gx < W; gx += step) {
        for (let gy = oy; gy < H; gy += step) {
          // 中央主标题区域自动隐退
          const nx = (gx - cx0) / clearRx;
          const ny = (gy - cy0) / clearRy;
          const centerDist = Math.hypot(nx, ny);
          if (centerDist < 0.85) continue;
          const edgeMask = Math.min(1, (centerDist - 0.85) / 0.55);

          const dSpot = Math.hypot(gx - spot.x, gy - spot.y);
          const lit = spot.alpha * Math.max(0, 1 - dSpot / 230);
          const baseA = (dark ? 0.055 : 0.065) * edgeMask;
          const alpha = baseA + lit * (dark ? 0.28 : 0.24) * edgeMask;
          const arm = 2.6 + lit * 2.4;

          ctx.strokeStyle = lit > 0.12
            ? (dark ? `rgba(94, 234, 212, ${alpha.toFixed(3)})` : `rgba(15, 118, 110, ${alpha.toFixed(3)})`)
            : (dark ? `rgba(226, 232, 240, ${alpha.toFixed(3)})` : `rgba(22, 23, 26, ${alpha.toFixed(3)})`);

          ctx.beginPath();
          ctx.moveTo(gx - arm, gy);
          ctx.lineTo(gx + arm, gy);
          ctx.moveTo(gx, gy - arm);
          ctx.lineTo(gx, gy + arm);
          ctx.stroke();
        }
      }

      // 宽屏左右边界测绘刻度尺
      if (W >= 820) {
        ctx.strokeStyle = dark ? "rgba(255, 255, 255, 0.07)" : "rgba(22, 23, 26, 0.08)";
        ctx.fillStyle = dark ? "rgba(152, 152, 162, 0.30)" : "rgba(110, 115, 125, 0.34)";
        ctx.font = "500 9px ui-monospace, SFMono-Regular, monospace";
        const degs = ["34°N", "32°N", "30°N", "28°N", "26°N"];
        for (let i = 0; i < degs.length; i++) {
          const y = H * (0.20 + i * 0.15);
          ctx.beginPath();
          ctx.moveTo(14, y);
          ctx.lineTo(22, y);
          ctx.moveTo(W - 14, y);
          ctx.lineTo(W - 22, y);
          ctx.stroke();
          ctx.textAlign = "left";
          ctx.fillText(degs[i], 26, y + 3);
        }
      }
      ctx.restore();
    }

    function drawAstrolabe(dark, t) {
      // 3. 中央极细东方经纬星盘环（奢华精密表盘感，慢速逆向微旋）
      const cx = W * 0.5 + parallaxX * 7;
      const cy = H * 0.48 + parallaxY * 5;
      const baseR = Math.min(W, H) * (W < 640 ? 0.38 : 0.34);
      const outerR = baseR * 1.24;

      ctx.save();
      ctx.translate(cx, cy);

      // 外环：极淡虚线圆 + 72 道精密分度线缓慢旋转
      ctx.save();
      ctx.rotate(-t * 0.000035);
      ctx.beginPath();
      ctx.arc(0, 0, outerR, 0, Math.PI * 2);
      ctx.setLineDash([2, 8]);
      ctx.lineWidth = 1;
      ctx.strokeStyle = dark ? "rgba(94, 234, 212, 0.075)" : "rgba(15, 118, 110, 0.085)";
      ctx.stroke();
      ctx.setLineDash([]);

      for (let i = 0; i < 72; i++) {
        const a = (i / 72) * Math.PI * 2;
        const major = i % 6 === 0;
        const r0 = outerR - (major ? 6.5 : 3);
        const r1 = outerR + (major ? 1.5 : 0);
        ctx.strokeStyle = major
          ? (dark ? "rgba(94, 234, 212, 0.16)" : "rgba(15, 118, 110, 0.16)")
          : (dark ? "rgba(255, 255, 255, 0.05)" : "rgba(22, 23, 26, 0.055)");
        ctx.lineWidth = major ? 1.1 : 0.75;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
        ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
        ctx.stroke();
      }
      ctx.restore();

      // 内环：极细实线经纬圆 + 四向菱形星标 + 一颗缓行金砂微星
      ctx.save();
      ctx.rotate(t * 0.000048);
      ctx.beginPath();
      ctx.arc(0, 0, baseR, 0, Math.PI * 2);
      ctx.lineWidth = 0.85;
      ctx.strokeStyle = dark ? "rgba(255, 255, 255, 0.055)" : "rgba(22, 23, 26, 0.06)";
      ctx.stroke();

      // 四向微缩菱形刻度
      ctx.fillStyle = dark ? "rgba(94, 234, 212, 0.28)" : "rgba(15, 118, 110, 0.26)";
      for (let k = 0; k < 4; k++) {
        const a = (k * Math.PI) / 2;
        ctx.save();
        ctx.translate(Math.cos(a) * baseR, Math.sin(a) * baseR);
        ctx.rotate(a + Math.PI / 4);
        ctx.fillRect(-2.1, -2.1, 4.2, 4.2);
        ctx.restore();
      }

      // 缓行鎏金微星
      const starA = t * 0.00022;
      const sx = Math.cos(starA) * outerR;
      const sy = Math.sin(starA) * outerR;
      const sg = ctx.createRadialGradient(sx, sy, 0.5, sx, sy, 9);
      sg.addColorStop(0, dark ? "rgba(226, 194, 143, 0.85)" : "rgba(196, 146, 82, 0.78)");
      sg.addColorStop(1, "rgba(196, 146, 82, 0)");
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(sx, sy, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.restore();
    }

    function drawInkMountains(dark, t) {
      // 4. 青绿千里江山全景层：四重深浅山峦 + 暖金晨雾 + 飞鸟点缀，左右拔高托起中央主标题
      const layers = [
        {
          base: 0.77, amp: 52, freq: 1.15, phase: 0.6, px: 10, py: 4,
          topCol: dark ? "rgba(45, 212, 191, 0.14)" : "rgba(18, 118, 110, 0.14)",
          botCol: dark ? "rgba(17, 17, 19, 0.02)" : "rgba(250, 249, 245, 0.02)",
          ridgeCol: dark ? "rgba(94, 234, 212, 0.28)" : "rgba(15, 118, 110, 0.26)",
        },
        {
          base: 0.83, amp: 44, freq: 1.65, phase: 2.2, px: 19, py: 7,
          topCol: dark ? "rgba(20, 148, 138, 0.18)" : "rgba(38, 102, 98, 0.17)",
          botCol: dark ? "rgba(17, 17, 19, 0.04)" : "rgba(244, 240, 230, 0.06)",
          ridgeCol: dark ? "rgba(226, 194, 143, 0.24)" : "rgba(196, 146, 82, 0.26)",
        },
        {
          base: 0.89, amp: 34, freq: 2.2, phase: 4.1, px: 28, py: 10,
          topCol: dark ? "rgba(15, 118, 110, 0.22)" : "rgba(15, 118, 110, 0.14)",
          botCol: dark ? "rgba(17, 17, 19, 0.15)" : "rgba(250, 249, 245, 0.04)",
          ridgeCol: null,
        },
        {
          base: 0.94, amp: 20, freq: 2.8, phase: 1.3, px: 36, py: 13,
          topCol: dark ? "rgba(226, 194, 143, 0.08)" : "rgba(217, 179, 130, 0.18)",
          botCol: dark ? "rgba(17, 17, 19, 0)" : "rgba(250, 249, 245, 0)",
          ridgeCol: null,
        },
      ];

      ctx.save();
      layers.forEach((ly, idx) => {
        const yBase = H * ly.base + parallaxY * ly.py;
        const shift = parallaxX * ly.px + Math.sin(t * 0.00025 + idx) * 6;
        const grad = ctx.createLinearGradient(0, yBase - ly.amp - 26, 0, H);
        grad.addColorStop(0, ly.topCol);
        grad.addColorStop(0.68, ly.topCol);
        grad.addColorStop(1, ly.botCol);

        const steps = 60;
        const pts = [];
        for (let i = 0; i <= steps; i++) {
          const u = i / steps;
          const x = -40 + u * (W + 80);
          // 左右两侧山峰自然拔高，中间留出开阔山谷给主按钮和「向下探索」
          const flankLift = Math.pow(Math.abs(u - 0.5) * 2, 1.8) * (idx === 0 ? 58 : idx === 1 ? 42 : 24);
          const ridge =
            flankLift +
            Math.sin((u * ly.freq * Math.PI * 2) + ly.phase + shift * 0.003) * ly.amp * 0.56 +
            Math.sin((u * ly.freq * 2.4 * Math.PI * 2) + ly.phase * 1.7) * ly.amp * 0.24;
          pts.push([x, yBase - ridge]);
        }

        ctx.beginPath();
        ctx.moveTo(-40, H + 10);
        for (let i = 0; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
        ctx.lineTo(W + 40, H + 10);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();

        if (ly.ridgeCol) {
          ctx.beginPath();
          for (let i = 0; i < pts.length; i++) {
            if (i === 0) ctx.moveTo(pts[i][0], pts[i][1]);
            else ctx.lineTo(pts[i][0], pts[i][1]);
          }
          ctx.lineWidth = idx === 0 ? 1.35 : 1.05;
          ctx.strokeStyle = ly.ridgeCol;
          ctx.stroke();
        }
      });

      // 几只远空剪影飞鸟（极轻缓掠过左上与右上群峰上方）
      ctx.strokeStyle = dark ? "rgba(226, 232, 240, 0.34)" : "rgba(30, 50, 52, 0.34)";
      ctx.lineWidth = 1.25;
      ctx.lineCap = "round";
      const birds = [
        [0.19, 0.24, 5.5, 0],
        [0.215, 0.225, 4.2, 1.4],
        [0.23, 0.252, 3.6, 2.7],
        [0.78, 0.23, 4.8, 0.9],
        [0.805, 0.215, 3.8, 2.1],
      ];
      birds.forEach(([bx, by, sz, ph]) => {
        const x = bx * W + Math.sin(t * 0.00035 + ph) * 18 + parallaxX * 12;
        const y = by * H + Math.cos(t * 0.0005 + ph) * 6 + parallaxY * 8;
        const flap = Math.sin(t * 0.0055 + ph) * 2.4;
        ctx.beginPath();
        ctx.moveTo(x - sz, y - flap);
        ctx.quadraticCurveTo(x - sz * 0.4, y - sz * 0.65, x, y);
        ctx.quadraticCurveTo(x + sz * 0.4, y - sz * 0.65, x + sz, y - flap);
        ctx.stroke();
      });
      ctx.restore();
    }

    function updateAndDrawMotes(dark, dt, t) {
      // 5. 宣纸浮金 / 松青微尘 + 鼠标轻拂柔波避让
      ctx.save();
      for (let i = 0; i < MOTES.length; i++) {
        const m = MOTES[i];
        // 自然轻柔上浮与横向微摆
        m.y -= m.speed * dt;
        m.x += Math.sin(t * 0.0007 + m.phase) * 9 * dt;

        // 鼠标轻拂避让（柔和丝滑，不弹跳）
        let glow = 0;
        if (spot.alpha > 0.05) {
          const dx = m.x - spot.x;
          const dy = m.y - spot.y;
          const d = Math.hypot(dx, dy);
          if (d < 135 && d > 1) {
            const force = (1 - d / 135) * 42 * dt;
            m.vx += (dx / d) * force;
            m.vy += (dy / d) * force;
            glow = (1 - d / 135) * spot.alpha;
          }
        }
        m.vx *= Math.pow(0.90, dt * 60);
        m.vy *= Math.pow(0.90, dt * 60);
        m.x += m.vx * dt;
        m.y += m.vy * dt;

        if (m.y < -16) { m.y = H + 16; m.x = ((m.x % W) + W) % W; }
        if (m.x < -16) m.x = W + 16;
        if (m.x > W + 16) m.x = -16;

        const breath = 0.55 + 0.45 * Math.sin(t * 0.0018 + m.phase);
        const alpha = (0.14 + breath * 0.24 + glow * 0.35);
        const r = m.r + glow * 0.9;
        ctx.fillStyle = m.gold
          ? (dark ? `rgba(226, 194, 143, ${alpha.toFixed(3)})` : `rgba(196, 146, 82, ${alpha.toFixed(3)})`)
          : (dark ? `rgba(94, 234, 212, ${alpha.toFixed(3)})` : `rgba(15, 118, 110, ${alpha.toFixed(3)})`);
        ctx.beginPath();
        ctx.arc(m.x, m.y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    function updateAndDrawJetFx(dark, dt) {
      // 1. 倾斜音爆气浪双环
      if (sonicRings.length) {
        ctx.save();
        for (let i = sonicRings.length - 1; i >= 0; i--) {
          const sr = sonicRings[i];
          sr.age += dt;
          if (sr.age >= sr.dur) { sonicRings.splice(i, 1); continue; }
          const p = sr.age / sr.dur;
          const ease = 1 - Math.pow(1 - p, 3);
          ctx.save();
          ctx.translate(sr.x, sr.y);
          ctx.rotate(sr.angle);
          ctx.strokeStyle = dark
            ? `rgba(94, 234, 212, ${((1 - p) * 0.65).toFixed(3)})`
            : `rgba(15, 118, 110, ${((1 - p) * 0.55).toFixed(3)})`;
          ctx.lineWidth = 2.2 * (1 - p * 0.6);
          ctx.beginPath();
          ctx.ellipse(0, 0, 10 + ease * 28, 20 + ease * 62, 0, 0, Math.PI * 2);
          ctx.stroke();

          ctx.strokeStyle = dark
            ? `rgba(232, 194, 132, ${((1 - p) * 0.45).toFixed(3)})`
            : `rgba(217, 119, 6, ${((1 - p) * 0.40).toFixed(3)})`;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.ellipse(-6 * ease, 0, 6 + ease * 18, 12 + ease * 42, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
        ctx.restore();
      }

      // 2. 双发喷出的蓬松气团与鎏金微火花
      if (jetPuffs.length) {
        ctx.save();
        for (let i = jetPuffs.length - 1; i >= 0; i--) {
          const pf = jetPuffs[i];
          pf.age += dt;
          if (pf.age >= pf.dur) { jetPuffs.splice(i, 1); continue; }
          const p = pf.age / pf.dur;
          pf.vx *= Math.pow(0.92, dt * 60);
          pf.vy *= Math.pow(0.92, dt * 60);
          pf.x += pf.vx * dt;
          pf.y += pf.vy * dt;
          const curR = pf.r + pf.grow * p;
          const alpha = Math.pow(1 - p, 1.5);
          if (pf.spark) {
            ctx.fillStyle = dark
              ? `rgba(251, 191, 36, ${(0.9 * alpha).toFixed(3)})`
              : `rgba(217, 119, 6, ${(0.85 * alpha).toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(pf.x, pf.y, curR, 0, Math.PI * 2);
            ctx.fill();
          } else {
            const g = ctx.createRadialGradient(pf.x, pf.y, 0.5, pf.x, pf.y, curR);
            if (dark) {
              g.addColorStop(0, `rgba(241, 245, 249, ${(0.42 * alpha).toFixed(3)})`);
              g.addColorStop(0.55, `rgba(94, 234, 212, ${(0.22 * alpha).toFixed(3)})`);
              g.addColorStop(1, "rgba(94, 234, 212, 0)");
            } else {
              g.addColorStop(0, `rgba(255, 255, 255, ${(0.78 * alpha).toFixed(3)})`);
              g.addColorStop(0.55, `rgba(15, 118, 110, ${(0.22 * alpha).toFixed(3)})`);
              g.addColorStop(1, "rgba(15, 118, 110, 0)");
            }
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(pf.x, pf.y, curR, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();
      }

      // 3. 客机上方轻盈浮现的彩蛋短语
      if (planeToasts.length) {
        ctx.save();
        ctx.font = "600 12px -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif";
        ctx.textAlign = "center";
        for (let i = planeToasts.length - 1; i >= 0; i--) {
          const tb = planeToasts[i];
          tb.age += dt;
          if (tb.age >= tb.dur) { planeToasts.splice(i, 1); continue; }
          const p = tb.age / tb.dur;
          const alpha = p < 0.18 ? (p / 0.18) : Math.pow(1 - (p - 0.18) / 0.82, 1.3);
          const ty = tb.y - p * 34;
          const tw = ctx.measureText(tb.text).width + 20;
          ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
          ctx.fillStyle = dark ? "rgba(24, 24, 28, 0.86)" : "rgba(255, 254, 250, 0.92)";
          ctx.strokeStyle = dark ? "rgba(94, 234, 212, 0.45)" : "rgba(15, 118, 110, 0.32)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          if (ctx.roundRect) ctx.roundRect(tb.x - tw / 2, ty - 13, tw, 24, 12);
          else ctx.rect(tb.x - tw / 2, ty - 13, tw, 24);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = dark ? "#5EEAD4" : "#0F766E";
          ctx.fillText(tb.text, tb.x, ty + 3);
        }
        ctx.restore();
      }
    }

    function drawBgRipples(dark, dt) {
      if (!bgRipples.length) return;
      ctx.save();
      for (let i = bgRipples.length - 1; i >= 0; i--) {
        const rp = bgRipples[i];
        rp.age += dt;
        if (rp.age >= rp.dur) { bgRipples.splice(i, 1); continue; }
        const p = rp.age / rp.dur;
        const ease = 1 - Math.pow(1 - p, 3);
        const a1 = (1 - p) * (dark ? 0.24 : 0.20);
        ctx.strokeStyle = dark ? `rgba(94, 234, 212, ${a1.toFixed(3)})` : `rgba(15, 118, 110, ${a1.toFixed(3)})`;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, 12 + ease * 118, 0, Math.PI * 2);
        ctx.stroke();

        if (p > 0.12) {
          const p2 = (p - 0.12) / 0.88;
          const ease2 = 1 - Math.pow(1 - p2, 3);
          const a2 = (1 - p2) * (dark ? 0.14 : 0.12);
          ctx.strokeStyle = dark ? `rgba(226, 194, 143, ${a2.toFixed(3)})` : `rgba(196, 146, 82, ${a2.toFixed(3)})`;
          ctx.setLineDash([3, 5]);
          ctx.beginPath();
          ctx.arc(rp.x, rp.y, 8 + ease2 * 86, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
      ctx.restore();
    }

    function drawCornerTelemetry(dark, t) {
      // 6. 边角极简实时经纬仪（仅宽屏，克制精致的旗舰仪器感）
      if (W < 820) return;
      const nx = Math.max(0, Math.min(1, (pointer.active ? pointer.x : plane.x) / W));
      const ny = Math.max(0, Math.min(1, (pointer.active ? pointer.y : plane.y) / H));
      // 映射到中国热门旅行经纬度区间（27°N–34°N, 102°E–123°E）
      const lat = (34.2 - ny * 7.4).toFixed(2);
      const lng = (102.4 + nx * 20.6).toFixed(2);

      ctx.save();
      const y = H - 22;
      const pulse = 0.55 + 0.45 * Math.sin(t * 0.003);
      ctx.fillStyle = dark ? `rgba(94, 234, 212, ${pulse.toFixed(2)})` : `rgba(15, 118, 110, ${pulse.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(32, y - 3.5, 2.4, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = "500 10px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.fillStyle = dark ? "rgba(152, 152, 162, 0.44)" : "rgba(110, 115, 125, 0.48)";
      ctx.textAlign = "left";
      ctx.fillText(`${lat}° N  ·  ${lng}° E`, 42, y);

      ctx.textAlign = "right";
      ctx.fillText("CRUISE  ·  成都 ↗ 杭州 ↗ 上海 ↗ 重庆 ↗ 长沙", W - 32, y);
      ctx.restore();
    }

    let rafId = 0;
    let lastTime = performance.now();

    function frame(now) {
      const dt = Math.min(0.05, Math.max(0.004, (now - lastTime) / 1000));
      const dtf = dt * 60;
      lastTime = now;
      const dark = isDark();

      // 视差：仅轻微跟随鼠标位置（鼠标不在首屏时缓缓回正），不再牵引纸飞机
      const ptx = pointer.active ? (pointer.x / W - 0.5) * 2 : 0;
      const pty = pointer.active ? (pointer.y / H - 0.5) * 2 : 0;
      parallaxX += (ptx - parallaxX) * (1 - Math.pow(0.96, dtf));
      parallaxY += (pty - parallaxY) * (1 - Math.pow(0.96, dtf));

      // 客机沿固定航路巡航（点击触发加力喷气时最高 3.2× 丝滑冲刺，随后柔缓回落至匀速）
      if (plane.boost > 0) {
        plane.boost = Math.max(0, plane.boost - dt * 0.56);
        puffAccum += dt * (28 + plane.boost * 34);
        while (puffAccum >= 1) {
          spawnEngineExhaust(false);
          puffAccum -= 1;
        }
      } else {
        puffAccum = 0;
      }
      if (plane.wiggle > 0) {
        plane.wiggle = Math.max(0, plane.wiggle - dt * 1.15);
      }

      const boostMult = 1 + plane.boost * plane.boost * 2.25;
      plane.s += FLIGHT_SPEED * boostMult * dt;
      const offX = parallaxX * 14;
      const offY = parallaxY * 10;
      const p0 = routeAt(plane.s);
      plane.x = p0.x + offX;
      plane.y = p0.y + offY;

      // 鼠标悬停靠近客机检测（同步联动罗盘光标放大提示可点）
      const dCursorPlane = pointer.active ? Math.hypot(pointer.x - plane.x, pointer.y - plane.y) : 9999;
      const overPlane = dCursorPlane <= 54;
      plane.hover += ((overPlane ? 1 : 0) - plane.hover) * (1 - Math.pow(0.84, dtf));
      window.__lpPlaneHover = overPlane;

      const pf = routeAt(plane.s + 14);
      const pb = routeAt(plane.s - 14);
      const tangent = Math.atan2(pf.y - pb.y, pf.x - pb.x);
      let dAng = tangent - plane.angle;
      while (dAng > Math.PI) dAng -= Math.PI * 2;
      while (dAng < -Math.PI) dAng += Math.PI * 2;
      plane.angle += dAng * (1 - Math.pow(0.82, dtf));

      // 压坡：根据前后切线夹角（曲率）轻柔倾斜机身
      const pf2 = routeAt(plane.s + 46);
      const pb2 = routeAt(plane.s - 4);
      const aheadAng = Math.atan2(pf2.y - p0.y, pf2.x - p0.x);
      const backAng = Math.atan2(p0.y - pb2.y, p0.x - pb2.x);
      let curve = aheadAng - backAng;
      while (curve > Math.PI) curve -= Math.PI * 2;
      while (curve < -Math.PI) curve += Math.PI * 2;
      plane.bank += (Math.max(-1, Math.min(1, curve * 3.2)) - plane.bank) * (1 - Math.pow(0.9, dtf));

      // 鼠标探照灯平滑追踪（离开首屏时柔和淡出）
      const spotTargetX = pointer.active ? pointer.x : W * 0.5;
      const spotTargetY = pointer.active ? pointer.y : H * 0.48;
      spot.x += (spotTargetX - spot.x) * (1 - Math.pow(0.84, dtf));
      spot.y += (spotTargetY - spot.y) * (1 - Math.pow(0.84, dtf));
      spot.alpha += ((pointer.active ? 1 : 0) - spot.alpha) * (1 - Math.pow(0.90, dtf));

      // 开始绘制（由远及近分层叠加，保持中央主标题绝对通透）
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);

      drawInkMountains(dark, now);
      drawCartoGrid(dark);
      drawContourBackdrop(dark, now);
      drawAstrolabe(dark, now);
      updateAndDrawMotes(dark, dt, now);
      drawBgRipples(dark, dt);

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
        cl.reveal += (targetReveal - cl.reveal) * 0.08 * dtf;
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
        // 绘制城市锚点 + 飞机掠过 / 鼠标靠近时的磁吸连线、涟漪与手绘地标建筑实时浮现
        WAYPOINTS.forEach((wp) => {
          const pos = getWaypointPos(wp);
          const dPlane = Math.hypot(plane.x - pos.x, plane.y - pos.y);
          const dMouse = pointer.active ? Math.hypot(pointer.x - pos.x, pointer.y - pos.y) : 9999;
          const d = Math.min(dPlane, dMouse);
          const near = d < 175;
          const targetGlow = near ? Math.max(0.32, 1 - d / 175) : 0;
          wp.glow += (targetGlow - wp.glow) * 0.12 * dtf;

          // 同步更新该城市专属手绘地标建筑 SVG 位置（用 CSS 变量走 GPU translate3d 合成，零回流不卡顿）
          if (wp.el) {
            const tx = Math.round(pos.x + 28);
            const ty = Math.round(pos.y - 6);
            if (wp._tx !== tx || wp._ty !== ty) {
              wp._tx = tx;
              wp._ty = ty;
              wp.el.style.setProperty("--lx", `${tx}px`);
              wp.el.style.setProperty("--ly", `${ty}px`);
            }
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
          ctx.arc(pos.x, pos.y, 4 + wp.glow * 2.6, 0, Math.PI * 2);
          ctx.fillStyle = wp.glow > 0.1
            ? (dark ? "#5EEAD4" : "#0F766E")
            : (dark ? "rgba(94, 234, 212, 0.52)" : "rgba(15, 118, 110, 0.48)");
          ctx.fill();

          // 城市名与经纬度标注
          ctx.save();
          ctx.font = "600 13px -apple-system, 'PingFang SC', sans-serif";
          ctx.fillStyle = dark
            ? `rgba(244, 244, 245, ${0.58 + wp.glow * 0.40})`
            : `rgba(22, 23, 26, ${0.58 + wp.glow * 0.40})`;
          const label = wp.glow > 0.2 ? `${wp.name} · ${wp.tag}` : wp.name;
          ctx.fillText(label, pos.x + 12, pos.y + 4);

          ctx.font = "500 10px ui-monospace, SFMono-Regular, monospace";
          ctx.fillStyle = dark
            ? `rgba(152, 152, 162, ${0.42 + wp.glow * 0.42})`
            : `rgba(100, 110, 122, ${0.46 + wp.glow * 0.40})`;
          ctx.fillText(wp.coord, pos.x + 12, pos.y + 19);
          ctx.restore();
        });
      }

      // 固定航路底纹：清晰雅致的环线点线，让「巡航航路」一目了然
      ctx.save();
      ctx.translate(parallaxX * 14, parallaxY * 10);
      ctx.setLineDash([3, 8]);
      ctx.lineCap = "round";
      ctx.lineWidth = 1.35;
      ctx.strokeStyle = dark ? "rgba(94, 234, 212, 0.22)" : "rgba(15, 118, 110, 0.22)";
      ctx.beginPath();
      for (let i = 0; i < routePts.length; i++) {
        const p = routePts[i];
        if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.restore();

      // 绘制手绘墨青虚线尾迹：按航路绝对弧长定相位，清晰渐隐，绝不闪烁
      ctx.save();
      ctx.translate(parallaxX * 14, parallaxY * 10);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      const tailEnd = plane.s - 28;
      const tailStart = tailEnd - TRAIL_LEN;
      let ds = Math.floor(tailStart / DASH_PERIOD) * DASH_PERIOD;
      for (; ds < tailEnd; ds += DASH_PERIOD) {
        const a0 = Math.max(ds, tailStart);
        const a1 = Math.min(ds + DASH_ON, tailEnd);
        if (a1 - a0 < 1.5) continue;
        const mid = (a0 + a1) / 2;
        const fade = Math.pow(Math.max(0, 1 - (tailEnd - mid) / TRAIL_LEN), 1.35);
        ctx.strokeStyle = dark
          ? `rgba(94, 234, 212, ${(0.82 * fade).toFixed(3)})`
          : `rgba(15, 118, 110, ${(0.76 * fade).toFixed(3)})`;
        ctx.lineWidth = 1.4 + fade * 1.4;
        ctx.beginPath();
        let q = routeAt(a0);
        ctx.moveTo(q.x, q.y);
        const steps = Math.max(2, Math.ceil((a1 - a0) / 3));
        for (let k = 1; k <= steps; k++) {
          q = routeAt(a0 + ((a1 - a0) * k) / steps);
          ctx.lineTo(q.x, q.y);
        }
        ctx.stroke();
      }
      ctx.restore();

      // 沿航路点缀的手绘山峰、松林、翠竹、热气球、灯塔、古亭、拱桥与帆影（客机掠过柔和亮起）
      drawRouteVignettes(dark, now, dtf);

      // 双发喷气云团、音爆气浪与点击彩蛋短语
      updateAndDrawJetFx(dark, dt);

      // 绘制高定现代航空客机（双发喷焰 + 航行微灯 + 悬停光环 + 转弯压坡与穿云透雾感）
      drawAirliner(plane.x, plane.y, plane.angle, plane.bank, plane.boost, plane.wiggle, plane.hover, dark, mistOverlap, now);

      // 前景云雾轻纱层（盖在纸飞机上，营造真正穿梭于手绘云雾之间的朦胧纵深感）
      cloudStates.forEach((c) => {
        if (c.reveal > 0.25) {
          drawHandCloud(c.cx, c.cy, c.scale * 1.04, c.reveal, dark, true);
        }
      });

      // 边角极简实时经纬仪
      drawCornerTelemetry(dark, now);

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

  /* ---------- 7. 自定义「罗盘墨点」光标（仅鼠标设备；触屏 / 文档页保持原生） ---------- */
  (function initCursor() {
    const fine = window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    if (!fine) return;

    const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const dot = document.createElement("div");
    dot.className = "lp-cursor-dot";
    dot.setAttribute("aria-hidden", "true");

    const ring = document.createElement("div");
    ring.className = "lp-cursor-ring";
    ring.setAttribute("aria-hidden", "true");
    ring.innerHTML =
      '<div class="lp-cursor-body">' +
        '<svg viewBox="0 0 48 48" width="44" height="44" fill="none">' +
          '<circle class="lp-cur-circle" cx="24" cy="24" r="17"/>' +
          '<path class="lp-cur-tick" d="M24 3v5M24 40v5M3 24h5M40 24h5"/>' +
        "</svg>" +
        '<div class="lp-cursor-needle"><span></span></div>' +
      "</div>";

    document.body.appendChild(ring);
    document.body.appendChild(dot);
    document.documentElement.classList.add("lp-cursor-on");

    const body = ring.firstChild;
    const needle = ring.querySelector(".lp-cursor-needle");

    let tx = -200;
    let ty = -200;
    let rx = -200;
    let ry = -200;
    let heading = -45;     // 罗盘指针朝向（度）
    let shown = false;
    let raf = 0;

    const LINK_SEL = 'a, button, [role="button"], .lp-char, .lp-pill-main, .lp-mode-card, label, input, textarea, select';

    function place() {
      dot.style.transform = `translate3d(${tx}px, ${ty}px, 0) translate(-50%, -50%)`;
      ring.style.transform = `translate3d(${rx}px, ${ry}px, 0) translate(-50%, -50%)`;
    }

    function loop() {
      const dx = tx - rx;
      const dy = ty - ry;
      const ease = reduce ? 1 : 0.2;
      rx += dx * ease;
      ry += dy * ease;

      // 罗盘指针：随移动方向平滑转向（移动足够快时才更新朝向）
      if (Math.hypot(dx, dy) > 3.2) {
        const target = Math.atan2(dy, dx) * 180 / Math.PI;
        let diff = target - heading;
        while (diff > 180) diff -= 360;
        while (diff < -180) diff += 360;
        heading += diff * 0.16;
        needle.style.transform = `rotate(${heading.toFixed(1)}deg)`;
      }

      place();
      if (Math.hypot(tx - rx, ty - ry) > 0.15) {
        raf = requestAnimationFrame(loop);
      } else {
        raf = 0;
      }
    }

    function kick() {
      if (!raf) raf = requestAnimationFrame(loop);
    }

    function show() {
      if (shown) return;
      shown = true;
      dot.classList.add("is-on");
      ring.classList.add("is-on");
    }

    function hide() {
      shown = false;
      dot.classList.remove("is-on");
      ring.classList.remove("is-on");
    }

    window.addEventListener("pointermove", (ev) => {
      if (ev.pointerType === "touch") return;
      tx = ev.clientX;
      ty = ev.clientY;
      if (!shown) {
        rx = tx;
        ry = ty;
        show();
        place();
      }
      dot.style.transform = `translate3d(${tx}px, ${ty}px, 0) translate(-50%, -50%)`;
      const t = ev.target;
      const link = !!(t && t.closest && t.closest(LINK_SEL)) || !!window.__lpPlaneHover;
      ring.classList.toggle("is-link", link);
      dot.classList.toggle("is-link", link);
      kick();
    }, { passive: true });

    document.documentElement.addEventListener("mouseleave", hide);
    document.documentElement.addEventListener("mouseenter", () => { if (tx > -100) show(); });
    window.addEventListener("blur", hide);

    window.addEventListener("pointerdown", (ev) => {
      if (ev.pointerType === "touch") return;
      ring.classList.add("is-down");
      dot.classList.add("is-down");
      // 点击墨晕涟漪：两圈由内向外晕开
      for (let i = 0; i < 2; i++) {
        const rp = document.createElement("div");
        rp.className = "lp-cursor-ripple";
        rp.style.left = `${ev.clientX}px`;
        rp.style.top = `${ev.clientY}px`;
        rp.style.animationDelay = `${i * 0.1}s`;
        document.body.appendChild(rp);
        rp.addEventListener("animationend", () => rp.remove());
      }
    });
    window.addEventListener("pointerup", () => {
      ring.classList.remove("is-down");
      dot.classList.remove("is-down");
    });
  })();
})();
