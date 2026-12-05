/* ============================================================================
 * grid.js — A regional electricity market, simulated hour by hour.
 *
 * Demand follows daily and seasonal patterns. Solar depends on the sun and the
 * clouds, wind on passing weather systems, hydro on rain and snowmelt filling
 * the lakes. Generators are dispatched in "merit order" (cheapest first) and
 * the most expensive generator still needed sets the spot price — which is
 * what your geothermal plant gets paid.
 * ==========================================================================*/
(function () {
  'use strict';
  const G = (window.GEO = window.GEO || {});

  const SOURCES = [
    // order = categorical colour slot order (validated palette)
    { id: 'hydro', name: 'Hydro', color: '#338ced', cap: 600, co2: 6 },
    { id: 'geo', name: 'Geothermal (you)', color: '#e76624', cap: 0, co2: 0 },
    { id: 'wind', name: 'Wind', color: '#00a888', cap: 350, co2: 12 },
    { id: 'solar', name: 'Solar', color: '#d28e05', cap: 300, co2: 40 },
    { id: 'gas', name: 'Gas peakers', color: '#e24d8b', cap: 450, co2: 470 },
  ];

  function create(seed) {
    const r = G.reservoir.rng(seed * 7 + 3);
    return {
      r, hour: 0,
      wind: 0.4, cloud: 0.3, lake: 0.6, dryYear: 1,
      hist: [],    // last 168 hours: {d, hydro, geo, wind, solar, gas, short, price}
      days: [],    // last 400 days: daily energy (MWh) per source + avg price + co2
      dayAcc: null,
      totals: { geoMWh: 0, revenue: 0 },
    };
  }

  // hour → [dayOfYear, hourOfDay]
  const dayOf = (h) => Math.floor(h / 24);
  const hod = (h) => h % 24;

  function demand(h, r) {
    const d = (dayOf(h) % 365) / 365;
    const t = hod(h);
    const season = 1 + 0.14 * Math.cos(2 * Math.PI * (d - 0.5)); // peak mid-year (winter, southern hemisphere)
    const daily = 0.78 + 0.12 * Math.exp(-((t - 8.5) ** 2) / 4) + 0.2 * Math.exp(-((t - 18.5) ** 2) / 5) + (t > 6 && t < 22 ? 0.06 : 0);
    const weekend = (dayOf(h) % 7) >= 5 ? 0.92 : 1;
    return 720 * season * daily * weekend * (1 + (r() - 0.5) * 0.02);
  }

  function stepHour(g, geoMW, geoCO2t) {
    const r = g.r, h = g.hour;
    const doy = (dayOf(h) % 365) / 365;
    // weather: AR(1) processes
    g.wind += 0.08 * (0.38 - g.wind) + (r() - 0.5) * 0.16;
    g.wind = Math.max(0, Math.min(1.1, g.wind));
    if (hod(h) === 0) g.cloud = Math.max(0, Math.min(1, 0.6 * g.cloud + 0.4 * r() * (1 + 0.4 * Math.cos(2 * Math.PI * (doy - 0.5)))));
    if (dayOf(h) % 365 === 0 && hod(h) === 0) g.dryYear = 0.55 + r() * 0.8; // some years are dry!
    // solar: sun elevation — longer days mid-summer (Dec/Jan)
    const dayLen = 12 + 3 * Math.cos(2 * Math.PI * doy);
    const t = hod(h) + 0.5, rise = 12 - dayLen / 2, set = 12 + dayLen / 2;
    const sun = t > rise && t < set ? Math.sin(Math.PI * (t - rise) / dayLen) : 0;
    const solarCF = 0.8 * sun * (0.7 + 0.3 * Math.cos(2 * Math.PI * doy)) * (1 - 0.75 * g.cloud);
    // wind power curve (cubic between cut-in and rated)
    const v = g.wind;
    const windCF = v < 0.1 ? 0 : v > 0.6 ? (v > 1.05 ? 0 : 1) : ((v - 0.1) / 0.5) ** 2;
    // hydro: lake storage (fraction), inflows peak in spring (snowmelt)
    const inflow = 0.00085 * g.dryYear * (1 + 0.6 * Math.cos(2 * Math.PI * (doy - 0.8)));
    g.lake = Math.min(1, g.lake + inflow);

    const D = demand(h, r);
    let rem = D;
    const out = { d: D, geo: 0, solar: 0, wind: 0, hydro: 0, gas: 0, short: 0, price: 0 };
    const take = (k, avail, price) => { const v2 = Math.max(0, Math.min(rem, avail)); out[k] = v2; rem -= v2; if (v2 > 0) out.price = price; };
    // must-run / zero-marginal-cost first
    take('solar', 300 * solarCF, 0);
    take('wind', 350 * windCF, 2);
    take('geo', geoMW, 12);
    // hydro: water value rises as lakes empty
    // (operators save water when lakes are low: above the gas price, gas runs first)
    const waterValue = 35 + 400 * (1 - g.lake) ** 2;
    const hydroMax = Math.min(600, g.lake * 600 * 4);
    const gasFirst = waterValue > 190;
    if (gasFirst) take('gas', 450, 190);
    take('hydro', rem > 0 ? hydroMax : 0, waterValue);
    g.lake = Math.max(0, g.lake - out.hydro * 0.0000028);
    if (!gasFirst) take('gas', 450, 190);
    else if (out.hydro > 0) out.price = Math.max(out.price, waterValue);
    if (rem > 0.5) { out.short = rem; out.price = 3000; }
    if (out.price === 0 && D > 0) out.price = out.solar > 0 ? 0 : 2;
    // spill if supply > demand: geothermal still sold (base-load contracts)
    out.lake = g.lake; out.windCF = windCF; out.solarCF = solarCF;
    g.hist.push(out);
    if (g.hist.length > 24 * 14) g.hist.shift();

    // daily accumulation
    if (!g.dayAcc) g.dayAcc = { hydro: 0, geo: 0, wind: 0, solar: 0, gas: 0, short: 0, demand: 0, priceSum: 0, geoRev: 0, co2: 0, geoCap: 0, n: 0, geoCO2: 0 };
    const a = g.dayAcc;
    for (const k of ['hydro', 'geo', 'wind', 'solar', 'gas', 'short']) a[k] += out[k];
    a.demand += D; a.priceSum += out.price; a.n++;
    a.geoRev += out.geo * out.price;
    a.geoCap += state_geoCap(g);
    a.geoCO2 += geoCO2t;
    a.co2 += out.hydro * 6 + out.wind * 12 + out.solar * 40 + out.gas * 470 + geoCO2t * 1000; // kg
    g.totals.geoMWh += out.geo; g.totals.revenue += out.geo * out.price;
    g.hour++;
    if (g.hour % 24 === 0) {
      a.price = a.priceSum / a.n; a.day = dayOf(g.hour) - 1;
      g.days.push(a);
      if (g.days.length > 3700) g.days.shift();
      g.dayAcc = null;
    }
    return out;
  }
  // geothermal "nameplate" for capacity-factor bookkeeping is set by main.js
  function state_geoCap(g) { return g.geoNameplate || 0; }

  /** Capacity factors over the last n days. */
  function capacityFactors(g, n) {
    const ds = g.days.slice(-n);
    if (!ds.length) return null;
    const hours = ds.length * 24;
    const sum = (k) => ds.reduce((s, d) => s + d[k], 0);
    const geoCapH = ds.reduce((s, d) => s + d.geoCap, 0);
    return {
      hydro: sum('hydro') / (600 * hours), wind: sum('wind') / (350 * hours),
      solar: sum('solar') / (300 * hours), gas: sum('gas') / (450 * hours),
      geo: geoCapH > 0 ? sum('geo') / geoCapH : 0,
      price: ds.reduce((s, d) => s + d.price, 0) / ds.length,
      co2: ds.reduce((s, d) => s + d.co2, 0) / Math.max(1, sum('demand') - sum('short')), // kg/MWh = g/kWh
      geoCO2: sum('geo') > 0 ? ds.reduce((s, d) => s + d.geoCO2, 0) * 1000 / sum('geo') : 0,
      short: sum('short'), days: ds.length,
    };
  }

  G.grid = { SOURCES, create, stepHour, capacityFactors, dayOf, hod };
})();
