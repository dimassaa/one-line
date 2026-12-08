/*
 * contour.js — iso-contour extraction and single-stroke chaining.
 *
 * Marching squares over a blurred luminance field produces many short
 * segments; the segments are stitched into polylines, simplified with
 * Douglas–Peucker, and then chained end-to-end into one continuous stroke.
 * Pure JS, no dependencies, Node-testable.
 */
(function (global) {
  'use strict';

  /** Separable box blur, `passes` times, radius r. */
  function boxBlur(src, w, h, r, passes) {
    let a = Float32Array.from(src);
    let b = new Float32Array(a.length);
    const rr = Math.max(0, r | 0);
    if (rr === 0) return a;
    for (let p = 0; p < passes; p++) {
      for (let y = 0; y < h; y++) {
        const row = y * w;
        let sum = 0;
        for (let x = -rr; x <= rr; x++) sum += a[row + Math.min(w - 1, Math.max(0, x))];
        for (let x = 0; x < w; x++) {
          b[row + x] = sum / (2 * rr + 1);
          const out = row + Math.min(w - 1, Math.max(0, x - rr));
          const inn = row + Math.min(w - 1, Math.max(0, x + rr + 1));
          sum += a[inn] - a[out];
        }
      }
      for (let x = 0; x < w; x++) {
        let sum = 0;
        for (let y = -rr; y <= rr; y++) sum += b[Math.min(h - 1, Math.max(0, y)) * w + x];
        for (let y = 0; y < h; y++) {
          a[y * w + x] = sum / (2 * rr + 1);
          const out = Math.min(h - 1, Math.max(0, y - rr)) * w + x;
          const inn = Math.min(h - 1, Math.max(0, y + rr + 1)) * w + x;
          sum += b[inn] - b[out];
        }
      }
    }
    return a;
  }

  // Edge ids: 0 top, 1 right, 2 bottom, 3 left.
  const SIMPLE = {
    1: [3, 0], 2: [0, 1], 3: [3, 1], 4: [1, 2],
    6: [0, 2], 7: [3, 2], 8: [2, 3], 9: [0, 2],
    11: [1, 2], 12: [1, 3], 13: [0, 1], 14: [0, 3],
  };

  function edgePoint(e, v0, v1, v2, v3, x, y, t) {
    if (e === 0) return [x + (t - v0) / (v1 - v0), y];
    if (e === 1) return [x + 1, y + (t - v1) / (v2 - v1)];
    if (e === 2) return [x + (t - v3) / (v2 - v3), y + 1];
    return [x, y + (t - v0) / (v3 - v0)];
  }

  /** All iso-contour segments for one threshold. */
  function marchingSquares(field, w, h, t, out) {
    const segs = out || { ax: [], ay: [], bx: [], by: [] };
    for (let y = 0; y < h - 1; y++) {
      const row = y * w;
      const nrow = row + w;
      for (let x = 0; x < w - 1; x++) {
        const v0 = field[row + x];
        const v1 = field[row + x + 1];
        const v2 = field[nrow + x + 1];
        const v3 = field[nrow + x];
        const idx =
          (v0 > t ? 1 : 0) | (v1 > t ? 2 : 0) | (v2 > t ? 4 : 0) | (v3 > t ? 8 : 0);
        if (idx === 0 || idx === 15) continue;

        let pairs;
        if (idx === 5) {
          const center = (v0 + v1 + v2 + v3) * 0.25;
          pairs = center > t ? [[0, 1], [2, 3]] : [[0, 3], [1, 2]];
        } else if (idx === 10) {
          const center = (v0 + v1 + v2 + v3) * 0.25;
          pairs = center > t ? [[0, 3], [1, 2]] : [[0, 1], [2, 3]];
        } else {
          pairs = [SIMPLE[idx]];
        }
        for (let p = 0; p < pairs.length; p++) {
          const a = edgePoint(pairs[p][0], v0, v1, v2, v3, x, y, t);
          const b = edgePoint(pairs[p][1], v0, v1, v2, v3, x, y, t);
          segs.ax.push(a[0]); segs.ay.push(a[1]);
          segs.bx.push(b[0]); segs.by.push(b[1]);
        }
      }
    }
    return segs;
  }

  const Q = 64;
  const keyOf = (x, y) => Math.round(y * Q) * 65536 + Math.round(x * Q);

  function otherEnd(segs, j, x, y) {
    if (Math.abs(segs.ax[j] - x) < 1 / Q && Math.abs(segs.ay[j] - y) < 1 / Q) {
      return [segs.bx[j], segs.by[j]];
    }
    return [segs.ax[j], segs.ay[j]];
  }

  /** Join segments into polylines that follow the contour smoothly. */
  function stitch(segs) {
    const n = segs.ax.length;
    const map = new Map();
    const add = (x, y, i) => {
      const k = keyOf(x, y);
      let list = map.get(k);
      if (!list) { list = []; map.set(k, list); }
      list.push(i);
    };
    for (let i = 0; i < n; i++) {
      add(segs.ax[i], segs.ay[i], i);
      add(segs.bx[i], segs.by[i], i);
    }

    const used = new Uint8Array(n);
    const polys = [];

    function walk(x, y, dx, dy) {
      const out = [];
      for (let guard = 0; guard < n; guard++) {
        const list = map.get(keyOf(x, y));
        if (!list) break;
        let best = -1, bestDot = -2;
        for (let q = 0; q < list.length; q++) {
          const j = list[q];
          if (used[j]) continue;
          const o = otherEnd(segs, j, x, y);
          const ox = o[0] - x, oy = o[1] - y;
          const len = Math.hypot(ox, oy);
          if (len < 1e-9) continue;
          const dot = (ox * dx + oy * dy) / (len * (Math.hypot(dx, dy) || 1));
          if (dot > bestDot) { bestDot = dot; best = j; }
        }
        if (best < 0) break;
        used[best] = 1;
        const o = otherEnd(segs, best, x, y);
        out.push(o);
        dx = o[0] - x; dy = o[1] - y;
        x = o[0]; y = o[1];
      }
      return out;
    }

    for (let i = 0; i < n; i++) {
      if (used[i]) continue;
      used[i] = 1;
      const ax = segs.ax[i], ay = segs.ay[i];
      const bx = segs.bx[i], by = segs.by[i];
      const fwd = walk(bx, by, bx - ax, by - ay);
      const back = walk(ax, ay, ax - bx, ay - by);
      back.reverse();
      const pts = [[ax, ay], [bx, by]];
      for (let k = 0; k < fwd.length; k++) pts.push(fwd[k]);
      const pre = [];
      for (let k = 0; k < back.length; k++) pre.push(back[k]);
      // back ends at the original A; strip the duplicate join point
      const joined = pre.concat(pts);
      const clean = [];
      for (let k = 0; k < joined.length; k++) {
        const p = joined[k];
        const last = clean[clean.length - 1];
        if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 1e-6) clean.push(p);
      }
      if (clean.length > 1) polys.push(clean);
    }
    return polys;
  }

  function pointSegDist(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const l2 = dx * dx + dy * dy;
    if (l2 < 1e-12) return Math.hypot(p[0] - a[0], p[1] - a[1]);
    let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
  }

  /** Douglas–Peucker simplification, iterative. */
  function simplify(points, eps) {
    const n = points.length;
    if (n < 3) return points.slice();
    const keep = new Uint8Array(n);
    keep[0] = keep[n - 1] = 1;
    const stack = [[0, n - 1]];
    while (stack.length) {
      const [a, b] = stack.pop();
      let maxD = -1, maxI = -1;
      for (let i = a + 1; i < b; i++) {
        const d = pointSegDist(points[i], points[a], points[b]);
        if (d > maxD) { maxD = d; maxI = i; }
      }
      if (maxD > eps) {
        keep[maxI] = 1;
        stack.push([a, maxI], [maxI, b]);
      }
    }
    const out = [];
    for (let i = 0; i < n; i++) if (keep[i]) out.push(points[i]);
    return out;
  }

  function polyLength(pts) {
    let len = 0;
    for (let i = 1; i < pts.length; i++) {
      len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    }
    return len;
  }

  /**
   * Order polylines into a chain: greedy nearest endpoint, then block-level
   * 2-opt. Reversing a run of contours and flipping each one preserves the
   * internal connections while shortening the travel segments between them.
   */
  function chain(polys) {
    const n = polys.length;
    if (n === 0) return { points: [], jumps: 0, travel: 0 };
    const lengths = polys.map(polyLength);
    let start = 0;
    for (let i = 1; i < n; i++) if (lengths[i] > lengths[start]) start = i;

    const blocks = [{ p: polys[start], rev: false }];
    const used = new Uint8Array(n);
    used[start] = 1;
    let end = blocks[0].p[blocks[0].p.length - 1];
    for (let step = 1; step < n; step++) {
      let best = -1, bestD = Infinity, bestRev = false;
      for (let i = 0; i < n; i++) {
        if (used[i]) continue;
        const p = polys[i];
        const d0 = Math.hypot(p[0][0] - end[0], p[0][1] - end[1]);
        const e = p[p.length - 1];
        const d1 = Math.hypot(e[0] - end[0], e[1] - end[1]);
        if (d0 < bestD) { bestD = d0; best = i; bestRev = false; }
        if (d1 < bestD) { bestD = d1; best = i; bestRev = true; }
      }
      if (best < 0) break;
      used[best] = 1;
      blocks.push({ p: polys[best], rev: bestRev });
      const bp = polys[best];
      end = bestRev ? bp[0] : bp[bp.length - 1];
    }

    const startOf = (b) => (b.rev ? b.p[b.p.length - 1] : b.p[0]);
    const endOf = (b) => (b.rev ? b.p[0] : b.p[b.p.length - 1]);

    // Block 2-opt over the open chain.
    let improved = true;
    let rounds = 0;
    while (improved && rounds < 8) {
      improved = false;
      rounds++;
      for (let i = 1; i < blocks.length - 1; i++) {
        for (let j = i; j < blocks.length - 1; j++) {
          const a = endOf(blocks[i - 1]);
          const b = startOf(blocks[i]);
          const c = endOf(blocks[j]);
          const d = startOf(blocks[j + 1]);
          const oldD = Math.hypot(a[0] - b[0], a[1] - b[1]) + Math.hypot(c[0] - d[0], c[1] - d[1]);
          const newD = Math.hypot(a[0] - c[0], a[1] - c[1]) + Math.hypot(b[0] - d[0], b[1] - d[1]);
          if (newD + 1e-6 < oldD) {
            let lo = i, hi = j;
            while (lo < hi) {
              const t = blocks[lo]; blocks[lo] = blocks[hi]; blocks[hi] = t;
              lo++; hi--;
            }
            for (let k = i; k <= j; k++) blocks[k].rev = !blocks[k].rev;
            improved = true;
          }
        }
      }
    }

    const result = [];
    const flags = [];
    let travel = 0;
    let prev = null;
    const pushPoint = (q, isJump) => {
      if (result.length > 0) flags.push(isJump ? 1 : 0);
      result.push(q);
    };
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      const pts = b.rev ? b.p.slice().reverse() : b.p;
      let k0 = 0;
      if (prev) {
        const d = Math.hypot(pts[0][0] - prev[0], pts[0][1] - prev[1]);
        travel += d;
        if (d >= 1e-6) {
          pushPoint(pts[0], true);
          k0 = 1;
        }
      } else {
        pushPoint(pts[0], false);
        k0 = 1;
      }
      for (let k = k0; k < pts.length; k++) pushPoint(pts[k], false);
      prev = result[result.length - 1];
    }
    return {
      points: result,
      jumpFlags: Uint8Array.from(flags),
      jumps: Math.max(0, blocks.length - 1),
      travel,
      rounds,
    };
  }

  /**
   * Full contour-stroke pipeline.
   * @param fields {w,h,lum}
   * @param opts {levels, blur, passes, eps, minLength}
   * @returns {{xs, ys, order, length, jumps, levels, closed}}
   */
  function contourArt(fields, opts) {
    const o = opts || {};
    const w = fields.w, h = fields.h;
    const levels = o.levels == null ? 9 : o.levels;
    const blur = o.blur == null ? 2 : o.blur;
    const passes = o.passes == null ? 2 : o.passes;
    const eps = o.eps == null ? 0.32 : o.eps;
    const minLength = o.minLength == null ? 4 : o.minLength;
    const field = boxBlur(fields.lum, w, h, blur, passes);

    // Thresholds by tonal quantile, not by linear luminance. Flat dark
    // scenes (a night landscape) would otherwise get no contours at all:
    // every threshold would sit above the whole subject.
    let thresholds = [];
    if (o.tmin != null && o.tmax != null) {
      for (let l = 1; l <= levels; l++) {
        thresholds.push(o.tmin + (o.tmax - o.tmin) * (l / (levels + 1)));
      }
    } else {
      const hist = new Int32Array(256);
      let total = 0;
      for (let i = 0; i < field.length; i++) {
        const b = Math.max(0, Math.min(255, (field[i] * 255) | 0));
        hist[b]++; total++;
      }
      const at = (frac) => {
        let acc = 0;
        for (let b = 0; b < 256; b++) {
          acc += hist[b];
          if (acc >= total * frac) return b / 255;
        }
        return 1;
      };
      // Skip the darkest tail (paper) and the brightest speculars.
      const lo = Math.max(0.03, at(0.62));
      const hi = Math.max(lo + 0.2, at(0.985));
      for (let l = 1; l <= levels; l++) {
        const frac = 0.62 + 0.365 * (l / (levels + 1));
        let t = at(frac);
        if (t < lo) t = lo + (hi - lo) * (l / (levels + 1));
        thresholds.push(t);
      }
    }
    thresholds.sort((a, b) => a - b);
    const uniq = [];
    for (let i = 0; i < thresholds.length; i++) {
      if (uniq.length === 0 || thresholds[i] - uniq[uniq.length - 1] > 0.006) {
        uniq.push(thresholds[i]);
      }
    }

    let segs = { ax: [], ay: [], bx: [], by: [] };
    for (let i = 0; i < uniq.length; i++) marchingSquares(field, w, h, uniq[i], segs);

    const polys = stitch(segs);
    const kept = [];
    for (let i = 0; i < polys.length; i++) {
      const p = polys[i];
      if (polyLength(p) < minLength) continue;
      const s = simplify(p, eps);
      if (s.length > 1) kept.push(s);
    }

    const chained = chain(kept);
    const points = chained.points;
    const xs = new Float64Array(points.length);
    const ys = new Float64Array(points.length);
    const order = new Int32Array(points.length);
    let length = 0;
    for (let i = 0; i < points.length; i++) {
      xs[i] = points[i][0];
      ys[i] = points[i][1];
      order[i] = i;
      if (i > 0) length += Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]);
    }
    return {
      xs, ys, order,
      length,
      jumpFlags: chained.jumpFlags,
      jumps: chained.jumps,
      levels: uniq.length,
      contours: kept.length,
      segments: segs.ax.length,
    };
  }

  const api = { boxBlur, marchingSquares, stitch, simplify, chain, contourArt, polyLength };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.Contour = api;
})(typeof window !== 'undefined' ? window : globalThis);
