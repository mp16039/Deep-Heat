/* ============================================================================
 * plant.js — Surface plant: buildings, connectivity, and the power-plant
 * process model (wells → separator → turbines / binary → reinjection).
 * ==========================================================================*/
(function () {
  'use strict';
  const G = (window.GEO = window.GEO || {});
  const TH = G.thermo, R = G.reservoir;

  // ---- Building catalogue -------------------------------------------------
  // tall: how many tiles high the sprite is.  cap: capacity in its own units.
  const B = {
    office:    { name: 'Site office', cost: 0, tall: 1, color: '#d9d2c3', desc: 'Your base. Every network that sells power needs to be run by someone!' },
    pipe:      { name: 'Pipeline & cable rack', cost: 60e3, tall: 1, color: '#9aa3ad', desc: 'Connects buildings side by side. Steam, brine and electricity flow along connected rows of buildings.' },
    prod:      { name: 'Production well', cost: 0, tall: 1, color: '#e8a33d', desc: 'Brings hot reservoir fluid to the surface. Placed by drilling.' },
    inj:       { name: 'Injection well', cost: 0, tall: 1, color: '#3d9be8', desc: 'Pumps used (cooled) brine back into the reservoir. Keeps pressure up and protects rivers.' },
    tg:        { name: 'Temperature gradient hole', cost: 0, tall: 1, color: '#c9c9c9', sensor: true, desc: 'A cheap, shallow hole with a thermometer string.' },
    monitor:   { name: 'Monitoring well (slim hole)', cost: 0, tall: 1, color: '#b48cff', sensor: true, desc: 'A narrow, cheaper deep hole that cannot produce, fitted with permanent pressure & temperature gauges. Lets you watch the reservoir change over time.' },
    mt:        { name: 'MT station', cost: 60e3, tall: 1, color: '#ff6b6b', sensor: true, desc: 'A magnetotelluric station: magnetic coils and buried electrodes record natural electromagnetic signals for a day. Each station gives a resistivity sounding beneath it.' },
    chem:      { name: 'Spring geochemistry sampler', cost: 40e3, tall: 1, color: '#7ee0c3', sensor: true, desc: 'Sample a hot spring. Dissolved silica and the Na/K ratio are "geothermometers" that estimate how hot the water was deep underground.' },
    seismic:   { name: 'Microseismic array', cost: 700e3, tall: 1, color: '#ffd166', sensor: true, desc: 'A network of sensitive seismometers. Tiny earthquakes happen where fluid moves through fractures, so they light up permeable faults in 3-D.' },
    separator: { name: 'Separator', cost: 3.5e6, tall: 1, cap: 450, color: '#c0c7cf', desc: 'A cyclone vessel that splits the two-phase well fluid into steam (to turbines) and hot brine (water). Capacity 450 kg/s.' },
    flash2:    { name: 'LP flash vessel (double flash)', cost: 5e6, tall: 1, cap: 400, color: '#9fb8cc', desc: 'An upgrade: separated brine is flashed again at a lower pressure to make extra low-pressure steam for your turbines (a "double-flash" plant). Only helps if your turbines have spare capacity. Handles 400 kg/s of brine.' },
    bpunit:    { name: 'Back-pressure turbine (5 MW)', cost: 9e6, tall: 2, cap: 5, color: '#e0b04a', desc: 'A simple turbine that exhausts steam straight to the air. Cheap and quick to install — often the first unit on a new field — but it wastes a lot of energy.' },
    turbine:   { name: 'Steam turbine hall (25 MW)', cost: 42e6, tall: 2, cap: 25, color: '#d0563b', desc: 'A large turbine-generator. With a condenser and cooling tower it exhausts into a vacuum, doubling the power from each kg of steam.' },
    cooling:   { name: 'Condenser & cooling tower', cost: 11e6, tall: 3, cap: 50, color: '#b8c2cc', desc: 'Condenses turbine exhaust at ~0.1 bar (45 °C). Lets up to 50 MW of steam turbines run in condensing mode.' },
    binary:    { name: 'Binary (ORC) unit (10 MW)', cost: 28e6, tall: 2, cap: 10, color: '#5aa36a', desc: 'An Organic Rankine Cycle: hot brine boils a low-boiling-point fluid (like pentane) in a closed loop. Generates power from water too cool to flash.' },
    direct:    { name: 'Greenhouse & timber kiln', cost: 4e6, tall: 2, cap: 25, color: '#8fcf6a', desc: 'Direct use: leftover hot brine heats greenhouses and dries timber. Uses up to 25 kg/s of brine and earns money from heat sales.' },
    substation:{ name: 'Substation & grid link', cost: 6e6, tall: 2, cap: 120, color: '#7a7fd0', desc: 'Transformers that step the voltage up to 220 kV and connect your plant to the national grid. Capacity 120 MW.' },
  };

  // Drilling costs (NZ$-ish): mobilisation + per metre
  function drillCost(depthM, kind, bigBore) {
    if (kind === 'tg') return 120e3 + depthM * 400;
    if (kind === 'monitor') return Math.round(0.9e6 + depthM * 1100);
    const base = kind === 'inj' ? 2.0e6 : 2.5e6;
    return Math.round((base + depthM * 2600) * (bigBore ? 1.35 : 1));
  }
  function drillDays(depthM, kind) {
    if (kind === 'tg') return 4;
    if (kind === 'monitor') return Math.ceil(depthM / 70) + 3;
    return Math.ceil(depthM / 45) + 6; // ~45 m/day including casing & cementing
  }

  // ---- Connectivity: buildings that touch (N/S/E/W) form one network ---------
  function networks(tiles) {
    const NX = G.reservoir.NX, NY = G.reservoir.NY;
    const seen = new Uint8Array(tiles.length), nets = [];
    const joins = (t) => t && !(B[t.type] && B[t.type].sensor);
    for (let c = 0; c < tiles.length; c++) {
      if (seen[c] || !joins(tiles[c])) continue;
      const net = { tiles: [] }, stack = [c];
      seen[c] = 1;
      while (stack.length) {
        const k = stack.pop(); net.tiles.push(k);
        const x = k % NX, y = (k / NX) | 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= NX || yy >= NY) continue;
          const j = yy * NX + xx;
          if (!seen[j] && joins(tiles[j])) { seen[j] = 1; stack.push(j); }
        }
      }
      nets.push(net);
    }
    return nets;
  }

  // ---- Generator outages (trips & maintenance give a realistic ~93% availability)
  function updateOutages(state, days, rand) {
    for (const t of state.tiles) {
      if (!t || !['bpunit', 'turbine', 'binary'].includes(t.type)) continue;
      t.outage = Math.max(0, (t.outage || 0) - days);
      t.sinceMaint = (t.sinceMaint || 0) + days;
      if (t.outage > 0) continue;
      if (t.sinceMaint > 365) { t.outage = 12; t.sinceMaint = 0; t.outReason = 'Planned annual maintenance'; continue; }
      const pTrip = 1 - Math.pow(1 - 0.004, days);
      if (rand() < pTrip) { t.outage = 1 + rand() * 3; t.outReason = 'Unplanned trip'; }
    }
  }

  /**
   * Solve the plant for the current reservoir state.
   * Returns the plant summary and the reservoir sources (well flows).
   */
  function solve(state) {
    const m = state.res, S = state.settings;
    const tiles = state.tiles;
    const out = {
      grossMW: 0, netMW: 0, steam: 0, brine: 0, produced: 0, injected: 0, dumped: 0,
      heatMW: 0, co2: 0, wells: {}, sources: [], nets: [], exportCap: 0, notes: [],
    };
    const Psep = S.psep * 1e5;
    const flashT = TH.tsat(Psep);
    const wCond = TH.turbineWork(flashT, 45, 0.84) * 0.97;
    const wBP = TH.turbineWork(flashT, 100, 0.80) * 0.97;
    for (const net of networks(tiles)) {
      const n = { prod: [], inj: [], sep: 0, flash2: 0, bp: 0, turb: 0, cool: 0, bin: 0, direct: 0, sub: 0, office: false };
      for (const x of net.tiles) {
        const t = tiles[x];
        const online = !(t.outage > 0);
        switch (t.type) {
          case 'prod': if (t.status === 'ready' && !t.shut) n.prod.push(t); break;
          case 'inj': if (t.status === 'ready' && !t.shut) n.inj.push(t); break;
          case 'separator': n.sep += B.separator.cap; break;
          case 'flash2': n.flash2 += B.flash2.cap; break;
          case 'bpunit': if (online) n.bp += B.bpunit.cap; break;
          case 'turbine': if (online) n.turb += B.turbine.cap; break;
          case 'cooling': n.cool += B.cooling.cap; break;
          case 'binary': if (online) n.bin += B.binary.cap; break;
          case 'direct': n.direct += B.direct.cap; break;
          case 'substation': n.sub += B.substation.cap; break;
          case 'office': n.office = true; break;
        }
      }
      const res = { tiles: net.tiles, MW: 0 };
      out.nets.push(res);
      if (!n.prod.length) continue;

      // 1. what can the wells deliver?
      const Pwh = Psep + 1.5e5; // 1.5 bar pipeline pressure loss
      let qMax = 0, hSum = 0;
      const wl = n.prod.map((w) => {
        const d = R.wellDeliverability(m, w, Pwh);
        const h = TH.hf(Math.min(d.feed.T, 370));
        qMax += d.q; hSum += d.q * h;
        return { w, d, h };
      });
      if (qMax <= 0) { res.note = 'Wells will not flow at this separator pressure'; continue; }
      const hMix = hSum / qMax;
      const fl = TH.flash(hMix, Psep);
      const hasSep = n.sep > 0;
      const canExport = n.sub > 0;
      // optional second (low-pressure) flash of the separated brine
      const P2 = Math.max(0.3e5, Math.min((S.psep2 || 2) * 1e5, Psep - 0.5e5));
      const fl2 = hasSep && n.flash2 > 0 ? TH.flash(TH.hf(fl.Ts), P2) : null;
      const wCond2 = fl2 ? TH.turbineWork(fl2.Ts, 45, 0.84) * 0.97 : 0;
      const wBP2 = fl2 && fl2.Ts > 105 ? TH.turbineWork(fl2.Ts, 100, 0.80) * 0.97 : 0;

      // 2. how much fluid can the plant actually use? (throttle wells to match)
      const condMW = Math.min(n.turb, n.cool);
      const turbBPmW = (n.turb - condMW) + n.bp;
      let steamNeed = 0;
      if (hasSep) steamNeed = (condMW * 1e6) / wCond + (turbBPmW * 1e6) / wBP;
      const binW = (Tin) => { // binary specific work per kg of brine [J/kg]
        const Tout = S.binOut;
        if (Tin <= Tout + 5) return 0;
        const Tavg = (Tin + Tout) / 2 + 273.15;
        const eff = 0.52 * (1 - 303 / Tavg);
        return TH.CP * (Tin - Tout) * eff;
      };
      let use = 0;
      if (!canExport) use = 0;
      else if (hasSep) {
        // LP steam counts too (weighted by how much less work each kg of it does)
        const lpPerKg = fl2 ? (1 - fl.x) * fl2.x * (wCond2 / wCond) : 0;
        const steamAvail = qMax * (fl.x + lpPerKg);
        let f = steamAvail > 0 ? Math.min(1, steamNeed / steamAvail) : 0;
        // if binary capacity exists, it may want more brine
        if (n.bin > 0) {
          const bw = binW(fl.Ts);
          const brineNeed = bw > 0 ? (n.bin * 1e6) / bw : 0;
          const brineAvail = qMax * (1 - fl.x);
          f = Math.max(f, Math.min(1, brineNeed / Math.max(1e-9, brineAvail)));
        }
        use = f;
      } else if (n.bin > 0) {
        const Tin = Math.min(TH.tsat(Pwh), wl.reduce((a, b) => a + b.d.feed.T * b.d.q, 0) / qMax);
        const bw = binW(Tin);
        use = bw > 0 ? Math.min(1, (n.bin * 1e6) / bw / qMax) : 0;
      }
      if (!canExport && n.direct > 0) use = Math.min(1, (n.direct) / qMax);
      const q = qMax * use;
      if (q <= 0) {
        res.note = canExport ? (hasSep ? 'No generators to use the steam' : 'Needs a separator (or binary unit)') : 'Not connected to grid — build a substation';
        for (const o of wl) out.wells[o.w.id] = { q: 0, qMax: o.d.q, T: o.d.feed.T, P: o.d.feed.P, h: o.h, x: TH.flash(o.h, Psep).x };
        continue;
      }

      // 3. thermodynamics of the cycle
      let MW = 0, steam = 0, brine = q, brineT;
      if (hasSep) {
        steam = q * fl.x; brine = q - steam; brineT = fl.Ts;
        let st = steam;
        const sCond = Math.min(st, (condMW * 1e6) / wCond); st -= sCond;
        const sBP = Math.min(st, (turbBPmW * 1e6) / wBP); st -= sBP;
        MW += (sCond * wCond + sBP * wBP) / 1e6;
        out.co2 += (sCond + sBP) * 0.008 * 3.6; // t/h — 0.8 wt% CO2 in steam
        if (st > 0.5) out.notes.push('Excess steam vented: ' + st.toFixed(0) + ' kg/s');
        if (fl2) { // second flash: extra LP steam into whatever turbine capacity is left
          const mF = Math.min(brine, n.flash2), s2 = mF * fl2.x;
          let left = s2;
          const condLeft = Math.max(0, condMW * 1e6 - sCond * wCond), bpLeft = Math.max(0, turbBPmW * 1e6 - sBP * wBP);
          const c2 = Math.min(left, condLeft / wCond2); left -= c2;
          const b2 = wBP2 > 0 ? Math.min(left, bpLeft / wBP2) : 0; left -= b2;
          MW += (c2 * wCond2 + b2 * wBP2) / 1e6;
          if (left > 0.5) out.notes.push('LP steam vented (no spare turbine capacity): ' + left.toFixed(0) + ' kg/s');
          brineT = ((mF - s2) * fl2.Ts + (brine - mF) * fl.Ts) / Math.max(1e-9, brine - s2);
          brine -= s2; steam += s2; out.lpSteam = (out.lpSteam || 0) + s2;
        }
      } else {
        brineT = Math.min(TH.tsat(Pwh), hMix / TH.CP);
      }
      if (n.bin > 0) {
        const bw = binW(brineT);
        if (bw > 0) {
          const mB = Math.min(brine, (n.bin * 1e6) / bw);
          const p = (mB * bw) / 1e6;
          MW += p;
          // mixed outlet temperature
          brineT = (mB * S.binOut + (brine - mB) * brineT) / brine;
        }
      }
      if (n.direct > 0 && brineT > 70) {
        const mD = Math.min(brine, n.direct);
        out.heatMW += (mD * TH.CP * (brineT - 55)) / 1e6;
        brineT = (mD * 55 + (brine - mD) * brineT) / brine;
      }
      // parasitic loads: cooling-tower fans, pumps
      const parasitic = 0.04 * MW + (condMW > 0 ? 0.02 * MW : 0);
      let netMW = Math.max(0, MW - parasitic);
      if (netMW > n.sub) { out.notes.push('Substation limit reached'); netMW = n.sub; }

      // 4. reinjection
      let injCap = 0;
      const injl = n.inj.map((w) => { const c = R.wellInjectivity(m, w, 12e5, brineT); injCap += c.q; return { w, c }; });
      const toInj = S.reinject ? Math.min(brine, injCap) : 0;
      for (const o of injl) {
        const qi = injCap > 0 ? (toInj * o.c.q) / injCap : 0;
        out.sources.push(...R.distributeSources(m, o.w, qi, brineT));
        out.wells[o.w.id] = { q: qi, qMax: o.c.q, T: o.c.feed.T, P: o.c.feed.P, injT: brineT };
      }
      out.injected += toInj;
      out.dumped += brine - toInj;

      // well sources (production = negative)
      for (const o of wl) {
        const qi = o.d.q * use;
        out.sources.push(...R.distributeSources(m, o.w, -qi, 0));
        out.wells[o.w.id] = { q: qi, qMax: o.d.q, T: o.d.feed.T, P: o.d.feed.P, h: o.h, x: TH.flash(o.h, Psep).x };
      }
      // silica: concentrated by steam loss, less soluble as brine cools (Fournier's solubility curves)
      const Tres = wl.reduce((a, b) => a + b.d.feed.T * b.d.q, 0) / qMax;
      const sio2 = 10 ** (5.19 - 1309 / (Tres + 273.15)) * q / Math.max(1e-9, brine);
      const ssi = sio2 / 10 ** (4.52 - 731 / (brineT + 273.15));
      out.ssi = Math.max(out.ssi || 0, ssi);
      if (ssi > 1.1) out.notes.push(`Silica scaling risk: brine is supersaturated (index ${ssi.toFixed(2)}). Real plants keep brine hotter or treat it.`);
      out.produced += q; out.steam += steam; out.brine += brine;
      out.grossMW += MW; out.netMW += netMW; out.exportCap += n.sub;
      res.MW = netMW; Object.assign(res, { grossMW: MW, produced: q, steam, brine, injected: toInj, dumped: brine - toInj, ssi, brineT });
    }
    out.flashT = flashT; out.wCond = wCond; out.wBP = wBP;
    out.P2 = (Math.max(0.3e5, Math.min((S.psep2 || 2) * 1e5, Psep - 0.5e5))) / 1e5;
    return out;
  }

  G.plant = { B, drillCost, drillDays, networks, solve, updateOutages };
})();
