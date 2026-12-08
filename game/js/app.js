/* Racetrack app: screens, game modes, turns, online rooms. */
(function (RT) {
  'use strict';

  const $ = id => document.getElementById(id);
  const PUBLIC_URL = 'https://andreasalem.github.io/racetrack-game/';
  const MAX_PLAYERS = 4;
  const EMOTES = ['👋', '😂', '🔥', '😱', '🐌', '🏆'];
  const BOT_NAMES = ['Turbo', 'Gizmo', 'Rusty', 'Nova', 'Blitz', 'Pixel'];
  const native = globalThis.RTNative && globalThis.RTNative.isApp ? globalThis.RTNative : null;

  /* ---------- storage ---------- */
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } }
  };
  const prefs = Object.assign({ name: '', color: RT.COLORS[0], trackId: 'oval', laps: 1, hazards: false, hints: true, level: 'medium', sound: true, zoom: null }, store.get('rt.prefs', {}));
  const savePrefs = () => store.set('rt.prefs', prefs);
  // no-hint bests are kept apart from hint bests
  const bestKey = (t, l, h, hints) => `rt.best.${t}.${l}.${h ? 1 : 0}${hints === false ? '.nh' : ''}`;
  function myCid() {
    try {
      let c = sessionStorage.getItem('rt.cid');
      if (!c) { c = Math.random().toString(36).slice(2, 12); sessionStorage.setItem('rt.cid', c); }
      return c;
    } catch (e) { return 'x' + Math.random().toString(36).slice(2, 12); }
  }

  /* ---------- device bridges (iPhone app / browser) ---------- */
  function haptic(style) {
    if (native) native.post({ type: 'haptic', style });
    else if (navigator.vibrate) navigator.vibrate(style === 'heavy' || style === 'error' ? 40 : 10);
  }
  let wakeLock = null;
  function keepAwake(on) {
    if (native) { native.post({ type: 'awake', on }); return; }
    try {
      if (on && navigator.wakeLock && !wakeLock) navigator.wakeLock.request('screen').then(l => { wakeLock = l; }).catch(() => {});
      if (!on && wakeLock) { wakeLock.release(); wakeLock = null; }
    } catch (e) { /* not supported */ }
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).then(() => true, () => legacyCopy(text));
    return Promise.resolve(legacyCopy(text));
  }
  function legacyCopy(text) {
    const t = document.createElement('textarea');
    t.value = text; t.style.position = 'fixed'; t.style.opacity = '0'; document.body.appendChild(t); t.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch (e) { /* no clipboard */ }
    t.remove(); return ok;
  }
  function shareInvite(code) {
    const url = inviteUrl(code), text = `Race me in Racetrack! Room code ${code}`;
    if (native) { native.post({ type: 'share', text, url }); return; }
    if (navigator.share) { navigator.share({ title: 'Racetrack', text, url }).catch(() => {}); return; }
    copyText(url).then(ok => setStatus('roomStatus', ok ? 'Invite link copied. Paste it to your friend.' : url, 'ok'));
  }
  function inviteUrl(code) {
    const web = /^https?:$/.test(location.protocol) && !/^(localhost|127\.|192\.168\.|10\.)/.test(location.hostname);
    return (web ? location.origin + location.pathname : PUBLIC_URL) + '?join=' + code;
  }

  /* ---------- small UI helpers ---------- */
  const SCREENS = ['home', 'join', 'setup', 'game'];
  let screen = 'home';
  function show(id) {
    screen = id;
    for (const s of SCREENS) $(s).classList.toggle('hidden', s !== id);
    if (id === 'game') { RT.render.resize(); startLoop(); keepAwake(true); } else { stopLoop(); keepAwake(false); }
    window.scrollTo(0, 0);
  }
  function setStatus(id, text, cls) { const el = $(id); el.textContent = text || ''; el.className = 'status' + (cls ? ' ' + cls : ''); }
  function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }
  function toast(text) {
    const el = document.createElement('div');
    el.className = 'toast'; el.textContent = text;
    const box = $('toasts'); box.appendChild(el);
    while (box.children.length > 3) box.firstChild.remove();
    setTimeout(() => el.remove(), 2700);
  }
  function notice(title, text, buttons) {
    $('noticeTitle').textContent = title; $('noticeText').textContent = text;
    const b = $('noticeBtns'); b.innerHTML = '';
    for (const [label, fn, cls] of buttons || [['OK', null]]) {
      const btn = document.createElement('button');
      btn.className = 'btn ' + (cls || 'primary'); btn.textContent = label;
      btn.onclick = () => { $('notice').classList.add('hidden'); fn && fn(); };
      b.appendChild(btn);
    }
    $('notice').classList.remove('hidden');
  }
  const cap = s => String(s).charAt(0).toUpperCase() + String(s).slice(1);
  const cleanName = s => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 14);
  const fmtTime = t => (Math.round(t * 10) / 10).toFixed(1);

  /* ---------- session state ---------- */
  let mode = null;          // 'bots' | 'trial' | 'local' | 'host' | 'client'
  let lobby = null;         // { trackId, laps, hazards, phase, players: [{ seat, name, color, kind, level, online }] }
  let S = null;             // race state (engine)
  let mySeat = null;
  let hostNet = null, clientNet = null, seatNo = 0;
  let anim = {}, hover = null, botTimer = null, pending = false, ghost = null, lastTurnKey = '';
  let zoom = false, lastEmote = 0, touchPick = null;

  /* ================= HOME ================= */
  function initHome() {
    $('nameIn').value = prefs.name;
    $('nameIn').addEventListener('input', () => { prefs.name = cleanName($('nameIn').value); savePrefs(); paintAvatar(); });
    $('nameIn').addEventListener('keydown', e => { if (e.key === 'Enter') $('nameIn').blur(); });
    $('nameIn').addEventListener('focus', () => setTimeout(() => $('nameIn').select(), 0));   // typing replaces the old name
    const pick = $('colorPick');
    RT.COLORS.forEach(c => {
      const b = document.createElement('button');
      b.className = 'swatch' + (c === prefs.color ? ' on' : ''); b.style.background = c; b.setAttribute('aria-label', 'colour ' + c);
      b.style.color = c;
      b.onclick = () => { prefs.color = c; savePrefs(); [...pick.children].forEach(x => x.classList.toggle('on', x === b)); paintAvatar(); RT.sound.play('click'); };
      pick.appendChild(b);
    });
    paintAvatar();
    document.querySelectorAll('.mode').forEach(b => b.onclick = () => { RT.sound.unlock(); RT.sound.play('click'); pickMode(b.dataset.mode); });
    document.querySelectorAll('[data-back]').forEach(b => b.onclick = () => leave());
    $('howBtn').onclick = () => { RT.sound.play('click'); $('howto').classList.remove('hidden'); };
    $('howto').querySelector('[data-close]').onclick = () => $('howto').classList.add('hidden');
    $('howto').onclick = e => { if (e.target === $('howto')) $('howto').classList.add('hidden'); };
  }

  function paintAvatar() {
    const a = $('avatar');
    a.style.background = prefs.color;
    a.textContent = (prefs.name || '?').charAt(0).toUpperCase();
  }

  function needName() {
    prefs.name = cleanName($('nameIn').value);
    if (prefs.name) { savePrefs(); return false; }
    show('home');
    const n = $('nameIn'), g = n.closest('.driver'); n.focus(); n.placeholder = 'Type your name first'; g.classList.add('warn');
    setTimeout(() => g.classList.remove('warn'), 1500);
    return true;
  }

  function pickMode(m) {
    if (m === 'join') { if (needName()) return; show('join'); setStatus('joinStatus', ''); $('codeIn').focus(); return; }
    if (m === 'host') { if (needName()) return; startHost(); return; }
    if (!prefs.name) prefs.name = 'You';
    mode = m;
    const me = { seat: 'L0', name: prefs.name, color: prefs.color, kind: 'human', online: true };
    lobby = { trackId: prefs.trackId, laps: prefs.laps, hazards: prefs.hazards, hints: prefs.hints !== false, phase: 'lobby', players: [me] };
    if (m === 'bots') lobby.players.push(newBot());
    if (m === 'local') lobby.players.push({ seat: 'L1', name: 'Player 2', color: freeColor(), kind: 'human', online: true });
    showSetup();
  }

  function freeColor(want) {
    const used = new Set((lobby ? lobby.players : []).map(p => p.color));
    if (want && !used.has(want)) return want;
    return RT.COLORS.find(c => !used.has(c)) || RT.COLORS[0];
  }
  function newBot() {
    const used = new Set(lobby.players.map(p => p.name));
    const name = BOT_NAMES.find(n => !used.has(n)) || 'Bot';
    return { seat: 'b' + (++seatNo), name, color: freeColor(), kind: 'bot', level: prefs.level, online: true };
  }

  /* ================= SETUP / LOBBY ================= */
  function showSetup() {
    show('setup');
    $('setupTitle').textContent = { bots: 'Race the computer', trial: 'Time trial', local: 'Pass & play', host: 'Your room', client: 'Room ' + (clientNet ? clientNet.code : '') }[mode];
    $('roomBox').classList.toggle('hidden', mode !== 'host');
    renderSetup();
  }

  function renderSetup() {
    if (screen !== 'setup' || !lobby) return;
    const ro = mode === 'client';
    // tracks
    const list = $('trackList');
    if (!list.children.length) {
      for (const def of RT.TRACKS) {
        const b = document.createElement('button');
        b.className = 'track'; b.dataset.id = def.id;
        const lv = { Easy: 1, Medium: 2, Hard: 3 }[def.level] || 1;
        b.innerHTML = `<canvas width="208" height="128"></canvas><div class="tn"><b>${esc(def.name)}</b><span class="lvl" title="${def.level}">${[1, 2, 3].map(k => `<i class="${k <= lv ? 'on' : ''}"></i>`).join('')}</span></div><div class="best"></div>`;
        b.setAttribute('aria-label', `${def.name}, ${def.level}`);
        b.onclick = () => { if (mode === 'client') return; lobby.trackId = def.id; prefs.trackId = def.id; savePrefs(); RT.sound.play('click'); changed(); };
        list.appendChild(b);
        RT.render.thumb(b.querySelector('canvas'), def.id);
      }
    }
    list.classList.toggle('ro', ro);
    for (const b of list.children) {
      b.classList.toggle('on', b.dataset.id === lobby.trackId);
      const best = store.get(bestKey(b.dataset.id, lobby.laps, lobby.hazards, lobby.hints), null);
      b.querySelector('.best').textContent = mode === 'trial' && best ? 'Best ' + fmtTime(best.time) : '';
      b.querySelector('.best').classList.toggle('hidden', mode !== 'trial');
    }
    seg('lapSeg', [1, 2, 3].map(n => [n, String(n)]), lobby.laps, v => { lobby.laps = v; prefs.laps = v; savePrefs(); changed(); }, ro);
    seg('hzSeg', [[false, 'Off'], [true, 'On']], lobby.hazards, v => { lobby.hazards = v; prefs.hazards = v; savePrefs(); changed(); }, ro);
    seg('hintSeg', [[true, 'On'], [false, 'Off']], lobby.hints !== false, v => { lobby.hints = v; prefs.hints = v; savePrefs(); changed(); }, ro);
    $('hintNote').textContent = lobby.hints !== false ? 'Marks the moves that stay on the road' : 'You judge; off the road, you crash';

    // drivers
    $('driversTitle').textContent = mode === 'trial' ? 'Driver' : 'Drivers';
    const ul = $('playerList'); ul.innerHTML = '';
    lobby.players.forEach((p, i) => {
      const li = document.createElement('li');
      const isMe = (mode === 'host' || mode === 'client') ? p.seat === mySeat : i === 0;
      let mid;
      if (mode === 'local' && p.kind === 'human' && i > 0) mid = `<input value="${esc(p.name)}" maxlength="14" data-i="${i}">`;
      else mid = `<span class="nm">${esc(p.name)}${isMe ? ' <span class="tag">(you)</span>' : ''}${p.seat === 'h' && !isMe ? ' <span class="tag">(host)</span>' : ''}${p.online === false ? ' <span class="off">· reconnecting</span>' : ''}</span>`;
      let right = '';
      if (p.kind === 'bot') {
        right = ro ? `<span class="tag">${cap(p.level)}</span>`
          : `<select data-i="${i}" aria-label="Level">${RT.BOT_LEVELS.map(l => `<option value="${l}"${l === p.level ? ' selected' : ''}>${cap(l)}</option>`).join('')}</select>`;
      }
      const removable = !ro && i > 0 && (p.kind === 'bot' || mode === 'local');
      li.innerHTML = `<span class="dot" style="background:${p.color}"></span>${mid}${right}${removable ? `<button class="x" data-rm="${i}" aria-label="remove">✕</button>` : ''}`;
      ul.appendChild(li);
    });
    ul.querySelectorAll('input').forEach(inp => inp.oninput = () => { lobby.players[+inp.dataset.i].name = cleanName(inp.value) || 'Player ' + (+inp.dataset.i + 1); });
    ul.querySelectorAll('select').forEach(sel => sel.onchange = () => { lobby.players[+sel.dataset.i].level = sel.value; prefs.level = sel.value; savePrefs(); changed(); });
    ul.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { lobby.players.splice(+b.dataset.rm, 1); changed(); });

    const pb = $('playerBtns'); pb.innerHTML = '';
    const full = lobby.players.length >= MAX_PLAYERS;
    if (!ro && mode !== 'trial') {
      if (mode === 'local') addBtn(pb, '+ Player', full, () => lobby.players.push({ seat: 'L' + (++seatNo + 1), name: 'Player ' + (lobby.players.length + 1), color: freeColor(), kind: 'human', online: true }));
      addBtn(pb, '+ Computer driver', full, () => lobby.players.push(newBot()));
    }

    // start
    const start = $('startBtn');
    start.classList.toggle('hidden', ro);
    const enough = mode === 'trial' || lobby.players.length >= 2;
    start.disabled = !enough || (mode === 'host' && !hostNet);
    let note = '';
    if (mode === 'host') note = lobby.players.length < 2 ? 'Send the invite. You can also add computer drivers.' : `${lobby.players.length} drivers ready.`;
    if (mode === 'client') note = `Waiting for ${hostName()} to start the race…`;
    if (mode === 'trial') { const b = store.get(bestKey(lobby.trackId, lobby.laps, lobby.hazards, lobby.hints), null); note = b ? `Your best here: ${fmtTime(b.time)} moves. Your ghost races with you.` : 'No time set here yet.'; }
    setStatus('setupNote', note);
  }

  function addBtn(parent, label, disabled, fn) {
    const b = document.createElement('button');
    b.className = 'btn ghost small'; b.textContent = label; b.disabled = disabled;
    b.onclick = () => { fn(); RT.sound.play('click'); changed(); };
    parent.appendChild(b);
  }

  function seg(id, items, value, onPick, ro) {
    const el = $(id); el.innerHTML = ''; el.classList.toggle('ro', !!ro);
    for (const [v, label] of items) {
      const b = document.createElement('button');
      b.textContent = label; b.className = v === value ? 'on' : '';
      b.onclick = () => { RT.sound.play('click'); onPick(v); };
      el.appendChild(b);
    }
  }

  function hostName() { const h = lobby && lobby.players.find(p => p.seat === 'h'); return h ? h.name : 'the host'; }

  function changed() { renderSetup(); if (mode === 'host') broadcastLobby(); }

  $('startBtn').onclick = () => { RT.sound.unlock(); startRace(); };

  /* ================= RACE ================= */
  function startRace() {
    const cfg = { trackId: lobby.trackId, laps: lobby.laps, hazards: lobby.hazards, hints: lobby.hints !== false, players: lobby.players.map(p => ({ name: p.name, color: p.color, kind: p.kind, level: p.level, seat: p.seat })) };
    S = RT.newRace(cfg);
    anim = {}; hover = null; pending = false; lastTurnKey = '';
    ghost = null;
    if (mode === 'trial') { const b = store.get(bestKey(S.trackId, S.laps, S.hazards, S.hints), null); ghost = b ? b.trail : null; }
    lobby.phase = 'race';
    if (mode === 'host') { broadcastLobby(); hostNet.broadcast({ t: 'state', state: S, ev: [{ type: 'start' }] }); }
    enterGame();
    afterChange([{ type: 'start' }]);
  }

  function enterGame() {
    $('results').classList.add('hidden'); $('menu').classList.add('hidden');
    show('game');
    const T = RT.getTrack(S.trackId, S.hazards);
    zoom = prefs.zoom == null ? RT.render.smallView(T) : prefs.zoom && RT.render.canZoom(T);
    $('zoomBtn').classList.toggle('hidden', !RT.render.canZoom(T));
    $('emotes').classList.toggle('hidden', !(mode === 'host' || mode === 'client'));
    $('restartBtn').classList.toggle('hidden', mode === 'client');
    syncButtons();
    renderHud();
  }

  const isOnline = () => mode === 'host' || mode === 'client';
  function controllable(pi) {
    if (!S) return false;
    const p = S.players[pi];
    if (!p || p.kind !== 'human' || p.auto || p.done) return false;
    return isOnline() ? p.seat === mySeat : true;
  }
  // Is this player driven from this device (whether or not they have finished)?
  function isMine(pi) {
    const p = S && S.players[pi];
    if (!p || p.kind !== 'human') return false;
    return isOnline() ? p.seat === mySeat : true;
  }
  const canChoose = () => S && !S.over && !pending && controllable(S.cur) && $('menu').classList.contains('hidden');
  function viewer() {           // whose dashboard and camera to show
    if (!S) return 0;
    if (canChoose()) return S.cur;
    if (isOnline()) { const i = S.players.findIndex(p => p.seat === mySeat); return i < 0 ? S.cur : i; }
    if (mode === 'local') return S.cur;
    const h = S.players.findIndex(p => p.kind === 'human'); return h < 0 ? S.cur : h;
  }

  // A human picks an acceleration.
  function choose(ax, ay) {
    if (!canChoose()) return;
    const o = RT.options(S, S.cur).find(q => q.ax === ax && q.ay === ay);
    if (!o) return;
    if (!o.ok && S.hints) { haptic('error'); toast(offText(o)); return; }   // with hints, a bad point is refused
    hover = null; touchPick = null;
    if (mode === 'client') {
      pending = true; clientNet.send({ t: 'move', seq: S.seq, ax, ay });
      RT.sound.play('move'); haptic('light'); renderHud();
      return;
    }
    apply(ax, ay);
  }

  function offText(o) {
    return S.players.some((q, j) => j !== S.cur && !q.done && q.x === o.x && q.y === o.y) ? 'Another car is on that point' : 'That point is off the road';
  }

  // Referee side (this device or the host): apply the move for the current player.
  function apply(ax, ay) {
    const pi = S.cur, from = [S.players[pi].x, S.players[pi].y];
    const r = RT.move(S, ax, ay);
    if (!r.ok) return false;
    anim[pi] = { from, t0: performance.now(), dur: 340 };
    if (mode === 'host') hostNet.broadcast({ t: 'state', state: S, ev: r.events });
    afterChange(r.events);
    return true;
  }

  function afterChange(events) {
    for (const e of events) {
      const p = e.pi != null ? S.players[e.pi] : null, mine = e.pi != null && isMine(e.pi);
      if (e.type === 'move') { RT.sound.play('move'); if (mine) haptic('light'); }
      if (e.type === 'crash') {
        RT.sound.play('crash'); haptic('heavy');
        toast(e.why === 'off' ? `${p.name} went off the road: stopped dead, misses a turn` : `${p.name} has nowhere to go: crashed, misses a turn`);
      }
      if (e.type === 'stall') toast(`${p.name} sits out this turn`);
      if (e.type === 'oil') { RT.sound.play('oil'); toast(`${p.name} hit oil: no steering next move`); }
      if (e.type === 'boost') { RT.sound.play('boost'); toast(`${p.name} hit a boost: ±2 next move`); }
      if (e.type === 'lap') { RT.sound.play('lap'); toast(`${p.name}: lap ${e.lap}/${S.laps}`); }
      if (e.type === 'finish') { RT.sound.play('finish'); haptic('success'); toast(`${p.name} finishes in ${fmtTime(e.time)} moves`); }
      if (e.type === 'start') toast(`${RT.getTrack(S.trackId, S.hazards).name} · ${S.laps} lap${S.laps > 1 ? 's' : ''}${S.hints ? '' : ' · no hints'}. Go!`);
    }
    renderHud();
    if (S.over) { clearTimeout(botTimer); setTimeout(showResults, 900); return; }
    scheduleBot();
    const key = S.seq + ':' + S.cur;
    if (key !== lastTurnKey && canChoose()) {
      lastTurnKey = key;
      if (isOnline() || mode === 'local') { RT.sound.play('turn'); if (isOnline()) haptic('medium'); }
    }
  }

  function scheduleBot() {
    clearTimeout(botTimer);
    if (!S || S.over || mode === 'client') return;
    const p = S.players[S.cur];
    if (p.kind !== 'bot' && !p.auto) return;
    const seq = S.seq;
    botTimer = setTimeout(() => {
      if (!S || S.over || S.seq !== seq || !$('menu').classList.contains('hidden')) { if (S && !S.over && S.seq === seq) scheduleBot(); return; }
      const m = RT.botMove(S, p.kind === 'bot' ? p.level : 'hard');
      apply(m.ax, m.ay);
    }, 420 + Math.random() * 380);
  }

  /* ---------- HUD ---------- */
  function renderHud() {
    if (!S || screen !== 'game') return;
    const goal = RT.target(S);
    const box = $('standings');
    box.classList.toggle('many', S.players.length > 2);
    if (box.children.length !== S.players.length) {
      box.innerHTML = '';
      S.players.forEach(p => {
        const d = document.createElement('div'); d.className = 'chip'; d.style.setProperty('--c', p.color);
        d.innerHTML = '<div class="t"><span></span><span></span></div><div class="bar"><i></i></div>';
        box.appendChild(d);
      });
    }
    S.players.forEach((p, i) => {
      const d = box.children[i], online = !lobbyPlayer(p.seat) || lobbyPlayer(p.seat).online !== false;
      d.classList.toggle('cur', i === S.cur && !S.over);
      d.querySelector('.t span:first-child').textContent = p.name + (p.auto ? ' (auto)' : !online ? ' (offline)' : '');
      d.querySelector('.t span:last-child').textContent = p.done ? 'Finished' : p.stall ? 'Out 1 turn' : S.laps > 1 ? `Lap ${RT.lapOf(S, i)}/${S.laps}` : `${Math.round(Math.max(0, Math.min(1, p.P / goal)) * 100)}%`;
      d.querySelector('.bar i').style.width = (Math.max(0, Math.min(1, p.P / goal)) * 100) + '%';
    });

    // banner
    const b = $('banner'), cur = S.players[S.cur];
    let text = '', color = cur.color;
    if (S.over) { text = 'Race over'; color = '#fff'; }
    else if (pending) text = 'Sending your move…';
    else if (canChoose()) text = mode === 'local' && S.players.filter(p => p.kind === 'human').length > 1 ? `${cur.name}, your move` : 'Your move';
    else if (cur.kind === 'bot' || cur.auto) text = `${cur.name} is thinking…`;
    else {
      const lp = lobbyPlayer(cur.seat);
      text = `Waiting for ${cur.name}` + (lp && lp.online === false ? ' (reconnecting…)' : '…');
    }
    const lost = clientNet && !clientNet.connected;
    if (lost) { text = 'Connection lost. Reconnecting…'; color = '#ffd60a'; }
    b.innerHTML = `<i style="background:${color}"></i><span>${esc(text)}</span>`;
    b.classList.toggle('mine', canChoose()); b.classList.toggle('warn', !!lost);

    // takeover for a friend who dropped out (host only)
    const tk = $('takeoverBtn'), lp = lobbyPlayer(cur.seat);
    const showTk = mode === 'host' && !S.over && cur.kind === 'human' && !cur.auto && lp && lp.online === false;
    tk.classList.toggle('hidden', !showTk);
    if (showTk) tk.textContent = `Let the computer drive for ${cur.name}`;

    // dashboard
    const vi = viewer(), vp = S.players[vi];
    $('dSpeed').textContent = Math.round(Math.hypot(vp.vx, vp.vy) * 10) / 10;
    $('dLap').textContent = `${RT.lapOf(S, vi)}/${S.laps}`;
    $('dMoves').textContent = vp.moves;
    renderPad();
  }

  function lobbyPlayer(seat) { return lobby ? lobby.players.find(p => p.seat === seat) : null; }

  const GLYPH_ANGLE = (ax, ay) => Math.atan2(ay, ax) * 180 / Math.PI;
  function renderPad() {
    const pad = $('pad'), active = canChoose();
    const pi = active ? S.cur : viewer(), p = S.players[pi];
    const opts = RT.options(S, pi);
    const n = Math.round(Math.sqrt(opts.length));
    pad.style.setProperty('--n', n);
    pad.style.setProperty('--s', n === 5 ? '38px' : '');
    pad.classList.toggle('wait', !active);
    pad.style.setProperty('--pc', p.color);
    const free = !S.hints;   // no hints: every point looks the same
    const sig = (active ? 'a' : 'w') + (free ? 'f' : opts.map(o => o.ok ? 1 : 0).join('')) + n + p.color + (p.skid ? 's' : '');
    if (pad.dataset.sig === sig) return;
    pad.dataset.sig = sig; pad.innerHTML = '';
    for (const o of opts) {
      const b = document.createElement('button');
      const big = Math.max(Math.abs(o.ax), Math.abs(o.ay)) === 2;
      if (o.ax === 0 && o.ay === 0) b.innerHTML = '<span class="keep">' + (p.skid ? 'SKID' : 'KEEP') + '</span>';
      else b.innerHTML = `<svg style="transform:rotate(${GLYPH_ANGLE(o.ax, o.ay)}deg)"><use href="#i-arrow"/></svg>`;
      b.className = (free ? 'free' : o.ok ? 'ok' : '') + (big ? ' big' : '');
      b.disabled = !active || (!free && !o.ok);
      b.setAttribute('aria-label', `accelerate ${o.ax}, ${o.ay}`);
      b.onclick = () => choose(o.ax, o.ay);
      b.onpointerenter = () => { if (active) hover = { ax: o.ax, ay: o.ay }; };
      b.onpointerleave = () => { hover = null; };
      pad.appendChild(b);
    }
  }

  function syncButtons() {
    $('soundBtn').innerHTML = `<svg><use href="#i-${RT.sound.on ? 'sound' : 'mute'}"/></svg>`;
    $('zoomBtn').classList.toggle('on', !!zoom);
  }

  /* ---------- results ---------- */
  function showResults() {
    if (!S || !S.over || screen !== 'game') return;
    const rows = RT.standings(S);
    const win = rows[0], winP = S.players[win.pi];
    let title = win.done ? `${winP.name} wins!` : 'Race over';
    let sub = `${RT.getTrack(S.trackId, S.hazards).name} · ${S.laps} lap${S.laps > 1 ? 's' : ''}${S.hazards ? ' · hazards' : ''}${S.hints ? '' : ' · no hints'}`;
    if (win.done && isMine(win.pi) && S.players.length > 1 && (isOnline() || S.players.filter(p => p.kind === 'human').length === 1)) title = 'You win!';
    if (mode === 'trial') {
      const p = S.players[0], k = bestKey(S.trackId, S.laps, S.hazards, S.hints), old = store.get(k, null);
      if (!old || p.time < old.time) {
        store.set(k, { time: p.time, trail: p.trail, at: Date.now() });
        title = old ? 'New best time!' : 'First time set!';
        sub += old ? ` · old best ${fmtTime(old.time)}` : '';
      } else title = `${fmtTime(p.time)} moves`, sub += ` · your best ${fmtTime(old.time)}`;
    }
    const meWon = isMine(win.pi);
    RT.sound.play(mode === 'trial' || meWon || mode === 'local' ? 'finish' : 'lose');
    $('resTitle').textContent = title; $('resSub').textContent = sub;
    $('resList').innerHTML = rows.map(r => {
      const p = S.players[r.pi];
      const tm = r.done ? `${fmtTime(r.time)} moves` : `${Math.round(r.frac * 100)}% of the race`;
      return `<li><span class="pl${r.done && r.place <= 3 ? ' p' + r.place : ''}">${r.done ? r.place : '–'}</span><span class="dot" style="background:${p.color}"></span><span class="nm">${esc(p.name)}</span><span class="tm">${tm}${p.crashes ? `<br>${p.crashes} crash${p.crashes > 1 ? 'es' : ''}` : ''}</span></li>`;
    }).join('');
    const btns = $('resBtns'); btns.innerHTML = '';
    const add = (label, fn, cls) => { const b = document.createElement('button'); b.className = 'btn ' + (cls || 'primary'); b.textContent = label; b.onclick = fn; btns.appendChild(b); };
    if (mode === 'client') { add('Leave', () => leave(), 'ghost'); $('resSub').textContent += ` · waiting for ${hostName()}…`; }
    else {
      add('Race again', () => { if (mode === 'host') backToLobby(); else startRace(); });
      add('Change track', () => backToLobby(), 'ghost');
      add('Menu', () => leave(), 'ghost');
    }
    $('results').classList.remove('hidden');
  }

  function backToLobby() {
    S = null; clearTimeout(botTimer);
    lobby.phase = 'lobby';
    $('results').classList.add('hidden');
    showSetup();
    if (mode === 'host') broadcastLobby();
  }

  /* ---------- menu, leaving ---------- */
  $('menuBtn').onclick = () => { $('menu').classList.remove('hidden'); renderHud(); };
  $('resumeBtn').onclick = () => { $('menu').classList.add('hidden'); renderHud(); scheduleBot(); };
  $('restartBtn').onclick = () => { $('menu').classList.add('hidden'); if (mode === 'host') backToLobby(); else startRace(); };
  $('leaveBtn').onclick = () => { $('menu').classList.add('hidden'); leave(); };
  $('soundBtn').onclick = () => { RT.sound.on = !RT.sound.on; prefs.sound = RT.sound.on; savePrefs(); syncButtons(); RT.sound.unlock(); };
  $('zoomBtn').onclick = () => { zoom = !zoom; prefs.zoom = zoom; savePrefs(); syncButtons(); };
  $('takeoverBtn').onclick = () => {
    if (mode !== 'host' || !S) return;
    const p = S.players[S.cur]; p.auto = true;
    hostNet.broadcast({ t: 'state', state: S, ev: [] });
    renderHud(); scheduleBot();
  };

  function leave() {
    clearTimeout(botTimer);
    if (hostNet) { hostNet.close(); hostNet = null; }
    if (clientNet) { clientNet.send({ t: 'leave' }); clientNet.close(); clientNet = null; }
    S = null; lobby = null; mode = null; mySeat = null; pending = false;
    $('results').classList.add('hidden');
    $('trackList').innerHTML = '';
    if (location.search) history.replaceState(null, '', location.pathname);
    show('home');
  }

  /* ================= ONLINE: HOST ================= */
  function startHost() {
    mode = 'host'; mySeat = 'h'; seatNo = 0;
    lobby = { trackId: prefs.trackId, laps: prefs.laps, hazards: prefs.hazards, hints: prefs.hints !== false, phase: 'lobby', players: [{ seat: 'h', name: prefs.name, color: prefs.color, kind: 'human', online: true }] };
    $('roomCode').textContent = '·····';
    showSetup();
    setStatus('roomStatus', 'Opening a room…');
    const net = RT.net.host({
      onOpen(code) {
        hostNet = net;
        $('roomCode').textContent = code;
        setStatus('roomStatus', 'Room open. Send the invite, or tell your friend the code.', 'ok');
        renderSetup();
      },
      onHello(link, msg) {
        if (hostNet !== net && hostNet) return;
        if (mode !== 'host' || !lobby) return;
        if (msg.v !== RT.PROTO) { net.send(link, { t: 'reject', reason: 'version' }); return; }
        let lp = lobby.players.find(p => p.cid && p.cid === msg.cid);
        if (!lp) {
          if (lobby.phase !== 'lobby') { net.send(link, { t: 'reject', reason: 'started' }); return; }
          if (lobby.players.length >= MAX_PLAYERS) {
            const bot = lobby.players.findIndex(p => p.kind === 'bot');
            if (bot < 0) { net.send(link, { t: 'reject', reason: 'full' }); return; }
            lobby.players.splice(bot, 1);
          }
          lp = { seat: 'p' + (++seatNo), cid: msg.cid, name: cleanName(msg.name) || 'Friend', color: freeColor(msg.color), kind: 'human', online: true };
          lobby.players.push(lp);
          toastOrStatus(`👋 ${lp.name} joined`);
        } else {
          lp.online = true;
          if (S) { const rp = S.players.find(p => p.seat === lp.seat); if (rp) rp.auto = false; }
          toastOrStatus(`${lp.name} is back`);
        }
        link.seat = lp.seat;
        net.send(link, { t: 'welcome', seat: lp.seat });
        RT.sound.play('turn');
        broadcastLobby();
        if (lobby.phase === 'race' && S) net.send(link, { t: 'state', state: S, ev: [] });
      },
      onData(link, msg) {
        if (mode !== 'host' || !lobby) return;
        if (msg.t === 'move') {
          if (!S || S.over) return;
          const p = S.players[S.cur];
          if (p.seat !== link.seat || p.auto || msg.seq !== S.seq || !apply(msg.ax, msg.ay)) net.send(link, { t: 'state', state: S, ev: [] });
        } else if (msg.t === 'emote' && EMOTES.includes(msg.e)) {
          net.broadcast({ t: 'emote', seat: link.seat, e: msg.e });
          showEmote(link.seat, msg.e);
        } else if (msg.t === 'leave') {
          dropSeat(link.seat, true);
        }
      },
      onClose(link) { if (link.seat != null) dropSeat(link.seat, false); },
      onError(text, fatal) {
        if (fatal) {
          if (screen === 'setup') setStatus('roomStatus', text, 'err');
          notice('Online problem', text, [['Try again', () => { leave(); pickMode('host'); }], ['Menu', () => leave(), 'ghost']]);
        } else toastOrStatus(text);
      }
    });
    if (!net) return;
  }

  function dropSeat(seat, left) {
    if (mode !== 'host' || !lobby) return;      // the room is already closed
    const i = lobby.players.findIndex(p => p.seat === seat);
    if (i < 0) return;
    const lp = lobby.players[i];
    if (lobby.phase === 'lobby') { lobby.players.splice(i, 1); toastOrStatus(`${lp.name} left`); }
    else { lp.online = false; toastOrStatus(left ? `${lp.name} left the race` : `${lp.name} lost connection`); }
    broadcastLobby();
  }

  function toastOrStatus(text) { if (screen === 'game') toast(text); else setStatus('roomStatus', text, 'ok'); }

  function broadcastLobby() {
    if (hostNet) {
      const pub = Object.assign({}, lobby, { players: lobby.players.map(p => ({ seat: p.seat, name: p.name, color: p.color, kind: p.kind, level: p.level, online: p.online })) });
      hostNet.broadcast({ t: 'lobby', lobby: pub });
    }
    renderSetup(); renderHud();
  }

  $('shareBtn').onclick = () => { if (hostNet) shareInvite(hostNet.code); };
  $('copyBtn').onclick = () => { if (hostNet) copyText(inviteUrl(hostNet.code)).then(ok => setStatus('roomStatus', ok ? 'Link copied. Paste it to your friend.' : inviteUrl(hostNet.code), 'ok')); };
  $('roomCode').onclick = () => { if (hostNet) copyText(hostNet.code).then(ok => ok && setStatus('roomStatus', 'Code copied.', 'ok')); };

  /* ================= ONLINE: JOIN ================= */
  $('joinBtn').onclick = () => startJoin($('codeIn').value);
  $('codeIn').addEventListener('keydown', e => { if (e.key === 'Enter') startJoin($('codeIn').value); });
  $('codeIn').addEventListener('input', () => { const v = RT.net.cleanCode($('codeIn').value); if (v !== $('codeIn').value) $('codeIn').value = v; });

  function startJoin(raw) {
    RT.sound.unlock();
    const code = RT.net.cleanCode(raw);
    if (code.length < 4) { setStatus('joinStatus', 'Type the code your friend sent you.', 'err'); return; }
    if (needName()) return;
    if (clientNet) clientNet.close();
    show('join'); $('codeIn').value = code;
    setStatus('joinStatus', 'Connecting…');
    $('joinBtn').disabled = true;
    mode = 'client'; mySeat = null; lobby = null; S = null;
    const net = RT.net.join(code, { t: 'hello', v: RT.PROTO, cid: myCid(), name: prefs.name, color: prefs.color }, {
      onOpen() { setStatus('joinStatus', 'Connected! Waiting for the room…', 'ok'); },
      onData(msg) { clientMessage(msg); },
      onDrop() { renderHud(); if (screen !== 'game') setStatus(screen === 'join' ? 'joinStatus' : 'setupNote', 'Connection lost. Reconnecting…', 'err'); },
      onBack() { toastOrStatus('Reconnected'); renderHud(); },
      onError(text) {
        $('joinBtn').disabled = false;
        if (screen === 'join') { setStatus('joinStatus', text, 'err'); clientNet = null; mode = null; return; }
        notice('Disconnected', text, [['OK', () => leave()]]);
      }
    });
    clientNet = net;
  }

  function clientMessage(msg) {
    switch (msg.t) {
      case 'welcome': mySeat = msg.seat; $('joinBtn').disabled = false; break;
      case 'reject': {
        const why = { version: 'Your friend has a different version of the game. Both of you: reload the page or update the app, then try again.', started: 'That race has already started. Ask your friend to finish it, then join the next one.', full: 'That room is full (4 drivers).' }[msg.reason] || 'The room refused to let you in.';
        clientNet.close(); clientNet = null; mode = null; $('joinBtn').disabled = false;
        show('join'); setStatus('joinStatus', why, 'err');
        break;
      }
      case 'lobby':
        lobby = msg.lobby;
        if (lobby.phase === 'lobby') {
          if (screen !== 'setup') { S = null; $('results').classList.add('hidden'); $('trackList').innerHTML = ''; showSetup(); }
          else renderSetup();
        } else renderHud();
        break;
      case 'state': {
        const old = S;
        S = msg.state; pending = false;
        if (old) for (const e of msg.ev || []) if (e.type === 'move' && old.players[e.pi]) anim[e.pi] = { from: [old.players[e.pi].x, old.players[e.pi].y], t0: performance.now(), dur: 340 };
        if (screen !== 'game') { anim = {}; lastTurnKey = ''; enterGame(); }
        afterChange(msg.ev || []);
        break;
      }
      case 'emote': showEmote(msg.seat, msg.e); break;
      case 'bye':
        clientNet.close(); clientNet = null;
        notice('Race closed', `${hostName()} closed the room.`, [['OK', () => leave()]]);
        break;
    }
  }

  /* ---------- emotes ---------- */
  function initEmotes() {
    const box = $('emotes');
    for (const e of EMOTES) {
      const b = document.createElement('button'); b.textContent = e;
      b.onclick = () => {
        if (Date.now() - lastEmote < 1200) return;
        lastEmote = Date.now();
        if (mode === 'host') { hostNet.broadcast({ t: 'emote', seat: mySeat, e }); showEmote(mySeat, e); }
        else if (mode === 'client') { clientNet.send({ t: 'emote', e }); }
      };
      box.appendChild(b);
    }
  }
  function showEmote(seat, e) {
    if (!S || !EMOTES.includes(e)) return;
    const i = S.players.findIndex(p => p.seat === seat);
    const chip = $('standings').children[i];
    if (!chip) return;
    const s = document.createElement('span'); s.className = 'bubble'; s.textContent = e;
    chip.appendChild(s); setTimeout(() => s.remove(), 2300);
    RT.sound.play('emote');
  }

  /* ================= INPUT on the track ================= */
  function nearestOption(clientX, clientY, maxDist) {
    if (!canChoose()) return null;
    const c = RT.render.toCell(clientX, clientY);
    let best = null, bd = maxDist;
    for (const o of RT.options(S, S.cur)) {
      const d = Math.hypot(c.x - o.x, c.y - o.y);
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  }
  const stage = $('stage');
  stage.addEventListener('pointermove', e => {
    if (e.pointerType === 'touch') return;
    const o = nearestOption(e.clientX, e.clientY, 0.75);
    hover = o ? { ax: o.ax, ay: o.ay } : null;
    stage.style.cursor = o && (o.ok || !S.hints) ? 'pointer' : 'default';
  });
  stage.addEventListener('pointerleave', () => { hover = null; });
  stage.addEventListener('pointerup', e => {
    RT.sound.unlock();
    const o = nearestOption(e.clientX, e.clientY, e.pointerType === 'touch' ? 1.1 : 0.75);
    if (!o) { touchPick = null; hover = null; return; }
    if (e.pointerType === 'touch' && RT.render.cam.c < 20) {
      // small squares on a phone: the first tap selects, the second tap goes
      if (touchPick && touchPick.ax === o.ax && touchPick.ay === o.ay) { choose(o.ax, o.ay); return; }
      touchPick = { ax: o.ax, ay: o.ay }; hover = touchPick;
      if (o.ok || !S.hints) toast('Tap again to go'); else toast(offText(o));
      return;
    }
    choose(o.ax, o.ay);
  });

  const KEYS = { q: [-1, -1], w: [0, -1], e: [1, -1], a: [-1, 0], s: [0, 0], d: [1, 0], z: [-1, 1], y: [-1, 1], x: [0, 1], c: [1, 1],
    '7': [-1, -1], '8': [0, -1], '9': [1, -1], '4': [-1, 0], '5': [0, 0], '6': [1, 0], '1': [-1, 1], '2': [0, 1], '3': [1, 1],
    arrowup: [0, -1], arrowdown: [0, 1], arrowleft: [-1, 0], arrowright: [1, 0], ' ': [0, 0] };
  document.addEventListener('keydown', e => {
    if (screen !== 'game' || e.target.tagName === 'INPUT') return;
    if (e.key === 'Escape') { $('menu').classList.toggle('hidden'); renderHud(); scheduleBot(); return; }
    const k = KEYS[e.key.toLowerCase()];
    if (!k || !S) return;
    e.preventDefault();
    const p = S.players[S.cur];
    if (p.skid && (k[0] || k[1])) { toast('Skidding on oil: only KEEP works this move'); return; }
    choose(k[0], k[1]);
  });

  /* ================= draw loop ================= */
  let raf = 0;
  function loop(now) {
    raf = requestAnimationFrame(loop);
    if (!S) return;
    const T = RT.getTrack(S.trackId, S.hazards), vi = viewer(), vp = S.players[vi];
    const a = anim[vi];
    let fx = vp.x, fy = vp.y;
    if (a) { const k = Math.min(1, (now - a.t0) / a.dur); fx = a.from[0] + (vp.x - a.from[0]) * k; fy = a.from[1] + (vp.y - a.from[1]) * k; }
    RT.render.frame({
      state: S, track: T, now, zoom, focus: [fx + vp.vx * 0.5, fy + vp.vy * 0.5],
      options: canChoose() ? RT.options(S, S.cur) : null,
      hover, ghost, anim, labels: S.players.length > 1, hints: S.hints
    });
  }
  function startLoop() { if (!raf) raf = requestAnimationFrame(loop); }
  function stopLoop() { cancelAnimationFrame(raf); raf = 0; }
  window.addEventListener('resize', () => { RT.render.resize(); renderHud(); });
  // the track area changes size when the pad, emotes or banner change; keep the canvas matched to it
  if (globalThis.ResizeObserver) new ResizeObserver(() => { if (screen === 'game') RT.render.resize(); }).observe($('stage'));
  document.addEventListener('visibilitychange', () => { if (!document.hidden && screen === 'game') keepAwake(true); });

  /* ================= boot ================= */
  RT.sound.on = prefs.sound !== false;
  RT.render.init($('cv'));
  initHome();
  initEmotes();
  show('home');
  const launch = (native && native.launch) || {};
  const q = new URLSearchParams(location.search).get('join') || launch.join;
  if (q) {
    $('codeIn').value = RT.net.cleanCode(q);
    if (prefs.name) startJoin(q);
    else { show('home'); setTimeout(() => notice('Join a race', 'Type your name, then tap “Join with a code”.', [['OK', () => $('nameIn').focus()]]), 50); }
  }

  // for tests and debugging
  RT.app = { get state() { return S; }, get lobby() { return lobby; }, get screen() { return screen; }, get mode() { return mode; }, get seat() { return mySeat; }, choose, startRace, pickMode, startJoin, leave };
})(globalThis.RT || (globalThis.RT = {}));
