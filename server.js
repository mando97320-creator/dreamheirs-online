// Dreamheirs : serveur de match en ligne (prototype)
// Le serveur fait tourner la simulation du jeu : c'est lui qui décide de tout (anti-triche),
// et il n'envoie à chaque équipe que ce qu'elle a le droit de voir (le brouillard).
const http = require('http');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const TEAM_SIZE = 3;
const WAIT_MS = 8000;       // attente max avant de compléter avec des bots
const TICK = 1 / 30;        // 30 calculs par seconde
const SEND_EVERY = 2;       // 15 envois par seconde
const FAIR = { foeDmg: 1, spread: 0.16, react: 0.25, pHp: 1, dmg: 0.85 };

const HTML_PATH = fs.existsSync(path.join(__dirname, 'public', 'index.html')) ? path.join(__dirname, 'public', 'index.html') : path.join(__dirname, 'index.html');
const HTML = fs.readFileSync(HTML_PATH, 'utf8');
const SRC = HTML.match(/<script>\n([\s\S]*)<\/script>/)[1];

// Le code du jeu est écrit pour un navigateur : on lui donne un faux navigateur minimal.
function makeSim() {
  const noop = () => {};
  const ctx2d = new Proxy({}, { get: (t, k) => (k === 'createRadialGradient' ? () => ({ addColorStop: noop }) : (k in t ? t[k] : noop)), set: (t, k, v) => { t[k] = v; return true; } });
  const el = () => ({ style: { setProperty: noop }, classList: { toggle: noop }, addEventListener: noop, querySelectorAll: () => [], setPointerCapture: noop, getContext: () => ctx2d, clientWidth: 900, clientHeight: 500, width: 0, height: 0, hidden: true, disabled: false, textContent: '', innerHTML: '', dataset: {} });
  const els = {};
  const sandbox = {
    document: { getElementById: (id) => els[id] || (els[id] = el()), createElement: el, querySelectorAll: () => [] },
    window: { devicePixelRatio: 1 }, navigator: {}, addEventListener: noop, ResizeObserver: class { observe() {} },
    requestAnimationFrame: noop, setTimeout: noop, performance: { now: () => Date.now() }, console, Math, JSON, Map, Set, Object, Array, Number, String, isFinite,
  };
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox);
  const dh = sandbox.window.__dh;
  dh.setDiff(FAIR);
  dh.setDiffName('normal');
  return dh;
}

