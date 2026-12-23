import { Game } from "./game.js";
import { CONFIG, CONTROL_IDS } from "./config.js";
import { playSound } from "./sounds.js";

const $ = id => document.getElementById(id);
const socket = io();

let game = null;
let myId = null;
let editingLayout = false;
let lastSend = 0;
let fireTimer = null;

const input = { forward: 0, back: 0, left: 0, right: 0 };

function savePositions() {
  const data = {};
  for (const id of CONTROL_IDS) {
    const el = $(id);
    if (el && el.style.left && el.style.top) {
      data[id] = { left: el.style.left, top: el.style.top };
    }
  }
  localStorage.setItem("skyhook-buttons", JSON.stringify(data));
}

function loadPositions() {
  try {
    const data = JSON.parse(localStorage.getItem("skyhook-buttons") || "{}");
    for (const [id, v] of Object.entries(data)) {
      const el = $(id);
      if (el && v.left && v.top) {
        el.style.left = v.left;
        el.style.top = v.top;
        el.style.right = "auto";
        el.style.bottom = "auto";
      }
    }
  } catch {}
}

function makeDraggable(el) {
  let drag = null;
  el.addEventListener("pointerdown", e => {
    if (!editingLayout) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = el.getBoundingClientRect();
    drag = { id: e.pointerId, ox: e.clientX - rect.left, oy: e.clientY - rect.top };
    el.setPointerCapture(e.pointerId);
  });
  el.addEventListener("pointermove", e => {
    if (!drag || e.pointerId !== drag.id) return;
    el.style.left = Math.max(0, Math.min(innerWidth - el.offsetWidth, e.clientX - drag.ox)) + "px";
    el.style.top = Math.max(0, Math.min(innerHeight - el.offsetHeight, e.clientY - drag.oy)) + "px";
    el.style.right = "auto";
    el.style.bottom = "auto";
  });
  const end = () => {
    if (drag) {
      drag = null;
      savePositions();
    }
  };
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);
}

function requestFullscreenAndRotate() {
  const el = document.documentElement;
  if (!document.fullscreenElement) {
    el.requestFullscreen?.().then(() => {
      screen.orientation?.lock?.("landscape").catch(() => {});
    }).catch(() => {});
  } else {
    document.exitFullscreen?.().catch(() => {});
  }
}

$("fullscreenBtn").onclick = requestFullscreenAndRotate;

function join(team) {
  const room = $("roomCode").value.trim() || "arena-1";
  const name = $("playerName").value.trim() || "Player";
  socket.emit("join", { room, name, team }, res => {
    if (!res?.ok) {
      $("joinError").textContent = res?.error || "Could not join room.";
      return;
    }
    myId = res.id;
    $("joinPanel").classList.add("hidden");
    $("hud").classList.remove("hidden");
    $("status").textContent = `${res.room} · ${res.team.toUpperCase()}`;

    game = new Game(input, sendLocal);
    game.setSpawn(res.spawn);

    loadPositions();
    CONTROL_IDS.forEach(id => makeDraggable($(id)));
    setupControls();
  });
}

$("redTeam").onclick = () => join("red");
$("blueTeam").onclick = () => join("blue");

function sendLocal(p) {
  const now = Date.now();
  if (now - lastSend > 45) {
    socket.emit("input", { x: p.x, y: p.y, z: p.z, yaw: p.yaw, sliding: p.sliding });
    lastSend = now;
  }
  $("health").textContent = `HP ${Math.round(p.hp ?? 100)}`;
}

socket.on("state", s => {
  if (!game) return;
  game.updatePlayers(s.players, myId);
  game.updateShots(s.shots);
  $("scoreboard").innerHTML = s.players
    .map(p => `<div style="color:${p.team === "red" ? "#ff7784" : "#79b8ff"}">${p.name} (${p.team.toUpperCase()}) · ${p.score} pts · ${p.hp} HP</div>`)
    .join("");
});

socket.on("respawn", pos => {
  game?.setSpawn(pos);
  playSound("hit");
});

socket.on("hit", () => playSound("hit"));

function fireOnce() {
  if (!game || editingLayout) return;
  socket.emit("shoot", { yaw: game.local.yaw, pitch: game.local.pitch });
  playSound("shot");
}

function setFiring(active) {
  if (active) {
    fireOnce();
    if (!fireTimer) fireTimer = setInterval(fireOnce, CONFIG.shotCooldown);
  } else {
    clearInterval(fireTimer);
    fireTimer = null;
  }
}

