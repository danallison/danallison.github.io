// Op-art lines: a family of plain lines bent by a hidden shape.
//
// The hidden shape is a height map h(x, y) in 0..1 (a disc, a word, hills, a
// picture...), rasterized onto a grid and blurred by "Softness". Each line is
// sampled into points, and every point is moved according to h: pushed along
// the line's normal (half a spacing gives Vasarely's shifted stripes), rippled,
// pulled through a lens, thickened, or lifted into a relief with the hidden
// parts removed (the Joy Division look).
(function () {
  'use strict';

  const LONG = 1000;
  const G = 500; // height-map grid on the long side

  const params = [
    { key: 'heading1', label: 'Lines', type: 'heading' },
    { key: 'family', label: 'Pattern', type: 'select', default: 'lines',
      options: [['lines', 'Parallel lines'], ['circles', 'Circles'], ['squares', 'Squares'],
        ['spokes', 'Spokes'], ['spiral', 'Spiral']], shuffle: true, show: s => s.effect !== 'relief' },
    { key: 'spacing', label: 'Spacing', type: 'range', min: 4, max: 60, step: 0.5, default: 14, shuffle: [8, 24],
      show: s => s.family !== 'spokes' || s.effect === 'relief' },
    { key: 'spokes', label: 'Spokes', type: 'range', min: 12, max: 360, step: 1, default: 90, shuffle: [48, 180],
      show: s => s.family === 'spokes' && s.effect !== 'relief' },
    { key: 'angle', label: 'Angle', type: 'range', min: -90, max: 90, step: 1, default: 0, shuffle: [-90, 90],
      show: s => s.family === 'lines' && s.effect !== 'relief' },
    { key: 'lineWidth', label: 'Line width', type: 'range', min: 0.5, max: 12, step: 0.1, default: 2.5, shuffle: [1.5, 5] },

    { key: 'heading2', label: 'Hidden shape', type: 'heading' },
    { key: 'shape', label: 'Shape', type: 'select', default: 'disc',
      options: [['disc', 'Disc'], ['ring', 'Ring'], ['square', 'Square'], ['diamond', 'Diamond'],
        ['dome', 'Dome (smooth)'], ['text', 'Word'], ['hills', 'Random hills'], ['upload', 'Upload a picture']],
      shuffle: ['disc', 'ring', 'square', 'diamond', 'dome', 'text', 'hills'] },
    { key: 'text', label: 'Word', type: 'text', default: 'LOOK', maxLength: 24, show: s => s.shape === 'text' },
    { key: 'photo', label: 'Picture', type: 'image', show: s => s.shape === 'upload',
      hint: 'Dark parts count as raised. Stays in your browser.' },
    { key: 'size', label: 'Size', type: 'range', min: 0.1, max: 1.2, step: 0.01, default: 0.6, shuffle: [0.35, 0.8],
      show: s => s.shape !== 'upload' },
    { key: 'soft', label: 'Softness', type: 'range', min: 0, max: 150, step: 1, default: 0, shuffle: [0, 60] },
    { key: 'invert', label: 'Invert (bend the outside)', type: 'checkbox', default: false, shuffle: 0.2 },
    { key: 'cx', label: 'x', type: 'hidden', default: 0 },
    { key: 'cy', label: 'y', type: 'hidden', default: 0 },

    { key: 'heading3', label: 'Effect', type: 'heading' },
    { key: 'effect', label: 'Effect', type: 'select', default: 'push',
      options: [['push', 'Push sideways'], ['ripple', 'Ripple'], ['lens', 'Lens'],
        ['weight', 'Thicken'], ['relief', 'Relief (lift, hide what is behind)']], shuffle: true },
    { key: 'amount', label: 'Amount', type: 'range', min: -3, max: 3, step: 0.05, default: 0.5, shuffle: [-1.5, 1.5] },
    { key: 'wave', label: 'Ripple length', type: 'range', min: 4, max: 200, step: 1, default: 30, shuffle: [10, 80],
      show: s => s.effect === 'ripple' },
    { key: 'aspect', label: 'Sheet', type: 'select', default: 'square',
      options: [['square', 'Square'], ['portrait', 'A5 portrait'], ['landscape', 'A5 landscape'], ['circle', 'Circle']] },
  ];

  // --- the hidden height map -------------------------------------------------

  // Three box blurs ≈ a Gaussian of standard deviation sigma (grid cells).
  function blur(a, w, h, sigma) {
    if (sigma < 0.5) return a;
    const r = Math.max(1, Math.round(Math.sqrt(4 * sigma * sigma + 1) - 1) / 2 | 0);
    const tmp = new Float32Array(a.length);
    const pass = (src, dst, horizontal) => {
      const n = horizontal ? w : h, lines = horizontal ? h : w;
      for (let l = 0; l < lines; l++) {
        const at = i => horizontal ? l * w + i : i * w + l;
        let sum = 0;
        for (let i = -r; i <= r; i++) sum += src[at(Math.min(n - 1, Math.max(0, i)))];
        for (let i = 0; i < n; i++) {
          dst[at(i)] = sum / (2 * r + 1);
          sum += src[at(Math.min(n - 1, i + r + 1))] - src[at(Math.max(0, i - r))];
        }
      }
    };
    for (let k = 0; k < 3; k++) { pass(a, tmp, true); pass(tmp, a, false); }
    return a;
  }

  let cache = { key: null };

  function heightMap(st, W, H, rng, images) {
    const gw = Math.round(G * W / LONG), gh = Math.round(G * H / LONG), k = G / LONG;
    const key = [st.shape, st.text, st.size, st.soft, st.cx, st.cy, W, H, st.seed,
      st.shape === 'upload' ? images.photo && images.photo.src : ''].join('|');
    if (cache.key === key) return cache.map;

    let a = new Float32Array(gw * gh);
    const cx = (W / 2 + st.cx) * k, cy = (H / 2 + st.cy) * k, R = st.size * Math.min(W, H) / 2 * k;
    if (st.shape === 'dome' || st.shape === 'hills') {
      const bumps = st.shape === 'dome' ? [[cx, cy, R]]
        : Array.from({ length: 7 }, () => [cx + (rng() - 0.5) * gw * 0.9, cy + (rng() - 0.5) * gh * 0.9, R * (0.25 + rng() * 0.45)]);
      for (let j = 0; j < gh; j++) {
        for (let i = 0; i < gw; i++) {
          let v = 0;
          bumps.forEach(([bx, by, br]) => {
            const d2 = ((i - bx) ** 2 + (j - by) ** 2) / (br * br);
            v = st.shape === 'dome' ? Math.max(v, Math.sqrt(Math.max(0, 1 - d2))) : v + Math.exp(-d2 * 2);
          });
          a[j * gw + i] = Math.min(1, v);
        }
      }
    } else if (st.shape !== 'upload' || images.photo) {
      const c = document.createElement('canvas');
      c.width = gw; c.height = gh;
      const g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, gw, gh);
      g.fillStyle = '#000';
      g.beginPath();
      if (st.shape === 'disc') g.arc(cx, cy, R, 0, 2 * Math.PI);
      else if (st.shape === 'ring') { g.arc(cx, cy, R, 0, 2 * Math.PI); g.arc(cx, cy, R * 0.55, 0, 2 * Math.PI, true); }
      else if (st.shape === 'square') g.rect(cx - R * 0.85, cy - R * 0.85, R * 1.7, R * 1.7);
      else if (st.shape === 'diamond') { g.moveTo(cx, cy - R); g.lineTo(cx + R, cy); g.lineTo(cx, cy + R); g.lineTo(cx - R, cy); g.closePath(); }
      g.fill('evenodd');
      if (st.shape === 'text') {
        const word = (st.text || ' ').toUpperCase();
        g.font = `900 100px "Arial Black", "Helvetica Neue", Arial, sans-serif`;
        const m = g.measureText(word);
        const size = 100 * Math.min(2 * R / Math.max(1, m.width), 1.6 * R / 72);
        g.font = `900 ${size}px "Arial Black", "Helvetica Neue", Arial, sans-serif`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(word, cx, cy);
      }
      if (st.shape === 'upload') {
        const img = images.photo, s = Math.max(gw / img.width, gh / img.height);
        g.drawImage(img, (gw - img.width * s) / 2 + st.cx * k, (gh - img.height * s) / 2 + st.cy * k, img.width * s, img.height * s);
      }
      const px = g.getImageData(0, 0, gw, gh).data;
      for (let i = 0; i < gw * gh; i++) {
        a[i] = 1 - (0.299 * px[4 * i] + 0.587 * px[4 * i + 1] + 0.114 * px[4 * i + 2]) / 255;
      }
    }
    a = blur(a, gw, gh, st.soft * k / 2);

    const at = (i, j) => a[Math.min(gh - 1, Math.max(0, j)) * gw + Math.min(gw - 1, Math.max(0, i))];
    const sample = (x, y) => {
      const u = x * k - 0.5, v = y * k - 0.5, i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
      const top = at(i, j) + (at(i + 1, j) - at(i, j)) * fu;
      const bot = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * fu;
      return top + (bot - top) * fv;
    };
    let maxSlope = 1e-6;
    for (let j = 1; j < gh - 1; j++) {
      for (let i = 1; i < gw - 1; i++) {
        const g2 = (a[j * gw + i + 1] - a[j * gw + i - 1]) ** 2 + (a[(j + 1) * gw + i] - a[(j - 1) * gw + i]) ** 2;
        if (g2 > maxSlope) maxSlope = g2;
      }
    }
    sample.maxSlope = Math.sqrt(maxSlope) / 2 * k; // per sheet unit
    cache = { key, map: sample };
    return sample;
  }

  // --- the base lines: arrays of points, sampled every `step` ----------------

  function baseLines(st, W, H, step) {
    const cx = W / 2, cy = H / 2, reach = Math.hypot(W, H) / 2 + st.spacing * 4;
    const lines = [];
    const family = st.effect === 'relief' ? 'relief' : st.family;
    if (family === 'lines' || family === 'relief') {
      const a = family === 'relief' ? 0 : st.angle * Math.PI / 180;
      const dx = Math.cos(a), dy = Math.sin(a), nx = -dy, ny = dx;
      const n = Math.ceil(reach / st.spacing);
      for (let k = -n; k <= n; k++) {
        const line = [];
        for (let t = -reach; t <= reach; t += step) {
          line.push([cx + dx * t + nx * k * st.spacing, cy + dy * t + ny * k * st.spacing]);
        }
        lines.push(line);
      }
    } else if (family === 'circles' || family === 'squares') {
      for (let r = st.spacing; r <= reach; r += st.spacing) {
        const line = [];
        if (family === 'circles') {
          const n = Math.max(12, Math.ceil(2 * Math.PI * r / step));
          for (let i = 0; i <= n; i++) line.push([cx + r * Math.cos(2 * Math.PI * i / n), cy + r * Math.sin(2 * Math.PI * i / n)]);
        } else {
          const corners = [[-r, -r], [r, -r], [r, r], [-r, r], [-r, -r]];
          for (let c = 0; c < 4; c++) {
            const [x0, y0] = corners[c], [x1, y1] = corners[c + 1], n = Math.ceil(2 * r / step);
            for (let i = 0; i < n; i++) line.push([cx + x0 + (x1 - x0) * i / n, cy + y0 + (y1 - y0) * i / n]);
          }
          line.push(line[0].slice());
        }
        lines.push(line);
      }
    } else if (family === 'spokes') {
      const r0 = st.spokes * st.lineWidth * 1.5 / (2 * Math.PI); // gaps as wide as the lines
      for (let k = 0; k < st.spokes; k++) {
        const a = 2 * Math.PI * k / st.spokes, line = [];
        for (let t = r0; t <= reach; t += step) line.push([cx + t * Math.cos(a), cy + t * Math.sin(a)]);
        lines.push(line);
      }
    } else if (family === 'spiral') {
      const line = [];
      for (let th = 0, r = 0; r <= reach; ) {
        line.push([cx + r * Math.cos(th), cy + r * Math.sin(th)]);
        th += step / Math.max(r, step);
        r = st.spacing * th / (2 * Math.PI);
      }
      lines.push(line);
    }
    return lines;
  }

  // Unit normal of a polyline at point i.
  function normalAt(line, i) {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)];
    const tx = b[0] - a[0], ty = b[1] - a[1], n = Math.hypot(tx, ty) || 1;
    return [-ty / n, tx / n];
  }

  // --- effects: base lines -> drawn pieces -----------------------------------

  // Split a line at every segment where breakAt(i) is true (from point i-1
  // to i), dropping that segment, so a sharp edge in the hidden shape breaks
  // the line cleanly instead of jogging across.
  function splitAt(line, breakAt) {
    const out = [];
    let cur = [];
    line.forEach((p, i) => {
      if (i && breakAt(i)) { if (cur.length > 1) out.push(cur); cur = []; }
      cur.push(p);
    });
    if (cur.length > 1) out.push(cur);
    return out;
  }

  // Keep only what lies inside the sheet, cutting exactly at its edge.
  function clip(line, inside) {
    const out = [];
    let cur = [];
    const edge = (p, q) => { // p inside, q outside
      let lo = 0, hi = 1;
      for (let k = 0; k < 12; k++) {
        const m = (lo + hi) / 2;
        if (inside(p[0] + (q[0] - p[0]) * m, p[1] + (q[1] - p[1]) * m)) lo = m; else hi = m;
      }
      return [p[0] + (q[0] - p[0]) * lo, p[1] + (q[1] - p[1]) * lo, ...p.slice(2)];
    };
    for (let i = 0; i < line.length; i++) {
      const p = line[i], inP = inside(p[0], p[1]);
      const prev = line[i - 1], inPrev = prev && inside(prev[0], prev[1]);
      if (inP) {
        if (prev && !inPrev) cur.push(edge(p, prev));
        cur.push(p);
      } else if (prev && inPrev) {
        cur.push(edge(prev, p));
        if (cur.length > 1) out.push(cur);
        cur = [];
      }
    }
    if (cur.length > 1) out.push(cur);
    return out;
  }

  function bend(st, lines, h, step) {
    const amt = st.amount, sp = st.spacing;
    const hh = st.invert ? (x, y) => 1 - h(x, y) : h;
    const pieces = [];
    if (st.effect === 'push' || st.effect === 'ripple' || st.effect === 'weight') {
      lines.forEach(line => {
        let s = 0;
        const vs = line.map(p => hh(p[0], p[1]));
        const moved = line.map((p, i) => {
          if (i) s += Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]);
          const v = vs[i];
          if (st.effect === 'weight') return [p[0], p[1], v];
          const [nx, ny] = normalAt(line, i);
          const d = st.effect === 'push' ? amt * sp * v : amt * sp * v * Math.sin(2 * Math.PI * s / st.wave);
          return [p[0] + nx * d, p[1] + ny * d];
        });
        if (st.effect === 'weight') { pieces.push(moved); return; }
        // Break where the shape's own change would move the line more than
        // ~1.2 steps sideways in one step (steeper than about 50°).
        pieces.push(...splitAt(moved, i => Math.abs(vs[i] - vs[i - 1]) * Math.abs(amt) * sp > 1.2 * step));
      });
    } else if (st.effect === 'lens') {
      // Move each point down the slope of the hidden shape: lines spread apart
      // on its rises, as if seen through a lens shaped like it.
      // The steepest slope moves a point `amount` × 4 spacings.
      const e = 2, k = amt * sp * 4 / h.maxSlope;
      lines.forEach(line => {
        const moved = line.map(([x, y]) => {
          const gx = (hh(x + e, y) - hh(x - e, y)) / (2 * e), gy = (hh(x, y + e) - hh(x, y - e)) / (2 * e);
          return [x - k * gx, y - k * gy];
        });
        pieces.push(...splitAt(moved, i => Math.hypot(moved[i][0] - moved[i - 1][0], moved[i][1] - moved[i - 1][1]) > step * 4 + 1));
      });
    }
    return pieces;
  }

  // Relief: lift each horizontal line by the height under it, then remove
  // what nearer lines (lower on the page) hide. Works front to back, keeping
  // the highest point reached so far in every column.
  function relief(st, lines, h, W, step, inside) {
    const lift = (x, y) => (st.invert ? 1 - h(x, y) : h(x, y)) * st.amount * st.spacing * 4;
    const cols = Math.ceil(W / step) + 3;
    const sky = new Float64Array(cols).fill(Infinity);
    const pieces = [];
    lines.slice().sort((a, b) => b[0][1] - a[0][1]).forEach(line => {
      const pts = line.filter(p => p[0] >= -step && p[0] <= W + step && inside(p[0], p[1]))
        .map(p => [p[0], p[1] - lift(p[0], p[1])]);
      let cur = [];
      const vis = pts.map(p => p[1] < sky[Math.round(p[0] / step) + 1] - 0.01);
      pts.forEach((p, i) => {
        if (vis[i]) cur.push(p);
        else { if (cur.length > 1) pieces.push(cur); cur = []; }
      });
      if (cur.length > 1) pieces.push(cur);
      pts.forEach(p => { const c = Math.round(p[0] / step) + 1; if (p[1] < sky[c]) sky[c] = p[1]; });
    });
    return pieces;
  }

  // --- render ---------------------------------------------------------------

  const f = n => +n.toFixed(1);
  let dragging = false;

  function render(st, { rng, images }) {
    const ratio = { square: 1, circle: 1, portrait: Math.SQRT2, landscape: Math.SQRT1_2 }[st.aspect];
    const W = ratio <= 1 ? LONG : LONG / ratio, H = W * ratio;
    const circle = st.aspect === 'circle';
    const inside = circle
      ? (x, y) => (x - W / 2) ** 2 + (y - H / 2) ** 2 <= (W / 2) ** 2
      : (x, y) => x >= 0 && y >= 0 && x <= W && y <= H;
    const step = dragging ? 4 : 2;
    const h = heightMap(st, W, H, rng, images);
    const lines = baseLines(st, W, H, step);

    let pieces;
    if (st.effect === 'relief') pieces = relief(st, lines, h, W, step, inside);
    else pieces = bend(st, lines, h, step).flatMap(l => clip(l, inside));

    const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(W)} ${f(H)}" width="${f(W)}" height="${f(H)}">`];
    out.push(`<rect width="${f(W)}" height="${f(H)}" fill="#fff"/>`);
    const lw = st.lineWidth;
    if (st.effect === 'weight') {
      // Ribbons whose width grows with the hidden shape (up to almost touching).
      const extra = Math.max(-lw, Math.min(st.spacing * 0.95 - lw, st.amount * st.spacing));
      const shapes = pieces.map(l => {
        const left = [], right = [];
        l.forEach((p, i) => {
          const [nx, ny] = normalAt(l, i), w = Math.max(0, (lw + extra * p[2]) / 2);
          left.push([p[0] + nx * w, p[1] + ny * w]);
          right.push([p[0] - nx * w, p[1] - ny * w]);
        });
        return 'M' + [...left, ...right.reverse()].map(p => `${f(p[0])} ${f(p[1])}`).join('L') + 'Z';
      });
      out.push(`<path d="${shapes.join('')}" fill="#000"/>`);
    } else {
      const d = pieces.map(l => 'M' + l.map(p => `${f(p[0])} ${f(p[1])}`).join('L')).join('');
      out.push(`<path d="${d}" fill="none" stroke="#000" stroke-width="${lw}" stroke-linecap="round" stroke-linejoin="round"/>`);
    }
    if (circle) out.push(`<circle cx="${f(W / 2)}" cy="${f(H / 2)}" r="${f(W / 2 - lw / 2)}" fill="none" stroke="#000" stroke-width="${lw}"/>`);
    out.push('</svg>');
    return out.join('');
  }

  const app = Playground.mount({
    name: 'opart',
    params,
    render,
    adjustShuffle(patch) {
      patch.cx = 0; patch.cy = 0;
      if (patch.effect === 'relief') { patch.amount = Math.abs(patch.amount) + 0.3; patch.soft = Math.max(patch.soft, 20); }
      if (patch.effect === 'lens') patch.soft = Math.max(patch.soft, 30);
    },
    help: 'Drag on the picture to move the hidden shape. Push with amount 0.5 shifts the lines by half a ' +
      'gap inside the shape; Softness turns sharp steps into smooth bends. Relief works best with a soft ' +
      'shape (try Dome or Random hills).',
  });

  // Dragging moves the hidden shape.
  const stage = app.stage;
  stage.style.touchAction = 'none';
  stage.style.cursor = 'move';
  let drag = null;

  function sheetPoint(e) {
    const svg = stage.querySelector('svg');
    const p = svg.createSVGPoint();
    p.x = e.clientX; p.y = e.clientY;
    return p.matrixTransform(svg.getScreenCTM().inverse());
  }

  stage.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !stage.querySelector('svg')) return;
    e.preventDefault();
    try { stage.setPointerCapture(e.pointerId); } catch (err) { /* synthetic events */ }
    dragging = true;
    drag = { start: sheetPoint(e), x0: app.state.cx, y0: app.state.cy, frame: null, next: null };
  });

  stage.addEventListener('pointermove', e => {
    if (!drag) return;
    const p = sheetPoint(e);
    const clamp = v => Math.max(-600, Math.min(600, Math.round(v)));
    drag.next = { cx: clamp(drag.x0 + p.x - drag.start.x), cy: clamp(drag.y0 + p.y - drag.start.y) };
    if (!drag.frame) {
      drag.frame = requestAnimationFrame(() => {
        if (!drag) return;
        drag.frame = null;
        if (drag.next) app.set(drag.next);
      });
    }
  });

  function endDrag() {
    if (!drag) return;
    if (drag.frame) cancelAnimationFrame(drag.frame);
    dragging = false;
    if (drag.next) app.set(drag.next); else app.update();
    drag = null;
  }
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', endDrag);
})();
