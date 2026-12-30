// The Last Bell of the Listening Kingdom — the long way to Aurelia (lb00007).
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

/* ---- lb00006 pure logic: camera-facing, movement latch, water, signs ----
   Kept dependency-free so the harness can extract and assert it directly. */
function angleDiff(a, b) { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; }
// Camera yaw that puts the camera behind a world heading (wx,wz): the view
// then faces where she walks. Eased, shortest arc, rate-capped — no snap,
// no bounce (lb00005 stable horizon preserved; yaw only).
function easeYawBehind(camYaw, wx, wz, dt) {
  const target = Math.atan2(-wx, -wz);
  const diff = angleDiff(camYaw, target);
  const step = clamp(diff * (1 - Math.exp(-dt * 1.7)), -1.15 * dt, 1.15 * dt);
  return camYaw + step;
}
// Movement heading latch: input direction is read against the camera facing
// when the input starts (W = away from camera), then held in world space
// while the same input is held — so the camera easing behind her does not
// curve her path or spin. A deliberate direction change (>28°) re-latches
// against the then-current camera facing.
function resolveMoveHeading(ix, iz, camYaw, latch) {
  const mag = Math.hypot(ix, iz);
  if (mag <= 0.12) { latch.active = false; return null; }
  const ux = ix / mag, uz = iz / mag;
  if (latch.active && ux * latch.ux + uz * latch.uz > 0.883) return latch;
  const fwdX = -Math.sin(camYaw), fwdZ = -Math.cos(camYaw);
  const rightX = Math.cos(camYaw), rightZ = -Math.sin(camYaw);
  latch.wx = rightX * ux + fwdX * (-uz);
  latch.wz = rightZ * ux + fwdZ * (-uz);
  const m = Math.hypot(latch.wx, latch.wz) || 1;
  latch.wx /= m; latch.wz /= m;
  latch.ux = ux; latch.uz = uz; latch.active = true;
  return latch;
}
// Water: no walking ON water. Shallow = wade (slowed), deep = swim (body
// lowered, slower), never drown, always crossable. Ellipse depth profile.
const WATER_BODIES = [
  { id: "village-pond", x: -16, z: -20, rx: 5.2, rz: 5.2, maxDepth: 1.5, surfaceY: 0.04 },
  { id: "mirror-pond", x: -16, z: -85, rx: 9.5, rz: 6.84, maxDepth: 1.7, surfaceY: 0.04 },
  { id: "grove-pond", x: -13.5, z: -183.5, rx: 4.4, rz: 3.17, maxDepth: 1.35, surfaceY: 0.05 },
  { id: "fountain", x: 0, z: 0, rx: 2.85, rz: 2.85, maxDepth: 0.3, surfaceY: 0.88, flatFloorY: 0.6 },
];
function waterAt(x, z, fountainRepaired) {
  let best = null;
  for (const b of WATER_BODIES) {
    const d = Math.hypot((x - b.x) / b.rx, (z - b.z) / b.rz);
    if (d >= 1) continue;
    const maxD = b.id === "fountain" && !fountainRepaired ? 0 : b.maxDepth;
    const depth = b.flatFloorY !== undefined ? maxD : maxD * Math.pow(1 - d * d, 0.65);
    if (!best || depth > best.depth) best = { id: b.id, depth, surfaceY: b.surfaceY, flatFloorY: b.flatFloorY };
  }
  if (!best) return { id: null, depth: 0, state: "dry", targetY: 0, surfaceY: 0, speedFactor: 1 };
  const state = best.depth <= 0.03 ? "dry" : best.depth < 0.9 ? "wade" : "swim";
  const targetY = best.flatFloorY !== undefined ? best.flatFloorY
    : Math.max(best.surfaceY - best.depth, best.surfaceY - 1.18);
  const speedFactor = state === "dry" ? 1 : state === "wade" ? 0.72 - 0.2 * Math.min(best.depth / 0.9, 1) : 0.48;
  return { ...best, state, targetY, speedFactor };
}
// Sign text layout: measure, wrap, shrink — full text always fits the board.
function layoutSignText(text, measure, fontPx = 54, maxLineW = 880) {
  let px = fontPx;
  const wrap = () => {
    const lines = []; let line = "";
    for (const word of text.split(" ")) {
      const trial = line ? line + " " + word : word;
      if (measure(trial, px) <= maxLineW || !line) line = trial;
      else { lines.push(line); line = word; }
    }
    if (line) lines.push(line);
    return lines;
  };
  let lines = wrap();
  while (lines.some(l => measure(l, px) > maxLineW) && px > 26) { px -= 4; lines = wrap(); }
  const maxW = Math.max(...lines.map(l => measure(l, px)));
  return { lines, fontPx: px, maxLineW: maxW, canvasW: Math.ceil(maxW + 72),
    canvasH: Math.ceil(lines.length * px * 1.28 + 48), fits: maxW <= maxLineW };
}
// Chest rewards: pure application so the harness can assert every chest pays.
function applyChestReward(inventory, reward) {
  const parts = [];
  const icons = { gold: "🪙 gold", gems: "💎 gems", honeyCake: "🍰 honey cake", lanternOil: "🏮 lantern oil", starlightJar: "🏺 starlight jar" };
  for (const [k, v] of Object.entries(reward)) {
    inventory[k] = (inventory[k] || 0) + v;
    parts.push(`+${v} ${icons[k] || k}`);
  }
  return parts.join(" · ");
}
/* ---- end lb00006 pure logic ---- */
/* lb00007: opening watchdog — wall-clock, independent of rAF/audio/events.
   Returns the forced next step when a phase overstays, else null. The name
   phase is never auto-skipped (she names herself); it only re-prompts. */
function openingWatchdogAction(phase, elapsedMs) {
  const limits = { enter: 20000, browseWalk: 15000, browse: 9000, glow: 45000,
    pickup: 6000, open: 6000, name: 15000 };
  if (!(phase in limits) || elapsedMs < limits[phase]) return null;
  return { enter: "browse", browseWalk: "browse", browse: "glow", glow: "pickup",
    pickup: "open", open: "name", name: "reprompt" }[phase];
}

/* ---------------- State & save ---------------- */
const saveSystem = new SaveSystem({ key: "last-bell-save" });
const freshState = () => ({
  name: "", started: false,
  pos: [0, 14], facing: Math.PI, camYaw: 0,
  questStep: 0, // 0 not started,1 ask flower+tree,2 gather petals,3 return to fountain,4 done
  talked: {}, clues: { flower: false, tree: false },
  petalsCollected: [], fountainRepaired: false, chestOpened: false,
  inventory: { gems: 0, gold: 0, moonpetal: 0, honeyCake: 0, starlightJar: 0, bracelet: 0,
    magicGlasses: 0, dewdrop: 0, clover: 0, apple: 0, songBubble: 0, lostPage: 0, meadowMap: 0,
    lanternOil: 0, carrot: 0, seeds: 0 },
  storyPages: [],
  // Aurelia arc: 0 locked,1 ask around/help/clues/journey,2 deep forest,
  // 3 talk Aurelia,4 bracelet/Mend (legacy),5 mend 3,6 return,7 done.
  // She is NOT the next step after the intro (Akito, Dec 30): she is learned
  // of gradually, the quest is earned by helping, the forest is far away and
  // hidden, and the grove inside it is hard to find. See S.journey.
  aureliaStep: 0, aureliaClues: { luma: false, poppy: false, oak: false, biscuit: false },
  groveFound: false, bracelet: false, transformed: false, mendUnlocked: false,
  mended: [],
  journey: {
    heard: { luma: false, poppy: false, oak: false, biscuit: false, door: false, owl: false },
    helps: { lanterns: false, cousins: false, clovers: false, frog: false, hedgehog: false, owl: false },
    lanternsLit: [], dewdrops: [], cousinsWatered: [], cloversFound: [],
    bubbles: [], apples: [], pagesFound: [], interiorVisited: false,
    questKnown: false, glasses: false, forestFound: false, runes: 0,
    areas: {}, chests: {}, lore: {}, migratedNote: false,
  },
});
let S = Object.assign(freshState(), saveSystem.load() || {});
S.inventory = Object.assign(freshState().inventory, S.inventory);
S.clues = Object.assign({ flower: false, tree: false }, S.clues);
S.aureliaClues = Object.assign({ luma: false, poppy: false, oak: false, biscuit: false }, S.aureliaClues);
if (!Array.isArray(S.mended)) S.mended = [];
if (!Array.isArray(S.storyPages)) S.storyPages = [];
if (S.fountainRepaired && !S.aureliaStep) S.aureliaStep = 1; // lb00003 save migration
/* lb00005 migration: Aurelia/grove moved far south and are not reachable in
   this slice (Akito: build the world one piece at a time; she is a later
   piece). Nobody loses anything earned: bracelet/transform/mends are kept.
   Anyone saved deep in the old forest is brought back to the village. */
{
  const fresh = freshState().journey;
  S.journey = Object.assign(fresh, S.journey || {});
  S.journey.heard = Object.assign(fresh.heard, S.journey.heard);
  S.journey.helps = Object.assign(fresh.helps, S.journey.helps);
  for (const k of ["lanternsLit", "dewdrops", "cousinsWatered", "cloversFound", "bubbles", "apples", "pagesFound"])
    if (!Array.isArray(S.journey[k])) S.journey[k] = [];
  for (const k of ["areas", "chests", "lore"]) if (!S.journey[k] || typeof S.journey[k] !== "object") S.journey[k] = {};
  if (S.aureliaStep >= 2 || S.groveFound || S.bracelet) {
    // they already heard the name in lb00004 — keep that knowledge, no objective
    S.journey.questKnown = true;
    Object.keys(S.journey.heard).forEach(k => S.journey.heard[k] = true);
  }
  if (Array.isArray(S.pos) && S.pos[1] < -40 && S.pos[0] < 60) {
    S.pos = [0, 14]; S.journey.migratedNote = true;
  }
}
S.act2 = Object.assign({ wickJoined: false, m3: 0, houses: [], m4: 0, invites: {}, marketOpen: false,
  hideSeekDay: "", wickHintQuest: "", wickHintTier: 0, meadowSeen: false }, S.act2 || {});
if (!Array.isArray(S.act2.houses)) S.act2.houses = [];
if (S.fountainRepaired) S.act2.wickJoined = true; // Wick retro-fit (bible 12.7)
let saveTimer = 0;
function saveNow() { S.pos = [player.position.x, player.position.z]; S.facing = player.rotation.y; S.camYaw = camYaw; saveSystem.save(S); }
function markDirty() { saveTimer = Math.min(saveTimer || 1.2, 1.2); }

/* ---------------- Audio (procedural Web Audio) ---------------- */
const AudioMagic = {
  ctx: null, master: null, on: false, timers: [],
  enable() {
    try {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.master = this.ctx.createGain(); this.master.gain.value = 0.0;
      this.master.connect(this.ctx.destination);
      this.startPad(); this.scheduleChimes(); this.scheduleBirds();
    }
    const r = this.ctx.resume(); if (r && r.catch) r.catch(() => {});
    this.on = true;
    this.master.gain.linearRampToValueAtTime(0.5, this.ctx.currentTime + 0.8);
    return true;
    } catch { this.on = false; return false; } // audio must never block the story (lb00007)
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
  groveSwell() {
    if (!this.on) return; const t = this.ctx.currentTime;
    [392, 523.3, 659.3, 784, 987.8, 1174.7].forEach((f, i) => this.tone(f, t + i * 0.28, 3.4, 0.075, "triangle"));
    [1568, 1975, 2349].forEach((f, i) => this.tone(f, t + 1.15 + i * 0.22, 2.2, 0.045));
  },
  mendChime() {
    if (!this.on) return; const t = this.ctx.currentTime;
    [659.3, 880, 1174.7, 1568].forEach((f, i) => this.tone(f, t + i * 0.14, 1.8, 0.07, "triangle"));
  },
  transformSwell() {
    if (!this.on) return; const t = this.ctx.currentTime;
    [523.3, 659.3, 784, 1046.5, 1318.5, 1568, 2093].forEach((f, i) => this.tone(f, t + i * 0.17, 2.8, 0.075, "triangle"));
    [659.3, 1318.5].forEach(f => this.tone(f, t + 1.15, 3.4, 0.07));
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
scene.add(sun); scene.add(sun.target);

const mat = (color, opts = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, ...opts });
function mesh(geo, material, x = 0, y = 0, z = 0, cast = true, recv = false) {
  const m = new THREE.Mesh(geo, material); m.position.set(x, y, z);
  m.castShadow = cast; m.receiveShadow = recv; return m;
}
const colliders = []; // {x,z,r,gate?} — gate colliders only block while gateClosed()
const addCollider = (x, z, r, gate = null) => {
  const c = { x: x + (buildOffset ? buildOffset.x : 0), z: z + (buildOffset ? buildOffset.z : 0), r, gate };
  colliders.push(c); return c;
};
/* Signs (lb00006): board is sized from measured, wrapped text — the full
   text always fits, never truncated. Every sign is registered for audit. */
const SIGNS = [];
function makeSignBoard(id, text, { boardH = 0.9, maxBoardW = 4.8, fontPx = 54,
    bg = "#5a4230", fg = "#fff7e0", border = "#f2c14e" } = {}) {
  const measure = (s, px) => {
    const c = makeSignBoard._ctx || (makeSignBoard._ctx = document.createElement("canvas").getContext("2d"));
    c.font = `700 ${px}px Georgia, serif`;
    return c.measureText(s).width;
  };
  const layout = layoutSignText(text, measure, fontPx);
  const cv = document.createElement("canvas"); cv.width = layout.canvasW; cv.height = layout.canvasH;
  const c = cv.getContext("2d");
  c.fillStyle = bg; c.fillRect(0, 0, cv.width, cv.height);
  c.strokeStyle = border; c.lineWidth = 7; c.strokeRect(12, 12, cv.width - 24, cv.height - 24);
  c.fillStyle = fg; c.font = `700 ${layout.fontPx}px Georgia, serif`;
  c.textAlign = "center"; c.textBaseline = "middle";
  layout.lines.forEach((line, i) => {
    const y = cv.height / 2 + (i - (layout.lines.length - 1) / 2) * layout.fontPx * 1.28;
    c.fillText(line, cv.width / 2, y);
  });
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const aspect = layout.canvasW / layout.canvasH;
  const boardW = clamp(boardH * aspect, 1.2, maxBoardW);
  const actualH = boardW / aspect;
  SIGNS.push({ id, text, ...layout, boardW, boardH: actualH });
  return mesh(new THREE.BoxGeometry(boardW, actualH, 0.1),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 }), 0, 0, 0, false);
}
/* World-building offset: the Thick Forest + grove were authored around
   z=-35..-95 (lb00004). In lb00005 they are built far south (offset applied
   to every scene.add + collider while active) — kept, beautiful, and not
   reachable in this slice. The journey lands are built in between. */
let buildOffset = null;
{
  const rawAdd = scene.add.bind(scene);
  scene.add = (...objs) => {
    if (buildOffset) objs.forEach(o => { if (o && o.position) { o.position.x += buildOffset.x; o.position.z += buildOffset.z; } });
    return rawAdd(...objs);
  };
}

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
    const arc = mesh(new THREE.TorusGeometry(34 - i * 1.15, 0.55, 8, 48, Math.PI),
      new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.38 }), -18, 0, -72, false);
    scene.add(arc);
  });
}
// Trees: bent tapered trunk + branches reaching into joined canopy blobs
const canopySway = [];
function makeTree(x, z, scale = 1, hueShift = 0, big = false, simple = false, opts = {}) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.scale.setScalar(scale);
  const bark = mat(opts.faded ? 0x8b8d90 : 0x8a6248), barkDark = mat(opts.faded ? 0x74777c : 0x75513c);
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
  const greens = opts.faded ? [0x8fa39a, 0x9aa8a0, 0x7f948c, 0xa8b3a6, 0x93a69b] : opts.deep ? [0x2f7d4f, 0x3f9c57, 0x2a6e4a, 0x57b86b, 0x478f5e] : [0x4fae5f, 0x63c273, 0x3f9c57, 0x7ed491, 0x57b86b];
  const blobs = opts.faded ? 5 : simple ? 4 : big ? 9 : 7;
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
  const entry = { mat: glowMat, bulb, phase: rand(0, 6.28), lit };
  lanternGlows.push(entry);
  g.userData.glow = entry;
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
makeLantern(-4.8, -13); makeLantern(-8, 14.5);
// three dark lanterns Luma will ask about (help chain: relight them)
const darkLanterns = [[8.5, -17.5], [16.5, -24], [-18.5, -21]].map(([x, z], i) => {
  const g = makeLantern(x, z, false);
  return { g, x, z, i, glow: g.userData.glow };
});
const treeSpots = [
  [-9.5, 17.5, 1.1], [10.5, 19, 1.25], [-17, 2, 1.3], [18, 1, 1.15], [-9, -17, 1.35],
  [12, -20, 1.2], [-18, -15, 1.45], [19, -18, 1.4], [-4, -25, 1.3], [10, -28, 1.5],
  [-14, -26, 1.25], [-8.5, -34, 1.55], [-22, 10, 1.4], [23, 12, 1.3], [-24, -4, 1.5],
  [24, -6, 1.45], [6, 22, 1.2], [-8, 23, 1.3],
];
treeSpots.forEach(([x, z, s], i) => makeTree(x, z, s, (i % 5 - 2) * 0.012));
// boundary ring of trees + hedge blobs so the world feels enclosed, not empty
for (let i = 0; i < 30; i++) {
  const a = (i / 30) * Math.PI * 2 + rand(-0.05, 0.05), r = WORLD_R + rand(1.5, 4);
  const bx = Math.cos(a) * r, bz = Math.sin(a) * r;
  if (bz < -WORLD_R + 4 && Math.abs(bx) < 10) continue; // opening: old road south to Rainbow Meadows
  makeTree(bx, bz, rand(1.5, 2.1), rand(-0.02, 0.02), false, true);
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
  // no collider: village pond is wade/swim water (WATER_BODIES)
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
  addCollider(0, 0, 0.95); // centre column only — basin is wadeable water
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
  // mystic cape: layered, flowing, joined at the shoulders (hidden until transformation)
  const capeM = mat(0x5a3a9c, { side: THREE.DoubleSide, transparent: true, opacity: 0.96 });
  const cape = new THREE.Group(); cape.position.set(0, 1.72, -0.3); cape.visible = false; g.add(cape);
  const capePts = [];
  for (let i = 0; i <= 10; i++) { const t = i / 10; capePts.push(new THREE.Vector2(0.34 + t * 0.52, -t * 1.42)); }
  const capeMesh = mesh(new THREE.LatheGeometry(capePts, 24, Math.PI * 0.72, Math.PI * 1.56), capeM, 0, 0, 0);
  capeMesh.scale.set(1, 1, 0.72); cape.add(capeMesh);
  const capeTrim = mesh(new THREE.TorusGeometry(0.82, 0.045, 8, 28, Math.PI * 1.35),
    mat(0xf2c14e, { metalness: 0.45, roughness: 0.35 }), 0, -1.4, 0, false);
  capeTrim.rotation.set(Math.PI / 2, 0, Math.PI * 0.82); capeTrim.scale.set(1, 0.72, 1); cape.add(capeTrim);
  [-1, 1].forEach(s => cape.add(mesh(new THREE.SphereGeometry(0.13, 12, 10),
    mat(0xf2c14e, { metalness: 0.55, roughness: 0.3 }), s * 0.34, 0.02, 0.12, false)));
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
  const bowM = mat(0xff8fa3);
  const bow = new THREE.Group(); bow.position.set(0.18, 0.5, -0.16); headG.add(bow);
  [-1, 1].forEach(s => { const w = mesh(new THREE.SphereGeometry(0.11, 12, 8), bowM, s * 0.11, 0, 0); w.scale.set(1.4, 0.7, 0.5); w.rotation.z = s * 0.5; bow.add(w); });
  // mystic circlet (hidden until Aurelia's transformation)
  const circlet = new THREE.Group(); circlet.position.set(0, 0.24, 0.02); circlet.rotation.x = 0.32; circlet.visible = false; headG.add(circlet);
  const circletBand = mesh(new THREE.TorusGeometry(0.37, 0.035, 10, 32), mat(0xf2c14e, { metalness: 0.6, roughness: 0.28 }), 0, 0, 0, false);
  circletBand.rotation.x = Math.PI / 2; circlet.add(circletBand);
  const circletGem = mesh(new THREE.OctahedronGeometry(0.11),
    mat(0x9be7ff, { emissive: 0x4ab8e8, emissiveIntensity: 1.5, roughness: 0.2 }), 0, -0.04, 0.38, false);
  circletGem.scale.y = 1.45; circlet.add(circletGem);
  // arms pivoted at shoulders, legs pivoted at hips
  const mkArm = s => {
    const pivot = new THREE.Group(); pivot.position.set(s * 0.36, 1.66, 0); g.add(pivot);
    const sleeve = mesh(new THREE.SphereGeometry(0.16, 14, 10), dressM, s * 0.05, -0.05, 0); pivot.add(sleeve);
    pivot.add(mesh(new THREE.CapsuleGeometry(0.095, 0.42, 6, 12), skin, s * 0.08, -0.38, 0));
    pivot.add(mesh(new THREE.SphereGeometry(0.1, 12, 10), skin, s * 0.09, -0.68, 0));
    pivot.rotation.z = s * 0.16; return pivot;
  };
  const armL = mkArm(-1), armR = mkArm(1);
  // Aurelia's bracelet on her right wrist (hidden until given)
  const bracelet = new THREE.Group(); bracelet.position.set(0.085, -0.58, 0); bracelet.visible = false; armR.add(bracelet);
  const braceletBand = mesh(new THREE.TorusGeometry(0.14, 0.04, 10, 24),
    mat(0xf2c14e, { metalness: 0.65, roughness: 0.25, emissive: 0xcc8a1d, emissiveIntensity: 0.35 }), 0, 0, 0, false);
  braceletBand.rotation.x = Math.PI / 2; bracelet.add(braceletBand);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const gem = mesh(new THREE.OctahedronGeometry(0.055),
      mat([0xff8fa3, 0x9be7ff, 0xc7a6ff, 0xa8ecc0, 0xffd166][i],
        { emissive: [0xe85a7d, 0x4ab8e8, 0x9a6ae8, 0x4ac97d, 0xe8a81d][i], emissiveIntensity: 1.1 }),
      Math.cos(a) * 0.15, 0.015, Math.sin(a) * 0.15, false);
    gem.scale.y = 1.4; bracelet.add(gem);
  }
  const braceletGlow = new THREE.PointLight(0xffd98a, 0, 5.5, 1.8);
  braceletGlow.position.set(0, 0.1, 0); bracelet.add(braceletGlow);
  const mkLeg = s => {
    const pivot = new THREE.Group(); pivot.position.set(s * 0.17, 0.72, 0); g.add(pivot);
    pivot.add(mesh(new THREE.CapsuleGeometry(0.11, 0.4, 6, 12), skin, 0, -0.32, 0));
    const shoe = mesh(new THREE.SphereGeometry(0.14, 14, 10), shoeM, 0, -0.66, 0.06);
    shoe.scale.set(0.9, 0.62, 1.5); pivot.add(shoe);
    return pivot;
  };
  return { g, headG, dress, armL, armR, legL: mkLeg(-1), legR: mkLeg(1),
    dressM, sashM, shoeM, bowM, cape, capeM, circlet, circletGem, bracelet, braceletGlow };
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

/* ---------------- Rainbow Meadows + Mirror Pond edge (lb00005) ----------------
   The next story piece tangent to the entry: Lantern Village life expands
   south into Rainbow Meadows and the Mirror Pond edge. Aurelia is only a
   whisper here — learned late, never an objective. The old road continues
   past a fallen tree into forest patches far away: a promise, not yet a
   place she can reach. Desktop first, iPad second; modeling baseline holds. */
const JOURNEY_PATH = [[0, -34], [6, -48], [-4, -62], [8, -76], [2, -88]];
function journeyPathX(z) {
  for (let i = 0; i < JOURNEY_PATH.length - 1; i++) {
    const [x1, z1] = JOURNEY_PATH[i], [x2, z2] = JOURNEY_PATH[i + 1];
    if (z <= z1 && z >= z2) return x1 + (x2 - x1) * ((z1 - z) / (z1 - z2));
  }
  return 2;
}
const journeyChests = [], loreStones = [];
function makeTreasureChest(x, z, rotY, id) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rotY; scene.add(g);
  const wood = mat(0x9c6644), woodDark = mat(0x7d4f33), gold = mat(0xf2c14e, { metalness: 0.55, roughness: 0.35 });
  g.add(mesh(new THREE.BoxGeometry(1.5, 0.85, 1.0), wood, 0, 0.43, 0, true, true));
  [-0.55, 0.55].forEach(bx => g.add(mesh(new THREE.BoxGeometry(0.16, 0.9, 1.04), woodDark, bx, 0.45, 0)));
  const lid = new THREE.Group(); lid.position.set(0, 0.85, -0.5); g.add(lid);
  const lidMesh = mesh(new THREE.CylinderGeometry(0.52, 0.52, 1.5, 18, 1, false, 0, Math.PI), wood, 0, 0, 0.5);
  lidMesh.rotation.z = Math.PI / 2; lidMesh.rotation.y = Math.PI / 2; lid.add(lidMesh);
  lid.add(mesh(new THREE.BoxGeometry(0.18, 0.14, 1.06), gold, 0, 0.48, 0.5));
  g.add(mesh(new THREE.BoxGeometry(0.34, 0.42, 0.12), gold, 0, 0.72, 0.53));
  g.add(mesh(new THREE.SphereGeometry(0.09, 10, 8), mat(0xe2725b), 0, 0.72, 0.6, false));
  addCollider(x, z, 1.0);
  const entry = { g, lid, x, z, id, opening: false };
  if (S.journey.chests[id]) lid.rotation.x = -1.85;
  journeyChests.push(entry);
  return entry;
}
function makePickup(kind, x, z, i, build) {
  const g = new THREE.Group(); g.position.set(x, 0, z); scene.add(g);
  const glow = mesh(new THREE.SphereGeometry(0.55, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xfff3b0, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false }), 0, 1.0, 0, false);
  g.add(glow); build(g);
  return { g, x, z, i, kind };
}
const dewdropPickups = [[-12, -15.5], [-20.5, -24.5], [-12.5, -27]].map(([x, z], i) =>
  makePickup("dewdrop", x, z, i, g => {
    const drop = mesh(new THREE.SphereGeometry(0.3, 16, 12),
      mat(0x74c0e8, { transparent: true, opacity: 0.9, emissive: 0x2a7aa8, emissiveIntensity: 0.8 }), 0, 1.0, 0, false);
    drop.scale.set(0.8, 1.25, 0.8); g.add(drop);
    g.add(mesh(new THREE.ConeGeometry(0.16, 0.4, 12), mat(0x9be7ff, { emissive: 0x4ab8e8, emissiveIntensity: 0.7 }), 0, 1.45, 0, false));
  }));
