/* ============================================================================
 * ui.js — HUD, hotbar, inspector, plant panel, dashboard, lessons & dialogs.
 * ==========================================================================*/
(function () {
  'use strict';
  const G = window.GEO;
  const R = G.reservoir, P = G.plant, TH = G.thermo, C = G.charts;
  const $ = (id) => document.getElementById(id);
  const game = () => G.game;

  const COL = { geo: '#e76624', hydro: '#338ced', wind: '#00a888', solar: '#d28e05', gas: '#e24d8b', ink2: '#9aa4b0' };
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MDAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

  function money(v) {
    const a = Math.abs(v), s = v < 0 ? '-' : '';
    if (a >= 1e9) return s + (a / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return s + (a / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return s + (a / 1e3).toFixed(0) + 'k';
    return s + a.toFixed(0);
  }
  function dateStr(h) {
    const d = Math.floor(h / 24), y = Math.floor(d / 365) + 1;
    let doy = d % 365, mo = 0;
    while (doy >= MDAYS[mo]) { doy -= MDAYS[mo]; mo++; }
    return `Year ${y}, ${doy + 1} ${MONTHS[mo]} ${String(h % 24).padStart(2, '0')}:00`;
  }

  // ---- Toasts --------------------------------------------------------------
  function toast(html, cls) {
    const d = document.createElement('div');
    d.className = 'toast ' + (cls || '');
    d.innerHTML = html;
    $('toasts').appendChild(d);
    while ($('toasts').children.length > 4) $('toasts').firstChild.remove();
    setTimeout(() => d.remove(), 6500);
  }

  // ---- Modal ---------------------------------------------------------------
  let modalCb = null;
  function modal(html, opts) {
    opts = opts || {};
    $('modal-body').innerHTML = html;
    $('modal').classList.remove('hidden');
    $('modal').querySelector('.modal-box').classList.toggle('wide', !!opts.wide);
    game().pauseOnModal = opts.pause !== false;
    modalCb = opts.onClose || null;
  }
  function closeModal() {
    $('modal').classList.add('hidden');
    const cb = modalCb; modalCb = null;
    if (cb) cb();
  }

  function lesson(key, cb) {
    const L = G.content.LESSONS[key];
    if (!L) return cb && cb();
    game().seenLessons.add(key);
    modal(`<div class="lesson-tag">📘 Field notes</div><h2>${L.title}</h2>${L.body}<div class="row" style="margin-top:14px"><button class="primary" id="lesson-ok">Got it</button></div>`, { onClose: cb });
    $('lesson-ok').onclick = closeModal;
  }

  // ---- Top bar ---------------------------------------------------------------
  function initTop() {
    const sp = $('tb-speed');
    sp.innerHTML = G.SPEEDS.map((s, i) => `<button data-sp="${i}" title="${s.title || 'Game speed'}">${s.label}</button>`).join('');
    sp.onclick = (e) => { const b = e.target.closest('button'); if (b) G.main.setSpeed(+b.dataset.sp); };
    $('tb-view').onchange = (e) => G.main.setView(e.target.value);
    $('tb-xray').onchange = (e) => { game().xray = e.target.checked; refreshLegend(); };
    $('btn-plant').onclick = togglePlant;
    $('btn-dash').onclick = dashboard;
    $('btn-book').onclick = handbook;
    $('btn-menu').onclick = menu;
  }
  let lastSpeed = -1;
  let lastTbH = 0;
  function refreshTop(force) {
    const g = game();
    const tbH = $('topbar').offsetHeight;
    if (tbH !== lastTbH) {
      lastTbH = tbH;
      for (const id of ['mission', 'side', 'plant']) $(id).style.top = (tbH + 8) + 'px';
      $('toasts').style.top = (tbH + 8) + 'px';
      document.querySelectorAll('.panel').forEach((p) => (p.style.maxHeight = `calc(100vh - ${tbH + 100}px)`));
    }
    $('tb-money').textContent = '$' + money(g.money);
    $('tb-money').classList.toggle('neg', g.money < 0);
    $('tb-date').textContent = dateStr(g.hour);
    $('tb-mw').textContent = g.plantOut.netMW.toFixed(1) + ' MW';
    $('tb-price').textContent = g.lastHour ? '$' + g.lastPrice.toFixed(0) + '/MWh' : '—';
    if (force || lastSpeed !== g.speed) {
      lastSpeed = g.speed;
      $('tb-speed').querySelectorAll('button').forEach((b) => b.classList.toggle('on', +b.dataset.sp === g.speed));
    }
  }

  // ---- Hotbar --------------------------------------------------------------
  function refreshHotbar() {
    const g = game();
    $('hotbar').innerHTML = G.TOOLS.map((t, i) => {
      const locked = !g.unlocked.has(t.id);
      return `<button class="slot ${g.tool === t.id ? 'on' : ''} ${locked ? 'locked' : ''}" data-tool="${t.id}" aria-label="${t.name}">${i < 10 ? `<span class="k">${(i + 1) % 10}</span>` : ''}${t.icon}${locked ? '<span class="lock">🔒</span>' : ''}</button>`;
    }).join('');
  }
  function initHotbar() {
    $('hotbar').onclick = (e) => { const b = e.target.closest('.slot'); if (b) G.main.selectTool(b.dataset.tool); };
    $('hotbar').onmouseover = (e) => {
      const b = e.target.closest('.slot'); if (!b) return;
      const t = G.TOOLS.find((x) => x.id === b.dataset.tool);
      const locked = !game().unlocked.has(t.id);
      let cost = t.cost ? ` — <b>$${money(t.cost)}</b>` : '';
      if (t.id === 'prod' || t.id === 'inj') cost = ` — <b>~$${money(P.drillCost(1500, t.id))}</b> for 1.5 km`;
      $('hotbar-tip').innerHTML = `<b>${t.name}</b>${cost}<br><span style="color:var(--ink-2)">${locked ? '🔒 Complete missions to unlock.' : t.desc}</span>`;
      $('hotbar-tip').classList.remove('hidden');
    };
    $('hotbar').onmouseleave = () => $('hotbar-tip').classList.add('hidden');
  }

  // ---- Mission card --------------------------------------------------------
  function refreshMission() {
    const g = game();
    if (g.mode !== 'campaign') return;
    const Ms = G.content.MISSIONS, M = Ms[g.missionIdx];
    const el = $('mission');
    if (!M) { el.innerHTML = `<h4>All missions complete 🎉</h4><div class="t">You're a geothermal engineer!</div><div class="g">Keep optimising, or start a sandbox to experiment.</div>`; return; }
    el.innerHTML = `<h4>Mission ${g.missionIdx + 1} / ${Ms.length}</h4><div class="t">${M.title}</div><div class="g">${M.goal}</div>
      <div class="row"><button id="mi-lesson">📘 Read notes</button><button id="mi-min">${el.classList.contains('min') ? 'Expand' : 'Minimise'}</button></div>`;
    $('mi-lesson').onclick = () => lesson(M.lesson);
    $('mi-min').onclick = () => { el.classList.toggle('min'); refreshMission(); };
  }

  // ---- Legend --------------------------------------------------------------
  function rampCss(fn, a, b) {
    const stops = [];
    for (let k = 0; k <= 10; k++) { const c = fn(a + (b - a) * k / 10); stops.push(`rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0}) ${k * 10}%`); }
    return `linear-gradient(90deg, ${stops.join(',')})`;
  }
  function refreshLegend() {
    const g = game(), v = g.view, CM = G.render.CM;
    let h = '';
    const unk = g.xray ? '' : '<div style="color:var(--ink-2);margin-top:4px">Dark blocks = not measured yet</div>';
    if (v === 'geology') {
      h = `<b>Rock types</b> <span style="color:var(--ink-2)">(known from drilling)</span><div class="rocks">` + R.ROCKS.map((r) => `<div><span class="sw" style="background:${r.color}"></span>${r.name}</div>`).join('') + `</div>`;
    } else if (v === 'temp') {
      h = `<b>Temperature (°C)</b><div class="ramp" style="background:${rampCss(CM.temp, 0, 340)}"></div><div class="ticks"><span>0</span><span>100</span><span>200</span><span>300+</span></div>${unk}<div style="color:var(--ink-2)">Bubbles = boiling (two-phase) zone${g.xray ? ' · arrows = water flow' : ''}</div>`;
    } else if (v === 'res') {
      h = `<b>Resistivity (Ωm)</b> <span style="color:var(--ink-2)">from MT surveys</span><div class="ramp" style="background:${rampCss(CM.res, 0, 3)}"></div><div class="ticks"><span>1 (clay)</span><span>10</span><span>100</span><span>1000</span></div>${g.xray ? '' : '<div style="color:var(--ink-2);margin-top:4px">Use 📡 MT survey to map more ground</div>'}`;
    } else if (v === 'pressure') {
      h = `<b>Pressure change since natural state (bar)</b><div class="ramp" style="background:${rampCss(CM.dp, -30, 30)}"></div><div class="ticks"><span>−30</span><span>0</span><span>+30</span></div>${unk}`;
    } else if (v === 'perm') {
      h = `<b>Permeability (m²)</b><div class="ramp" style="background:${rampCss(CM.perm, -17, -12.4)}"></div><div class="ticks"><span>10⁻¹⁷ tight</span><span>10⁻¹⁵</span><span>10⁻¹³ open</span></div>${unk}`;
    }
    $('legend').innerHTML = h;
  }

  // ---- Side (inspector) panel -------------------------------------------------
  function refreshSide() {
    const g = game(), sel = g.selected;
    if (!sel) { $('side').classList.add('hidden'); return; }
    $('side').classList.remove('hidden');
    const m = g.res, body = $('side-body');
    if (sel.kind === 'spring') {
      const sp = g.springs.find((s) => s.x === sel.x);
      body.innerHTML = sp ? `<h3>${sp.boiling ? '♨️ Boiling spring & fumarole' : '♨️ Hot spring'}</h3>
        <div class="kv"><span>Discharge</span><span>${sp.flow.toFixed(1)} kg/s</span><span>Temperature</span><span>${Math.min(100, sp.T).toFixed(0)} °C</span><span>Location</span><span>${(sel.x * R.DX / 1000).toFixed(1)} km</span></div>
        <p class="note">Hot water from the reservoir is reaching the surface here. Is the upflow directly beneath — or is this an outflow leaking sideways? Try an MT survey nearby.</p>
        <p class="note warn">Protected feature: you can't build here. Heavy production without reinjection can lower reservoir pressure and make springs like this stop flowing.</p>`
        : `<h3>Former spring</h3><p>This spring has stopped flowing.</p>`;
      return;
    }
    if (sel.kind === 'cell') return cellPanel(body, sel.x, sel.z);
    const t = g.tiles[sel.x];
    if (!t) { g.selected = null; $('side').classList.add('hidden'); return; }
    if (t.well) return wellPanel(body, t);
    buildingPanel(body, t);
  }

  function cellPanel(body, x, z) {
    const g = game(), m = g.res, i = z * R.NX + x;
    const kR = g.xray || m.knownRock[i] || z === 0, kT = g.xray || m.knownT[i];
    const rock = R.ROCKS[m.rock[i]];
    const Ts = TH.tsat(m.P[i]);
    let h = `<h3>Block at ${(x * R.DX / 1000).toFixed(1)} km, ${(z * R.DZ).toFixed(0)}–${((z + 1) * R.DZ).toFixed(0)} m deep</h3><div class="kv">`;
    h += `<span>Rock</span><span>${kR ? rock.name : '❓ unknown'}</span>`;
    if (kT) {
      h += `<span>Temperature</span><span>${m.T[i].toFixed(1)} °C</span><span>Pressure</span><span>${(m.P[i] / 1e5).toFixed(1)} bar</span>`;
      h += `<span>Boiling point here</span><span>${Ts.toFixed(0)} °C</span>`;
      h += `<span>Change since natural state</span><span>${((m.P[i] - m.Pns[i]) / 1e5).toFixed(1)} bar, ${(m.T[i] - m.Tns[i]).toFixed(1)} °C</span>`;
    } else h += `<span>Temperature</span><span>❓ drill to measure</span>`;
    if (kR) h += `<span>Permeability</span><span>${(m.kx[i] / 1e-15).toFixed(m.kx[i] < 1e-15 ? 2 : 0)} mD</span><span>Porosity</span><span>${(m.phi[i] * 100).toFixed(0)} %</span>`;
    if (m.mt[i] >= 0) h += `<span>Resistivity (MT)</span><span>${m.mt[i].toFixed(1)} Ωm</span>`;
    h += `</div>`;
    if (kR) h += `<p class="note">${rock.info}</p>`;
    if (kT && m.T[i] >= Ts - 2) h += `<p class="note warn">This block is at boiling point — a two-phase (steam + water) zone.</p>`;
    if (!kT && !kR) h += `<p>Nobody has measured this block yet. Real engineers never see the whole subsurface — they infer it from surveys and wells. (Teachers: tick <b>X-ray</b> to reveal the model.)</p>`;
    const col = g.tiles[x];
    if (col && col.well) h += `<p><button id="goto-well">Show the well in this column</button></p>`;
    body.innerHTML = h;
    if ($('goto-well')) $('goto-well').onclick = () => { g.selected = { kind: 'well', x }; refreshSide(); };
  }

  function wellPanel(body, w) {
    const g = game(), m = g.res;
    const name = w.type === 'prod' ? 'Production well' : w.type === 'inj' ? 'Injection well' : 'Temperature gradient hole';
    let h = `<h3>${w.type === 'prod' ? '🛢' : w.type === 'inj' ? '💧' : '🌡'} ${name} #${w.id}</h3>`;
    h += `<div class="kv"><span>Depth</span><span>${((w.bottom + 1) * R.DZ).toFixed(0)} m${w.bigBore ? ' (big bore)' : ''}</span>`;
    if (w.status === 'drilling') {
      h += `<span>Status</span><span>Drilling… ${(w.progress * 100).toFixed(0)}% (${Math.ceil(w.daysLeft)} days left)</span></div>`;
      h += `<p class="note">The rig drills, then runs steel casing and cements it in. Rock cuttings and temperature logs will tell you what's down there.</p>`;
      body.innerHTML = h; return;
    }
    const po = g.plantOut.wells[w.id];
    if (w.type !== 'tg') {
      const f = R.wellFeed(m, w);
      h += `<span>Feed zone temperature</span><span>${f.T.toFixed(0)} °C</span><span>Feed zone pressure</span><span>${(f.P / 1e5).toFixed(1)} bar</span>`;
      h += `<span>Productivity index</span><span>${(f.PI * 1e5).toFixed(2)} kg/s/bar</span>`;
      if (w.type === 'prod') {
        const hL = TH.hf(f.T);
        h += `<span>Enthalpy</span><span>${(hL / 1000).toFixed(0)} kJ/kg</span>`;
        h += `<span>Flowing now</span><span>${po ? po.q.toFixed(1) : '0'} kg/s ${po && po.q < 0.5 && po.qMax > 1 ? '(not used)' : ''}</span>`;
        h += `<span>Steam fraction at separator</span><span>${(TH.flash(hL, g.settings.psep * 1e5).x * 100).toFixed(0)} %</span>`;
        if (w.pump) h += `<span>Downhole pump</span><span>installed</span>`;
      } else {
        h += `<span>Injecting now</span><span>${po ? po.q.toFixed(1) : '0'} kg/s ${po && po.injT ? 'at ' + po.injT.toFixed(0) + ' °C' : ''}</span>`;
        h += `<span>Injection capacity</span><span>${po ? po.qMax.toFixed(0) : '—'} kg/s</span>`;
      }
      h += `<span>Status</span><span>${w.shut ? '⛔ shut in' : 'open'}</span></div>`;
      h += `<div class="row" style="margin-top:8px"><button id="w-shut">${w.shut ? 'Open well' : 'Shut in well'}</button>`;
      if (g.unlocked.has('stimulate')) h += `<button id="w-stim" title="Hydraulic stimulation: +60% productivity">💥 Stimulate ($1.5M)</button>`;
      if (g.unlocked.has('pump') && w.type === 'prod' && !w.pump) h += `<button id="w-pump" title="Line-shaft pump: lets cooler wells flow to binary plants">⛽ Add pump ($1.2M)</button>`;
      h += `</div>`;
      if (w.type === 'prod') {
        h += `<h4>Output curve (well test)</h4><div class="chart-wrap"><canvas id="ch-out"></canvas></div>
        <p>How much the well flows at each wellhead pressure. Your separator runs at ${(g.settings.psep + 1.5).toFixed(1)} bar at the wellhead (dot).</p>`;
      }
    } else h += `</div>`;
    h += `<h4>Temperature log vs boiling-point-for-depth</h4><div class="chart-wrap"><canvas id="ch-prof"></canvas></div>
      <p>If the measured temperature touches the boiling curve, the reservoir is boiling at that depth.</p>`;
    if (w.type !== 'tg' && w.hist && w.hist.length > 1) h += `<h4>Feed temperature history</h4><div class="chart-wrap"><canvas id="ch-hist"></canvas></div>`;
    body.innerHTML = h;
    if ($('w-shut')) $('w-shut').onclick = () => { w.shut = !w.shut; G.main.solvePlant(); refreshSide(); };
    if ($('w-stim')) $('w-stim').onclick = () => {
      if (g.money < 1.5e6) return toast('Not enough funds.', 'bad');
      if (w.piMult >= 4) return toast('Further stimulation has little effect.', 'bad');
      g.money -= 1.5e6; w.piMult *= 1.6; toast('💥 Stimulation complete — new fractures opened. Productivity up 60%.', 'good'); G.main.solvePlant(); refreshSide();
    };
    if ($('w-pump')) $('w-pump').onclick = () => { if (g.money < 1.2e6) return toast('Not enough funds.', 'bad'); g.money -= 1.2e6; w.pump = true; G.main.solvePlant(); refreshSide(); };
    // charts
    if (w.type === 'prod' && $('ch-out')) {
      const pts = [];
      for (let p = 1.5; p <= 40; p += 1.5) { const d = R.wellDeliverability(m, { ...w, shut: false }, p * 1e5); pts.push([p, d.q]); }
      const opP = g.settings.psep + 1.5, op = R.wellDeliverability(m, w, opP * 1e5);
      C.line($('ch-out'), [{ name: 'Mass flow', color: COL.geo, data: pts }], { height: 150, yMin: 0, xlabel: 'WHP', xfmt: (v) => v.toFixed(0) + ' bar', yfmt: (v) => v.toFixed(0), unit: ' kg/s', ylabel: 'kg/s', markers: [{ x: opP, y: op.q, color: '#e6edf3' }] });
    }
    const prof = [], bpd = [];
    for (let z = 0; z <= w.bottom; z++) {
      const i = z * R.NX + w.x, d = R.depth(z);
      prof.push([d, m.T[i]]);
      bpd.push([d, TH.tsat(m.P[i])]);
    }
    C.line($('ch-prof'), [{ name: 'Measured temperature', color: COL.geo, data: prof }, { name: 'Boiling point for depth', color: COL.hydro, data: bpd, dash: [5, 4] }],
      { height: 160, yMin: 0, xlabel: 'Depth', xfmt: (v) => v.toFixed(0) + ' m', yfmt: (v) => v.toFixed(0), unit: ' °C', ylabel: '°C' });
    if ($('ch-hist')) C.line($('ch-hist'), [{ name: 'Feed temperature', color: COL.geo, data: w.hist.map((p) => [p.t, p.T]) }], { height: 130, xlabel: 'Year', xfmt: (v) => v.toFixed(1), yfmt: (v) => v.toFixed(0), unit: ' °C', ylabel: '°C' });
  }

  function buildingPanel(body, t) {
    const g = game(), B = P.B[t.type];
    let h = `<h3>${B.name}</h3><p>${B.desc}</p>`;
    if (t.outage > 0) h += `<p class="note bad">⚠ Offline: ${t.outReason} — back in ${Math.ceil(t.outage)} days. Real plants have trips and maintenance too; that's why even geothermal's capacity factor isn't 100%.</p>`;
    const net = P.networks(g.tiles).find((n) => n.tiles.includes(+g.selected.x));
    const res = g.plantOut.nets.find((n) => n.tiles.includes(+g.selected.x));
    if (net) {
      const counts = {};
      for (const x of net.tiles) { const ty = g.tiles[x].type; counts[ty] = (counts[ty] || 0) + 1; }
      h += `<h4>This network (${net.tiles.length} connected blocks)</h4><div class="kv">`;
      for (const k in counts) h += `<span>${k === 'prod' ? 'Production wells' : k === 'inj' ? 'Injection wells' : P.B[k].name}</span><span>× ${counts[k]}</span>`;
      h += `<span>Net export</span><span>${res ? res.MW.toFixed(1) : 0} MW</span></div>`;
      if (res && res.note) h += `<p class="note warn">${res.note}</p>`;
    }
    h += `<p style="margin-top:10px">Tip: buildings only work together when they touch side-by-side (use pipe racks to bridge gaps).</p>`;
    body.innerHTML = h;
  }

  // ---- Plant panel -----------------------------------------------------------
  function togglePlant() { $('plant').classList.toggle('hidden'); if (!$('plant').classList.contains('hidden')) plantPanel(); }
  function plantPanel() {
    const g = game(), po = g.plantOut, S = g.settings;
    const fl = TH.tsat(S.psep * 1e5);
    let h = `<h3>⚙ Plant control room</h3>
      <div class="slider"><span>Separator pressure</span><b id="v-psep">${S.psep.toFixed(1)} bar (${fl.toFixed(0)} °C)</b><input id="s-psep" type="range" min="2" max="20" step="0.5" value="${S.psep}"></div>
      <div class="slider"><span>Binary outlet temperature</span><b id="v-bin">${S.binOut} °C</b><input id="s-bin" type="range" min="70" max="160" step="5" value="${S.binOut}"></div>
      <label class="row" style="font-size:13px"><input type="checkbox" id="s-inj" ${S.reinject ? 'checked' : ''}> Reinject brine (otherwise it's discharged to the river — fined!)</label>`;
    h += `<h4>Mass balance</h4><div class="kv">
      <span>Produced from wells</span><span>${(po.produced || 0).toFixed(1)} kg/s</span>
      <span>→ Steam to turbines</span><span>${(po.steam || 0).toFixed(1)} kg/s</span>
      <span>→ Separated brine</span><span>${(po.brine || 0).toFixed(1)} kg/s</span>
      <span>Brine reinjected</span><span>${(po.injected || 0).toFixed(1)} kg/s</span>
      <span>Brine dumped</span><span>${(po.dumped || 0).toFixed(1)} kg/s</span></div>`;
    const tot = (po.injected || 0) + (po.dumped || 0);
    if (tot > 0) h += `<div class="flowbar" title="Brine fate"><div style="width:${(po.injected / tot) * 100}%;background:${COL.hydro}"></div><div style="width:${(po.dumped / tot) * 100}%;background:#dc3c3d"></div></div>`;
    h += `<h4>Power</h4><div class="kv">
      <span>Gross generation</span><span>${(po.grossMW || 0).toFixed(1)} MW</span>
      <span>Net export</span><span>${po.netMW.toFixed(1)} MW</span>
      <span>Installed (connected)</span><span>${g.nameplate || 0} MW</span>
      <span>Steam use, condensing</span><span>${po.wCond ? (1e6 / po.wCond).toFixed(2) : '—'} kg/s per MW</span>
      <span>Steam use, back-pressure</span><span>${po.wBP ? (1e6 / po.wBP).toFixed(2) : '—'} kg/s per MW</span>
      <span>Direct heat supplied</span><span>${(po.heatMW || 0).toFixed(1)} MWth</span>
      <span>CO₂ emissions</span><span>${(po.co2 || 0).toFixed(1)} t/h${po.netMW > 0 ? ` (${(po.co2 * 1000 / po.netMW).toFixed(0)} g/kWh)` : ''}</span></div>`;
    for (const n of po.notes || []) h += `<p class="note warn">${n}</p>`;
    for (const n of po.nets || []) if (n.note) h += `<p class="note warn">${n.note}</p>`;
    if ((po.dumped || 0) > 1) h += `<p class="note bad">Dumping brine costs fines (~$${money(po.dumped * 86.4 * 3)}/day), harms the river and lowers reservoir pressure. Build injection wells!</p>`;
    h += `<h4>Separator pressure optimiser</h4><p>Potential power from your wells (if turbines were unlimited, condensing) at each separator pressure:</p><div class="chart-wrap"><canvas id="ch-sep"></canvas></div>`;
    $('plant-body').innerHTML = h;
    $('s-psep').oninput = (e) => { S.psep = +e.target.value; G.main.solvePlant(); $('v-psep').textContent = `${S.psep.toFixed(1)} bar (${TH.tsat(S.psep * 1e5).toFixed(0)} °C)`; };
    $('s-psep').onchange = plantPanel;
    $('s-bin').oninput = (e) => { S.binOut = +e.target.value; G.main.solvePlant(); $('v-bin').textContent = S.binOut + ' °C' + (S.binOut < 110 ? ' ⚠ silica scaling risk' : ''); };
    $('s-bin').onchange = plantPanel;
    $('s-inj').onchange = (e) => { S.reinject = e.target.checked; G.main.solvePlant(); plantPanel(); };
    // optimiser curve
    const wells = g.tiles.filter((t) => t && t.type === 'prod' && t.status === 'ready' && !t.shut);
    const pts = [];
    if (wells.length) for (let p = 2; p <= 20; p += 1) {
      let MW = 0; const Pwh = p * 1e5 + 1.5e5, Ts = TH.tsat(p * 1e5);
      const w = TH.turbineWork(Ts, 45, 0.84) * 0.97;
      for (const wl of wells) { const d = R.wellDeliverability(g.res, wl, Pwh); MW += d.q * TH.flash(TH.hf(d.feed.T), p * 1e5).x * w / 1e6; }
      pts.push([p, MW]);
    }
    const cur = pts.find((q) => Math.abs(q[0] - Math.round(S.psep)) < 0.01);
    C.line($('ch-sep'), [{ name: 'Potential MW', color: COL.geo, data: pts }], { height: 140, yMin: 0, xlabel: 'Separator', xfmt: (v) => v.toFixed(0) + ' bar', yfmt: (v) => v.toFixed(0), unit: ' MW', ylabel: 'MW', empty: 'Drill a production well first', markers: cur ? [{ x: cur[0], y: cur[1], color: '#e6edf3' }] : [] });
  }

  // periodic refresh of open panels (cheap ones only)
  let tickN = 0;
  function tickPanels() {
    tickN++;
    const g = game();
    if (!$('plant').classList.contains('hidden') && tickN % 10 === 0 && !document.activeElement.matches('input[type=range]')) plantPanel();
    if (g.selected && !$('side').classList.contains('hidden') && tickN % 10 === 0 && !$('side').matches(':hover')) refreshSide();
    // per-well history (monthly)
    if (g.hour - (g._lastWellHist || 0) >= 24 * 30) {
      g._lastWellHist = g.hour;
      for (const t of g.tiles) if (t && t.well && t.status === 'ready' && t.type !== 'tg') {
        t.hist = t.hist || []; const po = g.plantOut.wells[t.id];
        t.hist.push({ t: g.hour / 8760, T: R.wellFeed(g.res, t).T, q: po ? po.q : 0 });
        if (t.hist.length > 600) t.hist.shift();
      }
    }
  }

  // ---- Drill dialog --------------------------------------------------------
  function drillDialog(kind, x, z) {
    const g = game(), m = g.res;
    if (!G.main.canPlace(x)) { toast(G.main.springAt(x) ? 'Hot springs are protected — drill elsewhere.' : 'That spot is taken.', 'bad'); return; }
    let bottom = Math.min(R.NZ - 1, z);
    const name = kind === 'prod' ? 'production' : 'injection';
    const render = () => {
      const depthM = (bottom + 1) * R.DZ;
      const big = $('d-big') && $('d-big').checked, pump = $('d-pump') && $('d-pump').checked;
      const cost = P.drillCost(depthM, kind, big) + (pump ? 1.2e6 : 0);
      const known = m.knownT[bottom * R.NX + x];
      $('d-info').innerHTML = `<div class="kv"><span>Target depth</span><span>${depthM} m</span><span>Cost</span><span>$${money(cost)}</span><span>Time</span><span>${P.drillDays(depthM, kind)} days</span>
        <span>Known at target</span><span>${known ? m.T[bottom * R.NX + x].toFixed(0) + ' °C' : 'nothing yet — a gamble!'}</span>
        ${m.mt[bottom * R.NX + x] >= 0 ? `<span>MT resistivity at target</span><span>${m.mt[bottom * R.NX + x].toFixed(0)} Ωm</span>` : ''}</div>`;
      $('d-go').disabled = g.money < cost;
    };
    modal(`<h2>${kind === 'prod' ? '🛢' : '💧'} Drill a ${name} well at ${(x * R.DX / 1000).toFixed(1)} km</h2>
      <p>${kind === 'prod' ? 'Aim for the hot, permeable reservoir beneath the clay cap. Feed zones are the bottom ~225 m of the well (casing seals off the caprock).' : 'Inject into permeable rock, ideally away from (or deeper than) your production wells to avoid cooling them.'}</p>
      <div class="slider"><span>Depth</span><b id="d-dv"></b><input id="d-depth" type="range" min="4" max="${R.NZ - 1}" value="${bottom}"></div>
      ${g.unlocked.has('bigbore') ? '<label class="row"><input type="checkbox" id="d-big"> Big-bore well (+35% cost, ~1.8× productivity)</label>' : ''}
      ${g.unlocked.has('pump') && kind === 'prod' ? '<label class="row"><input type="checkbox" id="d-pump"> Install downhole pump (+$1.2M) — for cooler wells feeding a binary plant</label>' : ''}
      <div id="d-info" style="margin:10px 0"></div>
      <div class="row"><button class="primary" id="d-go">Start drilling</button><button id="d-cancel">Cancel</button></div>`, { pause: true });
    const upd = () => { bottom = +$('d-depth').value; $('d-dv').textContent = ((bottom + 1) * R.DZ) + ' m'; render(); };
    $('d-depth').oninput = upd;
    if ($('d-big')) $('d-big').onchange = render;
    if ($('d-pump')) $('d-pump').onchange = render;
    $('d-cancel').onclick = closeModal;
    $('d-go').onclick = () => {
      const big = $('d-big') && $('d-big').checked, pump = $('d-pump') && $('d-pump').checked;
      if (G.main.startDrill(kind, x, bottom, { bigBore: big, pump })) closeModal();
    };
    upd();
  }

  // ---- Dashboard -------------------------------------------------------------
  let dashTab = 'grid';
  function dashboard() {
    const g = game();
    g.flags.openedDashboard = true; G.main.checkMissions();
    modal(`<h2>📊 Dashboard</h2><div class="tabs"><button data-tab="grid">⚡ Grid & energy sources</button><button data-tab="field">🌋 Your field (reservoir monitoring)</button></div><div id="dash-body"></div>`, { wide: true, pause: false });
    $('modal-body').querySelector('.tabs').onclick = (e) => { const b = e.target.closest('button'); if (b) { dashTab = b.dataset.tab; drawDash(); } };
    drawDash();
  }
  function drawDash() {
    const g = game(), gr = g.grid;
    $('modal-body').querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === dashTab));
    const el = $('dash-body');
    if (dashTab === 'grid') {
      const cf = G.grid.capacityFactors(gr, 365);
      const cf30 = G.grid.capacityFactors(gr, 30);
      const geoCF = cf ? cf.geo : 0;
      el.innerHTML = `<div class="tiles">
        <div class="tile"><div class="l">Your net output now</div><div class="v">${g.plantOut.netMW.toFixed(1)} MW</div><div class="s">${g.nameplate || 0} MW installed</div></div>
        <div class="tile"><div class="l">Your capacity factor (last ${cf ? cf.days : 0} d)</div><div class="v">${(geoCF * 100).toFixed(0)}%</div><div class="s">energy made ÷ max possible</div></div>
        <div class="tile"><div class="l">Avg spot price (30 d)</div><div class="v">$${cf30 ? cf30.price.toFixed(0) : '—'}</div><div class="s">per MWh</div></div>
        <div class="tile"><div class="l">Your total revenue</div><div class="v">$${money(g.stats.revenue)}</div><div class="s">${(gr.totals.geoMWh / 1000).toFixed(0)} GWh sold</div></div>
        <div class="tile"><div class="l">Grid carbon intensity</div><div class="v">${cf ? cf.co2.toFixed(0) : '—'}</div><div class="s">g CO₂ per kWh (30-day: ${cf30 ? cf30.co2.toFixed(0) : '—'})</div></div>
      </div>
      <div class="grid2">
        <div><h4>Who powered the region — last 7 days (MW)</h4><div class="chart-wrap"><canvas id="ch-stack"></canvas></div></div>
        <div><h4>Capacity factor by source — last ${cf ? cf.days : 0} days</h4><div class="chart-wrap"><canvas id="ch-cf"></canvas></div>
          <p style="color:var(--ink-2);font-size:12.5px">How much of the time each source effectively runs at full power. Solar stops at night, wind follows the weather, hydro depends on rain. Geothermal runs 24/7 — that's why it's called <b>baseload</b>.</p></div>
        <div><h4>Spot price — last 7 days ($/MWh)</h4><div class="chart-wrap"><canvas id="ch-price"></canvas></div>
          <p style="color:var(--ink-2);font-size:12.5px">Prices spike when the wind drops at night and gas peakers must run. ${gr.lake < 0.3 ? '<b>Hydro lakes are low — a dry year is pushing prices up!</b>' : `Hydro lakes are ${(gr.lake * 100).toFixed(0)}% full.`}</p></div>
        <div><h4>Life-cycle CO₂ intensity (g/kWh)</h4><div class="chart-wrap"><canvas id="ch-co2"></canvas></div>
          <p style="color:var(--ink-2);font-size:12.5px">Your plant's value is measured from the gas in your steam. Binary plants reinject all gas, so emit almost none.</p></div>
      </div>
      <h4>Table view — last ${cf ? cf.days : 0} days</h4>${cfTable(gr, cf)}`;
      const hist = gr.hist.slice(-168);
      const rows = hist.map((o, k) => ({ x: (gr.hour - hist.length + k) / 24, ...o }));
      const keys = G.grid.SOURCES.map((s) => ({ id: s.id, name: s.name, color: s.color }));
      C.stacked($('ch-stack'), keys, rows, { height: 220, unit: 'MW', xlabel: 'Day', xfmt: (v) => 'd' + Math.floor(v), ylabel: 'MW', line: { id: 'd', name: 'Demand' } });
      if (cf) {
        const items = [
          { name: 'Geothermal (you)', value: cf.geo * 100, color: COL.geo },
          { name: 'Hydro', value: cf.hydro * 100, color: COL.hydro },
          { name: 'Wind', value: cf.wind * 100, color: COL.wind },
          { name: 'Solar', value: cf.solar * 100, color: COL.solar },
          { name: 'Gas peakers', value: cf.gas * 100, color: COL.gas },
        ].map((i) => ({ ...i, label: i.value.toFixed(0) + '%' }));
        C.bars($('ch-cf'), items, { max: 100, tfmt: (v) => v + '%' });
        const myCO2 = cf.geoCO2 || 0;
        C.bars($('ch-co2'), [
          { name: 'Gas peakers', value: 470, color: COL.gas, label: '470' },
          { name: 'Your geothermal', value: myCO2, color: COL.geo, label: myCO2 ? myCO2.toFixed(0) : 'not running', note: 'From 0.8% CO₂ in your steam' },
          { name: 'Solar', value: 40, color: COL.solar, label: '40', note: 'Manufacturing panels' },
          { name: 'Wind', value: 12, color: COL.wind, label: '12' },
          { name: 'Hydro', value: 6, color: COL.hydro, label: '6' },
        ]);
      } else { $('ch-cf').parentElement.innerHTML = '<p>Run the game for a day to collect data.</p>'; $('ch-co2').parentElement.innerHTML = ''; }
      C.line($('ch-price'), [{ name: 'Spot price', color: '#e6edf3', data: rows.map((r) => [r.x, r.price]) }], { height: 160, yMin: 0, xlabel: 'Day', xfmt: (v) => 'd' + Math.floor(v), yfmt: (v) => '$' + v.toFixed(0), ylabel: '$/MWh' });
    } else {
      const H = g.hist;
      el.innerHTML = `<p>Monthly readings from your field. This is how reservoir engineers monitor sustainability — and how they check that their computer model matches reality ("history matching").</p>
        <div class="grid2">
          <div><h4>Net power export (MW)</h4><div class="chart-wrap"><canvas id="f-mw"></canvas></div></div>
          <div><h4>Average production temperature (°C)</h4><div class="chart-wrap"><canvas id="f-t"></canvas></div><p style="color:var(--ink-2);font-size:12.5px">A drop means cold water (injected brine or recharge) is reaching your wells.</p></div>
          <div><h4>Reservoir pressure change (bar)</h4><div class="chart-wrap"><canvas id="f-p"></canvas></div><p style="color:var(--ink-2);font-size:12.5px">Average over the hot reservoir. Reinjection slows the decline.</p></div>
          <div><h4>Hot spring discharge (kg/s)</h4><div class="chart-wrap"><canvas id="f-s"></canvas></div><p style="color:var(--ink-2);font-size:12.5px">Surface features respond to what you do underground.</p></div>
        </div>`;
      const o = (yl, unit) => ({ height: 160, xlabel: 'Year', xfmt: (v) => v.toFixed(1), yfmt: (v) => v.toFixed(0), unit, ylabel: yl, empty: 'Collecting monthly data…' });
      C.line($('f-mw'), [{ name: 'Net MW', color: COL.geo, data: H.map((p) => [p.t, p.mw]) }], { ...o('MW', ' MW'), yMin: 0 });
      C.line($('f-t'), [{ name: 'Production T', color: COL.geo, data: H.filter((p) => p.prodT != null).map((p) => [p.t, p.prodT]) }], o('°C', ' °C'));
      C.line($('f-p'), [{ name: 'ΔP', color: COL.hydro, data: H.map((p) => [p.t, p.dp]) }], { ...o('bar', ' bar'), yfmt: (v) => v.toFixed(1) });
      C.line($('f-s'), [{ name: 'Spring flow', color: COL.wind, data: H.map((p) => [p.t, p.springs]) }], { ...o('kg/s', ' kg/s'), yMin: 0 });
    }
  }
  function cfTable(gr, cf) {
    if (!cf) return '<p>No data yet.</p>';
    const ds = gr.days.slice(-cf.days);
    const sum = (k) => ds.reduce((s, d) => s + d[k], 0) / 1000;
    const rows = [['Geothermal (you)', 'geo', cf.geo], ['Hydro', 'hydro', cf.hydro], ['Wind', 'wind', cf.wind], ['Solar', 'solar', cf.solar], ['Gas peakers', 'gas', cf.gas]];
    return `<table class="data"><tr><th>Source</th><th>Energy (GWh)</th><th>Capacity factor</th></tr>` + rows.map((r) => `<tr><td>${r[0]}</td><td>${sum(r[1]).toFixed(1)}</td><td>${(r[2] * 100).toFixed(1)}%</td></tr>`).join('') + `<tr><td>Unserved demand</td><td>${(cf.short / 1000).toFixed(2)}</td><td></td></tr></table>`;
  }

  // ---- Handbook ------------------------------------------------------------
  function handbook() {
    const g = game(), L = G.content.LESSONS;
    const keys = Object.keys(L);
    modal(`<h2>📘 Field notes</h2><p>Your engineering handbook. ${g.mode === 'campaign' ? 'Notes unlock as you progress.' : ''}</p>
      <div class="book-list">${keys.map((k) => { const open = g.mode === 'sandbox' || g.seenLessons.has(k); return `<button data-l="${k}" ${open ? '' : 'disabled'}>${open ? '📄' : '🔒'} ${L[k].title}</button>`; }).join('')}</div>
      <h4 style="margin-top:16px">Controls</h4>
      <p>Click a hotbar slot or press 1–0 to pick a tool. Drag (or WASD / arrows) to move, mouse wheel to zoom. <b>Space</b> pause, <b>V</b> cycle views, <b>P</b> plant panel, <b>H</b> notes, <b>Shift+D</b> dashboard, <b>Esc</b> back to Inspect.</p>
      <h4>About the model</h4><p>The reservoir is a 64 × 36 block, 2-D finite-volume model (6.4 km wide, 2.7 km deep, 1 km thick slice) solving conservation of mass and energy with Darcy flow and buoyancy, IAPWS-IF97 saturation curves, and steam-table enthalpies. It is inspired by — but much simpler than — research simulators such as <b>Waiwera</b> and <b>AUTOUGH2</b> from the University of Auckland's Geothermal Institute.</p>`);
    $('modal-body').querySelector('.book-list').onclick = (e) => { const b = e.target.closest('button'); if (b && !b.disabled) lesson(b.dataset.l, handbook); };
  }

  function menu() {
    modal(`<h2>☰ Menu</h2><div class="row"><button class="primary" id="m-save">💾 Save game</button><button id="m-load">📂 Load saved game</button><button id="m-new">🔄 New game</button></div>
      <p class="fine">Saves are stored in this browser on this computer.</p>`);
    $('m-save').onclick = () => { G.main.save(); closeModal(); };
    $('m-load').onclick = () => G.main.load();
    $('m-new').onclick = () => location.reload();
  }

  function victory() {
    modal(`<h2>🎉 Congratulations, Engineer!</h2><p>You explored a geothermal field, drilled it, built a power station and ran it sustainably for a decade. That's the whole life of a real geothermal project — from the first hot spring to reliable, low-carbon baseload power.</p>
      <p>Keep playing to see how your field behaves over 30–50 years, or start a <b>Sandbox</b> to experiment with different strategies.</p><button class="primary" id="v-ok">Keep playing</button>`);
    $('v-ok').onclick = closeModal;
  }

  function refreshAll() { refreshTop(true); refreshHotbar(); refreshMission(); refreshLegend(); refreshSide(); $('tb-view').value = game().view; $('tb-xray').checked = game().xray; }

  function init() {
    initTop(); initHotbar();
    $('modal-close').onclick = closeModal;
    $('modal').onclick = (e) => { if (e.target.id === 'modal') closeModal(); };
    document.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => { $(b.dataset.close).classList.add('hidden'); if (b.dataset.close === 'side') { game().selected = null; game().selectedCell = null; } }));
    const seed = () => Math.max(1, Math.min(99999, +$('seed').value || 1));
    $('new-campaign').onclick = () => G.main.newGame('campaign', seed());
    $('new-sandbox').onclick = () => G.main.newGame('sandbox', seed());
    $('btn-random').onclick = () => { $('seed').value = 1 + Math.floor(Math.random() * 99999); };
    if (G.main.hasSave()) { $('continue').classList.remove('hidden'); $('continue').onclick = G.main.load; }
  }

  G.ui = { init, toast, money, lesson, modal, closeModal, refreshAll, refreshTop, refreshHotbar, refreshMission, refreshLegend, refreshSide, tickPanels, togglePlant, dashboard, handbook, drillDialog, victory };
})();
