// Cross-play check: a browser opens a room, then the iPhone app (simulator) joins it and races.
//   1. node tools/crossplay-host.js [gameUrl]      (needs: npm i --no-save playwright-core, and Google Chrome)
//   2. when it prints ROOM <code>, in another terminal:
//      TEST_RUNNER_RACETRACK_ROOM=<code> xcodebuild -project ios/Racetrack.xcodeproj -scheme Racetrack \
//        -destination 'platform=iOS Simulator,name=iPhone 18 Pro' test -only-testing:RacetrackUITests/RacetrackUITests/testJoinBrowserRoom
// Exits 0 once the app has made 3 moves that arrived in the browser.
const { chromium } = require('playwright-core');
const URL = process.argv[2] || 'http://127.0.0.1:8791/';

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 760 } });
  await ctx.addInitScript(() => localStorage.setItem('rt.prefs', JSON.stringify({ name: 'Browser', sound: false })));
  const page = await ctx.newPage();
  page.on('pageerror', e => console.log('page error:', e.message));
  await page.goto(URL);
  await page.click('.mode[data-mode="host"]');
  await page.waitForFunction(() => /^[A-Z0-9]{5}$/.test(document.querySelector('#roomCode').textContent), null, { timeout: 30000 });
  console.log('ROOM', await page.textContent('#roomCode'));
  await page.waitForFunction(() => RT.app.lobby.players.length === 2, null, { timeout: 240000 });
  const guest = await page.evaluate(() => RT.app.lobby.players[1].name);
  console.log('joined:', guest);
  await page.click('.track[data-id="oval"]');
  await page.waitForTimeout(2000);                    // human pace, so each screen shows for a moment
  await page.click('#startBtn');
  const t0 = Date.now();
  let last = '';
  while (Date.now() - t0 < 240000) {
    const s = await page.evaluate(() => ({ seq: RT.app.state.seq, cur: RT.app.state.cur, guestMoves: RT.app.state.players[1].moves, over: RT.app.state.over, online: RT.app.lobby.players[1].online }));
    const line = JSON.stringify(s);
    if (line !== last) { console.log('state', line); last = line; }
    if (s.guestMoves >= 3) { console.log(`CROSSPLAY OK: ${guest} made ${s.guestMoves} moves from the app`); await browser.close(); process.exit(0); }
    if (s.cur === 0 && !s.over) {
      await page.waitForTimeout(1200);
      const m = await page.evaluate(() => RT.botMove(RT.app.state, 'easy'));
      await page.evaluate(m => RT.app.choose(m.ax, m.ay), m);
    }
    await page.waitForTimeout(300);
  }
  console.log('TIMEOUT'); await browser.close(); process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
