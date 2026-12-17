// Abandoned House multiplayer relay.
// Rooms have a 4-letter code. The first player is the host. The server only relays messages.
const { WebSocketServer } = require('ws');
const PORT = process.env.PORT || 8080;
const MAX_PLAYERS = 4;
const wss = new WebSocketServer({ port: PORT });
const rooms = new Map();   // code -> { players: Map(id -> { ws, name }), host }
let nextId = 1;

function makeCode() {
  let c;
  do { c = Math.random().toString(36).slice(2, 6).toUpperCase(); } while (rooms.has(c));
  return c;
}
function send(ws, msg) { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); }
function broadcast(code, msg, exceptId) {
  const r = rooms.get(code);
  if (!r) return;
  for (const [id, p] of r.players) if (id !== exceptId) send(p.ws, msg);
}
function join(ws, code, name) {
  const r = rooms.get(code);
  r.players.set(ws.id, { ws, name });
  ws.room = code;
  const list = [...r.players].map(([id, p]) => ({ id, name: p.name }));
  send(ws, { t: 'joined', code, id: ws.id, host: r.host === ws.id, players: list });
  broadcast(code, { t: 'peer', id: ws.id, name }, ws.id);
}
function leave(ws) {
  const code = ws.room;
  if (!code) return;
  const r = rooms.get(code);
  if (!r) return;
  r.players.delete(ws.id);
  ws.room = null;
  if (r.players.size === 0) { rooms.delete(code); return; }
  broadcast(code, { t: 'left', id: ws.id });
  if (r.host === ws.id) {
    r.host = [...r.players.keys()][0];
    broadcast(code, { t: 'host', id: r.host });
  }
}

wss.on('connection', (ws) => {
  ws.id = nextId++;
  ws.room = null;
  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch (e) { return; }
    const name = String(m.name || 'player').slice(0, 16);
    if (m.t === 'create') {
      if (ws.room) leave(ws);
      const code = makeCode();
      rooms.set(code, { players: new Map(), host: ws.id });
      join(ws, code, name);
    } else if (m.t === 'join') {
      if (ws.room) leave(ws);
      const code = String(m.code || '').toUpperCase().trim();
      const r = rooms.get(code);
      if (!r) return send(ws, { t: 'error', msg: 'No room with that code.' });
      if (r.players.size >= MAX_PLAYERS) return send(ws, { t: 'error', msg: 'That room is full.' });
      join(ws, code, name);
    } else if (m.t === 'state' && ws.room) {
      broadcast(ws.room, { t: 'state', id: ws.id, x: +m.x || 0, z: +m.z || 0, yaw: +m.yaw || 0,
        crouch: !!m.crouch, level: +m.level || 1, phase: String(m.phase || '') }, ws.id);
    } else if (m.t === 'mon' && ws.room) {
      const r = rooms.get(ws.room);
      if (r && r.host === ws.id && Array.isArray(m.list)) {
        broadcast(ws.room, { t: 'mon', list: m.list.slice(0, 8) }, ws.id);
      }
    }
  });
  ws.on('close', () => leave(ws));
});
console.log('Abandoned House server listening on port ' + PORT);
