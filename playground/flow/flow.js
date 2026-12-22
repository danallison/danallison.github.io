// Flow fields: evenly spaced streamlines through an invisible field.
//
// Lines follow the field's direction and stop when they come too close to
// another line (Jobard & Lefer, "Creating evenly-spaced streamlines"). New
// lines start one gap to the side of existing ones, so the page fills evenly
// and no two lines cross.
(function () {
  'use strict';

  const LONG = 1000;

  const params = [
    { key: 'field', label: 'Field', type: 'select', default: 'noise',
      options: [['noise', 'Smooth noise'], ['curl', 'Curl noise (swirlier)'], ['vortices', 'Whirlpools'],
        ['charges', 'Magnet-style charges'], ['waves', 'Crossing waves']], shuffle: true },
    { key: 'scale', label: 'Feature size', type: 'range', min: 50, max: 800, step: 10, default: 300,
      show: s => ['noise', 'curl', 'waves'].includes(s.field), shuffle: [120, 500] },
    { key: 'twist', label: 'Twist', type: 'range', min: 0.2, max: 4, step: 0.1, default: 1,
      show: s => s.field === 'noise' || s.field === 'waves', shuffle: [0.5, 2.5] },
    { key: 'count', label: 'How many', type: 'range', min: 1, max: 16, step: 1, default: 5,
      show: s => s.field === 'vortices' || s.field === 'charges', shuffle: [2, 9] },
    { key: 'gap', label: 'Line spacing', type: 'range', min: 4, max: 50, step: 0.5, default: 12, shuffle: [6, 22] },
    { key: 'endGap', label: 'How close line ends may come', type: 'range', min: 0.1, max: 0.95, step: 0.05, default: 0.5, shuffle: [0.3, 0.8] },
    { key: 'minLength', label: 'Shortest line', type: 'range', min: 0, max: 300, step: 5, default: 40, shuffle: [10, 120] },
    { key: 'lineWidth', label: 'Line width', type: 'range', min: 0.5, max: 10, step: 0.1, default: 2, shuffle: [1, 4] },
    { key: 'taper', label: 'Taper line ends', type: 'checkbox', default: false, shuffle: 0.4 },
    { key: 'aspect', label: 'Sheet', type: 'select', default: 'square',
      options: [['square', 'Square'], ['portrait', 'A5 portrait'], ['landscape', 'A5 landscape'], ['circle', 'Circle']] },
  ];

  // --- fields: each returns a function (x, y) -> [vx, vy] ------------------

  function valueNoise(rng) {
    const N = 64;
    const g = Array.from({ length: N * N }, () => rng());
    const s = t => t * t * (3 - 2 * t);
    const at = (i, j) => g[((j % N) + N) % N * N + ((i % N) + N) % N];
    return (x, y) => {
      const x0 = Math.floor(x), y0 = Math.floor(y), tx = s(x - x0), ty = s(y - y0);
      const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * tx;
      const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * tx;
      return a + (b - a) * ty;
    };
  }

  function makeField(st, rng, W, H) {
    if (st.field === 'noise' || st.field === 'curl') {
      const n1 = valueNoise(rng), n2 = valueNoise(rng);
      const noise = (x, y) => n1(x / st.scale, y / st.scale) * 0.75 + n2(x / st.scale * 2.3, y / st.scale * 2.3) * 0.25;
      if (st.field === 'noise') {
        return (x, y) => { const a = noise(x, y) * Math.PI * 4 * st.twist; return [Math.cos(a), Math.sin(a)]; };
      }
      // Curl of the noise: flows around its hills and hollows, never in or out.
      const e = 1;
      return (x, y) => [(noise(x, y + e) - noise(x, y - e)) / (2 * e), -(noise(x + e, y) - noise(x - e, y)) / (2 * e)];
    }
    if (st.field === 'waves') {
      const p1 = rng() * 6.28, p2 = rng() * 6.28, k = 2 * Math.PI / st.scale;
      return (x, y) => {
        const a = st.twist * (Math.sin(x * k + p1) + Math.cos(y * k * 0.8 + p2)) + 0.4;
        return [Math.cos(a), Math.sin(a)];
      };
    }
    const pts = Array.from({ length: st.count }, () => ({
      x: W * (0.1 + 0.8 * rng()), y: H * (0.1 + 0.8 * rng()), s: rng() < 0.5 ? -1 : 1, k: 0.6 + rng(),
    }));
    if (st.field === 'vortices') {
      // Whirlpools plus a slow drift, so lines travel between them.
      const drift = [Math.cos(rng() * 6.28) * 0.002, Math.sin(rng() * 6.28) * 0.002];
      return (x, y) => {
        let vx = drift[0], vy = drift[1];
        pts.forEach(p => {
          const dx = x - p.x, dy = y - p.y, r2 = dx * dx + dy * dy + 100;
          vx += -dy * p.s * p.k / r2; vy += dx * p.s * p.k / r2;
        });
        return [vx, vy];
      };
    }
    // Charges: field lines run out of the + charges and into the − ones.
    if (pts.length > 1 && pts.every(p => p.s === pts[0].s)) pts[1].s = -pts[0].s;
    return (x, y) => {
      let vx = 0, vy = 0;
      pts.forEach(p => {
        const dx = x - p.x, dy = y - p.y, r2 = dx * dx + dy * dy + 25;
        vx += dx * p.s * p.k / r2; vy += dy * p.s * p.k / r2;
      });
      return [vx, vy];
    };
  }

  // --- streamlines ----------------------------------------------------------

  function streamlines(st, field, W, H, rng, inside) {
    const dsep = st.gap, dtest = st.gap * st.endGap, step = Math.max(0.8, st.gap / 5);
    const cell = dsep;
    const cols = Math.ceil(W / cell) + 1, rows = Math.ceil(H / cell) + 1;
    const grid = Array.from({ length: cols * rows }, () => []);

    const cellOf = (x, y) => Math.floor(y / cell) * cols + Math.floor(x / cell);
    // Is p at least d away from every accepted line?
    function clear(x, y, d) {
      const ci = Math.floor(x / cell), cj = Math.floor(y / cell), r = Math.ceil(d / cell);
      for (let j = cj - r; j <= cj + r; j++) {
        if (j < 0 || j >= rows) continue;
        for (let i = ci - r; i <= ci + r; i++) {
          if (i < 0 || i >= cols) continue;
          for (const p of grid[j * cols + i]) if ((p[0] - x) ** 2 + (p[1] - y) ** 2 < d * d) return false;
        }
      }
      return true;
    }
    const dir = (x, y) => {
      const v = field(x, y), n = Math.hypot(v[0], v[1]);
      return n < 1e-12 ? null : [v[0] / n, v[1] / n];
    };

    // Follow the field one way from p (sign ±1) until something stops it.
    // `other` is the line's half traced the other way from the same seed.
    function trace(x, y, sign, other) {
      const pts = [];
      const skip = Math.ceil(2 * dtest / step) + 2;
      const hits = (list, from, to, nx, ny) => {
        for (let k = from; k < to; k += 2) {
          if ((list[k][0] - nx) ** 2 + (list[k][1] - ny) ** 2 < dtest * dtest) return true;
        }
        return false;
      };
      const maxSteps = 4 * (W + H) / step;
      for (let n = 0; n < maxSteps; n++) {
        const d1 = dir(x, y);
        if (!d1) break;
        const mx = x + sign * d1[0] * step / 2, my = y + sign * d1[1] * step / 2;
        const d2 = dir(mx, my);
        if (!d2) break;
        const nx = x + sign * d2[0] * step, ny = y + sign * d2[1] * step;
        if (!inside(nx, ny) || !clear(nx, ny, dtest)) break;
        // Don't run into this line's own earlier part: skip the points just
        // behind, and the other half's points next to the seed.
        if (hits(pts, 0, pts.length - skip, nx, ny) || hits(other, skip, other.length, nx, ny)) break;
        x = nx; y = ny;
        pts.push([x, y]);
      }
      return pts;
    }

    function lineFrom(x, y) {
      if (!inside(x, y) || !clear(x, y, dsep) || !dir(x, y)) return null;
      const fwd = trace(x, y, 1, []);
      const back = trace(x, y, -1, fwd);
      const line = [...back.reverse(), [x, y], ...fwd];
      let len = 0;
      for (let i = 1; i < line.length; i++) len += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
      if (line.length < 2 || len < Math.max(st.minLength, step * 2)) return null;
      line.forEach(p => grid[cellOf(p[0], p[1])].push(p));
      return line;
    }

    const lines = [];
    const queue = [];
    const accept = l => { if (l) { lines.push(l); queue.push(l); } return l; };
    // Seeds one gap to either side of every accepted line; then random seeds
    // for any regions the first pass never reached.
    const grow = () => {
      while (queue.length) {
        const l = queue.shift();
        const every = Math.max(1, Math.round(dsep / step / 2));
        for (let i = 0; i < l.length; i += every) {
          const a = l[Math.max(0, i - 1)], b = l[Math.min(l.length - 1, i + 1)];
          const tx = b[0] - a[0], ty = b[1] - a[1], tn = Math.hypot(tx, ty) || 1;
          const nx = -ty / tn * dsep, ny = tx / tn * dsep;
          accept(lineFrom(l[i][0] + nx, l[i][1] + ny));
          accept(lineFrom(l[i][0] - nx, l[i][1] - ny));
        }
      }
    };
    accept(lineFrom(W / 2, H / 2));
    grow();
    const tries = Math.ceil(W * H / (dsep * dsep) / 2);
    for (let t = 0; t < tries; t++) {
      if (accept(lineFrom(rng() * W, rng() * H))) grow();
    }
    return lines;
  }

  // --- render ---------------------------------------------------------------

  const f = n => +n.toFixed(1);

  function render(st, { rng }) {
    const ratio = { square: 1, circle: 1, portrait: Math.SQRT2, landscape: Math.SQRT1_2 }[st.aspect];
    const W = ratio <= 1 ? LONG : LONG / ratio, H = W * ratio;
    const circle = st.aspect === 'circle';
    const inside = circle
      ? (x, y) => (x - W / 2) ** 2 + (y - H / 2) ** 2 <= (W / 2) ** 2
      : (x, y) => x >= 0 && y >= 0 && x <= W && y <= H;
    const field = makeField(st, rng, W, H);
    const lines = streamlines(st, field, W, H, rng, inside);

    const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(W)} ${f(H)}" width="${f(W)}" height="${f(H)}">`];
    out.push(`<rect width="${f(W)}" height="${f(H)}" fill="#fff"/>`);
    const lw = st.lineWidth;
    if (st.taper) {
      // Each line as a ribbon that swells from nothing at its ends.
      const shapes = lines.map(l => {
        const s = [0];
        for (let i = 1; i < l.length; i++) s.push(s[i - 1] + Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]));
        const len = s[s.length - 1], ramp = Math.min(len / 2, st.gap * 4);
        const left = [], right = [];
        l.forEach((p, i) => {
          const a = l[Math.max(0, i - 1)], b = l[Math.min(l.length - 1, i + 1)];
          const tx = b[0] - a[0], ty = b[1] - a[1], tn = Math.hypot(tx, ty) || 1;
          const w = lw / 2 * Math.sin(Math.PI / 2 * Math.min(1, s[i] / ramp, (len - s[i]) / ramp));
          left.push([p[0] - ty / tn * w, p[1] + tx / tn * w]);
          right.push([p[0] + ty / tn * w, p[1] - tx / tn * w]);
        });
        return 'M' + [...left, ...right.reverse()].map(p => `${f(p[0])} ${f(p[1])}`).join('L') + 'Z';
      });
      out.push(`<path d="${shapes.join('')}" fill="#000"/>`);
    } else {
      const d = lines.map(l => 'M' + l.map(p => `${f(p[0])} ${f(p[1])}`).join('L')).join('');
      out.push(`<path d="${d}" fill="none" stroke="#000" stroke-width="${lw}" stroke-linecap="round" stroke-linejoin="round"/>`);
    }
    if (circle) out.push(`<circle cx="${f(W / 2)}" cy="${f(H / 2)}" r="${f(W / 2 - lw / 2)}" fill="none" stroke="#000" stroke-width="${lw}"/>`);
    out.push('</svg>');
    return out.join('');
  }

  Playground.mount({
    name: 'flow',
    params,
    render,
    help: 'Lines follow an invisible field and stop before they touch, so the page fills evenly. ' +
      'New seed gives a new field; "How close line ends may come" lower packs the ends tighter.',
  });
})();
