const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static("public"));

const rooms = new Map();
const TICK = 50; // 20Hz server sync
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function roomFor(code) {
  if (!rooms.has(code)) rooms.set(code, { players: new Map(), shots: [] });
  return rooms.get(code);
}

function publicPlayers(room) {
  return [...room.players.values()].map(p => ({
    id: p.id, name: p.name, team: p.team,
    x: p.x, y: p.y, z: p.z, yaw: p.yaw,
    hp: p.hp, score: p.score, sliding: p.sliding
  }));
}

function leave(socket) {
  const code = socket.data.room;
  if (!code || !rooms.has(code)) return;
  const room = rooms.get(code);
  room.players.delete(socket.id);
  socket.leave(code);
  io.to(code).emit("state", { players: publicPlayers(room), shots: room.shots });
  if (!room.players.size) rooms.delete(code);
  socket.data.room = null;
}

io.on("connection", socket => {
  socket.on("join", ({ room: rawRoom, name, team }, cb) => {
    leave(socket);
    const code = String(rawRoom || "arena-1").trim().slice(0, 24) || "arena-1";
    const r = roomFor(code);

    if (r.players.size >= 3) {
      return cb?.({ ok: false, error: "Room is full (max 3 players for 1v1 or 1v2)." });
    }
    const chosen = team === "blue" ? "blue" : "red";
    const teamCount = [...r.players.values()].filter(p => p.team === chosen).length;
    if (teamCount >= 2) {
      return cb?.({ ok: false, error: `${chosen.toUpperCase()} team is full (max 2).` });
    }

    const spawnX = chosen === "red" ? -8 : 8;
    const spawnYaw = chosen === "red" ? -Math.PI / 2 : Math.PI / 2;

    const p = {
      id: socket.id,
      name: String(name || "Player").trim().slice(0, 16) || "Player",
      team: chosen,
      x: spawnX, y: 1, z: (teamCount === 1 ? 3 : -3),
      yaw: spawnYaw,
      hp: 100, score: 0, sliding: false, lastShot: 0
    };

    r.players.set(socket.id, p);
    socket.data.room = code;
    socket.join(code);

    cb?.({ ok: true, id: socket.id, room: code, team: chosen, spawn: { x: p.x, y: p.y, z: p.z, yaw: p.yaw } });
    io.to(code).emit("state", { players: publicPlayers(r), shots: r.shots });
  });

  socket.on("input", data => {
    const code = socket.data.room;
    const r = rooms.get(code);
    const p = r?.players.get(socket.id);
    if (!p || !data) return;
    p.x = clamp(Number(data.x) || 0, -19, 19);
    p.y = clamp(Number(data.y) || 1, 0.8, 12);
    p.z = clamp(Number(data.z) || 0, -19, 19);
    p.yaw = Number(data.yaw) || 0;
    p.sliding = !!data.sliding;
  });

  socket.on("shoot", data => {
    const code = socket.data.room;
    const r = rooms.get(code);
    const p = r?.players.get(socket.id);
    if (!p || Date.now() - p.lastShot < 280) return;

    p.lastShot = Date.now();
    const yaw = Number(data?.yaw ?? p.yaw);
    const pitch = Number(data?.pitch ?? 0);

    // Fixed forward vector matching Three.js camera (-sin(yaw), -cos(yaw))
    const cosP = Math.cos(pitch);
    const dx = -Math.sin(yaw) * cosP;
    const dy = Math.sin(pitch);
    const dz = -Math.cos(yaw) * cosP;

    r.shots.push({
      id: Math.random().toString(36).slice(2),
      owner: p.id,
      team: p.team,
      x: p.x + dx * 0.8,
      y: p.y + 0.45 + dy * 0.5,
      z: p.z + dz * 0.8,
      dx, dy, dz,
      born: Date.now()
    });
  });

  socket.on("disconnect", () => leave(socket));
});

setInterval(() => {
  const now = Date.now();
  for (const [code, r] of rooms) {
    for (const s of r.shots) {
      s.x += s.dx * 1.4;
      s.y += s.dy * 1.4;
      s.z += s.dz * 1.4;
    }

    r.shots = r.shots.filter(
      s => now - s.born < 1800 && Math.abs(s.x) < 22 && Math.abs(s.z) < 22 && s.y > -0.5 && s.y < 16
    );

    for (const s of [...r.shots]) {
      for (const p of r.players.values()) {
        if (p.id === s.owner || p.team === s.team) continue;
        const distXZ = Math.hypot(p.x - s.x, p.z - s.z);
        const distY = Math.abs((p.y + 0.3) - s.y);
        if (distXZ < 0.95 && distY < 1.35) {
          p.hp -= 25;
          r.shots = r.shots.filter(x => x !== s);
          if (p.hp <= 0) {
            const attacker = r.players.get(s.owner);
            if (attacker) attacker.score += 1;
            p.hp = 100;
            p.x = p.team === "red" ? -8 : 8;
            p.y = 1;
            p.z = (Math.random() - 0.5) * 8;
            io.to(p.id).emit("respawn", { x: p.x, y: p.y, z: p.z });
          } else {
            io.to(p.id).emit("hit");
          }
          break;
        }
      }
    }

    io.to(code).emit("state", { players: publicPlayers(r), shots: r.shots });
  }
}, TICK);

const port = process.env.PORT || 3000;
server.listen(port, () => console.log(`Skyhook Arena running on http://localhost:${port}`));
