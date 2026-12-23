// Impossible figures: paint faces on an isometric triangle grid.
//
// Every triangle of the grid is either empty or painted as a top, left or
// right face. There is no 3D model underneath: lines are drawn wherever two
// neighbouring triangles differ, and the eye reads the faces as solid blocks.
// Because each triangle is independent, depth can be "cheated" anywhere,
// which is how Penrose triangles and endless staircases are drawn.
//
// Grid: lattice points i·a + j·b with a = (cos 30°, sin 30°), b = (0, 1)
// (screen y down). Cell (i, j) splits along its diagonal into a lower
// triangle (i,j)(i+1,j)(i,j+1) and an upper one (i+1,j)(i+1,j+1)(i,j+1).
// A triangle's key is three times its centroid in lattice units: (3i+1, 3j+1)
// for lower triangles and (3i+2, 3j+2) for upper ones.
(function () {
  'use strict';

  const S = 30;                    // lattice spacing in SVG units
  const AX = Math.cos(Math.PI / 6), AY = 0.5;
  const TOP = 1, LEFT = 2, RIGHT = 3;

  const params = [
    { key: 'tool', label: 'Tool', type: 'select', default: 'cube',
      options: [['cube', 'Cube (click a grid point)'], ['top', 'Paint top face'], ['left', 'Paint left face'],
        ['right', 'Paint right face'], ['erase', 'Erase triangle'], ['eraseCube', 'Erase cube']] },
    { key: 'style', label: 'Shading', type: 'select', default: 'hatch',
      options: [['outline', 'Outlines only'], ['solid', 'Left faces black'], ['solidR', 'Right faces black'],
        ['darktop', 'Top faces black'], ['hatch', 'Hatched sides'], ['hatchAll', 'Hatched, two directions']], shuffle: true },
    { key: 'spacing', label: 'Hatch spacing', type: 'range', min: 2, max: 14, step: 0.5, default: 5,
      show: s => s.style.startsWith('hatch') || s.style === 'solid' || s.style === 'solidR', shuffle: [3, 8] },
    { key: 'lineWidth', label: 'Line width', type: 'range', min: 0.5, max: 6, step: 0.1, default: 2, shuffle: [1, 3.5] },
    { key: 'cells', label: 'Zoom out', type: 'range', min: 8, max: 60, step: 1, default: 24 },
    { key: 'grid', label: 'Show grid', type: 'checkbox', default: true },
    { key: 'd', type: 'hidden', default: '' },
  ];

  // --- lattice --------------------------------------------------------------

  const pt = (i, j) => [i * AX * S, (j + i * AY) * S];
  const key = (X, Y) => `${X},${Y}`;

  function triVerts(X, Y) {
    if (((X % 3) + 3) % 3 === 1) {
      const i = (X - 1) / 3, j = (Y - 1) / 3;
      return [[i, j], [i + 1, j], [i, j + 1]];
    }
    const i = (X - 2) / 3, j = (Y - 2) / 3;
    return [[i + 1, j], [i + 1, j + 1], [i, j + 1]];
  }

  // The six triangles around lattice point (i, j), as a cube seen from above
  // with (i, j) its nearest corner: centroid offsets (×3) per face.
  const CUBE = [
    [TOP, -1, -1], [TOP, 1, -2],
    [LEFT, -1, 2], [LEFT, -2, 1],
    [RIGHT, 2, -1], [RIGHT, 1, 1],
  ];

  // Screen point -> lattice coordinates (fractional).
  const toLattice = (x, y) => { const i = x / (AX * S); return [i, y / S - i * AY]; };

  function triangleAt(x, y) {
    const [u, v] = toLattice(x, y);
    const i = Math.floor(u), j = Math.floor(v);
    return (u - i) + (v - j) < 1 ? [3 * i + 1, 3 * j + 1] : [3 * i + 2, 3 * j + 2];
  }

  function nearestPoint(x, y) {
    const [u, v] = toLattice(x, y);
    let best = null, bestD = Infinity;
    for (const i of [Math.floor(u), Math.ceil(u)]) {
      for (const j of [Math.floor(v), Math.ceil(v)]) {
        const p = pt(i, j), d = (p[0] - x) ** 2 + (p[1] - y) ** 2;
        if (d < bestD) { bestD = d; best = [i, j]; }
      }
    }
    return best;
  }

  // --- encoding: 5 chars per painted triangle (X, Y as 2 base-36 chars, face)

  const OFF = 600;
  function encode(faces) {
    let s = '';
    faces.forEach((f, k) => {
      const [X, Y] = k.split(',').map(Number);
      s += (X + OFF).toString(36).padStart(2, '0') + (Y + OFF).toString(36).padStart(2, '0') + f;
    });
    return s;
  }
  function decode(s) {
    const faces = new Map();
    for (let i = 0; i + 5 <= s.length; i += 5) {
      const X = parseInt(s.slice(i, i + 2), 36) - OFF, Y = parseInt(s.slice(i + 2, i + 4), 36) - OFF, f = Number(s[i + 4]);
      if (Number.isFinite(X) && Number.isFinite(Y) && f >= 1 && f <= 3) faces.set(key(X, Y), f);
    }
    return faces;
  }

  // --- presets --------------------------------------------------------------

  function cubeInto(faces, i, j) { CUBE.forEach(([f, dx, dy]) => faces.set(key(3 * i + dx, 3 * j + dy), f)); }

  // Penrose triangle. In 3D, a path of cubes along x, then y, then z: seen
  // isometrically, cube (n,n,n) lands exactly on cube (0,0,0), so the path
  // looks closed. Each corner joint is right if the bar leaving a corner is
  // drawn after (in front of) the corner cube. That order is cyclic, so the
  // first bar is split: its far half goes first, its near half last, on top of
  // the closing corner cube (which belongs to the third bar).
  function penroseTriangle(n) {
    const faces = new Map();
    // Origin chosen so the triangle's centroid lands at the middle of the view.
    const o0 = -Math.round(2 * n / 3);
    const o = [o0, Math.round(-o0 / 2)];
    const m = Math.ceil(n / 2);
    const cubes = [];
    for (let k = m; k < n; k++) cubes.push([o[0] + k, o[1]]);              // bar 1, far half (down-right)
    for (let k = 0; k < n; k++) cubes.push([o[0] + n, o[1] - k]);          // bar 2 (up)
    for (let k = 0; k <= n; k++) cubes.push([o[0] + n - k, o[1] - n + k]); // bar 3 (down-left), ends on the corner
    for (let k = 1; k < m; k++) cubes.push([o[0] + k, o[1]]);              // bar 1, near half, in front of the corner
    cubes.forEach(([i, j]) => cubeInto(faces, i, j));
    // Hide the seam at the split: where the halves' end cubes overlap, the far
    // half's cube is the one in front.
    const near = new Set(CUBE.map(([, dx, dy]) => key(3 * (o[0] + m - 1) + dx, 3 * o[1] + dy)));
    CUBE.forEach(([f, dx, dy]) => {
      const k = key(3 * (o[0] + m) + dx, 3 * o[1] + dy);
      if (near.has(k)) faces.set(k, f);
    });
    return faces;
  }

  // --- rendering ------------------------------------------------------------

  const f = n => +n.toFixed(2);

  // Hatch segments clipped to a triangle: lines with direction `dir`, a fixed
  // global spacing, so hatching runs on seamlessly across triangles.
  function hatch(tri, dir, gap) {
    const n = [-dir[1], dir[0]];
    const proj = tri.map(p => p[0] * n[0] + p[1] * n[1]);
    const lo = Math.ceil(Math.min(...proj) / gap), hi = Math.floor(Math.max(...proj) / gap);
    const segs = [];
    for (let k = lo; k <= hi; k++) {
      const c = k * gap, hits = [];
      for (let e = 0; e < 3; e++) {
        const p = tri[e], q = tri[(e + 1) % 3], dp = proj[e] - c, dq = proj[(e + 1) % 3] - c;
        if ((dp < 0) !== (dq < 0)) { const t = dp / (dp - dq); hits.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
      }
      if (hits.length === 2) segs.push(`M${f(hits[0][0])} ${f(hits[0][1])}L${f(hits[1][0])} ${f(hits[1][1])}`);
    }
    return segs;
  }

  // What each face looks like in each style: 'black', a hatch direction, or nothing.
  const DIR_A = [AX, AY], DIR_C = [-AX, AY], DIR_B = [0, 1];
  function faceLook(style, face) {
    switch (style) {
      case 'solid': return { [LEFT]: 'black', [RIGHT]: DIR_B }[face];
      case 'solidR': return { [RIGHT]: 'black', [LEFT]: DIR_B }[face];
      case 'darktop': return { [TOP]: 'black', [LEFT]: DIR_B }[face];
      case 'hatch': return { [LEFT]: DIR_C, [RIGHT]: DIR_A }[face];
      case 'hatchAll': return { [LEFT]: DIR_B, [RIGHT]: DIR_A, [TOP]: DIR_C }[face];
      default: return null;
    }
  }

  function render(st) {
    const faces = decode(st.d);
    const W = st.cells * AX * S, H = W;
    const x0 = -W / 2, y0 = -H / 2;
    const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f(x0)} ${f(y0)} ${f(W)} ${f(H)}" width="1000" height="1000">`];
    out.push(`<rect x="${f(x0)}" y="${f(y0)}" width="${f(W)}" height="${f(H)}" fill="#fff"/>`);

    if (st.grid) {
      const dots = [];
      const [iMin, iMax] = [Math.floor(x0 / (AX * S)) - 1, Math.ceil((x0 + W) / (AX * S)) + 1];
      for (let i = iMin; i <= iMax; i++) {
        for (let j = Math.floor(y0 / S - i * AY) - 1; j <= Math.ceil((y0 + H) / S - i * AY) + 1; j++) {
          const p = pt(i, j);
          dots.push(`M${f(p[0])} ${f(p[1])}h0`);
        }
      }
      out.push(`<path class="pg-guide" d="${dots.join('')}" stroke="#9cc4ff" stroke-width="${f(S / 9)}" stroke-linecap="round"/>`);
    }

    const black = [], hatches = [];
    const edgeCount = new Map(); // edge -> faces on each side, to find outlines
    const lw = st.lineWidth * W / 1000 * 1.4;
    faces.forEach((face, k) => {
      const [X, Y] = k.split(',').map(Number);
      const v = triVerts(X, Y), tri = v.map(([i, j]) => pt(i, j));
      const look = faceLook(st.style, face);
      if (look === 'black') black.push(`M${tri.map(p => `${f(p[0])} ${f(p[1])}`).join('L')}Z`);
      else if (look) hatches.push(...hatch(tri, look, st.spacing * W / 1000 * 1.4));
      for (let e = 0; e < 3; e++) {
        const p = v[e], q = v[(e + 1) % 3];
        const ek = p[0] < q[0] || (p[0] === q[0] && p[1] < q[1]) ? `${p}|${q}` : `${q}|${p}`;
        if (!edgeCount.has(ek)) edgeCount.set(ek, []);
        edgeCount.get(ek).push(face);
      }
    });
    if (black.length) out.push(`<path d="${black.join('')}" fill="#000" stroke="#000" stroke-width="${f(lw * 0.5)}" stroke-linejoin="round"/>`);
    if (hatches.length) out.push(`<path d="${hatches.join('')}" fill="none" stroke="#000" stroke-width="${f(lw * 0.6)}"/>`);

    // Outlines: edges with a different face (or nothing) on the other side.
    const lines = [];
    edgeCount.forEach((fs, ek) => {
      if (fs.length === 2 && fs[0] === fs[1]) return;
      const [p, q] = ek.split('|').map(s => s.split(',').map(Number));
      const a = pt(p[0], p[1]), b = pt(q[0], q[1]);
      lines.push(`M${f(a[0])} ${f(a[1])}L${f(b[0])} ${f(b[1])}`);
    });
    if (lines.length) out.push(`<path d="${lines.join('')}" fill="none" stroke="#000" stroke-width="${f(lw)}" stroke-linecap="round" stroke-linejoin="round"/>`);
    out.push('</svg>');
    return out.join('');
  }

  // --- editing --------------------------------------------------------------

  const history = [];
  function commit(d) {
    if (d === app.state.d) return;
    history.push(app.state.d);
    if (history.length > 200) history.shift();
    app.set({ d });
  }

  const app = Playground.mount({
    name: 'impossible',
    params,
    render,
    seeded: false,
    actions: [
      { label: 'Undo', title: 'Undo (Cmd/Ctrl+Z)', run: () => { if (history.length) app.set({ d: history.pop() }); } },
      { label: 'Clear', title: 'Clear the grid (undo brings it back)', run: () => commit('') },
      { label: 'Penrose triangle', title: 'Start from an impossible triangle', run: () => commit(encode(penroseTriangle(6))) },
    ],
    help: 'Click grid points to stack cubes: each new cube covers what is behind it. ' +
      'Then paint single faces with the face tools to cheat the depth: a figure only has to look right ' +
      'locally to look solid. Drag to paint continuously.',
  });

  const stage = app.stage;
  stage.style.touchAction = 'none';
  stage.style.cursor = 'crosshair';
  let stroke = null;

  function svgPoint(e) {
    const svg = stage.querySelector('svg');
    const p = svg.createSVGPoint();
    p.x = e.clientX; p.y = e.clientY;
    return p.matrixTransform(svg.getScreenCTM().inverse());
  }

  // Apply the current tool at a point; returns true if anything changed.
  function paintAt(e) {
    const p = svgPoint(e);
    const tool = app.state.tool;
    const faces = stroke.faces;
    let target;
    if (tool === 'cube' || tool === 'eraseCube') {
      const [i, j] = nearestPoint(p.x, p.y);
      target = `c${i},${j}`;
      if (target === stroke.last) return false;
      if (tool === 'cube') cubeInto(faces, i, j);
      else CUBE.forEach(([, dx, dy]) => faces.delete(key(3 * i + dx, 3 * j + dy)));
    } else {
      const [X, Y] = triangleAt(p.x, p.y);
      target = key(X, Y);
      if (target === stroke.last) return false;
      if (tool === 'erase') faces.delete(target);
      else faces.set(target, { top: TOP, left: LEFT, right: RIGHT }[tool]);
    }
    stroke.last = target;
    return true;
  }

  stage.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !stage.querySelector('svg')) return;
    e.preventDefault();
    try { stage.setPointerCapture(e.pointerId); } catch (err) { /* synthetic events */ }
    stroke = { faces: decode(app.state.d), before: app.state.d, last: null, frame: null };
    if (paintAt(e)) app.set({ d: encode(stroke.faces) });
  });

  stage.addEventListener('pointermove', e => {
    if (!stroke) return;
    if (!paintAt(e) || stroke.frame) return;
    stroke.frame = requestAnimationFrame(() => {
      if (!stroke) return;
      stroke.frame = null;
      app.set({ d: encode(stroke.faces) });
    });
  });

  function endStroke() {
    if (!stroke) return;
    if (stroke.frame) cancelAnimationFrame(stroke.frame);
    const d = encode(stroke.faces);
    // One undo step per stroke.
    if (d !== stroke.before) { history.push(stroke.before); if (history.length > 200) history.shift(); }
    app.set({ d });
    stroke = null;
  }
  stage.addEventListener('pointerup', endStroke);
  stage.addEventListener('pointercancel', endStroke);

  document.addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'z' && !e.shiftKey) {
      e.preventDefault();
      if (history.length) app.set({ d: history.pop() });
    }
  });
})();
