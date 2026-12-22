// Tile editor: bend the edges of a tile and the matching edges follow, so the
// tile always fills the plane (the way Escher built his interlocking animals).
//
// A tile type is a polygon plus a rule for each edge:
//   free            the user shapes it with control points
//   { from, kind }  a copy of another edge: kind 'D' (turned or slid, the
//                   copy runs backwards) or 'G' (mirrored and slid)
//   self            symmetric about its own midpoint: the user shapes the
//                   first half, the second half is the first turned 180°
// The isometry for each copy is worked out from the edges' end points. The
// tiling is grown by stepping across edges: the neighbour across a copied edge
// is the copy's isometry applied to the tile, and across a 'self' edge it is
// the half turn about that edge's midpoint.
(function () {
  'use strict';

  const S = 100; // edge length in SVG units
  const h3 = Math.sqrt(3) / 2;
  const hexV = Array.from({ length: 6 }, (_, k) => [Math.cos(Math.PI / 3 * k), Math.sin(Math.PI / 3 * k)]);

  const TYPES = {
    sqT: { label: 'Squares, slid (opposite edges match)', verts: [[0, 0], [1, 0], [1, 1], [0, 1]],
      edges: [{ free: true }, { free: true }, { from: 0, kind: 'D' }, { from: 1, kind: 'D' }] },
    sqG: { label: 'Squares, slid and mirrored (glide)', verts: [[0, 0], [1, 0], [1, 1], [0, 1]],
      edges: [{ free: true }, { free: true }, { from: 0, kind: 'D' }, { from: 1, kind: 'G' }] },
    sqC4: { label: 'Squares, quarter turns at two corners', verts: [[0, 0], [1, 0], [1, 1], [0, 1]],
      edges: [{ free: true }, { from: 0, kind: 'D' }, { free: true }, { from: 2, kind: 'D' }] },
    sqC2: { label: 'Squares, half turns on every edge', verts: [[0, 0], [1, 0], [1, 1], [0, 1]],
      edges: [{ self: true }, { self: true }, { self: true }, { self: true }] },
    hexT: { label: 'Hexagons, slid (opposite edges match)', verts: hexV,
      edges: [{ free: true }, { free: true }, { free: true }, { from: 0, kind: 'D' }, { from: 1, kind: 'D' }, { from: 2, kind: 'D' }] },
    hexC3: { label: 'Hexagons, third turns at alternate corners', verts: hexV,
      edges: [{ free: true }, { from: 0, kind: 'D' }, { free: true }, { from: 2, kind: 'D' }, { free: true }, { from: 4, kind: 'D' }] },
    triC2: { label: 'Triangles, half turns on every edge', verts: [[0, 0], [1, 0], [0.5, h3]],
      edges: [{ self: true }, { self: true }, { self: true }] },
  };

  const params = [
    { key: 'type', label: 'Tile', type: 'select', default: 'sqT',
      options: Object.entries(TYPES).map(([k, t]) => [k, t.label]), shuffle: true },
    { key: 'n', label: 'Points per edge', type: 'range', min: 1, max: 4, step: 1, default: 2, shuffle: [1, 3] },
    { key: 'cells', label: 'Zoom out', type: 'range', min: 2, max: 10, step: 0.5, default: 4.5, shuffle: [3, 6] },
    { key: 'aspect', label: 'Sheet', type: 'select', default: 'square',
      options: [['square', 'Square'], ['portrait', 'A5 portrait'], ['landscape', 'A5 landscape']] },
    { key: 'fill', label: 'Fill', type: 'select', default: 'none',
      options: [['none', 'None'], ['checker', 'Alternate tiles']], shuffle: ['none', 'checker'] },
    { key: 'lineWidth', label: 'Line width', type: 'range', min: 0.5, max: 10, step: 0.5, default: 2.5, shuffle: [1.5, 5] },
    { key: 'handles', label: 'Show editing handles', type: 'checkbox', default: true },
    { key: 'e', type: 'hidden', default: '', clearOn: ['type', 'n'] },
  ];

  // --- geometry -------------------------------------------------------------

  const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
  const scale = (a, k) => [a[0] * k, a[1] * k];
  const perp = a => [-a[1], a[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
  const ang = a => Math.atan2(a[1], a[0]);
  const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6;

  // Affine maps [a, b, c, d, e, f] as in SVG matrix().
  const apply = (m, p) => [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];
  const compose = (A, B) => [
    A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1],
    A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3],
    A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5],
  ];
  const invert = m => {
    const det = m[0] * m[3] - m[1] * m[2];
    const a = m[3] / det, b = -m[1] / det, c = -m[2] / det, d = m[0] / det;
    return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])];
  };
  const halfTurn = p => [-1, 0, 0, -1, 2 * p[0], 2 * p[1]];

  // Isometry taking edge A→B onto edge C→D: 'D' keeps orientation (A→D, B→C),
  // 'G' mirrors (A→C, B→D).
  function edgeMap(kind, A, B, C, D) {
    if (kind === 'D') {
      const t = ang(sub(C, D)) - ang(sub(B, A)), c = Math.cos(t), s = Math.sin(t);
      return [c, s, -s, c, D[0] - (c * A[0] - s * A[1]), D[1] - (s * A[0] + c * A[1])];
    }
    const p = ang(sub(D, C)) + ang(sub(B, A)), c = Math.cos(p), s = Math.sin(p);
    return [c, s, s, -c, C[0] - (c * A[0] + s * A[1]), C[1] - (s * A[0] - c * A[1])];
  }

  // Catmull–Rom through the points, `per` samples per span; `before`/`after`
  // are optional neighbours beyond the ends (for smooth joins).
  function spline(P, per, before, after) {
    const pts = [before || add(P[0], sub(P[0], P[1])), ...P, after || add(P[P.length - 1], sub(P[P.length - 1], P[P.length - 2]))];
    const out = [P[0]];
    for (let i = 1; i < pts.length - 2; i++) {
      const [p0, p1, p2, p3] = [pts[i - 1], pts[i], pts[i + 1], pts[i + 2]];
      for (let k = 1; k <= per; k++) {
        const t = k / per, t2 = t * t, t3 = t2 * t;
        out.push([0, 1].map(j => 0.5 * (2 * p1[j] + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3)));
      }
    }
    return out;
  }

  function tileType(st) {
    const T = TYPES[st.type] || TYPES.sqT;
    const V = T.verts.map(v => scale(v, S));
    const editable = T.edges.map((e, k) => (e.free || e.self ? k : -1)).filter(k => k >= 0);
    const maps = T.edges.map((e, j) => {
      if (!e.kind) return null;
      return edgeMap(e.kind, V[e.from], V[(e.from + 1) % V.length], V[j], V[(j + 1) % V.length]);
    });
    return { T, V, editable, maps };
  }

  // Control points: per editable edge, n pairs (t along, h across), in edge units.
  function straight(n, count) {
    return Array.from({ length: count }, () => Array.from({ length: n }, (_, m) => [(m + 1) / (n + 1), 0]));
  }
  function randomCtrl(n, count) {
    return Array.from({ length: count }, () => Array.from({ length: n }, (_, m) =>
      [(m + 1) / (n + 1) + (Math.random() - 0.5) * 0.12 / n, (Math.random() - 0.5) * 0.45]));
  }
  const encode = ctrl => ctrl.map(e => e.map(([t, h]) => `${+t.toFixed(3)},${+h.toFixed(3)}`).join(',')).join('_');
  function decode(str, n, count) {
    if (!str) return straight(n, count);
    const edges = str.split('_').map(e => {
      const v = e.split(',').map(Number), pts = [];
      for (let i = 0; i + 1 < v.length; i += 2) pts.push([v[i], v[i + 1]]);
      return pts;
    });
    if (edges.length !== count || edges.some(e => e.length !== n || e.some(p => p.some(x => !Number.isFinite(x))))) return straight(n, count);
    return edges;
  }

  // World position of a control point on editable edge k.
  function ctrlWorld(tt, k, [t, h]) {
    const A = tt.V[k], B = tt.V[(k + 1) % tt.V.length];
    const end = tt.T.edges[k].self ? scale(add(A, B), 0.5) : B;
    return add(add(A, scale(sub(end, A), t)), scale(perp(sub(B, A)), h));
  }
  function ctrlFromWorld(tt, k, p) {
    const A = tt.V[k], B = tt.V[(k + 1) % tt.V.length];
    const end = tt.T.edges[k].self ? scale(add(A, B), 0.5) : B;
    const along = sub(end, A), across = perp(sub(B, A)), v = sub(p, A);
    return [dot(v, along) / dot(along, along), Math.max(-0.7, Math.min(0.7, dot(v, across) / dot(across, across)))];
  }

  // Every edge as a polyline running in boundary order.
  function edgeCurves(tt, ctrl) {
    const n = tt.V.length;
    const curves = new Array(n);
    tt.editable.forEach((k, idx) => {
      const A = tt.V[k], B = tt.V[(k + 1) % n];
      const pts = ctrl[idx].map(c => ctrlWorld(tt, k, c));
      if (tt.T.edges[k].self) {
        const M = scale(add(A, B), 0.5), turn = halfTurn(M);
        const half = spline([A, ...pts, M], 10, null, apply(turn, pts[pts.length - 1]));
        curves[k] = [...half, ...half.slice(0, -1).reverse().map(p => apply(turn, p))];
      } else {
        curves[k] = spline([A, ...pts, B], 10);
      }
    });
    tt.T.edges.forEach((e, j) => {
      if (!e.kind) return;
      const mapped = curves[e.from].map(p => apply(tt.maps[j], p));
      curves[j] = e.kind === 'D' ? mapped.reverse() : mapped;
    });
    return curves;
  }

  // Maps from the home tile to each neighbour, one per edge.
  function generators(tt) {
    const gens = [];
    tt.T.edges.forEach((e, j) => {
      if (e.self) gens.push(halfTurn(scale(add(tt.V[j], tt.V[(j + 1) % tt.V.length]), 0.5)));
      else if (e.kind) { gens.push(tt.maps[j]); gens.push(invert(tt.maps[j])); }
    });
    return gens;
  }

  function view(st) {
    const ratio = { square: 1, portrait: Math.SQRT2, landscape: Math.SQRT1_2 }[st.aspect];
    const W = st.cells * S, H = W * ratio;
    return { W, H };
  }

  const f = n => +n.toFixed(2);

  // --- render ---------------------------------------------------------------

  let current = null; // geometry of the last render, for dragging

  function render(st) {
    const tt = tileType(st);
    const ctrl = decode(st.e, st.n, tt.editable.length);
    const curves = edgeCurves(tt, ctrl);
    const centre = scale(tt.V.reduce((a, v) => add(a, v), [0, 0]), 1 / tt.V.length);
    const { W, H } = view(st);
    const x0 = centre[0] - W / 2, y0 = centre[1] - H / 2;

    // Grow the tiling outward from the home tile.
    const gens = generators(tt);
    const tiles = [{ m: [1, 0, 0, 1, 0, 0], parity: 0 }];
    const seen = new Map([[key(centre), 0]]);
    const reach = Math.hypot(W, H) / 2 + 2 * S;
    let twoColour = true;
    for (let i = 0; i < tiles.length && tiles.length < 4000; i++) {
      gens.forEach(g => {
        const m = compose(tiles[i].m, g);
        const c = apply(m, centre);
        if (Math.hypot(c[0] - centre[0], c[1] - centre[1]) > reach) return;
        const k = key(c), parity = tiles[i].parity ^ 1;
        if (seen.has(k)) { if (seen.get(k) !== parity) twoColour = false; return; }
        seen.set(k, parity);
        tiles.push({ m, parity });
      });
    }

    let d = '';
    curves.forEach(c => { c.forEach((p, i) => { if (i || !d) d += `${d ? 'L' : 'M'}${f(p[0])} ${f(p[1])}`; }); });
    d += 'Z';

    const lw = st.lineWidth * W / 1000;
    const out = [`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="${f(x0)} ${f(y0)} ${f(W)} ${f(H)}" width="${f(1000 * W / Math.max(W, H))}" height="${f(1000 * H / Math.max(W, H))}">`];
    out.push(`<defs><path id="tile" d="${d}"/><clipPath id="view"><rect x="${f(x0)}" y="${f(y0)}" width="${f(W)}" height="${f(H)}"/></clipPath></defs>`);
    out.push(`<rect x="${f(x0)}" y="${f(y0)}" width="${f(W)}" height="${f(H)}" fill="#fff"/>`);
    const fill = st.fill === 'checker' && twoColour;
    out.push(`<g clip-path="url(#view)" stroke="#000" stroke-width="${f(lw)}" stroke-linejoin="round">`);
    tiles.forEach(t => {
      out.push(`<use href="#tile" xlink:href="#tile" fill="${fill && t.parity ? '#000' : 'none'}" transform="matrix(${t.m.map(f).join(' ')})"/>`);
    });
    out.push('</g>');

    // Editing overlay (not exported): the home tile and its handles.
    const handles = [];
    tt.editable.forEach((k, idx) => {
      ctrl[idx].forEach((c, m) => {
        const p = ctrlWorld(tt, k, c);
        handles.push({ p, idx, m, map: null });
        if (tt.T.edges[k].self) {
          const turn = halfTurn(scale(add(tt.V[k], tt.V[(k + 1) % tt.V.length]), 0.5));
          handles.push({ p: apply(turn, p), idx, m, map: turn });
        }
        tt.T.edges.forEach((e, j) => { if (e.from === k) handles.push({ p: apply(tt.maps[j], p), idx, m, map: tt.maps[j] }); });
      });
    });
    current = { tt, ctrl, handles };
    if (st.handles) {
      const r = W / 140;
      out.push(`<g class="pg-guide"><path d="${d}" fill="none" stroke="#2f81f7" stroke-width="${f(W / 400)}"/>`);
      handles.forEach(h => {
        out.push(`<circle cx="${f(h.p[0])}" cy="${f(h.p[1])}" r="${f(r)}" fill="${h.map ? '#fff' : '#2f81f7'}" stroke="#2f81f7" stroke-width="${f(W / 500)}"/>`);
      });
      out.push('</g>');
    }
    if (st.fill === 'checker' && !twoColour) {
      out.push(`<text class="pg-guide" x="${f(x0 + W / 60)}" y="${f(y0 + H - W / 60)}" font-size="${f(W / 45)}" font-family="sans-serif" fill="#57606a">These tiles can't be coloured in two alternating colours.</text>`);
    }
    out.push('</svg>');
    return out.join('');
  }

  function key(p) { return `${Math.round(p[0] * 100)},${Math.round(p[1] * 100)}`; }

  // --- editing --------------------------------------------------------------

  const setEdges = ctrl => app.set({ e: encode(ctrl) });

  const app = Playground.mount({
    name: 'tiles',
    params,
    render,
    seeded: false,
    adjustShuffle(patch) {
      const count = TYPES[patch.type].edges.filter(e => e.free || e.self).length;
      patch.e = encode(randomCtrl(patch.n, count));
    },
    actions: [
      { label: 'Random edges', title: 'Bend every edge at random', run: () => setEdges(randomCtrl(app.state.n, current.tt.editable.length)) },
      { label: 'Straighten', title: 'Back to straight edges', run: () => app.set({ e: '' }) },
    ],
    help: 'Drag the blue dots to bend an edge; the hollow dots show where the matching edges follow. ' +
      'Every shape you make still fills the plane with no gaps. Draw your creature inside it with a pencil.',
  });

  const stage = app.stage;
  stage.style.touchAction = 'none';
  let drag = null;

  function worldPoint(e) {
    const svg = stage.querySelector('svg');
    const p = svg.createSVGPoint();
    p.x = e.clientX; p.y = e.clientY;
    const q = p.matrixTransform(svg.getScreenCTM().inverse());
    return { p: [q.x, q.y], unitsPerPx: svg.viewBox.baseVal.width / svg.getBoundingClientRect().width };
  }

  stage.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !current || !app.state.handles) return;
    const { p, unitsPerPx } = worldPoint(e);
    let best = null, bestD = 16 * unitsPerPx;
    current.handles.forEach(h => {
      const d = Math.hypot(h.p[0] - p[0], h.p[1] - p[1]);
      if (d < bestD) { bestD = d; best = h; }
    });
    if (!best) return;
    e.preventDefault();
    try { stage.setPointerCapture(e.pointerId); } catch (err) { /* synthetic events */ }
    drag = { h: best, frame: null, ctrl: current.ctrl.map(edge => edge.map(c => c.slice())) };
  });

  stage.addEventListener('pointermove', e => {
    if (!current) return;
    const { p, unitsPerPx } = worldPoint(e);
    if (!drag) {
      const over = app.state.handles && current.handles.some(h => Math.hypot(h.p[0] - p[0], h.p[1] - p[1]) < 16 * unitsPerPx);
      stage.style.cursor = over ? 'grab' : '';
      return;
    }
    // A hollow (copied) handle drags its original through the inverse map.
    const src = drag.h.map ? apply(invert(drag.h.map), p) : p;
    const k = current.tt.editable[drag.h.idx];
    drag.ctrl[drag.h.idx][drag.h.m] = ctrlFromWorld(current.tt, k, src);
    if (!drag.frame) {
      drag.frame = requestAnimationFrame(() => {
        if (!drag) return;
        drag.frame = null;
        setEdges(drag.ctrl);
      });
    }
  });

  function endDrag() {
    if (!drag) return;
    if (drag.frame) cancelAnimationFrame(drag.frame);
    setEdges(drag.ctrl);
    drag = null;
  }
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', endDrag);
})();
