/* Racetrack computer driver: a beam search over (position, velocity) a few moves ahead,
   keeping the states that cover the most track. Deeper and wider = harder. */
(function (RT) {
  'use strict';

  const LEVELS = {
    easy:   { depth: 3,  beam: 30,  wobble: 0.35 },
    medium: { depth: 6,  beam: 120, wobble: 0.08 },
    hard:   { depth: 12, beam: 400, wobble: 0 }
  };

  const CRASH_PENALTY = 8;

  // Deterministic random numbers, so a race replays the same way in tests.
  function rng(seed) {
    let s = (seed >>> 0) || 1;
    return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
  }

  function succ(T, st, blocked) {
    if (st.wait) return [{ ...st, wait: st.wait - 1 }];  // missing a turn after a crash
    const r = st.skid ? 0 : st.boost ? 2 : 1, out = [];
    for (let ay = -r; ay <= r; ay++) for (let ax = -r; ax <= r; ax++) {
      const vx = st.vx + ax, vy = st.vy + ay, x = st.x + vx, y = st.y + vy;
      if (!RT.segmentOk(T, st.x, st.y, x, y)) continue;
      if (blocked && blocked.has(y * T.w + x)) continue;
      const hz = T.hazard[y * T.w + x];
      out.push({ x, y, vx, vy, P: st.P + RT.progDelta(T, st.x, st.y, x, y), pen: st.pen, wait: 0, skid: hz === 1, boost: hz === 2, first: st.first || { ax, ay } });
    }
    return out;
  }

  // Returns { ax, ay } for the current player of `state` (who must be able to move).
  function botMove(state, level) {
    const L = LEVELS[level] || LEVELS.medium;
    const pi = state.cur, p = state.players[pi];
    const T = RT.getTrack(state.trackId, state.hazards);
    const blocked = new Set();
    state.players.forEach((q, j) => { if (j !== pi && !q.done) blocked.add(q.y * T.w + q.x); });
    const rand = rng(state.seq * 7919 + pi * 104729 + 17);

    let layer = [{ x: p.x, y: p.y, vx: p.vx, vy: p.vy, P: p.P, pen: 0, wait: 0, skid: p.skid, boost: p.boost, first: null }];
    let best = null;                       // best finishing line found: { first, time }
    let fallback = null;
    for (let d = 1; d <= L.depth && !best; d++) {
      const next = new Map();
      for (const st of layer) {
        let kids = succ(T, st, d === 1 ? blocked : null);
        // crash: lose a turn and all speed; the penalty stands for the speed you must build again
        if (!kids.length) kids = [{ ...st, vx: 0, vy: 0, skid: false, boost: false, wait: 1, pen: st.pen + CRASH_PENALTY }];
        for (const k of kids) {
          const c = RT.crossesLine(T, st.x, st.y, k.x, k.y);
          if (c != null && Math.round((st.P + (k.P - st.P) * c) / T.L) >= state.laps) {
            const t = d - 1 + c;                  // crosses the finish line on this move
            if (!best || t < best.time) best = { first: k.first, time: t };
            continue;
          }
          const key = k.x + ',' + k.y + ',' + k.vx + ',' + k.vy + ',' + (k.skid ? 1 : 0) + (k.boost ? 1 : 0) + (k.wait || 0);
          const had = next.get(key);
          if (!had || k.P - k.pen > had.P - had.pen) next.set(key, k);
        }
      }
      layer = [...next.values()].sort((a, b) => (b.P - b.pen) - (a.P - a.pen)).slice(0, L.beam);
      if (d === 1) fallback = layer;
      if (!layer.length) break;
    }
    const legal = RT.options(state, pi).filter(o => o.ok);
    let pick = best ? best.first : layer.length ? layer[0].first : null;
    if (L.wobble && rand() < L.wobble && fallback && fallback.length > 1) {
      // a human-ish slip: take one of the decent first moves instead of the best
      const pool = fallback.slice(0, Math.min(4, fallback.length));
      pick = pool[Math.floor(rand() * pool.length)].first;
    }
    if (!pick || !legal.some(o => o.ax === pick.ax && o.ay === pick.ay)) pick = legal[0];
    return { ax: pick.ax, ay: pick.ay };
  }

  RT.BOT_LEVELS = Object.keys(LEVELS);
  RT.botMove = botMove;
})(globalThis.RT || (globalThis.RT = {}));
