/* ============================================================================
 * main.js — Game state, time loop, input, and player actions.
 * ==========================================================================*/
(function () {
  'use strict';
  const G = window.GEO;
  const R = G.reservoir, P = G.plant, UI = G.ui;
  const SAVE_KEY = 'deepheat-save-v1';

  const SPEEDS = [
    { label: '⏸', h: 0, step: 1, title: 'Pause (Space)' },
    { label: '1 day/s', h: 24, step: 1 },
    { label: '1 wk/s', h: 168, step: 3 },
    { label: '1 mo/s', h: 720, step: 7 },
    { label: '1 yr/s', h: 8760, step: 30 },
  ];

  const TOOLS = [
    { id: 'inspect', icon: '🔍', name: 'Inspect', desc: 'Click blocks, wells, buildings or hot springs to learn about them. Drag to move the camera.' },
    { id: 'mt', icon: '📡', name: 'MT survey', cost: 180e3, desc: 'Magnetotelluric survey: maps electrical resistivity in a 900 m wide strip down to the bottom of the model. Look for the conductive clay cap.' },
    { id: 'tg', icon: '🌡️', name: 'Temperature gradient hole', cost: P.drillCost(300, 'tg'), desc: 'A 300 m deep hole with a thermometer string. Cheap, fast — measures shallow temperatures.' },
    { id: 'prod', icon: '🛢️', name: 'Drill production well', desc: 'Drill a deep well to bring hot fluid up. Choose the depth carefully: you want HOT and PERMEABLE rock.' },
    { id: 'inj', icon: '💧', name: 'Drill injection well', desc: 'Drill a well to put used brine back into the reservoir. Not too close to your production wells!' },
    { id: 'pipe', icon: '➖', name: P.B.pipe.name, cost: P.B.pipe.cost, desc: P.B.pipe.desc },
    { id: 'separator', icon: '🌀', name: P.B.separator.name, cost: P.B.separator.cost, desc: P.B.separator.desc },
    { id: 'bpunit', icon: '💨', name: P.B.bpunit.name, cost: P.B.bpunit.cost, desc: P.B.bpunit.desc },
    { id: 'turbine', icon: '⚡', name: P.B.turbine.name, cost: P.B.turbine.cost, desc: P.B.turbine.desc },
    { id: 'cooling', icon: '🏭', name: P.B.cooling.name, cost: P.B.cooling.cost, desc: P.B.cooling.desc },
    { id: 'binary', icon: '♻️', name: P.B.binary.name, cost: P.B.binary.cost, desc: P.B.binary.desc },
    { id: 'direct', icon: '🌱', name: P.B.direct.name, cost: P.B.direct.cost, desc: P.B.direct.desc },
    { id: 'substation', icon: '🗼', name: P.B.substation.name, cost: P.B.substation.cost, desc: P.B.substation.desc },
    { id: 'demolish', icon: '💥', name: 'Demolish', desc: 'Remove a building (30% of its cost refunded) or plug and abandon a well.' },
  ];
  const BUILDINGS = ['pipe', 'separator', 'bpunit', 'turbine', 'cooling', 'binary', 'direct', 'substation'];

  const game = {
    running: false, speed: 1, hourAcc: 0, hour: 0, hourFrac: 0,
    tool: 'inspect', view: 'geology', xray: false, tiles: [], springs: [],
    plantOut: { netMW: 0, grossMW: 0, wells: {}, sources: [], co2: 0, heatMW: 0, nets: [] },
    avatar: { x: 10, target: 10, dir: 1, walking: false },
    money: 0, lastPrice: 0, flags: {}, stats: {}, unlocked: new Set(), seenLessons: new Set(),
    missionIdx: 0, hist: [], nextId: 1, resAcc: 0, dirty: true,
    wells() { return this.tiles.filter((t) => t && t.well); },
  };
  G.game = game;
  G.TOOLS = TOOLS; G.SPEEDS = SPEEDS;

  const canvas = document.getElementById('world');
  const ctx = canvas.getContext('2d');
  const cam = { x: 32, y: -3, ts: 26 };
  G.cam = cam;
  let rand = Math.random;

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    cam.dpr = dpr;
  }
  addEventListener('resize', resize); resize();

  // ---- New game / load ------------------------------------------------------
  function newGame(mode, seed) {
    document.getElementById('start').classList.add('hidden');
    document.getElementById('loading').classList.remove('hidden');
    const m = R.create(seed);
    R.naturalState(m, (f) => {
      document.getElementById('load-bar').style.width = (f * 100).toFixed(0) + '%';
      document.getElementById('load-text').textContent = `${(f * 100).toFixed(0)}% — ${(f * 38000).toFixed(0)} years simulated`;
    }, () => {
      Object.assign(game, {
        mode, seed, res: m, grid: G.grid.create(seed), tiles: new Array(R.NX).fill(null), hour: 0, hourAcc: 0,
        money: mode === 'sandbox' ? 2e9 : 45e6, flags: {}, missionIdx: 0, hist: [], nextId: 1, resAcc: 0,
        stats: { mtSurveys: 0, tgHoles: 0, yearsProducing: 0, daysProducing: 0, longCF: 0, revenue: 0, spent: 0 },
        settings: { psep: 7, binOut: 120, reinject: true },
        unlocked: new Set(mode === 'sandbox' ? TOOLS.map((t) => t.id).concat(['bigbore', 'stimulate', 'pump']) : ['inspect', 'demolish']),
        seenLessons: new Set(), view: 'geology', xray: false, tool: 'inspect', speed: 1,
      });
      rand = R.rng(seed * 31 + 7);
      // site office somewhere away from the springs
      updateSprings();
      let ox = 4;
      for (const c of [4, 6, R.NX - 6, 10]) if (!springAt(c)) { ox = c; break; }
      game.tiles[ox] = { type: 'office', id: game.nextId++ };
      game.avatar = { x: ox + 1.5, target: ox + 1.5, dir: 1, walking: false };
      cam.x = ox + 10; cam.y = -2;
      for (let z = 0; z < 1; z++) for (let x = 0; x < R.NX; x++) { m.knownRock[z * R.NX + x] = 1; }
      document.getElementById('loading').classList.add('hidden');
      startPlaying();
      solvePlant();
      if (mode === 'campaign') {
        UI.lesson('welcome', () => activateMission(0));
      } else {
        UI.lesson('welcome');
        game.missionIdx = G.content.MISSIONS.length; // no missions in sandbox
      }
      UI.refreshAll();
    });
  }

  function startPlaying() {
    game.running = true;
    for (const id of ['topbar', 'hotbar', 'mission', 'legend']) document.getElementById(id).classList.remove('hidden');
    if (game.mode === 'sandbox') document.getElementById('mission').classList.add('hidden');
  }

  function save() {
    try {
      const g = game.grid;
      const o = {
        v: 1, mode: game.mode, seed: game.seed, res: R.toJSON(game.res), tiles: game.tiles, hour: game.hour, money: game.money,
        flags: game.flags, stats: game.stats, settings: game.settings, unlocked: [...game.unlocked], seenLessons: [...game.seenLessons],
        missionIdx: game.missionIdx, hist: game.hist, nextId: game.nextId,
        grid: { hour: g.hour, wind: g.wind, cloud: g.cloud, lake: g.lake, dryYear: g.dryYear, hist: g.hist, days: g.days.slice(-800), totals: g.totals },
      };
      localStorage.setItem(SAVE_KEY, JSON.stringify(o));
      UI.toast('💾 Game saved in this browser.', 'good');
    } catch (e) { UI.toast('Could not save: ' + e.message, 'bad'); }
  }
  function hasSave() { try { return !!localStorage.getItem(SAVE_KEY); } catch (e) { return false; } }
  function load() {
    let o;
    try { o = JSON.parse(localStorage.getItem(SAVE_KEY)); } catch (e) { o = null; }
    if (!o) { UI.toast('No saved game found.', 'bad'); return; }
    const grid = G.grid.create(o.seed);
    Object.assign(grid, o.grid);
    Object.assign(game, {
      mode: o.mode, seed: o.seed, res: R.fromJSON(o.res), tiles: o.tiles, hour: o.hour, money: o.money, flags: o.flags, stats: o.stats,
      settings: o.settings, unlocked: new Set(o.unlocked), seenLessons: new Set(o.seenLessons), missionIdx: o.missionIdx, hist: o.hist,
      nextId: o.nextId, grid, hourAcc: 0, resAcc: 0,
    });
    rand = R.rng(o.seed * 31 + o.hour);
    document.getElementById('start').classList.add('hidden');
    updateSprings(); startPlaying(); solvePlant(); UI.closeModal(); UI.refreshAll();
    const off = game.tiles.findIndex((t) => t && t.type === 'office');
    cam.x = off + 10; cam.y = -2; game.avatar = { x: off + 1.5, target: off + 1.5, dir: 1 };
    UI.toast('Loaded saved game.', 'good');
  }

  // ---- Simulation ----------------------------------------------------------
  function solvePlant() {
    G.grid.geoNameplate = 0;
    game.plantOut = P.solve(game);
    // nameplate for capacity-factor: generator capacity that is connected to a substation
    let cap = 0;
    for (const n of P.networks(game.tiles)) {
      let gen = 0, sub = 0;
      for (const x of n.tiles) { const t = game.tiles[x]; if (['bpunit', 'turbine', 'binary'].includes(t.type)) gen += P.B[t.type].cap; if (t.type === 'substation') sub += P.B.substation.cap; }
      if (sub > 0) cap += Math.min(gen, sub);
    }
    game.nameplate = cap;
    game.grid.geoNameplate = game.plantOut.netMW > 0 || cap > 0 ? cap : 0;
    game.dirty = false;
  }

  function advanceHour() {
    const po = game.plantOut;
    const out = G.grid.stepHour(game.grid, po.netMW, po.co2);
    const income = out.geo * out.price + po.heatMW * 35;
    game.money += income;
    game.stats.revenue += income;
    game.lastPrice = out.price;
    game.lastHour = out;
    game.hour++;
    if (game.hour % 24 === 0) advanceDay();
  }

  function advanceDay() {
    const day = game.hour / 24;
    // drilling progress
    for (const t of game.tiles) {
      if (!t || !t.well || t.status !== 'drilling') continue;
      t.daysLeft -= 1;
      t.progress = 1 - t.daysLeft / t.daysTotal;
      if (t.daysLeft <= 0) completeWell(t);
    }
    P.updateOutages(game, 1, rand);
    // operating costs: O&M per installed MW, per well, and fines for dumping brine
    const wells = game.tiles.filter((t) => t && t.well && t.type !== 'tg' && t.status === 'ready').length;
    let opex = (game.nameplate * 90e3 + wells * 120e3 + 250e3) / 365;
    const dumped = game.plantOut.dumped || 0;
    if (dumped > 1) { opex += dumped * 86.4 * 3; game.stats.dumpDays = (game.stats.dumpDays || 0) + 1; }
    game.money -= opex;
    game.stats.opex = (game.stats.opex || 0) + opex;
    if (game.plantOut.netMW > 0) game.stats.daysProducing++;
    // reservoir time step
    game.resAcc++;
    if (game.resAcc >= SPEEDS[game.speed].step || game.speed === 0) {
      const dt = game.resAcc * 86400;
      R.step(game.res, dt, game.plantOut.sources);
      game.res.time += dt;
      game.resAcc = 0;
      updateSprings(true);
      for (const t of game.tiles) if (t && t.well && t.status === 'ready' && t.type !== 'tg') {
        const f = R.wellFeed(game.res, t); t.feedT = f.T; t.feedP = f.P;
      }
    }
    solvePlant();
    // monthly history
    if (day % 30 === 0) recordHistory();
    if (day % 365 === 0 && game.stats.daysProducing > 0) {
      game.stats.yearsProducing = Math.floor(game.stats.daysProducing / 365);
      const cf = G.grid.capacityFactors(game.grid, Math.min(3650, game.stats.daysProducing));
      game.stats.longCF = cf ? cf.geo : 0;
    }
    if (game.money < 0 && !game.flags.warnedDebt) { game.flags.warnedDebt = true; UI.toast('⚠ Your account is overdrawn! Earn income or demolish unused buildings.', 'bad'); }
    if (game.money > 0) game.flags.warnedDebt = false;
    checkMissions();
  }

  function recordHistory() {
    const m = game.res, po = game.plantOut;
    let qT = 0, q = 0;
    for (const id in po.wells) { const w = po.wells[id]; if (w.h != null && w.q > 0) { qT += w.q * w.T; q += w.q; } }
    // reservoir pressure change, averaged over hot reservoir cells (natural-state T > 200 °C)
    let dp = 0, n = 0;
    for (let i = 0; i < m.N; i++) if (m.Tns[i] > 200) { dp += m.P[i] - m.Pns[i]; n++; }
    const springFlow = game.springs.reduce((s, sp) => s + sp.flow, 0);
    game.hist.push({ t: game.hour / 8760, mw: po.netMW, prodT: q > 0 ? qT / q : null, dp: n ? dp / n / 1e5 : 0, springs: springFlow, q, inj: po.injected || 0 });
    if (game.hist.length > 2400) game.hist.shift();
  }

  function updateSprings(notify) {
    const m = game.res;
    const before = game.springs.length;
    // a spring is a local maximum of hot discharge; keep only the strongest few
    let out = [];
    for (let x = 0; x < R.NX; x++) {
      const f = m.topFlux[x], T = m.topT[x];
      if (f < 1.5 || T < 45) continue;
      const score = f * T;
      const nb = (k) => (k >= 0 && k < R.NX ? m.topFlux[k] * m.topT[k] : 0);
      if (score < nb(x - 1) || score < nb(x + 1)) continue;
      out.push({ x, flow: f, T, boiling: T > 96 || m.steamVent[x] > 5e5, score });
    }
    out.sort((a, b) => b.score - a.score);
    out = out.slice(0, 5).sort((a, b) => a.x - b.x);
    game.springs = out;
    if (notify && game.stats.daysProducing > 0) {
      if (out.length < before) { UI.toast('🥀 A hot spring has stopped flowing — reservoir pressure is dropping!', 'bad'); game.flags.springLost = true; }
    }
  }
  const springAt = (x) => game.springs.some((s) => s.x === x);

  // ---- Missions ------------------------------------------------------------
  function activateMission(i) {
    game.missionIdx = i;
    const M = G.content.MISSIONS[i];
    UI.refreshMission();
    if (M && M.lesson && !game.seenLessons.has(M.lesson)) UI.lesson(M.lesson);
  }
  function checkMissions() {
    if (game.mode !== 'campaign') return;
    const M = G.content.MISSIONS[game.missionIdx];
    if (!M) return;
    if (M.check(game)) {
      game.money += M.reward;
      for (const u of M.unlock) game.unlocked.add(u);
      UI.toast(`✅ Mission complete: <b>${M.title}</b>` + (M.reward ? ` — bonus $${(M.reward / 1e6).toFixed(0)}M` : '') + (M.unlock.length ? `<br>Unlocked: ${M.unlock.map((u) => (TOOLS.find((t) => t.id === u) || { name: u }).name).join(', ')}` : ''), 'good');
      UI.refreshHotbar();
      const next = game.missionIdx + 1;
      setTimeout(() => activateMission(next), 600);
      if (next >= G.content.MISSIONS.length) setTimeout(() => UI.victory(), 900);
    }
  }

  // ---- Actions -------------------------------------------------------------
  function spend(c) {
    if (game.money < c) { UI.toast(`Not enough funds — need $${UI.money(c)}.`, 'bad'); return false; }
    game.money -= c; game.stats.spent += c; return true;
  }
  function canPlace(x) {
    if (x < 0 || x >= R.NX) return false;
    if (game.tiles[x]) return false;
    if (springAt(x)) return false;
    return true;
  }
  function walkTo(x) { game.avatar.target = x + 0.5; }

  function placeBuilding(type, x) {
    if (!canPlace(x)) { UI.toast(springAt(x) ? 'Hot springs are protected — you cannot build on them.' : 'That spot is taken.', 'bad'); return; }
    if (!spend(P.B[type].cost)) return;
    game.tiles[x] = { type, id: game.nextId++, status: 'ready' };
    walkTo(x); solvePlant(); checkMissions(); UI.refreshSide();
  }

  function startDrill(kind, x, bottom, opts) {
    if (!canPlace(x)) { UI.toast(springAt(x) ? 'Hot springs are protected — drill elsewhere.' : 'That spot is taken.', 'bad'); return false; }
    const depthM = (bottom + 1) * R.DZ;
    const cost = P.drillCost(depthM, kind, opts.bigBore) + (opts.pump ? 1.2e6 : 0);
    if (!spend(cost)) return false;
    const days = P.drillDays(depthM, kind);
    game.tiles[x] = {
      type: kind, id: game.nextId++, well: true, x, bottom, status: 'drilling', progress: 0, daysLeft: days, daysTotal: days,
      bigBore: !!opts.bigBore, piMult: opts.bigBore ? 1.8 : 1, pump: !!opts.pump, cost, hist: [],
    };
    walkTo(x);
    UI.toast(`🛠 Drilling started: ${depthM} m ${kind === 'tg' ? 'temperature gradient hole' : kind === 'prod' ? 'production well' : 'injection well'} (${days} days).`);
    return true;
  }

  function completeWell(w) {
    const m = game.res;
    w.status = 'ready'; w.progress = 1;
    for (let z = 0; z <= w.bottom; z++) {
      const i = z * R.NX + w.x;
      m.knownT[i] = 1; m.knownRock[i] = 1;
    }
    if (w.type === 'tg') {
      game.stats.tgHoles++;
      const Tb = m.T[w.bottom * R.NX + w.x];
      const grad = (Tb - R.T_SURF) / (R.depth(w.bottom) / 1000);
      UI.toast(`🌡 TG hole done: ${Tb.toFixed(0)} °C at ${R.depth(w.bottom).toFixed(0)} m → gradient ≈ ${grad.toFixed(0)} °C/km ${grad > 150 ? '🔥 very hot!' : grad > 60 ? '(warm)' : '(normal crust ≈ 30)'}`, grad > 150 ? 'good' : '');
      if (game.view === 'geology') setView('temp');
    } else {
      const f = R.wellFeed(m, w);
      w.feedT = f.T; w.feedP = f.P; w.PI = f.PI;
      let msg = `🛢 Well complete at ${R.depth(w.bottom).toFixed(0)} m: feed zone ${f.T.toFixed(0)} °C, productivity ${(f.PI * 1e5).toFixed(1)} kg/s per bar.`;
      if (w.type === 'prod') {
        const d = R.wellDeliverability(m, w, game.settings.psep * 1e5 + 1.5e5);
        msg += d.q > 1 ? ` Well test: ${d.q.toFixed(0)} kg/s at ${(game.settings.psep + 1.5).toFixed(1)} bar.` : ' ⚠ It will not flow at the separator pressure — too cool or too tight.';
      }
      UI.toast(msg, f.T > 220 ? 'good' : '');
      if (!game.seenLessons.has('drilling')) UI.lesson('drilling');
      game.selected = { kind: 'well', x: w.x }; UI.refreshSide();
    }
    solvePlant(); checkMissions();
  }

  function mtSurvey(x) {
    if (!spend(180e3)) return;
    R.mtSurvey(game.res, x, 4);
    game.stats.mtSurveys++;
    walkTo(x);
    setView('res');
    UI.toast(`📡 MT survey complete around ${(x * R.DX / 1000).toFixed(1)} km. ${game.stats.mtSurveys < 3 && game.mode === 'campaign' && game.missionIdx === 1 ? `(${game.stats.mtSurveys}/3)` : ''}`);
    checkMissions();
  }

  function demolish(x) {
    const t = game.tiles[x];
    if (!t) return;
    if (t.type === 'office') { UI.toast('You need your site office!', 'bad'); return; }
    if (t.well) {
      game.tiles[x] = null;
      UI.toast(t.status === 'drilling' ? 'Drilling cancelled.' : 'Well plugged with cement and abandoned.');
    } else {
      const refund = P.B[t.type].cost * 0.3;
      game.money += refund; game.tiles[x] = null;
      UI.toast(`Demolished ${P.B[t.type].name}. Refund $${UI.money(refund)}.`);
    }
    if (game.selected && game.selected.x === x) game.selected = null;
    solvePlant(); UI.refreshSide();
  }

  function setView(v) {
    game.view = v;
    document.getElementById('tb-view').value = v;
    if (v === 'res') game.flags.viewedMT = true;
    UI.refreshLegend();
    checkMissions();
  }

  // ---- Input ---------------------------------------------------------------
  const toWorld = (ex, ey) => {
    const W = canvas.width / cam.dpr, H = canvas.height / cam.dpr;
    return { wx: (ex - W / 2) / cam.ts + cam.x, wy: (ey - H / 2) / cam.ts + cam.y };
  };
  let drag = null;
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('mousedown', (e) => { drag = { x: e.clientX, y: e.clientY, cx: cam.x, cy: cam.y, moved: false, btn: e.button }; });
  addEventListener('mousemove', (e) => {
    if (!game.running) return;
    if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 5) drag.moved = true;
      if (drag.moved) { cam.x = drag.cx - dx / cam.ts; cam.y = drag.cy - dy / cam.ts; clampCam(); }
    }
    if (e.target !== canvas) { game.hover = null; return; }
    const { wx, wy } = toWorld(e.clientX, e.clientY);
    const x = Math.floor(wx), z = Math.floor(wy);
    if (x < 0 || x >= R.NX || z >= R.NZ) { game.hover = null; return; }
    game.hover = { x, z };
    const tool = game.tool;
    game.ghost = BUILDINGS.includes(tool) ? tool : ['prod', 'inj', 'tg'].includes(tool) ? tool : null;
    if (game.ghost && z < 0) game.ghostOk = canPlace(x) && game.money >= ((P.B[tool] && P.B[tool].cost) || 0);
    if (game.ghost && z >= 0 && ['prod', 'inj', 'tg'].includes(tool)) { game.hover = { x, z: -1, depthZ: z }; game.ghostOk = canPlace(x); }
  });
  addEventListener('mouseup', (e) => {
    const d = drag; drag = null;
    if (!d || d.moved || e.target !== canvas || !game.running) return;
    if (d.btn !== 0) return;
    const { wx, wy } = toWorld(e.clientX, e.clientY);
    const x = Math.floor(wx), z = Math.floor(wy);
    if (x < 0 || x >= R.NX || z >= R.NZ || z < -G.render.SKY) return;
    click(x, z);
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const before = toWorld(e.clientX, e.clientY);
    cam.ts = Math.max(8, Math.min(64, cam.ts * (e.deltaY < 0 ? 1.12 : 1 / 1.12)));
    const after = toWorld(e.clientX, e.clientY);
    cam.x += before.wx - after.wx; cam.y += before.wy - after.wy; clampCam();
  }, { passive: false });
  function clampCam() {
    cam.x = Math.max(0, Math.min(R.NX, cam.x));
    cam.y = Math.max(-G.render.SKY + 2, Math.min(R.NZ - 2, cam.y));
  }
  const keys = {};
  addEventListener('keydown', (e) => {
    if (!game.running || e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    keys[e.key.toLowerCase()] = true;
    if (e.key === 'Escape') { if (!document.getElementById('modal').classList.contains('hidden')) UI.closeModal(); else selectTool('inspect'); }
    if (e.key === ' ') { e.preventDefault(); setSpeed(game.speed === 0 ? (game._lastSpeed || 1) : 0); }
    const n = '1234567890'.indexOf(e.key);
    if (n >= 0 && TOOLS[n]) selectTool(TOOLS[n].id);
    if (e.key === 'p') UI.togglePlant();
    if (e.key === 'd' && e.shiftKey) UI.dashboard();
    if (e.key === 'h') UI.handbook();
    if (e.key === 'v') { const vs = ['geology', 'temp', 'res', 'pressure', 'perm']; setView(vs[(vs.indexOf(game.view) + 1) % vs.length]); }
  });
  addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });

  function selectTool(id) {
    if (!game.unlocked.has(id)) {
      UI.toast('🔒 Locked — complete missions to unlock this.', 'bad'); return;
    }
    game.tool = id; UI.refreshHotbar();
  }

  function click(x, z) {
    const tool = game.tool;
    const t = game.tiles[x];
    if (tool === 'inspect') {
      if (z < 0) {
        if (t) game.selected = { kind: t.well ? 'well' : 'building', x };
        else if (springAt(x)) { game.selected = { kind: 'spring', x }; game.flags.inspectedSpring = true; checkMissions(); }
        else game.selected = null;
        game.selectedCell = null;
      } else {
        game.selectedCell = { x, z };
        game.selected = { kind: 'cell', x, z };
      }
      UI.refreshSide();
      return;
    }
    if (tool === 'mt') return mtSurvey(x);
    if (tool === 'demolish') return demolish(x);
    if (tool === 'tg') { startDrill('tg', x, 3, {}); return; }
    if (tool === 'prod' || tool === 'inj') {
      const depthZ = z >= 0 ? z : (game.hover && game.hover.depthZ) || 18;
      UI.drillDialog(tool, x, Math.max(6, depthZ));
      return;
    }
    if (BUILDINGS.includes(tool)) placeBuilding(tool, x);
  }

  function setSpeed(i) { if (game.speed) game._lastSpeed = game.speed; game.speed = i; UI.refreshTop(true); }

  // ---- Main loop ------------------------------------------------------------
  let last = performance.now(), uiT = 0;
  function frame(t) {
    const dt = Math.min(0.1, (t - last) / 1000); last = t;
    if (game.running) {
      const panSp = 18 * dt;
      if (keys['a'] || keys['arrowleft']) cam.x -= panSp;
      if (keys['d'] && !keys['shift'] || keys['arrowright']) cam.x += panSp;
      if (keys['w'] || keys['arrowup']) cam.y -= panSp;
      if (keys['s'] || keys['arrowdown']) cam.y += panSp;
      clampCam();
      const modalOpen = !document.getElementById('modal').classList.contains('hidden') && game.pauseOnModal;
      if (!modalOpen) {
        game.hourAcc += SPEEDS[game.speed].h * dt;
        let n = Math.floor(game.hourAcc);
        game.hourAcc -= n;
        const t0 = performance.now();
        while (n-- > 0) { advanceHour(); if (performance.now() - t0 > 40) { game.hourAcc = 0; break; } }
        game.hourFrac = game.hourAcc;
      }
      // engineer walks to where you build
      const av = game.avatar, d = av.target - av.x;
      av.walking = Math.abs(d) > 0.05;
      if (av.walking) { av.dir = Math.sign(d); av.x += Math.sign(d) * Math.min(Math.abs(d), 8 * dt); }
      ctx.setTransform(cam.dpr, 0, 0, cam.dpr, 0, 0);
      cam.W = canvas.width / cam.dpr; cam.H = canvas.height / cam.dpr;
      G.render.draw(ctx, game, cam, dt);
      uiT += dt;
      if (uiT > 0.2) { uiT = 0; UI.refreshTop(); UI.tickPanels(); }
    }
    requestAnimationFrame(frame);
  }

  // ---- Boot ----------------------------------------------------------------
  G.render.initTextures();
  G.main = { newGame, save, load, hasSave, setSpeed, selectTool, setView, solvePlant, startDrill, canPlace, springAt, checkMissions, demolish, SPEEDS, TOOLS, BUILDINGS, recordHistory };
  UI.init();
  requestAnimationFrame(frame);
})();
