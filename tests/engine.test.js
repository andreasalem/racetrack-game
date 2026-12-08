// Run: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
require('../game/js/tracks.js');
require('../game/js/engine.js');
require('../game/js/ai.js');
const RT = globalThis.RT;

const two = (trackId = 'oval', extra = {}) => RT.newRace({
  trackId, laps: 1, hazards: false,
  players: [{ name: 'A', kind: 'human' }, { name: 'B', kind: 'human' }], ...extra
});

for (const def of RT.TRACKS) {
  test(`track ${def.id}: road never folds onto itself`, () => {
    // neighbouring road cells must be close in lap distance, or the lap counter could be fooled
    const T = RT.buildTrack(def, true);
    let worst = 0;
    for (let y = 0; y < T.h; y++) for (let x = 0; x < T.w; x++) {
      if (!RT.isRoad(T, x, y)) continue;
      for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
        if (!RT.isRoad(T, x + dx, y + dy)) continue;
        worst = Math.max(worst, Math.abs(RT.progDelta(T, x, y, x + dx, y + dy)));
      }
    }
    assert.ok(worst < 6, `largest jump between neighbours is ${worst.toFixed(2)} cells`);
  });

  test(`track ${def.id}: the start line is vertical and 4 cars start side by side on it`, () => {
    const T = RT.buildTrack(def, true);
    assert.equal(T.line.vertical, true, 'start line is not vertical');
    assert.ok(T.line.cells.every(c => c[0] === T.line.x), 'line is not one straight column');
    assert.ok(T.line.cells.length >= 4, `line only ${T.line.cells.length} squares wide`);
    const s = RT.newRace({ trackId: def.id, laps: 1, hazards: true, players: [1, 2, 3, 4].map(i => ({ name: 'P' + i })) });
    const ys = s.players.map(p => p.y);
    assert.ok(s.players.every(p => p.x === T.line.x && RT.isRoad(T, p.x, p.y)), 'a car is not on the line');
    assert.equal(new Set(ys).size, 4, 'two cars on one square');
    assert.ok(s.players.every(p => T.hazard[p.y * T.w + p.x] === 0), 'hazard on the line');
  });

  test(`track ${def.id}: has hazards when they are on, none when off`, () => {
    assert.ok(RT.buildTrack(def, true).hazard.some(v => v === 1), 'no oil');
    assert.ok(RT.buildTrack(def, true).hazard.some(v => v === 2), 'no boost');
    assert.ok(!RT.buildTrack(def, false).hazard.some(v => v));
  });

  for (const level of ['easy', 'medium', 'hard']) {
    test(`track ${def.id}: ${level} bot finishes 2 laps with hazards`, () => {
      const s = RT.newRace({ trackId: def.id, laps: 2, hazards: true, players: [{ name: 'Bot', kind: 'bot', level }] });
      let n = 0;
      while (!s.over && n++ < 400) {
        const m = RT.botMove(s, level);
        assert.ok(RT.move(s, m.ax, m.ay).ok, 'bot picked an illegal move');
      }
      assert.ok(s.over, `${level} bot did not finish in 400 moves (got ${(s.players[0].P / RT.target(s) * 100).toFixed(0)}%)`);
      test.diagnostic?.(`${def.id} ${level}: ${s.players[0].time} moves, ${s.players[0].crashes} crashes`);
    });
  }
}

test('start: velocity 0, 9 options; only squares with another car on them are blocked', () => {
  const s = two();
  const o = RT.options(s, 0);
  assert.equal(o.length, 9);
  const b = s.players[1];
  assert.ok(o.every(m => m.ok === !(m.x === b.x && m.y === b.y)));
  assert.deepEqual([s.players[0].vx, s.players[0].vy], [0, 0]);
});

test('move: velocity adds up and position follows it (momentum)', () => {
  const s = two();
  const p = s.players[0], x0 = p.x;
  assert.ok(RT.move(s, 1, 0).ok);   // A
  assert.ok(RT.move(s, 0, 0).ok);   // B
  assert.ok(RT.move(s, 1, 0).ok);   // A again: v = 2
  assert.equal(p.vx, 2);
  assert.equal(p.x, x0 + 1 + 2);
  assert.equal(p.trail.length, 3);
});

test('move: only the current player moves, and illegal moves are refused', () => {
  const s = two();
  assert.equal(s.cur, 0);
  RT.move(s, 0, 0);
  assert.equal(s.cur, 1);
  assert.equal(RT.move(s, 5, 5).ok, false);
  assert.equal(s.cur, 1);
});

test('rules: cannot cut across grass even if the landing cell is road', () => {
  const T = RT.getTrack('oval', false);
  // bottom straight to top straight, straight across the infield
  assert.ok(RT.isRoad(T, 26, 27) && RT.isRoad(T, 26, 5));
  assert.equal(RT.segmentOk(T, 26, 27, 26, 5), false);
  assert.equal(RT.segmentOk(T, 22, 27, 30, 27), true);
});

test('rules: cannot land on another car', () => {
  const s = two();
  const a = s.players[0], b = s.players[1];
  b.x = a.x + 1; b.y = a.y;
  const o = RT.options(s, 0).find(m => m.ax === 1 && m.ay === 0);
  assert.equal(o.ok, false);
});

