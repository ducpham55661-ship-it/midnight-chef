// Midnight Chef — room networking for co-op.
// Host-authoritative: the host runs the game, guests send inputs and draw snapshots.
// Transports: 'peer' = WebRTC through PeerJS (internet play), 'bc' = BroadcastChannel (two tabs on one computer, used for testing).
'use strict';
window.MC_NET = (() => {
  const PEER_SRC = 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js';
  const PREFIX = 'midnightchef-v1-';
  let mode = 'off', kind = 'peer', code = '', myId = '', onMsg = null, onPeer = null;
  let bc = null, peer = null; const conns = new Map(); // id -> conn (host side), 'host' -> conn (guest side)

  const makeCode = () => { const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; let s = ''; for (let i = 0; i < 5; i++) s += A[(Math.random() * A.length) | 0]; return s; };
  function loadPeer() {
    if (window.Peer) return Promise.resolve();
    return new Promise((res, rej) => { const s = document.createElement('script'); s.src = PEER_SRC; s.onload = res; s.onerror = () => rej(new Error('Could not load the network library')); document.head.appendChild(s); });
  }
  function emitPeer(id, ev) { if (onPeer) onPeer(id, ev); }

  // ---------- BroadcastChannel ----------
  function bcOpen() {
    bc = new BroadcastChannel(PREFIX + code);
    bc.onmessage = (e) => {
      const m = e.data; if (!m || (m.to !== myId && !(m.to === '*' && m.from === 'host'))) return;
      if (m.sys === 'leave' && m.from === 'host') { conns.delete('host'); emitPeer('host', 'close'); return; }
      if (m.sys === 'join' && mode === 'host') { conns.set(m.from, true); emitPeer(m.from, 'open'); return; }
      if (m.sys === 'leave') { conns.delete(m.from); emitPeer(m.from, 'close'); return; }
      onMsg && onMsg(m.from, m.d);
    };
    if (!bcBye) bcBye = true, addEventListener('beforeunload', () => { try { bc && bc.postMessage({ sys: 'leave', from: myId, to: mode === 'host' ? '*' : 'host' }); } catch (e) { /* closing */ } });
  }

  let bcBye = false;
  async function host(opts) {
    close(); mode = 'host'; kind = opts.kind || 'peer'; code = opts.code || makeCode(); myId = 'host'; onMsg = opts.onMsg; onPeer = opts.onPeer;
    if (kind === 'bc') { bcOpen(); return code; }
    await loadPeer();
    return new Promise((res, rej) => {
      peer = new window.Peer(PREFIX + code, { debug: 0 });
      const to = setTimeout(() => rej(new Error('Could not reach the match server')), 12000); // never hang on "Opening room..."
      peer.on('open', () => { clearTimeout(to); res(code); });
      peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) { /* gone */ } });
      peer.on('error', (err) => { if (err.type === 'unavailable-id') { peer.destroy(); host({ ...opts, code: makeCode() }).then(res, rej); } else rej(err); });
      peer.on('connection', (c) => {
        const id = 'g' + Math.random().toString(36).slice(2, 8);
        c.on('open', () => { conns.set(id, c); emitPeer(id, 'open'); });
        c.on('data', (d) => onMsg && onMsg(id, d));
        c.on('close', () => { conns.delete(id); emitPeer(id, 'close'); });
        c.on('error', () => { conns.delete(id); emitPeer(id, 'close'); });
      });
    });
  }
  async function join(opts) {
    close(); mode = 'guest'; kind = opts.kind || 'peer'; code = opts.code.toUpperCase(); onMsg = opts.onMsg; onPeer = opts.onPeer;
    if (kind === 'bc') { myId = 'g' + Math.random().toString(36).slice(2, 8); bcOpen(); bc.postMessage({ sys: 'join', from: myId, to: 'host' }); setTimeout(() => emitPeer('host', 'open'), 50); return; }
    await loadPeer();
    return new Promise((res, rej) => {
      peer = new window.Peer(undefined, { debug: 0 });
      const to = setTimeout(() => rej(new Error('Could not reach the match server')), 12000);
      peer.on('error', (err) => { clearTimeout(to); rej(err.type === 'peer-unavailable' ? new Error('Room not found') : err); });
      peer.on('open', () => { clearTimeout(to);
        const c = peer.connect(PREFIX + code, { reliable: true });
        const t = setTimeout(() => rej(new Error('Room not found')), 12000);
        c.on('open', () => { clearTimeout(t); conns.set('host', c); emitPeer('host', 'open'); res(); });
        c.on('data', (d) => onMsg && onMsg('host', d));
        c.on('close', () => { conns.delete('host'); emitPeer('host', 'close'); });
        c.on('error', () => { conns.delete('host'); emitPeer('host', 'close'); });
        peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) { /* gone */ } });
      });
    });
  }
  function send(to, d) {
    if (kind === 'bc') { if (bc) bc.postMessage({ from: myId, to, d }); return; }
    const c = conns.get(to); if (!c || !c.open) return;
    // drop a game snapshot instead of queueing it when the link is congested; a fresher one follows 50 ms later
    if (d && d.t === 's' && c.dataChannel && c.dataChannel.bufferedAmount > 65536) return;
    try { c.send(d); } catch (e) { /* dropped */ }
  }
  function broadcast(d) { for (const id of conns.keys()) send(id, d); }
  function kick(id) { if (kind === 'bc') send(id, { t: 'bye' }); else { const c = conns.get(id); if (c) c.close(); } conns.delete(id); }
  function close() {
    if (bc) { try { bc.postMessage({ sys: 'leave', from: myId, to: mode === 'host' ? '*' : 'host' }); } catch (e) { /* ignore */ } bc.close(); bc = null; }
    if (peer) { try { peer.destroy(); } catch (e) { /* ignore */ } peer = null; }
    conns.clear(); mode = 'off';
  }
  return {
    host, join, send, broadcast, kick, close, makeCode,
    get mode() { return mode; }, get code() { return code; }, get kind() { return kind; }, get peers() { return [...conns.keys()]; },
    inviteLink(c) {
      const P = window.MC_PORTAL; // on a portal, use its own invite link
      if (P && P.inviteLink) { try { const l = P.inviteLink(c); if (l) return l; } catch (e) { /* fall back */ } }
      const u = new URL(location.href); u.search = ''; u.searchParams.set('room', c); if (kind === 'bc') u.searchParams.set('net', 'bc'); return u.href;
    },
  };
})();