const cloverPickups = [[14, 16.5], [-20, 14], [18.5, -15]].map(([x, z], i) =>
  makePickup("clover", x, z, i, g => {
    for (let k = 0; k < 4; k++) {
      const a = k / 4 * Math.PI * 2;
      const leaf = mesh(new THREE.SphereGeometry(0.24, 12, 8),
        mat(0x57b86b, { emissive: 0x2f7d4f, emissiveIntensity: 0.55 }), Math.cos(a) * 0.24, 1.0, Math.sin(a) * 0.24, false);
      leaf.scale.set(1, 0.35, 1); g.add(leaf);
    }
    g.add(mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.7, 7), mat(0x4d9c58), 0, 0.65, 0, false));
  }));
// Poppy's grey cousins, waiting for dewdrops
const cousinFlowers = [[-8.2, 2.8], [-2.4, 9.8], [-9.2, 10.6]].map(([x, z], i) => {
  const f = makeFlower(x, z, 1.25, 0xaab3ad, 0x8b948e);
  return { ...f, x, z, i };
});
function applyCousinVisuals() {
  const cols = [0xc77dff, 0xffd166, 0xff8fa3];
  cousinFlowers.forEach((f, i) => {
    const done = S.journey.cousinsWatered.includes(i);
    f.petals.forEach(p => p.material = mat(done ? cols[i] : 0xaab3ad));
    f.head.children[f.head.children.length - 1].material = mat(done ? 0xffe29a : 0x8b948e);
    f.g.scale.setScalar(done ? 1.5 : 1.25);
  });
}
applyCousinVisuals();
function applyDarkLanterns() {
  darkLanterns.forEach(l => {
    const lit = S.journey.lanternsLit.includes(l.i);
    l.glow.lit = lit;
    l.glow.mat.color.setHex(lit ? 0xffe6a3 : 0xb8bcc4);
    l.glow.mat.emissive.setHex(lit ? 0xffc65c : 0x222222);
    l.glow.mat.emissiveIntensity = lit ? 1.4 : 0;
  });
}
applyDarkLanterns();

let windmillBlades = null;
const bees = [];
{
  // meadow ground, fading from village green to pond-side deep green
  const geo = new THREE.CircleGeometry(58, 64); geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position, colors = [];
  const cA = new THREE.Color(0x7ed491), cB = new THREE.Color(0x57b86b), cC = new THREE.Color(0xa8ecc0), tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) * 0.78, z = pos.getZ(i) - 62;
    const n = 0.5 + 0.5 * Math.sin(x * 0.24 + z * 0.19) * Math.cos(z * 0.21 - x * 0.13);
    tmp.copy(cA).lerp(n > 0.55 ? cC : cB, Math.abs(n - 0.5) * 1.4);
    colors.push(tmp.r, tmp.g, tmp.b);
  }
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  const ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  ground.scale.x = 0.78; ground.position.set(0, -0.045, -62); ground.receiveShadow = true; scene.add(ground);

  // old road south + faint spurs to dead ends (chest / lore / rainbow foot)
  const dummy = new THREE.Object3D(), col = new THREE.Color();
  const roadCurve = new THREE.CatmullRomCurve3(JOURNEY_PATH.map(([x, z]) => new THREE.Vector3(x, 0, z)));
  const spurs = [
    [[6, -54], [15, -56], [23, -58]], [[-2, -64], [-13, -65], [-21, -66]],
    [[4, -82], [-9, -84], [-22, -84]], [[8, -76], [15, -74], [19, -71]],
  ];
  const discCount = 150 + spurs.length * 34;
  const road = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 18), mat(0xe9d8a8, { roughness: 1 }), discCount);
  let di = 0;
  for (let i = 0; i < 150; i++, di++) {
    const p = roadCurve.getPoint(i / 149);
    dummy.position.set(p.x + rand(-0.3, 0.3), 0.018 + i * 0.0002, p.z + rand(-0.3, 0.3));
    dummy.rotation.set(-Math.PI / 2, 0, rand(0, 3)); dummy.scale.set(rand(1.6, 2.1), rand(1.4, 1.9), 1);
    dummy.updateMatrix(); road.setMatrixAt(di, dummy.matrix);
    road.setColorAt(di, col.setHex(i % 6 === 0 ? 0xdcc9a0 : 0xe9d8a8));
  }
  spurs.forEach(pts => {
    const c = new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, 0, z)));
    for (let i = 0; i < 34; i++, di++) {
      const p = c.getPoint(i / 33);
      dummy.position.set(p.x + rand(-0.25, 0.25), 0.016 + i * 0.0002, p.z + rand(-0.25, 0.25));
      dummy.rotation.set(-Math.PI / 2, 0, rand(0, 3)); dummy.scale.setScalar(rand(1.0, 1.4));
      dummy.updateMatrix(); road.setMatrixAt(di, dummy.matrix);
      road.setColorAt(di, col.setHex(0xe2d2ac));
    }
  });
  road.receiveShadow = true; scene.add(road);
  // milestone stones: the road remembers being walked
  [[3.4, -44, "1"], [-7, -58, "2"], [11, -72, "3"], [-1, -85, "4"]].forEach(([x, z]) => {
    const st = mesh(new THREE.CylinderGeometry(0.42, 0.55, 1.15, 9), mat(0xb8c4c0), x, 0.55, z, true, true);
    st.rotation.z = rand(-0.06, 0.06); scene.add(st); addCollider(x, z, 0.55);
    scene.add(mesh(new THREE.SphereGeometry(0.09, 10, 8),
      mat(0xffd166, { emissive: 0xe8b84d, emissiveIntensity: 0.9 }), x, 1.18, z, false));
  });

  // meadow trees + flower drifts + grass (instanced where dense)
  const meadowTrees = [
    [-14, -42, 1.3], [15, -44, 1.45], [-20, -52, 1.6], [21, -52, 1.35], [-13, -58, 1.25],
    [16, -63, 1.55], [-24, -72, 1.7], [25, -80, 1.5], [-8, -74, 1.3], [14, -86, 1.4],
    [-27, -44, 1.8], [28, -64, 1.75], [-29, -82, 1.9], [29, -44, 1.65],
  ];
  meadowTrees.forEach(([x, z, s], i) => makeTree(x, z, s, (i % 5 - 2) * 0.012, i % 4 === 0));
  const grass = new THREE.InstancedMesh(new THREE.ConeGeometry(0.15, 0.6, 6), mat(0xffffff), 650);
  for (let i = 0; i < 650; i++) {
    const x = rand(-31, 31), z = rand(-89, -36);
    dummy.position.set(x, 0.26, z); dummy.rotation.set(rand(-0.18, 0.18), rand(0, 3), rand(-0.18, 0.18));
    dummy.scale.setScalar(rand(0.8, 1.8)); dummy.updateMatrix();
    grass.setMatrixAt(i, dummy.matrix);
    grass.setColorAt(i, col.setHex([0x63c273, 0x8fd694, 0x57b86b, 0xa8ecc0][i % 4]));
  }
  scene.add(grass);
  const fHeads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.18, 12, 8), mat(0xffffff), 320);
  const fStems = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.025, 0.04, 0.62, 6), mat(0x4d9c58), 320);
  const rainbowCols = [0xff8fa3, 0xffb26b, 0xffe066, 0x95d5b2, 0x74c0e8, 0xb197fc, 0xffffff];
  for (let i = 0; i < 320; i++) {
    // drifts banded by x, so the meadow itself is a soft rainbow
    const band = i % 7, x = -27 + band * 9 + rand(-3.6, 3.6), z = rand(-88, -38);
    const s = rand(0.9, 1.7);
    dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(s);
    dummy.position.set(x, 0.31 * s, z); dummy.updateMatrix(); fStems.setMatrixAt(i, dummy.matrix);
    dummy.position.y = 0.66 * s; dummy.scale.set(s, s * 0.55, s); dummy.updateMatrix();
    fHeads.setMatrixAt(i, dummy.matrix);
    fHeads.setColorAt(i, col.setHex(rainbowCols[band]));
  }
  scene.add(fStems, fHeads);
  // bees working the drifts: purposeful little orbits, never aimless
  for (let i = 0; i < 9; i++) {
    const bee = new THREE.Group();
    const body = mesh(new THREE.SphereGeometry(0.16, 14, 10), mat(0xffd166), 0, 0, 0, false);
    body.scale.set(0.9, 0.85, 1.25); bee.add(body);
    [-0.06, 0.07].forEach(dz => {
      const stripe = mesh(new THREE.TorusGeometry(0.145, 0.035, 8, 16), mat(0x4a3826), 0, 0, dz, false);
      bee.add(stripe);
    });
    [-1, 1].forEach(s => {
      const wing = mesh(new THREE.SphereGeometry(0.13, 12, 8),
        new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, roughness: 0.2 }),
        s * 0.16, 0.14, -0.02, false);
      wing.scale.set(1.3, 0.25, 0.7); bee.add(wing);
    });
    scene.add(bee);
    bees.push({ g: bee, cx: rand(-22, 22), cz: rand(-84, -44), r: rand(2.2, 4.2), ph: rand(0, 6.28), sp: rand(0.5, 0.85) });
  }

  // Mirror Pond: still water, lily pads, koi, reeds — the meadow's quiet heart
  const pond = mesh(new THREE.CircleGeometry(9.5, 40),
    mat(0x6ec6e8, { transparent: true, opacity: 0.9, roughness: 0.18, emissive: 0x2a7aa8, emissiveIntensity: 0.25 }),
    -16, 0.04, -85, false, true);
  pond.rotation.x = -Math.PI / 2; pond.scale.set(1, 0.72, 1); scene.add(pond);
  const sand = mesh(new THREE.RingGeometry(9.2, 10.2, 40), mat(0xeadfc0), -16, 0.03, -85, false, true);
  sand.rotation.x = -Math.PI / 2; sand.scale.set(1, 0.72, 1); scene.add(sand);
  for (let i = 0; i < 11; i++) {
    const pad = mesh(new THREE.CircleGeometry(rand(0.45, 0.85), 14), mat(0x4fae5f),
      -16 + rand(-7, 7), 0.08, -85 + rand(-4.6, 4.6), false);
    pad.rotation.x = -Math.PI / 2; scene.add(pad);
    if (i % 3 === 0) scene.add(mesh(new THREE.SphereGeometry(0.16, 10, 8),
      mat(0xffa26b, { emissive: 0xe2725b, emissiveIntensity: 0.55 }),
      -16 + rand(-7.4, 7.4), 0.1, -85 + rand(-4.8, 4.8), false));
  }
  for (let i = 0; i < 16; i++) {
    const a = rand(0, Math.PI * 2);
    const reed = mesh(new THREE.CylinderGeometry(0.03, 0.055, rand(1.1, 1.8), 6), mat(0x5fae6e),
      -16 + Math.cos(a) * 9.7, 0.65, -85 + Math.sin(a) * 7.0);
    reed.rotation.z = rand(-0.14, 0.14); scene.add(reed);
  }
  // no collider: Mirror Pond is wade/swim water (WATER_BODIES)

  // the windmill: flour for the village, sails turning slow and steady
  {
    const wm = new THREE.Group(); wm.position.set(21, 0, -71); wm.rotation.y = -0.5; scene.add(wm);
    const towerPts = [];
    for (let i = 0; i <= 8; i++) { const t = i / 8; towerPts.push(new THREE.Vector2(2.3 - t * 0.85, t * 6.4)); }
    wm.add(mesh(new THREE.LatheGeometry(towerPts, 22), mat(0xfff1d6), 0, 0, 0, true, true));
    wm.add(mesh(new THREE.ConeGeometry(2.15, 2.0, 22), mat(0xe2725b), 0, 7.3, 0));
    wm.add(mesh(new THREE.SphereGeometry(0.26, 12, 10), mat(0xf2c14e), 0, 8.45, 0));
    const door = mesh(new THREE.CylinderGeometry(0.55, 0.55, 1.7, 16), mat(0x9c6644), 0, 0.85, 2.02);
    door.scale.z = 0.32; wm.add(door);
    [[-1.15, 3.4, 1.55, -0.65], [1.15, 3.4, 1.55, 0.65], [0, 5.2, 1.62, 0]].forEach(([wx, wy, wz, ry]) => {
      const win = new THREE.Group(); win.position.set(wx, wy, wz); win.rotation.y = ry; wm.add(win);
      win.add(mesh(new THREE.TorusGeometry(0.4, 0.09, 10, 22), mat(0xffffff)));
      win.add(mesh(new THREE.CircleGeometry(0.4, 22),
        mat(0xffdf8e, { emissive: 0xffb84d, emissiveIntensity: 0.8 }), 0, 0, 0.01, false));
    });
    windmillBlades = new THREE.Group(); windmillBlades.position.set(0, 6.1, 1.95); wm.add(windmillBlades);
    for (let i = 0; i < 4; i++) {
      const arm = new THREE.Group(); arm.rotation.z = i * Math.PI / 2; windmillBlades.add(arm);
      arm.add(mesh(new THREE.CylinderGeometry(0.07, 0.09, 3.6, 8), mat(0x8a6248), 0, 1.8, 0));
      const sail = mesh(new THREE.BoxGeometry(1.05, 2.7, 0.06), mat(0xfff7e0), 0.62, 2.15, 0.05, false);
      arm.add(sail);
      arm.add(mesh(new THREE.BoxGeometry(1.05, 0.14, 0.08), mat(0xe2725b), 0.62, 3.42, 0.05, false));
    }
    windmillBlades.add(mesh(new THREE.SphereGeometry(0.34, 16, 12), mat(0xf2c14e, { metalness: 0.5, roughness: 0.35 }), 0, 0, 0.12));
    addCollider(21, -71, 2.5);
  }

  // boundary: a fallen great tree across the old road + hedge + sign.
  // Beyond it, forest patches in the distance — a promise for a later piece.
  {
    const trunk = mesh(new THREE.CylinderGeometry(0.85, 1.05, 17, 14), mat(0x8a6248), 2, 0.95, -91, true, true);
    trunk.rotation.z = Math.PI / 2; trunk.rotation.y = 0.06; scene.add(trunk);
    for (let i = 0; i < 7; i++) {
      const blob = mesh(new THREE.SphereGeometry(rand(1.1, 1.7), 16, 12),
        mat([0x478f5e, 0x57b86b, 0x3f9c57][i % 3]), -5 + i * 2.4, rand(1.9, 2.7), -91.4 + rand(-0.5, 0.5));
      blob.scale.y = 0.75; scene.add(blob);
    }
    for (let x = -33; x <= 33; x += 3.1) {
      if (Math.abs(x - 2) > 8.5) {
        const hedge = mesh(new THREE.SphereGeometry(rand(1.5, 2.1), 16, 12),
          mat([0x3f9c57, 0x478f5e, 0x35784a][Math.abs(x * 7 | 0) % 3]), x, 1.0, -91.5);
        hedge.scale.y = 0.8; scene.add(hedge);
      }
      addCollider(x, -91.5, 1.7);
    }
    // distant forest patches south of the boundary (seen, not reached)
    for (let i = 0; i < 26; i++) {
      const x = rand(-46, 46), z = rand(-138, -100), s = rand(2.0, 3.1);
      const pine = new THREE.Group(); pine.position.set(x, 0, z); scene.add(pine);
      pine.add(mesh(new THREE.CylinderGeometry(0.22 * s, 0.4 * s, 2.2 * s, 8), mat(0x6b4a36), 0, 1.1 * s, 0, false));
      for (let k = 0; k < 3; k++) {
        const cone = mesh(new THREE.ConeGeometry((1.9 - k * 0.45) * s, 2.6 * s, 12),
          mat([0x2f7d4f, 0x35784a, 0x478f5e][k % 3]), 0, (2.6 + k * 1.5) * s, 0, false);
        pine.add(cone);
      }
    }
    const sign = new THREE.Group(); sign.position.set(7.5, 0, -88.5); sign.rotation.y = 0.35; scene.add(sign);
    sign.add(mesh(new THREE.CylinderGeometry(0.09, 0.13, 2.6, 9), mat(0x6b4a36), 0, 1.3, 0));
    const board = makeSignBoard("old-road", "🌲 The Old Road — not yet, brave reader", { boardH: 1.05, maxBoardW: 4.9 });
    board.position.set(0.2, 2.3, 0); sign.add(board);
    addCollider(7.5, -88.5, 0.4);
  }
  // side hedges so the meadow feels held, not fenced
  for (let z = -38; z >= -90; z -= 6) {
    [-33.5, 33.5].forEach(x => {
      const hedge = mesh(new THREE.SphereGeometry(rand(1.9, 2.6), 16, 12),
        mat([0x478f5e, 0x57b86b, 0x3f9c57][Math.abs(z * 3 | 0) % 3]), x + rand(-0.8, 0.8), 1.1, z + rand(-1.2, 1.2));
      hedge.scale.y = 0.85; scene.add(hedge);
      addCollider(x, z, 2.0);
    });
  }
  makeTreasureChest(24.5, -58, -0.7, "meadowEast");
  makeTreasureChest(-24.5, -83, 0.8, "pondWest");
  // lore stones: small true things the kingdom remembers
  [[-21.5, -65.2, "rainbow", "🌈 The Rainbow's Foot",
    "At the rainbow's foot the grass is always warm. Old Oak says rainbows used to end at a different village every day, just to visit. Visiting, he says, is the whole spell."],
   [17.5, -45.5, "road", "🪨 The Old Road",
    "The old road south was worn smooth by visiting feet — fairies to the windmill, rabbits to the pond, and once, long ago, a white unicorn who walked every region. Nobody remembers her name. Almost nobody."],
   [-9.5, -79.5, "pond", "🪞 The Mirror Pond",
    "The Mirror Pond shows you as the kingdom remembers you: a little braver, a little kinder. Pip the frog polishes it every morning by singing at it."]].forEach(([x, z, id, title, text]) => {
    const st = mesh(new THREE.CylinderGeometry(0.55, 0.75, 1.6, 9), mat(0x9aa8a4), x, 0.78, z, true, true);
    st.rotation.z = rand(-0.05, 0.05); scene.add(st); addCollider(x, z, 0.8);
    scene.add(mesh(new THREE.SphereGeometry(0.1, 10, 8),
      mat(0x9be7ff, { emissive: 0x4ab8e8, emissiveIntensity: 1.1 }), x, 1.45, z + 0.55, false));
    loreStones.push({ x, z, id, title, text });
  });
}
/* ---- Meadow + village denizens (lb00005): hedgehog, frog, owl, shop, interior ---- */
const bubblePickups = [[-9.5, -80.5], [-23, -88], [-5, -72]].map(([x, z], i) =>
  makePickup("bubble", x, z, i, g => {
    const b = mesh(new THREE.SphereGeometry(0.42, 18, 14),
      new THREE.MeshStandardMaterial({ color: 0xbfeaff, transparent: true, opacity: 0.45, roughness: 0.1, emissive: 0x74c0e8, emissiveIntensity: 0.5 }), 0, 1.05, 0, false);
    g.add(b);
    g.add(mesh(new THREE.SphereGeometry(0.11, 10, 8),
      mat(0xffffff, { emissive: 0xffffff, emissiveIntensity: 1.0 }), -0.15, 1.28, 0.3, false));
  }));
const applePickups = [[18, -60], [24.5, -69], [10.5, -78.5], [-13.5, -53]].map(([x, z], i) =>
  makePickup("apple", x, z, i, g => {
    const a = mesh(new THREE.SphereGeometry(0.3, 16, 12), mat(0xe24a5b, { roughness: 0.45 }), 0, 0.95, 0, false);
    a.scale.y = 0.92; g.add(a);
    g.add(mesh(new THREE.CylinderGeometry(0.03, 0.045, 0.3, 7), mat(0x6b4a36), 0, 1.32, 0, false));
    const leaf = mesh(new THREE.SphereGeometry(0.16, 10, 8), mat(0x57b86b), 0.16, 1.4, 0, false);
    leaf.scale.set(1.4, 0.3, 0.7); leaf.rotation.z = 0.5; g.add(leaf);
  }));
const pagePickups = [[-20.2, -63.8], [22.8, -55.8], [-17.5, -39.5]].map(([x, z], i) =>
  makePickup("page", x, z, i, g => {
    const p = mesh(new THREE.BoxGeometry(0.55, 0.72, 0.05), mat(0xfff7e0, { emissive: 0xffe9a8, emissiveIntensity: 0.35 }), 0, 1.05, 0, false);
    p.rotation.set(-0.25, 0.4, 0.08); g.add(p);
    for (let k = 0; k < 3; k++)
      g.add(mesh(new THREE.BoxGeometry(0.38, 0.045, 0.02), mat(0x8a7a5c), 0.02, 1.2 - k * 0.16, 0.05, false));
  }));
function refreshPickups() {
  const show = S.fountainRepaired;
  dewdropPickups.forEach(p => p.g.visible = show && !S.journey.dewdrops.includes(p.i));
  cloverPickups.forEach(p => p.g.visible = show && !S.journey.cloversFound.includes(p.i));
  bubblePickups.forEach(p => p.g.visible = show && !S.journey.bubbles.includes(p.i));
  applePickups.forEach(p => p.g.visible = show && !S.journey.apples.includes(p.i));
  pagePickups.forEach(p => p.g.visible = show && !S.journey.pagesFound.includes(p.i));
}

function makeHedgehog() {
  const g = new THREE.Group();
  const body = mesh(new THREE.SphereGeometry(0.55, 20, 16), mat(0x8a6a4e), 0, 0.48, 0);
  body.scale.set(0.95, 0.82, 1.2); g.add(body);
  for (let i = 0; i < 46; i++) {
    const a = rand(0, Math.PI * 2), e = rand(-0.15, 1.05);
    const spike = mesh(new THREE.ConeGeometry(0.075, 0.42, 7), mat(i % 3 ? 0x6b4a36 : 0xa8845e),
      Math.cos(a) * Math.cos(e) * 0.5, 0.48 + Math.sin(e) * 0.44, Math.sin(a) * Math.cos(e) * 0.62 - 0.08, false);
    spike.rotation.set(Math.sin(a) * 0.9, 0, -Math.cos(a) * 0.9); g.add(spike);
  }
  const face = mesh(new THREE.SphereGeometry(0.34, 18, 14), mat(0xf3d9b8), 0, 0.5, 0.58);
  face.scale.set(0.9, 0.85, 1); g.add(face);
  const snout = mesh(new THREE.ConeGeometry(0.16, 0.42, 12), mat(0xf3d9b8), 0, 0.44, 0.95);
  snout.rotation.x = Math.PI / 2.15; g.add(snout);
  g.add(mesh(new THREE.SphereGeometry(0.07, 10, 8), mat(0x4a2e2e), 0, 0.5, 1.14, false));
  [-1, 1].forEach(s => {
    g.add(mesh(new THREE.SphereGeometry(0.055, 10, 8), mat(0x33241a), s * 0.15, 0.62, 0.84, false));
    const cheek = mesh(new THREE.SphereGeometry(0.09, 10, 8), mat(0xffc2d4), s * 0.24, 0.46, 0.78, false);
    cheek.scale.set(1, 0.7, 0.6); g.add(cheek);
    g.add(mesh(new THREE.SphereGeometry(0.13, 12, 8), mat(0x8a6a4e), s * 0.34, 0.12, 0.42));
    g.add(mesh(new THREE.SphereGeometry(0.13, 12, 8), mat(0x8a6a4e), s * 0.34, 0.12, -0.42));
  });
  // spectacles: Bramble is a scholar of apples
  [-1, 1].forEach(s => {
    const ring = mesh(new THREE.TorusGeometry(0.11, 0.02, 8, 18), mat(0xf2c14e, { metalness: 0.5, roughness: 0.35 }), s * 0.15, 0.62, 0.9, false);
    g.add(ring);
  });
  return { g };
}
const hedgehog = makeHedgehog();
hedgehog.g.position.set(14.5, 0, -65.5); hedgehog.g.rotation.y = -0.6; scene.add(hedgehog.g);
addCollider(14.5, -65.5, 0.8);

