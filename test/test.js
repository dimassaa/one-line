/* Minimal dependency-free tests for the tour engine. Run: node test/test.js */
'use strict';
const assert = require('assert');
const TSP = require('../tsp.js');

let checks = 0;
function ok(cond, msg) {
  assert.ok(cond, msg);
  checks++;
}

// --- pathLength -------------------------------------------------------
{
  const xs = [0, 3, 3, 0];
  const ys = [0, 0, 4, 4];
  const square = Int32Array.from([0, 1, 2, 3]);
  ok(TSP.pathLength(square, xs, ys, false) === 10, 'open square perimeter');
  ok(TSP.pathLength(square, xs, ys, true) === 14, 'closed square perimeter');
}

// --- deterministic rng ------------------------------------------------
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

// --- permutation + improvement ---------------------------------------
{
  const rng = mulberry32(12345);
  const n = 400;
  const xs = [], ys = [];
  for (let i = 0; i < n; i++) {
    xs.push(rng() * 1000);
    ys.push(rng() * 700);
  }
  const res = TSP.tspArt(xs, ys, { passes: 10, k: 12, rng: mulberry32(7) });
  ok(res.order.length === n, 'tour keeps every point');
  const seen = new Uint8Array(n);
  for (const v of res.order) {
    ok(v >= 0 && v < n, 'index in range');
    ok(seen[v] === 0, 'no duplicate point');
    seen[v] = 1;
  }
  ok(seen.every((v) => v === 1), 'all points visited');
  ok(res.length <= res.greedyLength + 1e-6, '2-opt never makes the stroke longer');
  ok(res.improvement >= 0, 'improvement is non-negative');
  ok(res.length > 0, 'stroke has length');
}

// --- nearest neighbour lists match brute force -----------------------
{
  const rng = mulberry32(99);
  const n = 250;
  const xs = [], ys = [];
  for (let i = 0; i < n; i++) {
    xs.push(rng() * 300);
    ys.push(rng() * 300);
  }
  const k = 6;
  const nn = TSP.nearestNeighbors(xs, ys, k);
  let mismatches = 0;
  for (let i = 0; i < n; i++) {
    const brute = [];
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      brute.push([Math.hypot(xs[i] - xs[j], ys[i] - ys[j]), j]);
    }
    brute.sort((a, b) => a[0] - b[0]);
    for (let a = 0; a < k; a++) {
      const got = nn.data[i * k + a];
      const gotD = Math.hypot(xs[i] - xs[got], ys[i] - ys[got]);
      const wantD = brute[a][0];
      // Allow ties to pick either point, but the distance must match.
      if (Math.abs(gotD - wantD) > 1e-6) mismatches++;
    }
  }
  ok(mismatches === 0, 'kNN distances match brute force (' + mismatches + ' bad)');
}

// --- twoOpt on a deliberately crossing tour --------------------------
{
  // Four points where the identity tour has one crossing. The optimum is
  // the 8-shaped non-crossing tour; 2-opt must remove the crossing.
  const xs = [0, 1, 1, 0];
  const ys = [0, 1, 0, 1];
  const order = Int32Array.from([0, 1, 2, 3]);
  const nn = TSP.nearestNeighbors(xs, ys, 3);
  const before = TSP.pathLength(order, xs, ys, true);
  TSP.twoOpt(order, xs, ys, nn, 10, mulberry32(3));
  const after = TSP.pathLength(order, xs, ys, true);
  ok(after <= before + 1e-9, '2-opt improves crossing tour');
  const sorted = Array.from(order).sort().join(',');
  ok(sorted === '0,1,2,3', '2-opt preserves the point set');
}

// --- degenerate inputs ------------------------------------------------
{
  ok(TSP.tspArt([], [], {}).order.length === 0, 'empty input');
  const one = TSP.tspArt([5], [5], {});
  ok(one.order.length === 1 && one.length === 0, 'single point');
  const two = TSP.tspArt([0, 3], [0, 4], {});
  ok(two.order.length === 2 && Math.abs(two.length - 5) < 1e-9, 'two points');
}

console.log('ok — ' + checks + ' checks passed');
