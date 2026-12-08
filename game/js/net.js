/* Racetrack online play, over PeerJS (WebRTC). The host's browser is the referee:
   friends connect to it, send their moves, and it sends everyone the race state.
   PeerJS's free public servers do the matchmaking, and relay traffic (TURN)
   when a direct connection is not possible. */
(function (RT) {
  'use strict';

  const PREFIX = 'rtk2-';
  const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // no 0/O, 1/I
  const PING_MS = 4000, DEAD_MS = 16000, JOIN_TIMEOUT_MS = 15000, RETRY_MS = 3000, GIVE_UP_MS = 120000;

  function makeCode(n = 5) {
    const a = new Uint32Array(n);
    (globalThis.crypto || window.crypto).getRandomValues(a);
    return [...a].map(v => ALPHABET[v % ALPHABET.length]).join('');
  }

  function cleanCode(s) {
    return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  }

  function explain(err) {
    const t = err && err.type;
    return ({
      'peer-unavailable': 'No race found with that code. Check the code, or ask your friend to create a new room.',
      'unavailable-id': 'That room code is in use.',
      'network': 'Cannot reach the matchmaking server. Check your internet connection.',
      'server-error': 'The matchmaking server is not answering. Try again in a minute.',
      'socket-error': 'Lost the connection to the matchmaking server.',
      'socket-closed': 'Lost the connection to the matchmaking server.',
      'browser-incompatible': 'This browser cannot play online. Try Safari, Chrome or Firefox.',
      'webrtc': 'Could not open a connection to your friend.',
      'disconnected': 'Disconnected from the matchmaking server.'
    })[t] || ('Connection problem' + (t ? ' (' + t + ')' : '') + '.');
  }

  function peerOk() { return typeof globalThis.Peer === 'function'; }

  /* ---------- host ---------- */
  // h: { onOpen(code), onHello(link, msg), onData(link, msg), onClose(link), onError(text, fatal) }
  function host(h, tries = 0) {
    if (!peerOk()) { h.onError('Online play could not load. Check your internet connection and reload.', true); return null; }
    const self = { code: makeCode(), links: new Set(), closed: false };
    const peer = new globalThis.Peer(PREFIX + self.code, { debug: 1 });
    self.peer = peer;

    peer.on('open', () => h.onOpen(self.code));
    peer.on('connection', conn => {
      const link = { conn, cid: null, seat: null, lastSeen: Date.now() };
      conn.on('open', () => { self.links.add(link); link.lastSeen = Date.now(); });
      conn.on('data', msg => {
        link.lastSeen = Date.now();
        if (!msg || typeof msg !== 'object') return;
        if (msg.t === 'pong') return;
        if (msg.t === 'hello') { link.cid = msg.cid; h.onHello(link, msg); return; }
        if (link.seat != null) h.onData(link, msg);
      });
      const gone = () => { if (self.links.delete(link)) h.onClose(link); };
      conn.on('close', gone);
      conn.on('error', gone);
    });
    peer.on('disconnected', () => { if (!self.closed) setTimeout(() => { if (!self.closed && !peer.destroyed) peer.reconnect(); }, 1000); });
    peer.on('error', err => {
      if (err.type === 'unavailable-id' && tries < 3) { clearInterval(self.timer); peer.destroy(); Object.assign(self, host(h, tries + 1)); return; }
      if (err.type === 'peer-unavailable') return;
      h.onError(explain(err), !peer.open);
    });

    self.timer = setInterval(() => {
      const now = Date.now();
      for (const l of [...self.links]) {
        if (now - l.lastSeen > DEAD_MS) { try { l.conn.close(); } catch (e) { /* already closed */ } if (self.links.delete(l)) h.onClose(l); continue; }
        self.send(l, { t: 'ping' });
      }
    }, PING_MS);

    self.send = (link, msg) => { try { if (link.conn.open) link.conn.send(msg); } catch (e) { /* dropped; heartbeat will notice */ } };
    self.broadcast = msg => { for (const l of self.links) if (l.seat != null) self.send(l, msg); };
    self.close = () => {
      self.closed = true; clearInterval(self.timer);
      self.broadcast({ t: 'bye' });
      setTimeout(() => peer.destroy(), 300);
    };
    return self;
  }

  /* ---------- client ---------- */
  // h: { onOpen(), onData(msg), onDrop(), onBack(), onError(text, fatal) }
  function join(code, hello, h) {
    if (!peerOk()) { h.onError('Online play could not load. Check your internet connection and reload.', true); return null; }
    const self = { code, closed: false, connected: false, dropAt: 0 };
    let peer = null, conn = null, lastSeen = 0, openTimer = null, retryTimer = null, everOpened = false;

    function fail(text) {
      if (self.closed) return;
      if (everOpened && Date.now() - self.dropAt < GIVE_UP_MS) { scheduleRetry(); return; }
      self.close(); h.onError(text, true);
    }

    function connect() {
      if (self.closed) return;
      if (!peer || peer.destroyed) { newPeer(); return; }
      if (peer.disconnected) { peer.reconnect(); return; }
      conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
      clearTimeout(openTimer);
      openTimer = setTimeout(() => {
        if (self.connected) return;
        try { conn.close(); } catch (e) { /* ignore */ }
        fail('Could not reach your friend’s game. If one of you is on a work or school network, try mobile data.');
      }, JOIN_TIMEOUT_MS);
      const c = conn;
      c.on('open', () => {
        if (c !== conn) return;
        clearTimeout(openTimer);
        self.connected = true; lastSeen = Date.now();
        c.send(hello);
        if (everOpened) h.onBack(); else h.onOpen();
        everOpened = true;
      });
      c.on('data', msg => {
        if (c !== conn) return;
        lastSeen = Date.now();
        if (!msg || typeof msg !== 'object') return;
        if (msg.t === 'ping') { try { c.send({ t: 'pong' }); } catch (e) { /* ignore */ } return; }
        h.onData(msg);
      });
      c.on('close', () => { if (c === conn) dropped(); });
      c.on('error', () => { if (c === conn) dropped(); });
    }

    function newPeer() {
      peer = new globalThis.Peer(undefined, { debug: 1 });
      peer.on('open', () => connect());
      peer.on('disconnected', () => { if (!self.closed && !self.connected) setTimeout(() => !self.closed && !peer.destroyed && peer.reconnect(), 1000); });
      peer.on('error', err => {
        if (err.type === 'peer-unavailable') {
          clearTimeout(openTimer);
          if (everOpened) fail('Your friend’s game has closed.');
          else { self.close(); h.onError(explain(err), true); }
          return;
        }
        if (!self.connected) fail(explain(err));
      });
    }

    function dropped() {
      if (self.closed || !self.connected) return;
      self.connected = false; self.dropAt = Date.now();
      h.onDrop();
      scheduleRetry();
    }

    function scheduleRetry() {
      clearTimeout(retryTimer);
      if (Date.now() - self.dropAt > GIVE_UP_MS) { self.close(); h.onError('Lost the connection to your friend’s game.', true); return; }
      retryTimer = setTimeout(connect, RETRY_MS);
    }

    self.watch = setInterval(() => {
      if (self.connected && Date.now() - lastSeen > DEAD_MS) { try { conn.close(); } catch (e) { /* ignore */ } dropped(); }
    }, PING_MS);

    self.send = msg => { try { if (conn && conn.open) conn.send(msg); } catch (e) { /* will reconnect */ } };
    self.close = () => {
      self.closed = true; clearInterval(self.watch); clearTimeout(openTimer); clearTimeout(retryTimer);
      try { if (conn) conn.close(); } catch (e) { /* ignore */ }
      setTimeout(() => peer && peer.destroy(), 300);
    };

    newPeer();
    return self;
  }

  RT.net = { host, join, makeCode, cleanCode, PREFIX };
})(globalThis.RT || (globalThis.RT = {}));
