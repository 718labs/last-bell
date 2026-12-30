// The Last Bell of the Listening Kingdom — first playable slice (lb00003).
// Terra Engine: vendored Three.js + dual-slot SaveSystem (@terra/engine-state).
// Clean game code; plain materials only (Desktop Safari lesson from Hell Creek).
import * as THREE from "three";
import { SaveSystem } from "@terra/engine-state";

const boot = (s, e) => { try { window.__boot?.(s, e); } catch {} };
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
function angleLerp(a, b, t) { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return a + d * t; }
const rand = (a, b) => a + Math.random() * (b - a);

/* ---------------- State & save ---------------- */
const saveSystem = new SaveSystem({ key: "last-bell-save" });
const freshState = () => ({
  name: "", started: false,
  pos: [0, 14], facing: Math.PI, camYaw: 0,
  questStep: 0, // 0 not started,1 ask flower+tree,2 gather petals,3 return to fountain,4 done
  talked: {}, clues: { flower: false, tree: false },
  petalsCollected: [], fountainRepaired: false, chestOpened: false,
  inventory: { gems: 0, gold: 0, moonpetal: 0, honeyCake: 0, starlightJar: 0 },
  storyPages: [],
});
let S = Object.assign(freshState(), saveSystem.load() || {});
S.inventory = Object.assign(freshState().inventory, S.inventory);
S.clues = Object.assign({ flower: false, tree: false }, S.clues);
let saveTimer = 0;
function saveNow() { S.pos = [player.position.x, player.position.z]; S.facing = player.rotation.y; S.camYaw = camYaw; saveSystem.save(S); }
function markDirty() { saveTimer = Math.min(saveTimer || 1.2, 1.2); }

/* ---------------- Audio (procedural Web Audio) ---------------- */
const AudioMagic = {
  ctx: null, master: null, on: false, timers: [],
  enable() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.master = this.ctx.createGain(); this.master.gain.value = 0.0;
      this.master.connect(this.ctx.destination);
      this.startPad(); this.scheduleChimes(); this.scheduleBirds();
    }
    this.ctx.resume(); this.on = true;
    this.master.gain.linearRampToValueAtTime(0.5, this.ctx.currentTime + 0.8);
    return true;
  },
  disable() { this.on = false; if (this.master) this.master.gain.linearRampToValueAtTime(0.0, this.ctx.currentTime + 0.4); },
  tone(freq, t0, dur, vol, type = "sine", slideTo = null) {
    if (!this.ctx) return;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(this.master); o.start(t0); o.stop(t0 + dur + 0.05);
  },
  startPad() { // gentle chord pad, slow breathing
    const chords = [[261.6, 329.6, 392], [220, 261.6, 329.6], [174.6, 220, 261.6], [196, 246.9, 293.7]];
    let i = 0;
    const play = () => {
      if (!this.ctx) return;
      const t = this.ctx.currentTime;
      chords[i % chords.length].forEach(f => {
        const o = this.ctx.createOscillator(), g = this.ctx.createGain(), flt = this.ctx.createBiquadFilter();
        o.type = "triangle"; o.frequency.value = f; flt.type = "lowpass"; flt.frequency.value = 700;
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.035, t + 2.5);
        g.gain.linearRampToValueAtTime(0, t + 7);
        o.connect(flt).connect(g).connect(this.master); o.start(t); o.stop(t + 7.2);
      });
      i++; this.timers.push(setTimeout(play, 6000));
    };
    play();
  },
  scheduleChimes() {
    const scale = [523.3, 587.3, 659.3, 784, 880, 1046.5];
    const tick = () => {
      if (this.on && this.ctx) this.tone(scale[Math.floor(Math.random() * scale.length)], this.ctx.currentTime, 1.8, 0.05);
      this.timers.push(setTimeout(tick, rand(1800, 5200)));
    };
    this.timers.push(setTimeout(tick, 1200));
  },
  scheduleBirds() {
    const tick = () => {
      if (this.on && this.ctx) {
        const t = this.ctx.currentTime, base = rand(2200, 3400);
        for (let k = 0; k < 3; k++) this.tone(base + k * 180, t + k * 0.16, 0.14, 0.022, "sine", base + 500);
      }
      this.timers.push(setTimeout(tick, rand(3500, 9000)));
    };
    this.timers.push(setTimeout(tick, 2500));
  },
  blip(high = false) { if (this.on) this.tone(high ? 880 : 660, this.ctx.currentTime, 0.16, 0.06, "triangle", high ? 1174 : 880); },
  sparkle() { if (!this.on) return; const t = this.ctx.currentTime; [1318, 1568, 2093].forEach((f, i) => this.tone(f, t + i * 0.07, 0.5, 0.05)); },
  chestJingle() { if (!this.on) return; const t = this.ctx.currentTime; [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone(f, t + i * 0.11, 0.7, 0.07, "triangle")); },
  repairSwell() {
    if (!this.on) return; const t = this.ctx.currentTime;
    [261.6, 329.6, 392, 523.3, 659.3, 784].forEach((f, i) => this.tone(f, t + i * 0.22, 2.6, 0.08, "triangle"));
    [1046, 1318, 1568, 2093].forEach((f, i) => this.tone(f, t + 0.8 + i * 0.16, 1.6, 0.05));
  },
  bell() { if (!this.on) return; const t = this.ctx.currentTime; [659.3, 1318, 1975].forEach((f, i) => this.tone(f, t, 3.2 - i, 0.09 - i * 0.025)); },
};

/* ---------------- Renderer / scene ---------------- */
boot("Drawing Lantern Village");
const canvas = $("game");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fd9f2);
scene.fog = new THREE.Fog(0xbfe6f5, 55, 130);
const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 300);

const hemi = new THREE.HemisphereLight(0xcfefff, 0x8fbf7a, 0.95); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff2cf, 1.9);
sun.position.set(28, 42, 18); sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.left = -48; sun.shadow.camera.right = 48;
sun.shadow.camera.top = 48; sun.shadow.camera.bottom = -48; sun.shadow.camera.far = 120;
sun.shadow.bias = -0.0004;
scene.add(sun);

const mat = (color, opts = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, ...opts });
function mesh(geo, material, x = 0, y = 0, z = 0, cast = true, recv = false) {
  const m = new THREE.Mesh(geo, material); m.position.set(x, y, z);
  m.castShadow = cast; m.receiveShadow = recv; return m;
}
const colliders = []; // {x,z,r}
const addCollider = (x, z, r) => colliders.push({ x, z, r });

/* ---------------- World building ---------------- */
const WORLD_R = 42;
// Ground with gentle color variation (vertex colors, plain material)
{
  const geo = new THREE.CircleGeometry(WORLD_R + 14, 72, 0, Math.PI * 2);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position, colors = [];
  const cA = new THREE.Color(0x79c96e), cB = new THREE.Color(0x5fb45e), cC = new THREE.Color(0x9bdd84), tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), d = Math.hypot(x, z);
    const n = 0.5 + 0.5 * Math.sin(x * 0.22 + z * 0.17) * Math.cos(z * 0.19 - x * 0.11);
    tmp.copy(cA).lerp(n > 0.55 ? cC : cB, Math.abs(n - 0.5) * 1.4);
    if (d > WORLD_R + 2) tmp.lerp(new THREE.Color(0x4d9c58), clamp((d - WORLD_R - 2) / 10, 0, 1));
    colors.push(tmp.r, tmp.g, tmp.b);
  }
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  const ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  ground.receiveShadow = true; scene.add(ground);
}
// Winding path: overlapping flattened discs along a curve
{
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 20), new THREE.Vector3(1.5, 0, 12), new THREE.Vector3(0, 0, 5),
    new THREE.Vector3(-2, 0, -3), new THREE.Vector3(2, 0, -11), new THREE.Vector3(6, 0, -19),
    new THREE.Vector3(4, 0, -28), new THREE.Vector3(0, 0, -36),
  ]);
  const pathMesh = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 18), mat(0xe9d8a8, { roughness: 1 }), 91);
  const dummy = new THREE.Object3D();
  for (let i = 0; i <= 90; i++) {
    const p = curve.getPoint(i / 90);
    dummy.position.set(p.x + rand(-0.25, 0.25), 0.02 + i * 0.0002, p.z + rand(-0.25, 0.25));
    dummy.rotation.set(-Math.PI / 2, 0, 0); dummy.scale.setScalar(rand(1.5, 1.9));
    dummy.updateMatrix(); pathMesh.setMatrixAt(i, dummy.matrix);
  }
  pathMesh.receiveShadow = true; scene.add(pathMesh);
  // plaza around fountain
  const plaza = mesh(new THREE.CircleGeometry(6.4, 36), mat(0xeadfc0, { roughness: 1 }), 0, 0.015, 0, false, true);
  plaza.rotation.x = -Math.PI / 2; scene.add(plaza);
  const ring = mesh(new THREE.RingGeometry(5.9, 6.4, 36), mat(0xd9b8c8), 0, 0.025, 0, false, true);
  ring.rotation.x = -Math.PI / 2; scene.add(ring);
}
// Clouds + rainbow
const clouds = [];
for (let i = 0; i < 9; i++) {
  const g = new THREE.Group(), cm = mat(0xffffff, { roughness: 1, transparent: true, opacity: 0.92 });
  for (let k = 0; k < 5; k++) {
    const s = mesh(new THREE.SphereGeometry(rand(1.6, 3.2), 18, 14), cm, k * rand(1.6, 2.4) - 4, rand(-0.4, 0.5), rand(-1, 1), false);
    s.scale.y = 0.55; g.add(s);
  }
  g.position.set(rand(-70, 70), rand(24, 36), rand(-80, -30)); scene.add(g); clouds.push(g);
}
{
  const cols = [0xff8fa3, 0xffb26b, 0xffe066, 0x95d5b2, 0x74c0e8, 0xb197fc];
  cols.forEach((c, i) => {
    const arc = mesh(new THREE.TorusGeometry(46 - i * 1.15, 0.55, 8, 48, Math.PI),
      new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.4, fog: false }), -14, 0, -78, false);
    scene.add(arc);
  });
}
// Trees: bent tapered trunk + branches reaching into joined canopy blobs
const canopySway = [];
function makeTree(x, z, scale = 1, hueShift = 0, big = false, simple = false) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.scale.setScalar(scale);
  const bark = mat(0x8a6248), barkDark = mat(0x75513c);
  const trunkGeo = new THREE.CylinderGeometry(0.34, 0.62, 3.4, 10, 6);
  const tp = trunkGeo.attributes.position;
  for (let i = 0; i < tp.count; i++) { const y = tp.getY(i); tp.setX(i, tp.getX(i) + Math.pow((y + 1.7) / 3.4, 2) * 0.45); }
  trunkGeo.computeVertexNormals();
  g.add(mesh(trunkGeo, bark, 0, 1.7, 0));
  // roots
  for (let i = 0; i < (simple ? 0 : 3); i++) {
    const a = (i / 3) * Math.PI * 2;
    const root = mesh(new THREE.CylinderGeometry(0.07, 0.2, 1.1, 7), barkDark, Math.cos(a) * 0.55, 0.18, Math.sin(a) * 0.55);
    root.rotation.set(Math.sin(a) * 1.05, 0, -Math.cos(a) * 1.05); g.add(root);
  }
  const canopy = new THREE.Group(); canopy.position.set(0.45, 3.3, 0); g.add(canopy);
  const greens = [0x4fae5f, 0x63c273, 0x3f9c57, 0x7ed491, 0x57b86b];
  const blobs = simple ? 4 : big ? 9 : 7;
  for (let i = 0; i < blobs; i++) {
    const a = (i / blobs) * Math.PI * 2, rr = i === 0 ? 0 : rand(1.0, 1.7);
    const bx = Math.cos(a) * rr, bz = Math.sin(a) * rr, by = (i === 0 ? 1.15 : rand(0.1, 0.85));
    // branch from trunk top into each blob — canopy is joined, never floating
    const from = new THREE.Vector3(0, 0, 0), to = new THREE.Vector3(bx, by, bz);
    const len = from.distanceTo(to);
    if (len > 0.4 && !simple) {
      const br = mesh(new THREE.CylinderGeometry(0.07, 0.16, len + 0.5, 7), barkDark);
      br.position.copy(from).lerp(to, 0.5);
      br.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
      canopy.add(br);
    }
    const col = new THREE.Color(greens[i % greens.length]).offsetHSL(hueShift, 0, rand(-0.02, 0.03));
    const blob = mesh(new THREE.SphereGeometry(rand(1.25, 1.75), 20, 16), mat(col.getHex()), bx, by, bz);
    blob.scale.y = 0.82; canopy.add(blob);
  }
  // a few apples/blossom dots
  for (let i = 0; i < (simple ? 0 : big ? 14 : 5); i++) {
    const a = rand(0, Math.PI * 2), rr = rand(1.2, 2.1);
    canopy.add(mesh(new THREE.SphereGeometry(0.11, 10, 8), mat(i % 3 ? 0xff8fa3 : 0xffd166),
      Math.cos(a) * rr, rand(0, 1.3), Math.sin(a) * rr, false));
  }
  canopySway.push({ g: canopy, phase: rand(0, 6.28), amp: big ? 0.012 : 0.02 });
  scene.add(g); addCollider(x, z, 0.85 * scale);
  return g;
}
// Fairy houses: lathe walls, curved roof, round door + glowing windows
function makeHouse(x, z, rotY, wallColor, roofColor) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rotY;
  const wallPts = [];
  for (let i = 0; i <= 8; i++) { const t = i / 8; wallPts.push(new THREE.Vector2(1.85 - Math.sin(t * Math.PI) * 0.18 - t * 0.25, t * 2.5)); }
  g.add(mesh(new THREE.LatheGeometry(wallPts, 22), mat(wallColor), 0, 0, 0, true, true));
  const roofPts = [];
  for (let i = 0; i <= 10; i++) { const t = i / 10; roofPts.push(new THREE.Vector2(2.55 * Math.cos(t * Math.PI * 0.52), Math.sin(t * Math.PI * 0.52) * 2.1)); }
  g.add(mesh(new THREE.LatheGeometry(roofPts, 22), mat(roofColor), 0, 2.35, 0));
  g.add(mesh(new THREE.SphereGeometry(0.22, 12, 10), mat(0xf2c14e), 0, 4.55, 0));
  const chimney = mesh(new THREE.CylinderGeometry(0.2, 0.26, 1.1, 10), mat(0xc9a689), 1.15, 3.9, 0.4);
  chimney.rotation.z = -0.18; g.add(chimney);
  // door (rounded top) on +Z face
  const door = new THREE.Group(); door.position.set(0, 0, 1.78); g.add(door);
  door.add(mesh(new THREE.CylinderGeometry(0.52, 0.52, 1.55, 16), mat(0x9c6644), 0, 0.78, 0));
  door.children[0].scale.z = 0.32;
  const doorTop = mesh(new THREE.SphereGeometry(0.52, 16, 12), mat(0x9c6644), 0, 1.55, 0); doorTop.scale.set(1, 0.8, 0.32); door.add(doorTop);
  door.add(mesh(new THREE.SphereGeometry(0.08, 10, 8), mat(0xf2c14e), 0.32, 0.85, 0.18));
  // windows with warm glow + flower boxes
  [[-1.15, 1.6, 1.35, -0.7], [1.15, 1.6, 1.35, 0.7]].forEach(([wx, wy, wz, ry]) => {
    const win = new THREE.Group(); win.position.set(wx, wy, wz); win.rotation.y = ry; g.add(win);
    const frame = mesh(new THREE.TorusGeometry(0.42, 0.09, 10, 22), mat(0xffffff)); win.add(frame);
    const glass = mesh(new THREE.CircleGeometry(0.42, 22),
      mat(0xffdf8e, { emissive: 0xffb84d, emissiveIntensity: 0.85 }), 0, 0, 0.01, false); win.add(glass);
    win.add(mesh(new THREE.BoxGeometry(0.9, 0.2, 0.3), mat(0x9c6644), 0, -0.55, 0.12));
    for (let i = 0; i < 4; i++)
      win.add(mesh(new THREE.SphereGeometry(0.11, 10, 8), mat([0xff8fa3, 0xffd166, 0xc77dff, 0xff8fa3][i]), -0.3 + i * 0.2, -0.4, 0.16, false));
  });
  // stepping stones
  for (let i = 0; i < 3; i++) {
    const st = mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.09, 12), mat(0xd8cfc0), rand(-0.15, 0.15), 0.045, 2.3 + i * 0.75, false, true);
    g.add(st);
  }
  scene.add(g); addCollider(x, z, 2.15);
  return g;
}
// Lanterns
const lanternGlows = [];
function makeLantern(x, z, lit = true) {
  const g = new THREE.Group(); g.position.set(x, 0, z);
  g.add(mesh(new THREE.CylinderGeometry(0.07, 0.1, 2.3, 8), mat(0x6b4a3a), 0, 1.15, 0));
  const hook = mesh(new THREE.TorusGeometry(0.32, 0.045, 8, 16, Math.PI), mat(0x6b4a3a), 0.3, 2.32, 0);
  g.add(hook);
  const lamp = new THREE.Group(); lamp.position.set(0.6, 1.95, 0); g.add(lamp);
  lamp.add(mesh(new THREE.ConeGeometry(0.34, 0.3, 10), mat(0x4a7a8c), 0, 0.32, 0));
  const glowMat = mat(lit ? 0xffe6a3 : 0xb8bcc4, { emissive: lit ? 0xffc65c : 0x222222, emissiveIntensity: lit ? 1.4 : 0 });
  const bulb = mesh(new THREE.SphereGeometry(0.24, 16, 12), glowMat, 0, 0, 0, false);
  bulb.scale.y = 1.2; lamp.add(bulb);
  lamp.add(mesh(new THREE.CylinderGeometry(0.26, 0.18, 0.1, 10), mat(0x4a7a8c), 0, -0.3, 0));
  lanternGlows.push({ mat: glowMat, bulb, phase: rand(0, 6.28), lit });
  scene.add(g); addCollider(x, z, 0.32);
  return g;
}
// Flowers: stem + leaves + petal ring + center (detailed, for talker & accents)
function makeFlower(x, z, scale, petalColor, centerColor = 0xffd166) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.scale.setScalar(scale);
  const stemH = 1.0;
  g.add(mesh(new THREE.CylinderGeometry(0.045, 0.07, stemH, 8), mat(0x4d9c58), 0, stemH / 2, 0));
  [-1, 1].forEach(s => {
    const leaf = mesh(new THREE.SphereGeometry(0.3, 12, 8), mat(0x63c273), s * 0.28, 0.42, 0);
    leaf.scale.set(1.4, 0.22, 0.55); leaf.rotation.z = s * 0.55; g.add(leaf);
  });
  const head = new THREE.Group(); head.position.y = stemH + 0.12; g.add(head);
  const petals = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const p = mesh(new THREE.SphereGeometry(0.3, 14, 10), mat(petalColor), Math.cos(a) * 0.42, 0, Math.sin(a) * 0.42);
    p.scale.set(1.25, 0.32, 0.8); p.rotation.y = -a; head.add(p); petals.push(p);
  }
  head.add(mesh(new THREE.SphereGeometry(0.3, 16, 12), mat(centerColor), 0, 0.08, 0));
  head.rotation.x = 0.5; // face up toward the girl
  scene.add(g);
  return { g, head, petals };
}