test('crash: a car with no legal move stops dead and loses its turn', () => {
  const s = two();
  const b = s.players[1];
  b.vx = 0; b.vy = 25;                     // flying straight off the track
  const r = RT.move(s, 0, 0);              // A moves; B cannot, so B crashes
  assert.ok(r.events.some(e => e.type === 'crash' && e.pi === 1));
  assert.deepEqual([b.vx, b.vy], [0, 0]);
  assert.equal(b.crashes, 1);
  assert.equal(s.cur, 0, 'turn went back to A');
  const r2 = RT.move(s, 0, 0);             // A again; B misses this turn too
  assert.ok(r2.events.some(e => e.type === 'stall' && e.pi === 1));
  assert.equal(s.cur, 0);
  assert.equal(b.moves, 2, 'a crash costs two turns');
  RT.move(s, 0, 0);
  assert.equal(s.cur, 1, 'B is back in the race');
});

test('laps: driving backwards never finishes', () => {
  const s = RT.newRace({ trackId: 'oval', laps: 1, hazards: false, players: [{ name: 'A' }] });
  const p = s.players[0];
  for (let i = 0; i < 40 && !s.over; i++) {
    const back = RT.options(s, 0).filter(o => o.ok).sort((a, b) =>
      RT.progDelta(RT.getTrack('oval', false), p.x, p.y, a.x, a.y) - RT.progDelta(RT.getTrack('oval', false), p.x, p.y, b.x, b.y))[0];
    RT.move(s, back.ax, back.ay);
  }
  assert.equal(s.over, false);
  assert.ok(p.P < 0);
});

test('finish: the round completes, then the faster finish wins (fractional time)', () => {
  const s = RT.newRace({ trackId: 'oval', laps: 1, hazards: false, players: [{ name: 'A', kind: 'bot', level: 'hard' }, { name: 'B', kind: 'bot', level: 'easy' }] });
  let guard = 0;
  let finishedFirstRound = null;
  while (!s.over && guard++ < 500) {
    const m = RT.botMove(s, s.players[s.cur].level);
    const r = RT.move(s, m.ax, m.ay);
    if (finishedFirstRound === null && r.events.some(e => e.type === 'finish')) finishedFirstRound = s.round;
  }
  assert.ok(s.over);
  const st = RT.standings(s);
  assert.equal(st[0].done, true);
  assert.equal(st[0].place, 1);
  assert.ok(st.every(r => r.moves === st[0].moves || r.done), 'everyone got the same number of moves');
});

test('hazards: oil locks steering for one move, boost allows ±2', () => {
  const s = RT.newRace({ trackId: 'oval', laps: 1, hazards: true, players: [{ name: 'A' }] });
  const p = s.players[0];
  p.skid = true;
  assert.equal(RT.options(s, 0).length, 1);
  p.skid = false; p.boost = true;
  assert.equal(RT.options(s, 0).length, 25);
  RT.move(s, 0, 0);
  assert.equal(p.boost, false, 'boost is used up after one move');
});

test('finish: crossing the line after a full lap finishes; crossing it at the start does not', () => {
  const s = RT.newRace({ trackId: 'oval', laps: 1, hazards: false, players: [{ name: 'A' }] });
  const T = RT.getTrack('oval', false), p = s.players[0];
  const x0 = p.x, y0 = p.y;
  RT.move(s, 1, 0);                                   // off the line, forwards
  assert.equal(p.done, false);
  // put the car just behind the line, a lap's worth of distance later, moving forwards
  p.x = x0 - 2; p.y = y0; p.vx = 2; p.vy = 0; p.P = T.L - 2;
  s.cur = 0;
  const r = RT.move(s, 0, 0);                         // lands exactly on the line: touching counts
  assert.ok(r.events.some(e => e.type === 'finish'));
  assert.equal(p.time, p.moves - 1 + 1);
});

test('no hints: an off-road move is allowed but crashes: you stop and miss a turn', () => {
  const mk = hints => RT.newRace({ trackId: 'oval', laps: 1, hazards: false, hints, players: [{ name: 'A' }, { name: 'B' }] });
  const T = RT.getTrack('oval', false);
  for (const hints of [true, false]) {
    const s = mk(hints), a = s.players[0];
    a.vy = 8;                                          // heading straight off the bottom of the track
    const y0 = a.y;
    const bad = RT.options(s, 0).find(o => !o.ok);
    assert.ok(bad, 'expected an off-road option');
    const r = RT.move(s, bad.ax, bad.ay);
    if (hints) { assert.equal(r.ok, false, 'with hints an off-road move is refused'); continue; }
    assert.equal(r.ok, true);
    assert.ok(r.events.some(e => e.type === 'crash' && e.why === 'off'));
    assert.deepEqual([a.y, a.vx, a.vy], [y0, 0, 0], 'car stops where it was');
    assert.ok(RT.isRoad(T, a.x, a.y));
    RT.move(s, 0, 0);                                  // B
    assert.equal(s.cur, 1, 'A misses the next turn, so B goes again');
    assert.equal(a.moves, 2);
    assert.deepEqual(a.marks, [[a.x, y0]], 'crash spot is marked');
  }
});

test('state survives a JSON round trip (it is what goes over the network)', () => {
  const s = two();
  RT.move(s, 1, 0);
  const copy = JSON.parse(JSON.stringify(s));
  assert.deepEqual(copy, s);
  assert.ok(RT.move(copy, 0, 0).ok);
});