function makeFrog() {
  const g = new THREE.Group();
  const skin = mat(0x63c273), belly = mat(0xe8f7d8);
  const body = mesh(new THREE.SphereGeometry(0.52, 20, 16), skin, 0, 0.42, 0);
  body.scale.set(1.05, 0.82, 0.95); g.add(body);
  const bel = mesh(new THREE.SphereGeometry(0.42, 18, 14), belly, 0, 0.36, 0.22, false);
  bel.scale.set(0.85, 0.75, 0.7); g.add(bel);
  [-1, 1].forEach(s => {
    const stalk = mesh(new THREE.SphereGeometry(0.17, 14, 10), skin, s * 0.26, 0.86, 0.22);
    g.add(stalk);
    g.add(mesh(new THREE.SphereGeometry(0.11, 12, 10), mat(0xffffff), s * 0.26, 0.92, 0.32, false));
    g.add(mesh(new THREE.SphereGeometry(0.06, 10, 8), mat(0x263238), s * 0.26, 0.94, 0.41, false));
    const cheek = mesh(new THREE.SphereGeometry(0.1, 10, 8), mat(0xffc2d4), s * 0.42, 0.52, 0.34, false);
    cheek.scale.set(1, 0.7, 0.6); g.add(cheek);
    const thigh = mesh(new THREE.SphereGeometry(0.3, 16, 12), skin, s * 0.55, 0.3, -0.18);
    thigh.scale.set(0.7, 0.85, 1.25); g.add(thigh);
    const foot = mesh(new THREE.SphereGeometry(0.2, 12, 8), skin, s * 0.52, 0.1, 0.38);
    foot.scale.set(1.1, 0.4, 1.5); g.add(foot);
    g.add(mesh(new THREE.CapsuleGeometry(0.07, 0.3, 6, 10), skin, s * 0.3, 0.28, 0.42));
  });
  const mouth = mesh(new THREE.TorusGeometry(0.26, 0.035, 8, 18, Math.PI), mat(0x35784a), 0, 0.58, 0.46, false);
  mouth.rotation.z = Math.PI; mouth.rotation.x = -0.25; g.add(mouth);
  // a tiny crown of pond flowers: Pip is royalty, by acclamation
  for (let i = 0; i < 5; i++) {
    const a = i / 5 * Math.PI * 2;
    g.add(mesh(new THREE.SphereGeometry(0.09, 10, 8), mat([0xff8fa3, 0xffd166, 0xc77dff][i % 3]),
      Math.cos(a) * 0.24, 1.02, Math.sin(a) * 0.24 + 0.05, false));
  }
  return { g };
}
const frog = makeFrog();
frog.g.position.set(-8.2, 0.1, -82.5); frog.g.rotation.y = 0.9; scene.add(frog.g);
{ // Pip's lily throne
  const pad = mesh(new THREE.CircleGeometry(1.15, 20), mat(0x4fae5f), -8.2, 0.07, -82.5, false, true);
  pad.rotation.x = -Math.PI / 2; scene.add(pad);
}
addCollider(-8.2, -82.5, 0.85);

function makeOwl() {
  const g = new THREE.Group();
  const feather = mat(0x9c7a5c), dark = mat(0x75513c), cream = mat(0xfff3e0);
  const body = mesh(new THREE.SphereGeometry(0.58, 22, 18), feather, 0, 0.72, 0);
  body.scale.set(0.95, 1.18, 0.9); g.add(body);
  const bel = mesh(new THREE.SphereGeometry(0.46, 18, 14), cream, 0, 0.62, 0.3, false);
  bel.scale.set(0.85, 1.1, 0.65); g.add(bel);
  for (let i = 0; i < 7; i++)
    g.add(mesh(new THREE.SphereGeometry(0.07, 8, 6), dark, rand(-0.24, 0.24), rand(0.3, 0.95), 0.52, false));
  const headG = new THREE.Group(); headG.position.set(0, 1.52, 0.05); g.add(headG);
  const head = mesh(new THREE.SphereGeometry(0.5, 22, 18), feather, 0, 0, 0);
  head.scale.set(1.05, 0.92, 0.92); headG.add(head);
  [-1, 1].forEach(s => {
    const disc = mesh(new THREE.CircleGeometry(0.27, 20), cream, s * 0.22, 0.05, 0.42, false);
    headG.add(disc);
    headG.add(mesh(new THREE.SphereGeometry(0.11, 14, 10), mat(0x3a2a1e), s * 0.22, 0.06, 0.47, false));
    headG.add(mesh(new THREE.SphereGeometry(0.04, 8, 6),
      mat(0xffffff, { emissive: 0xffffff, emissiveIntensity: 1.1 }), s * 0.25, 0.12, 0.55, false));
    const tuft = mesh(new THREE.ConeGeometry(0.11, 0.42, 10), dark, s * 0.34, 0.5, -0.02);
    tuft.rotation.z = -s * 0.35; headG.add(tuft);
    const wing = mesh(new THREE.SphereGeometry(0.42, 16, 12), dark, s * 0.55, 0.72, -0.05);
    wing.scale.set(0.38, 1.25, 0.85); wing.rotation.z = s * 0.18; g.add(wing);
    g.add(mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.3, 7), mat(0xf2c14e), s * 0.2, 0.02, 0.12));
  });
  const beak = mesh(new THREE.ConeGeometry(0.11, 0.28, 10), mat(0xf2a65a), 0, -0.12, 0.48, false);
  beak.rotation.x = Math.PI / 1.7; headG.add(beak);
  // spectacles + a book under one wing: the Librarian of the Old Road
  [-1, 1].forEach(s => headG.add(mesh(new THREE.TorusGeometry(0.19, 0.025, 8, 20),
    mat(0xf2c14e, { metalness: 0.55, roughness: 0.3 }), s * 0.22, 0.06, 0.5, false)));
  const book = mesh(new THREE.BoxGeometry(0.5, 0.68, 0.14), mat(0x7a4a8c), 0.62, 0.55, 0.25);
  book.rotation.set(0.2, -0.4, 0.15); g.add(book);
  g.add(mesh(new THREE.BoxGeometry(0.44, 0.6, 0.15), mat(0xfff7e0), 0.63, 0.56, 0.26, false));
  return { g, headG };
}
const owl = makeOwl();
{ // perch: a bent branch on a stout post by the pond road
  const post = mesh(new THREE.CylinderGeometry(0.16, 0.24, 2.5, 10), mat(0x8a6248), 12.5, 1.25, -81.5, true, true);
  scene.add(post); addCollider(12.5, -81.5, 0.45);
  const branch = mesh(new THREE.CylinderGeometry(0.11, 0.16, 2.6, 9), mat(0x75513c), 12.5, 2.55, -81.5);
  branch.rotation.z = Math.PI / 2.15; scene.add(branch);
  owl.g.position.set(12.5, 2.62, -81.5); owl.g.rotation.y = -0.35; scene.add(owl.g);
  makeTree(16.5, -84.5, 1.5, 0.01, true);
}

/* ---- Mabel's Market stall (village shop) ---- */
const mabel = makeFairy();
{
  const stall = new THREE.Group(); stall.position.set(12.2, 0, 1.5); stall.rotation.y = -0.95; scene.add(stall);
  const wood = mat(0x9c6644), woodDark = mat(0x7d4f33);
  stall.add(mesh(new THREE.BoxGeometry(3.4, 0.18, 1.5), wood, 0, 1.05, 0, true, true));
  stall.add(mesh(new THREE.BoxGeometry(3.2, 0.85, 1.3), woodDark, 0, 0.55, 0, true, true));
  [[-1.6, -0.65], [1.6, -0.65], [-1.6, 0.65], [1.6, 0.65]].forEach(([x, z]) =>
    stall.add(mesh(new THREE.CylinderGeometry(0.07, 0.09, 2.9, 8), woodDark, x, 1.45, z)));
  for (let i = 0; i < 7; i++) {
    const stripe = mesh(new THREE.BoxGeometry(0.58, 0.07, 2.1),
      mat(i % 2 ? 0xfff7e0 : 0xe2725b), -1.74 + i * 0.58, 3.0, 0, false);
    stripe.rotation.x = 0.32; stall.add(stripe);
  }
  // wares: honey cakes, moonpetal jars, starlight jars, apples
  for (let i = 0; i < 4; i++) {
    const cake = mesh(new THREE.CylinderGeometry(0.24, 0.27, 0.2, 14), mat(0xf2c14e), -1.25 + i * 0.55, 1.25, 0.35, false);
    stall.add(cake);
    stall.add(mesh(new THREE.SphereGeometry(0.09, 10, 8), mat(0xe24a5b), -1.25 + i * 0.55, 1.4, 0.35, false));
  }
  for (let i = 0; i < 3; i++) {
    const jar = mesh(new THREE.CylinderGeometry(0.19, 0.22, 0.5, 12),
      mat(0xfff3b0, { transparent: true, opacity: 0.75, emissive: 0xffd166, emissiveIntensity: 0.55 }), 0.75 + i * 0.5, 1.4, -0.3, false);
    stall.add(jar);
    stall.add(mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.09, 12), woodDark, 0.75 + i * 0.5, 1.69, -0.3, false));
  }
  for (let i = 0; i < 5; i++)
    stall.add(mesh(new THREE.SphereGeometry(0.17, 12, 10), mat(0xe24a5b), 0.6 + (i % 3) * 0.36, 1.3 + Math.floor(i / 3) * 0.28, 0.42, false));
  const board = makeSignBoard("tobin-market", "🧺 Tobin's Market", { boardH: 0.62, maxBoardW: 2.9 });
  board.position.set(0, 2.45, 0.78); stall.add(board);
  addCollider(12.2, 1.5, 1.9);
  mabel.g.position.set(11.2, 2.0, 0.2); mabel.g.rotation.y = 2.2; scene.add(mabel.g);
}

/* ---- Fairy-house interior: Granny Wren's cozy room (enter via the door) ---- */
const INT = { x: 90, z: 20 };
const granny = makeFairy();
{
  const room = new THREE.Group(); room.position.set(INT.x, 0, INT.z); scene.add(room);
  const wood = mat(0x9c6644), woodDark = mat(0x7d4f33), wallM = mat(0xffe8f0);
  for (let i = 0; i < 9; i++)
    room.add(mesh(new THREE.BoxGeometry(15, 0.12, 1.28), mat(i % 2 ? 0xb8845a : 0xa8764e), 0, -0.06, -5.2 + i * 1.3, false, true));
  room.add(mesh(new THREE.BoxGeometry(15, 6.5, 0.4), wallM, 0, 3.25, -5.9, false, true));
  room.add(mesh(new THREE.BoxGeometry(0.4, 6.5, 12), wallM, -7.5, 3.25, 0, false, true));
  room.add(mesh(new THREE.BoxGeometry(0.4, 6.5, 12), wallM, 7.5, 3.25, 0, false, true));
  room.add(mesh(new THREE.BoxGeometry(15, 0.4, 12.4), mat(0xe2725b), 0, 6.6, 0, false));
  // round window with warm light + flower box
  const win = new THREE.Group(); win.position.set(-3.6, 3.7, -5.65); room.add(win);
  win.add(mesh(new THREE.TorusGeometry(1.05, 0.14, 10, 26), mat(0xffffff)));
  win.add(mesh(new THREE.CircleGeometry(1.05, 26),
    mat(0xffdf8e, { emissive: 0xffb84d, emissiveIntensity: 0.95 }), 0, 0, 0.02, false));
  win.add(mesh(new THREE.BoxGeometry(0.09, 2.0, 0.06), mat(0xffffff), 0, 0, 0.05, false));
  win.add(mesh(new THREE.BoxGeometry(2.0, 0.09, 0.06), mat(0xffffff), 0, 0, 0.05, false));
  // fireplace with a gentle fire
  const fp = new THREE.Group(); fp.position.set(4.6, 0, -5.2); room.add(fp);
  fp.add(mesh(new THREE.BoxGeometry(2.6, 3.4, 1.1), mat(0xb8a49a), 0, 1.7, 0, true, true));
  fp.add(mesh(new THREE.BoxGeometry(1.5, 1.5, 0.3), mat(0x4a3226), 0, 0.95, 0.48, false));
  fp.add(mesh(new THREE.BoxGeometry(3.0, 0.22, 1.35), woodDark, 0, 2.15, 0.1));
  [-0.35, 0.3].forEach((dx, i) => {
    const log = mesh(new THREE.CylinderGeometry(0.14, 0.16, 1.0, 9), woodDark, dx, 0.32, 0.62);
    log.rotation.z = Math.PI / 2; log.rotation.y = i * 0.5; fp.add(log);
  });
  const fire = mesh(new THREE.ConeGeometry(0.5, 1.15, 14),
    mat(0xffa26b, { transparent: true, opacity: 0.9, emissive: 0xe2725b, emissiveIntensity: 1.6 }), 0, 0.95, 0.62, false);
  fp.add(fire); room.userData.fire = fire;
  const fireLight = new THREE.PointLight(0xffc98a, 14, 13, 1.8);
  fireLight.position.set(4.6, 1.6, -4.2); room.add(fireLight);
  // table + chairs + teapot + honey cakes
  const table = new THREE.Group(); table.position.set(-1.2, 0, -0.6); room.add(table);
  table.add(mesh(new THREE.CylinderGeometry(1.35, 1.35, 0.14, 22), wood, 0, 1.12, 0, true, true));
  table.add(mesh(new THREE.CylinderGeometry(0.16, 0.3, 1.1, 10), woodDark, 0, 0.55, 0));
  const pot = mesh(new THREE.SphereGeometry(0.34, 16, 12), mat(0x74c0e8), -0.4, 1.45, 0.15);
  pot.scale.y = 0.85; table.add(pot);
  table.add(mesh(new THREE.ConeGeometry(0.1, 0.4, 10), mat(0x74c0e8), -0.78, 1.5, 0.15, false)).children;
  table.children[table.children.length - 1].rotation.z = 1.1;
  [0.45, 0.85].forEach((dx, i) => {
    table.add(mesh(new THREE.CylinderGeometry(0.24, 0.27, 0.2, 14), mat(0xf2c14e), dx, 1.3, -0.3 + i * 0.55, false));
  });
  [[-2.9, -0.6, Math.PI / 2], [0.5, -0.6, -Math.PI / 2]].forEach(([x, z, ry]) => {
    const chair = new THREE.Group(); chair.position.set(x, 0, z); chair.rotation.y = ry; room.add(chair);
    chair.add(mesh(new THREE.BoxGeometry(0.85, 0.12, 0.85), wood, 0, 0.72, 0, true, true));
    chair.add(mesh(new THREE.BoxGeometry(0.85, 1.15, 0.12), wood, 0, 1.35, -0.4));
    [[-0.35, -0.35], [0.35, -0.35], [-0.35, 0.35], [0.35, 0.35]].forEach(([lx, lz]) =>
      chair.add(mesh(new THREE.CylinderGeometry(0.055, 0.07, 0.72, 8), woodDark, lx, 0.36, lz)));
    addCollider(INT.x + x, INT.z + z, 0.55);
  });
  addCollider(INT.x - 1.2, INT.z - 0.6, 1.45);
  // bed with a quilt + pillow, bookshelf full of stories, rug
  const bed = new THREE.Group(); bed.position.set(-5.6, 0, -3.6); room.add(bed);
  bed.add(mesh(new THREE.BoxGeometry(2.2, 0.55, 3.6), woodDark, 0, 0.42, 0, true, true));
  bed.add(mesh(new THREE.BoxGeometry(2.05, 0.34, 3.45), mat(0xfff7e0), 0, 0.85, 0, false, true));
  bed.add(mesh(new THREE.BoxGeometry(2.1, 0.2, 2.3), mat(0xc77dff), 0, 0.98, 0.55, false));
  bed.add(mesh(new THREE.BoxGeometry(2.1, 0.14, 0.7), mat(0xff8fa3), 0, 1.04, -0.35, false));
  const pillow = mesh(new THREE.SphereGeometry(0.55, 16, 12), mat(0xffffff), 0, 1.08, -1.35, false);
  pillow.scale.set(1.35, 0.45, 0.85); bed.add(pillow);
  bed.add(mesh(new THREE.BoxGeometry(2.2, 1.5, 0.18), wood, 0, 1.0, -1.85));
  addCollider(INT.x - 5.6, INT.z - 3.6, 1.7);
  const shelf = new THREE.Group(); shelf.position.set(6.9, 0, 0.8); shelf.rotation.y = -Math.PI / 2; room.add(shelf);
  shelf.add(mesh(new THREE.BoxGeometry(3.6, 4.6, 0.5), woodDark, 0, 2.3, -0.2, true, true));
  const bookCols = [0xe2725b, 0x74c0e8, 0xffd166, 0x95d5b2, 0xc77dff, 0xff8fa3, 0x4a9c8c];
  for (let row = 0; row < 4; row++) {
    shelf.add(mesh(new THREE.BoxGeometry(3.4, 0.12, 0.62), wood, 0, 0.55 + row * 1.08, 0.05));
    let bx = -1.55;
    while (bx < 1.45) {
      const bw = rand(0.16, 0.3), bh = rand(0.62, 0.88);
      shelf.add(mesh(new THREE.BoxGeometry(bw, bh, 0.42),
        mat(bookCols[(bx * 10 + row * 3 | 0) % bookCols.length < 0 ? 0 : Math.abs(bx * 10 + row * 3 | 0) % bookCols.length]),
        bx + bw / 2, 0.61 + row * 1.08 + bh / 2, 0.08, false));
      bx += bw + 0.035;
    }
  }
  addCollider(INT.x + 6.9, INT.z + 0.8, 1.3);
  const rug = mesh(new THREE.CircleGeometry(2.6, 30), mat(0xffd9ec), -0.6, 0.03, 1.6, false, true);
  rug.rotation.x = -Math.PI / 2; rug.scale.set(1.25, 0.85, 1); room.add(rug);
  // exit door on the south wall + a sleeping cat by the fire
  const doorG = new THREE.Group(); doorG.position.set(0, 0, 5.85); room.add(doorG);
  doorG.add(mesh(new THREE.BoxGeometry(15, 6.5, 0.4), wallM, 0, 3.25, 0.35, false, true));
  const doorMesh = mesh(new THREE.CylinderGeometry(0.62, 0.62, 2.1, 16), mat(0x9c6644), 0, 1.05, 0);
  doorMesh.scale.z = 0.3; doorG.add(doorMesh);
  const doorTop = mesh(new THREE.SphereGeometry(0.62, 16, 12), mat(0x9c6644), 0, 2.1, 0);
  doorTop.scale.set(1, 0.8, 0.3); doorG.add(doorTop);
  doorG.add(mesh(new THREE.SphereGeometry(0.09, 10, 8), mat(0xf2c14e), 0.38, 1.1, -0.2, false));
  const cat = new THREE.Group(); cat.position.set(3.4, 0, -3.4); cat.rotation.y = 0.7; room.add(cat);
  const catBody = mesh(new THREE.SphereGeometry(0.5, 18, 14), mat(0xf2a65a), 0, 0.3, 0);
  catBody.scale.set(1.15, 0.62, 0.95); cat.add(catBody);
  cat.add(mesh(new THREE.SphereGeometry(0.32, 16, 12), mat(0xf2a65a), 0.48, 0.38, 0.18));
  [-1, 1].forEach(s => {
    const ear = mesh(new THREE.ConeGeometry(0.11, 0.26, 10), mat(0xf2a65a), 0.48 + s * 0.16, 0.68, 0.18, false);
    ear.rotation.z = -s * 0.25; cat.add(ear);
  });
  const tail = mesh(new THREE.TorusGeometry(0.42, 0.09, 8, 18, Math.PI * 1.2), mat(0xe08a4a), -0.35, 0.22, -0.2, false);
  tail.rotation.x = Math.PI / 2; cat.add(tail);
  room.userData.catBody = catBody;
  granny.g.position.set(INT.x - 2.6, 1.9, INT.z - 2.2); granny.g.rotation.y = 0.8; scene.add(granny.g);
  makeTreasureChest(INT.x + 5.9, INT.z + 4.3, -2.2, "grannyRoom");
}

/* ---------------- The Thick Forest + Aurelia's Grove (far away) ----------------
   KEEP, but far (Akito, Dec 30): Aurelia and the grove are a later piece of
   the world, built one piece at a time. They sit ~180 units south of the
   fountain — miles of land, big forest patches, a hidden grove — and are
   NOT reachable in lb00005: the old road is blocked at the Mirror Pond edge
   and no objective points here. Authored locally around z=-35..-95, built
   with buildOffset so every mesh/collider lands far south. */
