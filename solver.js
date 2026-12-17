/* Load Path: structural solver.
 * 2D linear-elastic pin-jointed truss analysis by the direct stiffness method.
 * Units: m, kN, kN/m2 (kPa). No randomness, no clock: same input, same output.
 * Runs unchanged in the browser (global LPSolver) and in Node (module.exports).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LPSolver = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var G = 9.81;            // m/s2
  var SEG_CAP = 4;         // m, longest deck or floor segment
  var EPS = 1e-9;

  // Material values as specified in the brief. E in GPa, strengths in MPa, density in kg/m3.
  var MATERIALS = {
    timber:   { name: 'Timber',   E: 10,  ft: 10,   fc: 10,  rho: 500 },
    steel:    { name: 'Steel',    E: 200, ft: 350,  fc: 350, rho: 7850 },
    cable:    { name: 'Cable',    E: 160, ft: 1200, fc: 0,   rho: 7850 },
    concrete: { name: 'Concrete', E: 25,  ft: 1,    fc: 30,  rho: 2400 }
  };

  // Sections. Dimensions in mm; A and I are computed below from these dimensions.
  var SECTIONS = {
    T1: { mat: 'timber',   shape: 'solid', b: 100, label: '100 × 100', cost: 8 },
    T2: { mat: 'timber',   shape: 'solid', b: 150, label: '150 × 150', cost: 18 },
    T3: { mat: 'timber',   shape: 'solid', b: 250, label: '250 × 250', cost: 42 },
    S1: { mat: 'steel',    shape: 'box',   b: 60,  t: 4,  label: '60 × 60 × 4',    cost: 15 },
    S2: { mat: 'steel',    shape: 'box',   b: 120, t: 6,  label: '120 × 120 × 6',  cost: 46 },
    S3: { mat: 'steel',    shape: 'box',   b: 200, t: 10, label: '200 × 200 × 10', cost: 125 },
    K1: { mat: 'cable',    shape: 'round', d: 16,  label: '16 mm dia.', cost: 7 },
    K2: { mat: 'cable',    shape: 'round', d: 32,  label: '32 mm dia.', cost: 22 },
    C1: { mat: 'concrete', shape: 'solid', b: 200, label: '200 × 200', cost: 26 },
    C2: { mat: 'concrete', shape: 'solid', b: 400, label: '400 × 400', cost: 80 }
  };

  Object.keys(SECTIONS).forEach(function (id) {
    var s = SECTIONS[id], m = MATERIALS[s.mat], A, I;
    if (s.shape === 'solid') { A = s.b * s.b; I = s.b * s.b * s.b * s.b / 12; }
    else if (s.shape === 'box') {
      var i = s.b - 2 * s.t;
      A = s.b * s.b - i * i; I = (s.b * s.b * s.b * s.b - i * i * i * i) / 12;
    } else { A = Math.PI * s.d * s.d / 4; I = Math.PI * s.d * s.d * s.d * s.d / 64; }
    s.id = id;
    s.A = A * 1e-6;                         // m2
    s.I = I * 1e-12;                        // m4
    s.E = m.E * 1e6;                        // kN/m2
    s.EA = s.E * s.A;                       // kN
    s.EI = s.E * s.I;                       // kN m2
    s.Nt = s.A * m.ft * 1e3;                // kN
    s.Nc = s.A * m.fc * 1e3;                // kN
    s.w = s.A * m.rho * G / 1e3;            // kN/m
    s.cable = s.mat === 'cable';
    s.matName = m.name;
  });

  function euler(s, L) { return Math.PI * Math.PI * s.EI / (L * L); }   // K = 1.0

  function compressionCapacity(s, L) {
    if (s.cable) return { cap: 0, mode: 'slack' };
    var pe = euler(s, L);
    return pe < s.Nc ? { cap: pe, mode: 'buckling' } : { cap: s.Nc, mode: 'crushing' };
  }

  function check(s, L, N) {
    if (N >= 0) return { util: N / s.Nt, cap: s.Nt, mode: 'tension' };
    var c = compressionCapacity(s, L);
    if (s.cable) return { util: 0, cap: 0, mode: 'slack' };
    return { util: -N / c.cap, cap: c.cap, mode: c.mode };
  }

  function dist(x1, y1, x2, y2) { var dx = x2 - x1, dy = y2 - y1; return Math.sqrt(dx * dx + dy * dy); }
  function key(x, y) { return x + ',' + y; }

  // ---------- Design helpers ----------
  // A design is { m: [[x1, y1, x2, y2, sectionId], ...], p: [[x, y], ...] }.
  // Joints are identified by their coordinates, so shared ends are always connected.

  function fixedPoints(level) {
    var out = [], seen = {};
    function add(x, y) { var k = key(x, y); if (!seen[k]) { seen[k] = 1; out.push([x, y]); } }
    (level.supports || []).forEach(function (s) { add(s.x, s.y); });
    (level.points || []).forEach(function (p) { add(p.x, p.y); });
    (level.lines || []).forEach(function (l) { add(l.x0, l.y); add(l.x1, l.y); });
    return out;
  }

  function onSegment(px, py, x1, y1, x2, y2) {    // strictly inside
    var cross = (x2 - x1) * (py - y1) - (y2 - y1) * (px - x1);
    var L = dist(x1, y1, x2, y2);
    if (Math.abs(cross) > 1e-6 * L) return false;
    var dot = (px - x1) * (x2 - x1) + (py - y1) * (y2 - y1);
    return dot > 1e-6 && dot < L * L - 1e-6;
  }

  // Split members at every joint they pass through, drop zero-length members,
  // and keep only the most recent of any duplicates.
  function normalise(level, design) {
    var pts = {}, list = [];
    function add(x, y) { var k = key(x, y); if (!pts[k]) { pts[k] = 1; list.push([x, y]); } }
    fixedPoints(level).forEach(function (p) { add(p[0], p[1]); });
    design.m.forEach(function (m) { add(m[0], m[1]); add(m[2], m[3]); });
    (design.p || []).forEach(function (p) { add(p[0], p[1]); });
    var out = [], idx = {};
    design.m.forEach(function (m) {
      if (m[0] === m[2] && m[1] === m[3]) return;
      var cuts = list.filter(function (p) { return onSegment(p[0], p[1], m[0], m[1], m[2], m[3]); });
      cuts.sort(function (a, b) { return dist(m[0], m[1], a[0], a[1]) - dist(m[0], m[1], b[0], b[1]); });
      var chain = [[m[0], m[1]]].concat(cuts, [[m[2], m[3]]]);
      for (var i = 0; i + 1 < chain.length; i++) {
        var a = chain[i], b = chain[i + 1], ka = key(a[0], a[1]), kb = key(b[0], b[1]);
        var k = ka < kb ? ka + '|' + kb : kb + '|' + ka;
        var nm = [a[0], a[1], b[0], b[1], m[4]];
        if (idx[k] !== undefined) out[idx[k]] = nm;
        else { idx[k] = out.length; out.push(nm); }
      }
    });
    var used = {};
    out.forEach(function (m) { used[key(m[0], m[1])] = 1; used[key(m[2], m[3])] = 1; });
    fixedPoints(level).forEach(function (p) { used[key(p[0], p[1])] = 1; });
    var loose = [];
    (design.p || []).forEach(function (p) {
      var k = key(p[0], p[1]);
      if (!used[k]) { used[k] = 1; loose.push([p[0], p[1]]); }
    });
    return { m: out, p: loose };
  }

  function memberCost(m) { return dist(m[0], m[1], m[2], m[3]) * SECTIONS[m[4]].cost; }
  function cost(design) {
    var c = 0; design.m.forEach(function (m) { c += memberCost(m); });
    return Math.round(c * 100) / 100;
  }

  // Segment against the open interior of a rectangle. Running along an edge is allowed.
  function crossesRect(x1, y1, x2, y2, r) {
    var t0 = 0, t1 = 1, dx = x2 - x1, dy = y2 - y1, e = 1e-7;
    var p = [-dx, dx, -dy, dy];
    var q = [x1 - (r.x0 + e), (r.x1 - e) - x1, y1 - (r.y0 + e), (r.y1 - e) - y1];
    for (var i = 0; i < 4; i++) {
      if (p[i] === 0) { if (q[i] < 0) return false; }
      else {
        var t = q[i] / p[i];
        if (p[i] < 0) { if (t > t1) return false; if (t > t0) t0 = t; }
        else { if (t < t0) return false; if (t < t1) t1 = t; }
      }
    }
    return t1 - t0 > 1e-9;
  }

  function zonesOf(level) {
    return (level.ground || []).map(function (g) {
      return { x0: g.x0, y0: g.y0, x1: g.x1, y1: g.y1, label: 'the ground', ground: true };
    }).concat(level.limits && level.limits.zones || []);
  }

  function zoneHit(level, m) {
    var z = zonesOf(level);
    for (var i = 0; i < z.length; i++) if (crossesRect(m[0], m[1], m[2], m[3], z[i])) return z[i];
    return null;
  }

  function onLine(level, m) {     // index of the deck or floor line this member lies on, else -1
    var ls = level.lines || [];
    for (var i = 0; i < ls.length; i++) {
      var l = ls[i];
      if (m[1] === l.y && m[3] === l.y && Math.min(m[0], m[2]) >= l.x0 && Math.max(m[0], m[2]) <= l.x1) return i;
    }
    return -1;
  }

  // ---------- Model ----------
  function buildModel(level, design) {
    var d = normalise(level, design);
    var nodes = [], index = {};
    function node(x, y) {
      var k = key(x, y);
      if (index[k] === undefined) { index[k] = nodes.length; nodes.push({ x: x, y: y, sx: false, sy: false }); }
      return index[k];
    }
    var members = d.m.map(function (m, i) {
      var a = node(m[0], m[1]), b = node(m[2], m[3]);
      var L = dist(m[0], m[1], m[2], m[3]), s = SECTIONS[m[4]];
      return { i: i, a: a, b: b, L: L, c: (m[2] - m[0]) / L, s: (m[3] - m[1]) / L, sec: s, k: s.EA / L, line: s.cable ? -1 : onLine(level, m) };
    });
    (level.supports || []).forEach(function (s) {
      var i = index[key(s.x, s.y)];
      if (i === undefined) return;                   // unused support
      if (s.type === 'pin') { nodes[i].sx = true; nodes[i].sy = true; }
      else if (s.type === 'roller') nodes[i].sy = true;      // free to move horizontally
      else if (s.type === 'rollerV') nodes[i].sx = true;     // free to move vertically
      nodes[i].support = s;
    });
    var dof = [], n = 0;
    nodes.forEach(function (nd) { dof.push(nd.sx ? -1 : n++); dof.push(nd.sy ? -1 : n++); });
    return { design: d, nodes: nodes, index: index, members: members, dof: dof, n: n, factors: {} };
  }

  // ---------- Mechanism detection ----------
  // Null space of the unit-stiffness matrix, by elimination with complete pivoting.
  function nullSpace(model, skip) {
    var n = model.n, A = [], i, j, r, dof = model.dof;
    for (i = 0; i < n; i++) A.push(new Float64Array(n));
    model.members.forEach(function (m, mi) {
      if (skip && skip[mi]) return;
      var d = [dof[2 * m.a], dof[2 * m.a + 1], dof[2 * m.b], dof[2 * m.b + 1]], v = [-m.c, -m.s, m.c, m.s];
      for (var p = 0; p < 4; p++) if (d[p] >= 0) for (var q = 0; q < 4; q++) if (d[q] >= 0) A[d[p]][d[q]] += v[p] * v[q];
    });
    var cols = [], piv = 0;
    for (i = 0; i < n; i++) cols.push(i);
    for (piv = 0; piv < n; piv++) {
      var best = 0, br = -1, bc = -1;
      for (i = piv; i < n; i++) for (j = piv; j < n; j++) { var a = Math.abs(A[i][j]); if (a > best) { best = a; br = i; bc = j; } }
      if (best < 1e-9) break;
      var tr = A[piv]; A[piv] = A[br]; A[br] = tr;
      if (bc !== piv) { for (i = 0; i < n; i++) { var t = A[i][piv]; A[i][piv] = A[i][bc]; A[i][bc] = t; } var tc = cols[piv]; cols[piv] = cols[bc]; cols[bc] = tc; }
      var pr = A[piv], pv = pr[piv];
      for (j = piv; j < n; j++) pr[j] /= pv;
      for (r = 0; r < n; r++) if (r !== piv) {
        var f = A[r][piv];
        if (f !== 0) { var ar = A[r]; for (j = piv; j < n; j++) ar[j] -= f * pr[j]; }
      }
    }
    var basis = [];
    for (j = piv; j < n; j++) {
      var v = new Float64Array(n);
      v[cols[j]] = 1;
      for (i = 0; i < piv; i++) v[cols[i]] = -A[i][j];
      basis.push(v);
    }
    return basis;
  }

  function nodeVec(model, v) {
    return model.nodes.map(function (nd, i) {
      var a = model.dof[2 * i], b = model.dof[2 * i + 1];
      return [a < 0 ? 0 : v[a], b < 0 ? 0 : v[b]];
    });
  }

  function findMechanism(model, skip) {
    var basis = nullSpace(model, skip);
    if (!basis.length) return null;
    var best = null;
    basis.forEach(function (v) {
      var nv = nodeVec(model, v), mx = 0;
      nv.forEach(function (p) { mx = Math.max(mx, Math.abs(p[0]), Math.abs(p[1])); });
      var moving = [];
      nv.forEach(function (p, i) { p[0] /= mx; p[1] /= mx; if (Math.abs(p[0]) > 1e-6 || Math.abs(p[1]) > 1e-6) moving.push(i); });
      if (!best || moving.length < best.moving.length) best = { moving: moving, vec: nv };
    });
    best.count = basis.length;
    explainMechanism(model, best, skip);
    return best;
  }

  function rate(model, vec, a, b) {    // rate of change of distance between two joints
    var A = model.nodes[a], B = model.nodes[b], dx = B.x - A.x, dy = B.y - A.y, L = Math.sqrt(dx * dx + dy * dy);
    return ((vec[b][0] - vec[a][0]) * dx + (vec[b][1] - vec[a][1]) * dy) / L;
  }

  function explainMechanism(model, mech, skip) {
    var n = model.nodes.length, adj = [], i, j;
    for (i = 0; i < n; i++) adj.push([]);
    model.members.forEach(function (m, mi) { if (skip && skip[mi]) return; adj[m.a].push(m.b); adj[m.b].push(m.a); });
    var isMoving = {}; mech.moving.forEach(function (k) { isMoving[k] = true; });
    mech.members = [];
    model.members.forEach(function (m, mi) { if (isMoving[m.a] || isMoving[m.b]) mech.members.push(mi); });
    mech.panel = null;

    // Not connected to any support?
    var seen = {}, stack = [mech.moving[0]], comp = []; seen[mech.moving[0]] = 1;
    while (stack.length) { var u = stack.pop(); comp.push(u); adj[u].forEach(function (w) { if (!seen[w]) { seen[w] = 1; stack.push(w); } }); }
    var held = comp.filter(function (k) { return model.nodes[k].sx || model.nodes[k].sy; });
    if (!held.length) {
      mech.kind = 'floating';
      mech.text = 'This part is not connected to any support. Join it to a support.';
      return;
    }
    if (mech.moving.length === 1) {
      var k = mech.moving[0], nb = adj[k];
      mech.kind = 'joint';
      if (nb.length === 1) mech.text = 'This joint hangs on one member, so it can swing. Add a second member at a different angle.';
      else mech.text = 'The members at this joint all lie on one line, so nothing holds it sideways. Add a member at an angle.';
      return;
    }
    // Whole structure moving as one rigid body?
    function rigid(set) {
      for (var p = 0; p < set.length; p++) for (var q = p + 1; q < set.length; q++)
        if (Math.abs(rate(model, mech.vec, set[p], set[q])) > 1e-6) return false;
      return true;
    }
    if (rigid(comp)) {
      mech.kind = 'rigid';
      mech.text = 'The whole structure can move because its supports do not hold it. Connect it to another support.';
      return;
    }
    // A four-sided panel that changes shape? The ground between two supports counts as a side.
    for (i = 0; i < n; i++) for (j = i + 1; j < n; j++) {
      var ni = model.nodes[i], nj = model.nodes[j];
      if (ni.sy && nj.sy && adj[i].indexOf(j) < 0 && Math.abs(rate(model, mech.vec, i, j)) < 1e-9) { adj[i].push(j); adj[j].push(i); }
    }
    var bestPanel = null, bestArea = 0;
    for (i = 0; i < n; i++) adj[i].forEach(function (b) {
      adj[b].forEach(function (c) {
        if (c === i) return;
        adj[c].forEach(function (d) {
          if (d === b || d === i || adj[d].indexOf(i) < 0) return;
          if (i > b || i > c || i > d || b > d) return;
          if (!(isMoving[i] || isMoving[b] || isMoving[c] || isMoving[d])) return;
          if (adj[i].indexOf(c) >= 0 || adj[b].indexOf(d) >= 0) return;
          var P = [i, b, c, d].map(function (q) { return model.nodes[q]; });
          var area = 0; for (var q = 0; q < 4; q++) { var e = P[q], f = P[(q + 1) % 4]; area += e.x * f.y - f.x * e.y; }
          area = Math.abs(area) / 2;
          if (area < 1e-6) return;
          var r = Math.max(Math.abs(rate(model, mech.vec, i, c)), Math.abs(rate(model, mech.vec, b, d)));
          if (r > 1e-6 && (!bestPanel || area < bestArea)) { bestPanel = [i, b, c, d]; bestArea = area; }
        });
      });
    });
    if (bestPanel) {
      mech.kind = 'panel'; mech.panel = bestPanel;
      mech.text = 'This panel can sway. Add a diagonal.';
      return;
    }
    if (rigid(mech.moving)) {
      mech.kind = 'swing';
      mech.text = 'This part can swing as one piece. Tie it back with another member.';
      return;
    }
    mech.kind = 'general';
    mech.text = 'This part can move without stretching any member. Add members to close it into triangles.';
  }

  // ---------- Linear solution ----------
  function factor(model, active, soft) {
    var k = soft ? 's' : '', i, j, p, n = model.n;
    for (i = 0; i < active.length; i++) k += active[i] ? '1' : '0';
    if (model.factors[k] !== undefined) return model.factors[k];
    var L = new Float64Array(n * n), dof = model.dof;
    model.members.forEach(function (m, mi) {
      if (!active[mi] && !soft) return;
      var ke = active[mi] ? m.k : m.k * 1e-5;
      var d = [dof[2 * m.a], dof[2 * m.a + 1], dof[2 * m.b], dof[2 * m.b + 1]], v = [-m.c, -m.s, m.c, m.s];
      for (var a = 0; a < 4; a++) if (d[a] >= 0) for (var b = 0; b < 4; b++) if (d[b] >= 0 && d[b] <= d[a]) L[d[a] * n + d[b]] += ke * v[a] * v[b];
    });
    // LDL^T, lower triangle, diagonal stored in place.
    var ok = true, D = new Float64Array(n);
    for (j = 0; j < n && ok; j++) {
      var dj = L[j * n + j], orig = dj;
      for (p = 0; p < j; p++) dj -= L[j * n + p] * L[j * n + p] * D[p];
      if (!(dj > 1e-9 * orig) || !(orig > 0)) { ok = false; break; }
      D[j] = dj;
      for (i = j + 1; i < n; i++) {
        var s = L[i * n + j];
        for (p = 0; p < j; p++) s -= L[i * n + p] * L[j * n + p] * D[p];
        L[i * n + j] = s / dj;
      }
    }
    return (model.factors[k] = ok ? { L: L, D: D } : null);
  }

  function backSolve(f, n, b) {
    var x = new Float64Array(b), i, p, s, L = f.L;
    for (i = 0; i < n; i++) { s = x[i]; for (p = 0; p < i; p++) s -= L[i * n + p] * x[p]; x[i] = s; }
    for (i = 0; i < n; i++) x[i] /= f.D[i];
    for (i = n - 1; i >= 0; i--) { s = x[i]; for (p = i + 1; p < n; p++) s -= L[p * n + i] * x[p]; x[i] = s; }
    return x;
  }

  // Solve for nodal forces F (length 2 x joints). Slack cables are removed, and
  // restored if they would stretch, until the answer is consistent.
  function solve(model, F) {
    var n = model.n, dof = model.dof, mem = model.members, M = mem.length, i;
    var b = new Float64Array(n);
    for (i = 0; i < dof.length; i++) if (dof[i] >= 0) b[dof[i]] = F[i];
    var hasCable = mem.some(function (m) { return m.sec.cable; });
    var active = [], seen, pass, iter, total = 0;
    var scale = 0; for (i = 0; i < F.length; i++) scale = Math.max(scale, Math.abs(F[i]));
    var tol = 1e-7 * Math.max(scale, 1e-6);

    function result(u, status) {
      var full = new Float64Array(dof.length), N = new Float64Array(M), R = new Float64Array(dof.length);
      for (i = 0; i < dof.length; i++) full[i] = dof[i] >= 0 ? u[dof[i]] : 0;
      for (i = 0; i < M; i++) N[i] = active[i] ? stretch(full, mem[i]) * mem[i].k : 0;
      for (i = 0; i < M; i++) {
        var m = mem[i];
        R[2 * m.a] -= N[i] * m.c; R[2 * m.a + 1] -= N[i] * m.s;
        R[2 * m.b] += N[i] * m.c; R[2 * m.b + 1] += N[i] * m.s;
      }
      for (i = 0; i < dof.length; i++) R[i] = dof[i] >= 0 ? 0 : R[i] - F[i];
      return { ok: true, status: status, u: full, N: N, R: R, active: active.slice(), iterations: total };
    }
    function stretch(full, m) {
      return (full[2 * m.b] - full[2 * m.a]) * m.c + (full[2 * m.b + 1] - full[2 * m.a + 1]) * m.s;
    }

    var slackFail = null;
    // Pass 0 changes every inconsistent cable at once; pass 1 changes one at a time.
    // Pass 2 repeats pass 1 but leaves a trace of stiffness in slack cables while
    // searching, so a temporary mechanism on the way cannot hide a valid answer.
    for (pass = 0; pass < (hasCable ? 3 : 1); pass++) {
      seen = {};
      for (i = 0; i < M; i++) active[i] = true;
      for (iter = 0; iter < 200; iter++) {
        total++;
        var f = factor(model, active, pass === 2);
        if (!f) { slackFail = active.map(function (a) { return !a; }); break; }
        var u = backSolve(f, n, b), full = new Float64Array(dof.length);
        for (i = 0; i < dof.length; i++) full[i] = dof[i] >= 0 ? u[dof[i]] : 0;
        var worst = tol, wi = -1, changed = false, next = active.slice();
        for (i = 0; i < M; i++) if (mem[i].sec.cable) {
          var N = stretch(full, mem[i]) * mem[i].k;
          var wrong = active[i] ? -N : N;        // active in compression, or slack but stretching
          if (wrong > tol) {
            if (pass === 0) { next[i] = !active[i]; changed = true; }
            else if (wrong > worst) { worst = wrong; wi = i; }
          }
        }
        if (pass > 0 && wi >= 0) { next[wi] = !active[wi]; changed = true; }
        if (!changed) {
          if (pass < 2) return result(u, 'ok');
          f = factor(model, active);               // confirm without the trace stiffness
          if (f) return result(backSolve(f, n, b), 'ok');
          slackFail = active.map(function (a) { return !a; });
          break;
        }
        var k = next.map(function (a) { return a ? 1 : 0; }).join('');
        if (seen[k]) { slackFail = null; break; }
        seen[k] = true;
        active = next;
      }
    }
    if (slackFail) return { ok: false, status: 'unstable', slack: slackFail, iterations: total };
    return { ok: false, status: 'nonconvergent', iterations: total };
  }

  // ---------- Loads ----------
  function selfWeight(model, F) {
    model.members.forEach(function (m) {
      var w = m.sec.w * m.L / 2;
      F[2 * m.a + 1] -= w; F[2 * m.b + 1] -= w;
    });
  }

  function segments(model, li) {       // deck or floor segments on a line, left to right
    if (!model.segs) model.segs = {};
    if (model.segs[li]) return model.segs[li];
    var s = [];
    model.members.forEach(function (m) {
      if (m.line !== li) return;
      var A = model.nodes[m.a], B = model.nodes[m.b];
      s.push(A.x < B.x ? { x0: A.x, x1: B.x, a: m.a, b: m.b, m: m } : { x0: B.x, x1: A.x, a: m.b, b: m.a, m: m });
    });
    s.sort(function (p, q) { return p.x0 - q.x0; });
    return (model.segs[li] = s);
  }

  function addUniform(model, F, li, w, xa, xb) {     // w downward positive, kN/m
    segments(model, li).forEach(function (s) {
      var a = xa === undefined ? s.x0 : Math.max(s.x0, xa), b = xb === undefined ? s.x1 : Math.min(s.x1, xb);
      if (b <= a) return;
      var W = w * (b - a), r = ((a + b) / 2 - s.x0) / (s.x1 - s.x0);
      F[2 * s.a + 1] -= W * (1 - r); F[2 * s.b + 1] -= W * r;
    });
  }

  function addPoint(model, F, li, x, P) {
    var ss = segments(model, li);
    for (var i = 0; i < ss.length; i++) {
      var s = ss[i];
      if (x >= s.x0 - EPS && x <= s.x1 + EPS) {
        var r = (x - s.x0) / (s.x1 - s.x0);
        F[2 * s.a + 1] -= P * (1 - r); F[2 * s.b + 1] -= P * r;
        return;
      }
    }
  }

  function baseLoads(level, model, c) {
    var F = new Float64Array(model.nodes.length * 2);
    selfWeight(model, F);
    (level.lines || []).forEach(function (l, li) { if (l.dead) addUniform(model, F, li, l.dead); });
    (c.lines || []).forEach(function (q) { addUniform(model, F, q[0], q[1], q[2], q[3]); });
    (c.joints || []).forEach(function (q) {
      var i = model.index[key(q[0], q[1])];
      if (i !== undefined) { F[2 * i] += q[2]; F[2 * i + 1] += q[3]; }
    });
    return F;
  }

  // Front-axle positions: an even sweep of at most 0.5 m, plus every position that
  // puts an axle on a joint. Between those, each member force varies linearly.
  function vehiclePositions(level, model, v, fast) {
    var l = level.lines[v.line], len = 0, xs = [], set = {};
    v.axles.forEach(function (a) { len = Math.max(len, a[0]); });
    function add(x) { var k = Math.round(x * 1e6); if (!set[k]) { set[k] = 1; xs.push(k / 1e6); } }
    var step = 0.5;
    if (!fast) for (var x = l.x0; x <= l.x1 + len + EPS; x += step) add(x);
    var js = {}; segments(model, v.line).forEach(function (s) { js[s.x0] = 1; js[s.x1] = 1; });
    Object.keys(js).forEach(function (j) { v.axles.forEach(function (a) { add(+j + a[0]); }); });
    xs.sort(function (p, q) { return p - q; });
    return xs;
  }

  // ---------- Full analysis ----------
  function checkDesign(level, model) {       // problems that stop a test from running
    var issues = [], d = model.design;
    (level.lines || []).forEach(function (l, li) {
      var x = l.x0, ss = segments(model, li), what = l.kind === 'floor' ? 'floor' : l.kind === 'roof' ? 'roof' : 'deck';
      for (var i = 0; i < ss.length; i++) { if (ss[i].x0 > x + EPS) break; x = Math.max(x, ss[i].x1); }
      if (x < l.x1 - EPS) {
        var to = l.x1; ss.forEach(function (s) { if (s.x0 > x + EPS && s.x0 < to) to = s.x0; });
        issues.push({ kind: 'deck', line: li, x0: x, x1: to, y: l.y, text: 'The ' + what + ' has a gap from ' + x + ' m to ' + to + ' m. Fill it with timber, steel or concrete members.' });
      }
      ss.forEach(function (s) { if (s.x1 - s.x0 > SEG_CAP + EPS) issues.push({ kind: 'segment', member: s.m.i, text: 'A ' + what + ' segment is longer than ' + SEG_CAP + ' m. Add a joint to split it.' }); });
    });
    (level.points || []).forEach(function (p) {
      if (p.load === false) return;
      if (model.index[key(p.x, p.y)] === undefined) issues.push({ kind: 'point', x: p.x, y: p.y, text: 'Nothing is connected to ' + (p.label || 'a load point') + '.' });
    });
    if (!d.m.length && !issues.length) issues.push({ kind: 'empty', text: 'There are no members yet.' });
    return issues;
  }

  function staticLimits(level, design) {      // limits that need no analysis
    var L = level.limits || {}, out = [], c = cost(design);
    if (L.budget) out.push({ id: 'budget', label: 'Cost', value: c, limit: L.budget, unit: '$', ok: c <= L.budget + 1e-6 });
    if (L.members) out.push({ id: 'members', label: 'Members', value: design.m.length, limit: L.members, unit: '', ok: design.m.length <= L.members });
    if (L.maxLen) {
      var mx = 0, wi = -1; design.m.forEach(function (m, i) { var q = dist(m[0], m[1], m[2], m[3]); if (q > mx) { mx = q; wi = i; } });
      out.push({ id: 'maxLen', label: 'Longest member', value: mx, limit: L.maxLen, unit: 'm', ok: mx <= L.maxLen + EPS, member: wi });
    }
    if (L.qty) Object.keys(L.qty).forEach(function (mat) {
      var q = 0; design.m.forEach(function (m) { var k = SECTIONS[m[4]].mat; if (mat === 'rigid' ? k !== 'cable' : k === mat) q += dist(m[0], m[1], m[2], m[3]); });
      out.push({ id: 'qty', label: mat === 'rigid' ? 'Timber, steel, concrete' : MATERIALS[mat].name + ' used', value: q, limit: L.qty[mat], unit: 'm', ok: q <= L.qty[mat] + EPS });
    });
    var hit = null, hm = -1;
    design.m.forEach(function (m, i) { if (!hit) { hit = zoneHit(level, m); if (hit) hm = i; } });
    if (hit || (L.zones && L.zones.length)) out.push({ id: 'zone', label: hit ? 'Keep out of ' + hit.label : 'Clear zone', value: hit ? 1 : 0, limit: 0, unit: 'zone', ok: !hit, member: hm });
    var bad = -1; design.m.forEach(function (m, i) { if (level.materials && level.materials.indexOf(m[4]) < 0) bad = i; });
    if (bad >= 0) out.push({ id: 'material', label: 'Material not available here', value: 1, limit: 0, unit: 'zone', ok: false, member: bad });
    return out;
  }

  function analyse(level, design, opt) {
    opt = opt || {};
    var model = buildModel(level, design);
    var res = { model: model, design: model.design, cost: cost(model.design), issues: checkDesign(level, model), limits: staticLimits(level, model.design), pass: false };
    if (res.issues.length) { res.stage = 'incomplete'; return res; }
    var mech = findMechanism(model);
    if (mech) { res.stage = 'mechanism'; res.mechanism = mech; return res; }

    var M = model.members.length, L = level.limits || {};
    var env = model.members.map(function () { return { util: 0, N: 0, cap: 0, mode: '', c: 0, p: 0, maxT: 0, maxC: 0 }; });
    var dfl = { value: 0 }, sway = { value: 0 }, react = { value: 0 };
    res.cases = [];
    for (var ci = 0; ci < level.cases.length; ci++) {
      var c = level.cases[ci], base = baseLoads(level, model, c), positions;
      if (c.vehicle && c.vehicle.only) positions = c.vehicle.only;
      else positions = c.vehicle ? vehiclePositions(level, model, c.vehicle, opt.fast) : [null];
      var cr = { name: c.name, results: [], worst: 0 };
      var cu = -1;
      for (var pi = 0; pi < positions.length; pi++) {
        var F = base;
        if (positions[pi] !== null) {
          F = new Float64Array(base);
          c.vehicle.axles.forEach(function (a) {
            var x = positions[pi] - a[0], l = level.lines[c.vehicle.line];
            if (x >= l.x0 - EPS && x <= l.x1 + EPS) addPoint(model, F, c.vehicle.line, x, a[1]);
          });
        }
        var r = solve(model, F);
        if (!r.ok) {
          res.stage = r.status; res.failCase = c.name; res.failPosition = positions[pi];
          if (r.status === 'unstable') res.mechanism = findMechanism(model, r.slack);
          res.slack = r.slack;
          return res;
        }
        r.x = positions[pi]; r.F = F; r.util = 0;
        for (var i = 0; i < M; i++) {
          var m = model.members[i], q = check(m.sec, m.L, r.N[i]), e = env[i];
          if (r.N[i] > e.maxT) e.maxT = r.N[i];
          if (r.N[i] < e.maxC) e.maxC = r.N[i];
          if (q.util > e.util || e.mode === '') { e.util = q.util; e.N = r.N[i]; e.cap = q.cap; e.mode = q.mode; e.c = ci; e.p = pi; }
          if (q.util > r.util) { r.util = q.util; r.gov = i; }
        }
        if (r.util > cu) { cu = r.util; cr.worst = pi; }
        if (L.defl || opt.full) for (var li = 0; li < (level.lines || []).length; li++) segments(model, li).forEach(function (s) {
          [s.a, s.b].forEach(function (nd) { var v = Math.abs(r.u[2 * nd + 1]) * 1000; if (v > dfl.value + 1e-9) dfl = { value: v, node: nd, c: ci, p: pi }; });
        });
        if (L.sway) model.nodes.forEach(function (nd, ni) {
          if (nd.y !== L.sway.y) return;
          var v = Math.abs(r.u[2 * ni]) * 1000; if (v > sway.value + 1e-9) sway = { value: v, node: ni, c: ci, p: pi };
        });
        if (L.reaction) {
          var ri = model.index[key(L.reaction.x, L.reaction.y)];
          if (ri !== undefined) { var rv = r.R[2 * ri + 1]; if (rv > react.value) react = { value: rv, node: ri, c: ci, p: pi }; }
        }
        cr.results.push(opt.lean ? { util: r.util, x: r.x } : r);
      }
      res.cases.push(cr);
    }
    res.stage = 'solved';
    res.env = env;
    var g = -1; env.forEach(function (e, i) { if (g < 0 || e.util > env[g].util) g = i; });
    res.governing = g;
    res.util = g < 0 ? 0 : env[g].util;
    res.strengthOk = res.util <= 1 + 1e-9;
    if (L.defl) res.limits.push({ id: 'defl', label: 'Deflection', value: dfl.value, limit: L.defl, unit: 'mm', ok: dfl.value <= L.defl + 1e-9, node: dfl.node, c: dfl.c, p: dfl.p });
    if (L.sway) res.limits.push({ id: 'sway', label: 'Sway', value: sway.value, limit: L.sway.max, unit: 'mm', ok: sway.value <= L.sway.max + 1e-9, node: sway.node, c: sway.c, p: sway.p });
    if (L.reaction) res.limits.push({ id: 'reaction', label: 'Force on weak footing', value: react.value, limit: L.reaction.max, unit: 'kN', ok: react.value <= L.reaction.max + 1e-9, node: react.node, c: react.c, p: react.p });
    res.deflection = dfl.value;
    res.pass = res.strengthOk && res.limits.every(function (q) { return q.ok; });
    res.stars = !res.pass ? 0 : level.stars ? (res.cost <= level.stars[1] + 1e-6 ? 3 : res.cost <= level.stars[0] + 1e-6 ? 2 : 1) : 1;
    return res;
  }

  return {
    G: G, SEG_CAP: SEG_CAP, MATERIALS: MATERIALS, SECTIONS: SECTIONS,
    euler: euler, check: check, compressionCapacity: compressionCapacity, dist: dist, key: key,
    fixedPoints: fixedPoints, normalise: normalise, onSegment: onSegment, memberCost: memberCost, cost: cost,
    crossesRect: crossesRect, zonesOf: zonesOf, zoneHit: zoneHit, onLine: onLine,
    buildModel: buildModel, findMechanism: findMechanism, solve: solve, segments: segments,
    checkDesign: checkDesign, staticLimits: staticLimits, analyse: analyse
  };
});
