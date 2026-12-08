/*
 * One Line — image -> weighted points -> approximate TSP -> one animated stroke.
 * No dependencies, no build step. All coordinates stay in source-image space;
 * the canvas is scaled once for crisp rendering.
 */
(function () {
  'use strict';

  const TSP = window.TSP;
  const canvas = document.getElementById('canvas');
  const ctx = canvas.getContext('2d');
  const $ = (id) => document.getElementById(id);

  // ── small utilities ──────────────────────────────────────────
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const int = (v) => v.toLocaleString('en-US');
  const raf = (fn) => requestAnimationFrame(fn);

  // ── state ────────────────────────────────────────────────────
  const state = {
    sourceId: 'portrait',
    method: 'contour',
    levels: 10,
    sourceCanvas: null,
    customCanvas: null,
    token: 0,
    seed: 1234,
    density: 7000,
    balance: 0.85,
    ghost: false,
    animate: true,
    // solved data
    w: 0,
    h: 0,
    scale: 2,
    xs: null,
    ys: null,
    order: null,
    segs: null,
    total: 0,
    improvement: 0,
    solveMs: 0,
    pointCount: 0,
    jumps: 0,
    travelFlags: null,
    contours: 0,
    // animation
    animating: false,
    rafId: 0,
    animStart: 0,
    duration: 5000,
    drawnLen: 0,
    cursor: 0,
    segProgress: 0,
    penX: 0,
    penY: 0,
    finished: false,
  };

  // ── seeded procedural subjects ───────────────────────────────
  function renderSunflower(size) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    const rand = mulberry32(20261208);
    const cx = size / 2;
    const cy = size / 2;

    g.fillStyle = '#06070a';
    g.fillRect(0, 0, size, size);

    const halo = g.createRadialGradient(cx, cy, size * 0.02, cx, cy, size * 0.52);
    halo.addColorStop(0, 'rgba(96, 72, 38, 0.85)');
    halo.addColorStop(0.35, 'rgba(48, 36, 22, 0.55)');
    halo.addColorStop(0.75, 'rgba(14, 12, 11, 0.25)');
    halo.addColorStop(1, 'rgba(5, 6, 9, 0)');
    g.fillStyle = halo;
    g.fillRect(0, 0, size, size);

    // phyllotaxis: the golden angle packs the florets.
    const n = 1100;
    const golden = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < n; i++) {
      const f = i / n;
      const r = size * 0.455 * Math.sqrt(f);
      const a = i * golden + 0.4;
      const x = cx + r * Math.cos(a);
      const y = cy + r * Math.sin(a);
      const dot = (0.9 + 2.4 * (1 - f)) * (0.8 + rand() * 0.4);
      const warm = 38 + 12 * (1 - f);
      g.beginPath();
      g.fillStyle = `hsla(${warm}, 58%, ${20 + 20 * (1 - f)}%, 0.55)`;
      g.arc(x, y, dot * 2.1, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.fillStyle = `hsla(${warm}, 62%, ${56 + 12 * (1 - f)}%, ${0.55 + 0.4 * rand()})`;
      g.arc(x, y, dot, 0, Math.PI * 2);
      g.fill();
    }

    // a few seed threads at the rim for the line to catch
    g.strokeStyle = 'rgba(214, 184, 125, 0.28)';
    g.lineWidth = 1;
    for (let i = 0; i < 260; i++) {
      const f = 0.7 + rand() * 0.3;
      const r = size * 0.455 * Math.sqrt(f);
      const a = rand() * Math.PI * 2;
      const x = cx + r * Math.cos(a);
      const y = cy + r * Math.sin(a);
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(a) * 4, y + Math.sin(a) * 4);
      g.stroke();
    }
    return c;
  }

  function ridge(rand, base, amp, steps) {
    const pts = [];
    let y = base + (rand() - 0.5) * amp * 0.3;
    for (let i = 0; i <= steps; i++) {
      const x = i / steps;
      y += (rand() - 0.5) * amp * 0.55;
      y = clamp(y, base - amp, base + amp * 0.35);
      // sharpen a few peaks
      if (rand() > 0.86) y -= rand() * amp * 0.9;
      pts.push([x, y]);
    }
    return pts;
  }

  function renderMountains(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    const rand = mulberry32(71417);

    const sky = g.createLinearGradient(0, 0, 0, h * 0.78);
    sky.addColorStop(0, '#070b18');
    sky.addColorStop(0.45, '#0e1b2d');
    sky.addColorStop(0.78, '#1b3345');
    sky.addColorStop(1, '#2a4550');
    g.fillStyle = sky;
    g.fillRect(0, 0, w, h);

    // stars
    for (let i = 0; i < 150; i++) {
      const x = rand() * w;
      const y = rand() * h * 0.62;
      const r = rand() < 0.85 ? 0.6 : 1.4;
      g.beginPath();
      g.fillStyle = `rgba(235, 226, 200, ${0.15 + rand() * 0.7})`;
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }

    // moon
    const mx = w * 0.73;
    const my = h * 0.22;
    const mr = h * 0.105;
    const glow = g.createRadialGradient(mx, my, mr * 0.6, mx, my, mr * 3.2);
    glow.addColorStop(0, 'rgba(232, 224, 198, 0.24)');
    glow.addColorStop(1, 'rgba(232, 224, 198, 0)');
    g.fillStyle = glow;
    g.beginPath();
    g.arc(mx, my, mr * 3.2, 0, Math.PI * 2);
    g.fill();

    g.beginPath();
    g.fillStyle = '#e6dfc8';
    g.arc(mx, my, mr, 0, Math.PI * 2);
    g.fill();
    const craters = [[-0.28, -0.18, 0.22], [0.24, 0.05, 0.16], [-0.05, 0.32, 0.12], [0.34, -0.3, 0.1], [-0.42, 0.24, 0.08]];
    g.fillStyle = 'rgba(160, 152, 132, 0.65)';
    for (const [dx, dy, cr] of craters) {
      g.beginPath();
      g.arc(mx + dx * mr, my + dy * mr, cr * mr, 0, Math.PI * 2);
      g.fill();
    }

    // mountain layers, far to near
    const layers = [
      { base: h * 0.55, amp: h * 0.14, color: '#16242c' },
      { base: h * 0.63, amp: h * 0.16, color: '#0e1920' },
      { base: h * 0.72, amp: h * 0.18, color: '#081016' },
    ];
    for (const layer of layers) {
      const pts = ridge(rand, layer.base, layer.amp, 26);
      g.beginPath();
      g.moveTo(0, h);
      for (const [x, y] of pts) g.lineTo(x * w, y);
      g.lineTo(w, h);
      g.closePath();
      g.fillStyle = layer.color;
      g.fill();

      // rim light along the ridge
      g.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const x = pts[i][0] * w;
        const y = pts[i][1];
        if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.strokeStyle = 'rgba(150, 178, 190, 0.18)';
      g.lineWidth = 1;
      g.stroke();
    }

    // water
    const water = g.createLinearGradient(0, h * 0.72, 0, h);
    water.addColorStop(0, '#0a141c');
    water.addColorStop(1, '#05090d');
    g.fillStyle = water;
    g.fillRect(0, h * 0.72, w, h * 0.28);

    // moon reflection
    const rx = mx;
    const ry = h * 0.84;
    const refl = g.createRadialGradient(rx, ry, 0, rx, ry, mr * 2.4);
    refl.addColorStop(0, 'rgba(226, 216, 185, 0.4)');
    refl.addColorStop(1, 'rgba(226, 216, 185, 0)');
    g.fillStyle = refl;
    g.save();
    g.translate(0, ry);
    g.scale(1, 0.3);
    g.beginPath();
    g.arc(rx, 0, mr * 2.4, 0, Math.PI * 2);
    g.fill();
    g.restore();

    // shimmer
    g.strokeStyle = 'rgba(214, 219, 208, 0.22)';
    for (let i = 0; i < 46; i++) {
      const y = h * 0.74 + rand() * h * 0.25;
      const x = rx + (rand() - 0.5) * mr * 4.5;
      const len = 3 + rand() * 26 * (1 - (y - h * 0.72) / (h * 0.28));
      g.lineWidth = 0.6 + rand() * 1.2;
      g.beginPath();
      g.moveTo(x - len / 2, y);
      g.lineTo(x + len / 2, y);
      g.stroke();
    }

    // a small lit cabin on the near shore
    const bx = w * 0.2;
    const by = h * 0.745;
    g.fillStyle = '#05090d';
    g.fillRect(bx, by, 16, 11);
    g.beginPath();
    g.moveTo(bx - 3, by);
    g.lineTo(bx + 8, by - 8);
    g.lineTo(bx + 19, by);
    g.closePath();
    g.fill();
    g.fillStyle = 'rgba(247, 196, 108, 0.95)';
    g.fillRect(bx + 4, by + 3, 4, 4);
    g.fillStyle = 'rgba(247, 196, 108, 0.16)';
    g.beginPath();
    g.arc(bx + 6, by + 5, 16, 0, Math.PI * 2);
    g.fill();

    return c;
  }

  // ── source loading ───────────────────────────────────────────
  const sourceCanvases = Object.create(null);

  function loadPortrait() {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 560 / img.naturalWidth);
        const c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * scale);
        c.height = Math.round(img.naturalHeight * scale);
        const g = c.getContext('2d');
        g.drawImage(img, 0, 0, c.width, c.height);
        resolve(c);
      };
      img.onerror = () => reject(new Error('portrait failed to load'));
      img.src = window.PORTRAIT_DATA;
    });
  }

  function loadSource(id) {
    if (sourceCanvases[id]) return Promise.resolve(sourceCanvases[id]);
    let promise;
    if (id === 'portrait') promise = loadPortrait();
    else if (id === 'sunflower') promise = Promise.resolve(renderSunflower(620));
    else if (id === 'mountains') promise = Promise.resolve(renderMountains(760, 500));
    else if (id === 'custom') promise = Promise.resolve(state.customCanvas);
    else promise = loadPortrait();
    return promise.then((c) => {
      if (c) sourceCanvases[id] = c;
      return c;
    });
  }

  // ── image fields: luminance + Sobel edges ───────────────────
  function readFields(src) {
    const w = src.width;
    const h = src.height;
    const g = src.getContext('2d', { willReadFrequently: true });
    const data = g.getImageData(0, 0, w, h).data;
    const n = w * h;
    const lum = new Float32Array(n);
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      lum[i] = (0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]) / 255;
    }

    // cheap 3x3 box blur, separable, to keep Sobel from firing on noise
    const blur = new Float32Array(n);
    const tmp = new Float32Array(n);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const a = lum[i];
        const b = x > 0 ? lum[i - 1] : a;
        const c = x < w - 1 ? lum[i + 1] : a;
        tmp[i] = (a + b + c) / 3;
      }
    }
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const a = tmp[i];
        const b = y > 0 ? tmp[i - w] : a;
        const c = y < h - 1 ? tmp[i + w] : a;
        blur[i] = (a + b + c) / 3;
      }
    }

    const edgeRaw = new Float32Array(n);
    let maxE = 1e-6;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const gx =
          -blur[i - w - 1] - 2 * blur[i - 1] - blur[i + w - 1] +
          blur[i - w + 1] + 2 * blur[i + 1] + blur[i + w + 1];
        const gy =
          -blur[i - w - 1] - 2 * blur[i - w] - blur[i - w + 1] +
          blur[i + w - 1] + 2 * blur[i + w] + blur[i + w + 1];
        const e = Math.sqrt(gx * gx + gy * gy);
        edgeRaw[i] = e;
        if (e > maxE) maxE = e;
      }
    }

    const edge = new Float32Array(n);
    const inv = 1 / maxE;
    for (let i = 0; i < n; i++) {
      edge[i] = Math.pow(clamp(edgeRaw[i] * inv, 0, 1), 0.72);
    }
    // kill the artificial frame at the border
    const m = 2;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (x < m || y < m || x >= w - m || y >= h - m) edge[y * w + x] = 0;
      }
    }
    return { w, h, lum, edge };
  }

  // ── weighted sampling ────────────────────────────────────────
  function samplePoints(fields, target, edgeWeight, seed) {
    const { w, h, lum, edge } = fields;
    const rand = mulberry32(seed);
    const candidates = Math.round(target * 14);
    const spacing = Math.sqrt((w * h) / candidates);
    const nx = Math.max(1, Math.round(w / spacing));
    const ny = Math.max(1, Math.round(h / spacing));
    const sx = w / nx;
    const sy = h / ny;
    const shade = 1 - edgeWeight;

    const picks = [];
    for (let gy = 0; gy < ny; gy++) {
      for (let gx = 0; gx < nx; gx++) {
        const x = clamp((gx + rand()) * sx, 1, w - 2);
        const y = clamp((gy + rand()) * sy, 1, h - 2);
        const i = (y | 0) * w + (x | 0);
        const e = edge[i];
        const l = lum[i];
        // Light ink on dark paper: luminous regions attract the stroke,
        // edges sharpen the structure. (Darkness-weighted stippling would
        // flood the near-black background and hide the subject.)
        let score = edgeWeight * e + shade * Math.pow(l, 1.1) * 0.95;
        // A small floor keeps a sparse tonal field rather than a hard
        // binary threshold; otherwise smooth areas would be empty.
        score = Math.max(score, 0.004);
        const key = Math.pow(rand(), 1 / score);
        picks.push(x, y, key);
      }
    }

    const count = picks.length / 3;
    const idx = new Array(count);
    for (let i = 0; i < count; i++) idx[i] = i;
    idx.sort((a, b) => picks[b * 3 + 2] - picks[a * 3 + 2]);
    const keep = Math.min(target, count);
    const xs = new Float64Array(keep);
    const ys = new Float64Array(keep);
    for (let i = 0; i < keep; i++) {
      const j = idx[i];
      xs[i] = picks[j * 3];
      ys[i] = picks[j * 3 + 1];
    }
    return { xs, ys };
  }

  // ── canvas setup / paper ────────────────────────────────────
  function setupCanvas(w, h) {
    state.w = w;
    state.h = h;
    state.scale = Math.min(2, 1500 / w);
    canvas.width = Math.round(w * state.scale);
    canvas.height = Math.round(h * state.scale);
    canvas.style.aspectRatio = w + ' / ' + h;
    ctx.setTransform(state.scale, 0, 0, state.scale, 0, 0);
  }

  function paintPaper() {
    const cw = canvas.width;
    const ch = canvas.height;
    const { w, h } = state;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    const bg = ctx.createLinearGradient(0, 0, cw * 0.7, ch);
    bg.addColorStop(0, '#0a0c11');
    bg.addColorStop(0.55, '#080a0e');
    bg.addColorStop(1, '#06070a');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, cw, ch);

    const vig = ctx.createRadialGradient(cw * 0.5, ch * 0.44, 0, cw * 0.5, ch * 0.5, Math.max(cw, ch) * 0.72);
    vig.addColorStop(0, 'rgba(90, 78, 56, 0.055)');
    vig.addColorStop(0.55, 'rgba(20, 20, 22, 0.02)');
    vig.addColorStop(1, 'rgba(0, 0, 0, 0.34)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, cw, ch);

    // paper grain, deterministic so a replay looks identical
    const rand = mulberry32(4242);
    const grains = Math.round((cw * ch) / 2600);
    for (let i = 0; i < grains; i++) {
      const x = rand() * cw;
      const y = rand() * ch;
      const a = 0.012 + rand() * 0.03;
      ctx.fillStyle = 'rgba(255, 248, 226, ' + a + ')';
      ctx.fillRect(x, y, 1, 1);
    }

    if (state.ghost && state.sourceCanvas) {
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = 0.085;
      ctx.drawImage(state.sourceCanvas, 0, 0, cw, ch);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.restore();
    ctx.setTransform(state.scale, 0, 0, state.scale, 0, 0);
    // reference for labels in source space
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    state.w = w;
    state.h = h;
  }

  function lineWidth() {
    return clamp(430 / state.w, 0.55, 1.4);
  }

  // ── drawing ─────────────────────────────────────────────────
  function isTravel(i) {
    return !!(state.travelFlags && state.travelFlags[i]);
  }

  function addSegment(path, x1, y1, x2, y2) {
    path.moveTo(x1, y1);
    path.lineTo(x2, y2);
  }

  function strokePaths(ink, travel) {
    const lw = lineWidth();
    if (travel) {
      // Pen travel: the stroke never lifts, but these connections are not
      // part of the drawing. Keep them quiet so they read as construction
      // lines rather than scratches.
      ctx.strokeStyle = '#e6d3a6';
      ctx.globalAlpha = 0.16;
      ctx.lineWidth = lw * 0.65;
      ctx.stroke(travel);
    }
    if (ink) {
      ctx.globalAlpha = 0.1;
      ctx.strokeStyle = '#f6e3b4';
      ctx.lineWidth = lw * 3.1;
      ctx.stroke(ink);
      ctx.globalAlpha = 0.96;
      ctx.strokeStyle = '#ead8ae';
      ctx.lineWidth = lw;
      ctx.stroke(ink);
    }
    ctx.globalAlpha = 1;
  }

  function drawAll() {
    const { order, xs, ys, segs } = state;
    if (!order || order.length < 2) return;
    const ink = new Path2D();
    const travel = new Path2D();
    for (let i = 0; i < order.length - 1; i++) {
      const a = order[i];
      const b = order[i + 1];
      if (isTravel(i)) addSegment(travel, xs[a], ys[a], xs[b], ys[b]);
      else addSegment(ink, xs[a], ys[a], xs[b], ys[b]);
    }
    strokePaths(ink, travel);
    // start/end marks: the line never lifts, so mark where it enters and exits
    const lw = lineWidth();
    ctx.beginPath();
    ctx.arc(xs[order[0]], ys[order[0]], lw * 1.5, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(216, 189, 131, 0.55)';
    ctx.lineWidth = lw * 0.7;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(xs[order[order.length - 1]], ys[order[order.length - 1]], lw * 1.2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(216, 189, 131, 0.8)';
    ctx.fill();
  }

  function drawPen() {
    const lw = lineWidth();
    const r = lw * 2.1;
    const g = ctx.createRadialGradient(state.penX, state.penY, 0, state.penX, state.penY, r * 3.4);
    g.addColorStop(0, 'rgba(255, 244, 214, 0.95)');
    g.addColorStop(0.32, 'rgba(255, 220, 160, 0.5)');
    g.addColorStop(1, 'rgba(255, 210, 140, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(state.penX, state.penY, r * 3.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.fillStyle = '#fff4d8';
    ctx.arc(state.penX, state.penY, r * 0.62, 0, Math.PI * 2);
    ctx.fill();
  }

  function updateStrokeStatus(t) {
    const points = int(state.pointCount);
    const len = int(Math.round(state.drawnLen));
    $('status').innerHTML = 'drawing <b>' + points + '</b> points · <b>' + len + '</b> px · ' + Math.round(t * 100) + '%';
  }

  function frame(now) {
    if (!state.animating) return;
    const elapsed = now - state.animStart;
    const t = clamp(elapsed / state.duration, 0, 1);
    const targetLen = state.total * t;
    let remaining = targetLen - state.drawnLen;
    if (remaining < 0) remaining = 0;

    const { order, xs, ys, segs } = state;
    const n = order.length;
    const ink = new Path2D();
    const travel = new Path2D();
    let pathOpen = false;

    while (remaining > 0 && state.cursor < n - 1) {
      const a = order[state.cursor];
      const b = order[state.cursor + 1];
      const segLen = segs[state.cursor];
      if (segLen <= 1e-9) {
        state.cursor++;
        state.segProgress = 0;
        state.penX = xs[b];
        state.penY = ys[b];
        continue;
      }
      const left = segLen * (1 - state.segProgress);
      const path = isTravel(state.cursor) ? travel : ink;
      if (remaining >= left) {
        addSegment(path, state.penX, state.penY, xs[b], ys[b]);
        pathOpen = true;
        remaining -= left;
        state.segProgress = 0;
        state.cursor++;
        state.penX = xs[b];
        state.penY = ys[b];
      } else {
        state.segProgress += remaining / segLen;
        const f = state.segProgress;
        const nx = xs[a] + (xs[b] - xs[a]) * f;
        const ny = ys[a] + (ys[b] - ys[a]) * f;
        addSegment(path, state.penX, state.penY, nx, ny);
        state.penX = nx;
        state.penY = ny;
        pathOpen = true;
        remaining = 0;
      }
    }
    state.drawnLen = targetLen;

    if (pathOpen) strokePaths(ink, travel);
    drawPen();
    updateStrokeStatus(t);

    if (t >= 1) {
      finish();
    } else {
      state.rafId = raf(frame);
    }
  }

  function finish() {
    if (!state.finished && state.order) {
      // complete any remainder exactly
      const { order, xs, ys } = state;
      const last = order[order.length - 1];
      if (state.cursor < order.length - 1 || (state.penX !== xs[last] || state.penY !== ys[last])) {
        const ink = new Path2D();
        const travel = new Path2D();
        for (let i = state.cursor; i < order.length - 1; i++) {
          const a = order[i];
          const b = order[i + 1];
          const path = isTravel(i) ? travel : ink;
          addSegment(path, xs[a], ys[a], xs[b], ys[b]);
        }
        strokePaths(ink, travel);
        state.cursor = order.length - 1;
        state.penX = xs[last];
        state.penY = ys[last];
        state.segProgress = 0;
        state.drawnLen = state.total;
      }
      // draw the terminal marks on top
      const lw = lineWidth();
      ctx.beginPath();
      ctx.arc(xs[order[0]], ys[order[0]], lw * 1.5, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(216, 189, 131, 0.55)';
      ctx.lineWidth = lw * 0.7;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(xs[last], ys[last], lw * 1.2, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(216, 189, 131, 0.85)';
      ctx.fill();
    }
    state.finished = true;
    state.animating = false;
    if (state.rafId) cancelAnimationFrame(state.rafId);
    state.rafId = 0;
    setExports(true);
    showDone();
  }

  function showDone() {
    const contour = state.method === 'contour';
    const gain = state.improvement >= 0 ? '−' + Math.round(state.improvement * 100) + '%' : '—';
    const third = contour ? int(state.jumps) : gain;
    $('status').innerHTML = contour
      ? 'done · <b>' + int(state.contours) + '</b> contours · <b>' + int(state.pointCount) +
        '</b> points · <b>' + int(Math.round(state.total)) + '</b> px · <b>' +
        state.solveMs.toFixed(2) + '</b> s'
      : 'done · <b>' + int(state.pointCount) + '</b> points · <b>' + int(Math.round(state.total)) +
        '</b> px · ' + gain + ' vs greedy · <b>' + state.solveMs.toFixed(2) + '</b> s';
    $('stat-points').textContent = int(state.pointCount);
    $('stat-length').textContent = int(Math.round(state.total)) + ' px';
    $('stat-third-label').textContent = contour ? 'jumps' : 'vs greedy';
    $('stat-third').textContent = third;
    $('stat-time').textContent = state.solveMs.toFixed(2) + ' s';
  }

  function animateStroke() {
    if (!state.order || state.order.length < 2) {
      paintPaper();
      return;
    }
    paintPaper();
    state.finished = false;
    state.animating = true;
    state.animStart = performance.now();
    state.drawnLen = 0;
    state.cursor = 0;
    state.segProgress = 0;
    state.penX = state.xs[state.order[0]];
    state.penY = state.ys[state.order[0]];
    state.duration = clamp(1500 + state.total * 0.12, 2200, 7200);
    setExports(false);
    if (!state.animate) {
      drawAll();
      state.finished = true;
      state.animating = false;
      state.drawnLen = state.total;
      state.cursor = state.order.length - 1;
      setExports(true);
      showDone();
      return;
    }
    if (state.rafId) cancelAnimationFrame(state.rafId);
    state.rafId = raf(frame);
  }

  function redrawStatic() {
    paintPaper();
    drawAll();
    state.finished = true;
    state.animating = false;
    if (state.rafId) cancelAnimationFrame(state.rafId);
    state.rafId = 0;
    setExports(true);
    showDone();
  }

  // ── build pipeline ──────────────────────────────────────────
  function nextTick() {
    return new Promise((resolve) => raf(() => setTimeout(resolve, 0)));
  }

  async function build(opts) {
    opts = opts || {};
    const token = ++state.token;
    if (opts.newSeed) state.seed = (state.seed * 1664525 + 1013904223) >>> 0;
    setExports(false);
    setStatus('reading the image…');
    $('redraw').disabled = true;

    let src;
    try {
      src = await loadSource(state.sourceId);
    } catch (err) {
      setStatus('could not load that image');
      $('redraw').disabled = false;
      return;
    }
    if (token !== state.token || !src) return;

    state.sourceCanvas = src;
    await nextTick();
    if (token !== state.token) return;

    const t0 = performance.now();
    setStatus('sampling points…');
    const fields = readFields(src);
    const sampled = samplePoints(fields, state.density, state.balance, state.seed);
    if (sampled.xs.length < 4) {
      setStatus('not enough detail in that image');
      $('redraw').disabled = false;
      return;
    }

    await nextTick();
    if (token !== state.token) return;

    setStatus('solving the stroke…');
    let res;
    if (state.method === 'contour') {
      const qs = new URLSearchParams(location.search);
      res = Contour.contourArt(fields, {
        levels: state.levels,
        blur: Number(qs.get('blur')) || 3,
        passes: 2,
        eps: Number(qs.get('eps')) || 0.3,
        minLength: Number(qs.get('min')) || 40,
        tmin: qs.has('tmin') ? Number(qs.get('tmin')) : undefined,
        tmax: qs.has('tmax') ? Number(qs.get('tmax')) : undefined,
      });
      res.greedyLength = res.length;
      res.improvement = 0;
    } else {
      const rng = mulberry32((state.seed ^ 0x9e3779b9) >>> 0);
      res = TSP.tspArt(sampled.xs, sampled.ys, {
        passes: 14,
        k: 12,
        rng,
        start: state.seed % sampled.xs.length,
      });
      res.xs = sampled.xs;
      res.ys = sampled.ys;
    }
    if (token !== state.token) return;
    const t1 = performance.now();

    state.xs = res.xs;
    state.ys = res.ys;
    state.order = res.order;
    state.pointCount = res.order.length;
    state.improvement = res.improvement;
    state.total = res.length;
    state.jumps = res.jumps || 0;
    state.contours = res.contours || 0;
    state.solveMs = (t1 - t0) / 1000;
    state.segs = new Float64Array(Math.max(0, res.order.length - 1));
    state.travelFlags = res.jumpFlags || null;
    state.jumps = 0;
    for (let i = 0; i < state.segs.length; i++) {
      const a = res.order[i];
      const b = res.order[i + 1];
      state.segs[i] = Math.hypot(state.xs[b] - state.xs[a], state.ys[b] - state.ys[a]);
      if (state.travelFlags && state.travelFlags[i]) state.jumps++;
    }

    setupCanvas(fields.w, fields.h);
    setExports(false);
    animateStroke();
    $('redraw').disabled = false;
  }

  function setStatus(text) {
    $('status').textContent = text;
  }

  function setExports(on) {
    $('svg').disabled = !on;
    $('png').disabled = !on;
  }

  // ── export ──────────────────────────────────────────────────
  function download(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  function exportSVG() {
    if (!state.order) return;
    const { order, xs, ys, w, h, segs } = state;
    const lw = Math.max(0.5, lineWidth() * 0.72);
    let ink = '';
    let travel = '';
    for (let i = 0; i < order.length - 1; i++) {
      const a = order[i];
      const b = order[i + 1];
      const d = 'M' + xs[a].toFixed(2) + ' ' + ys[a].toFixed(2) +
        'L' + xs[b].toFixed(2) + ' ' + ys[b].toFixed(2);
      if (isTravel(i)) travel += d; else ink += d;
    }
    const svg =
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + w + ' ' + h + '" width="' + w + '" height="' + h + '">\n' +
      '<!-- One Line: one continuous path, ' + order.length + ' points, ' +
      Math.round(state.total) + ' units, ' + state.jumps + ' travel links. -->\n' +
      '<rect width="100%" height="100%" fill="#fff"/><!-- remove for transparent paper -->\n' +
      '<path d="' + travel + '" fill="none" stroke="#151310" stroke-opacity="0.18" stroke-width="' +
      (lw * 0.7).toFixed(2) + '" stroke-linecap="round" stroke-linejoin="round"/>\n' +
      '<path d="' + ink + '" fill="none" stroke="#151310" stroke-width="' + lw.toFixed(2) +
      '" stroke-linecap="round" stroke-linejoin="round"/>\n' +
      '</svg>\n';
    download(new Blob([svg], { type: 'image/svg+xml' }), 'one-line-' + state.sourceId + '.svg');
  }

  function exportPNG() {
    canvas.toBlob((blob) => {
      if (blob) download(blob, 'one-line-' + state.sourceId + '.png');
    }, 'image/png');
  }

  // ── source cards ────────────────────────────────────────────
  const sourceDefs = [
    { id: 'portrait', label: 'Vermeer' },
    { id: 'sunflower', label: 'Sunflower' },
    { id: 'mountains', label: 'Night lake' },
  ];

  function coverDraw(g, img, size) {
    const sw = img.width;
    const sh = img.height;
    const s = Math.max(size / sw, size / sh);
    const dw = sw * s;
    const dh = sh * s;
    g.drawImage(img, (size - dw) / 2, (size - dh) / 2, dw, dh);
  }

  async function buildSourceCards() {
    const host = $('sources');
    host.innerHTML = '';
    for (const def of sourceDefs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'source' + (def.id === state.sourceId ? ' active' : '');
      btn.dataset.id = def.id;
      const thumb = document.createElement('canvas');
      thumb.width = 120;
      thumb.height = 120;
      const tg = thumb.getContext('2d');
      tg.fillStyle = '#0b0d12';
      tg.fillRect(0, 0, 120, 120);
      const src = await loadSource(def.id);
      if (src) coverDraw(tg, src, 120);
      const label = document.createElement('span');
      label.textContent = def.label;
      btn.appendChild(thumb);
      btn.appendChild(label);
      btn.addEventListener('click', () => selectSource(def.id));
      host.appendChild(btn);
    }
  }

  function addCustomCard() {
    const host = $('sources');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'source active';
    btn.dataset.id = 'custom';
    const thumb = document.createElement('canvas');
    thumb.width = 120;
    thumb.height = 120;
    const tg = thumb.getContext('2d');
    tg.fillStyle = '#0b0d12';
    tg.fillRect(0, 0, 120, 120);
    coverDraw(tg, state.customCanvas, 120);
    const label = document.createElement('span');
    label.textContent = 'Yours';
    btn.appendChild(thumb);
    btn.appendChild(label);
    btn.addEventListener('click', () => selectSource('custom'));
    host.appendChild(btn);
  }

  function markActive() {
    document.querySelectorAll('.source').forEach((el) => {
      el.classList.toggle('active', el.dataset.id === state.sourceId);
    });
  }

  function selectSource(id) {
    if (state.sourceId === id) return;
    state.sourceId = id;
    markActive();
    build({ newSeed: false });
  }

  // ── upload ──────────────────────────────────────────────────
  function handleUpload(file) {
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 760 / img.naturalWidth, 760 / img.naturalHeight);
      const c = document.createElement('canvas');
      c.width = Math.max(80, Math.round(img.naturalWidth * scale));
      c.height = Math.max(80, Math.round(img.naturalHeight * scale));
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      state.customCanvas = c;
      state.sourceId = 'custom';
      const existing = document.querySelector('.source[data-id="custom"]');
      if (!existing) addCustomCard();
      else {
        const tc = existing.querySelector('canvas');
        const tg = tc.getContext('2d');
        tg.clearRect(0, 0, 120, 120);
        tg.fillStyle = '#0b0d12';
        tg.fillRect(0, 0, 120, 120);
        coverDraw(tg, c, 120);
      }
      markActive();
      build({ newSeed: false });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setStatus('could not read that image');
    };
    img.src = url;
  }

  // ── method / control labels ─────────────────────────────────
  function setMethod(method, rebuild) {
    state.method = method === 'stipple' ? 'stipple' : 'contour';
    document.querySelectorAll('.method').forEach((el) => {
      el.classList.toggle('active', el.dataset.method === state.method);
    });
    const density = $('density');
    const label = $('density-label');
    if (state.method === 'contour') {
      density.min = '4';
      density.max = '18';
      density.step = '1';
      density.value = String(state.levels);
      label.textContent = 'Levels';
      $('density-value').textContent = String(state.levels);
      $('density-hint').textContent = 'More levels, more contours and shading.';
      $('balance-row').hidden = true;
      $('method-note').textContent =
        'Iso-brightness contours, stitched and chained into one continuous stroke. No libraries, no build step.';
    } else {
      density.min = '1500';
      density.max = '12000';
      density.step = '250';
      density.value = String(state.density);
      label.textContent = 'Points';
      $('density-value').textContent = int(state.density);
      $('density-hint').textContent = 'More points, finer stipple and longer solve.';
      $('balance-row').hidden = false;
      $('method-note').textContent =
        'Greedy nearest-neighbour seed, improved with 2-opt over k-nearest candidate lists. No libraries, no build step.';
    }
    if (rebuild) build();
  }

  // ── controls ────────────────────────────────────────────────
  function wireControls() {
    $('methods').addEventListener('click', (e) => {
      const btn = e.target.closest('.method');
      if (!btn) return;
      if (btn.dataset.method === state.method) return;
      setMethod(btn.dataset.method, true);
    });
    const density = $('density');
    const balance = $('balance');
    density.addEventListener('input', () => {
      $('density-value').textContent = density.value;
    });
    density.addEventListener('change', () => {
      if (state.method === 'contour') state.levels = Number(density.value);
      else state.density = Number(density.value);
      build();
    });
    balance.addEventListener('input', () => {
      $('balance-value').textContent = (Number(balance.value) / 100).toFixed(2);
    });
    balance.addEventListener('change', () => {
      state.balance = Number(balance.value) / 100;
      build();
    });

    $('redraw').addEventListener('click', () => build({ newSeed: true }));
    $('replay').addEventListener('click', () => {
      if (state.order) animateStroke();
    });
    $('svg').addEventListener('click', exportSVG);
    $('png').addEventListener('click', exportPNG);

    $('ghost').addEventListener('change', (e) => {
      state.ghost = e.target.checked;
      if (state.order) redrawStatic();
    });
    $('speed').addEventListener('change', (e) => {
      state.animate = e.target.checked;
      if (!state.order) return;
      if (!state.animate) {
        redrawStatic();
      } else {
        animateStroke();
      }
    });

    $('upload-btn').addEventListener('click', () => $('upload').click());
    $('upload').addEventListener('change', (e) => {
      handleUpload(e.target.files && e.target.files[0]);
      e.target.value = '';
    });

    window.addEventListener('keydown', (e) => {
      if (e.target.matches('input, textarea, button')) return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (state.order) animateStroke();
      }
      if (e.code === 'KeyR') build({ newSeed: true });
    });
  }

  // ── boot ────────────────────────────────────────────────────
  function boot() {
    const params = new URLSearchParams(location.search);
    if (params.has('static')) {
      state.animate = false;
      $('speed').checked = false;
    }
    const src = params.get('source');
    if (src && ['portrait', 'sunflower', 'mountains'].includes(src)) state.sourceId = src;
    const pts = Number(params.get('points'));
    if (pts >= 400 && pts <= 12000) {
      state.density = pts;
      $('density').value = String(pts);
      $('density-value').textContent = String(pts);
    }
    const bal = Number(params.get('balance'));
    if (bal >= 40 && bal <= 100) {
      state.balance = bal / 100;
      $('balance').value = String(bal);
      $('balance-value').textContent = state.balance.toFixed(2);
    }
    const levels = Number(params.get('levels'));
    if (levels >= 4 && levels <= 18) state.levels = levels;
    const method = params.get('method');
    if (method === 'stipple' || method === 'contour') state.method = method;
    setMethod(state.method, false);

    wireControls();
    buildSourceCards().catch(() => {});
    build({ newSeed: false });
    window.__oneLine = { state, build, exportSVG, exportPNG };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