const FOREST_OFFSET = { x: -8, z: -100 };
buildOffset = FOREST_OFFSET;
const GROVE_LOCAL = { x: 2, z: -80 }; // authored coords inside the forest block
const GROVE = new THREE.Vector3(2 + FOREST_OFFSET.x, 0, -80 + FOREST_OFFSET.z); // world coords
const FOREST_PATH = [
  [0, -33], [-3.5, -42], [3.5, -51], [-3, -60], [3, -69], [2, -77],
];
function forestPathX(z) {
  for (let i = 0; i < FOREST_PATH.length - 1; i++) {
    const [x1, z1] = FOREST_PATH[i], [x2, z2] = FOREST_PATH[i + 1];
    if (z <= z1 && z >= z2) return x1 + (x2 - x1) * ((z1 - z) / (z1 - z2));
  }
  return 2;
}
let forestFireflies, forestFireflyBase = [];
{
  // forest floor: deep moss greens with faded grey quiet patches
  const geo = new THREE.CircleGeometry(36, 64); geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position, colors = [];
  const cA = new THREE.Color(0x4d9c58), cB = new THREE.Color(0x35784a),
    cC = new THREE.Color(0x6db36e), cGrey = new THREE.Color(0x8b9a90), tmp = new THREE.Color();
  const fadedPatches = [[-13, -48], [12, -58], [-10, -67], [14, -42]];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i) - 62;
    const n = 0.5 + 0.5 * Math.sin(x * 0.3 + z * 0.23) * Math.cos(z * 0.27 - x * 0.14);
    tmp.copy(cA).lerp(n > 0.55 ? cC : cB, Math.abs(n - 0.5) * 1.5);
    for (const [px, pz] of fadedPatches) {
      const d = Math.hypot(x - px, z - pz);
      if (d < 7) tmp.lerp(cGrey, clamp((7 - d) / 7, 0, 1) * 0.75);
    }
    const gd = Math.hypot(x - GROVE_LOCAL.x, z - GROVE_LOCAL.z);
    if (gd < 15) tmp.lerp(new THREE.Color(0x8fd694), clamp((15 - gd) / 15, 0, 1) * 0.65);
    colors.push(tmp.r, tmp.g, tmp.b);
  }
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  const floor = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  floor.position.set(0, -0.015, -62); floor.receiveShadow = true; scene.add(floor);

  // winding mossy-stone path from the village into the grove
  const curve = new THREE.CatmullRomCurve3(FOREST_PATH.map(([x, z]) => new THREE.Vector3(x, 0, z)));
  const pathMesh = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 18), mat(0xdcc9a0, { roughness: 1 }), 121);
  const dummy = new THREE.Object3D(), col = new THREE.Color();
  for (let i = 0; i <= 120; i++) {
    const p = curve.getPoint(i / 120);
    dummy.position.set(p.x + rand(-0.3, 0.3), 0.02 + i * 0.0002, p.z + rand(-0.3, 0.3));
    dummy.rotation.set(-Math.PI / 2, 0, rand(0, 3));
    dummy.scale.set(rand(1.5, 2.0), rand(1.3, 1.8), 1); dummy.updateMatrix();
    pathMesh.setMatrixAt(i, dummy.matrix);
    pathMesh.setColorAt(i, col.setHex(i % 5 === 0 ? 0xcbb98f : 0xe6d7ae));
  }
  pathMesh.receiveShadow = true; scene.add(pathMesh);
  // stepping stones with soft rune-light guiding the way (clue trail made visible)
  for (let i = 1; i <= 7; i++) {
    const p = curve.getPoint(i / 8), side = i % 2 ? 1 : -1;
    const stone = mesh(new THREE.CylinderGeometry(0.55, 0.72, 1.5, 9), mat(0x9aa8a4),
      p.x + side * 2.9, 0.72, p.z, true, true);
    stone.rotation.z = side * 0.07; scene.add(stone); addCollider(stone.position.x, stone.position.z, 0.75);
    for (let k = 0; k < 3; k++)
      scene.add(mesh(new THREE.SphereGeometry(0.075, 10, 8),
        mat(0x9be7ff, { emissive: 0x4ab8e8, emissiveIntensity: 1.3 }),
        stone.position.x - side * 0.42, 0.55 + k * 0.42, stone.position.z + (k - 1) * 0.22, false));
  }

  // dense forest: tall joined-canopy trees flanking the path, some faded
  const treeRows = [
    [-10, -38, 1.7], [10.5, -39, 1.85], [-16, -41, 2.0], [17, -43, 1.9], [-9.5, -46, 1.6],
    [11, -48, 1.75], [-18, -50, 2.15], [19, -52, 2.0], [-11, -54, 1.8], [10, -57, 1.65],
    [-17, -59, 2.1], [18, -61, 1.95], [-10.5, -63, 1.7], [11.5, -65, 1.85], [-18, -68, 2.2],
    [19, -70, 2.05], [-12, -72, 1.8], [13, -74, 1.7], [-22, -45, 2.2], [23, -47, 2.1],
    [-23, -56, 2.25], [24, -58, 2.15], [-22, -66, 2.2], [23, -68, 2.1], [-15, -76, 1.9],
    [16, -78, 1.85], [-25, -74, 2.3], [25, -76, 2.25],
  ];
  treeRows.forEach(([x, z, s], i) => {
    const faded = (i === 4 || i === 9 || i === 13 || i === 20);
    makeTree(x, z, s, (i % 5 - 2) * 0.01, i % 4 === 0, false, { deep: !faded, faded });
  });
  // side boundary: hedge blobs + far trees so the forest feels deep, not fenced
  for (let z = -36; z >= -88; z -= 6.5) {
    [-29, 29].forEach(x => {
      makeTree(x + rand(-1.5, 1.5), z + rand(-1.5, 1.5), rand(2.0, 2.5), rand(-0.015, 0.015), false, true, { deep: true });
    });
  }
  for (let x = -26; x <= 28; x += 6.5)
    makeTree(x + rand(-1.5, 1.5), -95 + rand(-1.5, 1.5), rand(2.1, 2.6), 0, false, true, { deep: true });
  // canopy arches over the path: branches + joined blobs overhead
  [-46, -58, -70].forEach((z, ai) => {
    const px = forestPathX(z);
    for (let i = 0; i < 7; i++) {
      const x = px - 6.6 + i * 2.2, y = 7.6 + Math.sin((i / 6) * Math.PI) * 1.7;
      const blob = mesh(new THREE.SphereGeometry(rand(1.7, 2.3), 18, 14),
        mat([0x2f7d4f, 0x3f9c57, 0x478f5e, 0x35784a][(i + ai) % 4]), x, y, z + rand(-0.7, 0.7));
      blob.scale.y = 0.72; scene.add(blob);
      if (i > 0) {
        const branch = mesh(new THREE.CylinderGeometry(0.11, 0.16, 2.5, 8), mat(0x6b4a36),
          x - 1.1, y - 0.55, z);
        branch.rotation.z = Math.PI / 2.25; scene.add(branch);
      }
    }
  });
  // undergrowth: ferns, forest flowers, mushrooms, rocks (instanced where dense)
  const ferns = new THREE.InstancedMesh(new THREE.ConeGeometry(0.42, 0.9, 7), mat(0xffffff), 280);
  let fi = 0;
  while (fi < 280) {
    const x = rand(-27, 27), z = rand(-90, -35);
    if (Math.abs(x - forestPathX(z)) < 2.7) continue;
    if (Math.hypot(x - GROVE_LOCAL.x, z - GROVE_LOCAL.z) < 6) continue;
    dummy.position.set(x, 0.38, z); dummy.rotation.set(rand(-0.22, 0.22), rand(0, 3), rand(-0.22, 0.22));
    dummy.scale.setScalar(rand(0.8, 1.9)); dummy.updateMatrix();
    ferns.setMatrixAt(fi, dummy.matrix);
    ferns.setColorAt(fi, col.setHex([0x35784a, 0x478f5e, 0x2f7d4f, 0x5da86e][fi % 4]));
    fi++;
  }
  scene.add(ferns);
  const fHeads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.17, 12, 8), mat(0xffffff), 180);
  const fStems = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.025, 0.04, 0.6, 6), mat(0x35784a), 180);
  let hi = 0;
  while (hi < 180) {
    const x = rand(-25, 25), z = rand(-90, -36);
    if (Math.abs(x - forestPathX(z)) < 2.4) continue;
    const inGrove = Math.hypot(x - GROVE_LOCAL.x, z - GROVE_LOCAL.z) < 13;
    const s = rand(0.9, inGrove ? 2.0 : 1.4);
    dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(s);
    dummy.position.set(x, 0.3 * s, z); dummy.updateMatrix(); fStems.setMatrixAt(hi, dummy.matrix);
    dummy.position.y = 0.64 * s; dummy.scale.set(s, s * 0.55, s); dummy.updateMatrix();
    fHeads.setMatrixAt(hi, dummy.matrix);
    fHeads.setColorAt(hi, col.setHex(inGrove
      ? [0xff8fa3, 0xffd166, 0xc7a6ff, 0x9be7ff, 0xffffff][hi % 5]
      : [0x8fa39a, 0xa8b3a6, 0xc7a6ff, 0x9be7ff][hi % 4]));
    hi++;
  }
  scene.add(fStems, fHeads);
  for (let i = 0; i < 26; i++) {
    const x = rand(-24, 24), z = rand(-88, -37);
    if (Math.abs(x - forestPathX(z)) < 2.8) continue;
    const g = new THREE.Group(); g.position.set(x, 0, z); g.scale.setScalar(rand(0.8, 1.9));
    g.add(mesh(new THREE.CylinderGeometry(0.14, 0.2, 0.45, 10), mat(0xfff3e0), 0, 0.22, 0));
    const cap = mesh(new THREE.SphereGeometry(0.46, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2),
      mat(i % 3 ? 0x7a6fc9 : 0x4ab8c9, { emissive: i % 3 ? 0x4a3a8c : 0x1d6a7a, emissiveIntensity: 0.35 }), 0, 0.43, 0);
    cap.scale.y = 0.75; g.add(cap);
    for (let k = 0; k < 4; k++)
      g.add(mesh(new THREE.SphereGeometry(0.06, 8, 6), mat(0xffffff, { emissive: 0xfff3b0, emissiveIntensity: 0.7 }),
        rand(-0.28, 0.28), 0.68, rand(-0.28, 0.28), false));
    scene.add(g);
  }
  for (let i = 0; i < 18; i++) {
    const x = rand(-25, 25), z = rand(-89, -37);
    if (Math.abs(x - forestPathX(z)) < 3) continue;
    const rock = mesh(new THREE.SphereGeometry(rand(0.5, 1.15), 14, 10), mat(0x9aa8a4), x, 0.25, z, true, true);
    rock.scale.set(1.25, 0.62, 1); rock.rotation.y = rand(0, 3); scene.add(rock);
    addCollider(x, z, 0.85);
  }
  // faded quiet patches: closed grey flowers, still and sleepy (not scary)
  fadedPatches.forEach(([px, pz]) => {
    for (let i = 0; i < 5; i++)
      makeFlower(px + rand(-3, 3), pz + rand(-3, 3), rand(0.9, 1.3), 0xaab3ad, 0x8b948e);
  });
  // forest fireflies — denser and slower than the village sparkles
  const N = 240, arr = new Float32Array(N * 3); forestFireflyBase = [];
  for (let i = 0; i < N; i++) {
    const inGrove = i > 150;
    const x = inGrove ? GROVE_LOCAL.x + rand(-12, 12) : rand(-25, 25);
    const z = inGrove ? GROVE_LOCAL.z + rand(-12, 12) : rand(-90, -36);
    forestFireflyBase.push([x, rand(0.5, 3.8), z, rand(0, 6.28)]);
    arr.set([x, forestFireflyBase[i][1], z], i * 3);
  }
  const fg = new THREE.BufferGeometry();
  fg.setAttribute("position", new THREE.BufferAttribute(arr, 3));
  forestFireflies = new THREE.Points(fg, new THREE.PointsMaterial({
    color: 0xd8ffb0, size: 0.2, transparent: true, opacity: 0.9,
    blending: THREE.AdditiveBlending, depthWrite: false }));
  scene.add(forestFireflies);

  /* The hidden grove: clearing, ring of great trees, pond, crystals, rainbow */
  const clearing = mesh(new THREE.CircleGeometry(13.5, 44), mat(0x8fd694, { roughness: 1 }),
    GROVE_LOCAL.x, 0.025, GROVE_LOCAL.z, false, true);
  clearing.rotation.x = -Math.PI / 2; scene.add(clearing);
  const clearingRing = mesh(new THREE.RingGeometry(12.6, 13.5, 44), mat(0xffd9ec),
    GROVE_LOCAL.x, 0.035, GROVE_LOCAL.z, false, true);
  clearingRing.rotation.x = -Math.PI / 2; scene.add(clearingRing);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    if (Math.abs(a - Math.PI / 2) < 0.42) continue; // the way in, from the village
    makeTree(GROVE_LOCAL.x + Math.cos(a) * 15.5, GROVE_LOCAL.z + Math.sin(a) * 15.5,
      rand(1.9, 2.4), rand(-0.01, 0.02), true, false, { deep: true });
  }
  // crescent pond with lily pads + glowing koi dots
  const gPond = mesh(new THREE.CircleGeometry(4.4, 32),
    mat(0x6ec6e8, { transparent: true, opacity: 0.9, roughness: 0.2, emissive: 0x2a7aa8, emissiveIntensity: 0.3 }),
    GROVE_LOCAL.x - 7.5, 0.05, GROVE_LOCAL.z - 3.5, false, true);
  gPond.rotation.x = -Math.PI / 2; gPond.scale.set(1, 0.72, 1); scene.add(gPond);
  for (let i = 0; i < 6; i++) {
    const pad = mesh(new THREE.CircleGeometry(rand(0.35, 0.6), 14), mat(0x4fae5f),
      GROVE_LOCAL.x - 7.5 + rand(-3, 3), 0.09, GROVE_LOCAL.z - 3.5 + rand(-2, 2), false);
    pad.rotation.x = -Math.PI / 2; scene.add(pad);
    scene.add(mesh(new THREE.SphereGeometry(0.14, 10, 8),
      mat(0xffa26b, { emissive: 0xe2725b, emissiveIntensity: 0.6 }),
      GROVE_LOCAL.x - 7.5 + rand(-3.2, 3.2), 0.1, GROVE_LOCAL.z - 3.5 + rand(-2.2, 2.2), false));
  }
  // no collider: grove pond is wade/swim water (WATER_BODIES)
  // crystals catching the light
  [[9.5, -6], [11, -1], [-11.5, 3], [8, 6.5], [-9, -9.5]].forEach(([dx, dz], ci) => {
    const cg = new THREE.Group(); cg.position.set(GROVE_LOCAL.x + dx, 0, GROVE_LOCAL.z + dz); scene.add(cg);
    const cCols = [0xc7a6ff, 0x9be7ff, 0xffb3d9];
    for (let k = 0; k < 4; k++) {
      const cr = mesh(new THREE.OctahedronGeometry(rand(0.32, 0.62)),
        mat(cCols[(ci + k) % 3], { emissive: cCols[(ci + k) % 3], emissiveIntensity: 0.55, roughness: 0.25 }),
        rand(-0.55, 0.55), rand(0.35, 0.8), rand(-0.55, 0.55), false);
      cr.scale.y = rand(1.8, 2.6); cr.rotation.set(rand(-0.25, 0.25), rand(0, 3), rand(-0.25, 0.25));
      cg.add(cr);
    }
    addCollider(GROVE_LOCAL.x + dx, GROVE_LOCAL.z + dz, 0.9);
  });
  // rainbow standing behind the grove
  [0xff8fa3, 0xffb26b, 0xffe066, 0x95d5b2, 0x74c0e8, 0xb197fc].forEach((c, i) => {
    scene.add(mesh(new THREE.TorusGeometry(15 - i * 0.85, 0.42, 8, 48, Math.PI),
      new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.5 }),
      2, 0, -94, false));
  });
  // shafts of golden light through the canopy
  [[-4, -4], [5, -7], [0, 3]].forEach(([dx, dz]) => {
    const shaft = mesh(new THREE.ConeGeometry(2.6, 15, 18, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xfff0c0, transparent: true, opacity: 0.1,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
      GROVE_LOCAL.x + dx, 7.5, GROVE_LOCAL.z + dz, false);
    shaft.rotation.z = 0.16; scene.add(shaft);
  });
  // forest signpost at the village edge
  {
    const sign = new THREE.Group(); sign.position.set(4.6, 0, -36.5); sign.rotation.y = 0.5; scene.add(sign);
    sign.add(mesh(new THREE.CylinderGeometry(0.09, 0.13, 2.6, 9), mat(0x6b4a36), 0, 1.3, 0));
    const board = makeSignBoard("thick-forest", "🌲 The Thick Forest →", { boardH: 0.85, maxBoardW: 3.7 });
    board.position.set(0.35, 2.3, 0); sign.add(board);
    addCollider(4.6, -36.5, 0.4);
  }
}

