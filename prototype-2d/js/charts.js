/* ============================================================================
 * charts.js — Tiny dependency-free canvas charts with hover tooltips.
 * Line, stacked area and horizontal bar charts. Thin marks, recessive grid,
 * legends for multi-series, crosshair + tooltip on hover.
 * ==========================================================================*/
(function () {
  'use strict';
  const G = (window.GEO = window.GEO || {});
  const INK = '#e6edf3', INK2 = '#9aa4b0', GRID = '#2a313a', AXIS = '#46505c', SURF = '#161b22';

  function setup(canvas, h) {
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth || canvas.parentElement.clientWidth || 400;
    h = h || canvas.clientHeight || 180;
    canvas.width = w * dpr; canvas.height = h * dpr; canvas.style.height = h + 'px';
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h };
  }
  function niceTicks(min, max, n) {
    const span = max - min || 1, step0 = span / n, mag = Math.pow(10, Math.floor(Math.log10(step0)));
    const step = [1, 2, 2.5, 5, 10].map((s) => s * mag).find((s) => span / s <= n) || mag * 10;
    const out = []; for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(+v.toFixed(10));
    return out;
  }
  const fmt = (v) => (Math.abs(v) >= 1000 ? (v / 1000).toFixed(1) + 'k' : Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2));

  function tooltip(canvas) {
    let tip = canvas.parentElement.querySelector('.chart-tip');
    if (!tip) { tip = document.createElement('div'); tip.className = 'chart-tip'; canvas.parentElement.style.position = 'relative'; canvas.parentElement.appendChild(tip); }
    return tip;
  }

  function frame(ctx, w, h, pad, xs, ys, xfmt, yfmt, ylabel) {
    ctx.fillStyle = SURF; ctx.fillRect(0, 0, w, h);
    ctx.font = '11px system-ui, sans-serif'; ctx.textBaseline = 'middle';
    for (const t of ys.ticks) {
      const y = ys.map(t);
      ctx.fillStyle = GRID; ctx.fillRect(pad.l, Math.round(y), w - pad.l - pad.r, 1);
      ctx.fillStyle = INK2; ctx.textAlign = 'right'; ctx.fillText(yfmt(t), pad.l - 6, y);
    }
    ctx.fillStyle = AXIS; ctx.fillRect(pad.l, h - pad.b, w - pad.l - pad.r, 1);
    ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillStyle = INK2;
    for (const t of xs.ticks) ctx.fillText(xfmt(t), xs.map(t), h - pad.b + 5);
    if (ylabel) { ctx.save(); ctx.translate(11, (h - pad.b + pad.t) / 2); ctx.rotate(-Math.PI / 2); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(ylabel, 0, 0); ctx.restore(); }
  }

  function scales(w, h, pad, xmin, xmax, ymin, ymax, nx) {
    const xs = { map: (v) => pad.l + ((v - xmin) / (xmax - xmin || 1)) * (w - pad.l - pad.r), inv: (px) => xmin + ((px - pad.l) / (w - pad.l - pad.r)) * (xmax - xmin), ticks: niceTicks(xmin, xmax, nx || 6) };
    const yt = niceTicks(ymin, ymax, 4);
    const ymx = Math.max(ymax, yt[yt.length - 1] || ymax);
    const ys = { map: (v) => h - pad.b - ((v - ymin) / (ymx - ymin || 1)) * (h - pad.t - pad.b), ticks: yt };
    return { xs, ys };
  }

  /** series: [{name, color, data:[[x,y],...]}] */
  function line(canvas, series, o) {
    o = o || {};
    const { ctx, w, h } = setup(canvas, o.height);
    const pad = { l: 46, r: 14, t: 10, b: 24 };
    let xmin = Infinity, xmax = -Infinity, ymin = o.yMin != null ? o.yMin : Infinity, ymax = -Infinity;
    for (const s of series) for (const [x, y] of s.data) { xmin = Math.min(xmin, x); xmax = Math.max(xmax, x); if (o.yMin == null) ymin = Math.min(ymin, y); ymax = Math.max(ymax, y); }
    if (!isFinite(xmin)) { ctx.fillStyle = SURF; ctx.fillRect(0, 0, w, h); ctx.fillStyle = INK2; ctx.font = '12px system-ui'; ctx.textAlign = 'center'; ctx.fillText(o.empty || 'No data yet', w / 2, h / 2); return; }
    if (o.yMax != null) ymax = Math.max(ymax, o.yMax);
    if (ymax === ymin) { ymax += 1; ymin -= o.yMin != null ? 0 : 1; }
    const { xs, ys } = scales(w, h, pad, xmin, xmax, ymin, ymax, o.nx);
    const xf = o.xfmt || fmt, yf = o.yfmt || fmt;
    const draw = (hx) => {
      frame(ctx, w, h, pad, xs, ys, xf, yf, o.ylabel);
      for (const s of series) {
        ctx.strokeStyle = s.color; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.setLineDash(s.dash || []);
        ctx.beginPath();
        s.data.forEach(([x, y], k) => (k ? ctx.lineTo(xs.map(x), ys.map(y)) : ctx.moveTo(xs.map(x), ys.map(y))));
        ctx.stroke(); ctx.setLineDash([]);
        if (s.data.length === 1) { ctx.fillStyle = s.color; ctx.beginPath(); ctx.arc(xs.map(s.data[0][0]), ys.map(s.data[0][1]), 4, 0, 7); ctx.fill(); }
      }
      if (o.markers) for (const mk of o.markers) {
        ctx.fillStyle = mk.color; ctx.strokeStyle = SURF; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(xs.map(mk.x), ys.map(mk.y), 5, 0, 7); ctx.fill(); ctx.stroke();
      }
      if (hx != null) {
        const xv = xs.inv(hx);
        ctx.fillStyle = 'rgba(230,237,243,0.35)'; ctx.fillRect(Math.round(hx), pad.t, 1, h - pad.t - pad.b);
        const rows = [];
        for (const s of series) {
          if (!s.data.length) continue;
          let best = s.data[0];
          for (const p of s.data) if (Math.abs(p[0] - xv) < Math.abs(best[0] - xv)) best = p;
          ctx.fillStyle = s.color; ctx.strokeStyle = SURF; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(xs.map(best[0]), ys.map(best[1]), 4, 0, 7); ctx.fill(); ctx.stroke();
          rows.push(`<div><i style="background:${s.color}"></i>${s.name}: <b>${yf(best[1])}${o.unit || ''}</b></div>`);
          if (!rows.x) rows.x = best[0];
        }
        const tip = tooltip(canvas);
        tip.innerHTML = `<div class="tt-h">${(o.xlabel || '')} ${xf(rows.x)}</div>` + rows.join('');
        tip.style.display = 'block';
        tip.style.left = Math.min(hx + 12, w - 170) + 'px'; tip.style.top = '8px';
      }
    };
    draw(null);
    canvas.onmousemove = (e) => { const r = canvas.getBoundingClientRect(); const x = e.clientX - r.left; if (x >= pad.l && x <= w - pad.r) draw(x); };
    canvas.onmouseleave = () => { draw(null); tooltip(canvas).style.display = 'none'; };
    legend(canvas, series, o);
  }

  function legend(canvas, series, o) {
    let lg = canvas.parentElement.querySelector('.chart-legend');
    if (series.length < 2 || o.noLegend) { if (lg) lg.remove(); return; }
    if (!lg) { lg = document.createElement('div'); lg.className = 'chart-legend'; canvas.parentElement.insertBefore(lg, canvas); }
    lg.innerHTML = series.map((s) => `<span><i style="background:${s.color}"></i>${s.name}</span>`).join('');
  }

  /** Stacked area. keys: [{id,name,color}], rows: [{x, [id]: v}] */
  function stacked(canvas, keys, rows, o) {
    o = o || {};
    const { ctx, w, h } = setup(canvas, o.height);
    const pad = { l: 46, r: 14, t: 10, b: 24 };
    if (!rows.length) { ctx.fillStyle = SURF; ctx.fillRect(0, 0, w, h); return; }
    const tot = rows.map((r) => keys.reduce((s, k) => s + (r[k.id] || 0), 0));
    const ymax = Math.max(...tot, o.yMax || 0);
    const { xs, ys } = scales(w, h, pad, rows[0].x, rows[rows.length - 1].x, 0, ymax, o.nx);
    const xf = o.xfmt || fmt;
    const draw = (hx) => {
      frame(ctx, w, h, pad, xs, ys, xf, fmt, o.ylabel);
      const base = rows.map(() => 0);
      for (const k of keys) {
        ctx.beginPath();
        rows.forEach((r, j) => { const y = ys.map(base[j] + (r[k.id] || 0)); j ? ctx.lineTo(xs.map(r.x), y) : ctx.moveTo(xs.map(r.x), y); });
        for (let j = rows.length - 1; j >= 0; j--) ctx.lineTo(xs.map(rows[j].x), ys.map(base[j]));
        ctx.closePath(); ctx.fillStyle = k.color; ctx.fill();
        // 2px surface gap between stacked fills
        ctx.strokeStyle = SURF; ctx.lineWidth = 1.5; ctx.beginPath();
        rows.forEach((r, j) => { const y = ys.map(base[j] + (r[k.id] || 0)); j ? ctx.lineTo(xs.map(r.x), y) : ctx.moveTo(xs.map(r.x), y); });
        ctx.stroke();
        rows.forEach((r, j) => (base[j] += r[k.id] || 0));
      }
      if (o.line) {
        ctx.strokeStyle = INK; ctx.setLineDash([4, 3]); ctx.lineWidth = 1.5; ctx.beginPath();
        rows.forEach((r, j) => (j ? ctx.lineTo(xs.map(r.x), ys.map(r[o.line.id])) : ctx.moveTo(xs.map(r.x), ys.map(r[o.line.id]))));
        ctx.stroke(); ctx.setLineDash([]);
      }
      if (hx != null) {
        const xv = xs.inv(hx);
        let j = 0; rows.forEach((r, k) => { if (Math.abs(r.x - xv) < Math.abs(rows[j].x - xv)) j = k; });
        ctx.fillStyle = 'rgba(230,237,243,0.45)'; ctx.fillRect(Math.round(xs.map(rows[j].x)), pad.t, 1, h - pad.t - pad.b);
        const tip = tooltip(canvas);
        tip.innerHTML = `<div class="tt-h">${o.xlabel || ''} ${xf(rows[j].x)}</div>` +
          keys.slice().reverse().map((k) => `<div><i style="background:${k.color}"></i>${k.name}: <b>${(rows[j][k.id] || 0).toFixed(0)} ${o.unit || ''}</b></div>`).join('') +
          (o.line ? `<div>${o.line.name}: <b>${rows[j][o.line.id].toFixed(0)} ${o.unit || ''}</b></div>` : '');
        tip.style.display = 'block'; tip.style.left = Math.min(hx + 12, w - 190) + 'px'; tip.style.top = '8px';
      }
    };
    draw(null);
    canvas.onmousemove = (e) => { const r = canvas.getBoundingClientRect(); const x = e.clientX - r.left; if (x >= pad.l && x <= w - pad.r) draw(x); };
    canvas.onmouseleave = () => { draw(null); tooltip(canvas).style.display = 'none'; };
    legend(canvas, keys, o);
  }

  /** Horizontal bars: items [{name, value, color, label}] */
  function bars(canvas, items, o) {
    o = o || {};
    const rowH = 26;
    const { ctx, w, h } = setup(canvas, items.length * rowH + 22);
    const pad = { l: 128, r: 60, t: 4, b: 18 };
    const max = o.max || Math.max(...items.map((i) => i.value), 1e-9);
    const X = (v) => pad.l + (v / max) * (w - pad.l - pad.r);
    const draw = (hi) => {
      ctx.fillStyle = SURF; ctx.fillRect(0, 0, w, h);
      ctx.font = '12px system-ui, sans-serif'; ctx.textBaseline = 'middle';
      for (const t of niceTicks(0, max, 4)) { ctx.fillStyle = GRID; ctx.fillRect(Math.round(X(t)), pad.t, 1, h - pad.t - pad.b); ctx.fillStyle = INK2; ctx.textAlign = 'center'; ctx.fillText((o.tfmt || fmt)(t), X(t), h - 8); }
      items.forEach((it, k) => {
        const y = pad.t + k * rowH + 4, bh = rowH - 10;
        ctx.fillStyle = INK; ctx.textAlign = 'right'; ctx.fillText(it.name, pad.l - 8, y + bh / 2);
        ctx.fillStyle = it.color; ctx.globalAlpha = hi == null || hi === k ? 1 : 0.55;
        const bw = Math.max(2, X(it.value) - pad.l);
        ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(pad.l + bw - 4, y); ctx.quadraticCurveTo(pad.l + bw, y, pad.l + bw, y + 4);
        ctx.lineTo(pad.l + bw, y + bh - 4); ctx.quadraticCurveTo(pad.l + bw, y + bh, pad.l + bw - 4, y + bh); ctx.lineTo(pad.l, y + bh); ctx.closePath(); ctx.fill();
        ctx.globalAlpha = 1;
        ctx.fillStyle = INK; ctx.textAlign = 'left'; ctx.fillText(it.label, pad.l + bw + 6, y + bh / 2);
      });
    };
    draw(null);
    canvas.onmousemove = (e) => {
      const r = canvas.getBoundingClientRect(); const k = Math.floor((e.clientY - r.top - pad.t) / rowH);
      if (k >= 0 && k < items.length) {
        draw(k);
        const tip = tooltip(canvas); tip.style.display = 'block';
        tip.innerHTML = `<div class="tt-h">${items[k].name}</div><div><b>${items[k].label}</b></div>${items[k].note ? `<div>${items[k].note}</div>` : ''}`;
        tip.style.left = Math.min(e.clientX - r.left + 12, w - 200) + 'px'; tip.style.top = (pad.t + k * rowH + 24) + 'px';
      }
    };
    canvas.onmouseleave = () => { draw(null); tooltip(canvas).style.display = 'none'; };
  }

  G.charts = { line, stacked, bars };
})();