function setupControls() {
  $("jumpBtn").addEventListener("pointerdown", e => {
    if (editingLayout) return;
    e.preventDefault();
    if (game.jump()) playSound("jump");
  });

  $("slideBtn").addEventListener("pointerdown", e => {
    if (editingLayout) return;
    e.preventDefault();
    game.slide();
    playSound("slide");
  });

  $("hookBtn").addEventListener("pointerdown", e => {
    if (editingLayout) return;
    e.preventDefault();
    if (game.hook()) playSound("hook");
  });

  ["fireLeft", "fireRight"].forEach(id => {
    const el = $(id);
    el.addEventListener("pointerdown", e => {
      if (editingLayout) return;
      e.preventDefault();
      setFiring(true);
    });
    ["pointerup", "pointercancel", "pointerleave"].forEach(ev =>
      el.addEventListener(ev, () => setFiring(false))
    );
  });

  // Virtual Joystick (multi-touch safe)
  const stick = $("stick");
  const knob = $("knob");
  let stickId = null, cx = 0, cy = 0;

  stick.addEventListener("pointerdown", e => {
    if (editingLayout || stickId !== null) return;
    e.preventDefault();
    stickId = e.pointerId;
    stick.setPointerCapture(e.pointerId);
    const r = stick.getBoundingClientRect();
    cx = r.left + r.width / 2;
    cy = r.top + r.height / 2;
    moveStick(e);
  });
  stick.addEventListener("pointermove", e => {
    if (e.pointerId === stickId) moveStick(e);
  });
  const resetStick = e => {
    if (e.pointerId !== stickId) return;
    stickId = null;
    knob.style.transform = "";
    input.forward = input.back = input.left = input.right = 0;
  };
  stick.addEventListener("pointerup", resetStick);
  stick.addEventListener("pointercancel", resetStick);

  function moveStick(e) {
    const dx = e.clientX - cx;
    const dy = e.clientY - cy;
    const lim = 40;
    const len = Math.hypot(dx, dy) || 1;
    const x = (dx / len) * Math.min(lim, len);
    const y = (dy / len) * Math.min(lim, len);
    knob.style.transform = `translate(${x}px,${y}px)`;
    input.left = x < -10 ? 1 : 0;
    input.right = x > 10 ? 1 : 0;
    input.forward = y < -10 ? 1 : 0;
    input.back = y > 10 ? 1 : 0;
  }

  // Touch & Mouse Look on canvas
  let lookId = null, lastX = 0, lastY = 0;
  const canvas = game.renderer.domElement;

  canvas.addEventListener("pointerdown", e => {
    if (editingLayout || lookId !== null) return;
    lookId = e.pointerId;
    lastX = e.clientX;
    lastY = e.clientY;
  });
  addEventListener("pointermove", e => {
    if (e.pointerId !== lookId || !game) return;
    const sens = Number($("sensitivity").value) || CONFIG.lookSensitivity;
    game.local.yaw -= (e.clientX - lastX) * 0.0045 * sens;
    game.local.pitch -= (e.clientY - lastY) * 0.0035 * sens;
    game.local.pitch = Math.max(-1.15, Math.min(1.15, game.local.pitch));
    lastX = e.clientX;
    lastY = e.clientY;
  });
  const endLook = e => {
    if (e.pointerId === lookId) lookId = null;
  };
  addEventListener("pointerup", endLook);
  addEventListener("pointercancel", endLook);

  // Desktop keyboard controls
  addEventListener("keydown", e => {
    if (e.repeat) return;
    if (e.code === "KeyW") input.forward = 1;
    if (e.code === "KeyS") input.back = 1;
    if (e.code === "KeyA") input.left = 1;
    if (e.code === "KeyD") input.right = 1;
    if (e.code === "Space" && game.jump()) playSound("jump");
    if (e.code === "ShiftLeft") { game.slide(); playSound("slide"); }
    if (e.code === "KeyE" && game.hook()) playSound("hook");
    if (e.code === "Enter") fireOnce();
  });
  addEventListener("keyup", e => {
    if (e.code === "KeyW") input.forward = 0;
    if (e.code === "KeyS") input.back = 0;
    if (e.code === "KeyA") input.left = 0;
    if (e.code === "KeyD") input.right = 0;
  });
}

// Settings UI
const savedSens = localStorage.getItem("skyhook-sensitivity") || "1";
$("sensitivity").value = savedSens;
$("sensVal").textContent = Number(savedSens).toFixed(1);
$("sensitivity").oninput = e => {
  $("sensVal").textContent = Number(e.target.value).toFixed(1);
  localStorage.setItem("skyhook-sensitivity", e.target.value);
};

$("rightFireToggle").onchange = e => {
  $("fireRight").classList.toggle("hidden", !e.target.checked);
};

$("settingsBtn").onclick = () => {
  editingLayout = false;
  document.body.classList.remove("editing-controls");
  $("editBanner").classList.add("hidden");
  $("settings").classList.remove("hidden");
};

$("editLayoutBtn").onclick = () => {
  editingLayout = true;
  $("settings").classList.add("hidden");
  $("editBanner").classList.remove("hidden");
  document.body.classList.add("editing-controls");
};

$("closeSettings").onclick = () => {
  editingLayout = false;
  document.body.classList.remove("editing-controls");
  $("editBanner").classList.add("hidden");
  $("settings").classList.add("hidden");
};

$("resetControls").onclick = () => {
  localStorage.removeItem("skyhook-buttons");
  location.reload();
};
