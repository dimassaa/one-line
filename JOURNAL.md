# JOURNAL — One Line

## 2026-12-08 14:43 — Start

Empty directory. One hour available. Goal: build one small, complete,
self-contained piece.

## 14:45 — Environment

Node 26, Python 3.14, ImageMagick, and a cached Playwright Chromium are
available. Network works. No git repository (and I did not create one).

## 14:46 — Project choice

**One Line** — a single-stroke drawing engine.

Take an image (a public-domain Vermeer portrait, a procedural scene, or an
upload), reduce it to a few thousand meaningful points, solve a continuous
path, and animate one line drawing the whole picture. Export a plotter-ready
SVG.

Why this: visual, algorithmically real, finishes inside the hour, and produces
a surprising artifact — a recognizable image made by a line that never lifts.

**Definition of done:** `index.html` opens directly in a browser, draws a
portrait with one continuous line, has working controls (subject, density,
replay, SVG/PNG export), a Node test for the path logic, and a README.

**Assumptions:** no build step, no external runtime dependencies; the portrait
is embedded as a data URL to avoid `file://` canvas tainting. Portrait source:
Wikimedia Commons, Vermeer, *Girl with a Pearl Earring* (1665), public domain.

## 14:47 — Data

Downloaded the 500×592 Wikimedia JPEG, resized to 440 px wide, quality 72
(33 KB), embedded as base64 in `assets/portrait-data.js`. Recorded the source
and public-domain status.

## 14:49–14:52 — First version: TSP stipple

Wrote `tsp.js` (nearest-neighbour + 2-opt with k-nearest candidate lists) and
the first UI. First screenshot: a uniform scribble. Two bugs found by testing:

1. `2-opt` used the tour **position** where it should have used the **point
   id** to look up candidate neighbours. Improvement was only 0.4%; after the
   fix it was ~13%.
2. kNN rings overlapped at grid borders, putting duplicate points into the
   candidate lists. Fixed by testing true Chebyshev ring distance.

Node tests now cover these (`test/test.js`).

## 14:54 — The stipple still did not read

Sampling was inverted for light ink on dark paper: it selected the dark
background. Flipped the tone term, then increased the candidate pool 14× to
get real density contrast. The point cloud finally showed the face, but the
TSP tour still read as a dense scribble, not a portrait. Root cause: a single
tour connects every point, so the eye sees the long connectors, not the tone.

## 14:58 — Pivot: topography

Decided to make **iso-contour drawing** the primary engine: extract
brightness contours with marching squares, stitch them into polylines,
simplify, and chain them into one stroke. This follows the image's structure
rather than hoping a stochastic point cloud assembles into a face.

Kept the TSP engine as an alternate "Stipple" mode instead of deleting the
work.

## 15:00 — contour.js

Implemented:

- separable box blur
- marching squares with saddle resolution
- endpoint-hash stitching with collinearity preference
- Douglas–Peucker simplification
- greedy nearest-endpoint chaining

First contour screenshot was recognizably a head and veil, but long straight
jumps between contours looked like scratches.

## 15:05 — Travel links

Added a block-level 2-opt over the chain (reverse a run of contours and flip
each one), then marked actual inter-contour connections. Rendering now draws
the main ink and the travel links separately: travel at 16% opacity, so the
stroke remains unbroken but the scratches recede. First attempt used a length
threshold and misclassified real contour segments; replaced with explicit
`jumpFlags` from the chain.

## 15:06–15:07 — Tonal thresholds

Linear thresholds missed dark scenes entirely (the night lake rendered only
the moon). Switched to **tonal-quantile thresholds**, then tightened the lower
quantile to 0.62 to keep the portrait's dark background from generating an
isolated contour island.

Final portrait: 4,056 points, 27,879 px of stroke, 81 contours, 65 travel
links, solved in ~0.13 s.

## 15:08 — Cleanup

Removed debug overlays and dead rendering code. Added README, preview image,
URL parameters, and source/licence notes.

## 15:10 — Verification

Playwright smoke test found a real bug: switching from Topography to Stipple
threw because the TSP result did not carry `xs`/`ys` (the contour result did).
Fixed by attaching the sampled coordinates to the TSP result. Re-ran:

- both methods render without console or page errors;
- contour: 4,056 points, 65 jumps;
- stipple: 7,000 points, 11.5% improvement over greedy;
- SVG and PNG downloads fire;
- `node test/test.js`: 813 checks pass.

## 15:10 — Final state

**Works:** topography portrait, procedural sunflower and night lake, custom
image upload, levels slider, replay, choreographed animation, ghost source
overlay, SVG and PNG export, Node tests, responsive layout.

**Honest gaps:** travel links are still visible; topography is an abstraction,
not a literal likeness; stipple mode reads as texture rather than a portrait;
no worker thread, so large solves can briefly block the UI.

**Run:** open `index.html`. No install, no server, no runtime dependencies.
`node test/test.js` verifies the tour engine.

No git repository was initialized (per instructions). `node_modules/` exists
only because `playwright-core` is used by the development screenshot helper;
the application itself loads none of it.

Finished in roughly 27 minutes of the available hour; stopped because the
definition of done was met rather than padding the result.

## 15:12–15:18 — GitHub preparation

- Added MIT `LICENSE` (copyright 2026 dimassaa) and package metadata:
  `one-line`, private, dev-only `playwright-core`.
- Rewrote `README.md` for a public audience: animated demo, both methods,
  controls, pipeline, project layout, tests, Pages deploy, limitations,
  credits.
- Added `.gitignore`, `.gitattributes`, `.editorconfig`, a favicon, Open Graph
  metadata, and a GitHub Pages workflow that stages only runtime files.
- Generated `assets/demo.gif` from a Playwright recording (ffmpeg, 780 px,
  75 frames, ~1.7 MB), plus `preview.jpg` and `stipple.jpg`.
- Made `test/shot.js` portable: common Chrome/Chromium locations plus
  `CHROMIUM_PATH`, no hard-coded home directory.
- Verified the staged Pages copy over HTTP: status 200, no console errors,
  portrait solved in 0.14 s.
- Commit: `feat: single-stroke image drawing studio`.
