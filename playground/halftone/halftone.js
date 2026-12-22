// Line halftoner: turn a picture into tone made only of lines.
//
// Styles: spiral, scanlines and concentric circles (tone as line width or as
// wiggle amplitude), crosshatch (more layers where darker), contour lines
// (isolines of the tone), one continuous line through weighted stipple
// points, halftone dots on a rotated screen, and stipple dots. The source is an uploaded image (read only in the browser) or a
// built-in test picture.
(function () {
  'use strict';

  const LONG = 1000; // long side of the sheet in SVG units

  const params = [
    { key: 'source', label: 'Picture', type: 'select', default: 'sphere',
      options: [['sphere', 'Test: lit sphere'], ['rings', 'Test: rings'], ['blobs', 'Test: blobs (seeded)'],
        ['gradient', 'Test: gradient'], ['upload', 'My image']] },
    { key: 'photo', label: 'Image', type: 'image', show: s => s.source === 'upload',
      hint: 'The image stays in your browser. It is not uploaded or saved in the link.' },
    { key: 'style', label: 'Style', type: 'select', default: 'spiral',
      options: [['spiral', 'Spiral'], ['scanlines', 'Scanlines'], ['circles', 'Concentric circles'],
        ['crosshatch', 'Crosshatch'], ['contours', 'Contour lines'], ['tsp', 'Single continuous line'],
        ['dots', 'Halftone dots'], ['stipple', 'Stipple dots']],
      shuffle: true },
    { key: 'mode', label: 'Tone shown by', type: 'select', default: 'width',
      options: [['width', 'Line width'], ['wiggle', 'Wiggle']],
      show: s => ['spiral', 'scanlines', 'circles'].includes(s.style), shuffle: true },
    { key: 'density', label: 'Lines across', type: 'range', min: 10, max: 200, step: 1, default: 60,
      show: s => s.style !== 'tsp' && s.style !== 'stipple', shuffle: [25, 110] },
    { key: 'points', label: 'Points', type: 'range', min: 200, max: 6000, step: 100, default: 2500,
      show: s => s.style === 'tsp' || s.style === 'stipple', shuffle: [800, 4000] },
    { key: 'angle', label: 'Angle', type: 'range', min: 0, max: 180, step: 1, default: 0,
      show: s => ['scanlines', 'crosshatch', 'dots'].includes(s.style), shuffle: true },
    { key: 'dotFill', label: 'Dots', type: 'select', default: 'filled',
      options: [['filled', 'Filled'], ['outlined', 'Outlined']],
      show: s => s.style === 'dots', shuffle: true },
    { key: 'dotSize', label: 'Dot size', type: 'range', min: 1, max: 16, step: 0.5, default: 5,
      show: s => s.style === 'stipple', shuffle: [3, 9] },
    { key: 'relax', label: 'Even out the points', type: 'checkbox', default: true,
      show: s => s.style === 'stipple' || s.style === 'tsp' },
    { key: 'wiggles', label: 'Wiggles per line gap', type: 'range', min: 0.2, max: 4, step: 0.1, default: 1.2,
      show: s => ['spiral', 'scanlines', 'circles'].includes(s.style) && s.mode === 'wiggle', shuffle: [0.5, 2.5] },
    { key: 'layers', label: 'Hatch layers', type: 'range', min: 1, max: 4, step: 1, default: 3,
      show: s => s.style === 'crosshatch', shuffle: true },
    { key: 'levels', label: 'Contour levels', type: 'range', min: 2, max: 24, step: 1, default: 8,
      show: s => s.style === 'contours', shuffle: [4, 14] },
    { key: 'lineWidth', label: 'Line weight', type: 'range', min: 0.3, max: 8, step: 0.1, default: 1.2, shuffle: [0.6, 3],
      show: s => !(s.style === 'stipple' || (s.style === 'dots' && s.dotFill === 'filled')) },
    { key: 'brightness', label: 'Brightness', type: 'range', min: -0.5, max: 0.5, step: 0.01, default: 0 },
    { key: 'contrast', label: 'Contrast', type: 'range', min: 0.2, max: 3, step: 0.05, default: 1 },
    { key: 'invert', label: 'Invert', type: 'checkbox', default: false },
  ];

  // --- sources: functions (u, v) in 0..1 -> lightness 0..1 -------------------

  function valueNoise(rng, n) {
    const g = Array.from({ length: (n + 2) * (n + 2) }, () => rng());
    const s = t => t * t * (3 - 2 * t);
    return (u, v) => {
      const x = u * n, y = v * n, x0 = Math.floor(x), y0 = Math.floor(y);
      const tx = s(x - x0), ty = s(y - y0), at = (i, j) => g[j * (n + 2) + i];
      const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * tx;
      const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * tx;
      return a + (b - a) * ty;
    };
  }

  let imageCache = { img: null, data: null };
  function imageSampler(img) {
    if (imageCache.img !== img) {
      const scale = 500 / Math.max(img.width, img.height);
      const w = Math.max(1, Math.round(img.width * scale)), h = Math.max(1, Math.round(img.height * scale));
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      const px = ctx.getImageData(0, 0, w, h).data;
      const lum = new Float32Array(w * h);
      for (let i = 0; i < lum.length; i++) lum[i] = (0.2126 * px[4 * i] + 0.7152 * px[4 * i + 1] + 0.0722 * px[4 * i + 2]) / 255;
      imageCache = { img, data: { w, h, lum } };
    }
    const { w, h, lum } = imageCache.data;
    return (u, v) => {
      // Bilinear sample.
      const x = Math.min(w - 1.001, Math.max(0, u * w - 0.5)), y = Math.min(h - 1.001, Math.max(0, v * h - 0.5));
      const x0 = Math.floor(x), y0 = Math.floor(y), tx = x - x0, ty = y - y0;
      const at = (i, j) => lum[j * w + i];
      const a = at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx;
      const b = at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx;
      return a * (1 - ty) + b * ty;
    };
  }

  function source(st, rng, images) {
    switch (st.source) {
      case 'upload':
        if (!images.photo) return null;
        return { aspect: images.photo.width / images.photo.height, light: imageSampler(images.photo) };
      case 'rings':
        return { aspect: 1, light: (u, v) => 0.5 + 0.5 * Math.cos(Math.hypot(u - 0.5, v - 0.5) * 28) };
      case 'blobs': {
        const n1 = valueNoise(rng, 4), n2 = valueNoise(rng, 9);
        return { aspect: 1, light: (u, v) => Math.min(1, Math.max(0, (0.7 * n1(u, v) + 0.3 * n2(u, v) - 0.5) * 2.2 + 0.5)) };
      }
      case 'gradient':
        return { aspect: 1, light: u => u };
      default:
        // A sphere lit from the upper left, on a light background.
        return { aspect: 1, light: (u, v) => {
          const x = (u - 0.5) / 0.4, y = (v - 0.5) / 0.4, r2 = x * x + y * y;
          if (r2 > 1) return 0.92;
          const z = Math.sqrt(1 - r2);
          const lx = -0.5, ly = -0.6, lz = 0.62, ln = Math.hypot(lx, ly, lz);
          return Math.max(0, (x * lx + y * ly + z * lz) / ln) * 0.95 + 0.03;
        } };
    }
  }

  // --- path helpers -----------------------------------------------------------

  const f = n => +n.toFixed(1);

  function polyline(pts) {
    if (pts.length < 2) return '';
    let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
    for (let i = 1; i < pts.length; i++) d += `L${f(pts[i][0])} ${f(pts[i][1])}`;
    return d;
  }

  // Unit normals of a polyline (from neighbouring points).
  function normals(pts) {
    return pts.map((p, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      const dx = b[0] - a[0], dy = b[1] - a[1], n = Math.hypot(dx, dy) || 1;
      return [-dy / n, dx / n];
    });
  }

  // Split a sampled path into the runs that lie inside the sheet (plus a margin).
  function runsInside(pts, W, H, m) {
    const runs = [];
    let cur = [];
    pts.forEach(p => {
      if (p[0] >= -m && p[0] <= W + m && p[1] >= -m && p[1] <= H + m) cur.push(p);
      else if (cur.length) { runs.push(cur); cur = []; }
    });
    if (cur.length) runs.push(cur);
    return runs.filter(r => r.length > 1);
  }

  // Sampled guide paths for the modulated styles.
  function guides(st, W, H, gap, step) {
    const paths = [];
    const cx = W / 2, cy = H / 2, Rmax = Math.hypot(W, H) / 2 + gap;
    if (st.style === 'scanlines') {
      const a = st.angle * Math.PI / 180, t = [Math.cos(a), Math.sin(a)], n = [-t[1], t[0]];
      for (let o = -Rmax; o <= Rmax; o += gap) {
        const pts = [];
        for (let s = -Rmax; s <= Rmax; s += step) pts.push([cx + n[0] * o + t[0] * s, cy + n[1] * o + t[1] * s]);
        paths.push(pts);
      }
    } else if (st.style === 'circles') {
      for (let r = gap / 2; r <= Rmax; r += gap) {
        const count = Math.max(12, Math.ceil(2 * Math.PI * r / step));
        const pts = [];
        for (let i = 0; i <= count; i++) {
          const t = 2 * Math.PI * i / count;
          pts.push([cx + r * Math.cos(t), cy + r * Math.sin(t)]);
        }
        paths.push(pts);
      }
    } else {
      // Archimedean spiral: one line gap between turns.
      const pts = [];
      let t = 0.5;
      for (;;) {
        const r = gap * t / (2 * Math.PI);
        if (r > Rmax) break;
        pts.push([cx + r * Math.cos(t), cy + r * Math.sin(t)]);
        t += step / Math.max(r, step);
      }
      paths.push(pts);
    }
    return paths.flatMap(p => runsInside(p, W, H, gap));
  }

  // Marching squares over a darkness grid; returns one path string of segments.
  function contours(dark, W, H, levels) {
    const cols = 180, rows = Math.max(2, Math.round(cols * H / W));
    const gx = W / cols, gy = H / rows;
    const grid = new Float32Array((cols + 1) * (rows + 1));
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) grid[j * (cols + 1) + i] = dark(i * gx, j * gy);
    const out = [];
    for (let k = 0; k < levels; k++) {
      const th = (k + 0.5) / levels;
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          const a = grid[j * (cols + 1) + i], b = grid[j * (cols + 1) + i + 1];
          const c = grid[(j + 1) * (cols + 1) + i + 1], d = grid[(j + 1) * (cols + 1) + i];
          const x = i * gx, y = j * gy;
          const lerp = (p, q) => (th - p) / (q - p);
          // Crossing points on the four cell edges: top, right, bottom, left.
          const pts = [];
          if ((a < th) !== (b < th)) pts.push([x + gx * lerp(a, b), y]);
          if ((b < th) !== (c < th)) pts.push([x + gx, y + gy * lerp(b, c)]);
          if ((d < th) !== (c < th)) pts.push([x + gx * lerp(d, c), y + gy]);
          if ((a < th) !== (d < th)) pts.push([x, y + gy * lerp(a, d)]);
          if (pts.length === 2) out.push(polyline(pts));
          else if (pts.length === 4) {
            // Saddle: pair the crossings by the cell's average.
            const mid = (a + b + c + d) / 4 >= th;
            const above = a >= th;
            if (mid === above) { out.push(polyline([pts[0], pts[1]])); out.push(polyline([pts[2], pts[3]])); }
            else { out.push(polyline([pts[0], pts[3]])); out.push(polyline([pts[1], pts[2]])); }
          }
        }
      }
    }
    return out.join('');
  }

  // Weighted stipple points joined into one path by nearest-neighbour order.
  function singleLine(pts, W, H) {
    if (pts.length < 2) return '';
    // Nearest neighbour, using a coarse grid of buckets to stay fast.
    const cell = Math.sqrt(W * H / pts.length) * 1.5;
    const gc = Math.ceil(W / cell) + 1, gr = Math.ceil(H / cell) + 1;
    const buckets = Array.from({ length: gc * gr }, () => []);
    pts.forEach((p, i) => buckets[Math.floor(p[1] / cell) * gc + Math.floor(p[0] / cell)].push(i));
    const used = new Uint8Array(pts.length);
    const order = [0];
    used[0] = 1;
    let cur = 0;
    for (let n = 1; n < pts.length; n++) {
      const [px, py] = pts[cur];
      const ci = Math.floor(px / cell), cj = Math.floor(py / cell);
      let best = -1, bestD = Infinity;
      for (let ring = 0; ring < Math.max(gc, gr); ring++) {
        for (let j = cj - ring; j <= cj + ring; j++) {
          for (let i = ci - ring; i <= ci + ring; i++) {
            if (i < 0 || j < 0 || i >= gc || j >= gr) continue;
            if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== ring) continue;
            for (const k of buckets[j * gc + i]) {
              if (used[k]) continue;
              const d = (pts[k][0] - px) ** 2 + (pts[k][1] - py) ** 2;
              if (d < bestD) { bestD = d; best = k; }
            }
          }
        }
        // Anything in a further ring is at least `ring * cell` away.
        if (best >= 0 && Math.sqrt(bestD) <= ring * cell) break;
      }
      used[best] = 1;
      order.push(best);
      cur = best;
    }
    twoOpt(order, pts, buckets, cell, gc, gr);
    // Smooth: quadratic curves through the midpoints.
    const P = order.map(i => pts[i]);
    let d = `M${f(P[0][0])} ${f(P[0][1])}`;
    for (let i = 1; i < P.length - 1; i++) {
      d += `Q${f(P[i][0])} ${f(P[i][1])} ${f((P[i][0] + P[i + 1][0]) / 2)} ${f((P[i][1] + P[i + 1][1]) / 2)}`;
    }
    return d + `L${f(P[P.length - 1][0])} ${f(P[P.length - 1][1])}`;
  }

  // 2-opt: reverse stretches of the route wherever that makes it shorter,
  // trying only each point's near neighbours. This removes the long jumps
  // nearest-neighbour ordering leaves behind. Stops after a time budget.
  function twoOpt(order, pts, buckets, cell, gc, gr) {
    const n = order.length;
    const K = 8;
    const dist = (i, j) => Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]);
    const near = pts.map((p, idx) => {
      const ci = Math.floor(p[0] / cell), cj = Math.floor(p[1] / cell);
      const cand = [];
      for (let j = cj - 1; j <= cj + 1; j++) {
        for (let i = ci - 1; i <= ci + 1; i++) {
          if (i < 0 || j < 0 || i >= gc || j >= gr) continue;
          for (const k of buckets[j * gc + i]) if (k !== idx) cand.push(k);
        }
      }
      return cand.sort((a, b) => dist(idx, a) - dist(idx, b)).slice(0, K);
    });
    const pos = new Int32Array(pts.length);
    order.forEach((p, i) => { pos[p] = i; });
    const reverse = (i, j) => {
      for (; i < j; i++, j--) {
        const t = order[i]; order[i] = order[j]; order[j] = t;
        pos[order[i]] = i; pos[order[j]] = j;
      }
    };
    const deadline = performance.now() + 400;
    for (let pass = 0, improved = true; improved && pass < 20; pass++) {
      improved = false;
      for (let i = 0; i < n - 1; i++) {
        if ((i & 255) === 0 && performance.now() > deadline) return;
        const a = order[i], b = order[i + 1];
        const ab = dist(a, b);
        for (const c of near[a]) {
          const j = pos[c];
          if (j <= i + 1) continue;
          // Replace a-b and c-d with a-c and b-d (d is past the end for the last point).
          const gain = j + 1 < n
            ? ab + dist(c, order[j + 1]) - dist(a, c) - dist(b, order[j + 1])
            : ab - dist(a, c);
          if (gain > 1e-6) { reverse(i + 1, j); improved = true; break; }
        }
      }
    }
  }

  // --- dots -------------------------------------------------------------------

  // A full circle as path data (two half arcs).
  const circle = (x, y, r) => `M${f(x - r)} ${f(y)}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0`;

  // Classic halftone screen: dots on a rotated grid, each with an area
  // proportional to the darkness under it.
  function halftoneDots(st, dark, W, H, gap, lw) {
    const a = st.angle * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
    const cx = W / 2, cy = H / 2, reach = Math.hypot(W, H) / 2 + gap;
    const outlined = st.dotFill === 'outlined';
    const dots = [];
    for (let v = -reach; v <= reach; v += gap) {
      for (let u = -reach; u <= reach; u += gap) {
        const x = cx + u * ca - v * sa, y = cy + u * sa + v * ca;
        if (x < -gap || y < -gap || x > W + gap || y > H + gap) continue;
        const d = dark(Math.min(W, Math.max(0, x)), Math.min(H, Math.max(0, y)));
        // Area = d * gap² (so full black just covers the cell).
        let r = gap * Math.sqrt(d / Math.PI);
        if (outlined) r -= lw / 2;
        if (r < 0.3) continue;
        dots.push(circle(x, y, r));
      }
    }
    return outlined
      ? `<path d="${dots.join('')}" fill="none" stroke="#000" stroke-width="${lw}" clip-path="url(#sheet)"/>`
      : `<path d="${dots.join('')}" fill="#000" clip-path="url(#sheet)"/>`;
  }

  // Points scattered by darkness, optionally evened out with a few rounds of
  // weighted Lloyd relaxation (each point moves to the darkness-weighted centre
  // of the area closest to it), which removes clumps and gaps.
  function stipplePoints(dark, W, H, count, rng, relax) {
    // Stratified scatter: about one cell per point; each cell gets its share of
    // the points (by darkness², with the rounding error carried along a
    // serpentine path), placed at random inside the cell. Far fewer clumps and
    // gaps than plain random sampling.
    const cw = Math.max(1, Math.round(Math.sqrt(count * W / H))), ch = Math.max(1, Math.round(count / cw));
    const cx = W / cw, cy = H / ch;
    const weight = new Float64Array(cw * ch);
    let total = 0;
    for (let j = 0; j < ch; j++) {
      for (let i = 0; i < cw; i++) {
        let w = 0;
        for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) w += dark((i + 0.25 + 0.5 * a) * cx, (j + 0.25 + 0.5 * b) * cy) ** 2;
        weight[j * cw + i] = w / 4;
        total += w / 4;
      }
    }
    const pts = [];
    if (total <= 0) return pts;
    let carry = 0;
    for (let j = 0; j < ch; j++) {
      for (let n = 0; n < cw; n++) {
        const i = j % 2 ? cw - 1 - n : n;
        const want = count * weight[j * cw + i] / total + carry;
        const k = Math.max(0, Math.round(want));
        carry = want - k;
        for (let m = 0; m < k; m++) pts.push([(i + rng()) * cx, (j + rng()) * cy]);
      }
    }
    if (!relax || pts.length < 3) return pts;

    // Sample the darkness once on a grid.
    // About 25 samples per point, so each point's centre is measured finely.
    const G = Math.round(Math.min(450, Math.max(160, Math.sqrt(25 * pts.length * W / H))));
    const gw = G, gh = Math.max(1, Math.round(G * H / W));
    const sx = W / gw, sy = H / gh;
    const samples = [];
    for (let j = 0; j < gh; j++) {
      for (let i = 0; i < gw; i++) {
        // Same weighting (darkness²) as the scattering, so relaxing evens the
        // points out without pushing them into the light areas.
        const x = (i + 0.5) * sx, y = (j + 0.5) * sy, w = dark(x, y) ** 2;
        if (w > 1e-4) samples.push(x, y, w);
      }
    }
    const deadline = performance.now() + 900;
    for (let iter = 0; iter < 30 && performance.now() < deadline; iter++) {
      const cell = Math.sqrt(W * H / pts.length);
      const cw = Math.ceil(W / cell) + 1, ch = Math.ceil(H / cell) + 1;
      const buckets = Array.from({ length: cw * ch }, () => []);
      pts.forEach((p, k) => {
        const i = Math.min(cw - 1, Math.max(0, Math.floor(p[0] / cell)));
        const j = Math.min(ch - 1, Math.max(0, Math.floor(p[1] / cell)));
        buckets[j * cw + i].push(k);
      });
      const acc = new Float64Array(pts.length * 3);
      for (let s = 0; s < samples.length; s += 3) {
        const x = samples[s], y = samples[s + 1], w = samples[s + 2];
        const ci = Math.floor(x / cell), cj = Math.floor(y / cell);
        let best = -1, bestD = Infinity;
        for (let ring = 0; ring < Math.max(cw, ch); ring++) {
          for (let j = cj - ring; j <= cj + ring; j++) {
            for (let i = ci - ring; i <= ci + ring; i++) {
              if (i < 0 || j < 0 || i >= cw || j >= ch) continue;
              if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== ring) continue;
              for (const k of buckets[j * cw + i]) {
                const d = (pts[k][0] - x) ** 2 + (pts[k][1] - y) ** 2;
                if (d < bestD) { bestD = d; best = k; }
              }
            }
          }
          if (best >= 0 && Math.sqrt(bestD) <= ring * cell) break;
        }
        acc[best * 3] += x * w; acc[best * 3 + 1] += y * w; acc[best * 3 + 2] += w;
      }
      pts.forEach((p, k) => {
        const w = acc[k * 3 + 2];
        if (w > 0) { p[0] = acc[k * 3] / w; p[1] = acc[k * 3 + 1] / w; }
      });
    }
    return pts;
  }

  // --- render ---------------------------------------------------------------

  function render(st, { rng, images }) {
    const src = source(st, rng, images);
    const aspect = src ? src.aspect : 1;
    const W = aspect >= 1 ? LONG : LONG * aspect, H = aspect >= 1 ? LONG / aspect : LONG;
    const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(W)} ${f(H)}" width="${f(W)}" height="${f(H)}">`];
    out.push(`<defs><clipPath id="sheet"><rect width="${f(W)}" height="${f(H)}"/></clipPath></defs>`);
    out.push(`<rect width="${f(W)}" height="${f(H)}" fill="#fff"/>`);
    if (!src) {
      out.push(`<text class="pg-guide" x="${f(W / 2)}" y="${f(H / 2)}" text-anchor="middle" font-size="24" font-family="sans-serif" fill="#57606a">Choose an image in the panel</text>`);
      return out.join('') + '</svg>';
    }

    // Darkness 0 (paper) .. 1 (ink) at a sheet point, after the adjustments.
    const dark = (x, y) => {
      if (x < 0 || y < 0 || x > W || y > H) return 0;
      let L = src.light(x / W, y / H);
      L = (L - 0.5) * st.contrast + 0.5 + st.brightness;
      L = Math.min(1, Math.max(0, L));
      return st.invert ? L : 1 - L;
    };

    const lw = st.lineWidth;
    const stroke = d => `<path d="${d}" fill="none" stroke="#000" stroke-width="${lw}" stroke-linecap="round" stroke-linejoin="round" clip-path="url(#sheet)"/>`;
    const gap = Math.max(W, H) / st.density;

    if (st.style === 'contours') {
      out.push(stroke(contours(dark, W, H, st.levels)));
    } else if (st.style === 'tsp') {
      out.push(stroke(singleLine(stipplePoints(dark, W, H, st.points, rng, st.relax), W, H)));
    } else if (st.style === 'stipple') {
      const r = st.dotSize / 2;
      const pts = stipplePoints(dark, W, H, st.points, rng, st.relax);
      out.push(`<path d="${pts.map(p => circle(p[0], p[1], r)).join('')}" fill="#000"/>`);
    } else if (st.style === 'dots') {
      out.push(halftoneDots(st, dark, W, H, gap, lw));
    } else if (st.style === 'crosshatch') {
      const step = Math.max(1.5, gap / 4);
      const offsets = [0, 90, 45, -45];
      const segs = [];
      for (let k = 0; k < st.layers; k++) {
        const th = (k + 1) / (st.layers + 1);
        const lines = guides({ style: 'scanlines', angle: st.angle + offsets[k] }, W, H, gap, step);
        lines.forEach(run => {
          let cur = [];
          run.forEach(p => {
            if (dark(p[0], p[1]) > th) cur.push(p);
            else { if (cur.length > 1) segs.push(polyline(cur)); cur = []; }
          });
          if (cur.length > 1) segs.push(polyline(cur));
        });
      }
      out.push(stroke(segs.join('')));
    } else if (st.mode === 'wiggle') {
      const step = Math.max(1, gap / (st.wiggles * 10));
      const amp = gap * 0.48;
      const k = 2 * Math.PI * st.wiggles / gap; // phase per unit length
      const paths = guides(st, W, H, gap, step).map(run => {
        const ns = normals(run);
        let s = 0;
        return polyline(run.map((p, i) => {
          if (i > 0) s += Math.hypot(p[0] - run[i - 1][0], p[1] - run[i - 1][1]);
          const o = amp * dark(p[0], p[1]) * Math.sin(k * s);
          return [p[0] + ns[i][0] * o, p[1] + ns[i][1] * o];
        }));
      });
      out.push(stroke(paths.join('')));
    } else {
      // Width: each line becomes a filled ribbon, thin in light areas and up to
      // nearly the full gap in the darkest.
      const step = Math.max(1.5, gap / 5);
      const wMax = gap * 0.92;
      const shapes = guides(st, W, H, gap, step).map(run => {
        const ns = normals(run);
        const left = [], right = [];
        run.forEach((p, i) => {
          const w = (Math.min(lw, wMax) + dark(p[0], p[1]) * Math.max(0, wMax - lw)) / 2;
          left.push([p[0] + ns[i][0] * w, p[1] + ns[i][1] * w]);
          right.push([p[0] - ns[i][0] * w, p[1] - ns[i][1] * w]);
        });
        return polyline([...left, ...right.reverse()]) + 'Z';
      });
      out.push(`<path d="${shapes.join('')}" fill="#000" clip-path="url(#sheet)"/>`);
    }
    out.push('</svg>');
    return out.join('');
  }

  Playground.mount({
    name: 'halftone',
    params,
    render,
    help: 'Pick a style, then choose "My image" to use your own picture. Simple, high-contrast pictures work best; ' +
      'raise the contrast if the result looks flat.',
  });
})();
