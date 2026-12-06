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
    const min = String(Math.floor((game().speed === 1 ? game().hourAcc || 0 : 0) * 60 / 10) * 10).padStart(2, '0');
    return `Year ${y}, ${doy + 1} ${MONTHS[mo]} ${String(h % 24).padStart(2, '0')}:${min}`;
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
    if (document.pointerLockElement) document.exitPointerLock();
    $('modal').querySelector('.modal-box').classList.toggle('wide', !!opts.wide);
    game().pauseOnModal = opts.pause !== false;
    modalCb = opts.onClose || null;
  }
  function closeModal() {
    $('modal').classList.add('hidden');
    const cb = modalCb; modalCb = null;
    if (cb) cb();
    refreshCrosshair();
    G.main.resumeLook();
  }

  function lesson(key, cb) {
    const L = G.content.LESSONS[key];
    if (!L) return cb && cb();
    game().seenLessons.add(key);
    modal(`<div class="lesson-tag">📘 Field notes</div><h2>${L.title}</h2>${L.body}<div class="row" style="margin-top:14px"><button class="primary" id="lesson-ok">Got it</button></div>`, { onClose: cb, wide: /logpair|note-shot|pg-|data-explain/.test(L.body) });
    $('lesson-ok').onclick = closeModal;
    // illustrated notes: draw example well logs
    $('modal-body').querySelectorAll('canvas[data-welllog]').forEach((cv) => G.device.drawWellLog(cv, G.content.EXAMPLE_WELLS[cv.dataset.welllog]));
  }

  // ---- Top bar ---------------------------------------------------------------
  function initTop() {
    const sp = $('tb-speed');
    sp.innerHTML = G.SPEEDS.map((s, i) => `<button data-sp="${i}" title="${s.title || 'Game speed'}">${s.label}</button>`).join('');
    sp.onclick = (e) => { const b = e.target.closest('button'); if (b) G.main.setSpeed(+b.dataset.sp); };
    $('btn-under').onclick = () => G.main.setSub({ on: !(game().sub.on && G.world.mode === 'survey') });
    $('btn-view').onclick = () => G.main.setView(G.world.mode === 'fp' ? 'survey' : 'fp');
    $('btn-tablet').onclick = () => G.device.toggle();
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
      for (const id of ['mission', 'side']) $(id).style.top = (tbH + 8) + 'px';
      $('toasts').style.top = (tbH + 8) + 'px';
      document.querySelectorAll('.panel').forEach((p) => (p.style.maxHeight = `calc(100vh - ${tbH + 100}px)`));
    }
    $('tb-money').textContent = '$' + money(g.money);
    $('tb-money').classList.toggle('neg', g.money < 0);
    $('tb-date').textContent = dateStr(g.hour);
    $('tb-mw').textContent = g.plantOut.netMW.toFixed(1) + ' MW';
    $('tb-price').textContent = g.lastHour ? '$' + g.lastPrice.toFixed(0) + '/MWh' : '—';
    const surv = G.world.mode === 'survey';
    $('btn-under').classList.toggle('on', g.sub.on && surv);
    $('btn-view').textContent = surv ? '🚶 First person (V)' : '🛰 Overhead view (V)';
    if (force || lastSpeed !== g.speed) {
      lastSpeed = g.speed;
      $('tb-speed').querySelectorAll('button').forEach((b) => b.classList.toggle('on', +b.dataset.sp === g.speed));
    }
  }

  // ---- Hotbar --------------------------------------------------------------
  function refreshHotbar() {
    const g = game();
    // two pages of ten slots; Shift (tap) or ↑/↓ flips between them
    const pages = Math.ceil(G.TOOLS.length / 10), page = Math.min(g.hbPage || 0, pages - 1);
    $('hotbar').innerHTML = `<button class="slot page" data-page="1" title="Other tools (tap Shift, or ↑ / ↓)"><span class="pg-n">${page + 1}/${pages}</span><span class="pg-k">⇧</span></button>` +
      G.TOOLS.slice(page * 10, page * 10 + 10).map((t, i) => {
        const locked = !g.unlocked.has(t.id);
        return `<button class="slot ${g.tool === t.id ? 'on' : ''} ${locked ? 'locked' : ''}" data-tool="${t.id}" aria-label="${t.name}"><span class="k">${(i + 1) % 10}</span>${t.icon}${locked ? '<span class="lock">🔒</span>' : ''}</button>`;
      }).join('');
  }
  function initHotbar() {
    $('hotbar').onclick = (e) => { const b = e.target.closest('.slot'); if (!b) return; if (b.dataset.page) G.main.flipPage(); else G.main.selectTool(b.dataset.tool); };
    $('hotbar').onmouseover = (e) => {
      const b = e.target.closest('.slot'); if (!b || b.dataset.page) return;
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
      <div class="row"><button id="mi-example" class="primary">🧭 Show me how</button><button id="mi-lesson">📘 Notes</button><button id="mi-min">${el.classList.contains('min') ? 'Expand' : 'Minimise'}</button></div>`;
    $('mi-lesson').onclick = () => lesson(M.lesson);
    $('mi-example').onclick = () => example(M);
    $('mi-min').onclick = () => { el.classList.toggle('min'); refreshMission(); };
  }

  // a worked example for the current mission, plus how it is done in real life
  function example(M) {
    const E = (G.content.EXAMPLES || {})[M.id];
    if (!E) return lesson(M.lesson);
    modal(`<div class="lesson-tag">🧭 Worked example</div><h2>${M.title}</h2><p class="fine">${M.goal}</p>
      ${E.guide ? plantGuide(E.guide) : ''}
      <h4>How to do it</h4><ol class="ex-steps">${E.steps.map((s) => `<li>${s}</li>`).join('')}</ol>
      ${E.tip ? `<p class="note">💡 ${E.tip}</p>` : ''}
      <div class="real"><h4>🌏 In real life</h4><p>${E.real}</p></div>
      <div class="row" style="margin-top:12px"><button class="primary" id="ex-ok">Got it</button><button id="ex-notes">📘 Read the notes</button>${E.more ? `<button id="ex-more">📘 ${G.content.LESSONS[E.more].title}</button>` : ''}<button id="ex-rl">How the game differs from reality</button></div>`, { wide: true });
    if (E.more) $('ex-more').onclick = () => lesson(E.more);
    $('ex-ok').onclick = closeModal;
    $('ex-notes').onclick = () => lesson(M.lesson);
    $('ex-rl').onclick = () => lesson('reallife');
  }

  // ---- Legend --------------------------------------------------------------
  function rampCss(fn, a, b) {
    const stops = [];
    for (let k = 0; k <= 10; k++) { const c = fn(a + (b - a) * k / 10); stops.push(`rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0}) ${k * 10}%`); }
    return `linear-gradient(90deg, ${stops.join(',')})`;
  }
  const PROPS = { temp: 'Temperature', res: 'Resistivity (MT)', rock: 'Rock type', pressure: 'Pressure change', perm: 'Permeability' };
  function legendScale(prop) {
    const CM = G.world.CM;
    if (prop === 'rock') return `<div class="rocks">` + R.ROCKS.map((r) => `<div><span class="sw" style="background:${r.color}"></span>${r.name}</div>`).join('') + `</div>`;
    const sc = { temp: [0, 340, ['0 °C', '100', '200', '300+']], res: [0, 3, ['1 Ωm clay', '10', '100', '1000']], pressure: [-30, 30, ['−30 bar', '0', '+30']], perm: [-17, -12.4, ['10⁻¹⁷ m² tight', '10⁻¹⁵', '10⁻¹³ open']] }[prop];
    return `<div class="ramp" style="background:${rampCss(CM[prop], sc[0], sc[1])}"></div><div class="ticks">${sc[2].map((t) => `<span>${t}</span>`).join('')}</div>`;
  }
  function refreshLegend() {
    const g = game(), S = g.sub, el = $('legend');
    if (G.world.mode !== 'survey') { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    if (!S.on) {
      el.innerHTML = `<button class="primary" id="sub-on">⛏ Cut away the ground (U)</button><div class="fine" style="margin-top:6px">See your wells and what your sensors measured, in 3-D. For reading depths, the tablet's <b>Section</b> tab (Tab) is easier.</div>`;
      $('sub-on').onclick = () => G.main.setSub({ on: true });
      return;
    }
    const xr = g.unlocked.has('xray') || g.mode === 'sandbox';
    el.innerHTML = `<div class="row" style="justify-content:space-between"><b>⛏ Underground</b><button id="sub-off" title="Back to the surface (U)">Surface ↑</button></div>
      <div class="sub-grid">
        <label>Show <select id="sub-prop">${Object.entries(PROPS).map(([k, v]) => `<option value="${k}" ${S.prop === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        <label>Data <select id="sub-src">
          <option value="measured" ${S.src === 'measured' ? 'selected' : ''}>Measured only</option>
          <option value="interp" ${S.src === 'interp' ? 'selected' : ''}>Interpreted model</option>
          ${xr ? `<option value="xray" ${S.src === 'xray' ? 'selected' : ''}>X-ray (teacher)</option>` : ''}
        </select></label>
      </div>
      ${legendScale(S.prop)}
      <div class="sub-grid" style="margin-top:6px">
        <label><input type="checkbox" id="sub-x" ${S.showX ? 'checked' : ''}> N–S slice <span id="sub-xv">${(S.sx * 0.2).toFixed(1)} km E</span></label><input type="range" id="sub-sx" min="0" max="${R.NX - 1}" value="${S.sx}">
        <label><input type="checkbox" id="sub-y" ${S.showY ? 'checked' : ''}> E–W slice <span id="sub-yv">${(S.sy * 0.2).toFixed(1)} km S</span></label><input type="range" id="sub-sy" min="0" max="${R.NY - 1}" value="${S.sy}">
        <label><input type="checkbox" id="sub-z" ${S.showZ ? 'checked' : ''}> Depth <span id="sub-zv">${S.sz * R.DZ}–${(S.sz + 1) * R.DZ} m</span></label><input type="range" id="sub-sz" min="0" max="${R.NZ - 1}" value="${S.sz}">
      </div>
      <div class="fine" style="margin-top:4px">Depth rings every 200 m (labelled every 400 m). ${S.src === 'measured' ? 'Checkered = never measured.' : S.src === 'interp' ? 'Estimated between your data points — it can be wrong!' : '👁 The model\'s true state. Real engineers never get this view.'}${(g.res.quakes || []).length ? ' · Yellow dots = microearthquakes' : ''}</div>`;
    $('sub-off').onclick = () => G.main.setSub({ on: false });
    $('sub-prop').onchange = (e) => G.main.setSub({ prop: e.target.value });
    $('sub-src').onchange = (e) => G.main.setSub({ src: e.target.value });
    $('sub-x').onchange = (e) => G.main.setSub({ showX: e.target.checked });
    $('sub-y').onchange = (e) => G.main.setSub({ showY: e.target.checked });
    $('sub-z').onchange = (e) => G.main.setSub({ showZ: e.target.checked });
    $('sub-sx').oninput = (e) => { S.sx = +e.target.value; $('sub-xv').textContent = (S.sx * 0.2).toFixed(1) + ' km E'; G.world.refreshSubsurface(g); };
    $('sub-sy').oninput = (e) => { S.sy = +e.target.value; $('sub-yv').textContent = (S.sy * 0.2).toFixed(1) + ' km S'; G.world.refreshSubsurface(g); };
    $('sub-sz').oninput = (e) => { S.sz = +e.target.value; $('sub-zv').textContent = `${S.sz * R.DZ}–${(S.sz + 1) * R.DZ} m`; G.world.refreshSubsurface(g); };
  }

  // ---- Side (inspector) panel -------------------------------------------------
  function refreshSide() {
    const g = game(), sel = g.selected;
    if (!sel) { $('side').classList.add('hidden'); return; }
    $('side').classList.remove('hidden');
    const body = $('side-body');
    if (sel.kind === 'spring') return springPanel(body, sel.c);
    if (sel.kind === 'cell') return cellPanel(body, sel.x, sel.y, sel.z);
    if (sel.kind === 'ground') return groundPanel(body, sel.x, sel.y);
    const t = g.tiles[sel.c];
    if (!t) { g.selected = null; $('side').classList.add('hidden'); return; }
    if (t.well) { wellPanel(body, t); addConn(body, sel.c); return; }
    buildingPanel(body, t);
    addConn(body, sel.c);
  }
  // connection status for a building or well, with a one-click "connect" button
  function connHtml(c) {
    const ci = G.main.connectionInfo(c);
    if (!ci) return '';
    if (ci.ok) return `<div class="conn ok">✓ Connected and working${ci.missing.length ? `<br><span class="fine">Could add: ${ci.missing.join(', ')}</span>` : ''}</div>`;
    return `<div class="conn need">⚠ This ${ci.alone ? 'stands alone' : 'network is missing'}: <b>${ci.required.join(', ')}</b>.
      <div class="fine">Order: production well → separator → turbine → substation (touching, or joined by pipes).</div>
      ${ci.alone ? `<button id="conn-btn">🔗 Pipe it to the nearest plant</button>` : ''}</div>`;
  }
  function addConn(body, c) {
    const h = connHtml(c);
    if (!h) return;
    body.insertAdjacentHTML('afterbegin', h);
    const b = body.querySelector('#conn-btn');
    if (b) b.onclick = () => G.main.autoConnect(c);
  }
  const km = (x, y) => `${(x * R.DX / 1000).toFixed(1)} km E, ${(y * R.DY / 1000).toFixed(1)} km S`;

  function springPanel(body, c) {
    const g = game(), sp = g.springs.find((s) => s.c === c), ch = g.chemSamples[c];
    const x = c % R.NX, y = (c / R.NX) | 0;
    let h = sp ? `<h3>${sp.boiling ? '♨️ Boiling spring & fumarole' : '♨️ Hot spring'}</h3>
      <div class="kv"><span>Discharge</span><span>${sp.flow.toFixed(1)} kg/s</span><span>Temperature</span><span>${Math.min(100, sp.T).toFixed(0)} °C</span><span>Location</span><span>${km(x, y)}</span></div>`
      : `<h3>Former hot spring</h3><p>This spring has stopped flowing.</p>`;
    if (ch) {
      h += `<h4>🧪 Geochemistry lab results</h4><div class="kv"><span>Dissolved silica (SiO₂)</span><span>${ch.sio2.toFixed(0)} mg/kg</span><span>Chloride</span><span>${ch.chloride.toFixed(0)} mg/kg</span>
        <span>Quartz (silica) geothermometer</span><span><b>${ch.silica.toFixed(0)} °C</b></span><span>Na/K geothermometer</span><span><b>${ch.nak.toFixed(0)} °C</b></span></div>
        <p class="note">Hot water dissolves minerals; how much depends on temperature. So the chemistry "remembers" how hot the water was deep down — about <b>${((ch.silica + ch.nak) / 2).toFixed(0)} °C</b> here. High chloride means this is deep reservoir water, not just heated groundwater.</p>`;
    } else h += `<p class="note">Use the 🧪 geochemistry sampler on this spring to estimate the temperature of the deep reservoir.</p>`;
    h += `<p class="note warn">Protected feature: you can't build here. Heavy production without reinjection can lower reservoir pressure and make springs stop flowing.</p>`;
    body.innerHTML = h;
  }

  function groundPanel(body, x, y) {
    const g = game(), m = g.res;
    let known = 0;
    for (let z = 0; z < R.NZ; z++) if (m.knownT[R.idx(x, y, z)]) known++;
    body.innerHTML = `<h3>Ground at ${km(x, y)}</h3><div class="kv"><span>Surface temperature</span><span>${m.topT[y * R.NX + x] > 40 ? m.topT[y * R.NX + x].toFixed(0) + ' °C — warm ground!' : 'normal'}</span>
      <span>Layers measured below</span><span>${known} of ${R.NZ}</span>${m.mt[R.idx(x, y, 6)] >= 0 ? `<span>MT resistivity at 650 m</span><span>${m.mt[R.idx(x, y, 6)].toFixed(0)} Ωm</span>` : ''}</div>
      <p>Open your tablet (<b>Tab</b>) → Map or Section to see what's beneath.</p>`;
  }

  function cellPanel(body, x, y, z) {
    const g = game(), m = g.res, i = R.idx(x, y, z), xr = g.sub.src === 'xray';
    const kR = xr || m.knownRock[i], kT = xr || m.knownT[i];
    const rock = R.ROCKS[m.rock[i]], Ts = TH.tsat(m.P[i]);
    let h = `<h3>Block ${km(x, y)}, ${z * R.DZ}–${(z + 1) * R.DZ} m deep</h3><div class="kv">`;
    h += `<span>Rock</span><span>${kR ? rock.name : '❓ unknown'}</span>`;
    if (kT) {
      h += `<span>Temperature</span><span>${m.T[i].toFixed(1)} °C</span><span>Pressure</span><span>${(m.P[i] / 1e5).toFixed(1)} bar</span><span>Boiling point here</span><span>${Ts.toFixed(0)} °C</span>`;
      h += `<span>Change since natural state</span><span>${((m.P[i] - m.Pns[i]) / 1e5).toFixed(1)} bar, ${(m.T[i] - m.Tns[i]).toFixed(1)} °C</span>`;
    } else {
      const est = g.sub.src === 'interp' ? G.world.sourceValues(g)(i) : NaN;
      h += `<span>Temperature</span><span>${g.sub.prop === 'temp' && est === est ? '~' + est.toFixed(0) + ' °C (interpreted)' : '❓ not measured'}</span>`;
    }
    if (kR) h += `<span>Permeability</span><span>${(m.kx[i] / 1e-15).toFixed(m.kx[i] < 1e-15 ? 2 : 0)} mD</span><span>Porosity</span><span>${(m.phi[i] * 100).toFixed(0)} %</span>`;
    if (m.mt[i] >= 0) h += `<span>Resistivity (MT)</span><span>${m.mt[i].toFixed(1)} Ωm</span>`;
    h += `</div>`;
    if (kR) h += `<p class="note">${rock.info}</p>`;
    if (kT && m.T[i] >= Ts - 2) h += `<p class="note warn">This block is at boiling point — a two-phase (steam + water) zone.</p>`;
    if (!kT && !kR) h += `<p>Nobody has measured this block. Real engineers never see the whole subsurface — they infer it from sensors and wells.</p>`;
    h += `<p class="fine">Tip: with a drilling tool selected you can click a block to set up a rig directly above it.</p>`;
    body.innerHTML = h;
  }

  function wellPanel(body, w) {
    const g = game(), m = g.res;
    const name = { prod: 'Production well', inj: 'Injection well', tg: 'Temperature gradient hole', monitor: 'Monitoring well' }[w.type];
    let h = `<h3>${{ prod: '🛢️', inj: '💧', tg: '🌡', monitor: '📍' }[w.type]} ${name} #${w.id}</h3>`;
    if (w.type === 'tg' && w.status === 'drilling') {
      body.innerHTML = h + `<p class="note">Drilling the slim hole… ${Math.ceil(w.daysLeft)} days left.</p>`; return;
    }
    if (w.type !== 'tg' && w.status !== 'ready') return rigPanel(body, w, h);
    h += `<div class="kv"><span>Depth</span><span>${((w.bottom + 1) * R.DZ).toFixed(0)} m${w.bigBore ? ' (big bore)' : ''}</span>`;
    if (w.casing != null) h += `<span>Production casing to</span><span>${(w.casing + 1) * R.DZ} m</span>`;
    if (w.cost) h += `<span>Total well cost</span><span>$${money(w.cost)}</span>`;
    const po = g.plantOut.wells[w.id];
    if (w.type === 'monitor') {
      const f = R.wellFeed(m, w);
      h += `<span>Gauge temperature</span><span>${f.T.toFixed(1)} °C</span><span>Gauge pressure</span><span>${(f.P / 1e5).toFixed(2)} bar</span><span>Change since drilling</span><span>${w.hist && w.hist.length ? (f.P / 1e5 - w.hist[0].P).toFixed(2) + ' bar' : '—'}</span></div>`;
      h += `<h4>Pressure record (bar)</h4><div class="chart-wrap"><canvas id="ch-mon"></canvas></div><p>Falling pressure means the reservoir is being drained faster than it recharges.</p>`;
    } else if (w.type !== 'tg') {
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
    if (w.log && w.log.length) h += `<h4>Well log</h4><canvas id="ch-log" class="welllog" width="460" height="${Math.max(300, 120 + (w.bottom + 1) * 14)}"></canvas>
      <p>If the stable temperature touches the boiling curve, the reservoir is boiling at that depth.</p>`;
    else h += `<h4>Temperature log vs boiling-point-for-depth</h4><div class="chart-wrap"><canvas id="ch-prof"></canvas></div>
      <p>If the measured temperature touches the boiling curve, the reservoir is boiling at that depth.</p>`;
    if (w.type !== 'tg' && w.type !== 'monitor' && w.hist && w.hist.length > 1) h += `<h4>Feed temperature history</h4><div class="chart-wrap"><canvas id="ch-hist"></canvas></div>`;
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
    if ($('ch-log')) G.device.drawWellLog($('ch-log'), w);
    const prof = [], bpd = [];
    if ($('ch-prof')) for (let z = 0; z <= w.bottom; z++) {
      const i = R.idx(w.x, w.y, z), d = R.depth(z);
      prof.push([d, m.T[i]]);
      bpd.push([d, TH.tsat(m.P[i])]);
    }
    if ($('ch-prof')) C.line($('ch-prof'), [{ name: 'Measured temperature', color: COL.geo, data: prof }, { name: 'Boiling point for depth', color: COL.hydro, data: bpd, dash: [5, 4] }],
      { height: 160, yMin: 0, xlabel: 'Depth', xfmt: (v) => v.toFixed(0) + ' m', yfmt: (v) => v.toFixed(0), unit: ' °C', ylabel: '°C' });
    if ($('ch-mon')) C.line($('ch-mon'), [{ name: 'Pressure', color: COL.hydro, data: (w.hist || []).map((p) => [p.t, p.P]) }], { height: 130, xlabel: 'Year', xfmt: (v) => v.toFixed(1), yfmt: (v) => v.toFixed(1), unit: ' bar', ylabel: 'bar', empty: 'Readings are logged monthly' });
    if ($('ch-hist')) C.line($('ch-hist'), [{ name: 'Feed temperature', color: COL.geo, data: w.hist.map((p) => [p.t, p.T]) }], { height: 130, xlabel: 'Year', xfmt: (v) => v.toFixed(1), yfmt: (v) => v.toFixed(0), unit: ' °C', ylabel: '°C' });
  }

  function buildingPanel(body, t) {
    const g = game(), B = P.B[t.type];
    let h = `<h3>${B.name}</h3><p>${B.desc}</p>`;
    if (t.type === 'mt') h += `<p class="note">Recording… data ready in ${Math.max(0, Math.ceil(t.daysLeft))} day(s).</p>`;
    if (t.type === 'seismic') h += `<p class="note">${t.daysLeft > 0 ? `Listening for micro-earthquakes… ${Math.ceil(t.daysLeft)} days left.` : `Done: ${(g.res.quakes || []).length} events recorded in total. See them as yellow dots in the underground view.`}</p>`;
    if (B.sensor) { body.innerHTML = h; return; }
    if (t.outage > 0) h += `<p class="note bad">⚠ Offline: ${t.outReason} — back in ${Math.ceil(t.outage)} days. Real plants have trips and maintenance too; that's why even geothermal's capacity factor isn't 100%.</p>`;
    const net = P.networks(g.tiles).find((n) => n.tiles.includes(g.selected.c));
    const res = g.plantOut.nets.find((n) => n.tiles.includes(g.selected.c));
    if (net) {
      const counts = {};
      for (const x of net.tiles) { const ty = g.tiles[x].type; counts[ty] = (counts[ty] || 0) + 1; }
      h += `<h4>This network (${net.tiles.length} connected blocks)</h4><div class="kv">`;
      for (const k in counts) h += `<span>${k === 'prod' ? 'Production wells' : k === 'inj' ? 'Injection wells' : P.B[k].name}</span><span>× ${counts[k]}</span>`;
      h += `<span>Net export</span><span>${res ? res.MW.toFixed(1) : 0} MW</span></div>`;
      if (res && res.note) h += `<p class="note warn">${res.note}</p>`;
    }
    h += `<p style="margin-top:10px">Tip: buildings only work together when they touch side-by-side, north/south/east/west. New buildings are piped to your plant automatically; a ⚠ sign floats over anything that is still missing a link.</p>`;
    body.innerHTML = h;
  }

  // ---- Plant layout guide: which building feeds which ---------------------------------
  function plantGuide(highlight) {
    const hl = new Set(highlight || []);
    const box = (x, y, w, id, icon, name, sub) => `<g class="pg-box${hl.has(id) ? ' hl' : ''}"><rect x="${x}" y="${y}" width="${w}" height="46" rx="8"/><text x="${x + w / 2}" y="${y + 20}" class="pg-t">${icon} ${name}</text><text x="${x + w / 2}" y="${y + 36}" class="pg-s">${sub}</text></g>`;
    const arrow = (x1, y1, x2, y2, label, cls) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="pg-a ${cls || ''}" marker-end="url(#pg-head)"/>${label ? `<text x="${(x1 + x2) / 2}" y="${(y1 + y2) / 2 - 6}" class="pg-l">${label}</text>` : ''}`;
    return `<div class="pg"><svg viewBox="0 0 760 250" role="img" aria-label="Plant layout: production wells feed a separator; steam goes to turbines and on to the substation; brine goes to a binary unit, direct use and injection wells">
      <defs><marker id="pg-head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" class="pg-hd"/></marker></defs>
      ${box(10, 20, 130, 'prod', '🛢️', 'Production well', 'hot 2-phase fluid')}
      ${box(185, 20, 120, 'separator', '🌀', 'Separator', 'splits steam/brine')}
      ${box(350, 20, 150, 'turbine', '⚡', 'Turbine / BP unit', 'steam → electricity')}
      ${box(545, 20, 140, 'substation', '🗼', 'Substation', 'export to the grid')}
      ${box(350, 100, 150, 'cooling', '🏭', 'Cooling tower', 'optional: 2× power')}
      ${box(185, 180, 120, 'binary', '♻️', 'Binary (ORC)', 'brine → electricity')}
      ${box(350, 180, 150, 'direct', '🌱', 'Direct use', 'greenhouse heat')}
      ${box(545, 180, 140, 'inj', '💧', 'Injection well', 'brine back down')}
      ${arrow(140, 43, 183, 43, 'fluid')}
      ${arrow(305, 43, 348, 43, 'steam')}
      ${arrow(500, 43, 543, 43, 'power')}
      ${arrow(425, 98, 425, 68, '', 'opt')}
      ${arrow(245, 66, 245, 178, 'brine')}
      ${arrow(305, 203, 348, 203, '')}
      ${arrow(500, 203, 543, 203, 'cooled brine')}
      <path d="M300 180 C 360 158, 560 168, 612 70" class="pg-a pw" marker-end="url(#pg-head)"/><text x="580" y="128" class="pg-l">binary power</text>
    </svg>
    <p class="fine">Buildings work together only when they <b>touch side by side</b> (N/S/E/W) — pipes bridge the gaps and are laid for you automatically. A <b style="color:#ffb020">⚠</b> sign floats over anything still missing a link.</p></div>`;
  }

  // ---- Your stations: every group of units joined by pipes is drawn as its own diagram ----
  const ICON = { office: '🏢', prod: '🛢️', inj: '💧', pipe: '' };
  const iconOf = (type) => ICON[type] != null ? ICON[type] : ((G.TOOLS.find((t) => t.id === type) || {}).icon || '▪');
  function stations() {
    const g = game(), po = g.plantOut || {}, nets = po.nets || [];
    const list = [];
    nets.forEach((n, i) => {
      const cnt = {};
      for (const c of n.tiles) { const t = g.tiles[c]; if (!t) continue; const k = t.well ? (t.status === 'ready' || t.status === 'heating' ? t.type : 'rig') : t.type; cnt[k] = (cnt[k] || 0) + 1; }
      const units = Object.keys(cnt).filter((k) => !['pipe', 'office', 'rig', 'monitor', 'tg'].includes(k));
      if (!units.length || (units.length === 1 && (cnt.prod || cnt.inj) === n.tiles.length && n.tiles.length === 1)) return; // a lone well is not a station yet
      list.push({ n, cnt, idx: i });
    });
    return list;
  }
  // the real layout, seen from above: icons where the units are, lines where they join
  function stationMap(n) {
    const g = game(), xs = n.tiles.map((c) => c % R.NX), ys = n.tiles.map((c) => (c / R.NX) | 0);
    const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0 + 1, h = Math.max(...ys) - y0 + 1;
    const cs = Math.max(16, Math.min(40, Math.floor(220 / Math.max(w, h))));
    const set = new Set(n.tiles);
    let lines = '', icons = '';
    for (const c of n.tiles) {
      const x = c % R.NX - x0, y = ((c / R.NX) | 0) - y0, t = g.tiles[c];
      const cx = (x + 0.5) * cs, cy = (y + 0.5) * cs;
      for (const [dx, dy] of [[1, 0], [0, 1]]) {
        const j = c + dx + dy * R.NX;
        if (c % R.NX + dx >= R.NX || !set.has(j)) continue;
        const t2 = g.tiles[j], elec = ['substation', 'office'].includes(t.type) || ['substation', 'office'].includes(t2.type);
        lines += `<line x1="${cx}" y1="${cy}" x2="${cx + dx * cs}" y2="${cy + dy * cs}" class="${elec ? 'sm-cable' : 'sm-pipe'}"/>`;
      }
      icons += t.type === 'pipe' ? `<circle cx="${cx}" cy="${cy}" r="2.5" class="sm-node"/>` : `<rect x="${x * cs + 1}" y="${y * cs + 1}" width="${cs - 2}" height="${cs - 2}" rx="4" class="sm-tile"/><text x="${cx}" y="${cy + cs * 0.17}" font-size="${cs * 0.5}">${iconOf(t.type)}</text>`;
    }
    return `<svg class="st-map" viewBox="-2 -2 ${w * cs + 4} ${h * cs + 4}" style="width:${Math.min(240, w * cs + 4)}px" role="img" aria-label="Layout of this station seen from above">${lines}${icons}</svg>`;
  }
  // the process: what flows from which unit to which, with this station's numbers
  function stationFlow(st) {
    const c = st.cnt, r = st.n, f = (v, u) => `${(v || 0).toFixed(1)} ${u}`;
    const gen = (c.turbine || 0) + (c.bpunit || 0), hasProd = c.prod > 0;
    const box = (x, y, k, name, n, need) => {
      if (!n && !need) return '';
      return `<g class="sf-box ${n ? '' : 'miss'}"><rect x="${x}" y="${y}" width="96" height="44" rx="7"/><text x="${x + 48}" y="${y + 19}" class="sf-t">${iconOf(k)} ${name}</text><text x="${x + 48}" y="${y + 35}" class="sf-s">${n ? '× ' + n : 'missing'}</text></g>`;
    };
    const arr = (x1, y1, x2, y2, label, cls) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="sf-a ${cls || ''}" marker-end="url(#sf-head)"/>${label ? `<text x="${(x1 + x2) / 2}" y="${Math.min(y1, y2) + (y1 === y2 ? -5 : (Math.abs(y2 - y1) / 2))}" class="sf-l" ${y1 !== y2 ? `dx="6" text-anchor="start"` : ''}>${label}</text>` : ''}`;
    let s = `<defs><marker id="sf-head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#8b98a5"/></marker></defs>`;
    // top row: wells → separator → turbine → substation
    s += box(4, 10, 'prod', 'Prod. wells', c.prod, true);
    const needSep = hasProd && !c.binary;
    s += box(150, 10, 'separator', 'Separator', c.separator, needSep);
    s += box(296, 10, gen ? 'turbine' : 'binary', gen ? (c.turbine ? 'Turbine' : 'BP unit') : 'Generator', gen || (c.binary ? 0 : 0), !c.binary);
    s += box(442, 10, 'substation', 'Substation', c.substation, true);
    if (c.prod && c.separator) s += arr(100, 32, 148, 32, f(r.produced, 'kg/s'));
    if (c.separator && gen) s += arr(246, 32, 294, 32, f(r.steam, 'kg/s'));
    if (gen && c.substation) s += arr(392, 32, 440, 32, f(r.grossMW, 'MW'), 'pw');
    // LP flash under the separator, cooling under the turbine
    if (c.flash2) { s += box(150, 80, 'flash2', 'LP flash', c.flash2); s += arr(198, 56, 198, 78, ''); if (gen) s += `<line x1="246" y1="102" x2="294" y2="44" class="sf-a" marker-end="url(#sf-head)"/><text x="252" y="122" class="sf-l" text-anchor="start">LP steam</text>`; }
    if (c.cooling) { s += box(296, 80, 'cooling', 'Cooling', c.cooling); s += arr(344, 78, 344, 56, ''); }
    // bottom row: brine → binary → direct use → injection
    const by = 150;
    s += box(150, by, 'binary', 'Binary', c.binary);
    s += box(296, by, 'direct', 'Direct use', c.direct);
    s += box(442, by, 'inj', 'Inj. wells', c.inj, hasProd);
    if (c.separator || c.binary) {
      const from = c.flash2 ? 124 : 56, firstX = c.binary ? 150 : c.direct ? 296 : 442;
      if (c.binary && !c.separator) s += `<path d="M52 56 V ${by + 22} H 148" class="sf-a" marker-end="url(#sf-head)"/><text x="62" y="${by - 30}" class="sf-l" text-anchor="start">${f(r.produced, 'kg/s')}</text><text x="62" y="${by - 16}" class="sf-l" text-anchor="start">hot water</text>`;
      else if (c.binary) s += arr(198, from, 198, by - 2, f(r.brine, 'kg/s brine'));
      else s += `<path d="M198 ${from} V ${by + 22} H ${firstX - 2}" class="sf-a" marker-end="url(#sf-head)"/><text x="204" y="${by - 6}" class="sf-l" text-anchor="start">${f(r.brine, 'kg/s brine')}</text>`;
      if (c.binary && c.direct) s += arr(246, by + 22, 294, by + 22, '');
      if ((c.binary || c.direct) && c.inj) s += arr(c.direct ? 392 : 246, by + 22, 440, by + 22, f(r.injected, 'kg/s'));
      if (c.binary && c.substation) s += `<path d="M246 ${by + 6} C 330 ${by - 30}, 420 110, 490 56" class="sf-a pw" marker-end="url(#sf-head)"/>`;
    }
    if (c.inj && hasProd && !(c.separator || c.binary)) s += `<text x="494" y="${by + 60}" class="sf-l">waiting for brine</text>`;
    return `<svg class="st-flow" viewBox="0 0 550 ${by + 66}" role="img" aria-label="Process diagram of this station">${s}</svg>`;
  }
  function stationsHtml() {
    const list = stations();
    if (!list.length) return `<p class="fine">No stations yet. Units that touch, or are joined by pipes, form a station. Each one gets its own diagram here.</p>`;
    return list.map((st, k) => {
      const r = st.n, g = game();
      const cs = r.tiles.map((c) => [c % R.NX, (c / R.NX) | 0]);
      const mx = cs.reduce((a, b) => a + b[0], 0) / cs.length, my = cs.reduce((a, b) => a + b[1], 0) / cs.length;
      const ok = r.MW > 0.05, warn = r.note || ((r.dumped || 0) > 1 ? 'Brine is being dumped: add injection wells' : '') || (r.ssi > 1.1 ? `Silica scaling risk (index ${r.ssi.toFixed(2)})` : '');
      return `<div class="station">
        <div class="st-head"><b>Station ${String.fromCharCode(65 + k)}</b><span class="fine">${km(Math.round(mx), Math.round(my))} · ${r.tiles.length} tiles</span>
          <span class="st-mw ${ok ? 'okc' : ''}">${ok ? '⚡ ' + r.MW.toFixed(1) + ' MW net' : 'not generating'}</span>
          <button class="st-go" data-x="${mx}" data-y="${my}">📍 Show me</button></div>
        ${warn ? `<p class="note warn">⚠ ${warn}</p>` : ''}
        <div class="st-body"><div><div class="fine">Layout from above</div>${stationMap(r)}</div><div class="st-fw"><div class="fine">What flows where</div>${stationFlow(st)}</div></div>
      </div>`;
    }).join('');
  }

  // ---- Plant panel -----------------------------------------------------------
  function togglePlant() { G.device.toggle('plant'); }
  let pgOpen = null; // remembers whether the layout guide is folded
  function plantPanel() {
    const g = game(), po = g.plantOut, S = g.settings;
    if (!$('plant-body')) return;
    const fl = TH.tsat(S.psep * 1e5);
    let h = `<h3>⚙ Plant control room</h3>
      <h4>Your stations</h4><div id="stations">${stationsHtml()}</div>
      <details class="pg-wrap" id="pg-det" ${(pgOpen == null ? !g.tiles.some((t) => t && t.type === 'substation') : pgOpen) ? 'open' : ''}><summary>🧭 How to lay out a power station</summary>${plantGuide()}</details>
      <div class="slider"><span>Separator pressure</span><b id="v-psep">${S.psep.toFixed(1)} bar (${fl.toFixed(0)} °C)</b><input id="s-psep" type="range" min="2" max="20" step="0.5" value="${S.psep}"></div>
      ${g.tiles.some((t) => t && t.type === 'flash2') ? `<div class="slider"><span>LP flash pressure (double flash)</span><b id="v-psep2">${(S.psep2 || 2).toFixed(1)} bar</b><input id="s-psep2" type="range" min="0.5" max="6" step="0.1" value="${S.psep2 || 2}"></div>` : ''}
      ${po && po.ssi ? `<p class="fine">Silica saturation index of your brine: <b class="${po.ssi > 1.1 ? 'bad' : 'okc'}">${po.ssi.toFixed(2)}</b> ${po.ssi > 1.1 ? '— scaling risk (keep brine hotter)' : '— OK'}. See 🔬 Inside the plant.</p>` : ''}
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
    $('pg-det').ontoggle = (e) => { pgOpen = e.target.open; };
    $('stations').onclick = (e) => { const b = e.target.closest('.st-go'); if (!b) return; G.device.close(); G.main.setView('survey'); G.world.focus(+b.dataset.x, +b.dataset.y); if (G.world.cam) G.world.cam.dist = Math.min(G.world.cam.dist || 120, 90); };
    $('s-psep').oninput = (e) => { S.psep = +e.target.value; G.main.solvePlant(); $('v-psep').textContent = `${S.psep.toFixed(1)} bar (${TH.tsat(S.psep * 1e5).toFixed(0)} °C)`; };
    $('s-psep').onchange = plantPanel;
    if ($('s-psep2')) { $('s-psep2').oninput = (e) => { S.psep2 = Math.min(+e.target.value, S.psep - 0.5); G.main.solvePlant(); $('v-psep2').textContent = S.psep2.toFixed(1) + ' bar'; }; $('s-psep2').onchange = plantPanel; }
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
    if (g.selected && !$('side').classList.contains('hidden') && tickN % 10 === 0 && !$('side').matches(':hover')) refreshSide();
  }

  // ---- Drilling rig: live log & decisions ------------------------------------------
  function rigPanel(body, w, h) {
    const g = game(), RIG = G.main.RIG;
    const st = { drilling: '⛏ Drilling', paused: '⏸ Paused — waiting for your decision', casing: '🔩 Running & cementing casing', testing: '💧 Injection (completion) test', heating: '🌡 Heating up after completion' }[w.status];
    const last = w.log[w.log.length - 1];
    const day = RIG[w.type].day * (w.bigBore ? 1.35 : 1);
    h += `<div class="kv"><span>Status</span><span>${st}</span><span>Measured depth</span><span><b>${Math.round(w.depthM)} m</b></span>
      <span>Production casing</span><span>${w.casing != null ? 'to ' + (w.casing + 1) * R.DZ + ' m' : w.status === 'casing' ? 'running…' : 'not yet run'}</span>
      ${last ? `<span>Latest cuttings</span><span>${R.ROCKS[last.rock].name.replace(/ \(.*/, '')}, ${last.alt}</span>
      <span>Mud returns</span><span>${last.tmud == null ? '<b style="color:#ff7b72">none — total loss</b>' : last.tmud.toFixed(0) + ' °C'}${last.loss && last.tmud != null ? `, losing ${last.loss} L/s` : ''}</span>` : ''}
      ${last && last.swl != null ? `<span>Standing water level</span><span>${last.swl <= 0 ? 'at surface (overpressured!)' : last.swl + ' m below ground'}</span>` : ''}
      ${w.tests.length ? `<span>Injectivity tests</span><span>${w.tests.map((t) => `${t.II.toFixed(1)} kg/s/bar @ ${t.depth} m`).join('<br>')}</span>` : ''}
      <span>Spent so far</span><span>$${money(w.cost)} (rig ${w.status === 'paused' ? '$' + money(day * 0.5) + '/day on standby' : '$' + money(day) + '/day'})</span></div>`;
    if (w.status === 'heating') h += `<p class="note">The rig has moved off. Drilling mud cooled the rock around the hole; over ${w.heatTotal / 24} days it warms back up. ${Math.ceil(w.heatLeft / 24)} days left before the stable temperature & pressure logs and the discharge test.</p>`;
    else h += `<div class="row rig-btns">
      ${w.status === 'drilling' ? '<button id="r-pause">⏸ Pause</button>' : `<button id="r-drill" class="primary" ${w.status !== 'paused' ? 'disabled' : ''}>⛏ Drill on</button>`}
      <button id="r-case" ${w.status !== 'paused' || w.casing != null ? 'disabled' : ''} title="Cement steel casing from the surface to the current depth. Everything above it is sealed off.">🔩 Run casing here</button>
      <button id="r-test" ${w.status !== 'paused' ? 'disabled' : ''} title="Pump water in and measure how easily the rock takes it (1 day, $40k)">💧 Injection test</button>
      <button id="r-done" ${w.status !== 'paused' ? 'disabled' : ''}>🏁 Stop & complete</button></div>
      <label class="row fine"><input type="checkbox" id="r-auto" ${w.autoStop ? 'checked' : ''}> Pause automatically on total loss of circulation</label>`;
    h += `<p class="note">How real engineers decide: <b>cuttings</b> show the rock and its clay minerals (smectite = cool clay cap, epidote = above ~240 °C). <b>Run casing</b> once you're through the clay cap. Below it, <b>mud losses</b> reveal permeable fractures — the feed zones. Mud returns read far cooler than the rock; the true temperature only shows after the well <b>heats up</b>.</p>
      <canvas id="ch-log" class="welllog" width="460" height="${Math.max(320, 140 + (w.bottom + 2) * 14)}"></canvas>`;
    body.innerHTML = h;
    const A = (act) => () => G.main.rigAction(w, act);
    if ($('r-pause')) $('r-pause').onclick = A('pause');
    if ($('r-drill')) $('r-drill').onclick = A('drill');
    if ($('r-case')) $('r-case').onclick = A('casing');
    if ($('r-test')) $('r-test').onclick = A('test');
    if ($('r-done')) $('r-done').onclick = A('complete');
    if ($('r-auto')) $('r-auto').onchange = (e) => { w.autoStop = e.target.checked; };
    G.device.drawWellLog($('ch-log'), w);
  }

  function rigDialog(kind, x, y) {
    const g = game(), m = g.res, RIG = G.main.RIG;
    const c = y * R.NX + x;
    if (!G.main.canPlace(c)) { toast(G.main.springAt(c) ? 'Hot springs are protected — drill elsewhere.' : 'That spot is taken.', 'bad'); return; }
    const name = { prod: 'production well', inj: 'injection well', monitor: 'monitoring well' }[kind];
    const it = G.sensors.interpret(m, 'temp');
    const rows = [5, 10, 15, 20].map((z) => {
      const i = R.idx(x, y, z), known = m.knownT[i], est = it[i];
      return `<span>${z * 100 + 50} m</span><span>${known ? m.T[i].toFixed(0) + ' °C (measured)' : est === est ? '~' + est.toFixed(0) + ' °C (your model)' : 'no data'}${m.mt[i] >= 0 ? ` · ${m.mt[i].toFixed(0)} Ωm` : ''}</span>`;
    }).join('');
    const render = () => {
      const big = $('d-big') && $('d-big').checked, pump = $('d-pump') && $('d-pump').checked;
      const mob = RIG[kind].mob * (big ? 1.35 : 1) + (pump ? 1.2e6 : 0), day = RIG[kind].day * (big ? 1.35 : 1);
      $('d-cost').innerHTML = `<span>Rig mobilisation</span><span>$${money(mob)}</span><span>Rig day rate</span><span>$${money(day)}/day (half on standby)</span><span>Typical 1.5 km well</span><span>~$${money(mob + day * 32 + 1.5e3 * 350)} and ~5 weeks</span>`;
      $('d-go').disabled = g.money < mob;
    };
    modal(`<h2>${{ prod: '🛢️', inj: '💧', monitor: '📍' }[kind]} Set up a ${name} rig at ${km(x, y)}</h2>
      <p>There is no "target depth" button in real life. You <b>drill step by step</b> and decide as the data comes in: when to run casing, when you have hit enough permeable feed zones, and when to stop. ${kind === 'inj' ? 'Injectors want permeable rock, ideally away from (or deeper than) your production wells.' : kind === 'monitor' ? 'A slim, cheaper hole fitted with permanent pressure gauges.' : 'Producers want hot AND permeable rock below the clay cap.'}</p>
      <h4>What you know below this spot</h4><div class="kv">${rows}</div>
      ${g.unlocked.has('bigbore') && kind !== 'monitor' ? '<label class="row"><input type="checkbox" id="d-big"> Big-bore well (+35% cost, ~1.8× productivity)</label>' : ''}
      ${g.unlocked.has('pump') && kind === 'prod' ? '<label class="row"><input type="checkbox" id="d-pump"> Downhole pump (+$1.2M) — for cooler wells feeding a binary plant</label>' : ''}
      <label class="row"><input type="checkbox" id="d-auto" checked> Pause drilling automatically when circulation is totally lost</label>
      <div class="kv" id="d-cost" style="margin:10px 0"></div>
      <div class="row"><button class="primary" id="d-go">Mobilise rig & spud in</button><button id="d-cancel">Cancel</button></div>`, { pause: true, onClose: () => G.world.showDrillLine(null) });
    if ($('d-big')) $('d-big').onchange = render;
    if ($('d-pump')) $('d-pump').onchange = render;
    $('d-cancel').onclick = closeModal;
    $('d-go').onclick = () => {
      const big = $('d-big') && $('d-big').checked, pump = $('d-pump') && $('d-pump').checked;
      if (G.main.startRig(kind, x, y, { bigBore: big, pump, autoStop: $('d-auto').checked })) { if (!$('modal').classList.contains('hidden') && $('d-go')) closeModal(); }
    };
    render();
  }

  // ---- First-person HUD: crosshair, target label, tool tip ----------------------------
  function refreshCrosshair() {
    const fp = G.world.mode === 'fp', lk = G.main.isLooking();
    if (G.main.dragLook() && !G.main.lockWorked) $('fp-hint').innerHTML = '<b>Click to play</b><br>This window cannot capture the mouse, so the view follows the cursor — rest it at the screen edge to keep turning.<br>For proper mouse-look, open the game in Chrome or Edge (run <b>Play Deep Heat.bat</b>).<br>WASD walk · wheel or ←/→ tools · tap Shift or ↑/↓ for more tools · Tab field computer · Esc pause menu';
    $('crosshair').classList.toggle('hidden', !fp || !lk || G.main.paused);
    $('fp-hint').classList.toggle('hidden', !game().running || !fp || lk || G.main.paused || G.device.isOpen || !$('modal').classList.contains('hidden'));
  }
  function crosshairLabel(hit, tool, ok, plan) {
    refreshCrosshair();
    const el = $('xh-label'), g = game();
    if (tool === 'computer') { el.innerHTML = '<span class="dim">click to open the field computer</span>'; return; }
    if (!hit) { el.textContent = ''; return; }
    if (hit.kind === 'outside') { el.innerHTML = '<span class="dim">Outside your concession</span>'; return; }
    if (hit.kind !== 'tile') { el.textContent = ''; return; }
    const c = hit.y * R.NX + hit.x, t = g.tiles[c], sp = g.springs.find((s) => s.c === c);
    const what = t ? (t.well ? `${{ prod: 'Production well', inj: 'Injection well', monitor: 'Monitoring well', tg: 'TG hole' }[t.type]} #${t.id}${t.status !== 'ready' && t.type !== 'tg' ? ' — ' + t.status : ''}` : (P.B[t.type] ? P.B[t.type].name : 'Site office')) : sp ? `${sp.boiling ? 'Boiling spring' : 'Hot spring'} · ${Math.min(100, sp.T).toFixed(0)} °C` : `Ground · ${(hit.x * 0.2).toFixed(1)} km E, ${(hit.y * 0.2).toFixed(1)} km S`;
    const T = G.TOOLS.find((q) => q.id === tool);
    let act = '';
    if (tool === 'inspect') act = 'click to inspect';
    else if (tool === 'demolish') act = t ? 'click to demolish' : '';
    else if (!ok) act = `<span class="bad">can't place ${T.name.toLowerCase()} here</span>`;
    else act = `click: ${T.name}${T.cost ? ' $' + money(T.cost) : ''}${G.main.BUILDINGS.includes(tool) ? ' · R rotate' : ''}`;
    // will it join the plant?
    if (plan && ok) act += plan.direct ? '<br><span class="okc">🔗 joins your plant directly</span>'
      : plan.path && plan.path.length ? `<br><span class="okc">🔗 + ${plan.path.length} pipe${plan.path.length > 1 ? 's' : ''} laid automatically ($${money(plan.path.length * P.B.pipe.cost)})</span>`
      : '<br><span class="bad">⚠ nothing to connect to nearby — it will stand alone</span>';
    // what is the building you're looking at still missing?
    const ci = t && G.main.connectionInfo(c);
    if (ci && !ci.ok) act += `<br><span class="bad">⚠ needs ${ci.required.join(', ')}</span>`;
    else if (ci && ci.ok && tool === 'inspect') act += '<br><span class="okc">✓ connected</span>';
    el.innerHTML = `<b>${what}</b>${act ? '<br>' + act : ''}${tool !== 'inspect' ? '<br><span class="dim">E inspect</span>' : ''}`;
  }
  let tipTimer = 0;
  function showToolTip(id) {
    const t = G.TOOLS.find((x) => x.id === id);
    $('hotbar-tip').innerHTML = `<b>${t.icon} ${t.name}</b>${t.cost ? ` — $${money(t.cost)}` : ''}<br><span style="color:var(--ink-2)">${t.desc}</span>`;
    $('hotbar-tip').classList.remove('hidden');
    clearTimeout(tipTimer); tipTimer = setTimeout(() => $('hotbar-tip').classList.add('hidden'), 2600);
  }

  // ---- Dashboard -------------------------------------------------------------
  let dashTab = 'grid';
  function dashboard() { G.device.open('grid'); }
  let dashRoot = null;
  function drawDashIn(root) {
    dashRoot = root;
    game().flags.openedDashboard = true; G.main.checkMissions();
    root.querySelector('.tabs').onclick = (e) => { const b = e.target.closest('button'); if (b) { dashTab = b.dataset.tab; drawDash(); } };
    drawDash();
  }
  function drawDash() {
    const g = game(), gr = g.grid;
    dashRoot.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === dashTab));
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
      <div class="book-list">${keys.map((k) => { const open = g.mode === 'sandbox' || g.seenLessons.has(k) || k === 'reallife' || k === 'habits'; return `<button data-l="${k}" ${open ? '' : 'disabled'}>${open ? '📄' : '🔒'} ${L[k].title}</button>`; }).join('')}</div>
      <h4 style="margin-top:16px">Controls</h4>
      <p><b>First person:</b> click to look around · <b>WASD</b> walk · <b>Shift</b> run · <b>Space</b> jump · <b>mouse wheel</b>, <b>← / →</b> or <b>[ ]</b> cycle tools, <b>1–0</b> pick a slot · tap <b>Shift</b> or <b>↑ / ↓</b> to flip to the other 10 tools · <b>left-click</b> use it · <b>R</b> / right-click rotate a building · <b>E</b> inspect · <b>F</b> drop a 🚩 waypoint flag (also works in the overhead and underground views) · <b>Tab</b> (or the 💻 slot) field computer · <b>M</b> map · <b>Esc</b> pause menu.</p>
      <p><b>Overhead view (V):</b> left-drag pan · right-drag rotate · wheel zoom · WASD move · <b>U</b> cut away the ground. <b>P</b> pause, <b>H</b> notes.</p>
      <h4>About the model</h4><p>The walkable map is compressed 20× (each 10 m tile stands for a 200 m model column) so you can cross the 6.4 km concession on foot. The reservoir is a 32 × 32 × 24 block 3-D finite-volume model (6.4 × 6.4 km, 2.4 km deep; each block 200 × 200 × 100 m) solving conservation of mass and energy with Darcy flow and buoyancy, IAPWS-IF97 saturation curves, and steam-table enthalpies. It is inspired by — but much simpler than — research simulators such as <b>Waiwera</b> and <b>AUTOUGH2</b> from the University of Auckland's Geothermal Institute.</p>`);
    $('modal-body').querySelector('.book-list').onclick = (e) => { const b = e.target.closest('button'); if (b && !b.disabled) lesson(b.dataset.l, handbook); };
  }

  // ---- Pause menu (Esc) -------------------------------------------------------
  function pauseMenu(open) {
    $('pause').classList.toggle('hidden', !open);
    if (!open) return;
    const g = game(), fp = G.world.mode === 'fp', fs = !!document.fullscreenElement;
    $('pause-body').innerHTML = `<h2>Game paused</h2>
      <button class="primary big" id="p-resume">▶ Back to game</button>
      <div class="pause-grid">
        <button id="p-computer">💻 Field computer</button><button id="p-view">${fp ? '🛰 Overhead view' : '🚶 First person'}</button>
        <button id="p-notes">📘 Field notes</button><button id="p-save">💾 Save game</button>
      </div>
      <h4>Options</h4>
      <div class="opt"><span>Daylight</span><div class="row" id="m-day">${[['cycle', '🌗 Day/night (20 min days)'], ['day', '☀ Always day'], ['night', '🌙 Always night']].map(([k, v]) => `<button data-d="${k}" class="${g.settings.daylight === k ? 'on' : ''}">${v}</button>`).join('')}</div></div>
      <div class="opt"><span>Graphics</span><div class="row" id="m-gfx">${[['high', '✨ High'], ['low', '🐢 Low (laptops)']].map(([k, v]) => `<button data-q="${k}" class="${G.world.quality === k ? 'on' : ''}">${v}</button>`).join('')}</div></div>
      <div class="opt"><span>Auto-connect pipes</span><div class="row" id="m-pipe"><button data-p="on" class="${g.settings.autoPipe !== false ? 'on' : ''}">🔗 On</button><button data-p="off" class="${g.settings.autoPipe === false ? 'on' : ''}">Off</button></div></div>
      <div class="opt"><span>Screen</span><div class="row"><button id="p-fs">${fs ? '🗗 Leave full screen' : '⛶ Full screen'}</button></div></div>
      <button id="p-quit" class="quit">🚪 Save &amp; quit to title</button>
      <p class="fine">Esc or “Back to game” resumes. The game clock is stopped while this menu is open.</p>`;
    $('p-resume').onclick = () => G.main.closePause();
    $('p-computer').onclick = () => G.main.openComputer();
    $('p-view').onclick = () => { G.main.closePause(false); G.main.setView(fp ? 'survey' : 'fp'); if (!fp) G.main.resumeLook(); };
    $('p-notes').onclick = handbook;
    $('p-save').onclick = () => G.main.save();
    $('p-fs').onclick = () => { (fs ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => toast('This window does not allow full screen.', 'bad')).then(() => setTimeout(() => pauseMenu(G.main.paused), 150)); };
    $('m-day').onclick = (e) => { const b = e.target.closest('button'); if (b) { g.settings.daylight = b.dataset.d; pauseMenu(true); } };
    $('m-gfx').onclick = (e) => { const b = e.target.closest('button'); if (b) { G.main.setGraphics(b.dataset.q); pauseMenu(true); } };
    $('m-pipe').onclick = (e) => { const b = e.target.closest('button'); if (b) { g.settings.autoPipe = b.dataset.p === 'on'; pauseMenu(true); } };
    $('p-quit').onclick = () => { G.main.save(); location.reload(); };
  }

  function menu() {
    if (!G.main.paused) return G.main.openPause();
    modal(`<h2>☰ Menu</h2><div class="row"><button class="primary" id="m-save">💾 Save game</button><button id="m-load">📂 Load saved game</button><button id="m-new">🔄 New game</button></div>
      <p class="fine">Saves are stored in this browser on this computer.</p>
      <h4>Daylight</h4><div class="row" id="m-day">${[['day', '☀ Always day'], ['cycle', '🌗 Slow cycle (20 min days)'], ['night', '🌙 Always night']].map(([k, v]) => `<button data-d="${k}" class="${game().settings.daylight === k ? 'on' : ''}">${v}</button>`).join('')}</div>
      <h4>Graphics</h4><div class="row" id="m-gfx">${[['high', '✨ High (shadows, full forest)'], ['low', '🐢 Low (for school laptops)']].map(([k, v]) => `<button data-q="${k}" class="${G.world.quality === k ? 'on' : ''}">${v}</button>`).join('')}</div>
      <p class="fine">Low graphics turns off shadows, thins the forest and renders at normal resolution. The simulation is identical. Remembered on this computer.</p>`);
    $('m-day').onclick = (e) => { const b = e.target.closest('button'); if (b) { game().settings.daylight = b.dataset.d; menu(); } };
    $('m-gfx').onclick = (e) => { const b = e.target.closest('button'); if (b) { G.main.setGraphics(b.dataset.q); menu(); } };
    $('m-save').onclick = () => { G.main.save(); closeModal(); };
    $('m-load').onclick = () => G.main.load();
    $('m-new').onclick = () => location.reload();
  }

  function victory() {
    modal(`<h2>🎉 Congratulations, Engineer!</h2><p>You explored a geothermal field, drilled it, built a power station and ran it sustainably for a decade. That's the whole life of a real geothermal project — from the first hot spring to reliable, low-carbon baseload power.</p>
      <p>Keep playing to see how your field behaves over 30–50 years, or start a <b>Sandbox</b> to experiment with different strategies.</p><button class="primary" id="v-ok">Keep playing</button>`);
    $('v-ok').onclick = closeModal;
  }

  function refreshAll() { refreshTop(true); refreshHotbar(); refreshMission(); refreshLegend(); refreshSide(); refreshCrosshair(); }

  function init() {
    initTop(); initHotbar();
    $('modal-close').onclick = closeModal;
    $('modal').onclick = (e) => { if (e.target.id === 'modal') closeModal(); };
    document.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => { $(b.dataset.close).classList.add('hidden'); if (b.dataset.close === 'side') { game().selected = null; game().selectedCell = null; } }));
    const seed = () => Math.max(1, Math.min(99999, +$('seed').value || 1));
    $('new-campaign').onclick = () => G.main.newGame('campaign', seed());
    $('new-sandbox').onclick = () => G.main.newGame('sandbox', seed());
    $('btn-random').onclick = () => { $('seed').value = 1 + Math.floor(Math.random() * 99999); };
    $('gfx-start').value = G.world.quality;
    $('gfx-start').onchange = (e) => G.main.setGraphics(e.target.value);
    if (G.main.hasSave()) { $('continue').classList.remove('hidden'); $('continue').onclick = G.main.load; }
  }

  G.ui = { plantGuide, dateStr, km, pauseMenu, init, toast, money, lesson, modal, closeModal, refreshAll, refreshTop, refreshHotbar, refreshMission, refreshLegend, refreshSide, tickPanels, togglePlant, dashboard, drawDashIn, plantPanel, wellPanel, handbook, rigDialog, victory, legendScale, refreshCrosshair, crosshairLabel, showToolTip };
})();
