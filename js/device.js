/* ============================================================================
 * device.js — The field tablet you carry (Tab to raise it).
 *
 *   Map      plan view of what you know at a chosen depth; drag a line on it
 *            to draw a geological cross-section (like a real geologist).
 *   Section  vertical cross-section with a true depth axis, isotherms and
 *            your wells projected onto it.
 *   Wells    rig controls and the live drilling log (cuttings, mud
 *            temperatures, circulation losses) and completion tests.
 *   Plant / Grid / Notes  the control room, the market dashboard, the handbook.
 * ==========================================================================*/
(function () {
  'use strict';
  const G = window.GEO, R = G.reservoir, TH = G.thermo;
  const NX = R.NX, NY = R.NY, NZ = R.NZ;
  const $ = (id) => document.getElementById(id);
  const game = () => G.game;
  const PROPS = { temp: 'Temperature', res: 'Resistivity (MT)', rock: 'Rock type', perm: 'Permeability', pressure: 'Pressure change' };
  const SRCS = { measured: 'Measured only', interp: 'Interpreted model', xray: 'X-ray (teacher)' };
  const st = { tab: 'map', prop: 'temp', src: 'measured', depth: 1050, line: null, wellId: null, open: false };

  function val(prop, src) { return G.world.sourceValues(game(), prop || st.prop, src || st.src); }
  function rgb(c, a) { return `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a == null ? 1 : a})`; }
  function hatch(ctx, x, y, w, h) { ctx.fillStyle = '#1b2027'; ctx.fillRect(x, y, w, h); }

  // ---- boiling-point-for-depth: a column of water everywhere at boiling -------
  const BPD = (() => {
    const out = []; let P = 1.013e5;
    for (let d = 0; d <= 2500; d += 10) { const T = TH.tsat(P); out.push([d, T]); P += TH.rhoL(T) * 9.81 * 10; }
    return out;
  })();

  // ---- plan-view map ------------------------------------------------------------
  function sectionLine() {
    if (st.line) return st.line;
    const p = G.world.player, S = G.world.S;
    const px = p.x / S, py = p.z / S, dx = -Math.sin(p.yaw), dy = -Math.cos(p.yaw);
    // extend both ways to the concession edge
    const clipT = (sgn) => { let t = 1e9; if (dx) t = Math.min(t, ((sgn * dx > 0 ? NX : 0) - px) / (sgn * dx)); if (dy) t = Math.min(t, ((sgn * dy > 0 ? NY : 0) - py) / (sgn * dy)); return Math.max(0, t); };
    const t1 = clipT(1), t0 = clipT(-1);
    return { ax: px - dx * t0, ay: py - dy * t0, bx: px + dx * t1, by: py + dy * t1, live: true };
  }
  function drawMap(ctx, w, h, small) {
    const g = game(), m = g.res, S = G.world.S;
    ctx.fillStyle = '#0d1117'; ctx.fillRect(0, 0, w, h);
    const cs = Math.floor(Math.min(w, h) / NX * (small ? 1 : 1)), ox = Math.floor((w - cs * NX) / 2), oy = Math.floor((h - cs * NY) / 2);
    const z = Math.max(0, Math.min(NZ - 1, Math.floor(st.depth / R.DZ)));
    const v = val(), cmap = G.world.CM[st.prop];
    for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++) {
      const q = v(R.idx(x, y, z));
      if (q !== q) { ctx.fillStyle = (x + y) % 2 ? '#1a1f26' : '#20262e'; }
      else ctx.fillStyle = rgb(cmap(q));
      ctx.fillRect(ox + x * cs, oy + y * cs, cs, cs);
    }
    const P = (x, y) => [ox + x * cs, oy + y * cs];
    // springs
    for (const sp of g.springs) { const [x, y] = P(sp.c % NX + 0.5, ((sp.c / NX) | 0) + 0.5); ctx.fillStyle = '#5fe1ff'; ctx.beginPath(); ctx.arc(x, y, Math.max(2, cs * 0.3), 0, 7); ctx.fill(); }
    // buildings & wells
    g.tiles.forEach((t, c) => {
      if (!t) return;
      const [x, y] = P(c % NX + 0.5, ((c / NX) | 0) + 0.5);
      if (t.well) {
        ctx.fillStyle = { prod: '#ffb347', inj: '#5fb3ff', monitor: '#c9a8ff', tg: '#e8e8e8' }[t.type];
        ctx.beginPath(); ctx.arc(x, y, Math.max(2.5, cs * 0.32), 0, 7); ctx.fill();
        ctx.strokeStyle = '#000'; ctx.lineWidth = 1; ctx.stroke();
        if (!small && t.type !== 'tg') { ctx.fillStyle = '#e6edf3'; ctx.font = '10px system-ui'; ctx.fillText('#' + t.id, x + cs * 0.4, y - cs * 0.3); }
      } else if (t.type === 'mt' || t.type === 'seismic') { ctx.fillStyle = t.type === 'mt' ? '#ff6b6b' : '#ffd166'; ctx.fillRect(x - 2, y - 2, 4, 4); }
      else { ctx.fillStyle = 'rgba(230,237,243,.85)'; ctx.fillRect(x - cs * 0.3, y - cs * 0.3, cs * 0.6, cs * 0.6); }
    });
    // waypoint flags
    for (const wp of g.waypoints || []) {
      const [x, y] = P(wp.x + 0.5, wp.y + 0.5), r = Math.max(6, cs * 0.7);
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - r * 1.6); ctx.stroke();
      ctx.fillStyle = wp.color; ctx.beginPath(); ctx.moveTo(x, y - r * 1.6); ctx.lineTo(x + r, y - r * 1.25); ctx.lineTo(x, y - r * 0.9); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = `bold ${small ? 10 : 12}px system-ui`; ctx.fillText(wp.name, x + 3, y - r * 1.7);
    }
    // microquakes near this depth
    if (st.prop !== 'rock') for (const e of m.quakes || []) if (Math.abs(e.z - (z + 0.5)) < 1.5) { const [x, y] = P(e.x, e.y); ctx.fillStyle = '#ffd166'; ctx.fillRect(x - 1, y - 1, 2, 2); }
    // section line
    const L = sectionLine();
    ctx.setLineDash([5, 4]); ctx.strokeStyle = '#ffd27a'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(...P(L.ax, L.ay)); ctx.lineTo(...P(L.bx, L.by)); ctx.stroke(); ctx.setLineDash([]);
    if (!small) { ctx.fillStyle = '#ffd27a'; ctx.font = 'bold 11px system-ui'; ctx.fillText('A', ...P(L.ax, L.ay)); ctx.fillText('B', ...P(L.bx, L.by)); }
    // you
    const p = G.world.player, [px, py] = P(p.x / S, p.z / S), dx = -Math.sin(p.yaw), dy = -Math.cos(p.yaw), r = Math.max(5, cs * 0.55);
    ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#000'; ctx.beginPath();
    ctx.moveTo(px + dx * r, py + dy * r); ctx.lineTo(px - dx * r * 0.6 - dy * r * 0.55, py - dy * r * 0.6 + dx * r * 0.55); ctx.lineTo(px - dx * r * 0.6 + dy * r * 0.55, py - dy * r * 0.6 - dx * r * 0.55); ctx.closePath(); ctx.fill(); ctx.stroke();
    // frame & north arrow & scale bar
    ctx.strokeStyle = '#3a424d'; ctx.strokeRect(ox + 0.5, oy + 0.5, cs * NX, cs * NY);
    ctx.fillStyle = '#ffd27a'; ctx.font = `bold ${small ? 11 : 12}px system-ui`; ctx.fillText('N↑', ox + 4, oy + 14);
    if (!small) { const kmPx = cs * 5; ctx.fillStyle = '#e6edf3'; ctx.fillRect(ox + cs * NX - kmPx - 8, oy + cs * NY - 10, kmPx, 3); ctx.font = '10px system-ui'; ctx.fillText('1 km', ox + cs * NX - kmPx - 8, oy + cs * NY - 14); }
    return { ox, oy, cs };
  }

  // the little screen on the tablet in your hand
  function drawMini(ctx, W, H) {
    if (!game().res) return;
    const k = W / 320, w = 320, h = H / k; // lay out at 320 px wide, draw sharper
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.fillStyle = '#0d1117'; ctx.fillRect(0, 0, w, h);
    ctx.save(); ctx.translate(0, 18); drawMap(ctx, w, h - 18, true); ctx.restore();
    ctx.fillStyle = '#161b22'; ctx.fillRect(0, 0, w, 18);
    ctx.fillStyle = '#ffd27a'; ctx.font = 'bold 12px system-ui';
    ctx.fillText(`${PROPS[st.prop]} · ${st.depth - 50}–${st.depth + 50} m · ${st.src === 'measured' ? 'measured' : st.src === 'interp' ? 'interpreted' : 'x-ray'}`, 6, 13);
    ctx.fillStyle = '#9aa4b0'; ctx.font = '10px system-ui'; ctx.fillText('click', w - 30, 13);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  // ---- cross-section ----------------------------------------------------------------
  function marching(ctx, grid, nx, nz, thr, X, Y) {
    ctx.beginPath();
    const lerp = (a, b) => (thr - a) / (b - a);
    for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = grid[j * nx + i], b = grid[j * nx + i + 1], c = grid[(j + 1) * nx + i + 1], d = grid[(j + 1) * nx + i];
      if (a !== a || b !== b || c !== c || d !== d) continue;
      const pts = [];
      if ((a < thr) !== (b < thr)) pts.push([i + lerp(a, b), j]);
      if ((b < thr) !== (c < thr)) pts.push([i + 1, j + lerp(b, c)]);
      if ((d < thr) !== (c < thr)) pts.push([i + lerp(d, c), j + 1]);
      if ((a < thr) !== (d < thr)) pts.push([i, j + lerp(a, d)]);
      for (let k = 0; k + 1 < pts.length; k += 2) { ctx.moveTo(X(pts[k][0]), Y(pts[k][1])); ctx.lineTo(X(pts[k + 1][0]), Y(pts[k + 1][1])); }
    }
    ctx.stroke();
  }
  function drawSection(cv, hoverAt) {
    const g = game(), ctx = cv.getContext('2d'), w = cv.width, h = cv.height;
    const L = sectionLine(), len = Math.hypot(L.bx - L.ax, L.by - L.ay);
    const padL = 52, padR = 12, padT = 18, padB = 28, pw = w - padL - padR, ph = h - padT - padB;
    ctx.fillStyle = '#0d1117'; ctx.fillRect(0, 0, w, h);
    const N = Math.max(2, Math.round(len * 5)), v = val(), cmap = G.world.CM[st.prop];
    const grid = new Float32Array(N * NZ);
    for (let k = 0; k < N; k++) {
      const t = (k + 0.5) / N, x = Math.floor(L.ax + (L.bx - L.ax) * t), y = Math.floor(L.ay + (L.by - L.ay) * t);
      for (let z = 0; z < NZ; z++) grid[z * N + k] = x >= 0 && y >= 0 && x < NX && y < NY ? v(R.idx(x, y, z)) : NaN;
    }
    const cw = pw / N, ch = ph / NZ;
    for (let z = 0; z < NZ; z++) for (let k = 0; k < N; k++) {
      const q = grid[z * N + k];
      if (q !== q) hatch(ctx, padL + k * cw, padT + z * ch, cw + 0.6, ch + 0.6);
      else { ctx.fillStyle = rgb(cmap(q)); ctx.fillRect(padL + k * cw, padT + z * ch, cw + 0.6, ch + 0.6); }
    }
    // isotherms
    if (st.prop === 'temp') {
      const X = (i) => padL + (i + 0.5) * cw, Y = (j) => padT + (j + 0.5) * ch;
      for (const thr of [100, 150, 200, 250, 300]) {
        ctx.strokeStyle = thr >= 250 ? 'rgba(255,255,255,.95)' : 'rgba(255,255,255,.55)'; ctx.lineWidth = thr % 100 ? 1 : 1.6;
        marching(ctx, grid, N, NZ, thr, X, Y);
      }
    }
    // depth axis
    ctx.font = '11px system-ui'; ctx.fillStyle = '#9aa4b0'; ctx.strokeStyle = 'rgba(230,237,243,.18)'; ctx.lineWidth = 1;
    for (let d = 0; d <= 2400; d += 200) {
      const y = padT + (d / 2400) * ph;
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + pw, y); ctx.stroke();
      ctx.fillText(d + ' m', 4, y + 4);
    }
    const kmLen = len * R.DX / 1000;
    for (let k = 0; k <= Math.floor(kmLen); k++) { const x = padL + (k / kmLen) * pw; ctx.fillText(k + ' km', x - 8, h - 8); }
    ctx.fillStyle = '#ffd27a'; ctx.font = 'bold 12px system-ui'; ctx.fillText('A', padL, 13); ctx.fillText('B', padL + pw - 8, 13);
    // wells projected onto the section (within 300 m of the line)
    const ux = (L.bx - L.ax) / (len || 1), uy = (L.by - L.ay) / (len || 1);
    g.tiles.forEach((t) => {
      if (!t || !t.well) return;
      const rx = t.x + 0.5 - L.ax, ry = t.y + 0.5 - L.ay, along = rx * ux + ry * uy, off = Math.abs(rx * uy - ry * ux);
      if (off > 1.5 || along < 0 || along > len) return;
      const x = padL + (along / len) * pw, bot = Math.max(0, (t.depthM != null ? t.depthM : (t.bottom + 1) * R.DZ));
      const casM = t.casing != null ? (t.casing + 1) * R.DZ : 0;
      ctx.lineWidth = 4; ctx.strokeStyle = '#9aa1a8'; ctx.beginPath(); ctx.moveTo(x, padT); ctx.lineTo(x, padT + (casM / 2400) * ph); ctx.stroke();
      ctx.strokeStyle = { prod: '#ffb347', inj: '#5fb3ff', monitor: '#c9a8ff', tg: '#e8e8e8' }[t.type];
      ctx.lineWidth = t.type === 'tg' ? 2 : 3; ctx.beginPath(); ctx.moveTo(x, padT + (casM / 2400) * ph); ctx.lineTo(x, padT + (bot / 2400) * ph); ctx.stroke();
      ctx.fillStyle = '#e6edf3'; ctx.font = '11px system-ui'; ctx.fillText(t.type === 'tg' ? 'TG' : '#' + t.id, x + 4, padT + 12);
    });
    // you
    const p = G.world.player, rx = p.x / G.world.S - L.ax, ry = p.z / G.world.S - L.ay, al = rx * ux + ry * uy;
    if (al >= 0 && al <= len) { const x = padL + (al / len) * pw; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(x, padT - 2); ctx.lineTo(x - 5, padT - 10); ctx.lineTo(x + 5, padT - 10); ctx.fill(); }
    ctx.strokeStyle = '#3a424d'; ctx.lineWidth = 1; ctx.strokeRect(padL + 0.5, padT + 0.5, pw, ph);
    // hover readout
    if (hoverAt) {
      const k = Math.floor((hoverAt.x - padL) / cw), z = Math.floor((hoverAt.y - padT) / ch);
      if (k >= 0 && k < N && z >= 0 && z < NZ) {
        const q = grid[z * N + k];
        const txt = `${((k + 0.5) / N * kmLen).toFixed(2)} km, ${z * 100}–${(z + 1) * 100} m: ${fmt(q)}`;
        ctx.font = '12px system-ui'; const tw = ctx.measureText(txt).width + 12;
        const bx = Math.min(w - tw - 4, hoverAt.x + 12), by = Math.max(4, hoverAt.y - 26);
        ctx.fillStyle = 'rgba(13,17,23,.92)'; ctx.fillRect(bx, by, tw, 20); ctx.strokeStyle = '#3a424d'; ctx.strokeRect(bx + 0.5, by + 0.5, tw, 20);
        ctx.fillStyle = '#e6edf3'; ctx.fillText(txt, bx + 6, by + 14);
      }
    }
  }
  function fmt(q) {
    if (q !== q) return 'not measured';
    if (st.prop === 'temp') return q.toFixed(0) + ' °C';
    if (st.prop === 'res') return (10 ** q).toFixed(0) + ' Ωm';
    if (st.prop === 'perm') return (10 ** q / 1e-15).toFixed(1) + ' mD';
    if (st.prop === 'pressure') return q.toFixed(1) + ' bar';
    return R.ROCKS[Math.round(q)].name;
  }

  // ---- drilling / well log (depth increases downward) ---------------------------------
  function drawWellLog(cv, w) {
    const ctx = cv.getContext('2d'), W = cv.width, H = cv.height, m = game().res;
    const log = w.log || [];
    const drilled = w.depthM != null ? w.depthM : (w.bottom + 1) * R.DZ;
    const maxD = Math.max(800, Math.ceil((drilled + 150) / 200) * 200);
    const padT = 26, padB = 8, top = padT, ph = H - padT - padB;
    const Y = (d) => top + (d / maxD) * ph;
    const tracks = { lith: [46, 96], temp: [104, W - 78], loss: [W - 70, W - 8] };
    ctx.fillStyle = '#0d1117'; ctx.fillRect(0, 0, W, H);
    ctx.font = '11px system-ui'; ctx.fillStyle = '#9aa4b0';
    ctx.fillText('Cuttings', tracks.lith[0], 14); ctx.fillText('Temperature (°C)', tracks.temp[0], 14); ctx.fillText('Mud losses', tracks.loss[0], 14);
    // depth grid
    const step = maxD > 1600 ? 200 : 100;
    for (let d = 0; d <= maxD; d += step) {
      const y = Y(d);
      ctx.strokeStyle = 'rgba(230,237,243,.12)'; ctx.beginPath(); ctx.moveTo(tracks.lith[0], y); ctx.lineTo(W - 8, y); ctx.stroke();
      ctx.fillStyle = '#9aa4b0'; ctx.fillText(d + ' m', 2, y + 4);
    }
    // lithology column from cuttings
    for (const e of log) {
      ctx.fillStyle = R.ROCKS[e.rock].color; ctx.fillRect(tracks.lith[0], Y(e.z * 100), tracks.lith[1] - tracks.lith[0], Y((e.z + 1) * 100) - Y(e.z * 100) + 0.5);
    }
    // casing
    if (w.casing != null) {
      const y = Y((w.casing + 1) * R.DZ);
      ctx.strokeStyle = '#c8ced5'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(tracks.lith[1] + 3, top); ctx.lineTo(tracks.lith[1] + 3, y); ctx.stroke();
      ctx.fillStyle = '#c8ced5'; ctx.beginPath(); ctx.moveTo(tracks.lith[1] + 3, y); ctx.lineTo(tracks.lith[1] + 9, y - 7); ctx.lineTo(tracks.lith[1] + 3, y - 7); ctx.fill();
      ctx.font = '10px system-ui'; ctx.fillText('casing shoe', tracks.temp[0] + 2, y - 2);
      ctx.lineWidth = 1;
    }
    // bit
    ctx.fillStyle = '#ffd27a'; ctx.beginPath(); const yb = Y(drilled); ctx.moveTo(tracks.lith[0] - 6, yb); ctx.lineTo(tracks.lith[0] - 12, yb - 5); ctx.lineTo(tracks.lith[0] - 12, yb + 5); ctx.fill();
    // temperature track
    const tx = (T) => tracks.temp[0] + (Math.max(0, Math.min(350, T)) / 350) * (tracks.temp[1] - tracks.temp[0]);
    ctx.fillStyle = '#9aa4b0'; for (const T of [0, 100, 200, 300]) ctx.fillText(T, tx(T) - 6, top - 2);
    ctx.strokeStyle = 'rgba(230,237,243,.1)'; for (const T of [100, 200, 300]) { ctx.beginPath(); ctx.moveTo(tx(T), top); ctx.lineTo(tx(T), top + ph); ctx.stroke(); }
    // boiling point for depth
    ctx.setLineDash([5, 4]); ctx.strokeStyle = '#338ced'; ctx.lineWidth = 1.5; ctx.beginPath();
    BPD.forEach(([d, T], k) => { if (d > maxD) return; k ? ctx.lineTo(tx(T), Y(d)) : ctx.moveTo(tx(T), Y(d)); }); ctx.stroke(); ctx.setLineDash([]);
    // mud return temperatures while drilling
    ctx.fillStyle = '#b48a6a';
    for (const e of log) if (e.tmud != null) { ctx.beginPath(); ctx.arc(tx(e.tmud), Y((e.z + 0.5) * 100), 2.5, 0, 7); ctx.fill(); }
    // stable (heated-up) temperature log
    const heat = w.status === 'ready' ? 1 : w.status === 'heating' ? 1 - Math.exp(-3 * (1 - w.heatLeft / w.heatTotal)) : 0;
    if (heat > 0) {
      ctx.strokeStyle = '#e76624'; ctx.lineWidth = 2.2; ctx.beginPath();
      for (let z = 0; z <= w.bottom; z++) {
        const e = log.find((q) => q.z === z), Tf = w.stableT ? w.stableT[z] : m.T[R.idx(w.x, w.y, z)];
        const T0 = e && e.tmud != null ? e.tmud : 40;
        const T = T0 + (Tf - T0) * heat;
        z ? ctx.lineTo(tx(T), Y((z + 0.5) * 100)) : ctx.moveTo(tx(T), Y((z + 0.5) * 100));
      }
      ctx.stroke();
    }
    // losses
    for (const e of log) {
      if (!e.loss) continue;
      const y0 = Y(e.z * 100), y1 = Y((e.z + 1) * 100);
      const f = Math.min(1, e.loss / 60);
      ctx.fillStyle = e.loss >= 60 ? '#dc3c3d' : '#fbb315';
      ctx.fillRect(tracks.loss[0], y0 + 1, (tracks.loss[1] - tracks.loss[0]) * f, y1 - y0 - 2);
      if (e.loss >= 60) { ctx.fillStyle = '#fff'; ctx.font = 'bold 10px system-ui'; ctx.fillText('TOTAL', tracks.loss[0] + 2, (y0 + y1) / 2 + 3); }
    }
    // legend
    ctx.font = '10px system-ui';
    const lg = [['#b48a6a', 'mud returns (cooled by drilling)'], ['#e76624', heat > 0 && heat < 1 ? 'heating up…' : 'stable formation temp.'], ['#338ced', 'boiling point for depth']];
    let lx = tracks.temp[0] + 4;
    lg.forEach(([c, t2], k) => { ctx.fillStyle = c; ctx.fillRect(lx, H - 44 + k * 12, 8, 8); ctx.fillStyle = '#9aa4b0'; ctx.fillText(t2, lx + 12, H - 37 + k * 12); });
  }

  // ---- the tablet overlay --------------------------------------------------------------
  function controls() {
    const g = game(), xr = g.unlocked.has('xray') || g.mode === 'sandbox';
    return `<div class="dev-ctl">
      <label>Show <select id="dv-prop">${Object.entries(PROPS).map(([k, v]) => `<option value="${k}" ${st.prop === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>Data <select id="dv-src">${Object.entries(SRCS).filter(([k]) => k !== 'xray' || xr).map(([k, v]) => `<option value="${k}" ${st.src === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <div class="dev-legend" id="dv-legend"></div></div>`;
  }
  function wireControls() {
    $('dv-prop').onchange = (e) => { st.prop = e.target.value; if (st.prop === 'res') game().flags.viewedMT = true; G.main.checkMissions(); render(); };
    $('dv-src').onchange = (e) => { st.src = e.target.value; if (st.src === 'interp') { game().flags.viewedInterp = true; if (!game().seenLessons.has('conceptual')) G.ui.lesson('conceptual'); } G.main.checkMissions(); render(); };
    $('dv-legend').innerHTML = G.ui.legendScale(st.prop);
  }

  const TABS = [['map', '🗺 Map'], ['section', '⛰ Section'], ['wells', '🛢️ Wells'], ['plant', '⚙ Plant'], ['inside', '🔬 Inside the plant'], ['grid', '📊 Grid'], ['notes', '📘 Notes']];
  function render() {
    const g = game(), el = $('device-body');
    $('device-tabs').innerHTML = TABS.map(([k, v]) => `<button data-tab="${k}" class="${st.tab === k ? 'on' : ''}">${v}</button>`).join('');
    renderExtra();
    if (st.tab === 'map') {
      el.innerHTML = `<div class="dev-row"><div><canvas id="dv-map" width="520" height="520"></canvas></div>
        <div class="dev-side">${controls()}
          <div class="slider"><span>Depth below ground</span><b id="dv-dv"></b><input type="range" id="dv-depth" min="50" max="2350" step="100" value="${st.depth}"></div>
          <p class="fine">Drag across the map to draw a <b>cross-section line</b> A→B, then open the Section tab. <button id="dv-me">Section through me</button></p>
          <p class="fine">White arrow = you. Dots: <span style="color:#ffb347">●</span> production <span style="color:#5fb3ff">●</span> injection <span style="color:#c9a8ff">●</span> monitoring, <span style="color:#5fe1ff">●</span> hot springs, <span style="color:#ff6b6b">■</span> MT recording. Checkered = no data yet.</p>
          <p class="fine" id="dv-hover">&nbsp;</p>
          <h4>🚩 Waypoint flags</h4><div id="dv-wps">${(g.waypoints || []).length ? g.waypoints.map((w) => `<div class="wp-row"><span style="color:${w.color}">⚑</span> <b>${w.name}</b> ${G.ui.km(w.x, w.y)}${w.z != null ? ` · ${w.z * 100}–${(w.z + 1) * 100} m deep` : ''} <button data-rm="${w.id}" title="Remove flag">✕</button></div>`).join('') : '<p class="fine">None yet. Pick the 🚩 tool (or press F) and click the ground or an underground block, in first person or the overhead view.</p>'}</div></div></div>`;
      wireControls();
      const cv = $('dv-map');
      let lay = drawMap(cv.getContext('2d'), cv.width, cv.height);
      $('dv-depth').oninput = (e) => { st.depth = +e.target.value; $('dv-dv').textContent = `${st.depth - 50}–${st.depth + 50} m`; lay = drawMap(cv.getContext('2d'), cv.width, cv.height); };
      $('dv-dv').textContent = `${st.depth - 50}–${st.depth + 50} m`;
      $('dv-me').onclick = () => { st.line = null; lay = drawMap(cv.getContext('2d'), cv.width, cv.height); };
      $('dv-wps').onclick = (e) => { const b = e.target.closest('[data-rm]'); if (b) { g.waypoints = g.waypoints.filter((w) => w.id !== +b.dataset.rm); render(); } };
      let drag = null;
      const toCell = (e) => { const r = cv.getBoundingClientRect(), sx = cv.width / r.width; return [((e.clientX - r.left) * sx - lay.ox) / lay.cs, ((e.clientY - r.top) * sx - lay.oy) / lay.cs]; };
      cv.onmousedown = (e) => { drag = toCell(e); };
      cv.onmousemove = (e) => {
        const [x, y] = toCell(e);
        if (drag && Math.hypot(x - drag[0], y - drag[1]) > 1) { st.line = { ax: drag[0], ay: drag[1], bx: x, by: y }; lay = drawMap(cv.getContext('2d'), cv.width, cv.height); }
        const xi = Math.floor(x), yi = Math.floor(y);
        if (xi >= 0 && yi >= 0 && xi < NX && yi < NY) $('dv-hover').textContent = `${(xi * 0.2).toFixed(1)} km E, ${(yi * 0.2).toFixed(1)} km S of the NW corner: ${fmt(val()(R.idx(xi, yi, Math.floor(st.depth / 100))))}`;
      };
      cv.onmouseup = () => { if (drag && st.line && !st.line.live) { drag = null; st.tab = 'section'; render(); } drag = null; };
    } else if (st.tab === 'section') {
      const L = sectionLine();
      el.innerHTML = `${controls()}<div><canvas id="dv-sec" width="900" height="420"></canvas></div>
        <p class="fine">${L.live ? 'Section along the direction you are facing — turn to swing it, or draw your own line on the Map tab.' : 'Your section line A→B. '} Depth is true scale (0–2.4 km). White lines: isotherms every 50 °C (bold ≥ 250 °C). Hover for values.
        <button id="dv-me">Section through me</button></p>`;
      wireControls();
      const cv = $('dv-sec'); drawSection(cv);
      cv.onmousemove = (e) => { const r = cv.getBoundingClientRect(), s = cv.width / r.width; drawSection(cv, { x: (e.clientX - r.left) * s, y: (e.clientY - r.top) * s }); };
      cv.onmouseleave = () => drawSection(cv);
      $('dv-me').onclick = () => { st.line = null; render(); };
    } else if (st.tab === 'wells') {
      const wells = g.tiles.filter((t) => t && t.well && t.type !== 'tg');
      if (!st.wellId || !wells.some((w) => w.id === st.wellId)) st.wellId = (wells.find((w) => w.status !== 'ready') || wells[wells.length - 1] || {}).id;
      el.innerHTML = `<div class="dev-row"><div class="dev-list">${wells.length ? wells.map((w) => `<button data-w="${w.id}" class="${w.id === st.wellId ? 'on' : ''}">${{ prod: '🛢️', inj: '💧', monitor: '📍' }[w.type]} #${w.id} <span class="fine">${statusText(w)}</span></button>`).join('') : '<p>No wells yet. Pick a drilling tool on the hotbar and place a rig.</p>'}</div>
        <div class="dev-main" id="dv-well"></div></div>`;
      el.querySelector('.dev-list').onclick = (e) => { const b = e.target.closest('button'); if (b) { st.wellId = +b.dataset.w; render(); } };
      const w = wells.find((q) => q.id === st.wellId);
      if (w) G.ui.wellPanel($('dv-well'), w);
    } else if (st.tab === 'plant') {
      el.innerHTML = '<div id="plant-body"></div>'; G.ui.plantPanel();
    } else if (st.tab === 'grid') {
      el.innerHTML = '<div class="tabs"><button data-tab="grid">⚡ Grid & energy sources</button><button data-tab="field">🌋 Your field</button></div><div id="dash-body"></div>';
      G.ui.drawDashIn(el);
    } else if (st.tab === 'inside') {
      G.explorer.render(el);
    } else if (st.tab === 'notes') {
      el.innerHTML = '<p>Your engineering handbook opens over the tablet.</p>'; G.ui.handbook();
    }
  }
  // game speed, perspective and the pause menu live on the computer's top bar
  function renderExtra() {
    const g = game();
    $('device-extra').innerHTML = `<span class="dev-speed">${G.SPEEDS.map((s, i) => `<button data-sp="${i}" class="${g.speed === i ? 'on' : ''}" title="${s.title || 'Game speed'}">${s.label}</button>`).join('')}</span>
      <span class="dev-skip"><button data-skip="1" title="Run one day, then carry on at the current speed">⏩ +1 day</button><button data-skip="7" title="Run one week, then carry on at the current speed">⏩ +7 days</button></span>
      <button data-act="view">${G.world.mode === 'fp' ? '🛰 Overhead view' : '🚶 First person'}</button><button data-act="menu">☰ Menu</button>`;
  }
  function statusText(w) {
    return { drilling: `drilling ${Math.round(w.depthM)} m`, paused: `paused at ${Math.round(w.depthM)} m`, casing: 'running casing', testing: 'injection test', heating: 'heating up', ready: `${Math.round((w.bottom + 1) * 100)} m` }[w.status] || w.status;
  }

  function open(tab) {
    if (tab) st.tab = tab;
    st.open = true; $('device').classList.remove('hidden');
    G.world.raiseDevice(true);
    $('side').classList.add('hidden');
    if (document.pointerLockElement) document.exitPointerLock();
    render();
  }
  function close() {
    if (!st.open) return;
    st.open = false; $('device').classList.add('hidden'); G.world.raiseDevice(false);
    G.ui.refreshCrosshair();
    G.main.resumeLook();
  }
  function toggle(tab) { if (st.open && (!tab || tab === st.tab)) close(); else open(tab); }
  let tick = 0;
  function refresh() { // called ~5×/s
    if (!st.open) return;
    tick++;
    if (document.activeElement && document.activeElement.matches('input[type=range], select')) return;
    if (tick % 5 === 0) renderExtra();
    if ((st.tab === 'wells' && tick % 5 === 0) || (st.tab === 'plant' && tick % 10 === 0) || (st.tab === 'map' && tick % 10 === 0 && !$('device').matches(':hover'))) render();
  }
  function init() {
    $('device-tabs').onclick = (e) => { const b = e.target.closest('button'); if (b) { st.tab = b.dataset.tab; render(); } };
    $('device-close').onclick = close;
    $('device-extra').onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.sp != null) { G.main.setSpeed(+b.dataset.sp); renderExtra(); }
      else if (b.dataset.skip) G.main.skip(+b.dataset.skip);
      else if (b.dataset.act === 'view') { const fp = G.world.mode === 'fp'; close(); G.main.setView(fp ? 'survey' : 'fp'); }
      else if (b.dataset.act === 'menu') { st.open = false; $('device').classList.add('hidden'); G.world.raiseDevice(false); G.main.openPause(); }
    };
  }

  G.device = { init, open, close, toggle, refresh, render, drawMini, drawWellLog, state: st, get isOpen() { return st.open; } };
})();
