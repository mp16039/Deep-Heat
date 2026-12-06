/* ============================================================================
 * main.js — Game state, time loop, first-person input, and player actions.
 * ==========================================================================*/
(function () {
  'use strict';
  const G = window.GEO;
  const R = G.reservoir, P = G.plant, UI = G.ui, W = G.world, S = G.sensors, D = G.device;
  const NX = R.NX, NY = R.NY, TS = W.S;
  const SAVE_KEY = 'deepheat3d-save-v2';
  const REACH = 90; // metres you can reach with a tool in first person

  const SPEEDS = [
    { label: '⏸', h: 0, step: 1, title: 'Pause (P)' },
    { label: '▶ Normal', h: 24 / 1200, step: 1, title: 'Normal speed: one day lasts 20 minutes, like Minecraft' },
    { label: '1 day/s', h: 24, step: 1, title: 'Fast-forward: one day per second (sky stays light)' },
    { label: '1 wk/s', h: 168, step: 3, title: 'Fastest: one week per second (sky stays light)' },
  ];

  const TOOLS = [
    { id: 'computer', icon: '💻', name: 'Field computer', desc: 'Your rugged field computer — maps, cross-sections, well logs, plant controls, grid dashboard, notes and game speed. Click to open it (Tab opens it with any tool). While it is open the mouse is yours to click with.' },
    { id: 'inspect', icon: '🔍', name: 'Inspect', desc: 'Look at the ground, buildings, hot springs or wells and click to see what you know about them. (E inspects with any tool.)' },
    { id: 'chem', icon: '🧪', name: P.B.chem.name, cost: P.B.chem.cost, desc: P.B.chem.desc + ' Click a hot spring.' },
    { id: 'mt', icon: '📡', name: P.B.mt.name, cost: P.B.mt.cost, desc: P.B.mt.desc + ' Place many stations in a grid to map the clay cap.' },
    { id: 'tg', icon: '🌡️', name: 'Temperature gradient hole', cost: P.drillCost(300, 'tg'), desc: 'A 300 m slim hole with a thermometer string. Cheap and fast — measures the shallow temperature gradient.' },
    { id: 'seismic', icon: '〰️', name: P.B.seismic.name, cost: P.B.seismic.cost, desc: P.B.seismic.desc + ' Records for 30 days, covering ~1.4 km around it.' },
    { id: 'monitor', icon: '📍', name: 'Monitoring well rig', desc: P.B.monitor.desc },
    { id: 'prod', icon: '🛢️', name: 'Production well rig', desc: 'Set up a drilling rig. You drill step by step, watching cuttings, mud temperatures and circulation losses, and decide where to case and when to stop.' },
    { id: 'inj', icon: '💧', name: 'Injection well rig', desc: 'Drill a well to return used brine to the reservoir. Not too close to your production wells!' },
    { id: 'pipe', icon: '➖', name: P.B.pipe.name, cost: P.B.pipe.cost, desc: P.B.pipe.desc },
    { id: 'separator', icon: '🌀', name: P.B.separator.name, cost: P.B.separator.cost, desc: P.B.separator.desc },
    { id: 'flash2', icon: '♨️', name: P.B.flash2.name, cost: P.B.flash2.cost, desc: P.B.flash2.desc },
    { id: 'bpunit', icon: '💨', name: P.B.bpunit.name, cost: P.B.bpunit.cost, desc: P.B.bpunit.desc },
    { id: 'turbine', icon: '⚡', name: P.B.turbine.name, cost: P.B.turbine.cost, desc: P.B.turbine.desc },
    { id: 'cooling', icon: '🏭', name: P.B.cooling.name, cost: P.B.cooling.cost, desc: P.B.cooling.desc },
    { id: 'binary', icon: '♻️', name: P.B.binary.name, cost: P.B.binary.cost, desc: P.B.binary.desc },
    { id: 'direct', icon: '🌱', name: P.B.direct.name, cost: P.B.direct.cost, desc: P.B.direct.desc },
    { id: 'substation', icon: '🗼', name: P.B.substation.name, cost: P.B.substation.cost, desc: P.B.substation.desc },
    { id: 'flag', icon: '🚩', name: 'Waypoint flag', desc: 'Mark a spot to come back to — from the overhead view, or on an underground block to mark that depth. In first person its light beam and distance show from anywhere. Click a flag again to remove it. (F drops one with any tool.)' },
    { id: 'demolish', icon: '💥', name: 'Demolish', desc: 'Remove a building (30% refund) or plug and abandon a well.' },
  ];
  const BUILDINGS = ['pipe', 'separator', 'flash2', 'bpunit', 'turbine', 'cooling', 'binary', 'direct', 'substation'];
  const RIGS = ['monitor', 'prod', 'inj'];
  const DRILLS = ['tg', 'monitor', 'prod', 'inj'];

  // ---- rig economics & drilling physics (simplified but real-world shaped) -----
  // penetration rate (m per rig-day, incl. trips) by rock type
  const ROP = [150, 70, 60, 36, 24, 45, 50];
  const RIG = {
    prod: { mob: 1.2e6, day: 95e3 }, inj: { mob: 1.0e6, day: 90e3 }, monitor: { mob: 0.4e6, day: 40e3 },
    casingPerM: 350, casingHours: 96, testHours: 24, testCost: 40e3,
  };
  const ALTER = (T) => (T < 70 ? 'unaltered' : T < 140 ? 'smectite clay' : T < 200 ? 'illite–smectite' : T < 240 ? 'illite + chlorite' : 'epidote + wairakite');

  const game = {
    running: false, speed: 1, hourAcc: 0, hour: 0, hourFrac: 0, tool: 'inspect', tiles: [], springs: [],
    plantOut: { netMW: 0, grossMW: 0, wells: {}, sources: [], co2: 0, heatMW: 0, nets: [] },
    money: 0, lastPrice: 0, flags: {}, stats: {}, unlocked: new Set(), seenLessons: new Set(),
    missionIdx: 0, hist: [], nextId: 1, resAcc: 0, dataVersion: 0, chemSamples: {}, rot: 0,
    sub: { on: false, prop: 'temp', src: 'measured', sx: 16, sy: 16, sz: 8, showX: true, showY: true, showZ: false },
    settings: { psep: 7, psep2: 2, binOut: 120, reinject: true, daylight: 'cycle' },
    wells() { return this.tiles.filter((t) => t && t.well); },
  };
  G.game = game;
  G.TOOLS = TOOLS; G.SPEEDS = SPEEDS;

  const canvas = document.getElementById('world');
  W.init(canvas);
  // graphics quality is a per-computer choice, remembered across games
  const GFX_KEY = 'deepheat-graphics';
  let gfx = 'high'; try { gfx = localStorage.getItem(GFX_KEY) || 'high'; } catch (e) { /* storage blocked */ }
  W.setQuality(gfx);
  function setGraphics(q) { try { localStorage.setItem(GFX_KEY, q); } catch (e) { /* ignore */ } W.setQuality(q); }
  function resize() { W.resize(innerWidth, innerHeight); }
  addEventListener('resize', resize); resize();
  let rand = Math.random;

  // ---- New game / load ------------------------------------------------------
  function spawnAtOffice() {
    const oc = game.tiles.findIndex((t) => t && t.type === 'office');
    const ox = oc % NX, oy = (oc / NX) | 0;
    const px = (ox + 0.5) * TS + (ox < NX / 2 ? 9 : -9), pz = (oy + 0.5) * TS + (oy < NY / 2 ? 9 : -9);
    const yaw = Math.atan2(-(NX / 2 * TS - px), -(NY / 2 * TS - pz));
    W.placePlayer(px, pz, yaw);
    W.focus(ox, oy);
  }
  function newGame(mode, seed) {
    document.getElementById('start').classList.add('hidden');
    document.getElementById('loading').classList.remove('hidden');
    const m = R.create(seed);
    R.naturalState(m, (f) => {
      document.getElementById('load-bar').style.width = (f * 100).toFixed(0) + '%';
      document.getElementById('load-text').textContent = `${(f * 100).toFixed(0)}% — ${(f * 24000).toFixed(0)} years simulated`;
    }, () => {
      Object.assign(game, {
        mode, seed, res: m, grid: G.grid.create(seed), tiles: new Array(R.NXY).fill(null), hour: 0, hourAcc: 0,
        money: mode === 'sandbox' ? 2e9 : 45e6, flags: {}, missionIdx: 0, hist: [], nextId: 1, resAcc: 0, dataVersion: 0, chemSamples: {},
        stats: { mtSurveys: 0, tgHoles: 0, chem: 0, yearsProducing: 0, daysProducing: 0, longCF: 0, revenue: 0, spent: 0 },
        settings: { psep: 7, psep2: 2, binOut: 120, reinject: true, daylight: (game.settings && game.settings.daylight) || 'cycle' },
        unlocked: new Set(mode === 'sandbox' ? TOOLS.map((t) => t.id).concat(['bigbore', 'stimulate', 'pump', 'xray']) : ['computer', 'inspect', 'flag', 'demolish']),
        seenLessons: new Set(), tool: 'inspect', speed: 1, selected: null, waypoints: [], wpNext: 0,
      });
      Object.assign(game.sub, { on: false, prop: 'temp', src: 'measured' });
      rand = R.rng(seed * 31 + 7);
      updateSprings();
      // the site office goes in a quiet corner
      let oc = 3 * NX + 3;
      for (const [x, y] of [[3, 3], [NX - 4, 3], [3, NY - 4], [NX - 4, NY - 4]]) {
        const near = game.springs.some((s) => Math.hypot((s.c % NX) - x, ((s.c / NX) | 0) - y) < 5);
        if (!near) { oc = y * NX + x; break; }
      }
      game.tiles[oc] = { type: 'office', id: game.nextId++, rot: (oc % NX) < NX / 2 ? 0 : 2 };
      for (let c = 0; c < R.NXY; c++) m.knownRock[c] = 1; // you can see the surface soil
      document.getElementById('loading').classList.add('hidden');
      W.buildTerrain(game);
      spawnAtOffice(); setView('fp');
      startPlaying(); solvePlant(); W.rebuild(game); W.refreshSubsurface(game);
      fastForward(8); // start at 8 am
      if (mode === 'campaign') UI.lesson('welcome', () => activateMission(0));
      else { UI.lesson('welcome'); game.missionIdx = G.content.MISSIONS.length; }
      UI.refreshAll();
    });
  }

  function startPlaying() {
    game.running = true;
    for (const id of ['topbar', 'hotbar', 'mission', 'crosshair']) document.getElementById(id).classList.remove('hidden');
    if (game.mode === 'sandbox') document.getElementById('mission').classList.add('hidden');
  }

  function save() {
    try {
      const g = game.grid;
      const o = {
        v: 3, mode: game.mode, seed: game.seed, res: R.toJSON(game.res), quakes: game.res.quakes || [], tiles: game.tiles, hour: game.hour, money: game.money,
        flags: game.flags, stats: game.stats, settings: game.settings, unlocked: [...game.unlocked], seenLessons: [...game.seenLessons],
        missionIdx: game.missionIdx, hist: game.hist, nextId: game.nextId, chemSamples: game.chemSamples,
        waypoints: game.waypoints, wpNext: game.wpNext, speed: game.speed,
        player: { x: W.player.x, z: W.player.z, yaw: W.player.yaw },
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
    const res = R.fromJSON(o.res); res.quakes = o.quakes;
    Object.assign(game, {
      mode: o.mode, seed: o.seed, res, tiles: o.tiles, hour: o.hour, money: o.money, flags: o.flags, stats: o.stats,
      settings: Object.assign({ daylight: 'day' }, o.settings), unlocked: new Set(['computer', 'flag'].concat(o.unlocked)), waypoints: o.waypoints || [], wpNext: o.wpNext || 0, speed: Math.min(o.speed == null ? 1 : o.speed, SPEEDS.length - 1), seenLessons: new Set(o.seenLessons), missionIdx: o.missionIdx, hist: o.hist,
      nextId: o.nextId, grid, hourAcc: 0, resAcc: 0, chemSamples: o.chemSamples || {}, dataVersion: 1, selected: null,
    });
    rand = R.rng(o.seed * 31 + o.hour);
    document.getElementById('start').classList.add('hidden');
    updateSprings(); W.buildTerrain(game);
    if (o.player) W.placePlayer(o.player.x, o.player.z, o.player.yaw); else spawnAtOffice();
    setView('fp');
    startPlaying(); solvePlant(); W.rebuild(game); W.refreshSubsurface(game); UI.closeModal(); UI.refreshAll();
    UI.toast('Loaded saved game.', 'good');
  }

  // ---- Simulation ----------------------------------------------------------
  function solvePlant() {
    game.plantOut = P.solve(game);
    computeNets();
    W.setWarnings(game, game.tiles.map((t, c) => { const ci = t && connectionInfo(c); return ci && !ci.ok ? c : -1; }).filter((c) => c >= 0));
    let cap = 0;
    for (const n of P.networks(game.tiles)) {
      let gen = 0, sub = 0;
      for (const c of n.tiles) { const t = game.tiles[c]; if (['bpunit', 'turbine', 'binary'].includes(t.type)) gen += P.B[t.type].cap; if (t.type === 'substation') sub += P.B.substation.cap; }
      if (sub > 0) cap += Math.min(gen, sub);
    }
    game.nameplate = cap;
    game.grid.geoNameplate = cap;
  }

  function advanceHour() {
    const po = game.plantOut;
    const out = G.grid.stepHour(game.grid, po.netMW, po.co2);
    const income = out.geo * out.price + po.heatMW * 35;
    game.money += income; game.stats.revenue += income;
    game.lastPrice = out.price; game.lastHour = out;
    for (const t of game.tiles) if (t && t.well && t.type !== 'tg' && t.status !== 'ready') rigHour(t);
    game.hour++;
    if (game.hour % 24 === 0) advanceDay();
  }

  // ---- Staged drilling ------------------------------------------------------------
  function rigCost(w, frac) { const c = RIG[w.type].day * (w.bigBore ? 1.35 : 1) * frac / 24; game.money -= c; game.stats.spent += c; w.cost += c; }
  function rigHour(w) {
    const m = game.res;
    switch (w.status) {
      case 'drilling': {
        const zc = Math.min(R.NZ - 1, Math.floor(w.depthM / R.DZ));
        const rate = ROP[m.rock[R.idx(w.x, w.y, zc)]] * (w.type === 'monitor' ? 1.3 : 1) * (w.bigBore ? 0.85 : 1);
        w.depthM = Math.min(R.NZ * R.DZ, w.depthM + rate / 24);
        rigCost(w, 1);
        while (Math.floor(w.depthM / R.DZ) > w.bottom + 1 || (w.depthM >= R.NZ * R.DZ && w.bottom < R.NZ - 1)) enterLayer(w, w.bottom + 1);
        if (w.depthM >= R.NZ * R.DZ - 0.01 && w.status === 'drilling') { w.status = 'paused'; UI.toast(`🛑 Rig #${w.id} reached 2.4 km — the base of the model. Complete the well.`); }
        if (game.hour % 6 === 0) W.rebuild(game);
        break;
      }
      case 'paused': rigCost(w, 0.5); break;
      case 'casing':
        rigCost(w, 1);
        if (--w.opLeft <= 0) {
          w.casing = w.bottom; w.status = 'paused';
          UI.toast(`🔩 Production casing cemented to ${(w.bottom + 1) * R.DZ} m in well #${w.id}. Resume drilling to make the open hole below it.`, 'good');
          W.rebuild(game);
        }
        break;
      case 'testing':
        rigCost(w, 1);
        if (--w.opLeft <= 0) {
          const f = R.wellFeed(m, { ...w, casing: w.casing != null ? w.casing : -1 });
          const II = f.PI * 1e5;
          (w.tests = w.tests || []).push({ depth: Math.round(w.depthM), II });
          w.status = 'paused';
          UI.toast(`💧 Injection test #${w.id} at ${Math.round(w.depthM)} m: injectivity ${II.toFixed(1)} kg/s/bar ${II > 4 ? '— excellent, permeable!' : II > 1.5 ? '— good.' : II > 0.5 ? '— modest.' : '— tight.'}`, II > 1.5 ? 'good' : '');
        }
        break;
      case 'heating':
        if (--w.heatLeft <= 0) { completeWell(w); W.rebuild(game); }
        break;
    }
  }
  function enterLayer(w, z) {
    const m = game.res, i = R.idx(w.x, w.y, z);
    w.bottom = z;
    m.knownRock[i] = 1; game.dataVersion++;
    const Tf = m.T[i], k = Math.log10(m.kx[i]), d = (z + 1) * R.DZ;
    const loss = k >= -13.3 ? Math.min(90, 60 + (k + 13.3) * 40) : k >= -14.2 ? 8 + (k + 14.2) * 45 : 0;
    const total = loss >= 60;
    const tmud = total ? null : Math.min(110, 25 + (Tf - 25) * (0.26 + 0.1 * rand()) * Math.min(1, 0.35 + d / 1800));
    const e = { z, rock: m.rock[i], tmud, loss: Math.round(loss), alt: ALTER(Tf) };
    if (total) e.swl = Math.round(R.depth(z) - (m.P[i] - R.PATM) / (990 * 9.81));
    w.log.push(e);
    if (e.alt === 'epidote + wairakite' && !w.sawEpidote) { w.sawEpidote = true; UI.toast(`🪨 Well #${w.id} at ${d} m: epidote in the cuttings — this mineral only forms above ~240 °C!`, 'good'); }
    if (total && w.status === 'drilling') {
      UI.toast(`🌊 Well #${w.id}: TOTAL LOSS OF CIRCULATION at ${d} m — the mud is vanishing into open fractures. A permeable feed zone! Standing water level ≈ ${Math.max(0, e.swl)} m.`, 'good');
      if (w.autoStop) w.status = 'paused';
    } else if (loss > 0 && w.log.filter((q) => q.loss > 0).length === 1) UI.toast(`Well #${w.id}: partial mud losses at ${d} m (${e.loss} L/s) — some permeability.`);
  }
  function rigAction(w, act) {
    if (!w || !w.well) return;
    if (act === 'pause' && w.status === 'drilling') w.status = 'paused';
    else if (act === 'drill' && w.status === 'paused') { if (w.depthM >= R.NZ * R.DZ - 0.01) return UI.toast('Already at the base of the model.', 'bad'); w.status = 'drilling'; }
    else if (act === 'casing' && w.status === 'paused') {
      if (w.casing != null) return UI.toast('This well already has its production casing.', 'bad');
      if (w.bottom < 1) return UI.toast('Drill deeper first.', 'bad');
      const steel = RIG.casingPerM * (w.bottom + 1) * R.DZ;
      if (!spend(steel)) return;
      w.cost += steel; w.status = 'casing'; w.opLeft = RIG.casingHours;
      UI.toast(`🔩 Running ${(w.bottom + 1) * R.DZ} m of production casing and cementing it ($${UI.money(steel)} steel + 4 rig days).`);
    } else if (act === 'test' && w.status === 'paused') {
      if (!spend(RIG.testCost)) return;
      w.status = 'testing'; w.opLeft = RIG.testHours;
    } else if (act === 'complete' && w.status === 'paused') {
      if (w.bottom < 2) return UI.toast('The hole is too shallow to complete.', 'bad');
      if (w.casing == null) {
        let cz = -1; for (let z = 0; z < w.bottom; z++) if (game.res.rock[R.idx(w.x, w.y, z)] === 1) cz = z;
        w.casing = cz >= 0 ? cz : Math.max(0, w.bottom - 3);
        UI.toast(`⚠ No casing was run, so the crew cased the hole to ${(w.casing + 1) * R.DZ} m before completing. Next time choose your casing depth from the cuttings!`);
      }
      if (w.casing >= w.bottom) return UI.toast('The casing covers the whole hole — drill deeper to make an open-hole section.', 'bad');
      w.status = 'heating'; w.heatTotal = w.heatLeft = (w.type === 'monitor' ? 5 : 10) * 24;
      UI.toast(`🏁 Rig released from well #${w.id}. The well is heating up — temperature & pressure logs in ${w.heatTotal / 24} days.`);
      W.rebuild(game);
    }
    UI.refreshSide(); if (D.isOpen) D.render();
  }

  function advanceDay() {
    const day = game.hour / 24;
    let rebuild = false;
    for (let c = 0; c < game.tiles.length; c++) {
      const t = game.tiles[c];
      if (!t) continue;
      if (t.type === 'tg' && t.status === 'drilling') {
        t.daysLeft -= 1; t.progress = 1 - t.daysLeft / t.daysTotal;
        if (t.daysLeft <= 0) { completeWell(t); rebuild = true; }
      }
      if (t.type === 'mt' && --t.daysLeft <= 0) { // recording finished
        R.mtStation(game.res, c % NX, (c / NX) | 0);
        game.stats.mtSurveys++; game.dataVersion++;
        game.tiles[c] = null; rebuild = true;
        if (game.stats.mtSurveys === 1 || game.stats.mtSurveys % 5 === 0) UI.toast(`📡 MT data in — ${game.stats.mtSurveys} station${game.stats.mtSurveys > 1 ? 's' : ''} recorded. See them on your tablet (Tab) → Map → Resistivity.`);
        checkMissions();
      }
      if (t.type === 'seismic' && t.daysLeft > 0 && --t.daysLeft <= 0) {
        const n = S.microseismic(game.res, c % NX, (c / NX) | 0, rand);
        game.dataVersion++;
        UI.toast(`〰️ Microseismic array recorded ${n} tiny earthquakes. They trace permeable fractures — see them on your tablet map and in the section.`, n > 20 ? 'good' : '');
        game.flags.seismicDone = true; rebuild = true;
        if (!game.seenLessons.has('seismic')) UI.lesson('seismic');
      }
    }
    P.updateOutages(game, 1, rand);
    const wells = game.tiles.filter((t) => t && t.well && (t.type === 'prod' || t.type === 'inj') && t.status === 'ready').length;
    let opex = (game.nameplate * 90e3 + wells * 120e3 + 250e3) / 365;
    const dumped = game.plantOut.dumped || 0;
    if (dumped > 1) opex += dumped * 86.4 * 3;
    game.money -= opex;
    if (game.plantOut.netMW > 0) game.stats.daysProducing++;
    game.resAcc++;
    if (game.resAcc >= SPEEDS[game.speed].step || game.speed === 0) {
      const dt = game.resAcc * 86400;
      R.step(game.res, dt, game.plantOut.sources, 4);
      game.res.time += dt; game.resAcc = 0;
      const nBefore = game.springs.length;
      updateSprings(true);
      if (game.springs.length !== nBefore) rebuild = true;
      if (game.sub.on && (game.sub.prop === 'temp' || game.sub.prop === 'pressure')) W.refreshSubsurface(game);
    }
    solvePlant();
    if (rebuild) { W.rebuild(game); W.refreshSubsurface(game); }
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
    let dp = 0, n = 0;
    for (let i = 0; i < m.N; i++) if (m.Tns[i] > 200) { dp += m.P[i] - m.Pns[i]; n++; }
    game.hist.push({ t: game.hour / 8760, mw: po.netMW, prodT: q > 0 ? qT / q : null, dp: n ? dp / n / 1e5 : 0, springs: game.springs.reduce((s, sp) => s + sp.flow, 0), q, inj: po.injected || 0 });
    if (game.hist.length > 2400) game.hist.shift();
    for (const t of game.tiles) if (t && t.well && t.status === 'ready' && t.type !== 'tg') {
      t.hist = t.hist || []; const pw = po.wells[t.id]; const f = R.wellFeed(m, t);
      t.hist.push({ t: game.hour / 8760, T: f.T, P: f.P / 1e5, q: pw ? pw.q : 0 });
      if (t.hist.length > 600) t.hist.shift();
    }
  }

  function updateSprings(notify) {
    const m = game.res, before = game.springs.length;
    let out = [];
    for (let c = 0; c < R.NXY; c++) {
      const f = m.topFlux[c], T = m.topT[c];
      if (f < 1.2 || T < 45) continue;
      const score = f * T, x = c % NX, y = (c / NX) | 0;
      let isMax = true;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= NX || yy >= NY) continue;
        const k = yy * NX + xx;
        if (m.topFlux[k] * m.topT[k] > score) { isMax = false; break; }
      }
      if (isMax) out.push({ c, flow: f, T, boiling: T > 96 || m.steamVent[c] > 5e5, score });
    }
    out.sort((a, b) => b.score - a.score);
    out = out.slice(0, 6);
    const extra = [];
    for (const sp of out.slice(0, 2)) {
      const x = sp.c % NX, y = (sp.c / NX) | 0;
      for (const [dx, dy] of [[2, 1], [-1, 2], [1, -2]]) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= NX || yy >= NY) continue;
        const k = yy * NX + xx;
        if (m.topFlux[k] > 1.2 && m.topT[k] > 45 && !out.some((s) => s.c === k) && !extra.some((s) => s.c === k)) extra.push({ c: k, flow: m.topFlux[k], T: m.topT[k], boiling: m.topT[k] > 96, score: 0 });
      }
    }
    game.springs = out.concat(extra).filter((s) => !game.tiles[s.c]);
    if (notify && game.stats.daysProducing > 0 && game.springs.length < before) {
      UI.toast('🥀 A hot spring has stopped flowing — reservoir pressure is dropping!', 'bad'); game.flags.springLost = true;
    }
  }
  const springAt = (c) => game.springs.some((s) => s.c === c);

  // ---- Missions ------------------------------------------------------------
  function activateMission(i) {
    game.missionIdx = i;
    const M = G.content.MISSIONS[i];
    UI.refreshMission();
    if (M && M.lesson && !game.seenLessons.has(M.lesson)) UI.lesson(M.lesson);
  }
  let completing = false;
  function checkMissions() {
    if (game.mode !== 'campaign' || completing) return;
    const M = G.content.MISSIONS[game.missionIdx];
    if (!M || !M.check(game)) return;
    completing = true;
    game.money += M.reward;
    for (const u of M.unlock) game.unlocked.add(u);
    UI.toast(`✅ Mission complete: <b>${M.title}</b>` + (M.reward ? ` — bonus $${(M.reward / 1e6).toFixed(0)}M` : '') + (M.unlock.length ? `<br>Unlocked: ${M.unlock.map((u) => (TOOLS.find((t) => t.id === u) || { name: u }).name).join(', ')}` : ''), 'good');
    UI.refreshHotbar();
    const next = game.missionIdx + 1;
    setTimeout(() => { completing = false; activateMission(next); if (next >= G.content.MISSIONS.length) UI.victory(); }, 700);
  }

  // ---- Actions -------------------------------------------------------------
  function spend(c) {
    if (game.money < c) { UI.toast(`Not enough funds — need $${UI.money(c)}.`, 'bad'); return false; }
    game.money -= c; game.stats.spent += c; return true;
  }
  const canPlace = (c) => c >= 0 && c < R.NXY && !game.tiles[c] && !springAt(c);
  const placeMsg = (c) => (springAt(c) ? 'Hot springs are protected — you cannot build on them.' : 'That spot is taken.');

  function placeBuilding(type, x, y) {
    const c = y * NX + x;
    if (!canPlace(c)) { UI.toast(placeMsg(c), 'bad'); return; }
    if (!spend(P.B[type].cost)) return;
    const id = game.nextId++;
    game.tiles[c] = { type, id, status: 'ready', rot: game.rot };
    W.animateBuild(id);
    if (type !== 'pipe' && game.settings.autoPipe !== false) {
      computeNets();
      const ni = netInfo.netOf[c];
      if (!(netInfo.nets[ni].tiles.length > 1 && usefulFor(game.tiles[c])(netInfo.nets[ni]))) autoConnect(c, true);
    }
    solvePlant(); W.rebuild(game); checkMissions(); UI.refreshSide();
  }

  // ---- Plant connections --------------------------------------------------------
  // Buildings work together when they touch side by side (pipes bridge gaps).
  // netInfo says which network each tile is in and what each network contains.
  const PLANT = new Set(['separator', 'flash2', 'bpunit', 'turbine', 'cooling', 'binary', 'direct', 'substation']);
  let netInfo = { netOf: new Int32Array(R.NXY).fill(-1), nets: [] };
  function computeNets() {
    const nets = P.networks(game.tiles), netOf = new Int32Array(R.NXY).fill(-1);
    netInfo = {
      netOf,
      nets: nets.map((n, i) => {
        const has = {};
        for (const c of n.tiles) {
          netOf[c] = i; const t = game.tiles[c];
          const k = t.well ? (t.status === 'ready' ? t.type : 'rig') : t.type;
          has[k] = (has[k] || 0) + 1;
        }
        return { tiles: n.tiles, has };
      }),
    };
    return netInfo;
  }
  const GEN = ['bpunit', 'turbine', 'binary'];
  const NEED = {
    prod: [[['separator', 'binary'], 'a separator'], [GEN, 'a turbine or binary unit'], [['substation'], 'a substation']],
    flash2: [[['separator'], 'a separator'], [['turbine', 'bpunit'], 'a steam turbine']],
    separator: [[['prod'], 'a production well'], [GEN, 'a turbine or binary unit'], [['substation'], 'a substation']],
    bpunit: [[['prod'], 'a production well'], [['separator'], 'a separator'], [['substation'], 'a substation']],
    turbine: [[['prod'], 'a production well'], [['separator'], 'a separator'], [['substation'], 'a substation'], [['cooling'], 'a cooling tower (optional, doubles its output)']],
    cooling: [[['turbine'], 'a steam turbine hall']],
    binary: [[['prod'], 'a production well'], [['substation'], 'a substation']],
    substation: [[GEN, 'a turbine or binary unit']],
    inj: [[['prod'], 'a production well'], [['separator', 'binary'], 'a separator or binary unit']],
    direct: [[['prod'], 'a production well'], [['separator', 'binary'], 'a separator']],
  };
  // what is this building still missing from its network?
  function connectionInfo(c) {
    const t = game.tiles[c];
    if (!t || !NEED[t.type] || (t.well && t.status !== 'ready')) return null;
    const ni = netInfo.netOf[c], has = ni >= 0 ? netInfo.nets[ni].has : {};
    const missing = NEED[t.type].filter(([any]) => !any.some((k) => has[k])).map(([, label]) => label);
    const required = missing.filter((m) => !m.includes('optional'));
    return { missing, required, ok: required.length === 0, alone: ni < 0 || netInfo.nets[ni].tiles.length === 1 };
  }
  // shortest run of pipes over empty ground from the tiles `fromTiles` to a network that passes `want`
  function pipeRoute(fromTiles, want, maxLen) {
    const own = new Set(fromTiles), prev = new Map(), q = [];
    for (const s of fromTiles) { prev.set(s, -1); q.push([s, 0]); }
    for (let h = 0; h < q.length; h++) {
      const [k, d] = q[h], x = k % NX, y = (k / NX) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= NX || yy >= NY) continue;
        const j = yy * NX + xx;
        if (prev.has(j) || own.has(j)) continue;
        const ni = netInfo.netOf[j];
        if (ni >= 0 && game.tiles[j] && want(netInfo.nets[ni])) { // found: walk back to collect the pipe tiles
          const path = []; let p = k;
          while (p >= 0 && !own.has(p)) { path.push(p); p = prev.get(p); }
          return path;
        }
        if (d < maxLen && canPlace(j)) { prev.set(j, k); q.push([j, d + 1]); }
      }
    }
    return null;
  }
  // a network worth joining: one with plant equipment (or, for a new building, wells)
  const usefulFor = (t) => (net) => Object.keys(net.has).some((k) => PLANT.has(k) || (!t.well && (k === 'prod' || k === 'inj')));
  const planCache = { key: '', val: null };
  function planConnection(c, type) { // for the hologram preview before you build
    const key = `${type}:${c}:${game.tiles.reduce((a, t) => a + (t ? 1 : 0), 0)}`;
    if (planCache.key === key) return planCache.val;
    const was = game.tiles[c];
    game.tiles[c] = { type, status: 'ready' };
    computeNets();
    const ni = netInfo.netOf[c], t = game.tiles[c];
    const direct = netInfo.nets[ni].tiles.length > 1 && usefulFor(t)(netInfo.nets[ni]);
    const path = direct ? [] : pipeRoute(netInfo.nets[ni].tiles, usefulFor(t), 14);
    game.tiles[c] = was; computeNets();
    planCache.key = key; planCache.val = { direct, path };
    return planCache.val;
  }
  function autoConnect(c, quiet) {
    const t = game.tiles[c]; if (!t) return false;
    computeNets();
    const ni = netInfo.netOf[c];
    const path = pipeRoute(ni >= 0 ? netInfo.nets[ni].tiles : [c], usefulFor(t), 14);
    if (!path) { if (!quiet) UI.toast('🔗 No part of your plant is close enough (14 tiles) to connect to.', 'bad'); return false; }
    if (!path.length) return true;
    const cost = path.length * P.B.pipe.cost;
    if (game.money < cost) { if (!quiet) UI.toast(`🔗 Connecting needs ${path.length} pipes ($${UI.money(cost)}) — not enough funds.`, 'bad'); return false; }
    game.money -= cost; game.stats.spent += cost;
    for (const j of path) { const id = game.nextId++; game.tiles[j] = { type: 'pipe', id, status: 'ready', rot: 0 }; W.animateBuild(id); }
    UI.toast(`🔗 Laid ${path.length} pipe segment${path.length > 1 ? 's' : ''} ($${UI.money(cost)}) to join your plant.`, 'good');
    solvePlant(); W.rebuild(game); UI.refreshSide(); checkMissions();
    return true;
  }

  function placeSensor(type, x, y) {
    const c = y * NX + x;
    if (type === 'chem') {
      if (!springAt(c)) { UI.toast('🧪 Aim at a hot spring to sample it.', 'bad'); return; }
      game.selected = { kind: 'spring', c };
      if (!game.chemSamples[c]) {
        if (!spend(P.B.chem.cost)) return;
        game.chemSamples[c] = S.geochem(game.res, x, y, rand);
        game.stats.chem++;
        UI.toast(`🧪 Lab results: silica geothermometer ≈ ${game.chemSamples[c].silica.toFixed(0)} °C. The water was this hot somewhere deep below!`, 'good');
      }
      UI.refreshSide(); checkMissions();
      return;
    }
    if (!canPlace(c)) { UI.toast(placeMsg(c), 'bad'); return; }
    if (!spend(P.B[type].cost)) return;
    const id = game.nextId++;
    game.tiles[c] = { type, id, status: 'ready', daysLeft: type === 'mt' ? 2 : 30 };
    W.animateBuild(id); W.rebuild(game);
  }

  // temperature-gradient holes: quick fixed-depth slim holes
  function startDrill(kind, x, y, bottom, opts) {
    if (kind !== 'tg') return startRig(kind, x, y, opts || {});
    const c = y * NX + x;
    if (!canPlace(c)) { UI.toast(placeMsg(c), 'bad'); return false; }
    const depthM = (bottom + 1) * R.DZ, cost = P.drillCost(depthM, 'tg');
    if (!spend(cost)) return false;
    const days = P.drillDays(depthM, 'tg');
    game.tiles[c] = { type: 'tg', id: game.nextId++, well: true, x, y, bottom, status: 'drilling', progress: 0, daysLeft: days, daysTotal: days, cost, hist: [] };
    W.rebuild(game);
    UI.toast(`🛠 Drilling a ${depthM} m temperature gradient hole (${days} days).`);
    return true;
  }
  // deep wells: mobilise a rig, then drill step by step
  function startRig(kind, x, y, opts) {
    const c = y * NX + x;
    if (!canPlace(c)) { UI.toast(placeMsg(c), 'bad'); return false; }
    const mob = RIG[kind].mob * (opts.bigBore ? 1.35 : 1) + (opts.pump ? 1.2e6 : 0);
    if (!spend(mob)) return false;
    const id = game.nextId++;
    game.tiles[c] = {
      type: kind, id, well: true, x, y, bottom: -1, depthM: 0, casing: null, status: 'drilling', log: [], tests: [], autoStop: opts.autoStop !== false,
      bigBore: !!opts.bigBore, piMult: opts.bigBore ? 1.8 : 1, pump: !!opts.pump, cost: mob, hist: [], rot: game.rot,
    };
    W.animateBuild(id); W.rebuild(game);
    UI.toast(`🛠 Rig #${id} mobilised and spudded in. Watch the drilling log on your tablet (Tab → Wells).`);
    if (!game.seenLessons.has('rig')) UI.lesson('rig');
    return true;
  }

  function completeWell(w) {
    const m = game.res;
    w.status = 'ready'; w.progress = 1;
    for (let z = 0; z <= w.bottom; z++) { const i = R.idx(w.x, w.y, z); m.knownT[i] = 1; m.knownRock[i] = 1; }
    game.dataVersion++;
    if (w.type === 'tg') {
      game.stats.tgHoles++;
      const Tb = m.T[R.idx(w.x, w.y, w.bottom)];
      const grad = (Tb - R.T_SURF) / (R.depth(w.bottom) / 1000);
      UI.toast(`🌡 TG hole done: ${Tb.toFixed(0)} °C at ${R.depth(w.bottom).toFixed(0)} m → gradient ≈ ${grad.toFixed(0)} °C/km ${grad > 150 ? '🔥 very hot!' : grad > 60 ? '(warm)' : '(normal crust ≈ 30)'}`, grad > 150 ? 'good' : '');
    } else {
      const f = R.wellFeed(m, w);
      w.feedT = f.T; w.feedP = f.P; w.PI = f.PI;
      let msg = `${w.type === 'monitor' ? '📍 Monitoring well' : '🛢️ Well'} #${w.id} heated up. PT logs: ${f.T.toFixed(0)} °C, ${(f.P / 1e5).toFixed(0)} bar at the feed zones (~${f.depth.toFixed(0)} m).`;
      if (w.type !== 'monitor') msg += ` Productivity ${(f.PI * 1e5).toFixed(1)} kg/s per bar.`;
      if (w.type === 'prod') {
        const d = R.wellDeliverability(m, w, game.settings.psep * 1e5 + 1.5e5);
        msg += d.q > 1 ? ` Discharge test: ${d.q.toFixed(0)} kg/s.` : ' ⚠ It will not flow — too cool or too tight.';
      }
      UI.toast(msg, f.T > 220 ? 'good' : '');
      if (w.type === 'prod' && !game.seenLessons.has('drilling')) UI.lesson('drilling');
    }
    // a finished production or injection well is piped to the plant if one is nearby
    if ((w.type === 'prod' || w.type === 'inj') && game.settings.autoPipe !== false) autoConnect(w.y * NX + w.x, true);
    solvePlant(); checkMissions(); UI.refreshSide();
  }

  function demolish(x, y) {
    const c = y * NX + x, t = game.tiles[c];
    if (!t) return;
    if (t.type === 'office') { UI.toast('You need your site office!', 'bad'); return; }
    if (t.well) UI.toast(t.status !== 'ready' && t.type !== 'tg' ? 'Rig demobilised and the hole plugged.' : 'Well plugged with cement and abandoned.');
    else if (P.B[t.type].sensor) UI.toast('Sensor removed.');
    else { const refund = P.B[t.type].cost * 0.3; game.money += refund; UI.toast(`Demolished ${P.B[t.type].name}. Refund $${UI.money(refund)}.`); }
    game.tiles[c] = null;
    if (game.selected && game.selected.c === c) game.selected = null;
    solvePlant(); W.rebuild(game); UI.refreshSide();
  }

  function setSub(patch) {
    Object.assign(game.sub, patch);
    if (game.sub.on && W.mode !== 'survey') setView('survey');
    if (game.sub.on && game.sub.prop === 'res') game.flags.viewedMT = true;
    if (game.sub.on && game.sub.src === 'interp') { game.flags.viewedInterp = true; if (!game.seenLessons.has('conceptual')) UI.lesson('conceptual'); }
    W.refreshSubsurface(game); UI.refreshLegend(); checkMissions();
  }

  // ---- Perspective -------------------------------------------------------------
  function setView(mode) {
    if (mode === 'fp' && game.sub.on) game.sub.on = false;
    W.setMode(mode, game);
    document.body.classList.toggle('fp', mode === 'fp');
    document.body.classList.toggle('survey', mode === 'survey');
    if (mode === 'survey' && document.pointerLockElement) document.exitPointerLock();
    W.setHover(null);
    UI.refreshLegend(); UI.refreshTop(true); UI.refreshCrosshair();
  }

  // ---- Input ---------------------------------------------------------------
  // Mouse-look uses pointer lock. Where the browser refuses it (embedded
  // previews, or Chrome's cool-down right after Esc) we use "hover look": the
  // view follows the mouse without any button held, and keeps turning while the
  // cursor rests near the left/right screen edge. Esc frees the mouse.
  let lockWorked = false, pauseOpen = false, pauseSpeed = 0;
  let noLock = false, hoverLook = false, edge = { x: 0, y: 0 }, skipMove = false;
  const fpUIOpen = () => D.isOpen || !document.getElementById('modal').classList.contains('hidden');
  const locked = () => hoverLook || document.pointerLockElement === canvas;
  function startHover() { noLock = true; hoverLook = true; skipMove = true; document.body.classList.add('hoverlook'); UI.refreshCrosshair(); }
  function stopHover() { hoverLook = false; edge.x = edge.y = 0; document.body.classList.remove('hoverlook'); UI.refreshCrosshair(); }
  function tryLock() {
    let failed = false;
    const fail = () => { if (!failed && !document.pointerLockElement) { failed = true; if (lockWorked) UI.refreshCrosshair(); else startHover(); } };
    try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(fail); }
    catch (e) { fail(); }
    setTimeout(fail, 400);
  }
  let drag = null, skipClick = false;
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('mousedown', (e) => {
    if (!game.running) return;
    if (W.mode === 'fp') {
      if (D.isOpen) D.close();
      if (!locked()) { skipClick = true; tryLock(); return; }
      if (e.button === 0) { if (game.tool === 'computer') openComputer(); else useTool(W.pickCenter(game, REACH)); }
      if (e.button === 2) rotateBuild();
      return;
    }
    drag = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, moved: false, btn: e.button, shift: e.shiftKey };
  });
  addEventListener('mousemove', (e) => {
    if (!game.running) return;
    if (W.mode === 'fp') {
      if (document.pointerLockElement === canvas) W.look(e.movementX, e.movementY);
      else if (hoverLook) {
        if (e.target !== canvas || fpUIOpen()) { edge.x = edge.y = 0; skipMove = true; return; }
        if (skipMove) skipMove = false; // avoid a jump when the cursor re-enters
        else W.look(e.movementX * 1.4, e.movementY * 1.4);
        const nx = e.clientX / innerWidth, ny = e.clientY / innerHeight, B = 0.08;
        edge.x = nx < B ? -(B - nx) / B : nx > 1 - B ? (nx - 1 + B) / B : 0;
        edge.y = ny < B ? -(B - ny) / B : ny > 1 - B ? (ny - 1 + B) / B : 0;
      }
      return;
    }
    if (drag) {
      const dx = e.clientX - drag.lx, dy = e.clientY - drag.ly;
      if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 5) drag.moved = true;
      if (drag.moved) { if (drag.btn === 2 || drag.btn === 1 || drag.shift) W.orbit(dx, dy); else W.pan(dx, dy); }
      drag.lx = e.clientX; drag.ly = e.clientY;
    }
    if (e.target !== canvas) { W.setHover(null); game.hover = null; return; }
    hover(W.pick(e.clientX, e.clientY, game, surfaceTool()));
  });
  addEventListener('mouseup', (e) => {
    const d = drag; drag = null;
    if (W.mode !== 'survey' || !d || d.moved || e.target !== canvas || !game.running || d.btn !== 0 || d.shift) return;
    const hit = W.pick(e.clientX, e.clientY, game, surfaceTool());
    if (hit) click(hit);
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (W.mode === 'survey') return W.zoom(e.deltaY < 0 ? 1 / 1.12 : 1.12);
    cycleTool(e.deltaY > 0 ? 1 : -1);
  }, { passive: false });
  // Minecraft-style: losing the mouse lock without opening something (i.e. Esc)
  // brings up the pause menu.
  const modalShown = () => !document.getElementById('modal').classList.contains('hidden');
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement === canvas) { lockWorked = true; noLock = false; if (hoverLook) stopHover(); }
    else if (W.mode === 'fp' && game.running && !D.isOpen && !modalShown() && !pauseOpen) openPause();
    UI.refreshCrosshair();
  });
  // re-capture the mouse after the computer / a pop-up closes
  function resumeLook() {
    if (W.mode !== 'fp' || !game.running || pauseOpen || D.isOpen || modalShown()) return;
    if (noLock && !lockWorked) startHover(); else tryLock();
  }
  function openPause() {
    if (pauseOpen || !game.running) return;
    pauseOpen = true; pauseSpeed = game.speed; if (game.speed) setSpeed(0);
    if (hoverLook) stopHover();
    if (document.pointerLockElement) document.exitPointerLock();
    W.setHover(null); UI.pauseMenu(true); UI.refreshCrosshair();
  }
  function closePause(relook) {
    if (!pauseOpen) return;
    pauseOpen = false; UI.pauseMenu(false);
    if (pauseSpeed && game.speed === 0) setSpeed(pauseSpeed);
    if (relook !== false) resumeLook();
    UI.refreshCrosshair();
  }
  function openComputer(tab) { if (pauseOpen) closePause(false); D.open(tab); }
  document.addEventListener('mouseout', (e) => { if (!e.relatedTarget) { edge.x = edge.y = 0; skipMove = true; } }); // cursor left the window

  const keys = {};
  addEventListener('keydown', (e) => {
    if (!game.running || e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    const k = e.key.toLowerCase();
    keys[k] = true;
    const modalOpen = !document.getElementById('modal').classList.contains('hidden');
    if (e.key === 'Escape') { if (modalOpen) UI.closeModal(); else if (pauseOpen) closePause(); else if (D.isOpen) D.close(); else openPause(); return; }
    if (pauseOpen) return;
    if (e.key === 'Tab') { e.preventDefault(); if (D.isOpen) D.close(); else if (!modalOpen) openComputer(); return; }
    // while the computer or a pop-up is open the keyboard drives the screen, not the engineer
    if (D.isOpen || modalOpen) { if (k === 'm' && D.isOpen && D.state.tab === 'map') D.close(); return; }
    if (e.key === ' ' && W.mode === 'survey') { e.preventDefault(); setSpeed(game.speed === 0 ? (game._lastSpeed || 1) : 0); }
    if (e.key === ' ') e.preventDefault();
    // 1–0 pick a slot on the current hotbar page (Shift+1–0 always the second page);
    // a tap of Shift or ↑/↓ flips the page; ←/→ (first person), [ ] or the wheel cycle
    const isShift = e.key === 'Shift' || /^Shift/.test(e.code || '');
    if (isShift) { if (!e.repeat) shiftTap = { t: performance.now(), other: false }; }
    else if (shiftTap) shiftTap.other = true;
    const n = e.code && e.code.startsWith('Digit') ? '1234567890'.indexOf(e.code.slice(5)) : -1;
    if (n >= 0) { const t = TOOLS[n + (e.shiftKey ? 10 : (game.hbPage || 0) * 10)]; if (t) selectTool(t.id); }
    if (W.mode === 'fp' && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); flipPage(); }
    if (e.key === '[' || (W.mode === 'fp' && e.key === 'ArrowLeft')) { e.preventDefault(); cycleTool(-1); }
    if (e.key === ']' || (W.mode === 'fp' && e.key === 'ArrowRight')) { e.preventDefault(); cycleTool(1); }
    if (k === 'v') setView(W.mode === 'fp' ? 'survey' : 'fp');
    if (k === 'u') setSub({ on: !(game.sub.on && W.mode === 'survey') });
    if (k === 'm') { if (D.isOpen && D.state.tab === 'map') D.close(); else openComputer('map'); }
    if (k === 'p') setSpeed(game.speed === 0 ? (game._lastSpeed || 1) : 0);
    if (k === 'h') UI.handbook();
    if (k === 'r') rotateBuild();
    if (k === 'f') { if (W.mode === 'fp') { if (locked()) toggleWaypoint(W.pickCenter(game, 400)); } else toggleWaypoint(game.hover); }
    if (k === 'e' && W.mode === 'fp' && locked()) inspect(W.pickCenter(game, REACH));
  });
  addEventListener('keyup', (e) => {
    keys[e.key.toLowerCase()] = false;
    // a quick tap of Shift on its own (not while running) flips the hotbar page
    const isShift = e.key === 'Shift' || /^Shift/.test(e.code || '');
    if (isShift && shiftTap && !shiftTap.other && performance.now() - shiftTap.t < 350 && game.running && !D.isOpen && !pauseOpen) {
      const walking = ['w', 'a', 's', 'd'].some((q) => keys[q]);
      if (!walking) flipPage();
    }
    if (isShift) shiftTap = null;
  });
  addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

  // buildings and surface sensors always go on the ground, even with the ground cut away
  const surfaceTool = () => BUILDINGS.includes(game.tool) || ['mt', 'seismic', 'chem', 'demolish'].includes(game.tool);
  function rotateBuild() { game.rot = (game.rot + 1) % 4; game._hoverKey = ''; }
  function cycleTool(dir) {
    const avail = TOOLS.filter((t) => game.unlocked.has(t.id));
    let i = avail.findIndex((t) => t.id === game.tool);
    i = (i + dir + avail.length) % avail.length;
    selectTool(avail[i].id);
  }
  let shiftTap = null;
  function selectTool(id) {
    if (!game.unlocked.has(id)) { UI.toast('🔒 Locked — complete missions to unlock this.', 'bad'); return; }
    game.tool = id; game.hbPage = Math.floor(TOOLS.findIndex((t) => t.id === id) / 10); UI.refreshHotbar(); UI.showToolTip(id);
  }
  // show the other ten slots and hold the tool in the same slot there (if it is unlocked)
  function flipPage() {
    const pages = Math.ceil(TOOLS.length / 10);
    const slot = TOOLS.findIndex((t) => t.id === game.tool) % 10;
    game.hbPage = ((game.hbPage || 0) + 1) % pages;
    const t = TOOLS[game.hbPage * 10 + slot] || TOOLS[game.hbPage * 10];
    if (t && game.unlocked.has(t.id)) { game.tool = t.id; UI.showToolTip(t.id); }
    UI.refreshHotbar();
  }

  function hover(hit) {
    game.hover = hit;
    const tool = game.tool;
    if (tool === 'computer') { W.setHover(null); UI.crosshairLabel(null, tool, true); return; }
    const ghostType = BUILDINGS.includes(tool) || ['seismic', 'mt'].includes(tool) || DRILLS.includes(tool) ? tool : null;
    let ok = true;
    if (hit && hit.kind === 'tile') { const c = hit.y * NX + hit.x; ok = tool === 'chem' ? springAt(c) : tool === 'inspect' || tool === 'demolish' ? true : canPlace(c); }
    const h2 = hit && hit.kind !== 'outside' ? hit : null;
    W.setHover(h2, h2 && h2.kind === 'tile' ? ghostType : null, ok, game, ghostType && BUILDINGS.includes(ghostType) ? game.rot : 0);
    // preview the pipes that will be laid automatically to join the plant
    let plan = null;
    if (h2 && h2.kind === 'tile' && ok && BUILDINGS.includes(tool) && tool !== 'pipe' && game.settings.autoPipe !== false) plan = planConnection(h2.y * NX + h2.x, tool);
    W.showPipePlan(plan && plan.path ? plan.path : null);
    UI.crosshairLabel(h2, tool, ok, plan);
  }

  function inspect(hit) {
    if (!hit || hit.kind === 'outside') return;
    if (hit.kind === 'cell') game.selected = { kind: 'cell', x: hit.x, y: hit.y, z: hit.z };
    else {
      const c = hit.y * NX + hit.x, t = game.tiles[c];
      if (t && t.well && t.type !== 'tg' && W.mode === 'fp') { D.state.wellId = t.id; D.open('wells'); return; }
      if (t) game.selected = { kind: 'tile', c };
      else if (springAt(c)) { game.selected = { kind: 'spring', c }; game.flags.inspectedSpring = true; checkMissions(); }
      else game.selected = { kind: 'ground', x: hit.x, y: hit.y };
    }
    W.setSelected(hit.kind === 'cell' ? hit : { kind: 'tile', x: hit.x, y: hit.y });
    UI.refreshSide();
  }
  function useTool(hit) {
    if (!hit) return;
    if (hit.kind === 'outside') { UI.toast('That is outside your concession boundary (the fence).', 'bad'); return; }
    click(hit);
  }
  function click(hit) {
    const tool = game.tool;
    if (tool === 'inspect') return inspect(hit);
    if (tool === 'flag') return toggleWaypoint(hit);
    if (hit.kind === 'cell') { if (DRILLS.includes(tool)) { if (tool === 'tg') return startDrill('tg', hit.x, hit.y, 2, {}); return UI.rigDialog(tool, hit.x, hit.y); } return; }
    if (hit.kind !== 'tile') return;
    const { x, y } = hit;
    if (tool === 'demolish') return demolish(x, y);
    if (tool === 'chem' || tool === 'mt' || tool === 'seismic') return placeSensor(tool, x, y);
    if (tool === 'tg') return startDrill('tg', x, y, 2, {});
    if (RIGS.includes(tool)) return UI.rigDialog(tool, x, y);
    if (BUILDINGS.includes(tool)) placeBuilding(tool, x, y);
  }

  // ---- waypoint flags ----------------------------------------------------------
  function toggleWaypoint(hit) {
    if (!hit || (hit.kind !== 'tile' && hit.kind !== 'cell')) return;
    const list = game.waypoints || (game.waypoints = []);
    const z = hit.kind === 'cell' ? hit.z : null;
    const i = list.findIndex((w) => w.x === hit.x && w.y === hit.y);
    if (i >= 0 && (z == null || list[i].z === z)) { UI.toast(`🚩 Flag ${list[i].name} removed.`); list.splice(i, 1); return; }
    if (i >= 0) { list[i].z = z; UI.toast(`🚩 Flag ${list[i].name} now marks ${z * R.DZ}–${(z + 1) * R.DZ} m deep.`, 'good'); return; }
    if (list.length >= 12) { UI.toast('You have 12 flags already — click one to remove it first.', 'bad'); return; }
    const n = game.wpNext = (game.wpNext || 0) + 1;
    const wp = { id: n, name: String.fromCharCode(65 + (n - 1) % 26), x: hit.x, y: hit.y, z, color: W.WP_COLORS[(n - 1) % W.WP_COLORS.length] };
    list.push(wp);
    UI.toast(`🚩 Flag ${wp.name} placed at ${UI.km(hit.x, hit.y)}${z != null ? `, ${z * R.DZ}–${(z + 1) * R.DZ} m deep` : ''}. Its beam shows in first person.`, 'good');
  }

  function skip(days) {
    if (game.skipLeft > 0) return;
    game.skipLeft = days * 24; game.skipRate = days * 24; // finishes in about one second
  }
  function fastForward(hours) { for (let k = 0; k < hours; k++) advanceHour(); UI.refreshTop(); }
  function setSpeed(i) { if (game.speed) game._lastSpeed = game.speed; game.speed = i; UI.refreshTop(true); }

  // ---- Main loop ------------------------------------------------------------
  let last = performance.now(), uiT = 0, hovT = 0, fpsT = 0, fpsN = 0, fpsChecked = false;
  function frame(t) {
    const raw = (t - last) / 1000, dt = Math.min(0.1, raw); last = t;
    // after ~8 s of play, suggest low graphics if the frame rate is poor
    if (game.running && !fpsChecked && W.quality === 'high' && document.visibilityState === 'visible' && raw < 1) {
      fpsT += raw; fpsN++;
      if (fpsT > 8) {
        fpsChecked = true;
        const fps = fpsN / fpsT;
        if (fps < 24) UI.toast(`🐢 Running at about ${fps.toFixed(0)} frames per second. Switch to <b>Low graphics</b> in ☰ Menu for a smoother game.`, 'bad');
      }
    }
    if (game.running) {
      const modalOpen = !document.getElementById('modal').classList.contains('hidden');
      const can = !modalOpen && !D.isOpen && !pauseOpen;
      if (!can) for (const k in keys) keys[k] = false; // no walking while a screen is up
      if (W.mode === 'fp') {
        W.fpMove(dt, {
          f: can ? (keys.w ? 1 : 0) - (keys.s ? 1 : 0) : 0,
          s: can ? (keys.d ? 1 : 0) - (keys.a ? 1 : 0) : 0,
          run: !!keys.shift, jump: can && !!keys[' '],
        });
        if (hoverLook && can && (edge.x || edge.y)) W.look(edge.x * 700 * dt, edge.y * 400 * dt);
        if (hoverLook && !can) edge.x = edge.y = 0;
        hovT += dt;
        if (hovT > 0.08) { hovT = 0; hover(locked() ? W.pickCenter(game, REACH) : null); }
      } else if (can) {
        const sp = 1.2 * dt * 25;
        if (keys.w || keys.arrowup) W.move(sp, 0);
        if (keys.s || keys.arrowdown) W.move(-sp, 0);
        if (keys.a || keys.arrowleft) W.move(0, -sp);
        if (keys.d || keys.arrowright) W.move(0, sp);
        if (keys.q) W.rotate(-1.5 * dt);
        if (keys.e) W.rotate(1.5 * dt);
      }
      if (game.skipLeft > 0 && !(modalOpen && game.pauseOnModal) && !pauseOpen) {
        // "+1 day" / "+7 days": run that many hours over about a second, then carry on at the chosen speed
        let n = Math.min(game.skipLeft, Math.max(1, Math.ceil(game.skipRate * dt)));
        game.skipLeft -= n;
        const t0 = performance.now();
        while (n-- > 0) { advanceHour(); if (performance.now() - t0 > 45) { game.skipLeft += n; break; } }
        if (game.skipLeft <= 0) { game.skipLeft = 0; UI.toast(`⏩ Skipped ahead to ${UI.dateStr(game.hour)}.`); }
      } else if (!(modalOpen && game.pauseOnModal)) {
        game.hourAcc += SPEEDS[game.speed].h * dt;
        let n = Math.floor(game.hourAcc);
        game.hourAcc -= n;
        const t0 = performance.now();
        while (n-- > 0) { advanceHour(); if (performance.now() - t0 > 45) { game.hourAcc = 0; break; } }
        game.hourFrac = game.hourAcc;
      }
      uiT += dt;
      if (uiT > 0.2) { uiT = 0; UI.refreshTop(); UI.tickPanels(); D.refresh(); }
    }
    if (game.res) W.frame(game, dt);
    requestAnimationFrame(frame);
  }

  G.main = { flipPage, skip, autoConnect, connectionInfo, get netInfo() { return netInfo; }, setGraphics, isLooking: () => W.mode === 'fp' && locked(), resumeLook, openPause, closePause, openComputer, get paused() { return pauseOpen; }, get lockWorked() { return lockWorked; }, dragLook: () => noLock, hoverLook: () => hoverLook, fastForward, newGame, save, load, hasSave, setSpeed, selectTool, setSub, setView, solvePlant, startDrill, startRig, rigAction, placeBuilding, placeSensor, canPlace, springAt, checkMissions, demolish, SPEEDS, TOOLS, BUILDINGS, RIG, get skipClick() { return skipClick; } };
  UI.init(); D.init();
  requestAnimationFrame(frame);
})();
