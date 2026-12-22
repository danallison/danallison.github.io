// Truchet tiles.
//
// Each square tile has two orientations. "Quarter circles" (Smith tiles) and
// "Straight cuts" join the midpoints of neighbouring edges around two opposite
// corners; "Diagonals" join opposite corners. A crossing tile carries the
// strands straight across instead, optionally over/under like a weave.
//
// Two-colour fill: the grid corners are 2-coloured (checkerboard parity when
// the strand count is odd, all the same when even) and regions alternate
// colour at every strand, so the colouring is consistent across tiles.
(function () {
  'use strict';

  const S = 100; // tile size in SVG units
  const BLACK = '#000';
  const WHITE = '#fff';

  const params = [
    { key: 'style', label: 'Tile', type: 'select', default: 'arcs',
      options: [['arcs', 'Quarter circles'], ['chamfer', 'Straight cuts'], ['diagonal', 'Diagonals']],
      shuffle: ['arcs', 'arcs', 'chamfer', 'diagonal'] },
    { key: 'size', label: 'Tiles across', type: 'range', min: 2, max: 60, step: 1, default: 12, shuffle: [4, 26] },
    { key: 'aspect', label: 'Sheet', type: 'select', default: 'square',
      options: [['square', 'Square'], ['portrait', 'A5 portrait'], ['landscape', 'A5 landscape']] },
    { key: 'strands', label: 'Strands per tile', type: 'range', min: 1, max: 7, step: 1, default: 1,
      show: s => s.style !== 'diagonal', shuffle: [1, 5] },
    { key: 'ribbon', label: 'Ribbon width', type: 'range', min: 0.05, max: 0.4, step: 0.01, default: 0.3,
      show: s => s.style !== 'diagonal' && s.strands > 1, shuffle: [0.15, 0.4] },
    { key: 'cross', label: 'Crossing tiles', type: 'range', min: 0, max: 1, step: 0.05, default: 0,
      show: s => s.style !== 'diagonal', shuffle: [0, 0.3] },
    { key: 'weave', label: 'Over / under at crossings', type: 'checkbox', default: true,
      show: s => s.style !== 'diagonal' && s.cross > 0 && s.lines },
    { key: 'pattern', label: 'Orientation pattern', type: 'select', default: 'random',
      options: [['random', 'Random'], ['noise', 'Smooth noise'], ['rings', 'Rings'], ['diamonds', 'Diamonds'],
        ['blocks', 'Blocks'], ['checker', 'Checkerboard'], ['image', 'From an image']],
      shuffle: ['random', 'random', 'noise', 'rings', 'diamonds', 'blocks', 'checker'] },
    { key: 'bias', label: 'Bias', type: 'range', min: 0, max: 1, step: 0.05, default: 0.5,
      show: s => s.pattern === 'random' || s.pattern === 'noise', shuffle: [0.3, 0.7] },
    { key: 'scale', label: 'Pattern scale', type: 'range', min: 1, max: 20, step: 0.5, default: 4,
      show: s => ['noise', 'rings', 'diamonds', 'blocks'].includes(s.pattern), shuffle: [1.5, 8] },
    { key: 'chaos', label: 'Random flips', type: 'range', min: 0, max: 1, step: 0.05, default: 0,
      show: s => !['random', 'image'].includes(s.pattern), shuffle: [0, 0.2] },
    { key: 'photo', label: 'Image', type: 'image', show: s => s.pattern === 'image',
      hint: 'With two-colour fill and an odd strand count, tiles are turned to make the picture\'s light and dark. The image stays in your browser.' },
    { key: 'fill', label: 'Two-colour fill', type: 'checkbox', default: false,
      show: s => s.style !== 'diagonal', shuffle: 0.4 },
    { key: 'invert', label: 'Invert fill', type: 'checkbox', default: false,
      show: s => s.style !== 'diagonal' && s.fill },
    { key: 'lines', label: 'Lines', type: 'checkbox', default: true },
    { key: 'lineWidth', label: 'Line width', type: 'range', min: 1, max: 24, step: 1, default: 4,
      show: s => s.lines, shuffle: [2, 10] },
    { key: 'grid', label: 'Show tile grid', type: 'checkbox', default: false },
    { key: 'flips', type: 'hidden', default: '', clearOn: ['seed', 'size', 'aspect', 'pattern', 'style'] },
  ];

  // --- helpers --------------------------------------------------------------

  const f = n => +n.toFixed(2);

  function strandRadii(n, ribbon) {
    if (n === 1) return [0.5];
    return Array.from({ length: n }, (_, k) => 0.5 + ribbon * (k / (n - 1) - 0.5));
  }

  function dims(st) {
    const ratio = { square: 1, portrait: Math.SQRT2, landscape: Math.SQRT1_2 }[st.aspect];
    return { cols: st.size, rows: Math.max(1, Math.round(st.size * ratio)) };
  }

  function valueNoise(rng, cols, rows, scale) {
    const gw = Math.ceil(cols / scale) + 2;
    const gh = Math.ceil(rows / scale) + 2;
    const lattice = Array.from({ length: gw * gh }, () => rng());
    const smooth = t => t * t * (3 - 2 * t);
    return (x, y) => {
      const gx = x / scale, gy = y / scale;
      const x0 = Math.floor(gx), y0 = Math.floor(gy);
      const tx = smooth(gx - x0), ty = smooth(gy - y0);
      const v = (i, j) => lattice[j * gw + i];
      const a = v(x0, y0) + (v(x0 + 1, y0) - v(x0, y0)) * tx;
      const b = v(x0, y0 + 1) + (v(x0 + 1, y0 + 1) - v(x0, y0 + 1)) * tx;
      return a + (b - a) * ty;
    };
  }

  // Average luminance (0 = black, 1 = white) per tile, image cropped to cover the sheet.
  function imageTones(img, cols, rows) {
    const canvas = document.createElement('canvas');
    canvas.width = cols; canvas.height = rows;
    const c = canvas.getContext('2d');
    c.fillStyle = '#fff';
    c.fillRect(0, 0, cols, rows);
    c.imageSmoothingQuality = 'high';
    const sheet = cols / rows, pic = img.width / img.height;
    let sw = img.width, sh = img.height, sx = 0, sy = 0;
    if (pic > sheet) { sw = img.height * sheet; sx = (img.width - sw) / 2; }
    else { sh = img.width / sheet; sy = (img.height - sh) / 2; }
    c.drawImage(img, sx, sy, sw, sh, 0, 0, cols, rows);
    const d = c.getImageData(0, 0, cols, rows).data;
    const out = new Float32Array(cols * rows);
    for (let i = 0; i < out.length; i++) {
      out[i] = (0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2]) / 255;
    }
    return out;
  }

  // Corner colour for grid vertex (gx, gy): 1 = black.
  function cornerColorFn(n, invert) {
    const inv = invert ? 1 : 0;
    return n % 2 === 1 ? (gx, gy) => ((gx + gy) & 1) ^ inv : () => inv;
  }

  // Corners that carry the arcs, per orientation, in tile-local units.
  const PAIRS = [[[0, 0], [1, 1]], [[1, 0], [0, 1]]];

  // Colour at a point inside a tile (local coords 0..1), for measuring how dark
  // a tile is. `col(cx, cy)` gives the colour of a local corner.
  function colorAt(kind, o, x, y, radii, round, col) {
    const count = d => radii.reduce((k, r) => k + (r < d ? 1 : 0), 0);
    if (kind === 'cross') return col(0, 0) ^ ((count(x) + count(y)) & 1);
    let best = null, bestD = Infinity;
    PAIRS[o].forEach(([cx, cy]) => {
      const dx = Math.abs(x - cx), dy = Math.abs(y - cy);
      const d = round ? Math.hypot(dx, dy) : dx + dy;
      if (d < bestD) { bestD = d; best = [cx, cy]; }
    });
    return col(best[0], best[1]) ^ (count(bestD) & 1);
  }

  function blackFraction(kind, o, parity, radii, round, n, invert) {
    const cc = cornerColorFn(n, invert);
    const col = (cx, cy) => cc(cx + parity, cy);
    const N = 32;
    let black = 0;
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        black += colorAt(kind, o, (i + 0.5) / N, (j + 0.5) / N, radii, round, col);
      }
    }
    return black / (N * N);
  }

  // --- orientation field ----------------------------------------------------

  function orientations(st, rng, cols, rows, kinds, images, radii) {
    const o = new Uint8Array(cols * rows);
    const cx = (cols - 1) / 2, cy = (rows - 1) / 2;
    const pattern = st.pattern === 'image' && !images.photo ? 'random' : st.pattern;
    const noise = pattern === 'noise' ? valueNoise(rng, cols, rows, st.scale) : null;
    const flipRolls = Array.from({ length: cols * rows }, () => [rng(), rng()]);

    if (pattern === 'image') {
      const tones = imageTones(images.photo, cols, rows);
      const n = radii.length;
      const fillTone = st.fill && n % 2 === 1;
      if (!fillTone) {
        // Lines only (or even strands): lightness becomes the chance of one orientation.
        tones.forEach((t, i) => { o[i] = flipRolls[i][0] < t ? 1 : 0; });
        return o;
      }
      // Error diffusion: pick the orientation whose black area is closest to the target.
      const round = st.style === 'arcs';
      const frac = [0, 1].map(p => [0, 1].map(or => blackFraction('arc', or, p, radii, round, n, st.invert)));
      const crossFrac = [0, 1].map(p => blackFraction('cross', 0, p, radii, round, n, st.invert));
      const lo = Math.min(frac[0][0], frac[0][1]);
      const hi = Math.max(frac[0][0], frac[0][1]);
      const err = new Float32Array(cols * rows);
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          const idx = j * cols + i;
          const p = (i + j) & 1;
          const target = lo + (hi - lo) * (1 - tones[idx]) + err[idx];
          let got;
          if (kinds[idx] === 'cross') got = crossFrac[p];
          else {
            const pick = Math.abs(frac[p][0] - target) <= Math.abs(frac[p][1] - target) ? 0 : 1;
            o[idx] = pick;
            got = frac[p][pick];
          }
          const e = target - got;
          if (i + 1 < cols) err[idx + 1] += e * 7 / 16;
          if (j + 1 < rows) {
            if (i > 0) err[idx + cols - 1] += e * 3 / 16;
            err[idx + cols] += e * 5 / 16;
            if (i + 1 < cols) err[idx + cols + 1] += e * 1 / 16;
          }
        }
      }
      return o;
    }

    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const idx = j * cols + i;
        let v;
        switch (pattern) {
          case 'noise': v = noise(i, j) < st.bias; break;
          case 'rings': v = Math.floor(Math.hypot(i - cx, j - cy) / st.scale) % 2; break;
          case 'diamonds': v = Math.floor((Math.abs(i - cx) + Math.abs(j - cy)) / st.scale) % 2; break;
          case 'blocks': v = (Math.floor(i / st.scale) + Math.floor(j / st.scale)) % 2; break;
          case 'checker': v = (i + j) % 2; break;
          default: v = flipRolls[idx][0] < st.bias;
        }
        if (pattern !== 'random' && flipRolls[idx][1] < st.chaos) v = flipRolls[idx][0] < 0.5;
        o[idx] = v ? 1 : 0;
      }
    }
    return o;
  }

  // --- render ---------------------------------------------------------------

  function render(st, { rng, images }) {
    const { cols, rows } = dims(st);
    const W = cols * S, H = rows * S;
    const diagonal = st.style === 'diagonal';
    const round = st.style === 'arcs';
    const n = diagonal ? 1 : st.strands;
    const radii = strandRadii(n, st.ribbon);

    const kindRolls = Array.from({ length: cols * rows }, () => rng());
    const kinds = kindRolls.map(r => (!diagonal && r < st.cross ? 'cross' : 'arc'));
    const orient = orientations(st, rng, cols, rows, kinds, images, radii);
    const flips = new Set(st.flips ? st.flips.split('_') : []);
    flips.forEach(key => {
      const [i, j] = key.split('.').map(Number);
      if (i < cols && j < rows) orient[j * cols + i] ^= 1;
    });

    const cornerColor = cornerColorFn(n, st.invert);
    // All black regions go in one even-odd path: a tile is its square (when the
    // middle is black) plus every quarter region, so the bands alternate.
    const black = [];
    const lines = [];

    // Quarter region of radius r (tile units) around local corner (cx, cy) of tile (X, Y).
    function quarter(X, Y, cx, cy, r) {
      const R = r * S;
      const c = [X + cx * S, Y + cy * S];
      const p1 = [c[0] + (cx ? -R : R), c[1]];
      const p2 = [c[0], c[1] + (cy ? -R : R)];
      const sweep = cx === cy ? 1 : 0;
      const edge = round ? `A${f(R)} ${f(R)} 0 0 ${sweep} ${f(p2[0])} ${f(p2[1])}` : `L${f(p2[0])} ${f(p2[1])}`;
      return { p1, p2, c, edge };
    }

    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const idx = j * cols + i;
        const X = i * S, Y = j * S;
        const o = orient[idx];
        const col = (cx, cy) => cornerColor(i + cx, j + cy);

        if (diagonal) {
          lines.push(o === 0 ? `M${X} ${Y}L${X + S} ${Y + S}` : `M${X + S} ${Y}L${X} ${Y + S}`);
          continue;
        }

        if (kinds[idx] === 'cross') {
          const bounds = [0, ...radii, 1];
          if (st.fill) {
            for (let a = 0; a <= n; a++) {
              for (let b = 0; b <= n; b++) {
                if (!(col(0, 0) ^ ((a + b) & 1))) continue;
                const x0 = X + bounds[b] * S, x1 = X + bounds[b + 1] * S;
                const y0 = Y + bounds[a] * S, y1 = Y + bounds[a + 1] * S;
                black.push(`M${f(x0)} ${f(y0)}H${f(x1)}V${f(y1)}H${f(x0)}Z`);
              }
            }
          }
          // Over/under alternates on a checkerboard, so the strands weave.
          const underIsVertical = ((i + j + o) & 1) === 0;
          const gap = 0.06 + st.lineWidth / S;
          const lo = radii[0] - gap, hi = radii[n - 1] + gap;
          const broken = st.weave;
          radii.forEach(r => {
            const at = r * S;
            const full = (horizontal) => horizontal
              ? `M${X} ${f(Y + at)}H${X + S}`
              : `M${f(X + at)} ${Y}V${Y + S}`;
            const split = (horizontal) => horizontal
              ? `M${X} ${f(Y + at)}H${f(X + lo * S)}M${f(X + hi * S)} ${f(Y + at)}H${X + S}`
              : `M${f(X + at)} ${Y}V${f(Y + lo * S)}M${f(X + at)} ${f(Y + hi * S)}V${Y + S}`;
            lines.push(broken && !underIsVertical ? split(true) : full(true));
            lines.push(broken && underIsVertical ? split(false) : full(false));
          });
          continue;
        }

        const pair = PAIRS[o];
        if (st.fill) {
          // Corner wedges take the corner's colour; the middle has flipped n times.
          const middleBlack = col(pair[0][0], pair[0][1]) ^ (n & 1);
          if (middleBlack) black.push(`M${X} ${Y}H${X + S}V${Y + S}H${X}Z`);
          pair.forEach(([cx, cy]) => {
            radii.forEach(r => {
              const q = quarter(X, Y, cx, cy, r);
              black.push(`M${f(q.c[0])} ${f(q.c[1])}L${f(q.p1[0])} ${f(q.p1[1])}${q.edge}Z`);
            });
          });
        }
        pair.forEach(([cx, cy]) => {
          radii.forEach(r => {
            const q = quarter(X, Y, cx, cy, r);
            lines.push(`M${f(q.p1[0])} ${f(q.p1[1])}${q.edge}`);
          });
        });
      }
    }

    const m = st.lines ? st.lineWidth : 0;
    const out = [];
    out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-m} ${-m} ${W + 2 * m} ${H + 2 * m}" width="${W + 2 * m}" height="${H + 2 * m}">`);
    out.push(`<rect x="${-m}" y="${-m}" width="${W + 2 * m}" height="${H + 2 * m}" fill="${WHITE}"/>`);
    if (st.fill && !diagonal) {
      out.push(`<path d="${black.join('')}" fill="${BLACK}" fill-rule="evenodd"/>`);
    }
    if (st.grid) {
      const g = [];
      for (let i = 0; i <= cols; i++) g.push(`M${i * S} 0V${H}`);
      for (let j = 0; j <= rows; j++) g.push(`M0 ${j * S}H${W}`);
      out.push(`<path class="pg-guide" d="${g.join('')}" fill="none" stroke="#9cc4ff" stroke-width="1" vector-effect="non-scaling-stroke"/>`);
    }
    if (st.lines) {
      out.push(`<path d="${lines.join('')}" fill="none" stroke="${BLACK}" stroke-width="${st.lineWidth}" stroke-linecap="round" stroke-linejoin="round"/>`);
    }
    out.push('</svg>');
    return out.join('');
  }

  // Click a tile to flip it.
  function onStageClick(pt, st) {
    const { cols, rows } = dims(st);
    const i = Math.floor(pt.x / S), j = Math.floor(pt.y / S);
    if (i < 0 || j < 0 || i >= cols || j >= rows) return null;
    const key = `${i}.${j}`;
    const flips = new Set(st.flips ? st.flips.split('_') : []);
    if (flips.has(key)) flips.delete(key); else flips.add(key);
    return { flips: [...flips].join('_') };
  }

  Playground.mount({
    name: 'truchet',
    params,
    render,
    onStageClick,
    help: 'Click a tile to turn it. Turned tiles are kept in the link.',
  });
})();
