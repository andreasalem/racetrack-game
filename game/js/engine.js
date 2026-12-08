/* Racetrack engine: tracks, rules and race state. Pure logic, no DOM.
   Runs in the browser (window.RT) and in Node tests (globalThis.RT). */
(function (RT) {
  'use strict';

  const PROTO = 2;              // network protocol version
  const STEP = 0.25;            // centerline sample spacing, in cells

  /* ---------------- track building ---------------- */

  // Closed Catmull-Rom spline through control points [x, y, halfWidth?].
  function spline(pts, defHw) {
    const n = pts.length, out = [];
    const P = i => pts[(i + n) % n];
    for (let i = 0; i < n; i++) {
      const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
      const h1 = p1[2] ?? defHw, h2 = p2[2] ?? defHw;
      for (let k = 0; k < 24; k++) {
        const t = k / 24, t2 = t * t, t3 = t2 * t;
        const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
        out.push({ x: f(p0[0], p1[0], p2[0], p3[0]), y: f(p0[1], p1[1], p2[1], p3[1]), hw: h1 + (h2 - h1) * t });
      }
    }
    return out;
  }

  // Resample a closed polyline at equal arc-length spacing; adds s (distance) and the unit tangent.
  function resample(poly) {
    const n = poly.length, seg = [];
    let L = 0;
    for (let i = 0; i < n; i++) {
      const a = poly[i], b = poly[(i + 1) % n];
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      seg.push({ a, b, d, s0: L });
      L += d;
    }
    const out = [];
    let j = 0;
    for (let s = 0; s < L - 1e-9; s += STEP) {
      while (j < seg.length - 1 && seg[j].s0 + seg[j].d < s) j++;
      const g = seg[j], t = g.d ? (s - g.s0) / g.d : 0;
      out.push({ s, x: g.a.x + (g.b.x - g.a.x) * t, y: g.a.y + (g.b.y - g.a.y) * t, hw: g.a.hw + (g.b.hw - g.a.hw) * t });
    }
    const m = out.length;
    for (let i = 0; i < m; i++) {
      const a = out[(i - 1 + m) % m], b = out[(i + 1) % m];
      const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      out[i].tx = (b.x - a.x) / d; out[i].ty = (b.y - a.y) / d;
    }
    return { samples: out, L };
  }

  const cache = new Map();

  function getTrack(id, hazards) {
    const key = id + '|' + (hazards ? 1 : 0);
    if (!cache.has(key)) {
      const def = RT.TRACKS.find(t => t.id === id);
      if (!def) throw new Error('Unknown track ' + id);
      cache.set(key, buildTrack(def, !!hazards));
    }
    return cache.get(key);
  }

  function buildTrack(def, withHazards) {
    const { w, h } = def;
    const { samples, L } = resample(spline(def.pts, def.hw));
    const road = new Uint8Array(w * h), prog = new Float32Array(w * h).fill(-1);
    const near = new Int32Array(w * h).fill(-1);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let best = 1e9, bi = -1;
      for (let i = 0; i < samples.length; i++) {
        const p = samples[i], d = (x - p.x) * (x - p.x) + (y - p.y) * (y - p.y);
        if (d < best) { best = d; bi = i; }
      }
      const k = y * w + x;
      near[k] = bi;
      if (Math.sqrt(best) <= samples[bi].hw) { road[k] = 1; prog[k] = samples[bi].s; }
    }

    // grass enclosed by the road (the infield): not reachable from the border
    const inside = new Uint8Array(w * h).fill(1);
    const stack = [];
    for (let x = 0; x < w; x++) { stack.push([x, 0], [x, h - 1]); }
    for (let y = 0; y < h; y++) { stack.push([0, y], [w - 1, y]); }
    while (stack.length) {
      const [x, y] = stack.pop();
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const k = y * w + x;
      if (!inside[k] || road[k]) continue;
      inside[k] = 0;
      stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
    }
    for (let k = 0; k < w * h; k++) if (road[k]) inside[k] = 0;

    const T = { id: def.id, name: def.name, w, h, L, samples, road, prog, inside, theme: def.theme || 'grass', hazards: withHazards };

    // start / finish line at s = 0
    const s0 = samples[0];
    T.line = { x: s0.x, y: s0.y, nx: -s0.ty, ny: s0.tx, tx: s0.tx, ty: s0.ty, hw: s0.hw };

    // start grid: two rows of two, behind the line
    T.grid = [];
    const used = new Set();
    for (const [back, side] of [[1.5, -1], [1.5, 1], [3.5, -1], [3.5, 1], [5.5, -1], [5.5, 1], [1.5, 0], [3.5, 0]]) {
      const cx = s0.x - s0.tx * back + T.line.nx * side * Math.min(1.2, s0.hw * 0.45);
      const cy = s0.y - s0.ty * back + T.line.ny * side * Math.min(1.2, s0.hw * 0.45);
      const gx = Math.round(cx), gy = Math.round(cy), k = gy * w + gx;
      if (isRoad(T, gx, gy) && !used.has(k)) { used.add(k); T.grid.push([gx, gy]); }
    }

    // hazards: 1 = oil (no steering next turn), 2 = boost pad (±2 next turn)
    T.hazard = new Uint8Array(w * h);
    if (withHazards) {
      for (const hz of def.hazards || []) {
        const sp = samples[Math.floor(hz.at * samples.length) % samples.length];
        const px = sp.x - sp.ty * hz.off, py = sp.y + sp.tx * hz.off;
        const r = hz.r ?? 1.2;
        for (let y = Math.floor(py - r); y <= Math.ceil(py + r); y++)
          for (let x = Math.floor(px - r); x <= Math.ceil(px + r); x++) {
            if (!isRoad(T, x, y) || Math.hypot(x - px, y - py) > r) continue;
            if (T.grid.some(g => g[0] === x && g[1] === y)) continue;
            T.hazard[y * w + x] = hz.type === 'boost' ? 2 : 1;
          }
      }
    }

    // arrows along the centerline, for drawing
    T.arrows = [];
    const every = Math.max(8, Math.round(L / 14));
    for (let s = every / 2; s < L - 2; s += every) {
      const p = samples[Math.floor(s / STEP)];
      T.arrows.push({ x: p.x, y: p.y, a: Math.atan2(p.ty, p.tx) });
    }
    return T;
  }

  function isRoad(T, x, y) {
    return x >= 0 && y >= 0 && x < T.w && y < T.h && T.road[y * T.w + x] === 1;
  }

  // The straight line between two grid points must stay on the road.
  function segmentOk(T, x0, y0, x1, y1) {
    const dx = x1 - x0, dy = y1 - y0;
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) * 4));
    for (let i = 1; i <= n; i++) {
      if (!isRoad(T, Math.round(x0 + dx * i / n), Math.round(y0 + dy * i / n))) return false;
    }
    return isRoad(T, x0, y0);
  }

  // Signed progress along the track between two road cells (shortest way round).
  function progDelta(T, x0, y0, x1, y1) {
    let d = T.prog[y1 * T.w + x1] - T.prog[y0 * T.w + x0];
    if (d > T.L / 2) d -= T.L;
    if (d < -T.L / 2) d += T.L;
    return d;
  }

  /* ---------------- race state ---------------- */

  const COLORS = ['#ff4d4d', '#4d8dff', '#2ec27e', '#f5b700', '#b06bff', '#ff8a3d'];

  // cfg: { trackId, laps, hazards, players: [{ name, color, kind: 'human'|'bot', level, seat }] }
  function newRace(cfg) {
    const T = getTrack(cfg.trackId, cfg.hazards);
    const n = cfg.players.length;
    const players = cfg.players.map((p, i) => {
      // whoever moves last gets the best grid slot, to balance moving first
      const [x, y] = T.grid[(n - 1 - i) % T.grid.length];
      let P = T.prog[y * T.w + x];
      if (P > T.L / 2) P -= T.L;
      return {
        name: p.name, color: p.color || COLORS[i % COLORS.length], kind: p.kind || 'human',
        level: p.level || 'medium', seat: p.seat ?? String(i), auto: false,
        x, y, vx: 0, vy: 0, P, trail: [[x, y]], moves: 0, crashes: 0,
        skid: false, boost: false, stall: 0, done: false, time: null
      };
    });
    return {
      v: PROTO, trackId: cfg.trackId, laps: cfg.laps || 1, hazards: !!cfg.hazards,
      players, cur: 0, round: 1, finishing: false, over: false, seq: 0
    };
  }

  function target(state) { return state.laps * getTrack(state.trackId, state.hazards).L; }

  function occupied(state, pi, x, y) {
    return state.players.some((q, j) => j !== pi && !q.done && q.x === x && q.y === y);
  }

  // The moves a player can choose from now. Each: { ax, ay, x, y, ok }.
  function options(state, pi) {
    const T = getTrack(state.trackId, state.hazards), p = state.players[pi];
    const r = p.skid ? 0 : p.boost ? 2 : 1, out = [];
    for (let ay = -r; ay <= r; ay++) for (let ax = -r; ax <= r; ax++) {
      const x = p.x + p.vx + ax, y = p.y + p.vy + ay;
      const ok = segmentOk(T, p.x, p.y, x, y) && !occupied(state, pi, x, y);
      out.push({ ax, ay, x, y, ok });
    }
    return out;
  }

  function canMove(state, pi) { return options(state, pi).some(o => o.ok); }

  // Current player chooses acceleration (ax, ay). Returns { ok, events } and mutates state.
  function move(state, ax, ay) {
    if (state.over) return { ok: false, events: [] };
    const pi = state.cur, p = state.players[pi];
    const opt = options(state, pi).find(o => o.ax === ax && o.ay === ay);
    if (!opt || !opt.ok) return { ok: false, events: [] };
    const T = getTrack(state.trackId, state.hazards), events = [];
    const before = p.P;
    p.P += progDelta(T, p.x, p.y, opt.x, opt.y);
    p.vx += ax; p.vy += ay; p.x = opt.x; p.y = opt.y;
    p.trail.push([p.x, p.y]);
    p.moves++;
    p.skid = false; p.boost = false;
    const hz = T.hazard[p.y * T.w + p.x];
    if (hz === 1) { p.skid = true; events.push({ type: 'oil', pi }); }
    if (hz === 2) { p.boost = true; events.push({ type: 'boost', pi }); }
    events.unshift({ type: 'move', pi, ax, ay });
    const goal = target(state);
    if (!p.done && p.P >= goal) {
      const t = (goal - before) / (p.P - before);
      p.done = true; p.time = Math.round((p.moves - 1 + t) * 1000) / 1000;
      state.finishing = true;
      events.push({ type: 'finish', pi, time: p.time });
    } else if (state.laps > 1 && Math.floor(before / T.L) < Math.floor(p.P / T.L) && p.P > 0) {
      events.push({ type: 'lap', pi, lap: Math.floor(p.P / T.L) + 1 });
    }
    advance(state, events);
    state.seq++;
    return { ok: true, events };
  }

  // Hand the turn to the next player; resolves crashes of players who cannot move.
  function advance(state, events) {
    const n = state.players.length;
    for (let guard = 0; guard < n * 4; guard++) {
      let next = state.cur + 1;
      if (next >= n) {
        next = 0; state.round++;
        if (state.finishing) { state.over = true; events.push({ type: 'over' }); return; }
      }
      state.cur = next;
      const p = state.players[next];
      if (p.done) continue;
      if (p.stall > 0) {               // still recovering from a crash: miss this turn
        p.stall--; p.moves++;
        p.trail.push([p.x, p.y]);
        events.push({ type: 'stall', pi: next });
        continue;
      }
      if (canMove(state, next)) return;
      // crash: the car stops dead, loses this turn and misses the next one
      p.vx = 0; p.vy = 0; p.skid = false; p.boost = false;
      p.moves++; p.crashes++; p.stall = 1;
      p.trail.push([p.x, p.y]);
      events.push({ type: 'crash', pi: next });
    }
    if (state.players.every(p => p.done)) { state.over = true; events.push({ type: 'over' }); }
  }

  // Final or current standings: finished by time, then by distance covered.
  function standings(state) {
    const goal = target(state);
    const rows = state.players.map((p, pi) => ({ pi, name: p.name, color: p.color, done: p.done, time: p.time, moves: p.moves, frac: Math.max(0, Math.min(1, p.P / goal)) }));
    rows.sort((a, b) => (a.done !== b.done) ? (a.done ? -1 : 1) : a.done ? a.time - b.time : b.frac - a.frac);
    rows.forEach((r, i) => { r.place = (i > 0 && r.done && rows[i - 1].done && rows[i - 1].time === r.time) ? rows[i - 1].place : i + 1; });
    return rows;
  }

  function lapOf(state, pi) {
    const T = getTrack(state.trackId, state.hazards), p = state.players[pi];
    return Math.min(state.laps, Math.max(1, Math.floor(p.P / T.L) + 1));
  }

  Object.assign(RT, { PROTO, COLORS, getTrack, buildTrack, isRoad, segmentOk, progDelta, newRace, options, canMove, move, standings, lapOf, target });
})(globalThis.RT || (globalThis.RT = {}));
