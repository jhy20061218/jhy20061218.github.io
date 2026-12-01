// FPS 联机服务器
// - Worker 入口：/room/<房间码> 升级为 WebSocket，转交给该房间的 Durable Object
// - Room（Durable Object）：保存房间内玩家状态，20Hz 广播位置，判定伤害/击杀/复活/胜负
//
// 设计取舍：给朋友之间玩，移动和命中检测由客户端计算（客户端权威），
// 服务器只做基本校验（射速、存活、距离），以节省 Cloudflare 免费额度和延迟。

const MAX_PLAYERS = 8;
const MAX_HP = 100;
const DMG_BODY = 20;
const DMG_HEAD = 50;
const FIRE_COOLDOWN_MS = 85; // 客户端射速 ~8.5 发/秒，留一点余量
const RESPAWN_MS = 3000;
const SPAWN_PROTECT_MS = 1500;
const KILLS_TO_WIN = 20;
const INTERMISSION_MS = 8000;
const TICK_MS = 50;
const MAX_MSGS_PER_SEC = 60;

// 与客户端 js/map.js 中的 SPAWNS 保持一致：[x, z, yaw]
const SPAWNS = [
  [26, 26, Math.PI * 0.25], [-26, 26, -Math.PI * 0.25],
  [26, -26, Math.PI * 0.75], [-26, -26, -Math.PI * 0.75],
  [0, 27, 0], [0, -27, Math.PI], [27, 0, Math.PI * 0.5], [-27, 0, -Math.PI * 0.5],
];

const COLORS = ['#ff5a5f', '#3fa9f5', '#ffd23f', '#7bd389', '#c17bff', '#ff9f43', '#2ee6d6', '#ff6bcb'];

const ROOM_RE = /^[A-Za-z0-9_-]{1,24}$/;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const m = url.pathname.match(/^\/room\/([^/]+)$/);
    if (url.pathname === '/' || url.pathname === '/health') {
      return new Response('fps server ok', { headers: { 'content-type': 'text/plain' } });
    }
    if (!m) return new Response('not found', { status: 404 });

    const code = m[1].toUpperCase();
    if (!ROOM_RE.test(code)) return new Response('bad room code', { status: 400 });

    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('expected websocket', { status: 426 });
    }
    if (!originAllowed(request.headers.get('Origin'), env)) {
      return new Response('origin not allowed', { status: 403 });
    }

    const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
    return stub.fetch(request);
  },
};

function originAllowed(origin, env) {
  if (!origin) return false;
  try {
    const u = new URL(origin);
    if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') return true;
  } catch {
    return false;
  }
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  return allowed.includes(origin);
}