/* ---- Layout: Lantern Village edge + forest piece ---- */
makeHouse(-11, 7, 0.9, 0xfff1d6, 0xe2725b);
makeHouse(11.5, 8, -0.85, 0xe8f4ff, 0x7a6fc9);
makeHouse(-14, -8, 1.25, 0xffe8f0, 0x4a9c8c);
makeHouse(14, -10, -1.2, 0xf3ffe8, 0xd9a441);
makeLantern(3.2, 11); makeLantern(-3.4, 3.5); makeLantern(4.6, -4.5);
makeLantern(-4.8, -13); makeLantern(8.5, -17.5, false); makeLantern(-8, 14.5);
const treeSpots = [
  [-9.5, 17.5, 1.1], [10.5, 19, 1.25], [-17, 2, 1.3], [18, 1, 1.15], [-9, -17, 1.35],
  [12, -20, 1.2], [-18, -15, 1.45], [19, -18, 1.4], [-4, -25, 1.3], [10, -28, 1.5],
  [-14, -26, 1.25], [0, -33, 1.55], [-22, 10, 1.4], [23, 12, 1.3], [-24, -4, 1.5],
  [24, -6, 1.45], [6, 22, 1.2], [-8, 23, 1.3],
];
treeSpots.forEach(([x, z, s], i) => makeTree(x, z, s, (i % 5 - 2) * 0.012));
// boundary ring of trees + hedge blobs so the world feels enclosed, not empty
for (let i = 0; i < 30; i++) {
  const a = (i / 30) * Math.PI * 2 + rand(-0.05, 0.05), r = WORLD_R + rand(1.5, 4);
  makeTree(Math.cos(a) * r, Math.sin(a) * r, rand(1.5, 2.1), rand(-0.02, 0.02), false, true);
}
// grass tufts (instanced cones) + decorative flowers (instanced heads/stems)
{
  const dummy = new THREE.Object3D(), col = new THREE.Color();
  const grass = new THREE.InstancedMesh(new THREE.ConeGeometry(0.14, 0.55, 6), mat(0xffffff), 700);
  for (let i = 0; i < 700; i++) {
    const a = rand(0, Math.PI * 2), r = Math.sqrt(Math.random()) * (WORLD_R - 1);
    dummy.position.set(Math.cos(a) * r, 0.24, Math.sin(a) * r);
    dummy.rotation.set(rand(-0.18, 0.18), rand(0, 3), rand(-0.18, 0.18));
    dummy.scale.setScalar(rand(0.7, 1.6)); dummy.updateMatrix();
    grass.setMatrixAt(i, dummy.matrix);
    grass.setColorAt(i, col.setHex([0x63c273, 0x4fae5f, 0x8fd694, 0x57b86b][i % 4]));
  }
  scene.add(grass);
  const petalCols = [0xff8fa3, 0xffd166, 0xc77dff, 0xffffff, 0xffa26b, 0x74c0e8];
  const stems = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.025, 0.04, 0.55, 6), mat(0x4d9c58), 220);
  const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.16, 12, 8), mat(0xffffff), 220);
  const centers = new THREE.InstancedMesh(new THREE.SphereGeometry(0.08, 10, 8), mat(0xffe29a), 220);
  for (let i = 0; i < 220; i++) {
    // cluster in patches
    const patchA = (i % 14) / 14 * Math.PI * 2, patchR = 9 + (i % 5) * 6;
    const x = Math.cos(patchA) * patchR + rand(-3.4, 3.4), z = Math.sin(patchA) * patchR + rand(-3.4, 3.4);
    const s = rand(0.8, 1.5);
    dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(s);
    dummy.position.set(x, 0.27 * s, z); dummy.updateMatrix(); stems.setMatrixAt(i, dummy.matrix);
    dummy.position.y = 0.58 * s; dummy.scale.set(s, s * 0.55, s); dummy.updateMatrix(); heads.setMatrixAt(i, dummy.matrix);
    heads.setColorAt(i, col.setHex(petalCols[i % petalCols.length]));
    dummy.position.y = 0.66 * s; dummy.scale.setScalar(s); dummy.updateMatrix(); centers.setMatrixAt(i, dummy.matrix);
  }
  scene.add(stems, heads, centers);
  // mushrooms in the forest piece
  for (let i = 0; i < 16; i++) {
    const x = rand(-20, 20), z = rand(-30, -14);
    if (Math.hypot(x, z) > WORLD_R - 2) continue;
    const g = new THREE.Group(); g.position.set(x, 0, z); const s = rand(0.7, 1.5); g.scale.setScalar(s);
    g.add(mesh(new THREE.CylinderGeometry(0.13, 0.19, 0.42, 10), mat(0xfff3e0), 0, 0.21, 0));
    const cap = mesh(new THREE.SphereGeometry(0.42, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2),
      mat(i % 2 ? 0xe2725b : 0xc77dff), 0, 0.4, 0); cap.scale.y = 0.75; g.add(cap);
    for (let k = 0; k < 4; k++) g.add(mesh(new THREE.SphereGeometry(0.06, 8, 6), mat(0xffffff), rand(-0.25, 0.25), 0.62, rand(-0.25, 0.25), false));
    scene.add(g);
  }
}
// Pond with lily pads + reeds
{
  const pond = mesh(new THREE.CircleGeometry(5.2, 32),
    mat(0x6ec6e8, { transparent: true, opacity: 0.88, roughness: 0.25 }), -16, 0.04, -20, false, true);
  pond.rotation.x = -Math.PI / 2; scene.add(pond);
  const sand = mesh(new THREE.RingGeometry(5.0, 5.9, 32), mat(0xeadfc0), -16, 0.03, -20, false, true);
  sand.rotation.x = -Math.PI / 2; scene.add(sand);
  for (let i = 0; i < 7; i++) {
    const pad = mesh(new THREE.CircleGeometry(rand(0.4, 0.7), 14), mat(0x4fae5f),
      -16 + rand(-3.4, 3.4), 0.07, -20 + rand(-3.4, 3.4), false);
    pad.rotation.x = -Math.PI / 2; scene.add(pad);
  }
  for (let i = 0; i < 10; i++) {
    const a = rand(0, Math.PI * 2);
    const reed = mesh(new THREE.CylinderGeometry(0.03, 0.05, rand(1, 1.6), 6), mat(0x5fae6e),
      -16 + Math.cos(a) * 5.3, 0.6, -20 + Math.sin(a) * 5.3);
    reed.rotation.z = rand(-0.15, 0.15); scene.add(reed);
  }
  addCollider(-16, -20, 4.4);
}
// Fireflies / sparkles drifting
let sparklePts, sparkleBase;
{
  const N = 160, posArr = new Float32Array(N * 3); sparkleBase = [];
  for (let i = 0; i < N; i++) {
    const a = rand(0, Math.PI * 2), r = Math.sqrt(Math.random()) * 36;
    sparkleBase.push([Math.cos(a) * r, rand(0.5, 3.4), Math.sin(a) * r, rand(0, 6.28)]);
    posArr.set([sparkleBase[i][0], sparkleBase[i][1], sparkleBase[i][2]], i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(posArr, 3));
  sparklePts = new THREE.Points(geo, new THREE.PointsMaterial({
    color: 0xffe9a8, size: 0.22, transparent: true, opacity: 0.85,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  scene.add(sparklePts);
}
// Sparkle burst pool (chest / repair / pickups / item use)
const bursts = [];
function sparkleBurst(x, y, z, color = 0xffd166, count = 70, spread = 2.6) {
  const posArr = new Float32Array(count * 3), vel = [];
  for (let i = 0; i < count; i++) {
    posArr.set([x, y, z], i * 3);
    const a = rand(0, Math.PI * 2), up = rand(0.6, 2.6), out = rand(0.2, spread);
    vel.push([Math.cos(a) * out, up, Math.sin(a) * out]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(posArr, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({
    color, size: 0.26, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  scene.add(pts); bursts.push({ pts, vel, life: 0, ttl: 1.8 });
}

/* ---- Fountain (the decayed place: grey & dry → color, water, flowers) ---- */
const fountain = new THREE.Group(); scene.add(fountain);
const fountainMats = { stone: mat(0x9aa0a8), trim: mat(0x8a9098) };
let fountainWater, fountainTopWater, fountainDrops, fountainFlowers = [];
{
  const basinPts = [new THREE.Vector2(0.4, 0), new THREE.Vector2(2.9, 0), new THREE.Vector2(3.25, 0.55),
    new THREE.Vector2(3.3, 1.0), new THREE.Vector2(3.05, 1.12), new THREE.Vector2(2.75, 0.85), new THREE.Vector2(0.5, 0.7)];
  fountain.add(mesh(new THREE.LatheGeometry(basinPts, 30), fountainMats.stone, 0, 0, 0, true, true));
  fountain.add(mesh(new THREE.CylinderGeometry(0.34, 0.55, 1.9, 14), fountainMats.stone, 0, 1.55, 0));
  const bowlPts = [new THREE.Vector2(0.15, 0), new THREE.Vector2(1.25, 0.12), new THREE.Vector2(1.45, 0.42), new THREE.Vector2(1.3, 0.5), new THREE.Vector2(0.2, 0.34)];
  fountain.add(mesh(new THREE.LatheGeometry(bowlPts, 26), fountainMats.trim, 0, 2.45, 0));
  const finial = mesh(new THREE.SphereGeometry(0.34, 16, 12), fountainMats.trim, 0, 3.35, 0);
  finial.scale.y = 1.35; fountain.add(finial); // little bell shape on top
  fountain.add(mesh(new THREE.SphereGeometry(0.13, 10, 8), fountainMats.trim, 0, 3.85, 0));
  const waterMat = mat(0x5ec8e8, { transparent: true, opacity: 0.85, roughness: 0.15, emissive: 0x2a7aa8, emissiveIntensity: 0.25 });
  fountainWater = mesh(new THREE.CircleGeometry(2.72, 30), waterMat, 0, 0.88, 0, false);
  fountainWater.rotation.x = -Math.PI / 2; fountainWater.visible = false; fountain.add(fountainWater);
  fountainTopWater = mesh(new THREE.CircleGeometry(1.22, 24), waterMat, 0, 2.86, 0, false);
  fountainTopWater.rotation.x = -Math.PI / 2; fountainTopWater.visible = false; fountain.add(fountainTopWater);
  // falling droplets
  const N = 220, arr = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) { const a = rand(0, 6.28); arr.set([Math.cos(a) * rand(0.9, 1.35), rand(0.9, 2.85), Math.sin(a) * rand(0.9, 1.35)], i * 3); }
  const dg = new THREE.BufferGeometry(); dg.setAttribute("position", new THREE.BufferAttribute(arr, 3));
  fountainDrops = new THREE.Points(dg, new THREE.PointsMaterial({ color: 0xbfeaff, size: 0.13, transparent: true, opacity: 0.9, depthWrite: false }));
  fountainDrops.visible = false; fountain.add(fountainDrops);
  // grey flower ring around fountain → blooms on repair
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const f = makeFlower(Math.cos(a) * 4.6, Math.sin(a) * 4.6, 0.95, 0xb8bcc4, 0x9aa0a8);
    fountainFlowers.push(f);
  }
  addCollider(0, 0, 3.55);
}
function setFountainRepaired(animate) {
  fountainMats.stone.color.setHex(0xf3e2ee); fountainMats.trim.color.setHex(0xf2c14e);
  fountainWater.visible = fountainTopWater.visible = fountainDrops.visible = true;
  const cols = [0xff8fa3, 0xffd166, 0xc77dff, 0xffa26b, 0x74c0e8];
  fountainFlowers.forEach((f, i) => {
    f.petals.forEach(p => p.material = mat(cols[i % cols.length]));
    f.head.children[f.head.children.length - 1].material = mat(0xffe29a);
    f.g.scale.setScalar(animate ? 0.4 : 1.25);
  });
  if (animate) {
    sparkleBurst(0, 2.6, 0, 0xffd166, 130, 3.6);
    sparkleBurst(0, 1.2, 0, 0xff8fa3, 80, 4.4);
    AudioMagic.repairSwell(); setTimeout(() => AudioMagic.bell(), 900);
  }
}

/* ---- Treasure chest ---- */
const chest = new THREE.Group(); chest.position.set(9.2, 0, 12.5); chest.rotation.y = -0.6; scene.add(chest);
let chestLid;
{
  const wood = mat(0x9c6644), woodDark = mat(0x7d4f33), gold = mat(0xf2c14e, { metalness: 0.55, roughness: 0.35 });
  chest.add(mesh(new THREE.BoxGeometry(1.5, 0.85, 1.0), wood, 0, 0.43, 0, true, true));
  [-0.55, 0.55].forEach(x => chest.add(mesh(new THREE.BoxGeometry(0.16, 0.9, 1.04), woodDark, x, 0.45, 0)));
  chestLid = new THREE.Group(); chestLid.position.set(0, 0.85, -0.5); chest.add(chestLid);
  const lidMesh = mesh(new THREE.CylinderGeometry(0.52, 0.52, 1.5, 18, 1, false, 0, Math.PI), wood, 0, 0, 0.5);
  lidMesh.rotation.z = Math.PI / 2; lidMesh.rotation.y = Math.PI / 2; chestLid.add(lidMesh);
  const lidBand = mesh(new THREE.BoxGeometry(0.18, 0.14, 1.06), gold, 0, 0.48, 0.5); chestLid.add(lidBand);
  chest.add(mesh(new THREE.BoxGeometry(0.34, 0.42, 0.12), gold, 0, 0.72, 0.53));
  chest.add(mesh(new THREE.SphereGeometry(0.09, 10, 8), mat(0xe2725b), 0, 0.72, 0.6, false));
  addCollider(9.2, 12.5, 1.0);
}
if (S.chestOpened) chestLid.rotation.x = -1.85;

/* ---- Moonpetal pickups ---- */
const petalSpots = [[-13.5, -15.5], [7.5, -23], [-6.5, 18.5]];
const petalMeshes = petalSpots.map(([x, z], i) => {
  const g = new THREE.Group(); g.position.set(x, 0, z);
  const glow = mesh(new THREE.SphereGeometry(0.55, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xfff3b0, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }), 0, 1.0, 0, false);
  g.add(glow);
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    const p = mesh(new THREE.SphereGeometry(0.3, 14, 10),
      mat(0xfff7d6, { emissive: 0xffd166, emissiveIntensity: 0.75 }), Math.cos(a) * 0.3, 1.0, Math.sin(a) * 0.3, false);
    p.scale.set(1.3, 0.3, 0.75); p.rotation.y = -a; g.add(p);
  }
  g.add(mesh(new THREE.SphereGeometry(0.18, 12, 10), mat(0xffd166, { emissive: 0xffb84d, emissiveIntensity: 0.9 }), 0, 1.05, 0, false));
  g.visible = false; scene.add(g);
  return { g, x, z, i, taken: S.petalsCollected.includes(i) };
});
function refreshPetals() {
  petalMeshes.forEach(p => { p.g.visible = S.questStep >= 2 && S.questStep < 4 && !p.taken; });
}

/* ---------------- Characters (smooth primitives, joined parts) ---------------- */
function makeGirl() {
  const g = new THREE.Group();
  const skin = mat(0xf6c99b), dressM = mat(0x5ec8c0), dressTrim = mat(0xfff3f8), hairM = mat(0x5a3a26);
  const sashM = mat(0xff8fa3), shoeM = mat(0xe2725b);
  // dress: lathe flare
  const dressPts = [];
  for (let i = 0; i <= 10; i++) { const t = i / 10; dressPts.push(new THREE.Vector2(0.62 - t * 0.34 + Math.sin(t * 3) * 0.02, t * 0.95)); }
  const dress = mesh(new THREE.LatheGeometry(dressPts, 24), dressM, 0, 0.42, 0); g.add(dress);
  const hem = mesh(new THREE.TorusGeometry(0.6, 0.07, 10, 28), dressTrim, 0, 0.46, 0); hem.rotation.x = Math.PI / 2; g.add(hem);
  const sash = mesh(new THREE.TorusGeometry(0.3, 0.08, 10, 22), sashM, 0, 1.32, 0); sash.rotation.x = Math.PI / 2; g.add(sash);
  const torso = mesh(new THREE.SphereGeometry(0.34, 20, 16), dressM, 0, 1.48, 0); torso.scale.set(1, 1.12, 0.88); g.add(torso);
  const collar = mesh(new THREE.TorusGeometry(0.2, 0.07, 10, 20), dressTrim, 0, 1.76, 0); collar.rotation.x = Math.PI / 2.3; g.add(collar);
  // head + face (front = +Z)
  const headG = new THREE.Group(); headG.position.y = 2.08; g.add(headG);
  headG.add(mesh(new THREE.SphereGeometry(0.36, 24, 18), skin, 0, 0, 0));
  [-0.13, 0.13].forEach(x => {
    headG.add(mesh(new THREE.SphereGeometry(0.045, 10, 8), mat(0x33241a), x, 0.03, 0.33, false));
    const blush = mesh(new THREE.SphereGeometry(0.07, 10, 8), mat(0xffb3c1), x * 1.75, -0.09, 0.29, false);
    blush.scale.set(1, 0.65, 0.4); headG.add(blush);
  });
  const smile = mesh(new THREE.TorusGeometry(0.09, 0.022, 8, 16, Math.PI), mat(0xb45a6e), 0, -0.1, 0.33, false);
  smile.rotation.z = Math.PI; headG.add(smile);
  // hair: cap swept back + bun + side locks (all joined to head)
  const hairCap = mesh(new THREE.SphereGeometry(0.39, 24, 18), hairM, 0, 0.09, -0.07);
  hairCap.scale.set(1.02, 1.05, 1.02); headG.add(hairCap);
  const faceCut = mesh(new THREE.SphereGeometry(0.355, 24, 18), skin, 0, -0.02, 0.055); headG.add(faceCut);
  [-0.13, 0.13].forEach(x => headG.add(mesh(new THREE.SphereGeometry(0.045, 10, 8), mat(0x33241a), x, 0.03, 0.39, false)));
  const smile2 = mesh(new THREE.TorusGeometry(0.09, 0.022, 8, 16, Math.PI), mat(0xb45a6e), 0, -0.1, 0.4, false);
  smile2.rotation.z = Math.PI; headG.add(smile2);
  [-1, 1].forEach(s => {
    const lock = mesh(new THREE.CapsuleGeometry(0.11, 0.42, 6, 12), hairM, s * 0.36, -0.28, -0.02);
    lock.rotation.z = s * 0.14; headG.add(lock);
    const blush = mesh(new THREE.SphereGeometry(0.07, 10, 8), mat(0xffb3c1), s * 0.23, -0.09, 0.34, false);
    blush.scale.set(1, 0.65, 0.4); headG.add(blush);
  });
  headG.add(mesh(new THREE.SphereGeometry(0.2, 16, 12), hairM, 0, 0.42, -0.22)); // bun
  const bow = new THREE.Group(); bow.position.set(0.18, 0.5, -0.16); headG.add(bow);
  [-1, 1].forEach(s => { const w = mesh(new THREE.SphereGeometry(0.11, 12, 8), mat(0xff8fa3), s * 0.11, 0, 0); w.scale.set(1.4, 0.7, 0.5); w.rotation.z = s * 0.5; bow.add(w); });
  // arms pivoted at shoulders, legs pivoted at hips
  const mkArm = s => {
    const pivot = new THREE.Group(); pivot.position.set(s * 0.36, 1.66, 0); g.add(pivot);
    const sleeve = mesh(new THREE.SphereGeometry(0.16, 14, 10), dressM, s * 0.05, -0.05, 0); pivot.add(sleeve);
    pivot.add(mesh(new THREE.CapsuleGeometry(0.095, 0.42, 6, 12), skin, s * 0.08, -0.38, 0));
    pivot.add(mesh(new THREE.SphereGeometry(0.1, 12, 10), skin, s * 0.09, -0.68, 0));
    pivot.rotation.z = s * 0.16; return pivot;
  };
  const mkLeg = s => {
    const pivot = new THREE.Group(); pivot.position.set(s * 0.17, 0.72, 0); g.add(pivot);
    pivot.add(mesh(new THREE.CapsuleGeometry(0.11, 0.4, 6, 12), skin, 0, -0.32, 0));
    const shoe = mesh(new THREE.SphereGeometry(0.14, 14, 10), shoeM, 0, -0.66, 0.06);
    shoe.scale.set(0.9, 0.62, 1.5); pivot.add(shoe);
    return pivot;
  };
  return { g, headG, dress, armL: mkArm(-1), armR: mkArm(1), legL: mkLeg(-1), legR: mkLeg(1), dressM, sashM, shoeM };
}
const girl = makeGirl();
const player = girl.g;
player.position.set(S.pos[0], 0, S.pos[1]); player.rotation.y = S.facing || Math.PI;
scene.add(player);

function makeFairy() {
  const g = new THREE.Group();
  const skin = mat(0xffe0bd), dressM = mat(0xffb3d9), hairM = mat(0xf2c14e);
  const dressPts = [];
  for (let i = 0; i <= 8; i++) { const t = i / 8; dressPts.push(new THREE.Vector2(0.34 - t * 0.18, t * 0.55)); }
  g.add(mesh(new THREE.LatheGeometry(dressPts, 20), dressM, 0, -0.55, 0));
  g.add(mesh(new THREE.SphereGeometry(0.2, 18, 14), dressM, 0, 0.08, 0));
  const headG = new THREE.Group(); headG.position.y = 0.48; g.add(headG);
  headG.add(mesh(new THREE.SphereGeometry(0.24, 22, 16), skin, 0, 0, 0));
  const hair = mesh(new THREE.SphereGeometry(0.26, 22, 16), hairM, 0, 0.07, -0.05); headG.add(hair);
  headG.add(mesh(new THREE.SphereGeometry(0.235, 22, 16), skin, 0, -0.02, 0.04));
  [-0.085, 0.085].forEach(x => headG.add(mesh(new THREE.SphereGeometry(0.032, 10, 8), mat(0x33241a), x, 0.02, 0.26, false)));
  const smile = mesh(new THREE.TorusGeometry(0.06, 0.016, 8, 14, Math.PI), mat(0xb45a6e), 0, -0.07, 0.26, false);
  smile.rotation.z = Math.PI; headG.add(smile);
  headG.add(mesh(new THREE.SphereGeometry(0.13, 14, 10), hairM, 0, 0.3, -0.13));
  // flower crown
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    headG.add(mesh(new THREE.SphereGeometry(0.055, 10, 8), mat([0xff8fa3, 0xffffff, 0xffd166][i % 3]),
      Math.cos(a) * 0.22, 0.2, Math.sin(a) * 0.22, false));
  }
  const mkArm = s => {
    const pivot = new THREE.Group(); pivot.position.set(s * 0.2, 0.18, 0); g.add(pivot);
    pivot.add(mesh(new THREE.CapsuleGeometry(0.055, 0.26, 6, 10), skin, s * 0.05, -0.2, 0));
    pivot.rotation.z = s * 0.5; return pivot;
  };
  const armL = mkArm(-1), armR = mkArm(1);
  // legs dangling with tiny shoes
  [-1, 1].forEach(s => {
    g.add(mesh(new THREE.CapsuleGeometry(0.06, 0.3, 6, 10), skin, s * 0.1, -0.72, 0.03));
    const shoe = mesh(new THREE.SphereGeometry(0.08, 12, 8), mat(0xc77dff), s * 0.1, -0.95, 0.08);
    shoe.scale.set(0.9, 0.6, 1.5); g.add(shoe);
  });
  // wings: flattened translucent ellipses, pivoted at back
  const wingMat = new THREE.MeshStandardMaterial({ color: 0xbfeaff, transparent: true, opacity: 0.55, roughness: 0.2, side: THREE.DoubleSide, emissive: 0x74c0e8, emissiveIntensity: 0.35 });
  const mkWing = (s, upper) => {
    const pivot = new THREE.Group(); pivot.position.set(s * 0.08, upper ? 0.22 : 0.02, -0.16); g.add(pivot);
    const w = mesh(new THREE.SphereGeometry(upper ? 0.52 : 0.36, 18, 12), wingMat, s * (upper ? 0.48 : 0.34), upper ? 0.18 : -0.12, -0.08, false);
    w.scale.set(1.35, 0.62, 0.08); w.rotation.z = s * (upper ? 0.5 : -0.35); pivot.add(w);
    return pivot;
  };
  const wings = [mkWing(-1, true), mkWing(1, true), mkWing(-1, false), mkWing(1, false)];
  const glow = new THREE.PointLight(0xffd9ec, 6, 9, 1.8); glow.position.y = 0.2; g.add(glow);
  g.scale.setScalar(1.15);
  return { g, wings, armL, armR, headG };
}
const fairy = makeFairy();
fairy.g.position.set(4.4, 2.1, 10.2); scene.add(fairy.g);

function makeRabbit() {
  const g = new THREE.Group();
  const fur = mat(0xf3ead9), pink = mat(0xffb3c1);
  const body = mesh(new THREE.SphereGeometry(0.42, 20, 16), fur, 0, 0.42, 0); body.scale.set(0.92, 0.88, 1.2); g.add(body);
  const headG = new THREE.Group(); headG.position.set(0, 0.78, 0.42); g.add(headG);
  headG.add(mesh(new THREE.SphereGeometry(0.3, 20, 16), fur, 0, 0, 0));
  [-0.11, 0.11].forEach(x => headG.add(mesh(new THREE.SphereGeometry(0.04, 10, 8), mat(0x33241a), x, 0.06, 0.26, false)));
  const nose = mesh(new THREE.SphereGeometry(0.05, 10, 8), pink, 0, -0.03, 0.3, false); nose.scale.set(1.2, 0.8, 0.7); headG.add(nose);
  [-1, 1].forEach(s => {
    const cheek = mesh(new THREE.SphereGeometry(0.09, 12, 8), pink, s * 0.19, -0.08, 0.2, false);
    cheek.scale.set(1, 0.7, 0.5); headG.add(cheek);
  });
  const ears = [-1, 1].map(s => {
    const pivot = new THREE.Group(); pivot.position.set(s * 0.13, 0.24, -0.04); headG.add(pivot);
    const ear = mesh(new THREE.CapsuleGeometry(0.09, 0.42, 6, 12), fur, 0, 0.32, 0); ear.scale.z = 0.55; pivot.add(ear);
    const inner = mesh(new THREE.CapsuleGeometry(0.05, 0.32, 6, 10), pink, 0, 0.32, 0.045, false); inner.scale.z = 0.4; pivot.add(inner);
    pivot.rotation.z = s * 0.16; return pivot;
  });
  g.add(mesh(new THREE.SphereGeometry(0.17, 14, 10), mat(0xffffff), 0, 0.48, -0.5)); // tail
  [-1, 1].forEach(s => {
    const foot = mesh(new THREE.SphereGeometry(0.15, 14, 10), fur, s * 0.26, 0.1, 0.34);
    foot.scale.set(0.8, 0.5, 1.7); g.add(foot);
    g.add(mesh(new THREE.CapsuleGeometry(0.07, 0.2, 6, 10), fur, s * 0.17, 0.22, 0.42));
  });
  // tiny scarf
  const scarf = mesh(new THREE.TorusGeometry(0.27, 0.09, 10, 20), mat(0x74c0e8), 0, 0.66, 0.36);
  scarf.rotation.x = Math.PI / 2.2; g.add(scarf);
  return { g, headG, ears, nose };
}
const rabbit = makeRabbit();
const rabbitPatches = [new THREE.Vector3(-7.5, 0, 10.5), new THREE.Vector3(7, 0, 3.5)];
rabbit.g.position.copy(rabbitPatches[0]); scene.add(rabbit.g);

// Poppy the flower (proud sunflower cousin) + Old Oak
const poppy = makeFlower(-5.2, 6.8, 1.85, 0xff8fa3, 0xffd166);
makeFlower(-6.4, 5.6, 1.3, 0xc77dff); makeFlower(-4.1, 5.9, 1.15, 0xffd166);
const oak = makeTree(-11, -3.5, 2.05, 0.01, true);
{ // gentle knot eyes + smile on the oak trunk, facing the path
  const face = new THREE.Group(); face.position.set(-10.05, 3.1, -2.75); face.rotation.y = 0.85; scene.add(face);
  [-0.42, 0.42].forEach(x => {
    face.add(mesh(new THREE.TorusGeometry(0.17, 0.07, 8, 16), mat(0x5f4230), x, 0.25, 0, false));
    face.add(mesh(new THREE.SphereGeometry(0.09, 10, 8), mat(0x33241a), x, 0.25, 0.06, false));
  });
  const mouth = mesh(new THREE.TorusGeometry(0.34, 0.07, 8, 18, Math.PI), mat(0x5f4230), 0, -0.35, 0, false);
  mouth.rotation.z = Math.PI; face.add(mouth);
}
if (S.fountainRepaired) setFountainRepaired(false);
refreshPetals();

/* ---------------- Dialogue, quests, story pages ---------------- */
const name = () => S.name || "friend";
function addStoryPage(title, text) {
  if (S.storyPages.some(p => p.title === title)) return;
  S.storyPages.push({ title, text }); markDirty();
  toast(`📖 Story Page added: “${title}”`);
}
function toast(msg, ms = 3400) {
  const el = $("toast"); el.innerHTML = msg; el.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => el.hidden = true, ms);
}
const objectiveText = () => [
  "✨ Talk to the fairy by the lantern — she looks worried.",
  `🌸 Ask Poppy the flower and Old Oak about the fountain. (${(S.clues.flower ? 1 : 0) + (S.clues.tree ? 1 : 0)}/2)`,
  `🌙 Gather moonpetals: ${S.petalsCollected.length}/3 — follow their glow!`,
  "⛲ Bring the moonpetals to the dry fountain.",
  "🎉 The fountain sings again! Explore, talk, and open your Journal 📖",
][S.questStep];
function refreshHud() {
  $("hudName").textContent = "🌟 " + name();
  $("hudGems").textContent = S.inventory.gems;
  $("hudGold").textContent = S.inventory.gold;
  const obj = $("objective"); obj.textContent = objectiveText(); obj.hidden = !S.started;
}

// Dialogue scripts: each returns lines; a line may carry choices [{label, lines|action}]
function fairyDialogue() {
  if (S.questStep === 0) return [
    { who: "Luma the Fairy", text: `Oh! Oh oh oh. A real girl, in Lantern Village! I'm Luma. And you must be… ${name()}! The book whispered it.` },
    { who: "Luma the Fairy", text: "Look at our fountain, " + name() + ". Grey and dry and silent. It used to sing while we danced. Everything is… fading. Even my wings feel sleepy." },
    { who: "Luma the Fairy", text: "Will you help us wake it? A small kindness can mend a small sadness. That's how the kingdom works — or how it used to.", choices: [
      { label: "Yes, I'll help! 💛", action: () => {
          S.questStep = 1; markDirty(); refreshHud();
          addStoryPage("The Fading", "Luma the fairy says the kingdom is fading — colors draining, songs going quiet. A small kindness can mend a small sadness.");
          return [
            { who: "Luma the Fairy", text: "Really?! Oh, thank you! First, ask Poppy the flower and Old Oak the tree — they remember things fairies forget. They're just over there, past the lanterns." },
            { who: "Luma the Fairy", text: "Listening first, mending second. That's the rule. Come back and tell me what you learn!" },
          ];
        } },
      { label: "Not yet…", lines: [{ who: "Luma the Fairy", text: "That's alright, " + name() + ". Wander a little. Talk to everyone — the flowers, the rabbit, even the trees. I'll be here by my lantern when you're ready." }] },
    ] },
  ];
  if (S.questStep === 1) return [{ who: "Luma the Fairy", text: `Poppy is the big pink flower, and Old Oak is the great tree with the kind face. Ask them both, ${name()} — listening first!` }];
  if (S.questStep === 2) return [{ who: "Luma the Fairy", text: `Moonpetals! Of course — three of them, glowing soft as moonlight. You have ${S.petalsCollected.length} so far. They grow where the kingdom still remembers being loved.` }];
  if (S.questStep === 3) return [{ who: "Luma the Fairy", text: "Three moonpetals! Take them to the fountain, " + name() + ", and sprinkle them in. Oh, I can hardly hover still!" }];
  return [
    { who: "Luma the Fairy", text: `Listen to that water, ${name()}! The fountain is singing again. You did that — by listening first.` },
    { who: "Luma the Fairy", text: "Somewhere deep in the Thick Forest lives Aurelia, the First Unicorn. If anyone knows why the great bell went silent… it's her. But that's a story for another day." },
  ];
}
function poppyDialogue() {
  const first = !S.talked.poppy;
  const lines = [];
  if (first) lines.push({ who: "Poppy the Flower", text: `Well! A girl who can hear flowers. I am Poppy, the most beautiful flower in Lantern Village. You may admire me, ${name()}.` });
  else lines.push({ who: "Poppy the Flower", text: `Back to admire me again, ${name()}? Sensible. My petals missed you.` });
  if (S.questStep === 1 && !S.clues.flower) {
    lines.push({ who: "Poppy the Flower", text: "The fountain? Hmph. It stopped singing when everyone stopped visiting it. Nobody sat by it, nobody talked, nobody listened. A fountain with no listeners is just… a bowl." });
    lines.push({ who: "Poppy the Flower", text: "But moonpetals remember the old songs. Three of them, sprinkled in the basin, might remind it. They glow where love still lingers — by the pond, in the deep grass, near the houses.", choices: [
      { label: "Thank you, Poppy! 🌸", action: () => { clueDone("flower"); return [{ who: "Poppy the Flower", text: "You're welcome. Tell Luma I was magnificent. And " + name() + "… thank you for asking. Nobody asks flowers anything anymore." }]; } },
    ] });
  } else if (S.questStep === 0) {
    lines.push({ who: "Poppy the Flower", text: "See Luma fluttering by her lantern? She's been worrying her wings off about the fountain. Go on, talk to her. I'll be here, being gorgeous." });
  } else if (S.fountainRepaired) {
    lines.push({ who: "Poppy the Flower", text: "The fountain sings, my cousins around it are blooming pink again, and I — I am radiant. You listen well, " + name() + ". It's a rare gift." });
  } else {
    lines.push({ who: "Poppy the Flower", text: "Moonpetals, darling. Three. Glowing. You can't miss them — well, I couldn't." });
  }
  return lines;
}
function oakDialogue() {
  const lines = [];
  if (!S.talked.oak) lines.push({ who: "Old Oak", text: `…Ahh. Small feet. A small voice that listens. I am Old Oak, ${name()}. I have stood here since the bell first rang.` });
  else lines.push({ who: "Old Oak", text: `…${name()}. The roots felt you coming. Sit in my shade a moment, in your heart at least.` });
  if (S.questStep === 1 && !S.clues.tree) {
    lines.push({ who: "Old Oak", text: "The fountain's song… The great bell carried music through the kingdom like a heartbeat. But a song needs listeners, little one. One by one, we stopped visiting. Stopped talking. Stopped noticing each other." });
    lines.push({ who: "Old Oak", text: "That is the fading. Not a monster. Just… forgetting. Poppy is right about the moonpetals — three, where love still lingers. Kindness is a kind of listening.", choices: [
      { label: "I'll remember, Old Oak 🌳", action: () => {
          clueDone("tree");
          addStoryPage("Why the Song Stopped", "Old Oak remembers: the bell's song needed listeners. When denizens stopped visiting and talking, the song thinned, and the kingdom began to forget itself.");
          return [{ who: "Old Oak", text: "Then the kingdom is already less faded than yesterday. Go gently, " + name() + "." }];
        } },
    ] });
  } else if (S.questStep === 0) {
    lines.push({ who: "Old Oak", text: "Luma by the lantern has a worry she cannot carry alone. Fairy worries are light, but they flutter fast. Go and listen to her." });
  } else if (S.fountainRepaired) {
    lines.push({ who: "Old Oak", text: "Water-song again. My leaves remember this tune. One small place mended, " + name() + ". There are many small places. And one great bell." });
  } else {
    lines.push({ who: "Old Oak", text: "Three moonpetals, where love still lingers. The pond remembers. The deep grass remembers. The houses remember." });
  }
  return lines;
}
function rabbitDialogue() {
  const lines = [];
  if (!S.talked.rabbit) lines.push({ who: "Biscuit the Rabbit", text: `Eep! Oh — you're not scary. You're ${name()}! I'm Biscuit. I hop between the flower patches and I know EVERYTHING that happens on the ground.` });
  else lines.push({ who: "Biscuit the Rabbit", text: `Hi hi hi, ${name()}! Nose report: you smell like adventure and a little bit like cake.` });
  if (S.questStep === 2) lines.push({ who: "Biscuit the Rabbit", text: "Moonpetal hunting? One glows by the pond, one in the deep grass past the houses, one near the tall trees. Hop hop! I believe in you!" });
  else if (S.questStep === 0) lines.push({ who: "Biscuit the Rabbit", text: "Luma the fairy is all fluttery-worried by her lantern. Fairies worry best when someone listens. That's you, probably." });
  else if (S.fountainRepaired) lines.push({ who: "Biscuit the Rabbit", text: "THE FOUNTAIN SINGS! I did a whole lap! Did you hear it? Did you? Best day. Best girl. No contest." });
  else lines.push({ who: "Biscuit the Rabbit", text: "Poppy's proud, Old Oak's slow, Luma's fluttery, and I'm fast. That's the whole village, basically. Talk to everyone!" });
  lines.push({ who: "Biscuit the Rabbit", text: "Quick question. Important. Do you like carrots?", choices: [
    { label: "Yes! 🥕", lines: [{ who: "Biscuit the Rabbit", text: "EXCELLENT. We are best friends now. It's official. I don't make the rules." }] },
    { label: "I like cake more 🍰", lines: [{ who: "Biscuit the Rabbit", text: "Cake?! …Okay. Best friends anyway. But I'm telling Poppy you said that." }] },
  ] });
  return lines;
}
function doorDialogue() {
  if (!S.talked.door) return [
    { who: "Fairy House", text: "Knock knock… A tiny sleepy voice inside: “Who's there?”" },
    { who: "Tiny Voice", text: `“${name()}? The girl from the book? Oh my. Come back when the market opens, dear — we're all still half-asleep from the fading…”`, choices: [
      { label: "Sleep well! 🌙", lines: [{ who: "Tiny Voice", text: "“Kind girl. The fountain first, dear. Wake the fountain and we'll all wake a little.”" }] },
    ] },
  ];
  return [{ who: "Fairy House", text: S.fountainRepaired
    ? "From inside, humming! Someone is awake in there, and the window glows warmer than before."
    : "Soft snoring from inside. The whole house is sleepy with the fading." }];
}
function clueDone(which) {
  S.clues[which] = true;
  if (S.clues.flower && S.clues.tree && S.questStep === 1) {
    S.questStep = 2; refreshPetals();
    setTimeout(() => toast("🌙 New quest step: gather 3 moonpetals!<br>Follow their glow ✨"), 600);
  }
  markDirty(); refreshHud();
}

/* ---- Talk bubble engine ---- */
let dialogue = null; // {lines, idx, anchor:Vector3, onEnd}
function startDialogue(lines, anchor, onEnd) {
  dialogue = { lines, idx: 0, anchor, onEnd };
  $("prompt").hidden = true; $("talkBtn").hidden = true;
  $("bubble").hidden = false; showLine();
}
function showLine() {
  const line = dialogue.lines[dialogue.idx];
  $("bubbleName").textContent = line.who;
  $("bubbleText").textContent = line.text;
  const box = $("bubbleChoices"); box.innerHTML = "";
  const next = $("bubbleNext");
  if (line.choices) {
    next.hidden = true;
    line.choices.forEach(c => {
      const b = document.createElement("button"); b.type = "button"; b.textContent = c.label;
      b.onclick = () => {
        AudioMagic.blip(true);
        const extra = c.action ? (c.action() || []) : (c.lines || []);
        dialogue.lines.splice(dialogue.idx + 1, 0, ...extra);
        dialogue.idx++; showLine();
      };
      box.appendChild(b);
    });
  } else {
    next.hidden = false;
    next.textContent = dialogue.idx >= dialogue.lines.length - 1 ? "Bye! 👋" : "Next ▸";
  }
  AudioMagic.blip();
}
$("bubbleNext").onclick = () => {
  if (!dialogue) return;
  AudioMagic.blip(true);
  dialogue.idx++;
  if (dialogue.idx >= dialogue.lines.length) endDialogue();
  else showLine();
};
function endDialogue() {
  const cb = dialogue?.onEnd; dialogue = null; $("bubble").hidden = true; $("bubbleChoices").innerHTML = "";
  refreshHud(); markDirty(); cb && cb();
}
const _v = new THREE.Vector3();
function positionBubble() {
  if (!dialogue) return;
  _v.copy(dialogue.anchor).project(camera);
  const x = clamp((_v.x * 0.5 + 0.5) * innerWidth, 180, innerWidth - 180);
  const y = clamp((-_v.y * 0.5 + 0.5) * innerHeight - 18, 190, innerHeight - 60);
  const el = $("bubble"); el.style.left = x + "px"; el.style.top = y + "px";
}

/* ---------------- Interactables ---------------- */
const interactables = [
  { id: "fairy", label: () => "💬 Talk to Luma the Fairy", pos: () => fairy.g.position, r: 3.4,
    act: () => { const first = !S.talked.fairy; S.talked.fairy = true;
      startDialogue(fairyDialogue(), fairy.g.position.clone().add(new THREE.Vector3(0, 1.1, 0))); } },
  { id: "poppy", label: () => "💬 Talk to Poppy the Flower", pos: () => new THREE.Vector3(-5.2, 1.6, 6.8), r: 3.2,
    act: () => { startDialogue(poppyDialogue(), new THREE.Vector3(-5.2, 3.1, 6.8), () => {}); S.talked.poppy = true; poppyOpen = 1; } },
  { id: "oak", label: () => "💬 Talk to Old Oak", pos: () => new THREE.Vector3(-9.6, 2, -2.6), r: 4.2,
    act: () => { startDialogue(oakDialogue(), new THREE.Vector3(-9.8, 4.6, -2.7)); S.talked.oak = true; } },
  { id: "rabbit", label: () => "💬 Talk to Biscuit the Rabbit", pos: () => rabbit.g.position, r: 3.0,
    act: () => { startDialogue(rabbitDialogue(), rabbit.g.position.clone().add(new THREE.Vector3(0, 1.7, 0))); S.talked.rabbit = true; } },
  { id: "door", label: () => "🚪 Knock on the fairy house door", pos: () => new THREE.Vector3(-9.4, 1.2, 8.6), r: 3.0,
    act: () => { startDialogue(doorDialogue(), new THREE.Vector3(-9.6, 3.0, 8.8)); S.talked.door = true; AudioMagic.bell(); } },
  { id: "chest", label: () => S.chestOpened ? "✨ The treasure chest (empty, but pretty)" : "🎁 Open the treasure chest!",
    pos: () => chest.position, r: 2.8,
    act: () => {
      if (S.chestOpened) { toast("The chest is empty now — but it still sparkles a little. ✨"); return; }
      S.chestOpened = true; S.inventory.gold += 30; S.inventory.gems += 5;
      chestOpening = true; AudioMagic.chestJingle();
      sparkleBurst(chest.position.x, 1.4, chest.position.z, 0xffd166, 90, 2.2);
      toast("🎁 Treasure! +30 gold 🪙 and +5 gems 💎<br>Check your Bag 🎒");
      markDirty(); refreshHud();
    } },
  { id: "fountain", label: () => S.questStep === 3 ? "⛲ Sprinkle the moonpetals in!" :
      S.fountainRepaired ? "⛲ The fountain is singing 🎶" : "⛲ The dry, grey fountain",
    pos: () => new THREE.Vector3(0, 1.5, 0), r: 5.2,
    act: () => {
      if (S.questStep === 3) {
        S.questStep = 4; S.fountainRepaired = true; S.inventory.moonpetal = Math.max(0, S.inventory.moonpetal - 3);
        S.inventory.gems += 25; S.inventory.starlightJar += 1; S.inventory.honeyCake += 3;
        setFountainRepaired(true); refreshPetals();
        addStoryPage("The Fountain Sings", "Three moonpetals, gathered where love still lingered, woke the fountain. Listening first, mending second — it works.");
        setTimeout(() => toast("🎉 Quest complete: The Dry Fountain!<br>+25 gems 💎 · Starlight Jar 🏺 · 3 Honey Cakes 🍰", 5200), 700);
        markDirty(); refreshHud();
      } else if (S.fountainRepaired) {
        AudioMagic.bell(); sparkleBurst(0, 3.2, 0, 0xbfeaff, 40, 1.6);
        toast("🎶 The fountain hums the old song. Luma is dancing somewhere nearby.");
      } else {
        toast(S.questStep === 0 ? "Grey, dry, and silent. Luma by the lantern looks worried…" :
          "Still dry and grey. " + objectiveText());
      }
    } },
];
let nearest = null, chestOpening = false, poppyOpen = 0;
function updatePrompt() {
  if (dialogue || !S.started) { $("prompt").hidden = true; $("talkBtn").hidden = true; nearest = null; return; }
  let best = null, bestD = 1e9;
  for (const it of interactables) {
    const p = it.pos(), d = Math.hypot(player.position.x - p.x, player.position.z - p.z);
    if (d < it.r && d < bestD) { best = it; bestD = d; }
  }
  // moonpetal pickup prompt
  if (!best && S.questStep === 2) {
    for (const p of petalMeshes) {
      if (p.taken) continue;
      const d = Math.hypot(player.position.x - p.x, player.position.z - p.z);
      if (d < 2.2) { best = { id: "petal" + p.i, label: () => "🌙 Pick up the moonpetal", act: () => collectPetal(p) }; break; }
    }
  }
  nearest = best;
  const prompt = $("prompt");
  if (best) {
    prompt.textContent = best.label() + (matchMedia("(hover:hover)").matches ? "  (E)" : "");
    prompt.hidden = false; $("talkBtn").hidden = false;
    $("talkBtn").textContent = best.id === "chest" ? "🎁 Open" : best.id.startsWith("petal") ? "🌙 Pick" : "💬 Talk";
  } else { prompt.hidden = true; $("talkBtn").hidden = true; }
}
function collectPetal(p) {
  if (p.taken) return;
  p.taken = true; S.petalsCollected.push(p.i); S.inventory.moonpetal++;
  sparkleBurst(p.x, 1.2, p.z, 0xfff3b0, 60, 1.8); AudioMagic.sparkle();
  refreshPetals(); markDirty(); refreshHud();
  if (S.petalsCollected.length >= 3 && S.questStep === 2) {
    S.questStep = 3; refreshHud();
    toast("🌙🌙🌙 Three moonpetals! Take them to the fountain ⛲", 4200);
  } else toast(`🌙 Moonpetal gathered! (${S.petalsCollected.length}/3)`);
}
$("talkBtn").onclick = () => { if (nearest && !dialogue) nearest.act(); };

/* ---------------- Panels: journal / bag / help ---------------- */
const ITEM_INFO = {
  gems: { icon: "💎", name: "Gems", desc: "Pieces of lost light. Spend them at fairy shops (coming soon!)", usable: false },
  gold: { icon: "🪙", name: "Gold Coins", desc: "For the fairy market, when it opens again.", usable: false },
  moonpetal: { icon: "🌙", name: "Moonpetal", desc: "Glows with remembered songs. Scatter one for sparkles!", usable: true },
  honeyCake: { icon: "🍰", name: "Honey Cake", desc: "Luma's thank-you cake. Eating one makes hearts.", usable: true },
  starlightJar: { icon: "🏺", name: "Starlight Jar", desc: "A jar of captured starlight. Shake it for a sparkle shower!", usable: true },
};
function openPanel(title, html) {
  $("panelTitle").textContent = title; $("panelBody").innerHTML = html; $("panel").hidden = false;
  document.querySelectorAll("[data-use]").forEach(b => b.onclick = () => useItem(b.dataset.use));
}
function closePanel() { $("panel").hidden = true; }
$("panelClose").onclick = closePanel;
$("panel").addEventListener("click", e => { if (e.target === $("panel")) closePanel(); });
function useItem(key) {
  if (S.inventory[key] <= 0) return;
  if (key === "starlightJar") { // keepsake: sparkles, not consumed
    sparkleBurst(player.position.x, 2.4, player.position.z, 0xfff3b0, 90, 2.4);
    AudioMagic.sparkle(); toast("🏺 Starlight everywhere! The jar stays full of wonder.");
    return;
  }
  S.inventory[key]--;
  if (key === "honeyCake") { sparkleBurst(player.position.x, 2.2, player.position.z, 0xff8fa3, 50, 1.6); AudioMagic.blip(true); toast("🍰 Yum! Honey and happiness. (" + S.inventory.honeyCake + " left)"); }
  if (key === "moonpetal") { sparkleBurst(player.position.x, 2.2, player.position.z, 0xfff3b0, 70, 2.2); AudioMagic.sparkle(); toast("🌙 Petals swirl like tiny moons. (" + S.inventory.moonpetal + " left)"); }
  markDirty(); refreshHud(); showBag();
}
function showBag() {
  const items = Object.entries(ITEM_INFO).filter(([k]) => S.inventory[k] > 0);
  openPanel("🎒 " + name() + "'s Bag",
    items.length ? `<div class="bag-grid">${items.map(([k, info]) => `
      <div class="bag-item"><div class="ic">${info.icon}</div><div class="nm">${info.name}</div>
      <div class="ct">× ${S.inventory[k]}</div><p class="empty-note" style="font-size:14px">${info.desc}</p>
      ${info.usable ? `<button data-use="${k}" type="button">Use</button>` : ""}</div>`).join("")}</div>
      <p class="empty-note">Your bag is bottomless — carry as much as you find!</p>`
    : `<p class="empty-note">Your bag is empty for now. Treasure chests and kind deeds will fill it!</p>`);
}
function showJournal() {
  const q = S.questStep;
  const questHtml = q === 0
    ? `<p class="empty-note">No quests yet. Someone in the village surely needs a listener… try Luma the fairy by her lantern. ✨</p>`
    : `<div class="quest ${q >= 4 ? "done" : ""}"><b>⛲ The Dry Fountain</b><span class="st">${q >= 4 ? "✅ Done" : "⭐ Active"}</span>
       <p>${q >= 4 ? "The fountain sings again, and its flowers bloom pink. Luma gave you gems, a Starlight Jar, and honey cakes." : objectiveText()}</p></div>`;
  const pages = S.storyPages.length
    ? S.storyPages.map(p => `<div class="story-page"><b>${p.title}</b><br>${p.text}</div>`).join("")
    : `<p class="empty-note">Story Pages you discover by listening will be written here, in your own words.</p>`;
  openPanel("📖 " + name() + "'s Journal",
    `<h3>Quests</h3>${questHtml}<h3>Story Pages</h3>${pages}
     <p class="empty-note">Kingdom Heart: ${S.fountainRepaired ? "💛 Lantern Village's fountain glows again — 1 small place mended." : "🤍 The kingdom is sleepy and faded. Small kindnesses mend it."}</p>`);
}
function showHelp() {
  openPanel("❓ How to Play", `<ul class="help-list">
    <li>🚶 <b>Walk:</b> WASD / arrow keys, or the round joystick</li>
    <li>🏃 <b>Run:</b> R key, Shift, or the Run button</li>
    <li>👀 <b>Look around:</b> drag on the screen</li>
    <li>💬 <b>Talk:</b> walk up to someone, then E or the Talk button. Everyone can be talked to — even flowers and trees!</li>
    <li>📖 <b>Journal (J):</b> your quests and Story Pages</li>
    <li>🎒 <b>Bag (B):</b> your treasures — tap Use to try them</li>
    <li>🔊 <b>Sound:</b> tap the Sound button (Safari needs a tap)</li>
    <li>💾 Your story saves itself. Come back any time.</li>
    <li>💛 There is no way to lose. Listen, help, mend.</li></ul>`);
}
$("journalBtn").onclick = showJournal;
$("bagBtn").onclick = showBag;
$("helpBtn").onclick = showHelp;
let running = false;
function setRun(v) { running = v; $("runBtn").classList.toggle("on", v); }
$("runBtn").onclick = () => setRun(!running);
function refreshSoundBtn() {
  $("soundBtn").innerHTML = (AudioMagic.on ? "🔊" : "🔇") + "<span>Sound</span>";
  $("soundBtn").classList.toggle("on", AudioMagic.on);
}
$("soundBtn").onclick = () => { AudioMagic.on ? AudioMagic.disable() : AudioMagic.enable(); refreshSoundBtn(); };

/* ---------------- Controls ---------------- */
const keys = {};
let camYaw = S.camYaw || 0, camPitch = 0.42;
addEventListener("keydown", e => {
  keys[e.key.toLowerCase()] = true;
  if (!S.started || openingActive) return;
  if (e.key.toLowerCase() === "e" && nearest && !dialogue && $("panel").hidden) nearest.act();
  else if (e.key.toLowerCase() === "e" && dialogue) $("bubbleNext").click();
  if (e.key.toLowerCase() === "r") setRun(!running);
  if (e.key.toLowerCase() === "j") $("panel").hidden ? showJournal() : closePanel();
  if (e.key.toLowerCase() === "b") $("panel").hidden ? showBag() : closePanel();
  if (e.key.toLowerCase() === "h") $("panel").hidden ? showHelp() : closePanel();
  if (e.key === "Escape") { closePanel(); if (dialogue) endDialogue(); }
  if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(e.key.toLowerCase())) e.preventDefault();
});
addEventListener("keyup", e => keys[e.key.toLowerCase()] = false);
// drag look
let dragging = null;
canvas.addEventListener("pointerdown", e => {
  if (dragging) return;
  dragging = { id: e.pointerId, x: e.clientX, y: e.clientY };
  try { canvas.setPointerCapture(e.pointerId); } catch {}
  e.preventDefault();
});
addEventListener("pointermove", e => {
  if (!dragging || e.pointerId !== dragging.id) return;
  camYaw -= (e.clientX - dragging.x) * 0.005;
  camPitch = clamp(camPitch + (e.clientY - dragging.y) * 0.004, 0.08, 1.15);
  dragging.x = e.clientX; dragging.y = e.clientY;
  e.preventDefault();
}, { passive: false });
const dragEnd = e => { if (dragging && e.pointerId === dragging.id) dragging = null; };
addEventListener("pointerup", dragEnd);
addEventListener("pointercancel", dragEnd);
// joystick
const joy = { x: 0, y: 0, id: null };
const joyEl = $("joystick"), knob = $("joyKnob");
function joyMove(e) {
  const r = joyEl.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  let dx = (e.clientX - cx) / (r.width / 2), dy = (e.clientY - cy) / (r.height / 2);
  const m = Math.hypot(dx, dy); if (m > 1) { dx /= m; dy /= m; }
  joy.x = dx; joy.y = dy;
  knob.style.transform = `translate(calc(-50% + ${dx * 34}px), calc(-50% + ${dy * 34}px))`;
}
joyEl.addEventListener("pointerdown", e => { joy.id = e.pointerId; joyEl.setPointerCapture(e.pointerId); joyMove(e); e.preventDefault(); });
joyEl.addEventListener("pointermove", e => { if (joy.id === e.pointerId) joyMove(e); });
const joyEnd = e => { if (joy.id === e.pointerId) { joy.id = null; joy.x = joy.y = 0; knob.style.transform = "translate(-50%,-50%)"; } };
joyEl.addEventListener("pointerup", joyEnd); joyEl.addEventListener("pointercancel", joyEnd);

/* ---------------- Bookstore opening scene (3D, in-world) ----------------
   A girl walks into The Corner Bookshop, browses the shelves, and one
   book glows for her. She picks it out, opens it, names herself, and
   steps into Lantern Village. Built far from the village (z=140) in the
   same scene; plain materials only, Safari-safe. */
const SHOP_Z = 140;
const shop = new THREE.Group(); shop.position.z = SHOP_Z; scene.add(shop);
const shopBookTransforms = [];
let shopDoor, shopCat, glowBook, glowBookCover, glowBookLight, shopDust, shopSign;
{
  const wallM = mat(0xf3e3cf), wallLowM = mat(0x7a4a5e), woodM = mat(0x8a5a3a), woodDarkM = mat(0x6b4230);
  const add = (m) => { shop.add(m); return m; };
  // floor: warm planks
  for (let i = 0; i < 12; i++)
    add(mesh(new THREE.BoxGeometry(15.4, 0.12, 1.02), mat(i % 2 ? 0xa9744f : 0x9c6844), 0, -0.06, -5 + i * 1.02, false, true));
  // rug
  const rug = add(mesh(new THREE.CircleGeometry(2.6, 36), mat(0xb45a6e), -0.6, 0.02, 1.4, false, true));
  rug.rotation.x = -Math.PI / 2; rug.scale.set(1.35, 1, 1);
  const rugRing = add(mesh(new THREE.RingGeometry(2.25, 2.6, 36), mat(0xf2c14e), -0.6, 0.03, 1.4, false, true));
  rugRing.rotation.x = -Math.PI / 2; rugRing.scale.set(1.35, 1, 1);
  // walls (back / front / sides) + wainscot + ceiling beams
  const mkWall = (w, x, z, ry) => {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; shop.add(g);
    g.add(mesh(new THREE.BoxGeometry(w, 5.4, 0.25), wallM, 0, 2.7, 0, false, true));
    g.add(mesh(new THREE.BoxGeometry(w, 1.15, 0.3), wallLowM, 0, 0.57, 0.02, false, true));
    g.add(mesh(new THREE.BoxGeometry(w, 0.14, 0.34), woodDarkM, 0, 1.2, 0.02, false));
    return g;
  };
  mkWall(15.4, 0, -5.15, 0);
  mkWall(2.35, -6.525, 6.15, Math.PI); mkWall(11.35, 2.025, 6.15, Math.PI); // doorway gap
  mkWall(11.6, -7.65, 0.5, Math.PI / 2); mkWall(11.6, 7.65, 0.5, -Math.PI / 2);
  for (let i = 0; i < 4; i++)
    add(mesh(new THREE.BoxGeometry(15.4, 0.28, 0.4), woodDarkM, 0, 5.25, -3.6 + i * 2.9, false));
  add(mesh(new THREE.BoxGeometry(15.4, 0.2, 11.8), mat(0xe8d5bd), 0, 5.5, 0.5, false));

  // shelf unit builder; books collected for one InstancedMesh
  const palette = [0xc95d7b, 0x4a7a9c, 0xd9a441, 0x5d9c6e, 0x7a4a8c, 0xe2725b, 0x2e7d9c, 0xb45a6e, 0x95b86e, 0x8c6a4a, 0x5a6fc9, 0xd98cb3];
  function shelfUnit(cx, cz, ry, reserveGlowSlot) {
    const g = new THREE.Group(); g.position.set(cx, 0, cz); g.rotation.y = ry; shop.add(g);
    g.add(mesh(new THREE.BoxGeometry(0.18, 4.3, 0.62), woodM, -2.25, 2.15, 0, false, true));
    g.add(mesh(new THREE.BoxGeometry(0.18, 4.3, 0.62), woodM, 2.25, 2.15, 0, false, true));
    g.add(mesh(new THREE.BoxGeometry(4.7, 0.22, 0.68), woodDarkM, 0, 4.38, 0, false));
    g.add(mesh(new THREE.BoxGeometry(4.7, 0.3, 0.68), woodDarkM, 0, 0.15, 0, false));
    const cos = Math.cos(ry), sin = Math.sin(ry);
    [0.32, 1.28, 2.24, 3.2].forEach((shelfY, row) => {
      g.add(mesh(new THREE.BoxGeometry(4.5, 0.1, 0.6), woodM, 0, shelfY, 0, false, true));
      let x = -2.08;
      while (x < 1.95) {
        const w = rand(0.11, 0.21), h = rand(0.56, 0.82);
        const inGlowSlot = reserveGlowSlot && row === 1 && x + w > 1.28 && x < 1.92;
        if (!inGlowSlot && Math.random() > 0.07) {
          const lx = x + w / 2, ly = shelfY + 0.05 + h / 2, lz = rand(-0.05, 0.06);
          shopBookTransforms.push({
            x: cx + lx * cos + lz * sin, y: ly, z: cz - lx * sin + lz * cos,
            ry, w, h, lean: Math.random() < 0.06 ? rand(-0.14, 0.14) : 0,
            color: palette[Math.floor(Math.random() * palette.length)],
          });
        }
        x += w + rand(0.005, 0.03) + (Math.random() < 0.05 ? rand(0.15, 0.4) : 0);
      }
    });
    return g;
  }
  shelfUnit(-4.85, -4.72, 0, false);
  shelfUnit(0, -4.72, 0, true);          // centre shelf holds the glowing book
  shelfUnit(4.85, -4.72, 0, false);
  shelfUnit(-7.2, -1.6, Math.PI / 2, false);
  shelfUnit(-7.2, 3.1, Math.PI / 2, false);
  shelfUnit(7.2, -2.4, -Math.PI / 2, false);
  { // instanced books — hundreds of spines, one draw call
    const inst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 0.36), mat(0xffffff), shopBookTransforms.length);
    const dummy = new THREE.Object3D(), col = new THREE.Color();
    shopBookTransforms.forEach((b, i) => {
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, b.ry, b.lean);
      dummy.scale.set(b.w, b.h, 1);
      dummy.updateMatrix(); inst.setMatrixAt(i, dummy.matrix);
      inst.setColorAt(i, col.setHex(b.color));
    });
    inst.receiveShadow = true; shop.add(inst);
  }
  // shop sign (canvas texture, plain material)
  {
    const cv = document.createElement("canvas"); cv.width = 1024; cv.height = 160;
    const c = cv.getContext("2d");
    c.fillStyle = "#46305c"; c.fillRect(0, 0, 1024, 160);
    c.strokeStyle = "#f2c14e"; c.lineWidth = 8; c.strokeRect(14, 14, 996, 132);
    c.fillStyle = "#ffe9a8"; c.font = "700 74px Georgia, serif"; c.textAlign = "center"; c.textBaseline = "middle";
    c.fillText("✦ The Corner Bookshop ✦", 512, 84);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    shopSign = add(mesh(new THREE.BoxGeometry(6.4, 1.0, 0.14),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 }), 0, 4.85, -4.95, false));
  }
  // door (front wall, left) with glass panes + bell
  {
    const frame = new THREE.Group(); frame.position.set(-4.5, 0, 6.0); shop.add(frame);
    [-0.82, 0.82].forEach(dx => frame.add(mesh(new THREE.BoxGeometry(0.24, 3.6, 0.34), woodDarkM, dx, 1.8, 0.05, false)));
    frame.add(mesh(new THREE.BoxGeometry(1.9, 0.3, 0.34), woodDarkM, 0, 3.62, 0.05, false));
    const porch = mesh(new THREE.BoxGeometry(3.4, 0.16, 2.6), mat(0xc9a689), 0, -0.08, 1.5, false, true);
    frame.add(porch);
    [-1.35, 1.35].forEach(dx => {
      frame.add(mesh(new THREE.CylinderGeometry(0.3, 0.23, 0.5, 12), mat(0xe2725b), dx, 0.25, 0.75, false));
      for (let i = 0; i < 5; i++)
        frame.add(mesh(new THREE.SphereGeometry(0.16, 10, 8), mat(i % 2 ? 0xff8fa3 : 0x5d9c6e),
          dx + Math.cos(i * 1.26) * 0.2, 0.66 + (i % 2) * 0.12, 0.75 + Math.sin(i * 1.26) * 0.2, false));
    });
    shopDoor = new THREE.Group(); shopDoor.position.set(-0.68, 0, -0.05); frame.add(shopDoor);
    const doorPanel = mesh(new THREE.BoxGeometry(1.36, 3.3, 0.12), mat(0x2e7d6b), 0.68, 1.65, 0, false);
    shopDoor.add(doorPanel);
    const glassM = mat(0xcfeaff, { emissive: 0x9fd4f2, emissiveIntensity: 0.75 });
    [-0.32, 0.32].forEach(dx => [2.55, 1.85].forEach(dy =>
      shopDoor.add(mesh(new THREE.BoxGeometry(0.48, 0.58, 0.05), glassM, 0.68 + dx, dy, -0.05, false))));
    shopDoor.add(mesh(new THREE.SphereGeometry(0.09, 12, 10), mat(0xf2c14e, { metalness: 0.5, roughness: 0.35 }), 1.22, 1.55, -0.14, false));
    const bell = add(mesh(new THREE.SphereGeometry(0.17, 14, 10), mat(0xf2c14e, { metalness: 0.55, roughness: 0.3 }), -4.5, 3.72, 5.8, false));
    bell.scale.y = 1.25;
  }
  // big front window with mullions + window light shaft + dust motes
  {
    const win = new THREE.Group(); win.position.set(2.6, 0, 6.02); shop.add(win);
    win.add(mesh(new THREE.BoxGeometry(4.6, 3.6, 0.22), woodDarkM, 0, 2.5, 0.06, false));
    const glassM = mat(0xd8f2ff, { emissive: 0xbfe6ff, emissiveIntensity: 1.15 });
    win.add(mesh(new THREE.BoxGeometry(4.25, 3.25, 0.08), glassM, 0, 2.5, -0.02, false));
    [-1.42, 0, 1.42].forEach(dx => win.add(mesh(new THREE.BoxGeometry(0.12, 3.25, 0.12), woodDarkM, dx, 2.5, -0.06, false)));
    win.add(mesh(new THREE.BoxGeometry(4.25, 0.12, 0.12), woodDarkM, 0, 2.5, -0.06, false));
    const shaft = add(mesh(new THREE.PlaneGeometry(4.4, 7.5),
      new THREE.MeshBasicMaterial({ color: 0xfff0c0, transparent: true, opacity: 0.13, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
      2.2, 2.0, 2.6, false));
    shaft.rotation.set(1.05, 0.12, 0);
    const N = 130, arr = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) arr.set([rand(-0.5, 5.2), rand(0.4, 4.2), rand(-0.5, 5.4)], i * 3);
    const dg = new THREE.BufferGeometry(); dg.setAttribute("position", new THREE.BufferAttribute(arr, 3));
    shopDust = new THREE.Points(dg, new THREE.PointsMaterial({
      color: 0xffeec0, size: 0.055, transparent: true, opacity: 0.8,
      blending: THREE.AdditiveBlending, depthWrite: false }));
    shop.add(shopDust);
  }
  // counter with lamp, book stacks, plant
  {
    const counter = new THREE.Group(); counter.position.set(5.7, 0, 3.4); counter.rotation.y = -0.5; shop.add(counter);
    counter.add(mesh(new THREE.BoxGeometry(2.6, 1.1, 1.0), woodM, 0, 0.55, 0, false, true));
    counter.add(mesh(new THREE.BoxGeometry(2.8, 0.12, 1.15), woodDarkM, 0, 1.16, 0, false));
    const lampBase = mesh(new THREE.CylinderGeometry(0.16, 0.22, 0.5, 12), mat(0x4a7a8c), -0.85, 1.47, 0, false);
    counter.add(lampBase);
    const shade = mesh(new THREE.ConeGeometry(0.42, 0.45, 16, 1, true),
      mat(0xffd9a0, { emissive: 0xffb84d, emissiveIntensity: 0.85, side: THREE.DoubleSide }), -0.85, 1.9, 0, false);
    counter.add(shade);
    const lampLight = new THREE.PointLight(0xffc98a, 14, 11, 1.8); lampLight.position.set(-0.85, 1.85, 0); counter.add(lampLight);
    [0xc95d7b, 0x4a7a9c, 0xd9a441].forEach((c, i) => {
      const b = mesh(new THREE.BoxGeometry(0.62 - i * 0.07, 0.13, 0.45), mat(c), 0.55, 1.29 + i * 0.14, 0.1, false);
      b.rotation.y = rand(-0.25, 0.25); counter.add(b);
    });
    counter.add(mesh(new THREE.CylinderGeometry(0.2, 0.15, 0.32, 12), mat(0xe2725b), 1.05, 1.38, -0.25, false));
    for (let i = 0; i < 6; i++) {
      const leaf = mesh(new THREE.SphereGeometry(0.17, 10, 8), mat(0x5d9c6e),
        1.05 + Math.cos(i * 1.05) * 0.2, 1.72 + (i % 2) * 0.14, -0.25 + Math.sin(i * 1.05) * 0.2, false);
      leaf.scale.set(1, 0.55, 1); counter.add(leaf);
    }
  }
  // armchair + side table + ladder + globe
  {
    const chair = new THREE.Group(); chair.position.set(-5.4, 0, 1.7); chair.rotation.y = 0.85; shop.add(chair);
    const fabric = mat(0x7a6fc9);
    const seat = mesh(new THREE.SphereGeometry(0.85, 20, 14), fabric, 0, 0.62, 0, false, true);
    seat.scale.set(1.05, 0.62, 1); chair.add(seat);
    const back = mesh(new THREE.SphereGeometry(0.85, 20, 14), fabric, 0, 1.25, -0.55, false);
    back.scale.set(1.05, 1.05, 0.55); chair.add(back);
    [-1, 1].forEach(s => {
      const arm = mesh(new THREE.CapsuleGeometry(0.24, 0.7, 6, 12), fabric, s * 0.88, 0.95, 0.05, false);
      arm.rotation.x = Math.PI / 2.3; chair.add(arm);
    });
    const cushion = mesh(new THREE.SphereGeometry(0.42, 16, 12), mat(0xffd166), 0.15, 1.0, -0.25, false);
    cushion.scale.set(1, 1, 0.45); cushion.rotation.x = -0.3; chair.add(cushion);
    const ladder = new THREE.Group(); ladder.position.set(-3.4, 0, -3.95); ladder.rotation.x = -0.16; shop.add(ladder);
    [-0.3, 0.3].forEach(dx => ladder.add(mesh(new THREE.CylinderGeometry(0.055, 0.055, 4.3, 8), woodM, dx, 2.15, 0, false)));
    for (let i = 0; i < 7; i++) {
      const rung = mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.6, 8), woodDarkM, 0, 0.45 + i * 0.58, 0, false);
      rung.rotation.z = Math.PI / 2; ladder.add(rung);
    }
    const globeStand = new THREE.Group(); globeStand.position.set(5.9, 0, 5.2); shop.add(globeStand);
    globeStand.add(mesh(new THREE.CylinderGeometry(0.07, 0.3, 1.05, 10), woodDarkM, 0, 0.52, 0, false));
    const globe = mesh(new THREE.SphereGeometry(0.52, 22, 16), mat(0x74c0e8), 0, 1.55, 0, false);
    globe.rotation.z = 0.41; globeStand.add(globe);
    [[0.3, 0.25, 0.35], [-0.35, -0.1, 0.3], [0.05, -0.4, 0.32]].forEach(([x, y, z]) => {
      const land = mesh(new THREE.SphereGeometry(0.2, 12, 8), mat(0x95d5b2), x, 1.55 + y, z, false);
      land.scale.set(1, 0.8, 0.45); globeStand.add(land);
    });
  }
  // sleeping cat on the rug (breathes gently)
  {
    shopCat = new THREE.Group(); shopCat.position.set(-1.9, 0, 2.5); shopCat.rotation.y = 0.7; shop.add(shopCat);
    const fur = mat(0xe8a26b), cream = mat(0xfff3e0);
    const body = mesh(new THREE.SphereGeometry(0.42, 18, 12), fur, 0, 0.2, 0, false, true);
    body.scale.set(1.25, 0.55, 1); shopCat.add(body); shopCat.userData.body = body;
    shopCat.add(mesh(new THREE.SphereGeometry(0.24, 16, 12), fur, 0.48, 0.24, 0.14, false));
    [-1, 1].forEach(s => {
      const ear = mesh(new THREE.ConeGeometry(0.09, 0.18, 8), fur, 0.48 + s * 0.13, 0.46, 0.1, false);
      ear.rotation.z = -s * 0.25; shopCat.add(ear);
    });
    const tail = mesh(new THREE.TorusGeometry(0.42, 0.07, 8, 20, Math.PI * 1.25), fur, -0.1, 0.1, 0, false);
    tail.rotation.x = Math.PI / 2; shopCat.add(tail);
    shopCat.add(mesh(new THREE.SphereGeometry(0.16, 12, 8), cream, 0.62, 0.16, 0.3, false));
  }
  // hanging lamps + warm interior light
  [-2.6, 2.6].forEach(x => {
    add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.1, 6), woodDarkM, x, 4.95, 0.8, false));
    add(mesh(new THREE.ConeGeometry(0.5, 0.5, 16, 1, true),
      mat(0x4a7a8c, { side: THREE.DoubleSide }), x, 4.25, 0.8, false));
    add(mesh(new THREE.SphereGeometry(0.17, 14, 10),
      mat(0xffe6a3, { emissive: 0xffc65c, emissiveIntensity: 1.6 }), x, 4.05, 0.8, false));
  });
  const shopLight = new THREE.PointLight(0xffe2b8, 55, 34, 1.7);
  shopLight.position.set(0, 4.1, 1.2); shop.add(shopLight);
  const windowLight = new THREE.DirectionalLight(0xfff0d0, 0.85);
  windowLight.position.set(4, 5, 9); shop.add(windowLight);

  /* The glowing book: cover canvas, pages, hinged front cover */
  glowBook = new THREE.Group();
  const coverM = mat(0x1d5f7a, { emissive: 0xf2c14e, emissiveIntensity: 0 });
  const pagesM = mat(0xfff8e6);
  glowBook.add(mesh(new THREE.BoxGeometry(0.44, 0.64, 0.1), pagesM, 0, 0, 0, false));
  glowBook.add(mesh(new THREE.BoxGeometry(0.48, 0.68, 0.035), coverM, 0, 0, -0.065, false)); // back cover
  glowBookCover = new THREE.Group(); glowBookCover.position.set(-0.24, 0, 0.065); glowBook.add(glowBookCover);
  const cv = document.createElement("canvas"); cv.width = 384; cv.height = 544;
  const c = cv.getContext("2d");
  const grad = c.createLinearGradient(0, 0, 384, 544);
  grad.addColorStop(0, "#2e7d9c"); grad.addColorStop(1, "#174e66");
  c.fillStyle = grad; c.fillRect(0, 0, 384, 544);
  c.strokeStyle = "#f2c14e"; c.lineWidth = 7; c.strokeRect(20, 20, 344, 504);
  c.fillStyle = "#f2c14e"; c.beginPath(); c.arc(192, 150, 52, Math.PI, 0); c.fill();
  c.fillRect(128, 150, 128, 52); c.fillRect(116, 196, 152, 14);
  c.beginPath(); c.arc(192, 238, 17, 0, Math.PI * 2); c.fill();
  c.fillStyle = "#fff7e0"; c.textAlign = "center"; c.font = "700 47px Georgia, serif";
  c.fillText("The Last Bell", 192, 330); c.font = "400 33px Georgia, serif";
  c.fillText("of the", 192, 378); c.font = "700 42px Georgia, serif";
  c.fillText("Listening", 192, 432); c.fillText("Kingdom", 192, 482);
  const coverTex = new THREE.CanvasTexture(cv); coverTex.colorSpace = THREE.SRGBColorSpace;
  const frontCover = mesh(new THREE.BoxGeometry(0.48, 0.68, 0.035),
    new THREE.MeshStandardMaterial({ map: coverTex, roughness: 0.65, emissive: 0xf2c14e, emissiveIntensity: 0 }),
    0.24, 0, 0, false);
  glowBookCover.add(frontCover);
  glowBook.userData.coverMats = [coverM, frontCover.material];
  glowBookLight = new THREE.PointLight(0xffd166, 0, 7, 1.8);
  glowBookLight.position.set(0, 0, 0.6); glowBook.add(glowBookLight);
  shop.add(glowBook);
}
const GLOW_BOOK_HOME = new THREE.Vector3(1.6, 1.72, -4.42); // shop-local shelf slot

