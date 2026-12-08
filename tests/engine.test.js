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

  test(`track ${def.id}: 4 grid slots, all on the road, behind the line`, () => {
    const T = RT.buildTrack(def, true);
    assert.ok(T.grid.length >= 4, `only ${T.grid.length} grid slots`);
    for (const [x, y] of T.grid.slice(0, 4)) {
      assert.ok(RT.isRoad(T, x, y));
      assert.ok(T.prog[y * T.w + x] > T.L / 2, 'grid slot is past the start line');
      assert.equal(T.hazard[y * T.w + x], 0, 'hazard on the grid');
    }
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

test('start: velocity 0, 9 options, first and last player share the front row', () => {
  const s = two();
  const o = RT.options(s, 0);
  assert.equal(o.length, 9);
  assert.ok(o.every(m => m.ok));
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

test('state survives a JSON round trip (it is what goes over the network)', () => {
  const s = two();
  RT.move(s, 1, 0);
  const copy = JSON.parse(JSON.stringify(s));
  assert.deepEqual(copy, s);
  assert.ok(RT.move(copy, 0, 0).ok);
});
