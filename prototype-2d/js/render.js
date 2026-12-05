/* ============================================================================
 * render.js — Draws the world: sky, surface, underground blocks, wells,
 * buildings, particles and the engineer. Pixel-art textures are generated
 * procedurally so the game needs no image files.
 * ==========================================================================*/
(function () {
  'use strict';
  const G = (window.GEO = window.GEO || {});
  const R = G.reservoir;
  const SKY = 12;   // sky rows above ground
  const TEX = 16;   // texture pixel size

  // ---- Procedural textures -------------------------------------------------
  const textures = {};
  function hexToRgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function makeTex(key, base, style, seed) {
    const c = document.createElement('canvas'); c.width = c.height = TEX;
    const x = c.getContext('2d');
    const r = R.rng(seed);
    const [br, bg, bb] = hexToRgb(base);
    for (let j = 0; j < TEX; j++) for (let i = 0; i < TEX; i++) {
      let v = (r() - 0.5) * 30;
      if (style === 'layered') v += Math.sin(j * 1.3 + r() * 0.6) * 10;
      if (style === 'speckle' && r() < 0.12) v += 45;
      if (style === 'crack' && (Math.abs(i - j + 3) < 1 || Math.abs(i + j - 20) < 1) && r() < 0.8) v -= 45;
      if (style === 'grain' && r() < 0.25) v -= 25;
      if (style === 'grass') v += j < 4 ? 0 : 0;
      x.fillStyle = `rgb(${clamp(br + v)},${clamp(bg + v)},${clamp(bb + v)})`;
      x.fillRect(i, j, 1, 1);
    }
    if (style === 'grass') {
      for (let i = 0; i < TEX; i++) { const h = 3 + Math.floor(r() * 3); for (let j = 0; j < h; j++) { const v = (r() - 0.5) * 30; x.fillStyle = `rgb(${clamp(92 + v)},${clamp(150 + v)},${clamp(64 + v)})`; x.fillRect(i, j, 1, 1); } }
    }
    textures[key] = c;
  }
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
  function initTextures() {
    const styles = ['grain', 'layered', 'speckle', 'crack', 'layered', 'crack', 'grain'];
    R.ROCKS.forEach((rk, k) => makeTex('rock' + k, rk.color, styles[k], 11 + k * 7));
    makeTex('unknown', '#4a4038', 'grain', 99);
    makeTex('grass', '#7a5c3e', 'grass', 5);
  }

  // ---- Colour maps -----------------------------------------------------------
  function ramp(stops) {
    const s = stops.map(([v, c]) => [v, hexToRgb(c)]);
    return (v) => {
      if (v <= s[0][0]) return s[0][1];
      for (let i = 1; i < s.length; i++) if (v <= s[i][0]) {
        const f = (v - s[i - 1][0]) / (s[i][0] - s[i - 1][0]);
        const a = s[i - 1][1], b = s[i][1];
        return [a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1]), a[2] + f * (b[2] - a[2])];
      }
      return s[s.length - 1][1];
    };
  }
  const CM = {
    temp: ramp([[0, '#0b0724'], [50, '#2d1160'], [100, '#6a1d6e'], [150, '#b5364f'], [200, '#e8612b'], [250, '#f9a51c'], [300, '#fde050'], [340, '#fffbd0']]),
    res: ramp([[0, '#b2182b'], [0.7, '#ef8a62'], [1.2, '#fddbc7'], [1.8, '#d1e5f0'], [2.3, '#67a9cf'], [3, '#2166ac']]), // log10 Ωm
    dp: ramp([[-30, '#2166ac'], [-10, '#67a9cf'], [-2, '#d1e5f0'], [0, '#e8e8e8'], [2, '#fddbc7'], [10, '#ef8a62'], [30, '#b2182b']]), // bar
    perm: ramp([[-17, '#1d1f2b'], [-15.5, '#2e4a6b'], [-14, '#2f8a8a'], [-13, '#7ccf6a'], [-12.4, '#f2f27a']]), // log10 m²
  };
  const rgb = (a, al) => `rgba(${a[0] | 0},${a[1] | 0},${a[2] | 0},${al == null ? 1 : al})`;

  // ---- Particles -------------------------------------------------------------
  const parts = [];
  function puff(wx, wy, big) {
    if (parts.length > 900) return;
    parts.push({ x: wx + (Math.random() - 0.5) * 0.3, y: wy, vx: (Math.random() - 0.3) * 0.25, vy: -(0.6 + Math.random() * 0.6) * (big ? 1.4 : 1), life: 1, s: big ? 0.5 : 0.25 });
  }

  // ---- Main draw -----------------------------------------------------------
  function draw(ctx, game, cam, dtReal) {
    const W = cam.W, H = cam.H;
    const ts = cam.ts;
    ctx.imageSmoothingEnabled = false;
    const sx = (wx) => (wx - cam.x) * ts + W / 2;
    const sy = (wy) => (wy - cam.y) * ts + H / 2;
    const m = game.res;
    const hod = (game.hour % 24) + (game.hourFrac || 0);

    // Sky with day/night
    const sun = Math.max(0, Math.sin(Math.PI * (hod - 6) / 13));
    const sky = ctx.createLinearGradient(0, sy(-SKY), 0, sy(0));
    const top = [20 + 90 * sun, 30 + 140 * sun, 60 + 170 * sun], bot = [40 + 170 * sun, 50 + 175 * sun, 80 + 160 * sun];
    sky.addColorStop(0, rgb(top)); sky.addColorStop(1, rgb(bot));
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, Math.max(0, sy(0)));
    // sun / moon
    const ang = Math.PI * (hod - 6) / 12;
    const cx = W / 2 - Math.cos(ang) * W * 0.4, cy = sy(-2) - Math.sin(ang) * ts * 9;
    ctx.fillStyle = sun > 0 ? '#fff3b0' : '#dfe6f0';
    ctx.fillRect(cx - ts * 0.8, cy - ts * 0.8, ts * 1.6, ts * 1.6);
    if (sun <= 0.05) { // stars
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      for (let i = 0; i < 60; i++) { const x = (i * 137.5 * 7) % W, y = ((i * 91) % 1000) / 1000 * Math.max(0, sy(-3)); ctx.fillRect(x, y, 2, 2); }
    }
    // distant volcano silhouettes (parallax)
    ctx.fillStyle = `rgba(${40 + 50 * sun},${50 + 60 * sun},${70 + 60 * sun},1)`;
    ctx.beginPath(); ctx.moveTo(0, sy(0));
    for (let i = 0; i <= 40; i++) {
      const wx = cam.x * 0.6 + (i / 40 - 0.5) * W / ts * 1.2;
      const hgt = 2.2 + 1.5 * Math.sin(wx * 0.11) + 1.2 * Math.sin(wx * 0.037 + 1) + (Math.abs(((wx % 60) + 60) % 60 - 30) < 6 ? 4 - Math.abs(((wx % 60) + 60) % 60 - 30) * 0.6 : 0);
      ctx.lineTo((i / 40) * W, sy(-hgt));
    }
    ctx.lineTo(W, sy(0)); ctx.closePath(); ctx.fill();

    // Underground
    const x0 = Math.max(0, Math.floor(cam.x - W / 2 / ts)), x1 = Math.min(R.NX - 1, Math.ceil(cam.x + W / 2 / ts));
    const z0 = Math.max(0, Math.floor(cam.y - H / 2 / ts)), z1 = Math.min(R.NZ - 1, Math.ceil(cam.y + H / 2 / ts));
    const view = game.view, xray = game.xray;
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const i = z * R.NX + x;
      const px = sx(x), py = sy(z), s = Math.ceil(ts) + 1;
      const knownRock = xray || m.knownRock[i] || z === 0;
      const tex = knownRock ? textures['rock' + m.rock[i]] : textures.unknown;
      ctx.drawImage(tex, px, py, s, s);
      let col = null, alpha = 0.82;
      if (view === 'temp' && (xray || m.knownT[i])) col = CM.temp(m.T[i]);
      else if (view === 'pressure' && (xray || m.knownT[i])) col = CM.dp((m.P[i] - m.Pns[i]) / 1e5);
      else if (view === 'res' && m.mt[i] >= 0) col = CM.res(Math.log10(m.mt[i]));
      else if (view === 'res' && xray && m.res) { col = CM.res(Math.log10(m.res[i])); alpha = 0.6; }
      else if (view === 'perm' && knownRock) col = CM.perm(Math.log10(m.kx[i]));
      if (col) { ctx.fillStyle = rgb(col, alpha); ctx.fillRect(px, py, s, s); }
      else if (view !== 'geology') { ctx.fillStyle = 'rgba(10,10,16,0.55)'; ctx.fillRect(px, py, s, s); }
      if (view === 'temp' && (xray || m.knownT[i]) && m.boil[i] && ts > 12) {
        ctx.fillStyle = 'rgba(255,255,255,0.65)';
        const t = performance.now() / 600 + x * 1.7 + z;
        ctx.fillRect(px + ts * (0.3 + 0.2 * Math.sin(t)), py + ts * (0.7 - ((t * 0.3) % 0.6)), ts * 0.12, ts * 0.12);
      }
    }
    // fluid-flow arrows (x-ray temperature view)
    if (xray && view === 'temp' && m._Fh && ts >= 14) {
      ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 1;
      for (let z = z0; z <= z1; z += 2) for (let x = x0; x <= x1; x += 2) {
        const i = z * R.NX + x;
        const fx = (m._Fh[i] + (x > 0 ? m._Fh[i - 1] : 0)) / 2;
        const fz = (m._Fv[i] + (z > 0 ? m._Fv[i - R.NX] : 0)) / 2;
        const mag = Math.hypot(fx, fz);
        if (mag < 0.15) continue;
        const L = Math.min(0.9, 0.25 + Math.log10(1 + mag) * 0.4) * ts;
        const ux = fx / mag, uz = fz / mag;
        const cxp = sx(x + 0.5), cyp = sy(z + 0.5);
        ctx.beginPath(); ctx.moveTo(cxp - ux * L / 2, cyp - uz * L / 2); ctx.lineTo(cxp + ux * L / 2, cyp + uz * L / 2);
        ctx.lineTo(cxp + ux * L / 2 - (ux * 0.3 - uz * 0.2) * L, cyp + uz * L / 2 - (uz * 0.3 + ux * 0.2) * L);
        ctx.stroke();
      }
    }
    // grass strip on the surface
    for (let x = x0; x <= x1; x++) {
      const t = game.tiles[x];
      ctx.drawImage(textures.grass, sx(x), sy(0), Math.ceil(ts) + 1, Math.ceil(ts * 0.3));
      void t;
    }

    // warm, steaming ground (hydrothermally altered, bleached soil)
    for (let x = x0; x <= x1; x++) {
      const T = m.topT[x];
      if (T < 55) continue;
      ctx.fillStyle = `rgba(230,220,190,${Math.min(0.6, (T - 55) / 60)})`;
      ctx.fillRect(sx(x), sy(0), Math.ceil(ts) + 1, ts * 0.3);
      if (Math.random() < dtReal * (T - 55) / 40) puff(x + Math.random(), -0.05, false);
    }
    // hot springs & fumaroles
    for (const sp of game.springs) {
      if (sp.x < x0 - 1 || sp.x > x1 + 1) continue;
      const px = sx(sp.x), py = sy(0);
      ctx.fillStyle = sp.boiling ? '#d8d0b8' : '#5fc6d8';
      ctx.fillRect(px + ts * 0.1, py - ts * 0.05, ts * 0.8, ts * 0.22);
      ctx.fillStyle = sp.boiling ? '#efe9d6' : '#9fe7f2';
      ctx.fillRect(px + ts * 0.25, py - ts * 0.02, ts * 0.4, ts * 0.08);
      if (Math.random() < dtReal * (2 + sp.flow * 0.6)) puff(sp.x + 0.5, -0.1, sp.boiling);
    }

    // wells
    for (let x = x0; x <= x1; x++) {
      const t = game.tiles[x];
      if (!t || !t.well) continue;
      const w = t;
      const bottom = w.status === 'drilling' ? Math.floor((w.bottom + 1) * w.progress) : w.bottom + 1;
      const px = sx(x + 0.5);
      let capBase = 0;
      for (let z = 0; z <= w.bottom; z++) if (m.rock[z * R.NX + x] === 1) capBase = z + 1;
      const wcol = w.type === 'prod' ? '#ffb347' : w.type === 'inj' ? '#5fb3ff' : '#e8e8e8';
      const wd = w.type === 'tg' ? Math.max(1, ts * 0.06) : Math.max(2, ts * 0.16);
      ctx.fillStyle = '#20242a'; ctx.fillRect(px - wd / 2 - 1, sy(0), wd + 2, bottom * ts);
      ctx.fillStyle = '#9aa1a8'; ctx.fillRect(px - wd / 2, sy(0), wd, Math.min(bottom, capBase) * ts); // casing
      for (let z = Math.min(bottom, capBase); z < bottom; z++) { // open hole / slotted liner
        ctx.fillStyle = wcol; ctx.fillRect(px - wd / 2, sy(z), wd, ts);
        ctx.fillStyle = '#20242a';
        for (let k = 0; k < 3; k++) ctx.fillRect(px - wd / 2, sy(z) + ts * (0.15 + k * 0.3), wd, Math.max(1, ts * 0.06));
      }
      if (w.status === 'ready' && w.type !== 'tg' && game.plantOut && game.plantOut.wells[w.id] && game.plantOut.wells[w.id].q > 0.5) {
        // animated flow dots
        const tt = performance.now() / 400;
        ctx.fillStyle = w.type === 'prod' ? '#fff2c0' : '#cfe9ff';
        for (let k = 0; k < bottom * 1.5; k++) {
          let f = (k / 1.5 + (w.type === 'prod' ? -tt : tt)) % bottom; if (f < 0) f += bottom;
          ctx.fillRect(px - wd * 0.2, sy(f), wd * 0.4, wd * 0.4);
        }
      }
    }

    // buildings
    for (let x = x0; x <= x1; x++) {
      const t = game.tiles[x];
      if (!t) continue;
      drawBuilding(ctx, t, sx(x), sy(0), ts, game, x, dtReal);
    }
    // placement ghost
    if (game.hover && game.hover.z < 0 && game.ghost) {
      const gx = game.hover.x;
      ctx.globalAlpha = 0.5;
      drawBuilding(ctx, { type: game.ghost, status: 'ready' }, sx(gx), sy(0), ts, game, gx, 0, true);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = game.ghostOk ? '#7CFC8A' : '#ff5a5a'; ctx.lineWidth = 2;
      const tall = (G.plant.B[game.ghost] || { tall: 1 }).tall;
      ctx.strokeRect(sx(gx) + 1, sy(-tall) + 1, ts - 2, ts * tall - 2);
    }

    // engineer avatar
    const ex = game.avatar.x;
    drawEngineer(ctx, sx(ex), sy(0), ts, game.avatar);

    // particles
    for (let k = parts.length - 1; k >= 0; k--) {
      const p = parts[k];
      p.x += p.vx * dtReal; p.y += p.vy * dtReal; p.life -= dtReal * 0.35; p.s += dtReal * 0.35;
      if (p.life <= 0) { parts.splice(k, 1); continue; }
      ctx.fillStyle = `rgba(240,244,248,${0.45 * p.life})`;
      const s = p.s * ts;
      ctx.fillRect(sx(p.x) - s / 2, sy(p.y) - s / 2, s, s);
    }

    // hover outline for cells
    if (game.hover && game.hover.z >= 0 && game.tool !== 'inspect-none') {
      ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 2;
      ctx.strokeRect(sx(game.hover.x), sy(game.hover.z), ts, ts);
    }
    if (game.selectedCell) {
      ctx.strokeStyle = '#ffe066'; ctx.lineWidth = 2;
      ctx.strokeRect(sx(game.selectedCell.x), sy(game.selectedCell.z), ts, ts);
    }
    // MT survey footprint preview
    if (game.tool === 'mt' && game.hover) {
      ctx.fillStyle = 'rgba(255,90,90,0.12)';
      ctx.fillRect(sx(game.hover.x - 4), sy(-1), ts * 9, ts * (R.NZ + 1));
    }
    // night tint over the surface world
    if (sun < 0.3) { ctx.fillStyle = `rgba(5,10,30,${(0.3 - sun) * 0.9})`; ctx.fillRect(0, 0, W, Math.max(0, sy(0))); }
    // depth scale
    ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(0, Math.max(0, sy(0)), 46, H);
    ctx.fillStyle = '#e8e8e8'; ctx.font = '11px system-ui, sans-serif';
    for (let z = 0; z <= R.NZ; z += 4) { const y = sy(z); if (y > 0 && y < H) { ctx.fillText((z * R.DZ) + ' m', 4, y + 4); ctx.fillRect(38, y, 8, 1); } }
  }

  function drawBuilding(ctx, t, px, gy, ts, game, x, dt, ghost) {
    const u = ts / 16; // one texture pixel
    const R2 = (a, b, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(px + a * u, gy - b * u - h * u, w * u, h * u); };
    const off = t.outage > 0;
    switch (t.type) {
      case 'office':
        R2(1, 0, 14, 10, '#d9d2c3'); R2(0, 10, 16, 3, '#8b3a2e'); R2(3, 2, 4, 5, '#5a7da8'); R2(9, 0, 4, 7, '#6b4b36'); break;
      case 'pipe':
        R2(2, 0, 2, 6, '#555c63'); R2(12, 0, 2, 6, '#555c63'); R2(0, 6, 16, 4, '#b8c0c8'); R2(0, 9, 16, 1, '#8a929a');
        R2(0, 11, 16, 1, '#2b2b2b'); break;
      case 'separator':
        R2(4, 0, 8, 2, '#555c63'); R2(5, 2, 6, 13, '#c0c7cf'); R2(5, 15, 6, 1, '#8a929a'); R2(6, 4, 1, 9, '#e6ebf0');
        R2(0, 6, 5, 3, '#b8c0c8'); R2(11, 8, 5, 3, '#b8c0c8'); break;
      case 'bpunit':
        R2(1, 0, 14, 12, off ? '#7d6a3a' : '#e0b04a'); R2(1, 12, 14, 2, '#8a6a2a'); R2(10, 14, 3, 14, '#9aa1a8'); R2(3, 3, 5, 4, '#2d3640');
        if (!off && !ghost && Math.random() < dt * 6) puff(x + 0.72, -1.9, true); break;
      case 'turbine':
        R2(0, 0, 16, 18, off ? '#7a3f33' : '#d0563b'); R2(0, 18, 16, 3, '#6b2a1f'); R2(2, 4, 3, 8, '#2d3640'); R2(6, 4, 3, 8, '#2d3640'); R2(10, 4, 3, 8, '#2d3640');
        R2(12, 21, 2, 6, '#9aa1a8'); break;
      case 'cooling':
        // hyperbolic natural-draught style tower
        for (let k = 0; k < 40; k++) { const w = 13 - Math.sin(k / 40 * Math.PI) * 5; R2(8 - w / 2, k, w, 1.05, k % 6 < 1 ? '#a6b0ba' : '#c8d0d8'); }
        if (!ghost && game.plantOut && game.plantOut.netMW > 0 && Math.random() < dt * 14) puff(x + 0.5, -2.6, true); break;
      case 'binary':
        R2(0, 0, 16, 12, off ? '#3e5e45' : '#5aa36a'); R2(0, 12, 16, 3, '#3b6e47'); R2(1, 15, 4, 2, '#2d3640'); R2(6, 15, 4, 2, '#2d3640'); R2(11, 15, 4, 2, '#2d3640');
        R2(2, 3, 12, 2, '#c8d0d8'); break;
      case 'direct':
        R2(0, 0, 16, 14, 'rgba(190,235,255,0.55)'); for (let k = 0; k <= 16; k += 4) R2(k, 0, 1, 14, '#e8eef2');
        R2(0, 14, 16, 2, '#e8eef2'); R2(2, 1, 12, 3, '#3f8f3a'); R2(3, 4, 2, 4, '#5cb34f'); R2(8, 4, 2, 5, '#5cb34f'); break;
      case 'substation':
        R2(1, 0, 6, 8, '#7a7fd0'); R2(9, 0, 6, 8, '#7a7fd0'); R2(2, 8, 1, 3, '#ccc'); R2(5, 8, 1, 3, '#ccc'); R2(11, 8, 1, 3, '#ccc');
        R2(7, 0, 2, 28, '#9aa1a8'); R2(3, 24, 10, 1, '#9aa1a8'); R2(4, 18, 8, 1, '#9aa1a8'); break;
      case 'prod': case 'inj': case 'tg': {
        if (t.status === 'drilling') {
          // drilling derrick
          for (let k = 0; k < 44; k++) { const w = 12 - k / 44 * 9; R2(8 - w / 2, k, 1, 1, '#c94d2b'); R2(8 + w / 2 - 1, k, 1, 1, '#c94d2b'); if (k % 6 === 0) R2(8 - w / 2, k, w, 1, '#c94d2b'); }
          R2(0, 0, 16, 3, '#555c63');
        } else if (t.type === 'tg') {
          R2(7, 0, 2, 4, '#e8e8e8'); R2(5, 4, 6, 1, '#e8e8e8');
        } else {
          R2(6, 0, 4, 3, '#555c63'); R2(7, 3, 2, 8, t.type === 'prod' ? '#e8a33d' : '#3d9be8'); R2(4, 6, 8, 2, '#d0d0d0'); R2(5, 11, 6, 2, '#d0d0d0');
          if (t.shut) R2(6, 13, 4, 2, '#ff5050');
        }
        break;
      }
    }
    if (off && !ghost) { ctx.fillStyle = '#ff5050'; ctx.font = `${Math.max(9, ts * 0.45)}px system-ui`; ctx.fillText('⚠', px + ts * 0.3, gy - ts * 1.2); }
  }

  function drawEngineer(ctx, px, gy, ts, av) {
    const u = ts / 16;
    const f = av.dir < 0 ? -1 : 1;
    const R2 = (a, b, w, h, c) => { ctx.fillStyle = c; const xx = f > 0 ? px + a * u : px - (a + w) * u; ctx.fillRect(xx, gy - (b + h) * u, w * u, h * u); };
    const step = av.walking ? Math.floor(performance.now() / 150) % 2 : 0;
    R2(-3, 0, 2, 6 + step, '#2e3a59'); R2(1, 0, 2, 6 + (1 - step), '#2e3a59');
    R2(-3, 6, 6, 8, '#ff8c1a'); R2(-3, 9, 6, 1, '#e8e8e8');
    R2(-2, 14, 4, 4, '#e0b48a'); R2(-3, 18, 6, 2, '#ffd400'); R2(-4, 18, 8, 1, '#ffd400');
  }

  G.render = { SKY, initTextures, draw, CM, puff };
})();