/* Opening state machine */
let openingActive = true, openingPhase = "enter", phaseT = 0, openingWalkTarget = null;
const hadSave = !!(S.started && S.name);
function setCaption(text) {
  const el = $("sceneCaption");
  if (!text) { el.hidden = true; return; }
  el.textContent = text; el.hidden = false;
}
function setOrdinaryClothes() {
  girl.dressM.color.setHex(0xd96c57); girl.sashM.color.setHex(0x4a6a8c); girl.shoeM.color.setHex(0x8a5a3a);
}
function setKingdomClothes() {
  girl.dressM.color.setHex(0x5ec8c0); girl.sashM.color.setHex(0xff8fa3); girl.shoeM.color.setHex(0xe2725b);
}
function resetBookstoreScene() {
  setOrdinaryClothes();
  glowBook.position.copy(GLOW_BOOK_HOME); glowBook.rotation.set(0, 0, 0);
  glowBookCover.rotation.y = 0; glowBookLight.intensity = 0;
  glowBook.userData.coverMats.forEach(m => m.emissiveIntensity = 0);
  shopDoor.rotation.y = 0;
  player.position.set(-4.5, 0, SHOP_Z + 7.6); player.rotation.y = Math.PI;
  camYaw = 0; camPitch = 0.42;
  camera.position.set(1.8, 2.9, SHOP_Z + 5.4);
  camera.lookAt(-1.4, 1.6, SHOP_Z - 1.5);
  $("sceneTap").hidden = true; $("nameBox").hidden = true;
}
function startOpeningScene() {
  resetBookstoreScene();
  openingPhase = "enter"; phaseT = 0;
  openingWalkTarget = new THREE.Vector3(-4.35, 0, SHOP_Z + 4.3);
  setCaption("One quiet afternoon, a girl stepped into The Corner Bookshop…");
}
function walkGirlToward(target, dt, speed = 2.15) {
  const dx = target.x - player.position.x, dz = target.z - player.position.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.12) { moveBlend = Math.max(0, moveBlend - dt * 5); return true; }
  const step = Math.min(d, speed * dt);
  player.position.x += dx / d * step; player.position.z += dz / d * step;
  player.rotation.y = angleLerp(player.rotation.y, Math.atan2(dx, dz), 1 - Math.pow(0.001, dt));
  walkPhase += dt * 9.2; moveBlend = Math.min(1, moveBlend + dt * 5);
  return d - step < 0.12;
}
const OPENING_CAM = {
  choice: [new THREE.Vector3(2.4, 2.7, SHOP_Z + 5.6), new THREE.Vector3(-1.6, 1.5, SHOP_Z - 1.8)],
  enter: [new THREE.Vector3(1.8, 2.9, SHOP_Z + 5.4), new THREE.Vector3(-2.2, 1.5, SHOP_Z + 1.6)],
  browseWalk: [new THREE.Vector3(3.6, 2.8, SHOP_Z + 2.2), new THREE.Vector3(0.4, 1.6, SHOP_Z - 3.4)],
  browse: [new THREE.Vector3(3.9, 2.5, SHOP_Z - 0.4), new THREE.Vector3(0.9, 1.7, SHOP_Z - 4.2)],
  glow: [new THREE.Vector3(3.7, 2.4, SHOP_Z - 0.6), new THREE.Vector3(1.35, 1.7, SHOP_Z - 4.3)],
  pickup: [new THREE.Vector3(3.5, 2.3, SHOP_Z - 0.8), new THREE.Vector3(1.55, 1.55, SHOP_Z - 3.6)],
  open: [new THREE.Vector3(3.1, 2.15, SHOP_Z - 1.15), new THREE.Vector3(1.6, 1.5, SHOP_Z - 3.55)],
  name: [new THREE.Vector3(2.9, 2.1, SHOP_Z - 1.3), new THREE.Vector3(1.6, 1.55, SHOP_Z - 3.5)],
};
function updateOpening(dt, t) {
  phaseT += dt;
  // gentle shop life
  if (shopCat) shopCat.userData.body.scale.y = 0.55 + Math.sin(t * 1.7) * 0.035;
  if (shopDust) { shopDust.rotation.y = Math.sin(t * 0.07) * 0.02; shopDust.position.y = Math.sin(t * 0.24) * 0.08; }
  let armRTarget = null, armLTarget = null;

  if (openingPhase === "choice") {
    moveBlend = Math.max(0, moveBlend - dt * 5);
    girl.headG.rotation.y = Math.sin(t * 0.5) * 0.14;
  } else if (openingPhase === "enter") {
    shopDoor.rotation.y = Math.min(1.85, shopDoor.rotation.y + dt * 2.6); // door swings in, bell rings
    if (phaseT > 0.25 && walkGirlToward(openingWalkTarget, dt)) {
      if (openingWalkTarget.z > SHOP_Z + 3) {
        openingWalkTarget = new THREE.Vector3(-1.7, 0, SHOP_Z + 2.0); // in through the door, across the rug
      } else {
        openingPhase = "browseWalk"; phaseT = 0;
        openingWalkTarget = new THREE.Vector3(0.85, 0, SHOP_Z - 3.15);
        setCaption("She wandered past the shelves, running her finger along the spines — looking for a story that felt like hers.");
      }
    }
    if (phaseT > 1.6) shopDoor.rotation.y = Math.max(0, shopDoor.rotation.y - dt * 1.1);
  } else if (openingPhase === "browseWalk") {
    if (walkGirlToward(openingWalkTarget, dt)) {
      openingPhase = "browse"; phaseT = 0;
      player.rotation.y = Math.PI; // face the shelf
    }
  } else if (openingPhase === "browse") {
    moveBlend = Math.max(0, moveBlend - dt * 5);
    player.position.x = lerp(player.position.x, 1.42, dt * 0.55); // slow sidestep along the shelf
    player.rotation.y = angleLerp(player.rotation.y, Math.PI, dt * 3);
    girl.headG.rotation.y = Math.sin(phaseT * 0.85) * 0.42;          // reading the spines
    girl.headG.rotation.x = 0.08 + Math.sin(phaseT * 0.5) * 0.07;
    armRTarget = -1.15 + Math.sin(phaseT * 0.85) * 0.16;             // fingertips on the books
    if (phaseT > 3.4) {
      openingPhase = "glow"; phaseT = 0;
      setCaption("Then — one book began to glow. As if it had been waiting for her all along.");
      const tap = $("sceneTap"); tap.textContent = "✨ Tap the glowing book"; tap.hidden = false;
      AudioMagic.bell();
    }
  } else if (openingPhase === "glow") {
    moveBlend = Math.max(0, moveBlend - dt * 5);
    girl.headG.rotation.y = angleLerp(girl.headG.rotation.y, 0.12, dt * 2);
    const pulse = 0.5 + 0.5 * Math.sin(t * 3.4);
    glowBookLight.intensity = 3.2 + pulse * 3.4;
    glowBook.userData.coverMats.forEach(m => m.emissiveIntensity = 0.22 + pulse * 0.3);
    glowBook.position.z = GLOW_BOOK_HOME.z + pulse * 0.07;           // easing itself out of the shelf
    if (Math.random() < dt * 5)
      sparkleBurst(glowBook.position.x, glowBook.position.y, glowBook.position.z + SHOP_Z, 0xffd166, 4, 0.35);
  } else if (openingPhase === "pickup") {
    const k = clamp(phaseT / 2.3, 0, 1), e = k * k * (3 - 2 * k);
    walkGirlToward(new THREE.Vector3(1.6, 0, SHOP_Z - 3.45), dt, 1.1);
    armRTarget = -1.35 + e * 0.55; armLTarget = -0.25 - e * 0.75;    // both hands come up to hold it
    const hands = new THREE.Vector3(player.position.x, 1.32, player.position.z - 0.58);
    const from = new THREE.Vector3(GLOW_BOOK_HOME.x, GLOW_BOOK_HOME.y, GLOW_BOOK_HOME.z + SHOP_Z);
    const world = from.lerp(hands, e);
    glowBook.position.set(world.x, world.y, world.z - SHOP_Z);
    glowBook.rotation.x = -0.35 * e;
    glowBookLight.intensity = 5 + e * 3;
    if (k >= 1) {
      openingPhase = "open"; phaseT = 0;
      setCaption("“The Last Bell of the Listening Kingdom…” she read — and opened it.");
      AudioMagic.sparkle();
    }
  } else if (openingPhase === "open" || openingPhase === "name") {
    moveBlend = Math.max(0, moveBlend - dt * 5);
    armRTarget = -0.8; armLTarget = -1.0;
    const k = openingPhase === "name" ? 1 : clamp(phaseT / 2.6, 0, 1), e = k * k * (3 - 2 * k);
    glowBookCover.rotation.y = -2.35 * e;                            // cover swings open
    glowBook.rotation.x = -0.35 - 0.3 * e;
    glowBook.position.y = 1.32 + Math.sin(t * 1.6) * 0.02;
    glowBookLight.intensity = 8 + e * 26 + Math.sin(t * 2.6) * 2.2;  // gold light swells
    glowBook.userData.coverMats.forEach(m => m.emissiveIntensity = 0.35 + e * 0.4);
    if (openingPhase === "open" && Math.random() < dt * 14)
      sparkleBurst(glowBook.position.x, glowBook.position.y + 0.25, glowBook.position.z + SHOP_Z, 0xffe9a8, 5, 0.8);
    if (openingPhase === "name") {
      player.rotation.y = angleLerp(player.rotation.y, 0.35, dt * 1.6); // turns toward us, book in hands
      const fx = Math.sin(player.rotation.y), fz = Math.cos(player.rotation.y);
      glowBook.position.x = lerp(glowBook.position.x, player.position.x + fx * 0.58, dt * 3);
      glowBook.position.z = lerp(glowBook.position.z, player.position.z - SHOP_Z + fz * 0.58, dt * 3);
      glowBook.rotation.y = angleLerp(glowBook.rotation.y, player.rotation.y, dt * 3);
    }
    if (openingPhase === "open" && phaseT > 3.0) {
      openingPhase = "name"; phaseT = 0;
      setCaption(null);
      $("nameBox").hidden = false;
      if (hadSave && S.name) $("nameInput").value = S.name;
    }
  }

  // walk cycle (same rig as the village) + arm overrides for the scene beats
  const swing = Math.sin(walkPhase) * 0.75 * moveBlend;
  girl.legL.rotation.x = swing; girl.legR.rotation.x = -swing;
  girl.armL.rotation.x = armLTarget !== null ? lerp(girl.armL.rotation.x, armLTarget, dt * 5) : -swing * 0.85;
  girl.armR.rotation.x = armRTarget !== null ? lerp(girl.armR.rotation.x, armRTarget, dt * 5) : swing * 0.85;
  player.position.y = Math.abs(Math.cos(walkPhase)) * 0.09 * moveBlend + Math.sin(t * 1.8) * 0.012;
  girl.dress.rotation.z = Math.sin(walkPhase) * 0.05 * moveBlend;

  // camera: scripted framing per beat + the player's drag pan as an offset
  const [camPos, camTarget] = OPENING_CAM[openingPhase] || OPENING_CAM.enter;
  const yawOff = clamp(camYaw, -0.65, 0.65), pitchOff = clamp(camPitch - 0.42, -0.22, 0.34);
  const off = camPos.clone().sub(camTarget);
  off.applyAxisAngle(new THREE.Vector3(0, 1, 0), yawOff);
  off.y += pitchOff * 3.2;
  const desired = camTarget.clone().add(off);
  camera.position.lerp(desired, 1 - Math.pow(0.012, dt));
  camera.lookAt(camTarget.x, camTarget.y, camTarget.z);
}
function tapGlowingBook() {
  if (!openingActive || openingPhase !== "glow") return;
  AudioMagic.enable(); refreshSoundBtn(); AudioMagic.sparkle();
  $("sceneTap").hidden = true;
  openingPhase = "pickup"; phaseT = 0;
  setCaption("She pulled it gently from the shelf. It was warm, like it had been sitting in sunlight.");
}
$("sceneTap").onclick = tapGlowingBook;
// tap the actual 3D book (raycast), distinct from a drag pan
{
  const ray = new THREE.Raycaster(); let downAt = null;
  canvas.addEventListener("pointerdown", e => {
    downAt = { x: e.clientX, y: e.clientY };
    AudioMagic.enable(); refreshSoundBtn();
  });
  canvas.addEventListener("pointerup", e => {
    if (!downAt || !openingActive || openingPhase !== "glow") return;
    if (Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 12) return;
    const ndc = new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    if (ray.intersectObject(glowBook, true).length) tapGlowingBook();
  });
}

