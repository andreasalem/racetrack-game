/* Racetrack engine: tracks, rules and race state. Pure logic, no DOM.
   Runs in the browser (window.RT) and in Node tests (globalThis.RT). */
(function (RT) {
  'use strict';

  const PROTO = 3;              // network protocol version (3: start line, hints, crash marks)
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

    // start / finish line: straight across the road at the first control point, along a
    // grid line, the way you draw it on paper. Road running left-right -> the line is vertical.
    const s0 = samples[0];
    const vertical = Math.abs(s0.tx) >= Math.abs(s0.ty);
    const lx = Math.round(s0.x), ly = Math.round(s0.y);
    T.line = { vertical, x: lx, y: ly, dir: Math.sign(vertical ? s0.tx : s0.ty) || 1, cells: [] };
    for (const step of [1, -1]) {
      for (let k = step === 1 ? 0 : -1; ; k += step) {
        const cx = vertical ? lx : lx + k, cy = vertical ? ly + k : ly;
        if (!isRoad(T, cx, cy)) break;
        T.line.cells.push([cx, cy]);
      }
    }
    const across = c => vertical ? c[1] : c[0];
    T.line.cells.sort((a, b) => across(a) - across(b));
    T.line.lo = across(T.line.cells[0]); T.line.hi = across(T.line.cells[T.line.cells.length - 1]);

    // everyone starts ON the line, side by side: middle of the road first, then outwards
    const mid = (T.line.lo + T.line.hi) / 2;
    T.grid = T.line.cells.slice().sort((a, b) => Math.abs(across(a) - mid) - Math.abs(across(b) - mid) || across(a) - across(b));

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

  // If a move from (x0,y0) to (x1,y1) crosses or touches the start/finish line going forward,
  // returns how far along the move (0..1] that happens; otherwise null.
  function crossesLine(T, x0, y0, x1, y1) {
    const Ln = T.line, a0 = Ln.vertical ? x0 : y0, a1 = Ln.vertical ? x1 : y1, c = Ln.vertical ? Ln.x : Ln.y;
    if (!((a0 - c) * Ln.dir < 0 && (a1 - c) * Ln.dir >= 0)) return null;
    const t = (c - a0) / (a1 - a0);
    const at = Ln.vertical ? y0 + (y1 - y0) * t : x0 + (x1 - x0) * t;
    return at >= Ln.lo - 0.5 && at <= Ln.hi + 0.5 ? t : null;
  }

  // Signed progress along the track between two road cells (shortest way round).
  function progDelta(T, x0, y0, x1, y1) {
    let d = T.prog[y1 * T.w + x1] - T.prog[y0 * T.w + x0];
    if (d > T.L / 2) d -= T.L;
    if (d < -T.L / 2) d += T.L;
    return d;
  }

  /* ---------------- race state ---------------- */

  const COLORS = ['#ff453a', '#0a84ff', '#30d158', '#ffd60a', '#bf5af2', '#ff9f0a'];

  // cfg: { trackId, laps, hazards, hints, players: [{ name, color, kind: 'human'|'bot', level, seat }] }
  // hints: true = only legal moves can be picked; false = you judge, and an off-road move crashes.
  function newRace(cfg) {
    const T = getTrack(cfg.trackId, cfg.hazards);
    const players = cfg.players.map((p, i) => {
      const [x, y] = T.grid[i % T.grid.length];
      return {
        name: p.name, color: p.color || COLORS[i % COLORS.length], kind: p.kind || 'human',
        level: p.level || 'medium', seat: p.seat ?? String(i), auto: false,
        x, y, vx: 0, vy: 0, P: 0, trail: [[x, y]], moves: 0, crashes: 0, marks: [],
        skid: false, boost: false, stall: 0, done: false, time: null
      };
    });
    return {
      v: PROTO, trackId: cfg.trackId, laps: cfg.laps || 1, hazards: !!cfg.hazards, hints: cfg.hints !== false,
      players, cur: 0, round: 1, finishing: false, over: false, seq: 0
    };
  }

  // A crash: the car stops dead where it is, loses this turn and misses the next one.
  function crash(p, pi, events, why) {
    p.vx = 0; p.vy = 0; p.skid = false; p.boost = false;
    p.moves++; p.crashes++; p.stall = 1;
    p.trail.push([p.x, p.y]); p.marks.push([p.x, p.y]);
    events.push({ type: 'crash', pi, why });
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
    if (!opt) return { ok: false, events: [] };
    const T = getTrack(state.trackId, state.hazards), events = [];
    if (!opt.ok) {
      if (state.hints) return { ok: false, events: [] };
      // no hints: you picked a move that leaves the road (or hits a car), so you crash
      crash(p, pi, events, 'off');
      advance(state, events);
      state.seq++;
      return { ok: true, events };
    }
    const before = p.P, x0 = p.x, y0 = p.y;
    p.P += progDelta(T, p.x, p.y, opt.x, opt.y);
    p.vx += ax; p.vy += ay; p.x = opt.x; p.y = opt.y;
    p.trail.push([p.x, p.y]);
    p.moves++;
    p.skid = false; p.boost = false;
    const hz = T.hazard[p.y * T.w + p.x];
    if (hz === 1) { p.skid = true; events.push({ type: 'oil', pi }); }
    if (hz === 2) { p.boost = true; events.push({ type: 'boost', pi }); }
    events.unshift({ type: 'move', pi, ax, ay });
    // crossing the line: which lap was just completed, judged by distance covered
    const t = crossesLine(T, x0, y0, p.x, p.y);
    let lapsDone = t == null ? 0 : Math.round((before + (p.P - before) * t) / T.L);
    let ft = t;
    if (t == null && p.P >= target(state) + T.L / 4) { lapsDone = state.laps; ft = 1; }   // safety net
    if (!p.done && lapsDone >= state.laps) {
      p.done = true; p.time = Math.round((p.moves - 1 + ft) * 1000) / 1000;
      state.finishing = true;
      events.push({ type: 'finish', pi, time: p.time });
    } else if (lapsDone >= 1) {
      events.push({ type: 'lap', pi, lap: lapsDone + 1 });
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
      crash(p, next, events, 'stuck');            // no legal move at all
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
    return Math.min(state.laps, Math.max(1, Math.floor((p.P + 0.5) / T.L) + 1));
  }

  Object.assign(RT, { PROTO, COLORS, getTrack, buildTrack, isRoad, segmentOk, crossesLine, progDelta, newRace, options, canMove, move, standings, lapOf, target });
})(globalThis.RT || (globalThis.RT = {}));
