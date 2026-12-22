// Penrose tilings: two tile shapes that cover the plane but never repeat.
//
// Built by repeated subdivision of Robinson triangles (half tiles). Each
// half's twin is its mirror image across edge BC, so a whole tile is the
// triangle plus that reflection.
//   Rhombs (P3):        apex A; thin halves are 36-72-72, thick 108-36-36.
//   Kites & darts (P2): apex B; a kite half has legs BA = BC (BC is the
//                       kite's axis), a dart half likewise.
// Arcs are drawn around tile corners at half the edge length, so they meet
// every edge at its midpoint, at right angles, and join up across tiles into
// long smooth curves.
// Triangles far outside the view are dropped after each subdivision, so it
// can zoom deep without drawing the whole patch.
(function () {
  'use strict';

  const PHI = (1 + Math.sqrt(5)) / 2;
  const MAX_TRIANGLES = 60000;
  // The starting patch is made this many subdivisions bigger (and subdivided
  // that much more), so its edge is far away: φ⁶ ≈ 18 times the view.
  const EXTRA = 6;

  const params = [
    { key: 'tiling', label: 'Tiles', type: 'select', default: 'rhombs',
      options: [['rhombs', 'Thick and thin rhombs'], ['kites', 'Kites and darts']], shuffle: true },
    { key: 'start', label: 'Centre', type: 'select', default: 'sun',
      options: [['sun', 'Five-fold sun'], ['star', 'Star / decagon']], shuffle: true },
    { key: 'depth', label: 'Subdivisions', type: 'range', min: 1, max: 14, step: 1, default: 6, shuffle: [4, 8] },
    { key: 'zoom', label: 'Zoom', type: 'range', min: 0.5, max: 40, step: 0.5, default: 2, shuffle: [1.5, 5] },
    { key: 'spin', label: 'Rotate', type: 'range', min: 0, max: 72, step: 1, default: 0 },
    { key: 'edges', label: 'Tile edges', type: 'checkbox', default: true, shuffle: 0.6 },
    { key: 'arcs', label: 'Arcs', type: 'select', default: 'none',
      options: [['none', 'None'], ['a', 'Around one set of corners'], ['b', 'Around the other corners'], ['both', 'Both'],
        ['mix1', 'Mixed: one set on each tile type'], ['mix2', 'Mixed the other way']],
      shuffle: ['none', 'a', 'b', 'mix1', 'mix2', 'both'] },
    { key: 'fill', label: 'Fill', type: 'select', default: 'none',
      options: [['none', 'None'], ['t1', 'Thick rhombs / kites'], ['t0', 'Thin rhombs / darts']], shuffle: ['none', 'none', 't0', 't1'] },
    { key: 'lineWidth', label: 'Edge width', type: 'range', min: 0.3, max: 8, step: 0.1, default: 1.5, show: s => s.edges, shuffle: [0.8, 3] },
    { key: 'arcWidth', label: 'Arc width', type: 'range', min: 0.3, max: 12, step: 0.1, default: 3, show: s => s.arcs !== 'none', shuffle: [1, 5] },
    { key: 'cx', type: 'hidden', default: '0' },
    { key: 'cy', type: 'hidden', default: '0' },
  ];

  // --- geometry -------------------------------------------------------------

  const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
  const mul = (a, k) => [a[0] * k, a[1] * k];
  const len = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const polar = (r, t) => [r * Math.cos(t), r * Math.sin(t)];
  const toward = (a, b, d) => add(a, mul(sub(b, a), d / len(a, b)));

  // Reflection of p across the line through a and b.
  function reflect(p, a, b) {
    const d = sub(b, a), t = ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / (d[0] * d[0] + d[1] * d[1]);
    const foot = add(a, mul(d, t));
    return sub(mul(foot, 2), p);
  }

  // Triangles are [colour, A, B, C]; colour 0 = thin rhomb / kite half,
  // 1 = thick rhomb / dart half. (The fill option names follow that.)
  function subdivideRhombs(tris) {
    const r = [];
    for (const [c, A, B, C] of tris) {
      if (c === 0) {
        const P = add(A, mul(sub(B, A), 1 / PHI));
        r.push([0, C, P, B], [1, P, C, A]);
      } else {
        const Q = add(B, mul(sub(A, B), 1 / PHI)), R = add(B, mul(sub(C, B), 1 / PHI));
        r.push([1, R, C, A], [1, Q, R, B], [0, R, Q, A]);
      }
    }
    return r;
  }

  function subdivideKites(tris) {
    const r = [];
    for (const [c, A, B, C] of tris) {
      if (c === 0) {
        const Q = add(A, mul(sub(B, A), 1 / PHI)), R = add(B, mul(sub(C, B), 1 / PHI));
        r.push([1, R, Q, B], [0, Q, A, R], [0, C, A, R]);
      } else {
        const P = add(C, mul(sub(A, C), 1 / PHI));
        r.push([1, B, P, A], [0, P, C, B]);
      }
    }
    return r;
  }

  // Starting patches, about radius 1. Each tile is given as its two halves.
  function startPatch(tiling, start) {
    const t = [];
    const step = 2 * Math.PI / 5, half = Math.PI / 5;
    if (tiling === 'rhombs' && start === 'star') {
      // Ten thin halves around the centre: a decagon.
      for (let i = 0; i < 10; i++) {
        let B = polar(1, (2 * i - 1) * Math.PI / 10), C = polar(1, (2 * i + 1) * Math.PI / 10);
        if (i % 2 === 0) [B, C] = [C, B];
        t.push([0, [0, 0], B, C]);
      }
      return t;
    }
    for (let k = 0; k < 5; k++) {
      const axis = k * step;
      for (const s of [-1, 1]) {
        if (tiling === 'rhombs') {
          // Five thick rhombs, their 72° corners at the centre (B), axis BC.
          const B = [0, 0], C = polar(1, axis), A = polar(1 / PHI, axis + s * half);
          t.push([1, A, B, C]);
        } else if (start === 'sun') {
          // Five kites, tips at the centre (B), axis BC to the tail.
          const B = [0, 0], C = polar(1, axis), A = polar(1, axis + s * half);
          t.push([0, A, B, C]);
        } else {
          // Five darts, tips at the centre (C), axis CB to the inner corner.
          const C = [0, 0], B = polar(1 / PHI, axis), A = polar(1, axis + s * half);
          t.push([1, A, B, C]);
        }
      }
    }
    return t;
  }

  // --- render ---------------------------------------------------------------

  const f = n => +n.toFixed(2);

  function render(st) {
    const SIZE = 1000;
    const view = 1 / st.zoom;                       // half-width of the view, world units
    const cx = Number(st.cx) || 0, cy = Number(st.cy) || 0;
    const rot = st.spin * Math.PI / 180;
    // World -> SVG: rotate about the view centre, then scale.
    const k = SIZE / 2 / view;
    const toSvg = p => {
      const x = p[0] - cx, y = p[1] - cy;
      return [SIZE / 2 + k * (x * Math.cos(rot) - y * Math.sin(rot)), SIZE / 2 + k * (x * Math.sin(rot) + y * Math.cos(rot))];
    };
    const reach = view * Math.SQRT2;
    const visible = tri => {
      const g = [(tri[1][0] + tri[2][0] + tri[3][0]) / 3, (tri[1][1] + tri[2][1] + tri[3][1]) / 3];
      const r = Math.max(len(g, tri[1]), len(g, tri[2]), len(g, tri[3]));
      return Math.hypot(g[0] - cx, g[1] - cy) <= reach + 2 * r;
    };

    const big = Math.pow(PHI, EXTRA);
    let tris = startPatch(st.tiling, st.start).map(([c, A, B, C]) => [c, mul(A, big), mul(B, big), mul(C, big)]);
    const subdivide = st.tiling === 'rhombs' ? subdivideRhombs : subdivideKites;
    let depth = 0, capped = false;
    for (; depth < st.depth + EXTRA; depth++) {
      const next = subdivide(tris).filter(visible);
      if (next.length > MAX_TRIANGLES) { capped = true; break; }
      tris = next;
    }
    tris = tris.filter(visible);

    const P = p => { const q = toSvg(p); return `${f(q[0])} ${f(q[1])}`; };
    const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${SIZE}" width="${SIZE}" height="${SIZE}">`];
    out.push(`<defs><clipPath id="view"><rect width="${SIZE}" height="${SIZE}"/></clipPath></defs>`);
    out.push(`<rect width="${SIZE}" height="${SIZE}" fill="#fff"/>`);
    out.push('<g clip-path="url(#view)">');

    // Fill: whole tiles (triangle + mirror twin), once per tile.
    if (st.fill !== 'none') {
      const want = st.fill === 't1' ? 1 : 0;
      const seen = new Set(), d = [];
      tris.forEach(([c, A, B, C]) => {
        if (c !== want) return;
        const m = add(B, C), key = `${Math.round(m[0] * 1e6)},${Math.round(m[1] * 1e6)}`;
        if (seen.has(key)) return;
        seen.add(key);
        d.push(`M${P(A)}L${P(B)}L${P(reflect(A, B, C))}L${P(C)}Z`);
      });
      out.push(`<path d="${d.join('')}" fill="#000"/>`);
    }

    // Arcs: around a corner V, radius r, from its edge toward `a` to its edge toward `b`.
    if (st.arcs !== 'none') {
      const d = [];
      const arc = (V, a, b, r) => {
        const p = toSvg(toward(V, a, r)), q = toSvg(toward(V, b, r)), v = toSvg(V);
        const R = r * k;
        const sweep = ((p[0] - v[0]) * (q[1] - v[1]) - (p[1] - v[1]) * (q[0] - v[0])) > 0 ? 1 : 0;
        d.push(`M${f(p[0])} ${f(p[1])}A${f(R)} ${f(R)} 0 0 ${sweep} ${f(q[0])} ${f(q[1])}`);
      };
      tris.forEach(([c, A, B, C]) => {
        // Which set this triangle draws.
        let set = st.arcs;
        if (set === 'mix1') set = c === 1 ? 'a' : 'b';
        if (set === 'mix2') set = c === 1 ? 'b' : 'a';
        const drawA = set === 'a' || set === 'both', drawB = set === 'b' || set === 'both';
        if (st.tiling === 'rhombs') {
          const r = len(A, B) / 2; // half the rhomb edge
          if (drawA) arc(A, B, C, r);
          if (drawB) { arc(B, A, C, r); arc(C, A, B, r); }
        } else {
          if (drawA) arc(B, A, C, len(B, A) / 2);   // kite tip / dart inner corner
          if (drawB) arc(C, A, B, len(C, A) / 2);   // kite tail / dart tip
        }
      });
      out.push(`<path d="${d.join('')}" fill="none" stroke="#000" stroke-width="${st.arcWidth}" stroke-linecap="butt"/>`);
    }

    // Edges: the two sides of each half that aren't shared with its twin.
    if (st.edges) {
      const seen = new Set(), d = [];
      const edge = (a, b) => {
        const m = add(a, b), key = `${Math.round(m[0] * 1e6)},${Math.round(m[1] * 1e6)}`;
        if (seen.has(key)) return;
        seen.add(key);
        d.push(`M${P(a)}L${P(b)}`);
      };
      tris.forEach(([, A, B, C]) => { edge(A, B); edge(C, A); });
      out.push(`<path d="${d.join('')}" fill="none" stroke="#000" stroke-width="${st.lineWidth}" stroke-linecap="round"/>`);
    }
    out.push('</g>');
    if (capped) {
      out.push(`<text class="pg-guide" x="12" y="${SIZE - 14}" font-size="18" font-family="sans-serif" fill="#57606a">Stopped at ${depth - EXTRA} subdivisions (too many tiles to draw); zoom in to go deeper.</text>`);
    }
    out.push('</svg>');
    return out.join('');
  }

  // --- panning --------------------------------------------------------------

  const app = Playground.mount({
    name: 'penrose',
    params,
    render,
    seeded: false,
    adjustShuffle(patch) { patch.cx = '0'; patch.cy = '0'; },
    actions: [{ label: 'Re-centre', title: 'Back to the centre of the pattern', run: () => app.set({ cx: '0', cy: '0' }) }],
    help: 'Drag to move around; zoom in and add subdivisions to go deeper. ' +
      'The pattern never repeats, yet any patch you see turns up again and again elsewhere. ' +
      'Arcs join across tiles into long curves.',
  });

  const stage = app.stage;
  stage.style.touchAction = 'none';
  stage.style.cursor = 'move';
  let drag = null;

  function svgPoint(e) {
    const svg = stage.querySelector('svg');
    const p = svg.createSVGPoint();
    p.x = e.clientX; p.y = e.clientY;
    return p.matrixTransform(svg.getScreenCTM().inverse());
  }

  stage.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !stage.querySelector('svg')) return;
    e.preventDefault();
    try { stage.setPointerCapture(e.pointerId); } catch (err) { /* synthetic events */ }
    drag = { start: svgPoint(e), cx: Number(app.state.cx) || 0, cy: Number(app.state.cy) || 0, frame: null, next: null };
  });

  stage.addEventListener('pointermove', e => {
    if (!drag) return;
    const p = svgPoint(e);
    // Screen movement back into world units (undo scale and rotation).
    const k = 500 * app.state.zoom, rot = app.state.spin * Math.PI / 180;
    const dx = (p.x - drag.start.x) / k, dy = (p.y - drag.start.y) / k;
    const wx = dx * Math.cos(rot) + dy * Math.sin(rot), wy = -dx * Math.sin(rot) + dy * Math.cos(rot);
    drag.next = { cx: (drag.cx - wx).toFixed(6), cy: (drag.cy - wy).toFixed(6) };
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
    if (drag.next) app.set(drag.next);
    drag = null;
  }
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', endDrag);
})();
