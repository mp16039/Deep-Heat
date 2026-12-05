/* ============================================================================
 * thermo.js — Water & steam properties for the simulator.
 *
 * Saturation pressure/temperature use the IAPWS-IF97 Region 4 equations — the
 * same industrial standard used by research codes such as the University of
 * Auckland's Waiwera geothermal simulator. Saturated enthalpy/entropy come from
 * steam-table values interpolated every 20 °C. Liquid density and viscosity
 * use well-known engineering correlations that are accurate to a few percent
 * between 0 and 350 °C.
 * ==========================================================================*/
(function () {
  'use strict';
  const G = (window.GEO = window.GEO || {});

  // ---- IAPWS-IF97 Region 4 (saturation line) -------------------------------
  const n = [0,
    0.11670521452767e4, -0.72421316703206e6, -0.17073846940092e2,
    0.12020824702470e5, -0.32325550322333e7, 0.14915108613530e2,
    -0.48232657361591e4, 0.40511340542057e6, -0.23855557567849,
    0.65017534844798e3];

  /** Saturation pressure [Pa] for temperature T [°C]. */
  function psat(Tc) {
    const T = Math.min(Math.max(Tc, 0.01), 373.9) + 273.15;
    const th = T + n[9] / (T - n[10]);
    const A = th * th + n[1] * th + n[2];
    const B = n[3] * th * th + n[4] * th + n[5];
    const C = n[6] * th * th + n[7] * th + n[8];
    const p = Math.pow((2 * C) / (-B + Math.sqrt(B * B - 4 * A * C)), 4);
    return p * 1e6;
  }

  /** Saturation temperature [°C] for pressure P [Pa]. */
  function tsat(P) {
    const p = Math.min(Math.max(P, 611.213), 22.06e6) / 1e6;
    const b = Math.pow(p, 0.25);
    const E = b * b + n[3] * b + n[6];
    const F = n[1] * b * b + n[4] * b + n[7];
    const Gg = n[2] * b * b + n[5] * b + n[8];
    const D = (2 * Gg) / (-F - Math.sqrt(F * F - 4 * E * Gg));
    const T = (n[10] + D - Math.sqrt((n[10] + D) * (n[10] + D) - 4 * (n[9] + n[10] * D))) / 2;
    return T - 273.15;
  }

  // ---- Saturated steam table (T °C, hf, hg kJ/kg, sf, sg kJ/kg/K) ----------
  const TAB = [
    [0.01, 0.0, 2501.0, 0.0, 9.155],
    [20, 83.9, 2537.4, 0.2965, 8.6661],
    [40, 167.5, 2573.5, 0.5724, 8.2556],
    [60, 251.2, 2608.8, 0.8313, 7.9082],
    [80, 335.0, 2643.0, 1.0759, 7.6111],
    [100, 419.1, 2675.6, 1.3072, 7.3541],
    [120, 503.8, 2705.9, 1.5279, 7.1291],
    [140, 589.2, 2733.5, 1.7392, 6.9293],
    [160, 675.5, 2757.4, 1.9427, 6.7491],
    [180, 763.1, 2777.2, 2.1393, 6.5841],
    [200, 852.3, 2792.0, 2.3305, 6.4302],
    [220, 943.6, 2801.2, 2.5177, 6.284],
    [240, 1037.6, 2803.9, 2.7024, 6.1418],
    [260, 1135.0, 2798.8, 2.8862, 6.0002],
    [280, 1236.7, 2783.8, 3.0702, 5.8559],
    [300, 1345.0, 2749.6, 3.2552, 5.7081],
    [320, 1462.2, 2700.6, 3.448, 5.5373],
    [340, 1594.5, 2622.2, 3.6593, 5.3359],
    [360, 1761.5, 2481.5, 3.9147, 5.0526],
    [373.95, 2084.3, 2084.3, 4.407, 4.407],
  ];
  function interp(Tc, col) {
    if (Tc <= TAB[0][0]) return TAB[0][col];
    for (let i = 1; i < TAB.length; i++) {
      if (Tc <= TAB[i][0]) {
        const a = TAB[i - 1], b = TAB[i];
        const f = (Tc - a[0]) / (b[0] - a[0]);
        return a[col] + f * (b[col] - a[col]);
      }
    }
    return TAB[TAB.length - 1][col];
  }
  const hf = (T) => interp(T, 1) * 1000; // J/kg
  const hg = (T) => interp(T, 2) * 1000;
  const sf = (T) => interp(T, 3) * 1000; // J/kg/K
  const sg = (T) => interp(T, 4) * 1000;

  /** Liquid water density [kg/m³] (good to ~1.5% up to 300 °C). */
  function rhoL(Tc) {
    const T = Math.max(0, Math.min(Tc, 350));
    return 1000.6 - 0.0128 * Math.pow(T, 1.76);
  }
  /** Liquid water dynamic viscosity [Pa·s] (Vogel equation). */
  function muL(Tc) {
    const T = Math.max(0, Math.min(Tc, 350));
    return 2.414e-5 * Math.pow(10, 247.8 / (T + 133.15));
  }

  /**
   * Flash a liquid of enthalpy h [J/kg] down to a separator at pressure P [Pa].
   * Returns steam mass fraction ("dryness"), separator temperature.
   */
  function flash(h, P) {
    const Ts = tsat(P);
    const x = (h - hf(Ts)) / (hg(Ts) - hf(Ts));
    return { x: Math.max(0, Math.min(1, x)), Ts };
  }

  /**
   * Specific work [J/kg] of saturated steam at Tin expanding to an exhaust at
   * Tout through a turbine of isentropic efficiency eta.
   */
  function turbineWork(Tin, Tout, eta) {
    const h1 = hg(Tin), s1 = sg(Tin);
    const x2 = (s1 - sf(Tout)) / (sg(Tout) - sf(Tout));
    const h2s = hf(Tout) + Math.min(1, x2) * (hg(Tout) - hf(Tout));
    return Math.max(0, eta * (h1 - h2s));
  }

  G.thermo = { psat, tsat, hf, hg, sf, sg, rhoL, muL, flash, turbineWork, CP: 4200 };
})();