export class Room {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.players = new Map(); // id -> player
    this.nextId = 1;
    this.timer = null;
    this.intermission = false;
  }

  async fetch(request) {
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();
    this.attach(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  attach(ws) {
    let player = null;
    let windowStart = Date.now();
    let msgCount = 0;

    ws.addEventListener('message', (ev) => {
      const now = Date.now();
      if (now - windowStart > 1000) { windowStart = now; msgCount = 0; }
      if (++msgCount > MAX_MSGS_PER_SEC) return;
      if (typeof ev.data !== 'string' || ev.data.length > 2000) return;

      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (!msg || typeof msg.t !== 'string') return;

      if (!player) {
        if (msg.t !== 'join') return;
        player = this.join(ws, msg);
        return;
      }
      this.handle(player, msg, now);
    });

    const close = () => {
      if (!player) return;
      this.players.delete(player.id);
      this.broadcast({ t: 'leave', id: player.id });
      player = null;
      if (this.players.size === 0) this.stopTick();
    };
    ws.addEventListener('close', close);
    ws.addEventListener('error', close);
  }

  join(ws, msg) {
    if (this.players.size >= MAX_PLAYERS) {
      send(ws, { t: 'full' });
      ws.close(4001, 'room full');
      return null;
    }
    const name = cleanName(msg.name) || `玩家${this.nextId}`;
    const used = new Set([...this.players.values()].map((p) => p.color));
    const color = COLORS.find((c) => !used.has(c)) || COLORS[0];
    const id = this.nextId++;
    const now = Date.now();
    const sp = this.pickSpawn();
    const player = {
      id, ws, name, color,
      p: [sp[0], 0, sp[1]], r: [sp[2], 0],
      hp: MAX_HP, k: 0, d: 0, alive: true,
      lastShot: 0, protectUntil: now + SPAWN_PROTECT_MS,
    };
    this.players.set(id, player);

    send(ws, {
      t: 'welcome', id, target: KILLS_TO_WIN,
      spawn: [sp[0], 0, sp[1], sp[2]],
      players: [...this.players.values()].map(publicPlayer),
      intermission: this.intermission,
    });
    this.broadcast({ t: 'join', player: publicPlayer(player) }, id);
    this.startTick();
    return player;
  }

  handle(pl, msg, now) {
    switch (msg.t) {
      case 's': { // 位置 / 朝向
        if (!pl.alive) return;
        const p = vec3(msg.p);
        const r = Array.isArray(msg.r) ? msg.r.map(Number) : null;
        if (!p || !r || r.length !== 2 || !r.every(Number.isFinite)) return;
        // 地图范围约 ±32，留余量
        if (Math.abs(p[0]) > 40 || Math.abs(p[2]) > 40 || p[1] < -5 || p[1] > 30) return;
        pl.p = p;
        pl.r = r;
        return;
      }
      case 'f': { // 开火
        if (!pl.alive || this.intermission) return;
        if (now - pl.lastShot < FIRE_COOLDOWN_MS) return;
        pl.lastShot = now;
        pl.protectUntil = 0; // 开火即取消出生保护
        const o = vec3(msg.o);
        const e = vec3(msg.e);
        if (o && e) this.broadcast({ t: 'shot', id: pl.id, o, e }, pl.id);

        const target = this.players.get(Number(msg.hit));
        if (!target || target === pl || !target.alive) return;
        if (now < target.protectUntil) return;
        if (dist(pl.p, target.p) > 120) return;
        const head = msg.hs === true;
        target.hp -= head ? DMG_HEAD : DMG_BODY;
        if (target.hp > 0) {
          this.broadcast({ t: 'dmg', id: target.id, hp: target.hp, by: pl.id });
          return;
        }
        this.kill(pl, target, head);
        return;
      }
      case 'ping':
        send(pl.ws, { t: 'pong', c: msg.c });
        return;
      case 'chat': {
        const text = typeof msg.text === 'string' ? msg.text.trim().slice(0, 120) : '';
        if (text) this.broadcast({ t: 'chat', id: pl.id, text });
        return;
      }
    }
  }

  kill(killer, victim, head) {
    victim.hp = 0;
    victim.alive = false;
    victim.d++;
    killer.k++;
    this.broadcast({ t: 'kill', k: killer.id, v: victim.id, hs: head, kk: killer.k, vd: victim.d });

    if (killer.k >= KILLS_TO_WIN) {
      this.endRound(killer);
      return;
    }
    const vid = victim.id;
    setTimeout(() => {
      const v = this.players.get(vid);
      if (v && !v.alive && !this.intermission) this.respawn(v);
    }, RESPAWN_MS);
  }

  respawn(pl) {
    const sp = this.pickSpawn(pl.id);
    pl.p = [sp[0], 0, sp[1]];
    pl.r = [sp[2], 0];
    pl.hp = MAX_HP;
    pl.alive = true;
    pl.protectUntil = Date.now() + SPAWN_PROTECT_MS;
    this.broadcast({ t: 'spawn', id: pl.id, p: pl.p, yaw: sp[2] });
  }

  endRound(winner) {
    this.intermission = true;
    this.broadcast({
      t: 'win', id: winner.id,
      scores: [...this.players.values()].map((p) => [p.id, p.k, p.d]),
      ms: INTERMISSION_MS,
    });
    setTimeout(() => {
      this.intermission = false;
      for (const p of this.players.values()) { p.k = 0; p.d = 0; }
      this.broadcast({ t: 'reset' });
      for (const p of this.players.values()) this.respawn(p);
    }, INTERMISSION_MS);
  }

  // 选离其他活着的玩家最远的出生点（带一点随机）
  pickSpawn(excludeId) {
    const others = [...this.players.values()].filter((p) => p.alive && p.id !== excludeId);
    if (others.length === 0) return SPAWNS[Math.floor(Math.random() * SPAWNS.length)];
    const scored = SPAWNS.map((s) => {
      let min = Infinity;
      for (const o of others) min = Math.min(min, Math.hypot(o.p[0] - s[0], o.p[2] - s[1]));
      return [min + Math.random() * 6, s];
    });
    scored.sort((a, b) => b[0] - a[0]);
    return scored[0][1];
  }

  startTick() {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  stopTick() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  tick() {
    if (this.players.size === 0) { this.stopTick(); return; }
    const ps = [];
    for (const p of this.players.values()) {
      if (!p.alive) continue;
      ps.push([p.id, round2(p.p[0]), round2(p.p[1]), round2(p.p[2]), round3(p.r[0]), round3(p.r[1])]);
    }
    this.broadcast({ t: 'snap', ps });
  }

  broadcast(msg, exceptId) {
    const data = JSON.stringify(msg);
    for (const p of this.players.values()) {
      if (p.id === exceptId) continue;
      try { p.ws.send(data); } catch { /* 连接已断开，close 事件会清理 */ }
    }
  }
}

function publicPlayer(p) {
  return { id: p.id, name: p.name, color: p.color, p: p.p, r: p.r, hp: p.hp, k: p.k, d: p.d, alive: p.alive };
}

function send(ws, msg) {
  try { ws.send(JSON.stringify(msg)); } catch { /* ignore */ }
}

function cleanName(s) {
  if (typeof s !== 'string') return '';
  return s.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16);
}

function vec3(v) {
  if (!Array.isArray(v) || v.length !== 3) return null;
  const out = v.map(Number);
  return out.every(Number.isFinite) ? out : null;
}

function dist(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

const round2 = (n) => Math.round(n * 100) / 100;
const round3 = (n) => Math.round(n * 1000) / 1000;
