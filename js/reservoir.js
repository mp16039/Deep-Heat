/* ============================================================================
 * reservoir.js — A 3-D finite-volume geothermal reservoir simulator.
 *
 * Inspired by the approach of the University of Auckland Geothermal Institute's
 * Waiwera / AUTOUGH2 / PyTOUGH tools:
 *   • the subsurface is a 3-D grid of blocks (cells). Every underground voxel
 *     in the game IS a model cell (200 m × 200 m × 100 m);
 *   • mass and energy are conserved in every cell;
 *   • flow between cells follows Darcy's law with buoyancy (hot water rises);
 *   • heat moves by advection (with the water) and conduction (through rock);
 *   • a "natural state" is computed first by running the model for tens of
 *     thousands of years until it stops changing.
 *
 * Simplifications so it runs in a browser: single-phase liquid in the rock
 * (boiling is handled by capping temperature at the boiling-point-for-depth
 * curve), constant effective compressibility. Numerics: implicit pressure
 * (DIC-preconditioned conjugate gradient) then implicit upwind temperature
 * (Gauss–Seidel sweeps) — a sequential implicit scheme.
 * ==========================================================================*/
(function () {
  'use strict';
  const ROOT = typeof window !== 'undefined' ? window : globalThis;
  const G = (ROOT.GEO = ROOT.GEO || {});
  const TH = G.thermo;

  const NX = 32, NY = 32, NZ = 24;
  const DX = 200, DY = 200, DZ = 100;  // metres
  const NXY = NX * NY;
  const GRAV = 9.81, PATM = 1.013e5, T_SURF = 15;
  const C_EFF = 1e-8;                   // 1/Pa effective compressibility (rock + fluid + two-phase storage)
  const RHO_R = 2600, CP_R = 1000, K_COND = 2.5;
  const CW = TH.CP;
  const YEAR = 365.25 * 86400;
  const SIDE_DIST = 1000;               // far-field distance for lateral recharge
  const PI_FACTOR = 0.03;               // well skin / partial-penetration factor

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

  const idx = (x, y, z) => (z * NY + y) * NX + x;
  const depth = (z) => (z + 0.5) * DZ;

  // ---- Seeded RNG + 2-D value noise ------------------------------------------
  function rng(seed) {
    let s = (seed >>> 0) || 1;
    return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  }
  function noise2D(r, scale, amp) {
    const m = Math.ceil(Math.max(NX, NY) / scale) + 2;
    const pts = []; for (let i = 0; i < m * m; i++) pts.push(r() * 2 - 1);
    const out = new Float64Array(NXY);
    const sm = (t) => t * t * (3 - 2 * t);
    for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++) {
      const fx = x / scale, fy = y / scale, ax = Math.floor(fx), ay = Math.floor(fy);
      const tx = sm(fx - ax), ty = sm(fy - ay);
      const p = (i, j) => pts[(ay + j) * m + ax + i];
      out[y * NX + x] = ((p(0, 0) * (1 - tx) + p(1, 0) * tx) * (1 - ty) + (p(0, 1) * (1 - tx) + p(1, 1) * tx) * ty) * amp;
    }
    return out;
  }

  // ---- Model construction ----------------------------------------------------
  function create(seed) {
    const N = NX * NY * NZ;
    const f64 = () => new Float64Array(N);
    const m = {
      NX, NY, NZ, DX, DY, DZ, N, seed,
      rock: new Uint8Array(N), kx: f64(), kz: f64(), phi: f64(),
      P: f64(), T: f64(), Tns: f64(), Pns: f64(), boil: new Uint8Array(N),
      knownT: new Uint8Array(N), knownRock: new Uint8Array(N), mt: new Float32Array(N).fill(-1),
      topFlux: new Float64Array(NXY), topT: new Float64Array(NXY), steamVent: new Float64Array(NXY),
      botQ: new Float64Array(NXY), botHeat: new Float64Array(NXY), T_UP: 330,
      time: 0, up: { x: 0, y: 0 }, leak: { x: 0, y: 0 },
    };
    generateGeology(m, seed);
    for (let z = 0; z < NZ; z++) for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++) {
      const i = idx(x, y, z), d = depth(z);
      const r2 = ((x - m.up.x) ** 2 + (y - m.up.y) ** 2) / 30;
      const plume = Math.exp(-r2) * Math.min(1, d / 600);
      m.T[i] = Math.min(TH.tsat(PATM + 900 * GRAV * d) - 5, T_SURF + 0.035 * d + plume * 230);
      m.P[i] = PATM + 960 * GRAV * d;
    }
    return m;
  }

  function generateGeology(m, seed) {
    const r = rng(seed * 9301 + 49297);
    const up = { x: 10 + Math.floor(r() * 12), y: 10 + Math.floor(r() * 12) };
    const ang = r() * Math.PI * 2, dist = 6 + r() * 4;
    const leak = { x: Math.max(3, Math.min(NX - 4, Math.round(up.x + Math.cos(ang) * dist))), y: Math.max(3, Math.min(NY - 4, Math.round(up.y + Math.sin(ang) * dist))) };
    m.up = up; m.leak = leak;
    const pum = noise2D(r, 8, 0.9), cap = noise2D(r, 9, 1.0), bas = noise2D(r, 10, 2.0);
    for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++) {
      const c = y * NX + x;
      const zPum = Math.round(2 + pum[c]);
      const zCap = zPum + Math.round(3 + cap[c]);
      const away = Math.hypot(x - up.x, y - up.y) / NX;
      const zBase = Math.round(15 + bas[c] - away * 5);
      for (let z = 0; z < NZ; z++) m.rock[idx(x, y, z)] = z < zPum ? 0 : z < zCap ? 1 : z < zBase ? 2 : 4;
    }
    for (let k = 0; k < 7; k++) {
      const cx = r() * NX, cy = r() * NY, cz = 8 + r() * 6, rx = 3 + r() * 5, ry = 3 + r() * 5, rz = 1 + r() * 1.5;
      for (let z = 0; z < NZ; z++) for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++) {
        const i = idx(x, y, z);
        if (m.rock[i] === 2 && ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 + ((z - cz) / rz) ** 2 < 1) m.rock[i] = 3;
      }
    }
    // NE-striking fault plane through the upflow (like the Taupō Volcanic Zone rift faults)
    const strike = Math.PI / 4 + (r() - 0.5) * 0.6;
    const nx = -Math.sin(strike), ny = Math.cos(strike);
    const markFault = (ox, oy, zTop, w) => {
      for (let z = zTop; z < NZ; z++) for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++) {
        if (Math.abs((x - ox) * nx + (y - oy) * ny) <= w) { const i = idx(x, y, z); if (m.rock[i] >= 2) m.rock[i] = 5; }
      }
    };
    markFault(up.x, up.y, 6, 0.55);
    markFault(up.x + nx * 11, up.y + ny * 11, 9, 0.5); // a second, cooler fault (a red herring)
    for (let z = 6; z < NZ; z++) for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++) {
      if (Math.hypot(x - up.x, y - up.y) <= (z > 14 ? 1.6 : 1.1)) { const i = idx(x, y, z); if (m.rock[i] >= 2) m.rock[i] = 5; }
    }
    for (let z = 0; z < NZ; z++) for (let y = leak.y - 1; y <= leak.y; y++) for (let x = leak.x - 1; x <= leak.x; x++) {
      const i = idx(x, y, z);
      if (m.rock[i] === 1) m.rock[i] = 6;
    }
    for (let i = 0; i < m.N; i++) {
      const R = ROCKS[m.rock[i]], f = Math.exp((r() - 0.5) * 0.8);
      m.kx[i] = R.k * f; m.kz[i] = R.k * f * R.kzr; m.phi[i] = R.phi;
    }
    for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++) {
      const c = y * NX + x, inPlume = Math.hypot(x - up.x, y - up.y) <= 1.6;
      m.botHeat[c] = (inPlume ? 0.8 : 0.09) * DX * DY;
      m.botQ[c] = inPlume ? 20 : 0; // kg/s per column of deep ~330 °C fluid
    }
  }

  // ---- Coefficients ----------------------------------------------------------
  const harm = (a, b) => (a > 0 && b > 0 ? (2 * a * b) / (a + b) : 0);
  const mob = (T) => TH.rhoL(T) / TH.muL(T);
  const sideT = (z) => T_SURF + 0.035 * depth(z);
  const SIDE_P = (() => {
    const out = new Float64Array(NZ); let P = PATM;
    for (let z = 0; z < NZ; z++) { P += TH.rhoL(sideT(z)) * GRAV * (z === 0 ? DZ / 2 : DZ); out[z] = P; }
    return out;
  })();

  function buildCoefs(m, dt) {
    const N = m.N, b = (k) => m[k] || (m[k] = new Float64Array(N));
    const Tx = b('_Tx'), Ty = b('_Ty'), Tz = b('_Tz'), acc = b('_acc'), rho = b('_rho'), mo = b('_mo'), Tside = b('_Tside');
    const Ttop = m._Ttop || (m._Ttop = new Float64Array(NXY));
    for (let i = 0; i < N; i++) { rho[i] = TH.rhoL(m.T[i]); mo[i] = mob(m.T[i]); }
    for (let z = 0; z < NZ; z++) for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++) {
      const i = idx(x, y, z);
      acc[i] = (DX * DY * DZ * m.phi[i] * rho[i] * C_EFF) / dt;
      Tx[i] = x < NX - 1 ? harm(m.kx[i], m.kx[i + 1]) * DY * DZ / DX * 0.5 * (mo[i] + mo[i + 1]) : 0;
      Ty[i] = y < NY - 1 ? harm(m.kx[i], m.kx[i + NX]) * DX * DZ / DY * 0.5 * (mo[i] + mo[i + NX]) : 0;
      Tz[i] = z < NZ - 1 ? harm(m.kz[i], m.kz[i + NXY]) * DX * DY / DZ * 0.5 * (mo[i] + mo[i + NXY]) : 0;
      let ts = 0;
      if (x === 0 || x === NX - 1) ts += m.kx[i] * DY * DZ / SIDE_DIST;
      if (y === 0 || y === NY - 1) ts += m.kx[i] * DX * DZ / SIDE_DIST;
      Tside[i] = ts * mob(sideT(z));
    }
    for (let c = 0; c < NXY; c++) Ttop[c] = (m.kz[c] * DX * DY / (DZ / 2)) * mob(T_SURF);
  }

  // ---- Pressure: DIC-preconditioned conjugate gradient ------------------------
  function solvePressure(m, q) {
    const N = m.N, Tx = m._Tx, Ty = m._Ty, Tz = m._Tz, Ttop = m._Ttop, acc = m._acc, rho = m._rho, Tside = m._Tside;
    const b = m._b || (m._b = new Float64Array(N)), diag = m._diag || (m._diag = new Float64Array(N));
    for (let i = 0; i < N; i++) { b[i] = acc[i] * m.P[i] + q[i]; diag[i] = acc[i]; }
    for (let i = 0; i < N; i++) {
      if (Tx[i]) { diag[i] += Tx[i]; diag[i + 1] += Tx[i]; }
      if (Ty[i]) { diag[i] += Ty[i]; diag[i + NX] += Ty[i]; }
      if (Tz[i]) {
        const j = i + NXY, t = Tz[i], rg = 0.5 * (rho[i] + rho[j]) * GRAV * DZ;
        diag[i] += t; diag[j] += t; b[i] -= t * rg; b[j] += t * rg;
      }
      if (Tside[i]) { diag[i] += Tside[i]; b[i] += Tside[i] * SIDE_P[(i / NXY) | 0]; }
    }
    for (let c = 0; c < NXY; c++) { diag[c] += Ttop[c]; b[c] += Ttop[c] * (PATM + 0.5 * (rho[c] + 999) * GRAV * (DZ / 2)); }
    const Ax = (v, out) => {
      for (let i = 0; i < N; i++) out[i] = diag[i] * v[i];
      for (let i = 0; i < N; i++) {
        let t = Tx[i]; if (t) { out[i] -= t * v[i + 1]; out[i + 1] -= t * v[i]; }
        t = Ty[i]; if (t) { out[i] -= t * v[i + NX]; out[i + NX] -= t * v[i]; }
        t = Tz[i]; if (t) { out[i] -= t * v[i + NXY]; out[i + NXY] -= t * v[i]; }
      }
    };
    const dinv = m._dinv || (m._dinv = new Float64Array(N));
    for (let i = 0; i < N; i++) {
      let d = diag[i];
      if (i % NX > 0) { const t = Tx[i - 1]; d -= t * t * dinv[i - 1]; }
      if (((i / NX) | 0) % NY > 0) { const t = Ty[i - NX]; d -= t * t * dinv[i - NX]; }
      if (i >= NXY) { const t = Tz[i - NXY]; d -= t * t * dinv[i - NXY]; }
      dinv[i] = 1 / d;
    }
    // Tx/Ty/Tz are zero across boundaries, so wrap-around neighbours contribute nothing
    const precond = (r, out) => {
      for (let i = 0; i < N; i++) {
        let v = r[i];
        if (i >= 1) v += Tx[i - 1] * out[i - 1];
        if (i >= NX) v += Ty[i - NX] * out[i - NX];
        if (i >= NXY) v += Tz[i - NXY] * out[i - NXY];
        out[i] = v * dinv[i];
      }
      for (let i = N - 1; i >= 0; i--) {
        let v = 0;
        if (i + 1 < N) v += Tx[i] * out[i + 1];
        if (i + NX < N) v += Ty[i] * out[i + NX];
        if (i + NXY < N) v += Tz[i] * out[i + NXY];
        out[i] += v * dinv[i];
      }
    };
    const x = m.P, r = m._r || (m._r = new Float64Array(N)), p = m._p || (m._p = new Float64Array(N));
    const Ap = m._Ap || (m._Ap = new Float64Array(N)), zz = m._z || (m._z = new Float64Array(N));
    Ax(x, Ap);
    let bn = 0;
    for (let i = 0; i < N; i++) { r[i] = b[i] - Ap[i]; bn += b[i] * b[i]; }
    bn = Math.sqrt(bn) || 1;
    precond(r, zz);
    let rz = 0; for (let i = 0; i < N; i++) { p[i] = zz[i]; rz += r[i] * zz[i]; }
    let it = 0;
    const tol = m._tol || 1e-9;
    for (; it < 300; it++) {
      Ax(p, Ap);
      let pAp = 0; for (let i = 0; i < N; i++) pAp += p[i] * Ap[i];
      const a = rz / pAp;
      let rn = 0;
      for (let i = 0; i < N; i++) { x[i] += a * p[i]; r[i] -= a * Ap[i]; rn += r[i] * r[i]; }
      if (Math.sqrt(rn) / bn < tol) break;
      precond(r, zz);
      let rz2 = 0; for (let i = 0; i < N; i++) rz2 += r[i] * zz[i];
      const beta = rz2 / rz; rz = rz2;
      for (let i = 0; i < N; i++) p[i] = zz[i] + beta * p[i];
    }
    m._its = it;
  }

  // ---- Energy: implicit upwind, Gauss–Seidel ----------------------------------
  function energy(m, dt, src, sweeps) {
    const N = m.N, Tx = m._Tx, Ty = m._Ty, Tz = m._Tz, Ttop = m._Ttop, rho = m._rho, P = m.P, T = m.T, Tside = m._Tside;
    const b = (k) => m[k] || (m[k] = new Float64Array(N));
    const Fx = b('_Fx'), Fy = b('_Fy'), Fz = b('_Fz'), sideIn = b('_sideIn'), inj = b('_inj'), injT = b('_injT'), Mdt = b('_Mdt'), Told = b('_Told');
    for (let i = 0; i < N; i++) {
      Fx[i] = Tx[i] ? Tx[i] * (P[i] - P[i + 1]) : 0;
      Fy[i] = Ty[i] ? Ty[i] * (P[i] - P[i + NX]) : 0;
      Fz[i] = Tz[i] ? Tz[i] * ((P[i] - P[i + NXY]) + 0.5 * (rho[i] + rho[i + NXY]) * GRAV * DZ) : 0;
      sideIn[i] = Tside[i] ? Math.max(0, Tside[i] * (SIDE_P[(i / NXY) | 0] - P[i])) : 0;
      Mdt[i] = DX * DY * DZ * ((1 - m.phi[i]) * RHO_R * CP_R + m.phi[i] * rho[i] * CW) / dt;
      Told[i] = T[i];
    }
    for (let c = 0; c < NXY; c++) m.topFlux[c] = Ttop[c] * ((P[c] - PATM) - 0.5 * (rho[c] + 999) * GRAV * (DZ / 2));
    inj.fill(0); injT.fill(0);
    if (src) for (const s of src) if (s.q > 0) { injT[s.i] = (injT[s.i] * inj[s.i] + s.q * s.T) / (inj[s.i] + s.q); inj[s.i] += s.q; }
    const KX = K_COND * DY * DZ / DX, KY = K_COND * DX * DZ / DY, KZ = K_COND * DX * DY / DZ, KT = K_COND * DX * DY / (DZ / 2);
    const BOT = (NZ - 1) * NXY;
    const sweep = (dir) => {
      const start = dir > 0 ? 0 : N - 1, end = dir > 0 ? N : -1;
      for (let i = start; i !== end; i += dir) {
        const x = i % NX, y = ((i / NX) | 0) % NY, z = (i / NXY) | 0;
        let a = Mdt[i], rhs = Mdt[i] * Told[i], f;
        if (x > 0) { f = KX + Math.max(0, Fx[i - 1]) * CW; a += f; rhs += f * T[i - 1]; }
        if (x < NX - 1) { f = KX + Math.max(0, -Fx[i]) * CW; a += f; rhs += f * T[i + 1]; }
        if (y > 0) { f = KY + Math.max(0, Fy[i - NX]) * CW; a += f; rhs += f * T[i - NX]; }
        if (y < NY - 1) { f = KY + Math.max(0, -Fy[i]) * CW; a += f; rhs += f * T[i + NX]; }
        if (z > 0) { f = KZ + Math.max(0, Fz[i - NXY]) * CW; a += f; rhs += f * T[i - NXY]; }
        else { f = KT + Math.max(0, -m.topFlux[i]) * CW; a += f; rhs += f * T_SURF; }
        if (z < NZ - 1) { f = KZ + Math.max(0, -Fz[i]) * CW; a += f; rhs += f * T[i + NXY]; }
        else { const c = i - BOT; f = m.botQ[c] * CW; a += f; rhs += f * m.T_UP + m.botHeat[c]; }
        if (sideIn[i]) { f = sideIn[i] * CW; a += f; rhs += f * sideT(z); }
        if (inj[i]) { f = inj[i] * CW; a += f; rhs += f * injT[i]; }
        T[i] = rhs / a;
      }
    };
    for (let s = 0; s < sweeps; s++) sweep(s % 2 ? 1 : -1); // first sweep bottom-up: heat comes from below
    m.steamVent.fill(0);
    for (let i = 0; i < N; i++) {
      const ts = TH.tsat(P[i]);
      if (T[i] > ts) { m.steamVent[i % NXY] += (T[i] - ts) * Mdt[i]; T[i] = ts; m.boil[i] = 1; }
      else m.boil[i] = T[i] > ts - 2 ? 1 : 0;
    }
    for (let c = 0; c < NXY; c++) m.topT[c] = T[c];
  }

  function step(m, dt, src, sweeps) {
    buildCoefs(m, dt);
    const q = m._q || (m._q = new Float64Array(m.N));
    q.fill(0);
    const BOT = (NZ - 1) * NXY;
    for (let c = 0; c < NXY; c++) q[BOT + c] += m.botQ[c];
    if (src) for (const s of src) q[s.i] += s.q;
    solvePressure(m, q);
    energy(m, dt, src, sweeps || 6);
  }

  // ---- Natural state ----------------------------------------------------------
  function naturalState(m, onProgress, onDone) {
    const plan = [];
    for (let k = 0; k < 40; k++) plan.push([20, 4]);
    for (let k = 0; k < 160; k++) plan.push([150, 6]);
    for (let k = 0; k < 20; k++) plan.push([20, 4]);
    let k = 0;
    const tick = () => {
      const t0 = Date.now();
      while (k < plan.length && Date.now() - t0 < 40) { step(m, plan[k][0] * YEAR, null, plan[k][1]); k++; }
      onProgress && onProgress(k / plan.length);
      if (k < plan.length) setTimeout(tick, 0);
      else {
        for (let j = 0; j < 4; j++) step(m, 30 * 86400, null, 4);
        m.Tns.set(m.T); m.Pns.set(m.P);
        computeResistivity(m);
        onDone && onDone();
      }
    };
    tick();
  }

  // ---- Resistivity (what MT measures) -----------------------------------------
  function computeResistivity(m) {
    const res = (m.res = new Float32Array(m.N));
    for (let i = 0; i < m.N; i++) {
      const T = m.Tns[i];
      let r = ROCKS[m.rock[i]].res / (1 + 0.025 * Math.max(0, T - 20));
      if (T > 70 && T < 210) r = Math.min(r, 3 + 6 * Math.abs(T - 140) / 70); // smectite clay cap
      else if (T >= 210) r = Math.max(r, 25);                                // illite: more resistive
      res[i] = r;
    }
  }

  /** One MT station: a resistivity sounding beneath (x,y), smeared laterally more with depth. */
  function mtStation(m, x0, y0) {
    for (let z = 0; z < NZ; z++) {
      const rad = 1 + Math.floor(z / 8);
      for (let y = y0 - rad; y <= y0 + rad; y++) for (let x = x0 - rad; x <= x0 + rad; x++) {
        if (x < 0 || y < 0 || x >= NX || y >= NY || Math.hypot(x - x0, y - y0) > rad + 0.3) continue;
        let s = 0, w = 0;
        for (let dz = -1; dz <= 1; dz++) for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) {
          const xx = x + dx, yy = y + dy, zz = z + dz;
          if (xx < 0 || yy < 0 || zz < 0 || xx >= NX || yy >= NY || zz >= NZ) continue;
          const ww = 1 / (1 + dx * dx + dy * dy + dz * dz);
          s += Math.log(m.res[idx(xx, yy, zz)]) * ww; w += ww;
        }
        const v = Math.exp(s / w), i = idx(x, y, z);
        m.mt[i] = m.mt[i] < 0 ? v : (m.mt[i] + v) / 2;
      }
    }
  }

  // ---- Wells ---------------------------------------------------------------------
  function cellPI(m, i, mult) {
    return PI_FACTOR * (2 * Math.PI * m.kx[i] * DZ * mob(m.T[i])) / Math.log(0.2 * DX / 0.1) * (mult || 1);
  }
  function bottomholePressure(Pwh, Tfeed, depthM) {
    const n = 60, dz = depthM / n, hL = TH.hf(Math.min(Tfeed, 370)), ps = TH.psat(Tfeed);
    let P = Pwh;
    for (let k = 0; k < n; k++) {
      let rho;
      if (P < ps) {
        const f = TH.flash(hL, P), rg = P / (461.5 * (f.Ts + 273.15)), rl = TH.rhoL(f.Ts);
        rho = Math.max(1 / (f.x / rg + (1 - f.x) / rl), 0.38 * rl); // slip + friction (empirical)
      } else rho = TH.rhoL(Tfeed);
      P += rho * GRAV * dz;
    }
    return P;
  }
  function wellFeed(m, w) {
    // Open hole = everything below the production-casing shoe. Each open block
    // feeds the well in proportion to its productivity (permeable layers dominate).
    const cells = [];
    const bot = Math.max(0, w.bottom);
    if (w.casing != null) {
      for (let z = bot; z > w.casing; z--) cells.push(idx(w.x, w.y, z));
    } else {
      for (let z = bot; z >= Math.max(0, bot - 2); z--) {
        const i = idx(w.x, w.y, z);
        if (m.rock[i] === 1) break; // cased through the caprock
        cells.push(i);
      }
    }
    if (!cells.length) cells.push(idx(w.x, w.y, bot));
    const pis = cells.map((i) => cellPI(m, i, w.piMult));
    let PI = 0, PT = 0, TT = 0, DD = 0;
    pis.forEach((p, k) => { PI += p; PT += p * m.P[cells[k]]; TT += p * m.T[cells[k]]; DD += p * depth((cells[k] / NXY) | 0); });
    return { cells, pis, PI, P: PT / PI, T: TT / PI, depth: DD / PI };
  }
  function wellDeliverability(m, w, Pwh) {
    const f = wellFeed(m, w);
    const Pwb = w.pump ? Math.max(PATM, f.P - 40e5) : bottomholePressure(Pwh, f.T, f.depth);
    return { q: Math.min(Math.max(0, f.PI * (f.P - Pwb)), w.bigBore ? 160 : 100), feed: f, Pwb };
  }
  function wellInjectivity(m, w, Pinj, Tinj) {
    const f = wellFeed(m, w);
    return { q: Math.max(0, f.PI * (Pinj + TH.rhoL(Tinj) * GRAV * f.depth - f.P)), feed: f };
  }
  function distributeSources(m, w, q, Tinj) {
    const f = wellFeed(m, w);
    return f.cells.map((i, k) => ({ i, q: (q * f.pis[k]) / f.PI, T: Tinj }));
  }

  // ---- Save / load ---------------------------------------------------------------
  const ARR = ['P', 'T', 'Tns', 'Pns', 'knownT', 'knownRock', 'mt', 'kx', 'kz'];
  function toJSON(m) {
    const o = { seed: m.seed, time: m.time };
    for (const k of ARR) o[k] = Array.from(m[k], (v) => +(+v).toPrecision(7));
    return o;
  }
  function fromJSON(o) {
    const m = create(o.seed);
    for (const k of ARR) m[k].set(o[k]);
    m.time = o.time;
    computeResistivity(m);
    step(m, 86400, null, 4);
    return m;
  }

  G.reservoir = {
    NX, NY, NZ, NXY, DX, DY, DZ, ROCKS, YEAR, PATM, T_SURF, idx, depth,
    create, step, naturalState, mtStation, computeResistivity,
    wellFeed, wellDeliverability, wellInjectivity, distributeSources, bottomholePressure, toJSON, fromJSON, rng,
  };
})();
