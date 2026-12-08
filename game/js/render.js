/* Racetrack drawing. The track is painted once into an offscreen canvas; cars, trails
   and move choices are drawn on top every frame. Coordinates are grid cells. */
(function (RT) {
  'use strict';

  const BAKE = 40;   // pixels per cell in the pre-painted track
  const THEMES = {
    grass: { out: '#2f6b33', out2: '#357a39', inside: '#2f6b33', road: '#4b4f5a', grid: 'rgba(255,255,255,.07)', kerbA: '#e8413c', kerbB: '#f4f4f4', deco: 'tree' },
    lake:  { out: '#2f6b33', out2: '#357a39', inside: '#2a6fb0', road: '#4b4f5a', grid: 'rgba(255,255,255,.07)', kerbA: '#e8413c', kerbB: '#f4f4f4', deco: 'tree', water: true },
    city:  { out: '#262a35', out2: '#2c3140', inside: '#262a35', road: '#5a5f6d', grid: 'rgba(255,255,255,.08)', kerbA: '#f5c400', kerbB: '#1d1f26', deco: 'house' },
    snow:  { out: '#e6edf5', out2: '#f2f6fa', inside: '#e6edf5', road: '#5d6370', grid: 'rgba(255,255,255,.10)', kerbA: '#e8413c', kerbB: '#f4f4f4', deco: 'pine' }
  };

  const R = {};
  let cv = null, ctx = null, dpr = 1, W = 0, H = 0;
  const baked = new Map();
  const cam = { c: 16, ox: 0, oy: 0, ready: false };

  function hash(x, y, k = 0) {
    let h = (x * 374761393 + y * 668265263 + k * 2246822519) | 0;
    h = (h ^ (h >>> 13)) * 1274126177 | 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function bake(T) {
    const key = T.id + (T.hazards ? '+h' : '');
    if (baked.has(key)) return baked.get(key);
    const th = THEMES[T.theme] || THEMES.grass;
    const c = document.createElement('canvas');
    c.width = T.w * BAKE; c.height = T.h * BAKE;
    const g = c.getContext('2d'), B = BAKE;
    const road = (x, y) => RT.isRoad(T, x, y);
    const inside = (x, y) => x >= 0 && y >= 0 && x < T.w && y < T.h && T.inside[y * T.w + x] === 1;

    // ground: mown stripes outside, water or ground inside
    for (let y = 0; y < T.h; y++) for (let x = 0; x < T.w; x++) {
      if (road(x, y)) continue;
      const water = th.water && inside(x, y);
      g.fillStyle = water ? th.inside : ((Math.floor(x / 2) + Math.floor(y / 2)) % 2 ? th.out : th.out2);
      g.fillRect(x * B, y * B, B, B);
    }
    if (th.water) {           // ripples on the lake
      g.strokeStyle = 'rgba(255,255,255,.22)'; g.lineWidth = 2;
      for (let y = 0; y < T.h; y++) for (let x = 0; x < T.w; x++) {
        if (!inside(x, y) || hash(x, y, 1) > 0.18) continue;
        const px = x * B + B * 0.2, py = y * B + B * 0.5;
        g.beginPath(); g.moveTo(px, py);
        g.quadraticCurveTo(px + B * 0.15, py - B * 0.15, px + B * 0.3, py);
        g.quadraticCurveTo(px + B * 0.45, py + B * 0.15, px + B * 0.6, py);
        g.stroke();
      }
    }

    // decorations, kept away from the road
    const nearRoad = (x, y) => { for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (road(x + dx, y + dy)) return true; return false; };
    for (let y = 0; y < T.h; y++) for (let x = 0; x < T.w; x++) {
      if (road(x, y) || nearRoad(x, y) || (th.water && inside(x, y))) continue;
      if (hash(x, y, 2) > 0.16) continue;
      const cx = (x + 0.5) * B, cy = (y + 0.5) * B, r = B * (0.32 + hash(x, y, 3) * 0.18);
      if (th.deco === 'tree') {
        g.fillStyle = 'rgba(0,0,0,.18)'; g.beginPath(); g.arc(cx + 4, cy + 5, r, 0, 7); g.fill();
        g.fillStyle = '#1f5a27'; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill();
        g.fillStyle = '#2f7a35'; g.beginPath(); g.arc(cx - r * 0.3, cy - r * 0.3, r * 0.55, 0, 7); g.fill();
      } else if (th.deco === 'pine') {
        g.fillStyle = 'rgba(80,100,130,.18)'; g.beginPath(); g.ellipse(cx + 3, cy + r * 0.9, r * 0.8, r * 0.25, 0, 0, 7); g.fill();
        g.fillStyle = '#2d5e45';
        g.beginPath(); g.moveTo(cx, cy - r * 1.2); g.lineTo(cx + r * 0.8, cy + r * 0.8); g.lineTo(cx - r * 0.8, cy + r * 0.8); g.closePath(); g.fill();
        g.fillStyle = '#fff'; g.beginPath(); g.moveTo(cx, cy - r * 1.2); g.lineTo(cx + r * 0.3, cy - r * 0.45); g.lineTo(cx - r * 0.3, cy - r * 0.45); g.closePath(); g.fill();
      } else if (th.deco === 'house') {
        const s = B * (0.55 + hash(x, y, 4) * 0.3);
        g.fillStyle = '#1b1e27'; g.fillRect(cx - s / 2 + 3, cy - s / 2 + 3, s, s);
        g.fillStyle = ['#4a5468', '#55607a', '#3f4a5e'][Math.floor(hash(x, y, 5) * 3)]; g.fillRect(cx - s / 2, cy - s / 2, s, s);
        g.fillStyle = 'rgba(255,214,120,.75)';
        for (let i = 0; i < 4; i++) if (hash(x, y, 6 + i) > 0.45) g.fillRect(cx - s / 2 + 4 + (i % 2) * s / 2, cy - s / 2 + 4 + Math.floor(i / 2) * s / 2, s / 2 - 8, s / 2 - 8);
      }
    }

    // road, with a faint grid of the squares you can stop on
    g.fillStyle = th.road;
    for (let y = 0; y < T.h; y++) for (let x = 0; x < T.w; x++) if (road(x, y)) g.fillRect(x * B, y * B, B, B);
    g.fillStyle = 'rgba(255,255,255,.035)';
    for (let y = 0; y < T.h; y++) for (let x = 0; x < T.w; x++) if (road(x, y) && hash(x, y, 9) > 0.5) g.fillRect(x * B, y * B, B, B);
    g.strokeStyle = th.grid; g.lineWidth = 1;
    for (let y = 0; y < T.h; y++) for (let x = 0; x < T.w; x++) if (road(x, y)) g.strokeRect(x * B + 0.5, y * B + 0.5, B - 1, B - 1);

    // kerbs along every road edge
    const K = Math.round(B * 0.16);
    for (let y = 0; y < T.h; y++) for (let x = 0; x < T.w; x++) {
      if (!road(x, y)) continue;
      const stripe = (x + y) % 2 ? th.kerbA : th.kerbB;
      g.fillStyle = stripe;
      if (!road(x, y - 1)) g.fillRect(x * B, y * B, B, K);
      if (!road(x, y + 1)) g.fillRect(x * B, (y + 1) * B - K, B, K);
      if (!road(x - 1, y)) g.fillRect(x * B, y * B, K, B);
      if (!road(x + 1, y)) g.fillRect((x + 1) * B - K, y * B, K, B);
    }

    // start / finish: one straight chequered line across the road, through the points
    // the cars start on, like the line you rule on paper
    {
      const Ln = T.line, q = B / 5, thick = 2 * q;
      const a0 = (Ln.lo - 0.5) * B, a1 = (Ln.hi + 0.5) * B;
      const c0 = ((Ln.vertical ? Ln.x : Ln.y) + 0.5) * B - thick / 2;
      g.fillStyle = 'rgba(0,0,0,.35)';
      if (Ln.vertical) g.fillRect(c0 - 2, a0, thick + 4, a1 - a0); else g.fillRect(a0, c0 - 2, a1 - a0, thick + 4);
      for (let i = 0; i * q < a1 - a0; i++) for (let j = 0; j < 2; j++) {
        g.fillStyle = (i + j) % 2 ? '#15161a' : '#f4f5f7';
        const len = Math.min(q, a1 - a0 - i * q);
        if (Ln.vertical) g.fillRect(c0 + j * q, a0 + i * q, q, len); else g.fillRect(a0 + i * q, c0 + j * q, len, q);
      }
    }

    // direction chevrons
    g.strokeStyle = 'rgba(255,255,255,.28)'; g.lineWidth = B * 0.12; g.lineCap = 'round'; g.lineJoin = 'round';
    for (const a of T.arrows) {
      g.save(); g.translate((a.x + 0.5) * B, (a.y + 0.5) * B); g.rotate(a.a);
      g.beginPath(); g.moveTo(-B * 0.35, -B * 0.5); g.lineTo(B * 0.25, 0); g.lineTo(-B * 0.35, B * 0.5); g.stroke();
      g.restore();
    }

    // hazards
    for (let y = 0; y < T.h; y++) for (let x = 0; x < T.w; x++) {
      const hz = T.hazard[y * T.w + x];
      if (!hz) continue;
      const cx = (x + 0.5) * B, cy = (y + 0.5) * B;
      if (hz === 1) {
        g.fillStyle = '#121216';
        for (let i = 0; i < 4; i++) { g.beginPath(); g.arc(cx + (hash(x, y, 20 + i) - 0.5) * B * 0.5, cy + (hash(x, y, 30 + i) - 0.5) * B * 0.5, B * (0.22 + hash(x, y, 40 + i) * 0.15), 0, 7); g.fill(); }
        const gr = g.createLinearGradient(cx - B * 0.3, cy - B * 0.3, cx + B * 0.3, cy + B * 0.3);
        gr.addColorStop(0, 'rgba(120,80,255,.35)'); gr.addColorStop(0.5, 'rgba(60,220,200,.3)'); gr.addColorStop(1, 'rgba(255,200,60,.3)');
        g.fillStyle = gr; g.beginPath(); g.arc(cx - B * 0.08, cy - B * 0.08, B * 0.2, 0, 7); g.fill();
      } else {
        const s = T.samples[Math.floor(T.prog[y * T.w + x] / 0.25) % T.samples.length];
        g.fillStyle = 'rgba(255,200,0,.25)'; g.fillRect(x * B + 2, y * B + 2, B - 4, B - 4);
        g.save(); g.translate(cx, cy); g.rotate(Math.atan2(s.ty, s.tx));
        g.strokeStyle = '#ffd21f'; g.lineWidth = B * 0.11; g.lineCap = 'round';
        for (const o of [-0.2, 0.15]) { g.beginPath(); g.moveTo(o * B - B * 0.15, -B * 0.25); g.lineTo(o * B + B * 0.1, 0); g.lineTo(o * B - B * 0.15, B * 0.25); g.stroke(); }
        g.restore();
      }
    }
    baked.set(key, c);
    return c;
  }

  R.init = canvas => { cv = canvas; ctx = cv.getContext('2d'); R.resize(); };

  R.resize = () => {
    if (!cv) return;
    const r = cv.parentElement.getBoundingClientRect();
    dpr = Math.min(3, globalThis.devicePixelRatio || 1);
    W = Math.max(1, r.width); H = Math.max(1, r.height);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    cv.style.width = W + 'px'; cv.style.height = H + 'px';
    cam.ready = false;
  };

  function targetCam(T, zoom, fx, fy) {
    const pad = 4, fit = Math.min((W - pad * 2) / T.w, (H - pad * 2) / T.h);
    if (!zoom || fit >= 22) return { c: fit, ox: (W - T.w * fit) / 2, oy: (H - T.h * fit) / 2 };
    const c = Math.min(28, Math.max(fit * 2, 18));
    let ox = W / 2 - (fx + 0.5) * c, oy = H / 2 - (fy + 0.5) * c;
    ox = T.w * c <= W ? (W - T.w * c) / 2 : Math.min(pad, Math.max(W - T.w * c - pad, ox));
    oy = T.h * c <= H ? (H - T.h * c) / 2 : Math.min(pad, Math.max(H - T.h * c - pad, oy));
    return { c, ox, oy };
  }

  R.canZoom = T => Math.min((W - 8) / T.w, (H - 8) / T.h) < 22;
  R.smallView = T => Math.min((W - 8) / T.w, (H - 8) / T.h) < 13;   // squares too small to tap: follow the car by default

  // Screen point -> fractional cell coordinates.
  R.toCell = (clientX, clientY) => {
    const r = cv.getBoundingClientRect();
    return { x: (clientX - r.left - cam.ox) / cam.c - 0.5, y: (clientY - r.top - cam.oy) / cam.c - 0.5 };
  };

  function car(x, y, ang, color, label, glow, t, side) {
    const c = cam.c, px = cam.ox + (x + 0.5) * c, py = cam.oy + (y + 0.5) * c;
    if (glow) {
      ctx.fillStyle = color + '55';
      ctx.beginPath(); ctx.arc(px, py, c * (0.85 + 0.15 * Math.sin(t / 180)), 0, 7); ctx.fill();
    }
    ctx.save(); ctx.translate(px, py); ctx.rotate(ang);
    const L = c * 0.95, Wd = c * 0.6;
    ctx.fillStyle = 'rgba(0,0,0,.35)'; roundRect(-L / 2 + 2, -Wd / 2 + 3, L, Wd, Wd * 0.35); ctx.fill();
    ctx.fillStyle = '#16161c';                                         // wheels
    for (const [wx, wy] of [[-0.28, -0.36], [0.24, -0.36], [-0.28, 0.36], [0.24, 0.36]]) ctx.fillRect(wx * L - c * 0.09, wy * c * 0.95 - c * 0.06, c * 0.18, c * 0.12);
    ctx.fillStyle = color; roundRect(-L / 2, -Wd / 2, L, Wd, Wd * 0.35); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = Math.max(1, c * 0.06); ctx.stroke();
    ctx.fillStyle = 'rgba(20,24,40,.85)'; roundRect(L * 0.02, -Wd * 0.32, L * 0.22, Wd * 0.64, Wd * 0.12); ctx.fill();
    ctx.restore();
    if (label && c >= 12) {
      ctx.fillStyle = '#fff'; ctx.font = `700 ${Math.round(c * 0.42)}px system-ui, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      // above the car, or beside it when another car sits right above
      const lx = side ? px - c * 0.62 : px, ly = side ? py : py - c * 0.85;
      if (side) ctx.textAlign = 'right';
      ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = 3; ctx.strokeText(label, lx, ly); ctx.fillText(label, lx, ly);
    }
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  const P = (x, y) => [cam.ox + (x + 0.5) * cam.c, cam.oy + (y + 0.5) * cam.c];

  function trail(tr, color, alpha, dash) {
    if (tr.length < 2) return;
    ctx.save(); ctx.globalAlpha = alpha; ctx.strokeStyle = color; ctx.lineWidth = Math.max(1.5, cam.c * 0.12);
    ctx.lineJoin = 'round'; if (dash) ctx.setLineDash([cam.c * 0.3, cam.c * 0.25]);
    ctx.beginPath(); ctx.moveTo(...P(tr[0][0], tr[0][1]));
    for (let i = 1; i < tr.length; i++) ctx.lineTo(...P(tr[i][0], tr[i][1]));
    ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = color;
    for (let i = 0; i < tr.length; i++) { ctx.beginPath(); ctx.arc(...P(tr[i][0], tr[i][1]), Math.max(1.5, cam.c * 0.1), 0, 7); ctx.fill(); }
    ctx.restore();
  }

  // G: { state, track, now, focus: [x, y], zoom, options, hover, ghost, anim, labels, hints }
  R.frame = G => {
    if (!ctx || !G.state) return;
    const T = G.track, S = G.state;
    const tc = targetCam(T, G.zoom, G.focus[0], G.focus[1]);
    if (!cam.ready) { Object.assign(cam, tc); cam.ready = true; }
    else { const k = 0.18; cam.c += (tc.c - cam.c) * k; cam.ox += (tc.ox - cam.ox) * k; cam.oy += (tc.oy - cam.oy) * k; }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const th = THEMES[T.theme] || THEMES.grass;
    ctx.fillStyle = th.out; ctx.fillRect(0, 0, W, H);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(bake(T), cam.ox, cam.oy, T.w * cam.c, T.h * cam.c);

    if (G.ghost) {
      trail(G.ghost, '#ffffff', 0.35, true);
      const gi = Math.min(G.ghost.length - 1, S.players[0].moves);
      const [gx, gy] = G.ghost[gi], [nx, ny] = G.ghost[Math.min(G.ghost.length - 1, gi + 1)];
      ctx.globalAlpha = 0.45; car(gx, gy, Math.atan2(ny - gy, nx - gx), '#d0d6e6', '', false, G.now); ctx.globalAlpha = 1;
    }

    S.players.forEach((p, i) => trail(p.trail.concat([[p.x, p.y]]), p.color, i === S.cur ? 0.75 : 0.5));

    // where cars crashed: a small burst in the driver's colour
    for (const p of S.players) for (const [x, y] of p.marks || []) {
      const [cx, cy] = P(x, y), r = cam.c * 0.42;
      ctx.save(); ctx.strokeStyle = p.color; ctx.lineWidth = Math.max(1.5, cam.c * 0.09); ctx.lineCap = 'round';
      ctx.beginPath();
      for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4 + 0.2, r0 = k % 2 ? r * 0.55 : r * 0.35; ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); ctx.lineTo(cx + Math.cos(a) * (k % 2 ? r * 0.85 : r), cy + Math.sin(a) * (k % 2 ? r * 0.85 : r)); }
      ctx.stroke(); ctx.restore();
    }

    // move choices for a player choosing here
    if (G.options) {
      const p = S.players[S.cur], c = cam.c, hints = G.hints !== false;
      const [mx, my] = P(p.x + p.vx, p.y + p.vy);
      ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(mx - c * 0.25, my); ctx.lineTo(mx + c * 0.25, my); ctx.moveTo(mx, my - c * 0.25); ctx.lineTo(mx, my + c * 0.25); ctx.stroke();
      for (const o of G.options) {
        const [ox, oy] = P(o.x, o.y), hov = G.hover && G.hover.ax === o.ax && G.hover.ay === o.ay;
        if (!hints) {
          // no hints: every point looks the same, on the road or not
          ctx.fillStyle = hov ? 'rgba(255,255,255,.55)' : 'rgba(255,255,255,.14)';
          ctx.beginPath(); ctx.arc(ox, oy, c * (hov ? 0.42 : 0.3), 0, 7); ctx.fill();
          ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = Math.max(1.5, c * 0.07); ctx.stroke();
        } else if (o.ok) {
          ctx.fillStyle = hov ? 'rgba(80,255,140,.75)' : 'rgba(60,230,120,.38)';
          ctx.beginPath(); ctx.arc(ox, oy, c * (hov ? 0.46 : 0.38), 0, 7); ctx.fill();
          ctx.strokeStyle = 'rgba(160,255,190,.95)'; ctx.lineWidth = Math.max(1.5, c * 0.08); ctx.stroke();
        } else {
          ctx.strokeStyle = 'rgba(255,80,80,.55)'; ctx.lineWidth = Math.max(1, c * 0.07);
          const r = c * 0.18;
          ctx.beginPath(); ctx.moveTo(ox - r, oy - r); ctx.lineTo(ox + r, oy + r); ctx.moveTo(ox + r, oy - r); ctx.lineTo(ox - r, oy + r); ctx.stroke();
        }
      }
      if (G.hover) {
        const o = G.options.find(q => q.ax === G.hover.ax && q.ay === G.hover.ay);
        if (o) {
          ctx.strokeStyle = !hints ? 'rgba(255,255,255,.85)' : o.ok ? 'rgba(160,255,190,.9)' : 'rgba(255,90,90,.8)'; ctx.lineWidth = Math.max(2, c * 0.1); ctx.setLineDash([c * 0.2, c * 0.15]);
          ctx.beginPath(); ctx.moveTo(...P(p.x, p.y)); ctx.lineTo(...P(o.x, o.y)); ctx.stroke(); ctx.setLineDash([]);
        }
      }
    }

    // cars, animated along their last move
    S.players.forEach((p, i) => {
      let x = p.x, y = p.y;
      const a = G.anim && G.anim[i];
      if (a) {
        const k = Math.min(1, (G.now - a.t0) / a.dur), e = 1 - Math.pow(1 - k, 3);
        x = a.from[0] + (p.x - a.from[0]) * e; y = a.from[1] + (p.y - a.from[1]) * e;
      }
      let ang;
      if (p.vx || p.vy) ang = Math.atan2(p.vy, p.vx);
      else {
        const k = p.y * T.w + p.x, s = T.samples[Math.floor(Math.max(0, T.prog[k]) / 0.25) % T.samples.length];
        ang = Math.atan2(s.ty, s.tx);
      }
      const crowded = S.players.some((q, j) => j !== i && Math.abs(q.x - p.x) < 1 && q.y >= p.y - 1.5 && q.y < p.y);
      car(x, y, ang, p.color, G.labels ? p.name.slice(0, 10) : '', i === S.cur && !S.over, G.now, crowded);
    });
  };

  R.cam = cam;
  // Small static picture of a track, for the track picker.
  R.thumb = (canvas, trackId) => {
    const T = RT.getTrack(trackId, false), img = bake(T);
    const g = canvas.getContext('2d');
    g.imageSmoothingEnabled = true;
    g.drawImage(img, 0, 0, canvas.width, canvas.height);
  };
  RT.render = R;
})(globalThis.RT || (globalThis.RT = {}));
