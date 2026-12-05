/* ============================================================================
 * sensors.js — How engineers "see" underground, and how they turn sparse
 * measurements into a 3-D picture (an interpreted / conceptual model).
 *
 *  • MT stations       → resistivity soundings (blurry with depth)
 *  • TG holes & wells  → temperature/pressure logs + rock cuttings
 *  • Monitoring wells  → continuous pressure & temperature over time
 *  • Spring chemistry  → geothermometers estimate deep reservoir temperature
 *  • Microseismic      → tiny earthquakes outline permeable fractures/faults
 * ==========================================================================*/
(function () {
  'use strict';
  const G = window.GEO;
  const R = G.reservoir;

  /** Silica & Na/K geothermometers for a spring at column c. */
  function geochem(m, x0, y0, rand) {
    // the water last equilibrated in the hottest permeable rock feeding this outflow
    const vals = [];
    for (let z = 4; z < 16; z++) for (let y = 0; y < R.NY; y++) for (let x = 0; x < R.NX; x++) {
      if (Math.hypot(x - x0, y - y0) > 14) continue;
      const i = R.idx(x, y, z);
      if (m.rock[i] >= 2 && m.rock[i] !== 4) vals.push(m.Tns[i]);
    }
    vals.sort((a, b) => b - a);
    const top = vals.slice(0, Math.max(3, Math.floor(vals.length * 0.04)));
    const Tres = top.reduce((s, v) => s + v, 0) / top.length;
    const silica = Tres - 8 + (rand() - 0.5) * 20;     // quartz geothermometer (re-equilibrates a bit on the way up)
    const nak = Tres + 6 + (rand() - 0.5) * 24;        // Na/K (slower to re-equilibrate, reflects deeper conditions)
    // silica concentration (mg/kg) consistent with the quartz geothermometer (Fournier 1977)
    const sio2 = Math.pow(10, 5.19 - 1309 / (silica + 273.15));
    return { silica, nak, sio2, chloride: 900 + Tres * 2 + rand() * 200 };
  }

  /** Microseismic array: records events where fluid moves through fractures. */
  function microseismic(m, x0, y0, rand) {
    const events = [];
    for (let z = 3; z < R.NZ; z++) for (let y = 0; y < R.NY; y++) for (let x = 0; x < R.NX; x++) {
      if (Math.hypot(x - x0, y - y0) > 7) continue;
      const i = R.idx(x, y, z);
      const frac = m.rock[i] === 5 ? 1 : m.rock[i] === 3 ? 0.25 : 0;
      if (frac && rand() < frac * 0.6) {
        events.push({ x: x + rand(), y: y + rand(), z: z + rand(), mag: -1 + rand() * 2 });
        m.knownRock[i] = 1;
      }
    }
    m.quakes = (m.quakes || []).concat(events);
    return events.length;
  }

  // ---- Interpretation: inverse-distance weighting of measured cells ---------
  // This mimics how a geoscientist builds a first conceptual model: values are
  // known only where you measured; elsewhere they are estimated from the
  // nearest data. Vertical distance counts more than horizontal (layers!).
  function interpret(m, prop) {
    const out = new Float32Array(m.N).fill(NaN);
    const has = (i) => (prop === 'res' ? m.mt[i] >= 0 : prop === 'rock' || prop === 'perm' ? m.knownRock[i] : m.knownT[i]);
    const val = (i) => (prop === 'temp' ? m.T[i] : prop === 'pressure' ? (m.P[i] - m.Pns[i]) / 1e5 : prop === 'res' ? Math.log10(m.mt[i]) : prop === 'perm' ? Math.log10(m.kx[i]) : m.rock[i]);
    const samples = [];
    for (let z = 0; z < R.NZ; z++) samples.push([]);
    for (let i = 0; i < m.N; i++) if (has(i)) {
      const x = i % R.NX, y = ((i / R.NX) | 0) % R.NY, z = (i / R.NXY) | 0;
      samples[z].push([x, y, val(i)]);
    }
    for (let z = 0; z < R.NZ; z++) {
      const S = [];
      for (let dz = -1; dz <= 1; dz++) if (samples[z + dz]) for (const s of samples[z + dz]) S.push([s[0], s[1], s[2], dz]);
      if (!S.length) continue;
      for (let y = 0; y < R.NY; y++) for (let x = 0; x < R.NX; x++) {
        let sw = 0, sv = 0, best = Infinity, bestV = 0;
        for (const s of S) {
          const d2 = (s[0] - x) ** 2 + (s[1] - y) ** 2 + 16 * s[3] * s[3];
          if (d2 < best) { best = d2; bestV = s[2]; }
          const w = 1 / (d2 + 0.25) ** 1.5;
          sw += w; sv += w * s[2];
        }
        if (best > 64) continue; // too far from any data: leave unknown (> ~1.6 km)
        out[R.idx(x, y, z)] = prop === 'rock' ? bestV : sv / sw;
      }
    }
    return out;
  }

  G.sensors = { geochem, microseismic, interpret };
})();
