// Moiré playground: stack up to three line patterns and let them interfere.
//
// Each layer is a family of curves where a "phase" function takes whole-number
// values: parallel lines, concentric circles, radial spokes, or a spiral, with
// optional wobble. The moiré bands between layers 1 and 2 are where their
// phase difference is near a whole number, so "fringes" are traced as the
// contour lines of cos(2π(φ1 − φ2)) = 0: the illusion turned into line art.
(function () {
  'use strict';

  const SIZE = 1000;
  const C = SIZE / 2;
  const TYPES = [['lines', 'Parallel lines'], ['circles', 'Concentric circles'], ['spokes', 'Radial spokes'], ['spiral', 'Spiral']];
  const WAVE = 150; // wobble wavelength (lines) in SVG units
  let dragging = false;

  function layerParams(n, defaults) {
    const on = s => s[`t${n}`] !== 'none';
    const types = n === 3 ? [['none', 'Off'], ...TYPES] : TYPES;
    return [
      { key: `h${n}`, label: `Layer ${n}`, type: 'heading' },
      { key: `t${n}`, label: 'Pattern', type: 'select', default: defaults.t, options: types,
        shuffle: n === 3 ? ['none', 'none', 'lines', 'circles', 'spokes'] : TYPES.map(t => t[0]) },
      { key: `s${n}`, label: 'Spacing', type: 'range', min: 3, max: 40, step: 0.1, default: defaults.s, show: on, shuffle: [5, 18] },
      { key: `a${n}`, label: 'Angle', type: 'range', min: -90, max: 90, step: 0.1, default: defaults.a, show: on, shuffle: [-90, 90] },
      { key: `x${n}`, label: 'Move across', type: 'range', min: -400, max: 400, step: 1, default: 0, show: on, shuffle: [-120, 120] },
      { key: `y${n}`, label: 'Move down', type: 'range', min: -400, max: 400, step: 1, default: 0, show: on, shuffle: [-120, 120] },
      { key: `w${n}`, label: 'Wobble', type: 'range', min: 0, max: 30, step: 0.5, default: 0,
        show: s => on(s) && (s[`t${n}`] === 'lines' || s[`t${n}`] === 'circles'), shuffle: [0, 8] },
    ];
  }

  const params = [
    { key: 'show', label: 'Show', type: 'select', default: 'layers',
      options: [['layers', 'Layers (the moiré appears)'], ['fringes', 'Fringes as lines'], ['both', 'Both']], shuffle: ['layers', 'layers', 'fringes'] },
    { key: 'lineWidth', label: 'Line width', type: 'range', min: 0.5, max: 8, step: 0.1, default: 2, shuffle: [1, 3.5] },
    { key: 'frame', label: 'Frame', type: 'select', default: 'square', options: [['square', 'Square'], ['circle', 'Circle']] },
    { key: 'drag', label: 'Dragging moves', type: 'select', default: '2',
      options: [['1', 'Layer 1'], ['2', 'Layer 2'], ['3', 'Layer 3']] },
    ...layerParams(1, { t: 'circles', s: 10, a: 0 }),
    ...layerParams(2, { t: 'circles', s: 10, a: 0 }),
    ...layerParams(3, { t: 'none', s: 10, a: 0 }),
  ];
  // Start with the second set of circles a little off-centre, the classic demo.
  params.find(p => p.key === 'x2').default = 60;

  function layer(st, n) {
    const t = st[`t${n}`];
    if (!t || t === 'none') return null;
    return { t, s: st[`s${n}`], a: st[`a${n}`] * Math.PI / 180, x: st[`x${n}`], y: st[`y${n}`], w: st[`w${n}`] };
  }

  const spokeCount = L => Math.max(3, Math.round(2 * Math.PI * 250 / L.s));

  // Phase at a sheet point: the layer's curves are where this is a whole number.
  function phase(L, px, py) {
    const dx = px - C - L.x, dy = py - C - L.y;
    const ca = Math.cos(L.a), sa = Math.sin(L.a);
    const u = dx * ca + dy * sa, v = -dx * sa + dy * ca;
    switch (L.t) {
      case 'lines': return (v + L.w * Math.sin(2 * Math.PI * u / WAVE)) / L.s;
      case 'circles': return (Math.hypot(u, v) + L.w * Math.sin(6 * Math.atan2(v, u))) / L.s;
      case 'spokes': return spokeCount(L) * Math.atan2(v, u) / (2 * Math.PI);
      default: return Math.hypot(u, v) / L.s - Math.atan2(v, u) / (2 * Math.PI);
    }
  }

  const f = n => +n.toFixed(1);
  const poly = pts => pts.length < 2 ? '' : 'M' + pts.map(p => `${f(p[0])} ${f(p[1])}`).join('L');

  // The layer's curves in its own coordinates (centre at 0, unrotated).
  function layerPath(L, reach) {
    const d = [];
    if (L.t === 'lines') {
      const step = L.w ? 4 : 2 * reach;
      for (let k = Math.ceil(-reach / L.s); k * L.s <= reach; k++) {
        const pts = [];
        for (let u = -reach; u <= reach + 1e-9; u += step) pts.push([u, k * L.s - L.w * Math.sin(2 * Math.PI * u / WAVE)]);
        d.push(poly(pts));
      }
    } else if (L.t === 'circles') {
      for (let k = 1; k * L.s - L.w <= reach; k++) {
        const r = k * L.s;
        if (!L.w) { d.push(`M${f(r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0`); continue; }
        const count = Math.max(48, Math.ceil(2 * Math.PI * r / 3));
        const pts = [];
        for (let i = 0; i <= count; i++) {
          const t = 2 * Math.PI * i / count, rr = Math.max(0, r - L.w * Math.sin(6 * t));
          pts.push([rr * Math.cos(t), rr * Math.sin(t)]);
        }
        d.push(poly(pts) + 'Z');
      }
    } else if (L.t === 'spokes') {
      const n = spokeCount(L);
      for (let j = 0; j < n; j++) {
        const t = 2 * Math.PI * j / n;
        d.push(`M0 0L${f(reach * Math.cos(t))} ${f(reach * Math.sin(t))}`);
      }
    } else {
      const pts = [];
      for (let t = 0; ; ) {
        const r = L.s * t / (2 * Math.PI);
        if (r > reach) break;
        pts.push([r * Math.cos(t), r * Math.sin(t)]);
        t += 3 / Math.max(r, 3);
      }
      d.push(poly(pts));
    }
    return d.join('');
  }

  // Contours of cos(2π(φ1 − φ2)) = 0 by marching squares.
  function fringes(L1, L2) {
    // Half resolution while dragging, so it keeps up.
    const N = dragging ? 300 : 600, g = SIZE / N;
    const val = new Float32Array((N + 1) * (N + 1));
    const del = new Float32Array((N + 1) * (N + 1));
    for (let j = 0; j <= N; j++) {
      for (let i = 0; i <= N; i++) {
        const d = phase(L1, i * g, j * g) - phase(L2, i * g, j * g);
        del[j * (N + 1) + i] = d;
        val[j * (N + 1) + i] = Math.cos(2 * Math.PI * d);
      }
    }
    // How far the phase difference moves across a cell, ignoring whole-number
    // jumps (spokes and spirals have a seam where the angle wraps around).
    const step = (p, q) => { const t = q - p; return Math.abs(t - Math.round(t)); };
    const segs = [];
    const lerp = (p, q) => p / (p - q);
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const a = val[j * (N + 1) + i], b = val[j * (N + 1) + i + 1];
        const c = val[(j + 1) * (N + 1) + i + 1], d = val[(j + 1) * (N + 1) + i];
        // Fringes closer together than the grid can't be traced: leave blank.
        const k = j * (N + 1) + i;
        if (Math.max(step(del[k], del[k + 1]), step(del[k], del[k + N + 1]), step(del[k], del[k + N + 2])) > 0.35) continue;
        const x = i * g, y = j * g, pts = [];
        if ((a < 0) !== (b < 0)) pts.push([x + g * lerp(a, b), y]);
        if ((b < 0) !== (c < 0)) pts.push([x + g, y + g * lerp(b, c)]);
        if ((d < 0) !== (c < 0)) pts.push([x + g * lerp(d, c), y + g]);
        if ((a < 0) !== (d < 0)) pts.push([x, y + g * lerp(a, d)]);
        if (pts.length === 2) segs.push(poly(pts));
        else if (pts.length === 4) { segs.push(poly([pts[0], pts[3]])); segs.push(poly([pts[1], pts[2]])); }
      }
    }
    return segs.join('');
  }

  function render(st) {
    const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${SIZE}" width="${SIZE}" height="${SIZE}">`];
    const clip = st.frame === 'circle' ? `<circle cx="${C}" cy="${C}" r="${C}"/>` : `<rect width="${SIZE}" height="${SIZE}"/>`;
    out.push(`<defs><clipPath id="frame">${clip}</clipPath></defs>`);
    out.push(`<rect width="${SIZE}" height="${SIZE}" fill="#fff"/>`);
    out.push(`<g clip-path="url(#frame)" fill="none" stroke="#000" stroke-width="${st.lineWidth}" stroke-linecap="round" stroke-linejoin="round">`);
    const layers = [1, 2, 3].map(n => layer(st, n));
    if (st.show !== 'fringes') {
      layers.forEach(L => {
        if (!L) return;
        const reach = Math.hypot(C + Math.abs(L.x), C + Math.abs(L.y)) + L.s;
        out.push(`<path transform="translate(${f(C + L.x)} ${f(C + L.y)}) rotate(${f(L.a * 180 / Math.PI)})" d="${layerPath(L, reach)}"/>`);
      });
    }
    if (st.show !== 'layers' && layers[0] && layers[1]) {
      out.push(`<path d="${fringes(layers[0], layers[1])}"${st.show === 'both' ? ` stroke-width="${f(st.lineWidth * 1.6)}"` : ''}/>`);
    }
    out.push('</g>');
    if (st.frame === 'circle') out.push(`<circle cx="${C}" cy="${C}" r="${C - st.lineWidth / 2}" fill="none" stroke="#000" stroke-width="${st.lineWidth}"/>`);
    out.push('</svg>');
    return out.join('');
  }

  const app = Playground.mount({
    name: 'moire',
    params,
    render,
    seeded: false,
    // Moiré is strongest when layers 1 and 2 are nearly alike: keep the second
    // layer's angle and spacing close to the first's.
    adjustShuffle(patch) {
      patch.a2 = Math.max(-90, Math.min(90, +(patch.a1 + (Math.random() - 0.5) * 12).toFixed(1)));
      patch.s2 = +(patch.s1 * (0.85 + Math.random() * 0.3)).toFixed(1);
      if (Math.random() < 0.6) patch.t2 = patch.t1;
      patch.x1 = 0; patch.y1 = 0;
    },
    help: 'Drag on the picture to slide a layer (choose which under "Dragging moves"). ' +
      'Small differences in angle or spacing between two layers make the biggest moiré. ' +
      '"Fringes as lines" traces the bands between layers 1 and 2.',
  });

  // Dragging slides the chosen layer.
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
    const n = app.state.drag;
    if (app.state[`t${n}`] === 'none') return;
    e.preventDefault();
    try { stage.setPointerCapture(e.pointerId); } catch (err) { /* synthetic events */ }
    const p = sheetPoint(e);
    dragging = true;
    drag = { n, start: p, x0: app.state[`x${n}`], y0: app.state[`y${n}`], frame: null, next: null };
  });

  stage.addEventListener('pointermove', e => {
    if (!drag) return;
    const p = sheetPoint(e);
    const clamp = v => Math.max(-400, Math.min(400, Math.round(v)));
    drag.next = { [`x${drag.n}`]: clamp(drag.x0 + p.x - drag.start.x), [`y${drag.n}`]: clamp(drag.y0 + p.y - drag.start.y) };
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
