import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js";
import { CONFIG } from "./config.js";

export class Game {
  constructor(input, onLocal) {
    this.input = input;
    this.onLocal = onLocal;
    this.myId = null;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(CONFIG.colors.sky);
    this.scene.fog = new THREE.Fog(CONFIG.colors.sky, 26, 70);

    this.camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, 0.1, 140);
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(innerWidth, innerHeight);
    document.body.prepend(this.renderer.domElement);

    this.clock = new THREE.Clock();
    this.players = new Map();
    this.shots = new Map();

    // Wall & platform collision list
    this.colliders = [];
    this.grappleMeshes = [];
    this.raycaster = new THREE.Raycaster();

    // ODM Gear hook state
    this.hookState = {
      active: false,
      target: new THREE.Vector3(),
      line: null
    };

    this.local = {
      x: 0, y: 1, z: 0, yaw: 0, pitch: 0,
      vy: 0, hp: 100, sliding: false, slideUntil: 0,
      grounded: true, lastHook: 0
    };

    this.buildMap();
    this.initHookCable();

    addEventListener("resize", this.onResize);
    this.rafId = requestAnimationFrame(this.animate);
  }

  onResize = () => {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(innerWidth, innerHeight);
  };

  addSolidBox(w, h, d, x, y, z, mat) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    this.scene.add(mesh);

    const box = new THREE.Box3().setFromObject(mesh);
    this.colliders.push({ mesh, box });
    this.grappleMeshes.push(mesh);
    return mesh;
  }

  buildMap() {
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x34445c, 2));
    const sun = new THREE.DirectionalLight(0xffffff, 1.8);
    sun.position.set(10, 20, 12);
    this.scene.add(sun);

    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(CONFIG.arenaSize, 0.5, CONFIG.arenaSize),
      new THREE.MeshStandardMaterial({ color: CONFIG.colors.floor })
    );
    floor.position.y = -0.25;
    this.scene.add(floor);
    this.grappleMeshes.push(floor);

    const grid = new THREE.GridHelper(CONFIG.arenaSize, CONFIG.arenaSize, 0x526783, 0x2a3b55);
    grid.position.y = 0.01;
    this.scene.add(grid);

    // Outer boundary walls
    const borderMat = new THREE.MeshStandardMaterial({ color: 0x243652 });
    const half = CONFIG.arenaSize / 2;
    this.addSolidBox(CONFIG.arenaSize, 6, 1, 0, 3, -half, borderMat);
    this.addSolidBox(CONFIG.arenaSize, 6, 1, 0, 3, half, borderMat);
    this.addSolidBox(1, 6, CONFIG.arenaSize, -half, 3, 0, borderMat);
    this.addSolidBox(1, 6, CONFIG.arenaSize, half, 3, 0, borderMat);

    // Pillars
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x344e70 });
    for (let i = -16; i <= 16; i += 8) {
      for (let j = -16; j <= 16; j += 8) {
        if (Math.abs(i) + Math.abs(j) < 12) continue;
        const h = 3.5 + (Math.abs(i * j) % 4);
        this.addSolidBox(2.6, h, 2.6, i, h / 2, j, wallMat);
      }
    }

    // Elevated platforms
    const platMat = new THREE.MeshStandardMaterial({ color: 0x526d91 });
    for (const [x, z] of [[-8, -7], [8, 7], [-8, 8], [8, -8]]) {
      this.addSolidBox(5, 0.7, 5, x, 2.2, z, platMat);
    }
  }

  initHookCable() {
    const geom = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3()
    ]);
    const mat = new THREE.LineBasicMaterial({ color: CONFIG.colors.cable });
    this.hookState.line = new THREE.Line(geom, mat);
    this.hookState.line.visible = false;
    this.hookState.line.frustumCulled = false;
    this.scene.add(this.hookState.line);
  }

  updateHookCable() {
    if (!this.hookState.active) {
      this.hookState.line.visible = false;
      return;
    }
    const p = this.local;
    const eyeY = p.y + (p.sliding ? CONFIG.slideCameraHeight : CONFIG.cameraHeight) - 1;
    const rightX = Math.cos(p.yaw) * 0.28;
    const rightZ = -Math.sin(p.yaw) * 0.28;

    const start = new THREE.Vector3(p.x + rightX, eyeY - 0.18, p.z + rightZ);
    const positions = this.hookState.line.geometry.attributes.position;
    positions.setXYZ(0, start.x, start.y, start.z);
    positions.setXYZ(1, this.hookState.target.x, this.hookState.target.y, this.hookState.target.z);
    positions.needsUpdate = true;
    this.hookState.line.visible = true;
  }

  releaseHook() {
    this.hookState.active = false;
    this.hookState.line.visible = false;
  }

  // Horizontal & Vertical collision resolution against all walls and platforms
  resolveCollisions(prevY) {
    const p = this.local;
    const r = CONFIG.playerRadius;
    const feetY = p.y - 1;
    const headY = feetY + (p.sliding ? 1.0 : CONFIG.playerHeight);

    let onGround = false;

    for (const c of this.colliders) {
      const b = c.box;

      // Landing on top of platform / pillar
      const insideXZ = p.x + r > b.min.x && p.x - r < b.max.x && p.z + r > b.min.z && p.z - r < b.max.z;
      if (insideXZ) {
        const prevFeet = prevY - 1;
        if (p.vy <= 0 && prevFeet >= b.max.y - 0.35 && feetY <= b.max.y) {
          p.y = b.max.y + 1;
          p.vy = 0;
          onGround = true;
          continue;
        }
        // Hitting head on underside of platform
        if (p.vy > 0 && headY >= b.min.y && feetY < b.min.y) {
          p.vy = 0;
          continue;
        }
      }

      // Skip side collision if completely above or below the box
      if (feetY >= b.max.y - 0.15 || headY <= b.min.y + 0.05) continue;

      // Push player out horizontally
      const closestX = Math.max(b.min.x, Math.min(p.x, b.max.x));
      const closestZ = Math.max(b.min.z, Math.min(p.z, b.max.z));
      const dx = p.x - closestX;
      const dz = p.z - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < r * r) {
        const dist = Math.sqrt(distSq);
        if (dist > 0.0001) {
          const push = r - dist;
          p.x += (dx / dist) * push;
          p.z += (dz / dist) * push;
        } else {
          p.x += r;
        }
      }
    }

    if (p.y <= 1) {
      p.y = 1;
      p.vy = 0;
      onGround = true;
    }

    p.grounded = onGround;
  }

  makePlayer(p) {
    const group = new THREE.Group();
    const color = CONFIG.colors[p.team] || 0xffffff;
    const body = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.42, 0.7, 4, 8),
      new THREE.MeshStandardMaterial({ color })
    );
    body.position.y = 0.85;
    group.add(body);

    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0xf2c7a5 })
    );
    head.position.y = 1.55;
    group.add(head);

    const visor = new THREE.Mesh(
      new THREE.BoxGeometry(0.38, 0.12, 0.12),
      new THREE.MeshStandardMaterial({ color: 0x111827 })
    );
    visor.position.set(0, 1.58, -0.24);
    group.add(visor);

    this.scene.add(group);
    return group;
  }

  setSpawn(spawn) {
    if (!spawn) return;
    this.releaseHook();
    this.local.x = spawn.x;
    this.local.y = spawn.y;
    this.local.z = spawn.z;
    if (typeof spawn.yaw === "number") this.local.yaw = spawn.yaw;
    this.local.vy = 0;
  }

  updatePlayers(list, myId) {
    this.myId = myId;
    const alive = new Set();
    for (const p of list) {
      alive.add(p.id);
      let obj = this.players.get(p.id);
      if (!obj) {
        obj = this.makePlayer(p);
        this.players.set(p.id, obj);
      }
      obj.visible = p.id !== myId;
      obj.position.set(p.x, p.y - 1, p.z);
      obj.rotation.y = p.yaw;
      if (p.id === myId) this.local.hp = p.hp;
    }
    for (const [id, obj] of this.players) {
      if (!alive.has(id)) {
        this.scene.remove(obj);
        this.players.delete(id);
      }
    }
  }

  updateShots(list) {
    const alive = new Set();
    for (const s of list) {
      alive.add(s.id);
      let m = this.shots.get(s.id);
      if (!m) {
        m = new THREE.Mesh(
          new THREE.SphereGeometry(0.14, 8, 8),
          new THREE.MeshBasicMaterial({ color: s.team === "red" ? 0xff6b76 : 0x6bb5ff })
        );
        this.scene.add(m);
        this.shots.set(s.id, m);
      }
      m.position.set(s.x, s.y, s.z);
    }
    for (const [id, m] of this.shots) {
      if (!alive.has(id)) {
        this.scene.remove(m);
        this.shots.delete(id);
      }
    }
  }

  move(input, dt) {
    const p = this.local;
    const scale = dt * 60;
    const prevY = p.y;

    if (p.sliding && Date.now() > p.slideUntil) p.sliding = false;

    if (this.hookState.active) {
      // ODM Gear smooth cable pull
      const target = this.hookState.target;
      const toTarget = new THREE.Vector3(target.x - p.x, target.y - p.y, target.z - p.z);
      const dist = toTarget.length();

      if (dist < 1.8) {
        this.releaseHook();
        p.vy = Math.max(p.vy, 0.1);
      } else {
        toTarget.normalize();
        p.x += toTarget.x * CONFIG.hookPullSpeed * scale;
        p.y += toTarget.y * CONFIG.hookPullSpeed * scale;
        p.z += toTarget.z * CONFIG.hookPullSpeed * scale;
        p.vy = toTarget.y * 0.12;
        p.grounded = false;
      }
    } else {
      const speed = p.sliding ? CONFIG.slideSpeed : CONFIG.playerSpeed;
      const forward = (input.forward ? 1 : 0) - (input.back ? 1 : 0);
      const side = (input.right ? 1 : 0) - (input.left ? 1 : 0);

      const len = Math.hypot(forward, side) || 1;
      const f = forward / len;
      const s = side / len;

      p.x += (-Math.sin(p.yaw) * f + Math.cos(p.yaw) * s) * speed * scale;
      p.z += (-Math.cos(p.yaw) * f - Math.sin(p.yaw) * s) * speed * scale;

      p.vy -= CONFIG.gravity * scale;
      p.y += p.vy * scale;
    }

    this.resolveCollisions(prevY);

    p.x = THREE.MathUtils.clamp(p.x, -19.2, 19.2);
    p.z = THREE.MathUtils.clamp(p.z, -19.2, 19.2);

    const eyeH = p.sliding ? CONFIG.slideCameraHeight : CONFIG.cameraHeight;
    this.camera.position.set(p.x, p.y + eyeH - 1, p.z);
    this.camera.rotation.order = "YXZ";
    this.camera.rotation.y = p.yaw;
    this.camera.rotation.x = p.pitch;

    this.updateHookCable();
    this.onLocal?.(p);
  }

  jump() {
    if (this.hookState.active) {
      this.releaseHook();
      this.local.vy = CONFIG.jumpVelocity;
      this.local.grounded = false;
      return true;
    }
    if (this.local.grounded) {
      this.local.vy = CONFIG.jumpVelocity;
      this.local.grounded = false;
      return true;
    }
    return false;
  }

  slide() {
    this.local.sliding = true;
    this.local.slideUntil = Date.now() + CONFIG.slideDuration;
  }

  hook() {
    if (this.hookState.active) {
      this.releaseHook();
      return false;
    }
    const now = Date.now();
    if (now - this.local.lastHook < CONFIG.hookCooldown) return false;
    this.local.lastHook = now;

    // Shoot ray from center crosshair
    this.raycaster.setFromCamera(new THREE.Vector2(0, 0), this.camera);
    const hits = this.raycaster.intersectObjects(this.grappleMeshes, false);

    if (hits.length > 0 && hits[0].distance <= CONFIG.hookRange) {
      this.hookState.target.copy(hits[0].point);
      this.hookState.active = true;
      return true;
    }

    // Fallback: shoot cable straight ahead in the air if no wall is in range
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    this.hookState.target.copy(this.camera.position).addScaledVector(dir, 14);
    this.hookState.active = true;
    return true;
  }

  animate = () => {
    this.rafId = requestAnimationFrame(this.animate);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.move(this.input, dt);
    this.renderer.render(this.scene, this.camera);
  };
}
