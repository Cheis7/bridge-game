/* Load Path: offline status and updates. Talks to sw.js; makes no requests of its own. */
(function (root) {
  'use strict';
  var status = { state: 'checking', text: 'Checking offline files', files: 0, total: 0 }, listeners = [], reg = null, reloading = false;
  function standalone() { return navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches); }
  function set(state, text, extra) {
    status = Object.assign({ state: state, text: text, files: status.files, total: status.total, update: status.update, version: status.version }, extra || {});
    listeners.forEach(function (f) { f(status); });
  }
  function ask(worker, msg, ms) {
    return new Promise(function (ok, no) {
      var ch = new MessageChannel(), t = setTimeout(function () { no(new Error('timeout')); }, ms || 15000);
      ch.port1.onmessage = function (e) { clearTimeout(t); ok(e.data); };
      worker.postMessage(msg, [ch.port2]);
    });
  }
  // "Offline ready" is shown only when the active worker has re-read every file from
  // its cache and each one matches its expected SHA-256 fingerprint.
  function verify() {
    if (!reg || !reg.active) return Promise.resolve(false);
    return ask(reg.active, { type: 'verify' }).then(function (r) {
      if (r.ok) { set('ready', 'Offline ready', { files: r.good, total: r.total, version: r.version }); return true; }
      set('failed', 'Not ready offline: ' + (r.total - r.good) + ' of ' + r.total + ' files missing', { files: r.good, total: r.total, version: r.version });
      return false;
    }, function () { set('failed', 'Could not check the offline files'); return false; });
  }
  function watch(w) {
    if (!w) return;
    function check() {
      // A first install also passes through "installed", so wait and see whether it is really held back.
      if (w.state === 'installed') setTimeout(function () { if (reg.waiting && reg.active) set(status.state, status.text, { update: true }); }, 400);
      if (w.state === 'activated') verify();
      if (w.state === 'redundant' && !reg.active && status.state !== 'failed') set('failed', 'Download did not finish. Check your connection, then try again');
    }
    w.addEventListener('statechange', check); check();
  }
  var listening = false;
  function start() {
    if (!('serviceWorker' in navigator)) { set('unsupported', 'Offline play is not available in this browser or address'); return; }
    if (!listening) { listening = true;
    navigator.serviceWorker.addEventListener('message', function (e) {
      var d = e.data || {};
      if (d.type === 'progress' && status.state !== 'ready') set('installing', 'Saving files for offline play: ' + d.done + ' of ' + d.total, { files: d.done, total: d.total });
      if (d.type === 'error' && status.state !== 'ready') set('failed', 'Could not save ' + d.file + '. ' + d.why);
    });
    navigator.serviceWorker.addEventListener('controllerchange', function () { if (reloading) location.reload(); });
    }
    navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' }).then(function (r) {
      reg = r;
      r.addEventListener('updatefound', function () { watch(r.installing); });
      if (r.waiting && r.active) set(status.state, status.text, { update: true });
      if (r.installing) watch(r.installing);
      if (r.active) verify(); else if (status.state === 'checking') set('installing', 'Saving files for offline play');
    }, function () {
      // With no connection, registration can fail although the installed worker still runs.
      navigator.serviceWorker.getRegistration('./').then(function (r) { reg = r || null; if (reg && reg.active) verify(); else set('failed', 'Offline files are not saved yet. Open the game once with a connection'); });
    });
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().then(function (p) { api.persisted = p; set(status.state, status.text); }, function () {});
  }
  function retry() {          // user-initiated: the only explicit use of the network
    set('installing', 'Saving files for offline play');
    if (reg && reg.active) return ask(reg.active, { type: 'repair' }, 60000).then(verify, verify);
    start(); return Promise.resolve();
  }
  function checkUpdate() {    // user-initiated
    if (!reg) return Promise.resolve('none');
    return reg.update().then(function (r) {
      if (r.waiting) { set(status.state, status.text, { update: true }); return 'ready'; }
      return r.installing ? 'downloading' : 'none';
    }, function () { return 'offline'; });
  }
  function applyUpdate() { if (reg && reg.waiting) { reloading = true; reg.waiting.postMessage({ type: 'activate' }); } }
  var api = root.LPOffline = { start: start, verify: verify, retry: retry, checkUpdate: checkUpdate, applyUpdate: applyUpdate, standalone: standalone, persisted: null,
    get status() { return status; }, onChange: function (f) { listeners.push(f); f(status); } };
})(self);