/* ---- Aurelia, the First Unicorn ---- */
function makeAurelia() {
  const g = new THREE.Group();
  const coatM = mat(0xfff7fb, { transparent: true, opacity: 0.97, emissive: 0xffe9f4, emissiveIntensity: 0.28, roughness: 0.55 });
  const shadeM = mat(0xf3e2f2, { transparent: true, opacity: 0.97, emissive: 0xe8d4f2, emissiveIntensity: 0.22, roughness: 0.6 });
  const goldM = mat(0xf2c14e, { metalness: 0.6, roughness: 0.28, emissive: 0xcc8a1d, emissiveIntensity: 0.4 });
  // body: barrel + chest + rump, all joined smooth forms (front = +Z)
  const body = mesh(new THREE.SphereGeometry(0.92, 28, 20), coatM, 0, 1.72, 0);
  body.scale.set(0.92, 0.94, 1.62); g.add(body);
  const chest = mesh(new THREE.SphereGeometry(0.78, 24, 18), coatM, 0, 1.78, 1.05);
  chest.scale.set(0.9, 1, 1); g.add(chest);
  const rump = mesh(new THREE.SphereGeometry(0.82, 24, 18), coatM, 0, 1.82, -1.05);
  rump.scale.set(0.95, 0.98, 1); g.add(rump);
  const belly = mesh(new THREE.SphereGeometry(0.8, 24, 18), shadeM, 0, 1.45, 0);
  belly.scale.set(0.85, 0.8, 1.45); g.add(belly);
  // curved neck: overlapping tapered segments rising to the head
  const neckPts = [[0, 2.05, 1.35, 0.58], [0, 2.5, 1.72, 0.5], [0, 2.95, 1.98, 0.43], [0, 3.32, 2.14, 0.38]];
  neckPts.forEach(([x, y, z, r]) => {
    const seg = mesh(new THREE.SphereGeometry(r, 22, 16), coatM, x, y, z);
    seg.scale.set(0.88, 1.25, 1.05); seg.rotation.x = 0.5; g.add(seg);
  });
  // head: skull + tapered muzzle + nostrils + gentle eyes + ears + horn
  const headG = new THREE.Group(); headG.position.set(0, 3.52, 2.28); g.add(headG);
  const skull = mesh(new THREE.SphereGeometry(0.42, 24, 18), coatM, 0, 0, 0);
  skull.scale.set(0.85, 1, 1.15); headG.add(skull);
  const muzzle = mesh(new THREE.CylinderGeometry(0.17, 0.3, 0.78, 16), shadeM, 0, -0.2, 0.55);
  muzzle.rotation.x = Math.PI / 2.35; headG.add(muzzle);
  const noseBand = mesh(new THREE.SphereGeometry(0.2, 16, 12), mat(0xffd9ec), 0, -0.34, 0.88, false);
  noseBand.scale.set(1, 0.8, 0.7); headG.add(noseBand);
  [-1, 1].forEach(s => {
    headG.add(mesh(new THREE.SphereGeometry(0.045, 10, 8), mat(0xb45a8c), s * 0.1, -0.32, 1.02, false));
    const eye = mesh(new THREE.SphereGeometry(0.085, 14, 10), mat(0x3a2a4e), s * 0.3, 0.12, 0.3, false);
    eye.scale.set(0.75, 1.15, 0.9); headG.add(eye);
    headG.add(mesh(new THREE.SphereGeometry(0.032, 8, 6), mat(0xffffff, { emissive: 0xffffff, emissiveIntensity: 1.2 }),
      s * 0.33, 0.18, 0.37, false));
    const lash = mesh(new THREE.TorusGeometry(0.1, 0.02, 6, 14, Math.PI), mat(0x8c6aa8), s * 0.3, 0.16, 0.31, false);
    lash.rotation.set(0.3, s * 0.7, 0); headG.add(lash);
    const blush = mesh(new THREE.SphereGeometry(0.1, 12, 8), mat(0xffc2d4), s * 0.33, -0.08, 0.3, false);
    blush.scale.set(0.55, 0.8, 1); headG.add(blush);
    const earPivot = new THREE.Group(); earPivot.position.set(s * 0.24, 0.38, -0.08); headG.add(earPivot);
    const ear = mesh(new THREE.CapsuleGeometry(0.085, 0.3, 6, 12), coatM, 0, 0.2, 0);
    ear.scale.z = 0.55; earPivot.add(ear);
    const innerEar = mesh(new THREE.CapsuleGeometry(0.045, 0.2, 6, 10), mat(0xffb3d9), 0, 0.2, 0.05, false);
    innerEar.scale.z = 0.4; earPivot.add(innerEar);
    earPivot.rotation.z = -s * 0.28; earPivot.userData.side = s;
    headG.userData[s < 0 ? "earL" : "earR"] = earPivot;
  });
  // horn: spiralled gold, glowing tip
  const horn = new THREE.Group(); horn.position.set(0, 0.34, 0.3); horn.rotation.x = 0.62; headG.add(horn);
  const hornCone = mesh(new THREE.ConeGeometry(0.13, 1.15, 16), goldM, 0, 0.55, 0, false); horn.add(hornCone);
  for (let i = 0; i < 5; i++) {
    const ring = mesh(new THREE.TorusGeometry(0.125 - i * 0.021, 0.026, 8, 18),
      mat(0xffe29a, { metalness: 0.55, roughness: 0.3, emissive: 0xe8b84d, emissiveIntensity: 0.65 }),
      0, 0.14 + i * 0.21, 0, false);
    ring.rotation.x = Math.PI / 2; ring.rotation.z = i * 0.7; horn.add(ring);
  }
  const hornTip = mesh(new THREE.SphereGeometry(0.09, 12, 10),
    mat(0xfff3b0, { emissive: 0xffd166, emissiveIntensity: 2.2 }), 0, 1.16, 0, false);
  horn.add(hornTip);
  const hornLight = new THREE.PointLight(0xffd98a, 7, 13, 1.8);
  hornLight.position.set(0, 0.9, 0.3); horn.add(hornLight);
  // mane: flowing layered locks down the neck, pastel rainbow
  const maneCols = [0xffb3d9, 0xc7a6ff, 0x9be7ff, 0xa8ecc0, 0xffe29a, 0xffc2a3];
  const mane = [];
  const maneSpots = [
    [0, 3.95, 1.95, 0.34], [0.1, 3.62, 1.72, 0.42], [-0.08, 3.28, 1.5, 0.48],
    [0.1, 2.92, 1.3, 0.52], [-0.08, 2.55, 1.12, 0.5], [0.06, 2.2, 0.98, 0.44],
  ];
  maneSpots.forEach(([x, y, z, r], i) => {
    const pivot = new THREE.Group(); pivot.position.set(x, y, z); g.add(pivot);
    const lock = mesh(new THREE.SphereGeometry(r, 18, 14),
      mat(maneCols[i % maneCols.length], { transparent: true, opacity: 0.95, emissive: maneCols[i % maneCols.length], emissiveIntensity: 0.18 }),
      0, -r * 0.75, -0.12);
    lock.scale.set(0.62, 1.55, 0.95); lock.rotation.x = 0.35; pivot.add(lock);
    const tip = mesh(new THREE.SphereGeometry(r * 0.55, 14, 10),
      mat(maneCols[(i + 2) % maneCols.length], { transparent: true, opacity: 0.92 }),
      0.05, -r * 2.05, -0.3, false);
    tip.scale.set(0.55, 1.5, 0.8); tip.rotation.x = 0.5; pivot.add(tip);
    mane.push(pivot);
  });
  // forelock between the ears
  const forelock = mesh(new THREE.SphereGeometry(0.3, 16, 12), mat(0xffb3d9), 0, 0.42, 0.12, false);
  forelock.scale.set(0.9, 0.85, 1.1); headG.add(forelock);
  // legs: shoulder/hip + upper + knee + cannon + golden hoof, gentle stance
  const legs = [];
  [[-0.48, 0.95, 0.04], [0.48, 0.95, -0.1], [-0.52, -1.05, -0.06], [0.52, -1.05, 0.12]].forEach(([x, z, lean]) => {
    const leg = new THREE.Group(); leg.position.set(x, 1.55, z); leg.rotation.x = lean; g.add(leg);
    const upper = mesh(new THREE.CapsuleGeometry(0.21, 0.62, 8, 14), coatM, 0, -0.42, 0);
    upper.scale.set(0.9, 1, 1.1); leg.add(upper);
    leg.add(mesh(new THREE.SphereGeometry(0.17, 14, 10), shadeM, 0, -0.82, 0.02));
    leg.add(mesh(new THREE.CapsuleGeometry(0.115, 0.52, 8, 12), coatM, 0, -1.12, 0));
    const fetlock = mesh(new THREE.SphereGeometry(0.14, 12, 10), mat(0xffd9ec), 0, -1.42, -0.03, false);
    fetlock.scale.set(0.9, 1.1, 1); leg.add(fetlock);
    const hoof = mesh(new THREE.CylinderGeometry(0.16, 0.19, 0.2, 14), goldM, 0, -1.52, 0.03, false);
    leg.add(hoof);
    legs.push(leg);
  });
  // tail: flowing layered locks from the rump
  const tail = new THREE.Group(); tail.position.set(0, 2.15, -1.72); g.add(tail);
  for (let i = 0; i < 5; i++) {
    const lock = mesh(new THREE.SphereGeometry(0.34 - i * 0.03, 16, 12),
      mat(maneCols[i % maneCols.length], { transparent: true, opacity: 0.95, emissive: maneCols[i % maneCols.length], emissiveIntensity: 0.15 }),
      Math.sin(i * 1.4) * 0.16, -0.42 - i * 0.4, -0.14 - i * 0.1, false);
    lock.scale.set(0.68, 1.6, 0.9); lock.rotation.x = 0.42; tail.add(lock);
  }
  // ethereal halo + ground ring of light
  const halo = mesh(new THREE.SphereGeometry(2.5, 24, 16),
    new THREE.MeshBasicMaterial({ color: 0xffe9f4, transparent: true, opacity: 0.14,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.BackSide }),
    0, 2.2, 0, false);
  halo.scale.set(1, 0.95, 1.25); g.add(halo);
  const ring = mesh(new THREE.RingGeometry(2.3, 2.65, 40),
    new THREE.MeshBasicMaterial({ color: 0xffd98a, transparent: true, opacity: 0.55,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    0, 0.06, 0, false);
  ring.rotation.x = -Math.PI / 2; g.add(ring);
  const glow = new THREE.PointLight(0xffe2f0, 16, 20, 1.8); glow.position.set(0, 2.6, 0.6); g.add(glow);
  return { g, headG, body, mane, tail, legs, halo, ring, hornLight, hornTip };
}
const aurelia = makeAurelia();
aurelia.g.position.set(2, 0, -84.5); // local; offset lands her at the far grove
scene.add(aurelia.g);
addCollider(2, -84.5, 1.9);

/* ---- Mend targets: three faded places the bracelet can wake ---- */
const mendTargets = [];
{
  // 1. the faded flower arch at the forest entrance
  const arch = new THREE.Group(); arch.position.set(0, 0, -39.5); scene.add(arch);
  const archM = mat(0x8b948e), archFlowers = [];
  [-2.7, 2.7].forEach(x => {
    const post = mesh(new THREE.CylinderGeometry(0.22, 0.32, 3.6, 12), archM, x, 1.8, 0);
    post.rotation.z = x < 0 ? 0.06 : -0.06; arch.add(post);
    arch.add(mesh(new THREE.SphereGeometry(0.42, 14, 10), archM, x, 0.25, 0));
    addCollider(x, -39.5, 0.55);
  });
  const archTop = mesh(new THREE.TorusGeometry(2.7, 0.2, 12, 36, Math.PI), archM, 0, 3.55, 0);
  arch.add(archTop);
  for (let i = 0; i <= 12; i++) {
    const a = (i / 12) * Math.PI;
    const fm = mat(0xaab3ad);
    const f = mesh(new THREE.SphereGeometry(0.3, 14, 10), fm,
      Math.cos(a) * 2.7, 3.55 + Math.sin(a) * 2.7, rand(-0.12, 0.12), false);
    f.scale.set(1.15, 0.85, 0.8); arch.add(f); archFlowers.push(fm);
    const leafM = mat(0x93a69b);
    const leaf = mesh(new THREE.SphereGeometry(0.24, 12, 8), leafM,
      Math.cos(a) * 2.95, 3.45 + Math.sin(a) * 2.95, -0.15, false);
    leaf.scale.set(1.4, 0.35, 0.7); leaf.rotation.z = a; arch.add(leaf); archFlowers.push(leafM);
  }
  mendTargets.push({ id: "arch", name: "the faded flower arch", x: -8, z: -139.5, y: 3.4, r: 4.6,
    apply(done) {
      archM.color.setHex(done ? 0x8a5a3a : 0x8b948e);
      const cols = [0xff8fa3, 0xffd166, 0xc7a6ff, 0xffffff, 0xffa26b];
      archFlowers.forEach((m, i) => m.color.setHex(done
        ? (i % 2 ? 0x57b86b : cols[(i / 2 | 0) % cols.length]) : (i % 2 ? 0x93a69b : 0xaab3ad)));
      arch.scale.setScalar(done ? 1.04 : 1);
    } });

  // 2. the dark lantern deep in the forest
  const lampG = new THREE.Group(); lampG.position.set(-6.8, 0, -54); scene.add(lampG);
  lampG.add(mesh(new THREE.CylinderGeometry(0.09, 0.14, 2.9, 9), mat(0x6b5a4e), 0, 1.45, 0));
  const lampHook = mesh(new THREE.TorusGeometry(0.42, 0.055, 8, 18, Math.PI), mat(0x6b5a4e), 0.4, 2.92, 0);
  lampG.add(lampHook);
  lampG.add(mesh(new THREE.ConeGeometry(0.46, 0.42, 12), mat(0x7a8a94), 0.82, 2.78, 0));
  const lampBulbM = mat(0xb8bcc4, { emissive: 0x222222, emissiveIntensity: 0 });
  const lampBulb = mesh(new THREE.SphereGeometry(0.32, 18, 14), lampBulbM, 0.82, 2.38, 0, false);
  lampBulb.scale.y = 1.25; lampG.add(lampBulb);
  lampG.add(mesh(new THREE.CylinderGeometry(0.34, 0.24, 0.14, 12), mat(0x7a8a94), 0.82, 1.98, 0));
  const lampLight = new THREE.PointLight(0xffc98a, 0, 12, 1.8);
  lampLight.position.set(0.82, 2.4, 0); lampG.add(lampLight);
  addCollider(-6.8, -54, 0.45);
  mendTargets.push({ id: "lantern", name: "the dark forest lantern", x: -14.2, z: -154, y: 2.4, r: 3.6,
    apply(done) {
      lampBulbM.color.setHex(done ? 0xffe6a3 : 0xb8bcc4);
      lampBulbM.emissive.setHex(done ? 0xffc65c : 0x222222);
      lampBulbM.emissiveIntensity = done ? 1.7 : 0;
      lampLight.intensity = done ? 13 : 0;
    } });

  // 3. the sleepy sapling at the grove's edge
  const sap = new THREE.Group(); sap.position.set(-5.5, 0, -75.5); scene.add(sap);
  const sapBarkM = mat(0x8b8d90), sapLeafMats = [], sapFlowerMats = [];
  const sapTrunk = mesh(new THREE.CylinderGeometry(0.16, 0.34, 2.2, 10), sapBarkM, 0, 1.1, 0);
  sapTrunk.rotation.z = 0.09; sap.add(sapTrunk);
  [[0, 2.75, 0, 1.05], [-0.75, 2.35, 0.2, 0.72], [0.78, 2.45, -0.15, 0.76], [0.1, 3.3, -0.3, 0.68]].forEach(([x, y, z, r]) => {
    const lm = mat(0x9aa8a0); sapLeafMats.push(lm);
    const blob = mesh(new THREE.SphereGeometry(r, 18, 14), lm, x, y, z);
    blob.scale.y = 0.82; sap.add(blob);
    const br = mesh(new THREE.CylinderGeometry(0.06, 0.12, Math.hypot(x, y - 2.1) + 0.4, 7), sapBarkM, x / 2, (y + 2.1) / 2, z / 2);
    br.rotation.z = Math.atan2(x, y - 2.1); sap.add(br);
  });
  for (let i = 0; i < 9; i++) {
    const fm = mat(0xaab3ad); sapFlowerMats.push(fm);
    const a = rand(0, Math.PI * 2);
    sap.add(mesh(new THREE.SphereGeometry(0.14, 10, 8), fm,
      Math.cos(a) * rand(0.7, 1.25), rand(2.3, 3.5), Math.sin(a) * rand(0.7, 1.25), false));
  }
  addCollider(-5.5, -75.5, 0.7);
  mendTargets.push({ id: "sapling", name: "the sleepy sapling", x: -13.5, z: -175.5, y: 2.6, r: 3.8,
    apply(done) {
      sapBarkM.color.setHex(done ? 0x8a6248 : 0x8b8d90);
      sapLeafMats.forEach((m, i) => m.color.setHex(done
        ? [0x63c273, 0x7ed491, 0x57b86b, 0x95d5b2][i % 4] : 0x9aa8a0));
      sapFlowerMats.forEach((m, i) => m.color.setHex(done
        ? [0xff8fa3, 0xffd166, 0xc7a6ff][i % 3] : 0xaab3ad));
      sap.scale.setScalar(done ? 1.18 : 1);
    } });
}
function applyMendVisuals() { mendTargets.forEach(t => t.apply(S.mended.includes(t.id))); }
applyMendVisuals();
buildOffset = null; // everything after this is built in world coordinates
refreshPickups();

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
const aureliaClueCount = () => Object.values(S.aureliaClues).filter(Boolean).length;
const heardCount = () => Object.values(S.journey.heard).filter(Boolean).length;
const villageHelpCount = () => ["lanterns", "cousins", "clovers"].filter(k => S.journey.helps[k]).length;
const meadowHelpCount = () => ["frog", "hedgehog", "owl"].filter(k => S.journey.helps[k]).length;
const helpCount = () => villageHelpCount() + meadowHelpCount();
const KINGDOM_HEART_MAX = 9; // fountain + 6 helps + the whisper + meadows explored
const kingdomHeart = () => Math.min(KINGDOM_HEART_MAX,
  (S.fountainRepaired ? 1 : 0) + helpCount() + (S.journey.questKnown ? 1 : 0) +
  (S.journey.areas.meadows ? 1 : 0) + (S.bracelet ? 1 : 0));
function objectiveTextOld() {
  if (S.questStep < 4) return [
    "✨ Talk to the fairy by the lantern — she looks worried.",
    `🌸 Ask Poppy the flower and Old Oak about the fountain. (${(S.clues.flower ? 1 : 0) + (S.clues.tree ? 1 : 0)}/2)`,
    `🌙 Gather moonpetals: ${S.petalsCollected.length}/3 — follow their glow!`,
    "⛲ Bring the moonpetals to the dry fountain.",
  ][S.questStep];
  // lb00005: no Aurelia objective. Ask around, help neighbors, learn slowly.
  if (villageHelpCount() < 3)
    return `💛 Ask around Lantern Village and help your neighbors (${villageHelpCount()}/3) — Luma's lanterns, Poppy's cousins, Biscuit's clovers. Knock on doors, visit Mabel's Market.`;
  if (!S.journey.questKnown)
    return "🧚 Return to Luma by her lantern — her wings are tingling about something…";
  if (meadowHelpCount() < 3)
    return `🌈 Explore Rainbow Meadows south on the old road. Help Bramble, Pip and the Owl Librarian (${meadowHelpCount()}/3).`;
  return "🎉 Lantern Village and Rainbow Meadows glow again. The old road south is blocked for now — more of the kingdom awaits…";
}
function refreshHud() {
  $("hudName").textContent = "🌟 " + name();
  $("hudGems").textContent = S.inventory.gems;
  $("hudGold").textContent = S.inventory.gold;
  const obj = $("objective"); obj.textContent = objectiveText(); obj.hidden = !S.started;
  const br = $("hudBracelet"); if (br) br.hidden = !S.bracelet;
}

// Dialogue scripts: each returns lines; a line may carry choices [{label, lines|action}]
function hearWhisper(who) {
  if (!S.journey.heard[who]) { S.journey.heard[who] = true; markDirty(); }
}
function completeHelp(key, reward, toastMsg, pageTitle, pageText) {
  if (S.journey.helps[key]) return false;
  S.journey.helps[key] = true;
  if (reward) reward();
  if (pageTitle) addStoryPage(pageTitle, pageText);
  setTimeout(() => toast(toastMsg, 5600), 650);
  AudioMagic.repairSwell(); setTimeout(() => AudioMagic.bell(), 900);
  markDirty(); refreshHud(); refreshPickups();
  return true;
}
function enterInterior() {
  player.position.set(INT.x, 0, INT.z + 4.2); player.rotation.y = Math.PI; camYaw = 0;
  if (!S.journey.interiorVisited) {
    S.journey.interiorVisited = true;
    addStoryPage("Elder Marigold's Room",
      "Inside the fairy house: a fire, a quilt, shelves of stories, and Elder Marigold, who remembers when every door in the village was knocked on daily. Visiting is the whole spell, she says.");
  }
  toast("🏡 Elder Marigold's cozy room. Talk, look at the books, warm your hands.", 4200);
  markDirty();
}
function exitInterior() {
  player.position.set(-8.6, 0, 10.6); player.rotation.y = 0.6; camYaw = 0;
  toast("🌤️ Back in Lantern Village.", 2600);
  markDirty();
}
function buyItem(item, price, label) {
  if (S.inventory.gold < price) {
    toast(`🪙 You need ${price} gold for ${label}. You have ${S.inventory.gold}. Treasure chests and kind deeds help!`, 4200);
    AudioMagic.blip(false); return;
  }
  S.inventory.gold -= price; S.inventory[item]++;
  AudioMagic.chestJingle();
  sparkleBurst(player.position.x, 2.2, player.position.z, 0xffd166, 50, 1.8);
  toast(`🍰 Bought ${label} for ${price} gold. Check your Bag 🎒`, 3600);
  markDirty(); refreshHud();
}
function aureliaDialogue() {
  const who = "Aurelia, the First Unicorn";
  // lb00005: she is far away and not reachable in this slice; if somehow
  // reached, she gives nothing yet. Her piece of the world comes later.
  if (!S.bracelet) return [
    { who, text: `…A reader, so far from the village. Not yet, ${name()}. The kingdom must be listened back to life one piece at a time — village, meadows, and only much later, me.` },
    { who, text: "Go back and help your neighbors. Learn their names. When the road south opens, it will be because you earned every mile of it." },
  ];
  if (S.questStep < 4) return [
    { who, text: `…A reader. In my grove. How long it has been, ${name()}. I am Aurelia, the first of my kind, and I have been listening to the kingdom forget itself.` },
    { who, text: "You found the quiet place before the village taught you why it is quiet. Go back first: Luma by her lantern needs a listener, and a small fountain needs waking. Small kindnesses first, brave reader. Then come and find me again." },
  ];
  if (S.aureliaStep === 1) {
    const missing = [["luma", "Luma"], ["poppy", "Poppy"], ["oak", "Old Oak"], ["biscuit", "Biscuit"]]
      .filter(([k]) => !S.aureliaClues[k]).map(([, n]) => n).join(", ");
    return [
      { who, text: `You followed your heart here, ${name()}, and your heart is a good compass. But my gift is given to a listener, and listening is learned from others.` },
      { who, text: `Go and hear what ${missing} know${missing.includes(",") ? "" : "s"} of me. Each holds a piece. When you carry all four pieces, return — and I will know you are ready.` },
    ];
  }
  if (S.aureliaStep === 2 || S.aureliaStep === 3 || S.aureliaStep === 4) return [
    { who, text: `There you are. I heard you coming long before the trees did — not your footsteps, ${name()}. Your listening. It sounds like rain after a dry summer.` },
    { who, text: "I am Aurelia, the First Unicorn. When the great bell sang, I walked every region of this kingdom. Then, one by one, everyone stopped visiting. Stopped talking. Stopped noticing. A song with no listeners cannot hold its magic — so the magic thinned, and the forgetting began." },
    { who, text: "There is no monster to fight, little mystic-to-be. There is only a kingdom to remind. And reminding is slow, kind work: one faded place at a time, mended by someone who first stopped to hear it." },
    { who, text: "I have kept this bracelet since the bell first rang. It turns listening into mending — Mend, the oldest spell. Will you wear it, and promise to listen before you mend?", choices: [
      { label: "I promise to listen 💛", action: () => grantBracelet() },
      { label: "Will it fix everything?", lines: [
        { who, text: "No. And that is its honesty. The bracelet will not ring the bell for you, or wake a whole region with one wave. It mends one small place at a time — an arch, a lantern, a sapling — the way kindness actually works." },
        { who, text: "But small places, mended and remembered, are how a kingdom comes back. Now — will you wear it?", choices: [
          { label: "Yes. I'll mend them one by one ✨", action: () => grantBracelet() },
        ] },
      ] },
    ] },
  ];
  if (S.aureliaStep === 5) {
    const left = mendTargets.filter(t => !S.mended.includes(t.id)).map(t => t.name).join(", ");
    return [
      { who, text: `The bracelet suits you, ${name()}. It glows when you are near a place that is ready to be remembered.` },
      { who, text: `Still faded, still waiting: ${left}. Walk up to each one, listen a moment, then Mend. ${S.mended.length} of 3 are awake again.` },
    ];
  }
  if (S.aureliaStep === 6) return [
    { who, text: `I felt each one wake, ${name()}. The arch blooming. The lantern breathing light again. The sapling remembering green. Do you understand now what the bracelet really does?` },
    { who, text: "It does nothing alone. It only lends your listening a pair of hands. The kingdom was never broken — it was unheard. And you, brave reader, are teaching it to hear itself again.", choices: [
      { label: "Tell her everything 🦄", action: () => {
          S.aureliaStep = 7; S.inventory.gems += 30; S.inventory.gold += 20; S.inventory.honeyCake += 2;
          addStoryPage("One Small Place at a Time",
            "Aurelia says the bracelet does nothing alone — it lends listening a pair of hands. The arch, the lantern, and the sapling woke because someone stopped to hear them first. The kingdom was never broken. It was unheard.");
          sparkleBurst(aurelia.g.position.x, 3.4, aurelia.g.position.z, 0xffd9ec, 120, 3.4);
          sparkleBurst(player.position.x, 2.4, player.position.z, 0xffd166, 90, 2.6);
          AudioMagic.groveSwell(); setTimeout(() => AudioMagic.bell(), 1100);
          setTimeout(() => toast("🎉 Quest complete: Aurelia's Gift!<br>+30 gems 💎 · +20 gold 🪙 · 2 Honey Cakes 🍰<br>Kingdom Heart is glowing 💛", 5600), 700);
          markDirty(); refreshHud();
          return [
            { who, text: "Take these, with my thanks — pieces of lost light, for the road ahead. There are other regions, other faded places, and one great silent bell. But tonight, the forest is less quiet than yesterday." },
            { who, text: `Come and visit me whenever you like, ${name()}. Visiting is the whole spell, after all.` },
          ];
        } },
    ] },
  ];
  return [
    { who, text: `Welcome back to the grove, ${name()}. The sapling told me you waved at it on your way in. It is very proud.` },
    { who, text: "The bell still waits, and so do the other regions. Mend what you find, listen to everyone, and the song will find its way home — one small place at a time." },
  ];
}
function grantBracelet() {
  if (!S.bracelet) {
    S.bracelet = true; S.transformed = true; S.mendUnlocked = true;
    S.inventory.bracelet = 1; S.aureliaStep = 5;
    setMysticClothes();
    addStoryPage("Aurelia's Gift",
      "Aurelia gave me her bracelet and my clothes changed — deep violet, gold, a cape like dusk. The bracelet turns listening into mending: Mend, the oldest spell. It will not fix everything at once. One small place at a time.");
    sparkleBurst(player.position.x, 2.2, player.position.z, 0xc7a6ff, 130, 2.8);
    sparkleBurst(player.position.x, 1.2, player.position.z, 0xffd166, 90, 2.2);
    AudioMagic.transformSwell();
    setTimeout(() => toast("✨ Aurelia's bracelet is yours!<br>New spell: <b>Mend</b> — walk up to a faded place and press E.<br>Mend 3 places: flower arch · forest lantern · sleepy sapling", 6200), 800);
    markDirty(); refreshHud();
  }
  return [
    { who: "Aurelia, the First Unicorn", text: "Look at you. The book knew what it was doing when it chose its reader. Deep violet and gold — a mystic of the Listening Kingdom." },
    { who: "Aurelia, the First Unicorn", text: "Now practice, gently. Three faded places wait nearby: the flower arch where the forest begins, a dark lantern deep among the trees, and a sleepy sapling at this grove's edge. Mend all three, then come back and tell me." },
  ];
}
function mendPlace(target) {
  if (S.mended.includes(target.id)) {
    toast(`✨ ${target.name[0].toUpperCase() + target.name.slice(1)} is awake and remembered.`);
    sparkleBurst(target.x, target.y, target.z, 0xffd9ec, 36, 1.6); AudioMagic.blip(true);
    return;
  }
  if (!S.mendUnlocked) {
    toast(`🌫️ ${target.name[0].toUpperCase() + target.name.slice(1)} is faded and quiet.<br>Something — or someone — could teach you to mend it. Keep listening.`, 4200);
    return;
  }
  S.mended.push(target.id); target.apply(true);
  sparkleBurst(target.x, target.y, target.z, 0xffd166, 110, 2.8);
  sparkleBurst(target.x, target.y - 0.8, target.z, 0xff8fa3, 70, 2.4);
  AudioMagic.mendChime(); setTimeout(() => AudioMagic.bell(), 650);
  if (S.mended.length >= 3 && S.aureliaStep === 5) {
    S.aureliaStep = 6;
    setTimeout(() => toast("✨✨✨ All three places mended!<br>🦄 Return to Aurelia in the hidden grove.", 5200), 700);
  } else {
    toast(`✨ Mend! ${target.name[0].toUpperCase() + target.name.slice(1)} wakes up. (${S.mended.length}/3)`, 4200);
  }
  markDirty(); refreshHud();
}
function fairyDialogue() {
  if (S.questStep >= 4 && S.aureliaStep === 1 && !S.aureliaClues.luma) return [
    { who: "Luma the Fairy", text: `The fountain sings, ${name()}! And now my wings won't stop tingling. That only happens when Aurelia is awake somewhere. The First Unicorn. In the Thick Forest, south past the signpost.` },
    { who: "Luma the Fairy", text: "Look — my lantern-light bends toward the forest path, like it's listening for something. Fairies can't go deep into the Thick Forest; the quiet makes our wings sleepy. But a girl who listens? She could. Follow the winding path and the rune-stones, and don't rush. The forest opens for patient feet.", choices: [
      { label: "I'll find her, Luma 🦄", action: () => { aureliaClueDone("luma"); return [
        { who: "Luma the Fairy", text: "Ask Poppy, Old Oak and Biscuit too — everyone holds a piece of the way. Listening first, remember? Even for unicorns." }]; } },
    ] },
  ];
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
  if (S.aureliaStep >= 7) return [
    { who: "Luma the Fairy", text: `A mystic! In MY village! ${name()}, the arch is blooming, the forest lantern glows, and my wings tingle happy now. Aurelia chose well.` },
  ];
  if (S.aureliaStep >= 5) return [
    { who: "Luma the Fairy", text: `That bracelet, ${name()}! It hums like a tiny bell. Mend gently, mend kindly — and come tell me everything.` },
  ];
  return [
    { who: "Luma the Fairy", text: `Listen to that water, ${name()}! The fountain is singing again. You did that — by listening first.` },
    { who: "Luma the Fairy", text: "Deep in the Thick Forest, past the signpost, the path winds to a quiet grove. If anyone knows why the great bell went silent… it's Aurelia." },
  ];
}
function poppyDialogue() {
  const first = !S.talked.poppy;
  const lines = [];
  if (first) lines.push({ who: "Poppy the Flower", text: `Well! A girl who can hear flowers. I am Poppy, the most beautiful flower in Lantern Village. You may admire me, ${name()}.` });
  else lines.push({ who: "Poppy the Flower", text: `Back to admire me again, ${name()}? Sensible. My petals missed you.` });
  if (S.fountainRepaired && S.aureliaStep === 1 && !S.aureliaClues.poppy) {
    lines.push({ who: "Poppy the Flower", text: "You want the unicorn. Of course you do — everyone wants the unicorn, nobody wants the flower. Fine. The forest flowers whisper about her: a white mane like moonlight, hooves that make no sound, and a grove that smells of rain and roses even when it hasn't rained." });
    lines.push({ who: "Poppy the Flower", text: "Follow the sweetest smell south, darling, where my grey cousins grow quiet. And when you meet her — tell her Poppy sent you. She'll know the name. Everyone knows the name.", choices: [
      { label: "Rain and roses. Got it 🌹", action: () => { aureliaClueDone("poppy"); return [
        { who: "Poppy the Flower", text: "And " + name() + "… if she gives you something beautiful to wear, I expect a full report. A girl has standards." }]; } },
    ] });
  } else if (S.questStep === 1 && !S.clues.flower) {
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
  if (S.fountainRepaired && S.aureliaStep === 1 && !S.aureliaClues.oak) {
    lines.push({ who: "Old Oak", text: "…Aurelia. My roots remember her hooves from when the bell still sang. She walked every region then. Now she keeps to a grove where the oldest trees lean away from each other — making a quiet room, the way trees do for someone they love." });
    lines.push({ who: "Old Oak", text: "The path winds because the forest is listening as you walk. Follow the rune-stones; they glow for a patient heart. And when the birds stop singing, little one — you are close. That silence is not emptiness. It is reverence.", choices: [
      { label: "I'll walk patiently 🌳", action: () => { aureliaClueDone("oak"); return [
        { who: "Old Oak", text: "Then the forest will open like a book that trusts its reader. Go gently, " + name() + "." }]; } },
    ] });
  } else if (S.questStep === 1 && !S.clues.tree) {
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
  if (S.fountainRepaired && S.aureliaStep === 1 && !S.aureliaClues.biscuit) {
    lines.push({ who: "Biscuit the Rabbit", text: "GROUND REPORT. I found hoofprints on the forest path — silver ones! They just… stop, like she stepped into the quiet itself. And there's a place deep in where the birds go silent and the fireflies gather thick as stars." });
    lines.push({ who: "Biscuit the Rabbit", text: "Don't chase, " + name() + ". Unicorns can tell. Walk soft, listen hard, and let the grove find YOU. Also the sleepy sapling by her grove? Very faded. Very mendable. Just saying.", choices: [
      { label: "Walk soft, listen hard 🐰", action: () => { aureliaClueDone("biscuit"); return [
        { who: "Biscuit the Rabbit", text: "That's the whole spell, probably. Now go! Hop hop! I'll keep the village safe. And by safe I mean I will eat a carrot about it." }]; } },
    ] });
    return lines;
  }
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
  if (!S.journey.questKnown) lines = lines.map(l => ({ ...l,
    who: l.who.replace(/Aurelia, the First Unicorn/g, "A voice in the quiet"),
    text: l.text.replace(/Aurelia/g, "the First Listener").replace(/the First Unicorn/g, "the First Listener") }));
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
  const el = $("bubble");
  const hw = Math.min(el.offsetWidth / 2 + 12, innerWidth / 2);
  const x = clamp((_v.x * 0.5 + 0.5) * innerWidth, hw, innerWidth - hw);
  const y = clamp((-_v.y * 0.5 + 0.5) * innerHeight - 18, el.offsetHeight + 16, innerHeight - 24);
  el.style.left = x + "px"; el.style.top = y + "px";
}

/* ---- lb00006: every visible creature talkable, every chest openable ----
   Audit (Akito playtest): Bramble/Pip/Hoot had no dialogue, 3 of 4 chests
   had no interactable, and Wick stole the prompt from the fourth. No
   decorative creatures, no decorative chests. */
function brambleDialogue() {
  const who = "Bramble the Hedgehog";
  if (S.journey.helps.hedgehog) return [
    { who, text: `Snuffle. Best apple of my life, ${name()}. I wrote it in my notebook: "Day the reader came. Apple: excellent. Visiting: back."` },
    { who, text: "Hedgehogs know the ground the way owls know the sky. Ask me anything low-down.", choices: [
      { label: "What do you know, Bramble?", lines: [{ who, text: "Apples fall where nobody visits to catch them. That's the whole fading, in apple form. You catching one and bringing it to me? That's the whole mending." }] },
      { label: "Stay cozy, Bramble 🦔", lines: [{ who, text: "Cozy is my whole profession. Come back any time — I'll put the kettle on. I don't have a kettle. I'll put the apple on." }] },
    ]}];
  const lines = [
    { who, text: `Oh! Oh my. A reader, in the meadows. I'm Bramble — scholar of apples, keeper of this hedge. Nobody has visited my hedge in… I stopped counting. Counting made it worse.` },
    { who, text: "I'm too round and too shy to climb for apples anymore, and the fallen ones roll where my little legs can't follow. A scholar without an apple is just… a pincushion with opinions.", choices: [
      { label: "What would help, Bramble?", lines: [{ who, text: "One apple, brought to me by a visitor. Apples grow around the meadows — east by the chest, north-west by the road. Pick one with E and bring it here. I'll trade you gems and my eternal gratitude, in that order." }] },
      { label: "Why did everyone stop visiting?", lines: [{ who, text: "Snuffle. Nobody decided to. One missed visit, then two. Hedges grow over paths nobody walks. Mine grew over me, a bit." }] },
    ]}];
  if (S.inventory.apple > 0) lines.push({ who, text: "Wait. Wait wait. Is that — do I smell an apple in your bag?!", choices: [
    { label: "Give Bramble an apple 🍎", action: () => {
        S.inventory.apple--;
        completeHelp("hedgehog", () => { S.inventory.gems += 15; },
          "🦔 Bramble helped! +15 gems 💎", "Bramble's Apple",
          "A scholar of apples, visited at last. Apples fall where nobody visits to catch them — and mending is mostly catching, and bringing, and staying for tea.");
        return [{ who, text: "CRUNCH. Oh. Oh, that's the sound. That's the sound the meadows used to make every day. Thank you, reader. My hedge is your hedge." }];
      } },
    { label: "Save it for later", lines: [{ who, text: "Of course, of course. Scholars are patient. …I'll just be here. Smelling it. Patiently." }] },
  ]});
  return lines;
}
function pipDialogue() {
  const who = "Pip the Frog";
  if (S.journey.helps.frog) return [
    { who, text: `Ribbit-ribbit, ${name()}! Royal decree: you are now a Knight of the Mirror Pond. The koi witnessed it. They witness everything, silently, like tiny orange judges.` },
    { who, text: "I polish this pond every morning by singing at it. It shows you as the kingdom remembers you: braver and kinder. Look — that's you, there.", choices: [
      { label: "What does the pond remember?", lines: [{ who, text: "That it was visited. Frogs, fairies, a white shape long ago who walked every region. Water remembers feet. That's why I sing — so it doesn't forget the tune." }] },
      { label: "Long live Pip 👑", lines: [{ who, text: "Royalty by acclamation! The lily pads voted. It was unanimous. There were three lily pads." }] },
    ]}];
  const lines = [
    { who, text: `Halt! Who approaches the throne of Pip, King of the Mirror Pond? …Oh, you're ${name()}. The reader. The koi told me. Well — they pointed. Koi point with their whole bodies.` },
    { who, text: "My pond used to sing back when I sang at it. Now my song just… lands. A song with no echo dries up, reader. I need a song bubble to teach it the echo again — they drift around the pond, glowing.", choices: [
      { label: "Where do song bubbles grow?", lines: [{ who, text: "Around my pond and the meadow grass — look for the glowing bubbles and catch one with E. Bring it to your king. There will be gems. And possibly a knighting." }] },
      { label: "Why did the echo stop?", lines: [{ who, text: "Nobody sang back. Not just to me — to anyone. The whole kingdom forgot the answering part. You're the first answer in ages, and you haven't even sung yet." }] },
    ]}];
  if (S.inventory.songBubble > 0) lines.push({ who, text: "That glow in your bag — is that a song bubble, reader?!", choices: [
    { label: "Give Pip the song bubble 🫧", action: () => {
        S.inventory.songBubble--;
        completeHelp("frog", () => { S.inventory.gems += 15; },
          "🐸 Pip helped! +15 gems 💎", "The Pond Sings Back",
          "A song with no echo dries up. Pip sang, the bubble answered, and the Mirror Pond remembered the tune.");
        return [{ who, text: "Listen… LISTEN. It sang back. The pond sang back! Knight of the Mirror Pond, that's you. Official. The koi saw it." }];
      } },
    { label: "Keep it a while longer", lines: [{ who, text: "A king can wait. A king has waited. …Sing at it sometimes, so it stays in practice." }] },
  ]});
  return lines;
}
function hootDialogue() {
  const who = "Madame Hoot, Owl Librarian";
  hearWhisper("owl");
  if (S.journey.helps.owl) return [
    { who, text: `Ah, ${name()}. My favorite borrower — the one who returns. The library is open again, in a small way. Small ways are how kingdoms restart.` },
    { who, text: "Things should belong to someone who visits. That is my whole philosophy, and it took me a century and one reader to learn it.", choices: [
      { label: "What do you know, Madame Hoot?", lines: [{ who, text: "That knowledge stopped moving when I stopped lending. I lent my spectacles out once and they never came back, so I lent nothing to anyone. A library nobody borrows from is just a tree with opinions." }] },
      { label: "Keep lending 📚", lines: [{ who, text: "I shall. To you first, always. You return things — including, I notice, everyone's hope." }] },
    ]}];
  const lines = [
    { who, text: `Hm. A reader, come to the Librarian of the Old Road. I am Madame Hoot. I keep the books, the records, and — lately — my regrets. The twins told you about my spectacles, I suppose. Children gossip beautifully.` },
    { who, text: "I lent my magic spectacles out, once, and they never returned. So I stopped lending anything to anyone. Knowledge stopped moving. That, reader, is my piece of the fading, and I am not proud of it.", choices: [
      { label: "What would help, Madame Hoot?", lines: [{ who, text: "Proof that borrowed things come back. Lost pages drift around the meadows — bring me one, read it to me, and I shall lend again. Starting with you." }] },
      { label: "Who borrowed the spectacles?", lines: [{ who, text: "A chain of borrowers, each meaning well. That is how things get lost in a kind kingdom: politely, and one visit at a time." }] },
    ]}];
  if (S.inventory.lostPage > 0) lines.push({ who, text: "That page in your bag… may I? Read it to me, reader. My eyes are old and my heart is older.", choices: [
    { label: "Read the lost page to her 📄", action: () => {
        S.inventory.lostPage--;
        completeHelp("owl", () => { S.inventory.gems += 15; },
          "🦉 Madame Hoot helped! +15 gems 💎", "The Librarian Lends Again",
          "She stopped lending because nobody returned things. One returned page, read aloud, and knowledge started moving again.");
        return [{ who, text: "…Borrowed things DO come back. You have returned more than a page today, reader. The library is open. To you, first of all." }];
      } },
    { label: "Keep the page for now", lines: [{ who, text: "Keep it safe, then. Pages, like spectacles, wander. Bring it back when you're ready — returning is the whole spell." }] },
  ]});
  return lines;
}
function beeDialogue() {
  const who = "Bea the Bee";
  return [
    { who, text: `Bzzzt — oh! Hello, ${name()}! I'm Bea. I work the flower drifts. Every flower I visit, I carry a little of the last flower with me. That's the job. That's also, between us, the whole secret of the kingdom.` },
    { who, text: "Flowers that get visited bloom. Flowers that don't, fade. Bees figured this out ages ago. Fairies are catching up.", choices: [
      { label: "What do bees know?", lines: [{ who, text: "That nobody blooms alone. You carry a little of everyone you visit, and they carry a little of you. Pollen, gossip, songs — same system." }] },
      { label: "Keep buzzing, Bea 🐝", lines: [{ who, text: "Always! Tell Poppy I said her cousins need visiting. And tell the cousins Bea is on her way." }] },
    ]}];
}
function catDialogue(name_, place) {
  return [
    { who: name_, text: `…mrrp. (One eye opens. You have been noticed, ${name()}, and found acceptable. This is high praise. ${place})` },
    { who: name_, text: "Purr. Purr purr. (Cats remember every lap that ever visited. The fading never touched cats. Cats were always going to be fine.)", choices: [
      { label: "Stroke the cat 🐱", lines: [{ who: name_, text: "Purrrrr. (The purr gets louder. Somewhere, a small piece of the kingdom remembers its song.)" }] },
      { label: "Let her sleep", lines: [{ who: name_, text: "…mrrp. (Already asleep. Dreaming of sunny windowsills and being visited, which for a cat are the same dream.)" }] },
    ]}];
}
function koiDialogue() {
  return [
    { who: "The Koi", text: "… (Orange shapes turn beneath the surface, slow as thoughts. One leaps — splash! — for no reason except joy, which is the best reason.)" },
    { who: "The Koi", text: "… (They have no words. Their return is the message. Water that is visited remembers how to sparkle.)", choices: [
      { label: "Splash hello back 💦", lines: [{ who: "The Koi", text: "Splash! Splash-splash! (Three koi leap at once. You have been answered. That is the whole spell, probably.)" }] },
      { label: "Watch quietly", lines: [{ who: "The Koi", text: "… (Quiet watching is also visiting. The koi approve. One drifts closer, just to be near.)" }] },
    ]}];
}
function sistersDialogue() {
  return [
    { who: "Poppy's Sisters", text: `Ooh, a visitor! We're Poppy's sisters — Violet and Marigold. Poppy does the proud part for the whole family. We do the gossip.` },
    { who: "Poppy's Sisters", text: "Did you know our cousins by the houses went grey? Nobody visited them. Flowers fade from the outside in, dear — petals first, pride last. Poppy would never admit she's worried.", choices: [
      { label: "How can I help your cousins?", lines: [{ who: "Poppy's Sisters", text: "Dewdrops, dear. Gather the glowing dewdrops and water each cousin. Visiting, but make it rain. Poppy will pretend she doesn't care and then cry with joy. We will tell everyone." }] },
      { label: "You two are lovely 🌸", lines: [{ who: "Poppy's Sisters", text: "We KNOW. Tell Poppy you said so. She'll act annoyed for exactly one minute, then bloom brighter all day." }] },
    ]}];
}
function cousinDialogue(i) {
  const who = ["Cousin Violet", "Cousin Rose", "Cousin Buttercup"][i];
  if (S.journey.cousinsWatered.includes(i)) return [
    { who, text: `Look at me, ${name()}! Color! I remember color! Poppy visited yesterday — actually visited. The sisters say she cried. Don't tell her I know.` },
    { who, text: "Small voices stopped first, you know. Ours. Thank you for hearing a small voice.", choices: [
      { label: "You look wonderful 🌸", lines: [{ who, text: "I FEEL wonderful. Water and visiting. That's the recipe. Write it in your journal." }] },
      { label: "Stay blooming", lines: [{ who, text: "I will if you keep visiting. That's the deal flowers make with the world." }] },
    ]}];
  const lines = [
    { who, text: `…oh. A visitor. I'm ${who.split(" ")[1]}, Poppy's cousin. I used to be the brightest by the houses. Now look at me. Grey as a held breath.` },
    { who, text: "Nobody came. That's all. Nobody came, and the color went where the visiting went. A dewdrop would help — the glowing ones, gathered with E. And staying a moment helps more.", choices: [
      { label: "I'll bring you a dewdrop 💧", lines: [{ who, text: "You'd do that? For a grey little cousin? …Poppy said the reader was different. Poppy is never wrong about people. It's very annoying." }] },
      { label: "I'm here now", lines: [{ who, text: "You are. Look — one petal already feels less grey. Visiting is water, reader. Remember that." }] },
    ]}];
  if (S.inventory.dewdrop > 0) lines.push({ who, text: "That glow in your bag — is that a dewdrop? For me?", choices: [
    { label: "Water " + who + " 💧", action: () => {
        S.inventory.dewdrop--;
        S.journey.cousinsWatered.push(i); applyCousinVisuals();
        sparkleBurst(cousinFlowers[i].x, 1.6, cousinFlowers[i].z, 0x9be7ff, 70, 2);
        AudioMagic.repairSwell();
        if (S.journey.cousinsWatered.length >= 3)
          completeHelp("cousins", () => { S.inventory.gems += 15; },
            "🌸 Poppy's cousins helped! +15 gems 💎", "The Cousins Bloom",
            "Small voices stopped first. Three grey cousins, watered and visited, remembered their colors.");
        else setTimeout(() => toast(`🌸 ${who} blooms again! (${S.journey.cousinsWatered.length}/3 cousins)`), 400);
        markDirty(); refreshHud();
        return [{ who, text: "COLOR. Oh, color, I missed you. Tell Poppy — tell her her cousin is back. Tell her to visit. Tell her I said she has to." }];
      } },
    { label: "Save the dewdrop", lines: [{ who, text: "Of course. Dewdrops keep. Grey cousins keep too, mostly. I'll be here, being patient and grey." }] },
  ]});
  return lines;
}
const CREATURE_TALK = [
  { id: "bramble", name: "Bramble the Hedgehog", pos: () => hedgehog.g.position.clone().add(new THREE.Vector3(0, 1.1, 0)), r: 3.4, dialogue: brambleDialogue },
  { id: "pip", name: "Pip the Frog", pos: () => frog.g.position.clone().add(new THREE.Vector3(0, 1.2, 0)), r: 3.4, dialogue: pipDialogue },
  { id: "hoot", name: "Madame Hoot, Owl Librarian", pos: () => owl.g.position.clone().add(new THREE.Vector3(0, 1.6, 0)), r: 3.8, dialogue: hootDialogue },
  { id: "bea", name: "Bea the Bee", r: 3.2, dialogue: beeDialogue,
    pos: () => { let best = bees[0], bd = 1e9;
      for (const b of bees) { const d = Math.hypot(player.position.x - b.g.position.x, player.position.z - b.g.position.z);
        if (d < bd) { bd = d; best = b; } }
      return best.g.position.clone(); } },
  { id: "interior-cat", name: "Marmalade the Cat", pos: () => new THREE.Vector3(INT.x + 3.4, 0.8, INT.z - 3.4), r: 3.0,
    dialogue: () => catDialogue("Marmalade the Cat", "Elder Marigold's cat, asleep by the fire.") },
  { id: "koi-mirror", name: "The Koi", pos: () => new THREE.Vector3(-13.5, 0.6, -82.5), r: 4.2, dialogue: koiDialogue },
  { id: "koi-grove", name: "The Grove Koi", pos: () => new THREE.Vector3(-13.5, 0.6, -183.5), r: 4.2, dialogue: koiDialogue },
  { id: "sisters", name: "Poppy's Sisters", pos: () => new THREE.Vector3(-5.3, 1.6, 5.8), r: 2.6, dialogue: sistersDialogue },
  ...cousinFlowers.map((f, i) => ({
    id: "cousin" + i, name: ["Cousin Violet", "Cousin Rose", "Cousin Buttercup"][i],
    pos: () => new THREE.Vector3(f.x, 1.5, f.z), r: 3.2, dialogue: () => cousinDialogue(i),
  })),
];

/* Chests: one registry — village, meadows, interior. All openable. */
const CHEST_REWARDS = {
  meadowEast: { gold: 45, gems: 8, honeyCake: 1 },
  pondWest: { gold: 35, gems: 12, starlightJar: 1 },
  grannyRoom: { gold: 25, gems: 6, lanternOil: 1 },
};
const CHEST_DEFS = [
  { id: "village", g: chest, lid: chestLid, x: 9.2, z: 12.5, reward: { gold: 30, gems: 5 }, opening: false,
    opened: () => S.chestOpened, setOpened: () => { S.chestOpened = true; } },
  ...journeyChests.map(c => ({ id: c.id, g: c.g, lid: c.lid, x: c.x, z: c.z,
    reward: CHEST_REWARDS[c.id] || { gold: 30, gems: 5 }, opening: false,
    opened: () => !!S.journey.chests[c.id], setOpened: () => { S.journey.chests[c.id] = true; } })),
];
function openChest(def) {
  if (def.opened()) { toast("The chest is empty now — but it still sparkles a little. ✨"); return false; }
  def.setOpened();
  const text = applyChestReward(S.inventory, def.reward);
  def.opening = true; AudioMagic.chestJingle();
  sparkleBurst(def.x, 1.4, def.z, 0xffd166, 90, 2.2);
  toast(`🎁 Treasure! ${text}<br>Check your Bag 🎒`);
  markDirty(); refreshHud(); saveNow();
  return true;
}
function resetChestVisuals() {
  CHEST_DEFS.forEach(d => { d.opening = false; d.lid.rotation.x = d.opened() ? -1.85 : 0; });
}

/* Pickups + lore stones + signs: visible things are usable things. */
const PICKUP_DEFS = [
  { kind: "dewdrop", list: dewdropPickups, item: "dewdrop", stateKey: "dewdrops", label: "💧 Gather the dewdrop", toast: "💧 Dewdrop gathered! Poppy's grey cousins are thirsty." },
  { kind: "clover", list: cloverPickups, item: "clover", stateKey: "cloversFound", label: "🍀 Pick the lucky clover", toast: "🍀 Lucky clover! Biscuit swears by these." },
  { kind: "bubble", list: bubblePickups, item: "songBubble", stateKey: "bubbles", label: "🫧 Catch the song bubble", toast: "🫧 Song bubble caught! Pip the frog king is waiting." },
  { kind: "apple", list: applePickups, item: "apple", stateKey: "apples", label: "🍎 Pick the apple", toast: "🍎 Apple picked! Bramble the hedgehog would love this." },
  { kind: "page", list: pagePickups, item: "lostPage", stateKey: "pagesFound", label: "📄 Take the lost page", toast: "📄 Lost page found! Madame Hoot reads these." },
];
function collectPickup(def, p) {
  if (S.journey[def.stateKey].includes(p.i)) return;
  S.journey[def.stateKey].push(p.i);
  S.inventory[def.item] = (S.inventory[def.item] || 0) + 1;
  sparkleBurst(p.x, 1.3, p.z, 0xfff3b0, 50, 1.6); AudioMagic.sparkle();
  toast(def.toast);
  if (def.kind === "clover" && S.journey.cloversFound.length >= 3)
    completeHelp("clovers", () => { S.inventory.gems += 15; },
      "🍀 Three lucky clovers! +15 gems 💎", "Lucky Clovers",
      "Biscuit swears luck is just visiting the right patches often enough. Three clovers say he's right.");
  refreshPickups(); markDirty(); refreshHud(); saveNow();
}
const SIGN_READS = [
  { id: "sign-old-road", x: 7.5, z: -88.5, title: "🪧 The Old Road Sign",
    text: "🌲 The Old Road — not yet, brave reader",
    extra: "Beyond the fallen tree: forest patches, far away. A promise for a later piece of the story. The road will open when every mile of it is earned." },
  { id: "sign-thick-forest", x: -3.4, z: -136.5, title: "🪧 The Forest Signpost",
    text: "🌲 The Thick Forest →",
    extra: "The path winds deep. Rune-stones, silent birds, and a grove that finds you when you are ready — not before." },
  { id: "sign-tobin-market", x: 12.2, z: 1.5, title: "🪧 Tobin's Market Sign",
    text: "🧺 Tobin's Market",
    extra: "Honey cakes 8 · lantern oil 12 · carrots 5 · seeds 15 · starlight jar 20. Visiting is free and encouraged." },
];

/* ---------------- Interactables ---------------- */
const interactables = [
  { id: "fairy", label: () => "💬 Talk to Luma the Fairy", pos: () => fairy.g.position, r: 3.4,
    act: () => { const first = !S.talked.fairy; S.talked.fairy = true;
      startDialogue(fairyDialogue(), fairy.g.position.clone().add(new THREE.Vector3(0, 1.1, 0))); } },
  { id: "poppy", label: () => "💬 Talk to Poppy the Flower", pos: () => new THREE.Vector3(-5.2, 1.6, 6.8), r: 3.2,
    act: () => { startDialogue(poppyDialogue(), new THREE.Vector3(-5.2, 3.1, 6.8), () => { if (S.act2.m4 === 1 && !S.act2.invites.poppy) { S.act2.invites.poppy = true; toast("🌸 Poppy accepts the escort to market! (" + Object.keys(S.act2.invites).length + "/4 invited)"); inviteCheck(); } }); S.talked.poppy = true; poppyOpen = 1; } },
  { id: "oak", label: () => "💬 Talk to Old Oak", pos: () => new THREE.Vector3(-9.6, 2, -2.6), r: 4.2,
    act: () => { startDialogue(oakDialogue(), new THREE.Vector3(-9.8, 4.6, -2.7), () => { if (S.act2.m4 === 1 && !S.act2.invites.oak) { S.act2.invites.oak = true; toast("🌳 Old Oak rumbles yes to the market! (" + Object.keys(S.act2.invites).length + "/4 invited)"); inviteCheck(); } }); S.talked.oak = true; } },
  { id: "rabbit", label: () => "💬 Talk to Biscuit the Rabbit", pos: () => rabbit.g.position, r: 3.0,
    act: () => { startDialogue(rabbitDialogue(), rabbit.g.position.clone().add(new THREE.Vector3(0, 1.7, 0)), () => { if (S.act2.m4 === 1 && !S.act2.invites.biscuit) { S.act2.invites.biscuit = true; toast("🐰 Biscuit accepts — carrot stall promised! (" + Object.keys(S.act2.invites).length + "/4 invited)"); inviteCheck(); } }); S.talked.rabbit = true; } },
  { id: "door", label: () => "🚪 Knock on the fairy house door", pos: () => new THREE.Vector3(-9.4, 1.2, 8.6), r: 3.0,
    act: () => { startDialogue(doorDialogue(), new THREE.Vector3(-9.6, 3.0, 8.8)); S.talked.door = true; AudioMagic.bell(); } },
  ...CHEST_DEFS.map(def => ({
    id: "chest-" + def.id, chestDef: def,
    label: () => def.opened() ? "✨ Chest (empty, but pretty)" : "🎁 Open chest",
    pos: () => new THREE.Vector3(def.x, 0.8, def.z), r: 3.6,
    act: () => openChest(def),
  })),
  ...CREATURE_TALK.map(c => ({
    id: "talk-" + c.id, label: () => "💬 Talk to " + c.name, pos: c.pos, r: c.r,
    act: () => startDialogue(c.dialogue(), c.pos().clone().add(new THREE.Vector3(0, 1.0, 0))),
  })),
  ...PICKUP_DEFS.flatMap(def => def.list.map(pick => ({
    id: "pickup-" + def.kind + pick.i, label: () => def.label,
    pos: () => new THREE.Vector3(pick.x, 1.0, pick.z), r: 2.6,
    when: () => S.fountainRepaired && !S.journey[def.stateKey].includes(pick.i),
    act: () => collectPickup(def, pick),
  }))),
  ...loreStones.map(st => ({
    id: "lore-" + st.id, label: () => "🪨 Read the lore stone",
    pos: () => new THREE.Vector3(st.x, 1.2, st.z), r: 3.2,
    act: () => startDialogue([{ who: st.title, text: st.text },
      { who: "Wicka “Wick”", text: "The stones remember true things. I read them out loud so they stay remembered.", choices: [
        { label: "Thank you, stone 🪨", lines: [{ who: st.title, text: "… (The little light on the stone glows a bit warmer. Stones appreciate manners.)" }] },
      ]}], new THREE.Vector3(st.x, 2.6, st.z)),
  })),
  ...SIGN_READS.map(sg => ({
    id: sg.id, label: () => "🪧 Read sign",
    pos: () => new THREE.Vector3(sg.x, 1.8, sg.z), r: 3.4,
    act: () => startDialogue([{ who: sg.title, text: sg.text },
      { who: "Wicka “Wick”", text: sg.extra, choices: [
        { label: "Got it 🪧", lines: [{ who: "Wicka “Wick”", text: "Signs are just visiting, in writing. Someone stood here and thought of you before you arrived." }] },
      ]}], new THREE.Vector3(sg.x, 3.2, sg.z)),
  })),
  { id: "fountain", label: () => S.questStep === 3 ? "⛲ Sprinkle the moonpetals in!" :
      S.fountainRepaired ? "⛲ The fountain is singing 🎶" : "⛲ The dry, grey fountain",
    pos: () => new THREE.Vector3(0, 1.5, 0), r: 5.2,
    act: () => {
      if (S.questStep === 3) {
        S.questStep = 4; S.fountainRepaired = true; S.act2.wickJoined = true; setTimeout(() => { if (!dialogue) startDialogue(wickJoinDialogue(), wick.g.position.clone().add(new THREE.Vector3(0,1,0))); }, 1600); if (!S.aureliaStep) S.aureliaStep = 1; S.inventory.moonpetal = Math.max(0, S.inventory.moonpetal - 3);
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
  { id: "aurelia", label: () => "💬 Talk to Aurelia, the First Unicorn",
    pos: () => aurelia.g.position.clone().add(new THREE.Vector3(0, 2.4, 1.2)), r: 5.2,
    act: () => { S.talked.aurelia = true;
      startDialogue(aureliaDialogue(), aurelia.g.position.clone().add(new THREE.Vector3(0, 4.6, 1.4))); } },
  ...mendTargets.map(t => ({
    id: "mend-" + t.id,
    label: () => S.mended.includes(t.id) ? `✨ ${t.name[0].toUpperCase() + t.name.slice(1)} (awake)`
      : S.mendUnlocked ? `✨ Mend ${t.name}` : `🌫️ Look at ${t.name}`,
    pos: () => new THREE.Vector3(t.x, t.y, t.z), r: t.r,
    act: () => mendPlace(t),
  })),
];

/* ---- Act II (lb00005, bible M3/M4 + Wick 12.7) ---- */
const marigold = makeFairy(); marigold.g.position.set(-3.2, 2.0, 14.5); marigold.g.scale.setScalar(1.3); scene.add(marigold.g);
const tobin = mabel; // partial-build stall fairy is Tobin the market fairy (bible 4.1)
const wick = makeFairy(); wick.g.scale.setScalar(0.82); wick.g.position.set(2, 2.6, 12); scene.add(wick.g);
const wren = makeFairy(); wren.g.scale.setScalar(0.68); wren.g.position.set(-16, 1.8, 12); scene.add(wren.g);
const willa = makeFairy(); willa.g.scale.setScalar(0.68); willa.g.position.set(17, 1.8, -14); scene.add(willa.g);
makeHouse(-19, 16, 1.9, 0xfff6e0, 0x7a6fc9); // fifth house for M3
const houseLanterns = [...darkLanterns,
  ...[[-12.8, 10.5], [13.2, 11.5]].map(([x, z], i) => { const g = makeLantern(x, z, false); return { g, x, z, i: i + 3, glow: g.userData.glow }; })];
const HOUSE_REASONS = [
  ["Pippa", "I stopped visiting my sister because she never visited me first. Then we both waited. Waiting is a terrible game."],
  ["Juniper", "My best friend moved her house two trees over and I told myself that was too far. Two trees!"],
  ["Sorrel", "I was embarrassed my garden faded. So I hid. Hiding made it fade more."],
  ["Tansy", "We argued about a song — whose verse came first. I can't even remember the song now."],
  ["Briar", "Nobody knocked, so I stopped leaving my light on. Then nobody could find my door to knock."],
];
function applyHouseLanterns() {
  houseLanterns.forEach((l, i) => {
    const lit = S.act2.houses.includes(i);
    l.glow.lit = lit;
    l.glow.mat.color.set(lit ? 0xffe6a3 : 0xb8bcc4);
    l.glow.mat.emissive.set(lit ? 0xffc65c : 0x222222);
    l.glow.mat.emissiveIntensity = lit ? 1.4 : 0;
  });
}
applyHouseLanterns();
function wickJoinDialogue() {
  return [
    { who: "Wicka “Wick”", text: `I'm Wick! Youngest lantern-keeper apprentice, best noticer in the village. Elder Marigold says I may come with you, ${name()} — if you'll have me.`, choices: [
      { label: "Come with me, Wick! ✨", lines: [{ who: "Wicka “Wick”", text: "YES. I notice things — who looks talkable, which doors are knockable, where treasure glints. Press Q or tap Ask Wick when you're stuck. I won't solve things. I'll help you SEE them." }] },
      { label: "What do you know about the fading?", lines: [{ who: "Wicka “Wick”", text: "Only what everyone knows: houses went dark one by one. Beyond the meadows? Rumors. I don't know more than you — we'll learn together." }] },
    ]},
  ];
}
function marigoldDialogue() {
  if (S.questStep < 4) return [{ who: "Elder Marigold", text: `The fountain first, dear. Luma is by her lantern, worrying beautifully. Then come and see old Marigold.` }];
  if (S.act2.m3 === 0) return [
    { who: "Elder Marigold", text: `${name()}. I forget names mid-sentence, but I remember what matters: five houses in this village sit dark. Each fairy stopped visiting someone. Knock, listen, relight their lanterns — one lantern at a time.` },
    { who: "Elder Marigold", text: "I rang the dusk bell as a girl. The last time, nobody came to listen, so I stopped going. Foolish old woman. Go on — five doors.", choices: [
      { label: "I'll knock on all five. 🏮", action: () => { S.act2.m3 = 1; markDirty(); refreshHud(); return [{ who: "Elder Marigold", text: "Good. Wick will read the doors for you. And dear — ask each one why. The why is the whole quest." }]; } },
      { label: "Why did everyone stop visiting?", lines: [{ who: "Elder Marigold", text: "Nobody decided to. That's the sorrow of it. One missed visit, then two, then the path forgot their feet." }] },
    ]}];
  if (S.act2.m3 === 1) return [{ who: "Elder Marigold", text: `${S.act2.houses.length} of five lanterns lit, dear. ${5 - S.act2.houses.length} doors still waiting for a knock.` }];
  if (S.act2.m4 === 0) return [{ who: "Elder Marigold", text: "Five lights! Now Tobin is polishing unsold jars at his closed stall, poor lamb. A market is just visiting with excuses — go and help him reopen it." }];
  return [{ who: "Elder Marigold", text: `The village sounds like itself again, ${name()}. Whatever is out there past the meadows — we'll face it listening.` }];
}
function houseDialogue(i) {
  const [who, reason] = HOUSE_REASONS[i];
  if (S.act2.houses.includes(i)) return [{ who, text: "My lantern's lit and my door is open. Come in any time — visiting is the whole spell." }];
  if (S.act2.m3 !== 1) return [{ who: "A small voice inside", text: "…who's there? Nobody knocks anymore. (Elder Marigold by the plaza might know about the dark houses.)" }];
  return [
    { who, text: `You knocked! Nobody knocks. …You want to know why my lantern is dark? ${reason}` },
    { who, text: "Will you light it again? I'll leave it on for visitors. Even — especially — the ones I'm cross with.", choices: [
      { label: "Light the lantern 🏮", action: () => {
          S.act2.houses.push(i); applyHouseLanterns();
          sparkleBurst(houseLanterns[i].x, 2.4, houseLanterns[i].z, 0xffd166, 70, 2);
          AudioMagic.repairSwell();
          if (S.act2.houses.length >= 5) {
            S.act2.m3 = 2; S.inventory.gold += 40; S.inventory.lanternOil += 2;
            addStoryPage("One Lantern at a Time", "Every dark house had a reason. None of them was a good reason. All of them were real.");
            setTimeout(() => toast("🎉 Quest complete: One Lantern at a Time!<br>+40 gold 🪙 · Lantern Oil ×2 🏮<br>Tobin at the market stall needs you…", 6000), 600);
          } else setTimeout(() => toast(`🏮 Lantern lit! (${S.act2.houses.length}/5)`), 400);
          markDirty(); refreshHud();
          return [{ who, text: "Oh. Oh, look at that. It remembers how to glow. Thank you for knocking." }];
        } },
      { label: "Tell me more first", lines: [{ who, text: "That's the thing nobody does anymore — ask, and stay for the answer. …All right. Light it. I'll do my part." }] },
    ]}];
}
function tobinDialogue() {
  if (S.act2.m3 < 2) return [{ who: "Tobin the Market Fairy", text: "Closed, closed. Nobody visits, so nobody buys, so I polish jars. Polishing is visiting, in a way. A sad way." }];
  if (S.act2.m4 === 0) return [
    { who: "Tobin the Market Fairy", text: `${name()}! Five lanterns lit — the village is visiting again! But a market needs people. Invite them back for me: Poppy, Biscuit, the twins Wren & Willa, and Old Oak. Each one needs a reason.` },
    { who: "Tobin the Market Fairy", text: "A market is just people visiting with excuses. Give them excuses.", choices: [
      { label: "I'll invite them all! 🧺", action: () => { S.act2.m4 = 1; markDirty(); refreshHud(); return [{ who: "Tobin the Market Fairy", text: "Poppy needs an escort past the hedge. Biscuit wants a carrot stall promised. The twins are hiding, obviously. Old Oak just needs asking — nobody asks a tree." }]; } },
    ]}];
  if (S.act2.m4 === 1) {
    const got = Object.keys(S.act2.invites).length;
    return [{ who: "Tobin the Market Fairy", text: `${got} of 4 invited. ${["poppy","biscuit","twins","oak"].filter(k => !S.act2.invites[k]).map(k => ({poppy:"Poppy",biscuit:"Biscuit",twins:"the twins",oak:"Old Oak"})[k]).join(", ")} still to go.` }];
  }
  const buy = (item, price, label) => ({ label: `${label} — ${price} gold`, action: () => { buyItem(item, price, label); return [{ who: "Tobin the Market Fairy", text: "Pleasure doing visiting with you! Anything else?" }]; } });
  return [
    { who: "Tobin the Market Fairy", text: `Welcome to the Market of Visiting, ${name()}! Honey cakes 8, lantern oil 12, carrots 5, seeds 15, starlight jar 20. You have ${S.inventory.gold} gold.`, choices: [
      buy("honeyCake", 8, "🍰 Honey Cake"), buy("lanternOil", 12, "🏮 Lantern Oil"),
      buy("carrot", 5, "🥕 Carrot"), buy("seeds", 15, "🌱 Seeds"), buy("starlightJar", 20, "🏺 Starlight Jar"),
      { label: "Just visiting 👋", lines: [{ who: "Tobin the Market Fairy", text: "Visiting is the whole point. Come back any time." }] },
    ]}];
}
function inviteCheck() {
  if (S.act2.m4 === 1 && Object.keys(S.act2.invites).length >= 4) {
    S.act2.m4 = 2; S.act2.marketOpen = true; S.inventory.gems += 30;
    addStoryPage("The Market of Visiting", "A market is just visiting with excuses. Tobin cried when everyone came. Then he sold them jars.");
    setTimeout(() => toast("🎉 Quest complete: The Market of Visiting!<br>+30 gems 💎 · Tobin's shop is OPEN 🧺", 6000), 600);
    AudioMagic.chestJingle();
  }
  markDirty(); refreshHud();
}
function wickHints() {
  const key = objectiveText();
  if (S.act2.wickHintQuest !== key) { S.act2.wickHintQuest = key; S.act2.wickHintTier = 0; }
  S.act2.wickHintTier = Math.min(3, S.act2.wickHintTier + 1);
  const t = S.act2.wickHintTier;
  let text;
  if (S.questStep < 4) text = ["Notice who looks worried, and who looks proud, and who looks old and rooted. They each know a piece.",
    "Luma, Poppy, and Old Oak are all near the plaza. Flowers and trees talk here — try E near them.",
    "Talk to Luma, then Poppy and Old Oak, gather 3 glowing moonpetals, sprinkle them in the fountain."][t-1];
  else if (S.act2.m3 === 0) text = ["Someone old remembers how the village used to visit. Who keeps the Great Lantern?",
    "Elder Marigold waits by the plaza's north lanterns.", "Talk to Elder Marigold — she'll ask you to relight five dark houses."][t-1];
  else if (S.act2.m3 === 1) text = ["Dark lanterns mean someone inside stopped being visited. What do doors want?",
    "Look for unlit lanterns by the fairy houses. I can read doors: knockable ones glow when you're close.",
    `Knock on the dark houses (${S.act2.houses.length}/5 lit), listen to why, light each lantern.`][t-1];
  else if (S.act2.m4 < 2) text = ["A closed stall and a fairy polishing jars. What does a market actually need?",
    "Tobin needs people, not polish. Poppy, Biscuit, the twins, Old Oak — each wants a reason.",
    "Talk to Tobin, then invite Poppy, Biscuit, Wren & Willa, and Old Oak back to the market."][t-1];
  else text = ["The village glows. What's south, past the old road? I only know rumors — labeled as rumors.",
    "Rainbow Meadows is south. Denizens there have their own struggles. I haven't been. We'll learn together.",
    "Explore south into Rainbow Meadows, help who you find, and ask around. The story continues in the next piece."][t-1];
  startDialogue([{ who: "Wicka “Wick”", text }], wick.g.position.clone().add(new THREE.Vector3(0, 1, 0)));
  markDirty();
}
interactables.push(
  { id: "marigold", label: () => "💬 Talk to Elder Marigold", pos: () => marigold.g.position, r: 3.6,
    act: () => startDialogue(marigoldDialogue(), marigold.g.position.clone().add(new THREE.Vector3(0, 1.2, 0))) },
  { id: "tobin", label: () => S.act2.marketOpen ? "🧺 Tobin's Market — shop" : "💬 Talk to Tobin the Market Fairy",
    pos: () => new THREE.Vector3(11.2, 2, 0.2), r: 3.8,
    act: () => startDialogue(tobinDialogue(), new THREE.Vector3(11.2, 3.4, 0.2)) },
  { id: "wick", label: () => "🧚 Ask Wick", pos: () => wick.g.position, r: 3.2, act: () => wickHints() },
  { id: "wren", label: () => "💬 Found Wren!", pos: () => wren.g.position, r: 3.0,
    act: () => { const inv = S.act2.m4 === 1 && !S.act2.invites.twins;
      if (inv) { S.act2.invites.twins = true; }
      startDialogue([{ who: "Wren", text: inv ? "Found me! Willa's hiding too — find her and we'll BOTH come to market. Tobin promised honey cakes once. We remember." : "Found me! Hide-and-seek champions, me and Willa. Children still visit each other. That's why we're bright." }],
        wren.g.position.clone().add(new THREE.Vector3(0, 1, 0)), () => inviteCheck()); } },
  { id: "willa", label: () => "💬 Found Willa!", pos: () => willa.g.position, r: 3.0,
    act: () => { const inv = S.act2.m4 === 1 && !S.act2.invites.twins;
      if (inv) { S.act2.invites.twins = true; }
      startDialogue([{ who: "Willa", text: inv ? "You found us! Market! Market! Tell Tobin the twins are coming and we're bringing our appetites." : "Shh! I'm hiding. …Okay you found me. Wren hides better. Don't tell her I said that." }],
        willa.g.position.clone().add(new THREE.Vector3(0, 1, 0)), () => inviteCheck()); } },
  ...houseLanterns.map((l, i) => ({
    id: "house" + i, label: () => S.act2.houses.includes(i) ? `🏡 ${HOUSE_REASONS[i][0]}'s house (lit)` : "🚪 Knock — dark lantern",
    pos: () => new THREE.Vector3(l.x, 1.5, l.z), r: 3.4,
    act: () => { AudioMagic.bell(); startDialogue(houseDialogue(i), new THREE.Vector3(l.x, 3.2, l.z)); },
  })),
  { id: "interior-door", label: () => S.act2.m3 >= 2 ? "🏡 Enter Elder Marigold's house" : "🚪 A fairy house (dark)",
    pos: () => new THREE.Vector3(-9.4, 1.2, 8.6), r: 2.6,
    act: () => { if (S.act2.m3 >= 2) enterInterior(); else toast("Dark and quiet inside. Elder Marigold might know why the houses went dark."); } },
  { id: "interior-exit", label: () => "🌤️ Step back outside", pos: () => new THREE.Vector3(INT.x, 1.2, INT.z + 5.2), r: 3.2,
    act: () => exitInterior() },
  { id: "granny", label: () => "💬 Talk to Elder Marigold", pos: () => granny.g.position, r: 3.6,
    act: () => startDialogue([{ who: "Elder Marigold", text: "You came inside. Do you know how long since someone came inside? Sit. The kettle remembers how." },
      { who: "Elder Marigold", text: "Visiting is the whole spell, dear. Everything else is just… lighting." }],
      granny.g.position.clone().add(new THREE.Vector3(0, 1.2, 0))) },
);

let nearest = null, poppyOpen = 0;
function updatePrompt() {
  if (dialogue || !S.started) { $("prompt").hidden = true; $("talkBtn").hidden = true; nearest = null; return; }
  let best = null, bestD = 1e9;
  for (const it of interactables) {
    if (it.id === "wick") continue; // Wick is Q/button — she never steals the prompt (lb00006)
    if (it.when && !it.when()) continue;
    const p = it.pos(), d = Math.hypot(player.position.x - p.x, player.position.z - p.z);
    const score = d - (it.chestDef && !it.chestDef.opened() ? 1.4 : 0); // unopened chests win ties
    if (d < it.r && score < bestD) { best = it; bestD = score; }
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
    $("talkBtn").textContent = best.id.startsWith("chest-") ? "🎁 Open chest" : best.id.startsWith("petal") ? "🌙 Pick"
      : best.id.startsWith("pickup-") ? "✨ Gather" : best.id.startsWith("sign-") || best.id.startsWith("lore-") ? "🪧 Read"
      : best.id.startsWith("mend-") ? (S.mendUnlocked ? "✨ Mend" : "🌫️ Look") : "💬 Talk";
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
  lanternOil: { icon: "🏮", name: "Lantern Oil", desc: "For path lanterns and dark places. Wick approves.", usable: false },
  carrot: { icon: "🥕", name: "Carrot", desc: "Biscuit currency. Also a snack.", usable: true },
  seeds: { icon: "🌱", name: "Seeds", desc: "Planting comes later in the story. Keep them safe.", usable: false },
  dewdrop: { icon: "💧", name: "Dewdrop", desc: "For thirsty grey cousins. Watering is visiting.", usable: false },
  clover: { icon: "🍀", name: "Lucky Clover", desc: "Biscuit swears luck is visiting the right patches often.", usable: false },
  apple: { icon: "🍎", name: "Apple", desc: "Bramble the hedgehog, scholar of apples, would love this.", usable: true },
  songBubble: { icon: "🫧", name: "Song Bubble", desc: "An echo, caught. Pip the frog king needs one.", usable: false },
  lostPage: { icon: "📄", name: "Lost Page", desc: "Madame Hoot reads lost pages. Returning is the whole spell.", usable: false },
  bracelet: { icon: "🔔", name: "Aurelia's Bracelet", desc: "Turns listening into mending. Walk up to a faded place and press E to Mend it.", usable: true },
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
  if (key === "bracelet") { // the Mend spell itself: sparkles, never consumed
    sparkleBurst(player.position.x, 2.4, player.position.z, 0xc7a6ff, 80, 2.4);
    AudioMagic.mendChime();
    toast("🔔 The bracelet hums. Find a faded place, walk up close, and press E to Mend it.");
    return;
  }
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
function showJournalOld() {
  const q = S.questStep;
  const questHtml = q === 0
    ? `<p class="empty-note">No quests yet. Someone in the village surely needs a listener… try Luma the fairy by her lantern. ✨</p>`
    : `<div class="quest ${q >= 4 ? "done" : ""}"><b>⛲ The Dry Fountain</b><span class="st">${q >= 4 ? "✅ Done" : "⭐ Active"}</span>
       <p>${q >= 4 ? "The fountain sings again, and its flowers bloom pink. Luma gave you gems, a Starlight Jar, and honey cakes." : objectiveText()}</p></div>`;
  const a = S.aureliaStep;
  const aureliaHtml = a === 0 ? "" :
    `<div class="quest ${a >= 7 ? "done" : ""}"><b>🦄 Aurelia's Gift</b><span class="st">${a >= 7 ? "✅ Done" : "⭐ Active"}</span>
     <p>${a >= 7 ? "Aurelia's bracelet is yours, three faded places are awake, and the kingdom is remembering. One small place at a time."
       : objectiveText()}</p>
     <p>Clues: ${["luma", "poppy", "oak", "biscuit"].map(k =>
       `${S.aureliaClues[k] ? "💛" : "🤍"} ${{ luma: "Luma", poppy: "Poppy", oak: "Old Oak", biscuit: "Biscuit" }[k]}`).join(" · ")}
       ${S.bracelet ? `<br>Mended: ${S.mended.length}/3 — flower arch ${S.mended.includes("arch") ? "💛" : "🤍"} · forest lantern ${S.mended.includes("lantern") ? "💛" : "🤍"} · sleepy sapling ${S.mended.includes("sapling") ? "💛" : "🤍"}` : ""}</p></div>`;
  const pages = S.storyPages.length
    ? S.storyPages.map(p => `<div class="story-page"><b>${p.title}</b><br>${p.text}</div>`).join("")
    : `<p class="empty-note">Story Pages you discover by listening will be written here, in your own words.</p>`;
  const heart = kingdomHeart();
  openPanel("📖 " + name() + "'s Journal",
    `<h3>Quests</h3>${questHtml}${aureliaHtml}<h3>Story Pages</h3>${pages}
     <h3>Kingdom Heart</h3>
     <div class="heart-meter"><div class="heart-fill" style="width:${Math.round(heart / KINGDOM_HEART_MAX * 100)}%"></div></div>
     <p class="empty-note">${"💛".repeat(heart)}${"🤍".repeat(KINGDOM_HEART_MAX - heart)} ${heart}/${KINGDOM_HEART_MAX} — ${
       heart === 0 ? "the kingdom is sleepy and faded. Small kindnesses mend it."
       : heart < KINGDOM_HEART_MAX ? "the kingdom is waking, one small place at a time."
       : "Lantern Village and the Thick Forest glow again. More regions await…"}</p>`);
}
function showHelpOld() {
  openPanel("❓ How to Play", `<ul class="help-list">
    <li>🚶 <b>Walk:</b> WASD / arrow keys (desktop & iPad keyboard), or the round joystick</li>
    <li>🏃 <b>Run:</b> R key, Shift, or the Run button</li>
    <li>👀 <b>Look around:</b> drag on the screen — the camera eases back behind her as she walks</li>
    <li>🎁 <b>Chests:</b> walk up and press E, or tap the chest. 💧 <b>Water:</b> wade the shallows, swim the deep — she always crosses safely</li>
    <li>💬 <b>Talk:</b> walk up to someone, then E or the Talk button. Everyone can be talked to — even flowers and trees!</li>
    <li>🌲 <b>Explore:</b> the path south of the village winds into the Thick Forest. Follow the glowing rune-stones.</li>
    <li>✨ <b>Mend:</b> once Aurelia gives you her bracelet, walk up to a faded place and press E to wake it.</li>
    <li>📖 <b>Journal (J):</b> your quests and Story Pages</li>
    <li>🎒 <b>Bag (B):</b> your treasures — tap Use to try them</li>
    <li>🔊 <b>Sound:</b> tap the Sound button (Safari needs a tap)</li>
    <li>💾 Your story saves itself. Come back any time.</li>
    <li>💛 There is no way to lose. Listen, help, mend.</li></ul>`);
}
$("journalBtn").onclick = showJournal;
$("bagBtn").onclick = showBag;
$("helpBtn").onclick = showHelp;
$("wickBtn").onclick = () => { if (S.act2.wickJoined && !dialogue) wickHints(); else toast("🧚 Someone will join you soon — finish helping Luma first."); };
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
let camYaw = S.camYaw || 0, camPitch = 0.42, dragHoldUntil = 0;
addEventListener("keydown", e => {
  keys[e.key.toLowerCase()] = true;
  if (!S.started || openingActive) return;
  if (e.key.toLowerCase() === "e" && nearest && !dialogue && $("panel").hidden) nearest.act();
  else if (e.key.toLowerCase() === "e" && dialogue) $("bubbleNext").click();
  if (e.key.toLowerCase() === "r") setRun(!running);
  if (e.key.toLowerCase() === "q" && S.act2.wickJoined && !dialogue) wickHints();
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
const dragEnd = e => { if (dragging && e.pointerId === dragging.id) { dragging = null; dragHoldUntil = elapsed + 1.0; } };
addEventListener("pointerup", dragEnd);
addEventListener("pointercancel", dragEnd);
// click/tap a treasure chest: opens it when close, Wick points when far
{
  const ray = new THREE.Raycaster(); let downAt = null;
  canvas.addEventListener("pointerdown", e => { downAt = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  canvas.addEventListener("pointerup", e => {
    if (!downAt || openingActive || !S.started || dialogue || !$("panel").hidden) return;
    if (Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 9 || performance.now() - downAt.t > 450) return;
    const ndc = new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hits = ray.intersectObjects(CHEST_DEFS.map(d => d.g), true);
    if (!hits.length) return;
    let obj = hits[0].object, def = null;
    while (obj && !def) { def = CHEST_DEFS.find(d => d.g === obj); obj = obj.parent; }
    if (!def) return;
    const dist = Math.hypot(player.position.x - def.x, player.position.z - def.z);
    if (dist <= 4.4) openChest(def);
    else toast("🧚 Wick: “Treasure glints over there! Walk closer, then press E — or tap it again.”");
  });
}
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
    shopSign = makeSignBoard("corner-bookshop", "✦ The Corner Bookshop ✦",
      { boardH: 1.0, maxBoardW: 6.6, fontPx: 74, bg: "#46305c", fg: "#ffe9a8" });
    shopSign.position.set(0, 4.85, -4.95); add(shopSign);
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
  girl.bowM.color.setHex(0xff8fa3);
  girl.cape.visible = girl.circlet.visible = girl.bracelet.visible = false;
  girl.braceletGlow.intensity = 0;
}
function setKingdomClothes() {
  girl.dressM.color.setHex(0x5ec8c0); girl.sashM.color.setHex(0xff8fa3); girl.shoeM.color.setHex(0xe2725b);
  girl.bowM.color.setHex(0xff8fa3);
  girl.cape.visible = girl.circlet.visible = girl.bracelet.visible = false;
  girl.braceletGlow.intensity = 0;
}
function setMysticClothes() { // Aurelia's transformation: elevated mystic outfit
  girl.dressM.color.setHex(0x6a4ac9); girl.sashM.color.setHex(0xf2c14e); girl.shoeM.color.setHex(0xd9a441);
  girl.bowM.color.setHex(0xc7a6ff);
  girl.cape.visible = girl.circlet.visible = girl.bracelet.visible = true;
  girl.braceletGlow.intensity = 3.2;
}
function applyOutfit() { S.transformed ? setMysticClothes() : setKingdomClothes(); }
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
    if (openingPhase === "open" && phaseT > 3.0) showNameBox();
  }

  // walk cycle (same rig as the village) + arm overrides for the scene beats
  const swing = Math.sin(walkPhase) * 0.75 * moveBlend;
  girl.legL.rotation.x = swing; girl.legR.rotation.x = -swing;
  girl.armL.rotation.x = armLTarget !== null ? lerp(girl.armL.rotation.x, armLTarget, dt * 5) : -swing * 0.85;
  girl.armR.rotation.x = armRTarget !== null ? lerp(girl.armR.rotation.x, armRTarget, dt * 5) : swing * 0.85;
  player.position.y = Math.abs(Math.cos(walkPhase)) * 0.035 * moveBlend; // model-only bob, never camera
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
function showNameBox() {
  if (openingPhase === "name" && !$("nameBox").hidden) return;
  openingPhase = "name"; phaseT = 0;
  setCaption(null);
  $("sceneTap").hidden = true;
  $("nameBox").hidden = false;
  if (hadSave && S.name && !$("nameInput").value) $("nameInput").value = S.name;
  try { $("nameInput").focus({ preventScroll: true }); } catch { try { $("nameInput").focus(); } catch {} }
}
function tapGlowingBook() {
  if (!openingActive || openingPhase !== "glow") return;
  $("sceneTap").hidden = true;
  openingPhase = "pickup"; phaseT = 0;
  try { AudioMagic.enable(); refreshSoundBtn(); AudioMagic.sparkle(); } catch {}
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

let enteringWorld = false, enterStartedAt = 0;
function finishEnterUI(fresh) {
  $("openingUI").hidden = true; $("hud").hidden = false;
  $("fadeWhite").classList.remove("on");
  if (!finishEnterUI.toasted) {
    finishEnterUI.toasted = true;
    toast(fresh
      ? `✨ Welcome to Lantern Village, ${name()}!<br>Walk with WASD or the joystick. Luma the fairy is waiting by her lantern.`
      : `✨ Welcome back, ${name()}!<br>${objectiveText()}`, 5200);
  }
}
function enterWorld(fresh) {
  if (enteringWorld) return; // double-tap / Enter+click: one transition only
  if (fresh) {
    const nm = $("nameInput").value.trim().slice(0, 14);
    if (!nm) {
      $("nameBox").classList.remove("need-name"); void $("nameBox").offsetWidth;
      $("nameBox").classList.add("need-name");
      $("nameInput").placeholder = "Write your name here 💛";
      try { $("nameInput").focus({ preventScroll: true }); } catch {}
      return;
    }
    S = freshState(); S.name = nm; S.started = true;
    player.position.set(0, 0, 14); player.rotation.y = Math.PI; camYaw = 0; camPitch = 0.42;
    resetChestVisuals(); refreshPetals(); refreshPickups(); applyCousinVisuals();
    fountainMats.stone.color.setHex(0x9aa0a8); fountainMats.trim.color.setHex(0x8a9098);
    fountainWater.visible = fountainTopWater.visible = fountainDrops.visible = false;
    fountainFlowers.forEach(f => { f.petals.forEach(p => p.material = mat(0xb8bcc4)); f.g.scale.setScalar(0.95); });
    applyMendVisuals();
  } else {
    S.started = true;
    player.position.set(S.pos[0], 0, S.pos[1]); player.rotation.y = S.facing || Math.PI;
    camYaw = S.camYaw || 0; camPitch = 0.42;
  }
  enteringWorld = true; enterStartedAt = performance.now();
  openingActive = false; openingPhase = "done";
  try {
    applyOutfit();                     // ordinary -> kingdom clothes (or mystic, if transformed)
    applyMendVisuals();
    shop.visible = false;
    saveNow(); refreshHud(); document.body.classList.add("in-world");
  } catch (err) { console.warn("enterWorld visuals", err); }
  $("fadeWhite").classList.add("on");   // gold light takes her
  try { AudioMagic.bell(); } catch {}
  // UI swap is timer-based, never gated on rAF, audio, or transitionend —
  // and the watchdog below forces it if even this timer is throttled.
  setTimeout(() => finishEnterUI(fresh), 650);
  setTimeout(() => finishEnterUI(fresh), 2200);
}
const safeAudio = () => { try { AudioMagic.enable(); refreshSoundBtn(); } catch {} };
$("beginBtn").onclick = () => { enterWorld(true); safeAudio(); };
$("continueBtn").onclick = () => { enterWorld(false); safeAudio(); };
$("newStoryBtn").onclick = () => {
  $("choiceBox").hidden = true; startOpeningScene(); safeAudio();
};
$("nameInput").addEventListener("keydown", e => {
  if (e.key === "Enter") { e.preventDefault(); enterWorld(true); safeAudio(); }
  e.stopPropagation();
});
// Enter anywhere in the name phase also begins (focus may be on the button/body)
addEventListener("keydown", e => {
  if (e.key === "Enter" && openingActive && openingPhase === "name" && document.activeElement !== $("nameInput")) {
    e.preventDefault(); enterWorld(true); safeAudio();
  }
});
/* Watchdog (lb00007): wall-clock interval, independent of rAF visibility,
   audio unlock, and tap events. Forces any overstayed opening phase onward
   and completes the fade->village swap if its timers were throttled. */
{
  let seenPhase = openingPhase, phaseSince = performance.now(), repromptedAt = 0;
  setInterval(() => {
    const now = performance.now();
    if (enteringWorld) {
      if (now - enterStartedAt > 2500 && !$("openingUI").hidden) finishEnterUI(!!S.name);
      return;
    }
    if (!openingActive) return;
    if (openingPhase !== seenPhase) { seenPhase = openingPhase; phaseSince = now; return; }
    const action = openingWatchdogAction(openingPhase, now - phaseSince);
    if (!action) return;
    phaseSince = now;
    if (action === "reprompt") {
      if (now - repromptedAt > 14000) {
        repromptedAt = now;
        $("nameBox").classList.remove("need-name"); void $("nameBox").offsetWidth;
        $("nameBox").classList.add("need-name");
        if (document.activeElement !== $("nameInput"))
          try { $("nameInput").focus({ preventScroll: true }); } catch {}
      }
    } else if (action === "name") showNameBox();
    else if (action === "pickup") tapGlowingBook();
    else if (action === "glow") {
      openingPhase = "glow"; phaseT = 0;
      const tap = $("sceneTap"); tap.textContent = "✨ Tap the glowing book"; tap.hidden = false;
    } else { openingPhase = action; phaseT = 0; }
  }, 500);
}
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
const moveLatch = { active: false, ux: 0, uz: -1, wx: 0, wz: -1 };
let waterSinkY = 0, rippleTimer = 0;
const rabbitState = { mode: "pause", t: 2.5, from: rabbitPatches[0].clone(), to: rabbitPatches[1].clone(), hop: 0 };
const clock = new THREE.Clock();
let elapsed = 0, promptTimer = 0, autosaveTimer = 0;

/* Water ripples: expanding fading rings at the surface */
const ripples = [];
function spawnRipple(x, y, z) {
  const m = mesh(new THREE.RingGeometry(0.42, 0.55, 26),
    new THREE.MeshBasicMaterial({ color: 0xeaf7ff, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide }),
    x, y, z, false);
  m.rotation.x = -Math.PI / 2; scene.add(m);
  ripples.push({ m, life: 0 });
}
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
  const waterBefore = waterAt(player.position.x, player.position.z, S.fountainRepaired);
  if (moving) {
    // heading latched in world space (W = away from camera at input start);
    // camera then eases behind her without curving her path (lb00006)
    const latch = resolveMoveHeading(ix, iz, camYaw, moveLatch);
    const wx = latch.wx, wz = latch.wz;
    const speed = ((running || keys["shift"]) ? 8.2 : 4.6) * Math.min(mag, 1) * waterBefore.speedFactor;
    player.position.x += wx * speed * dt;
    player.position.z += wz * speed * dt;
    const targetFacing = Math.atan2(wx, wz);
    player.rotation.y = angleLerp(player.rotation.y, targetFacing, 1 - Math.pow(0.0001, dt));
    walkPhase += dt * ((running || keys["shift"]) ? 13 : 9.5) * (waterBefore.state === "swim" ? 0.62 : waterBefore.state === "wade" ? 0.8 : 1);
    moveBlend = Math.min(1, moveBlend + dt * 6);
    // camera faces where she walks: gentle yaw ease behind heading.
    // Drag-pan overrides; after release + 1s grace it eases back.
    if (!dragging && elapsed >= dragHoldUntil)
      camYaw = easeYawBehind(camYaw, wx, wz, dt);
    markDirty();
  } else { moveBlend = Math.max(0, moveBlend - dt * 6); moveLatch.active = false; }
  // collision: push out of circles, stay in world (not during the bookstore scene)
  for (const c of openingActive ? [] : colliders) {
    const dx = player.position.x - c.x, dz = player.position.z - c.z, d = Math.hypot(dx, dz), min = c.r + 0.42;
    if (d > 0.001 && d < min) { player.position.x = c.x + dx / d * min; player.position.z = c.z + dz / d * min; }
  }
  if (!openingActive) {
    const px = player.position.x, pz = player.position.z;
    const inForest = pz < -30 && Math.abs(px) < 28.5;
    if (inForest) {
      player.position.x = clamp(px, -28.5, 28.5);
      player.position.z = Math.max(pz, -92);
    } else {
      const pd = Math.hypot(px, pz);
      if (pd > WORLD_R - 1 && pz >= -34) { player.position.x *= (WORLD_R - 1) / pd; player.position.z *= (WORLD_R - 1) / pd; }
      else if (pz < -30) player.position.x = clamp(px, -28.5, 28.5);
    }
  }
  if (openingActive) updateOpening(dt, t);
  // walk cycle: limbs swing opposite, bob, dress sway — never moonwalks (facing = travel)
  const swing = openingActive ? 0 : Math.sin(walkPhase) * 0.75 * moveBlend;
  if (!openingActive) {
    const water = waterAt(player.position.x, player.position.z, S.fountainRepaired);
    window.__water = water;
    waterSinkY += (water.targetY - waterSinkY) * (1 - Math.pow(0.002, dt));
    if (water.state === "swim") {
      // swim: body lowered + leaned, alternating stroke, gentle bob — head
      // always above water, never drown, always able to cross and exit
      const stroke = Math.sin(walkPhase * 0.9);
      girl.armL.rotation.x = stroke * 1.7 * Math.max(moveBlend, 0.25);
      girl.armR.rotation.x = -stroke * 1.7 * Math.max(moveBlend, 0.25);
      girl.legL.rotation.x = Math.sin(walkPhase * 1.8) * 0.45 * moveBlend;
      girl.legR.rotation.x = -Math.sin(walkPhase * 1.8) * 0.45 * moveBlend;
      player.rotation.x += (0.38 - player.rotation.x) * (1 - Math.pow(0.01, dt));
      player.position.y = waterSinkY + Math.sin(t * 2.2) * 0.05;
    } else if (water.state === "wade") {
      girl.legL.rotation.x = swing * 0.8; girl.legR.rotation.x = -swing * 0.8;
      girl.armL.rotation.x = -swing * 0.7 - 0.25; girl.armR.rotation.x = swing * 0.7 - 0.25; // arms lift clear of the water
      player.rotation.x += (0.07 - player.rotation.x) * (1 - Math.pow(0.01, dt));
      player.position.y = waterSinkY + Math.abs(Math.cos(walkPhase)) * 0.04 * moveBlend;
    } else {
      girl.legL.rotation.x = swing; girl.legR.rotation.x = -swing;
      girl.armL.rotation.x = -swing * 0.85; girl.armR.rotation.x = swing * 0.85;
      player.rotation.x += (0 - player.rotation.x) * (1 - Math.pow(0.01, dt));
      player.position.y = waterSinkY + Math.abs(Math.cos(walkPhase)) * 0.09 * moveBlend + Math.sin(t * 1.8) * 0.012;
    }
    girl.dress.rotation.z = Math.sin(walkPhase) * 0.05 * moveBlend;
    girl.headG.rotation.y = Math.sin(t * 0.6) * 0.06 * (1 - moveBlend);
    girl.headG.rotation.x = water.state === "swim" ? -0.3 : 0;
    // ripples + splashes while in water
    if (water.state !== "dry") {
      rippleTimer -= dt;
      if (rippleTimer <= 0) {
        rippleTimer = moving ? 0.32 : 0.9;
        spawnRipple(player.position.x, water.surfaceY + 0.03, player.position.z);
        if (moving) sparkleBurst(player.position.x, water.surfaceY + 0.25, player.position.z, 0x9be7ff, 10, 0.9);
      }
    }
  }

  /* camera: smooth third-person follow */
  const camDist = 10.5;
  const cx = player.position.x + Math.sin(camYaw) * Math.cos(camPitch) * camDist;
  const cz = player.position.z + Math.cos(camYaw) * Math.cos(camPitch) * camDist;
  const cy = 1.8 + Math.sin(camPitch) * camDist;
  if (!openingActive) {
    // lb00005 camera fix: damped follow, fixed-height look target, stable
    // horizon. Camera Y depends only on pitch — walking adds zero bounce.
    if (!camera.userData.smooth) camera.userData.smooth = new THREE.Vector3(cx, Math.max(cy, 1.4), cz);
    const k = 1 - Math.pow(0.004, dt);
    camera.userData.smooth.x += (cx - camera.userData.smooth.x) * k;
    camera.userData.smooth.z += (cz - camera.userData.smooth.z) * k;
    camera.userData.smooth.y = Math.max(cy, 1.4);
    camera.position.copy(camera.userData.smooth);
    camera.lookAt(player.position.x, 2.1, player.position.z);
    window.__camY = camera.position.y;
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
  bees.forEach(b => { const a = t * b.sp + b.ph;
    b.g.position.set(b.cx + Math.cos(a) * b.r, 1.7 + Math.sin(t * 3.1 + b.ph) * 0.35, b.cz + Math.sin(a) * b.r);
    b.g.rotation.y = -a; });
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
  CHEST_DEFS.forEach(d => { if (d.opening && d.lid.rotation.x > -1.85) d.lid.rotation.x = Math.max(-1.85, d.lid.rotation.x - dt * 3.2); });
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

  /* Aurelia: gentle idle — breathing, mane/tail sway, ears, turns to the girl */
  {
    const aDist = Math.hypot(player.position.x - aurelia.g.position.x, player.position.z - aurelia.g.position.z);
    const breathe = 1 + Math.sin(t * 1.25) * 0.018;
    aurelia.body.scale.set(0.92 * breathe, 0.94 * breathe, 1.62);
    aurelia.mane.forEach((m, i) => { m.rotation.z = Math.sin(t * 0.9 + i * 0.8) * 0.07; m.rotation.x = Math.cos(t * 0.7 + i) * 0.05; });
    aurelia.tail.rotation.z = Math.sin(t * 0.8) * 0.16;
    aurelia.tail.rotation.x = Math.sin(t * 0.55) * 0.06;
    aurelia.legs.forEach((leg, i) => { leg.rotation.x += ((i % 2 ? 0.03 : -0.03) * Math.sin(t * 0.6 + i) - leg.rotation.x) * dt * 0.6; });
    const earTwitch = Math.sin(t * 0.7) > 0.97 ? Math.sin(t * 34) * 0.18 : 0;
    aurelia.headG.userData.earL.rotation.x = earTwitch;
    aurelia.headG.userData.earR.rotation.x = -earTwitch * 0.6;
    const targetYaw = aDist < 16 && !openingActive
      ? clamp(Math.atan2(player.position.x - aurelia.g.position.x, player.position.z - aurelia.g.position.z), -0.75, 0.75)
      : Math.sin(t * 0.22) * 0.18;
    aurelia.g.rotation.y = angleLerp(aurelia.g.rotation.y, targetYaw, 1 - Math.pow(0.02, dt));
    aurelia.headG.rotation.x = (dialogue && aDist < 8 ? 0.22 : 0.05) + Math.sin(t * 0.8) * 0.045; // bows her head to talk
    aurelia.headG.rotation.y = Math.sin(t * 0.4) * 0.08;
    aurelia.halo.material.opacity = 0.11 + Math.sin(t * 1.6) * 0.04;
    aurelia.ring.rotation.z = t * 0.12;
    aurelia.hornLight.intensity = 6 + Math.sin(t * 2.3) * 1.8;
    if (aDist < 18 && Math.random() < dt * 3)
      sparkleBurst(aurelia.g.position.x + rand(-1.6, 1.6), rand(0.6, 3.6),
        aurelia.g.position.z + rand(-1.6, 1.6), 0xffd9ec, 3, 0.3);
    // grove discovery moment
    if (S.started && !openingActive && !S.groveFound &&
        Math.hypot(player.position.x - GROVE.x, player.position.z - GROVE.z) < 11.5) {
      S.groveFound = true;
      if (S.aureliaStep === 2) S.aureliaStep = 3;
      addStoryPage("The Hidden Grove",
        "Past the rune-stones, where the birds stop singing, the trees lean away and make a quiet room. Fireflies thick as stars, a rainbow standing still, and in the middle of it all — Aurelia, the First Unicorn, half light herself.");
      sparkleBurst(GROVE.x, 3.2, GROVE.z - 2, 0xffd9ec, 130, 4.2);
      sparkleBurst(player.position.x, 2.2, player.position.z, 0xfff3b0, 70, 2.4);
      AudioMagic.groveSwell();
      toast("🦄✨ The Hidden Grove!<br>Aurelia, the First Unicorn, is waiting for you.", 5600);
      markDirty(); refreshHud();
    }
  }
  /* forest fireflies drift; zone lighting: dim forest, golden grove */
  if (forestFireflies) {
    const arr = forestFireflies.geometry.attributes.position;
    for (let i = 0; i < forestFireflyBase.length; i++) {
      const [x, y, z, ph] = forestFireflyBase[i];
      arr.setXYZ(i, x + Math.sin(t * 0.4 + ph) * 1.3, y + Math.sin(t * 0.75 + ph * 2) * 0.45,
        z + Math.cos(t * 0.34 + ph) * 1.3);
    }
    arr.needsUpdate = true;
  }
  if (!openingActive) {
    const forestF = clamp((-player.position.z - 32) / 20, 0, 1);
    const groveD = Math.hypot(player.position.x - GROVE.x, player.position.z - GROVE.z);
    const groveF = clamp((20 - groveD) / 14, 0, 1);
    const dim = forestF * (1 - groveF * 0.85);
    hemi.intensity = lerp(hemi.intensity, 0.95 - dim * 0.34 + groveF * 0.12, dt * 1.6);
    sun.intensity = lerp(sun.intensity, 1.9 - dim * 0.75 + groveF * 0.35, dt * 1.6);
    scene.background.lerp(new THREE.Color(groveF > 0.45 ? 0xbfe0f2 : dim > 0.45 ? 0x7fb8c9 : 0x9fd9f2), dt * 1.4);
    scene.fog.color.copy(scene.background);
    scene.fog.near = lerp(scene.fog.near, 55 - dim * 22 + groveF * 8, dt * 1.4);
    scene.fog.far = lerp(scene.fog.far, 130 - dim * 42 + groveF * 14, dt * 1.4);
    // shadows follow the girl (village, forest and grove alike)
    sun.position.set(player.position.x + 28, 42, player.position.z + 18);
    sun.target.position.set(player.position.x, 0, player.position.z);
    // mystic cape + bracelet life
    if (girl.cape.visible) {
      girl.cape.rotation.x = 0.06 + moveBlend * 0.34 + Math.sin(t * 2.2) * 0.03;
      girl.cape.rotation.z = Math.sin(walkPhase * 0.5) * 0.06 * moveBlend;
      girl.braceletGlow.intensity = 2.8 + Math.sin(t * 3.1) * 0.9;
      girl.circletGem.rotation.y = t * 1.8;
    }
  }

  /* Wick: companion follow (joins end of M2), glow-pings talkable denizens */
  wick.g.visible = S.act2.wickJoined && !openingActive;
  if (wick.g.visible) {
    const wx = player.position.x - Math.sin(player.rotation.y) * 1.6 + Math.cos(player.rotation.y) * 1.1;
    const wz = player.position.z - Math.cos(player.rotation.y) * 1.6 - Math.sin(player.rotation.y) * 1.1;
    const wk = 1 - Math.pow(0.01, dt);
    wick.g.position.x += (wx - wick.g.position.x) * wk;
    wick.g.position.z += (wz - wick.g.position.z) * wk;
    wick.g.position.y = 2.5 + Math.sin(t * 2.4) * 0.16;
    wick.g.rotation.y = angleLerp(wick.g.rotation.y, player.rotation.y, wk);
    const wf = Math.sin(t * 30) * 0.8;
    wick.wings[0].rotation.y = wf; wick.wings[1].rotation.y = -wf;
    wick.wings[2].rotation.y = wf * 0.8; wick.wings[3].rotation.y = -wf * 0.8;
    if (nearest && nearest.id !== "wick" && Math.random() < dt * 1.6) {
      const np = nearest.pos();
      sparkleBurst(np.x, np.y + 0.6, np.z, 0xffd9ec, 4, 0.35); // Wick's glow-ping: possibility, not solution
    }
    for (const def of CHEST_DEFS) {
      if (!def.opened() && Math.hypot(player.position.x - def.x, player.position.z - def.z) < 14
          && Math.random() < dt * 1.3)
        sparkleBurst(def.x, 1.5, def.z, 0xffd166, 5, 0.4); // treasure glints — Wick notices
    }
    if (!S.act2.meadowSeen && player.position.z < -36) {
      S.act2.meadowSeen = true; markDirty();
      toast("🧚 Wick: “Rainbow Meadows! I've only heard rumors. Look — the flowers lean toward the road, like they're listening for visitors.”", 5600);
    }
  }
  promptTimer -= dt;
  if (promptTimer <= 0) { promptTimer = 0.15; updatePrompt(); }
  positionBubble();
  if (saveTimer > 0) { saveTimer -= dt; if (saveTimer <= 0 && S.started && !openingActive) saveNow(); }
  autosaveTimer += dt;
  if (autosaveTimer > 6) { autosaveTimer = 0; if (S.started && !openingActive) saveNow(); }

  for (let i = ripples.length - 1; i >= 0; i--) {
    const r = ripples[i]; r.life += dt;
    const sc = 1 + r.life * 2.6; r.m.scale.set(sc, sc, 1);
    r.m.material.opacity = Math.max(0, 0.75 * (1 - r.life / 1.1));
    if (r.life >= 1.1) { scene.remove(r.m); r.m.geometry.dispose(); r.m.material.dispose(); ripples.splice(i, 1); }
  }
  renderer.render(scene, camera);
}

/* ---- lb00005 objective/journal/help (graph order M2→M3→M4) ---- */
function objectiveText() {
  if (S.questStep < 4) return [
    "✨ Talk to the fairy by the lantern — she looks worried.",
    `🌸 Ask Poppy the flower and Old Oak about the fountain. (${(S.clues.flower ? 1 : 0) + (S.clues.tree ? 1 : 0)}/2)`,
    `🌙 Gather moonpetals: ${S.petalsCollected.length}/3 — follow their glow!`,
    "⛲ Bring the moonpetals to the dry fountain.",
  ][S.questStep];
  if (S.act2.m3 === 0) return "🏮 Elder Marigold by the plaza lanterns remembers how the village used to visit. Ask her.";
  if (S.act2.m3 === 1) return `🏮 One Lantern at a Time: knock on the dark fairy houses, listen, relight. (${S.act2.houses.length}/5)`;
  if (S.act2.m4 === 0) return "🧺 Tobin's market stall is closed and he's polishing unsold jars. Help him reopen it.";
  if (S.act2.m4 === 1) return `🧺 The Market of Visiting: invite Poppy, Biscuit, Wren & Willa, and Old Oak back. (${Object.keys(S.act2.invites).length}/4)`;
  return "🌈 The market glows. Explore south into Rainbow Meadows, help who you find, and ask around — the kingdom is bigger than the village. (Ask Wick: Q)";
}
function showJournal() {
  const quests = [];
  quests.push(`<div class="quest ${S.questStep >= 4 ? "done" : ""}"><b>⛲ M2 · The Dry Fountain</b><span class="st">${S.questStep >= 4 ? "✅ Done" : "⭐ Active"}</span><p>${S.questStep >= 4 ? "The fountain sings. Wick joined you — she notices things." : objectiveText()}</p></div>`);
  if (S.questStep >= 4) quests.push(`<div class="quest ${S.act2.m3 >= 2 ? "done" : ""}"><b>🏮 M3 · One Lantern at a Time</b><span class="st">${S.act2.m3 >= 2 ? "✅ Done" : "⭐ Active"}</span><p>${S.act2.m3 >= 2 ? "Five houses lit, five reasons heard. Interiors are open." : objectiveText()}</p></div>`);
  if (S.act2.m3 >= 2) quests.push(`<div class="quest ${S.act2.m4 >= 2 ? "done" : ""}"><b>🧺 M4 · The Market of Visiting</b><span class="st">${S.act2.m4 >= 2 ? "✅ Done" : "⭐ Active"}</span><p>${S.act2.m4 >= 2 ? "Tobin's shop is open. A market is visiting with excuses." : objectiveText()}</p></div>`);
  if (S.bracelet) quests.push(`<div class="quest done"><b>🔔 A bracelet from far away</b><span class="st">✅ Kept</span><p>You carry a bracelet from an earlier telling. The road to its giver is long, and not yet built — nothing earned is ever taken away.</p></div>`);
  const pages = S.storyPages.length
    ? S.storyPages.map(p => `<div class="story-page"><b>${p.title}</b><br>${p.text}</div>`).join("")
    : `<p class="empty-note">Story Pages you discover by listening will be written here.</p>`;
  const heart = Math.min(4, (S.fountainRepaired ? 1 : 0) + (S.act2.m3 >= 2 ? 1 : 0) + (S.act2.m4 >= 2 ? 1 : 0) + (S.act2.meadowSeen ? 1 : 0));
  openPanel("📖 " + name() + "'s Journal",
    `<h3>Quests</h3>${quests.join("")}<h3>Story Pages</h3>${pages}
     <h3>Kingdom Heart</h3>
     <div class="heart-meter"><div class="heart-fill" style="width:${heart / 4 * 100}%"></div></div>
     <p class="empty-note">${"💛".repeat(heart)}${"🤍".repeat(4 - heart)} — the near kingdom is waking. Far regions still sleep.</p>`);
}
function showHelp() {
  openPanel("❓ How to Play", `<ul class="help-list">
    <li>🚶 <b>Walk:</b> WASD / arrow keys, or the round joystick</li>
    <li>🏃 <b>Run:</b> R key, Shift, or the Run button</li>
    <li>👀 <b>Look around:</b> drag on the screen — the camera eases back behind her as she walks</li>
    <li>🎁 <b>Chests:</b> walk up and press E, or tap the chest. 💧 <b>Water:</b> wade the shallows, swim the deep — she always crosses safely</li>
    <li>💬 <b>Talk:</b> walk up to someone, then E or the Talk button. Flowers and trees talk too!</li>
    <li>🧚 <b>Ask Wick (Q):</b> your fairy guide notices possibilities — talkable folk, knockable doors, glinting treasure. She reveals, never solves.</li>
    <li>🏮 <b>Knock:</b> dark houses want visitors. Listen to why before you light.</li>
    <li>🧺 <b>Market:</b> Tobin's shop sells honey cakes, lantern oil, carrots, seeds, jars.</li>
    <li>🌈 <b>Explore:</b> south on the old road lies Rainbow Meadows. Far beyond, forest patches — a promise for later.</li>
    <li>📖 <b>Journal (J)</b> · 🎒 <b>Bag (B)</b> · 🔊 <b>Sound</b> needs a tap on Safari</li>
    <li>💾 Your story saves itself. 💛 There is no way to lose. Listen, help, mend.</li></ul>`);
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
  saveNow, version: "lb00007", chests: CHEST_DEFS, openChest, creatures: CREATURE_TALK, signs: SIGNS, waterAt, get water() { return window.__water; }, aurelia, mendTargets, mendPlace, grantBracelet, objectiveText, get openingPhase() { return openingPhase; }, tapBook: tapGlowingBook, enterWorld, showNameBox, openingWatchdogAction,
};
