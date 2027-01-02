// Shared shell for playground tools.
//
// A tool calls Playground.mount({ name, params, render, onStageClick }).
// The shell builds the controls, keeps every setting in the URL, provides a
// seeded random number generator, and handles Shuffle / New seed / Export SVG
// / Export PNG (each opens in a new tab).
//
// Param spec fields:
//   key, label, type: 'range' | 'select' | 'checkbox' | 'text' | 'image' | 'hidden' | 'heading'
//   (a heading is just a section title in the panel; it has no value)
//   default
//   range: min, max, step      select: options [[value, label], ...]
//   text: maxLength (default 40)
//   show(state) -> bool        only show the control when this is true
//   shuffle: range -> true or [lo, hi]; select -> true or [values];
//            checkbox -> probability of true. Omit to leave it alone on Shuffle.
//   clearOn: [keys]            (hidden) reset to default when these change
//
// cfg.actions: [{ label, title, run() }] adds tool-specific buttons.
// cfg.adjustShuffle(patch, state) can fix up a shuffled patch before it applies.
// cfg.seeded: false hides the seed (New seed button, seed label, URL) for
// tools that use no randomness.
// mount() returns { state, set, update, stage } for tools that handle their
// own pointer input on the stage.
(function () {
  'use strict';

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const randomSeed = () => Math.floor(Math.random() * 1e6);
  const PNG_SIZE = 3000; // pixels on the long side of an exported PNG

  function decimals(step) {
    const s = String(step);
    return s.includes('.') ? s.split('.')[1].length : 0;
  }

  function parse(p, raw) {
    if (p.type === 'range') {
      const v = Number(raw);
      return Number.isFinite(v) ? Math.min(p.max, Math.max(p.min, v)) : p.default;
    }
    if (p.type === 'checkbox') return raw === '1' || raw === 'true';
    if (p.type === 'select') return p.options.some(o => o[0] === raw) ? raw : p.default;
    return raw;
  }

  function serialize(p, v) {
    if (p.type === 'checkbox') return v ? '1' : '0';
    return String(v);
  }

  function el(tag, attrs, children) {
    const e = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => {
      if (k === 'text') e.textContent = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v);
    });
    (children || []).forEach(c => e.appendChild(c));
    return e;
  }

  function mount(cfg) {
    const root = document.getElementById('playground');
    const params = cfg.params.filter(p => p.type !== 'image' && p.type !== 'heading');
    const imageParams = cfg.params.filter(p => p.type === 'image');
    const images = {};
    const state = {};
    params.forEach(p => { state[p.key] = p.default; });
    state.seed = randomSeed();

    const query = new URLSearchParams(location.search);
    params.forEach(p => { if (query.has(p.key)) state[p.key] = parse(p, query.get(p.key)); });
    if (query.has('seed')) state.seed = parseInt(query.get('seed'), 10) || 0;

    // Layout
    const stage = el('div', { class: 'pg-stage' });
    const seedLabel = el('span', { class: 'pg-seed' });
    const panel = el('div', { class: 'pg-panel' });
    root.appendChild(el('div', { class: 'pg-app' }, [stage, panel]));

    const button = (text, title, fn) => el('button', { type: 'button', title, text, onclick: fn });
    const seeded = cfg.seeded !== false;
    panel.appendChild(el('div', { class: 'pg-buttons' }, [
      ...(seeded ? [button('New seed', 'Same settings, new randomness (n)', () => set({ seed: randomSeed() }))] : []),
      button('Shuffle', 'Randomize the settings (s)', shuffle),
      button('Export SVG', 'Open the picture as an SVG in a new tab', exportSVG),
      button('Export PNG', `Open the picture as a PNG (${PNG_SIZE}px on its long side) in a new tab`, exportPNG),
      button('Copy link', 'Copy a link to this exact picture', copyLink),
    ]));
    if (cfg.actions) {
      panel.appendChild(el('div', { class: 'pg-buttons' },
        cfg.actions.map(a => button(a.label, a.title || '', () => a.run()))));
    }
    if (seeded) panel.appendChild(el('div', { class: 'pg-hint' }, [seedLabel]));

    // Controls
    const controls = [];
    cfg.params.forEach(p => {
      if (p.type === 'hidden') return;
      if (p.type === 'heading') {
        const wrap = el('div', { class: 'pg-heading', text: p.label });
        panel.appendChild(wrap);
        controls.push({ p, wrap });
        return;
      }
      const wrap = el('div', { class: 'pg-control' });
      const valueLabel = el('span', { class: 'pg-value' });
      let input;
      if (p.type === 'range') {
        input = el('input', { type: 'range', min: p.min, max: p.max, step: p.step || 1 });
        input.addEventListener('input', () => set({ [p.key]: Number(input.value) }));
        wrap.appendChild(el('label', {}, [el('span', { text: p.label }), valueLabel]));
        wrap.appendChild(input);
      } else if (p.type === 'select') {
        input = el('select', {}, p.options.map(([v, l]) => el('option', { value: v, text: l })));
        input.addEventListener('change', () => set({ [p.key]: input.value }));
        wrap.appendChild(el('label', {}, [el('span', { text: p.label })]));
        wrap.appendChild(input);
      } else if (p.type === 'checkbox') {
        input = el('input', { type: 'checkbox' });
        input.addEventListener('change', () => set({ [p.key]: input.checked }));
        wrap.appendChild(el('label', { class: 'pg-check' }, [input, el('span', { text: p.label })]));
      } else if (p.type === 'text') {
        input = el('input', { type: 'text', maxlength: p.maxLength || 40, spellcheck: 'false' });
        input.addEventListener('input', () => set({ [p.key]: input.value }));
        wrap.appendChild(el('label', {}, [el('span', { text: p.label })]));
        wrap.appendChild(input);
      } else if (p.type === 'image') {
        input = el('input', { type: 'file', accept: 'image/*' });
        input.addEventListener('change', () => {
          const file = input.files[0];
          if (!file) return;
          const img = new Image();
          img.onload = () => { images[p.key] = img; update(); };
          img.src = URL.createObjectURL(file);
        });
        wrap.appendChild(el('label', {}, [el('span', { text: p.label })]));
        wrap.appendChild(input);
        if (p.hint) wrap.appendChild(el('div', { class: 'pg-hint', text: p.hint }));
      }
      panel.appendChild(wrap);
      controls.push({ p, wrap, input, valueLabel });
    });

    if (cfg.help) panel.appendChild(el('p', { class: 'pg-hint', text: cfg.help }));
    panel.appendChild(el('p', { class: 'pg-hint', text: seeded ? 'Keys: n = new seed, s = shuffle.' : 'Keys: s = shuffle.' }));

    function set(patch) {
      const changed = Object.keys(patch).filter(k => patch[k] !== state[k]);
      Object.assign(state, patch);
      params.forEach(p => {
        if (p.clearOn && p.clearOn.some(k => changed.includes(k)) && !(p.key in patch)) {
          state[p.key] = p.default;
        }
      });
      update();
    }

    function shuffle() {
      const rand = Math.random;
      const patch = { seed: randomSeed() };
      params.forEach(p => {
        if (p.shuffle === undefined) return;
        if (p.type === 'range') {
          const [lo, hi] = Array.isArray(p.shuffle) ? p.shuffle : [p.min, p.max];
          const step = p.step || 1;
          const v = lo + Math.round((rand() * (hi - lo)) / step) * step;
          patch[p.key] = Number(v.toFixed(decimals(step)));
        } else if (p.type === 'select') {
          const values = Array.isArray(p.shuffle) ? p.shuffle : p.options.map(o => o[0]);
          patch[p.key] = values[Math.floor(rand() * values.length)];
        } else if (p.type === 'checkbox') {
          patch[p.key] = rand() < p.shuffle;
        }
      });
      if (cfg.adjustShuffle) cfg.adjustShuffle(patch, state);
      set(patch);
    }

    function writeURL() {
      const q = new URLSearchParams();
      params.forEach(p => {
        if (state[p.key] !== p.default) q.set(p.key, serialize(p, state[p.key]));
      });
      if (seeded) q.set('seed', state.seed);
      history.replaceState(null, '', location.pathname + '?' + q.toString());
    }

    function update() {
      writeURL();
      controls.forEach(({ p, wrap, input, valueLabel }) => {
        wrap.hidden = p.show ? !p.show(state) : false;
        if (p.type === 'range') {
          input.value = state[p.key];
          valueLabel.textContent = Number(state[p.key]).toFixed(decimals(p.step || 1));
        } else if (p.type === 'select') input.value = state[p.key];
        else if (p.type === 'checkbox') input.checked = state[p.key];
        else if (p.type === 'text' && input.value !== state[p.key]) input.value = state[p.key];
      });
      seedLabel.textContent = 'Seed ' + state.seed;
      const ctx = { rng: mulberry32(state.seed), images };
      stage.innerHTML = cfg.render(state, ctx);
    }

    function svgElement() { return stage.querySelector('svg'); }

    // The SVG as a string, without on-screen guides (like the tile grid).
    function svgSource() {
      const svg = svgElement();
      if (!svg) return null;
      const clone = svg.cloneNode(true);
      clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      clone.querySelectorAll('.pg-guide').forEach(n => n.remove());
      return { source: clone.outerHTML, viewBox: svg.viewBox.baseVal };
    }

    function exportSVG() {
      const svg = svgSource();
      if (!svg) return;
      const blob = new Blob([svg.source], { type: 'image/svg+xml' });
      window.open(URL.createObjectURL(blob), '_blank');
    }

    function exportPNG() {
      const svg = svgSource();
      if (!svg) return;
      // Open the tab now, while the click still counts as a user action, so
      // popup blockers allow it; point it at the PNG once it is drawn.
      const tab = window.open('', '_blank');
      const { width, height } = svg.viewBox;
      const scale = PNG_SIZE / Math.max(width, height);
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      const img = new Image();
      img.onload = () => {
        const c = canvas.getContext('2d');
        c.fillStyle = '#fff';
        c.fillRect(0, 0, canvas.width, canvas.height);
        c.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(blob => {
          const url = URL.createObjectURL(blob);
          if (tab) tab.location.href = url; else window.open(url, '_blank');
        }, 'image/png');
      };
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.source);
    }

    function copyLink(e) {
      const btn = e.currentTarget;
      navigator.clipboard.writeText(location.href).then(() => {
        const old = btn.textContent;
        btn.textContent = 'Copied';
        setTimeout(() => { btn.textContent = old; }, 1200);
      });
    }

    document.addEventListener('keydown', e => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName) && e.target.type !== 'range' && e.target.type !== 'checkbox') return;
      if (e.key === 'n' && seeded) set({ seed: randomSeed() });
      else if (e.key === 's') shuffle();
    });

    if (cfg.onStageClick) {
      stage.addEventListener('click', e => {
        const svg = svgElement();
        if (!svg) return;
        const pt = svg.createSVGPoint();
        pt.x = e.clientX; pt.y = e.clientY;
        const local = pt.matrixTransform(svg.getScreenCTM().inverse());
        const patch = cfg.onStageClick(local, state);
        if (patch) set(patch);
      });
    }

    update();
    return { state, set, update, stage };
  }

  window.Playground = { mount, mulberry32 };
})();
