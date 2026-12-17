/* Load Path: saving. Every change is written to localStorage at once and mirrored
 * to IndexedDB. On start the newest valid copy wins, so one damaged copy is not fatal.
 * Game updates never touch these records. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./solver.js'));
  else root.LPStore = factory(root.LPSolver);
})(typeof self !== 'undefined' ? self : this, function (S) {
  'use strict';
  var KEY = 'loadpath.save', DB = 'loadpath', SCHEMA = 1;

  function blank() {
    return { schema: SCHEMA, rev: 0, settings: { theme: 'auto', motion: 'auto', sound: false }, levels: {}, sandbox: { cfg: null, design: null }, last: null };
  }

  function cleanDesign(d) {
    if (!d || !Array.isArray(d.m)) return null;
    function num(v) { return typeof v === 'number' && isFinite(v) && Math.abs(v) <= 500; }
    var m = d.m.filter(function (a) { return Array.isArray(a) && num(a[0]) && num(a[1]) && num(a[2]) && num(a[3]) && S.SECTIONS.hasOwnProperty(a[4]); }).slice(0, 600).map(function (a) { return a.slice(0, 5); });
    var p = (Array.isArray(d.p) ? d.p : []).filter(function (a) { return Array.isArray(a) && num(a[0]) && num(a[1]); }).slice(0, 300).map(function (a) { return a.slice(0, 2); });
    return { m: m, p: p };
  }

  // Accept any older or partly damaged record and return a usable state, or null.
  function clean(o) {
    if (!o || typeof o !== 'object' || typeof o.schema !== 'number') return null;
    var s = blank(), k;
    s.rev = typeof o.rev === 'number' && isFinite(o.rev) ? o.rev : 0;
    var st = o.settings || {};
    if (['auto', 'light', 'dark'].indexOf(st.theme) >= 0) s.settings.theme = st.theme;
    if (['auto', 'reduce', 'full'].indexOf(st.motion) >= 0) s.settings.motion = st.motion;
    s.settings.sound = st.sound === true;
    for (k in (o.levels || {})) {
      if (!/^\d{1,3}$/.test(k)) continue;
      var l = o.levels[k] || {}, n = {};
      ['passed', 'skipped', 'seen'].forEach(function (f) { if (l[f]) n[f] = true; });
      var d = cleanDesign(l.design); if (d) n.design = d;
      if (l.best && typeof l.best.cost === 'number' && isFinite(l.best.cost)) {
        n.best = { cost: l.best.cost, stars: Math.max(1, Math.min(3, l.best.stars | 0)) };
        var b = cleanDesign(l.best.design); if (b) n.best.design = b;
      }
      s.levels[k] = n;
    }
    if (o.sandbox) { s.sandbox.cfg = o.sandbox.cfg && typeof o.sandbox.cfg === 'object' ? o.sandbox.cfg : null; s.sandbox.design = cleanDesign(o.sandbox.design); }
    if (typeof o.last === 'number' || o.last === 'sandbox') s.last = o.last;
    return s;
  }

  // ----- IndexedDB mirror -----
  var dbp = null;
  function openDb() {
    if (dbp) return dbp;
    dbp = new Promise(function (ok, no) {
      var r = indexedDB.open(DB, 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('kv'); };
      r.onsuccess = function () { var db = r.result; db.onclose = function () { dbp = null; }; db.onversionchange = function () { db.close(); dbp = null; }; ok(db); };
      r.onerror = function () { no(r.error); };
    });
    dbp.catch(function () { dbp = null; });
    return dbp;
  }
  function idbGet() {
    return openDb().then(function (db) { return new Promise(function (ok, no) {
      var q = db.transaction('kv').objectStore('kv').get(KEY); q.onsuccess = function () { ok(q.result); }; q.onerror = function () { no(q.error); }; }); });
  }
  function idbPut(text) {
    return openDb().then(function (db) { return new Promise(function (ok, no) {
      var t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(text, KEY); t.oncomplete = ok; t.onerror = t.onabort = function () { no(t.error); }; }); });
  }
  function release() { if (dbp) { dbp.then(function (db) { db.close(); }, function () {}); dbp = null; } }
  function parse(text) { try { return clean(JSON.parse(text)); } catch (e) { return null; } }

  function load() {
    var a = null;
    try { a = parse(localStorage.getItem(KEY)); } catch (e) { /* storage blocked */ }
    var slow = new Promise(function (ok) { setTimeout(function () { ok(null); }, 1500); });
    var b = new Promise(function (ok) { try { idbGet().then(function (t) { ok(t ? parse(t) : null); }, function () { ok(null); }); } catch (e) { ok(null); } });
    return Promise.race([b, slow]).then(function (b) {
      if (a && b) return b.rev > a.rev ? b : a;
      return a || b || blank();
    });
  }

  // Returns a promise of {local, idb}: which copies were written.
  // quick = true writes only the immediate copy. Used while the page is being closed, when
  // a database write could be frozen half-way and block the next launch.
  function save(state, quick) {
    state.rev = (state.rev || 0) + 1;
    var text = JSON.stringify(state), local = false;
    try { localStorage.setItem(KEY, text); local = true; } catch (e) { /* full or blocked */ }
    if (quick) return Promise.resolve({ local: local, idb: false });
    var p; try { p = idbPut(text).then(function () { return true; }, function () { dbp = null; return false; }); } catch (e) { p = Promise.resolve(false); }
    return p.then(function (i) { return { local: local, idb: i }; });
  }

  // ----- Text codes -----
  function crc32(s) {
    var c = -1;
    for (var i = 0; i < s.length; i++) { c ^= s.charCodeAt(i); for (var k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xEDB88320 : c >>> 1; }
    return ('0000000' + ((c ^ -1) >>> 0).toString(16)).slice(-8);
  }
  function pack(d) { return d ? d.m.map(function (m) { return m.join(','); }).join(';') + '|' + d.p.map(function (p) { return p.join(','); }).join(';') : null; }
  function unpack(t) {
    if (typeof t !== 'string') return null;
    var q = t.split('|');
    return { m: q[0] ? q[0].split(';').map(function (s) { var a = s.split(','); return [+a[0], +a[1], +a[2], +a[3], a[4]]; }) : [], p: q[1] ? q[1].split(';').map(function (s) { return s.split(',').map(Number); }) : [] };
  }
  function walk(state, f) {
    var o = JSON.parse(JSON.stringify(state)), k;
    for (k in o.levels) { if (o.levels[k].design) o.levels[k].design = f(o.levels[k].design); if (o.levels[k].best && o.levels[k].best.design) o.levels[k].best.design = f(o.levels[k].best.design); }
    if (o.sandbox && o.sandbox.design) o.sandbox.design = f(o.sandbox.design);
    return o;
  }
  function toCode(state) {
    var b = btoa(JSON.stringify(walk(state, pack))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return 'LP1.' + b + '.' + crc32(b);
  }
  function fromCode(code) {
    var t = String(code).replace(/\s+/g, ''), m = /^LP1\.([A-Za-z0-9_-]+)\.([0-9a-f]{8})$/.exec(t);
    if (!t) return { error: 'Paste a progress code first.' };
    if (!m) return { error: 'This is not a complete progress code. It should start with LP1 and have no missing text.' };
    if (crc32(m[1]) !== m[2]) return { error: 'This code is damaged or incomplete. Copy the whole code again.' };
    try {
      var s = clean(walk(JSON.parse(atob(m[1].replace(/-/g, '+').replace(/_/g, '/'))), unpack));
      return s ? { state: s } : { error: 'This code holds no progress.' };
    } catch (e) { return { error: 'This code could not be read.' }; }
  }

  return { KEY: KEY, SCHEMA: SCHEMA, blank: blank, clean: clean, load: load, save: save, release: release, toCode: toCode, fromCode: fromCode };
});
