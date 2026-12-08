/*
 * tsp.js — approximate Euclidean TSP for single-line drawing.
 *
 * Pipeline: greedy nearest-neighbour seed -> 2-opt with k-nearest-neighbour
 * candidate lists. Pure JS, no dependencies, runs in the browser and in Node
 * (so the tour logic can be tested without a DOM).
 *
 * Coordinates are plain arrays of x/y numbers. A tour is an Int32Array of
 * point indices. Internally the tour is treated as a cycle; the caller can
 * cut one edge to obtain the drawn open stroke.
 */
(function (global) {
  'use strict';

  function dist(x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    return Math.sqrt(dx * dx + dy * dy);
  }

  /** Total length. `closed` adds the last->first edge. */
  function pathLength(order, xs, ys, closed) {
    let total = 0;
    for (let k = 1; k < order.length; k++) {
      total += dist(xs[order[k - 1]], ys[order[k - 1]], xs[order[k]], ys[order[k]]);
    }
    if (closed && order.length > 1) {
      const a = order[order.length - 1];
      const b = order[0];
      total += dist(xs[a], ys[a], xs[b], ys[b]);
    }
    return total;
  }

  /**
   * Greedy nearest-neighbour tour. O(n^2) but n is a few thousand here.
   * Starts from point `start` (default 0).
   */
  function nearestNeighbor(xs, ys, start) {
    const n = xs.length;
    const order = new Int32Array(n);
    if (n === 0) return order;
    const used = new Uint8Array(n);
    let current = start == null ? 0 : start % n;
    used[current] = 1;
    order[0] = current;
    for (let k = 1; k < n; k++) {
      const cx = xs[current];
      const cy = ys[current];
      let best = -1;
      let bestD = Infinity;
      for (let i = 0; i < n; i++) {
        if (used[i]) continue;
        const dx = xs[i] - cx;
        const dy = ys[i] - cy;
        const d = dx * dx + dy * dy;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      used[best] = 1;
      order[k] = best;
      current = best;
    }
    return order;
  }

  /**
   * k nearest neighbours for every point, using a uniform grid.
   * Returns { k, data } where data[i*k + j] is the j-th nearest point of i.
   * Points with fewer than k neighbours get the last entry repeated.
   */
  function nearestNeighbors(xs, ys, k) {
    const n = xs.length;
    const kk = Math.max(1, Math.min(k, n - 1));
    const data = new Int32Array(n * kk);
    if (n <= 1) return { k: kk, data };

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < n; i++) {
      if (xs[i] < minX) minX = xs[i];
      if (xs[i] > maxX) maxX = xs[i];
      if (ys[i] < minY) minY = ys[i];
      if (ys[i] > maxY) maxY = ys[i];
    }
    const w = Math.max(maxX - minX, 1e-6);
    const h = Math.max(maxY - minY, 1e-6);
    const cell = Math.max(Math.sqrt((w * h) / n) * 1.35, 1e-6);
    const cols = Math.max(1, Math.ceil(w / cell));
    const rows = Math.max(1, Math.ceil(h / cell));
    const buckets = new Array(cols * rows);
    for (let i = 0; i < buckets.length; i++) buckets[i] = [];

    const cellOf = (x, y) => {
      const cx = Math.min(cols - 1, Math.max(0, Math.floor((x - minX) / cell)));
      const cy = Math.min(rows - 1, Math.max(0, Math.floor((y - minY) / cell)));
      return cy * cols + cx;
    };
    for (let i = 0; i < n; i++) buckets[cellOf(xs[i], ys[i])].push(i);

    const candIdx = [];
    const candD = [];
    for (let i = 0; i < n; i++) {
      const cx = Math.min(cols - 1, Math.max(0, Math.floor((xs[i] - minX) / cell)));
      const cy = Math.min(rows - 1, Math.max(0, Math.floor((ys[i] - minY) / cell)));
      candIdx.length = 0;
      candD.length = 0;
      let worst = Infinity;
      for (let r = 0; r < Math.max(cols, rows); r++) {
        // Once we have kk candidates, stop expanding when the next ring
        // cannot possibly beat the current worst candidate.
        if (candIdx.length >= kk && r > 0) {
          const ringMin = (r - 1) * cell;
          if (ringMin > Math.sqrt(worst)) break;
        }
        const x0 = Math.max(0, cx - r), x1 = Math.min(cols - 1, cx + r);
        const y0 = Math.max(0, cy - r), y1 = Math.min(rows - 1, cy + r);
        for (let gy = y0; gy <= y1; gy++) {
          for (let gx = x0; gx <= x1; gx++) {
            // Only the ring boundary is new. Using the true cell offset
            // matters near the grid border, where clamping repeats cells.
            const ringDist = Math.max(Math.abs(gx - cx), Math.abs(gy - cy));
            if (ringDist !== r) continue;
            const b = buckets[gy * cols + gx];
            for (let t = 0; t < b.length; t++) {
              const j = b[t];
              if (j === i) continue;
              const dx = xs[j] - xs[i];
              const dy = ys[j] - ys[i];
              const d = dx * dx + dy * dy;
              if (candIdx.length < kk) {
                candIdx.push(j);
                candD.push(d);
                if (candIdx.length === kk) {
                  // Bubble the worst to the end once, then keep it tracked.
                  for (let a = 0; a < kk; a++) {
                    for (let b2 = a + 1; b2 < kk; b2++) {
                      if (candD[b2] < candD[a]) {
                        const td = candD[a]; candD[a] = candD[b2]; candD[b2] = td;
                        const ti = candIdx[a]; candIdx[a] = candIdx[b2]; candIdx[b2] = ti;
                      }
                    }
                  }
                  worst = candD[kk - 1];
                }
              } else if (d < worst) {
                // Insert in sorted position, drop the old worst.
                let p = kk - 1;
                while (p > 0 && candD[p - 1] > d) {
                  candD[p] = candD[p - 1];
                  candIdx[p] = candIdx[p - 1];
                  p--;
                }
                candD[p] = d;
                candIdx[p] = j;
                worst = candD[kk - 1];
              }
            }
          }
        }
      }
      for (let a = 0; a < kk; a++) {
        data[i * kk + a] = candIdx[a] == null ? i : candIdx[a];
      }
    }
    return { k: kk, data };
  }

  /** Reverse tour positions lo..hi (inclusive) and repair the inverse map. */
  function reverseSegment(order, pos, lo, hi) {
    while (lo < hi) {
      const a = order[lo];
      const b = order[hi];
      order[lo] = b;
      order[hi] = a;
      pos[b] = lo;
      pos[a] = hi;
      lo++;
      hi--;
    }
  }

  /**
   * 2-opt improvement using candidate lists.
   * The tour is a cycle; positions 0 is kept fixed to avoid rotating the
   * whole array on every reversal.
   */
  function twoOpt(order, xs, ys, neighbors, passes, rng) {
    const n = order.length;
    if (n < 4) return order;
    const pos = new Int32Array(n);
    for (let i = 0; i < n; i++) pos[order[i]] = i;
    const kk = neighbors.k;
    const cand = neighbors.data;
    const scan = new Int32Array(n);
    for (let i = 0; i < n; i++) scan[i] = i;
    const rand = rng || Math.random;
    const rounds = passes == null ? 8 : passes;

    for (let pass = 0; pass < rounds; pass++) {
      // Shuffle scan order; deterministic if a seeded rng is supplied.
      for (let i = n - 1; i > 0; i--) {
        const j = (rand() * (i + 1)) | 0;
        const t = scan[i]; scan[i] = scan[j]; scan[j] = t;
      }
      let improved = 0;
      for (let s = 0; s < n; s++) {
        const a = scan[s];
        if (a === 0) continue; // keep anchor
        const p1 = order[a];
        const p2 = order[(a + 1) % n];
        const ax = xs[p1], ay = ys[p1];
        const bx = xs[p2], by = ys[p2];
        for (let c = 0; c < kk; c++) {
          // `cand` is indexed by point id (p1), not by tour position (a).
          const p3 = cand[p1 * kk + c];
          const b = pos[p3];
          if (b === a || b === 0) continue;
          // Adjacent edges (including the cyclic last/first pair) do nothing.
          if (b === (a + 1) % n || a === (b + 1) % n) continue;
          const p4 = order[(b + 1) % n];
          const d1 = dist(ax, ay, bx, by);
          const d2 = dist(xs[p3], ys[p3], xs[p4], ys[p4]);
          const d3 = dist(ax, ay, xs[p3], ys[p3]);
          const d4 = dist(bx, by, xs[p4], ys[p4]);
          if (d3 + d4 + 1e-9 < d1 + d2) {
            // Reverse the segment strictly between the two edges.
            if (a < b) reverseSegment(order, pos, a + 1, b);
            else reverseSegment(order, pos, b + 1, a);
            improved++;
            break; // p1/p2 changed; move to next position
          }
        }
      }
      if (improved === 0) break;
    }
    return order;
  }

  /**
   * Cut the cycle at its longest edge so the drawn open stroke is as short
   * as possible, then return it rotated to start right after that edge.
   */
  function openTour(order, xs, ys) {
    const n = order.length;
    if (n < 2) return order;
    let cut = -1;
    let worst = -1;
    for (let i = 0; i < n; i++) {
      const a = order[i];
      const b = order[(i + 1) % n];
      const d = dist(xs[a], ys[a], xs[b], ys[b]);
      if (d > worst) { worst = d; cut = i; }
    }
    const out = new Int32Array(n);
    for (let i = 0; i < n; i++) out[i] = order[(cut + 1 + i) % n];
    return out;
  }

  /**
   * Full pipeline.
   * @returns {{order: Int32Array, greedyLength: number, length: number,
   *            improvement: number, closedLength: number}}
   */
  function tspArt(xs, ys, opts) {
    const o = opts || {};
    const passes = o.passes == null ? 8 : o.passes;
    const k = o.k == null ? 10 : o.k;
    const n = xs.length;
    if (n === 0) {
      return { order: new Int32Array(0), greedyLength: 0, length: 0, improvement: 0, closedLength: 0 };
    }
    const greedy = nearestNeighbor(xs, ys, o.start || 0);
    const greedyLength = pathLength(greedy, xs, ys, false);
    if (n < 4) {
      return { order: greedy, greedyLength, length: greedyLength, improvement: 0, closedLength: greedyLength };
    }
    const neighbors = nearestNeighbors(xs, ys, k);
    const order = new Int32Array(greedy);
    twoOpt(order, xs, ys, neighbors, passes, o.rng);
    const closedLength = pathLength(order, xs, ys, true);
    const opened = openTour(order, xs, ys);
    const length = pathLength(opened, xs, ys, false);
    const improvement = greedyLength > 0 ? 1 - length / greedyLength : 0;
    return { order: opened, greedyLength, length, improvement, closedLength };
  }

  const api = { dist, pathLength, nearestNeighbor, nearestNeighbors, twoOpt, openTour, tspArt };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.TSP = api;
})(typeof window !== 'undefined' ? window : globalThis);
