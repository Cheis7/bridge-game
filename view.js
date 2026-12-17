/* Load Path: drawing. Pure functions that paint one frame; nothing here runs on its own. */
(function (root) {
  'use strict';
  var S = root.LPSolver;

  var THEMES = {
    light: { paper: '#f4f7f8', sheet: '#ffffff', ink: '#18242d', mid: '#5b6b76', soft: '#a9b6be', grid: '#d5dee3', ground: '#dfe6ea', hatch: '#b4c0c8', water: '#8fa9b8',
      steel: '#18242d', timber: '#18242d', cable: '#3d4c57', concrete: '#9aa7b0', load: '#5b6b76', zone: '#8794a0', select: '#18242d',
      low: [38, 121, 143], midc: [201, 138, 4], high: [200, 38, 38], warn: '#b45309', bad: '#c82626', good: '#1c7a4d' },
    dark: { paper: '#101a22', sheet: '#18252f', ink: '#e6edf1', mid: '#9db0bc', soft: '#546873', grid: '#233540', ground: '#1c2b36', hatch: '#3d515e', water: '#4b6c80',
      steel: '#e6edf1', timber: '#e6edf1', cable: '#b7c6cf', concrete: '#6f828e', load: '#9db0bc', zone: '#71848f', select: '#e6edf1',
      low: [79, 172, 196], midc: [235, 179, 44], high: [248, 100, 92], warn: '#f0a94a', bad: '#f8645c', good: '#5cc592' }
  };
  var FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif';
  var WIDTH = { T1: 5, T2: 7.5, T3: 11, S1: 2.6, S2: 4.4, S3: 7, K1: 1.3, K2: 2.4, C1: 8, C2: 12 };

  function mix(a, b, t) { return a.map(function (v, i) { return Math.round(v + (b[i] - v) * t); }); }
  function utilColour(T, u) {
    var c = u <= 0.5 ? T.low : u <= 0.85 ? mix(T.low, T.midc, (u - 0.5) / 0.35) : u <= 1 ? mix(T.midc, T.high, (u - 0.85) / 0.15) : T.high;
    return 'rgb(' + c.join(',') + ')';
  }

  function View() { this.s = 30; this.cx = 0; this.cy = 0; this.w = 100; this.h = 100; }
  View.prototype.x = function (x) { return this.w / 2 + (x - this.cx) * this.s; };
  View.prototype.y = function (y) { return this.h / 2 - (y - this.cy) * this.s; };
  View.prototype.ix = function (px) { return (px - this.w / 2) / this.s + this.cx; };
  View.prototype.iy = function (py) { return (this.h / 2 - py) / this.s + this.cy; };
  View.prototype.fit = function (box, pad) {
    var w = box[2] - box[0], h = box[3] - box[1];
    this.s = Math.max(2, Math.min((this.w - pad.l - pad.r) / w, (this.h - pad.t - pad.b) / h));
    this.cx = (box[0] + box[2]) / 2 + (pad.r - pad.l) / 2 / this.s;
    this.cy = (box[1] + box[3]) / 2 + (pad.t - pad.b) / 2 / this.s;
  };

  function contentBox(level, design) {     // what "fit" frames
    var x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    function add(x, y) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    S.fixedPoints(level).forEach(function (p) { add(p[0], p[1]); });
    (design ? design.m : []).forEach(function (m) { add(m[0], m[1]); add(m[2], m[3]); });
    var g = level.grid, b = level.box, span = x1 - x0;
    y0 = Math.max(Math.min(b[1], y0), y0 - Math.max(2 * g, span * 0.18)); y1 = Math.min(Math.max(b[3], y1), y1 + Math.max(2 * g, span * 0.22));
    return [x0 - g * 0.6, y0, x1 + g * 0.6, y1];
  }

  function line(c, x1, y1, x2, y2) { c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); }
  function hatchRect(c, x, y, w, h, gap, colour) {
    c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip(); c.strokeStyle = colour; c.lineWidth = 1; c.beginPath();
    for (var i = Math.floor((x - h) / gap) * gap; i < x + w; i += gap) { c.moveTo(i, y + h); c.lineTo(i + h, y); }
    c.stroke(); c.restore();
  }
  function label(c, T, text, x, y, o) {
    o = o || {}; c.save(); c.setLineDash([]); c.font = (o.bold ? '600 ' : '') + (o.size || 12) + 'px ' + FONT; c.textAlign = o.align || 'center'; c.textBaseline = 'middle';
    if (o.halo !== false) { c.lineWidth = 4; c.lineJoin = 'round'; c.strokeStyle = o.back || T.paper; c.strokeText(text, x, y); }
    c.fillStyle = o.colour || T.mid; c.fillText(text, x, y); c.restore();
  }
  function arrow(c, x1, y1, x2, y2, head) {
    var dx = x2 - x1, dy = y2 - y1, L = Math.sqrt(dx * dx + dy * dy) || 1, ux = dx / L, uy = dy / L;
    line(c, x1, y1, x2 - ux * head * 0.6, y2 - uy * head * 0.6);
    c.beginPath(); c.moveTo(x2, y2); c.lineTo(x2 - ux * head - uy * head * 0.5, y2 - uy * head + ux * head * 0.5); c.lineTo(x2 - ux * head + uy * head * 0.5, y2 - uy * head - ux * head * 0.5); c.closePath(); c.fill();
  }

  function drawSite(c, v, T, level, o) {
    var g = level.grid, x0 = v.ix(0), x1 = v.ix(v.w), y0 = v.iy(v.h), y1 = v.iy(0), x, y, small = o.thumb;
    c.fillStyle = o.back || T.paper; c.fillRect(0, 0, v.w, v.h);
    var b = level.box;
    if (!small) {
      c.strokeStyle = T.grid; c.lineWidth = 1; c.beginPath();
      for (x = Math.max(b[0], Math.ceil(x0 / g) * g); x <= Math.min(b[2], x1); x += g) { c.moveTo(v.x(x), v.y(Math.max(b[1], y0))); c.lineTo(v.x(x), v.y(Math.min(b[3], y1))); }
      for (y = Math.max(b[1], Math.ceil(y0 / g) * g); y <= Math.min(b[3], y1); y += g) { c.moveTo(v.x(Math.max(b[0], x0)), v.y(y)); c.lineTo(v.x(Math.min(b[2], x1)), v.y(y)); }
      c.stroke();
    }
    if (level.water !== undefined) {
      c.strokeStyle = T.water; c.lineWidth = small ? 1 : 1.5;
      for (var k = 0; k < 2; k++) { var wy = v.y(level.water) + 8 + k * 7; if (!small || k === 0) { c.beginPath(); for (x = 0; x <= v.w; x += 6) { var q = wy + ((x / 6) % 2 ? 1.5 : -1.5); if (x) c.lineTo(x, q); else c.moveTo(x, q); } c.stroke(); } }
    }
    (level.ground || []).forEach(function (r) {
      var rx0 = Math.max(x0, r.x0 <= b[0] - 1 || r.x0 < -2 ? x0 : r.x0), rx1 = Math.min(x1, r.x1 >= b[2] ? x1 : r.x1), ry0 = r.y0 < b[1] ? y0 : r.y0;
      if (rx1 <= rx0) return;
      var X = v.x(rx0), Y = v.y(r.y1), W = (rx1 - rx0) * v.s, H = v.y(ry0) - Y;
      c.fillStyle = T.ground; c.fillRect(X, Y, W, H);
      if (!small) { hatchRect(c, X, Y, W, H, 12, T.hatch); }
      c.strokeStyle = T.mid; c.lineWidth = small ? 1 : 1.5; c.strokeRect(X, Y, W, H);
    });
    if (level.tunnel) { var t = level.tunnel, tx = v.x(t.x0), ty = v.y(t.y1), tw = (t.x1 - t.x0) * v.s, th = 3.4 * v.s; c.fillStyle = o.back || T.paper; c.fillRect(tx, ty, tw, th); c.strokeStyle = T.mid; c.strokeRect(tx, ty, tw, th); if (!small) label(c, T, 'Rail tunnel', tx + tw / 2, ty + Math.min(th / 2, 16), { size: 11 }); }
    ((level.limits || {}).zones || []).forEach(function (z) {
      var zx0 = Math.max(z.x0, x0 - 1), zx1 = Math.min(z.x1, x1 + 1), zy0 = Math.max(z.y0, y0 - 1), zy1 = Math.min(z.y1, y1 + 1);
      if (zx1 <= zx0 || zy1 <= zy0) return;
      var X = v.x(zx0), Y = v.y(zy1), W = (zx1 - zx0) * v.s, H = (zy1 - zy0) * v.s;
      c.save(); c.setLineDash([6, 4]); c.strokeStyle = T.zone; c.lineWidth = small ? 0.8 : 1.2; c.strokeRect(X, Y, W, H); c.restore();
      if (!small) { c.save(); c.globalAlpha = 0.35; hatchRect(c, X, Y, W, H, 18, T.zone); c.restore(); o.zoneLabels = (o.zoneLabels || []).concat([[z.label, X + W / 2, z.y0 < 0 && z.y1 <= 0 ? Y + Math.min(H / 2, 26) : Y + H / 2]]); }
    });
    (level.lines || []).forEach(function (l) {     // where the deck or floor must go
      c.save(); c.strokeStyle = T.soft; c.lineWidth = small ? 1 : 1.2; c.setLineDash(small ? [3, 2] : [10, 4, 2, 4]); line(c, v.x(l.x0), v.y(l.y) , v.x(l.x1), v.y(l.y)); c.restore();
    });
  }

  function wallSide(level, s) {
    var r = (level.ground || []), i, q;
    for (i = 0; i < r.length; i++) { q = r[i]; if (s.y === q.y1 && s.x >= q.x0 && s.x <= q.x1) return 'up'; }
    for (i = 0; i < r.length; i++) { q = r[i]; if (s.y >= q.y0 && s.y < q.y1) { if (s.x === q.x1) return 'right'; if (s.x === q.x0) return 'left'; } }
    return 'up';
  }
  function drawSupport(c, v, T, level, s, small) {
    var X = v.x(s.x), Y = v.y(s.y), k = small ? 4 : Math.max(8, Math.min(13, v.s * 0.4)), a = { up: 0, right: Math.PI / 2, left: -Math.PI / 2 }[wallSide(level, s)];
    c.save(); c.translate(X, Y); c.rotate(a); c.lineWidth = small ? 1 : 1.6; c.strokeStyle = T.ink; c.fillStyle = T.sheet;
    c.beginPath(); c.moveTo(0, 0); c.lineTo(-k * 0.75, k * 1.15); c.lineTo(k * 0.75, k * 1.15); c.closePath(); c.fill(); c.stroke();
    if (s.type === 'roller') { if (!small) { [-0.45, 0.45].forEach(function (q) { c.beginPath(); c.arc(q * k, k * 1.15 + 2.8, 2.6, 0, 7); c.fill(); c.stroke(); }); line(c, -k, k * 1.15 + 6.4, k, k * 1.15 + 6.4); } }
    else if (!small) line(c, -k, k * 1.15, k, k * 1.15);
    c.restore();
  }

  function strokeMember(c, T, sec, x1, y1, x2, y2, zoom, back, colour, w) {
    var s = S.SECTIONS[sec]; w = (w || WIDTH[sec]) * zoom; c.lineCap = 'round';
    c.strokeStyle = colour || T[s.mat]; c.lineWidth = w; line(c, x1, y1, x2, y2);
    if (!colour && s.mat === 'timber') { c.strokeStyle = back; c.lineWidth = Math.max(1, w - 2.6); line(c, x1, y1, x2, y2); }
    if (!colour && s.mat === 'concrete') { c.strokeStyle = back; c.lineWidth = 1; c.setLineDash([1, 5]); line(c, x1, y1, x2, y2); c.setLineDash([]); }
  }
  function zoomOf(v) { return Math.max(0.55, Math.min(1.5, v.s / 26)); }

  function loadsOf(level, ci) { return level.cases[Math.min(ci || 0, level.cases.length - 1)]; }

  // Loads. pos maps a joint coordinate to its drawn place (deflected or not).
  function drawLoads(c, v, T, level, ci, o) {
    var q = loadsOf(level, ci), at = o.at || function (x, y) { return [v.x(x), v.y(y)]; }, f = o.factor === undefined ? 1 : o.factor;
    if (f <= 0) return;
    c.strokeStyle = T.load; c.fillStyle = T.load; c.lineWidth = 1.2;
    (q.lines || []).forEach(function (l) {
      var ln = level.lines[l[0]], a = l[2] === undefined ? ln.x0 : l[2], b = l[3] === undefined ? ln.x1 : l[3], up = l[1] < 0, n = Math.max(3, Math.min(14, Math.round((b - a) * v.s / 26)));
      var y = v.y(ln.y), h = 18 * f, off = 8, sgn = up ? 1 : -1;
      for (var i = 0; i <= n; i++) { var x = v.x(a + (b - a) * i / n); arrow(c, x, y + sgn * (off + h), x, y + sgn * off, 5); }
      line(c, v.x(a), y + sgn * (off + h), v.x(b), y + sgn * (off + h));
      if (!o.quiet) label(c, T, Math.abs(l[1]) + ' kN/m' + (up ? ' up' : ''), v.x(a + (b - a) * (level.lines.length > 1 ? 0.75 : 0.5)), y + sgn * (off + h + 10), { size: 11 });
    });
    (q.joints || []).forEach(function (j) {
      var p = at(j[0], j[1]), L = 30 * f, fx = j[2], fy = j[3];
      c.lineWidth = 2;
      if (fy) { var d = fy < 0 ? 1 : -1; arrow(c, p[0], p[1] + d * 10, p[0], p[1] + d * (12 + L), 8); if (!o.quiet) label(c, T, Math.abs(fy) + ' kN', p[0], p[1] + d * (24 + L), { size: 12, bold: true }); }
      if (fx) { var e = fx > 0 ? -1 : 1; arrow(c, p[0] + e * (10 + L), p[1], p[0] + e * 8, p[1], 8); if (!o.quiet) label(c, T, Math.abs(fx) + ' kN', Math.max(24, Math.min(v.w - 24, p[0] + e * (14 + L / 2))), p[1] - 12, { size: 12, bold: true }); }
      c.lineWidth = 1.2; c.strokeStyle = T.load; c.fillStyle = T.load;
    });
    if (q.vehicle && o.info) {
      var ax = q.vehicle.axles, gaps = []; for (var i = 1; i < ax.length; i++) gaps.push(ax[i][0] - ax[i - 1][0]);
      var same = ax.every(function (a) { return a[1] === ax[0][1]; });
      label(c, T, q.vehicle.name.charAt(0).toUpperCase() + q.vehicle.name.slice(1) + ' axles, front first: ' + (same ? ax.length + ' of ' + ax[0][1] : ax.map(function (a) { return a[1]; }).join(', ')) + ' kN', o.info, 18, { size: 12, align: 'left' });
      label(c, T, 'Axle spacing: ' + gaps.join(', ') + ' m', o.info, 34, { size: 12, align: 'left' });
    }
    if (q.vehicle && !o.noVehicle) drawVehicle(c, v, T, level, q.vehicle, o.x === undefined || o.x === null ? null : o.x, o.deckY, o.quiet);
  }

  function drawVehicle(c, v, T, level, veh, front, deckY, quiet) {
    var l = level.lines[veh.line], len = veh.axles[veh.axles.length - 1][0], parked = front === null;
    if (parked) front = l.x0 - 0.8;
    var s = v.s, r = Math.max(2.5, Math.min(0.45 * s, 9)), yy = function (x) { return (deckY && x >= l.x0 && x <= l.x1 ? deckY(x) : v.y(l.y)) - 3 - r; };
    if (v.x(front) < -10 || v.x(front - len) > v.w + 10) return;
    c.save(); c.strokeStyle = T.ink; c.fillStyle = T.sheet; c.lineWidth = 1.5;
    var xf = v.x(front), xr = v.x(front - len), ya = yy(front), yb = yy(front - len), h = Math.max(9, Math.min(1.9 * s, 34));
    c.save(); c.translate(xr, yb); c.rotate(Math.atan2(ya - yb, xf - xr)); var W = Math.sqrt((xf - xr) * (xf - xr) + (ya - yb) * (ya - yb)), e = r * 1.4;
    c.beginPath();
    if (veh.name === 'train') { var half = (W - 2 * e) / 2; c.rect(-e, -h - r * 0.3, half + 2 * e - 2, h); c.rect(half + 2 * e - e + 2, -h - r * 0.3, W - half - e + e - 2, h); }
    else { var cab = Math.min(W * 0.25, 2 * s); c.rect(-e, -h - r * 0.3, W - cab, h); c.moveTo(W - cab - e + 3, -r * 0.3); c.lineTo(W - cab - e + 3, -h * 0.8); c.lineTo(W + e - cab * 0.3, -h * 0.8); c.lineTo(W + e, -h * 0.4); c.lineTo(W + e, -r * 0.3); c.closePath(); }
    c.fill(); c.stroke(); c.restore();
    veh.axles.forEach(function (a) { c.beginPath(); c.arc(v.x(front - a[0]), yy(front - a[0]), r, 0, 7); c.fill(); c.stroke(); });
    c.restore();
    if (!quiet && !parked) { var tot = 0; veh.axles.forEach(function (a) { tot += a[1]; }); label(c, T, tot + ' kN', (xf + xr) / 2, Math.min(ya, yb) - h - 12, { size: 11 }); }
  }

  function drawJoint(c, v, T, x, y, kind, sel) {
    var r = kind === 'fixed' ? 5 : 4; r *= Math.max(0.75, Math.min(1.15, v.s / 26));
    c.lineWidth = sel ? 3 : 1.6; c.strokeStyle = T.ink; c.fillStyle = kind === 'fixed' ? T.ink : T.sheet;
    c.beginPath(); c.arc(x, y, sel ? r + 2 : r, 0, 7); c.fill(); c.stroke();
  }

  // Small symbol that sits on a member: arrows pulling apart (tension) or pushing in (compression).
  function forceMark(c, x, y, ang, tension, colour, back) {
    c.save(); c.translate(x, y); c.rotate(ang); c.fillStyle = back; c.fillRect(-12, -5, 24, 10); c.fillStyle = colour;
    [-1, 1].forEach(function (d) { var tip = tension ? 11 : 2, tail = tension ? 3 : 10; c.beginPath(); c.moveTo(d * tip, 0); c.lineTo(d * tail, -4.2); c.lineTo(d * tail, 4.2); c.closePath(); c.fill(); });
    c.restore();
  }

  function dimension(c, v, T, level) {       // overall span, drawn like a dimension line
    var xs = S.fixedPoints(level).map(function (p) { return p[0]; }), a = Math.min.apply(null, xs), b = Math.max.apply(null, xs);
    if (b <= a) return;
    var y = v.h - 14; c.strokeStyle = T.mid; c.lineWidth = 1; line(c, v.x(a), y, v.x(b), y);
    [a, b].forEach(function (q) { line(c, v.x(q), y - 6, v.x(q), y + 6); c.lineWidth = 2; line(c, v.x(q) - 4, y + 4, v.x(q) + 4, y - 4); c.lineWidth = 1; });
    label(c, T, (b - a) + ' m', (v.x(a) + v.x(b)) / 2, y, { size: 12 });
  }

  // ---------- Scenes ----------
  function buildScene(c, v, T, st) {
    var level = st.level, o = {}, z = zoomOf(v);
    drawSite(c, v, T, level, o);
    level.supports.forEach(function (s) { drawSupport(c, v, T, level, s); });
    if (!st.lens) dimension(c, v, T, level);
    if (level.weak) label(c, T, 'Weak footing', v.x(level.weak.x), v.y(level.weak.y) + 30, { size: 11 });
    (o.zoneLabels || []).forEach(function (l) { label(c, T, 'Keep clear: ' + l[0].replace(/^the /, ''), Math.max(70, Math.min(v.w - 70, l[1])), l[2], { size: 11 }); });
    st.design.m.forEach(function (m, i) {
      var x1 = v.x(m[0]), y1 = v.y(m[1]), x2 = v.x(m[2]), y2 = v.y(m[3]);
      if (st.selMember === i) { c.lineCap = 'round'; c.strokeStyle = T.soft; c.lineWidth = WIDTH[m[4]] * z + 12; line(c, x1, y1, x2, y2); }
      if (st.flag && st.flag.members && st.flag.members.indexOf(i) >= 0) { c.lineCap = 'round'; c.globalAlpha = 0.35; c.strokeStyle = T.warn; c.lineWidth = WIDTH[m[4]] * z + 11; line(c, x1, y1, x2, y2); c.globalAlpha = 1; }
      strokeMember(c, T, m[4], x1, y1, x2, y2, z, T.sheet);
    });
    drawLoads(c, v, T, level, st.viewCase, { info: st.info });
    var seen = {}, fixed = {};
    S.fixedPoints(level).forEach(function (p) { fixed[S.key(p[0], p[1])] = 1; });
    function joint(x, y) { var k = S.key(x, y); if (seen[k]) return; seen[k] = 1; drawJoint(c, v, T, v.x(x), v.y(y), fixed[k] ? 'fixed' : 'free', st.selJoint && st.selJoint[0] === x && st.selJoint[1] === y); }
    S.fixedPoints(level).forEach(function (p) { joint(p[0], p[1]); });
    st.design.m.forEach(function (m) { joint(m[0], m[1]); joint(m[2], m[3]); });
    st.design.p.forEach(function (p) { joint(p[0], p[1]); });
    if (st.flag && st.flag.gap) { var g = st.flag.gap; c.strokeStyle = T.warn; c.lineWidth = 3; c.setLineDash([6, 5]); line(c, v.x(g.x0), v.y(g.y), v.x(g.x1), v.y(g.y)); c.setLineDash([]); }
    var d = st.drag;
    if (d && d.kind === 'draw') {
      var a = [v.x(d.x1), v.y(d.y1)], b = [v.x(d.x2), v.y(d.y2)];
      c.globalAlpha = 0.75; if (d.bad) c.setLineDash([8, 6]);
      strokeMember(c, T, d.sec, a[0], a[1], b[0], b[1], z, T.sheet, d.bad ? T.warn : null); c.setLineDash([]); c.globalAlpha = 1;
      drawJoint(c, v, T, b[0], b[1], 'free', true);
    }
    if (d && d.kind === 'move') drawJoint(c, v, T, v.x(d.x2), v.y(d.y2), 'free', true);
  }

  function magnifier(c, v, T, st, px, py, paint) {
    var R = 56, d = st.drag, x = px, y = py - 104;
    if (y < R + 6) { y = Math.max(R + 6, py - 30); x = px + (px < v.w / 2 ? 112 : -112); }
    x = Math.max(R + 4, Math.min(v.w - R - 4, x));
    var m = new View(); m.w = R * 2; m.h = R * 2; m.s = Math.max(v.s * 1.7, 34); m.cx = d.x2; m.cy = d.y2;
    c.save(); c.beginPath(); c.arc(x, y, R, 0, 7); c.clip(); c.translate(x - R, y - R); paint(c, m); 
    c.strokeStyle = T.ink; c.lineWidth = 1; line(c, R - 18, R, R - 8, R); line(c, R + 8, R, R + 18, R); line(c, R, R - 18, R, R - 8); line(c, R, R + 8, R, R + 18);
    c.restore(); c.strokeStyle = T.ink; c.lineWidth = 2; c.beginPath(); c.arc(x, y, R, 0, 7); c.stroke();
    if (d.text) {       // length and cost stay beside the magnifier, clear of the finger
      c.font = '600 13px ' + FONT; var w = c.measureText(d.text).width + 18, bx = Math.max(4, Math.min(v.w - w - 4, x - w / 2)), by = y + R + 5 + 22 < py - 8 ? y + R + 5 : Math.max(2, y - R - 27);
      c.fillStyle = d.bad ? T.warn : T.ink; c.beginPath(); if (c.roundRect) c.roundRect(bx, by, w, 22, 5); else c.rect(bx, by, w, 22); c.fill();
      c.fillStyle = T.paper; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(d.text, bx + w / 2, by + 11.5);
    }
  }

  // Test and result scene. r: {model, N, u, util[], mode[]}, plus factor, exaggeration and break state.
  function resultScene(c, v, T, st) {
    var level = st.level, model = st.model, f = st.factor, ex = st.exag * f, o = {}, z = zoomOf(v);
    drawSite(c, v, T, level, o);
    level.supports.forEach(function (s) { drawSupport(c, v, T, level, s); });
    function P(i) { var n = model.nodes[i]; return [v.x(n.x + (st.u ? st.u[2 * i] * ex : 0)), v.y(n.y + (st.u ? st.u[2 * i + 1] * ex : 0))]; }
    if (st.exag > 0 && st.u) { c.strokeStyle = T.soft; c.lineWidth = 1; c.setLineDash([3, 4]); model.members.forEach(function (m) { var a = model.nodes[m.a], b = model.nodes[m.b]; line(c, v.x(a.x), v.y(a.y), v.x(b.x), v.y(b.y)); }); c.setLineDash([]); }
    if (st.mech) {
      if (st.mech.panel) { c.globalAlpha = 0.22; c.fillStyle = T.warn; c.beginPath(); st.mech.panel.forEach(function (i, k) { var p = P(i); if (k) c.lineTo(p[0], p[1]); else c.moveTo(p[0], p[1]); }); c.closePath(); c.fill(); c.globalAlpha = 1; }
    }
    var deckY = null, q = loadsOf(level, st.viewCase);
    if (q.vehicle) deckY = function (x) {
      var ss = S.segments(model, q.vehicle.line);
      for (var i = 0; i < ss.length; i++) if (x >= ss[i].x0 - 1e-9 && x <= ss[i].x1 + 1e-9) { var a = P(ss[i].a), b = P(ss[i].b), t = (x - ss[i].x0) / (ss[i].x1 - ss[i].x0); return a[1] + (b[1] - a[1]) * t; }
      return v.y(level.lines[q.vehicle.line].y);
    };
    if (!st.mech && !st.envelope) drawLoads(c, v, T, level, st.viewCase, { factor: f, x: st.x, deckY: deckY, at: function (x, y) { var i = model.index[S.key(x, y)]; return i === undefined ? [v.x(x), v.y(y)] : P(i); }, quiet: st.animating });
    var marks = [], tags = [];
    model.members.forEach(function (m, i) {
      var a = P(m.a), b = P(m.b), u = st.util ? st.util[i] * f : 0, N = st.N ? st.N[i] : 0, slack = st.active && !st.active[i];
      var col = st.mech ? (st.mech.members.indexOf(i) >= 0 ? T.warn : T.soft) : slack ? T.soft : utilColour(T, u), w = st.mech ? 4 : slack ? 1.5 : 2.4 + 7 * Math.min(u, 1.2);
      if (st.selMember === i) { c.lineCap = 'round'; c.strokeStyle = T.soft; c.globalAlpha = 0.6; c.lineWidth = w + 14; line(c, a[0], a[1], b[0], b[1]); c.globalAlpha = 1; }
      if (slack) c.setLineDash([5, 5]);
      c.lineCap = 'round';
      if (st.broken === i) {
        var g = 0.07 + 0.09 * st.breakT, drop = 16 * st.breakT, mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
        c.strokeStyle = T.high ? 'rgb(' + T.high.join(',') + ')' : T.bad; c.lineWidth = w;
        line(c, a[0], a[1], a[0] + (b[0] - a[0]) * (0.5 - g), a[1] + (b[1] - a[1]) * (0.5 - g) + drop);
        line(c, b[0], b[1], b[0] + (a[0] - b[0]) * (0.5 - g), b[1] + (a[1] - b[1]) * (0.5 - g) + drop);
        marks.push([mx, my, i]); return;
      }
      c.strokeStyle = col; c.lineWidth = w; line(c, a[0], a[1], b[0], b[1]);
      // Compression members carry a light centre line, tension members are solid.
      if (!st.mech && !slack && N < -1e-6 && w > 2.5) { c.strokeStyle = T.paper; c.lineWidth = Math.max(0.9, w * 0.32); c.lineCap = 'butt'; line(c, a[0], a[1], b[0], b[1]); }
      c.setLineDash([]);
      var L = Math.sqrt((b[0] - a[0]) * (b[0] - a[0]) + (b[1] - a[1]) * (b[1] - a[1]));
      if (!st.mech && st.util && !slack && L > 52 && u > 0.02) {
        var ang = Math.atan2(b[1] - a[1], b[0] - a[0]); if (ang > Math.PI / 2) ang -= Math.PI; if (ang <= -Math.PI / 2) ang += Math.PI;
        forceMark(c, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, ang, N > 0, col, T.paper);
        if (L > 64) tags.push({ u: u, x: (a[0] + b[0]) / 2 + Math.sin(ang) * 14, y: (a[1] + b[1]) / 2 - Math.cos(ang) * 13 });
      }
    });
    model.nodes.forEach(function (n, i) {
      var p = P(i), hot = st.mech && st.mech.moving.indexOf(i) >= 0;
      if (hot) { c.globalAlpha = 0.3; c.fillStyle = T.warn; c.beginPath(); c.arc(p[0], p[1], 13, 0, 7); c.fill(); c.globalAlpha = 1; }
      drawJoint(c, v, T, p[0], p[1], n.support ? 'fixed' : 'free', st.markNode === i);
    });
    marks.forEach(function (m) { c.strokeStyle = T.bad; c.lineWidth = 3; c.lineCap = 'round'; line(c, m[0] - 8, m[1] - 8, m[0] + 8, m[1] + 8); line(c, m[0] - 8, m[1] + 8, m[0] + 8, m[1] - 8); });
    var note = st.mech ? 'Movement exaggerated, not to scale' : st.exag > 0 ? 'Deflection drawn ' + Math.round(st.exag) + ' times larger, not to scale' : '';
    // Percent labels, largest first, skipping any that would overlap one already placed.
    var placed = []; tags.sort(function (p, q) { return q.u - p.u; }).forEach(function (t) {
      if (placed.some(function (q) { return Math.abs(q.x - t.x) < 34 && Math.abs(q.y - t.y) < 15; })) return;
      placed.push(t); label(c, T, Math.round(t.u * 100) + '%', t.x, t.y, { size: 11, colour: T.ink, bold: true });
    });
    if (note) label(c, T, note, v.w / 2, v.h - 12, { size: 11 });
  }

  function thumb(canvas, T, level, design, dpr) {
    var w = canvas.clientWidth || 96, h = canvas.clientHeight || 56, c = canvas.getContext('2d'), v = new View(); canvas.width = w * dpr; canvas.height = h * dpr; c.setTransform(dpr, 0, 0, dpr, 0, 0);
    v.w = w; v.h = h; v.fit(contentBox(level, design), { l: 6, r: 6, t: 5, b: 5 });
    drawSite(c, v, T, level, { thumb: true, back: T.paper });
    level.supports.forEach(function (s) { drawSupport(c, v, T, level, s, true); });
    c.lineCap = 'round'; c.strokeStyle = T.ink; c.lineWidth = 1.4;
    (design ? design.m : []).forEach(function (m) { c.lineWidth = m[4][1] === '1' ? 1.2 : 1.9; line(c, v.x(m[0]), v.y(m[1]), v.x(m[2]), v.y(m[3])); });
  }

  root.LPView = { View: View, THEMES: THEMES, WIDTH: WIDTH, FONT: FONT, utilColour: utilColour, contentBox: contentBox, buildScene: buildScene, resultScene: resultScene, magnifier: magnifier, thumb: thumb, strokeMember: strokeMember };
})(self);