/* ---------------- Opening flow ---------------- */
function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
}
addEventListener("resize", resize); resize();

function enterWorld(fresh) {
  if (fresh) {
    const nm = $("nameInput").value.trim().slice(0, 14);
    if (!nm) { $("nameInput").focus(); $("nameInput").placeholder = "Write your name here 💛"; return; }
    S = freshState(); S.name = nm; S.started = true;
    player.position.set(0, 0, 14); player.rotation.y = Math.PI; camYaw = 0; camPitch = 0.42;
    chestLid.rotation.x = 0; refreshPetals();
    fountainMats.stone.color.setHex(0x9aa0a8); fountainMats.trim.color.setHex(0x8a9098);
    fountainWater.visible = fountainTopWater.visible = fountainDrops.visible = false;
    fountainFlowers.forEach(f => { f.petals.forEach(p => p.material = mat(0xb8bcc4)); f.g.scale.setScalar(0.95); });
  } else {
    S.started = true;
    player.position.set(S.pos[0], 0, S.pos[1]); player.rotation.y = S.facing || Math.PI;
    camYaw = S.camYaw || 0; camPitch = 0.42;
  }
  openingActive = false; openingPhase = "done";
  setKingdomClothes();                 // ordinary clothes -> kingdom clothes
  shop.visible = false;
  saveNow(); refreshHud(); document.body.classList.add("in-world");
  $("fadeWhite").classList.add("on");   // gold light takes her
  AudioMagic.bell();
  setTimeout(() => {
    $("openingUI").hidden = true; $("hud").hidden = false;
    setTimeout(() => $("fadeWhite").classList.remove("on"), 350);
    toast(`✨ Welcome to Lantern Village, ${name()}!<br>Walk with WASD or the joystick. Luma the fairy is waiting by her lantern.`, 5200);
  }, 650);
}
$("beginBtn").onclick = () => { AudioMagic.enable(); refreshSoundBtn(); enterWorld(true); };
$("continueBtn").onclick = () => { AudioMagic.enable(); refreshSoundBtn(); enterWorld(false); };
$("newStoryBtn").onclick = () => {
  AudioMagic.enable(); refreshSoundBtn();
  $("choiceBox").hidden = true; startOpeningScene();
};
$("nameInput").addEventListener("keydown", e => { if (e.key === "Enter") enterWorld(true); e.stopPropagation(); });
if (hadSave) {
  resetBookstoreScene();
  openingPhase = "choice"; phaseT = 0;
  player.position.set(-3.4, 0, SHOP_Z + 3.4); player.rotation.y = 0.55;
  setCaption(null);
  $("choiceBox").hidden = false;
} else {
  startOpeningScene();
}

