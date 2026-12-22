// Symmetry drawing pad: draw freehand and every stroke is repeated by one of
// the 17 wallpaper groups, or by a rosette (n-fold rotation, with or without
// mirrors).
//
// The strokes live in one <g id="m"> motif; each copy is a <use> of it with
// the group element's matrix, so drawing only ever updates one path.
// Strokes are kept in the URL (param `d`) so a drawing can be shared.
// The pad starts blank; nothing here is random, so there is no seed.
(function () {
  'use strict';

  const S = 100;            // one lattice cell is S units wide
  const Q = 4;              // stored points per SVG unit
  const SQ3 = Math.sqrt(3);

  // --- affine maps: [a, b, c, d, e, f] as in SVG matrix(), translation in cell units

  const I = [1, 0, 0, 1, 0, 0];
  const rot = deg => {
    const t = deg * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
    return [c, s, -s, c, 0, 0];
  };
  // Reflection in the line through the origin at angle `deg`.
  const mirror = deg => {
    const t = 2 * deg * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
    return [c, s, s, -c, 0, 0];
  };
  const shift = (tx, ty) => [1, 0, 0, 1, tx, ty];
  // A ∘ B (apply B first).
  const mul = (A, B) => [
    A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1],
    A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3],
    A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5],
  ];
  const range = n => Array.from({ length: n }, (_, k) => k);
  const turns = n => range(n).map(k => rot(360 * k / n));
  const withEach = (ops, extra) => ops.flatMap(o => extra.map(e => mul(e, o)));

  const MX = [-1, 0, 0, 1, 0, 0]; // x -> -x
  const MY = [1, 0, 0, -1, 0, 0]; // y -> -y

  const GROUPS = [
    ['p1', 'p1: translations only'],
    ['p2', 'p2: half turns'],
    ['pm', 'pm: parallel mirrors'],
    ['pg', 'pg: parallel glides'],
    ['cm', 'cm: mirrors and glides'],
    ['pmm', 'pmm: mirrors both ways'],
    ['pmg', 'pmg: mirrors one way, glides the other'],
    ['pgg', 'pgg: glides both ways'],
    ['cmm', 'cmm: staggered mirrors both ways'],
    ['p4', 'p4: quarter turns'],
    ['p4m', 'p4m: square kaleidoscope'],
    ['p4g', 'p4g: quarter turns, diagonal mirrors'],
    ['p3', 'p3: third turns'],
    ['p3m1', 'p3m1: triangle kaleidoscope'],
    ['p31m', 'p31m: third turns, mirrors between'],
    ['p6', 'p6: sixth turns'],
    ['p6m', 'p6m: hexagonal kaleidoscope'],
    ['rosette', 'Rosette: n-fold turns'],
    ['rosette-m', 'Rosette: n-fold turns and mirrors'],
  ];
  const OBLIQUE = ['p1', 'p2'];
  const RECT = ['pm', 'pg', 'cm', 'pmm', 'pmg', 'pgg', 'cmm'];
  const SQUARE = ['p4', 'p4m', 'p4g'];
  const isRosette = g => g.startsWith('rosette');

  // Lattice basis (cell units, or null for rosettes) and the group's maps for one cell.
  function groupDef(st) {
    const g = st.group, h = st.ratio;
    const rect = [[1, 0], [0, h]];
    const square = [[1, 0], [0, 1]];
    const hex = [[1, 0], [0.5, SQ3 / 2]];
    const centered = [I, shift(0.5, h / 2)];
    switch (g) {
      case 'p1': case 'p2': {
        const t = st.angle * Math.PI / 180;
        return { lattice: [[1, 0], [h * Math.cos(t), h * Math.sin(t)]], ops: g === 'p1' ? [I] : turns(2) };
      }
      case 'pm': return { lattice: rect, ops: [I, MX] };
      case 'pg': return { lattice: rect, ops: [I, [-1, 0, 0, 1, 0, h / 2]] };
      case 'cm': return { lattice: rect, ops: withEach([I, MX], centered) };
      case 'pmm': return { lattice: rect, ops: [I, MX, MY, rot(180)] };
      case 'pmg': return { lattice: rect, ops: [I, rot(180), [-1, 0, 0, 1, 0.5, 0], [1, 0, 0, -1, 0.5, 0]] };
      case 'pgg': return { lattice: rect, ops: [I, rot(180), [-1, 0, 0, 1, 0.5, h / 2], [1, 0, 0, -1, 0.5, h / 2]] };
      case 'cmm': return { lattice: rect, ops: withEach([I, MX, MY, rot(180)], centered) };
      case 'p4': return { lattice: square, ops: turns(4) };
      case 'p4m': return { lattice: square, ops: [...turns(4), ...turns(4).map(r => mul(r, MX))] };
      case 'p4g': return { lattice: square, ops: [...turns(4), ...turns(4).map(r => mul(r, [0, -1, -1, 0, 0.5, 0.5]))] };
      case 'p3': return { lattice: hex, ops: turns(3) };
      case 'p3m1': return { lattice: hex, ops: [...turns(3), mirror(30), mirror(90), mirror(150)] };
      case 'p31m': return { lattice: hex, ops: [...turns(3), mirror(0), mirror(60), mirror(120)] };
      case 'p6': return { lattice: hex, ops: turns(6) };
      case 'p6m': return { lattice: hex, ops: [...turns(6), ...range(6).map(k => mirror(30 * k))] };
      case 'rosette': return { lattice: null, ops: turns(st.n) };
      default: return { lattice: null, ops: [...turns(st.n), ...range(st.n).map(k => mirror(180 * k / st.n))] };
    }
  }

  const params = [
    { key: 'group', label: 'Symmetry', type: 'select', default: 'p4m', options: GROUPS, shuffle: true },
    { key: 'n', label: 'Rosette folds', type: 'range', min: 2, max: 24, step: 1, default: 6,
      show: s => isRosette(s.group), shuffle: [3, 12] },
    { key: 'cells', label: 'Zoom out', type: 'range', min: 1, max: 10, step: 0.5, default: 4, shuffle: [2, 6] },
    { key: 'ratio', label: 'Cell height', type: 'range', min: 0.3, max: 3, step: 0.05, default: 1,
      show: s => OBLIQUE.includes(s.group) || RECT.includes(s.group), shuffle: [0.6, 1.6] },
    { key: 'angle', label: 'Cell angle', type: 'range', min: 40, max: 140, step: 1, default: 75,
      show: s => OBLIQUE.includes(s.group), shuffle: [55, 125] },
    { key: 'aspect', label: 'Sheet', type: 'select', default: 'square',
      options: [['square', 'Square'], ['portrait', 'A5 portrait'], ['landscape', 'A5 landscape']] },
    { key: 'lineWidth', label: 'Line width', type: 'range', min: 1, max: 20, step: 0.5, default: 3, shuffle: [1.5, 6] },
    { key: 'guides', label: 'Show cell guides', type: 'checkbox', default: true },
    { key: 'd', type: 'hidden', default: '' },
  ];

  // --- stroke encoding: zigzag varints in base64url, first point absolute, then deltas

  const ALPH = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  function encodeNum(v) {
    let z = v >= 0 ? 2 * v : -2 * v - 1, out = '';
    do {
      const chunk = z & 31;
      z = Math.floor(z / 32);
      out += ALPH[chunk | (z > 0 ? 32 : 0)];
    } while (z > 0);
    return out;
  }
  function encode(strokes) {
    return strokes.map(pts => {
      let px = 0, py = 0, out = '';
      pts.forEach(([x, y]) => {
        const qx = Math.round(x * Q), qy = Math.round(y * Q);
        out += encodeNum(qx - px) + encodeNum(qy - py);
        px = qx; py = qy;
      });
      return out;
    }).join('.');
  }
  function decode(str) {
    if (!str) return [];
    return str.split('.').map(part => {
      const nums = [];
      let z = 0, mult = 1;
      for (const ch of part) {
        const v = ALPH.indexOf(ch);
        if (v < 0) return [];
        z += (v & 31) * mult;
        if (v & 32) mult *= 32;
        else { nums.push(z % 2 ? -(z + 1) / 2 : z / 2); z = 0; mult = 1; }
      }
      const pts = [];
      let x = 0, y = 0;
      for (let i = 0; i + 1 < nums.length; i += 2) {
        x += nums[i]; y += nums[i + 1];
        pts.push([x / Q, y / Q]);
      }
      return pts;
    }).filter(p => p.length);
  }

  // Ramer–Douglas–Peucker simplification.
  function simplify(pts, eps) {
    if (pts.length < 3) return pts;
    const [ax, ay] = pts[0], [bx, by] = pts[pts.length - 1];
    const len = Math.hypot(bx - ax, by - ay) || 1;
    let worst = 0, at = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const [px, py] = pts[i];
      const d = ax === bx && ay === by
        ? Math.hypot(px - ax, py - ay)
        : Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / len;
      if (d > worst) { worst = d; at = i; }
    }
    if (worst <= eps) return [pts[0], pts[pts.length - 1]];
    return [...simplify(pts.slice(0, at + 1), eps).slice(0, -1), ...simplify(pts.slice(at), eps)];
  }

  const f = n => +n.toFixed(2);

  // Smooth path through the points (quadratic curves via midpoints).
  function pathData(pts) {
    if (pts.length === 1) return `M${f(pts[0][0])} ${f(pts[0][1])}l0 0`;
    let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
      d += `Q${f(pts[i][0])} ${f(pts[i][1])} ${f(mx)} ${f(my)}`;
    }
    const last = pts[pts.length - 1];
    return d + `L${f(last[0])} ${f(last[1])}`;
  }

  function view(st) {
    const ratio = { square: 1, portrait: Math.SQRT2, landscape: Math.SQRT1_2 }[st.aspect];
    const W = st.cells * S, H = W * ratio;
    return { x: -W / 2, y: -H / 2, W, H };
  }

  // Which lattice cell a point is in, as the translation (SVG units) to its corner.
  function cellOffset(lattice, x, y) {
    if (!lattice) return [0, 0];
    const [[ax, ay], [bx, by]] = lattice;
    const det = ax * by - ay * bx;
    const u = Math.floor((x / S * by - y / S * bx) / det);
    const v = Math.floor((ax * y / S - ay * x / S) / det);
    return [(u * ax + v * bx) * S, (u * ay + v * by) * S];
  }

  function render(st) {
    const { lattice, ops } = groupDef(st);
    const v = view(st);
    const motif = decode(st.d);
    const lw = st.lineWidth * v.W / 1000;

    // Translations whose copies can reach the view.
    const reach = Math.max(1, ...motif.flat().map(([x, y]) => Math.hypot(x, y) / S)) + 1.5;
    const translations = [];
    if (lattice) {
      const [[ax, ay], [bx, by]] = lattice;
      const det = ax * by - ay * bx;
      const toUV = (x, y) => [(x * by - y * bx) / det, (ax * y - ay * x) / det];
      const corners = [[v.x, v.y], [v.x + v.W, v.y], [v.x, v.y + v.H], [v.x + v.W, v.y + v.H]]
        .map(([x, y]) => toUV(x / S, y / S));
      // Pad by the motif's reach, measured along each lattice direction.
      const padU = reach * Math.hypot(by, bx) / Math.abs(det) + 1;
      const padV = reach * Math.hypot(ay, ax) / Math.abs(det) + 1;
      const us = corners.map(c => c[0]), vs = corners.map(c => c[1]);
      for (let u = Math.floor(Math.min(...us) - padU); u <= Math.ceil(Math.max(...us) + padU); u++) {
        for (let w = Math.floor(Math.min(...vs) - padV); w <= Math.ceil(Math.max(...vs) + padV); w++) {
          const tx = (u * ax + w * bx) * S, ty = (u * ay + w * by) * S;
          // Keep it only if its copies (all within `reach` of it) can touch the view.
          const dx = Math.max(v.x - tx, 0, tx - v.x - v.W), dy = Math.max(v.y - ty, 0, ty - v.y - v.H);
          if (Math.hypot(dx, dy) <= reach * S) translations.push([tx, ty]);
        }
      }
    } else {
      translations.push([0, 0]);
    }

    const out = [];
    out.push(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="${f(v.x)} ${f(v.y)} ${f(v.W)} ${f(v.H)}" width="${f(1000 * v.W / Math.max(v.W, v.H))}" height="${f(1000 * v.H / Math.max(v.W, v.H))}">`);
    out.push(`<defs><clipPath id="view"><rect x="${f(v.x)}" y="${f(v.y)}" width="${f(v.W)}" height="${f(v.H)}"/></clipPath>`);
    out.push(`<g id="m" fill="none" stroke="#000" stroke-width="${f(lw)}" stroke-linecap="round" stroke-linejoin="round">`);
    motif.forEach(pts => out.push(`<path d="${pathData(pts)}"/>`));
    out.push('</g></defs>');
    out.push(`<rect x="${f(v.x)}" y="${f(v.y)}" width="${f(v.W)}" height="${f(v.H)}" fill="#fff"/>`);

    if (st.guides) {
      const g = [];
      if (lattice) {
        const [[ax, ay], [bx, by]] = lattice;
        translations.forEach(([tx, ty]) => {
          g.push(`M${f(tx)} ${f(ty)}l${f(ax * S)} ${f(ay * S)}l${f(bx * S)} ${f(by * S)}l${f(-ax * S)} ${f(-ay * S)}Z`);
        });
      } else {
        const rays = st.group === 'rosette' ? st.n : 2 * st.n;
        const R = Math.hypot(v.W, v.H);
        range(rays).forEach(k => {
          const t = 2 * Math.PI * k / rays;
          g.push(`M0 0L${f(R * Math.cos(t))} ${f(R * Math.sin(t))}`);
        });
      }
      out.push(`<path class="pg-guide" clip-path="url(#view)" d="${g.join('')}" fill="none" stroke="#9cc4ff" stroke-width="1" vector-effect="non-scaling-stroke"/>`);
    }

    out.push('<g clip-path="url(#view)">');
    translations.forEach(([tx, ty]) => {
      ops.forEach(o => {
        const m = [o[0], o[1], o[2], o[3], o[4] * S + tx, o[5] * S + ty].map(f).join(' ');
        out.push(`<use href="#m" xlink:href="#m" transform="matrix(${m})"/>`);
      });
    });
    out.push('</g></svg>');
    return out.join('');
  }

  // --- drawing --------------------------------------------------------------

  const history = [];
  let app;

  function commit(d) {
    if (d === app.state.d) return;
    history.push(app.state.d);
    if (history.length > 200) history.shift();
    app.set({ d });
  }

  function undo() {
    if (history.length) app.set({ d: history.pop() });
  }

  function clearDrawing() {
    commit('');
  }

  app = Playground.mount({
    name: 'symmetry',
    params,
    render,
    seeded: false,
    actions: [
      { label: 'Undo', title: 'Undo the last stroke (Cmd/Ctrl+Z)', run: undo },
      { label: 'Clear', title: 'Clear the canvas (undo brings the drawing back)', run: clearDrawing },
    ],
    help: 'Draw anywhere on the pattern: each stroke is copied by every symmetry of the group. ' +
      'Switch the symmetry or press Shuffle to see the same strokes another way.',
  });

  const stage = app.stage;
  stage.style.touchAction = 'none';
  stage.style.cursor = 'crosshair';
  let live = null;

  function svgPoint(svg, e) {
    const pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    return pt.matrixTransform(svg.getScreenCTM().inverse());
  }

  stage.addEventListener('pointerdown', e => {
    const svg = stage.querySelector('svg');
    if (!svg || e.button !== 0) return;
    e.preventDefault();
    try { stage.setPointerCapture(e.pointerId); } catch (err) { /* synthetic events */ }
    const motif = svg.querySelector('#m');
    const p = svgPoint(svg, e);
    // Draw in the cell's own coordinates, so the stroke sits near the origin
    // and the copies already rendered cover it.
    const { lattice } = groupDef(app.state);
    const offset = cellOffset(lattice, p.x, p.y);
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    motif.appendChild(path);
    const unitsPerPx = svg.viewBox.baseVal.width / svg.getBoundingClientRect().width;
    live = { svg, path, offset, pts: [[p.x - offset[0], p.y - offset[1]]], minStep: 1.5 * unitsPerPx, unitsPerPx };
    path.setAttribute('d', pathData(live.pts));
  });

  stage.addEventListener('pointermove', e => {
    if (!live) return;
    const p = svgPoint(live.svg, e);
    const pt = [p.x - live.offset[0], p.y - live.offset[1]];
    const last = live.pts[live.pts.length - 1];
    if (Math.hypot(pt[0] - last[0], pt[1] - last[1]) < live.minStep) return;
    live.pts.push(pt);
    live.path.setAttribute('d', pathData(live.pts));
  });

  function endStroke() {
    if (!live) return;
    const pts = simplify(live.pts, 0.4 * live.unitsPerPx);
    live = null;
    commit(encode([...decode(app.state.d), pts]));
  }
  stage.addEventListener('pointerup', endStroke);
  stage.addEventListener('pointercancel', endStroke);

  document.addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'z' && !e.shiftKey) {
      e.preventDefault();
      undo();
    }
  });
})();
