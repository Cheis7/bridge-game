/* Load Path: interface. */
(function () {
  'use strict';
  var S = LPSolver, L = LPLevels, V = LPView, Store = LPStore, Off = LPOffline;
  var VERSION = "1.0-f03d8cd7";
  var app = document.getElementById('app'), layer = document.getElementById('layer'), toastEl = document.getElementById('toast');
  var state = null, play = null, T = V.THEMES.light, saveWarned = false;
  var media = window.matchMedia('(prefers-color-scheme: dark)'), motionMedia = window.matchMedia('(prefers-reduced-motion: reduce)');

  // ---------- Small helpers ----------
  function h(tag, props) {
    var e = document.createElement(tag), k;
    for (k in (props || {})) {
      if (k === 'on') e.addEventListener('click', props[k]);
      else if (k === 'html') e.innerHTML = props[k];
      else if (k === 'cls') e.className = props[k];
      else if (props[k] !== null && props[k] !== undefined && props[k] !== false) e.setAttribute(k, props[k] === true ? '' : props[k]);
    }
    for (var i = 2; i < arguments.length; i++) add(e, arguments[i]);
    return e;
  }
  function add(e, c) { if (c === null || c === undefined || c === false) return; if (Array.isArray(c)) c.forEach(function (x) { add(e, x); }); else e.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c))); }
  function icon(d, size) { return h('span', { html: '<svg width="' + (size || 22) + '" height="' + (size || 22) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>' }); }
  var IC = {
    back: '<path d="M15 5l-7 7 7 7"/>', info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.6v.1"/>', gear: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/>',
    undo: '<path d="M8 5L4 9l4 4"/><path d="M4 9h10a5.5 5.5 0 010 11h-3"/>', redo: '<path d="M16 5l4 4-4 4"/><path d="M20 9H10a5.5 5.5 0 000 11h3"/>',
    fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', clear: '<path d="M5 7h14M10 7V4.5h4V7M7 7l1 12.5h8L17 7"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>',
    book: '<path d="M4 5.5c3-1 6-1 8 .8 2-1.800 5-1.800 8-.8V19c-3-1-6-1-8 .8-2-1.800-5-1.800-8-.8z"/><path d="M12 6.300V19.500"/>'
  };
  function ibtn(name, label, on, cls) { return h('button', { cls: cls || '', 'aria-label': label, title: label, on: on }, icon(IC[name])); }
  function money(v) { return '$' + Math.round(v).toLocaleString('en-CA'); }
  function n1(v) { return (Math.round(v * 10) / 10).toFixed(1); }
  function kn(v) { v = Math.abs(v); return (v >= 100 ? Math.round(v) : n1(v)) + ' kN'; }
  function stars(n, big) {
    var s = '', i; for (i = 1; i <= 3; i++) s += '<svg viewBox="0 0 24 24" class="' + (i <= n ? 'on' : '') + '"><path d="M12 2.800l2.800 5.900 6.400.8-4.700 4.500 1.200 6.400-5.700-3.200-5.700 3.200 1.200-6.400L2.800 9.500l6.400-.8z" stroke-linejoin="round"/></svg>';
    return h('span', { cls: 'stars' + (big ? ' big' : ''), role: 'img', 'aria-label': n + ' of 3 stars', html: s });
  }
  var toastT; function toast(t, ms) { toastEl.textContent = t; toastEl.className = 'on'; clearTimeout(toastT); toastT = setTimeout(function () { toastEl.className = ''; }, ms || 2600); }
  function secName(id) { var s = S.SECTIONS[id]; return s.matName + ' ' + s.label; }
  function reduced() { return state.settings.motion === 'reduce' || (state.settings.motion === 'auto' && motionMedia.matches); }

  var audio = null;
  function beep(list) {
    if (!state.settings.sound) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === 'suspended') audio.resume();
      var t = audio.currentTime; list.forEach(function (q) { var o = audio.createOscillator(), g = audio.createGain(); o.type = q[3] || 'sine'; o.frequency.value = q[0]; g.gain.setValueAtTime(0.0001, t + q[1]); g.gain.linearRampToValueAtTime(0.12, t + q[1] + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + q[1] + q[2]); o.connect(g); g.connect(audio.destination); o.start(t + q[1]); o.stop(t + q[1] + q[2] + 0.02); });
    } catch (e) { /* sound is optional */ }
  }

  function applyTheme() {
    var d = state.settings.theme === 'dark' || (state.settings.theme === 'auto' && media.matches);
    document.documentElement.setAttribute('data-theme', d ? 'dark' : 'light'); T = V.THEMES[d ? 'dark' : 'light'];
    document.querySelectorAll('meta[name="theme-color"]').forEach(function (m) { m.setAttribute('content', T.paper); });
  }
  function save() {
    Store.save(state).then(function (r) { if (!r.local && !r.idb && !saveWarned) { saveWarned = true; toast('This device is not letting the game save. Export a progress code from Settings.', 6000); } });
  }

  // ---------- Levels and progress ----------
  function rec(id) { return state.levels[id] || (state.levels[id] = {}); }
  function open(id) { if (id === 1) return true; var p = state.levels[id - 1] || {}, me = state.levels[id] || {}; return !!(p.passed || p.skipped || me.passed); }
  function starter(level) {       // the deck or floors, already laid in the cheapest section
    var d = { m: [], p: [] }, sec = level.materials.filter(function (s) { return !S.SECTIONS[s].cable; })[0];
    (level.lines || []).forEach(function (l) {
      var w = l.x1 - l.x0, n = Math.ceil(w / S.SEG_CAP), st = w / n; if (st % level.grid) st = Math.floor(S.SEG_CAP / level.grid) * level.grid;
      for (var x = l.x0; x < l.x1; x += st) d.m.push([x, l.y, Math.min(l.x1, x + st), l.y, sec]);
    });
    return S.normalise(level, d);
  }
  var SANDBOX = { type: 'bridge', span: 20, load: 10, truck: 1, wind: 20, storeys: 2, width: 8 };
  function sandboxLevel(c) {
    var g, w;
    if (c.type === 'frame') {
      w = c.width; var lines = [], joints = [], sup = []; for (var i = 1; i <= c.storeys; i++) { lines.push({ x0: 0, x1: w, y: 4 * i, kind: i === c.storeys ? 'roof' : 'floor', dead: 2 }); if (c.wind) joints.push([0, 4 * i, c.wind, 0]); }
      for (var x = 0; x <= w; x += 4) sup.push({ x: x, y: 0, type: 'pin' });
      return { id: 'sandbox', name: 'Sandbox', grid: 1, box: [-4, 0, w + 4, 4 * c.storeys + 4], ground: [{ x0: -9, y0: -3, x1: w + 9, y1: 0 }], supports: sup, lines: lines, materials: L.sets.ALL, limits: {},
        cases: [{ name: 'Floor loads and wind', lines: lines.map(function (l, k) { return [k, c.load]; }).filter(function () { return c.load > 0; }), joints: joints }],
        site: 'A frame ' + w + ' m wide with ' + c.storeys + ' storeys.', load: c.load + ' kN/m on each level and ' + c.wind + ' kN of wind at each level.' };
    }
    w = c.span; g = w > 24 ? 2 : 1;
    return { id: 'sandbox', name: 'Sandbox', grid: g, box: [0, -10, w, 12], ground: [{ x0: -6, y0: -14, x1: 0, y1: 0 }, { x0: w, y0: -14, x1: w + 6, y1: 0 }],
      supports: [{ x: 0, y: 0, type: 'pin' }, { x: w, y: 0, type: 'roller' }, { x: 0, y: -6, type: 'pin' }, { x: w, y: -6, type: 'pin' }, { x: 0, y: 8, type: 'pin' }, { x: w, y: 8, type: 'pin' }],
      lines: [{ x0: 0, x1: w, y: 0, kind: 'deck', dead: 3 }], materials: L.sets.ALL, limits: {},
      cases: [{ name: 'Traffic', lines: c.load ? [[0, c.load]] : [], vehicle: c.truck ? { line: 0, axles: c.truck === 2 ? L.TRAIN : L.TRUCK, name: c.truck === 2 ? 'train' : 'truck' } : undefined }],
      site: 'A ' + w + ' m gap with supports at, above and below the deck.', load: c.load + ' kN/m on the deck' + (c.truck === 2 ? ' and a 900 kN train.' : c.truck ? ' and a 200 kN truck.' : '.') };
  }
  function sandboxCfg() {
    var c = Object.assign({}, SANDBOX, state.sandbox.cfg || {}), k;
    function num(v, a, b, d) { v = Number(v); return isFinite(v) ? Math.max(a, Math.min(b, Math.round(v))) : d; }
    c.type = c.type === 'frame' ? 'frame' : 'bridge'; c.span = num(c.span, 8, 48, 20); c.span -= c.span % 4; c.load = num(c.load, 0, 60, 10); c.truck = num(c.truck, 0, 2, 1); c.wind = num(c.wind, 0, 100, 20); c.storeys = num(c.storeys, 1, 5, 2); c.width = num(c.width, 4, 20, 8); c.width -= c.width % 4;
    for (k in c) if (!(k in SANDBOX)) delete c[k];
    return c;
  }

  // ---------- Home ----------
  var offlineEls = [];
  function offlineLine() {
    var el = h('button', { cls: 'offline', on: settingsSheet }); offlineEls = offlineEls.filter(function (e) { return e.isConnected; }); offlineEls.push(el); paintOffline(el); return el;
  }
  function paintOffline(el) {
    var s = Off.status, ready = s.state === 'ready', inst = Off.standalone();
    el.className = 'offline ' + (ready ? (inst ? 'ready' : '') : s.state === 'failed' || s.state === 'unsupported' ? 'failed' : '');
    el.textContent = ''; add(el, [h('i'), h('span', {}, ready && inst ? h('b', {}, 'Offline ready') : ready ? 'Saved in this browser only. Add the game to your Home Screen, then open it from the icon.' : s.text)]);
  }
  function home() {
    stopPlay(); state.last = null; offlineEls = [];
    var scroll = h('div', { cls: 'home scroll' });
    add(scroll, h('header', {}, h('h1', {}, 'Load Path'), ibtn('book', 'How this is modelled', modelSheet), ibtn('gear', 'Settings', settingsSheet)));
    add(scroll, offlineLine());
    if (Off.status.update) add(scroll, h('div', { cls: 'notice' }, h('span', {}, 'A game update is saved and ready. Your progress is kept.'), h('button', { cls: 'line', on: function () { Off.applyUpdate(); } }, 'Restart')));
    var got = 0, nextId = null; L.levels.forEach(function (l) { var r = state.levels[l.id] || {}; got += r.best ? r.best.stars : 0; if (nextId === null && open(l.id) && !r.passed && !r.skipped) nextId = l.id; });
    if (nextId !== null) add(scroll, h('button', { cls: 'solid resume', on: function () { startLevel(nextId); } }, (got || nextId > 1 ? 'Continue with ' : 'Start ') + 'level ' + nextId + ', ' + L.levels[nextId - 1].name));
    var thumbs = [];
    L.chapters.forEach(function (c, ci) {
      add(scroll, h('div', { cls: 'chapter' }, h('h2', {}, c.name), h('span', {}, c.note)));
      var box = h('div', { cls: 'levels' }); add(scroll, box);
      L.levels.filter(function (l) { return l.ch === ci; }).forEach(function (l) {
        var r = state.levels[l.id] || {}, ok = open(l.id), cv = h('canvas', { 'aria-hidden': 'true' });
        add(box, h('button', { cls: 'lv' + (ok ? '' : ' locked'), 'data-level': l.id, on: function () { if (ok) startLevel(l.id); else toast('Pass or skip level ' + (l.id - 1) + ' to open this one.'); } },
          cv, h('span', { cls: 't' }, l.id + '. ' + l.name, h('small', { cls: 'num' }, r.best ? 'Best ' + money(r.best.cost) : !ok ? 'Locked' : r.skipped ? 'Skipped' : r.design ? 'In progress' : 'Not started')), stars(r.best ? r.best.stars : 0)));
        thumbs.push([cv, l, r.design || null]);
      });
    });
    add(scroll, h('div', { cls: 'chapter' }, h('h2', {}, 'Sandbox'), h('span', {}, 'All materials, no budget')));
    var sl = sandboxLevel(sandboxCfg()), sc = h('canvas', { 'aria-hidden': 'true' });
    add(scroll, h('div', { cls: 'levels' }, h('button', { cls: 'lv', 'data-level': 'sandbox', on: startSandbox }, sc, h('span', { cls: 't' }, 'Free build', h('small', {}, 'Choose the site and loads')))));
    thumbs.push([sc, sl, state.sandbox.design]);
    app.textContent = ''; add(app, scroll);
    var dpr = Math.min(3, window.devicePixelRatio || 1); thumbs.forEach(function (t) { V.thumb(t[0], T, t[1], t[2], dpr); });
  }

  // ---------- Sheets ----------
  function closeSheet() { layer.textContent = ''; }
  function sheet(title, body, acts, o) {
    o = o || {}; layer.textContent = '';
    var s = h('div', { cls: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, h('header', {}, h('h2', {}, title), o.noClose ? null : ibtn('close', 'Close', closeSheet)), h('div', { cls: 'scroll' }, body), acts ? h('div', { cls: 'acts' + (o.wrap ? ' wrap' : '') }, acts) : null);
    add(layer, s); return s;
  }
  layer.addEventListener('click', function (e) { if (e.target === layer) closeSheet(); });
  function confirmBox(title, text, yes, fn) { sheet(title, h('p', {}, text), [h('button', { cls: 'line', on: closeSheet }, 'Cancel'), h('button', { cls: 'solid', on: function () { closeSheet(); fn(); } }, yes)], { noClose: true }); }

  function matText(level) {
    var by = {}; level.materials.forEach(function (id) { var s = S.SECTIONS[id]; (by[s.matName] = by[s.matName] || []).push(s.shape === 'round' ? s.d : s.b); });
    return Object.keys(by).map(function (k) { return k + ' ' + by[k].join(', ') + ' mm'; }).join('; ');
  }
  function brief() {
    var lv = play.level, sb = lv.id === 'sandbox', rows = [h('dt', {}, 'Site'), h('dd', {}, lv.site), h('dt', {}, 'Load'), h('dd', {}, lv.load), h('dt', {}, 'Materials'), h('dd', {}, matText(lv))];
    if (!sb) rows.push(h('dt', {}, 'Budget'), h('dd', { cls: 'num' }, money(lv.limits.budget) + '. Two stars at ' + money(lv.stars[0]) + ', three at ' + money(lv.stars[1]) + '.'));
    if (lv.special) rows.push(h('dt', {}, lv.special.length > 1 ? 'Limits' : 'Limit'), h('dd', {}, lv.special.map(function (t) { return h('div', {}, t); })));
    var hint = h('p', { cls: 'teach', hidden: true });
    var hb = lv.hint ? h('button', { cls: 'line', on: function () { hint.hidden = false; hint.textContent = 'Hint: ' + lv.hint; hb.disabled = true; hint.scrollIntoView({ block: 'nearest' }); } }, 'Hint') : null;
    var r = sb ? null : rec(lv.id), last = !sb && lv.id === L.levels.length;
    sheet(sb ? 'Sandbox' : lv.id + '. ' + lv.name, [h('dl', {}, rows), lv.teach ? h('p', { cls: 'teach' }, lv.teach) : null, hint],
      [sb ? h('button', { cls: 'line', on: sandboxSheet }, 'Change site') : hb, sb || last || r.passed ? null : h('button', { cls: 'line', on: skip }, 'Skip level'), h('button', { cls: 'solid', on: closeSheet }, 'Build')]);
    if (r && !r.seen) { r.seen = true; save(); }
  }
  function skip() { var id = play.level.id; rec(id).skipped = true; save(); closeSheet(); toast('Level ' + id + ' skipped. You can return to it at any time.'); startLevel(id + 1); }

  function stepper(label, get, set, fmt, min, max, step) {
    var b = h('b', { cls: 'num' }, fmt(get()));
    function go(d) { set(Math.max(min, Math.min(max, get() + d))); b.textContent = fmt(get()); }
    return h('div', { cls: 'field' }, h('span', {}, label), h('span', { cls: 'step' }, h('button', { cls: 'line', 'aria-label': 'Less ' + label, on: function () { go(-step); } }, '−'), b, h('button', { cls: 'line', 'aria-label': 'More ' + label, on: function () { go(step); } }, '+')));
  }
  function seg(label, opts, val, fn) {
    var bs = opts.map(function (o) { return h('button', { 'aria-pressed': String(o[0] === val), on: function () { bs.forEach(function (b, i) { b.setAttribute('aria-pressed', String(opts[i][0] === o[0])); }); fn(o[0]); } }, o[1]); });
    return h('div', { cls: 'field' }, label ? h('span', {}, label) : null, h('span', { cls: 'seg' }, bs));
  }
  function sandboxSheet() {
    var c = sandboxCfg(), before = JSON.stringify(c), box = h('div');
    function paint() {
      box.textContent = '';
      add(box, seg('Site', [['bridge', 'Bridge'], ['frame', 'Frame']], c.type, function (v) { c.type = v; paint(); }));
      if (c.type === 'bridge') add(box, [stepper('Span', function () { return c.span; }, function (v) { c.span = v; }, function (v) { return v + ' m'; }, 8, 48, 4), seg('Vehicle', [[0, 'None'], [1, 'Truck'], [2, 'Train']], c.truck, function (v) { c.truck = v; })]);
      else add(box, [stepper('Width', function () { return c.width; }, function (v) { c.width = v; }, function (v) { return v + ' m'; }, 4, 20, 4), stepper('Storeys', function () { return c.storeys; }, function (v) { c.storeys = v; }, String, 1, 5, 1), stepper('Wind per level', function () { return c.wind; }, function (v) { c.wind = v; }, function (v) { return v + ' kN'; }, 0, 100, 5)]);
      add(box, stepper('Uniform load', function () { return c.load; }, function (v) { c.load = v; }, function (v) { return v + ' kN/m'; }, 0, 60, 2));
    }
    paint();
    sheet('Sandbox site', [box, h('p', { cls: 'small', style: 'margin-top:12px' }, 'Changing the site starts a new design.')], [h('button', { cls: 'solid', on: function () { closeSheet(); if (JSON.stringify(c) !== before || !state.sandbox.design) { state.sandbox.cfg = c; state.sandbox.design = null; save(); } startSandbox(); } }, 'Use this site')]);
  }
  function startSandbox() {
    var fresh = !state.sandbox.cfg; state.sandbox.cfg = sandboxCfg(); var lv = sandboxLevel(state.sandbox.cfg);
    enter(lv, state.sandbox.design || starter(lv)); if (fresh) sandboxSheet();
  }

  function modelSheet() {
    var rows = Object.keys(S.MATERIALS).map(function (k) { var m = S.MATERIALS[k]; return h('tr', {}, h('td', {}, m.name), h('td', {}, m.E), h('td', {}, m.ft), h('td', {}, m.fc), h('td', {}, m.rho)); });
    var secs = Object.keys(S.SECTIONS).map(function (k) { var s = S.SECTIONS[k]; return h('tr', {}, h('td', {}, secName(k)), h('td', {}, kn(s.Nt)), h('td', {}, s.cable ? 'none' : kn(S.compressionCapacity(s, 4).cap)), h('td', {}, s.w.toFixed(2)), h('td', {}, '$' + s.cost)); });
    function ul(a) { return h('ul', {}, a.map(function (t) { return h('li', {}, t); })); }
    sheet('How this is modelled', [
      h('p', {}, h('b', {}, 'This is a game, not a design tool.'), ' Do not use it to design or check a real structure. Material values are simplified and there are no load factors or code checks.'),
      h('h3', {}, 'Analysis'), ul(['Two-dimensional, linear-elastic truss analysis by the direct stiffness method. Deflections are assumed small.', 'Every joint is a frictionless pin. Members carry axial force only, and they join wherever they meet at a joint. Members that only cross do not connect.', 'Supports are pins or horizontal rollers. Both can hold a structure down as well as up.', 'Cables carry tension only. Slack cables are removed and the structure is solved again until the answer is consistent.', 'A structure that can move without stretching a member is rejected before the test, even if its loads happen to balance.']),
      h('h3', {}, 'Loads'), ul(['Loads act at joints. Self-weight is included, with half of each member’s weight at each end and g = 9.81 m/s².', 'Deck and floor segments pass their load to the joints at their ends. Their own bending is ignored, so a segment can be at most ' + S.SEG_CAP + ' m long. They also carry axial force like any other member.', 'Vehicles are static loads placed at every 0.5 m or less, plus every position that puts an axle on a joint. They move left to right. Braking, impact and vibration are ignored.', 'Loads are applied together and increased from zero to full value. The drawn deflection is exaggerated.']),
      h('h3', {}, 'Checks'), ul(['Tension: force against area times tension strength.', 'Compression: force against the smaller of area times compression strength and the Euler load π²EI / (KL)², with K = 1.0. Members are assumed braced out of plane.', 'Connections, fatigue, foundations, residual stress and initial crookedness are ignored.', 'Utilization is force divided by capacity. A member passes at 100% or less.']),
      h('h3', {}, 'Materials'), h('table', { cls: 'mt num' }, h('tr', {}, ['', 'E, GPa', 'Tension, MPa', 'Comp., MPa', 'kg/m³'].map(function (t) { return h('th', {}, t); })), rows),
      h('h3', {}, 'Sections'), h('table', { cls: 'mt num' }, h('tr', {}, ['Dimensions, mm', 'Tension', 'Comp. at 4 m', 'kN/m', 'Per m'].map(function (t) { return h('th', {}, t); })), secs)
    ]);
  }

  function settingsSheet() {
    var st = state.settings, s = Off.status, ver = h('p', { cls: 'small' });
    function info() {
      var q = Off.status; ver.textContent = '';
      add(ver, ['Version ' + (VERSION.indexOf('__') === 0 ? 'development' : VERSION) + '. ' + (q.total ? q.files + ' of ' + q.total + ' files saved and checked. ' : ''), Off.persisted === true ? 'The phone has agreed to keep saved data.' : Off.persisted === false ? 'The phone has not promised to keep saved data, so export a progress code now and then.' : '']);
    }
    info();
    var msg = h('p', { cls: 'small', role: 'status' });
    sheet('Settings', [
      seg('Theme', [['auto', 'Phone'], ['light', 'Light'], ['dark', 'Dark']], st.theme, function (v) { st.theme = v; applyTheme(); save(); if (play) { paintDock(); draw(); } else { home(); } }),
      seg('Motion', [['auto', 'Phone'], ['full', 'Full'], ['reduce', 'Less']], st.motion, function (v) { st.motion = v; save(); }),
      seg('Sound', [[false, 'Off'], [true, 'On']], st.sound, function (v) { st.sound = v; save(); beep([[660, 0, 0.12]]); }),
      h('h3', {}, 'Offline play'), offlineLine(), ver, msg,
      h('div', { cls: 'acts wrap' }, s.state === 'failed' ? h('button', { cls: 'line', on: function () { msg.textContent = 'Saving files again.'; Off.retry().then(function () { info(); msg.textContent = Off.status.text; }); } }, 'Try again') : null,
        s.update ? h('button', { cls: 'solid', on: function () { Off.applyUpdate(); } }, 'Restart to update') : h('button', { cls: 'line', on: function () { msg.textContent = 'Checking.'; Off.checkUpdate().then(function (r) { msg.textContent = { ready: 'An update is ready. Close this panel and tap Restart.', downloading: 'An update is downloading. It will be offered when it is complete.', none: 'This is the latest version.', offline: 'No connection. The saved version keeps working.' }[r]; if (r === 'ready' && !play) home(); }); } }, 'Check for update')),
      h('h3', {}, 'Progress'), h('p', { cls: 'small' }, 'A text code holds your stars, settings and designs. Keep it in Notes as a backup.'),
      h('div', { cls: 'acts' }, h('button', { cls: 'line', on: exportSheet }, 'Export code'), h('button', { cls: 'line', on: importSheet }, 'Import code'))
    ]);
  }
  function exportSheet() {
    var code = Store.toCode(state), ta = h('textarea', { readonly: true, 'aria-label': 'Progress code' }); ta.value = code;
    sheet('Export progress', [h('p', { cls: 'small' }, 'Copy the whole code (' + code.length.toLocaleString('en-CA') + ' characters) and paste it somewhere safe.'), h('div', { style: 'height:10px' }), ta], [h('button', { cls: 'solid', on: function () {
      function fall() { ta.focus(); ta.select(); ta.setSelectionRange(0, code.length); var ok = false; try { ok = document.execCommand('copy'); } catch (e) { /* manual copy */ } toast(ok ? 'Code copied' : 'Press and hold the code, then choose Copy.'); }
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(code).then(function () { toast('Code copied'); }, fall); else fall();
    } }, 'Copy code')]);
  }
  function importSheet() {
    var ta = h('textarea', { 'aria-label': 'Progress code', placeholder: 'LP1.', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false' }), msg = h('p', { cls: 'small', role: 'status' });
    sheet('Import progress', [h('p', { cls: 'small' }, 'Paste a progress code. It replaces everything saved on this device.'), h('div', { style: 'height:10px' }), ta, msg], [h('button', { cls: 'solid', on: function () {
      var r = Store.fromCode(ta.value); if (r.error) { msg.textContent = r.error; msg.className = 'small over'; return; }
      var n = Object.keys(r.state.levels).filter(function (k) { return r.state.levels[k].passed; }).length;
      confirmBox('Replace progress?', 'The code holds ' + n + ' passed level' + (n === 1 ? '' : 's') + '. Your current progress on this device will be replaced.', 'Replace', function () { r.state.rev = Math.max(state.rev, r.state.rev); state = r.state; applyTheme(); home(); save(); toast('Progress imported'); });
    } }, 'Import')]);
  }

  // ---------- Level play ----------
  function stopPlay() { if (play) { cancelAnimationFrame(play.raf); if (play.ro) play.ro.disconnect(); play = null; } }
  function startLevel(id) {
    var lv = L.levels[id - 1], r = rec(id); enter(lv, r.design ? S.normalise(lv, r.design) : starter(lv)); if (!r.seen) brief();
  }
  function enter(level, design) {
    stopPlay(); closeSheet(); state.last = level.id;
    play = { level: level, design: design, undo: [], redo: [], mode: 'draw', sec: level.materials[0], view: new V.View(), userView: false, viewCase: 0, selMember: -1, selJoint: null, drag: null, flag: null, ptr: {}, test: null, dirty: false };
    var p = play, cv = h('canvas', { role: 'img', 'aria-label': 'Drawing board' });
    p.canvas = cv; p.ctx = cv.getContext('2d');
    p.top = h('div', { cls: 'top' }); p.float = h('div', { cls: 'float' }); p.board = h('div', { cls: 'board' }, cv, p.float); p.dock = h('div', { cls: 'dock' });
    app.textContent = ''; add(app, h('div', { cls: 'level' }, p.top, p.board, p.dock));
    paintTop(); paintDock(); bindCanvas(cv);
    p.ro = new ResizeObserver(resize); p.ro.observe(p.board); resize(); save();
  }
  function resize() {
    if (!play) return; var p = play, r = p.board.getBoundingClientRect(), dpr = Math.min(3, window.devicePixelRatio || 1);
    if (r.width < 2 || r.height < 2) return;
    if (p.view.w === r.width && p.view.h === r.height && p.dpr === dpr) return;
    p.dpr = dpr; p.canvas.width = Math.round(r.width * dpr); p.canvas.height = Math.round(r.height * dpr); p.view.w = r.width; p.view.h = r.height;
    if (!p.userView) fit(); draw(true);
  }
  function fit() {
    var p = play, land = p.view.w > p.view.h * 1.15, push = p.level.cases.some(function (c) { return (c.joints || []).some(function (j) { return j[2]; }); });
    p.inset = insetLeft(); p.view.fit(V.contentBox(p.level, p.design), { l: 12 + p.inset + (push ? 34 : 0), r: land ? 60 : 14, t: land ? 40 : (p.level.lines || []).length > 1 ? 96 : 60, b: 44 }); p.userView = false;
  }
  function insetLeft() { var d = h('div', { style: 'position:absolute;visibility:hidden;padding-left:env(safe-area-inset-left,0px)' }); document.body.appendChild(d); var v = parseFloat(getComputedStyle(d).paddingLeft) || 0; d.remove(); return v; }

  var frames = 0;
  function draw(now) {                 // one frame per change; nothing repeats on its own
    if (!play) return; var p = play;
    if (now === true) { p.dirty = false; paint(); return; }
    if (p.dirty) return; p.dirty = true; requestAnimationFrame(function () { if (play === p && p.dirty) { p.dirty = false; paint(); } });
  }
  function paint() {
    var p = play, c = p.ctx; frames++; c.setTransform(p.dpr, 0, 0, p.dpr, 0, 0); c.setLineDash([]); c.globalAlpha = 1;
    if (p.test) { V.resultScene(c, p.view, T, p.test.scene); return; }
    var st = { level: p.level, design: p.design, selMember: p.selMember, selJoint: p.selJoint, drag: p.drag, flag: p.flag, viewCase: p.viewCase, info: 12 + (p.inset || 0) };
    V.buildScene(c, p.view, T, st);
    if (p.drag && p.drag.shown) V.magnifier(c, p.view, T, st, p.drag.px, p.drag.py, function (cc, mv) { V.buildScene(cc, mv, T, Object.assign({}, st, { info: 0, lens: true })); });
  }

  // ----- Panels -----
  function paintTop() {
    var p = play, lv = p.level, sb = lv.id === 'sandbox', c = S.cost(p.design), top = p.top; top.textContent = '';
    add(top, h('div', { cls: 'bar' }, ibtn('back', 'All levels', function () { home(); save(); }), h('h2', {}, sb ? 'Sandbox' : lv.id + '. ' + lv.name), ibtn('info', 'Brief', brief)));
    var lim = S.staticLimits(lv, p.design), b = lv.limits.budget, over = b && c > b, box = h('div', { cls: 'cost num' });
    add(box, h('div', { cls: 'row' }, h('b', { cls: over ? 'over' : '', id: 'cost' }, money(c) + (b ? ' of ' + money(b) : '')), h('span', {}, sb ? p.design.m.length + ' members' : c <= lv.stars[1] ? 'Within 3 stars' : c <= lv.stars[0] ? 'Within 2 stars' : over ? 'Over budget' : 'Within 1 star')));
    if (b) add(box, h('div', { cls: 'meter' }, h('i', { style: 'width:' + Math.min(100, c / b * 100) + '%' + (over ? ';background:var(--bad)' : '') }), h('u', { style: 'left:' + lv.stars[1] / b * 100 + '%' }), h('u', { style: 'left:' + lv.stars[0] / b * 100 + '%' })));
    var f = lim.filter(function (q) { return q.id !== 'budget' && (q.id !== 'zone' || !q.ok); }).map(function (q) { return h('span', { cls: q.ok ? '' : 'over' }, limText(q)); });
    if (f.length) add(box, h('div', { cls: 'facts' }, f));
    add(top, box);
  }
  function limText(q) { return q.unit === 'zone' ? q.label : q.label + ' ' + (q.unit === '$' ? money(q.value) + ' of ' + money(q.limit) : (q.id === 'members' ? q.value : n1(q.value)) + ' of ' + q.limit + (q.unit ? ' ' + q.unit : '')); }

  function secIcon(id) {
    var s = S.SECTIONS[id], w = Math.max(1.5, V.WIDTH[id] * 0.9), g = '<line x1="6" y1="8" x2="42" y2="8" stroke="' + (s.mat === 'concrete' ? T.concrete : 'currentColor') + '" stroke-width="' + w + '" stroke-linecap="round"/>';
    if (s.mat === 'timber') g += '<line x1="6" y1="8" x2="42" y2="8" stroke="' + T.sheet + '" stroke-width="' + Math.max(1, w - 2.4) + '" stroke-linecap="round"/>';
    return h('span', { html: '<svg width="48" height="16" aria-hidden="true">' + g + '</svg>' });
  }
  function paintDock() {
    var p = play, d = p.dock; d.className = 'dock build'; d.textContent = ''; paintFloat();
    if (p.test) { paintResult(); return; }
    var sel = p.selMember >= 0 ? p.design.m[p.selMember] : null, tip;
    if (sel) {
      var len = S.dist(sel[0], sel[1], sel[2], sel[3]), s = S.SECTIONS[sel[4]], cap = S.compressionCapacity(s, len);
      tip = h('div', { cls: 'tip num' }, h('span', {}, h('b', {}, secName(sel[4])), ', ' + n1(len) + ' m, ' + money(S.memberCost(sel)), h('br'), 'Tension ' + kn(s.Nt) + (s.cable ? '' : ', compression ' + kn(cap.cap) + (cap.mode === 'buckling' ? ' (buckling)' : ''))), h('button', { cls: 'line', on: delMember }, 'Delete'));
    } else if (p.selJoint) {
      var fx = isFixed(p.selJoint), nm = p.design.m.filter(function (m) { return touches(m, p.selJoint); }).length;
      tip = h('div', { cls: 'tip num' }, h('span', {}, h('b', {}, fx ? 'Fixed joint' : 'Joint'), ' at ' + p.selJoint[0] + ' m, ' + p.selJoint[1] + ' m', h('br'), fx ? supportText(p.selJoint) : nm + ' member' + (nm === 1 ? '' : 's') + ' attached'), fx ? null : h('button', { cls: 'line', on: delJoint }, 'Delete'));
    } else if (p.flag) tip = h('div', { cls: 'tip', role: 'status' }, h('span', { cls: 'over' }, p.flag.text));
    else tip = h('div', { cls: 'tip' }, h('span', {}, p.mode === 'draw' ? 'Drag from a joint to draw a member. Tap the grid to place a joint.' : 'Drag a joint to move it. Its members follow.'));
    var cur = sel ? sel[4] : p.sec;
    var pick = h('div', { cls: 'picker', role: 'group', 'aria-label': 'Section' }, p.level.materials.map(function (id) {
      var q = S.SECTIONS[id];
      return h('button', { cls: 'chip', 'data-sec': id, 'aria-pressed': String(id === cur), 'aria-label': secName(id) + ', $' + q.cost + ' per metre', on: function () { pickSec(id); } }, secIcon(id), h('b', {}, q.matName + ' ' + (q.b || q.d)), '$' + q.cost + ' per m');
    }));
    var tools = h('div', { cls: 'tools' }, h('div', { cls: 'seg', role: 'group', 'aria-label': 'Drag action' }, ['draw', 'move'].map(function (m) { return h('button', { 'data-mode': m, 'aria-pressed': String(p.mode === m), on: function () { p.mode = m; p.selMember = -1; p.selJoint = null; paintDock(); draw(); } }, m === 'draw' ? 'Draw' : 'Move'); })),
      h('button', { cls: 'ic', 'aria-label': 'Undo', disabled: !p.undo.length, on: undo }, icon(IC.undo)), h('button', { cls: 'ic', 'aria-label': 'Redo', disabled: !p.redo.length, on: redo }, icon(IC.redo)), ibtn('clear', 'Clear', clearAll, 'ic'), h('button', { cls: 'solid test', on: runTest }, 'Test'));
    var old = p.pickX || 0; add(d, [tip, pick, tools]); pick.scrollLeft = old; pick.addEventListener('scroll', function () { p.pickX = pick.scrollLeft; }, { passive: true });
  }
  function paintFloat() {
    var p = play, f = p.float; f.textContent = ''; add(f, ibtn('fit', 'Fit to screen', function () { fit(); draw(); }));
    if (p.level.cases.length > 1 && !p.test) add(f, h('button', { cls: 'txt', 'aria-label': 'Show next load case', on: function () { p.viewCase = (p.viewCase + 1) % p.level.cases.length; paintFloat(); draw(); } }, 'Load ' + (p.viewCase + 1) + ' of ' + p.level.cases.length));
  }
  function supportText(j) {
    var s = p0(play.level.supports, j); if (s) return s.type === 'roller' ? 'Roller support: holds up and down' : 'Pin support: holds in every direction';
    var q = p0(play.level.points || [], j); return q ? 'Loads: ' + (q.label || 'load point').replace(/^the /, '') : 'End of the deck or floor';
  }
  function p0(a, j) { return a.filter(function (s) { return s.x === j[0] && s.y === j[1]; })[0]; }
  function isFixed(j) { return S.fixedPoints(play.level).some(function (q) { return q[0] === j[0] && q[1] === j[1]; }); }
  function touches(m, j) { return (m[0] === j[0] && m[1] === j[1]) || (m[2] === j[0] && m[3] === j[1]); }

  // ----- Editing -----
  function commit(d) {
    var p = play; d = S.normalise(p.level, d);
    if (JSON.stringify(d) === JSON.stringify(p.design)) return false;
    p.undo.push(p.design); if (p.undo.length > 200) p.undo.shift(); p.redo = []; p.design = d; stored(); return true;
  }
  function stored() {
    var p = play; p.flag = null; if (p.level.id === 'sandbox') state.sandbox.design = p.design; else rec(p.level.id).design = p.design;
    save(); p.selMember = Math.min(p.selMember, p.design.m.length - 1); paintTop(); paintDock(); draw();
  }
  function undo() { var p = play; if (!p.undo.length) return; p.redo.push(p.design); p.design = p.undo.pop(); p.selMember = -1; p.selJoint = null; stored(); }
  function redo() { var p = play; if (!p.redo.length) return; p.undo.push(p.design); p.design = p.redo.pop(); p.selMember = -1; p.selJoint = null; stored(); }
  function clearAll() { confirmBox('Clear this design?', 'The site goes back to how it started. You can still undo this.', 'Clear', function () { play.selMember = -1; play.selJoint = null; if (!commit(starter(play.level))) toast('Nothing to clear.'); }); }
  function delMember() { var p = play, i = p.selMember, m = p.design.m[i]; p.selMember = -1; commit({ m: p.design.m.filter(function (q, k) { return k !== i; }), p: p.design.p.concat([[m[0], m[1]], [m[2], m[3]]]) }); }
  function delJoint() { var p = play, j = p.selJoint; p.selJoint = null; commit({ m: p.design.m.filter(function (m) { return !touches(m, j); }), p: p.design.p.filter(function (q) { return q[0] !== j[0] || q[1] !== j[1]; }) }); }
  function pickSec(id) {
    var p = play; p.sec = id;
    if (p.selMember >= 0) { var i = p.selMember, m = p.design.m[i]; if (S.SECTIONS[id].cable && S.onLine(p.level, m) >= 0) { toast('Cable cannot be used as deck or floor.'); return; }
      if (!commit({ m: p.design.m.map(function (q, k) { return k === i ? q.slice(0, 4).concat(id) : q; }), p: p.design.p })) paintDock(); }
    else paintDock();
  }
  function problem(x1, y1, x2, y2, sec) {       // why a member cannot go here, or null
    var lv = play.level, len = S.dist(x1, y1, x2, y2), m = [x1, y1, x2, y2, sec], z = S.zoneHit(lv, m), li = S.onLine(lv, m);
    if (z) return 'Crosses ' + z.label;
    if (lv.limits.maxLen && len > lv.limits.maxLen + 1e-9) return 'Too long: limit ' + lv.limits.maxLen + ' m';
    if (li >= 0 && S.SECTIONS[sec].cable) return 'Cable cannot be deck';
    if (li >= 0) { // split at joints first, then check the pieces
      var parts = S.normalise(lv, { m: play.design.m.concat([m]), p: play.design.p }).m.filter(function (q) { return S.onLine(lv, q) === li && Math.min(q[0], q[2]) >= Math.min(x1, x2) && Math.max(q[0], q[2]) <= Math.max(x1, x2); });
      if (parts.some(function (q) { return Math.abs(q[2] - q[0]) > S.SEG_CAP + 1e-9; })) return 'Deck segments: limit ' + S.SEG_CAP + ' m';
    }
    return null;
  }

  // ----- Touch -----
  var JOINT_R = 26, MEMBER_R = 18, SLOP = 7;
  function joints() { var p = play, seen = {}, out = []; function a(x, y) { var k = S.key(x, y); if (!seen[k]) { seen[k] = 1; out.push([x, y]); } } S.fixedPoints(p.level).forEach(function (q) { a(q[0], q[1]); }); p.design.m.forEach(function (m) { a(m[0], m[1]); a(m[2], m[3]); }); p.design.p.forEach(function (q) { a(q[0], q[1]); }); return out; }
  function hitJoint(px, py, r) { var v = play.view, b = null, bd = r; joints().forEach(function (j) { var d = S.dist(px, py, v.x(j[0]), v.y(j[1])); if (d <= bd) { bd = d; b = j; } }); return b ? { j: b, d: bd } : null; }
  function hitMember(px, py, pts) {
    var b = null, bd = MEMBER_R; pts.forEach(function (q, i) { var dx = q[2] - q[0], dy = q[3] - q[1], L2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((px - q[0]) * dx + (py - q[1]) * dy) / L2)), d = S.dist(px, py, q[0] + t * dx, q[1] + t * dy); if (d < bd) { bd = d; b = { i: i, d: d, t: t }; } }); return b;
  }
  function snap(px, py) {
    var p = play, v = p.view, g = p.level.grid, b = p.level.box, near = hitJoint(px, py, Math.min(16, g * v.s * 0.6));
    if (near) return near.j.slice();
    return [Math.max(b[0], Math.min(b[2], Math.round(v.ix(px) / g) * g)), Math.max(b[1], Math.min(b[3], Math.round(v.iy(py) / g) * g))];
  }
  function bindCanvas(cv) {
    var p = play;
    function pos(e) { var r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
    cv.addEventListener('pointerdown', function (e) {
      if (play !== p) return; e.preventDefault(); try { cv.setPointerCapture(e.pointerId); } catch (x) { /* already gone */ }
      if (p.test && p.test.animating) { p.test.skip = true; return; }
      var q = pos(e); p.ptr[e.pointerId] = q; var ids = Object.keys(p.ptr);
      if (ids.length === 2) { var a = p.ptr[ids[0]], b = p.ptr[ids[1]]; p.drag = null; p.g = { kind: 'pinch', d: S.dist(a[0], a[1], b[0], b[1]), mx: (a[0] + b[0]) / 2, my: (a[1] + b[1]) / 2 }; draw(); return; }
      if (ids.length > 2) return;
      var hit = p.test ? null : hitJoint(q[0], q[1], JOINT_R), mid = p.test ? null : hitMember(q[0], q[1], screenMembers());
      if (hit && mid && mid.t > 0.3 && mid.t < 0.7 && mid.d < hit.d) hit = null;
      p.g = { kind: 'press', x: q[0], y: q[1], joint: hit && hit.j, vx: p.view.cx, vy: p.view.cy };
    });
    cv.addEventListener('pointermove', function (e) {
      if (play !== p || !p.ptr[e.pointerId] || !p.g) return; var q = pos(e); p.ptr[e.pointerId] = q; var g = p.g, v = p.view;
      if (g.kind === 'pinch') {
        var ids = Object.keys(p.ptr); if (ids.length < 2) return; var a = p.ptr[ids[0]], b = p.ptr[ids[1]], d = S.dist(a[0], a[1], b[0], b[1]), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
        var wx = v.ix(g.mx), wy = v.iy(g.my); v.s = Math.max(4, Math.min(140, v.s * (g.d > 10 && d > 10 ? d / g.d : 1))); v.cx = wx - (mx - v.w / 2) / v.s; v.cy = wy - (v.h / 2 - my) / v.s; clampView(); g.d = d; g.mx = mx; g.my = my; p.userView = true; draw(); return;
      }
      if (g.kind === 'press' && S.dist(q[0], q[1], g.x, g.y) > SLOP) {
        if (g.joint && p.mode === 'draw') { g.kind = 'draw'; p.selMember = -1; p.selJoint = null; }
        else if (g.joint && p.mode === 'move') { if (isFixed(g.joint)) { toast('This joint is part of the site and cannot move.'); g.kind = 'none'; } else { g.kind = 'move'; g.base = p.design; p.selMember = -1; p.selJoint = null; } }
        else g.kind = 'pan';
      }
      if (g.kind === 'pan') { v.cx = g.vx - (q[0] - g.x) / v.s; v.cy = g.vy + (q[1] - g.y) / v.s; clampView(); p.userView = true; draw(); }
      if (g.kind === 'draw') {
        var s = snap(q[0], q[1]), len = S.dist(g.joint[0], g.joint[1], s[0], s[1]), bad = len ? problem(g.joint[0], g.joint[1], s[0], s[1], p.sec) : null;
        p.drag = { kind: 'draw', x1: g.joint[0], y1: g.joint[1], x2: s[0], y2: s[1], sec: p.sec, bad: bad, px: q[0], py: q[1], shown: true, text: bad || n1(len) + ' m, ' + money(len * S.SECTIONS[p.sec].cost) }; draw();
      }
      if (g.kind === 'move') {
        var t = snapMove(q, g.joint), nd = moved(g.base, g.joint, t), why = moveProblem(nd, t, g.joint);
        p.drag = { kind: 'move', x2: t[0], y2: t[1], bad: why, px: q[0], py: q[1], shown: true, text: why || t[0] + ' m, ' + t[1] + ' m, ' + money(S.cost(nd)), to: t }; p.design = nd; draw();
      }
    });
    function end(e, cancel) {
      if (play !== p || !p.ptr[e.pointerId]) return; delete p.ptr[e.pointerId]; var g = p.g, d = p.drag;
      if (!g) return;
      if (g.kind === 'pinch') { p.g = Object.keys(p.ptr).length ? { kind: 'none' } : null; return; }
      p.g = null; p.drag = null;
      if (g.kind === 'move') { var nd = p.design; p.design = g.base; if (!cancel && d && !d.bad) { commit(nd); beep([[520, 0, 0.05]]); } else if (d && d.bad && !cancel) toast(d.bad + '. The joint was put back.'); }
      else if (g.kind === 'draw' && d && !cancel) { if (d.x1 !== d.x2 || d.y1 !== d.y2) { if (d.bad) toast(d.bad); else { commit({ m: p.design.m.concat([[d.x1, d.y1, d.x2, d.y2, d.sec]]), p: p.design.p }); beep([[520, 0, 0.05]]); } } }
      else if (g.kind === 'press' && !cancel) tap(g.x, g.y, g.joint);
      draw();
    }
    cv.addEventListener('pointerup', function (e) { end(e, false); });
    cv.addEventListener('pointercancel', function (e) { end(e, true); });
    cv.addEventListener('wheel', function (e) { e.preventDefault(); if (play !== p) return; var q = pos(e), v = p.view, wx = v.ix(q[0]), wy = v.iy(q[1]); v.s = Math.max(4, Math.min(140, v.s * Math.exp(-e.deltaY * 0.0015))); v.cx = wx - (q[0] - v.w / 2) / v.s; v.cy = wy - (v.h / 2 - q[1]) / v.s; clampView(); p.userView = true; draw(); }, { passive: false });
  }
  function clampView() { var v = play.view, b = play.level.box; v.cx = Math.max(b[0] - 2, Math.min(b[2] + 2, v.cx)); v.cy = Math.max(b[1] - 2, Math.min(b[3] + 2, v.cy)); }
  function screenMembers() { var v = play.view; return play.design.m.map(function (m) { return [v.x(m[0]), v.y(m[1]), v.x(m[2]), v.y(m[3])]; }); }
  function snapMove(q, from) { var p = play, g = p.level.grid, b = p.level.box, v = p.view; void from; return [Math.max(b[0], Math.min(b[2], Math.round(v.ix(q[0]) / g) * g)), Math.max(b[1], Math.min(b[3], Math.round(v.iy(q[1]) / g) * g))]; }
  function moved(d, j, t) { return { m: d.m.map(function (m) { var a = m.slice(); if (a[0] === j[0] && a[1] === j[1]) { a[0] = t[0]; a[1] = t[1]; } if (a[2] === j[0] && a[3] === j[1]) { a[2] = t[0]; a[3] = t[1]; } return a; }).filter(function (m) { return m[0] !== m[2] || m[1] !== m[3]; }), p: d.p.map(function (q) { return q[0] === j[0] && q[1] === j[1] ? t.slice() : q; }) }; }
  function moveProblem(nd, t) {
    var lv = play.level, w = null;
    nd.m.forEach(function (m) { if (w || !touches(m, t)) return; var z = S.zoneHit(lv, m), len = S.dist(m[0], m[1], m[2], m[3]), li = S.onLine(lv, m); if (z) w = 'Crosses ' + z.label; else if (lv.limits.maxLen && len > lv.limits.maxLen + 1e-9) w = 'Too long: limit ' + lv.limits.maxLen + ' m'; else if (li >= 0 && len > S.SEG_CAP + 1e-9) w = 'Deck segments: limit ' + S.SEG_CAP + ' m'; });
    return w;
  }
  function tap(px, py, joint) {
    var p = play;
    if (p.test) { tapResult(px, py); return; }
    var m = joint ? null : hitMember(px, py, screenMembers());
    p.flag = null;
    if (joint) { p.selMember = -1; p.selJoint = p.selJoint && p.selJoint[0] === joint[0] && p.selJoint[1] === joint[1] ? null : joint; }
    else if (m) { p.selJoint = null; p.selMember = p.selMember === m.i ? -1 : m.i; }
    else if (p.selMember >= 0 || p.selJoint) { p.selMember = -1; p.selJoint = null; }
    else if (p.mode === 'draw') {
      var g = p.level.grid, b = p.level.box, x = Math.round(p.view.ix(px) / g) * g, y = Math.round(p.view.iy(py) / g) * g;
      if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]) {
        var z = S.zonesOf(p.level).filter(function (q) { return x > q.x0 && x < q.x1 && y > q.y0 && y < q.y1; })[0];
        if (z) toast('Keep out of ' + z.label + '.'); else { commit({ m: p.design.m, p: p.design.p.concat([[x, y]]) }); beep([[440, 0, 0.04]]); }
      }
    }
    paintDock(); draw();
  }

  // ---------- Test ----------
  function runTest() {
    var p = play, lv = p.level, r = S.analyse(lv, p.design); p.selMember = -1; p.selJoint = null; p.flag = null;
    if (r.stage === 'incomplete') {
      var q = r.issues[0]; p.flag = { text: q.text, members: q.member !== undefined ? [q.member] : [], gap: q.kind === 'deck' ? q : null }; paintDock(); draw(); beep([[180, 0, 0.15]]); return;
    }
    var t = p.test = { r: r, animating: true, skip: false, detail: -1, scene: { level: lv, model: r.model, factor: 1, exag: 0, broken: -1, breakT: 1, selMember: -1, viewCase: 0, animating: true } };
    var sc = t.scene;
    if (r.stage !== 'solved') {
      var mech = r.mechanism; sc.mech = mech || { moving: [], members: [], panel: null }; if (r.failCase) sc.viewCase = lv.cases.map(function (c) { return c.name; }).indexOf(r.failCase);
      if (mech) { sc.u = new Float64Array(r.model.nodes.length * 2); mech.vec.forEach(function (v, i) { sc.u[2 * i] = v[0]; sc.u[2 * i + 1] = v[1]; }); sc.exag = size(r.model) * 0.07; }
      finishDock(); play.userView = false;
      if (!mech || reduced()) { sc.factor = mech ? 1 : 0; endAnim(); return; }
      animate(1500, function (k) { sc.factor = Math.sin(k * Math.PI * 2.5); }, endAnim); return;
    }
    var mx = 0; r.cases.forEach(function (c) { c.results.forEach(function (q) { for (var i = 0; i < q.u.length; i++) mx = Math.max(mx, Math.abs(q.u[i])); }); });
    var ex = mx > 0 ? size(r.model) * 0.045 / mx : 0, mag = Math.pow(10, Math.max(0, Math.floor(Math.log(Math.max(ex, 1)) / Math.LN10) - 1)); t.exag = ex > 1 ? Math.round(ex / mag) * mag : ex > 0 ? 1 : 0; sc.exag = t.exag;
    if (reduced()) { finishDock(); endAnim(); return; }
    finishDock(); p.userView = false; playCase(0);
  }
  function size(model) { var a = 1e9, b = -1e9, c = 1e9, d = -1e9; model.nodes.forEach(function (n) { a = Math.min(a, n.x); b = Math.max(b, n.x); c = Math.min(c, n.y); d = Math.max(d, n.y); }); return Math.max(b - a, d - c); }
  function setResult(sc, t, ci, pi) {
    var q = t.r.cases[ci].results[pi], M = t.r.model; sc.viewCase = ci; sc.u = q.u; sc.N = q.N; sc.active = q.active; sc.x = q.x; sc.util = M.members.map(function (m, i) { return S.check(m.sec, m.L, q.N[i]).util; });
  }
  function playCase(ci) {
    var p = play, t = p.test, sc = t.scene, c = t.r.cases[ci], next = function () { if (ci + 1 < t.r.cases.length) playCase(ci + 1); else endAnim(); };
    function breakAt(i) { sc.broken = i; beep([[110, 0, 0.25, 'triangle'], [80, 0.08, 0.3, 'triangle']]); animate(450, function (k) { sc.breakT = k; }, endAnim); }
    if (c.results.length === 1) {
      setResult(sc, t, ci, 0); var u = c.results[0].util, stop = u > 1 + 1e-9 ? 1 / u : 1;
      animate(1100 * stop + 150, function (k) { sc.factor = stop * k; }, function () { if (stop < 1) breakAt(c.results[0].gov); else pause(250, next); }); return;
    }
    var bad = -1; c.results.forEach(function (q, i) { if (bad < 0 && q.util > 1 + 1e-9) bad = i; });
    var last = bad >= 0 ? bad : c.results.length - 1, xs = c.results.map(function (q) { return q.x; }), x0 = xs[0], x1 = xs[last], ms = Math.max(400, Math.min(4200, (xs[xs.length - 1] - x0) * 110) * (x1 - x0 + 0.5) / (xs[xs.length - 1] - x0 + 0.5));
    setResult(sc, t, ci, 0);
    animate(500, function (k) { sc.factor = k; }, function () {
      sc.factor = 1; var i = 0; animate(ms, function (k) { var x = x0 + (x1 - x0) * k; while (i < last && xs[i + 1] <= x + 1e-9) i++; setResult(sc, t, ci, i); }, function () { if (bad >= 0) breakAt(c.results[bad].gov); else next(); });
    });
  }
  function pause(ms, fn) { animate(ms, function () {}, fn); }
  function animate(ms, step, done) {
    var p = play, t = p.test, t0 = null;
    function f(now) { if (play !== p || p.test !== t) return; if (t.skip) { endAnim(); return; } if (t0 === null) t0 = now; var k = Math.min(1, (now - t0) / ms); step(k); paint(); if (k < 1) p.raf = requestAnimationFrame(f); else done(); }
    p.raf = requestAnimationFrame(f);
  }
  function list1(r) { return r.cases.length > 1 || r.cases[0].results.length > 1; }
  function worstView() {            // every member at its own worst case, deflection from the governing one
    var t = play.test, r = t.r, sc = t.scene, g = r.governing, e = r.env[g], d = r.limits.filter(function (q) { return !q.ok && q.c !== undefined; })[0], ci = r.strengthOk && d ? d.c : e.c, pi = r.strengthOk && d ? d.p : e.p;
    setResult(sc, t, ci, pi); sc.util = r.env.map(function (q) { return q.util; }); sc.N = r.env.map(function (q) { return q.N; }); sc.active = r.env.map(function (q, i) { return !r.model.members[i].sec.cable || q.N > 1e-6; });
    sc.broken = r.strengthOk ? -1 : g; sc.breakT = 1; sc.markNode = r.strengthOk && d ? d.node : -1; sc.envelope = list1(r); t.at = null;
  }
  function endAnim() {
    var p = play, t = p.test, r = t.r, sc = t.scene; if (!t.animating) return; t.animating = false; sc.animating = false; sc.factor = r.stage === 'solved' || r.mechanism ? 1 : 0; sc.breakT = 1;
    if (r.stage === 'solved') { worstView(); if (r.pass) record(r); }
    beep(r.pass ? [[523, 0, 0.15], [659, 0.12, 0.15], [784, 0.24, 0.3]] : [[196, 0, 0.2], [147, 0.15, 0.3]]);
    finishDock(); draw();
  }
  function record(r) {
    if (play.level.id === 'sandbox') return; var q = rec(play.level.id), first = !q.passed; q.passed = true; delete q.skipped;
    play.test.newBest = !q.best || r.cost < q.best.cost - 1e-6; play.test.first = first;
    if (play.test.newBest) q.best = { cost: r.cost, stars: r.stars, design: r.design }; else q.best.stars = Math.max(q.best.stars, r.stars);
    save();
  }
  function exitTest() { var p = play; cancelAnimationFrame(p.raf); p.test = null; p.userView = false; paintTop(); paintDock(); resize(); fit(); draw(); }
  function finishDock() { paintDock(); resize(); }

  var VERB = { tension: 'fails in tension', buckling: 'buckles', crushing: 'crushes', slack: 'goes slack' };
  function verb(m, mode) { return mode === 'tension' && m.sec.mat === 'concrete' ? 'cracks in tension' : VERB[mode]; }
  function memberText(m) { return secName(m.sec.id) + ', ' + n1(m.L) + ' m'; }
  function where(e) { var c = play.level.cases[e.c], q = play.test.r.cases[e.c].results[e.p]; return (play.level.cases.length > 1 ? c.name + (c.vehicle ? ', ' : '') : '') + (c.vehicle ? 'front axle at ' + n1(q.x) + ' m' : ''); }
  function paintResult() {
    var p = play, t = p.test, r = t.r, d = p.dock, lv = p.level, sb = lv.id === 'sandbox', body = h('div', { cls: 'scroll', style: 'min-height:0;flex:1 1 auto' });
    d.className = 'dock result'; d.style.cssText = 'display:flex;flex-direction:column';
    if (t.animating) { d.className = 'dock'; d.style.cssText = ''; add(d, [h('div', { cls: 'tip' }, h('span', {}, r.stage === 'solved' ? 'Loading to full value. Tap the drawing to skip ahead.' : 'Checking stability.')), legend()]); return; }
    var edit = h('button', { cls: 'line', on: exitTest }, 'Edit design'), last = lv.id === L.levels.length, acts = [edit];
    if (!sb) { var st = rec(lv.id); if ((r.pass || st.passed) && !last) acts.push(h('button', { cls: 'solid', on: function () { startLevel(lv.id + 1); } }, 'Next level')); else if (r.pass && last) acts.push(h('button', { cls: 'solid', on: function () { home(); save(); } }, 'All levels')); else if (!last) acts.push(h('button', { cls: 'line', on: skip }, 'Skip level')); }
    if (!r.pass) edit.className = 'solid';
    if (r.stage !== 'solved') {
      add(body, [h('h2', {}, r.stage === 'nonconvergent' ? 'No stable answer' : 'Unstable'), h('p', { cls: 'why' }, (r.stage === 'unstable' ? 'Some cables go slack under ' + r.failCase.toLowerCase() + ', and then the structure can move. ' : '') + (r.mechanism ? r.mechanism.text : r.stage === 'nonconvergent' ? 'The slack cables kept changing without settling. Change the cable layout and test again.' : ''))]);
      add(d, [body, h('div', { cls: 'acts' }, acts)]); return;
    }
    if (t.detail >= 0) {
      var m = r.model.members[t.detail], e = t.at ? (function () { var q = S.check(m.sec, m.L, t.scene.N[t.detail]); return { N: t.scene.N[t.detail], util: q.util, cap: q.cap, mode: q.mode }; })() : r.env[t.detail], slack = m.sec.cable && e.N <= 1e-6;
      add(body, [h('h2', {}, memberText(m), ibtn('close', 'Close member details', function () { t.detail = -1; t.scene.selMember = -1; paintDock(); draw(); })),
        h('table', { cls: 'num' }, [['Force', slack ? 'Slack, 0 kN' : kn(e.N) + (e.N >= 0 ? ' tension' : ' compression')], ['Capacity', slack ? 'No compression' : kn(e.cap)], ['Utilization', Math.round(e.util * 100) + '%'], ['Governing check', slack ? 'None' : { tension: 'Tension strength', buckling: 'Euler buckling', crushing: 'Compression strength' }[e.mode]], t.at || (lv.cases.length < 2 && !lv.cases[0].vehicle) ? null : ['Worst at', where(e)]].filter(Boolean).map(function (q) { return h('tr', {}, h('td', {}, q[0]), h('td', {}, q[1])); }))]);
    } else {
      var g = r.governing, ge = r.env[g], gm = r.model.members[g], fails = r.limits.filter(function (q) { return !q.ok; });
      var govText = 'Governing member: ' + memberText(gm) + ', ' + Math.round(ge.util * 100) + '% in ' + (ge.mode === 'crushing' ? 'compression' : ge.mode) + '.';
      var why = !r.strengthOk ? memberText(gm) + ', ' + verb(gm, ge.mode) + ': ' + kn(ge.N) + ' against a capacity of ' + kn(ge.cap) + '.' : fails.length ? 'Every member holds, but the design misses ' + (fails.length === 1 ? 'one limit. ' : fails.length + ' limits. ') + govText : govText;
      if (r.pass && !sb) { if (r.stars < 2) why += ' Two stars at ' + money(lv.stars[0]) + '.'; else if (r.stars < 3) why += ' Three stars at ' + money(lv.stars[1]) + '.'; }
      var rows = [['Strength', Math.round(r.util * 100) + '% of 100%', r.strengthOk]].concat(r.limits.map(function (q) { return [q.label, q.unit === 'zone' ? '' : q.unit === '$' ? money(q.value) + ' of ' + money(q.limit) : (q.id === 'members' ? q.value : n1(q.value)) + ' of ' + q.limit + ' ' + q.unit, q.ok]; }));
      if (sb) rows.push(['Cost', money(r.cost), true]);
      add(body, [h('h2', {}, r.pass ? 'Passed' : 'Failed', r.pass && !sb ? stars(r.stars, true) : null), h('p', { cls: 'why' }, why), h('table', { cls: 'num' }, rows.map(function (q) { return h('tr', {}, h('td', {}, q[0]), h('td', {}, q[1]), h('td', { cls: q[2] ? 'ok' : 'no' }, q[2] ? 'OK' : 'Fails')); })), scrub(), legend()]);
    }
    add(d, [body, h('div', { cls: 'acts' }, acts)]);
  }
  function legend() {
    var stops = [0, 0.5, 0.7, 0.85, 1].map(function (u) { return V.utilColour(T, u) + ' ' + u * 100 + '%'; }).join(','), g = function (a) { return h('span', { html: '<svg width="26" height="10" viewBox="-13 -5 26 10" fill="currentColor" aria-hidden="true">' + a + '</svg>' }); };
    return h('div', { cls: 'legend' }, h('span', {}, '0%', h('i', { cls: 'ramp', style: 'background:linear-gradient(90deg,' + stops + ')' }), '100%'), h('span', {}, g('<path d="M11 0L3-4v8zM-11 0L-3-4v8z"/>'), 'tension'), h('span', {}, g('<path d="M2 0l8-4v8zM-2 0l-8-4v8z"/>'), 'compression'));
  }
  function scrub() {
    var p = play, t = p.test, r = t.r, n = 0, list = []; r.cases.forEach(function (c, ci) { c.results.forEach(function (q, pi) { list.push([ci, pi]); }); }); n = list.length; if (n < 2) return null;
    var lab = h('span', { cls: 'num', style: 'min-width:112px' }, 'Worst of all'), inp = h('input', { type: 'range', min: 0, max: n, step: 1, value: t.at === null || t.at === undefined ? 0 : t.at + 1, 'aria-label': 'Load position' });
    function text() { var v = +inp.value; if (!v) return 'Worst of all'; var q = list[v - 1], x = r.cases[q[0]].results[q[1]].x; return x === null ? r.cases[q[0]].name : 'Front axle ' + n1(x) + ' m'; }
    lab.textContent = text();
    inp.addEventListener('input', function () { var v = +inp.value; if (!v) worstView(); else { var q = list[v - 1]; t.scene.envelope = false; t.scene.broken = -1; t.scene.markNode = -1; setResult(t.scene, t, q[0], q[1]); t.at = v - 1; } lab.textContent = text(); draw(); });
    return h('div', { cls: 'scrub' }, lab, inp);
  }
  function tapResult(px, py) {
    var t = play.test, sc = t.scene, v = play.view, f = sc.exag * sc.factor; if (t.r.stage !== 'solved') return;
    function P(i) { var n = sc.model.nodes[i]; return [v.x(n.x + sc.u[2 * i] * f), v.y(n.y + sc.u[2 * i + 1] * f)]; }
    var hit = hitMember(px, py, sc.model.members.map(function (m) { var a = P(m.a), b = P(m.b); return [a[0], a[1], b[0], b[1]]; }));
    t.detail = hit ? hit.i : -1; sc.selMember = t.detail; paintDock(); draw();
  }

  // ---------- Start ----------
  ['gesturestart', 'gesturechange', 'gestureend'].forEach(function (n) { document.addEventListener(n, function (e) { e.preventDefault(); }, { passive: false }); });
  document.addEventListener('touchmove', function (e) { if (e.touches.length > 1 || !e.target.closest('.scroll, .picker, input, textarea')) e.preventDefault(); }, { passive: false });
  document.addEventListener('dblclick', function (e) { e.preventDefault(); }, { passive: false });
  document.addEventListener('contextmenu', function (e) { if (!e.target.closest('textarea')) e.preventDefault(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeSheet(); if (play && !play.test && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); } });
  media.addEventListener('change', function () { applyTheme(); if (play) { paintDock(); draw(); } else home(); });
  window.addEventListener('pagehide', function () { if (state) Store.save(state, true); Store.release(); });
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden' && state) Store.save(state, true); });
  var resizeT; window.addEventListener('resize', function () { clearTimeout(resizeT); resizeT = setTimeout(function () { if (play) resize(); }, 60); });

  Store.load().then(function (s) {
    state = s; applyTheme();
    Off.onChange(function () { offlineEls.forEach(paintOffline); });
    var hadUpdate = false; Off.onChange(function (st) { if (st.update && !hadUpdate) { hadUpdate = true; if (!play) home(); } });
    if (s.last === 'sandbox') startSandbox(); else if (typeof s.last === 'number' && L.levels[s.last - 1] && open(s.last)) startLevel(s.last); else home();
    Off.start();
  });

  window.LoadPath = { get state() { return state; }, get play() { return play; }, get frames() { return frames; }, version: VERSION };
})();