/* ---------------- Behavior profiles & main loop ---------------- */
let walkPhase = 0, moveBlend = 0;
const rabbitState = { mode: "pause", t: 2.5, from: rabbitPatches[0].clone(), to: rabbitPatches[1].clone(), hop: 0 };
const clock = new THREE.Clock();
let elapsed = 0, promptTimer = 0, autosaveTimer = 0;

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05); elapsed += dt;
  const t = elapsed;

  /* player movement (camera-relative; faces travel direction) */
  let ix = 0, iz = 0;
  if (S.started && !openingActive && !dialogue && $("panel").hidden) {
    if (keys["w"] || keys["arrowup"]) iz -= 1;
    if (keys["s"] || keys["arrowdown"]) iz += 1;
    if (keys["a"] || keys["arrowleft"]) ix -= 1;
    if (keys["d"] || keys["arrowright"]) ix += 1;
    ix += joy.x; iz += joy.y;
  }
  const mag = Math.hypot(ix, iz);
  const moving = mag > 0.12;
  if (moving) {
    const nx = ix / Math.max(mag, 1), nz = iz / Math.max(mag, 1);
    const sin = Math.sin(camYaw), cos = Math.cos(camYaw);
    // camera looks toward -Z rotated by camYaw; forward = (−sin? ) derive from camera offset below
    const fwdX = -Math.sin(camYaw), fwdZ = -Math.cos(camYaw);
    const rightX = Math.cos(camYaw), rightZ = -Math.sin(camYaw);
    const wx = rightX * nx + fwdX * (-nz), wz = rightZ * nx + fwdZ * (-nz);
    const speed = (running || keys["shift"]) ? 8.2 : 4.6;
    player.position.x += wx * speed * dt;
    player.position.z += wz * speed * dt;
    const targetFacing = Math.atan2(wx, wz);
    player.rotation.y = angleLerp(player.rotation.y, targetFacing, 1 - Math.pow(0.0001, dt));
    walkPhase += dt * (running || keys["shift"] ? 13 : 9.5);
    moveBlend = Math.min(1, moveBlend + dt * 6);
    markDirty();
  } else moveBlend = Math.max(0, moveBlend - dt * 6);
  // collision: push out of circles, stay in world (not during the bookstore scene)
  for (const c of openingActive ? [] : colliders) {
    const dx = player.position.x - c.x, dz = player.position.z - c.z, d = Math.hypot(dx, dz), min = c.r + 0.42;
    if (d > 0.001 && d < min) { player.position.x = c.x + dx / d * min; player.position.z = c.z + dz / d * min; }
  }
  const pd = Math.hypot(player.position.x, player.position.z);
  if (!openingActive && pd > WORLD_R - 1) { player.position.x *= (WORLD_R - 1) / pd; player.position.z *= (WORLD_R - 1) / pd; }
  if (openingActive) updateOpening(dt, t);
  // walk cycle: limbs swing opposite, bob, dress sway — never moonwalks (facing = travel)
  const swing = openingActive ? 0 : Math.sin(walkPhase) * 0.75 * moveBlend;
  if (!openingActive) {
    girl.legL.rotation.x = swing; girl.legR.rotation.x = -swing;
    girl.armL.rotation.x = -swing * 0.85; girl.armR.rotation.x = swing * 0.85;
    player.position.y = Math.abs(Math.cos(walkPhase)) * 0.09 * moveBlend + Math.sin(t * 1.8) * 0.012;
    girl.dress.rotation.z = Math.sin(walkPhase) * 0.05 * moveBlend;
    girl.headG.rotation.y = Math.sin(t * 0.6) * 0.06 * (1 - moveBlend);
    girl.headG.rotation.x = 0;
  }

  /* camera: smooth third-person follow */
  const camDist = 10.5;
  const cx = player.position.x + Math.sin(camYaw) * Math.cos(camPitch) * camDist;
  const cz = player.position.z + Math.cos(camYaw) * Math.cos(camPitch) * camDist;
  const cy = 1.8 + Math.sin(camPitch) * camDist;
  if (!openingActive) {
    camera.position.lerp(new THREE.Vector3(cx, Math.max(cy, 1.4), cz), 1 - Math.pow(0.001, dt));
    camera.lookAt(player.position.x, player.position.y + 2.1, player.position.z);
  }

  /* fairy: hovers by her lantern, drifts in a small circle, turns to player when near */
  const fairyHome = new THREE.Vector3(4.4, 2.1, 10.2);
  fairy.g.position.set(
    fairyHome.x + Math.sin(t * 0.55) * 0.85,
    fairyHome.y + Math.sin(t * 2.1) * 0.22,
    fairyHome.z + Math.cos(t * 0.55) * 0.85);
  const fDist = Math.hypot(player.position.x - fairy.g.position.x, player.position.z - fairy.g.position.z);
  const fairyTarget = fDist < 6
    ? Math.atan2(player.position.x - fairy.g.position.x, player.position.z - fairy.g.position.z)
    : Math.sin(t * 0.55) * 0.8 + 2.6;
  fairy.g.rotation.y = angleLerp(fairy.g.rotation.y, fairyTarget, 1 - Math.pow(0.01, dt));
  const flap = Math.sin(t * 26) * 0.75;
  fairy.wings[0].rotation.y = flap; fairy.wings[1].rotation.y = -flap;
  fairy.wings[2].rotation.y = flap * 0.8; fairy.wings[3].rotation.y = -flap * 0.8;
  fairy.armL.rotation.x = Math.sin(t * 2.1) * 0.25; fairy.armR.rotation.x = -Math.sin(t * 2.1) * 0.25;
  if (Math.random() < dt * 2.2) sparkleBurst(fairy.g.position.x, fairy.g.position.y - 0.6, fairy.g.position.z, 0xffd9ec, 3, 0.25);

  /* rabbit: hops between two flower patches, pauses, ears twitch, nose wiggles */
  rabbitState.t -= dt;
  const rDist = Math.hypot(player.position.x - rabbit.g.position.x, player.position.z - rabbit.g.position.z);
  if (rabbitState.mode === "pause") {
    rabbit.g.position.y = 0;
    rabbit.headG.rotation.x = Math.sin(t * 1.4) * 0.08 + (rDist < 4 ? -0.12 : 0.18); // looks up at girl / nibbles
    if (rDist < 4.5 && !dialogue)
      rabbit.g.rotation.y = angleLerp(rabbit.g.rotation.y,
        Math.atan2(player.position.x - rabbit.g.position.x, player.position.z - rabbit.g.position.z), 1 - Math.pow(0.01, dt));
    if (rabbitState.t <= 0 && rDist > 3.2) {
      rabbitState.mode = "hop"; rabbitState.hop = 0;
      rabbitState.from = rabbit.g.position.clone();
      rabbitState.to = (rabbitState.to === rabbitPatches[0] ? rabbitPatches[1] : rabbitPatches[0]).clone();
      rabbitState.to.x += rand(-1.2, 1.2); rabbitState.to.z += rand(-1.2, 1.2);
    }
  } else {
    rabbitState.hop += dt / 2.6;
    const k = Math.min(rabbitState.hop, 1);
    rabbit.g.position.lerpVectors(rabbitState.from, rabbitState.to, k);
    rabbit.g.position.y = Math.abs(Math.sin(k * Math.PI * 5)) * 0.55;
    rabbit.g.rotation.y = angleLerp(rabbit.g.rotation.y,
      Math.atan2(rabbitState.to.x - rabbitState.from.x, rabbitState.to.z - rabbitState.from.z), 0.2);
    rabbit.headG.rotation.x = -0.1;
    if (k >= 1) { rabbitState.mode = "pause"; rabbitState.t = rand(3.5, 6.5); rabbit.g.position.y = 0; }
  }
  const twitch = (Math.sin(t * 0.9) > 0.96) ? Math.sin(t * 40) * 0.22 : 0;
  rabbit.ears[0].rotation.x = twitch; rabbit.ears[1].rotation.z = 0.16 + twitch * 0.5;
  rabbit.nose.scale.setScalar(1 + Math.sin(t * 11) * 0.14);

  /* poppy: sways, opens wider when talked to */
  poppyOpen = Math.max(0, poppyOpen - dt * 0.12);
  poppy.g.rotation.z = Math.sin(t * 1.3) * 0.05;
  poppy.head.rotation.x = 0.5 - poppyOpen * 0.32;
  poppy.petals.forEach((p, i) => { const s = 1 + poppyOpen * 0.35; p.scale.set(1.25 * s, 0.32, 0.8 * s); });
  const pDist = Math.hypot(player.position.x + 5.2, player.position.z - 6.8);
  if (pDist < 5) poppy.g.rotation.y = angleLerp(poppy.g.rotation.y,
    Math.atan2(player.position.x + 5.2, player.position.z - 6.8), 1 - Math.pow(0.05, dt));

  /* ambient life */
  canopySway.forEach(c => { c.g.rotation.z = Math.sin(t * 0.8 + c.phase) * c.amp; c.g.rotation.x = Math.cos(t * 0.63 + c.phase) * c.amp * 0.7; });
  clouds.forEach((c, i) => { c.position.x += dt * (0.35 + i * 0.05); if (c.position.x > 85) c.position.x = -85; });
  lanternGlows.forEach(l => { if (l.lit) l.mat.emissiveIntensity = 1.25 + Math.sin(t * 7 + l.phase) * 0.22; });
  { // drifting fireflies
    const arr = sparklePts.geometry.attributes.position;
    for (let i = 0; i < sparkleBase.length; i++) {
      const [x, y, z, ph] = sparkleBase[i];
      arr.setXYZ(i, x + Math.sin(t * 0.5 + ph) * 1.1, y + Math.sin(t * 0.9 + ph * 2) * 0.4, z + Math.cos(t * 0.42 + ph) * 1.1);
    }
    arr.needsUpdate = true;
  }
  petalMeshes.forEach((p, i) => { if (p.g.visible) { p.g.rotation.y += dt * 1.6; p.g.position.y = Math.sin(t * 2 + i * 2) * 0.18; } });
  if (fountainDrops.visible) {
    const arr = fountainDrops.geometry.attributes.position;
    for (let i = 0; i < arr.count; i++) {
      let y = arr.getY(i) - dt * 2.6; if (y < 0.92) y = 2.85;
      arr.setY(i, y);
    }
    arr.needsUpdate = true;
    fountainWater.position.y = 0.88 + Math.sin(t * 2.4) * 0.015;
    fountainFlowers.forEach(f => { if (f.g.scale.x < 1.25) f.g.scale.setScalar(Math.min(1.25, f.g.scale.x + dt * 0.55)); });
  }
  if (chestOpening && chestLid.rotation.x > -1.85) chestLid.rotation.x = Math.max(-1.85, chestLid.rotation.x - dt * 3.2);
  // sparkle bursts
  for (let i = bursts.length - 1; i >= 0; i--) {
    const b = bursts[i]; b.life += dt;
    const arr = b.pts.geometry.attributes.position;
    for (let k = 0; k < b.vel.length; k++) {
      b.vel[k][1] -= dt * 1.1;
      arr.setXYZ(k, arr.getX(k) + b.vel[k][0] * dt, arr.getY(k) + b.vel[k][1] * dt, arr.getZ(k) + b.vel[k][2] * dt);
    }
    arr.needsUpdate = true;
    b.pts.material.opacity = Math.max(0, 1 - b.life / b.ttl);
    if (b.life >= b.ttl) { scene.remove(b.pts); b.pts.geometry.dispose(); bursts.splice(i, 1); }
  }

  promptTimer -= dt;
  if (promptTimer <= 0) { promptTimer = 0.15; updatePrompt(); }
  positionBubble();
  if (saveTimer > 0) { saveTimer -= dt; if (saveTimer <= 0 && S.started && !openingActive) saveNow(); }
  autosaveTimer += dt;
  if (autosaveTimer > 6) { autosaveTimer = 0; if (S.started && !openingActive) saveNow(); }

  renderer.render(scene, camera);
}
refreshHud(); refreshSoundBtn();
animate();
boot("ready");
// Verification / debug handle (headless checks, playtest)
window.__lastBell = {
  get state() { return S; }, player, camera, scene, renderer,
  teleport(x, z, yaw) { player.position.set(x, 0, z); if (yaw !== undefined) camYaw = yaw; },
  setCamYaw(v) { camYaw = v; }, get camYaw() { return camYaw; },
  interact(id) { const it = interactables.find(i => i.id === id); if (it) it.act(); return !!it; },
  collectPetal: i => collectPetal(petalMeshes[i]),
  nextDialogue: () => $("bubbleNext").click(),
  choose: i => document.querySelectorAll("#bubbleChoices button")[i]?.click(),
  dialogueText: () => dialogue ? $("bubbleName").textContent + ": " + $("bubbleText").textContent : null,
  saveNow, version: "lb00003", get openingPhase() { return openingPhase; }, tapBook: tapGlowingBook,
};
