# Playground plan

Small in-browser generators for discovering ideas for black-and-white line
drawings. They live on the site at `/playground/` so they can be shared.
(This file is excluded from the Jekyll build.)

## Conventions (every tool)

- One folder per tool: `playground/NAME/index.html` (front matter
  `layout: playground`, `script: /playground/NAME/NAME.js`). Add it to the list
  in `playground/index.md`.
- Tools register with the shared shell in `playground/playground.js`:
  `Playground.mount({ name, params, render(state, ctx) })`. The shell provides:
  - controls built from the `params` list (range, select, checkbox, image,
    hidden), with `show(state)` for conditional controls
  - seeded randomness (`ctx.rng`), so a seed + params always gives the same picture
  - every setting in the URL, so any view is a shareable link
  - **Shuffle** (random params in each param's `shuffle` range) and **New seed**
    (keys: `s` and `n`)
  - **Export SVG** and **Export PNG** (3000 px long side), each opened in a new tab
  - image uploads stay in the browser (never uploaded, not in the URL)
- Output line work as SVG wherever possible (strokes rather than pixels), so
  results fit the `svgs/` workflow and can be traced.
- Plain HTML/JS, no build step (GitHub Pages).

## Status

Done:
- [x] **Truchet tiles** (`/playground/truchet/`): quarter circles, straight cuts,
  diagonals; multi-strand ribbons; crossing/weave tiles; orientation patterns
  (random, noise, rings, diamonds, blocks, checker, image); two-colour fill;
  image halftoning by tile orientation; click a tile to flip it.

- [x] **Symmetry drawing pad** (`/playground/symmetry/`): all 17 wallpaper
  groups plus rosettes (n-fold turns, with or without mirrors); draw freehand,
  strokes are kept in the URL (compact varint encoding); undo/clear; adjustable
  cell shape for the oblique and rectangular groups; starts blank (no seed:
  the shell's `seeded: false`). Copies are `<use>` references to one motif group.
  Possible extensions: the 7 frieze groups (borders), showing mirror/glide
  lines and rotation centres as guides, flattening `<use>` on export.

Up next (suggested order):
- [ ] Poincaré disk tiler ({p,q}, drag to move through hyperbolic space)
- [ ] Line halftoner (spiral, wavy scanlines, crosshatch, single-line TSP path)

## Ideas backlog

### Non-Euclidean geometry
1. **Poincaré disk tiler**: pick {p,q}, render the hyperbolic tiling; drag to
   translate; edges only / alternating fills / one motif repeated (Circle Limit).
2. **Grid warper**: push a grid, concentric circles, or a simple drawing through
   conformal maps (z², 1/z, exp(z), Möbius with draggable poles).
3. **Spherical / fisheye perspective**: draggable 5- or 6-point curvilinear
   perspective grid as scaffolding.
4. **Torus / wraparound world**: draw in one cell, see it repeat as a torus,
   Klein bottle or projective plane (copies flip and mirror).

### Optical illusions
5. **Moiré playground**: stack 2–3 line fields (parallel, concentric, radial);
   rotate, scale, offset.
6. **Op-art line bender**: parallel lines displaced by hidden shapes or text
   (Riley / Vasarely).
7. **Impossible-figure builder**: isometric cubes/beams with joints that cheat
   depth (Penrose triangle, endless stairs).
8. **Contour-line relief**: horizontal scanlines lifted by a hidden surface or
   image (Joy Division look).

### Figure-ground
9. **Shared-edge generator**: one wavy line mirrored into a Rubin's-vase
   silhouette; randomize and look for faces on both sides.
10. **Negative-space flipper**: invert a shape, swap outline and gap,
    checkerboard across region boundaries.
11. **Escher morph strip**: a row of tiles morphing from a square to an
    interlocking creature outline.

### Halftoning and dithering, as line work
12. **Line halftoner**: tone from lines: variable-width spiral, amplitude-modulated
    scanlines, crosshatch density, concentric circles, single-line TSP portrait.
13. **Stippling / Voronoi stipple**: weighted Voronoi dots, or the cell edges
    (crackle glaze).
14. **Dither pattern lab**: Bayer, Floyd–Steinberg, Atkinson, blue noise at coarse
    resolution, each cell drawn as a chosen glyph.
15. **Truchet tiles**: done (see Status).

### Kaleidoscopes and symmetry
16. **Wallpaper-group drawing pad**: done, as the Symmetry drawing pad (see Status).
17. **Kaleidoscope over an image**: drag a mirror wedge over existing drawings.
18. **Spirograph / harmonograph**: gear ratios, pendulum damping.

### Tessellations
19. **Heesch tile editor**: deform one edge of a square/hex/triangle and the
    matching edges follow (translation, rotation, glide).
20. **Aperiodic tilings**: Penrose (kite/dart, rhombs), the hat monotile,
    substitution tilings step by step.
21. **Voronoi / Delaunay garden**: drag seeds, relax with Lloyd's algorithm.

### Wildcards
- Space-filling curves (Hilbert, Peano, Gosper), optionally image-bent
- L-systems and differential growth
- Flow-field streamlines (non-overlapping)
- Reaction-diffusion, thresholded or traced as contours
- Maze / labyrinth generator
- Random mashup: combine two generators (e.g. Truchet inside a Poincaré disk)
