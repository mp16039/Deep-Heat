/* ============================================================================
 * explorer.js — "Inside the plant": animated cutaways of the separator, the
 * second (LP) flash, the steam turbine & condenser and the binary (ORC) loop,
 * plus a technology chooser. Every number comes from the same steam tables
 * and turbine model the plant itself uses, so moving a slider here shows
 * exactly what that change does to your power station.
 * ==========================================================================*/
(function () {
  'use strict';
  const G = window.GEO, TH = G.thermo;
  const $ = (id) => document.getElementById(id);
  const game = () => G.game;
  const st = { page: 'separator', benchT: null, mode: 'cond', binary: true, raf: 0 };

  // ---- the "test bench": what 100 kg/s from your wells would do ---------------------
  function fieldT() {
    const g = game(), ws = g.tiles.filter((t) => t && t.type === 'prod' && t.status === 'ready' && t.feedT);
    return ws.length ? Math.max(...ws.map((w) => w.feedT)) : null;
  }
  const binW = (Tin, Tout) => { if (Tin <= Tout + 5) return 0; const Tavg = (Tin + Tout) / 2 + 273.15; return TH.CP * (Tin - Tout) * 0.52 * (1 - 303 / Tavg); };
  const silicaRes = (T) => 10 ** (5.19 - 1309 / (T + 273.15)); // quartz solubility at reservoir T (mg/kg)
  const silicaAm = (T) => 10 ** (4.52 - 731 / (T + 273.15)); // amorphous silica solubility (mg/kg)
  function bench(Tres, P1bar, P2bar, binOut, opts) {
    opts = opts || {};
    const q = 100, h = TH.hf(Math.min(Tres, 350));
    const f1 = TH.flash(h, P1bar * 1e5);
    const cond = opts.mode !== 'bp';
    const work = (T) => cond ? TH.turbineWork(T, 45, 0.84) * 0.97 : (T > 105 ? TH.turbineWork(T, 100, 0.80) * 0.97 : 0);
    const steam1 = q * f1.x, brine1 = q - steam1, w1 = work(f1.Ts);
    let MW = steam1 * w1 / 1e6, steam2 = 0, brine = brine1, Tb = f1.Ts, f2 = null, w2 = 0;
    if (opts.double && P2bar < P1bar - 0.3) {
      f2 = TH.flash(TH.hf(f1.Ts), P2bar * 1e5);
      steam2 = brine1 * f2.x; w2 = work(f2.Ts);
      MW += steam2 * w2 / 1e6; brine -= steam2; Tb = f2.Ts;
    }
    let binMW = 0;
    if (opts.binary) { binMW = brine * binW(Tb, binOut) / 1e6; if (binMW > 0) Tb = binOut; }
    MW += binMW;
    const parasitic = MW * (cond ? 0.06 : 0.04);
    const ssi = silicaRes(Tres) * q / brine / silicaAm(Tb);
    return { q, h, f1, f2, steam1, steam2, brine1, brine, Tb, w1, w2, binMW, gross: MW, net: MW - parasitic, ssi };
  }

  // ---- pages -------------------------------------------------------------------------
  const PAGES = [
    ['separator', '🌀 Separator'], ['flash2', '♨️ Double flash'], ['turbine', '⚡ Turbine & condenser'], ['binary', '♻️ Binary (ORC)'], ['tech', '🧭 Which technology?'],
  ];
  function render(el) {
    const g = game(), S = g.settings;
    if (st.benchT == null) st.benchT = Math.round(fieldT() || 260);
    el.innerHTML = `<div class="ex-nav">${PAGES.map(([k, v]) => `<button data-pg="${k}" class="${st.page === k ? 'on' : ''}">${v}</button>`).join('')}</div>
      <div class="ex-wrap">
        <div class="ex-left"><canvas id="ex-cv" width="640" height="420"></canvas></div>
        <div class="ex-right">
          <div class="slider"><span>Reservoir fluid temperature (test bench)</span><b id="ex-vT"></b><input type="range" id="ex-T" min="120" max="340" step="5" value="${st.benchT}"></div>
          <p class="fine">${fieldT() ? `Your hottest well feeds at ${fieldT().toFixed(0)} °C.` : 'Drill a production well to load your own field\'s temperature.'} Figures are for <b>100 kg/s</b> of well fluid.</p>
          <div class="slider"><span>Separator pressure <span class="real-tag">changes your plant</span></span><b id="ex-vP1"></b><input type="range" id="ex-P1" min="2" max="20" step="0.5" value="${S.psep}"></div>
          <div class="slider ${st.page === 'flash2' || st.page === 'tech' ? '' : 'hide'}"><span>LP flash pressure <span class="real-tag">changes your plant</span></span><b id="ex-vP2"></b><input type="range" id="ex-P2" min="0.5" max="6" step="0.1" value="${S.psep2 || 2}"></div>
          <div class="slider ${st.page === 'binary' || st.page === 'tech' ? '' : 'hide'}"><span>Binary outlet temperature <span class="real-tag">changes your plant</span></span><b id="ex-vB"></b><input type="range" id="ex-B" min="70" max="160" step="5" value="${S.binOut}"></div>
          ${st.page === 'turbine' ? `<div class="row"><button data-mode="cond" class="${st.mode === 'cond' ? 'on' : ''}">🏭 Condensing</button><button data-mode="bp" class="${st.mode === 'bp' ? 'on' : ''}">💨 Back-pressure</button></div>` : ''}
          <div id="ex-read" class="ex-read"></div>
          <div id="ex-chart-wrap"><div class="fine">Net power per 100 kg/s at each separator pressure</div><canvas id="ex-chart" width="640" height="220"></canvas></div>
        </div>
      </div>
      <div id="ex-text" class="ex-text"></div>`;
    el.querySelector('.ex-nav').onclick = (e) => { const b = e.target.closest('button'); if (b) { st.page = b.dataset.pg; parts.length = 0; render(el); } };
    el.querySelectorAll('[data-mode]').forEach((b) => (b.onclick = () => { st.mode = b.dataset.mode; render(el); }));
    const apply = () => { G.main.solvePlant(); update(); };
    $('ex-T').oninput = (e) => { st.benchT = +e.target.value; update(); };
    $('ex-P1').oninput = (e) => { S.psep = +e.target.value; if ((S.psep2 || 2) > S.psep - 0.5) { S.psep2 = Math.max(0.5, S.psep - 0.5); $('ex-P2').value = S.psep2; } apply(); };
    $('ex-P2').oninput = (e) => { S.psep2 = Math.min(+e.target.value, S.psep - 0.5); apply(); };
    $('ex-B').oninput = (e) => { S.binOut = +e.target.value; apply(); };
    update();
    cancelAnimationFrame(st.raf);
    const cv = $('ex-cv');
    let t0 = performance.now();
    const loop = (t) => {
      if (!document.body.contains(cv)) return; // tab closed
      const dt = Math.min(0.05, (t - t0) / 1000); t0 = t;
      draw(cv, dt);
      st.raf = requestAnimationFrame(loop);
    };
    st.raf = requestAnimationFrame(loop);
  }

  let cur = null;
  function update() {
    const g = game(), S = g.settings;
    const P2 = Math.min(S.psep2 || 2, S.psep - 0.5);
    const opts = { mode: st.page === 'turbine' ? st.mode : 'cond', double: st.page === 'flash2', binary: st.page === 'binary' };
    cur = bench(st.benchT, S.psep, P2, S.binOut, opts);
    cur.P1 = S.psep; cur.P2 = P2; cur.opts = opts;
    $('ex-vT').textContent = `${st.benchT} °C`;
    $('ex-vP1').textContent = `${S.psep.toFixed(1)} bar (${cur.f1.Ts.toFixed(0)} °C)`;
    $('ex-vP2').textContent = `${P2.toFixed(1)} bar (${TH.tsat(P2 * 1e5).toFixed(0)} °C)`;
    $('ex-vB').textContent = `${S.binOut} °C`;
    const po = g.plantOut || {};
    const rows = [
      ['Steam from separator', `${cur.steam1.toFixed(1)} kg/s (${(cur.f1.x * 100).toFixed(1)} % flashes)`],
      cur.f2 ? ['Extra LP steam', `${cur.steam2.toFixed(1)} kg/s at ${cur.f2.Ts.toFixed(0)} °C`] : null,
      ['Brine leaving', `${cur.brine.toFixed(1)} kg/s at ${cur.Tb.toFixed(0)} °C`],
      cur.binMW ? ['Binary power', `${cur.binMW.toFixed(2)} MW`] : null,
      ['Work per kg of steam', `${(cur.w1 / 1000).toFixed(0)} kJ/kg`],
      ['Net power (bench)', `<b>${cur.net.toFixed(2)} MW</b> per 100 kg/s`],
      ['Silica saturation', `<span class="${cur.ssi > 1.1 ? 'bad' : cur.ssi > 0.95 ? 'warnc' : 'okc'}">${cur.ssi.toFixed(2)} ${cur.ssi > 1.1 ? '— scaling risk!' : cur.ssi > 0.95 ? '— on the edge' : '— safe'}</span>`],
      ['Your plant right now', `${(po.netMW || 0).toFixed(1)} MW net${po.ssi ? ` · silica index ${po.ssi.toFixed(2)}` : ''}`],
    ].filter(Boolean);
    $('ex-read').innerHTML = `<div class="kv">${rows.map(([a, b]) => `<span>${a}</span><span>${b}</span>`).join('')}</div>`;
    $('ex-text').innerHTML = TEXT[st.page](cur);
    chart();
  }

  // ---- what each page teaches ----------------------------------------------------------
  const TEXT = {
    separator: (c) => `<h4>What happens inside</h4><p>Hot water from the reservoir is under pressure. As it rises up the well the pressure falls, and some of it <b>boils ("flashes") to steam</b>. The mixture enters the separator sideways, so it spins. Heavy water droplets are flung to the wall and drain down, and dry steam leaves from the top for the turbine.</p>
      <p><b>The trade-off:</b> a <i>lower</i> separator pressure flashes more steam, but each kg of that steam is cooler and does less work. A <i>higher</i> pressure gives less, better-quality steam. The chart below shows the best pressure for this reservoir. Real engineers pick it this way, then check silica (it scales the brine pipes if the water gets too cool and concentrated).</p>`,
    flash2: (c) => `<h4>Double flash: squeezing the brine</h4><p>After the first separator, the brine is still at ${c.f1.Ts.toFixed(0)} °C. Dropping it to a lower pressure in a second vessel flashes <b>another ${(c.f2 ? c.f2.x * 100 : 0).toFixed(1)} %</b> into low-pressure steam, which drives the later stages of the turbine.</p>
      <p>In this example that adds about ${c.f2 ? (c.steam2 * c.w2 / 1e6).toFixed(2) : 0} MW per 100 kg/s, but the brine ends up cooler and more concentrated (watch the silica index). In the game, build a ♨️ <b>LP flash vessel</b> next to your separator. It only helps if your turbines have <b>spare capacity</b> for the extra steam.</p>`,
    turbine: (c) => `<h4>Steam to electricity</h4><p>Steam expands through rows of blades, and each row turns a little of its pressure into spin. The shaft drives a generator. How far the steam can expand decides the power:</p>
      <ul><li><b>Back-pressure</b>: exhaust straight to the air at about 1 bar (100 °C). Simple and cheap, but most of the energy leaves in the plume.</li>
      <li><b>Condensing</b>: a condenser chilled by the cooling tower turns the exhaust back to water at about 0.1 bar (45 °C), a near-vacuum. The steam can expand much further, giving roughly <b>twice the power</b> per kg.</li></ul>
      <p>Try both buttons. The game's back-pressure unit and condensing turbine hall use exactly these numbers.</p>`,
    binary: (c) => `<h4>Binary (Organic Rankine Cycle)</h4><p>The geothermal brine never touches the turbine. It passes through a <b>vaporiser</b> (heat exchanger) and boils a second "working fluid", such as pentane, that boils at a much lower temperature than water. That vapour spins its own turbine, is cooled back to liquid in an air-cooled condenser, and is pumped round again in a closed loop.</p>
      <p>Lowering the <b>outlet temperature</b> takes more heat from the brine (more MW), but cold, concentrated brine drops silica scale. Binary plants suit cooler reservoirs (about 100–180 °C) and are also added after a flash plant to use its brine ("bottoming").</p>`,
    tech: (c) => {
      const T = st.benchT;
      const rec = T < 150 ? 'binary' : T < 190 ? 'binary (or single flash at the top of this range)' : T < 240 ? 'single flash, with binary bottoming on the brine' : 'double flash (or flash + binary)';
      const opts = { single: bench(T, game().settings.psep, 2, game().settings.binOut, {}), dbl: bench(T, game().settings.psep, Math.min(game().settings.psep2 || 2, game().settings.psep - 0.5), game().settings.binOut, { double: true }), bin: bench(T, game().settings.psep, 2, game().settings.binOut, { binary: true }) };
      const binOnly = 100 * binW(Math.min(T, 200), game().settings.binOut) / 1e6 * 0.95;
      return `<h4>Which technology fits a ${T} °C reservoir?</h4><p>Recommended: <b>${rec}</b>.</p>
        <div class="kv"><span>Single flash, condensing</span><span>${opts.single.net.toFixed(2)} MW</span><span>Double flash</span><span>${opts.dbl.net.toFixed(2)} MW</span><span>Single flash + binary</span><span>${opts.bin.net.toFixed(2)} MW</span><span>Binary only</span><span>${binOnly.toFixed(2)} MW</span></div>
        <p class="fine">Per 100 kg/s of well fluid. Real plants also weigh cost, silica, gas content and how much fluid the reservoir can give.</p>
        <h4>Around the world</h4><ul>
        <li><b>Dry steam</b>: a few reservoirs make steam directly, like Larderello in Italy (the first geothermal electricity, 1904) and The Geysers in California.</li>
        <li><b>Flash</b>: most hot-water fields, such as Wairakei in New Zealand (1958).</li>
        <li><b>Binary</b>: cooler fields, and as a bottoming cycle on flash plants. Ngā Tamariki in New Zealand is a large binary station.</li>
        <li><b>Combined</b>: some plants pair back-pressure steam turbines with binary units that use their exhaust and brine.</li></ul>`;
    },
  };

  // ---- the chart: power vs separator pressure, with you marked ---------------------------
  function chart() {
    const cv = $('ex-chart'); if (!cv) return;
    const ctx = cv.getContext('2d'), W = cv.width, H = cv.height, pad = { l: 46, r: 12, t: 22, b: 30 };
    ctx.fillStyle = '#0d1117'; ctx.fillRect(0, 0, W, H);
    const S = game().settings, ps = [];
    for (let p = 1; p <= 20; p += 0.5) ps.push(p);
    const opts = cur.opts;
    const series = [{ name: opts.double ? 'double flash' : opts.binary ? 'flash + binary' : opts.mode === 'bp' ? 'back-pressure' : 'single flash', color: '#f08c3a', ys: ps.map((p) => bench(st.benchT, p, Math.min(S.psep2 || 2, p - 0.5), S.binOut, opts).net) }];
    if (opts.double || opts.binary || opts.mode === 'bp') series.push({ name: 'single flash (condensing)', color: '#5fb3ff', ys: ps.map((p) => bench(st.benchT, p, 2, S.binOut, {}).net) });
    const ymax = Math.max(0.5, ...series.flatMap((s) => s.ys)) * 1.1;
    const X = (p) => pad.l + (p - 1) / 19 * (W - pad.l - pad.r), Y = (v) => H - pad.b - v / ymax * (H - pad.t - pad.b);
    ctx.strokeStyle = 'rgba(230,237,243,.12)'; ctx.fillStyle = '#9aa4b0'; ctx.font = '11px system-ui';
    for (let k = 0; k <= 4; k++) { const v = ymax * k / 4, y = Y(v); ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(W - pad.r, y); ctx.stroke(); ctx.fillText(v.toFixed(1), 6, y + 4); }
    for (const p of [2, 5, 10, 15, 20]) ctx.fillText(p + ' bar', X(p) - 12, H - 10);
    ctx.fillText('MW per 100 kg/s', 6, 13);
    series.forEach((s, i) => {
      ctx.strokeStyle = s.color; ctx.lineWidth = 2; ctx.beginPath();
      s.ys.forEach((v, k) => (k ? ctx.lineTo(X(ps[k]), Y(v)) : ctx.moveTo(X(ps[k]), Y(v)))); ctx.stroke();
      ctx.fillStyle = s.color; ctx.fillRect(W - 190, 8 + i * 15, 10, 3); ctx.fillStyle = '#c9d1d9'; ctx.fillText(s.name, W - 175, 13 + i * 15);
    });
    // best point and your setting
    const best = series[0].ys.reduce((b, v, k) => (v > b.v ? { v, k } : b), { v: -1, k: 0 });
    ctx.fillStyle = '#8ff0a8'; ctx.beginPath(); ctx.arc(X(ps[best.k]), Y(best.v), 4, 0, 7); ctx.fill(); ctx.fillText(`best ≈ ${ps[best.k]} bar`, X(ps[best.k]) + 6, Y(best.v) - 6);
    ctx.strokeStyle = '#fff'; ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.moveTo(X(S.psep), pad.t); ctx.lineTo(X(S.psep), H - pad.b); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = '#fff'; ctx.fillText('you', X(S.psep) + 4, pad.t + 10);
  }

  // ---- animated cutaways --------------------------------------------------------------------
  const parts = [];
  let spin = 0, tAcc = 0;
  function draw(cv, dt) {
    const ctx = cv.getContext('2d'), W = cv.width, H = cv.height;
    tAcc += dt;
    ctx.fillStyle = '#0b1016'; ctx.fillRect(0, 0, W, H);
    if (!cur) return;
    lbls = [];
    ({ separator: drawSeparator, flash2: drawDouble, turbine: drawTurbine, binary: drawBinary, tech: drawTech })[st.page](ctx, W, H, dt);
    flushLabels(ctx);
  }
  // labels are queued and drawn last, on a dark backing, so moving particles never hide them
  let lbls = [];
  const label = (ctx, txt, x, y, color, size) => { lbls.push([txt, x, y, color || '#e6edf3', size || 13]); };
  function flushLabels(ctx) {
    for (const [txt, x, y, color, size] of lbls) {
      ctx.font = `${size}px system-ui`;
      const w = ctx.measureText(txt).width;
      ctx.fillStyle = 'rgba(11,16,22,.78)'; ctx.fillRect(x - 3, y - size, w + 6, size + 5);
      ctx.fillStyle = color; ctx.fillText(txt, x, y);
    }
    lbls = [];
  }
  function vessel(ctx, x, y, w, h, title) {
    ctx.fillStyle = '#1b2430'; ctx.strokeStyle = '#8a97a6'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(x, y + w / 2); ctx.arc(x + w / 2, y + w / 2, w / 2, Math.PI, 0); ctx.lineTo(x + w, y + h - w / 2); ctx.arc(x + w / 2, y + h - w / 2, w / 2, 0, Math.PI); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.font = '14px system-ui'; label(ctx, title, x + w / 2 - ctx.measureText(title).width / 2, y + h + 22, '#ffd27a', 14);
  }
  function emit(kind, x, y, vx, vy, life) { parts.push({ kind, x, y, vx, vy, life, age: 0 }); if (parts.length > 700) parts.shift(); }
  function stepParts(ctx, dt, rule) {
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i]; p.age += dt;
      if (rule) rule(p, dt);
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.age > p.life) { parts.splice(i, 1); continue; }
      ctx.globalAlpha = Math.max(0, 1 - p.age / p.life);
      ctx.fillStyle = p.kind === 'steam' ? '#f2f6fa' : p.kind === 'lp' ? '#c7e9ff' : p.kind === 'brine' ? '#3d9be8' : p.kind === 'hot' ? '#ff9a4d' : p.kind === 'orc' ? '#ffb347' : '#5fb3ff';
      ctx.beginPath(); ctx.arc(p.x, p.y, p.kind === 'steam' || p.kind === 'lp' ? 3.2 : 2.4, 0, 7); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  function gauge(ctx, x, y, r, frac, txt) {
    ctx.strokeStyle = '#8a97a6'; ctx.lineWidth = 2; ctx.fillStyle = '#11161d'; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.stroke();
    const a = Math.PI * (0.75 + 1.5 * Math.max(0, Math.min(1, frac)));
    ctx.strokeStyle = '#ff6b6b'; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8); ctx.stroke();
    label(ctx, txt, x - r, y + r + 14, '#c9d1d9', 11);
  }
  function drawSeparator(ctx, W, H, dt) {
    const c = cur, vx = 250, vy = 70, vw = 140, vh = 290;
    vessel(ctx, vx, vy, vw, vh, 'Cyclone separator');
    // inlet
    ctx.fillStyle = '#5a6573'; ctx.fillRect(40, 150, vx - 40, 26); label(ctx, '2-phase fluid from wells', 40, 140, '#ff9a4d');
    label(ctx, `${c.q} kg/s · ${st.benchT} °C reservoir`, 40, 200, '#9aa4b0', 12);
    // steam outlet top
    ctx.fillStyle = '#5a6573'; ctx.fillRect(vx + vw / 2 - 12, 20, 24, vy - 10); ctx.fillRect(vx + vw / 2 - 12, 20, 230, 22);
    label(ctx, `STEAM → turbine · ${c.steam1.toFixed(1)} kg/s`, vx + vw / 2 + 20, 15, '#f2f6fa');
    // brine outlet bottom
    ctx.fillRect(vx + vw - 10, vy + vh - 50, 200, 22);
    label(ctx, `BRINE → binary / injection · ${c.brine1.toFixed(1)} kg/s`, vx + vw + 4, vy + vh - 58, '#5fb3ff');
    // brine pool level
    const lvl = vy + vh - 40 - 30 * (c.brine1 / 100);
    ctx.fillStyle = 'rgba(61,155,232,.55)'; ctx.fillRect(vx + 6, lvl, vw - 12, vy + vh - 12 - lvl);
    // particles: fluid swirls in, droplets spiral down to the pool, steam rises
    const rate = 160;
    for (let k = 0; k < rate * dt; k++) {
      const steam = Math.random() < c.f1.x * 2.2;
      emit(steam ? 'steam' : 'brine', vx + 6, 158 + Math.random() * 14, 60, 0, 6);
    }
    stepParts(ctx, dt, (p) => {
      if (p.x < vx + 6) return;
      const cx = vx + vw / 2, ang = p.age * 5, R = vw / 2 - 12;
      if (p.kind === 'steam') { p.vx = 0; p.vy = -55; p.x = cx + Math.sin(ang) * R * Math.max(0.1, 1 - p.age / 3); if (p.y < vy - 10) { p.vy = 0; p.vx = 120; p.y = 31; } if (p.x > vx + vw / 2 + 220) p.life = 0; }
      else { p.vx = 0; p.vy = 45; p.x = cx + Math.sin(ang) * R; if (p.y > lvl) { p.y = lvl + 8 + Math.random() * 10; p.vy = 0; p.vx = 70; if (p.x > vx + vw) p.y = vy + vh - 39; if (p.x > vx + vw + 190) p.life = 0; } }
    });
    gauge(ctx, 520, 150, 26, (c.P1 - 2) / 18, `${c.P1.toFixed(1)} bar · ${c.f1.Ts.toFixed(0)} °C`);
    label(ctx, `${(c.f1.x * 100).toFixed(1)} % flashes to steam`, 40, 250, '#ffd27a', 14);
  }
  function drawDouble(ctx, W, H, dt) {
    const c = cur;
    vessel(ctx, 70, 90, 110, 220, 'HP separator');
    vessel(ctx, 330, 150, 110, 180, 'LP flash vessel');
    ctx.fillStyle = '#5a6573';
    ctx.fillRect(10, 150, 60, 20); ctx.fillRect(180, 280, 150, 18); ctx.fillRect(119, 30, 20, 60); ctx.fillRect(119, 30, 480, 18); ctx.fillRect(379, 70, 20, 80); ctx.fillRect(379, 70, 220, 16); ctx.fillRect(440, 300, 160, 18);
    label(ctx, `HP steam ${c.steam1.toFixed(1)} kg/s · ${c.f1.Ts.toFixed(0)} °C`, 160, 24, '#f2f6fa');
    label(ctx, c.f2 ? `LP steam +${c.steam2.toFixed(1)} kg/s · ${c.f2.Ts.toFixed(0)} °C` : 'LP pressure must be below the separator', 405, 64, '#c7e9ff');
    label(ctx, `brine ${c.brine1.toFixed(1)} kg/s`, 190, 274, '#5fb3ff');
    label(ctx, `brine out ${c.brine.toFixed(1)} kg/s · ${c.Tb.toFixed(0)} °C`, 445, 296, '#5fb3ff');
    label(ctx, '→ turbine (HP + LP stages)', 450, 110, '#9aa4b0', 12);
    for (let k = 0; k < 120 * dt; k++) { emit('steam', 125 + Math.random() * 10, 85, 0, -60, 1.6); emit('brine', 185, 285 + Math.random() * 8, 110, 0, 1.4); if (c.f2) emit('lp', 385 + Math.random() * 10, 145, 0, -50, 1.4); }
    stepParts(ctx, dt, (p) => { if (p.kind === 'steam' && p.y < 40) { p.vy = 0; p.vx = 160; } if (p.kind === 'lp' && p.y < 78) { p.vy = 0; p.vx = 130; } });
    gauge(ctx, 125, 380, 18, (c.P1 - 2) / 18, `${c.P1.toFixed(1)} bar`);
    gauge(ctx, 385, 380, 18, c.P2 / 6, `${c.P2.toFixed(1)} bar`);
  }
  function drawTurbine(ctx, W, H, dt) {
    const c = cur, cond = st.mode === 'cond';
    spin += dt * (2 + c.net * 2);
    // casing: expands from HP (left) to LP (right)
    ctx.fillStyle = '#1b2430'; ctx.strokeStyle = '#8a97a6'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(90, 150); ctx.lineTo(380, 90); ctx.lineTo(380, 290); ctx.lineTo(90, 230); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#6a7178'; ctx.fillRect(60, 186, 400, 10); // shaft
    // blade rows (moving vs fixed)
    for (let r = 0; r < 7; r++) {
      const x = 110 + r * 40, hh = 34 + r * 12, phase = (spin * (r % 2 ? 1 : -0.0)) % 1;
      ctx.strokeStyle = r % 2 ? '#d6dde4' : '#7d8894'; ctx.lineWidth = 3;
      for (let k = -3; k <= 3; k++) { const yo = ((k / 3 + phase) % 1) * hh; ctx.beginPath(); ctx.moveTo(x, 191 - yo); ctx.lineTo(x + 8, 191 - yo - 6); ctx.stroke(); ctx.beginPath(); ctx.moveTo(x, 191 + yo); ctx.lineTo(x + 8, 191 + yo + 6); ctx.stroke(); }
    }
    // generator
    ctx.fillStyle = '#2d6cdf'; ctx.fillRect(460, 150, 120, 82); ctx.fillStyle = '#e6edf3'; ctx.font = 'bold 15px system-ui'; ctx.fillText('GENERATOR', 474, 186); ctx.fillText(`⚡ ${c.net.toFixed(2)} MW`, 478, 210);
    ctx.save(); ctx.translate(520, 250); ctx.rotate(spin * 3); ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-14, 0); ctx.lineTo(14, 0); ctx.moveTo(0, -14); ctx.lineTo(0, 14); ctx.stroke(); ctx.restore();
    // steam in
    ctx.fillStyle = '#5a6573'; ctx.fillRect(20, 178, 70, 26); label(ctx, `steam in · ${c.P1.toFixed(1)} bar, ${c.f1.Ts.toFixed(0)} °C`, 10, 168, '#f2f6fa', 12);
    // exhaust
    if (cond) {
      ctx.fillStyle = '#5a6573'; ctx.fillRect(330, 290, 50, 30);
      ctx.fillStyle = '#1d3a52'; ctx.fillRect(250, 320, 210, 70); ctx.strokeStyle = '#5fb3ff'; ctx.strokeRect(250, 320, 210, 70);
      label(ctx, 'CONDENSER · 0.1 bar · 45 °C (near-vacuum)', 256, 340, '#9fd4ff', 12);
      for (let k = 0; k < 4; k++) { ctx.strokeStyle = '#5fb3ff'; ctx.beginPath(); ctx.moveTo(250, 352 + k * 9); ctx.lineTo(460, 352 + k * 9); ctx.stroke(); }
      label(ctx, '⇄ cooling water', 470, 360, '#5fb3ff', 12);
    } else {
      ctx.fillStyle = '#5a6573'; ctx.fillRect(330, 40, 40, 50);
      label(ctx, 'exhaust to air · 1 bar · 100 °C', 390, 54, '#f2f6fa', 12);
      for (let k = 0; k < 40 * dt; k++) emit('steam', 340 + Math.random() * 20, 40, (Math.random() - 0.5) * 20, -40, 2);
    }
    for (let k = 0; k < 90 * dt; k++) emit('steam', 70, 186 + (Math.random() - 0.5) * 16, 120, 0, 3);
    stepParts(ctx, dt, (p) => {
      if (p.x > 90 && p.x < 380 && p.vy === 0) { const spread = (p.x - 90) / 290; p.y = 191 + Math.sin(p.age * 9 + p.x) * (8 + spread * 85); }
      if (p.x >= 372 && p.vy === 0) { p.vx = 0; p.vy = cond ? 80 : -80; p.x = 350; }
      if (cond && p.y > 330) p.life = 0;
    });
    label(ctx, `Work per kg of steam: ${(c.w1 / 1000).toFixed(0)} kJ/kg (${cond ? 'condensing' : 'back-pressure'})`, 20, 410, '#ffd27a', 14);
  }
  function drawBinary(ctx, W, H, dt) {
    const c = cur;
    // loop rectangle: vaporiser (left) → turbine (top) → condenser (right) → pump (bottom)
    const L = 140, T = 90, Rr = 500, B = 330;
    ctx.strokeStyle = '#ffb347'; ctx.lineWidth = 6; ctx.strokeRect(L, T, Rr - L, B - T);
    const box2 = (x, y, w, h, col, t1, t2) => { ctx.fillStyle = col; ctx.fillRect(x, y, w, h); label(ctx, t1, x + 8, y + 20, '#fff', 13); if (t2) label(ctx, t2, x + 8, y + 38, '#e6edf3', 11); };
    label(ctx, `brine in ${c.f1.Ts.toFixed(0)} °C ↘`, 6, 150, '#ff9a4d', 12); label(ctx, `← brine out ${c.Tb.toFixed(0)} °C`, 6, 276, '#5fb3ff', 12);
    // working fluid dots around the loop (vapour after the vaporiser until the condenser)
    const per = 2 * (Rr - L) + 2 * (B - T);
    const pos = (s) => { s = ((s % per) + per) % per; if (s < B - T) return [L, B - s, 'liq']; s -= B - T; if (s < Rr - L) return [L + s, T, 'vap']; s -= Rr - L; if (s < B - T) return [Rr, T + s, 'vap']; s -= B - T; return [Rr - s, B, 'liq']; };
    const speed = 40 + c.binMW * 60;
    for (let k = 0; k < 40; k++) {
      const [x, y, ph] = pos(k * per / 40 + tAcc * speed);
      const vap = ph === 'vap' && !(x >= Rr - 1 && y > T + (B - T) * 0.5);
      ctx.fillStyle = vap ? '#ffb347' : '#5fb3ff'; ctx.beginPath(); ctx.arc(x, y, vap ? 5 : 3.5, 0, 7); ctx.fill();
    }
    // units drawn over the loop: the fluid passes through them
    box2(L - 60, 160, 120, 100, '#7a2f1f', 'VAPORISER', 'brine heats pentane');
    box2(260, T - 40, 130, 70, '#2d6cdf', 'ORC TURBINE', `⚡ ${c.binMW.toFixed(2)} MW`);
    box2(Rr - 60, 160, 120, 100, '#1d3a52', 'AIR CONDENSER', 'fans cool vapour');
    box2(280, B - 30, 90, 56, '#48505a', 'PUMP', '');
    // brine through the vaporiser
    ctx.fillStyle = '#7a2f1f'; ctx.fillRect(10, 200, L - 70, 18); ctx.fillRect(10, 238, L - 70, 18);
    label(ctx, 'orange = pentane vapour · blue = liquid pentane (closed loop)', 120, 390, '#c9d1d9', 12);
    label(ctx, `Outlet set to ${game().settings.binOut} °C · silica index ${c.ssi.toFixed(2)}`, 120, 410, c.ssi > 1.1 ? '#ff8a80' : '#ffd27a', 14);
  }
  function drawTech(ctx, W, H) {
    const T = st.benchT;
    const bands = [[100, 150, '#3d9be8', 'Binary'], [150, 190, '#5aa36a', 'Binary or\nsingle flash'], [190, 240, '#e0b04a', 'Single flash\n+ binary'], [240, 340, '#d0563b', 'Double flash']];
    const X = (t) => 40 + (t - 100) / 240 * (W - 80);
    label(ctx, 'Reservoir temperature decides the technology', 40, 40, '#ffd27a', 16);
    for (const [a, b, col, name] of bands) { ctx.fillStyle = col; ctx.fillRect(X(a), 90, X(b) - X(a) - 2, 70); name.split('\n').forEach((ln, i, arr) => label(ctx, ln, X(a) + 6, 130 - (arr.length - 1 - i) * 15, '#fff', 13)); label(ctx, `${a}–${b} °C`, X(a) + 6, 150, '#f0f0f0', 11); }
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(X(T), 84); ctx.lineTo(X(T) - 8, 66); ctx.lineTo(X(T) + 8, 66); ctx.fill(); label(ctx, `${T} °C`, X(T) - 16, 60, '#fff', 13);
    const g = game().settings;
    const pts = [['single flash', bench(T, g.psep, 2, g.binOut, {}).net, '#5fb3ff'], ['double flash', bench(T, g.psep, Math.min(g.psep2 || 2, g.psep - 0.5), g.binOut, { double: true }).net, '#d0563b'], ['flash + binary', bench(T, g.psep, 2, g.binOut, { binary: true }).net, '#5aa36a']];
    const mx = Math.max(0.1, ...pts.map((p) => p[1]));
    pts.forEach(([n, v, col], i) => { const y = 220 + i * 52; ctx.fillStyle = col; ctx.fillRect(170, y, (W - 260) * v / mx, 32); label(ctx, n, 40, y + 21, '#e6edf3', 14); label(ctx, `${v.toFixed(2)} MW`, 178 + (W - 260) * v / mx, y + 21, '#e6edf3', 13); });
    label(ctx, 'per 100 kg/s of well fluid, your current pressures', 40, 395, '#9aa4b0', 12);
  }

  G.explorer = { render, bench };
})();
