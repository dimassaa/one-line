# ONE LINE

**Turn an image into one continuous line drawing in the browser.**

[![License: MIT](https://img.shields.io/badge/license-MIT-d8bd83)](LICENSE)
![Runtime dependencies: none](https://img.shields.io/badge/runtime_deps-0-d8bd83)
![Vanilla JS](https://img.shields.io/badge/vanilla-JS-d8bd83)

<p align="center">
  <img src="assets/demo.gif" alt="One Line drawing a portrait with a single animated stroke" width="780">
</p>

One Line takes a picture, finds the paths worth drawing, and links every path
into a single stroke that never lifts. The pen travels between contours; those
travel links are drawn faintly rather than hidden, so the line stays honest.

Open `index.html` and it runs. No build step, no server, no runtime
dependencies.

## Features

- **Two drawing engines** — topographic iso-contours (default) and a
  nearest-neighbour + 2-opt TSP stipple.
- **One continuous path** — contours are stitched, simplified, and chained
  with a block-level 2-opt.
- **Built-in subjects** — Vermeer's *Girl with a Pearl Earring* (public
  domain), a procedural sunflower, and a procedural night lake.
- **Your own image** — loaded locally in the browser; nothing is uploaded.
- **Animated by arc length** — the pen moves at a constant drawing speed.
- **Plotter-ready export** — SVG with separate ink and travel layers, plus PNG.
- **Zero runtime dependencies** — plain Canvas 2D and typed arrays.

## Quick start

```bash
git clone https://github.com/dimassaa/one-line.git
cd one-line
xdg-open index.html      # macOS: open index.html
```

Or serve it:

```bash
npm run serve            # python3 -m http.server 8000
# http://localhost:8000
```

`npm install` is only needed for the development screenshot helper. The app
itself loads no packages.

## Controls

| Control | Effect |
|---|---|
| **Method** | Topography or Stipple |
| **Subject** | Built-in images or your own upload |
| **Levels / Points** | Contour levels, or stipple point count |
| **Draw again** | New sampling/solve seed |
| **Replay stroke** | Redraw the same solved path |
| **Show source as ghost** | Faint source image under the line |
| **Animate the stroke** | Toggle the animation |
| **Export SVG / PNG** | Vector or raster download |

Keyboard: `Space` replays, `R` draws again with a new seed.

## The two engines

| Topography | Stipple |
|---|---|
| ![](assets/preview.jpg) | ![](assets/stipple.jpg) |
| Iso-brightness contours, stitched and chained into one stroke. | Weighted points connected by an approximate TSP tour. |

**Topography** is the primary mode. It reads as an etching or a contour map,
and handles faces, landscapes, and high-contrast subjects well.

**Stipple** is experimental. At the default point count it reads as texture
more than as a portrait; it is included because the tour engine is real,
tested, and fun to watch. Raise the point count for a denser result.

## How it works

```
image
  └─ luminance → separable box blur → tonal-quantile thresholds
       └─ marching squares → stitch by endpoint hash → Douglas–Peucker
            └─ chain contours (greedy + block 2-opt) → one stroke
                 └─ animate by arc length → SVG / PNG
```

1. **Field** — the image is read into a luminance array and blurred to
   suppress photographic noise.
2. **Thresholds** — contour levels are chosen by tonal quantile, not linear
   luminance, so a dark night scene still gets contours through the subject.
3. **Contours** — marching squares produces segments; a quantized endpoint
   hash stitches them into polylines, preferring the most collinear
   continuation at junctions.
4. **Simplify** — Douglas–Peucker removes redundant points.
5. **Chain** — greedy nearest endpoint, then block-level 2-opt: reverse a run
   of contours, flip each one, and shorten the travel links without breaking
   the contour order.
6. **Draw** — the path is animated by accumulated arc length. Inter-contour
   links render at 16% opacity and are marked as travel links in the SVG.

The stipple path is documented in [`tsp.js`](tsp.js): weighted reservoir
sampling, greedy nearest-neighbour, then 2-opt over k-nearest candidate lists.

## Project structure

```
index.html              UI shell
styles.css              visual system
app.js                  sources, sampling, UI, animation, exports
contour.js              marching squares, stitching, RDP, chaining
tsp.js                  nearest-neighbour + 2-opt tour engine
assets/                 portrait data, favicon, demo GIF, screenshots
test/test.js            dependency-free tour tests
test/shot.js            Playwright screenshot helper (dev only)
```

## Development

```bash
npm test                 # node test/test.js — 813 checks
npm run shot -- "index.html?static=1" /tmp/one-line.png
```

The screenshot helper needs `npm install` once (for `playwright-core`) and a
local Chrome/Chromium. It checks common Linux, macOS, and Windows locations;
set `CHROMIUM_PATH` if yours is elsewhere.

The page exposes `window.__oneLine` with `state`, `build`, `exportSVG`, and
`exportPNG` for inspection.

### URL parameters

| Parameter | Values | Meaning |
|---|---|---|
| `source` | `portrait`, `sunflower`, `mountains` | Built-in subject |
| `method` | `contour`, `stipple` | Drawing engine |
| `levels` | `4`–`18` | Contour levels |
| `points` | `1500`–`12000` | Stipple points |
| `static` | `1` | Skip the animation |
| `blur`, `eps`, `min`, `tmin`, `tmax` | numbers | Contour tuning knobs |

Example: `index.html?method=stipple&points=9000&static=1`.

## Deploying

The repo includes [`.github/workflows/pages.yml`](.github/workflows/pages.yml).
Push to `main`, then in **Settings → Pages** choose **GitHub Actions** as the
source. The workflow stages only the runtime files and publishes the site.

If you rename the repository, update `homepage`, `repository`, and `bugs` in
`package.json`, plus `og:url` and `og:image` in `index.html`.

## Limitations

- Topography is an abstraction, not a literal likeness. Fine text,
  low-contrast faces, and eyeglasses suffer most.
- Travel links between distant contours remain visible, albeit faint.
- Stipple mode is texture-first; the portrait is not its strength.
- Solving runs on the main thread, so a very large stipple solve can briefly
  block the UI.
- SVG export writes a white background rect by default; delete that line for
  a transparent plotter file.

## Licence and credits

MIT — see [LICENSE](LICENSE). Copyright © 2026 dimassaa.

Portrait: Johannes Vermeer, *Girl with a Pearl Earring* (c. 1665), public
domain. Retrieved from Wikimedia Commons, resized and re-encoded locally.
The sunflower and night-lake scenes are generated procedurally in `app.js`.

No third-party runtime libraries. `playwright-core` is a development-only
dependency for screenshots.
