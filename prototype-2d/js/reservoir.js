/* ============================================================================
 * reservoir.js — A 2-D finite-volume geothermal reservoir simulator.
 *
 * Inspired by the approach of the University of Auckland Geothermal Institute's
 * Waiwera / AUTOUGH2 / PyTOUGH modelling tools:
 *   • the subsurface is split into blocks ("cells") — every block you see in
 *     the game IS a model cell (100 m wide × 75 m tall × 1 km thick slice);
 *   • mass and energy are conserved in every cell;
 *   • flow between cells follows Darcy's law, including buoyancy (hot water is
 *     lighter, so it rises → natural convection plumes);
 *   • heat moves by advection (with the water) and conduction (through rock);
 *   • a "natural state" is computed first by running the model for tens of
 *     thousands of years until it stops changing — exactly what reservoir
 *     modellers do before simulating production.
 *
 * Simplifications (so it runs in a browser in real time): single-phase liquid
 * in the rock (boiling is handled by capping temperature at the boiling-point-
 * for-depth curve), constant effective compressibility, 2-D vertical slice.
 * Numerics: implicit pressure (preconditioned conjugate gradient), explicit
 * upwind temperature with adaptive sub-stepping (an "IMPES" scheme).
 * ==========================================================================*/
(function () {
  'use strict';
  const G = (window.GEO = window.GEO || {});
  const TH = G.thermo;

  const NX = 64, NZ = 36;            // cells across, cells down
  const DX = 100, DZ = 75, DY = 1000; // metres
  const GRAV = 9.81;
  const PATM = 1.013e5;
  const T_SURF = 15;                  // °C mean annual surface temperature
  const C_EFF = 1e-8;                 // 1/Pa effective (rock+fluid+two-phase) compressibility
  const RHO_R = 2600, CP_R = 1000;    // rock density, heat capacity
  const K_COND = 2.5;                 // W/m/K rock thermal conductivity
  const CW = TH.CP;
  const YEAR = 365.25 * 86400;

  // ---- Rock types ----------------------------------------------------------
  // k in m² (1e-15 m² ≈ 1 millidarcy), phi porosity, res = base resistivity Ωm
  const ROCKS = [
    { id: 0, name: 'Pumice & soil', k: 3e-14, kzr: 0.5, phi: 0.25, res: 120, color: '#b9a27a',
      info: 'Young, loose volcanic deposits near the surface. Fairly permeable — rainwater soaks in here.' },
    { id: 1, name: 'Lake mudstone (caprock)', k: 4e-17, kzr: 0.2, phi: 0.15, res: 25, color: '#6f6a5e',
      info: 'Fine sediment that barely lets water through. It acts like a lid, trapping heat and pressure in the reservoir below.' },
    { id: 2, name: 'Ignimbrite (reservoir)', k: 1.2e-13, kzr: 0.4, phi: 0.12, res: 110, color: '#a5695a',
      info: 'Welded volcanic ash flows, fractured and porous. A good geothermal reservoir rock.' },
    { id: 3, name: 'Andesite lava (fractured)', k: 2e-13, kzr: 0.6, phi: 0.07, res: 300, color: '#5b4f63',
      info: 'Hard lava with lots of cracks. Fractures make it highly permeable — great feed zones for wells.' },
    { id: 4, name: 'Greywacke basement', k: 6e-16, kzr: 1.0, phi: 0.03, res: 600, color: '#3d4650',
      info: 'Old, dense sandstone basement. Tight unless broken by faults.' },
    { id: 5, name: 'Fault / upflow zone', k: 3e-13, kzr: 3.0, phi: 0.08, res: 60, color: '#8a3b2f',
      info: 'A fractured fault zone. Hot fluid from deep heat sources rises up faults like this.' },
    { id: 6, name: 'Fissure (cap leak)', k: 2e-14, kzr: 2.0, phi: 0.12, res: 40, color: '#7d6a4a',
      info: 'A crack through the caprock. Hot water leaks up here and feeds hot springs at the surface.' },
  ];

  // ---- Seeded RNG + smooth noise -------------------------------------------
  function rng(seed) {
    let s = seed >>> 0 || 1;
    return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  }
  function noise1D(r, n, scale, amp) {
    const pts = [];
    const m = Math.ceil(n / scale) + 2;
    for (let i = 0; i < m; i++) pts.push(r() * 2 - 1);
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const f = i / scale, a = Math.floor(f), t = f - a, s = t * t * (3 - 2 * t);
      out[i] = (pts[a] * (1 - s) + pts[a + 1] * s) * amp;
    }
    return out;
  }

  // ---- Model construction --------------------------------------------------
  function create(seed) {
    const N = NX * NZ;
    const m = {
      NX, NZ, DX, DZ, DY, N, seed,
      rock: new Uint8Array(N), kx: new Float64Array(N), kz: new Float64Array(N), phi: new Float64Array(N),
      P: new Float64Array(N), T: new Float64Array(N), Tns: new Float64Array(N), Pns: new Float64Array(N),
      boil: new Uint8Array(N),
      // knowledge for gameplay
      knownT: new Uint8Array(N), knownRock: new Uint8Array(N), mt: new Float32Array(N),
      // boundary/output diagnostics
      topFlux: new Float64Array(NX), topT: new Float64Array(NX), steamVent: new Float64Array(NX),
      // bottom heat & mass sources
      botQ: new Float64Array(NX), botHeat: new Float64Array(NX), T_UP: 335,
      time: 0, // seconds since production began
      upX: 0, leakX: 0,
    };
    m.mt.fill(-1);
    generateGeology(m, seed);
    // initial guess: hydrostatic, conductive gradient
    for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) {
      const i = z * NX + x, d = depth(z);
      m.T[i] = T_SURF + 0.06 * d;
      m.P[i] = PATM + 980 * GRAV * d;
    }
    return m;
  }
  const depth = (z) => (z + 0.5) * DZ;

  function generateGeology(m, seed) {
    const r = rng(seed * 9301 + 49297);
    const upX = 18 + Math.floor(r() * 28);       // centre of deep upflow
    const dir = r() < 0.5 ? -1 : 1;
    const leakX = Math.max(4, Math.min(NX - 5, upX + dir * (6 + Math.floor(r() * 8)))); // cap breach (outflow)
    m.upX = upX; m.leakX = leakX;
    const pumBase = noise1D(r, NX, 10, 1.2);
    const capThick = noise1D(r, NX, 12, 1.5);
    const resBase = noise1D(r, NX, 14, 2.5);
    const faultDip = (r() - 0.5) * 0.25;
    for (let x = 0; x < NX; x++) {
      const zPum = Math.round(3 + pumBase[x]);                  // ~ 225 m
      const zCap = zPum + Math.round(4 + capThick[x]);          // cap ~ 300 m thick
      // basement is shallower away from the upflow (a volcanic depression)
      const away = Math.abs(x - upX) / NX;
      const zBase = Math.round(21 + resBase[x] - away * 6);
      for (let z = 0; z < NZ; z++) {
        let t;
        if (z < zPum) t = 0;
        else if (z < zCap) t = 1;
        else if (z < zBase) t = 2;
        else t = 4;
        m.rock[z * NX + x] = t;
      }
    }
    // andesite lava lenses inside the reservoir
    for (let k = 0; k < 6; k++) {
      const cx = Math.floor(r() * NX), cz = 11 + Math.floor(r() * 9);
      const rx = 3 + r() * 6, rz = 1 + r() * 1.6;
      for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) {
        const i = z * NX + x;
        if (m.rock[i] !== 2) continue;
        const dd = ((x - cx) / rx) ** 2 + ((z - cz) / rz) ** 2;
        if (dd < 1) m.rock[i] = 3;
      }
    }
    // the upflow fault: a fractured chimney from the bottom into the reservoir
    for (let z = 8; z < NZ; z++) {
      const xc = Math.round(upX + (z - NZ) * faultDip);
      const w = z > 24 ? 2 : 1;
      for (let x = xc - w; x <= xc + w; x++) {
        if (x < 0 || x >= NX) continue;
        const i = z * NX + x;
        if (m.rock[i] === 4 || m.rock[i] === 2) m.rock[i] = 5;
      }
    }
    // a second, cold, inactive fault elsewhere (a red herring for explorers)
    const f2 = upX < NX / 2 ? NX - 8 - Math.floor(r() * 6) : 6 + Math.floor(r() * 6);
    for (let z = 14; z < NZ - 4; z++) {
      const i = z * NX + f2 + Math.round((z - 14) * 0.15);
      if (m.rock[i] === 4) m.rock[i] = 5;
    }
    // breach through the caprock above the outflow
    for (let z = 0; z < NZ; z++) for (let x = leakX - 1; x <= leakX; x++) {
      const i = z * NX + x;
      if (m.rock[i] === 1) m.rock[i] = 6;
    }
    // properties with mild heterogeneity
    for (let i = 0; i < NX * NZ; i++) {
      const R = ROCKS[m.rock[i]];
      const f = Math.exp((r() - 0.5) * 0.8);
      m.kx[i] = R.k * f;
      m.kz[i] = R.k * f * R.kzr;
      m.phi[i] = R.phi;
    }
    // bottom boundary: background conduction + a deep hot upflow
    for (let x = 0; x < NX; x++) {
      const dx = x - (upX + Math.round(-NZ * faultDip * 0));
      const inPlume = Math.abs(x - Math.round(upX - 0 * faultDip)) <= 2;
      m.botHeat[x] = (inPlume ? 0.8 : 0.09) * DX * DY; // W
      m.botQ[x] = inPlume ? 16 : 0; // kg/s of deep 335 °C parent fluid per column
      void dx;
    }
  }

  // ---- Transmissibilities --------------------------------------------------
  const harm = (a, b) => (a > 0 && b > 0 ? (2 * a * b) / (a + b) : 0);
  const mob = (T) => TH.rhoL(T) / TH.muL(T);

  function buildCoefs(m, dt) {
    const N = m.N;
    const Th = m._Th || (m._Th = new Float64Array(N)); // between i and i+1 (x)
    const Tv = m._Tv || (m._Tv = new Float64Array(N)); // between i and i+NX (z)
    const Ttop = m._Ttop || (m._Ttop = new Float64Array(NX));
    const acc = m._acc || (m._acc = new Float64Array(N));
    const rho = m._rho || (m._rho = new Float64Array(N));
    const mo = m._mo || (m._mo = new Float64Array(N));
    for (let i = 0; i < N; i++) { rho[i] = TH.rhoL(m.T[i]); mo[i] = mob(m.T[i]); }
    for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) {
      const i = z * NX + x;
      acc[i] = (DX * DZ * DY * m.phi[i] * rho[i] * C_EFF) / dt;
      Th[i] = x < NX - 1 ? (harm(m.kx[i], m.kx[i + 1]) * DZ * DY / DX) * 0.5 * (mo[i] + mo[i + 1]) : 0;
      Tv[i] = z < NZ - 1 ? (harm(m.kz[i], m.kz[i + NX]) * DX * DY / DZ) * 0.5 * (mo[i] + mo[i + NX]) : 0;
    }
    for (let x = 0; x < NX; x++) Ttop[x] = (m.kz[x] * DX * DY / (DZ / 2)) * mob(T_SURF);
    // open side boundaries: far-field cold groundwater at hydrostatic pressure
    // (lateral recharge). The far field is ~SIDE_DIST metres away.
    const TsL = m._TsL || (m._TsL = new Float64Array(NZ));
    const TsR = m._TsR || (m._TsR = new Float64Array(NZ));
    for (let z = 0; z < NZ; z++) {
      const Tg = sideT(z);
      TsL[z] = (m.kx[z * NX] * DZ * DY / SIDE_DIST) * mob(Tg);
      TsR[z] = (m.kx[z * NX + NX - 1] * DZ * DY / SIDE_DIST) * mob(Tg);
    }
  }
  const SIDE_DIST = 4000;
  const sideT = (z) => T_SURF + 0.035 * depth(z);
  const SIDE_P = (() => {
    const out = new Float64Array(NZ);
    let P = PATM;
    for (let z = 0; z < NZ; z++) {
      P += TH.rhoL(sideT(z)) * GRAV * (z === 0 ? DZ / 2 : DZ);
      out[z] = P;
    }
    return out;
  })();

  // ---- Pressure solve: preconditioned conjugate gradient --------------------
  function solvePressure(m, q) {
    const N = m.N, Th = m._Th, Tv = m._Tv, Ttop = m._Ttop, acc = m._acc, rho = m._rho;
    const b = m._b || (m._b = new Float64Array(N));
    const diag = m._diag || (m._diag = new Float64Array(N));
    for (let i = 0; i < N; i++) { b[i] = acc[i] * m.P[i] + q[i]; diag[i] = acc[i]; }
    for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) {
      const i = z * NX + x;
      if (x < NX - 1) { const t = Th[i]; diag[i] += t; diag[i + 1] += t; }
      if (z < NZ - 1) {
        const t = Tv[i], j = i + NX, rg = 0.5 * (rho[i] + rho[j]) * GRAV * DZ;
        diag[i] += t; diag[j] += t;
        // flow into i from j (j deeper): T[(Pj-Pi) + rho g (di - dj)] ; di-dj = -DZ
        b[i] += -t * rg; b[j] += t * rg;
      }
    }
    for (let x = 0; x < NX; x++) {
      const t = Ttop[x];
      diag[x] += t;
      b[x] += t * (PATM + 0.5 * (rho[x] + 999) * GRAV * (DZ / 2));
    }
    for (let z = 0; z < NZ; z++) {
      const iL = z * NX, iR = iL + NX - 1;
      diag[iL] += m._TsL[z]; b[iL] += m._TsL[z] * SIDE_P[z];
      diag[iR] += m._TsR[z]; b[iR] += m._TsR[z] * SIDE_P[z];
    }
    const Ax = (v, out) => {
      for (let i = 0; i < N; i++) out[i] = diag[i] * v[i];
      for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) {
        const i = z * NX + x;
        if (x < NX - 1) { const t = Th[i]; out[i] -= t * v[i + 1]; out[i + 1] -= t * v[i]; }
        if (z < NZ - 1) { const t = Tv[i]; out[i] -= t * v[i + NX]; out[i + NX] -= t * v[i]; }
      }
    };
    // DIC (diagonal incomplete Cholesky) preconditioner for the 5-point stencil
    const dinv = m._dinv || (m._dinv = new Float64Array(N));
    for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) {
      const i = z * NX + x;
      let d = diag[i];
      if (x > 0) { const t = Th[i - 1]; d -= t * t * dinv[i - 1]; }
      if (z > 0) { const t = Tv[i - NX]; d -= t * t * dinv[i - NX]; }
      dinv[i] = 1 / d;
    }
    const precond = (r, out) => {
      // forward: (D + L) y = r ; backward: (D + U) out = D y
      for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) {
        const i = z * NX + x;
        let v = r[i];
        if (x > 0) v += Th[i - 1] * out[i - 1];
        if (z > 0) v += Tv[i - NX] * out[i - NX];
        out[i] = v * dinv[i];
      }
      for (let z = NZ - 1; z >= 0; z--) for (let x = NX - 1; x >= 0; x--) {
        const i = z * NX + x;
        let v = 0;
        if (x < NX - 1) v += Th[i] * out[i + 1];
        if (z < NZ - 1) v += Tv[i] * out[i + NX];
        out[i] += v * dinv[i];
      }
    };
    const x = m.P;
    const r = m._r || (m._r = new Float64Array(N));
    const p = m._p || (m._p = new Float64Array(N));
    const Ap = m._Ap || (m._Ap = new Float64Array(N));
    const zz = m._z || (m._z = new Float64Array(N));
    Ax(x, Ap);
    let bn = 0;
    for (let i = 0; i < N; i++) { r[i] = b[i] - Ap[i]; bn += b[i] * b[i]; }
    precond(r, zz);
    for (let i = 0; i < N; i++) p[i] = zz[i];
    bn = Math.sqrt(bn) || 1;
    let rz = 0; for (let i = 0; i < N; i++) rz += r[i] * zz[i];
    let it = 0;
    for (; it < 400; it++) {
      Ax(p, Ap);
      let pAp = 0; for (let i = 0; i < N; i++) pAp += p[i] * Ap[i];
      const a = rz / pAp;
      let rn = 0;
      for (let i = 0; i < N; i++) { x[i] += a * p[i]; r[i] -= a * Ap[i]; rn += r[i] * r[i]; }
      if (Math.sqrt(rn) / bn < (m._tol || 1e-9)) break;
      precond(r, zz);
      let rz2 = 0; for (let i = 0; i < N; i++) rz2 += r[i] * zz[i];
      const beta = rz2 / rz; rz = rz2;
      for (let i = 0; i < N; i++) p[i] = zz[i] + beta * p[i];
    }
    m._its = it;
    return it;
  }

  // ---- One time step -------------------------------------------------------
  // src: array of {i, q (kg/s, +in / -out), T (°C for injected fluid)}
  function step(m, dt, src) {
    const N = m.N;
    buildCoefs(m, dt);
    const q = m._q || (m._q = new Float64Array(N));
    q.fill(0);
    for (let x = 0; x < NX; x++) q[(NZ - 1) * NX + x] += m.botQ[x];
    if (src) for (const s of src) q[s.i] += s.q;
    solvePressure(m, q);
    energy(m, dt, src);
  }

  function energy(m, dt, src) {
    const N = m.N, Th = m._Th, Tv = m._Tv, Ttop = m._Ttop, rho = m._rho, P = m.P, T = m.T;
    // mass fluxes (kg/s) — positive = towards +x / downward
    const Fh = m._Fh || (m._Fh = new Float64Array(N));
    const Fv = m._Fv || (m._Fv = new Float64Array(N));
    for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) {
      const i = z * NX + x;
      Fh[i] = x < NX - 1 ? Th[i] * (P[i] - P[i + 1]) : 0;
      if (z < NZ - 1) {
        const j = i + NX;
        Fv[i] = Tv[i] * ((P[i] - P[j]) + 0.5 * (rho[i] + rho[j]) * GRAV * DZ);
      } else Fv[i] = 0;
    }
    for (let x = 0; x < NX; x++) {
      // flow out of top cell to surface (positive = discharge)
      m.topFlux[x] = Ttop[x] * ((P[x] - PATM) - 0.5 * (rho[x] + 999) * GRAV * (DZ / 2));
    }
    const sideIn = m._sideIn || (m._sideIn = new Float64Array(N)); // kg/s entering from far field
    sideIn.fill(0);
    for (let z = 0; z < NZ; z++) {
      const iL = z * NX, iR = iL + NX - 1;
      sideIn[iL] += Math.max(0, m._TsL[z] * (SIDE_P[z] - P[iL]));
      sideIn[iR] += Math.max(0, m._TsR[z] * (SIDE_P[z] - P[iR]));
    }
    const inj = m._inj || (m._inj = new Float64Array(N));
    const injT = m._injT || (m._injT = new Float64Array(N));
    inj.fill(0); injT.fill(0);
    if (src) for (const s of src) if (s.q > 0) { injT[s.i] = (injT[s.i] * inj[s.i] + s.q * s.T) / (inj[s.i] + s.q); inj[s.i] += s.q; }
    const Mcap = m._Mcap || (m._Mcap = new Float64Array(N));
    const gain = m._gain || (m._gain = new Float64Array(N)); // W/K implicit coefficient
    const dT = m._dT || (m._dT = new Float64Array(N));
    const KH = K_COND * DZ * DY / DX, KV = K_COND * DX * DY / DZ, KT = K_COND * DX * DY / (DZ / 2);
    let tauMin = Infinity;
    for (let i = 0; i < N; i++) {
      Mcap[i] = DX * DZ * DY * ((1 - m.phi[i]) * RHO_R * CP_R + m.phi[i] * rho[i] * CW);
    }
    // stability: sum of coefficients per cell
    for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) {
      const i = z * NX + x;
      let g = 0;
      if (x > 0) g += KH + Math.max(0, Fh[i - 1]) * CW;
      if (x < NX - 1) g += KH + Math.max(0, -Fh[i]) * CW;
      if (z > 0) g += KV + Math.max(0, Fv[i - NX]) * CW;
      else g += KT + Math.max(0, -m.topFlux[x]) * CW;
      if (z < NZ - 1) g += KV + Math.max(0, -Fv[i]) * CW;
      else g += m.botQ[x] * CW;
      g += inj[i] * CW + sideIn[i] * CW;
      gain[i] = g;
      const tau = Mcap[i] / g;
      if (tau < tauMin) tauMin = tau;
    }
    const nsub = Math.max(1, Math.ceil(dt / (0.9 * tauMin)));
    m._nsub = nsub;
    const h = dt / nsub;
    for (let s = 0; s < nsub; s++) {
      for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) {
        const i = z * NX + x, Ti = T[i];
        let Q = 0;
        if (x > 0) { const j = i - 1; Q += KH * (T[j] - Ti) + Math.max(0, Fh[j]) * CW * (T[j] - Ti); }
        if (x < NX - 1) { const j = i + 1; Q += KH * (T[j] - Ti) + Math.max(0, -Fh[i]) * CW * (T[j] - Ti); }
        if (z > 0) { const j = i - NX; Q += KV * (T[j] - Ti) + Math.max(0, Fv[j]) * CW * (T[j] - Ti); }
        else Q += KT * (T_SURF - Ti) + Math.max(0, -m.topFlux[x]) * CW * (T_SURF - Ti);
        if (z < NZ - 1) { const j = i + NX; Q += KV * (T[j] - Ti) + Math.max(0, -Fv[i]) * CW * (T[j] - Ti); }
        else Q += m.botHeat[x] + m.botQ[x] * CW * (m.T_UP - Ti);
        if (inj[i] > 0) Q += inj[i] * CW * (injT[i] - Ti);
        if (sideIn[i] > 0) Q += sideIn[i] * CW * (sideT(z) - Ti);
        dT[i] = (Q * h) / Mcap[i];
      }
      for (let i = 0; i < N; i++) T[i] += dT[i];
    }
    // boiling: temperature cannot exceed the saturation temperature at the
    // local pressure (the "boiling point for depth" curve). Excess heat leaves
    // as steam — at the surface this makes fumaroles and steaming ground.
    m.steamVent.fill(0);
    for (let i = 0; i < N; i++) {
      const ts = TH.tsat(P[i]);
      if (T[i] > ts) {
        const x = i % NX;
        m.steamVent[x] += (T[i] - ts) * Mcap[i] / dt; // W
        T[i] = ts; m.boil[i] = 1;
      } else m.boil[i] = T[i] > ts - 2 ? 1 : 0;
    }
    for (let x = 0; x < NX; x++) m.topT[x] = T[x];
  }

  // ---- Natural state (run to steady state, chunked so the UI stays alive) ---
  function naturalState(m, onProgress, onDone) {
    const total = 1400; // steps (~38,000 years of geological time)
    let k = 0;
    const tick = () => {
      const t0 = performance.now();
      while (k < total && performance.now() - t0 < 30) {
        const dt = (k < 200 ? 5 : 30) * YEAR;
        step(m, dt, null);
        k++;
      }
      onProgress && onProgress(k / total);
      if (k < total) setTimeout(tick, 0);
      else {
        // a few short steps to settle pressures at the game's time-step size
        for (let j = 0; j < 5; j++) step(m, 30 * 86400, null);
        m.Tns.set(m.T); m.Pns.set(m.P);
        computeResistivity(m);
        m.boil.fill(0);
        for (let i = 0; i < m.N; i++) if (m.T[i] >= TH.tsat(m.P[i]) - 2) m.boil[i] = 1;
        onDone && onDone();
      }
    };
    tick();
  }

  // ---- Resistivity (what an MT survey measures) ----------------------------
  // Hot water makes rock more conductive, and hydrothermal alteration turns
  // rock into clay: smectite clay (forms ~70–200 °C) is VERY conductive (1–10 Ωm)
  // and forms a "conductive cap" above the reservoir. Hotter illite clay is
  // more resistive. This is why MT surveys are the #1 exploration tool.
  function computeResistivity(m) {
    const res = (m.res = new Float32Array(m.N));
    for (let i = 0; i < m.N; i++) {
      const T = m.Tns[i];
      let r = ROCKS[m.rock[i]].res / (1 + 0.025 * Math.max(0, T - 20));
      if (T > 70 && T < 210) r = Math.min(r, 3 + 6 * Math.abs(T - 140) / 70);
      else if (T >= 210) r = Math.max(r, 25);
      res[i] = r;
    }
  }

  // MT survey — resolution worsens with depth (MT averages over large volumes)
  function mtSurvey(m, xc, half) {
    for (let z = 0; z < NZ; z++) {
      const blur = 1 + Math.floor(z / 7);
      for (let x = xc - half; x <= xc + half; x++) {
        if (x < 0 || x >= NX) continue;
        let s = 0, w = 0;
        for (let dz = -blur; dz <= blur; dz++) for (let dx = -blur; dx <= blur; dx++) {
          const zz = z + dz, xx = x + dx;
          if (zz < 0 || zz >= NZ || xx < 0 || xx >= NX) continue;
          const ww = 1 / (1 + dx * dx + dz * dz);
          s += Math.log(m.res[zz * NX + xx]) * ww; w += ww;
        }
        m.mt[z * NX + x] = Math.exp(s / w);
      }
    }
  }

  // ---- Wells ---------------------------------------------------------------
  // Productivity index [kg/s/Pa] of a cell (Peaceman-style radial inflow)
  function cellPI(m, i, mult) {
    const kh = m.kx[i] * DZ;
    return 0.03 * (2 * Math.PI * kh * mob(m.T[i])) / Math.log(0.2 * DX / 0.1) * (mult || 1); // 0.03 = skin & partial-penetration factor
  }

  /**
   * Bottom-hole flowing pressure for a production well. We march down the
   * wellbore from the wellhead: where pressure is below the boiling pressure
   * the fluid is a light steam-water mixture, deeper it is liquid. This is why
   * hot wells "self-discharge" but cooler ones need a pump.
   */
  function bottomholePressure(Pwh, Tfeed, depthM) {
    const n = 60, dz = depthM / n;
    const hL = TH.hf(Math.min(Tfeed, 370));
    const ps = TH.psat(Tfeed);
    let P = Pwh;
    for (let k = 0; k < n; k++) {
      let rho;
      if (P < ps) {
        const f = TH.flash(hL, P);
        const rg = P / (461.5 * (f.Ts + 273.15));
        const rl = TH.rhoL(f.Ts);
        rho = 1 / (f.x / rg + (1 - f.x) / rl);
        rho = Math.max(rho, 0.38 * rl); // phase slip + friction (empirical)
      } else rho = TH.rhoL(Tfeed);
      P += rho * GRAV * dz;
    }
    return P;
  }

  function wellFeed(m, w) {
    // feed zone = the open-hole section: bottom cells of the well (up to 3)
    const cells = [];
    for (let z = w.bottom; z >= Math.max(0, w.bottom - 2); z--) {
      const i = z * NX + w.x;
      if (m.rock[i] === 1) break; // cased off through the caprock
      cells.push(i);
    }
    if (!cells.length) cells.push(w.bottom * NX + w.x);
    let PI = 0, PT = 0, TT = 0;
    const pis = cells.map((i) => cellPI(m, i, w.piMult));
    pis.forEach((p, k) => { PI += p; PT += p * m.P[cells[k]]; TT += p * m.T[cells[k]]; });
    return { cells, pis, PI, P: PT / PI, T: TT / PI, depth: depth(w.bottom) };
  }

  /** Max mass flow (kg/s) a production well delivers at wellhead pressure Pwh. */
  function wellDeliverability(m, w, Pwh) {
    const f = wellFeed(m, w);
    let Pwb;
    if (w.pump) Pwb = Math.max(PATM, f.P - 40e5); // downhole pump: fixed 40 bar drawdown
    else Pwb = bottomholePressure(Pwh, f.T, f.depth);
    const q = Math.max(0, f.PI * (f.P - Pwb));
    return { q: Math.min(q, w.bigBore ? 160 : 100), feed: f, Pwb };
  }

  /** Max injection rate (kg/s) into an injection well with wellhead pressure Pinj. */
  function wellInjectivity(m, w, Pinj, Tinj) {
    const f = wellFeed(m, w);
    const Pwb = Pinj + TH.rhoL(Tinj) * GRAV * f.depth;
    return { q: Math.max(0, f.PI * (Pwb - f.P)) , feed: f };
  }

  function distributeSources(m, w, q, Tinj) {
    const f = wellFeed(m, w);
    return f.cells.map((i, k) => ({ i, q: q * f.pis[k] / f.PI, T: Tinj }));
  }

  // ---- Serialisation -------------------------------------------------------
  const ARR = ['rock', 'kx', 'kz', 'phi', 'P', 'T', 'Tns', 'Pns', 'knownT', 'knownRock', 'mt', 'botQ', 'botHeat'];
  function toJSON(m) {
    const o = { seed: m.seed, time: m.time, upX: m.upX, leakX: m.leakX, T_UP: m.T_UP };
    for (const k of ARR) o[k] = Array.from(m[k]);
    return o;
  }
  function fromJSON(o) {
    const m = create(o.seed);
    for (const k of ARR) m[k].set(o[k]);
    m.time = o.time; m.upX = o.upX; m.leakX = o.leakX; m.T_UP = o.T_UP;
    computeResistivity(m);
    step(m, 86400, null);
    return m;
  }

  G.reservoir = {
    NX, NZ, DX, DZ, DY, ROCKS, YEAR, PATM, T_SURF,
    create, step, naturalState, mtSurvey, depth,
    wellFeed, wellDeliverability, wellInjectivity, distributeSources, bottomholePressure,
    toJSON, fromJSON, rng,
  };
})();
