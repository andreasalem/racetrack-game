// Print tracks as text, to design and check them: node tools/track-ascii.js [trackId]
// # road, . grass, ~ infield, S start grid, | start line, o oil, + boost
require('../game/js/tracks.js');
require('../game/js/engine.js');
const RT = globalThis.RT;
const want = process.argv[2];
for (const def of RT.TRACKS) {
  if (want && def.id !== want) continue;
  const T = RT.buildTrack(def, true);
  console.log(`\n${def.name} (${def.id})  length ${T.L.toFixed(1)}  grid ${T.grid.length}`);
  for (let y = 0; y < T.h; y++) {
    let row = '';
    for (let x = 0; x < T.w; x++) {
      const k = y * T.w + x;
      let c = T.road[k] ? '#' : T.inside[k] ? '~' : '.';
      if (T.road[k] && Math.abs(((T.prog[k] + T.L / 2) % T.L) - T.L / 2) < 0.6) c = '|';
      if (T.hazard[k] === 1) c = 'o';
      if (T.hazard[k] === 2) c = '+';
      if (T.grid.some(g => g[0] === x && g[1] === y)) c = 'S';
      row += c;
    }
    console.log(row);
  }
}
