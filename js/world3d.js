/* ============================================================================
 * world3d.js — The 3-D world, rendered with Three.js.
 *
 * Units are metres in a COMPRESSED map: each 200 m model column is a 10 m tile,
 * so the 6.4 km concession is a 320 m walkable area (20× compression). The
 * underground (survey view only) uses the same 20× compression vertically, so
 * shapes keep their true proportions: one 100 m model layer = 5 m.
 *
 * Two perspectives:
 *   'fp'     — first person: walk the field, a tablet in your hand.
 *   'survey' — overhead tycoon-style camera; can cut away the ground (U).
 * ==========================================================================*/
(function () {
  'use strict';
  const G = window.GEO, R = G.reservoir;
  const NX = R.NX, NY = R.NY, NZ = R.NZ;
  const S = 10, VZ = 5;                    // world metres per tile / per model layer
  const W = NX * S, H = NY * S;            // concession size (320 m)
  const EXT = 320;                         // terrain beyond the concession on each side
  const EYE = 1.7;
  let renderer, scene, camera, sun, hemi, sky;
  let terrain, water, vegGroup, frame, depthLabels, buildGroup, wellGroup, sliceGroup, quakePts, hoverBox, ghost, avatar, steam, poolGroup, fence, volcano;
  const slices = {};
  const W3 = { S, VZ, mode: 'fp' };
  const cam = { tx: W / 2, ty: 0, tz: H / 2, dist: 330, yaw: 0.7, pitch: 0.75, tyTarget: 0 };
  const player = { x: 30, z: 30, y: 0, vy: 0, yaw: Math.PI * 0.75, pitch: -0.08, onGround: true };
  W3.cam = cam; W3.player = player;

  // ---- colour maps -------------------------------------------------------------
  function hexRgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function ramp(stops) {
    const s = stops.map(([v, c]) => [v, hexRgb(c)]);
    return (v) => {
      if (v <= s[0][0]) return s[0][1];
      for (let i = 1; i < s.length; i++) if (v <= s[i][0]) {
        const f = (v - s[i - 1][0]) / (s[i][0] - s[i - 1][0]), a = s[i - 1][1], b = s[i][1];
        return [a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1]), a[2] + f * (b[2] - a[2])];
      }
      return s[s.length - 1][1];
    };
  }
  const CM = {
    temp: ramp([[0, '#0b0724'], [50, '#2d1160'], [100, '#6a1d6e'], [150, '#b5364f'], [200, '#e8612b'], [250, '#f9a51c'], [300, '#fde050'], [340, '#fffbd0']]),
    res: ramp([[0, '#b2182b'], [0.7, '#ef8a62'], [1.2, '#fddbc7'], [1.8, '#d1e5f0'], [2.3, '#67a9cf'], [3, '#2166ac']]),
    pressure: ramp([[-30, '#2166ac'], [-10, '#67a9cf'], [-2, '#d1e5f0'], [0, '#e8e8e8'], [2, '#fddbc7'], [10, '#ef8a62'], [30, '#b2182b']]),
    perm: ramp([[-17, '#1d1f2b'], [-15.5, '#2e4a6b'], [-14, '#2f8a8a'], [-13, '#7ccf6a'], [-12.4, '#f2f27a']]),
    rock: (v) => hexRgb(R.ROCKS[Math.round(v)] ? R.ROCKS[Math.round(v)].color : '#000000'),
  };
  W3.CM = CM;

  // ---- noise ---------------------------------------------------------------------
  let nSeed = 1;
  function hash(i, j) {
    let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(nSeed, 2246822519);
    h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
    return (h & 0xffff) / 65535;
  }
  function vnoise(x, y) {
    const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  function fbm(x, y, oct) {
    let s = 0, a = 0.5, f = 1;
    for (let k = 0; k < (oct || 4); k++) { s += (vnoise(x * f, y * f) - 0.5) * a; f *= 2.03; a *= 0.5; }
    return s * 2; // ~[-1, 1]
  }
  const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

  // ---- terrain height ------------------------------------------------------------------
  let pools = [];
  const LAKE = { x: -170, z: 150, r: 150, level: -3 };
  function baseHeight(x, z) {
    const dx = Math.max(-x, 0, x - W), dz = Math.max(-z, 0, z - H), d = Math.hypot(dx, dz);
    let h = fbm(x / 120, z / 120, 4) * 3.2 + fbm(x / 28 + 9, z / 28, 3) * 0.5;
    h += smooth(0, 170, d) * (22 + (fbm(x / 170 + 5, z / 170 - 3, 4) + 0.4) * 55);
    const dl = Math.hypot(x - LAKE.x, z - LAKE.z) / LAKE.r;
    if (dl < 1.25) { const k = smooth(1.25, 0.55, dl); h = h * (1 - k) + (LAKE.level - 4) * k; }
    return h;
  }
  function heightAt(x, z) {
    let h = baseHeight(x, z);
    for (const p of pools) {
      const d = Math.hypot(x - p.x, z - p.z);
      if (d < p.r * 1.7) h -= p.depth * smooth(p.r * 1.7, p.r * 0.9, d); // flat-bottomed pool
    }
    return h;
  }
  W3.heightAt = heightAt;
  const tileY = (x, y) => baseHeight((x + 0.5) * S, (y + 0.5) * S);

  // ---- textures --------------------------------------------------------------------
  function detailTex() {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const x = c.getContext('2d'), img = x.createImageData(256, 256);
    for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) {
      const v = 205 + (Math.random() - 0.5) * 50 + (vnoise(i / 9, j / 9) - 0.5) * 60;
      const o = (j * 256 + i) * 4; img.data[o] = img.data[o + 1] = img.data[o + 2] = v; img.data[o + 3] = 255;
    }
    x.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    return t;
  }
  function puffTex() {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.5, 'rgba(255,255,255,0.5)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }
  function textSprite(txt, color) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 64;
    const x = c.getContext('2d');
    x.font = 'bold 34px system-ui, sans-serif'; x.fillStyle = color || '#e6edf3'; x.textBaseline = 'middle';
    x.fillText(txt, 8, 32);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true }));
    sp.scale.set(64, 16, 1); sp.renderOrder = 20;
    return sp;
  }

  // ---- init --------------------------------------------------------------------
  W3.init = function (canvas) {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio || 1));
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0xbcd3e6, 220, 1500);
    camera = new THREE.PerspectiveCamera(70, 1, 0.05, 6000);
    scene.add(camera);
    hemi = new THREE.HemisphereLight(0xdfefff, 0x5d5140, 0.7); scene.add(hemi);
    sun = new THREE.DirectionalLight(0xfff3dd, 0.9);
    sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -260, right: 260, top: 260, bottom: -260, near: 10, far: 1600 });
    sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.6;
    scene.add(sun); scene.add(sun.target); sun.target.position.set(W / 2, 0, H / 2);
    // sky dome
    sky = new THREE.Mesh(new THREE.SphereGeometry(5000, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color(0x3d7cc9) }, hor: { value: new THREE.Color(0xcfe2ee) }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunCol: { value: new THREE.Color(0xfff2c0) } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 top; uniform vec3 hor; uniform vec3 sunDir; uniform vec3 sunCol; varying vec3 vP; void main(){ float h = max(vP.y, 0.0); vec3 c = mix(hor, top, pow(h, 0.55)); if (vP.y < 0.0) c = hor; float s = max(dot(vP, normalize(sunDir)), 0.0); c += sunCol * (pow(s, 900.0) * 2.0 + pow(s, 12.0) * 0.18); gl_FragColor = vec4(c, 1.0); }',
    }));
    sky.renderOrder = -10; scene.add(sky);
    W3.detail = detailTex();
    W3.puff = puffTex();
    buildGroup = new THREE.Group(); scene.add(buildGroup);
    wellGroup = new THREE.Group(); wellGroup.visible = false; scene.add(wellGroup);
    wpGroup = new THREE.Group(); scene.add(wpGroup);
    poolGroup = new THREE.Group(); scene.add(poolGroup);
    W3.springGroup = poolGroup;
    sliceGroup = new THREE.Group(); sliceGroup.visible = false; scene.add(sliceGroup);
    makeSlices();
    frame = new THREE.Group(); frame.visible = false; scene.add(frame);
    const box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(W, NZ * VZ, H)), new THREE.LineBasicMaterial({ color: 0x8899aa }));
    box.position.set(W / 2, -NZ * VZ / 2, H / 2); frame.add(box);
    // depth rings & labels every 500 m: so you can always read depth off the model
    for (let d = 0; d <= 2400; d += 200) {
      const y = -d / 20, major = d % 400 === 0;
      const pts = [[0, y, 0], [W, y, 0], [W, y, H], [0, y, H], [0, y, 0]].map((p) => new THREE.Vector3(...p));
      const ln = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: major ? 0x9fb0c2 : 0x5a6878, transparent: true, opacity: major ? 0.8 : 0.45 }));
      frame.add(ln);
      if (major) {
        for (const [px, pz] of [[-30, -4], [W + 34, H + 4], [W + 34, -4]]) { const sp = textSprite(d + ' m'); sp.position.set(px, y, pz); frame.add(sp); }
      }
    }
    for (const [txt, px, pz] of [['N ↑', W / 2, -18], ['E →', W + 26, H / 2]]) { const sp = textSprite(txt, '#ffd27a'); sp.position.set(px, 4, pz); frame.add(sp); }
    quakePts = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ color: 0xffd166, size: 2.2 }));
    quakePts.visible = false; scene.add(quakePts);
    hoverBox = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true }));
    hoverBox.renderOrder = 15; hoverBox.visible = false; scene.add(hoverBox);
    W3.selBox = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color: 0xffe066, depthTest: false, transparent: true }));
    W3.selBox.renderOrder = 15; W3.selBox.visible = false; scene.add(W3.selBox);
    W3.drillLine = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1, 1.2), new THREE.MeshBasicMaterial({ color: 0x7CFC8A, transparent: true, opacity: 0.7 }));
    W3.drillLine.visible = false; scene.add(W3.drillLine);
    avatar = makeEngineer(); avatar.scale.setScalar(5); scene.add(avatar);
    steam = makeSteam(); scene.add(steam.points);
    makeDevice();
  };

  // ---- terrain, water, vegetation (per field) -----------------------------------------
  W3.buildTerrain = function (game) {
    nSeed = (game.seed || 1) * 7919 + 13;
    const m = game.res;
    pools = game.springs.map((s) => ({ x: (s.c % NX + 0.5) * S, z: (((s.c / NX) | 0) + 0.5) * S, r: 3 + Math.min(2.5, s.flow * 0.25), depth: 2.2 }));
    for (const o of [terrain, water, vegGroup, fence, volcano]) if (o) { scene.remove(o); o.traverse && o.traverse((c) => c.geometry && c.geometry.dispose()); }
    const SEG = 320, size = W + 2 * EXT;
    const geo = new THREE.PlaneGeometry(size, size, SEG, SEG);
    geo.rotateX(-Math.PI / 2);
    geo.translate(W / 2, 0, H / 2);
    const pos = geo.attributes.position, n = pos.count;
    for (let k = 0; k < n; k++) pos.setY(k, heightAt(pos.getX(k), pos.getZ(k)));
    geo.computeVertexNormals();
    const nor = geo.attributes.normal, col = new Float32Array(n * 3);
    const C = (h) => hexRgb(h).map((v) => v / 255);
    const grass = C('#55833a'), grass2 = C('#6c9142'), tuss = C('#a89458'), rock = C('#7b7469'), sand = C('#c8b88e'), bleach = C('#ddd4bd'), ochre = C('#b98a4e'), sinter = C('#efeadf'), mud = C('#8c7f73');
    // warm ground from the model's near-surface temperature
    const warm = (x, z) => {
      const fx = x / S - 0.5, fz = z / S - 0.5, i = Math.floor(fx), j = Math.floor(fz);
      if (i < 0 || j < 0 || i >= NX - 1 || j >= NY - 1) return 0;
      const a = fx - i, b = fz - j, T = (ii, jj) => m.topT[jj * NX + ii];
      return (T(i, j) * (1 - a) + T(i + 1, j) * a) * (1 - b) + (T(i, j + 1) * (1 - a) + T(i + 1, j + 1) * a) * b;
    };
    for (let k = 0; k < n; k++) {
      const x = pos.getX(k), z = pos.getZ(k), y = pos.getY(k), slope = 1 - nor.getY(k);
      let c = fbm(x / 40, z / 40, 3) > 0.05 ? grass2 : grass;
      const tm = 0.55 * smooth(0.2, 0.6, fbm(x / 70 + 3, z / 70 + 8, 3));
      c = c.map((v, q) => v * (1 - tm) + tuss[q] * tm);
      const jitter = 1 + (vnoise(x / 3, z / 3) - 0.5) * 0.18;
      c = c.map((v) => v * jitter);
      if (y < LAKE.level + 1.2) { const s2 = smooth(LAKE.level + 1.2, LAKE.level - 0.5, y); c = c.map((v, q) => v * (1 - s2) + sand[q] * s2); }
      if (slope > 0.25) { const s2 = smooth(0.25, 0.5, slope); c = c.map((v, q) => v * (1 - s2) + rock[q] * s2); }
      const T = warm(x, z);
      if (T > 45) {
        // steaming ground is patchy: bare altered clay between surviving grass
        const patch = vnoise(x / 7, z / 7), p2 = vnoise(x / 2.5 + 40, z / 2.5);
        const s2 = smooth(45, 95, T) * smooth(0.25, 0.6, patch * 0.7 + p2 * 0.3);
        const alt = p2 > 0.62 ? ochre : p2 < 0.3 ? mud : bleach;
        c = c.map((v, q) => v * (1 - s2) + alt[q] * s2);
      }
      for (const p of pools) { const d = Math.hypot(x - p.x, z - p.z); if (d < p.r * 2.4) { const s2 = smooth(p.r * 2.4, p.r * 1.1, d); c = c.map((v, q) => v * (1 - s2) + sinter[q] * s2); } }
      col[k * 3] = c[0]; col[k * 3 + 1] = c[1]; col[k * 3 + 2] = c[2];
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    // tile the detail texture
    const uv = geo.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * size / 6, uv.getY(k) * size / 6);
    W3.detail.repeat.set(1, 1);
    terrain = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, map: W3.detail }));
    terrain.receiveShadow = true; scene.add(terrain); W3._terrain = terrain;
    // lake
    water = new THREE.Mesh(new THREE.CircleGeometry(LAKE.r * 1.3, 48), new THREE.MeshPhongMaterial({ color: 0x3b6f86, shininess: 90, specular: 0x99bbcc, transparent: true, opacity: 0.88 }));
    water.rotation.x = -Math.PI / 2; water.position.set(LAKE.x, LAKE.level, LAKE.z); scene.add(water);
    // distant volcano
    volcano = new THREE.Mesh(new THREE.ConeGeometry(700, 420, 48, 1, true), new THREE.MeshLambertMaterial({ color: 0x6d6a6a }));
    volcano.position.set(W / 2 + 1100, 150, H / 2 - 1500); scene.add(volcano);
    // vegetation
    vegGroup = new THREE.Group(); scene.add(vegGroup);
    const r = R.rng(game.seed * 13 + 5);
    const trees = [], shrubs = [], tufts = [], rocks = [];
    for (let k = 0; k < 9000; k++) {
      const x = -EXT + r() * (W + 2 * EXT), z = -EXT + r() * (H + 2 * EXT);
      const inside = x > 0 && z > 0 && x < W && z < H;
      const y = heightAt(x, z);
      if (y < LAKE.level + 0.8) continue;
      const T = warm(x, z);
      if (T > 40) continue;
      if (pools.some((p) => Math.hypot(x - p.x, z - p.z) < p.r * 3.5)) continue;
      const forest = fbm(x / 160 - 7, z / 160 + 2, 3);
      const tile = inside ? Math.floor(z / S) * NX + Math.floor(x / S) : -1;
      if (!inside && forest > 0.0 && trees.length < 1800) trees.push({ x, y, z, s: 0.8 + r() * 0.5, tile });
      else if (r() < (inside ? 0.25 : 0.4) && shrubs.length < 900) shrubs.push({ x, y, z, s: 0.6 + r() * 0.9, tile });
      else if (inside && tufts.length < 2200) tufts.push({ x, y, z, s: 0.6 + r() * 0.7, tile });
      if (r() < 0.04 && rocks.length < 260) rocks.push({ x: x + 2, y: heightAt(x + 2, z), z, s: 0.4 + r() * 1.3, tile });
    }
    const inst = (geo2, mat2, list, yOff, scaleY, shadow) => {
      const im = new THREE.InstancedMesh(geo2, mat2, list.length);
      const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), p = new THREE.Vector3();
      list.forEach((o, k) => { e.set(0, (o.x * 7.1 + o.z) % 6.28, 0); q.setFromEuler(e); sc.set(o.s, o.s * (scaleY || 1), o.s); p.set(o.x, o.y + yOff * o.s, o.z); mtx.compose(p, q, sc); im.setMatrixAt(k, mtx); });
      im.castShadow = !!shadow; im.receiveShadow = false;
      im.userData.list = list; im.userData.yOff = yOff; im.userData.scaleY = scaleY || 1;
      vegGroup.add(im); return im;
    };
    const pineCrown = new THREE.ConeGeometry(3.2, 9, 7); pineCrown.translate(0, 0, 0);
    W3.treeMeshes = [];
    W3.treeMeshes.push(inst(new THREE.CylinderGeometry(0.25, 0.4, 8, 5), new THREE.MeshLambertMaterial({ color: 0x5b4330 }), trees, 4, 1, true));
    W3.treeMeshes.push(inst(pineCrown, new THREE.MeshLambertMaterial({ color: 0x2c4f2a }), trees, 9.5, 1, true));
    W3.treeMeshes.push(inst(new THREE.ConeGeometry(2.4, 6, 7), new THREE.MeshLambertMaterial({ color: 0x34582f }), trees, 13.5, 1, true));
    W3.shrubs = inst(new THREE.IcosahedronGeometry(1.1, 0), new THREE.MeshLambertMaterial({ color: 0x4f6b35, flatShading: true }), shrubs, 0.6, 0.8, true);
    W3.tufts = inst(new THREE.IcosahedronGeometry(0.45, 0), new THREE.MeshLambertMaterial({ color: 0xa39257, flatShading: true }), tufts, 0.15, 0.7, false);
    W3.rocks = inst(new THREE.DodecahedronGeometry(0.9, 0), new THREE.MeshLambertMaterial({ color: 0x8a837a, flatShading: true }), rocks, 0.2, 0.6, true);
    // concession boundary fence posts
    const posts = [];
    for (let t = 0; t <= W; t += 8) for (const [x, z] of [[t, 0], [t, H], [0, t], [W, t]]) posts.push({ x, y: heightAt(x, z), z, s: 1, tile: -1 });
    fence = inst(new THREE.BoxGeometry(0.15, 1.3, 0.15), new THREE.MeshLambertMaterial({ color: 0xcfc6b0 }), posts, 0.65, 1, false);
    vegGroup.remove(fence); scene.add(fence);
    W3.updateVeg(game);
    W3.setQuality(W3.quality);
  };

  // ---- graphics quality: 'high' (shadows, full forest) or 'low' for school laptops ----
  W3.quality = 'high';
  W3.setQuality = function (q) {
    W3.quality = q === 'low' ? 'low' : 'high';
    const low = W3.quality === 'low';
    if (renderer) {
      renderer.setPixelRatio(low ? 1 : Math.min(1.5, window.devicePixelRatio || 1));
      renderer.setSize(renderer.domElement.clientWidth, renderer.domElement.clientHeight, false);
    }
    if (sun) sun.castShadow = !low;                 // no shadow-map pass at all
    if (scene) { scene.fog.near = low ? 150 : 220; W3.fogFar = low ? 900 : 1500; }
    for (const im of W3.treeMeshes || []) { im.count = low ? Math.floor(im.userData.list.length * 0.35) : im.userData.list.length; im.castShadow = !low; }
    for (const im of [W3.shrubs, W3.rocks]) if (im) im.castShadow = !low;
    if (W3.tufts) W3.tufts.visible = !low;
    if (volcano) volcano.visible = true;
    if (steam) steam.max = low ? 900 : steam.N;
  };

  // hide plants under buildings
  W3.updateVeg = function (game) {
    const mtx = new THREE.Matrix4(), zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const im of [W3.shrubs, W3.tufts, W3.rocks]) {
      if (!im) continue;
      const list = im.userData.list, q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), p = new THREE.Vector3();
      list.forEach((o, k) => {
        if (o.tile >= 0 && game.tiles[o.tile]) { im.setMatrixAt(k, zero); return; }
        e.set(0, (o.x * 7.1 + o.z) % 6.28, 0); q.setFromEuler(e); sc.set(o.s, o.s * im.userData.scaleY, o.s); p.set(o.x, o.y + im.userData.yOff * o.s, o.z); mtx.compose(p, q, sc); im.setMatrixAt(k, mtx);
      });
      im.instanceMatrix.needsUpdate = true;
    }
  };

  // ---- slices ------------------------------------------------------------------
  function makeSlice(w, h) {
    const data = new Uint8Array(w * h * 4);
    const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
    tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter;
    const mat2 = new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, depthWrite: false });
    return { data, tex, mat: mat2, w, h };
  }
  function makeSlices() {
    slices.x = makeSlice(NY, NZ); slices.x.mesh = new THREE.Mesh(new THREE.PlaneGeometry(H, NZ * VZ), slices.x.mat);
    slices.x.mesh.rotation.y = Math.PI / 2;
    slices.y = makeSlice(NX, NZ); slices.y.mesh = new THREE.Mesh(new THREE.PlaneGeometry(W, NZ * VZ), slices.y.mat);
    slices.z = makeSlice(NX, NY); slices.z.mesh = new THREE.Mesh(new THREE.PlaneGeometry(W, H), slices.z.mat);
    slices.z.mesh.rotation.x = -Math.PI / 2;
    for (const k of ['x', 'y', 'z']) { slices[k].mesh.userData.slice = k; sliceGroup.add(slices[k].mesh); }
  }

  // value source for the current subsurface settings
  let interpCache = { key: '', data: null };
  function sourceValues(game, propOverride, srcOverride) {
    const m = game.res, SB = game.sub, prop = propOverride || SB.prop, src = srcOverride || SB.src;
    if (src === 'xray') {
      if (prop === 'temp') return (i) => m.T[i];
      if (prop === 'pressure') return (i) => (m.P[i] - m.Pns[i]) / 1e5;
      if (prop === 'res') return (i) => Math.log10(m.res[i]);
      if (prop === 'perm') return (i) => Math.log10(m.kx[i]);
      return (i) => m.rock[i];
    }
    if (src === 'interp') {
      const key = prop + ':' + game.dataVersion + ':' + (prop === 'temp' || prop === 'pressure' ? Math.floor(game.hour / (24 * 90)) : 0);
      if (interpCache.key !== key) interpCache = { key, data: G.sensors.interpret(m, prop) };
      const d = interpCache.data;
      return (i) => d[i];
    }
    if (prop === 'temp') return (i) => (m.knownT[i] ? m.T[i] : NaN);
    if (prop === 'pressure') return (i) => (m.knownT[i] ? (m.P[i] - m.Pns[i]) / 1e5 : NaN);
    if (prop === 'res') return (i) => (m.mt[i] >= 0 ? Math.log10(m.mt[i]) : NaN);
    if (prop === 'perm') return (i) => (m.knownRock[i] ? Math.log10(m.kx[i]) : NaN);
    return (i) => (m.knownRock[i] ? m.rock[i] : NaN);
  }
  W3.sourceValues = sourceValues;

  W3.refreshSubsurface = function (game) {
    const SB = game.sub, on = SB.on && W3.mode === 'survey';
    if (terrain) terrain.visible = !on;
    if (water) water.visible = !on;
    if (vegGroup) vegGroup.visible = !on;
    frame.visible = on; sliceGroup.visible = on; wellGroup.visible = on;
    cam.tyTarget = on ? -50 : 0;
    if (!on) { quakePts.visible = false; return; }
    const val = sourceValues(game), cmap = CM[SB.prop];
    const paint = (sl, getIdx) => {
      const d = sl.data;
      for (let v = 0; v < sl.h; v++) for (let u = 0; u < sl.w; u++) {
        const i = getIdx(u, v), o = (v * sl.w + u) * 4;
        const x = val(i);
        if (x !== x) { const ch = (u + v) % 2 ? 26 : 34; d[o] = ch; d[o + 1] = ch; d[o + 2] = ch + 8; d[o + 3] = 120; }
        else { const c = cmap(x); d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 235; }
      }
      sl.tex.needsUpdate = true;
    };
    paint(slices.x, (u, v) => R.idx(SB.sx, u, NZ - 1 - v));
    paint(slices.y, (u, v) => R.idx(u, SB.sy, NZ - 1 - v));
    paint(slices.z, (u, v) => R.idx(u, NY - 1 - v, SB.sz));
    slices.x.mesh.position.set((SB.sx + 0.5) * S, -NZ * VZ / 2, H / 2);
    slices.y.mesh.position.set(W / 2, -NZ * VZ / 2, (SB.sy + 0.5) * S);
    slices.z.mesh.position.set(W / 2, -(SB.sz + 0.5) * VZ, H / 2);
    slices.x.mesh.visible = SB.showX; slices.y.mesh.visible = SB.showY; slices.z.mesh.visible = SB.showZ;
    const q = game.res.quakes || [];
    quakePts.visible = q.length > 0;
    if (q.length) {
      const pos = new Float32Array(q.length * 3);
      q.forEach((e, k) => { pos[k * 3] = e.x * S; pos[k * 3 + 1] = -e.z * VZ; pos[k * 3 + 2] = e.y * S; });
      quakePts.geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      quakePts.geometry.computeBoundingSphere();
    }
  };

  // ---- buildings ------------------------------------------------------------------------
  const MATS = {};
  const mat = (c, o) => { const k = c + (o ? 'o' + o : ''); return MATS[k] || (MATS[k] = new THREE.MeshLambertMaterial(o ? { color: c, transparent: true, opacity: o } : { color: c })); };
  function box(g, w, h, d, x, y, z, c, o) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(c, o)); m.position.set(x, y + h / 2, z); g.add(m); return m; }
  function cyl(g, r1, r2, h, x, y, z, c, seg) { const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg || 12), mat(c)); m.position.set(x, y + h / 2, z); g.add(m); return m; }
  const SOLID = { office: 1, flash2: 1, separator: 1, bpunit: 1, turbine: 1, cooling: 1, binary: 1, direct: 1, substation: 1 };
  const RIG = (t) => t.well && ['drilling', 'paused', 'casing', 'testing'].includes(t.status);

  // models are built in "tile units" (1 = 10 m) and scaled by S
  function makeBuilding(t, game, c) {
    const g = new THREE.Group();
    const off = t.outage > 0;
    if (SOLID[t.type]) box(g, 0.86, 0.3, 0.86, 0, -0.3, 0, 0x9c9a94); // concrete pad
    switch (t.type) {
      case 'office': box(g, 0.7, 0.32, 0.45, 0, 0, 0, 0xe8e2d4); box(g, 0.76, 0.04, 0.5, 0, 0.32, 0, 0x8b3a2e); for (let k = 0; k < 4; k++) box(g, 0.1, 0.1, 0.01, -0.24 + k * 0.16, 0.14, 0.226, 0x5b7fa6); box(g, 0.1, 0.2, 0.01, 0.3, 0, 0.226, 0x6b4b36); box(g, 0.012, 0.6, 0.012, -0.36, 0, 0.3, 0xcccccc); box(g, 0.14, 0.08, 0.005, -0.29, 0.5, 0.3, 0xf08c3a); box(g, 0.3, 0.12, 0.16, 0.2, 0, -0.32, 0xd8d0c0); break;
      case 'pipe': {
        // the runs between tiles are drawn in world space (drawLinks) so they line up across slopes
        const x = c % NX, y = (c / NX) | 0;
        const any = game && game.tiles && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => linkKind(t, tileAt(game, x + dx, y + dy)));
        if (!any) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.6, 10), mat(0xc5ccd3)); p.rotation.z = Math.PI / 2; p.position.set(0, PIPE_Y, 0); g.add(p); }
        box(g, 0.03, PIPE_Y, 0.03, 0, 0, 0, 0x6a7178); box(g, 0.1, 0.012, 0.03, 0, PIPE_Y - 0.05, 0, 0x6a7178);
        break;
      }
      case 'separator': cyl(g, 0.14, 0.14, 0.6, 0, 0.05, 0, 0xc0c7cf); cyl(g, 0.14, 0.05, 0.08, 0, 0.65, 0, 0xa8b0b8); for (const a of [0, 2.1, 4.2]) box(g, 0.02, 0.1, 0.02, Math.cos(a) * 0.12, 0, Math.sin(a) * 0.12, 0x6a7178); box(g, 0.22, 0.04, 0.04, 0.2, 0.3, 0, 0x9aa1a8); break;
      case 'flash2': cyl(g, 0.17, 0.17, 0.42, -0.08, 0.05, 0, 0x9fb8cc); cyl(g, 0.17, 0.06, 0.08, -0.08, 0.47, 0, 0x8aa2b6); cyl(g, 0.04, 0.04, 0.22, -0.08, 0.55, 0, 0xc5ccd3); for (const a of [0, 2.1, 4.2]) box(g, 0.02, 0.1, 0.02, -0.08 + Math.cos(a) * 0.14, 0, Math.sin(a) * 0.14, 0x6a7178); box(g, 0.14, 0.1, 0.1, 0.24, 0, 0.1, 0x48505a); break;
      case 'bpunit': box(g, 0.75, 0.35, 0.5, 0, 0, 0, off ? 0x7d6a3a : 0xd9ad52); box(g, 0.78, 0.03, 0.53, 0, 0.35, 0, 0x8a6a2a); cyl(g, 0.05, 0.06, 0.6, 0.25, 0.35, 0, 0x9aa1a8); break;
      case 'turbine': box(g, 0.84, 0.55, 0.6, 0, 0, 0, off ? 0x7a3f33 : 0xcfd5da); box(g, 0.86, 0.03, 0.62, 0, 0.55, 0, 0x3c5a7a); for (let k = 0; k < 5; k++) box(g, 0.1, 0.18, 0.005, -0.32 + k * 0.16, 0.28, 0.302, 0x2d3640); box(g, 0.2, 0.25, 0.005, 0.3, 0, 0.302, 0x48505a); cyl(g, 0.04, 0.04, 0.3, 0.3, 0.58, 0.15, 0x9aa1a8); break;
      case 'cooling': {
        box(g, 0.86, 0.32, 0.6, 0, 0, 0, 0x7d8e9c); box(g, 0.88, 0.02, 0.62, 0, 0.32, 0, 0x5c6b78);
        for (const dx of [-0.22, 0.22]) { cyl(g, 0.17, 0.17, 0.12, dx, 0.33, 0, 0x9aa8b4, 16); cyl(g, 0.13, 0.13, 0.02, dx, 0.45, 0, 0x2d3640, 16); }
        for (let k = 0; k < 6; k++) box(g, 0.12, 0.2, 0.005, -0.33 + k * 0.13, 0.05, 0.302, 0x56636e);
        break;
      }
      case 'binary': box(g, 0.8, 0.32, 0.55, 0, 0, 0, off ? 0x3e5e45 : 0x5aa36a); for (let k = 0; k < 4; k++) cyl(g, 0.08, 0.08, 0.05, -0.27 + k * 0.18, 0.32, 0, 0x2d3640); box(g, 0.6, 0.08, 0.04, 0, 0.12, 0.29, 0xc8d0d8); cyl(g, 0.06, 0.06, 0.5, -0.3, 0, -0.32, 0xe0e4e8); break;
      case 'direct': box(g, 0.85, 0.32, 0.65, 0, 0, 0, 0xbfe9ff, 0.4); for (let k = 0; k < 5; k++) box(g, 0.7, 0.05, 0.08, 0, 0.02, -0.24 + k * 0.12, 0x3f8f3a); box(g, 0.88, 0.02, 0.68, 0, 0.32, 0, 0xe8eef2); break;
      case 'substation': box(g, 0.2, 0.18, 0.22, -0.25, 0, -0.15, 0x7a8f9e); box(g, 0.2, 0.18, 0.22, -0.25, 0, 0.18, 0x7a8f9e); for (const dz of [-0.25, 0.25]) box(g, 0.025, 1.1, 0.025, 0.25, 0, dz, 0x9aa1a8); box(g, 0.025, 0.025, 0.6, 0.25, 0.95, 0, 0x9aa1a8); box(g, 0.025, 0.025, 0.6, 0.25, 0.75, 0, 0x9aa1a8); for (let k = 0; k < 3; k++) cyl(g, 0.02, 0.02, 0.08, 0.25, 0.95, -0.2 + k * 0.2, 0xd9c08a); break;
      case 'mt': box(g, 0.006, 0.16, 0.006, 0, 0, 0, 0xdddddd); box(g, 0.06, 0.04, 0.004, 0.03, 0.12, 0, 0xff6b6b); box(g, 0.3, 0.004, 0.004, 0, 0.002, 0, 0x333333); box(g, 0.004, 0.004, 0.3, 0, 0.002, 0, 0x333333); box(g, 0.05, 0.03, 0.04, 0.04, 0, 0.04, 0x2d6cdf); break;
      case 'chem': box(g, 0.05, 0.04, 0.04, 0, 0, 0, 0x7ee0c3); break;
      case 'seismic': for (const [dx, dz] of [[-0.25, -0.25], [0.25, -0.25], [0, 0.25]]) { cyl(g, 0.02, 0.025, 0.03, dx, 0, dz, 0xffd166); } box(g, 0.006, 0.14, 0.006, 0, 0, 0, 0xdddddd); box(g, 0.05, 0.03, 0.04, 0.04, 0, 0.04, 0x2d6cdf); break;
      default: { // wells & holes
        if (RIG(t)) {
          box(g, 0.7, 0.04, 0.6, 0, 0, 0, 0x555c63);
          for (let k = 0; k < 7; k++) { const w = 0.3 - k * 0.032, y = 0.04 + k * 0.32; for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) box(g, 0.02, 0.32, 0.02, dx * w / 2, y, dz * w / 2, 0xc94d2b); box(g, w, 0.015, w, 0, y, 0, 0xc94d2b); }
          box(g, 0.25, 0.14, 0.18, 0.25, 0.04, 0.15, 0x2d6cdf); box(g, 0.3, 0.1, 0.12, -0.2, 0.04, 0.2, 0x9a9a40); box(g, 0.18, 0.12, 0.4, -0.25, 0.04, -0.12, 0x6c757d);
          for (let k = 0; k < 3; k++) cyl(g, 0.04, 0.04, 0.14, -0.05 + k * 0.1, 0.04, -0.25, 0x8f8f8f); // mud tanks
        } else if (t.type === 'tg') { box(g, 0.02, 0.06, 0.02, 0, 0, 0, 0xeeeeee); box(g, 0.08, 0.02, 0.02, 0, 0.05, 0, 0xeeeeee); }
        else {
          const cc = t.type === 'prod' ? 0xe8a33d : t.type === 'inj' ? 0x3d9be8 : 0xb48cff;
          box(g, 0.34, 0.02, 0.34, 0, 0, 0, 0x8a8a8a);
          cyl(g, 0.035, 0.035, 0.18, 0, 0.02, 0, cc); for (let k = 0; k < 3; k++) cyl(g, 0.05, 0.05, 0.015, 0, 0.05 + k * 0.05, 0, 0xd0d0d0);
          box(g, 0.025, PIPE_Y - 0.12, 0.025, 0, 0.12, 0, 0xc5ccd3); // riser up to pipe height
          if (t.status === 'heating') box(g, 0.05, 0.05, 0.05, 0, 0.2, 0, 0xffaa00);
          if (t.shut) box(g, 0.05, 0.05, 0.05, 0, 0.2, 0, 0xff3030);
        }
      }
    }
    return g;
  }
  // which links carry fluid and which only carry electricity
  const PIPE_Y = 0.16;
  const ELEC = { substation: 1, office: 1 };
  const FLUIDS_TO_COOL = { turbine: 1, pipe: 1, bpunit: 1 };
  const tileAt = (game, x, y) => (x < 0 || y < 0 || x >= NX || y >= NY) ? null : game.tiles[y * NX + x];
  // what joins two neighbouring tiles: a steam/brine 'pipe', an electric 'cable', or nothing
  function linkKind(a, b) {
    const skip = (t) => !t || (G.plant.B[t.type] && G.plant.B[t.type].sensor) || t.type === 'tg' || t.type === 'monitor' || RIG(t) || (t.well && t.status !== 'ready' && t.status !== 'heating');
    if (skip(a) || skip(b)) return null;
    if (ELEC[a.type] || ELEC[b.type]) return a.type === 'office' && b.well || b.type === 'office' && a.well ? null : 'cable';
    if ((a.type === 'cooling' && !FLUIDS_TO_COOL[b.type]) || (b.type === 'cooling' && !FLUIDS_TO_COOL[a.type])) return null;
    return 'pipe';
  }
  const UP = new THREE.Vector3(0, 1, 0);
  function rod(group, a, b, r, color, c, seg) {
    const d = new THREE.Vector3().subVectors(b, a), len = d.length();
    if (len < 1e-3) return null;
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg || 10), mat(color));
    m.position.copy(a).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(UP, d.normalize());
    m.userData.c = c; m.castShadow = true; group.add(m);
    return m;
  }
  // where a power line attaches to a tile: the substation's gantry, a bushing on a building's
  // roof edge, or (for a pipe rack or anything without one) its own small pole
  const BUSH = { turbine: 0.58, bpunit: 0.38, binary: 0.35, office: 0.38, direct: 0.34, cooling: 0.34, separator: 0.5, flash2: 0.5 };
  function cableEnd(grp, t, x, y, dx, dy, cpick) {
    const cx = (x + 0.5) * S, cz = (y + 0.5) * S, gy = tileY(x, y);
    if (t.type === 'substation') { // gantry crossbar at local (0.25, 0.95, 0), turned with the building
      const r = (t.rot || 0) * Math.PI / 2;
      return new THREE.Vector3(cx + 0.25 * Math.cos(r) * S, gy + 0.95 * S, cz - 0.25 * Math.sin(r) * S);
    }
    const h = BUSH[t.type];
    if (h) {
      const p = new THREE.Vector3(cx + dx * 0.4 * S, gy + h * S, cz + dy * 0.4 * S);
      rod(grp, p.clone().setY(p.y - 0.06 * S), p.clone().setY(p.y + 0.04 * S), 0.02 * S, 0xd9c08a, cpick, 8); // insulator
      return p.setY(p.y + 0.04 * S);
    }
    const p = new THREE.Vector3(cx + dx * 0.3 * S, 0, cz + dy * 0.3 * S);
    p.y = heightAt(p.x, p.z) + 0.5 * S;
    rod(grp, new THREE.Vector3(p.x, p.y - 0.5 * S - 0.2, p.z), p.clone().setY(p.y + 0.03 * S), 0.012 * S, 0x7a5a3a, cpick, 6);
    return p;
  }
  // every pipe joins tile centre to tile centre at rack height above each tile, so neighbouring
  // runs always meet (on a slope the run tilts with the ground instead of stepping)
  function drawLinks(game) {
    const grp = new THREE.Group();
    const centre = (x, y, h) => new THREE.Vector3((x + 0.5) * S, tileY(x, y) + h * S, (y + 0.5) * S);
    for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++) {
      const a = tileAt(game, x, y); if (!a) continue;
      for (const [dx, dy] of [[1, 0], [0, 1]]) {
        const b = tileAt(game, x + dx, y + dy), kind = linkKind(a, b);
        if (!kind) continue;
        const ca = y * NX + x, cb = (y + dy) * NX + x + dx, cpick = a.type === 'pipe' ? ca : b.type === 'pipe' ? cb : ca;
        if (kind === 'cable') {
          // the line runs from a bushing on the generator (or building) to the top of the
          // substation's gantry, resting on a pole half-way, so both ends are attached
          const A = cableEnd(grp, a, x, y, dx, dy, cpick), B2 = cableEnd(grp, b, x + dx, y + dy, -dx, -dy, cpick);
          const mid = new THREE.Vector3().addVectors(A, B2).multiplyScalar(0.5);
          for (const off of [-0.06, 0.06]) { // two conductors
            const o = new THREE.Vector3(dy * off * S, 0, dx * off * S);
            rod(grp, A.clone().add(o), mid.clone().add(o), 0.008 * S, 0x23272d, cpick, 5);
            rod(grp, mid.clone().add(o), B2.clone().add(o), 0.008 * S, 0x23272d, cpick, 5);
          }
          rod(grp, new THREE.Vector3(mid.x, heightAt(mid.x, mid.z) - 0.2, mid.z), new THREE.Vector3(mid.x, mid.y + 0.06 * S, mid.z), 0.014 * S, 0x7a5a3a, cpick, 6);
          rod(grp, new THREE.Vector3(mid.x - dy * 1.0, mid.y - 0.01 * S, mid.z - dx * 1.0), new THREE.Vector3(mid.x + dy * 1.0, mid.y - 0.01 * S, mid.z + dx * 1.0), 0.01 * S, 0x7a5a3a, cpick, 5); // crossarm the line rests on
          continue;
        }
        const A = centre(x, y, PIPE_Y), B2 = centre(x + dx, y + dy, PIPE_Y);
        const p = rod(grp, A, B2, 0.045 * S, 0xc5ccd3, cpick);
        // flanges where the pipe enters a building or a wellhead
        const dir = new THREE.Vector3().subVectors(B2, A).normalize();
        for (const [t, from, sgn] of [[a, A, 1], [b, B2, -1]]) {
          if (t.type === 'pipe') continue;
          const at = from.clone().addScaledVector(dir, sgn * (t.well ? 0.2 : 0.44) * S);
          rod(grp, at.clone().addScaledVector(dir, -0.015 * S), at.clone().addScaledVector(dir, 0.015 * S), 0.07 * S, 0x8a939c, cpick, 12);
        }
        // a support where the run crosses the tile boundary
        const mid = new THREE.Vector3().addVectors(A, B2).multiplyScalar(0.5);
        rod(grp, new THREE.Vector3(mid.x, heightAt(mid.x, mid.z) - 0.2, mid.z), new THREE.Vector3(mid.x, mid.y - 0.4, mid.z), 0.015 * S, 0x6a7178, cpick, 6);
        if (p) p.receiveShadow = true;
      }
    }
    return grp;
  }
  W3.makeBuilding = makeBuilding;

  // ---- "needs connecting" warnings and the auto-pipe preview -------------------------------
  let warnGroup = null, planGroup = null, warnTex = null;
  W3.setWarnings = function (game, cells) {
    if (!scene) return;
    if (!warnGroup) {
      warnGroup = new THREE.Group(); scene.add(warnGroup);
      const cv = document.createElement('canvas'); cv.width = cv.height = 64;
      const x = cv.getContext('2d');
      x.fillStyle = '#ffb020'; x.beginPath(); x.moveTo(32, 4); x.lineTo(62, 58); x.lineTo(2, 58); x.closePath(); x.fill();
      x.strokeStyle = '#1a0f05'; x.lineWidth = 3; x.stroke();
      x.fillStyle = '#1a0f05'; x.font = 'bold 40px system-ui'; x.textAlign = 'center'; x.fillText('!', 32, 52);
      warnTex = new THREE.CanvasTexture(cv);
    }
    while (warnGroup.children.length) warnGroup.remove(warnGroup.children[0]);
    for (const c of cells) {
      const x = c % NX, y = (c / NX) | 0, t = game.tiles[c];
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: warnTex, depthTest: false, transparent: true }));
      sp.scale.set(2.6, 2.6, 1); sp.renderOrder = 25;
      sp.position.set((x + 0.5) * S, tileY(x, y) + (t.well ? 4 : 9) , (y + 0.5) * S);
      warnGroup.add(sp);
    }
  };
  W3.showPipePlan = function (path) {
    if (!scene) return;
    if (!planGroup) { planGroup = new THREE.Group(); scene.add(planGroup); }
    const key = path ? path.join(',') : '';
    if (planGroup.userData.key === key) return;
    planGroup.userData.key = key;
    while (planGroup.children.length) planGroup.remove(planGroup.children[0]);
    if (!path) return;
    for (const c of path) {
      const x = c % NX, y = (c / NX) | 0;
      const m = new THREE.Mesh(new THREE.BoxGeometry(S * 0.9, 0.5, S * 0.9), holoMat.ok);
      m.position.set((x + 0.5) * S, tileY(x, y) + 1.6, (y + 0.5) * S);
      planGroup.add(m);
    }
  };

  const anims = new Map(); // tile id -> start time of build animation
  W3.animateBuild = (id) => anims.set(id, performance.now());
  let solids = [];

  W3.rebuild = function (game) {
    while (buildGroup.children.length) buildGroup.remove(buildGroup.children[0]);
    while (wellGroup.children.length) wellGroup.remove(wellGroup.children[0]);
    const m = game.res;
    solids = [];
    game.tiles.forEach((t, c) => {
      if (!t) return;
      const x = c % NX, y = (c / NX) | 0;
      const g = makeBuilding(t, game, c);
      g.scale.setScalar(S);
      g.position.set((x + 0.5) * S, tileY(x, y), (y + 0.5) * S);
      g.rotation.y = t.type === 'pipe' ? 0 : (t.rot || 0) * Math.PI / 2;
      g.userData.c = c; g.userData.id = t.id;
      g.traverse((o) => { o.userData.c = c; if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      buildGroup.add(g);
      if (SOLID[t.type] || RIG(t)) solids.push({ x0: x * S + 1.2, x1: (x + 1) * S - 1.2, z0: y * S + 1.2, z1: (y + 1) * S - 1.2 });
      if (t.well) {
        const bottom = Math.max(-1, t.bottom);
        const cc = t.type === 'prod' ? 0xffb347 : t.type === 'inj' ? 0x5fb3ff : t.type === 'monitor' ? 0xc9a8ff : 0xe8e8e8;
        for (let z = 0; z <= bottom; z++) {
          const i = R.idx(x, y, z);
          const cased = t.casing != null ? z <= t.casing : (() => { for (let k = z; k <= t.bottom; k++) if (m.rock[R.idx(x, y, k)] === 1) return true; return false; })();
          const th = t.type === 'tg' ? 0.8 : 1.6;
          const seg = new THREE.Mesh(new THREE.BoxGeometry(th, VZ, th), mat(cased ? 0x9aa1a8 : cc));
          seg.position.set((x + 0.5) * S, -(z + 0.5) * VZ, (y + 0.5) * S);
          seg.userData.cell = i;
          wellGroup.add(seg);
        }
      }
    });
    buildGroup.add(drawLinks(game)); // pipes and cables between tiles
    // hot springs: water in the pools
    while (poolGroup.children.length) poolGroup.remove(poolGroup.children[0]);
    for (const sp of game.springs) {
      const x = (sp.c % NX + 0.5) * S, z = (((sp.c / NX) | 0) + 0.5) * S;
      const p = pools.find((q) => Math.hypot(q.x - x, q.z - z) < 1) || { x, z, r: 3, depth: 0 };
      const wl = baseHeight(x, z) - 0.6;
      const pool = new THREE.Mesh(new THREE.CircleGeometry(p.r * 1.25, 28), new THREE.MeshPhongMaterial({ color: sp.boiling ? 0x4f7f88 : 0x1a8597, emissive: sp.boiling ? 0x0e1a1c : 0x04262c, shininess: 60, specular: 0x2a3a44, transparent: true, opacity: 0.94 }));
      pool.rotation.x = -Math.PI / 2; pool.position.set(x, wl, z);
      pool.userData.c = sp.c;
      poolGroup.add(pool);
    }
    W3.updateVeg(game);
  };

  // ---- steam particles --------------------------------------------------------------
  function makeSteam() {
    const N = 2500, pos = new Float32Array(N * 3), life = new Float32Array(N), vel = new Float32Array(N * 3);
    for (let k = 0; k < N; k++) pos[k * 3 + 1] = -9999;
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const points = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xf4f7fa, size: 5, map: W3.puff || puffTex(), transparent: true, opacity: 0.38, depthWrite: false, sizeAttenuation: true }));
    points.frustumCulled = false;
    return { N, pos, life, vel, points, next: 0 };
  }
  function emit(x, y, z, big) {
    const s = steam, k = s.next; s.next = (k + 1) % (s.max || s.N);
    s.pos[k * 3] = x + (Math.random() - 0.5) * 2; s.pos[k * 3 + 1] = y; s.pos[k * 3 + 2] = z + (Math.random() - 0.5) * 2;
    s.vel[k * 3] = (Math.random() - 0.2) * 1.2; s.vel[k * 3 + 1] = (1.5 + Math.random() * 1.5) * (big ? 2.2 : 1); s.vel[k * 3 + 2] = (Math.random() - 0.5) * 1.0;
    s.life[k] = big ? 6 : 4;
  }

  // ---- engineer (seen from the survey camera) -----------------------------------------
  function makeEngineer() {
    const g = new THREE.Group();
    box(g, 0.08, 0.18, 0.08, -0.05, 0, 0, 0x2e3a59); box(g, 0.08, 0.18, 0.08, 0.05, 0, 0, 0x2e3a59);
    box(g, 0.2, 0.22, 0.12, 0, 0.18, 0, 0xff8c1a); box(g, 0.2, 0.03, 0.125, 0, 0.27, 0, 0xe8e8e8);
    box(g, 0.13, 0.13, 0.13, 0, 0.4, 0, 0xe0b48a); box(g, 0.17, 0.05, 0.17, 0, 0.53, 0, 0xffd400);
    return g;
  }

  // ---- the handheld tablet ------------------------------------------------------------------
  let device, devScreen, devCanvas, devTex, devRaise = 0, devAcc = 0;
  function makeDevice() {
    device = new THREE.Group();
    const om = (c) => new THREE.MeshBasicMaterial({ color: c, depthTest: false });
    const add = (geo2, m2, x, y, z) => { const o = new THREE.Mesh(geo2, m2); o.position.set(x, y, z); o.renderOrder = 100; device.add(o); return o; };
    add(new THREE.BoxGeometry(0.26, 0.17, 0.014), om(0x23272d), 0, 0, 0);
    for (const [x, y] of [[-0.123, 0.078], [0.123, 0.078], [-0.123, -0.078], [0.123, -0.078]]) add(new THREE.BoxGeometry(0.03, 0.03, 0.02), om(0xf08c3a), x, y, 0);
    add(new THREE.BoxGeometry(0.09, 0.05, 0.03), om(0x3b2f26), 0.11, -0.085, 0.01); // gloved hands
    add(new THREE.BoxGeometry(0.09, 0.05, 0.03), om(0x3b2f26), -0.11, -0.085, 0.01);
    devCanvas = document.createElement('canvas'); devCanvas.width = 480; devCanvas.height = 300;
    devTex = new THREE.CanvasTexture(devCanvas);
    devScreen = add(new THREE.PlaneGeometry(0.234, 0.146), new THREE.MeshBasicMaterial({ map: devTex, depthTest: false }), 0, 0, 0.0075);
    devScreen.renderOrder = 101;
    device.traverse((o) => { if (o.material) o.material.depthWrite = false; });
    camera.add(device);
  }
  W3.raiseDevice = (on) => { W3.deviceUp = !!on; };

  // ---- hover, ghost, selection --------------------------------------------------------
  const holoMat = { ok: new THREE.MeshBasicMaterial({ color: 0x45e0ff, transparent: true, opacity: 0.35, depthWrite: false }), bad: new THREE.MeshBasicMaterial({ color: 0xff4a4a, transparent: true, opacity: 0.35, depthWrite: false }) };
  const holoLine = { ok: new THREE.LineBasicMaterial({ color: 0x9ff3ff, transparent: true, opacity: 0.8 }), bad: new THREE.LineBasicMaterial({ color: 0xff9a9a, transparent: true, opacity: 0.8 }) };
  let ghostKey = '';
  // ---- overhead-view cursor: says plainly whether you're pointing at the surface or a block
  // underground, with a line up to the surface and the depth; plus a "YOU" marker.
  function labelSprite(w) {
    const cv = document.createElement('canvas'); cv.width = w || 512; cv.height = 64;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), depthTest: false, transparent: true, sizeAttenuation: false }));
    sp.center.set(0, 0.5); sp.renderOrder = 40; sp.userData = { cv, txt: '' };
    return sp;
  }
  function setLabel(sp, txt, bg, fg) {
    if (sp.userData.txt === txt) return;
    sp.userData.txt = txt;
    const cv = sp.userData.cv, x = cv.getContext('2d');
    x.clearRect(0, 0, cv.width, cv.height);
    x.font = 'bold 30px system-ui, sans-serif';
    const w = Math.min(cv.width - 4, x.measureText(txt).width + 26);
    x.fillStyle = bg; x.fillRect(2, 6, w, 52); x.fillStyle = fg; x.textBaseline = 'middle'; x.fillText(txt, 15, 33);
    sp.material.map.needsUpdate = true;
  }
  let curLine, curLabel, youGroup, youLabel, youLine;
  function ensureCursor() {
    if (curLine) return;
    curLine = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 1, 6), new THREE.MeshBasicMaterial({ color: 0x5fe1ff, depthTest: false, transparent: true, opacity: 0.85 }));
    curLine.renderOrder = 16; scene.add(curLine);
    curLabel = labelSprite(); curLabel.scale.set(0.36, 0.045, 1); scene.add(curLabel);
    youGroup = new THREE.Group(); scene.add(youGroup);
    youLine = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 1, 6), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, opacity: 0.55 }));
    youLine.renderOrder = 16; youGroup.add(youLine);
    youLabel = labelSprite(256); youLabel.scale.set(0.12, 0.03, 1); youGroup.add(youLabel);
    setLabel(youLabel, '📍 YOU', '#ffffff', '#0d1117');
  }
  function hideCursorMarks() { if (curLine) { curLine.visible = false; curLabel.visible = false; } }
  function cursorMarks(hit, game) {
    ensureCursor();
    const under = game.sub.on, X = (hit.x + 0.5) * S, Z = (hit.y + 0.5) * S;
    if (hit.kind === 'cell') {
      const yc = -(hit.z + 0.5) * VZ;
      curLine.visible = true; curLine.scale.set(1, -yc, 1); curLine.position.set(X, yc / 2, Z);
      curLabel.visible = true; curLabel.position.set(X + S * 0.7, yc, Z);
      setLabel(curLabel, `⛏ Underground block · ${hit.z * R.DZ}–${(hit.z + 1) * R.DZ} m deep`, 'rgba(10,40,55,.9)', '#9ff0ff');
    } else {
      curLine.visible = false;
      curLabel.visible = true; curLabel.position.set(X + S * 0.7, (under ? 0 : tileY(hit.x, hit.y)) + 2, Z);
      setLabel(curLabel, '▦ Ground surface', 'rgba(40,40,20,.9)', '#ffe9a0');
    }
  }
  function updateYou(game, under) {
    ensureCursor();
    youGroup.visible = W3.mode === 'survey';
    if (!youGroup.visible) return;
    const top = under ? 0 : player.y, bottom = under ? -NZ * VZ : player.y;
    const hLine = (top + 40) - bottom;
    youLine.visible = true; youLine.scale.set(1, hLine, 1); youLine.position.set(player.x, bottom + hLine / 2, player.z);
    youLabel.position.set(player.x + 1.5, top + 40, player.z);
  }

  function placeBox(o, x, y, z, sx, sy, sz) { o.scale.set(sx, sy, sz); o.position.set(x, y, z); }
  W3.setHover = function (hit, ghostType, ok, game, rot) {
    W3.drillLine.visible = false;
    if (!hit) { hideCursorMarks(); hoverBox.visible = false; if (ghost) { scene.remove(ghost); ghost = null; ghostKey = ''; } return; }
    hoverBox.visible = true;
    hoverBox.material.color.set(ghostType ? (ok ? 0x7CFC8A : 0xff5a5a) : 0xffffff);
    if (hit.kind === 'cell') placeBox(hoverBox, (hit.x + 0.5) * S, -(hit.z + 0.5) * VZ, (hit.y + 0.5) * S, S, VZ, S);
    else placeBox(hoverBox, (hit.x + 0.5) * S, tileY(hit.x, hit.y) + 0.2, (hit.y + 0.5) * S, S, 0.4, S);
    if (W3.mode === 'survey') cursorMarks(hit, game); else hideCursorMarks();
    const key = ghostType && hit.kind === 'tile' ? `${ghostType}:${hit.x}:${hit.y}:${ok}:${rot || 0}` : '';
    if (key === ghostKey) return;
    ghostKey = key;
    if (ghost) { scene.remove(ghost); ghost = null; }
    if (!key) return;
    const sample = ghostType === 'prod' || ghostType === 'inj' || ghostType === 'monitor' ? { type: ghostType, well: true, status: 'drilling' } : { type: ghostType, status: 'ready' };
    ghost = makeBuilding(sample, game, hit.y * NX + hit.x);
    const lines = [];
    ghost.traverse((o) => { if (o.isMesh) { o.material = ok ? holoMat.ok : holoMat.bad; lines.push(o); } });
    for (const o of lines) { const e = new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry), ok ? holoLine.ok : holoLine.bad); e.position.copy(o.position); e.rotation.copy(o.rotation); ghost.add(e); }
    ghost.scale.setScalar(S); ghost.rotation.y = ghostType === 'pipe' ? 0 : (rot || 0) * Math.PI / 2;
    ghost.position.set((hit.x + 0.5) * S, tileY(hit.x, hit.y), (hit.y + 0.5) * S);
    scene.add(ghost);
  };
  W3.showDrillLine = function (x, y, bottom) {
    if (x == null) { W3.drillLine.visible = false; return; }
    const h = (bottom + 1) * VZ;
    W3.drillLine.visible = true; W3.drillLine.scale.set(1, h, 1); W3.drillLine.position.set((x + 0.5) * S, -h / 2, (y + 0.5) * S);
  };
  W3.setSelected = function (sel) {
    if (!sel || sel.kind === 'none') { W3.selBox.visible = false; return; }
    W3.selBox.visible = true;
    if (sel.kind === 'cell') placeBox(W3.selBox, (sel.x + 0.5) * S, -(sel.z + 0.5) * VZ, (sel.y + 0.5) * S, S * 1.02, VZ * 1.02, S * 1.02);
    else placeBox(W3.selBox, (sel.x + 0.5) * S, tileY(sel.x, sel.y) + 0.3, (sel.y + 0.5) * S, S * 1.04, 0.6, S * 1.04);
  };

  // ---- waypoint flags: a light beam you can see from anywhere, a label with the
  // distance, and (for flags placed on an underground block) a marker at depth.
  let wpGroup, wpItems = [], wpKey = '';
  const WP_COLORS = ['#ff5d8f', '#ffd166', '#5fe1ff', '#9dff6b', '#c9a8ff', '#ff9f43'];
  W3.WP_COLORS = WP_COLORS;
  function wpLabel(item, txt) {
    if (item.txt === txt) return;
    item.txt = txt;
    const c = item.canvas, x = c.getContext('2d');
    x.clearRect(0, 0, c.width, c.height);
    x.font = 'bold 30px system-ui, sans-serif';
    const w = Math.min(c.width - 4, x.measureText(txt).width + 28);
    x.fillStyle = 'rgba(13,17,23,.82)'; x.strokeStyle = item.color; x.lineWidth = 3;
    x.beginPath(); x.rect(2, 8, w, 48); x.fill(); x.stroke();
    x.fillStyle = '#fff'; x.textBaseline = 'middle'; x.fillText(txt, 16, 33);
    item.tex.needsUpdate = true;
  }
  function syncWaypoints(game) {
    const list = game.waypoints || [];
    const key = game.seed + '#' + list.map((w) => `${w.id}:${w.x}:${w.y}:${w.z}`).join('|');
    if (key === wpKey) return;
    wpKey = key;
    for (const it of wpItems) wpGroup.remove(it.g);
    wpItems = [];
    for (const wp of list) {
      const g = new THREE.Group(), color = wp.color, X = (wp.x + 0.5) * S, Z = (wp.y + 0.5) * S, y0 = tileY(wp.x, wp.y);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 260, 8, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide, fog: false }));
      beam.position.set(X, y0 + 130, Z); g.add(beam);
      const ring = new THREE.Mesh(new THREE.RingGeometry(2.2, 3, 32), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide }));
      ring.rotation.x = -Math.PI / 2; ring.position.set(X, y0 + 0.15, Z); g.add(ring);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 3.2, 6), new THREE.MeshLambertMaterial({ color: 0xdddddd }));
      pole.position.set(X, y0 + 1.6, Z); g.add(pole);
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.9), new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide }));
      flag.position.set(X + 0.7, y0 + 2.7, Z); g.add(flag);
      let deep = null;
      if (wp.z != null) {
        const zc = -(wp.z + 0.5) * VZ;
        deep = new THREE.Group();
        const ball = new THREE.Mesh(new THREE.SphereGeometry(S * 0.3, 16, 12), new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.9 }));
        ball.position.set(X, zc, Z); ball.renderOrder = 15; deep.add(ball);
        const line = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, -zc, 6), new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.6 }));
        line.position.set(X, zc / 2, Z); line.renderOrder = 15; deep.add(line);
        g.add(deep);
      }
      const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 64;
      const tex = new THREE.CanvasTexture(canvas);
      const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, sizeAttenuation: false }));
      label.center.set(0, 0); label.renderOrder = 30; g.add(label);
      wpGroup.add(g);
      wpItems.push({ wp, g, beam, deep, label, canvas, tex, color, X, Z, y0, txt: '' });
    }
  }
  function updateWaypoints(game, under) {
    syncWaypoints(game);
    const fp = W3.mode === 'fp', px = fp ? player.x : cam.tx, pz = fp ? player.z : cam.tz;
    const k = 0.055;
    for (const it of wpItems) {
      const d = Math.hypot(it.X - px, it.Z - pz) * (R.DX / S); // model metres
      const dist = d < 1000 ? `${Math.round(d / 10) * 10} m` : `${(d / 1000).toFixed(1)} km`;
      const depth = it.wp.z != null ? ` · ${it.wp.z * R.DZ}–${(it.wp.z + 1) * R.DZ} m deep` : '';
      wpLabel(it, `🚩 ${it.wp.name}${depth} · ${dist}`);
      it.label.scale.set(k * 8, k, 1);
      it.label.position.set(it.X + 1, under && it.wp.z != null ? -(it.wp.z + 0.5) * VZ : it.y0 + (fp ? 6 : 12), it.Z);
      it.beam.visible = !under;
      if (it.deep) it.deep.visible = under;
    }
  }

  // ---- picking --------------------------------------------------------------------------
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function groundHit(o, d, maxT) {
    let t = 0.3, prev = 0.3;
    while (t < maxT) {
      const y = o.y + d.y * t;
      if (y < heightAt(o.x + d.x * t, o.z + d.z * t)) {
        let a = prev, b = t;
        for (let k = 0; k < 10; k++) { const mid = (a + b) / 2; if (o.y + d.y * mid < heightAt(o.x + d.x * mid, o.z + d.z * mid)) b = mid; else a = mid; }
        return b;
      }
      prev = t; t += 0.25 + t * 0.012;
    }
    return null;
  }
  function pickRay(game, maxT, surfaceOnly) {
    const SB = game.sub;
    if (SB.on && W3.mode === 'survey' && !surfaceOnly) {
      const targets = [];
      for (const k of ['x', 'y', 'z']) if (slices[k].mesh.visible) targets.push(slices[k].mesh);
      targets.push(wellGroup);
      const hits = ray.intersectObjects(targets, true);
      for (const h of hits) {
        if (h.object.userData.cell != null) { const i = h.object.userData.cell; return { kind: 'cell', x: i % NX, y: ((i / NX) | 0) % NY, z: (i / R.NXY) | 0 }; }
        if (h.object.userData.slice) {
          const p = h.point, x = Math.floor(p.x / S), y = Math.floor(p.z / S), z = Math.floor(-p.y / VZ);
          const k = h.object.userData.slice;
          const cell = { kind: 'cell', x: k === 'x' ? SB.sx : x, y: k === 'y' ? SB.sy : y, z: k === 'z' ? SB.sz : z };
          if (cell.x >= 0 && cell.y >= 0 && cell.z >= 0 && cell.x < NX && cell.y < NY && cell.z < NZ) return cell;
        }
      }
    }
    ray.far = maxT;
    const bh = ray.intersectObjects([buildGroup, poolGroup], true);
    ray.far = Infinity;
    const o = ray.ray.origin, d = ray.ray.direction;
    let tg = null;
    if (SB.on && W3.mode === 'survey') { if (d.y < 0) tg = -o.y / d.y; } else tg = groundHit(o, d, maxT);
    if (bh.length && bh[0].object.userData.c != null && (tg == null || bh[0].distance < tg + 0.5)) {
      const c = bh[0].object.userData.c; return { kind: 'tile', x: c % NX, y: (c / NX) | 0, dist: bh[0].distance };
    }
    if (tg == null) return null;
    const px = o.x + d.x * tg, pz = o.z + d.z * tg;
    const x = Math.floor(px / S), y = Math.floor(pz / S);
    if (x < 0 || y < 0 || x >= NX || y >= NY) return { kind: 'outside', dist: tg };
    return { kind: 'tile', x, y, dist: tg };
  }
  W3.pick = function (cx, cy, game, surfaceOnly) {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const h = pickRay(game, 4000, surfaceOnly);
    return h && h.kind !== 'outside' ? h : null;
  };
  W3.pickCenter = function (game, reach) {
    ndc.set(0, 0); ray.setFromCamera(ndc, camera);
    return pickRay(game, reach || 90);
  };

  // ---- cameras ----------------------------------------------------------------------------
  W3.orbit = (dx, dy) => { cam.yaw -= dx * 0.006; cam.pitch = Math.max(0.12, Math.min(1.45, cam.pitch + dy * 0.005)); };
  W3.pan = (dx, dy) => {
    const s = cam.dist * 0.0018, sn = Math.sin(cam.yaw), cs = Math.cos(cam.yaw);
    cam.tx += (-cs * dx - sn * dy) * s; cam.tz += (sn * dx - cs * dy) * s;
    cam.tx = Math.max(-60, Math.min(W + 60, cam.tx)); cam.tz = Math.max(-60, Math.min(H + 60, cam.tz));
  };
  W3.move = (fwd, side) => {
    const fx = -Math.sin(cam.yaw), fz = -Math.cos(cam.yaw), k = cam.dist / 25;
    cam.tx += (fx * fwd - fz * side) * k; cam.tz += (fz * fwd + fx * side) * k;
    cam.tx = Math.max(-60, Math.min(W + 60, cam.tx)); cam.tz = Math.max(-60, Math.min(H + 60, cam.tz));
  };
  W3.zoom = (f) => { cam.dist = Math.max(25, Math.min(900, cam.dist * f)); };
  W3.rotate = (a) => { cam.yaw += a; };
  W3.focus = (x, y) => { cam.tx = (x + 0.5) * S; cam.tz = (y + 0.5) * S; };
  W3.look = (dx, dy) => { player.yaw -= dx * 0.0024; player.pitch = Math.max(-1.5, Math.min(1.5, player.pitch - dy * 0.0024)); };
  W3.setMode = (mode, game) => {
    W3.mode = mode;
    if (mode === 'survey') { cam.tx = player.x; cam.tz = player.z; cam.yaw = player.yaw; }
    if (game) W3.refreshSubsurface(game);
  };
  W3.placePlayer = (x, z, yaw) => { player.x = x; player.z = z; player.y = heightAt(x, z); player.vy = 0; if (yaw != null) player.yaw = yaw; };

  const inside = (b, x, z) => x > b.x0 - 0.4 && x < b.x1 + 0.4 && z > b.z0 - 0.4 && z < b.z1 + 0.4;
  function blocked(x, z) {
    // a building that went up around you lets you walk out; once you're clear it is solid again
    for (const b of solids) if (inside(b, x, z) && !inside(b, player.x, player.z)) return true;
    return false;
  }
  // input: {f, s, run, jump}
  W3.fpMove = function (dt, inp) {
    const sp = inp.run ? 11 : 5;
    const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
    let vx = (fx * inp.f - fz * inp.s), vz = (fz * inp.f + fx * inp.s);
    const l = Math.hypot(vx, vz); if (l > 1) { vx /= l; vz /= l; }
    const nx = player.x + vx * sp * dt, nz = player.z + vz * sp * dt;
    const lim = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    // don't walk into the lake or up cliffs
    const ok = (x, z) => !blocked(x, z) && heightAt(x, z) > LAKE.level - 0.6 && heightAt(x, z) - player.y < 2.2;
    if (ok(nx, player.z)) player.x = lim(nx, -EXT + 20, W + EXT - 20);
    if (ok(player.x, nz)) player.z = lim(nz, -EXT + 20, H + EXT - 20);
    const gy = heightAt(player.x, player.z);
    if (inp.jump && player.onGround) { player.vy = 5.2; player.onGround = false; }
    player.vy -= 16 * dt; player.y += player.vy * dt;
    if (player.y <= gy) { player.y = gy; player.vy = 0; player.onGround = true; }
    player.walking = l > 0.1 && player.onGround; player.speed = sp;
  };
  W3.resize = function (w, h) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); };

  // ---- per-frame -------------------------------------------------------------------------------
  let tAcc = 0, bob = 0;
  const tmpC = new THREE.Color();
  W3.frame = function (game, dt) {
    tAcc += dt;
    const SB = game.sub, under = SB.on && W3.mode === 'survey';
    if (W3.mode === 'fp') {
      if (player.walking) bob += dt * player.speed * 1.6;
      camera.position.set(player.x, player.y + EYE + Math.sin(bob) * 0.035, player.z);
      camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');
      device.visible = game.tool === 'computer' || W3.deviceUp || devRaise > 0.05;
    } else {
      cam.ty += (cam.tyTarget - cam.ty) * Math.min(1, dt * 4);
      const cp = Math.cos(cam.pitch), gy = under ? cam.ty : Math.max(cam.ty, heightAt(cam.tx, cam.tz));
      camera.position.set(cam.tx + cam.dist * cp * Math.sin(cam.yaw), gy + cam.dist * Math.sin(cam.pitch), cam.tz + cam.dist * cp * Math.cos(cam.yaw));
      camera.lookAt(cam.tx, gy, cam.tz);
      camera.rotation.order = 'XYZ';
      device.visible = false;
    }
    updateWaypoints(game, under);
    // field computer: held low in both hands when it is the selected slot,
    // raised to your face while it is open
    devRaise += ((W3.deviceUp ? 1 : 0) - devRaise) * Math.min(1, dt * 9);
    const a = devRaise, sway = player.walking ? Math.sin(bob) * 0.006 : 0;
    device.position.set(0.05 * (1 - a), -0.1 * (1 - a) - 0.005 * a + sway, -0.36 * (1 - a) - 0.2 * a);
    device.rotation.set(-0.32 * (1 - a), -0.06 * (1 - a), 0.02 * (1 - a));
    device.scale.setScalar(1);
    devAcc += dt;
    if (devAcc > 0.5 && device.visible && G.device) { devAcc = 0; G.device.drawMini(devCanvas.getContext('2d'), devCanvas.width, devCanvas.height); devTex.needsUpdate = true; }
    // daylight: fixed day, fixed night, or a cycle that follows the game clock —
    // at Normal speed a day lasts 20 minutes (like Minecraft). While fast-forwarding
    // the sky eases to daylight instead of strobing.
    const mode = (game.settings && game.settings.daylight) || 'day';
    if (mode === 'cycle') {
      const target = game.speed <= 1 && !(game.skipLeft > 0) ? (game.hour % 24) + (game.hourAcc || 0) : 13;
      if (W3.clock == null) W3.clock = target;
      let dd = ((target - W3.clock) % 24 + 36) % 24 - 12; // shortest way round the clock
      W3.clock = (W3.clock + dd * Math.min(1, dt * 2) + 24) % 24;
    }
    const hod = mode === 'day' ? 13.5 : mode === 'night' ? 23.5 : W3.clock;
    const ang = Math.PI * (hod - 6) / 12; // 0 at sunrise, pi at sunset
    const el = Math.sin(ang), day = smooth(-0.15, 0.35, el);
    const sdir = new THREE.Vector3(-Math.cos(ang) * 0.8, Math.max(0.08, el), -0.45).normalize();
    if (day < 0.5) sdir.set(0.3, 0.8, 0.4).normalize(); // moonlight
    sun.position.set(W / 2 + sdir.x * 600, sdir.y * 600, H / 2 + sdir.z * 600);
    sun.target.position.set(W3.mode === 'fp' ? player.x : W / 2, 0, W3.mode === 'fp' ? player.z : H / 2);
    sun.position.add(sun.target.position).sub(new THREE.Vector3(W / 2, 0, H / 2));
    const dusk = smooth(0.35, 0.05, Math.abs(el)) * (day > 0.05 ? 1 : 0);
    sun.intensity = 0.18 + 0.78 * day;
    sun.color.setRGB(1, 0.95 - dusk * 0.3, 0.86 - dusk * 0.45);
    if (day < 0.5) sun.color.setRGB(0.6, 0.7, 1.0);
    hemi.intensity = 0.32 + 0.45 * day;
    const top = new THREE.Color().setRGB(0.04 + 0.2 * day, 0.06 + 0.42 * day, 0.14 + 0.66 * day);
    const hor = new THREE.Color().setRGB(0.1 + 0.72 * day + dusk * 0.35, 0.12 + 0.76 * day + dusk * 0.1, 0.2 + 0.73 * day - dusk * 0.2);
    sky.material.uniforms.top.value.copy(top); sky.material.uniforms.hor.value.copy(hor);
    sky.material.uniforms.sunDir.value.copy(day > 0.05 ? sdir : new THREE.Vector3(0, -1, 0));
    sky.position.copy(camera.position);
    if (under) { tmpC.setRGB(0.05, 0.06, 0.09); scene.background = tmpC; sky.visible = false; scene.fog.color.copy(tmpC); sun.intensity = 0.75; hemi.intensity = 0.85; }
    else { sky.visible = true; scene.background = null; scene.fog.color.copy(hor); }
    scene.fog.far = under ? 5000 : (W3.fogFar || 1500);
    // emitters
    if (!under) {
      for (const sp of game.springs) if (Math.random() < dt * (3 + sp.flow * 0.6)) emit((sp.c % NX + 0.5) * S, baseHeight((sp.c % NX + 0.5) * S, (((sp.c / NX) | 0) + 0.5) * S), (((sp.c / NX) | 0) + 0.5) * S, sp.boiling);
      const m = game.res;
      if (Math.random() < dt * 30) {
        const c = (Math.random() * R.NXY) | 0;
        if (m.topT[c] > 55 && Math.random() < (m.topT[c] - 55) / 60) { const x = (c % NX + Math.random()) * S, z = (((c / NX) | 0) + Math.random()) * S; emit(x, heightAt(x, z), z, false); }
      }
      const producing = game.plantOut && game.plantOut.netMW > 0.1;
      game.tiles.forEach((t, c) => {
        if (!t) return;
        const x = (c % NX + 0.5) * S, z = (((c / NX) | 0) + 0.5) * S, y0 = tileY(c % NX, (c / NX) | 0);
        if (t.type === 'cooling' && producing && Math.random() < dt * 16) emit(x + (Math.random() < 0.5 ? -2.2 : 2.2), y0 + 4.6, z, true);
        if (t.type === 'bpunit' && !(t.outage > 0) && producing && Math.random() < dt * 8) emit(x + 2.5, y0 + 9.5, z, true);
        if (t.well && t.status === 'drilling' && Math.random() < dt * 2) emit(x, y0 + 1, z, false);
        if (t.well && t.status === 'heating' && Math.random() < dt * 1) emit(x, y0 + 2, z, false);
      });
    }
    const s = steam;
    for (let k = 0; k < s.N; k++) {
      if (s.life[k] <= 0) continue;
      s.life[k] -= dt;
      if (s.life[k] <= 0) { s.pos[k * 3 + 1] = -9999; continue; }
      s.pos[k * 3] += s.vel[k * 3] * dt; s.pos[k * 3 + 1] += s.vel[k * 3 + 1] * dt; s.pos[k * 3 + 2] += s.vel[k * 3 + 2] * dt;
      s.vel[k * 3 + 1] *= 1 - dt * 0.15;
    }
    s.points.geometry.attributes.position.needsUpdate = true;
    s.points.visible = !under;
    poolGroup.visible = !under;
    // build animations: rise out of the ground
    const now = performance.now();
    for (const g of buildGroup.children) {
      const t0 = anims.get(g.userData.id);
      if (t0 == null) continue;
      const p = Math.min(1, (now - t0) / 1100), e = 1 - (1 - p) ** 3;
      g.scale.set(S, S * Math.max(0.02, e), S);
      if (p >= 1) anims.delete(g.userData.id);
      else if (Math.random() < dt * 40) emit(g.position.x + (Math.random() - 0.5) * 8, g.position.y + e * 3, g.position.z + (Math.random() - 0.5) * 8, false);
    }
    // engineer avatar, visible from the survey camera
    avatar.visible = W3.mode === 'survey' && !under;
    updateYou(game, under);
    avatar.position.set(player.x, player.y, player.z);
    avatar.rotation.y = player.yaw + Math.PI;
    renderer.render(scene, camera);
  };

  G.world = W3;
})();