const send = (ws, m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
const KEYS = ['viking', 'legion', 'griot', 'gaulois', 'sables', 'kitsune', 'jaguar', 'inca'];

class Room {
  constructor(players) {
    this.players = players;
    this.sim = makeSim();
    const slots = [];
    players.forEach((ws, i) => { ws.team = i % 2; slots.push({ team: ws.team, human: true, trio: ws.info.trio, lvls: ws.info.lvls, name: ws.info.name, ws }); });
    for (const t of [0, 1]) while (slots.filter((s) => s.team === t).length < TEAM_SIZE) slots.push({ team: t, human: false });
    const arena = Math.floor(Math.random() * 3);
    const G = this.sim.newNet(slots.map(({ ws, ...s }) => s), arena);
    // relier chaque joueur à son personnage
    const humans = G.units.filter((u) => u.remote);
    slots.filter((s) => s.human).forEach((s, i) => { s.ws.unitId = humans[i].id; s.ws.room = this; });
    for (const ws of players) send(ws, { t: 'start', id: ws.unitId, team: ws.team, ar: arena, h: players.length });
    this.tick = 0;
    this.started = Date.now() + 4000; // laisse le temps de lire l'écran d'annonce
    this.timer = setInterval(() => this.step(), TICK * 1000);
    console.log(`Match lancé : ${players.length} joueur(s), arène ${arena}`);
  }
  step() {
    if (Date.now() < this.started) { this.broadcast(); return; }
    const G = this.sim.G();
    this.sim.update(TICK);
    this.tick++;
    if (this.tick % SEND_EVERY === 0 || G.over) this.broadcast();
    if (G.over) {
      const s = G.score;
      const winner = s[0] > s[1] ? 0 : s[1] > s[0] ? 1 : -1;
      for (const ws of this.players) send(ws, { t: 'end', win: winner === -1 ? null : winner === ws.team, sc: ws.team ? [s[1], s[0]] : s.slice() });
      this.close();
    }
  }
  broadcast() {
    const snaps = [this.sim.netSnap(0), this.sim.netSnap(1)];
    for (const ws of this.players) send(ws, snaps[ws.team]);
  }
  input(ws, m) { if (Date.now() >= this.started) this.sim.netInput(ws.unitId, m); }
  leave(ws) {
    this.sim.netLeave(ws.unitId);
    this.players = this.players.filter((p) => p !== ws);
    if (!this.players.length) this.close();
  }
  close() { clearInterval(this.timer); rooms.delete(this); }
}

const rooms = new Set();
let queue = [];

const server = http.createServer((req, res) => {
  if (req.url === '/' || req.url.startsWith('/?') || req.url === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(fs.readFileSync(HTML_PATH));
  } else if (/^\/models\/[a-z0-9_]+\.glb$/.test(req.url)) {
    const f = path.join(path.dirname(HTML_PATH), req.url);
    if (!fs.existsSync(f)) { res.writeHead(404); return res.end('Introuvable'); }
    res.writeHead(200, { 'Content-Type': 'model/gltf-binary', 'Cache-Control': 'public, max-age=86400' });
    fs.createReadStream(f).pipe(res);
  } else if (/^\/(story|spr)\/[a-z0-9_]+\.webp$/.test(req.url)) {
    const f = path.join(path.dirname(HTML_PATH), req.url);
    if (!fs.existsSync(f)) { res.writeHead(404); return res.end('Introuvable'); }
    res.writeHead(200, { 'Content-Type': 'image/webp', 'Cache-Control': 'public, max-age=86400' });
    fs.createReadStream(f).pipe(res);
  } else if (/^\/(film|son)\/[a-z0-9_]+\.(mp4|mp3)$/.test(req.url)) {
    const f = path.join(path.dirname(HTML_PATH), req.url);
    if (!fs.existsSync(f)) { res.writeHead(404); return res.end('Introuvable'); }
    const size = fs.statSync(f).size, type = req.url.endsWith('.mp4') ? 'video/mp4' : 'audio/mpeg';
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (m) {
      const st = m[1] ? +m[1] : 0, en = m[2] ? Math.min(+m[2], size - 1) : size - 1;
      res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${st}-${en}/${size}`, 'Accept-Ranges': 'bytes', 'Content-Length': en - st + 1, 'Cache-Control': 'public, max-age=86400' });
      fs.createReadStream(f, { start: st, end: en }).pipe(res);
    } else {
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': size, 'Accept-Ranges': 'bytes', 'Cache-Control': 'public, max-age=86400' });
      fs.createReadStream(f).pipe(res);
    }
  } else if (req.url === '/icon.png' || req.url === '/icon192.png' || req.url === '/manifest.webmanifest') {
    const f = path.join(path.dirname(HTML_PATH), req.url);
    if (!fs.existsSync(f)) { res.writeHead(404); return res.end('Introuvable'); }
    res.writeHead(200, { 'Content-Type': req.url.endsWith('.png') ? 'image/png' : 'application/manifest+json', 'Cache-Control': 'public, max-age=86400' });
    fs.createReadStream(f).pipe(res);
  } else if (req.url === '/confidentialite') {
    const f = path.join(path.dirname(HTML_PATH), 'confidentialite.html');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    fs.createReadStream(f).pipe(res);
  } else if (req.url === '/sante') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, matchs: rooms.size, enAttente: queue.length }));
  } else { res.writeHead(404); res.end('Introuvable'); }
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
wss.on('connection', (ws) => {
  ws.on('message', (raw) => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'join' && !ws.info && !ws.room) {
      const trio = Array.isArray(m.trio) ? m.trio.filter((k) => KEYS.includes(k)).slice(0, 3) : [];
      const lvls = {}; for (const k of KEYS) lvls[k] = Math.max(1, Math.min(7, (m.lvls && m.lvls[k]) | 0));
      ws.info = { name: String(m.name || 'Rêveur').slice(0, 16), trio: trio.length === 3 ? trio : null, lvls };
      ws.queuedAt = Date.now();
      queue.push(ws);
      pushQueue();
    } else if (ws.room) ws.room.input(ws, m);
  });
  ws.on('close', () => { queue = queue.filter((q) => q !== ws); if (ws.room) ws.room.leave(ws); pushQueue(); });
});

function pushQueue() {
  const w = queue.length ? Math.max(0, Math.ceil((WAIT_MS - (Date.now() - queue[0].queuedAt)) / 1000)) : 0;
  for (const ws of queue) send(ws, { t: 'q', n: queue.length, w });
}
setInterval(() => {
  while (queue.length >= TEAM_SIZE * 2) rooms.add(new Room(queue.splice(0, TEAM_SIZE * 2)));
  if (queue.length && Date.now() - queue[0].queuedAt >= WAIT_MS) { const r = new Room(queue.splice(0, queue.length)); rooms.add(r); }
  pushQueue();
}, 1000);

server.listen(PORT, () => console.log(`Dreamheirs en ligne sur le port ${PORT}`));
