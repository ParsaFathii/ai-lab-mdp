/* MDP Lab — UI layer. Builds the DOM, paints the grid world (value heat map,
 * greedy-action arrows, terminals) on one canvas plus a Δ-decay strip chart,
 * replays the solver trace event by event and keeps everything bilingual
 * (fa/rtl default, en/ltr toggle). Depends only on LabCore and the embedded
 * meta. */
(function (global) {
  'use strict';

  /* ---------------- tiny runtime ---------------- */
  var meta = global.LAB_META;
  var LANG_KEY = meta.slug + ':lang', THEME_KEY = meta.slug + ':theme', SET_KEY = meta.slug + ':settings';
  var lang = 'fa';
  var strings = {};

  function t(key, params) {
    var s = (strings[lang] && strings[lang][key] !== undefined) ? strings[lang][key] : key;
    if (params) {
      Object.keys(params).forEach(function (k) {
        s = s.split('{' + k + '}').join(String(params[k]));
      });
    }
    return s;
  }
  function store(k, v) {
    try { if (v === undefined) { return JSON.parse(localStorage.getItem(k)); } localStorage.setItem(k, JSON.stringify(v)); } catch (e) { return null; }
  }
  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') { node.className = attrs[k]; }
        else if (k === 'text') { node.textContent = attrs[k]; }
        else if (k.indexOf('on') === 0) { node.addEventListener(k.slice(2), attrs[k]); }
        else if (attrs[k] !== null && attrs[k] !== undefined) { node.setAttribute(k, attrs[k]); }
      });
    }
    (children || []).forEach(function (c) {
      if (c === null || c === undefined) { return; }
      node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return node;
  }
  function seg(options, getValue, setValue) {
    var wrap = el('div', { class: 'seg' });
    var btns = options.map(function (opt) {
      var b = el('button', {
        type: 'button', text: opt.label, 'aria-pressed': String(opt.value === getValue()),
        onclick: function () { setValue(opt.value); btns.forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); }); }
      });
      return b;
    });
    btns.forEach(function (b) { wrap.appendChild(b); });
    return wrap;
  }

  /* ---------------- state ---------------- */
  var C = global.LabCore;
  var S = { view: meta.defaultView, method: meta.defaultMethod, speed: meta.defaultSpeed };
  /* per-world solver parameters, initialised from the curated defaults */
  var P = {};
  C.VIEWS.forEach(function (v) {
    P[v] = { gamma: C.WORLDS[v].gamma, noise: C.WORLDS[v].noise, living: C.WORLDS[v].living };
  });
  function saveSettings() {
    store(SET_KEY, { view: S.view, method: S.method, speed: S.speed, params: P });
  }

  var run = null;      // {trace, result, cursor, playing, finished, dispV, dispA, sweeps, lastLogSweep}
  var canvas = null, dchart = null, ctx = null, dctx = null, tip = null, timer = null;
  var playBtn = null, statusChip = null;
  var cellPx = 56, dpr = 1;

  function currentParams() { return P[S.view]; }

  function resetRun() {
    stopTimer();
    var parsed = C.parseWorld(C.WORLDS[S.view].rows);
    var zeros = [];
    for (var i = 0; i < parsed.cells.length; i++) { zeros.push(0); }
    run = { trace: [], result: null, cursor: 0, playing: false, finished: false,
            dispV: zeros, dispA: {}, sweeps: 0, deltaShown: null, parsed: parsed };
    if (logEl) { logLines = []; logEl.innerHTML = ''; }
    refreshChips();
  }

  /* ---------------- log ---------------- */
  var logEl = null, logLines = [];
  function addLog(text, cls) {
    logLines.push(text);
    if (logEl) {
      var line = el('div', { class: 'line' + (cls ? ' ' + cls : ''), text: text });
      logEl.appendChild(line);
      if (logLines.length > 400) {
        while (logEl.childNodes.length > 400) { logEl.removeChild(logEl.firstChild); }
      }
      logEl.scrollTop = logEl.scrollHeight;
    }
  }
  function fmtCell(i) {
    var w = run.parsed.width;
    return '(' + (i % w) + ',' + Math.floor(i / w) + ')';
  }
  function fmtNum(x) {
    if (x === null || x === undefined || isNaN(x)) { return '—'; }
    if (Math.abs(x) >= 1000) { return x.toFixed(0); }
    return x.toFixed(3);
  }
  function fmtDelta(d) {
    if (d === undefined || d === null) { return '—'; }
    if (d < 1e-4) { return d.toExponential(1); }
    return d.toFixed(4);
  }

  /* ---------------- replay ---------------- */
  function tickMs() { return Math.max(20, Math.round(220 / parseFloat(S.speed))); }
  function eventsPerTick() { return Math.max(1, Math.ceil(run.trace.length / 180)); }

  function applyEvent(ev) {
    if (ev.t === 'init') {
      for (var i = 0; i < run.dispV.length; i++) { run.dispV[i] = 0; }
      run.dispA = {};
      run.deltaShown = null;
      addLog(t('log.init', { n: ev.n, terms: ev.terms }));
    } else if (ev.t === 'sweep') {
      run.sweeps = ev.k;
      if (run.result && run.result.deltas && ev.k <= run.result.deltas.length) {
        run.deltaShown = run.result.deltas[ev.k - 1];
      }
    } else if (ev.t === 'u') {
      run.dispV[ev.i] = ev.n;
      run.dispA[ev.i] = ev.a;
      addLog(t('log.update', { cell: fmtCell(ev.i), o: fmtNum(ev.o), n: fmtNum(ev.n), d: fmtDelta(ev.d), a: t('log.a' + ev.a) }));
    } else if (ev.t === 'conv') {
      addLog(t('log.conv', { k: ev.k, d: fmtDelta(ev.d) }), 'ok');
    } else if (ev.t === 'cap') {
      addLog(t('log.cap'), 'warn');
    } else if (ev.t === 'pit') {
      addLog(t('log.pit', { it: ev.it }));
    } else if (ev.t === 'esweep') {
      run.sweeps = ev.k;
      run.deltaShown = ev.d;
      addLog(t('log.esweep', { k: ev.k, d: fmtDelta(ev.d) }));
    } else if (ev.t === 'edone') {
      run.dispV = ev.v.slice();
      addLog(t('log.edone', { k: ev.k }));
    } else if (ev.t === 'imp') {
      for (var k = 0; k < ev.c.length; k++) { run.dispA[ev.c[k][0]] = ev.c[k][1]; }
      addLog(ev.n === 0 ? t('log.imp0') : t('log.imp', { n: ev.n }), ev.n === 0 ? 'ok' : '');
    } else if (ev.t === 'pconv') {
      addLog(t('log.pconv', { it: ev.it, es: ev.es }), 'ok');
    }
  }

  function advance(batches) {
    var per = eventsPerTick();
    for (var b = 0; b < batches; b++) {
      for (var i = 0; i < per && run.cursor < run.trace.length; i++) {
        applyEvent(run.trace[run.cursor]);
        run.cursor += 1;
      }
      if (run.cursor >= run.trace.length) { break; }
    }
    refreshChips();
    paint();
    if (run.cursor >= run.trace.length) { finishPlayback(); }
  }

  function finishPlayback() {
    stopTimer();
    run.playing = false;
    run.finished = true;
    if (canvas) { canvas.dataset.done = '1'; }
    if (playBtn) {
      playBtn.textContent = t('solve');
      playBtn.setAttribute('aria-pressed', 'false');
    }
    /* snap to the exact final state */
    if (run.result) {
      run.dispV = run.result.v.slice();
      run.dispA = {};
      for (var i = 0; i < run.result.policy.length; i++) {
        if (run.result.policy[i] >= 0) { run.dispA[i] = run.result.policy[i]; }
      }
      run.sweeps = run.result.sweeps;
    }
    refreshChips();
    paint();
  }

  function stopTimer() { if (timer) { clearInterval(timer); timer = null; } }

  function beginRun() {
    run.cursor = 0;
    run.playing = false;
    run.finished = false;
    run.sweeps = 0;
    run.dispA = {};
    run.deltaShown = null;
    if (canvas) { delete canvas.dataset.done; }
    for (var i = 0; i < run.dispV.length; i++) { run.dispV[i] = 0; }
    if (logEl) { logLines = []; logEl.innerHTML = ''; }
  }

  function startSolve() {
    if (run.playing) {            /* toggle: playing -> paused */
      stopTimer();
      run.playing = false;
      if (playBtn) { playBtn.textContent = t('solve'); playBtn.setAttribute('aria-pressed', 'false'); }
      return;
    }
    if (!run.result || paramsChanged()) {
      var p = currentParams();
      var out = C.runScenario({
        view: S.view, method: S.method,
        gamma: p.gamma, noise: p.noise, living: p.living
      });
      run.result = out.result;        /* the inner result: v, q, policy, deltas… */
      run.trace = out.trace;
      run.lastParams = { gamma: p.gamma, noise: p.noise, living: p.living, method: S.method, view: S.view };
      run.cursor = 0;
      run.finished = false;
      run.playing = false;
      run.sweeps = 0;
      run.dispA = {};
      run.deltaShown = null;
      for (var z = 0; z < run.dispV.length; z++) { run.dispV[z] = 0; }
      if (logEl) { logLines = []; logEl.innerHTML = ''; }
    } else if (run.finished || run.cursor >= run.trace.length) {
      beginRun();
    }
    if (run.trace.length === 0) { finishPlayback(); return; }
    run.playing = true;
    if (playBtn) {
      playBtn.textContent = t('status.paused');
      playBtn.setAttribute('aria-pressed', 'true');
    }
    stopTimer();
    timer = setInterval(function () { advance(1); }, tickMs());
    advance(1);
  }

  function paramsChanged() {
    if (!run.lastParams) { return true; }
    var p = currentParams();
    return run.lastParams.view !== S.view || run.lastParams.method !== S.method ||
           run.lastParams.gamma !== p.gamma || run.lastParams.noise !== p.noise ||
           run.lastParams.living !== p.living;
  }

  function stepOnce() {
    if (!run.result || paramsChanged()) { startSolve(); stopTimer(); run.playing = false; if (playBtn) { playBtn.textContent = t('solve'); playBtn.setAttribute('aria-pressed', 'false'); } }
    advance(1);
  }

  /* ---------------- chips ---------------- */
  var chips = {};
  var CHIP_SETS = [
    ['sweep', 'stats.sweep'], ['delta', 'stats.delta'], ['vstart', 'stats.vstart'],
    ['state', 'stats.state'], ['iters', 'stats.iters'], ['es', 'stats.es']
  ];
  function refreshChips() {
    if (!chips.sweep) { return; }
    chips.sweep.textContent = run && run.result ? String(run.sweeps) : '—';
    chips.delta.textContent = fmtDelta(run && run.deltaShown !== undefined ? run.deltaShown : null);
    chips.vstart.textContent = run && run.result ? fmtNum(run.dispV[run.result.startIdx]) : '—';
    chips.state.textContent = stateText();
    chips.iters.textContent = run && run.result && run.result.iterations ? String(run.result.iterations) : '—';
    chips.es.textContent = run && run.result && run.result.evalSweeps ? String(run.result.evalSweeps) : '—';
  }
  function stateText() {
    if (!run || !run.result) { return t('status.ready'); }
    if (run.playing) { return t('status.playing'); }
    if (run.finished) { return run.result.converged ? t('status.conv', { k: run.result.sweeps }) : t('status.cap'); }
    return run.cursor > 0 ? t('status.paused') : t('status.ready');
  }

  /* ---------------- painting ---------------- */
  function cssVar(name, fallback) {
    var v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  }

  function computeSize() {
    if (!canvas || !canvas.parentNode) { return; }
    dpr = global.devicePixelRatio || 1;
    var box = canvas.parentNode;
    var maxW = Math.max(240, box.clientWidth - 12);
    var parsed = run.parsed;
    cellPx = Math.max(30, Math.min(72, Math.floor(maxW / parsed.width)));
    var w = cellPx * parsed.width, h = cellPx * parsed.height;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    if (dchart) {
      dchart.width = w * dpr;
      dchart.height = Math.round(64 * dpr);
      dchart.style.width = w + 'px';
      dchart.style.height = '64px';
    }
  }

  /* heat colour for a value in [minV, maxV]: cool blue → warm amber */
  function heatColor(x, minV, maxV, dark) {
    var span = (maxV - minV) || 1;
    var tt = (x - minV) / span;
    var hue = 210 - 172 * tt;         /* 210 (blue) → 38 (amber) */
    var l = dark ? (26 + 22 * tt) : (78 - 22 * tt);
    return 'hsl(' + hue.toFixed(0) + ',62%,' + l.toFixed(0) + '%)';
  }

  function paint() {
    if (!ctx || !run) { return; }
    var dark = document.documentElement.getAttribute('data-theme') === 'dark';
    var parsed = run.parsed;
    var w = parsed.width, h = parsed.height;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w * cellPx, h * cellPx);

    /* heat range over the currently displayed values */
    var minV = 0, maxV = 0;
    for (var i = 0; i < parsed.cells.length; i++) {
      if (!parsed.cells[i].wall && !parsed.cells[i].terminal) {
        minV = Math.min(minV, run.dispV[i]);
        maxV = Math.max(maxV, run.dispV[i]);
      }
    }
    if (maxV - minV < 1e-9) { maxV = minV + 1; }

    var colWall = cssVar('--board-line', '#475569');
    var colText = dark ? '#f1f5f9' : '#0f172a';

    for (var r = 0; r < h; r++) {
      for (var c = 0; c < w; c++) {
        var i = r * w + c;
        var cell = parsed.cells[i];
        var x = c * cellPx, y = r * cellPx;
        if (cell.wall) {
          ctx.fillStyle = colWall;
          ctx.fillRect(x, y, cellPx, cellPx);
          continue;
        }
        if (cell.terminal) {
          ctx.fillStyle = terminalColor(cell.value);
          ctx.fillRect(x, y, cellPx, cellPx);
          ctx.fillStyle = '#ffffff';
          ctx.font = '600 ' + Math.round(cellPx * 0.3) + 'px ui-sans-serif, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(terminalLabel(cell.value), x + cellPx / 2, y + cellPx / 2);
          continue;
        }
        ctx.fillStyle = heatColor(run.dispV[i], minV, maxV, dark);
        ctx.fillRect(x, y, cellPx, cellPx);
        ctx.fillStyle = colText;
        ctx.font = '500 ' + Math.round(cellPx * 0.24) + 'px ui-sans-serif, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(fmtNum(run.dispV[i]), x + cellPx / 2, y + cellPx * 0.4);
        drawArrow(ctx, i, x, y);
        if (cell.start) {
          ctx.strokeStyle = dark ? '#fbbf24' : '#b45309';
          ctx.lineWidth = 3;
          ctx.strokeRect(x + 2, y + 2, cellPx - 4, cellPx - 4);
        }
      }
    }
    /* grid lines */
    ctx.strokeStyle = dark ? 'rgba(148,163,184,0.25)' : 'rgba(15,23,42,0.18)';
    ctx.lineWidth = 1;
    for (var g = 0; g <= w; g++) {
      ctx.beginPath(); ctx.moveTo(g * cellPx + 0.5, 0); ctx.lineTo(g * cellPx + 0.5, h * cellPx); ctx.stroke();
    }
    for (var g2 = 0; g2 <= h; g2++) {
      ctx.beginPath(); ctx.moveTo(0, g2 * cellPx + 0.5); ctx.lineTo(w * cellPx, g2 * cellPx + 0.5); ctx.stroke();
    }
    paintDchart(dark);
    paintTip();
  }

  function terminalColor(v) {
    if (v >= 1) { return '#15803d'; }
    if (v <= -100) { return '#7f1d1d'; }
    if (v <= -1) { return '#b91c1c'; }
    return '#a16207';
  }
  function terminalLabel(v) {
    if (v >= 1) { return '+1'; }
    if (v <= -100) { return '−100'; }
    return '−1';
  }

  /* (dr, dc) per action: up, right, down, left — matches DIRS_RC in core.js */
  var ARROW_VEC = [[-1, 0], [0, 1], [1, 0], [0, -1]];

  function drawArrow(g, i, x, y) {
    var a = run.dispA[i];
    if (a === undefined || a < 0) { return; }
    var parsed = run.parsed;
    var width = parsed.width, height = parsed.height;
    var wallsSet = {};
    for (var k = 0; k < parsed.cells.length; k++) {
      if (parsed.cells[k].wall) { wallsSet[k] = true; }
    }
    var r = Math.floor(i / width), c = i % width;
    var dr = ARROW_VEC[a][0], dc = ARROW_VEC[a][1];
    var nr = r + dr, nc = c + dc;
    var blocked = nr < 0 || nr >= height || nc < 0 || nc >= width || wallsSet[nr * width + nc];
    var cx = x + cellPx / 2, cy = y + cellPx * 0.72;
    g.strokeStyle = '#ffffff';
    g.fillStyle = '#ffffff';
    g.lineWidth = 2;
    if (blocked) {
      /* stay glyph: a small circular arrow */
      g.beginPath();
      g.arc(cx, cy, cellPx * 0.14, Math.PI * 0.6, Math.PI * 2.25);
      g.stroke();
      g.beginPath();
      var tipA = Math.PI * 2.25, tx = cx + cellPx * 0.14 * Math.cos(tipA), ty = cy + cellPx * 0.14 * Math.sin(tipA);
      g.moveTo(tx, ty);
      g.lineTo(tx - 4, ty - 3);
      g.lineTo(tx + 1, ty - 5);
      g.closePath();
      g.fill();
      return;
    }
    var len = cellPx * 0.2;
    g.beginPath();
    g.moveTo(cx - dc * len, cy - dr * len);
    g.lineTo(cx + dc * len, cy + dr * len);
    g.stroke();
    g.beginPath();
    g.moveTo(cx + dc * len * 1.4, cy + dr * len * 1.4);
    g.lineTo(cx + dc * len * 1.4 - dc * 5 - dr * 4, cy + dr * len * 1.4 - dr * 5 - dc * 4);
    g.lineTo(cx + dc * len * 1.4 - dc * 5 + dr * 4, cy + dr * len * 1.4 - dr * 5 + dc * 4);
    g.closePath();
    g.fill();
  }

  function paintDchart(dark) {
    if (!dctx || !run || !run.result) {
      if (dctx) {
        dctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        dctx.clearRect(0, 0, dchart.width / dpr, dchart.height / dpr);
      }
      return;
    }
    var deltas = run.result.deltas;
    var w = dchart.width / dpr, h = dchart.height / dpr;
    dctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    dctx.clearRect(0, 0, w, h);
    var shown = Math.max(1, Math.min(run.sweeps, deltas.length));
    var maxD = 0;
    for (var i = 0; i < shown; i++) { maxD = Math.max(maxD, deltas[i]); }
    if (maxD <= 0) { maxD = 1; }
    var bw = w / Math.max(deltas.length, 1);
    dctx.fillStyle = document.documentElement.getAttribute('data-theme') === 'dark' ? '#38bdf8' : '#0369a1';
    for (var b = 0; b < shown; b++) {
      var bh = Math.max(1, (deltas[b] / maxD) * (h - 10));
      dctx.fillRect(b * bw + 0.5, h - bh, Math.max(1, bw - 1), bh);
    }
  }

  /* ---------------- hover tooltip ---------------- */
  function paintTip() {
    if (!tip) { return; }
    if (tip.dataset.cell === undefined || tip.dataset.cell === '') { tip.style.display = 'none'; return; }
    var i = parseInt(tip.dataset.cell, 10);
    var parsed = run.parsed;
    var cell = parsed.cells[i];
    if (!cell || cell.wall) { tip.style.display = 'none'; return; }
    var rows = [];
    rows.push('V = ' + fmtNum(run.dispV[i]));
    if (cell.terminal) {
      rows.push(t(cell.value >= 1 ? 'legend.plus' : (cell.value <= -100 ? 'legend.cliff' : (cell.value === -1 ? 'legend.minus' : 'legend.pit'))));
    } else if (run.result) {
      var q = run.result.q[i];
      for (var a = 0; a < 4; a++) {
        var mark = (run.dispA[i] === a) ? ' ★' : '';
        rows.push(t('log.a' + a) + ': ' + fmtNum(q[a]) + mark);
      }
    }
    tip.textContent = rows.join('   ·   ');
    tip.style.display = 'block';
  }

  function onMouseMove(e) {
    if (!tip || !run) { return; }
    var rect = canvas.getBoundingClientRect();
    var x = e.clientX - rect.left, y = e.clientY - rect.top;
    var c = Math.floor(x / cellPx), r = Math.floor(y / cellPx);
    var parsed = run.parsed;
    if (c < 0 || c >= parsed.width || r < 0 || r >= parsed.height) { tip.dataset.cell = ''; paintTip(); return; }
    tip.dataset.cell = String(r * parsed.width + c);
    var cr = Math.min(rect.height - 30, Math.max(4, y - 34));
    tip.style.left = Math.max(4, Math.min(x - 40, rect.width - 260)) + 'px';
    tip.style.top = cr + 'px';
    paintTip();
  }
  function onMouseLeave() {
    if (tip) { tip.dataset.cell = ''; paintTip(); }
  }

  /* ---------------- compare table ---------------- */
  function runCompare(table) {
    var p = currentParams();
    var results = [];
    C.METHODS.forEach(function (m) {
      results.push(C.runScenario({ view: S.view, method: m, gamma: p.gamma, noise: p.noise, living: p.living }));
    });
    var viPol = results[0].result.policy;
    while (table.firstChild) { table.removeChild(table.firstChild); }
    var head = el('tr', null, [
      el('th', { text: t('cmp.col.method') }),
      el('th', { text: t('cmp.col.sweeps') }),
      el('th', { text: t('cmp.col.vstart') }),
      el('th', { text: t('cmp.col.policy') })
    ]);
    table.appendChild(head);
    C.METHODS.forEach(function (m, k) {
      var r = results[k].result;
      var diff = 0;
      for (var i = 0; i < viPol.length; i++) {
        if (viPol[i] !== r.policy[i]) { diff += 1; }
      }
      var sweepsText = m === 'pi'
        ? r.evalSweeps + ' (' + t('cmp.piNote') + ')'
        : String(r.sweeps);
      table.appendChild(el('tr', null, [
        el('td', { text: t('m.' + m) }),
        el('td', { text: sweepsText }),
        el('td', { text: fmtNum(r.vStart) }),
        el('td', { text: k === 0 ? '—' : (diff === 0 ? t('cmp.same') : t('cmp.diff', { n: diff })) })
      ]));
    });
  }

  /* ---------------- mount ---------------- */
  function setLanguage(next) {
    lang = next;
    strings = meta.i18n;
    document.documentElement.setAttribute('lang', lang === 'fa' ? 'fa' : 'en');
    document.documentElement.setAttribute('dir', lang === 'fa' ? 'rtl' : 'ltr');
    store(LANG_KEY, lang);
    buildChrome();
  }
  function setTheme(next) {
    document.documentElement.setAttribute('data-theme', next);
    store(THEME_KEY, next);
    paint();
  }

  var root;
  function buildChrome() {
    if (timer) { clearInterval(timer); timer = null; }
    root.innerHTML = '';
    if (run && run.playing) { run.playing = false; }

    var topbar = el('div', { class: 'topbar' }, [
      el('div', { class: 'brand' }, [
        el('h1', { text: t('title') }), el('span', { class: 'subtitle', text: t('subtitle') })
      ]),
      el('span', { class: 'tag', text: t('concept') }), el('span', { class: 'spacer' }),
      el('button', { class: 'iconbtn', type: 'button', id: 'btn-lang', text: t('langSwitch'), onclick: function () { setLanguage(lang === 'fa' ? 'en' : 'fa'); } }),
      el('button', { class: 'iconbtn', type: 'button', id: 'btn-theme', text: document.documentElement.getAttribute('data-theme') === 'dark' ? t('themeLight') : t('themeDark'), onclick: function () { setTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'); } })
    ]);

    /* ----- controls ----- */
    var worldSeg = seg(
      C.VIEWS.map(function (v) { return { value: v, label: t('prob.' + v) }; }),
      function () { return S.view; },
      function (v) { S.view = v; saveSettings(); resetRun(); buildChrome(); }
    );

    var methodSel = el('select', { id: 'f-method' });
    C.METHODS.forEach(function (m) {
      methodSel.appendChild(el('option', { value: m, text: t('m.' + m) }));
    });
    methodSel.value = S.method;
    methodSel.addEventListener('change', function () {
      S.method = methodSel.value; saveSettings(); resetRun(); refreshPseudo(); refreshChips(); paint();
    });

    function slider(id, key, min, max, step) {
      var p = currentParams();
      var input = el('input', { type: 'range', id: id, min: String(min), max: String(max), step: String(step), value: String(p[key]) });
      var badge = el('b', { class: 'rangeval', text: fmtParam(key, p[key]) });
      input.addEventListener('input', function () {
        P[S.view][key] = parseFloat(input.value);
        badge.textContent = fmtParam(key, P[S.view][key]);
        saveSettings();
        resetRun();
        refreshChips();
        paint();
      });
      return el('div', { class: 'field' }, [el('label', { text: t('param.' + key) }), input, badge]);
    }
    function fmtParam(key, v) {
      if (key === 'living') { return (v > 0 ? '+' : '') + v.toFixed(2); }
      return v.toFixed(2);
    }

    var speedSel = el('select', { id: 'f-speed' });
    ['0.5', '1', '2', '4', '8'].forEach(function (s) { speedSel.appendChild(el('option', { value: s, text: '×' + s })); });
    speedSel.value = S.speed;
    speedSel.addEventListener('change', function () {
      S.speed = speedSel.value; saveSettings();
      if (run.playing) { stopTimer(); timer = setInterval(function () { advance(1); }, tickMs()); }
    });

    resetRun();

    var worldBox = el('pre', { class: 'formula', id: 'world-box' });
    function updateWorldBox() {
      var p = currentParams();
      var lines = C.WORLDS[S.view].rows.slice();
      worldBox.textContent = lines.join('\n') + '\n' +
        'γ ' + p.gamma.toFixed(2) + ' · noise ' + p.noise.toFixed(2) + ' · living ' + (p.living > 0 ? '+' : '') + p.living.toFixed(2);
    }
    updateWorldBox();

    var info = el('p', { class: 'info-line', text: t('info.' + S.view) });

    var legend = el('div', { class: 'legend' });
    [
      ['#15803d', 'legend.plus'], ['#b91c1c', 'legend.minus'], ['#7f1d1d', 'legend.cliff'],
      [cssVar('--board-line', '#475569'), 'legend.wall'],
      ['linear-gradient(90deg, hsl(210,62%,60%), hsl(38,62%,60%))', 'legend.vmap'],
      [cssVar('--accent', '#0284c7'), 'legend.arrow']
    ].forEach(function (it) {
      legend.appendChild(el('span', null, [el('span', { class: 'sw', style: 'background:' + it[0] }), t(it[1])]));
    });

    var controlsBody = el('div', { class: 'body' }, [
      el('div', { class: 'field' }, [el('label', { text: t('prob.label') }), worldSeg]),
      el('div', { class: 'field' }, [el('label', { text: t('methodLabel') }), methodSel]),
      slider('f-gamma', 'gamma', 0.5, 0.99, 0.01),
      slider('f-noise', 'noise', 0, 0.4, 0.01),
      slider('f-living', 'living', -2, 1, 0.01),
      el('div', { class: 'field' }, [el('label', { text: t('speed') }), speedSel]),
      worldBox,
      info,
      el('div', { class: 'field' }, [el('label', { text: t('panel.legend') }), legend]),
      el('p', { class: 'hint', text: t('hint.sliders') })
    ]);
    var controls = el('aside', { class: 'card' }, [el('h2', { text: t('panel.controls') }), controlsBody]);

    /* ----- stage ----- */
    canvas = el('canvas', { id: 'stage', 'aria-label': t('title') });
    ctx = canvas.getContext('2d');
    dchart = el('canvas', { id: 'dchart', 'aria-label': t('legend.dchart') });
    dctx = dchart.getContext('2d');
    tip = el('div', { class: 'tooltip', id: 'tip' });
    tip.dataset.cell = '';
    canvas.addEventListener('mousemove', onMouseMove);
    canvas.addEventListener('mouseleave', onMouseLeave);

    playBtn = el('button', { class: 'btn primary', type: 'button', id: 'btn-play', text: t('solve'), 'aria-pressed': 'false', onclick: startSolve });
    var stepBtn = el('button', { class: 'btn', type: 'button', id: 'btn-step', text: t('step'), onclick: stepOnce });
    var resetBtn = el('button', { class: 'btn', type: 'button', id: 'btn-new', text: t('reset'), onclick: function () { resetRun(); refreshChips(); paint(); } });

    logEl = el('div', { class: 'log' });
    chips = {};
    var chipHost = el('div', { class: 'chips' });
    CHIP_SETS.forEach(function (pair) {
      var b = el('b', { text: '—', id: 'chip-' + pair[0] });
      chips[pair[0]] = b;
      chipHost.appendChild(el('span', { class: 'chip' }, [t(pair[1]) + ': ', b]));
    });

    var pseudoPre = el('pre', { class: 'pseudo', id: 'pseudo' });
    function refreshPseudo() {
      var lines = t('pc.' + S.method);
      pseudoPre.textContent = Array.isArray(lines) ? lines.join('\n') : lines;
    }

    var cmpTable = el('table', { class: 'cmp', id: 'cmp-table' });
    var cmpBtn = el('button', { class: 'btn', type: 'button', id: 'btn-compare', text: t('cmp.run'), onclick: function () { runCompare(cmpTable); } });

    var theoryInner = el('div', { class: 'inner' });
    ['model', 'reward', 'bellman', 'gamma', 'vi', 'pi', 'qs', 'compare'].forEach(function (k) {
      theoryInner.appendChild(el('p', { text: t('theory.' + k) }));
    });
    var theory = el('details', { class: 'theory', open: true }, [
      el('summary', { text: t('theory.title') }), theoryInner
    ]);

    var stageCard = el('section', { class: 'card stage-wrap' }, [
      el('div', { class: 'stage' }, [el('div', { class: 'canvas-box' }, [canvas, tip])]),
      dchart,
      chipHost,
      el('div', { class: 'transport' }, [playBtn, stepBtn, resetBtn, el('span', { class: 'kbd-hint', text: t('hint.keys') })])
    ]);

    var rightCard = el('section', { class: 'card' }, [
      el('h2', { text: t('panel.compare') }),
      el('div', { class: 'body' }, [cmpBtn, cmpTable, el('p', { class: 'cmp-note', text: t('cmp.note.' + S.view) })]),
      el('h2', { text: t('panel.pseudo') }),
      el('div', { class: 'body' }, [pseudoPre, theory])
    ]);

    var logCard = el('section', { class: 'card' }, [
      el('h2', { text: t('panel.log') }),
      el('div', { class: 'body' }, [logEl])
    ]);

    var footer = el('footer', { class: 'footer' }, [el('span', { text: t('footer') })]);

    root.appendChild(topbar);
    var main = el('div', { class: 'main' }, [controls, el('div', { class: 'stage-col' }, [stageCard, rightCard, logCard])]);
    root.appendChild(main);
    root.appendChild(footer);

    refreshPseudo();
    computeSize();
    refreshChips();
    paint();
  }

  global.LabUI = {
    mount: function (host) {
      root = host;
      strings = meta.i18n;
      var savedLang = store(LANG_KEY);
      lang = (savedLang === 'en' || savedLang === 'fa') ? savedLang : 'fa';
      var savedTheme = store(THEME_KEY);
      document.documentElement.setAttribute('data-theme', savedTheme === 'light' || savedTheme === 'dark' ? savedTheme : (global.matchMedia && global.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
      document.documentElement.setAttribute('lang', lang === 'fa' ? 'fa' : 'en');
      document.documentElement.setAttribute('dir', lang === 'fa' ? 'rtl' : 'ltr');
      var saved = store(SET_KEY);
      if (saved && saved.view && C.VIEWS.indexOf(saved.view) >= 0) {
        S.view = saved.view;
        S.method = C.METHODS.indexOf(saved.method) >= 0 ? saved.method : S.method;
        S.speed = saved.speed || S.speed;
        if (saved.params) {
          C.VIEWS.forEach(function (v) {
            if (saved.params[v]) {
              ['gamma', 'noise', 'living'].forEach(function (k) {
                if (typeof saved.params[v][k] === 'number') { P[v][k] = saved.params[v][k]; }
              });
            }
          });
        }
      }
      buildChrome();

      global.addEventListener('keydown', function (e) {
        var tag = (e.target && e.target.tagName) || '';
        if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') { return; }
        if (e.code === 'Space') { e.preventDefault(); startSolve(); }
        else if (e.key === 's' || e.key === 'S') { stepOnce(); }
        else if (e.key === 'n' || e.key === 'N') { resetRun(); refreshChips(); paint(); }
        else if (e.key >= '1' && e.key <= '4') {
          S.view = C.VIEWS[parseInt(e.key, 10) - 1];
          saveSettings(); resetRun(); buildChrome();
        }
      });
      global.addEventListener('resize', function () { computeSize(); paint(); });
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
