// Gridlock server: static files + WebSocket lobbies (6-letter codes, up to 24 players)
const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const MAX_PLAYERS = 24;
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I/O/0/1 confusion
const lobbies = new Map();

const server = http.createServer((req, res) => {
  const file = path.join(__dirname, 'public', req.url === '/' ? 'index.html' : req.url.split('?')[0]);
  if (!file.startsWith(path.join(__dirname, 'public'))) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    const T = { '.html':'text/html', '.json':'application/manifest+json', '.png':'image/png', '.jpg':'image/jpeg' };
    res.writeHead(200, { 'Content-Type': T[path.extname(file)] || 'text/plain' });
    res.end(data);
  });
});
const wss = new WebSocketServer({ server });

const newCode = () => {
  let c;
  do { c = Array.from({ length: 6 }, () => LETTERS[Math.random() * LETTERS.length | 0]).join(''); }
  while (lobbies.has(c));
  return c;
};
const HEX = /^#[0-9a-f]{6}$/i;
const FINISHES = ['solid', 'metallic', 'matte', 'pearl', 'chrome', 'chameleon'];
const cleanCar = (c = {}) => ({
  color: HEX.test(c.color) ? c.color : '#1f3fd0',
  finish: FINISHES.includes(c.finish) ? c.finish : 'metallic',
  stripe: HEX.test(c.stripe) ? c.stripe : '#ffffff',
  stripeOn: !!c.stripeOn,
  wheel: HEX.test(c.wheel) ? c.wheel : '#222222',
});
const cleanName = n => String(n || 'Driver').replace(/[<>]/g, '').slice(0, 16) || 'Driver';
const send = (ws, o) => ws.readyState === 1 && ws.send(JSON.stringify(o));
const lobbyInfo = L => ({
  t: 'lobby', code: L.code, host: L.host, phase: L.phase, max: MAX_PLAYERS,
  players: [...L.players.values()].map(p => ({ id: p.id, name: p.name, car: p.car, ready: p.ready })),
});
const broadcast = (L, o) => L.players.forEach(p => send(p.ws, o));
const pushLobby = L => broadcast(L, lobbyInfo(L));

function leave(ws) {
  const L = ws.lobby; if (!L) return;
  L.players.delete(ws.id); ws.lobby = null;
  if (!L.players.size) return lobbies.delete(L.code);
  if (L.host === ws.id) L.host = L.players.keys().next().value;
  pushLobby(L);
}

wss.on('connection', ws => {
  ws.id = Math.random().toString(36).slice(2, 8);
  send(ws, { t: 'hello', id: ws.id });

  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    const L = ws.lobby;
    switch (m.t) {
      case 'create': case 'join': {
        if (L) leave(ws);
        let lob;
        if (m.t === 'create') {
          lob = { code: newCode(), host: ws.id, phase: 'lobby', players: new Map(), state: {}, results: [] };
          lobbies.set(lob.code, lob);
        } else {
          lob = lobbies.get(String(m.code || '').toUpperCase().trim());
          if (!lob) return send(ws, { t: 'err', msg: 'No lobby with that code.' });
          if (lob.players.size >= MAX_PLAYERS) return send(ws, { t: 'err', msg: 'Lobby is full.' });
          if (lob.phase === 'racing') return send(ws, { t: 'err', msg: 'Race already started. Try again in a moment.' });
        }
        ws.lobby = lob;
        lob.players.set(ws.id, { id: ws.id, ws, name: cleanName(m.name), car: cleanCar(m.car), ready: false });
        pushLobby(lob); break;
      }
      case 'car': if (L) { L.players.get(ws.id).car = cleanCar(m.car); pushLobby(L); } break;
      case 'name': if (L) { L.players.get(ws.id).name = cleanName(m.name); pushLobby(L); } break;
      case 'ready': if (L) { L.players.get(ws.id).ready = !!m.v; pushLobby(L); } break;
      case 'start':
        if (L && L.host === ws.id && L.phase === 'lobby') {
          L.phase = 'racing'; L.results = []; L.state = {};
          broadcast(L, { t: 'go', order: [...L.players.keys()], laps: 3, seed: Date.now() });
          pushLobby(L);
        } break;
      case 's': // player state
        if (L && L.phase === 'racing') L.state[ws.id] = { id: ws.id, x: +m.x, z: +m.z, h: +m.h, v: +m.v, p: +m.p };
        break;
      case 'fin':
        if (L && !L.results.find(r => r.id === ws.id)) {
          L.results.push({ id: ws.id, name: L.players.get(ws.id).name, time: +m.time });
          broadcast(L, { t: 'results', results: L.results });
          if (L.results.length >= L.players.size) { L.phase = 'lobby'; pushLobby(L); }
        } break;
      case 'back': if (L && L.phase === 'racing' && L.host === ws.id) { L.phase = 'lobby'; pushLobby(L); } break;
      case 'leave': leave(ws); break;
    }
  });
  ws.on('close', () => leave(ws));
});

// 15 Hz snapshots to every racing lobby
setInterval(() => {
  lobbies.forEach(L => {
    if (L.phase !== 'racing') return;
    broadcast(L, { t: 'snap', cars: Object.values(L.state) });
  });
}, 1000 / 15);

server.listen(PORT, () => console.log('Gridlock running on http://localhost:' + PORT));
