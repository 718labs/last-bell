// The Last Bell of the Listening Kingdom — terrain map + natural edge (lb00048).
// Terra Engine: vendored Three.js + dual-slot SaveSystem (@terra/engine-state).
// Clean game code; plain materials only (Desktop Safari lesson from Hell Creek).
import * as THREE from "three";
import { SaveSystem } from "@terra/engine-state";

const boot = (s, e) => { try { window.__boot?.(s, e); } catch {} };
/* lb00046 Desktop Safari fix. Root cause of the blue screen: ~90 runtime
   PointLights (one per fairy + one per interior fireplace + quest lights).
   Three.js bakes the light count into every shader; Safari/Metal shader
   compilation then hangs on the first frame, before boot("ready").
   Fixes: fairies/interiors use emissive glow, not lights; zero-intensity
   lights are invisible (not compiled); Desktop Safari (and ?plain=1) gets
   plain mode — no shadows, no MSAA, capped pixel ratio, no
   preserveDrawingBuffer (Hell Creek hc00018 lesson). */
const PLAIN = /[?&]plain=1/.test(location.search)
  || (/Macintosh/.test(navigator.userAgent) && /Safari\//.test(navigator.userAgent)
      && !/Chrome|Chromium|Edg\//.test(navigator.userAgent));
window.__plain = PLAIN;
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

/* ---- lb00008 pure logic: expanse terrain, soft bounds, quest gates ----
   Akito: "large expanses of land in every direction" + "varied landscapes
   not just flat land". One continuous heightfield: village/meadows stay
   flat (built pieces), beyond them rolling hills, a stream cut, a lake
   bowl, the Hollow dip and a rise. Dependency-free for the harness. */
const WORLD_BOUNDS = { minX: -345, maxX: 345, minZ: -1080, maxZ: 82 }; // lb00016 long road north
// lb00010 ruling (Akito): NO restricted areas — walk wherever. No quest or
// region gates, no invisible bounds. Only solid-object collision and the
// true edge of the land. Aurelia's grove is hidden by distance, forest and
// clues, never by a wall; her encounter stays unbuilt (not-yet dialogue).
const VIEW = { fogNear: 95, fogFar: 430, cameraFar: 1600, terrainSize: 1250 };
const LAKE = { x: 192, z: -128, rx: 42, rz: 26, surfaceY: -0.55 };
const HOLLOW = { x: 158, z: -72 };
const RISE = { x: 190, z: -52 };
const GLINT = { x: 95, z: -215 }; // far south in the forest: seen, not reached
/* lb00016 long road north (story-north = -z, past meadows/forest): wide
   varied expanses between regions, walkable everywhere. Rune-stones mark
   the old road; the hidden forest is hinted at the far arch, NOT entered;
   Aurelia/grove are not built, visible, or reachable. */
const NORTH = { rune1: { x: -14, z: -272 }, fernClearing: { x: 16, z: -298 },
  streamZ: -362, lake: { x: -152, z: -318, rx: 38, rz: 23, surfaceY: -0.5 },
  rune2: { x: 34, z: -412 }, bells: { x: 8, z: -438 }, arch: { x: -6, z: -505 },
  // lb00022 M11: silver stream, hoofprint trail, Silverhoof Hollow, rune 3
  silverZ: -578, hollow: { x: 34, z: -664 }, rune3: { x: 64, z: -716 },
  silverLake: { x: 168, z: -648, rx: 36, rz: 22, surfaceY: -0.5 } };
// lb00032 M13: Aurelia's grove beyond Fern's gap — reachable only after M12.
const GROVE = { x: 40, z: -1025, r: 30, gapX: 40, gapZ: -980, gateZ: -995 };
const groveUnlocked = S => !!(S && S.act3 && S.act3.m12 >= 2);
const inGrove = (x, z) => Math.hypot(x - GROVE.x, z - GROVE.z) < GROVE.r;
// Wick follows always — except she waits with Fern at the gap while the
// heroine enters the grove alone for M13; she rejoins after the bracelet.
const wickWaitsAtGap = (S, x, z) => groveUnlocked(S)
  && !(S.act3 && S.act3.m13 >= 2) && inGrove(x, z);
const silverStreamZ = x => NORTH.silverZ + 7 * Math.sin(x * 0.017 + 1.2);
const northStreamZ = x => NORTH.streamZ + 8 * Math.sin(x * 0.02 + 0.5);
const act3Stage = a => !a || a.m8 < 2 ? "m8" : a.m9 < 2 ? "m9" : a.m10 < 2 ? "m10" : a.m11 < 2 ? "m11" : "done";
const m8SuppliesReady = inv => inv.honeyCake >= 2 && inv.lanternOil >= 1;
const smoothstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const streamCenterX = z => 88 + 9 * Math.sin(z * 0.021 + 0.8);
const streamBedY = z => -1.05 + 0.45 * Math.sin(z * 0.03) - 0.55 * Math.exp(-Math.pow((z + 64) / 7, 2));
function terrainHeightAt(x, z) {
  // flat masks over already-built pieces (village, meadows, forest/grove
  // authored coords, interior, bookstore) so nothing built floats or sinks
  const village = 1 - smoothstep(46, 66, Math.hypot(x, z));
  const meadow = (1 - smoothstep(34, 52, Math.abs(x))) * smoothstep(-104, -92, z) * (1 - smoothstep(-38, -24, z));
  const forest = (1 - smoothstep(38, 56, Math.abs(x + 8))) * (1 - smoothstep(-104, -92, z)) * smoothstep(-248, -226, z);
  const interior = 1 - smoothstep(13, 22, Math.hypot(x - 90, z - 20));
  const shop = smoothstep(88, 104, z);
  const flat = Math.max(village, meadow, forest, interior, shop);
  const distCore = Math.hypot(Math.max(Math.abs(x) - 40, 0), Math.max(Math.abs(z + 25) - 62, 0));
  const amp = 0.3 + 0.7 * smoothstep(0, 95, distCore);
  let h = amp * (2.3 * Math.sin(x * 0.018 + 1.7) * Math.cos(z * 0.015 - 0.6)
    + 1.7 * Math.sin(x * 0.041 - 0.4) * Math.sin(z * 0.033 + 2.1)
    + 0.7 * Math.sin((x + z) * 0.07));
  const bumps = [[-120, 30, 55, 9], [-95, -72, 48, 7], [60, 48, 60, 6],
    [RISE.x, RISE.z, 34, 7.5], [118, -18, 42, 4.5], [218, -92, 50, 6],
    [-152, -18, 60, 10], [40, -128, 55, 5], [-60, 58, 52, 7], [150, 30, 58, 6.5],
    [-110, -262, 62, 11], [96, -286, 58, 9], [-64, -392, 66, 12], [128, -428, 60, 10],
    [-178, -452, 70, 13], [70, -492, 64, 9], [196, -330, 62, 11], [-216, -300, 58, 10],
    [-130, -600, 66, 12], [120, -596, 60, 10], [-80, -690, 70, 13], [150, -716, 64, 11], [10, -752, 72, 12]];
  for (const [bx, bz, br, bh] of bumps) {
    const d2 = (x - bx) * (x - bx) + (z - bz) * (z - bz);
    h += bh * Math.exp(-d2 / (2 * br * br * 0.36));
  }
  // Mushroom Hollow: a shaded dip; and a long shallow valley north of it
  h -= 2.1 * Math.exp(-((x - HOLLOW.x) ** 2 + (z - HOLLOW.z) ** 2) / (2 * 21 * 21));
  h -= 1.5 * Math.exp(-Math.pow((z + 6 - 0.1 * x) / 17, 2)) * smoothstep(30, 80, x);
  h *= (1 - flat);
  // stream cut: carved channel running south to the lake country
  if (z > -142 && z < 28 && flat < 0.9) {
    const d = Math.abs(x - streamCenterX(z));
    h = lerp(streamBedY(z), h, smoothstep(2.4, 8.5, d));
  }
  // Mirror Lake bowl
  const le = Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz);
  if (le < 1.3) h = lerp(-2.7, h, smoothstep(0.7, 1.2, le));
  // lb00016 north: gentle clearings at story beats, a second lake, and an
  // east-west stream the road must cross (wade/stepping stones, never harm)
  for (const c of [NORTH.rune1, NORTH.fernClearing, NORTH.rune2, NORTH.bells, NORTH.arch, NORTH.hollow, NORTH.rune3]) {
    const d = Math.hypot(x - c.x, z - c.z);
    h = lerp(0.4, h, smoothstep(13, 30, d));
  }
  const nl = Math.hypot((x - NORTH.lake.x) / NORTH.lake.rx, (z - NORTH.lake.z) / NORTH.lake.rz);
  if (nl < 1.3) h = lerp(-2.6, h, smoothstep(0.7, 1.2, nl));
  if (z < -300 && z > -430) {
    const d = Math.abs(z - northStreamZ(x));
    h = lerp(-1.15, h, smoothstep(2.6, 9, d));
  }
  // lb00022 silver stream + lake beyond the arch
  if (z < -520 && z > -640) {
    const d = Math.abs(z - silverStreamZ(x));
    h = lerp(-1.2, h, smoothstep(3.0, 10, d));
  }
  const sl = Math.hypot((x - NORTH.silverLake.x) / NORTH.silverLake.rx, (z - NORTH.silverLake.z) / NORTH.silverLake.rz);
  if (sl < 1.3) h = lerp(-2.6, h, smoothstep(0.7, 1.2, sl));
  // lb00032: Fern's gap + Aurelia's grove clearing + the path between
  h = lerp(0.4, h, smoothstep(24, 42, Math.hypot(x - GROVE.x, z - GROVE.z)));
  h = lerp(0.4, h, smoothstep(13, 30, Math.hypot(x - GROVE.gapX, z - GROVE.gapZ)));
  if (z < -958 && z > -1032) h = lerp(0.4, h, smoothstep(6, 15, Math.abs(x - GROVE.x)));
  // lb00048 natural world edge: the land itself rises into forested
  // foothills at the rim (east/west/north) and gentle dunes to the south
  // sea — no invisible wall, she walks up a slope that gets steep and
  // tree-thick, and Wick names it. Feet use this same function.
  h += 11 * smoothstep(330, 356, Math.abs(x));
  h += 11 * smoothstep(-1058, -1086, z);
  h += 3.5 * smoothstep(76, 94, z);
  return h;
}
function slopeSpeedFactor(x, z, wx, wz) {
  const slope = (terrainHeightAt(x + wx * 1.4, z + wz * 1.4)
    - terrainHeightAt(x - wx * 1.4, z - wz * 1.4)) / 2.8;
  return clamp(1 - slope * 0.6, 0.52, 1.16); // uphill slower, downhill a touch faster
}
// Soft bounds: far away, story-shaped. The south forest gate keeps the
// grove unreachable this slice; everywhere else the land just keeps going
// until Wick gently turns her back. Never a visible clamp wall.
function softBound(x, z) {
  let hit = null;
  if (x < WORLD_BOUNDS.minX) { x = WORLD_BOUNDS.minX; hit = "edge"; }
  if (x > WORLD_BOUNDS.maxX) { x = WORLD_BOUNDS.maxX; hit = "edge"; }
  if (z > WORLD_BOUNDS.maxZ) { z = WORLD_BOUNDS.maxZ; hit = "edge"; }
  if (z < WORLD_BOUNDS.minZ) { z = WORLD_BOUNDS.minZ; hit = "edge"; }
  return { x, z, hit };
}
const WHISPER_KEYS = ["oak", "biscuit", "morel", "daisies", "heron"];
const whisperCount = w => WHISPER_KEYS.filter(k => w && w[k]).length;
const canRevealName = w => whisperCount(w) >= 5; // Elder Marigold is last, gated
const hiddenVisible = (owned, on) => !!(owned && on);
function scrubName(text, questKnown) {
  if (questKnown) return text;
  return text.replace(/Aurelia, the First Unicorn/g, "A voice in the quiet")
    .replace(/Aurelia/g, "the First Listener")
    .replace(/the First Unicorn/g, "the First Listener");
}
// Which Act-II stage the objective should point at (pure; objectiveText words it)
function act2Stage(a) {
  if (a.m6 === 1 || a.m6 === 2) return "m6-" + a.m6;
  if (a.m5 < 5) return "m5-" + a.m5;
  if (a.m6 < 3) return "m6-0";
  if (a.m7 < 2) return "m7";
  return "done";
}
/* ---- end lb00008 pure logic ---- */

// Water: no walking ON water. Shallow = wade (slowed), deep = swim (body
// lowered, slower), never drown, always crossable. Ellipse depth profile.
/* lb00023 seasons (Alyssa) — engine-core candidate: in-world calendar.
   1 kingdom day = 50s, 7 days/season, 4 seasons/year (~23 min/year). */
const SEASONS = [
  { id: "spring", name: "Spring", icon: "🌸", leaf: 0x86d96b, mix: 0.4, fog: 0xd8f0e0 },
  { id: "summer", name: "Summer", icon: "☀️", leaf: 0x2f8c4f, mix: 0.3, fog: 0xcfe8ff },
  { id: "autumn", name: "Autumn", icon: "🍂", leaf: 0xd94f30, mix: 0.82, fog: 0xf5ddba },
  { id: "winter", name: "Winter", icon: "❄️", leaf: 0x9a8a7a, mix: 0.85, fog: 0xe4eef8 },
];
/* Per-world season config (Terra seasons plugin): each world sets its own
   calendar + palette; engine/plugin owns cycle, tinting, particles, ice. */
const SEASON_CONFIG = {
  world: "last-bell", daysPerSeason: 7, secondsPerDay: 50, startSeason: "spring",
  deciduous: true, evergreensUnchanged: true, leafFall: true, snowGroundRoofs: true,
  frozenWater: ["pond", "lake"], warmClothing: true,
};
const DAYS_PER_SEASON = SEASON_CONFIG.daysPerSeason, SECONDS_PER_DAY = SEASON_CONFIG.secondsPerDay;
function seasonAt(dayFloat) {
  const d = Math.max(0, dayFloat || 0);
  const idx = Math.floor(d / DAYS_PER_SEASON) % 4;
  return { ...SEASONS[idx], index: idx, dayOfSeason: Math.floor(d % DAYS_PER_SEASON) + 1,
    year: Math.floor(d / (DAYS_PER_SEASON * 4)) + 1 };
}
let currentSeason = seasonAt(0);
const seasonLine = () => ({
  spring: "Spring! The blossoms are showing off again.",
  summer: "Summer — the whole kingdom smells like warm grass and honey.",
  autumn: "Autumn. The trees are putting on their orange coats.",
  winter: "Winter. The ponds freeze hard enough to walk on — try it, carefully!",
})[currentSeason.id];
const WATER_BODIES = [
  { id: "village-pond", x: -16, z: -20, rx: 5.2, rz: 5.2, maxDepth: 1.5, surfaceY: 0.04 },
  { id: "mirror-pond", x: -16, z: -85, rx: 9.5, rz: 6.84, maxDepth: 1.7, surfaceY: 0.04 },
  { id: "fountain", x: 0, z: 0, rx: 2.85, rz: 2.85, maxDepth: 0.3, surfaceY: 0.88, flatFloorY: 0.6 },
  // lb00008: the stream cut east (wade, deep pool at the crossing) + Mirror Lake
  ...[-116, -92, -64, -40, -16, 8].map(z => ({ id: "stream" + z, x: streamCenterX(z), z,
    rx: 4.8, rz: 13, maxDepth: z === -64 ? 1.55 : 1.05, surfaceY: streamBedY(z) + 0.82 })),
  { id: "mirror-lake", x: LAKE.x, z: LAKE.z, rx: LAKE.rx * 0.92, rz: LAKE.rz * 0.92,
    maxDepth: 2.1, surfaceY: LAKE.surfaceY },
  ...[-245, -210, -175, -140, -105, -70, -35, 0, 35, 70, 105, 140, 175, 210, 245, 280, 315].map(x => ({ id: "north-stream" + x, x, z: northStreamZ(x),
    rx: 24, rz: 5.0, maxDepth: 1.05, surfaceY: -0.32 })),
  { id: "north-lake", x: NORTH.lake.x, z: NORTH.lake.z, rx: NORTH.lake.rx * 0.92,
    rz: NORTH.lake.rz * 0.92, maxDepth: 2.0, surfaceY: NORTH.lake.surfaceY },
  ...[-210, -140, -70, 0, 70, 140, 210, 280].map(x => ({ id: "silver-stream" + x, x, z: silverStreamZ(x),
    rx: 42, rz: 5.6, maxDepth: 1.1, surfaceY: -0.35 })),
  { id: "silver-lake", x: NORTH.silverLake.x, z: NORTH.silverLake.z, rx: NORTH.silverLake.rx * 0.92,
    rz: NORTH.silverLake.rz * 0.92, maxDepth: 2.0, surfaceY: NORTH.silverLake.surfaceY },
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
  // lb00023 winter: ponds + lakes freeze walkable (streams keep flowing)
  if (currentSeason.id === "winter" && /pond|lake/.test(best.id))
    return { ...best, state: "dry", ice: true, targetY: best.surfaceY, speedFactor: 1.12 };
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
/* ---- lb00009 pure logic: dialogue input freeze, keyboard, shop, name gate ----
   Akito playtest: clicking Buy panned the camera (drag stole the click and
   the bubble rode the still-settling camera); name prompt appeared twice;
   bookstore->village was a hard cut. Dependency-free for the harness. */
function uiBlocksWorld(dialogueOpen, panelOpen) { return !!(dialogueOpen || panelOpen); }
function dialogueKeyAction(key, choiceCount) {
  const k = String(key).toLowerCase();
  if (k === "escape") return { type: "close" };
  if (/^[1-9]$/.test(k)) {
    const i = +k - 1;
    return i < choiceCount ? { type: "choose", index: i } : { type: "none" };
  }
  // Enter/Space/E/right-arrow continue a plain line; with choices open they
  // do nothing, so Enter can never accidentally buy (number keys choose).
  if (["enter", " ", "e", "arrowright"].includes(k))
    return choiceCount > 0 ? { type: "none" } : { type: "advance" };
  return { type: "none" };
}
function applyBuy(inv, item, price) {
  if (inv.gold < price) return false;
  inv.gold -= price; inv[item] = (inv[item] || 0) + 1;
  return true;
}
// Exactly one name prompt per new story; Continue suppresses it entirely.
function nextNamePromptCount(count, suppressed) {
  return (suppressed || count >= 1) ? count : count + 1;
}
// Gold-light dissolve timeline (ms): fade in, swap at peak, fade out.
const DISSOLVE = { swapAt: 980, finishAt: 2050, watchdogSwapAt: 1500, watchdogFinishAt: 3200 };
function dissolveStage(elapsedMs, swapped) {
  if (elapsedMs >= DISSOLVE.finishAt) return "finish";
  if (!swapped && elapsedMs >= DISSOLVE.swapAt) return "swap";
  return swapped ? "fade-out" : "fade-in";
}
// Camera Y: heavy low-pass (tau 1.4s) + vertical rate cap. Her feet follow
// the heightfield and her model bobs; the camera inherits neither the step
// frequency nor raw terrain noise. Caller slope-anticipates the target by
// sampling ground ahead of her heading.
function cameraGroundStep(current, targetGround, dt) {
  const k = 1 - Math.exp(-dt / 1.4);
  const d = clamp((targetGround - current) * k, -0.55 * dt, 0.55 * dt);
  return current + d;
}
const cameraLookY = smoothedGround => smoothedGround + 2.1; // never her bob
// Collision: radial push-out = slide-around, never stick, never fling.
// Correction is capped per frame so even deep overlap resolves continuously.
/* ---- Door mechanic (engine core, every house, every world) ----
   Approach -> named prompt "E Knock" / "E Open door" / "E Close door".
   E swings the hinged door with a creak; she walks through the doorway
   only. Walls and glowing windows always block. Locked / nobody-home
   answers in a dialogue bubble. Same mechanic in and out. */
const doorPromptLabel = state => state === "open" ? "🚪 E Close door"
  : state === "welcome" ? "🚪 E Open door"
  : state === "locked" ? "🔒 E Knock — locked"
  : state === "nobody" ? "🌙 E Knock — nobody home" : "🚪 E Knock";
/* lb00018: enterable houses are OBVIOUS and welcome from the start (Akito
   could not find one he could enter: only Marigold's opened, and only after
   M3). Six houses have real interiors; the rest are clearly locked/nobody.
   Index = HOUSE_DEFS order: 0-3 village fairy, 4-8 mushroom Hollow, 9 fifth. */
const ENTERABLE_HOUSES = {
  0: { owner: "Elder Marigold", room: "Elder Marigold's cozy room", pad: [340, -340], exit: [-9.4, 6.5], host: "Elder Marigold", chest: "grannyRoom" },
  1: { owner: "Juniper", look: { dress: 0x74c0e8, hair: 0x6b4a36, scale: 1.12 }, room: "Juniper's house", pad: [400, -340], exit: [10, 7.4], host: "Juniper", chest: "juniperRoom", theme: "lanterns",
       wall: 0xe8f4ff, accent: 0x7a6fc9, line: "A visitor! An actual visitor, through my actual door. Sit, sit — the kettle has been practicing for this." },
  2: { owner: "Sorrel", look: { dress: 0x4a9c8c, hair: 0xd8d8d8, glasses: true, scale: 1.18 }, room: "Sorrel's house", pad: [460, -340], exit: [-12.3, -7.7], host: "Old Sorrel", chest: "sorrelRoom", theme: "garden",
       wall: 0xffe8f0, accent: 0x4a9c8c, line: "You knocked AND came in. Nobody does both anymore. Mind the garden books — I keep the outside inside, in case." },
  4: { owner: "Bram's Bakery", look: { dress: 0xe2725b, hair: 0x5d4630, scale: 1.1 }, room: "Inside Bram's Bakery", pad: [340, -400], exit: [150.7, -76.8], host: "Moss, Bram's apprentice", chest: "bakeryRoom", theme: "bakery",
       wall: 0xfff3e0, accent: 0xe2725b, line: "Warm, isn't it? Bram's outside, but the oven remembers visitors. Take a look around — flour on everything is normal." },
  5: { owner: "Pella", look: { dress: 0xc77dff, hair: 0x33241a, scale: 0.9 }, room: "Pella's house", pad: [400, -400], exit: [164.1, -78.6], host: "Pella's sister Wisp", chest: "pellaRoom", theme: "paths",
       wall: 0xf3e8ff, accent: 0xc77dff, line: "Pella's out walking her paths. I'm Wisp. Come in, come in — she leaves the lantern lit for exactly this." },
  3: { owner: "Tansy", look: { dress: 0xd9a441, hair: 0x33241a, cap: 0xe2725b, scale: 1.14 }, room: "Tansy's house", pad: [520, -340], exit: [12.5, -9.4], host: "Tansy the Quilt-Maker", chest: "tansyRoom", theme: "sewing",
       wall: 0xf3ffe8, accent: 0xd9a441, line: "Come in, come in — mind the quilts. Every square is a visit somebody paid me. Yours gets sewn in tonight, if you stay for tea." },
  6: { owner: "Old Morel", look: { dress: 0x8a9a5b, hair: 0xffffff, glasses: true, scale: 1.05 }, room: "Old Morel's house", pad: [460, -400], exit: [166.5, -64.2], host: "Old Morel's nephew Cap", chest: "morelRoom", theme: "feast",
       wall: 0xe8ffe8, accent: 0x4a9c8c, line: "Uncle Morel is out remembering feasts at people. Soup's on. Visiting is an ingredient, he says." },
  7: { owner: "Gilly", look: { dress: 0xffd166, hair: 0xe2725b, scale: 1.1 }, room: "Gilly's mushroom house", pad: [520, -400], exit: [149, -58.7], host: "Gilly the Glowcap Gardener", chest: "gillyRoom", theme: "garden",
       wall: 0xfff8e0, accent: 0xd9a441, line: "A visitor! The glowcaps told me — they lean toward good news. I tend every light in the Hollow. Sit, the soup is mostly mushrooms and entirely welcome." },
  8: { owner: "Fenwick", look: { dress: 0xff8fa3, hair: 0x6b4a36, cap: 0x4a7a8c, scale: 1.12 }, room: "Fenwick's mushroom house", pad: [580, -400], exit: [160.6, -85], host: "Fenwick the Toadstool Postman", chest: "fenwickRoom", theme: "post",
       wall: 0xffe8f0, accent: 0xff8fa3, line: "Post! Oh — a person, even better. I carried letters between every region, once. Now I sort them and wait. Yours is the first knock in ages, and it counts as mail." },
  9: { owner: "Mother Bramble", look: { dress: 0x5a4a8c, hair: 0xb8b8c8, glasses: true, scale: 1.2 }, room: "Mother Bramble's crooked house", pad: [580, -340], exit: [-92.5, -146.5], host: "Mother Bramble the Witch", chest: "witchRoom", theme: "potions",
       wall: 0xe8e0f4, accent: 0x7a6fc9, line: "Mind the crooked step, reader. The house leans because it is listening. Sit. Potions, or questions? Both cost the same: a little of your story." },
  11: { owner: "Sable the Tracker", look: { dress: 0x8a6248, hair: 0x33241a, cap: 0x4a9c8c, scale: 1.16 }, room: "Sable's root-burrow", pad: [700, -340], exit: [24, -652], host: "Sable the Tracker", chest: "sableRoom", theme: "paths",
       wall: 0xf3ead9, accent: 0x8a6248, line: "Soft feet, kind eyes. You followed the silver prints — or they followed you. Sit. Trackers read the ground the way you read that book." },
  12: { owner: "Grandmother Vetch", look: { dress: 0x63a86b, hair: 0xffffff, glasses: true, scale: 1.08 }, room: "Grandmother Vetch's root-burrow", pad: [760, -340], exit: [44, -654], host: "Grandmother Vetch", chest: "vetchRoom", theme: "garden",
       wall: 0xe8f4e0, accent: 0x4a9c8c, line: "A visitor, all the way past the silver stream. The Hollow stopped expecting knocks, dear. Yours just proved the trail still works both ways." },
  13: { owner: "Nettle", look: { dress: 0xffd166, hair: 0xe2725b, scale: 0.85 }, room: "Nettle's root-burrow", pad: [820, -340], exit: [34, -676], host: "Nettle the Young Tracker", chest: "nettleRoom", theme: "lanterns",
       wall: 0xfff3d6, accent: 0xd9a441, line: "You came through the arch! Nobody comes through the arch. Did the prints vanish on you? They do that. Glasses make them behave — Sable taught me." },
  14: { owner: "Prism", look: { dress: 0x9be7ff, hair: 0x5a4a8c, glasses: true, scale: 1.05 }, room: "Prism's crystal cottage", pad: [880, -340], exit: [-258, -172], host: "Prism the Crystal-Tuner", chest: "prismRoom", theme: "lanterns",
       wall: 0xe8f4ff, accent: 0x74c0e8, line: "A visitor, all the way west! Mind the crystals — they chime when they're happy, and they are very happy. Tea? It sings a little. Everything here does, when visited." },
  15: { owner: "Facet", look: { dress: 0xc77dff, hair: 0x33241a, cap: 0x9be7ff, scale: 0.88 }, room: "Facet's crystal cottage", pad: [940, -340], exit: [-314, -176], host: "Facet the Gem-Keeper", chest: "facetRoom", theme: "garden",
       wall: 0xf3e8ff, accent: 0xc77dff, line: "You knocked! Nobody knocks this far west. I keep the cave gems sorted by song. Ember sleeps in the cave — stories are dragon firewood, did you know?" },
  16: { owner: "Frost", look: { dress: 0xdff4ff, hair: 0xffffff, glasses: true, scale: 1.08 }, room: "Gardener Frost's ice cottage", pad: [1000, -340], exit: [-266, -404], host: "Gardener Frost", chest: "frostRoom", theme: "garden",
       wall: 0xeaf7ff, accent: 0x74c0e8, line: "Come in, come in — mind the icicles, they drip music when visited. Tea first, garden after. The garden has waited this long; it can wait for tea." },
  17: { owner: "Holly", look: { dress: 0xe63946, hair: 0x2e5e3a, cap: 0xffffff, scale: 0.85 }, room: "Holly's ice cottage", pad: [1060, -340], exit: [-306, -404], host: "Holly the Snow-Keeper", chest: "hollyRoom", theme: "feast",
       wall: 0xfff6f0, accent: 0xe63946, line: "A visitor in the Frozen Garden! I keep the snow swept and the cocoa warm. Knock any time — cold houses need warm guests." },
  18: { owner: "Marina", look: { dress: 0x2a9d8f, hair: 0x123a5c, glasses: false, scale: 1.05 }, room: "Marina's shell cottage", pad: [1120, -340], exit: [262, 22], host: "Marina the Tide-Keeper", chest: "marinaRoom", theme: "paths",
       wall: 0xe0f7fa, accent: 0x2a9d8f, line: "A visitor on the twilight shore! Mind the shells, they gossip. Tea tastes of sea air here — in a good way. Knock any time." },
  19: { owner: "Coral", look: { dress: 0xff8fa3, hair: 0x7a2a4a, cap: 0xffe6a3, scale: 0.85 }, room: "Coral's shell cottage", pad: [1180, -340], exit: [318, 22], host: "Coral the Shell-Collector", chest: "coralRoom", theme: "garden",
       wall: 0xfff0f3, accent: 0xff8fa3, line: "You knocked! On THIS shore! I collect shells that remember songs. Come in — the star-shards hum if you hold them right." },
  20: { owner: "Skyroot", look: { dress: 0x57b86b, hair: 0xf3ead9, glasses: true, scale: 1.12 }, room: "Elder Skyroot's canopy cottage", pad: [1240, -340], exit: [282, -238], host: "Elder Skyroot", chest: "skyrootRoom", theme: "lanterns",
       wall: 0xf3ead9, accent: 0x57b86b, line: "A visitor under the great trees! Come in — leaf tea, branch biscuits, and the whole canopy gossip. Knock any time, mystic." },
  21: { owner: "Breeze", look: { dress: 0xffd166, hair: 0x4a3226, cap: 0x57b86b, scale: 0.85 }, room: "Breeze's canopy cottage", pad: [1300, -340], exit: [318, -238], host: "Breeze the Lantern-Keeper", chest: "breezeRoom", theme: "music",
       wall: 0xfff8e0, accent: 0xffd166, line: "You knocked! Under MY tree! I keep the canopy lanterns — or I did, when they lit. Come in, come in, mind the leaf-glider by the door." },
  10: { owner: "Briar", look: { dress: 0x95d5b2, hair: 0x8a5a3c, cap: 0x7a6fc9, scale: 0.82 }, room: "Briar's house", pad: [640, -340], exit: [-18.6, 14.2], host: "Briar the Song-Keeper Boy", chest: "briarRoom", theme: "music",
       wall: 0xfff6e0, accent: 0x7a6fc9, line: "You came in! Nobody comes in. I keep the village songs in jars so they don't fade — listen, this one is almost still humming." },
};
const LOCKED_HOUSES = {}; // lb00019: every house welcome; refusal is rare + story-reasoned (tower/windmill only)
/* lb00019 feet exactly on the ground: the terrain mesh is a 235-seg grid
   over 1250u (5.3u cells) at height-0.07, so analytic height floats/sinks
   vs the visible mesh on banks. Bilinear over the same grid vertices =
   the mesh surface itself. Village disc (y=0) wins inside its radius. */
const TERRAIN_GRID = { size: 1250, seg: 235, ox: 35, oz: -150, lift: -0.07 };
function meshGroundY(x, z) {
  const step = TERRAIN_GRID.size / TERRAIN_GRID.seg;
  const gx = clamp((x - (TERRAIN_GRID.ox - TERRAIN_GRID.size / 2)) / step, 0, TERRAIN_GRID.seg - 0.001);
  const gz = clamp((z - (TERRAIN_GRID.oz - TERRAIN_GRID.size / 2)) / step, 0, TERRAIN_GRID.seg - 0.001);
  const ix = Math.floor(gx), iz = Math.floor(gz), fx = gx - ix, fz = gz - iz;
  const vx = i => TERRAIN_GRID.ox - TERRAIN_GRID.size / 2 + i * step;
  const vz = i => TERRAIN_GRID.oz - TERRAIN_GRID.size / 2 + i * step;
  const h00 = terrainHeightAt(vx(ix), vz(iz)), h10 = terrainHeightAt(vx(ix + 1), vz(iz));
  const h01 = terrainHeightAt(vx(ix), vz(iz + 1)), h11 = terrainHeightAt(vx(ix + 1), vz(iz + 1));
  const meshY = lerp(lerp(h00, h10, fx), lerp(h01, h11, fx), fz) + TERRAIN_GRID.lift;
  return Math.hypot(x, z) < 56 ? Math.max(meshY, 0) : meshY; // village ground disc
}
/* lb00019 fish: goldfish/minnows wander randomly (Akito), steer home when
   they stray past their water's edge. Pure step for the harness. */
function fishStep(f, dt, rnd) {
  f.heading += (rnd() - 0.5) * 2.4 * dt; // random wandering, never a fixed circle
  const dx = f.x - f.cx, dz = f.z - f.cz, d = Math.hypot(dx, dz);
  if (d > f.r) { // turn back toward home water
    const home = Math.atan2(-dx, -dz);
    let diff = home - f.heading;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    f.heading += clamp(diff, -2.2 * dt, 2.2 * dt);
  }
  f.x += Math.sin(f.heading) * f.speed * dt;
  f.z += Math.cos(f.heading) * f.speed * dt;
  return f;
}
/* lb00019 map regions: visited = discovered by walking there; unvisited
   stay fogged. No hidden-forest/Aurelia label ever (no spoiler). */
const MAP_REGIONS = [
  { id: "village", name: "Lantern Village", x: 0, z: 0, r: 42 },
  { id: "meadows", name: "Rainbow Meadows", x: 0, z: -68, r: 40 },
  { id: "hollow", name: "Mushroom Hollow", x: 158, z: -72, r: 34 },
  { id: "lake", name: "Mirror Lake", x: 192, z: -128, r: 46 },
  { id: "rise", name: "Hollow Rise", x: 190, z: -52, r: 26 },
  { id: "tower", name: "Silent Bell Tower", x: -140, z: 42, r: 34 },
  { id: "witchwood", name: "The Witchwood", x: -96, z: -150, r: 34 },
  { id: "longroad", name: "The Long Road", x: 0, z: -240, r: 60 },
  { id: "firstpatch", name: "First Forest Patch", x: -6, z: -285, r: 45 },
  { id: "northstream", name: "North Stream", x: 0, z: -362, r: 55 },
  { id: "bells", name: "Clearing of Bells", x: 8, z: -438, r: 45 },
  { id: "arch", name: "The Misty Arch", x: -6, z: -505, r: 40 },
  { id: "silverstream", name: "The Silver Stream", x: -6, z: -578, r: 50 },
  { id: "silverhoof", name: "Silverhoof Hollow", x: 34, z: -664, r: 48 },
  { id: "thirdstone", name: "The Third Stone", x: 64, z: -716, r: 40 },
  { id: "hiddenforest", name: "The Hidden Forest", x: 52, z: -860, r: 85 },
  { id: "grove", name: "Aurelia's Grove", x: 40, z: -1025, r: 34 },
  { id: "crystalcave", name: "Crystal Cave", x: -292, z: -205, r: 52 },
  { id: "oldestoak", name: "The Oldest Oak", x: 18, z: -880, r: 36 },
  { id: "frozengarden", name: "Frozen Garden", x: -285, z: -430, r: 56 },
  { id: "starlitshore", name: "Starlit Shore", x: 292, z: 42, r: 54 },
  { id: "canopy", name: "Canopy Village", x: 300, z: -262, r: 56 },
];
const regionAt = (x, z) => MAP_REGIONS.find(r => Math.hypot(x - r.x, z - r.z) < r.r) || null;
/* ---- lb00048 terrain map (Terra Engine core candidate) ----
   Akito: the old map was "a bunch of circles, white circles with question
   marks". A Terra world map renders the ACTUAL land: heightfield hillshade
   + biome tint + water + forest density + paths, sampled from the same
   world data the 3D scene is built from. Visited regions reveal full
   colour/detail; unvisited land stays fogged terrain — shape readable,
   names and houses hidden, no spoiler labels (grove included). */
const MAP_BOUNDS = { minX: -362, maxX: 362, minZ: -1096, maxZ: 104 };
const MAP_PATHS = [
  [[0, 20], [1.5, 12], [0, 5], [-2, -3], [2, -11], [6, -19], [4, -28], [0, -36]], // village
  [[0, -34], [6, -48], [-4, -62], [8, -76], [2, -88]], // meadow old road
  [[6, -54], [15, -56], [23, -58]], [[-2, -64], [-13, -65], [-21, -66]],
  [[4, -82], [-9, -84], [-22, -84]], [[8, -76], [15, -74], [19, -71]], // spurs
  [[26, -62], [48, -58], [70, -62], [88, -64], [112, -68], [134, -70], [150, -72], [168, -66], [190, -52]], // east to Hollow/rise
  [[158, -80], [166, -92], [174, -102]], // lake spur
  [[0, 34], [-34, 40], [-74, 38], [-112, 42], [-136, 42]], // west to Bell Tower
  [[0, -140], [-8, -186], [7, -226], [-14, -262], [2, -286], [16, -298], [4, -332],
   [-2, -360], [16, -390], [34, -412], [8, -438], [-2, -472], [-6, -500]], // long road north
  [[-6, -505], [-6, -545], [-4, -572], [2, -592], [14, -616], [26, -640], [34, -664],
   [44, -688], [64, -716]], // silver trail
  [[59, -722], [60, -758], [58, -790], [54, -835], [52, -880], [48, -920],
   [46, -950], [42, -980], [40, -1000], [40, -1025]], // hidden-forest winding clue path
];
const HIDDEN_PATH = MAP_PATHS[MAP_PATHS.length - 1];
/* lb00048 route clearance (Terra core): trees/rocks keep a minimum
   distance from every route SEGMENT (not just waypoints — point checks
   let trees land on the path between sparse waypoints and trap her). */
function distToRoutes(x, z) {
  let best = 1e9;
  for (const path of MAP_PATHS) for (let i = 0; i < path.length - 1; i++) {
    const [ax, az] = path[i], [bx, bz] = path[i + 1];
    const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz || 1;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / len2, 0, 1);
    const d = Math.hypot(x - (ax + dx * t), z - (az + dz * t));
    if (d < best) best = d;
  }
  return best;
}
const clearOfRoutes = (x, z, d = 8) => distToRoutes(x, z) >= d;
/* lb00049 landmark sightlines (Akito): Bell Tower was hidden by trees,
   Crystal Cave invisible at the edge, a sign half-blocked by a tree.
   No scattered tree inside a landmark clearing; houses/signs too. */
const LANDMARK_CLEARINGS = [
  [-140, 42, 38, "Silent Bell Tower"], [-292, -205, 44, "Crystal Cave"],
  [-285, -430, 38, "Frozen Garden"], [292, 42, 32, "Starlit Shore"],
  [158, -72, 30, "Mushroom Hollow"], [192, -128, 26, "Mirror Lake shore"],
  [0, 0, 24, "Lantern Village plaza"], [40, -1025, 34, "Aurelia grove"],
  [18, -880, 22, "Oldest Oak"], [-96, -150, 20, "Witchwood house"],
  [300, -262, 16, "Canopy Village centre"],
];
const SIGN_SPOTS = [[7.5,-88.5],[35,-58],[141,-69],[184,-57],[171,-99],[-134.5,39],
  [4.5,-196],[-6,-248],[3.5,-348],[14,-426],[1.5,-492],[3.5,-562],[22,-646],[54,-704],
  [63,-790],[57,-880],[51,-950],[44.5,-976],[-176,-128],[-272,-192],[-300,-300],
  [-285,-392],[238,8],[292,12],[238,-210],[300,-224],[12.2,1.5]];
function clearOfLandmarks(x, z) {
  for (const [lx, lz, r] of LANDMARK_CLEARINGS)
    if (Math.hypot(x - lx, z - lz) < r) return false;
  for (const [sx, sz] of SIGN_SPOTS)
    if (Math.hypot(x - sx, z - sz) < 8) return false;
  return true;
}
const MAP_FIELDS = [
  { name: "Lavender Field", x: -64, z: 52, w: 30, d: 20, color: [138, 111, 214] },
  { name: "Sunflower Field", x: 52, z: 62, w: 22, d: 16, color: [242, 193, 78] },
  { name: "Poppy Field", x: -52, z: -44, w: 20, d: 15, color: [226, 74, 91] },
  { name: "Bluebell Field", x: 56, z: -58, w: 20, d: 15, color: [91, 143, 226] },
  { name: "Daisy Field", x: -34, z: 82, w: 20, d: 15, color: [245, 245, 235] },
];
const _rectFall = (x, z, x1, x2, z1, z2, soft) => {
  const dx = Math.max(x1 - x, 0, x - x2), dz = Math.max(z1 - z, 0, z - z2);
  return 1 - smoothstep(0, soft, Math.hypot(dx, dz));
};
const _discFall = (x, z, cx, cz, r, soft) => 1 - smoothstep(r - soft, r + soft, Math.hypot(x - cx, z - cz));
function forestDensityAt(x, z) {
  let d = 0;
  // expanse forest belts (same rects the instanced trees were planted in)
  for (const [x1, x2, z1, z2] of [[-165, -60, -95, 62], [-165, 215, 34, 64], [222, 262, -150, 40],
      [-130, 175, -205, -112], [60, 215, 8, 60], [-165, -55, -95, 30]])
    d = Math.max(d, 0.75 * _rectFall(x, z, x1, x2, z1, z2, 26));
  d = Math.max(d, 0.9 * _rectFall(x, z, -120, 130, -330, -238, 78)); // first patch
  d = Math.max(d, 0.95 * _rectFall(x, z, -130, 140, -468, -378, 78)); // second patch
  d = Math.max(d, 1.0 * _rectFall(x, z, -170, 170, -1010, -512, 78)); // hidden forest
  d = Math.max(d, 0.85 * _discFall(x, z, -96, -150, 46, 20)); // Witchwood
  d = Math.max(d, 0.95 * _discFall(x, z, 300, -262, 58, 22)); // canopy old-growth
  d = Math.max(d, 0.55 * _discFall(x, z, 158, -72, 40, 18)); // Mushroom Hollow shade
  d = Math.max(d, 0.8 * _rectFall(x, z, -46, 30, -248, -96, 22)); // thick forest south of meadows
  // clearings/paths/water/village stay open
  const open = Math.max(_discFall(x, z, 0, 0, 52, 16),
    _rectFall(x, z, -34, 34, -96, -30, 14),
    _discFall(x, z, NORTH.bells.x, NORTH.bells.z, 24, 12),
    _discFall(x, z, NORTH.hollow.x, NORTH.hollow.z, 30, 14),
    _discFall(x, z, GROVE.x, GROVE.z, 30, 12),
    _discFall(x, z, LAKE.x, LAKE.z, 48, 14));
  return clamp(d * (1 - open * 0.92), 0, 1);
}
function mapRevealAt(x, z, areas) {
  let r = 0;
  for (const rg of MAP_REGIONS) {
    if (!(areas && areas[rg.id]) && rg.id !== "village") continue;
    const d = Math.hypot(x - rg.x, z - rg.z);
    r = Math.max(r, 1 - smoothstep(rg.r * 0.85, rg.r * 1.9, d));
  }
  return r;
}
const _mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
function mapTerrainColor(x, z, areas, seasonId) {
  const h = terrainHeightAt(x, z);
  const gx = terrainHeightAt(x + 3, z) - h, gz = terrainHeightAt(x, z + 3) - h;
  // height palette mirrors the 3D terrain vertex colours
  let c = _mix3([105, 189, 99], [143, 212, 122], clamp((h + 1) / 5, 0, 1));
  c = _mix3(c, [185, 217, 138], clamp((h - 4) / 7, 0, 1));
  const slope = Math.abs(gx) + Math.abs(gz);
  if (slope > 1.1) c = _mix3(c, [154, 149, 140], clamp((slope - 1.1) / 2.2, 0, 0.8)); // rock
  if (h > 9) c = _mix3(c, [168, 172, 160], clamp((h - 9) / 8, 0, 0.7)); // rim foothills
  // biome tints (region identity, still fogged until visited)
  c = _mix3(c, [63, 143, 87], 0.5 * _discFall(x, z, HOLLOW.x, HOLLOW.z, 36, 16));
  c = _mix3(c, [52, 110, 72], 0.55 * _discFall(x, z, -96, -150, 48, 20)); // Witchwood
  c = _mix3(c, [168, 150, 205], 0.5 * _discFall(x, z, -292, -205, 56, 22)); // Crystal Cave
  c = _mix3(c, [214, 238, 248], 0.72 * _discFall(x, z, -285, -430, 60, 24)); // Frozen Garden
  c = _mix3(c, [120, 104, 168], 0.55 * _discFall(x, z, 292, 42, 58, 24)); // Starlit Shore twilight
  c = _mix3(c, [38, 102, 66], 0.55 * _discFall(x, z, 300, -262, 60, 24)); // Canopy
  c = _mix3(c, [44, 112, 70], 0.5 * _rectFall(x, z, -170, 170, -1010, -512, 78)); // Hidden Forest
  c = _mix3(c, [150, 226, 150], 0.45 * _rectFall(x, z, -34, 34, -96, -30, 16)); // Meadows
  for (const f of MAP_FIELDS)
    if (Math.abs(x - f.x) < f.w / 2 && Math.abs(z - f.z) < f.d / 2 && seasonId !== "winter")
      c = _mix3(c, f.color, 0.62);
  // forest canopy darkens the land where trees actually stand
  c = _mix3(c, [34, 96, 58], forestDensityAt(x, z) * 0.62);
  // sandy shores + stream banks
  const w = waterAt(x, z, true);
  if (w.id) c = _mix3(c, seasonId === "winter" && /pond|lake/.test(w.id) ? [220, 240, 250] : [110, 190, 225], 0.9);
  else if (h < 0.25 && (Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz) < 1.25
      || Math.hypot((x - NORTH.lake.x) / NORTH.lake.rx, (z - NORTH.lake.z) / NORTH.lake.rz) < 1.25
      || Math.hypot((x - NORTH.silverLake.x) / NORTH.silverLake.rx, (z - NORTH.silverLake.z) / NORTH.silverLake.rz) < 1.25))
    c = _mix3(c, [233, 216, 168], 0.65);
  if (z > 92) c = _mix3(c, [96, 178, 220], smoothstep(92, 104, z)); // south sea
  else if (z > 84) c = _mix3(c, [238, 220, 178], smoothstep(84, 92, z) * 0.8); // sand
  // seasons on the map match seasons in the world
  if (seasonId === "winter") c = _mix3(c, [232, 242, 248], w.id ? 0.25 : 0.55);
  else if (seasonId === "autumn") c = _mix3(c, [222, 170, 96], forestDensityAt(x, z) * 0.45);
  // hillshade: light from the story-northwest, relief readable at a glance
  const shade = clamp(1 - (gx * 0.55 + gz * 0.8) * 0.16, 0.72, 1.22);
  c = c.map(v => clamp(v * shade, 0, 255));
  // fog of unvisited land: mist over real terrain, never blank circles
  const noise = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  const nv = (noise - Math.floor(noise) - 0.5) * 13; // ground texture
  c = [c[0] + nv, c[1] + nv, c[2] + nv * 0.6];
  const reveal = mapRevealAt(x, z, areas);
  const mist = [206, 216, 205];
  const fogged = _mix3(mist, c.map(v => clamp(v * 0.92 + 18, 0, 255)), 0.34);
  return _mix3(fogged, c, reveal);
}
/* lb00048 world edge: what the rim is made of, for Wick's line + harness */
function edgeKindAt(x, z) {
  if (z > WORLD_BOUNDS.maxZ - 6) return "sea";
  if (z < WORLD_BOUNDS.minZ + 8) return "forest-mountains";
  if (Math.abs(x) > WORLD_BOUNDS.maxX - 8) return "forest-mountains";
  return null;
}

/* lb00020 multiple quests active at once: main + side run in parallel,
   side quests never block main. Pure state read for the harness.
   state: active | done | locked. Journal lists ALL of them. */

/* lb00044 side quests S1-S32 (knowledge graph): data-driven, parallel,
   never block main. giver -> step spots -> return. Rewards every quest. */
const SIDE_DEFS = [
 { id:"s1", title:"🙈 Side · Hide-and-Seek", unlock:"start", repeat:true,
   objective:"Find Wren and Willa hiding in Lantern Village. Repeatable!",
   giver:[-16,12,"Wren & Willa","Hide-and-seek, reader! We hide, you find, Tobin pays us in honey cakes for being findable. Find us both — Willa first or me first, champions don't mind."],
   steps:[[-16,12,"🙈 Found Wren!","Found me! One twin down. Willa giggles when she's winning, listen for it."],
          [17,-14,"🙈 Found Willa!","You found us BOTH. Again! You're the best seeker since… ever. Tell Wren I said that. Actually don't, she'll be unbearable."]],
   reward:{gold:10}, done:"Champions found. Same time tomorrow? We hide better every day. (Mostly Willa.)" },
 { id:"s2", title:"🌸 Side · Poppy's Admirers", unlock:"start",
   objective:"Bring 3 admirers to Poppy in Lantern Village — ask Luma, Old Oak and Biscuit to admire her.",
   giver:[-5.2,6.8,"Poppy the Flower","Reader. I bloomed for the fountain and nobody clapped. Flowers bloom bigger when admired — it's science. Ask three friends to come admire me properly."],
   steps:[[4,4,"🌸 Ask Luma to admire Poppy","Admire Poppy? I already do, daily, out loud. Tell her Luma says her petals are PERFECT today."],
          [-9,-4,"🌳 Ask Old Oak to admire Poppy","Hmm. Poppy. Brightest bloom in the village, and I have seen ten thousand springs. Tell her the old tree said so."],
          [8,14,"🐰 Ask Biscuit to admire Poppy","Poppy? Best flower. Ten out of ten. Would not eat. Highest rabbit honor. Tell her!"]],
   reward:{gems:15,page:["Poppy, Admired","Poppy bloomed bigger the day three friends admired her out loud. Flowers, fairies, readers — everything grows toward being noticed kindly."]},
   done:"Did you SEE me bloom? Bigger! Admiration is fertilizer. Thank you, reader." },
 { id:"s3", title:"🥕 Side · Biscuit's Carrot Patch", unlock:"start",
   objective:"Plant, water and harvest Biscuit's carrot patch by the village edge.",
   giver:[8,14,"Biscuit the Rabbit","My carrot patch forgot how to carrot. Plant the seeds, water them, harvest — three visits, like everything good. I'll share. Rabbits share carrots with heroes."],
   steps:[[13,18,"🌱 Plant Biscuit's carrot seeds","Seeds in, snug as secrets. Now water — carrots drink compliments and actual water."],
          [13,18,"💧 Water the carrot patch","Splash! They heard that underground. One more visit and we harvest."],
          [13,18,"🥕 Harvest the carrots","CARROTS. Orange gold. Take five, hero. The patch remembers you now."]],
   reward:{item:["carrot",5]}, done:"Five carrots, as promised. Come back and we'll do the whole delicious cycle again sometime." },
 { id:"s4", title:"🏠 Side · The Empty House", unlock:"m3",
   objective:"Visit the faded fairy house west of the village, three times, until she remembers her name.",
   giver:[-30,26,"A Faded Voice","…oh. A knock. Nobody knocks. I was someone, once. Visit me again. Names come back to visited houses."],
   steps:[[-30,26,"🏠 Visit the faded house again","You came back. I remember… a garden. Ferns. My name had green in it. Once more, please."],
          [-30,26,"🏠 Visit a third time","Fern… light. FERNLIGHT. That's my name! Fernlight! Oh, reader, say it back so the house hears it."]],
   reward:{gems:25,page:["Fernlight","The empty house wasn't empty. She had just been unvisited so long she forgot her name. Three visits brought it back: Fernlight. Names come back to visited houses."]},
   done:"Fernlight. Fernlight! The lantern's lit, the kettle's on. You gave me my name back by knocking." },
 { id:"s5", title:"🏺 Side · Tobin's Jars", unlock:"m4",
   objective:"Collect 6 empty jars around Lantern Village and Rainbow Meadows for Tobin.",
   giver:[11.2,0.2,"Tobin the Market Fairy","Jars, reader! Starlight, honey, jam — everything good needs a jar, and mine wandered off during the quiet years. Six empty jars, scattered village and meadows. Shop discount forever if you find them."],
   steps:[[-14,16,"🏺 Pick up an empty jar","One jar, dusty but willing."],
          [15,8,"🏺 Pick up an empty jar","Two! This one smells of last summer's jam."],
          [-18,-8,"🏺 Pick up an empty jar","Three. Halfway, jar hero."],
          [6,-52,"🏺 Pick up an empty jar","Four — meadow jars catch better light."],
          [-10,-70,"🏺 Pick up an empty jar","Five! One more."],
          [12,-86,"🏺 Pick up an empty jar","Six! Tobin is going to polish these until they sing."]],
   reward:{gold:20,page:["Tobin's Jars","Six jars came home. Tobin polished each one like a small moon. A market is visiting with excuses, and jars are how visiting keeps."]},
   done:"SIX. All home. Discount forever, reader — market fairy's honor. Now, what shall we fill them with?" },
 { id:"s6", title:"💜 Side · Violetta's Courage", unlock:"m4",
   objective:"Walk with Violetta the violet to the daisy sisters in Rainbow Meadows. Walking, not running.",
   giver:[-16,-58,"Violetta the Violet","I'm Violetta. I whisper. The daisy sisters sing so loud and bright, and I want to tell them their song helped me bloom… but my voice is a violet voice. Walk with me? Slowly. Courage grows at walking pace."],
   steps:[[-8,-64,"💜 Walk with Violetta (slowly)","Step, step. Violets are brave in small increments. The sisters are just ahead — I can hear them."],
          [0,-72,"💜 Violetta speaks to the daisy sisters","Dai, Zia, Sy… your song. It reached my patch. I bloomed because of it. THANK YOU. …I said it. Out loud. In my whole voice."]],
   reward:{gems:15,page:["Violetta's Whole Voice","Violetta whispered all her life. Walking slowly beside a friend, she thanked the daisy sisters in her whole voice. Courage grows at walking pace."]},
   done:"I did it. And the sisters harmonized with ME. Violets can be heard, reader. You walked proof." },
 { id:"s7", title:"🌹 Side · Sir Rosalind Blooms", unlock:"m4",
   objective:"Bring Sir Rosalind the rose a honey cake and a compliment chain in Rainbow Meadows.",
   giver:[18,-78,"Sir Rosalind the Rose","I am Sir Rosalind, knight of the meadow, and I have not bloomed since the quiet. A knight requires two things: a honey cake for strength, and to be told, precisely, that she is magnificent."],
   steps:[[18,-78,"🍰 Give Sir Rosalind a honey cake","A cake. For a knight. I shall eat it with dignity and crumbs.",["honeyCake",1]],
          [18,-78,"🌹 Tell Sir Rosalind she is magnificent","Magnificent. PRECISELY the word. Stand back, reader. A knight blooms."]],
   reward:{gems:20}, done:"BLOOMED. Red as banners. The meadow is defended once more, and it smells wonderful." },
 { id:"s8", title:"🌈 Side · Halfway Rainbow", unlock:"m14",
   objective:"Stand where the meadow rainbow stops and Mend the grey flowers beneath it.",
   giver:[0,-68,"Wicka “Wick”","See the rainbow over the meadows? It stops halfway — rainbows land where flowers answer. The grey patch underneath needs Mend, brave reader."],
   steps:[[-22,-92,"✨ Mend the grey flowers under the rainbow","Color, rising like a held breath let go. The rainbow is reaching down… it LANDS. Whole rainbow!"]],
   reward:{gems:20,page:["The Whole Rainbow","The rainbow stopped halfway for years because the flowers underneath had gone grey. Mend them, and it lands. Rainbows are just light, visiting."]},
   done:"A whole rainbow, landing in flowers. That's the kingdom in one picture." },
 { id:"s9", title:"🦄 Side · Herd Trust", unlock:"m14",
   objective:"Quiet approach: bring 3 carrots to the unicorn herd's meadow edge, gently.",
   giver:[26,-96,"Wicka “Wick”","Unicorn hoofprints, fresh, at the meadow's far edge. The herd is shy since the quiet. Carrots, quiet feet, no running — trust is built in visits."],
   steps:[[30,-100,"🥕 Leave 3 carrots for the herd, quietly","You set them down and stepped back. From the trees: a soft whicker. Not today, not fleeing either. Trust, beginning.",["carrot",3]]],
   reward:{gems:25,page:["Herd Trust","The herd didn't come close. They also didn't run. Some friendships start as a whicker from the trees and carrots left kindly."]},
   done:"They ate every carrot. Aurelia says the herd talks about you. Kindly. That's unicorn for trust." },
 { id:"s10", title:"🏮 Side · Path Lanterns", unlock:"m6",
   objective:"Light 6 path lanterns in Mushroom Hollow with Pella.",
   giver:[163.5,-76.5,"Pella the Path-Lighter","My paths, reader. Six lanterns along the Hollow ways, dark since the quiet. Light them with me and the Hollow is safe to walk at any hour."],
   steps:[[150,-66,"🏮 Light a path lantern","One! The path remembers being a path."],
          [156,-84,"🏮 Light a path lantern","Two. Moths approve."],
          [166,-62,"🏮 Light a path lantern","Three. Halfway home."],
          [172,-78,"🏮 Light a path lantern","Four. The Hollow glows in pockets now."],
          [146,-76,"🏮 Light a path lantern","Five. One more, brave lighter."],
          [160,-92,"🏮 Light the last path lantern","SIX. Every path lit. The Hollow is a story again."]],
   reward:{gold:30}, done:"All six lit. Walk my paths any time — they're yours too now." },
 { id:"s11", title:"🌕 Side · Full-Moon Feast", unlock:"m16",
   objective:"Invite Lantern Village and Mushroom Hollow to one full-moon feast table.",
   giver:[151.5,-75.5,"Bram the Beaver","Full moon coming, mystic. Village and Hollow, one table, like the old days. Invite Elder Marigold for the village, Old Morel for the Hollow, then help me set the table."],
   steps:[[-9.4,6.5,"🌕 Invite Elder Marigold to the feast","A feast with the Hollow? Dear, I shall bring the good spoons and forty years of appetite."],
          [167.5,-70.5,"🌕 Invite Old Morel to the feast","Full moon. One table. I remember the recipe and the seating and the songs. The Hollow accepts."],
          [158,-72,"🌕 Set the feast table in the Hollow","Tables, lanterns, honey cakes, mushroom stew — and two villages' worth of laughter arriving down the paths."]],
   reward:{gold:30,gems:15,page:["The Full-Moon Feast","Village and Hollow at one table under a full moon. Bram cried into the stew, happily. Feasts are visiting with gravy."]},
   done:"Best feast since the quiet ended. Same moon next month, mystic. You're family now." },
 { id:"s12", title:"🍄 Side · Glowcap Ring", unlock:"m6",
   objective:"Talk to each glowcap child in the ring in Mushroom Hollow.",
   giver:[158,-72,"Wicka “Wick”","The glowcap children ring up in the Hollow, each one a small lantern with opinions. Talk to them all — the ring brightens when every child is heard."],
   steps:[[152,-80,"🍄 Talk to a glowcap child","I glow BEST. Tell the others."],
          [164,-80,"🍄 Talk to a glowcap child","No, I glow best. But we can share."],
          [158,-88,"🍄 Talk to a glowcap child","We practiced glowing together. Watch the ring!"]],
   reward:{gems:15}, done:"The whole ring, bright as a necklace. Children heard are children glowing." },
 { id:"s13", title:"⛵ Side · Captain Froth's Jetty", unlock:"m17",
   objective:"Help Captain Froth repair the jetty at Mirror Lake with his frog crew.",
   giver:[178,-103,"Captain Froth","Jetty's rotted, reader. Boats need somewhere to arrive, same as visitors. Haul planks with my crew — three loads — and Mirror Lake has a harbor again."],
   steps:[[184,-110,"🪵 Haul jetty planks with the frog crew","Heave! Frogs haul, reader steadies. One load down."],
          [184,-110,"🪵 Haul more planks","Two loads. The jetty remembers being a jetty."],
          [184,-110,"⛵ Finish the jetty","LAST PLANK. Boats can arrive. Visitors can arrive. Same thing, nearly."]],
   reward:{gold:30}, done:"A harbor again. First boat in gets named after you. Frog law." },
 { id:"s14", title:"🎵 Side · River Spirit's Song", unlock:"m17",
   objective:"Learn the River Spirit's three verses at Mirror Lake and sing them back.",
   giver:[192,-128,"The River Spirit","I keep three verses, listener. Learn them where the water bends, then sing them back to me — a song returned is a river remembered."],
   steps:[[182,-118,"🎵 Learn verse one","Verse one: water remembers every footstep kindly."],
          [202,-118,"🎵 Learn verse two","Verse two: what flows away returns as rain, visiting."],
          [192,-140,"🎵 Learn verse three","Verse three: listen first, and the river answers."],
          [192,-128,"🎵 Sing the three verses back","You sang them back. The lake is harmonizing. Raincall is yours, listener — gentle rain, when flowers ask."]],
   reward:{gems:25,page:["The River Spirit's Song","Three verses: water remembers footsteps, rain is returning, listen first. Sung back, the lake harmonized."]},
   done:"The river sings with you now. Raincall, whenever the flowers are thirsty." },
 { id:"s15", title:"🐟 Side · Heron's Hundred Fish", unlock:"m6",
   objective:"Listen to Heron at Mirror Lake list the fish he remembers. All of them.",
   giver:[178,-103,"Heron","I remember one hundred fish, reader. Names, tempers, favorite currents. Nobody has listened to the whole list since the quiet. Sit. It takes as long as it takes."],
   steps:[[178,-103,"🐟 Listen: fish 1–25","Goldie the brave, Mina the shy, Old Silver who jumped at moons… twenty-five, and Heron is just warming up."],
          [178,-103,"🐟 Listen: fish 26–75","…the twins who raced raindrops, the philosopher carp… seventy-five. Your legs are asleep. Your heart isn't."],
          [178,-103,"🐟 Listen: fish 76–100","…and last, the little one who listened back. One hundred. You stayed for all of them."]],
   reward:{gems:20,page:["Heron's Hundred Fish","Heron listed one hundred remembered fish and I stayed for every one. Listening to the end is a whole kind of love."]},
   done:"One hundred fish, remembered out loud. The lake feels fuller. So do I." },
 { id:"s16", title:"🦌 Side · Deer Paths", unlock:"m9",
   objective:"Follow Fern the deer on three of her forest paths.",
   giver:[-6,-300,"Fern the Deer","You walk softly now, reader. My paths are shortcuts the forest keeps for gentle feet. Follow me on three — walking, always walking."],
   steps:[[-14,-318,"🦌 Follow Fern's first path","Soft ground, silver light. The forest lets you through."],
          [2,-336,"🦌 Follow Fern's second path","Between the roots, under the arch. You are learning deer."],
          [-6,-356,"🦌 Follow Fern's third path","Three paths walked. The forest knows your feet now, and trusts them."]],
   reward:{gems:20}, done:"Deer paths are yours. Walk soft, and the forest is always shorter than it looks." },
 { id:"s17", title:"🌲 Side · Tree Spirit Walk", unlock:"m14",
   objective:"Walk the hidden forest with the tree spirits — three quiet clearings, glasses on.",
   giver:[52,-860,"Wicka “Wick”","Tree spirits, brave reader. They only walk with listeners, and only in the quiet clearings. Glasses on, soft feet, three clearings."],
   steps:[[38,-838,"🌲 Walk with the tree spirits","Tall, translucent, kind. They don't speak. Walking together is the conversation."],
          [64,-866,"🌲 Walk deeper with the spirits","Roots remember every footstep that ever visited. Yours are welcome here."],
          [46,-896,"🌲 The spirits' last clearing","They bow — trees bowing is slow and enormous — and leave you a spirit lantern's glow."]],
   reward:{gems:25,page:["Walking With Trees","The tree spirits never spoke. They walked with me through three clearings, and that was the whole conversation. Some listening is just keeping company."]},
   done:"Spirit-walked. The forest will always make room for your feet now." },
 { id:"s18", title:"🛤️ Side · The Old Road", unlock:"m14",
   objective:"Walk the old road from Lantern Village toward the grove, visiting its waymarks.",
   giver:[0,-20,"Wicka “Wick”","The old road, village to grove — the way everyone used to visit. Walk it and touch the waymarks. The road remembers being walked."],
   steps:[[0,-120,"🛤️ Touch the first waymark","Worn smooth by generations of visiting hands."],
          [0,-300,"🛤️ Touch the forest waymark","Spirits line the way here, faint and approving."],
          [20,-700,"🛤️ Touch the silver waymark","Nearly there. The road hums under your feet like a held note."],
          [40,-1000,"🛤️ Touch the grove waymark","Village to grove, walked whole. Somewhere ahead, a unicorn lifts her head, pleased."]],
   reward:{gems:30,page:["The Old Road","I walked the old road whole, village to grove, touching every waymark. Roads are visiting, paved."]},
   done:"The whole road, walked. That's how kingdoms stay kingdoms." },
 { id:"s19", title:"🎐 Side · Tune the Choir", unlock:"m19",
   objective:"Chime the crystal choir in bell-tune order in the Crystal Cave.",
   giver:[-292,-205,"Prism the Crystal-Tuner","The crystal choir is out of tune, reader — each crystal a note, all of them sulking. Chime them in bell order: low, middle, high, and home."],
   steps:[[-300,-212,"🎐 Chime the low crystal","DONG. Low and true."],
          [-292,-218,"🎐 Chime the middle crystal","Ding. The cave is listening."],
          [-284,-212,"🎐 Chime the high crystal","Ting! Sparkles fall like slow snow."],
          [-292,-198,"🎐 Chime the home crystal","Home note. The choir harmonizes — verse two of the bell tune, remembered."]],
   reward:{gems:25}, done:"In tune! Ember hums along in her sleep. Beautiful work, tuner." },
 { id:"s20", title:"🐉 Side · Ember's Stories", unlock:"m19",
   objective:"Tell Ember the baby dragon five stories from your Story Pages in the Crystal Cave.",
   giver:[-292,-205,"Ember the Baby Dragon","Stories are dragon firewood, reader. Tell me five from your pages and watch me grow. One at a time — savoring is a dragon skill."],
   steps:[[-292,-205,"🐉 Tell Ember a story (1/5)","Ember's eyes go round. A tiny flame of delight. More."],
          [-292,-205,"🐉 Tell Ember a story (2/5)","She acts out the brave parts with her tail."],
          [-292,-205,"🐉 Tell Ember a story (3/5)","Warmth spreads through the cave like a held note."],
          [-292,-205,"🐉 Tell Ember a story (4/5)","Ember is visibly bigger. Stories do that."],
          [-292,-205,"🐉 Tell Ember a story (5/5)","FIVE. Ember stretches wings that weren't that big yesterday. Flight is coming, reader."]],
   reward:{gems:30,page:["Ember's Stories","Five stories told, one dragon grown. Stories are firewood, and listening is the hearth."]},
   done:"Grown on stories. When I fly over the festival, I'll think of your voice." },
 { id:"s21", title:"🧤 Side · Gardener Frost's Tools", unlock:"m20",
   objective:"Fetch Gardener Frost's thawed tools: trowel, shears and watering can.",
   giver:[-285,-430,"Gardener Frost","My tools froze where I dropped them the year the visiting stopped. Trowel, shears, watering can — thawed now, scattered in the garden. Fetch them, mystic, and the garden shop opens."],
   steps:[[-296,-420,"🧤 Pick up Frost's trowel","Trowel, thawed and eager."],
          [-274,-438,"✂️ Pick up Frost's shears","Shears, snipping at the air, remembering roses."],
          [-285,-446,"🪣 Pick up Frost's watering can","The can hums. Bottomless, like visiting."]],
   reward:{gold:25,item:["wateringCan",1]}, done:"Tools home, garden open. The watering can is yours — it never empties, like visiting." },
 { id:"s22", title:"🧊 Side · Ice Flower Dreams", unlock:"m20",
   objective:"Talk to 5 ice flowers in the Frozen Garden before they melt into spring.",
   giver:[-285,-430,"Wicka “Wick”","Ice flowers dream all winter, brave reader, and melt into spring remembering. Talk to five before the thaw finishes — dreams are worth hearing."],
   steps:[[-298,-436,"🧊 Talk to an ice flower","I dreamed I was a bell. When I melt, I'll ring a little."],
          [-272,-424,"🧊 Talk to an ice flower","I dreamed of bees. Tell spring I'm ready."],
          [-290,-452,"🧊 Talk to an ice flower","Cold is just slow, not sad. Remember that."],
          [-276,-448,"🧊 Talk to an ice flower","Melt order: smallest first. We're brave in sequence."],
          [-300,-418,"🧊 Talk to the last ice flower","You listened to all of us. Spring will know your name."]],
   reward:{gems:25,page:["Ice Flower Dreams","Five ice flowers told me their dreams before melting. Cold is just slow, not sad. Spring will know my name."]},
   done:"Five dreams heard. The garden melts kinder for being listened to." },
 { id:"s23", title:"🗼 Side · Old Salt's Beacon", unlock:"m21",
   objective:"Bring lantern oil to Old Salt's beacon at Starlit Shore and Mend it alight.",
   giver:[292,42,"Old Salt","Beacon's dark, reader. Ships' lights used to answer it. Lantern oil and a Mend, and the shore shines for whoever sails the twilight.",],
   steps:[[300,54,"🏮 Pour lantern oil in the beacon","Oil in. The beacon remembers being thirsty.",["lanternOil",1]],
          [300,54,"✨ Mend the beacon alight","LIGHT. Out over the twilight water — and far away, small lights answer. Ships. Visiting, by sea."]],
   reward:{gold:40}, done:"Beacon lit, ships answering. The shore is a door again, reader." },
 { id:"s24", title:"🌙 Side · Moon Rabbit Cakes", unlock:"m21", repeat:true,
   objective:"Bring starlight to the moon rabbits at Starlit Shore. Repeatable small joy.",
   giver:[284,30,"Wicka “Wick”","Moon rabbits! Glasses-only, cake-obsessed. A starlight jar's glow and they'll bake you a moon cake. Repeatable joy, brave reader."],
   steps:[[284,30,"🌙 Share starlight with the moon rabbits","Tiny paws, tiny aprons, enormous seriousness. A moon cake emerges, still warm from moonlight.",["starlightJar",1]]],
   reward:{item:["honeyCake",1],gems:5}, done:"Moon cake received. The rabbits bow. Small joys are still joys." },
 { id:"s25", title:"🛗 Side · Pip's Lift", unlock:"m22",
   objective:"Repair the canopy rope lift: rope from the Hollow, pulley from Tobin.",
   giver:[300,-262,"Pip the Canopy Rigger","Lift's broken, reader — rope rotted, pulley wandered. Rope from Bram's Hollow stores, pulley from Tobin's jars-and-everything shop. Then the canopy is everyone's."],
   steps:[[151.5,-75.5,"🪢 Get lift rope from Bram","Lift rope? For Pip? Flax and patience — take it, and tell that rigger the Hollow says hello."],
          [11.2,0.2,"⚙️ Get a pulley from Tobin","A pulley! I knew I kept one. Jars, pulleys, ribbons — Tobin's has everything visiting needs."],
          [300,-262,"🛗 Repair the canopy lift","Rope, pulley, knots tied while listening. The lift RISES. Canopy access for everyone."]],
   reward:{gold:30}, done:"Lift repaired! Up and down, village to canopy. Visiting, vertical." },
 { id:"s26", title:"🎐 Side · Chime Tuning", unlock:"m22",
   objective:"Tune the 4 canopy chimes in Canopy Village.",
   giver:[300,-262,"Elder Skyroot","Four chimes, reader, each a verse of the bell tune. Tune them branch by branch and the canopy sings in order."],
   steps:[[288,-250,"🎐 Tune chime one","Verse one, clear as morning."],
          [312,-250,"🎐 Tune chime two","Verse two answers."],
          [288,-274,"🎐 Tune chime three","Verse three, deep and kind."],
          [312,-274,"🎐 Tune chime four","Verse four. The whole canopy harmonizes — the bell tune, whole."]],
   reward:{gems:25}, done:"Four chimes in tune. The birds will learn it from the branches now." },
 { id:"s27", title:"🌳 Side · Skyroot's Winter", unlock:"m22",
   objective:"Tell Elder Skyroot of 5 healed heart-places so the canopy bridges stay down all winter.",
   giver:[300,-262,"Elder Skyroot","Winter coming, reader. We used to raise the bridges against the cold — and the quiet. Convince me the kingdom is healed enough to leave them down: tell me of five heart-places awake."],
   steps:[[300,-262,"🌳 Tell Skyroot: the hearth","The Hollow hearth sings again? Then winter has somewhere warm to visit."],
          [300,-262,"🌳 Tell Skyroot: the waterfall","The waterfall restarted. Rivers don't lie about healing."],
          [300,-262,"🌳 Tell Skyroot: the heart-crystal","Ember warm, crystal lit. The cave glows again."],
          [300,-262,"🌳 Tell Skyroot: the frozen garden","Frost's garden melted gentle. Even winter is visiting now."],
          [300,-262,"🌳 Tell Skyroot: the fallen stars","Stars returned, Moon Lady smiling. Five, reader. FIVE. The bridges stay DOWN."]],
   reward:{gold:35,page:["Bridges Stay Down","Five healed places convinced Elder Skyroot: canopy bridges stay down all winter. Open is a decision you make with evidence and love."]},
   done:"Bridges down, all winter. The canopy shop opens to everyone. You argued like a tree: patiently, with roots." },
 { id:"s28", title:"🔔 Side · Keeper Bellamy's Dusting", unlock:"m24",
   objective:"Help Keeper Bellamy dust the Last Bell and hear the last ringing's story.",
   giver:[-132.5,48,"Keeper Bellamy","Dusting the bell, reader — forty years of dawns in the dust. Help me, and I'll tell you about the last ringing. Some stories need hands busy to be told."],
   steps:[[-140,47.4,"🧹 Dust the Last Bell with Bellamy","Dust falls like slow snow. Underneath: gold, patient, waiting. Bellamy tells it all — the year of unanswered dawns."]],
   reward:{gems:20,page:["The Last Ringing","Bellamy rang a year past the listening. Nobody was cruel; they just stopped visiting, then stopped hearing. Dusting the bell, he smiled anyway. Keepers keep hope polished."]},
   done:"Clean bell, told story. When the rope comes, reader, we'll be ready." },
 { id:"s29", title:"🎼 Side · Maestro's Half-Tune", unlock:"m14",
   objective:"Carry Maestro's half-tune to three choirs: daisies, crystals, canopy chimes.",
   giver:[0,-80,"Maestro the Songbird","I have half a tune, reader, and half-tunes ache. Carry it to three choirs — daisies, crystals, canopy chimes — and bring back what they answer."],
   steps:[[0,-72,"🎼 Carry the half-tune to the daisy choir","The daisies harmonize instantly. One answer, petal-bright."],
          [-292,-205,"🎼 Carry the half-tune to the crystal choir","Crystals ring the missing notes back, cave-bright."],
          [300,-262,"🎼 Carry the half-tune to the canopy chimes","Chimes complete the phrase. The half-tune is whole, reader."]],
   reward:{gems:25}, done:"Whole tune, three choirs. The birds are ready to learn it from you now." },
 { id:"s30", title:"🌱 Side · First Flower", unlock:"m14",
   objective:"Design your first flower with Seedling (✨ Create button, C key, or Bag) — petals, colors, name — and plant it in a healed region.",
   giver:[0,-68,"Mother Sunflower","Seedling is yours, little gardener. Plant a flower, name it kindly, in a healed place. Created things live, and they talk. The Book of Creations opens with your first."],
   steps:[[6,-60,"🌱 Plant your first named flower","Soil, seed, name spoken aloud — and a sprout with opinions. It says hello. It will keep saying it."]],
   reward:{gems:20,page:["First Flower","I planted a flower and named it, and it talked back. Created things live. The Book of Creations opens."]},
   done:"Your first creation blooms. Visit it sometimes — creations love visiting most of all." },
 { id:"s31", title:"✨ Side · First Creature", unlock:"m20",
   objective:"Design your first creature with Kindling (✨ Create button, C key, or Bag) — body, ears, wings, name — and let it choose a home region.",
   giver:[-285,-430,"Gardener Frost","Kindling, mystic: make something small and alive, name it kindly. It will follow you a day, then choose its home. Creatures choose; we just introduce them to the world."],
   steps:[[-278,-422,"✨ Kindle your first creature","A sprout-sprite blinks awake, shakes dew from its ears, and decides you are wonderful. It follows, humming."],
          [0,-68,"✨ Let your creature choose its home","The meadows. Of course the meadows — flowers, rainbows, an audience. It waves from a sunflower. Home, chosen."]],
   reward:{gems:25,page:["First Creature","I kindled a sprout-sprite and named it kindly. It followed me, then chose the meadows as home. Creations choose; we introduce them to the world."]},
   done:"A creature of yours lives in the meadows now. Denizens will tell you how it's doing." },
 { id:"s32", title:"🌷 Side · A Garden of Her Own", unlock:"m14",
   objective:"Plant 10 flowers you designed in one region — your garden, your sparkle. (✨ Create / C key)",
   giver:[40,-77.6,"Widow Hazel","A garden of your own, dear. Ten flowers you created, planted in one place — beside your house would do nicely. Gardens are how houses say hello."],
   steps:[[46,-78,"🌷 Plant created flowers by your house","One by one, named and loved. The beds fill with your colors."],
          [34,-78,"🌷 Plant more created flowers","More! The garden is becoming a sentence only you could write."],
          [40,-92,"🌷 Finish your garden of ten","TEN. The whole garden sparkles — region sparkle, Hazel calls it. Your house says hello in flowers now."]],
   reward:{gems:35,page:["A Garden of Her Own","Ten flowers I created, planted by my house. A garden is how a house says hello, and mine says it in every color."]},
   done:"Ten blooms, all yours. Best garden on the meadow's edge, and I don't say that lightly." },
];

function questStates(S) {
  const a2 = S.act2 || {}, a3 = S.act3 || {}, side = S.side || {};
  const q = (id, title, unlocked, done, objective, isSide = false) => ({
    id, title, side: isSide, objective,
    state: done ? "done" : unlocked ? "active" : "locked" });
  return [
    q("m2", "⛲ M2 · The Dry Fountain", true, S.questStep >= 4,
      "Help Luma and mend the dry fountain."),
    q("m3", "🏮 M3 · One Lantern at a Time", S.questStep >= 4, a2.m3 >= 2,
      `Knock on dark fairy houses, listen, relight. (${(a2.houses || []).length}/5)`),
    q("m4", "🧺 M4 · The Market of Visiting", a2.m3 >= 2, a2.m4 >= 2,
      "Help Tobin reopen the market; invite everyone back."),
    q("m5", "👓 M5 · The Owl's Spectacles", a2.m3 >= 2, a2.m5 >= 5,
      "Follow Madame Hoot's lending chain: Old Morel, Captain Froth, the stream pool."),
    q("m6", "✨ M6 · Something Glinting Far Away", a2.m4 >= 2, a2.m6 >= 3,
      "Hear Pella's secret, climb the Hollow Rise, look far south, report back."),
    q("m7", "🤍 M7 · Whispers", a2.m6 >= 3, a2.m7 >= 2,
      "Ask around about the gold glint. Elder Marigold last."),
    q("m8", "🎀 M8 · The Way North", a2.m7 >= 2, a3.m8 >= 2,
      "Prepare for the long road: supplies, Hoot's research, Tobin's ribbon."),
    q("m9", "🌲 M9 · The First Forest Patch", a3.m8 >= 2, a3.m9 >= 2,
      "Walk north, hear rune-stone 1, approach Fern walking."),
    q("m10", "🔔 M10 · The Clearing of Bells", a3.m9 >= 2, a3.m10 >= 2,
      "Cross the north stream, hear rune-stone 2, whisper to the chimes."),
    q("m11", "🐾 M11 · The Silver Hoofprints", a3.m10 >= 2, a3.m11 >= 2,
      `Through the arch, cross the silver stream, follow the silver hoofprints to rune-stone 3. (${a3.prints || 0} prints noticed)`),
    q("m12", "🌫️ M12 · The Hidden Forest", a3.m11 >= 2, a3.m12 >= 2,
      "Beyond rune-stone 3: walk toward the silence, follow leaning flowers and drifting fireflies to Fern at the gap."),
    q("m13", a2.m7 >= 2 ? "🦄 M13 · Aurelia" : "🦄 M13 · The First Listener",
      a3.m12 >= 2, a3.m13 >= 2,
      "Through Fern's gap, alone — Wick waits with Fern. Enter the grove and listen."),
    q("m14", "✨ M14 · First Mends", a3.m13 >= 2, a3.m14 >= 2,
      a3.m14 === 1 ? "All three mended. Return to Aurelia in the grove and tell her."
        : `Mend three faded places on the road home: sleepy sapling, dark forest lantern, faded flower arch. (${(S.mended || []).length}/3)`),
    q("m15", "🌻 M15 · Wake the Mother Sunflower", a3.m14 >= 2, a3.m15 >= 2,
      (S.act4 && S.act4.choir)
        ? "The daisy choir is singing in Rainbow Meadows. Mend the Mother Sunflower awake."
        : "Rainbow Meadows: ask Dai, Zia & Sy to sing the daisy choir, then Mend the Mother Sunflower."),
    q("m16", "🍞 M16 · Relight the Hearth", a3.m14 >= 2, (S.act4 && S.act4.m16 >= 2),
      S.act4 && S.act4.hearth ? "The hearth is lit! Pella in Mushroom Hollow has finished your binocular."
        : S.act4 && S.act4.m16 === 1 ? `Mushroom Hollow: ${S.act4.feast ? "feast recipe remembered" : "ask Old Morel for the feast recipe"} · bring Bram 2 lantern oil (you have ${S.inventory.lanternOil}) and Mend the hearth awake.`
        : "Mushroom Hollow: Bram's bakery hearth has been cold since the visiting stopped. Ask Bram."),
    q("m17", "💧 M17 · Restart the Waterfall", a3.m14 >= 2, (S.act4 && S.act4.m17 >= 2),
      S.act4 && S.act4.waterfall ? "The waterfall sings again. The River Spirit waits on Mirror Lake."
        : S.act4 && S.act4.crew ? "Mirror Lake east shore: the frog crew is hauling roots. Mend the root-dam and restart the waterfall."
        : S.act4 && S.act4.m17 === 1 ? "Ask Captain Froth at the stream crossing to bring his frog crew to the root-dam."
        : "Mirror Lake: Heron remembers why the waterfall stopped. Ask Heron on the north shore."),
    q("m18", "🌳 M18 · Wake the Oldest Oak", a3.m14 >= 2, (S.act4 && S.act4.m18 >= 2),
      S.act4 && S.act4.m18 === 1 ? "Hidden Forest: Mend the Oldest Oak's roots. Tree spirits follow footsteps — walk the old road."
        : "Old Oak in Lantern Village has a grandfather asleep in the Hidden Forest. Ask Old Oak."),
    q("m19", "🐉 M19 · Relight the Heart-Crystal", a3.m14 >= 2, (S.act4 && S.act4.m19 >= 2),
      S.act4 && S.act4.heartCrystal ? "Ember is awake and warm. Visit the Crystal Cave west, past the Witchwood."
        : S.act4 && S.act4.m19 === 1 ? "Crystal Cave, far west: tell Ember a story from your Story Pages, then Mend the heart-crystal."
        : "Far west past the Witchwood: Crystal Cave, where a baby dragon sleeps cold. Follow the crystal signs."),
    q("m20", "❄️ M20 · Melt the Frozen Garden", a3.m14 >= 2, (S.act4 && S.act4.m20 >= 2),
      S.act4 && S.act4.m20 === 1 ? "Frozen Garden, far northwest: Mend the sundial heart. Sunbeam melts gently, never all at once."
        : "Far northwest past the Crystal Cave: a garden frozen mid-bloom. Gardener Frost keeps it. Follow the frost signs."),
    q("m21", "⭐ M21 · Return the Fallen Stars", a3.m14 >= 2, (S.act4 && S.act4.m21 >= 2),
      S.act4 && S.act4.m21 === 1 ? `Starlit Shore, southeast twilight: find the 5 fallen star-shards (${(S.act4.shards || []).length}/5), then bring them to the Moon Lady.`
        : "Southeast past Mirror Lake: the Starlit Shore, where twilight stays and stars fell. The Moon Lady waits. Follow the shell signs."),
    q("m22", "🏮 M22 · Relight the Canopy Lanterns", a3.m14 >= 2, (S.act4 && S.act4.m22 >= 2),
      S.act4 && S.act4.m22 === 1 ? "Canopy Village, east old-growth: Mend Elder Skyroot's lantern-heart. Every branch lantern relights together."
        : "East old-growth past Mushroom Hollow: Canopy Village, lanterns dark in the great trees. Elder Skyroot waits. Follow the leaf signs."),
    q("m23", "🌟 M23 · The Great Lantern at Full Brightness",
      a3.m14 >= 2 && (S.act4 && S.act4.m16 >= 2), (S.act4 && S.act4.m23 >= 2),
      "Lantern Village plaza: market + hearth + fountain alive, the Great Lantern can burn full. Mend it with Luma watching."),
    q("m24", "🐦 M24 · Teach the Birds Their Tune",
      a3.m14 >= 2 && (S.act4 && S.act4.m19 >= 2 && S.act4.m22 >= 2), (S.act4 && S.act4.m24 >= 2),
      S.act4 && S.act4.m24 === 1 ? "Rainbow Meadows: Maestro conducts. Daisy choir + crystal choir + canopy chimes — sing it back to the birds."
        : "Rainbow Meadows: Maestro the songbird forgot the tune. Crystal choir and canopy chimes remember their parts — ask Maestro."),
    q("m25", "🪢 M25 · The Keeper and the Rope",
      !!(S.act4 && S.act4.m24 >= 2), !!(S.act5 && S.act5.m25 >= 2),
      S.act5 && S.act5.rope ? "Carry the new bell rope to Keeper Bellamy at the Bell Tower, northwest of the village."
        : S.act5 && S.act5.m25 === 1 ? "Ask Bram in Mushroom Hollow about a new bell rope — his cousin weaves them."
        : "Every heart-place awake: find Keeper Bellamy at the Bell Tower, northwest of the village."),
    q("m26", "🔔 M26 · Ring the Bell",
      !!(S.act5 && S.act5.m25 >= 2), !!(S.act5 && S.act5.m26 >= 2),
      "Stand with Keeper Bellamy at the Bell Tower and ring the Last Bell — together."),
    q("m27", "📖 M27 · The Last Page",
      !!(S.act5 && S.act5.m26 >= 2), !!(S.act5 && S.act5.m27 >= 2),
      S.act5 && S.act5.postEnding ? "The kingdom stays healed, and yours to explore. Side quests, creations and small kindnesses remain."
        : "Enjoy the festival. When your heart turns toward home, find Aurelia in her grove — one last page is yours to write."),
    q("house", "🏡 Side · A House of Her Own",
      !!(S.act3 && S.act3.m14 >= 2), !!(S.houseQuest && S.houseQuest.owned),
      S.houseQuest && S.houseQuest.owned ? "Your big house at the meadow's east edge — living room, kitchen, bedroom loft, garden. Yours, whenever you visit."
        : S.houseQuest && S.houseQuest.step === 2 ? "Bring Widow Hazel a honey cake at the big house, Rainbow Meadows east edge."
        : S.houseQuest && S.houseQuest.step === 1 ? "Mend Widow Hazel's garden flowers beside the big house, Rainbow Meadows east edge."
        : "Rainbow Meadows east edge: a big two-story house, and Widow Hazel on its porch. Knock. Visit. Listen.", true),
    ...SIDE_DEFS.map(d => { const st = (S.sideQuests || {})[d.id] || {};
      const unlocked = d.unlock === "start" ? S.questStep >= 1
        : d.unlock === "m3" ? S.act2 && S.act2.m3 >= 2
        : d.unlock === "m4" ? S.act2 && S.act2.m4 >= 2
        : d.unlock === "m6" ? S.act2 && S.act2.m6 >= 3
        : d.unlock === "m9" ? S.act3 && S.act3.m9 >= 2
        : d.unlock === "m14" ? S.act3 && S.act3.m14 >= 2
        : d.unlock === "m16" ? S.act4 && S.act4.m16 >= 2
        : d.unlock === "m17" ? S.act4 && S.act4.m17 >= 2
        : d.unlock === "m19" ? S.act4 && S.act4.m19 >= 2
        : d.unlock === "m20" ? S.act4 && S.act4.m20 >= 2
        : d.unlock === "m21" ? S.act4 && S.act4.m21 >= 2
        : d.unlock === "m22" ? S.act4 && S.act4.m22 >= 2
        : d.unlock === "m24" ? S.act4 && S.act4.m24 >= 2 : true;
      return q(d.id, d.title, unlocked, !!st.done,
        st.done ? "Done — thank you for visiting." : st.step > 0
          ? `${d.objective} (${Math.min(st.step - 1, d.steps.length)}/${d.steps.length})` : d.objective, true); }),
    q("side-houses", "🏡 Side · Every Door a Welcome", S.questStep >= 1,
      (side.houses || []).length >= 22,
      `Visit inside every house in the kingdom. (${(side.houses || []).length}/22)`, true),
    q("side-witch", "🧙 Side · The Witch in the Witchwood", S.questStep >= 4,
      !!side.witch, "Find Mother Bramble's crooked house deep in the western woods.", true),
    q("side-seasons", "🍂 Side · Four Seasons", true,
      Object.keys(side.seasonsSeen || {}).length >= 4,
      `Live through spring, summer, autumn and winter in the kingdom. (${Object.keys(side.seasonsSeen || {}).length}/4)`, true),
    q("side-fish", "🐠 Side · Small Ears", S.questStep >= 1,
      !!(side.fish && side.fish.goldie && side.fish.mina),
      `Talk to Goldie at the village pond and Mina at Mirror Lake. (${(side.fish?.goldie ? 1 : 0) + (side.fish?.mina ? 1 : 0)}/2)`, true),
  ];
}
const activeQuests = S => questStates(S).filter(q => q.state === "active");
const BIG_HOUSE_PAD = [1400, -340];
const inAnyInterior = (x, z) => Math.hypot(x - BIG_HOUSE_PAD[0], z - BIG_HOUSE_PAD[1]) < 17
  || Object.values(ENTERABLE_HOUSES).some(h => Math.hypot(x - h.pad[0], z - h.pad[1]) < 12);
const interiorPadAt = (x, z) => { if (Math.hypot(x - BIG_HOUSE_PAD[0], z - BIG_HOUSE_PAD[1]) < 17) return BIG_HOUSE_PAD;
  const h = Object.values(ENTERABLE_HOUSES)
  .find(h => Math.hypot(x - h.pad[0], z - h.pad[1]) < 12); return h ? h.pad : null; };
/* lb00031 camera/wall physics (engine core): the boom segment player->camera
   is clamped at the first wall it would cross. Inside a house the camera
   stays inside the room bounds; outside it never enters a house volume.
   No half-in/half-out pivot, ever. */
function resolveCameraBoom(px, pz, cx, cz, pad, houses) {
  const dx = cx - px, dz = cz - pz; let t = 1;
  if (pad) { // room walls: x pad+-6.8, z pad-5.2..+5.5 (inset from meshes)
    const big = pad[0] > 1300; // earned big house: wider room bounds
    const bx = big ? 10.4 : 6.8, bz0 = big ? 7.2 : 5.2, bz1 = big ? 7.6 : 5.5;
    const bounds = [[dx, pad[0] - bx - px, pad[0] + bx - px],
                    [dz, pad[1] - bz0 - pz, pad[1] + bz1 - pz]];
    for (const [d, lo, hi] of bounds) {
      if (Math.abs(d) < 1e-9) continue;
      const tHit = d > 0 ? hi / d : lo / d;
      if (tHit >= 0 && tHit < t) t = tHit;
    }
  } else if (houses) for (const h of houses) { // never enter a house volume
    const ox = px - h.x, oz = pz - h.z, r = h.r + 0.7;
    const a = dx * dx + dz * dz; if (a < 1e-9) continue;
    const b = 2 * (ox * dx + oz * dz), c = ox * ox + oz * oz - r * r;
    if (c <= 0) continue; // player already at wall; door corridor
    const disc = b * b - 4 * a * c; if (disc < 0) continue;
    const tHit = (-b - Math.sqrt(disc)) / (2 * a);
    if (tHit > 0 && tHit < t) t = tHit;
  }
  t = Math.max(0.01, t * 0.96); // margin off wall; near wall boom -> ~0, never crosses
  return { x: px + dx * t, z: pz + dz * t, t };
}
// Does this house wall block (x,z)? Only the open doorway corridor passes.
function doorWallBlocks(house, x, z, doorOpen) {
  if (house.y && Math.abs((window.__playerY || 0) - house.y) > 6) return false; // canopy house: no invisible wall below
  const dx = x - house.x, dz = z - house.z, d = Math.hypot(dx, dz);
  if (d >= house.r + 0.42) return false;
  if (doorOpen) {
    const fx = Math.sin(house.rotY), fz = Math.cos(house.rotY); // door facing
    const along = dx * fx + dz * fz, perp = Math.abs(dx * fz - dz * fx);
    if (along > 0.4 && perp < 0.62) return false; // through the doorway
  }
  return true;
}
function resolveColliders(x, z, colliders, playerR = 0.42, maxCorrection = 0.32) { // lb00048: slide, never trap
  for (let pass = 0; pass < 3; pass++)
    for (const c of colliders) {
      if (c.gate && !c.gate(x, z)) continue; // doorway corridor when open
      const dx = x - c.x, dz = z - c.z, min = c.r + playerR;
      const d2 = dx * dx + dz * dz;
      if (d2 >= min * min) continue;
      const d = Math.sqrt(d2);
      const push = Math.min(min - d, maxCorrection);
      if (d > 0.001) { x += dx / d * push; z += dz / d * push; }
      else x += push; // dead centre: nudge out, still continuous
    }
  return { x, z };
}
// Wick anchor: beside-and-ahead of her shoulder, always in frame.
function wickAnchor(px, pz, facing) {
  return {
    x: px + Math.sin(facing) * 0.9 + Math.cos(facing) * 1.55,
    z: pz + Math.cos(facing) * 0.9 - Math.sin(facing) * 1.55,
  };
}
/* lb00021 Wick follow: she joins unconditionally and never gets lost.
   Far/stuck/non-finite -> catch-up snap to the shoulder anchor; otherwise a
   fast chase (outruns the girl's 9.4 run) so she stays in frame. */
function wickFollowStep(pos, anchor, dt) {
  const dx = anchor.x - pos.x, dz = anchor.z - pos.z;
  const d = Math.hypot(dx, dz);
  if (!isFinite(d) || d > 6) return { x: anchor.x, z: anchor.z, snapped: true };
  const step = Math.min(d, (14 + d * 6) * Math.max(dt, 0));
  if (d < 0.001) return { x: anchor.x, z: anchor.z, snapped: false };
  return { x: pos.x + dx / d * step, z: pos.z + dz / d * step, snapped: false };
}
/* ---- end lb00010 pure logic ---- */
/* ---- end lb00009 pure logic ---- */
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

/* ---- lb00017 pure logic: the bookstore opening as ONE continuous motion ----
   Akito playtest: the opening jumped beat to beat and looked cheap. There
   are no per-phase camera framings to snap between any more: the camera
   rides a single Catmull-Rom path through the beat keyframes (z is
   shop-local; the caller adds SHOP_Z), a fractional "beat" eases along it
   rate-capped, and the girl steers with bounded acceleration — she speeds
   up, corners, and settles, never teleports, never stops dead. Captions
   and prompts crossfade. Dependency-free for the harness. */
const dampFactor = (rate, dt) => 1 - Math.exp(-rate * dt); // frame-rate independent
const OPENING_BEAT_INDEX = { choice: 0, enter: 1, browseWalk: 2, browse: 3,
  glow: 4, pickup: 5, open: 6, name: 7 };
const OPENING_CAM_KEYS = [
  { pos: [2.4, 2.7, 5.6], look: [-1.6, 1.5, -1.8] },   // choice
  { pos: [1.8, 2.9, 5.4], look: [-2.2, 1.5, 1.6] },    // enter: door + rug
  { pos: [3.6, 2.8, 2.2], look: [0.4, 1.6, -3.4] },    // browseWalk: past shelves
  { pos: [3.9, 2.5, -0.4], look: [0.9, 1.7, -4.2] },   // browse: spines
  { pos: [3.7, 2.4, -0.6], look: [1.35, 1.7, -4.3] },  // glow
  { pos: [3.5, 2.3, -0.8], look: [1.55, 1.55, -3.6] }, // pickup: both hands
  { pos: [3.1, 2.15, -1.15], look: [1.6, 1.5, -3.55] },// open: cover + gold light
  { pos: [2.9, 2.1, -1.3], look: [1.6, 1.55, -3.5] },  // name: she turns to us
];
function catmullRom(p0, p1, p2, p3, f) {
  const f2 = f * f, f3 = f2 * f;
  return 0.5 * ((2 * p1) + (-p0 + p2) * f
    + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f2
    + (-p0 + 3 * p1 - 3 * p2 + p3) * f3);
}
function openingCamSample(beat) {
  const b = clamp(beat, 0, OPENING_CAM_KEYS.length - 1);
  const i = Math.min(Math.floor(b), OPENING_CAM_KEYS.length - 2), f = b - i;
  const at = j => OPENING_CAM_KEYS[clamp(j, 0, OPENING_CAM_KEYS.length - 1)];
  const sample = key => [0, 1, 2].map(c =>
    catmullRom(at(i - 1)[key][c], at(i)[key][c], at(i + 1)[key][c], at(i + 2)[key][c], f));
  return { pos: sample("pos"), look: sample("look") };
}
// The beat only ever eases toward its target, rate-capped: even a watchdog
// phase-skip becomes a slow dolly, never a cut.
function openingBeatStep(beat, target, dt) {
  const step = clamp((target - beat) * dampFactor(0.75, dt), -0.55 * dt, 0.55 * dt);
  return beat + step;
}
// Steering with bounded acceleration. Intermediate waypoints are cornered
// at speed (arrive=false); the final one is arrived at gently — desired
// speed shrinks with distance, so she settles instead of stopping dead.
function openingSteer(vx, vz, dx, dz, maxSpeed, dt, arrive) {
  const dist = Math.hypot(dx, dz);
  let wantX = 0, wantZ = 0;
  if (dist > 0.03) {
    const want = arrive ? maxSpeed * clamp(dist / 1.5, 0.1, 1) : maxSpeed;
    wantX = dx / dist * want; wantZ = dz / dist * want;
  }
  const accel = 3.4 * dt, prevSpeed = Math.hypot(vx, vz);
  let dvx = wantX - vx, dvz = wantZ - vz;
  const dv = Math.hypot(dvx, dvz);
  if (dv > accel) { dvx *= accel / dv; dvz *= accel / dv; } // vector clamp: corners don't surge
  vx += dvx; vz += dvz;
  // speed never exceeds maxSpeed, yet slowing to a lower cap still
  // decelerates at the bounded rate instead of snapping down
  const allowed = Math.max(maxSpeed, prevSpeed - accel);
  const speed = Math.hypot(vx, vz);
  if (speed > allowed && speed > 0) { vx *= allowed / speed; vz *= allowed / speed; }
  return { vx, vz, speed: Math.hypot(vx, vz), dist };
}
/* ---- end lb00017 pure logic ---- */

/* ---------------- State & save ---------------- */
/* lb00026 multiple save slots + autosave per slot. Existing save migrates
   to slot 1. New game uses an empty slot, never overwrites. */
const SLOT_COUNT = 3;
function slotProgressLabel(st) {
  if (!st || !st.started) return "Not started";
  const a3 = st.act3 || {}, a2 = st.act2 || {};
  if (a3.m15 >= 2) return "Act IV · Mother Sunflower awake";
  if (a3.m14 >= 2) return "M15 · Wake the Mother Sunflower";
  if (a3.m13 >= 2) return "M14 · First Mends";
  if (a3.m12 >= 2) return "M13 · Aurelia";
  if (a3.m11 >= 2) return "M12 · The Hidden Forest";
  if (a3.m10 >= 2) return "M11 · The Silver Hoofprints";
  if (a3.m9 >= 2) return "M10 · Clearing of Bells";
  if (a3.m8 >= 2) return "M9 · First Forest Patch";
  if (a2.m7 >= 2) return "M8 · The Way North";
  if (a2.m6 >= 3) return "M7 · Whispers";
  if (a2.m5 >= 5) return "M6 · Something Glinting";
  if (a2.m4 >= 2) return "M5 · Owl's Spectacles";
  if (a2.m3 >= 2) return "M4 · Market of Visiting";
  if (st.fountainRepaired) return "M3 · One Lantern at a Time";
  return "M2 · The Dry Fountain";
}
const saveSystem = (() => {
  const KEY = "last-bell-slots", ACTIVE = "last-bell-active-slot";
  let data = null;
  try { data = JSON.parse(localStorage.getItem(KEY) || "null"); } catch { data = null; }
  if (!data || !data.slots) {
    data = { slots: {} };
    try { // migrate existing single save -> slot 1
      const legacy = new SaveSystem({ key: "last-bell-save" }).load();
      if (legacy) data.slots[1] = { state: legacy, savedAt: Date.now() };
    } catch {}
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch {}
  }
  let active = parseInt(localStorage.getItem(ACTIVE) || "1", 10);
  if (!(active >= 1 && active <= SLOT_COUNT)) active = 1;
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch {} };
  return {
    get activeSlot() { return active; },
    slots: () => data.slots,
    slotMeta(n) {
      const sl = data.slots[n];
      if (!sl || !sl.state || !sl.state.started) return null;
      const st = sl.state, season = seasonAt(st.dayFloat || 0);
      return { name: st.name || "Amy", season: season.icon + " " + season.name + " · Day " + season.dayOfSeason,
        progress: slotProgressLabel(st),
        date: sl.savedAt ? new Date(sl.savedAt).toLocaleDateString(undefined,
          { month: "short", day: "numeric" }) + " " +
          new Date(sl.savedAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : "" };
    },
    emptySlot() { for (let n = 1; n <= SLOT_COUNT; n++) if (!this.slotMeta(n)) return n; return 0; },
    setActive(n) { active = n; try { localStorage.setItem(ACTIVE, String(n)); } catch {} },
    load() { const sl = data.slots[active]; return sl ? sl.state : null; },
    save(state) { data.slots[active] = { state, savedAt: Date.now() }; persist(); },
  };
})();
const freshState = () => ({
  name: "", started: false,
  pos: [0, 14], facing: Math.PI, camYaw: 0,
  questStep: 0, // 0 not started,1 ask flower+tree,2 gather petals,3 return to fountain,4 done
  talked: {}, clues: { flower: false, tree: false },
  petalsCollected: [], fountainRepaired: false, chestOpened: false,
  inventory: { gems: 0, gold: 0, moonpetal: 0, honeyCake: 0, starlightJar: 0, bracelet: 0,
    magicGlasses: 0, dewdrop: 0, clover: 0, apple: 0, songBubble: 0, lostPage: 0, meadowMap: 0,
    lanternOil: 0, binocular: 0, wateringCan: 0, carrot: 0, seeds: 0, mapFragment: 0, compass: 0, questRibbon: 0, heartglow: 0 },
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
  act2: { wickJoined: false, m3: 0, houses: [], m4: 0, invites: {}, marketOpen: false,
    hideSeekDay: "", wickHintQuest: "", wickHintTier: 0, meadowSeen: false,
    m5: 0, m6: 0, m7: 0, whispers: {}, glassesOn: false,
    expanseSeen: false, hollowSeen: false, lakeSeen: false },
  // lb00016 Act III long road: M8 prepare, M9 first patch, M10 bells
  side: { houses: [], witch: false, fish: {}, housesReward: false, fishReward: false, seasonsSeen: {}, seasonsReward: false }, dayFloat: 0,
  pinnedQuest: "",
  act5: { m25: 0, m26: 0, m27: 0, rope: false, bellRung: false, festival: false, lastPage: "", bookChoice: "", returned: false, postEnding: false },
  houseQuest: { step: 0, owned: false, visits: 0 }, sideQuests: {}, creations: [],
  act4: { choir: false, sunflower: false, seedling: false, planted: [], m16: 0, feast: false, hearth: false, binocular: false, m17: 0, crew: false, waterfall: false, dewdropSpell: false, m18: 0, oldestOak: false, untangle: false, m19: 0, ember: false, heartCrystal: false, m20: 0, frozenGarden: false, kindling: false, sunbeam: false, m21: 0, shards: [], starsReturned: false, fireflyLantern: false, m22: 0, canopyLanterns: false, lift: false, leafGlider: false, m23: 0, greatLantern: false, m24: 0, birdsTune: false },
  act3: { m8: 0, supplies: false, hoot: false, ribbon: false,
    m9: 0, rune1: false, fern: false, m10: 0, rune2: false, chimes: false, m11: 0, prints: 0, rune3: false, m12: 0, glasses2: false, m13: 0, m14: 0, m15: 0 },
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
  if (Array.isArray(S.pos) && (S.pos[0] < WORLD_BOUNDS.minX || S.pos[0] > WORLD_BOUNDS.maxX
      || S.pos[1] < WORLD_BOUNDS.minZ || S.pos[1] > WORLD_BOUNDS.maxZ)) {
    S.pos = [0, 14]; S.journey.migratedNote = true;
  }
}
S.act2 = Object.assign({ wickJoined: false, m3: 0, houses: [], m4: 0, invites: {}, marketOpen: false,
  hideSeekDay: "", wickHintQuest: "", wickHintTier: 0, meadowSeen: false,
  // lb00008: M5 glasses chain, M6 glint, M7 whispers
  m5: 0, m6: 0, m7: 0, whispers: {}, glassesOn: false,
  expanseSeen: false, hollowSeen: false, lakeSeen: false }, S.act2 || {});
if (!S.act2.whispers || typeof S.act2.whispers !== "object") S.act2.whispers = {};
if (S.inventory.magicGlasses > 0 && S.act2.m5 < 5) S.act2.m5 = 5; // earned earlier telling
if (S.journey.questKnown && S.act2.m7 < 2) { // already heard the name: never re-gate it
  S.act2.m7 = 2; WHISPER_KEYS.forEach(k => S.act2.whispers[k] = true);
}
if (!Array.isArray(S.act2.houses)) S.act2.houses = [];
S.act3 = Object.assign({ m8: 0, supplies: false, hoot: false, ribbon: false,
  m9: 0, rune1: false, fern: false, m10: 0, rune2: false, chimes: false, m11: 0, prints: 0, rune3: false, m12: 0, glasses2: false, m13: 0, m14: 0, m15: 0 }, S.act3 || {});
if (S.fountainRepaired) S.act2.wickJoined = true; // Wick retro-fit (bible 12.7)
if (S.act3.m10 >= 2 && S.act3.m11 === 0) S.act3.m11 = 1; // lb00022 M11 opens
S.side = Object.assign({ houses: [], witch: false, fish: {}, housesReward: false, fishReward: false, seasonsSeen: {}, seasonsReward: false }, S.side || {});
if (typeof S.dayFloat !== "number") S.dayFloat = 0;
if (!Array.isArray(S.side.houses)) S.side.houses = [];
if (!S.side.fish || typeof S.side.fish !== "object") S.side.fish = {};
if (typeof S.pinnedQuest !== "string") S.pinnedQuest = "";
S.act5 = Object.assign({ m25: 0, m26: 0, m27: 0, rope: false, bellRung: false, festival: false, lastPage: "", bookChoice: "", returned: false, postEnding: false }, S.act5 || {});
S.houseQuest = Object.assign({ step: 0, owned: false, visits: 0 }, S.houseQuest || {});
S.sideQuests = S.sideQuests || {};
S.act4 = Object.assign({ choir: false, sunflower: false, seedling: false, planted: [], m16: 0, feast: false, hearth: false, binocular: false, m17: 0, crew: false, waterfall: false, dewdropSpell: false, m18: 0, oldestOak: false, untangle: false, m19: 0, ember: false, heartCrystal: false, m20: 0, frozenGarden: false, kindling: false, sunbeam: false, m21: 0, shards: [], starsReturned: false, fireflyLantern: false, m22: 0, canopyLanterns: false, lift: false, leafGlider: false, m23: 0, greatLantern: false, m24: 0, birdsTune: false }, S.act4 || {});
if (!Array.isArray(S.act4.planted)) S.act4.planted = [];
if (!Array.isArray(S.creations)) S.creations = [];
{ // lb00045: legacy Seedling flowers become named creations (nothing lost)
  const legacy = S.act4.planted.filter(p => !S.creations.some(c => c.kind === "flower" && c.x === p.x && c.z === p.z && c.name === p.n));
  for (const p of legacy) S.creations.push({ kind: "flower", id: "legacy" + p.x + "_" + p.z,
    name: p.n || "Hope", shape: "round", stem: "straight", leaves: "two", sparkle: "yes",
    size: "medium", color: ({0xff8fa3:"rose",0xffd166:"sunny",0xc77dff:"violet",0x9be7ff:"sky",0xffa26b:"peach",0xffffff:"snow"})[p.c] || "rose", color2: "sunny",
    x: p.x, z: p.z, region: (regionAt(p.x, p.z) || {}).name || "the wilds", born: 0, visits: 0 });
}
let saveTimer = 0;
function saveNow() {
  const inInt = inAnyInterior(player.position.x, player.position.z);
  S.pos = inInt ? [-8.6, 10.6] // reload at Elder Marigold's door, never in the void
    : [clamp(player.position.x, WORLD_BOUNDS.minX, WORLD_BOUNDS.maxX),
       clamp(player.position.z, WORLD_BOUNDS.minZ, WORLD_BOUNDS.maxZ)];
  S.facing = player.rotation.y; S.camYaw = camYaw; saveSystem.save(S);
}
function markDirty() { saveTimer = Math.min(saveTimer || 1.2, 1.2); }
function saveSoon() { markDirty(); } // lb00047: sitForTea called this; never defined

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
  transitionSwell() { // music crossfade under the gold-light dissolve
    if (!this.on || !this.ctx || !this.master) return;
    const t = this.ctx.currentTime, g = this.master.gain;
    try {
      g.cancelScheduledValues(t);
      g.setValueAtTime(Math.max(g.value, 0.001), t);
      g.linearRampToValueAtTime(0.16, t + 0.9);   // bookstore music dips away
      g.linearRampToValueAtTime(0.5, t + 2.1);    // kingdom music rises
    } catch {}
    [523.3, 659.3, 784, 1046.5].forEach((f, i) => this.tone(f, t + 0.55 + i * 0.22, 2.4, 0.06, "triangle"));
    this.bell();
  },
  footstep(surface = "grass", running = false) {
    // lb00011: clearly audible, present in the mix, surface-aware.
    if (!this.on || !this.ctx) return;
    try {
      const t = this.ctx.currentTime;
      if (!this._noise) {
        const len = this.ctx.sampleRate * 0.3;
        this._noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = this._noise.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      }
      const srcN = this.ctx.createBufferSource(); srcN.buffer = this._noise;
      const flt = this.ctx.createBiquadFilter(); flt.type = "bandpass"; flt.Q.value = 0.9;
      flt.frequency.value = { grass: 850, path: 1700, wood: 520, water: 750 }[surface] || 850;
      const g = this.ctx.createGain();
      const vol = running ? 0.24 : 0.17; // present, under music peaks, never faint
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + (surface === "water" ? 0.3 : 0.16));
      srcN.connect(flt).connect(g).connect(this.master);
      srcN.start(t); srcN.stop(t + 0.35);
      if (surface === "wood") this.tone(150, t, 0.12, 0.08, "sine", 95); // hollow knock
      if (surface === "water") [0.03, 0.09].forEach((dt2, i) =>
        this.tone(900 + i * 350, t + dt2, 0.12, 0.045, "sine", 1400 + i * 400)); // splash droplets
    } catch {}
  },
  bell() { if (!this.on) return; const t = this.ctx.currentTime; [659.3, 1318, 1975].forEach((f, i) => this.tone(f, t, 3.2 - i, 0.09 - i * 0.025)); },
  knock() { if (!this.on) return; const t = this.ctx.currentTime;
    [0, 0.22].forEach(dt2 => this.tone(170, t + dt2, 0.11, 0.14, "sine", 105)); }, // knock-knock on wood
  doorCreak() { if (!this.on) return; const t = this.ctx.currentTime;
    this.tone(320, t, 0.55, 0.05, "sawtooth", 540); this.tone(210, t + 0.08, 0.5, 0.035, "triangle", 380); },
};

/* ---------------- Renderer / scene ---------------- */
boot("Drawing Lantern Village");
const canvas = $("game");
/* lb00024 performance budget (engine core): instancing for repeated nature,
   distance culling/chunk streaming for expanses, adaptive quality tiers,
   shadows limited to a near-field map that follows the player, FPS +
   draw-call reporting every version (window.__perf, P key chip). */
const PERF_BUDGET = { targetFps: 60, minFps: 30, maxDrawCalls: 900,
  shadowMap: PLAIN ? 512 : 1024, shadowRadius: 56, cullDistance: 320,
  pixelRatioTiers: PLAIN ? [1.25, 1.1, 0.9, 0.75] : [1.75, 1.35, 1.1, 0.85] };
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: !PLAIN, preserveDrawingBuffer: false });
} catch (e) { boot("error", e); throw e; }
canvas.addEventListener("webglcontextlost", e => { e.preventDefault();
  boot("error", new Error("WebGL context lost — reload with ?plain=1")); });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, PERF_BUDGET.pixelRatioTiers[0]));
renderer.shadowMap.enabled = !PLAIN;
renderer.shadowMap.type = PLAIN ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fd9f2);
scene.fog = new THREE.Fog(0xbfe6f5, VIEW.fogNear, VIEW.fogFar);
const camera = new THREE.PerspectiveCamera(55, 1, 0.5, VIEW.cameraFar); // lb00010 depth precision (no mountain flicker)

const hemi = new THREE.HemisphereLight(0xcfefff, 0x8fbf7a, 0.95); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff2cf, 1.9);
sun.position.set(28, 42, 18); sun.castShadow = !PLAIN;
sun.shadow.mapSize.set(PERF_BUDGET.shadowMap, PERF_BUDGET.shadowMap);
sun.shadow.camera.left = -56; sun.shadow.camera.right = 56;
sun.shadow.camera.top = 56; sun.shadow.camera.bottom = -56; sun.shadow.camera.far = 160;
sun.shadow.bias = -0.0004;
scene.add(sun); scene.add(sun.target);

const mat = (color, opts = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, ...opts });
function mesh(geo, material, x = 0, y = 0, z = 0, cast = true, recv = false) {
  const m = new THREE.Mesh(geo, material); m.position.set(x, y, z);
  m.castShadow = cast; m.receiveShadow = recv; return m;
}
const colliders = []; // {x,z,r,gate?} — gate colliders only block while gateClosed()
/* lb00049 platforms (Terra core): discs + bridges with a height; feet
   stand on the highest platform she is on/above, fall smoothly off edges. */
const PLATFORMS = []; // {x,z,r,y} discs
let CANOPY_Y = 0; // lb00049 canopy platform height (absolute)
const BRIDGES = [];   // {x1,z1,x2,z2,w,y} flat spans
function platformYAt(x, z, feetY) {
  let best = -Infinity;
  for (const pf of PLATFORMS)
    if (Math.hypot(x - pf.x, z - pf.z) < pf.r && pf.y <= feetY + 1.6 && pf.y > best) best = pf.y;
  for (const b of BRIDGES) {
    const dx = b.x2 - b.x1, dz = b.z2 - b.z1, len2 = dx * dx + dz * dz || 1;
    const t = clamp(((x - b.x1) * dx + (z - b.z1) * dz) / len2, 0, 1);
    if (Math.hypot(x - (b.x1 + dx * t), z - (b.z1 + dz * t)) < b.w && b.y <= feetY + 1.6 && b.y > best) best = b.y;
  }
  return best;
}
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
  ground.receiveShadow = true; ground.userData.ground = true; scene.add(ground);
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
for (let i = 0; i < 18; i++) {
  const g = new THREE.Group(), cm = mat(0xffffff, { roughness: 1, transparent: true, opacity: 0.92 });
  for (let k = 0; k < 5; k++) {
    const s = mesh(new THREE.SphereGeometry(rand(1.6, 3.2), 18, 14), cm, k * rand(1.6, 2.4) - 4, rand(-0.4, 0.5), rand(-1, 1), false);
    s.scale.y = 0.55; g.add(s);
  }
  g.position.set(rand(-260, 300), rand(34, 58), rand(-260, 90)); scene.add(g); clouds.push(g);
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
  if (!opts.keep && (!clearOfRoutes(x, z, 6.5) || !clearOfLandmarks(x, z)
      || HOUSE_DEFS.some(h => Math.hypot(x - h.x, z - h.z) < 12))) { // lb00048/49: never on route/landmark/house
    const empty = new THREE.Group(); empty.position.set(x, terrainHeightAt(x, z), z); return empty;
  }
  const g = new THREE.Group(); g.position.set(x, terrainHeightAt(x, z), z); g.scale.setScalar(scale);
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
// lb00010 house rules: open land, door+windows+garden, solid walls,
// entry only through the door mechanism. Registry audited in harness.
const HOUSE_DEFS = [];
/* lb00048 building audit (Akito): NO decorative doorless/windowless
   buildings, distant or near. Every building registers here with door,
   window count (all sides — backs included), garden and owner; the
   harness asserts the whole registry. Interior pads are not buildings:
   they render only while she is inside them. */
const BUILDING_AUDIT = [];
const registerBuilding = (name, kind, x, z, door, windows, garden, owner) =>
  BUILDING_AUDIT.push({ name, kind, x, z, door, windows, garden, owner });
const DOORS = []; // {pivot, open, swing, house} — every house door, hinged
function houseGarden(g, radius) {
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + rand(-0.12, 0.12);
    if (Math.abs(Math.sin(a)) < 0.34 && Math.cos(a) > 0) continue; // keep door path clear
    const fx = Math.sin(a) * radius, fz = Math.cos(a) * radius;
    g.add(mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.5, 6), mat(0x4d9c58), fx, 0.25, fz, false));
    const head = mesh(new THREE.SphereGeometry(0.17, 10, 8),
      mat([0xff8fa3, 0xffd166, 0xc77dff, 0xffffff, 0xffa26b][i % 5]), fx, 0.58, fz, false);
    head.scale.y = 0.6; g.add(head);
  }
}
// Lantern Village cottages (lb00022): proper cottages, big enough to read
// as a village — plaster walls, timber beams, pitched roofs, chimneys with
// smoke, round doors, glowing windows, gardens. Mushroom houses live in
// Mushroom Hollow only; the witch house leans in the Witchwood.
function makeHouse(x, z, rotY, wallColor, roofColor) {
  const def = { kind: "cottage", x, z, rotY, r: 3.0, front: 2.55,
    doorX: x + Math.sin(rotY) * 3.6, doorZ: z + Math.cos(rotY) * 3.6, windowMats: [] };
  HOUSE_DEFS.push(def);
  const g = new THREE.Group(); g.position.set(x, terrainHeightAt(x, z), z); g.rotation.y = rotY;
  const timber = mat(0x7d5a40), stone = mat(0xb8a49a);
  // stone foundation + plaster walls (5.6 wide, 4.8 deep, 3.3 tall)
  g.add(mesh(new THREE.BoxGeometry(5.9, 0.55, 5.1), stone, 0, 0.27, 0, true, true));
  g.add(mesh(new THREE.BoxGeometry(5.6, 3.3, 4.8), mat(wallColor), 0, 2.15, 0, true, true));
  // timber corner posts + beams
  [[-2.78,-2.38],[2.78,-2.38],[-2.78,2.38],[2.78,2.38]].forEach(([px,pz]) =>
    g.add(mesh(new THREE.BoxGeometry(0.34, 3.5, 0.34), timber, px, 2.2, pz)));
  g.add(mesh(new THREE.BoxGeometry(5.75, 0.32, 0.2), timber, 0, 3.72, 2.42));
  g.add(mesh(new THREE.BoxGeometry(5.75, 0.32, 0.2), timber, 0, 0.72, 2.42));
  [-1.85, 0, 1.85].forEach(px => g.add(mesh(new THREE.BoxGeometry(0.26, 3.3, 0.16), timber, px, 2.15, 2.43)));
  // pitched roof: two slabs + gable ends + ridge
  [-1, 1].forEach(sd => {
    const slab = mesh(new THREE.BoxGeometry(3.9, 0.24, 5.9), mat(roofColor), sd * 1.62, 4.85, 0);
    slab.rotation.z = sd * -0.72; g.add(slab);
    const gable = mesh(new THREE.CylinderGeometry(2.42, 2.42, 0.24, 3, 1), mat(wallColor), 0, 4.55, sd * 2.36);
    gable.rotation.x = Math.PI / 2; gable.rotation.z = Math.PI; gable.scale.set(1.16, 1, 0.78); g.add(gable);
  });
  g.add(mesh(new THREE.CylinderGeometry(0.2, 0.2, 6.0, 10), timber, 0, 5.98, 0)).children;
  g.children[g.children.length - 1].rotation.x = Math.PI / 2;
  // chimney with curling smoke
  const chim = mesh(new THREE.BoxGeometry(0.85, 2.3, 0.85), stone, 1.85, 5.5, -0.9);
  g.add(chim); g.add(mesh(new THREE.BoxGeometry(1.1, 0.28, 1.1), stone, 1.85, 6.72, -0.9));
  for (let k = 0; k < 3; k++) {
    const puff = mesh(new THREE.SphereGeometry(0.34 + k * 0.16, 12, 10),
      mat(0xffffff, { transparent: true, opacity: 0.6 - k * 0.14 }), 1.95 + k * 0.4, 7.25 + k * 0.62, -0.9, false);
    g.add(puff);
  }
  // hinged round-top door on +Z face, stone step, dark doorway behind
  const door = new THREE.Group(); door.position.set(-0.75, 0.25, 2.46); g.add(door);
  const doorPanel = mesh(new THREE.CylinderGeometry(0.75, 0.75, 2.95, 16), mat(0x8a5a3c), 0.75, 1.48, 0);
  doorPanel.scale.z = 0.3; door.add(doorPanel);
  const doorTop = mesh(new THREE.SphereGeometry(0.75, 16, 12), mat(0x8a5a3c), 0.75, 2.95, 0);
  doorTop.scale.set(1, 0.85, 0.3); door.add(doorTop);
  door.add(mesh(new THREE.SphereGeometry(0.1, 10, 8), mat(0xf2c14e), 1.02, 1.05, 0.2));
  const doorway = mesh(new THREE.CylinderGeometry(0.72, 0.72, 3.0, 16), mat(0x3a2a20), 0, 1.75, 2.42, false);
  doorway.scale.z = 0.28; g.add(doorway);
  g.add(mesh(new THREE.BoxGeometry(1.9, 0.28, 0.9), stone, 0, 0.4, 2.85, false, true)); // step
  const doorEntry = { pivot: door, open: false, swing: 0, house: def };
  def.door = doorEntry; DOORS.push(doorEntry);
  // glowing windows: two front with flower boxes, one each side, one gable
  const winAt = (wx, wy, wz, ry) => {
    const win = new THREE.Group(); win.position.set(wx, wy, wz); win.rotation.y = ry; g.add(win);
    win.add(mesh(new THREE.TorusGeometry(0.52, 0.11, 10, 22), mat(0xffffff)));
    const glassM = mat(0xffdf8e, { emissive: 0xffb84d, emissiveIntensity: 1.2 });
    def.windowMats.push(glassM);
    win.add(mesh(new THREE.CircleGeometry(0.52, 22), glassM, 0, 0, 0.01, false));
    win.add(mesh(new THREE.BoxGeometry(0.09, 1.0, 0.06), mat(0xffffff), 0, 0, 0.04, false));
    win.add(mesh(new THREE.BoxGeometry(1.0, 0.09, 0.06), mat(0xffffff), 0, 0, 0.04, false));
    win.add(mesh(new THREE.BoxGeometry(1.15, 0.24, 0.36), timber, 0, -0.68, 0.12));
    for (let i = 0; i < 4; i++)
      win.add(mesh(new THREE.SphereGeometry(0.14, 10, 8), mat([0xff8fa3, 0xffd166, 0xc77dff, 0xff8fa3][i]), -0.4 + i * 0.27, -0.52, 0.18, false));
  };
  winAt(-1.85, 2.35, 2.44, 0); winAt(1.85, 2.35, 2.44, 0);
  winAt(-2.84, 2.35, 0, -Math.PI / 2); winAt(2.84, 2.35, 0, Math.PI / 2);
  winAt(0, 4.75, 2.5, 0);
  winAt(-1.5, 2.35, -2.44, Math.PI); winAt(1.5, 2.35, -2.44, Math.PI); // lb00048 back windows
  houseGarden(g, 3.6);
  def.audit = { door: true, windows: 7, garden: true };
  def.g = g;
  scene.add(g);
  addCollider(x, z, 3.0, (px, pz) => doorWallBlocks(def, px, pz, def.door.open));
  return g;
}
// Lanterns
const lanternGlows = [];
function makeLantern(x, z, lit = true) {
  const g = new THREE.Group(); g.position.set(x, terrainHeightAt(x, z), z);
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
  const g = new THREE.Group(); g.position.set(x, terrainHeightAt(x, z), z); g.scale.setScalar(scale);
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
makeHouse(-13, 9, 2.18, 0xfff1d6, 0xe2725b);   // Elder Marigold, facing the fountain
makeHouse(13.5, 10, -2.2, 0xe8f4ff, 0x7a6fc9); // Juniper
makeHouse(-16, -10, 1.01, 0xffe8f0, 0x4a9c8c); // Sorrel
makeHouse(16, -12, -0.93, 0xf3ffe8, 0xd9a441);  // Tansy
{ // cobbled plaza around the fountain + paths to cottages and market
  const plaza = mesh(new THREE.CircleGeometry(9.5, 40), mat(0xd8cfc0, { roughness: 1 }), 0, 0.045, 0, false, true);
  plaza.rotation.x = -Math.PI / 2; scene.add(plaza);
  const ring = mesh(new THREE.RingGeometry(9.5, 10.3, 40), mat(0xb8a49a, { roughness: 1 }), 0, 0.05, 0, false, true);
  ring.rotation.x = -Math.PI / 2; scene.add(ring);
  for (const [tx, tz] of [[-9.4, 6.5], [10, 7.4], [-12.3, -7.7], [12.5, -9.4], [11.2, 0.2], [0, 16], [0, -18]]) {
    const len = Math.hypot(tx, tz), steps = Math.floor(len / 1.15);
    for (let k = 2; k <= steps; k++) {
      const px = tx * k / steps, pz = tz * k / steps;
      const st = mesh(new THREE.CylinderGeometry(0.62, 0.68, 0.09, 12), mat(0xe6dcc8), px, 0.05, pz, false, true);
      scene.add(st);
    }
  }
}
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
// lb00008: no enclosing ring — the village opens onto wide land in every
// direction. A few grove trees mark the edge; gaps everywhere to walk out.
for (let i = 0; i < 30; i++) {
  const a = (i / 30) * Math.PI * 2 + rand(-0.05, 0.05), r = WORLD_R + rand(3, 9);
  const bx = Math.cos(a) * r, bz = Math.sin(a) * r;
  if (i % 2 === 0) continue; // openings all around: north, east, west, south road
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
  g.add(makeNameLabel("🌙 Moonpetal"));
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
{ // lb00023 warm clothing in winter: scarf + hat (shown by applySeason)
  const wc = new THREE.Group(); wc.visible = false; girl.g.add(wc);
  const scarf = mesh(new THREE.TorusGeometry(0.3, 0.13, 10, 22), mat(0xe24a5b), 0, 1.82, 0, false);
  scarf.rotation.x = Math.PI / 2; wc.add(scarf);
  wc.add(mesh(new THREE.BoxGeometry(0.24, 0.55, 0.08), mat(0xe24a5b), 0.18, 1.45, 0.3, false));
  const hat = mesh(new THREE.SphereGeometry(0.42, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat(0xe24a5b), 0, 2.32, -0.02, false);
  hat.scale.y = 0.8; wc.add(hat);
  wc.add(mesh(new THREE.SphereGeometry(0.13, 12, 10), mat(0xffffff), 0, 2.72, -0.02, false));
  window.__winterClothes = wc;
}
const player = girl.g;
player.position.set(S.pos[0], 0, S.pos[1]); player.rotation.y = S.facing || Math.PI;
scene.add(player);

function makeFairy(look = {}) { // lb00023 varied hosts: old/young, men/women, boy/girl
  const g = new THREE.Group();
  const skin = mat(look.skin || 0xffe0bd), dressM = mat(look.dress || 0xffb3d9), hairM = mat(look.hair || 0xf2c14e);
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
  headG.add(mesh(new THREE.SphereGeometry(0.13, 14, 10), hairM, 0, 0.3, -0.13)); // bun
  if (look.glasses) [-1, 1].forEach(sd => {
    const lens = mesh(new THREE.TorusGeometry(0.085, 0.014, 8, 18), mat(0x6b4a36), sd * 0.09, 0.02, 0.27, false);
    headG.add(lens);
  });
  if (look.cap) { const c = mesh(new THREE.SphereGeometry(0.27, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), mat(look.cap), 0, 0.1, -0.02, false); c.scale.y = 0.75; headG.add(c); }
  // flower crown (not for capped hosts); fairies never bearded (lb00031)
  for (let i = 0; i < (look.cap ? 0 : 6); i++) {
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
  if (look.light) { const glow = new THREE.PointLight(0xffd9ec, 6, 9, 1.8); glow.position.y = 0.2; g.add(glow); } // lb00046: emissive wings/halo carry the glow; a light per fairy hung Safari
  if (look.teacup) { // cup + saucer + steam in her right hand
    const cup = new THREE.Group(); cup.position.set(0.1, -0.52, 0.14); armR.add(cup);
    cup.add(mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.03, 14), mat(0xffffff), 0, -0.06, 0, false));
    cup.add(mesh(new THREE.CylinderGeometry(0.11, 0.08, 0.13, 14), mat(0xffffff), 0, 0.03, 0, false));
    cup.add(mesh(new THREE.CircleGeometry(0.095, 14), mat(0xb86a3c), 0, 0.1, 0, false)).children;
    cup.children[cup.children.length - 1].rotation.x = -Math.PI / 2;
    const handle = mesh(new THREE.TorusGeometry(0.06, 0.016, 8, 14, Math.PI), mat(0xffffff), 0.12, 0.03, 0, false);
    handle.rotation.z = -Math.PI / 2; cup.add(handle);
    for (let k = 0; k < 2; k++)
      cup.add(mesh(new THREE.SphereGeometry(0.035 + k * 0.02, 8, 6),
        mat(0xffffff, { transparent: true, opacity: 0.65 - k * 0.2 }), 0.02 * k, 0.22 + k * 0.14, 0, false));
    armR.rotation.x = -0.85; // holding it up, inviting
  }
  g.scale.setScalar(look.scale || 1.15);
  (window.__fairies = window.__fairies || []).push(g);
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
  const g = new THREE.Group(); g.position.set(x, id.endsWith("Room") ? 0 : terrainHeightAt(x, z), z); g.rotation.y = rotY; scene.add(g);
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
  const entry = { g, lid, x, z, y: id.endsWith("Room") ? 0 : terrainHeightAt(x, z), id, opening: false };
  if (S.journey.chests[id]) lid.rotation.x = -1.85;
  journeyChests.push(entry);
  return entry;
}
/* lb00048: floating name label — a smiley water-drop with no name read as
   decoration. Every pickup/creature says what it is before you reach it. */
function makeNameLabel(text, y = 2.05, scale = 2.7) {
  const cv = document.createElement("canvas"); cv.width = 384; cv.height = 96;
  const c = cv.getContext("2d");
  c.font = "bold 44px system-ui, sans-serif"; c.textAlign = "center";
  c.lineWidth = 9; c.strokeStyle = "rgba(60,35,90,0.85)";
  c.strokeText(text, 192, 60); c.fillStyle = "#fff3c9"; c.fillText(text, 192, 60);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({
    map: new THREE.CanvasTexture(cv), transparent: true, depthTest: false }));
  sp.scale.set(scale, scale / 4, 1); sp.position.y = y; sp.renderOrder = 30;
  return sp;
}
const PICKUP_LABELS = { dewdrop: "💧 Dewdrop", clover: "🍀 Lucky Clover",
  bubble: "🫧 Song Bubble", apple: "🍎 Apple", page: "📄 Lost Page" };
function makePickup(kind, x, z, i, build) {
  const g = new THREE.Group(); g.position.set(x, terrainHeightAt(x, z), z); scene.add(g);
  const glow = mesh(new THREE.SphereGeometry(0.55, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xfff3b0, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false }), 0, 1.0, 0, false);
  g.add(glow); build(g);
  if (PICKUP_LABELS[kind]) g.add(makeNameLabel(PICKUP_LABELS[kind]));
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
  ground.scale.x = 0.78; ground.position.set(0, -0.045, -62); ground.receiveShadow = true; ground.userData.ground = true; scene.add(ground);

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
    [[-1.15, 3.4, 1.55, -0.65], [1.15, 3.4, 1.55, 0.65], [0, 5.2, 1.62, 0], [0, 3.6, -1.85, Math.PI]].forEach(([wx, wy, wz, ry]) => {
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
    houseGarden(wm, 3.1); // every building: windows + door + garden (lb00019)
    registerBuilding("The Windmill", "windmill", 21, -71, true, 4, true, "Miller Wren");
    addCollider(21, -71, 2.5);
  }

  // boundary: a fallen great tree across the old road + hedge + sign.
  // Beyond it, forest patches in the distance — a promise for a later piece.
  {
    // lb00019: NO artificial barrier by the rainbow — the old road is open;
    // the fallen tree lies beside it, colliders match the visual exactly.
    const trunk = mesh(new THREE.CylinderGeometry(0.85, 1.05, 17, 14), mat(0x8a6248), -16, 0.95, -93, true, true);
    trunk.rotation.z = Math.PI / 2; trunk.rotation.y = 0.5; scene.add(trunk);
    for (let k = -3; k <= 3; k++) addCollider(-16 + k * 2.2, -93 - k * 1.2, 1.0);
    for (let i = 0; i < 7; i++) {
      const blob = mesh(new THREE.SphereGeometry(rand(1.1, 1.7), 16, 12),
        mat([0x478f5e, 0x57b86b, 0x3f9c57][i % 3]), -22 + i * 2.0, rand(1.9, 2.7), -94.5 + rand(-0.5, 0.5));
      blob.scale.y = 0.75; scene.add(blob);
    }
    // scattered bushes flank the road, each solid exactly where it stands
    for (const bx of [-72, -52, -34, 26, 44, 62]) {
      const bush = mesh(new THREE.SphereGeometry(1.8, 16, 12), mat(0x478f5e), bx, 1.0, -91.5);
      bush.scale.y = 0.8; scene.add(bush); addCollider(bx, -91.5, 1.7);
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
      addCollider(x, z, 0.55 * s);
    }
    const sign = new THREE.Group(); sign.position.set(7.5, 0, -88.5); sign.rotation.y = 0.35; scene.add(sign);
    sign.add(mesh(new THREE.CylinderGeometry(0.09, 0.13, 2.6, 9), mat(0x6b4a36), 0, 1.3, 0));
    const board = makeSignBoard("old-road", "🌲 Old Road north → forest patches, streams, Silverhoof Hollow", { boardH: 1.05, maxBoardW: 4.9 });
    board.position.set(0, 2.3, 0.22) // lb00011 post behind board; sign.add(board);
    addCollider(7.5, -88.5, 0.4);
  }
  // lb00008: meadow edges open onto the expanse — sparse bushes, no walls.
  // The east side has the Hollow path gap around z=-62.
  for (let z = -40; z >= -90; z -= 9) {
    [-36, 36].forEach(x => {
      if (x > 0 && z > -70 && z < -54) return; // east path to Mushroom Hollow
      const bx = x + rand(-1.5, 1.5), bz = z + rand(-1.6, 1.6);
      const hedge = mesh(new THREE.SphereGeometry(rand(1.4, 2.0), 16, 12),
        mat([0x478f5e, 0x57b86b, 0x3f9c57][Math.abs(z * 3 | 0) % 3]), bx, terrainHeightAt(bx, bz) + 0.85, bz);
      hedge.scale.y = 0.85; scene.add(hedge); addCollider(bx, bz, 1.55);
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
  [-1.9, 1.9].forEach(px => { // planter garden flanking the open front
    stall.add(mesh(new THREE.CylinderGeometry(0.34, 0.42, 0.55, 12), mat(0xc75146), px, 0.28, 0.75));
    stall.add(mesh(new THREE.SphereGeometry(0.42, 12, 10), mat(0x57b86b), px, 0.82, 0.75, false));
    stall.add(mesh(new THREE.SphereGeometry(0.16, 10, 8), mat(0xff8fa3), px + 0.2, 1.12, 0.85, false));
  });
  registerBuilding("Tobin's Market stall", "stall-open-front", 12.2, 1.5, true, 0, true, "Tobin");
  addCollider(12.2, 1.5, 1.9);
  mabel.g.position.set(11.2, 2.0, 0.2); mabel.g.rotation.y = 2.2; scene.add(mabel.g);
}

/* ---- Fairy-house interior: Granny Wren's cozy room (enter via the door) ---- */
const INT = { x: 340, z: -340 }; // lb00010: interior pad far outside the world (was in the stream at 90,20 — popped in, contents visible, walls walk-through)
let interiorRoom = null; // lb00048: renders ONLY while she is inside (no distant doorless boxes)
const INTERIOR_ROOMS = []; // {room, pad:[x,z], extras:[objects]}
window.__interiorRooms = INTERIOR_ROOMS;
const granny = makeFairy({ dress: 0xe2725b, hair: 0xe8e8f0, glasses: true, teacup: true, scale: 1.22 }); // old woman, teacup in hand
{
  const room = new THREE.Group(); room.position.set(INT.x, 0, INT.z); scene.add(room); interiorRoom = room;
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
  // lb00046: no per-room PointLight (22 rooms hung Safari shader compile); emissive fire + window carry it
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
  { // tea + snacks laid out, steam curling (Alyssa: sit, tea, snacks)
    const plate = mesh(new THREE.CylinderGeometry(0.5, 0.42, 0.07, 18), mat(0xffffff), -1.05, 1.23, 0.55, false);
    table.add(plate);
    for (let k = 0; k < 5; k++)
      table.add(mesh(new THREE.SphereGeometry(0.16, 12, 10), mat([0xf2c14e, 0xffb26b, 0xff8fa3][k % 3]),
        -1.05 + Math.cos(k * 1.26) * 0.26, 1.36, 0.55 + Math.sin(k * 1.26) * 0.26, false));
    [-0.15, 0.25].forEach((dx, k) => {
      table.add(mesh(new THREE.CylinderGeometry(0.13, 0.1, 0.16, 14), mat(0xffffff), dx, 1.28, 0.75, false));
      table.add(mesh(new THREE.SphereGeometry(0.05, 8, 6),
        mat(0xffffff, { transparent: true, opacity: 0.7 }), dx, 1.55 + k * 0.12, 0.75, false));
    });
  }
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
  const exitPivot = new THREE.Group(); exitPivot.position.set(-0.75, 0, 0); doorG.add(exitPivot);
  const doorMesh = mesh(new THREE.CylinderGeometry(0.75, 0.75, 3.0, 16), mat(0x9c6644), 0.75, 1.5, 0);
  doorMesh.scale.z = 0.3; exitPivot.add(doorMesh);
  const doorTop = mesh(new THREE.SphereGeometry(0.75, 16, 12), mat(0x9c6644), 0.75, 3.0, 0);
  doorTop.scale.set(1, 0.8, 0.3); exitPivot.add(doorTop);
  exitPivot.add(mesh(new THREE.SphereGeometry(0.09, 10, 8), mat(0xf2c14e), 1.0, 1.1, -0.2, false));
  const exitEntry = { pivot: exitPivot, open: false, swing: 0, house: null, interior: true };
  DOORS.push(exitEntry); interiorRoom.userData.exitDoor = exitEntry;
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
  // lb00010: every interior wall solid (entry/exit only via the door prompt)
  for (let wx = -7; wx <= 7; wx += 1.4) {
    addCollider(INT.x + wx, INT.z - 5.9, 0.78);
    // south wall: solid except the open exit doorway corridor
    addCollider(INT.x + wx, INT.z + 6.2, 0.78,
      (px, pz) => !(interiorRoom.userData.exitDoor.open && Math.abs(px - INT.x) < 0.62));
  }
  for (let wz = -5.6; wz <= 5.6; wz += 1.4) { addCollider(INT.x - 7.5, INT.z + wz, 0.78); addCollider(INT.x + 7.5, INT.z + wz, 0.78); }
  addCollider(INT.x + 4.6, INT.z - 5.2, 1.5); // fireplace
  granny.g.position.set(INT.x - 2.6, 1.9, INT.z - 2.2); granny.g.rotation.y = 0.8; scene.add(granny.g);
  interiorRoom.userData.managedInterior = true;
  INTERIOR_ROOMS.push({ room: interiorRoom, pad: [INT.x, INT.z], extras: [granny.g] });
  INTERIOR_ROOMS[0].extras.push(makeTreasureChest(INT.x + 5.9, INT.z + 4.3, -2.2, "grannyRoom").g);
}

/* lb00014 (Akito, critical): Aurelia + grove REMOVED from the world entirely
   until the long-road slice builds the hidden forest far away. No model, no
   grove visuals, no interactable — nothing to see from anywhere reachable. */
const aurelia = null; // lb00032: real Aurelia built in the grove (northRefs.aurelia), gated by M12
const mendTargets = [];
/* applyMendVisuals: real implementation with mend targets (lb00033) */
buildOffset = null;
refreshPickups();

if (S.fountainRepaired) setFountainRepaired(false);
refreshPetals();


/* ================= lb00008: the wide kingdom + Mushroom Hollow =================
   Akito: "large expanses of land in every direction", "varied landscapes
   not just flat land". One heightfield (terrainHeightAt) carries rolling
   hills, dips, a stream cut, Mirror Lake and the Hollow dip east across a
   wide expanse from the meadows. Distant mountains/forest belts/lake glint
   soften into fog; bounds are far and story-shaped (softBound). The south
   forest and grove stay unreachable. */
const expanseSigns = [], denizenIdle = [], hiddenCreatures = [];
/* lb00047: expanseSign was block-scoped inside the lb00008 expanse block but
   called from the lb00035-38 region blocks (Crystal/Frozen/Starlit/Canopy) —
   ReferenceError on every boot since lb00035, shown by lb00046 diagnostics.
   Hoisted to top level; post stops below the board (lb00011 sign rule). */
const expanseSign = (id, x, z, rotY, text, title, extra) => {
  const g = new THREE.Group(); g.position.set(x, terrainHeightAt(x, z), z);
  g.rotation.y = rotY; scene.add(g);
  g.add(mesh(new THREE.CylinderGeometry(0.09, 0.13, 2.0, 9), mat(0x6b4a36), 0, 1.0, 0));
  const board = makeSignBoard(id, text, { boardH: 1.0, maxBoardW: 5.2 });
  board.position.set(0, 2.45, 0.24); g.add(board);
  addCollider(x, z, 0.4);
  expanseSigns.push({ id: "sign-" + id, x, z, y: terrainHeightAt(x, z), title, text, extra });
};
let glintMesh, glintPillar, glassesPickup;
const ROUTE = [[26, -62], [48, -58], [70, -62], [streamCenterX(-64), -64],
  [112, -68], [134, -70], [150, -72], [168, -66], [RISE.x, RISE.z]];
{
  let seed = 1234567;
  const srand = (a, b) => { seed = (seed * 1664525 + 1013904223) >>> 0; return a + (seed / 4294967296) * (b - a); };
  const nearRoute = (x, z, d) => ROUTE.some(([rx, rz]) => Math.hypot(x - rx, z - rz) < d)
    || Math.hypot(x - 165, z + 88) < d; // lake spur
  const inCore = (x, z) => (Math.hypot(x, z) < 52) || (Math.abs(x) < 40 && z < -28 && z > -98)
    || (Math.abs(x + 8) < 42 && z <= -98) || z > 84;
  const inWater = (x, z) => Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz) < 1.12
    || (z > -142 && z < 28 && Math.abs(x - streamCenterX(z)) < 7.5);

  /* --- the land itself: one big vertex-colored heightfield --- */
  {
    const SEG = 235, geo = new THREE.PlaneGeometry(VIEW.terrainSize, VIEW.terrainSize, SEG, SEG);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position, colors = [];
    const cLow = new THREE.Color(0x69bd63), cMid = new THREE.Color(0x8fd47a),
      cHigh = new THREE.Color(0xb9d98a), cRock = new THREE.Color(0x9a958c),
      cSand = new THREE.Color(0xe9d8a8), cMoss = new THREE.Color(0x3f8f57), tmp = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) + 35, z = pos.getZ(i) - 150;
      const h = terrainHeightAt(x, z);
      pos.setY(i, h - 0.07);
      const slope = Math.abs(terrainHeightAt(x + 2.2, z) - h) + Math.abs(terrainHeightAt(x, z + 2.2) - h);
      tmp.copy(cLow).lerp(cMid, clamp((h + 1) / 5, 0, 1)).lerp(cHigh, clamp((h - 4) / 7, 0, 1));
      const n = 0.5 + 0.5 * Math.sin(x * 0.16 + z * 0.13) * Math.cos(z * 0.11 - x * 0.09);
      tmp.offsetHSL(0, 0, (n - 0.5) * 0.045);
      if (slope > 0.85) tmp.lerp(cRock, clamp((slope - 0.85) / 1.4, 0, 0.8));
      const le = Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz);
      if (le < 1.22 && h < 0.4) tmp.lerp(cSand, 0.75);
      if (z > -142 && z < 28 && Math.abs(x - streamCenterX(z)) < 6 && h < 0.2) tmp.lerp(cSand, 0.55);
      const hd = Math.hypot(x - HOLLOW.x, z - HOLLOW.z);
      if (hd < 34) tmp.lerp(cMoss, (1 - hd / 34) * 0.55);
      colors.push(tmp.r, tmp.g, tmp.b);
    }
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
    ground.position.set(35, 0, -150); ground.receiveShadow = true; ground.userData.ground = true; scene.add(ground);
  }


  /* lb00048 north terrain apron: the big heightfield ends at z=-775, but
     the Hidden Forest, Silverhoof and the grove run to z=-1080 — walking
     north the ground simply stopped and sky-blue showed through, trees
     floating on blue (Akito, spring). This apron carries the same
     heightfield + vertex colours to the rim and beyond the bounds. */
  {
    const geo = new THREE.PlaneGeometry(820, 470, 150, 86);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position, colors = [];
    const cLow = new THREE.Color(0x4d9c58), cMid = new THREE.Color(0x69bd63),
      cHigh = new THREE.Color(0x9fd47a), cRock = new THREE.Color(0x9a958c),
      cSand = new THREE.Color(0xe9d8a8), tmp = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i) - 955;
      const h = terrainHeightAt(x, z);
      pos.setY(i, h - 0.09);
      const slope = Math.abs(terrainHeightAt(x + 2.2, z) - h) + Math.abs(terrainHeightAt(x, z + 2.2) - h);
      tmp.copy(cLow).lerp(cMid, clamp((h + 1) / 5, 0, 1)).lerp(cHigh, clamp((h - 4) / 7, 0, 1));
      const n = 0.5 + 0.5 * Math.sin(x * 0.16 + z * 0.13) * Math.cos(z * 0.11 - x * 0.09);
      tmp.offsetHSL(0, 0, (n - 0.5) * 0.045);
      if (slope > 0.85) tmp.lerp(cRock, clamp((slope - 0.85) / 1.4, 0, 0.8));
      const sl = Math.hypot((x - NORTH.silverLake.x) / NORTH.silverLake.rx, (z - NORTH.silverLake.z) / NORTH.silverLake.rz);
      if (sl < 1.22 && h < 0.4) tmp.lerp(cSand, 0.75);
      colors.push(tmp.r, tmp.g, tmp.b);
    }
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
    ground.position.set(0, 0, -955); ground.receiveShadow = true; ground.userData.ground = true;
    scene.add(ground);
  }
  /* lb00048 natural edge: forested foothills + mountains ring the land,
     sea to the south. Instanced (3 draw calls), trees rooted on the
     heightfield, colliders where the rim trees stand — she meets forest
     and slope, never an invisible wall. */
  {
    let eseed = 424242;
    const erand = (a, b) => { eseed = (eseed * 1664525 + 1013904223) >>> 0; return a + (eseed / 4294967296) * (b - a); };
    const pineSpots = [], mtnSpots = [];
    for (let z = -1078; z <= 78; z += 7.5) { // east + west rim forest
      pineSpots.push([WORLD_BOUNDS.maxX + erand(3, 15), z + erand(-3, 3), erand(1.7, 2.8)]);
      pineSpots.push([WORLD_BOUNDS.minX - erand(3, 15), z + erand(-3, 3), erand(1.7, 2.8)]);
    }
    for (let x = -342; x <= 342; x += 7.5) // north rim forest
      pineSpots.push([x + erand(-3, 3), WORLD_BOUNDS.minZ - erand(3, 15), erand(1.8, 3.0)]);
    for (let z = -1060; z <= 60; z += 42) { // mountains behind the forest
      mtnSpots.push([WORLD_BOUNDS.maxX + erand(46, 86), z + erand(-14, 14), erand(30, 52), erand(34, 58)]);
      mtnSpots.push([WORLD_BOUNDS.minX - erand(46, 86), z + erand(-14, 14), erand(30, 52), erand(34, 58)]);
    }
    for (let x = -330; x <= 330; x += 42)
      mtnSpots.push([x + erand(-14, 14), WORLD_BOUNDS.minZ - erand(46, 86), erand(32, 54), erand(36, 60)]);
    const dummy = new THREE.Object3D(), col = new THREE.Color();
    const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.32, 0.58, 3.6, 8), mat(0x6e5138), pineSpots.length);
    const canopies = new THREE.InstancedMesh(new THREE.ConeGeometry(2.1, 6.4, 9), mat(0xffffff), pineSpots.length);
    const pineGreens = [0x2f7d4f, 0x256b43, 0x35794e, 0x3f8f57];
    pineSpots.forEach(([x, z, sc], i) => {
      const y = terrainHeightAt(x, z);
      dummy.rotation.set(0, erand(0, 3), 0); dummy.scale.setScalar(sc);
      dummy.position.set(x, y + 1.8 * sc, z); dummy.updateMatrix(); trunks.setMatrixAt(i, dummy.matrix);
      dummy.position.set(x, y + (3.6 + 3.0) * sc, z); dummy.updateMatrix(); canopies.setMatrixAt(i, dummy.matrix);
      canopies.setColorAt(i, col.setHex(pineGreens[i % 4]));
      if (Math.abs(Math.abs(x) - WORLD_BOUNDS.maxX) < 9 || Math.abs(z - WORLD_BOUNDS.minZ) < 9)
        addCollider(x, z, 1.5 * sc); // rim trees are solid where they stand
    });
    trunks.userData.noCull = canopies.userData.noCull = true;
    scene.add(trunks, canopies);
    const mtns = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 7), mat(0xffffff, { flatShading: true, roughness: 1 }), mtnSpots.length);
    mtnSpots.forEach(([x, z, r, hgt], i) => {
      dummy.rotation.set(0, erand(0, 3), 0); dummy.scale.set(r, hgt, r);
      dummy.position.set(x, terrainHeightAt(x, z) + hgt / 2 - 4, z); dummy.updateMatrix();
      mtns.setMatrixAt(i, dummy.matrix);
      mtns.setColorAt(i, col.setHex([0x6f9a8c, 0x7fa8a0, 0x5f8f7d, 0x86a8b8][i % 4]));
    });
    mtns.userData.noCull = true; scene.add(mtns);
    // south sea + sand shore beyond the dunes
    const sea = mesh(new THREE.PlaneGeometry(980, 240), mat(0x5fb6dd, { roughness: 0.35 }), 0, 0.32, 218, false);
    sea.rotation.x = -Math.PI / 2; sea.userData.ground = true; scene.add(sea);
    const sand = mesh(new THREE.PlaneGeometry(980, 26), mat(0xeeddB2, { roughness: 1 }), 0, 0.3, 96, false, true);
    sand.rotation.x = -Math.PI / 2; sand.userData.ground = true; scene.add(sand);
    window.__edgeVisuals = { pines: pineSpots.length, mountains: mtnSpots.length };
  }

  /* --- distant mountains ring + far landmarks, fog-softened --- */
  for (let i = 0; i < 30; i++) {
    const a = (i / 30) * Math.PI * 2 + srand(-0.06, 0.06);
    const r = srand(430, 620), x = 35 + Math.cos(a) * r, z = -150 + Math.sin(a) * r;
    const hgt = srand(52, 112), rad = srand(58, 105);
    // lb00010: ONE mesh per mountain, snow as vertex color — no overlapping
    // cap cone, so no z-fighting flicker at rest or moving.
    const geo = new THREE.ConeGeometry(rad, hgt, 7, 6);
    const posA = geo.attributes.position, cols = [];
    const rockC = new THREE.Color([0x6f9a8c, 0x7fa8a0, 0x5f8f7d, 0x86a8b8][i % 4]);
    const snowC = new THREE.Color(0xf4fbff), tmpC = new THREE.Color();
    for (let v = 0; v < posA.count; v++) {
      const t = (posA.getY(v) + hgt / 2) / hgt; // 0 base .. 1 peak
      tmpC.copy(rockC).lerp(snowC, Math.max(0, Math.min(1, (t - 0.66) / 0.1)));
      cols.push(tmpC.r, tmpC.g, tmpC.b);
    }
    geo.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
    const m = mesh(geo, mat(0xffffff, { roughness: 1, flatShading: true, vertexColors: true }),
      x, hgt / 2 - 6, z, false);
    m.rotation.y = srand(0, 3); scene.add(m);
  }

  /* --- forest belts + scattered trees (instanced; clearly forest, not folk) --- */
  {
    const spots = [];
    const belts = [[-165, -60, -95, 62], [-165, 215, 34, 64], [222, 262, -150, 40],
      [-130, 175, -205, -112], [60, 215, 8, 60], [-165, -55, -95, 30]];
    for (const [x1, x2, z1, z2] of belts)
      for (let i = 0; i < 95; i++) {
        const x = srand(x1, x2), z = srand(z1, z2);
        if (!inCore(x, z) && !inWater(x, z) && clearOfRoutes(x, z, 8.5) && clearOfLandmarks(x, z)
          && Math.hypot(x - HOLLOW.x, z - HOLLOW.z) > 30) spots.push([x, z, srand(1.5, 2.6)]);
      }
    for (let i = 0; i < 240; i++) { // open-country scatter, sparse
      const x = srand(-172, 242), z = srand(-152, 65);
      if (!inCore(x, z) && !inWater(x, z) && clearOfRoutes(x, z, 8) && clearOfLandmarks(x, z)
        && Math.hypot(x - HOLLOW.x, z - HOLLOW.z) > 27
        && Math.hypot(x + 140, z - 42) > 13) spots.push([x, z, srand(1.1, 1.9)]);
    }
    const dummy = new THREE.Object3D(), col = new THREE.Color();
    const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.3, 0.55, 3.4, 8), mat(0x7d5a40), spots.length);
    const can1 = new THREE.InstancedMesh(new THREE.SphereGeometry(1.9, 14, 10), mat(0xffffff), spots.length);
    const can2 = new THREE.InstancedMesh(new THREE.SphereGeometry(1.35, 12, 9), mat(0xffffff), spots.length);
    const greens = [0x3f9c57, 0x57b86b, 0x2f7d4f, 0x6db36e, 0x478f5e];
    spots.forEach(([x, z, s], i) => {
      addCollider(x, z, 0.55 * s); // lb00010: every tree solid, slide-around
      const y = terrainHeightAt(x, z);
      dummy.rotation.set(0, srand(0, 3), 0); dummy.scale.setScalar(s);
      dummy.position.set(x, y + 1.7 * s, z); dummy.updateMatrix(); trunks.setMatrixAt(i, dummy.matrix);
      dummy.position.set(x, y + 4.3 * s, z); dummy.scale.set(s, s * 0.82, s);
      dummy.updateMatrix(); can1.setMatrixAt(i, dummy.matrix);
      can1.setColorAt(i, col.setHex(greens[i % 5]));
      dummy.position.set(x + 1.1 * s, y + 3.6 * s, z + 0.5 * s); dummy.scale.setScalar(s);
      dummy.updateMatrix(); can2.setMatrixAt(i, dummy.matrix);
      can2.setColorAt(i, col.setHex(greens[(i + 2) % 5]));
    });
    trunks.castShadow = can1.castShadow = true;
    scene.add(trunks, can1, can2);
  }

  /* --- rocks + outcrops, grass + flower drifts across the expanse --- */
  {
    const dummy = new THREE.Object3D(), col = new THREE.Color();
    const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0),
      mat(0xffffff, { flatShading: true, roughness: 1 }), 190);
    let ri = 0;
    while (ri < 190) {
      const x = srand(-172, 242), z = srand(-152, 65);
      if (inCore(x, z) || !clearOfRoutes(x, z, 5.5)) continue;
      const s = srand(0.35, 1.7);
      dummy.position.set(x, terrainHeightAt(x, z) + s * 0.32, z);
      dummy.rotation.set(srand(0, 3), srand(0, 3), srand(0, 3));
      dummy.scale.set(s, s * srand(0.55, 0.9), s); dummy.updateMatrix();
      rocks.setMatrixAt(ri, dummy.matrix);
      rocks.setColorAt(ri, col.setHex([0xa8a29a, 0x98928a, 0xb8b2a6, 0x8f9a94][ri % 4]));
      if (s > 0.55) addCollider(x, z, s * 0.8); // lb00010: rocks solid too
      ri++;
    }
    rocks.castShadow = true; scene.add(rocks);
    // named outcrop clusters near the route (colliders: solid, climb-around-able)
    [[58, -50], [102, -76], [126, -56], [176, -44], [146, -92], [-64, 22], [-108, -34], [84, 18]]
      .forEach(([x, z]) => {
        for (let k = 0; k < 4; k++) {
          const rx = x + srand(-2.4, 2.4), rz = z + srand(-2.4, 2.4), s = srand(1.1, 2.3);
          const rock = mesh(new THREE.DodecahedronGeometry(s, 0),
            mat(0xa39c92, { flatShading: true, roughness: 1 }), rx, terrainHeightAt(rx, rz) + s * 0.4, rz);
          rock.rotation.set(srand(0, 3), srand(0, 3), 0); rock.scale.y = 0.72; scene.add(rock);
        }
        addCollider(x, z, 2.6);
      });
    const grass = new THREE.InstancedMesh(new THREE.ConeGeometry(0.15, 0.62, 6), mat(0xffffff), 1300);
    let gi = 0;
    while (gi < 1300) {
      const x = srand(-172, 242), z = srand(-152, 65);
      if (inCore(x, z) || inWater(x, z)) continue;
      dummy.position.set(x, terrainHeightAt(x, z) + 0.26, z);
      dummy.rotation.set(srand(-0.18, 0.18), srand(0, 3), srand(-0.18, 0.18));
      dummy.scale.setScalar(srand(0.8, 1.9)); dummy.updateMatrix();
      grass.setMatrixAt(gi, dummy.matrix);
      grass.setColorAt(gi, col.setHex([0x63c273, 0x8fd694, 0x57b86b, 0xa8ecc0][gi % 4]));
      gi++;
    }
    scene.add(grass);
    const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.17, 10, 8), mat(0xffffff), 520);
    const stems = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.025, 0.04, 0.6, 6), mat(0x4d9c58), 520);
    const petalCols = [0xff8fa3, 0xffd166, 0xc77dff, 0xffffff, 0xffa26b, 0x74c0e8];
    let fi = 0;
    while (fi < 520) {
      const x = srand(-172, 242), z = srand(-152, 65);
      if (inCore(x, z) || inWater(x, z)) continue;
      const y = terrainHeightAt(x, z), s = srand(0.9, 1.7);
      dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(s);
      dummy.position.set(x, y + 0.3 * s, z); dummy.updateMatrix(); stems.setMatrixAt(fi, dummy.matrix);
      dummy.position.y = y + 0.64 * s; dummy.scale.set(s, s * 0.55, s); dummy.updateMatrix();
      heads.setMatrixAt(fi, dummy.matrix);
      heads.setColorAt(fi, col.setHex(petalCols[fi % 6]));
      fi++;
    }
    scene.add(stems, heads);
  }

  /* --- paths east: meadow gap -> stream crossing -> Hollow -> rise, lake spur --- */
  {
    const dummy = new THREE.Object3D();
    const curves = [new THREE.CatmullRomCurve3(ROUTE.map(([x, z]) => new THREE.Vector3(x, 0, z))),
      new THREE.CatmullRomCurve3([[158, -80], [166, -92], [174, -102]].map(([x, z]) => new THREE.Vector3(x, 0, z))),
      new THREE.CatmullRomCurve3([[0, 34], [-34, 40], [-74, 38], [-112, 42], [-136, 42]].map(([x, z]) => new THREE.Vector3(x, 0, z)))];
    const counts = [260, 60, 150], total = counts.reduce((a, b) => a + b, 0);
    const path = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 16), mat(0xe9d8a8, { roughness: 1 }), total);
    let di = 0;
    curves.forEach((curve, ci) => {
      for (let i = 0; i < counts[ci]; i++, di++) {
        const p = curve.getPoint(i / (counts[ci] - 1));
        const x = p.x + srand(-0.35, 0.35), z = p.z + srand(-0.35, 0.35);
        dummy.position.set(x, terrainHeightAt(x, z) + 0.05 + di * 0.0001, z);
        dummy.rotation.set(-Math.PI / 2, 0, srand(0, 3));
        dummy.scale.set(srand(1.5, 2.1), srand(1.3, 1.9), 1);
        dummy.updateMatrix(); path.setMatrixAt(di, dummy.matrix);
      }
    });
    path.receiveShadow = true; scene.add(path);
  }

  /* --- the stream: ribbon water in its cut, stepping stones at the crossing --- */
  {
    const pts = [];
    for (let z = 24; z >= -140; z -= 4) pts.push(z);
    const verts = [], idx = [];
    pts.forEach((z, i) => {
      const cx = streamCenterX(z), y = streamBedY(z) + 0.82;
      verts.push(cx - 2.7, y, z, cx + 2.7, y, z);
      if (i > 0) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
    geo.setIndex(idx); geo.computeVertexNormals();
    const water = new THREE.Mesh(geo, mat(0x5ec8e8,
      { transparent: true, opacity: 0.82, roughness: 0.15, emissive: 0x2a7aa8, emissiveIntensity: 0.3, side: THREE.DoubleSide }));
    scene.add(water);
    // reeds + bank stones
    for (let i = 0; i < 46; i++) {
      const z = srand(-136, 20), side = i % 2 ? 1 : -1;
      const x = streamCenterX(z) + side * srand(3.1, 4.2);
      const reed = mesh(new THREE.CylinderGeometry(0.03, 0.055, srand(1.1, 1.9), 6),
        mat(0x5fae6e), x, terrainHeightAt(x, z) + 0.7, z);
      reed.rotation.z = srand(-0.15, 0.15); scene.add(reed);
    }
  }

  /* --- Mirror Lake: still water, shore, jetty, sun glint --- */
  {
    const lake = mesh(new THREE.CircleGeometry(1, 48),
      mat(0x6ec6e8, { transparent: true, opacity: 0.9, roughness: 0.12, emissive: 0x2a7aa8, emissiveIntensity: 0.35 }),
      LAKE.x, LAKE.surfaceY, LAKE.z, false, true);
    lake.rotation.x = -Math.PI / 2; lake.scale.set(LAKE.rx * 0.94, LAKE.rz * 0.94, 1); scene.add(lake);
    const glintDisc = mesh(new THREE.CircleGeometry(7, 24),
      new THREE.MeshBasicMaterial({ color: 0xfff3b0, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false }),
      LAKE.x - 14, LAKE.surfaceY + 0.06, LAKE.z + 6, false);
    glintDisc.rotation.x = -Math.PI / 2; glintDisc.scale.set(1.7, 0.6, 1); scene.add(glintDisc);
    for (let i = 0; i < 26; i++) {
      const a = srand(0, Math.PI * 2);
      const x = LAKE.x + Math.cos(a) * LAKE.rx * 1.0, z = LAKE.z + Math.sin(a) * LAKE.rz * 1.0;
      const reed = mesh(new THREE.CylinderGeometry(0.035, 0.06, srand(1.2, 2.0), 6),
        mat(0x5fae6e), x, Math.max(terrainHeightAt(x, z), LAKE.surfaceY) + 0.7, z);
      reed.rotation.z = srand(-0.14, 0.14); scene.add(reed);
    }
    // little jetty on the north shore
    const jetty = new THREE.Group();
    const jx = 174, jz = -104; jetty.position.set(jx, 0, jz); jetty.rotation.y = 0.5; scene.add(jetty);
    for (let i = 0; i < 6; i++)
      jetty.add(mesh(new THREE.BoxGeometry(1.7, 0.14, 0.85), mat(i % 2 ? 0xa8764e : 0x9c6644),
        0, LAKE.surfaceY + 0.55, -i * 0.9, true, true));
    [[-0.75, 0], [0.75, 0], [-0.75, -4.2], [0.75, -4.2]].forEach(([px, pz]) =>
      jetty.add(mesh(new THREE.CylinderGeometry(0.09, 0.11, 1.6, 8), mat(0x7d4f33), px, LAKE.surfaceY - 0.1, pz)));
  }

  /* --- the Silent Bell Tower, far west on its hill (landmark + chest + lore) --- */
  {
    const tx = -140, tz = 42, ty = terrainHeightAt(tx, tz);
    const tower = new THREE.Group(); tower.position.set(tx, ty, tz); scene.add(tower);
    const stone = mat(0xb8b2a6), stoneDark = mat(0x9a948a);
    const shaftPts = [];
    for (let i = 0; i <= 8; i++) { const t = i / 8; shaftPts.push(new THREE.Vector2(3.1 - t * 0.9, t * 13)); }
    tower.add(mesh(new THREE.LatheGeometry(shaftPts, 18), stone, 0, 0, 0, true, true));
    tower.add(mesh(new THREE.CylinderGeometry(3.0, 3.3, 0.7, 18), stoneDark, 0, 13.2, 0));
    for (let i = 0; i < 4; i++) {
      const a = i / 4 * Math.PI * 2 + Math.PI / 4;
      tower.add(mesh(new THREE.CylinderGeometry(0.34, 0.4, 3.6, 10), stone, Math.cos(a) * 2.2, 15.2, Math.sin(a) * 2.2));
    }
    const roof = mesh(new THREE.ConeGeometry(3.6, 3.4, 18), mat(0x7a6fc9), 0, 18.6, 0); tower.add(roof);
    tower.add(mesh(new THREE.SphereGeometry(0.34, 12, 10), mat(0xf2c14e, { metalness: 0.55, roughness: 0.3 }), 0, 20.6, 0));
    const bellPts = [new THREE.Vector2(0.18, 1.5), new THREE.Vector2(0.85, 1.35), new THREE.Vector2(1.15, 0.55),
      new THREE.Vector2(1.3, 0.1), new THREE.Vector2(1.05, 0), new THREE.Vector2(0.4, 0.25)];
    tower.add(mesh(new THREE.LatheGeometry(bellPts, 22),
      mat(0xf2c14e, { metalness: 0.6, roughness: 0.3, emissive: 0x8a5f10, emissiveIntensity: 0.25 }), 0, 14.6, 0));
    const door = mesh(new THREE.CylinderGeometry(0.8, 0.8, 2.4, 14), mat(0x6b4a36), 0, 1.2, 2.85);
    door.scale.z = 0.35; tower.add(door);
    [[-1.6, 6, 2.2], [1.7, 9, 1.9], [0, 3.4, 2.95], [0, 7.5, -2.5], [-2.6, 4.5, 0], [2.6, 5.5, 0]].forEach(([wx, wy, wz]) => { // lb00048 all sides
      const win = mesh(new THREE.CircleGeometry(0.55, 16),
        mat(0xffdf8e, { emissive: 0xffb84d, emissiveIntensity: 1.15 }), wx, wy, wz, false);
      win.rotation.y = Math.atan2(wx, wz); tower.add(win);
    });
    houseGarden(tower, 4.1);
    registerBuilding("Silent Bell Tower", "tower", tx, tz, true, 6, true, "Keeper Bellamy");
    const towerLabel = makeNameLabel("🔔 Silent Bell Tower", 0, 7);
    towerLabel.position.set(tx, ty + 17, tz); scene.add(towerLabel);
    addCollider(tx, tz, 3.4);
  }

  /* --- Mushroom Hollow: cap houses, bakery, glowcaps, path lanterns --- */
  const mushroomHouse = (x, z, s, capColor, rotY) => {
    const def = { kind: "mushroom", x, z, rotY, s, r: 2.0 * s, doorX: x + Math.sin(rotY) * 2.6 * s, doorZ: z + Math.cos(rotY) * 2.6 * s, windowMats: [] };
    HOUSE_DEFS.push(def);
    const g = new THREE.Group(); g.position.set(x, terrainHeightAt(x, z), z);
    g.rotation.y = rotY; g.scale.setScalar(s); scene.add(g);
    const stemPts = [];
    for (let i = 0; i <= 8; i++) { const t = i / 8; stemPts.push(new THREE.Vector2(1.7 - Math.sin(t * Math.PI) * 0.22 - t * 0.3, t * 3.4)); }
    g.add(mesh(new THREE.LatheGeometry(stemPts, 20), mat(0xfff3e0), 0, 0, 0, true, true));
    const cap = mesh(new THREE.SphereGeometry(2.55, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2),
      mat(capColor), 0, 3.25, 0);
    cap.scale.y = 0.72; g.add(cap);
    for (let i = 0; i < 7; i++) {
      const a = srand(0, Math.PI * 2), rr = srand(0.5, 2.0);
      const dot = mesh(new THREE.SphereGeometry(srand(0.16, 0.3), 10, 8), mat(0xffffff),
        Math.cos(a) * rr, 3.25 + Math.sqrt(Math.max(0, 2.55 * 2.55 - rr * rr)) * 0.72 - 0.06, Math.sin(a) * rr, false);
      dot.scale.y = 0.45; g.add(dot);
    }
    const doorPivot = new THREE.Group(); doorPivot.position.set(-0.62, 0, 1.58); g.add(doorPivot);
    const door = mesh(new THREE.CylinderGeometry(0.62, 0.62, 2.9, 14), mat(0x9c6644), 0.62, 1.45, 0);
    door.scale.z = 0.32; doorPivot.add(door);
    doorPivot.add(mesh(new THREE.SphereGeometry(0.08, 10, 8), mat(0xf2c14e), 0.84, 0.85, 0.2, false));
    const doorway = mesh(new THREE.CylinderGeometry(0.6, 0.6, 2.95, 14), mat(0x3a2a20), 0, 1.48, 1.52, false);
    doorway.scale.z = 0.3; g.add(doorway);
    const doorEntry = { pivot: doorPivot, open: false, swing: 0, house: def };
    def.door = doorEntry; DOORS.push(doorEntry);
    [[-1.05, 1.55, 1.22, -0.65], [1.05, 1.55, 1.22, 0.65], [0, 1.7, -1.45, Math.PI]].forEach(([wx, wy, wz, ry]) => { // lb00048 +back
      const win = new THREE.Group(); win.position.set(wx, wy, wz); win.rotation.y = ry; g.add(win);
      win.add(mesh(new THREE.TorusGeometry(0.38, 0.08, 10, 20), mat(0x9c6644)));
      const glassM = mat(0xffdf8e, { emissive: 0xffb84d, emissiveIntensity: 0.8 });
      def.windowMats.push(glassM);
      win.add(mesh(new THREE.CircleGeometry(0.38, 20), glassM, 0, 0, 0.01, false));
    });
    houseGarden(g, 2.1);
    def.audit = { door: true, windows: 3, garden: true };
    def.g = g;
    addCollider(x, z, 2.0 * s, (px, pz) => doorWallBlocks(def, px, pz, def.door.open));
    return g;
  };
  mushroomHouse(148, -80, 1.25, 0xe2725b, 0.7);          // Bram's bakery (big)
  mushroomHouse(166, -82, 1.0, 0xc77dff, -0.5);
  mushroomHouse(170, -66, 0.92, 0x4a9c8c, -1.1);
  mushroomHouse(146, -60, 0.95, 0xd9a441, 1.2);
  mushroomHouse(160, -88, 0.85, 0xff8fa3, 0.2);
  { // bakery chimney + cold hearth smoke-less stack, flour sacks, oven glow slit
    const bx = 148, bz = -80, by = terrainHeightAt(bx, bz);
    const chim = mesh(new THREE.CylinderGeometry(0.32, 0.42, 1.7, 10), mat(0xb8a49a), bx + 1.7, by + 4.6, bz - 0.6);
    chim.rotation.z = -0.14; scene.add(chim); addCollider(bx + 1.7, bz - 0.6, 0.5);
    [[-2.6, 1.8], [-3.3, 0.9]].forEach(([dx, dz]) => {
      const sack = mesh(new THREE.SphereGeometry(0.62, 14, 10), mat(0xf3ead9), bx + dx, terrainHeightAt(bx + dx, bz + dz) + 0.45, bz + dz);
      sack.scale.set(1, 0.85, 1); scene.add(sack); addCollider(bx + dx, bz + dz, 0.6);
    });
  }

  /* ---- lb00018: enterable houses, obvious + real interiors ----
     Welcome dressing: bright warm windows, a lit lantern beside the door,
     a welcome mat and a clear stone path. Locked/nobody houses: dim
     windows, no lantern, no mat — readable from across the village. */
  /* lb00019 witch house: crooked, deep in the Witchwood west, away from
     the village. Distinct architecture: leaning walls, bent chimney,
     purple shingles, potion-green windows, herb garden. Index 9. */
  {
    const wx = -96, wz = -150, wrot = 0.85;
    const def = { kind: "witch", x: wx, z: wz, rotY: wrot, r: 2.3,
      doorX: wx + Math.sin(wrot) * 2.9, doorZ: wz + Math.cos(wrot) * 2.9, windowMats: [] };
    HOUSE_DEFS.push(def);
    const g = new THREE.Group(); g.position.set(wx, terrainHeightAt(wx, wz), wz); g.rotation.y = wrot; scene.add(g);
    const walls = mesh(new THREE.CylinderGeometry(1.85, 2.15, 3.1, 9), mat(0xe6dcc8), 0, 1.55, 0, true, true);
    walls.rotation.z = 0.055; g.add(walls); // the lean: it is listening
    const roof = mesh(new THREE.ConeGeometry(2.9, 2.5, 9), mat(0x5a4a8c), 0.18, 4.25, 0);
    roof.rotation.z = 0.09; g.add(roof);
    const chim = mesh(new THREE.CylinderGeometry(0.24, 0.34, 1.7, 8), mat(0x9a8a7a), 1.25, 4.7, -0.4);
    chim.rotation.z = -0.32; g.add(chim);
    for (let k = 0; k < 3; k++) { // curling smoke rings
      const puff = mesh(new THREE.SphereGeometry(0.3 + k * 0.14, 12, 10),
        mat(0xd8c8f0, { transparent: true, opacity: 0.55 - k * 0.13 }), 1.75 + k * 0.35, 5.7 + k * 0.55, -0.4, false);
      g.add(puff);
    }
    const door = new THREE.Group(); door.position.set(-0.68, 0, 1.95); g.add(door);
    const panel = mesh(new THREE.CylinderGeometry(0.68, 0.68, 2.95, 14), mat(0x5a3a6c), 0.68, 1.48, 0);
    panel.scale.z = 0.32; door.add(panel);
    const dTop = mesh(new THREE.SphereGeometry(0.68, 14, 10), mat(0x5a3a6c), 0.68, 2.95, 0);
    dTop.scale.set(1, 0.8, 0.32); door.add(dTop);
    door.add(mesh(new THREE.SphereGeometry(0.09, 10, 8), mat(0x9be7ff), 0.9, 0.9, 0.2));
    const doorway = mesh(new THREE.CylinderGeometry(0.65, 0.65, 3.0, 14), mat(0x2a1a33), 0, 1.5, 1.9, false);
    doorway.scale.z = 0.3; g.add(doorway);
    const doorEntry = { pivot: door, open: false, swing: 0, house: def };
    def.door = doorEntry; DOORS.push(doorEntry);
    [[-1.25, 1.9, 1.5, -0.75], [1.3, 2.25, 1.42, 0.8], [0.2, 3.1, 1.62, 0.12], [0, 2.0, -1.95, Math.PI]].forEach(([px, py, pz, ry]) => {
      const win = new THREE.Group(); win.position.set(px, py, pz); win.rotation.y = ry; g.add(win);
      win.add(mesh(new THREE.TorusGeometry(0.44, 0.09, 10, 20), mat(0x5a3a6c)));
      const glassM = mat(0xb8ffd9, { emissive: 0x4ad8a8, emissiveIntensity: 1.5 });
      def.windowMats.push(glassM);
      win.add(mesh(new THREE.CircleGeometry(0.44, 20), glassM, 0, 0, 0.01, false));
    });
    // potion bottles on the sill + herb garden + crooked fence
    [-0.5, 0, 0.5].forEach((dx, k) =>
      g.add(mesh(new THREE.SphereGeometry(0.17, 12, 10),
        mat([0xc77dff, 0x4ad8a8, 0xff8fa3][k], { emissive: [0x8c4ad8, 0x2a9c74, 0xd85a74][k], emissiveIntensity: 0.9 }),
        dx, 0.32, 2.25, false)));
    houseGarden(g, 2.9);
    def.audit = { door: true, windows: 4, garden: true };
    for (let k = 0; k < 6; k++) {
      const a = -2.4 + k * 0.42;
      const post = mesh(new THREE.BoxGeometry(0.12, 0.95, 0.12), mat(0x7d5a40),
        Math.sin(a) * 3.6, 0.45, Math.cos(a) * 3.6);
      post.rotation.z = (k % 2 ? 0.14 : -0.1); g.add(post);
    }
    def.g = g;
    addCollider(wx, wz, 2.3, (px, pz) => doorWallBlocks(def, px, pz, def.door.open));
    // a few leaning pines around her clearing, solid where they stand
    [[-104, -142], [-88, -158], [-103, -160], [-87, -141]].forEach(([tx2, tz2]) => makeTree(tx2, tz2, 1.7, 0, false, false, { deep: true }));
  }
  const INTERIORS = {}; // houseIndex -> {room, exitDoor, host}
  window.__interiors = INTERIORS;
  const decorateHouseDoor = i => {
    const h = HOUSE_DEFS[i]; if (!h || !h.g) return;
    if (!h.auditRegistered) { h.auditRegistered = true;
      registerBuilding((ENTERABLE_HOUSES[i] || {}).owner || h.kind, h.kind, h.x, h.z,
        !!(h.audit && h.audit.door), (h.audit || {}).windows || 0,
        !!(h.audit && h.audit.garden), (ENTERABLE_HOUSES[i] || {}).owner || null);
    }
    const welcome = !!ENTERABLE_HOUSES[i];
    h.windowMats.forEach(m => { m.emissiveIntensity = welcome ? 1.7 : 0.18; });
    if (!welcome) return;
    const g = h.g, front = h.front || (h.kind === "witch" ? 2.05 : 1.78);
    // welcome mat right at the threshold
    const matMesh = mesh(new THREE.BoxGeometry(1.5, 0.07, 0.95), mat(0xc75146), 0, 0.05, front + 0.55, false, true);
    g.add(matMesh);
    g.add(mesh(new THREE.BoxGeometry(1.24, 0.085, 0.7), mat(0xf2c14e), 0, 0.055, front + 0.55, false));
    // clear, bright stone path from the mat outward
    for (let k = 0; k < 4; k++)
      g.add(mesh(new THREE.CylinderGeometry(0.52, 0.58, 0.1, 14), mat(0xfff3d6),
        (k % 2 ? 0.18 : -0.18), 0.05, front + 1.35 + k * 0.85, false, true));
    // lit lantern hanging beside the door + warm halo
    const post = mesh(new THREE.CylinderGeometry(0.06, 0.08, 2.5, 8), mat(0x6b4a3a), 1.05, 1.25, front + 0.25);
    g.add(post);
    const arm = mesh(new THREE.BoxGeometry(0.62, 0.08, 0.08), mat(0x6b4a3a), 0.78, 2.48, front + 0.25);
    g.add(arm);
    const bulb = mesh(new THREE.SphereGeometry(0.24, 16, 12),
      mat(0xffe6a3, { emissive: 0xffc65c, emissiveIntensity: 2.6 }), 0.52, 2.18, front + 0.25, false);
    bulb.scale.y = 1.25; g.add(bulb);
    g.add(mesh(new THREE.ConeGeometry(0.34, 0.3, 10), mat(0x4a7a8c), 0.52, 2.52, front + 0.25, false));
    const halo = mesh(new THREE.SphereGeometry(0.85, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xffd98a, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false }),
      0.52, 2.18, front + 0.25, false);
    halo.renderOrder = 20; g.add(halo);
    h.doorLantern = bulb;
    // owner sign by the door: every house belongs to somebody (lb00019)
    const info = ENTERABLE_HOUSES[i];
    if (info) {
      const signG = new THREE.Group(); signG.position.set(-1.35, 0, front + 0.9); g.add(signG);
      signG.add(mesh(new THREE.CylinderGeometry(0.06, 0.08, 1.5, 8), mat(0x6b4a3a), 0, 0.75, 0));
      const board = makeSignBoard("owner-" + i, "🏡 " + info.owner, { boardH: 0.55, maxBoardW: 2.6 });
      board.position.set(0, 1.62, 0.14); signG.add(board);
    }
  };
  window.__decorateHouseDoor = decorateHouseDoor;
  HOUSE_DEFS.forEach((h, i) => decorateHouseDoor(i));

  /* Generic cozy interior on its own far pad (fog occludes it; contents
     never visible from outside): floor, solid walls, glowing window,
     fireplace, table+chairs, bed, bookshelf, rug, host, chest, exit door. */
  const makeInteriorRoom = i => {
    const info = ENTERABLE_HOUSES[i], [cx, cz] = info.pad;
    const room = new THREE.Group(); room.position.set(cx, 0, cz); scene.add(room);
    room.userData.managedInterior = true;
    const wood = mat(0x9c6644), woodDark = mat(0x7d4f33), wallM = mat(info.wall || 0xffe8f0);
    for (let k = 0; k < 9; k++)
      room.add(mesh(new THREE.BoxGeometry(15, 0.12, 1.28), mat(k % 2 ? 0xb8845a : 0xa8764e), 0, -0.06, -5.2 + k * 1.3, false, true));
    room.add(mesh(new THREE.BoxGeometry(15, 6.5, 0.4), wallM, 0, 3.25, -5.9, false, true));
    room.add(mesh(new THREE.BoxGeometry(0.4, 6.5, 12), wallM, -7.5, 3.25, 0, false, true));
    room.add(mesh(new THREE.BoxGeometry(0.4, 6.5, 12), wallM, 7.5, 3.25, 0, false, true));
    room.add(mesh(new THREE.BoxGeometry(15, 0.4, 12.4), mat(info.accent || 0xe2725b), 0, 6.6, 0, false));
    const win = new THREE.Group(); win.position.set(-3.6, 3.7, -5.65); room.add(win);
    win.add(mesh(new THREE.TorusGeometry(1.05, 0.14, 10, 26), mat(0xffffff)));
    win.add(mesh(new THREE.CircleGeometry(1.05, 26),
      mat(0xffdf8e, { emissive: 0xffb84d, emissiveIntensity: 1.1 }), 0, 0, 0.02, false));
    win.add(mesh(new THREE.BoxGeometry(0.09, 2.0, 0.06), mat(0xffffff), 0, 0, 0.05, false));
    win.add(mesh(new THREE.BoxGeometry(2.0, 0.09, 0.06), mat(0xffffff), 0, 0, 0.05, false));
    const fp = new THREE.Group(); fp.position.set(4.6, 0, -5.2); room.add(fp);
    fp.add(mesh(new THREE.BoxGeometry(2.6, 3.4, 1.1), mat(0xb8a49a), 0, 1.7, 0, true, true));
    fp.add(mesh(new THREE.BoxGeometry(1.5, 1.5, 0.3), mat(0x4a3226), 0, 0.95, 0.48, false));
    fp.add(mesh(new THREE.BoxGeometry(3.0, 0.22, 1.35), woodDark, 0, 2.15, 0.1));
    const fire = mesh(new THREE.ConeGeometry(0.5, 1.15, 14),
      mat(0xffa26b, { transparent: true, opacity: 0.9, emissive: 0xe2725b, emissiveIntensity: 1.6 }), 0, 0.95, 0.62, false);
    fp.add(fire);
    // lb00046: no per-room PointLight; emissive fire + window carry it
    const table = new THREE.Group(); table.position.set(-1.2, 0, -0.6); room.add(table);
    table.add(mesh(new THREE.CylinderGeometry(1.35, 1.35, 0.14, 22), wood, 0, 1.12, 0, true, true));
    table.add(mesh(new THREE.CylinderGeometry(0.16, 0.3, 1.1, 10), woodDark, 0, 0.55, 0));
    const pot = mesh(new THREE.SphereGeometry(0.34, 16, 12), mat(0x74c0e8), -0.4, 1.45, 0.15);
    pot.scale.y = 0.85; table.add(pot);
    [0.45, 0.85].forEach((dx, k) =>
      table.add(mesh(new THREE.CylinderGeometry(0.24, 0.27, 0.2, 14), mat(0xf2c14e), dx, 1.3, -0.3 + k * 0.55, false)));
    [[-2.9, -0.6, Math.PI / 2], [0.5, -0.6, -Math.PI / 2]].forEach(([x, z, ry]) => {
      const chair = new THREE.Group(); chair.position.set(x, 0, z); chair.rotation.y = ry; room.add(chair);
      chair.add(mesh(new THREE.BoxGeometry(0.85, 0.12, 0.85), wood, 0, 0.72, 0, true, true));
      chair.add(mesh(new THREE.BoxGeometry(0.85, 1.15, 0.12), wood, 0, 1.35, -0.4));
      addCollider(cx + x, cz + z, 0.55);
    });
    addCollider(cx - 1.2, cz - 0.6, 1.45);
    const bed = new THREE.Group(); bed.position.set(-5.6, 0, -3.6); room.add(bed);
    bed.add(mesh(new THREE.BoxGeometry(2.2, 0.55, 3.6), woodDark, 0, 0.42, 0, true, true));
    bed.add(mesh(new THREE.BoxGeometry(2.05, 0.34, 3.45), mat(0xfff7e0), 0, 0.85, 0, false, true));
    bed.add(mesh(new THREE.BoxGeometry(2.1, 0.2, 2.3), mat(info.accent || 0xc77dff), 0, 0.98, 0.55, false));
    const pillow = mesh(new THREE.SphereGeometry(0.55, 16, 12), mat(0xffffff), 0, 1.08, -1.35, false);
    pillow.scale.set(1.35, 0.45, 0.85); bed.add(pillow);
    addCollider(cx - 5.6, cz - 3.6, 1.7);
    const shelf = new THREE.Group(); shelf.position.set(6.9, 0, 0.8); shelf.rotation.y = -Math.PI / 2; room.add(shelf);
    shelf.add(mesh(new THREE.BoxGeometry(3.6, 4.6, 0.5), woodDark, 0, 2.3, -0.2, true, true));
    const bookCols = [0xe2725b, 0x74c0e8, 0xffd166, 0x95d5b2, 0xc77dff, 0xff8fa3, 0x4a9c8c];
    for (let row = 0; row < 4; row++) {
      shelf.add(mesh(new THREE.BoxGeometry(3.4, 0.12, 0.62), wood, 0, 0.55 + row * 1.08, 0.05));
      let bx = -1.55;
      while (bx < 1.45) {
        const bw = 0.22, bh = 0.72;
        shelf.add(mesh(new THREE.BoxGeometry(bw, bh, 0.42),
          mat(bookCols[Math.abs((bx * 10 + row * 3) | 0) % bookCols.length]),
          bx + bw / 2, 0.61 + row * 1.08 + bh / 2, 0.08, false));
        bx += bw + 0.05;
      }
    }
    addCollider(cx + 6.9, cz + 0.8, 1.3);
    const rug = mesh(new THREE.CircleGeometry(2.6, 30), mat(0xffd9ec), -0.6, 0.03, 1.6, false, true);
    rug.rotation.x = -Math.PI / 2; rug.scale.set(1.25, 0.85, 1); room.add(rug);
    const doorG = new THREE.Group(); doorG.position.set(0, 0, 5.85); room.add(doorG);
    doorG.add(mesh(new THREE.BoxGeometry(15, 6.5, 0.4), wallM, 0, 3.25, 0.35, false, true));
    const exitPivot = new THREE.Group(); exitPivot.position.set(-0.75, 0, 0); doorG.add(exitPivot);
    const doorMesh = mesh(new THREE.CylinderGeometry(0.75, 0.75, 3.0, 16), mat(0x9c6644), 0.75, 1.5, 0);
    doorMesh.scale.z = 0.3; exitPivot.add(doorMesh);
    const doorTop = mesh(new THREE.SphereGeometry(0.75, 16, 12), mat(0x9c6644), 0.75, 3.0, 0);
    doorTop.scale.set(1, 0.8, 0.3); exitPivot.add(doorTop);
    exitPivot.add(mesh(new THREE.SphereGeometry(0.09, 10, 8), mat(0xf2c14e), 1.0, 1.1, -0.2, false));
    const exitEntry = { pivot: exitPivot, open: false, swing: 0, house: null, interior: true, houseIndex: i };
    DOORS.push(exitEntry);
    for (let wx = -7; wx <= 7; wx += 1.4) {
      addCollider(cx + wx, cz - 5.9, 0.78);
      addCollider(cx + wx, cz + 6.2, 0.78,
        (px, pz) => !(exitEntry.open && Math.abs(px - cx) < 0.62));
    }
    for (let wz = -5.6; wz <= 5.6; wz += 1.4) { addCollider(cx - 7.5, cz + wz, 0.78); addCollider(cx + 7.5, cz + wz, 0.78); }
    addCollider(cx + 4.6, cz - 5.2, 1.5);
    const host = makeFairy(info.look || {});
    host.g.position.set(cx - 2.6, 1.9, cz - 2.2); host.g.rotation.y = 0.8; scene.add(host.g);
    const chestEntry = makeTreasureChest(cx + 5.9, cz + 4.3, -2.2, info.chest);
    INTERIOR_ROOMS.push({ room, pad: [cx, cz], extras: [host.g, chestEntry.g] });
    // theme props: the room reflects its owner + region (lb00019)
    const theme = info.theme || "";
    if (theme === "potions" || theme === "bakery" || theme === "feast") {
      const cauldron = mesh(new THREE.SphereGeometry(0.72, 18, 12), mat(0x3a3a4a), 3.2, 0.62, 1.8);
      cauldron.scale.y = 0.78; room.add(cauldron); addCollider(cx + 3.2, cz + 1.8, 0.85);
      room.add(mesh(new THREE.CircleGeometry(0.58, 18),
        mat(theme === "potions" ? 0x4ad8a8 : 0xffa26b, { emissive: theme === "potions" ? 0x2a9c74 : 0xe2725b, emissiveIntensity: 1.2 }),
        3.2, 1.08, 1.8, false)).children;
      room.children[room.children.length - 1].rotation.x = -Math.PI / 2;
      for (let k = 0; k < 6; k++)
        room.add(mesh(new THREE.SphereGeometry(0.2, 12, 10),
          mat([0xc77dff, 0x4ad8a8, 0xff8fa3, 0xffd166][k % 4], { emissive: 0x6a4a9c, emissiveIntensity: 0.7 }),
          5.6 + (k % 3) * 0.55, 1.6 + Math.floor(k / 3) * 0.75, -5.35, false));
    } else if (theme === "garden" || theme === "paths") {
      for (let k = 0; k < 7; k++) {
        const px = -6.3 + k * 0.9;
        room.add(mesh(new THREE.CylinderGeometry(0.3, 0.38, 0.55, 12), mat(0xc75146), px, 0.28, 4.6));
        const blob = mesh(new THREE.SphereGeometry(0.42, 14, 10), mat([0x57b86b, 0xff8fa3, 0xffd166][k % 3]), px, 0.85, 4.6, false);
        blob.scale.y = 0.8; room.add(blob);
      }
    } else if (theme === "sewing" || theme === "music" || theme === "lanterns" || theme === "post") {
      for (let k = 0; k < 5; k++) {
        const px = -6.2 + k * 1.15;
        room.add(mesh(new THREE.BoxGeometry(0.95, theme === "post" ? 0.7 : 1.25, 0.7),
          mat([0xffd166, 0xff8fa3, 0x95d5b2, 0xc77dff, 0x74c0e8][k]), px, theme === "post" ? 0.35 : 0.62, 4.7, false, true));
      }
      if (theme === "lanterns" || theme === "music")
        for (let k = 0; k < 4; k++)
          room.add(mesh(new THREE.SphereGeometry(0.3, 14, 10),
            mat(0xffe6a3, { emissive: 0xffc65c, emissiveIntensity: 1.8 }), -4.5 + k * 3, 4.9, 0.5, false));
    }
    INTERIORS[i] = { room, exitDoor: exitEntry, host, fire };
    return INTERIORS[i];
  };
  [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21].forEach(makeInteriorRoom); // lb00044: 14-21 rooms were missing
  INTERIORS[0] = { room: interiorRoom, exitDoor: interiorRoom.userData.exitDoor, host: granny };

  // glowcap ring: small glowing mushrooms the Hollow children tend
  for (let i = 0; i < 14; i++) {
    const a = i / 14 * Math.PI * 2, x = 157 + Math.cos(a) * 3.4, z = -71 + Math.sin(a) * 3.4;
    const y = terrainHeightAt(x, z), s = srand(0.7, 1.25);
    const g = new THREE.Group(); g.position.set(x, y, z); g.scale.setScalar(s); scene.add(g);
    g.add(mesh(new THREE.CylinderGeometry(0.13, 0.19, 0.5, 9), mat(0xfff3e0), 0, 0.25, 0));
    const cap = mesh(new THREE.SphereGeometry(0.46, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2),
      mat(0x9be7ff, { emissive: 0x4ab8e8, emissiveIntensity: 0.95 }), 0, 0.48, 0, false);
    cap.scale.y = 0.75; g.add(cap);
    addCollider(x, z, 0.42 * s);
  }
  makeLantern(152, -68, true); makeLantern(164, -74, true);
  makeLantern(169, -51, false); makeLantern(189, -49, false); // rise path, Pella's unlit ones (lb00011: clear of rise sign)
  makeLantern(135, -63, true); makeLantern(163, -105, true); // lb00011: clear of hollow/lake sign sightlines

  /* --- chests across the expanse (all openable via CHEST_DEFS) --- */
  makeTreasureChest(152.5, -84.5, 0.8, "hollowBakery");
  makeTreasureChest(-134, 47, -0.6, "towerWest");
  makeTreasureChest(181, -99, 2.4, "lakeShore");
  makeTreasureChest(64, -44, -1.1, "expanseHill");

  /* --- signs: board sized to fit, Read prompt via expanseSigns --- */
  // lb00047: expanseSign hoisted to top level (see expanseSigns)
  expanseSign("hollow-path", 35, -58, 1.35, "🍄 Mushroom Hollow → east, past the stream",
    "🪧 The Hollow Path Sign", "East across the wide land, over the stream, into the shaded dip. Bram bakes there. Mind the glowcaps.");
  expanseSign("mushroom-hollow", 141, -69, 1.2, "🍄 Mushroom Hollow — Bram's Bakery",
    "🪧 The Hollow Sign", "Feast folk live here. Recipes are history, paths are promises, and the bakery hearth has been cold since the visiting stopped.");
  expanseSign("hollow-rise", 184, -57, 0.7, "✨ Hollow Rise — high ground; gold glint far south",
    "🪧 The Rise Sign", "From the top you can see the whole south: forest patches to the horizon. Pella swears something gold glints out there.");
  expanseSign("mirror-lake", 171, -99, 2.6, "🪞 Mirror Lake — Heron fishes here; safe to swim",
    "🪧 The Lake Sign", "The lake shows the sky its own face. Wade the shallows, swim the deep — the water never harms a listener.");
  expanseSign("bell-tower", -134.5, 39, -0.8, "🔔 Silent Bell Tower — Keeper Bellamy lives here",
    "🪧 The Tower Sign", "The great bell hangs silent above the west hill. Nobody rings it. Nobody comes to listen. Yet.");

  /* --- the gold glint, far south in the forest (M6): seen, never reached --- */
  {
    const gy = terrainHeightAt(GLINT.x, GLINT.z);
    glintMesh = mesh(new THREE.OctahedronGeometry(2.6),
      mat(0xffd166, { emissive: 0xe8a81d, emissiveIntensity: 2.2, metalness: 0.5, roughness: 0.25 }),
      GLINT.x, gy + 9, GLINT.z, false);
    glintMesh.scale.y = 1.7; scene.add(glintMesh);
    glintPillar = mesh(new THREE.CylinderGeometry(1.1, 2.4, 26, 12, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffd98a, transparent: true, opacity: 0.22,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
      GLINT.x, gy + 13, GLINT.z, false);
    scene.add(glintPillar);
  }

  /* --- Madame Hoot's spectacles, dropped in the stream pool (M5) --- */
  {
    const gx = streamCenterX(-64), gz = -64;
    glassesPickup = new THREE.Group();
    glassesPickup.position.set(gx, streamBedY(-64) + 1.05, gz);
    const gold = mat(0xf2c14e, { metalness: 0.6, roughness: 0.25, emissive: 0xcc8a1d, emissiveIntensity: 0.7 });
    [-0.34, 0.34].forEach(dx => glassesPickup.add(mesh(new THREE.TorusGeometry(0.3, 0.05, 10, 22), gold, dx, 0, 0, false)));
    glassesPickup.add(mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.22, 8), gold, 0, 0.1, 0, false))
      .children;
    glassesPickup.children[glassesPickup.children.length - 1].rotation.z = Math.PI / 2;
    const glow = mesh(new THREE.SphereGeometry(0.85, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xfff3b0, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false }),
      0, 0, 0, false);
    glassesPickup.add(glow);
    glassesPickup.visible = false; scene.add(glassesPickup);
  }
}

/* ================= lb00016: the long road north =================
   Wide varied expanses between regions: rolling hills, dips, outcrops,
   forest patches, a north lake, an east-west stream, clearings. Walkable
   everywhere — only solid trees/rocks/walls block, no restricted areas,
   no invisible walls. Rune-stones 1-2, Fern, the Clearing of Bells, and
   far beyond them a misty arch hinting the hidden forest — hinted, not
   entered. Aurelia/grove are NOT built or visible anywhere. */
const northRefs = {};
const NORTH_ROUTE = [[0, -140], [-8, -186], [7, -226], [-14, -262], [2, -286],
  [16, -298], [4, -332], [-2, -360], [16, -390], [34, -412], [8, -438], [-2, -472], [-6, -500]];
{
  let seed = 987654321;
  const srand = (a, b) => { seed = (seed * 1664525 + 1013904223) >>> 0; return a + (seed / 4294967296) * (b - a); };
  const nearRoute = (x, z, d) => NORTH_ROUTE.some(([rx, rz]) => Math.hypot(x - rx, z - rz) < d);
  const inNorthWater = (x, z) => Math.hypot((x - NORTH.lake.x) / NORTH.lake.rx, (z - NORTH.lake.z) / NORTH.lake.rz) < 1.15
    || Math.abs(z - northStreamZ(x)) < 7;
  const inClearing = (x, z, d = 15) => [NORTH.rune1, NORTH.fernClearing, NORTH.rune2, NORTH.bells, NORTH.arch]
    .some(c => Math.hypot(x - c.x, z - c.z) < d);
  const dummy = new THREE.Object3D(), col = new THREE.Color();

  /* winding old road: sandy discs following terrain, meadows to the arch */
  {
    const curve = new THREE.CatmullRomCurve3(NORTH_ROUTE.map(([x, z]) => new THREE.Vector3(x, 0, z)));
    const N = 520, path = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 16), mat(0xe9d8a8, { roughness: 1 }), N);
    for (let i = 0; i < N; i++) {
      const p = curve.getPoint(i / (N - 1));
      const x = p.x + srand(-0.4, 0.4), z = p.z + srand(-0.4, 0.4);
      dummy.position.set(x, terrainHeightAt(x, z) + 0.06 + i * 0.00008, z);
      dummy.rotation.set(-Math.PI / 2, 0, srand(0, 3));
      dummy.scale.set(srand(1.6, 2.3), srand(1.4, 2.0), 1); dummy.updateMatrix();
      path.setMatrixAt(i, dummy.matrix);
    }
    path.receiveShadow = true; scene.add(path);
  }

  /* forest patches + open-country scatter + hidden-forest wall (all solid) */
  {
    const spots = [];
    const patch = (x1, x2, z1, z2, count, s1, s2) => {
      for (let i = 0; i < count; i++) {
        const x = srand(x1, x2), z = srand(z1, z2);
        if (clearOfRoutes(x, z, 9) && clearOfLandmarks(x, z) && !inNorthWater(x, z) && !inClearing(x, z)) spots.push([x, z, srand(s1, s2)]);
      }
    };
    patch(-120, 130, -238, -330, 330, 1.7, 2.9);   // first forest patch
    patch(-130, 140, -378, -468, 360, 1.8, 3.1);   // second, denser patch
    patch(-255, 325, -545, -170, 300, 1.2, 2.2);   // wide expanse scatter
    // hidden forest: a real wall of solid trunks beyond the arch — the
    // forest itself says "not yet", never an invisible barrier
    for (let x = -150; x <= 140; x += 3.4)
      for (let z = -516; z >= -544; z -= 4.2) {
        const jx = x + srand(-1.2, 1.2), jz = z + srand(-1.2, 1.2);
        if (clearOfRoutes(jx, jz, 7.5)) continue; // lb00048: arch gap is route-wide
        spots.push([jx, jz, srand(2.2, 3.4)]);
      }
    const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.3, 0.55, 3.4, 8), mat(0x6e5138), spots.length);
    const can1 = new THREE.InstancedMesh(new THREE.SphereGeometry(1.9, 14, 10), mat(0xffffff), spots.length);
    const can2 = new THREE.InstancedMesh(new THREE.SphereGeometry(1.35, 12, 9), mat(0xffffff), spots.length);
    const greens = [0x2f7d4f, 0x3f9c57, 0x256b43, 0x478f5e, 0x35794e];
    spots.forEach(([x, z, s], i) => {
      addCollider(x, z, 0.55 * s); // every tree solid, slide-around
      const y = terrainHeightAt(x, z);
      dummy.rotation.set(0, srand(0, 3), 0); dummy.scale.setScalar(s);
      dummy.position.set(x, y + 1.7 * s, z); dummy.updateMatrix(); trunks.setMatrixAt(i, dummy.matrix);
      dummy.position.set(x, y + 4.3 * s, z); dummy.scale.set(s, s * 0.85, s);
      dummy.updateMatrix(); can1.setMatrixAt(i, dummy.matrix);
      can1.setColorAt(i, col.setHex(greens[i % 5]));
      dummy.position.set(x + 1.1 * s, y + 3.6 * s, z + 0.5 * s); dummy.scale.setScalar(s);
      dummy.updateMatrix(); can2.setMatrixAt(i, dummy.matrix);
      can2.setColorAt(i, col.setHex(greens[(i + 2) % 5]));
    });
    trunks.castShadow = can1.castShadow = true;
    scene.add(trunks, can1, can2);
    northRefs.treeCount = spots.length;
  }

  /* rocks, grass, flowers, fireflies across the expanses */
  {
    const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0),
      mat(0xffffff, { flatShading: true, roughness: 1 }), 220);
    let ri = 0;
    while (ri < 220) {
      const x = srand(-255, 325), z = srand(-540, -165);
      if (nearRoute(x, z, 5) || inClearing(x, z, 10)) continue;
      const s = srand(0.35, 1.9);
      dummy.position.set(x, terrainHeightAt(x, z) + s * 0.32, z);
      dummy.rotation.set(srand(0, 3), srand(0, 3), srand(0, 3));
      dummy.scale.set(s, s * srand(0.55, 0.9), s); dummy.updateMatrix();
      rocks.setMatrixAt(ri, dummy.matrix);
      rocks.setColorAt(ri, col.setHex([0xa8a29a, 0x98928a, 0xb8b2a6, 0x8f9a94][ri % 4]));
      if (s > 0.55) addCollider(x, z, s * 0.8);
      ri++;
    }
    rocks.castShadow = true; scene.add(rocks);
    const grass = new THREE.InstancedMesh(new THREE.ConeGeometry(0.15, 0.62, 6), mat(0xffffff), 1500);
    let gi = 0;
    while (gi < 1500) {
      const x = srand(-255, 325), z = srand(-540, -160);
      if (inNorthWater(x, z)) continue;
      dummy.position.set(x, terrainHeightAt(x, z) + 0.26, z);
      dummy.rotation.set(srand(-0.18, 0.18), srand(0, 3), srand(-0.18, 0.18));
      dummy.scale.setScalar(srand(0.8, 2.0)); dummy.updateMatrix();
      grass.setMatrixAt(gi, dummy.matrix);
      grass.setColorAt(gi, col.setHex([0x4fae5f, 0x63c273, 0x8fd694, 0x35794e][gi % 4]));
      gi++;
    }
    scene.add(grass);
    const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.17, 10, 8), mat(0xffffff), 480);
    const stems = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.025, 0.04, 0.6, 6), mat(0x35794e), 480);
    const petalCols = [0xff8fa3, 0xffd166, 0xc77dff, 0xffffff, 0xffa26b, 0x74c0e8];
    let fi = 0;
    while (fi < 480) {
      const x = srand(-240, 310), z = srand(-530, -165);
      if (inNorthWater(x, z)) continue;
      const y = terrainHeightAt(x, z), s = srand(0.9, 1.7);
      dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(s);
      dummy.position.set(x, y + 0.3 * s, z); dummy.updateMatrix(); stems.setMatrixAt(fi, dummy.matrix);
      dummy.position.y = y + 0.64 * s; dummy.scale.set(s, s * 0.55, s); dummy.updateMatrix();
      heads.setMatrixAt(fi, dummy.matrix);
      heads.setColorAt(fi, col.setHex(petalCols[fi % 6]));
      fi++;
    }
    scene.add(stems, heads);
    // fireflies returning where she walks: soft glows in both patches
    const flies = new THREE.InstancedMesh(new THREE.SphereGeometry(0.09, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xfff3a0, transparent: true, opacity: 0.85 }), 160);
    for (let i = 0; i < 160; i++) {
      const band = i < 80 ? [-90, 100, -330, -240] : [-100, 110, -465, -380];
      const x = srand(band[0], band[1]), z = srand(band[2], band[3]);
      dummy.position.set(x, terrainHeightAt(x, z) + srand(0.8, 2.6), z);
      dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(srand(0.7, 1.6));
      dummy.updateMatrix(); flies.setMatrixAt(i, dummy.matrix);
    }
    scene.add(flies);
  }

  /* north stream ribbon + stepping stones where the road crosses */
  {
    const verts = [], idx = [], pts = [];
    for (let x = -260; x <= 330; x += 6) pts.push(x);
    pts.forEach((x, i) => {
      const cz = northStreamZ(x);
      verts.push(x, -0.32, cz - 2.8, x, -0.32, cz + 2.8);
      if (i > 0) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
    geo.setIndex(idx); geo.computeVertexNormals();
    scene.add(new THREE.Mesh(geo, mat(0x5ec8e8,
      { transparent: true, opacity: 0.82, roughness: 0.15, emissive: 0x2a7aa8, emissiveIntensity: 0.3, side: THREE.DoubleSide })));
    for (let i = 0; i < 6; i++) { // stepping stones at the road crossing
      const x = -2 + srand(-1.4, 1.4), z = northStreamZ(-2) - 4 + i * 1.7;
      const st = mesh(new THREE.DodecahedronGeometry(srand(0.7, 1.0), 0),
        mat(0xa39c92, { flatShading: true, roughness: 1 }), x, -0.15, z);
      st.scale.y = 0.45; scene.add(st);
    }
    for (let i = 0; i < 40; i++) {
      const x = srand(-240, 310), side = i % 2 ? 1 : -1;
      const z = northStreamZ(x) + side * srand(3.4, 4.6);
      const reed = mesh(new THREE.CylinderGeometry(0.03, 0.055, srand(1.1, 1.9), 6),
        mat(0x4d9c58), x, terrainHeightAt(x, z) + 0.7, z);
      reed.rotation.z = srand(-0.15, 0.15); scene.add(reed);
    }
  }

  /* north lake: still water, sandy shore reeds, sun glint */
  {
    const lake = mesh(new THREE.CircleGeometry(1, 48),
      mat(0x6ec6e8, { transparent: true, opacity: 0.9, roughness: 0.12, emissive: 0x2a7aa8, emissiveIntensity: 0.35 }),
      NORTH.lake.x, NORTH.lake.surfaceY, NORTH.lake.z, false, true);
    lake.rotation.x = -Math.PI / 2; lake.scale.set(NORTH.lake.rx * 0.94, NORTH.lake.rz * 0.94, 1); scene.add(lake);
    for (let i = 0; i < 24; i++) {
      const a = srand(0, Math.PI * 2);
      const x = NORTH.lake.x + Math.cos(a) * NORTH.lake.rx, z = NORTH.lake.z + Math.sin(a) * NORTH.lake.rz;
      const reed = mesh(new THREE.CylinderGeometry(0.035, 0.06, srand(1.2, 2.0), 6),
        mat(0x4d9c58), x, Math.max(terrainHeightAt(x, z), NORTH.lake.surfaceY) + 0.7, z);
      reed.rotation.z = srand(-0.14, 0.14); scene.add(reed);
    }
  }

  /* rune-stones: tall carved stones, glowing rune, hum when heard */
  const makeRuneStone = (c, id) => {
    const g = new THREE.Group(); g.position.set(c.x, terrainHeightAt(c.x, c.z), c.z);
    g.rotation.y = srand(0, 3); scene.add(g);
    const stone = mesh(new THREE.DodecahedronGeometry(1.6, 0),
      mat(0x9aa39b, { flatShading: true, roughness: 1 }), 0, 2.1, 0);
    stone.scale.set(0.85, 1.9, 0.6); g.add(stone);
    const rune = mesh(new THREE.TorusGeometry(0.55, 0.09, 10, 24),
      mat(0xffd166, { emissive: 0xe8a81d, emissiveIntensity: 1.6 }), 0, 2.7, 0.95, false);
    g.add(rune);
    const glow = mesh(new THREE.SphereGeometry(1.5, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xffe9a8, transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false }),
      0, 2.7, 0.6, false);
    g.add(glow);
    for (let i = 0; i < 5; i++) {
      const a = i / 5 * Math.PI * 2;
      const peb = mesh(new THREE.DodecahedronGeometry(0.4, 0), mat(0xa39c92, { flatShading: true }),
        Math.cos(a) * 2.2, 0.25, Math.sin(a) * 2.2);
      peb.scale.y = 0.6; g.add(peb);
    }
    addCollider(c.x, c.z, 1.5);
    northRefs[id] = { g, x: c.x, z: c.z, rune, glow };
    return g;
  };
  makeRuneStone(NORTH.rune1, "rune1");
  makeRuneStone(NORTH.rune2, "rune2");

  /* Fern the deer: gentle, big ears, spots; flees running feet */
  {
    const g = new THREE.Group();
    const fur = mat(0xb07a4e), cream = mat(0xf3e2c8), dark = mat(0x6b4a36);
    const body = mesh(new THREE.SphereGeometry(0.72, 22, 18), fur, 0, 1.25, 0);
    body.scale.set(0.85, 0.9, 1.35); g.add(body);
    const belly = mesh(new THREE.SphereGeometry(0.6, 18, 14), cream, 0, 1.1, 0.1, false);
    belly.scale.set(0.72, 0.75, 1.15); g.add(belly);
    for (let i = 0; i < 9; i++) {
      const spot = mesh(new THREE.SphereGeometry(0.11, 8, 6), cream,
        srand(-0.45, 0.45), 1.55 + srand(-0.15, 0.25), srand(-0.7, 0.5), false);
      spot.scale.y = 0.4; g.add(spot);
    }
    const neck = mesh(new THREE.CylinderGeometry(0.2, 0.3, 0.85, 12), fur, 0, 1.85, 0.85);
    neck.rotation.x = 0.5; g.add(neck);
    const headG = new THREE.Group(); headG.position.set(0, 2.3, 1.15); g.add(headG);
    const head = mesh(new THREE.SphereGeometry(0.36, 20, 16), fur); head.scale.set(0.85, 0.95, 1.1); headG.add(head);
    const muzzle = mesh(new THREE.SphereGeometry(0.2, 14, 10), cream, 0, -0.12, 0.36, false);
    muzzle.scale.set(0.85, 0.75, 1.1); headG.add(muzzle);
    headG.add(mesh(new THREE.SphereGeometry(0.075, 10, 8), mat(0x33241a), 0, -0.05, 0.56, false));
    [-1, 1].forEach(s => {
      headG.add(mesh(new THREE.SphereGeometry(0.065, 10, 8), mat(0x2a1c12), s * 0.2, 0.1, 0.28, false));
      const ear = mesh(new THREE.SphereGeometry(0.22, 12, 10), fur, s * 0.36, 0.32, -0.05);
      ear.scale.set(0.55, 1.25, 0.35); ear.rotation.z = s * -0.55; headG.add(ear);
      const inner = mesh(new THREE.SphereGeometry(0.14, 10, 8), mat(0xffc9d4), s * 0.38, 0.34, 0.02, false);
      inner.scale.set(0.4, 1.1, 0.25); inner.rotation.z = s * -0.55; headG.add(inner);
    });
    [[-0.34, 0.62], [0.34, 0.62], [-0.34, -0.68], [0.34, -0.68]].forEach(([lx, lz]) => {
      const leg = mesh(new THREE.CylinderGeometry(0.09, 0.065, 1.15, 10), fur, lx, 0.58, lz);
      g.add(leg);
      g.add(mesh(new THREE.SphereGeometry(0.1, 10, 8), dark, lx, 0.07, lz + 0.04, false));
    });
    const tail = mesh(new THREE.SphereGeometry(0.2, 12, 10), cream, 0, 1.5, -1.02, false);
    tail.scale.set(0.7, 1.1, 0.7); g.add(tail);
    const fx = NORTH.fernClearing.x + 6, fz = NORTH.fernClearing.z - 4;
    g.position.set(fx, terrainHeightAt(fx, fz), fz); g.rotation.y = -0.7; scene.add(g);
    addCollider(fx, fz, 0.9); // characters solid
    northRefs.fern = { g, headG, homeX: fx, homeZ: fz, fleeT: 0 };
    denizenIdle.push({ g, baseY: g.position.y, phase: 1.3, hover: 0 });
  }

  /* Clearing of Bells: wind-chimes hanging silent from branches */
  {
    const c = NORTH.bells, g = new THREE.Group();
    g.position.set(c.x, terrainHeightAt(c.x, c.z), c.z); scene.add(g);
    const bells = [];
    for (let t = 0; t < 4; t++) {
      const a = t / 4 * Math.PI * 2 + 0.4, tx = Math.cos(a) * 7.5, tz = Math.sin(a) * 7.5;
      const trunk = mesh(new THREE.CylinderGeometry(0.32, 0.55, 5.2, 10), mat(0x75513c), tx, 2.6, tz);
      g.add(trunk);
      const canopy = mesh(new THREE.SphereGeometry(2.6, 18, 14), mat([0x3f9c57, 0x478f5e, 0x57b86b, 0x2f7d4f][t]), tx, 6.2, tz);
      canopy.scale.y = 0.82; g.add(canopy);
      const branch = mesh(new THREE.CylinderGeometry(0.09, 0.14, 4.6, 8), mat(0x75513c),
        tx * 0.68, 4.9, tz * 0.68);
      branch.rotation.z = Math.cos(a) * 1.15; branch.rotation.x = -Math.sin(a) * 1.15; g.add(branch);
      addCollider(c.x + tx, c.z + tz, 0.8);
      for (let b = 0; b < 4; b++) {
        const bx = tx * (0.82 - b * 0.13), bz = tz * (0.82 - b * 0.13), by = 4.4 - b * 0.25;
        const string = mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.9, 5), mat(0xd9c9a8), bx, by, bz, false);
        g.add(string);
        const bellPts = [new THREE.Vector2(0.05, 0.34), new THREE.Vector2(0.2, 0.3),
          new THREE.Vector2(0.27, 0.1), new THREE.Vector2(0.3, 0), new THREE.Vector2(0.2, -0.02)];
        const bell = mesh(new THREE.LatheGeometry(bellPts, 16),
          mat(0xf2c14e, { metalness: 0.6, roughness: 0.3, emissive: 0x8a5f10, emissiveIntensity: 0.35 }),
          bx, by - 0.75, bz, false);
        g.add(bell); bells.push(bell);
      }
    }
    northRefs.chimes = { g, x: c.x, z: c.z, bells };
  }

  /* hidden-forest arch: two leaning trees, mist, fireflies bending one way */
  {
    const c = NORTH.arch, g = new THREE.Group();
    g.position.set(c.x, terrainHeightAt(c.x, c.z), c.z); scene.add(g);
    [-1, 1].forEach(s => {
      const trunk = mesh(new THREE.CylinderGeometry(0.42, 0.75, 9.5, 12), mat(0x5d4630), s * 3.4, 4.4, 0);
      trunk.rotation.z = s * -0.34; g.add(trunk);
      const canopy = mesh(new THREE.SphereGeometry(3.4, 18, 14), mat(0x256b43), s * 1.8, 9.4, 0);
      canopy.scale.y = 0.8; g.add(canopy);
      addCollider(c.x + s * 3.4, c.z, 1.0);
    });
    const crown = mesh(new THREE.SphereGeometry(3.0, 18, 14), mat(0x2f7d4f), 0, 10.6, 0);
    crown.scale.set(1.5, 0.65, 1); g.add(crown);
    for (let i = 0; i < 7; i++) { // mist veiling whatever lies beyond
      const mist = mesh(new THREE.SphereGeometry(srand(2.2, 3.6), 16, 12),
        new THREE.MeshBasicMaterial({ color: 0xeaf6ff, transparent: true, opacity: 0.16, depthWrite: false }),
        srand(-3.5, 3.5), srand(1.2, 4.2), -3 - i * 2.4, false);
      mist.scale.y = 0.55; g.add(mist);
    }
    northRefs.arch = { g, x: c.x, z: c.z };
  }

  /* chests on the long road (wrong turns rewarded, never punished) */
  makeTreasureChest(NORTH.fernClearing.x - 5, NORTH.fernClearing.z + 3, 0.7, "fernClearing");
  makeTreasureChest(-96, -352, -0.8, "northLakeShore");
  makeTreasureChest(88, -452, 1.9, "bellsEast");
  makeTreasureChest(-58, -486, 0.4, "archWest");

  /* signs: post stops below board, nothing in the sightline cone */
  const northSign = (id, x, z, rotY, text, title, extra) => {
    const g = new THREE.Group(); g.position.set(x, terrainHeightAt(x, z), z);
    g.rotation.y = rotY; scene.add(g);
    g.add(mesh(new THREE.CylinderGeometry(0.09, 0.13, 2.0, 9), mat(0x6b4a36), 0, 1.0, 0));
    const board = makeSignBoard(id, text, { boardH: 1.0, maxBoardW: 5.2 });
    board.position.set(0, 2.45, 0.24); g.add(board); // post ends below the board
    addCollider(x, z, 0.4);
    expanseSigns.push({ id: "sign-" + id, x, z, y: terrainHeightAt(x, z), title, text, extra });
  };
  northSign("long-road", 4.5, -196, 2.9, "🌲 Long Road north → follow the rune-stones",
    "🪧 The Long Road Sign", "Miles and miles of wide land. Rune-stones mark the old road; each hums when the previous was heard. Walk gently, listen often.");
  northSign("first-patch", -6, -248, 2.7, "🌿 First Forest Patch — Fern the deer lives here",
    "🪧 The First Patch Sign", "Dimmer, quieter, fireflies returning where a listener walks. Someone shy lives in the clearing beyond.");
  northSign("north-stream", 3.5, -348, 3.0, "💧 North Stream — cross on the stepping stones",
    "🪧 The Stream Sign", "Wade the shallows or hop the stones. The water never harms a listener.");
  northSign("bells", 14, -426, 2.6, "🔔 Clearing of Bells — talk to the wind chimes",
    "🪧 The Bells Sign", "Wind chimes hang in the trees here and have gone silent. Walk up to them and talk to them — things that were loved can answer.");
  northSign("hidden-arch", 1.5, -492, 2.95, "🌫️ Hidden Forest north — follow the pale path",
    "🪧 The Arch Sign", "Keep going north on the pale path. Follow the silver hoofprints, then the clue signs. Fern the deer waits at the far end.");
}


/* ================= lb00022: M11 beyond the arch =================
   Large expanse: silver stream, hoofprint trail, Silverhoof Hollow
   (root-burrow tracker folk — distinct architecture/culture), rune-stone 3
   at the hidden forest's edge. Aurelia still far beyond, not built. */
const HOOFPRINTS = [];
{
  let seed = 246813579;
  const srand = (a, b) => { seed = (seed * 1664525 + 1013904223) >>> 0; return a + (seed / 4294967296) * (b - a); };
  const dummy = new THREE.Object3D(), col = new THREE.Color();
  const TRAIL = [[-6, -505], [-6, -545], [-4, -572], [2, -592], [14, -616], [26, -640],
    [34, -664], [44, -688], [64, -716]];
  const nearTrail = (x, z, d) => TRAIL.some(([rx, rz]) => Math.hypot(x - rx, z - rz) < d);
  const inSilverWater = (x, z) => Math.abs(z - silverStreamZ(x)) < 8
    || Math.hypot((x - NORTH.silverLake.x) / NORTH.silverLake.rx, (z - NORTH.silverLake.z) / NORTH.silverLake.rz) < 1.15;
  const inClear = (x, z, d = 16) => [NORTH.hollow, NORTH.rune3].some(c => Math.hypot(x - c.x, z - c.z) < d);
  // faint old path arch -> stream -> hollow (prints take over after stream)
  {
    const curve = new THREE.CatmullRomCurve3(TRAIL.map(([x, z]) => new THREE.Vector3(x, 0, z)));
    const N = 340, path = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 14), mat(0xe9d8a8, { roughness: 1 }), N);
    for (let i = 0; i < N; i++) {
      const pt = curve.getPoint(i / (N - 1));
      const x = pt.x + srand(-0.5, 0.5), z = pt.z + srand(-0.5, 0.5);
      dummy.position.set(x, terrainHeightAt(x, z) + 0.06 + i * 0.00008, z);
      dummy.rotation.set(-Math.PI / 2, 0, srand(0, 3));
      dummy.scale.set(srand(1.3, 1.9), srand(1.1, 1.6), 1); dummy.updateMatrix();
      path.setMatrixAt(i, dummy.matrix);
    }
    path.receiveShadow = true; scene.add(path);
  }
  // forest + expanse scatter, all solid; hidden-forest trunk wall far north
  {
    const spots = [];
    for (let i = 0; i < 520; i++) {
      const x = srand(-255, 325), z = srand(-765, -512);
      if (clearOfRoutes(x, z, 9.5) && clearOfLandmarks(x, z) && !inSilverWater(x, z) && !inClear(x, z)) spots.push([x, z, srand(1.5, 3.0)]);
    }
    for (let x = -160; x <= 220; x += 3.6)
      for (let z = -734; z >= -766; z -= 4.4) {
        const jx = x + srand(-1.2, 1.2), jz = z + srand(-1.2, 1.2);
        if (clearOfRoutes(jx, jz, 7.5)) continue; // lb00048: doorway gap is route-wide
        spots.push([jx, jz, srand(2.3, 3.5)]);
      }
    const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.3, 0.55, 3.4, 8), mat(0x5d4630), spots.length);
    const can1 = new THREE.InstancedMesh(new THREE.SphereGeometry(1.9, 14, 10), mat(0xffffff), spots.length);
    const can2 = new THREE.InstancedMesh(new THREE.SphereGeometry(1.35, 12, 9), mat(0xffffff), spots.length);
    const greens = [0x256b43, 0x2f7d4f, 0x1f5c3a, 0x35794e, 0x478f5e];
    spots.forEach(([x, z, sc], i) => {
      addCollider(x, z, 0.55 * sc);
      const y = terrainHeightAt(x, z);
      dummy.rotation.set(0, srand(0, 3), 0); dummy.scale.setScalar(sc);
      dummy.position.set(x, y + 1.7 * sc, z); dummy.updateMatrix(); trunks.setMatrixAt(i, dummy.matrix);
      dummy.position.set(x, y + 4.3 * sc, z); dummy.scale.set(sc, sc * 0.85, sc);
      dummy.updateMatrix(); can1.setMatrixAt(i, dummy.matrix); can1.setColorAt(i, col.setHex(greens[i % 5]));
      dummy.position.set(x + 1.1 * sc, y + 3.6 * sc, z + 0.5 * sc); dummy.scale.setScalar(sc);
      dummy.updateMatrix(); can2.setMatrixAt(i, dummy.matrix); can2.setColorAt(i, col.setHex(greens[(i + 2) % 5]));
    });
    trunks.castShadow = can1.castShadow = true; scene.add(trunks, can1, can2);
    northRefs.silverTreeCount = spots.length;
  }
  // rocks, grass, flowers, fireflies
  {
    const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), mat(0xffffff, { flatShading: true, roughness: 1 }), 150);
    let ri = 0;
    while (ri < 150) {
      const x = srand(-255, 325), z = srand(-760, -515);
      if (!clearOfRoutes(x, z, 6) || inClear(x, z, 10)) continue;
      const sc = srand(0.35, 2.0);
      dummy.position.set(x, terrainHeightAt(x, z) + sc * 0.32, z);
      dummy.rotation.set(srand(0, 3), srand(0, 3), srand(0, 3));
      dummy.scale.set(sc, sc * srand(0.55, 0.9), sc); dummy.updateMatrix();
      rocks.setMatrixAt(ri, dummy.matrix);
      rocks.setColorAt(ri, col.setHex([0xa8a29a, 0x98928a, 0xb8b2a6][ri % 3]));
      if (sc > 0.55) addCollider(x, z, sc * 0.8);
      ri++;
    }
    rocks.castShadow = true; scene.add(rocks);
    const grass = new THREE.InstancedMesh(new THREE.ConeGeometry(0.15, 0.62, 6), mat(0xffffff), 1100);
    let gi = 0;
    while (gi < 1100) {
      const x = srand(-255, 325), z = srand(-760, -512);
      if (inSilverWater(x, z)) continue;
      dummy.position.set(x, terrainHeightAt(x, z) + 0.26, z);
      dummy.rotation.set(srand(-0.18, 0.18), srand(0, 3), srand(-0.18, 0.18));
      dummy.scale.setScalar(srand(0.8, 2.0)); dummy.updateMatrix();
      grass.setMatrixAt(gi, dummy.matrix);
      grass.setColorAt(gi, col.setHex([0x4fae5f, 0x63c273, 0x35794e, 0x8fd694][gi % 4]));
      gi++;
    }
    scene.add(grass);
    const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.17, 10, 8), mat(0xffffff), 340);
    const stems = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.025, 0.04, 0.6, 6), mat(0x35794e), 340);
    let fi = 0;
    while (fi < 340) {
      const x = srand(-240, 310), z = srand(-755, -515);
      if (inSilverWater(x, z)) continue;
      const y = terrainHeightAt(x, z), sc = srand(0.9, 1.7);
      dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(sc);
      dummy.position.set(x, y + 0.3 * sc, z); dummy.updateMatrix(); stems.setMatrixAt(fi, dummy.matrix);
      dummy.position.y = y + 0.64 * sc; dummy.scale.set(sc, sc * 0.55, sc); dummy.updateMatrix();
      heads.setMatrixAt(fi, dummy.matrix);
      heads.setColorAt(fi, col.setHex([0xffffff, 0xc77dff, 0xffd166, 0x9be7ff][fi % 4]));
      fi++;
    }
    scene.add(stems, heads);
    const flies = new THREE.InstancedMesh(new THREE.SphereGeometry(0.09, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xd8f4ff, transparent: true, opacity: 0.9 }), 140);
    for (let i = 0; i < 140; i++) {
      const x = srand(-120, 160), z = srand(-740, -530);
      dummy.position.set(x, terrainHeightAt(x, z) + srand(0.8, 2.8), z);
      dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(srand(0.7, 1.6));
      dummy.updateMatrix(); flies.setMatrixAt(i, dummy.matrix);
    }
    scene.add(flies);
  }
  // silver stream ribbon + stepping stones + reeds; silver lake
  {
    const verts = [], idx = [], pts = [];
    for (let x = -260; x <= 330; x += 6) pts.push(x);
    pts.forEach((x, i) => {
      const cz = silverStreamZ(x);
      verts.push(x, -0.35, cz - 3.4, x, -0.35, cz + 3.4);
      if (i > 0) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
    geo.setIndex(idx); geo.computeVertexNormals();
    scene.add(new THREE.Mesh(geo, mat(0x8fd8f0,
      { transparent: true, opacity: 0.85, roughness: 0.12, emissive: 0x3a8ab8, emissiveIntensity: 0.4, side: THREE.DoubleSide })));
    for (let i = 0; i < 7; i++) {
      const x = -4 + srand(-1.6, 1.6), z = silverStreamZ(-4) - 5 + i * 1.7;
      const st = mesh(new THREE.DodecahedronGeometry(srand(0.75, 1.05), 0),
        mat(0xa39c92, { flatShading: true, roughness: 1 }), x, -0.18, z);
      st.scale.y = 0.45; scene.add(st);
    }
    for (let i = 0; i < 44; i++) {
      const x = srand(-240, 310), side = i % 2 ? 1 : -1;
      const z = silverStreamZ(x) + side * srand(4.0, 5.4);
      const reed = mesh(new THREE.CylinderGeometry(0.03, 0.055, srand(1.1, 1.9), 6),
        mat(0x4d9c58), x, terrainHeightAt(x, z) + 0.7, z);
      reed.rotation.z = srand(-0.15, 0.15); scene.add(reed);
    }
    const lake = mesh(new THREE.CircleGeometry(1, 48),
      mat(0x6ec6e8, { transparent: true, opacity: 0.9, roughness: 0.12, emissive: 0x2a7aa8, emissiveIntensity: 0.35 }),
      NORTH.silverLake.x, NORTH.silverLake.surfaceY, NORTH.silverLake.z, false, true);
    lake.rotation.x = -Math.PI / 2; lake.scale.set(NORTH.silverLake.rx * 0.94, NORTH.silverLake.rz * 0.94, 1); scene.add(lake);
  }
  // silver hoofprints: vanish/reappear; magic glasses hold them steady
  {
    const curve = new THREE.CatmullRomCurve3(TRAIL.slice(3).map(([x, z]) => new THREE.Vector3(x, 0, z)));
    for (let i = 0; i < 44; i++) {
      const pt = curve.getPoint(i / 43);
      const side = i % 2 ? 0.55 : -0.55;
      const x = pt.x + side, z = pt.z + (i % 2 ? 0.4 : -0.4);
      const m = mat(0xe8f4ff, { emissive: 0x9fd4ff, emissiveIntensity: 1.6, transparent: true, opacity: 0.9 });
      const print = mesh(new THREE.TorusGeometry(0.34, 0.11, 8, 18, Math.PI * 1.35), m,
        x, terrainHeightAt(x, z) + 0.14, z, false);
      print.rotation.x = -Math.PI / 2; print.rotation.z = srand(0, 3);
      print.scale.set(1, 1.35, 1); scene.add(print);
      HOOFPRINTS.push({ x, z, mat: m, phase: i * 0.7, seen: false });
    }
    northRefs.prints = HOOFPRINTS;
  }
  // rune-stone 3 + hidden-forest doorway arch beyond it (M12, not entered)
  {
    const c = NORTH.rune3, g = new THREE.Group();
    g.position.set(c.x, terrainHeightAt(c.x, c.z), c.z); g.rotation.y = 0.6; scene.add(g);
    const stone = mesh(new THREE.DodecahedronGeometry(1.7, 0), mat(0x9aa39b, { flatShading: true, roughness: 1 }), 0, 2.3, 0);
    stone.scale.set(0.85, 2.0, 0.6); g.add(stone);
    const rune = mesh(new THREE.TorusGeometry(0.58, 0.1, 10, 24),
      mat(0xd8f4ff, { emissive: 0x6ab8e8, emissiveIntensity: 1.8 }), 0, 3.0, 1.0, false);
    g.add(rune);
    const glow = mesh(new THREE.SphereGeometry(1.7, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xd8f4ff, transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false }),
      0, 3.0, 0.6, false);
    g.add(glow); addCollider(c.x, c.z, 1.6);
    northRefs.rune3 = { g, x: c.x, z: c.z, rune, glow };
    const archG = new THREE.Group(); archG.position.set(c.x, terrainHeightAt(c.x, c.z - 14), c.z - 14); scene.add(archG);
    [-1, 1].forEach(sd => {
      const trunk = mesh(new THREE.CylinderGeometry(0.45, 0.8, 10.5, 12), mat(0x4a3826), sd * 3.8, 4.8, 0);
      trunk.rotation.z = sd * -0.36; archG.add(trunk);
      const canopy = mesh(new THREE.SphereGeometry(3.8, 18, 14), mat(0x1f5c3a), sd * 2.0, 10.4, 0);
      canopy.scale.y = 0.8; archG.add(canopy);
      addCollider(c.x + sd * 3.8, c.z - 14, 1.1);
    });
    const crown = mesh(new THREE.SphereGeometry(3.4, 18, 14), mat(0x256b43), 0, 11.8, 0);
    crown.scale.set(1.5, 0.65, 1); archG.add(crown);
    for (let i = 0; i < 8; i++) {
      const mist = mesh(new THREE.SphereGeometry(srand(2.4, 3.8), 16, 12),
        new THREE.MeshBasicMaterial({ color: 0xeaf6ff, transparent: true, opacity: 0.17, depthWrite: false }),
        srand(-4, 4), srand(1.2, 4.6), -3 - i * 2.6, false);
      mist.scale.y = 0.55; archG.add(mist);
    }
    northRefs.hiddenArch = { g: archG, x: c.x, z: c.z - 14 };
  }
  makeTreasureChest(-38, -596, 0.5, "silverShore");
  makeTreasureChest(96, -682, -0.7, "hollowEast");
  const silverSign = (id, x, z, rotY, text, title, extra) => {
    const g = new THREE.Group(); g.position.set(x, terrainHeightAt(x, z), z); g.rotation.y = rotY; scene.add(g);
    g.add(mesh(new THREE.CylinderGeometry(0.09, 0.13, 2.0, 9), mat(0x6b4a36), 0, 1.0, 0));
    const board = makeSignBoard(id, text, { boardH: 1.0, maxBoardW: 5.2 });
    board.position.set(0, 2.45, 0.24); g.add(board);
    addCollider(x, z, 0.4);
    expanseSigns.push({ id: "sign-" + id, x, z, y: terrainHeightAt(x, z), title, text, extra });
  };
  silverSign("silver-stream", 3.5, -562, 3.0, "💧 Silver Stream — cross on the stepping stones",
    "🪧 The Silver Stream Sign", "Silver prints cross here. Wade gentle or hop the stones; the water never harms a listener. Trackers say the far bank is where looking begins.");
  silverSign("silverhoof", 22, -646, 2.7, "🐾 Silverhoof Hollow — trackers live here",
    "🪧 The Silverhoof Sign", "Root-burrows, antler roofs, quiet folk who read the ground. Knock soft. Every door here is welcome.");
  silverSign("third-stone", 54, -704, 2.8, "🪨 Third Rune-Stone — stand close and listen",
    "🪧 The Third Stone Sign", "Stand close to the stone and listen. Then follow the pale path north through the Hidden Forest, sign to sign.");
  /* lb00031 M12 Hidden Forest interior: dense old forest beyond rune 3,
     clue navigation (silence ring, leaning flowers, drifting fireflies),
     wrong-turn chests, Fern at the gap. Grove/Aurelia NOT built. */
  { // lb00048: winding clue path kept wide + trees spaced, never trapping
    const placed = [];
    for (let i = 0; i < 420 && placed.length < 220; i++) {
      const x = srand(-240, 320), z = srand(-1060, -745);
      if (!clearOfRoutes(x, z, 10) || !clearOfLandmarks(x, z)) continue; // path corridor + landmarks open
      if (Math.hypot(x - 40, z + 980) < 16) continue; // Fern gap clearing
      if (Math.hypot(x - GROVE.x, z - GROVE.z) < 36) continue; // grove clearing
      if (placed.some(([px, pz]) => Math.hypot(x - px, z - pz) < 8)) continue; // min spacing
      placed.push([x, z]);
      makeTree(x, z, srand(1.3, 2.2), 0, true, false, { deep: true });
    }
    // the path itself: pale discs winding sign to sign, clue stones glowing
    const curve = new THREE.CatmullRomCurve3(HIDDEN_PATH.map(([x, z]) => new THREE.Vector3(x, 0, z)));
    const N = 420, discs = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 14), mat(0xe9d8a8, { roughness: 1 }), N);
    for (let i = 0; i < N; i++) {
      const pt = curve.getPoint(i / (N - 1));
      const x = pt.x + srand(-0.6, 0.6), z = pt.z + srand(-0.6, 0.6);
      dummy.position.set(x, terrainHeightAt(x, z) + 0.06 + i * 0.00008, z);
      dummy.rotation.set(-Math.PI / 2, 0, srand(0, 3));
      dummy.scale.set(srand(1.7, 2.4), srand(1.5, 2.1), 1); dummy.updateMatrix();
      discs.setMatrixAt(i, dummy.matrix);
    }
    discs.receiveShadow = true; scene.add(discs);
    for (let i = 1; i < 9; i++) { // clue markers alternating sides
      const pt = curve.getPoint(i / 9), side = i % 2 ? 3.4 : -3.4;
      const mx = pt.x + side, mz = pt.z;
      const stone = mesh(new THREE.DodecahedronGeometry(0.55, 0), mat(0x9aa39b, { flatShading: true }),
        mx, terrainHeightAt(mx, mz) + 0.4, mz);
      scene.add(stone);
      scene.add(mesh(new THREE.SphereGeometry(0.17, 10, 8),
        mat(0xd8f4ff, { emissive: 0x6ab8e8, emissiveIntensity: 1.7 }),
        mx, terrainHeightAt(mx, mz) + 1.05, mz, false));
    }
  }
  makeTreasureChest(-70, -860, 0.7, "hiddenRuby");
  makeTreasureChest(150, -940, -0.9, "hiddenSapphire");
  silverSign("silence-ring", 63, -790, 3.0, "🤫 Keep north on this path — quieter means closer",
    "🪧 The Silence Sign", "Birds go silent in a ring here. Heron's piece: walk toward the silence, not away from it.");
  silverSign("leaning-flowers", 57, -880, 3.0, "🌸 Keep north — the flowers lean toward the way",
    "🪧 The Leaning Flowers", "Poppy's cousins' piece: the flowers lean toward a scent of rain and roses. Follow the lean.");
  silverSign("firefly-drift", 51, -950, 3.0, "✨ Keep north — fireflies drift toward Fern",
    "🪧 The Firefly Drift", "Luma's piece: lantern-light bends here, and fireflies drift one way. Drift with them, gently.");
}

/* ================= lb00032: M13 Aurelia — the grove beyond Fern's gap ====
   Earned far: the grove + Aurelia exist only after M12. Before that the
   clearing is ringed by solid great trees, the gap is blocked by three
   leaning trunks (visible, solid — never an invisible wall), and nothing
   of the grove renders. After Fern bows, the trunks lean aside and the
   undamaged grove is revealed: light, music, koi pond, crystals, rainbow.
   Wick waits with Fern at the gap; the heroine enters alone. */
const groveGroup = new THREE.Group(); scene.add(groveGroup);
const gateTrunks = [];
let aureliaRefs = null;
function makeDeerModel() { // Fern at the gap (quality baseline, joined parts)
  const g = new THREE.Group();
  const fur = mat(0xb07a4e), cream = mat(0xf3e2c8), dark = mat(0x6b4a36);
  const body = mesh(new THREE.SphereGeometry(0.72, 22, 18), fur, 0, 1.25, 0);
  body.scale.set(0.85, 0.9, 1.35); g.add(body);
  const belly = mesh(new THREE.SphereGeometry(0.6, 18, 14), cream, 0, 1.1, 0.1, false);
  belly.scale.set(0.72, 0.75, 1.15); g.add(belly);
  for (let i = 0; i < 9; i++) {
    const spot = mesh(new THREE.SphereGeometry(0.11, 8, 6), cream,
      rand(-0.45, 0.45), 1.55 + rand(-0.15, 0.25), rand(-0.7, 0.5), false);
    spot.scale.y = 0.4; g.add(spot);
  }
  const neck = mesh(new THREE.CylinderGeometry(0.2, 0.3, 0.85, 12), fur, 0, 1.85, 0.85);
  neck.rotation.x = 0.5; g.add(neck);
  const headG = new THREE.Group(); headG.position.set(0, 2.3, 1.15); g.add(headG);
  const head = mesh(new THREE.SphereGeometry(0.36, 20, 16), fur); head.scale.set(0.85, 0.95, 1.1); headG.add(head);
  const muzzle = mesh(new THREE.SphereGeometry(0.2, 14, 10), cream, 0, -0.12, 0.36, false);
  muzzle.scale.set(0.85, 0.75, 1.1); headG.add(muzzle);
  headG.add(mesh(new THREE.SphereGeometry(0.075, 10, 8), mat(0x33241a), 0, -0.05, 0.56, false));
  const ears = [];
  [-1, 1].forEach(s => {
    headG.add(mesh(new THREE.SphereGeometry(0.065, 10, 8), mat(0x2a1c12), s * 0.2, 0.1, 0.28, false));
    const ear = mesh(new THREE.SphereGeometry(0.22, 12, 10), fur, s * 0.36, 0.32, -0.05);
    ear.scale.set(0.55, 1.25, 0.35); ear.rotation.z = s * -0.55; headG.add(ear); ears.push(ear);
    const inner = mesh(new THREE.SphereGeometry(0.14, 10, 8), mat(0xffc9d4), s * 0.38, 0.34, 0.02, false);
    inner.scale.set(0.4, 1.1, 0.25); inner.rotation.z = s * -0.55; headG.add(inner);
  });
  [[-0.34, 0.62], [0.34, 0.62], [-0.34, -0.68], [0.34, -0.68]].forEach(([lx, lz]) => {
    g.add(mesh(new THREE.CylinderGeometry(0.09, 0.065, 1.15, 10), fur, lx, 0.58, lz));
    g.add(mesh(new THREE.SphereGeometry(0.1, 10, 8), dark, lx, 0.07, lz + 0.04, false));
  });
  const tail = mesh(new THREE.SphereGeometry(0.2, 12, 10), cream, 0, 1.5, -1.02, false);
  tail.scale.set(0.7, 1.1, 0.7); g.add(tail);
  return { g, headG, ears, tail };
}
{ // Fern herself, waiting at the gap, bowing toward what she will not enter
  const fernGap = makeDeerModel();
  fernGap.g.position.set(36.5, terrainHeightAt(36.5, -978), -978);
  fernGap.g.rotation.y = 2.85; // facing the gap / grove
  fernGap.headG.rotation.x = 0.42; // bowed
  scene.add(fernGap.g); addCollider(36.5, -978, 0.9);
  northRefs.fernGap = fernGap;
  // quiet-gap sign (player language, no spoiler before M12)
  const sg = new THREE.Group(); sg.position.set(44.5, terrainHeightAt(44.5, -976), -976); sg.rotation.y = 3.0; scene.add(sg);
  sg.add(mesh(new THREE.CylinderGeometry(0.09, 0.13, 2.0, 9), mat(0x6b4a36), 0, 1.0, 0));
  const board = makeSignBoard("quiet-gap", "🌿 The Quiet Gap — Fern the deer waits here", { boardH: 1.0, maxBoardW: 5.2 });
  board.position.set(0, 2.45, 0.24); sg.add(board); addCollider(44.5, -976, 0.4);
  expanseSigns.push({ id: "sign-quiet-gap", x: 44.5, z: -976, y: terrainHeightAt(44.5, -976),
    title: "🪧 The Quiet Gap Sign",
    text: "🌿 The Quiet Gap — Fern the deer waits here",
    extra: "Fern bows toward the gap and will not enter. Some doors are not doors — they are permissions, earned by listening." });
}
{ // ring of solid great trees around the grove; entrance only at the gap
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2;
    const x = GROVE.x + Math.sin(a) * 31, z = GROVE.z + Math.cos(a) * 31;
    if (Math.abs(x - GROVE.x) < 7 && z > GROVE.z) continue; // the gap entrance
    makeTree(x, z, rand(2.4, 3.3), 0, true, false, { deep: true, keep: true }); // grove ring
  }
  // three leaning trunks block the gap until M12 is complete
  [[-3.4, 0.5], [0, -0.6], [3.4, 0.5]].forEach(([dx, dz], i) => {
    const x = GROVE.x + dx, z = GROVE.gateZ + dz;
    const pivot = new THREE.Group(); pivot.position.set(x, terrainHeightAt(x, z), z); scene.add(pivot);
    const trunk = mesh(new THREE.CylinderGeometry(0.34, 0.62, 9.5, 12), mat(0x4a3826), 0, 4.4, 0);
    pivot.add(trunk);
    const canopy = mesh(new THREE.SphereGeometry(3.2, 18, 14), mat(0x1f5c3a), 0, 9.6, 0);
    canopy.scale.y = 0.8; pivot.add(canopy);
    const col = addCollider(x, z, 1.05);
    gateTrunks.push({ pivot, col, x, z, lean: (i - 1) * 0.85 });
  });
}
function refreshGroveGate() { // M12 done: trunks lean aside, grove revealed
  const open = groveUnlocked(S);
  groveGroup.visible = open;
  for (const gt of gateTrunks) {
    gt.pivot.rotation.z = open ? gt.lean : (gt.lean * 0.18);
    gt.pivot.position.x = gt.x + (open ? Math.sign(gt.lean || 1) * 3.6 : 0);
    gt.col.x = gt.pivot.position.x; gt.col.z = gt.z;
  }
  if (northRefs.fernGap) northRefs.fernGap.headG.rotation.x = open ? 0.55 : 0.42;
}
{ // ---- the grove itself: undamaged, saturated, half light ----
  const gy = terrainHeightAt(GROVE.x, GROVE.z);
  const add = o => { groveGroup.add(o); return o; };
  // golden path from the gap to Aurelia
  {
    const dummy = new THREE.Object3D();
    const path = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 14),
      mat(0xf2e2b0, { roughness: 1, emissive: 0x8a6a20, emissiveIntensity: 0.25 }), 60);
    for (let i = 0; i < 60; i++) {
      const z = -994 - i * 0.55, x = GROVE.x + Math.sin(i * 0.22) * 1.6 + rand(-0.4, 0.4);
      dummy.position.set(x, terrainHeightAt(x, z) + 0.07 + i * 0.0001, z);
      dummy.rotation.set(-Math.PI / 2, 0, rand(0, 3)); dummy.scale.set(rand(1.2, 1.7), rand(1.0, 1.4), 1);
      dummy.updateMatrix(); path.setMatrixAt(i, dummy.matrix);
    }
    path.receiveShadow = true; add(path);
  }
  // koi pond (crescent west of centre) + rim + lilies + koi
  const pond = { x: 27, z: -1034, r: 7.5 };
  const water = mesh(new THREE.CircleGeometry(pond.r, 40),
    mat(0x7fd4e8, { transparent: true, opacity: 0.88, roughness: 0.1, emissive: 0x3a9ab8, emissiveIntensity: 0.5 }),
    pond.x, gy + 0.16, pond.z, false, true);
  water.rotation.x = -Math.PI / 2; add(water);
  const koi = [];
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const rx = pond.x + Math.cos(a) * (pond.r + 0.4), rz = pond.z + Math.sin(a) * (pond.r + 0.4);
    const rock = mesh(new THREE.DodecahedronGeometry(rand(0.5, 0.95), 0),
      mat(0xb8b2a6, { flatShading: true, roughness: 1 }), rx, gy + 0.3, rz);
    rock.scale.y = 0.6; add(rock); addCollider(rx, rz, 0.7);
  }
  for (let i = 0; i < 7; i++) {
    const pad = mesh(new THREE.CircleGeometry(rand(0.5, 0.85), 14, 0.4, Math.PI * 1.7),
      mat(0x4fae5f), pond.x + rand(-4.5, 4.5), gy + 0.22, pond.z + rand(-4.5, 4.5), false);
    pad.rotation.x = -Math.PI / 2; pad.rotation.z = rand(0, 3); add(pad);
    if (i % 2 === 0) add(mesh(new THREE.SphereGeometry(0.22, 12, 10),
      mat(0xffc2d4, { emissive: 0xe87aa8, emissiveIntensity: 0.4 }),
      pad.position.x, gy + 0.42, pad.position.z, false));
  }
  [[0xff8c42, 3.2], [0xffffff, 4.4], [0xff6b6b, 2.4], [0xffd166, 5.2], [0xffa26b, 3.8]].forEach(([c, r], i) => {
    const g = new THREE.Group();
    const body = mesh(new THREE.SphereGeometry(0.3, 14, 10),
      mat(c, { emissive: c, emissiveIntensity: 0.45 }), 0, 0, 0, false);
    body.scale.set(0.55, 0.6, 1.6); g.add(body);
    const tail = mesh(new THREE.ConeGeometry(0.26, 0.5, 10),
      mat(c, { emissive: c, emissiveIntensity: 0.35 }), 0, 0, -0.62, false);
    tail.rotation.x = -Math.PI / 2; tail.scale.x = 0.3; g.add(tail);
    add(g); koi.push({ g, tail, cx: pond.x, cz: pond.z, r, y: gy + 0.1, phase: i * 1.7, speed: rand(0.25, 0.4) });
  });
  // crystals: elongated glowing clusters
  const crystalCols = [0xc77dff, 0x9be7ff, 0xffc2d4, 0xffe9a8];
  [[52, -1016], [54, -1038], [30, -1012], [24, -1022]].forEach(([cx, cz], ci) => {
    for (let i = 0; i < 5; i++) {
      const h = rand(1.2, 3.2);
      const cry = mesh(new THREE.OctahedronGeometry(0.42, 0),
        mat(crystalCols[(ci + i) % 4], { emissive: crystalCols[(ci + i) % 4],
          emissiveIntensity: 0.85, transparent: true, opacity: 0.92, roughness: 0.2 }),
        cx + rand(-1.1, 1.1), gy + h * 0.42, cz + rand(-1.1, 1.1), false);
      cry.scale.set(0.7, h, 0.7); cry.rotation.set(rand(-0.25, 0.25), rand(0, 3), rand(-0.25, 0.25));
      add(cry);
    }
    addCollider(cx, cz, 1.1);
  });
  // rainbow over the pond, whole (undamaged)
  [0xff8fa3, 0xffb26b, 0xffe066, 0x95d5b2, 0x74c0e8, 0xb197fc].forEach((c, i) => {
    const arc = mesh(new THREE.TorusGeometry(15 - i * 0.85, 0.42, 8, 48, Math.PI),
      new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.5 }),
      pond.x + 2, gy, pond.z - 2, false);
    arc.rotation.y = 0.5; add(arc);
  });
  // light shafts + warm heart light
  for (let i = 0; i < 5; i++) {
    const shaft = mesh(new THREE.ConeGeometry(rand(1.6, 2.6), 17, 14, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffe9a8, transparent: true, opacity: 0.13,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
      GROVE.x + rand(-13, 13), gy + 8.5, GROVE.z + rand(-13, 10), false);
    shaft.rotation.z = 0.22; add(shaft);
  }
  const heartLight = new THREE.PointLight(0xffd98a, 60, 46, 1.6);
  heartLight.position.set(GROVE.x, gy + 6, GROVE.z); add(heartLight);
  const pondLight = new THREE.PointLight(0x9be7ff, 22, 24, 1.7);
  pondLight.position.set(pond.x, gy + 3, pond.z); add(pondLight);
  // bright flowers + grass (instanced, perf budget)
  {
    const dummy = new THREE.Object3D(), col = new THREE.Color();
    const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.19, 10, 8), mat(0xffffff), 420);
    const stems = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.025, 0.04, 0.65, 6), mat(0x3f9c57), 420);
    const cols = [0xff8fa3, 0xffd166, 0xc77dff, 0xffffff, 0x9be7ff, 0xffa26b];
    let fi = 0, guard = 0;
    while (fi < 420 && guard++ < 4000) {
      const a = rand(0, Math.PI * 2), r = Math.sqrt(Math.random()) * 27;
      const x = GROVE.x + Math.cos(a) * r, z = GROVE.z + Math.sin(a) * r;
      if (Math.hypot(x - pond.x, z - pond.z) < pond.r + 1) continue;
      const y = terrainHeightAt(x, z), sc = rand(0.9, 1.8);
      dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(sc);
      dummy.position.set(x, y + 0.32 * sc, z); dummy.updateMatrix(); stems.setMatrixAt(fi, dummy.matrix);
      dummy.position.y = y + 0.7 * sc; dummy.scale.set(sc, sc * 0.55, sc); dummy.updateMatrix();
      heads.setMatrixAt(fi, dummy.matrix); heads.setColorAt(fi, col.setHex(cols[fi % 6])); fi++;
    }
    add(stems); add(heads);
    const grass = new THREE.InstancedMesh(new THREE.ConeGeometry(0.16, 0.7, 6), mat(0xffffff), 700);
    for (let i = 0; i < 700; i++) {
      const a = rand(0, Math.PI * 2), r = Math.sqrt(Math.random()) * 28;
      const x = GROVE.x + Math.cos(a) * r, z = GROVE.z + Math.sin(a) * r;
      dummy.position.set(x, terrainHeightAt(x, z) + 0.3, z);
      dummy.rotation.set(rand(-0.18, 0.18), rand(0, 3), rand(-0.18, 0.18));
      dummy.scale.setScalar(rand(0.8, 2.0)); dummy.updateMatrix();
      grass.setMatrixAt(i, dummy.matrix);
      grass.setColorAt(i, col.setHex([0x57b86b, 0x7ed491, 0x4fae5f][i % 3]));
    }
    add(grass);
    // drifting fireflies / motes of light
    const N = 130, arr = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const a = rand(0, Math.PI * 2), r = Math.sqrt(Math.random()) * 26;
      arr.set([GROVE.x + Math.cos(a) * r, gy + rand(0.7, 4.2), GROVE.z + Math.sin(a) * r], i * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(arr, 3));
    const motes = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffe9a8, size: 0.22,
      transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    add(motes);
    northRefs.groveMotes = motes;
  }
  northRefs.grove = { x: GROVE.x, z: GROVE.z, pond, koi, heartLight };
}
/* Aurelia, the First Unicorn — quality baseline model: curved neck of
   joined segments, pastel mane/tail, spiralled glowing horn, breathing,
   ear twitch, head bow. Half light: soft emissive + halo, never geometric. */
{
  const g = new THREE.Group();
  const gy = terrainHeightAt(GROVE.x, GROVE.z);
  g.position.set(GROVE.x + 3, gy, GROVE.z - 4); g.rotation.y = 2.75; // faces the gap path
  const coat = mat(0xfff8f2, { roughness: 0.55, emissive: 0xfff0dd, emissiveIntensity: 0.22 });
  const shade = mat(0xf3e4ee, { roughness: 0.6, emissive: 0xe8d4f0, emissiveIntensity: 0.15 });
  const gold = mat(0xf2c14e, { metalness: 0.65, roughness: 0.28, emissive: 0xaa7714, emissiveIntensity: 0.55 });
  const pastel = [0xffc2d4, 0xc7a6ff, 0x9be7ff, 0xffd9ec, 0xb8f0d0].map(c =>
    mat(c, { roughness: 0.7, emissive: c, emissiveIntensity: 0.18 }));
  const bodyG = new THREE.Group(); g.add(bodyG);
  const barrel = mesh(new THREE.SphereGeometry(1.05, 28, 22), coat, 0, 2.05, 0);
  barrel.scale.set(0.82, 0.88, 1.45); bodyG.add(barrel);
  const chest = mesh(new THREE.SphereGeometry(0.82, 24, 18), coat, 0, 2.1, 1.05);
  chest.scale.set(0.85, 0.95, 0.95); bodyG.add(chest);
  const rump = mesh(new THREE.SphereGeometry(0.88, 24, 18), coat, 0, 2.18, -1.05);
  rump.scale.set(0.88, 0.95, 1.0); bodyG.add(rump);
  const belly = mesh(new THREE.SphereGeometry(0.92, 24, 18), shade, 0, 1.78, 0, false);
  belly.scale.set(0.78, 0.72, 1.35); bodyG.add(belly);
  // faint star marking on each flank
  [-1, 1].forEach(s => {
    const star = mesh(new THREE.OctahedronGeometry(0.34, 0),
      mat(0xffe9a8, { emissive: 0xffd166, emissiveIntensity: 0.9 }), s * 0.84, 2.3, -0.55, false);
    star.scale.set(0.18, 1, 1); bodyG.add(star);
  });
  // curved neck: joined spheres along an arc, tapering to the head
  const neckPts = [[0, 2.45, 1.25, 0.62], [0, 2.95, 1.55, 0.55], [0, 3.45, 1.72, 0.47],
    [0, 3.9, 1.8, 0.4], [0, 4.28, 1.82, 0.34]];
  neckPts.forEach(([x, y, z, r]) => {
    const seg = mesh(new THREE.SphereGeometry(r, 22, 18), coat, x, y, z);
    seg.scale.set(0.82, 1.05, 1.0); bodyG.add(seg);
  });
  const headG = new THREE.Group(); headG.position.set(0, 4.42, 1.86); bodyG.add(headG);
  const skull = mesh(new THREE.SphereGeometry(0.42, 24, 18), coat, 0, 0.05, 0.05);
  skull.scale.set(0.78, 0.92, 1.15); headG.add(skull);
  const muzzlePts = [new THREE.Vector2(0.30, 0), new THREE.Vector2(0.27, 0.35),
    new THREE.Vector2(0.21, 0.68), new THREE.Vector2(0.16, 0.92)];
  const muzzle = mesh(new THREE.LatheGeometry(muzzlePts, 18), shade, 0, -0.14, 0.32);
  muzzle.rotation.x = Math.PI / 2 - 0.18; headG.add(muzzle);
  [-1, 1].forEach(s => {
    headG.add(mesh(new THREE.SphereGeometry(0.045, 10, 8), mat(0x8a5a6e), s * 0.1, -0.3, 1.18, false)); // nostril
    const eye = mesh(new THREE.SphereGeometry(0.075, 14, 12),
      mat(0x3a2a4a, { emissive: 0x6a4ac9, emissiveIntensity: 0.5 }), s * 0.27, 0.16, 0.38, false);
    headG.add(eye);
    headG.add(mesh(new THREE.SphereGeometry(0.028, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xffffff }), s * 0.29, 0.21, 0.44, false));
    // lashes: three tiny swept cones
    for (let l = 0; l < 3; l++) {
      const lash = mesh(new THREE.ConeGeometry(0.016, 0.14, 6), mat(0x4a3550),
        s * (0.3 + l * 0.03), 0.26, 0.36 - l * 0.05, false);
      lash.rotation.z = s * -0.9; headG.add(lash);
    }
    const cheek = mesh(new THREE.SphereGeometry(0.11, 12, 10),
      mat(0xffc2d4, { transparent: true, opacity: 0.75 }), s * 0.3, -0.06, 0.42, false);
    cheek.scale.set(0.4, 0.7, 1); headG.add(cheek);
  });
  const ears = [];
  [-1, 1].forEach(s => {
    const earG = new THREE.Group(); earG.position.set(s * 0.24, 0.42, -0.08); headG.add(earG);
    const ear = mesh(new THREE.ConeGeometry(0.13, 0.52, 12), coat, 0, 0.24, 0);
    ear.scale.z = 0.55; earG.add(ear);
    const inner = mesh(new THREE.ConeGeometry(0.075, 0.36, 10), mat(0xffc2d4), 0, 0.2, 0.045, false);
    inner.scale.z = 0.4; earG.add(inner);
    earG.rotation.z = s * -0.28; ears.push(earG);
  });
  // spiralled glowing horn: tapered core + helix tube winding around it
  const hornG = new THREE.Group(); hornG.position.set(0, 0.38, 0.3); hornG.rotation.x = 0.42; headG.add(hornG);
  const hornCore = mesh(new THREE.ConeGeometry(0.13, 1.35, 16),
    mat(0xfff3d6, { emissive: 0xffd98a, emissiveIntensity: 1.1, roughness: 0.3 }), 0, 0.62, 0, false);
  hornG.add(hornCore);
  {
    const pts = [];
    for (let i = 0; i <= 60; i++) {
      const t = i / 60, a = t * Math.PI * 7, r = 0.145 * (1 - t * 0.82);
      pts.push(new THREE.Vector3(Math.cos(a) * r, 0.04 + t * 1.22, Math.sin(a) * r));
    }
    const spiral = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 90, 0.032, 8), gold);
    spiral.castShadow = false; hornG.add(spiral);
  }
  const hornGlow = mesh(new THREE.SphereGeometry(0.55, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xffe9a8, transparent: true, opacity: 0.3,
      blending: THREE.AdditiveBlending, depthWrite: false }), 0, 0.75, 0, false);
  hornG.add(hornGlow);
  const hornLight = new THREE.PointLight(0xffd98a, 14, 13, 1.8);
  hornLight.position.set(0, 0.8, 0.3); hornG.add(hornLight);
  // pastel mane: layered teardrops down the neck curve + forelock
  const mane = [];
  neckPts.forEach(([x, y, z, r], i) => {
    for (let k = 0; k < 3; k++) {
      const tuft = mesh(new THREE.SphereGeometry(0.34 - i * 0.03, 14, 12),
        pastel[(i + k) % pastel.length],
        (k - 1) * 0.16, y + 0.18 - k * 0.3, z - r * 0.78 - k * 0.1);
      tuft.scale.set(0.55, 1.7, 0.8); tuft.rotation.x = 0.35; bodyG.add(tuft); mane.push(tuft);
    }
  });
  for (let k = 0; k < 3; k++) {
    const fore = mesh(new THREE.SphereGeometry(0.2, 12, 10), pastel[k],
      (k - 1) * 0.13, 0.52, 0.18 - Math.abs(k - 1) * 0.06, false);
    fore.scale.set(0.6, 1.5, 0.7); fore.rotation.x = 0.5; headG.add(fore); mane.push(fore);
  }
  // legs: upper + joint + lower + fetlock feathering + golden hoof
  [[-0.48, 0.95], [0.48, 0.95], [-0.52, -1.05], [0.52, -1.05]].forEach(([lx, lz], i) => {
    const upper = mesh(new THREE.CapsuleGeometry(0.21, 0.72, 8, 14), coat, lx, 1.42, lz);
    upper.rotation.x = i < 2 ? 0.06 : -0.1; bodyG.add(upper);
    bodyG.add(mesh(new THREE.SphereGeometry(0.19, 14, 12), coat, lx, 0.98, lz + (i < 2 ? 0.05 : -0.08)));
    const lower = mesh(new THREE.CapsuleGeometry(0.125, 0.62, 8, 12), shade, lx, 0.58, lz + (i < 2 ? 0.06 : -0.06));
    bodyG.add(lower);
    const feather = mesh(new THREE.SphereGeometry(0.2, 12, 10), pastel[i % pastel.length],
      lx, 0.24, lz - 0.12, false);
    feather.scale.set(0.8, 1.1, 1.0); bodyG.add(feather);
    const hoof = mesh(new THREE.CylinderGeometry(0.17, 0.19, 0.2, 14), gold, lx, 0.1, lz + 0.04);
    bodyG.add(hoof);
  });
  // flowing pastel tail: joined teardrops on a curve
  const tailG = new THREE.Group(); tailG.position.set(0, 2.55, -1.75); bodyG.add(tailG);
  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    const seg = mesh(new THREE.SphereGeometry(0.34 - t * 0.1, 14, 12), pastel[i % pastel.length],
      Math.sin(t * 2.2) * 0.16, -t * 1.85, -0.18 - Math.sin(t * Math.PI) * 0.42);
    seg.scale.set(0.62, 1.65, 0.8); seg.rotation.x = -0.25 + t * 0.3; tailG.add(seg);
  }
  // soft halo of half-light around her
  const halo = mesh(new THREE.SphereGeometry(2.6, 20, 14),
    new THREE.MeshBasicMaterial({ color: 0xfff0dd, transparent: true, opacity: 0.1,
      blending: THREE.AdditiveBlending, depthWrite: false }), 0, 2.5, 0, false);
  halo.scale.set(0.85, 1.05, 1.25); g.add(halo);
  groveGroup.add(g);
  addCollider(g.position.x, g.position.z, 1.7);
  aureliaRefs = { g, bodyG, headG, ears, tailG, mane, hornGlow, hornLight, halo,
    x: g.position.x, z: g.position.z, bowT: 0, greeted: false };
  northRefs.aurelia = aureliaRefs;
}
refreshGroveGate();

/* ================= lb00033: M14 First Mends + M15 Mother Sunflower ======
   Three faded places on the road home (sapling at grove edge, dark lantern
   deep in the hidden forest, faded flower arch at the forest entrance),
   each with a named Mend prompt and a visible waking. Then Act IV opens:
   Wake the Mother Sunflower in Rainbow Meadows via Mend + daisy choir
   (no Raincall dependency). Reward: Seedling spell. */
{
  // --- sleepy sapling at the grove's edge ---
  const sx = 33, sz = -1004, sy = terrainHeightAt(sx, sz);
  const sap = new THREE.Group(); sap.position.set(sx, sy, sz); groveGroup.add(sap);
  const sapTrunkM = mat(0x8b8d90), sapLeafM = mat(0x9aa8a0);
  const sapTrunk = mesh(new THREE.CylinderGeometry(0.14, 0.26, 2.2, 10), sapTrunkM, 0, 1.1, 0);
  sapTrunk.rotation.z = 0.16; sap.add(sapTrunk); // drooping
  const sapCanopy = new THREE.Group(); sapCanopy.position.set(0.35, 2.5, 0); sap.add(sapCanopy);
  for (let i = 0; i < 5; i++) {
    const a = i / 5 * Math.PI * 2;
    const blob = mesh(new THREE.SphereGeometry(0.62, 14, 12), sapLeafM,
      Math.cos(a) * 0.55, (i === 0 ? 0.45 : 0), Math.sin(a) * 0.55);
    blob.scale.y = 0.75; sapCanopy.add(blob);
  }
  const sapBlossom = new THREE.Group(); sapCanopy.add(sapBlossom);
  for (let i = 0; i < 12; i++) {
    const a = rand(0, Math.PI * 2);
    sapBlossom.add(mesh(new THREE.SphereGeometry(0.11, 8, 6),
      mat(0xffc2d4, { emissive: 0xe87aa8, emissiveIntensity: 0.5 }),
      Math.cos(a) * rand(0.5, 1.0), rand(-0.1, 0.7), Math.sin(a) * rand(0.5, 1.0), false));
  }
  sapBlossom.visible = false; addCollider(sx, sz, 0.55);
  mendTargets.push({ id: "sapling", name: "the sleepy sapling", x: sx, y: sy + 2.2, z: sz, r: 4.2,
    apply(on) {
      sapTrunkM.color.setHex(on ? 0x8a6248 : 0x8b8d90);
      sapLeafM.color.setHex(on ? 0x57b86b : 0x9aa8a0);
      sapLeafM.emissive = new THREE.Color(on ? 0x2f7d4f : 0x000000);
      sapLeafM.emissiveIntensity = on ? 0.35 : 0;
      sapTrunk.rotation.z = on ? 0.02 : 0.16;
      sap.scale.setScalar(on ? 1.35 : 1);
      sapBlossom.visible = on;
    } });
  // --- dark forest lantern deep in the hidden forest ---
  const lx = 57, lz = -902, ly = terrainHeightAt(lx, lz);
  const lan = new THREE.Group(); lan.position.set(lx, ly, lz); lan.rotation.y = 2.8; scene.add(lan);
  lan.add(mesh(new THREE.CylinderGeometry(0.13, 0.2, 3.4, 10), mat(0x5d4630), 0, 1.7, 0));
  const arm = mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.5, 8), mat(0x5d4630), 0.65, 3.3, 0);
  arm.rotation.z = Math.PI / 2; lan.add(arm);
  const lampG = new THREE.Group(); lampG.position.set(1.3, 2.85, 0); lan.add(lampG);
  lampG.add(mesh(new THREE.ConeGeometry(0.52, 0.45, 12), mat(0x4a7a8c), 0, 0.48, 0));
  const lampBulbM = mat(0x8b948e, { emissive: 0x222222, emissiveIntensity: 0.1 });
  const lampBulb = mesh(new THREE.SphereGeometry(0.4, 16, 12), lampBulbM, 0, 0, 0, false);
  lampBulb.scale.y = 1.2; lampG.add(lampBulb);
  lampG.add(mesh(new THREE.TorusGeometry(0.42, 0.045, 8, 18), mat(0x6b4a36), 0, -0.5, 0, false))
    .children;
  const lampLight = new THREE.PointLight(0xffc65c, 0, 18, 1.7);
  lampLight.position.set(0, 0, 0); lampG.add(lampLight);
  const lampHalo = mesh(new THREE.SphereGeometry(1.15, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xffd98a, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false }), 0, 0, 0, false);
  lampG.add(lampHalo); addCollider(lx, lz, 0.5);
  mendTargets.push({ id: "lantern", name: "the dark forest lantern", x: lx + 1.3, y: ly + 2.85, z: lz, r: 4.4,
    apply(on) {
      lampBulbM.color.setHex(on ? 0xffe6a3 : 0x8b948e);
      lampBulbM.emissive.setHex(on ? 0xffc65c : 0x222222);
      lampBulbM.emissiveIntensity = on ? 2.2 : 0.1;
      lampLight.intensity = on ? 26 : 0;
      lampHalo.material.opacity = on ? 0.32 : 0;
    } });
  northRefs.forestLantern = { g: lan, lampG, halo: lampHalo };
  // --- faded flower arch at the hidden-forest entrance ---
  const ax = 64, az = -738, ay = terrainHeightAt(ax, az);
  const arch = new THREE.Group(); arch.position.set(ax, ay, az); scene.add(arch);
  const vineM = mat(0x8fa39a);
  [-1, 1].forEach(s => {
    const post = mesh(new THREE.CylinderGeometry(0.22, 0.34, 5.6, 10), mat(0x75513c), s * 3.1, 2.8, 0);
    post.rotation.z = s * -0.1; arch.add(post); addCollider(ax + s * 3.1, az, 0.65);
  });
  const arcMesh = mesh(new THREE.TorusGeometry(3.15, 0.3, 10, 28, Math.PI), vineM, 0, 5.4, 0);
  arch.add(arcMesh);
  const archFlowers = new THREE.Group(); arch.add(archFlowers);
  const archCols = [0xff8fa3, 0xffd166, 0xc77dff, 0xffffff, 0xffa26b];
  const archHeads = [];
  for (let i = 0; i < 22; i++) {
    const a = (i / 21) * Math.PI;
    const fx = Math.cos(a) * 3.15, fy = 5.4 + Math.sin(a) * 3.15;
    const head = mesh(new THREE.SphereGeometry(0.3, 12, 10), mat(0xaab3ad), fx, fy, rand(-0.25, 0.25), false);
    head.scale.set(1, 0.65, 1); archFlowers.add(head); archHeads.push(head);
    const leaf = mesh(new THREE.SphereGeometry(0.34, 10, 8), vineM, fx * 1.02, fy - 0.3, -0.2, false);
    leaf.scale.set(1.3, 0.35, 0.7); archFlowers.add(leaf);
  }
  mendTargets.push({ id: "arch", name: "the faded flower arch", x: ax, y: ay + 3.2, z: az, r: 5.2,
    apply(on) {
      vineM.color.setHex(on ? 0x4fae5f : 0x8fa39a);
      archHeads.forEach((h, i) => {
        h.material = mat(on ? archCols[i % 5] : 0xaab3ad,
          on ? { emissive: archCols[i % 5], emissiveIntensity: 0.4 } : {});
        h.scale.setScalar(on ? 1.25 : 1); h.scale.y = on ? 0.8 : 0.65;
      });
    } });
  northRefs.flowerArch = { g: arch };
}
function applyMendVisuals() { // lb00033 real visuals (overrides lb00014 stub)
  for (const t of mendTargets) t.apply(S.mended.includes(t.id));
  if (northRefs.motherSunflower) northRefs.motherSunflower.apply(!!(S.act4 && S.act4.sunflower));
  if (northRefs.daisyChoir) northRefs.daisyChoir.visible = !!(S.act4 && S.act4.choir);
  if (typeof applyAct4Visuals === "function") applyAct4Visuals();
  if (typeof applyAct4Visuals2 === "function") applyAct4Visuals2();
  if (typeof applyAct4Visuals3 === "function") applyAct4Visuals3();
  if (typeof applyAct4Visuals4 === "function") applyAct4Visuals4();
  if (typeof applyAct4Visuals5 === "function") applyAct4Visuals5();
  if (typeof applyAct4Visuals6 === "function") applyAct4Visuals6();
}
{ // --- Mother Sunflower, asleep in Rainbow Meadows, face turned down ---
  const mx = -28, mz = -62, my = terrainHeightAt(mx, mz);
  const g = new THREE.Group(); g.position.set(mx, my, mz); g.rotation.y = 0.9; scene.add(g);
  const stemM = mat(0x7a9a72);
  let px = 0, py = 0;
  for (let i = 0; i < 5; i++) { // curved joined stem
    const seg = mesh(new THREE.CylinderGeometry(0.34 - i * 0.04, 0.4 - i * 0.04, 1.5, 12),
      stemM, px, py + 0.72, 0);
    seg.rotation.z = -0.09 * i; g.add(seg); px += 0.13 * i * 0.4; py += 1.38;
  }
  [-1, 1].forEach((s, i) => {
    const leaf = mesh(new THREE.SphereGeometry(1.05, 16, 12), stemM, s * 1.15, 1.6 + i * 1.7, 0.2);
    leaf.scale.set(1.5, 0.22, 0.85); leaf.rotation.z = s * 0.5; g.add(leaf);
  });
  const headG = new THREE.Group(); headG.position.set(px + 0.25, py + 0.55, 0); g.add(headG);
  const petalM = mat(0xc9b458, { emissive: 0x8a6a20, emissiveIntensity: 0.08 });
  const petals = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const p = mesh(new THREE.SphereGeometry(0.85, 14, 10), petalM,
      Math.cos(a) * 1.85, Math.sin(a) * 1.85, -0.25, false);
    p.scale.set(1.55, 0.55, 0.28); p.rotation.z = a; headG.add(p); petals.push(p);
  }
  const faceM = mat(0x8a6238, { roughness: 0.9 });
  const face = mesh(new THREE.SphereGeometry(1.55, 26, 20), faceM, 0, 0, 0);
  face.scale.set(1, 1, 0.55); headG.add(face);
  for (let i = 0; i < 26; i++) { // seeds
    const a = rand(0, Math.PI * 2), r = Math.sqrt(Math.random()) * 1.25;
    headG.add(mesh(new THREE.SphereGeometry(0.09, 8, 6), mat(0x6b4a26),
      Math.cos(a) * r, Math.sin(a) * r, 0.78, false));
  }
  const eyesOpen = new THREE.Group(), eyesShut = new THREE.Group();
  [-1, 1].forEach(s => {
    const eye = mesh(new THREE.SphereGeometry(0.17, 14, 12), mat(0x33241a), s * 0.55, 0.32, 0.82, false);
    eyesOpen.add(eye);
    eyesOpen.add(mesh(new THREE.SphereGeometry(0.06, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xffffff }), s * 0.6, 0.4, 0.96, false));
    const shut = mesh(new THREE.TorusGeometry(0.2, 0.045, 8, 16, Math.PI), mat(0x4a3226),
      s * 0.55, 0.36, 0.84, false);
    shut.rotation.z = Math.PI; eyesShut.add(shut);
    const cheek = mesh(new THREE.SphereGeometry(0.26, 12, 10),
      mat(0xffa26b, { transparent: true, opacity: 0.8 }), s * 0.95, -0.28, 0.72, false);
    cheek.scale.set(1, 0.65, 0.4); headG.add(cheek);
  });
  headG.add(eyesOpen, eyesShut);
  const smile = mesh(new THREE.TorusGeometry(0.42, 0.06, 8, 20, Math.PI), mat(0x4a3226), 0, -0.42, 0.84, false);
  smile.rotation.z = Math.PI; headG.add(smile);
  const glowLight = new THREE.PointLight(0xffd166, 0, 22, 1.7);
  glowLight.position.set(0, 0.5, 2.2); headG.add(glowLight);
  addCollider(mx, mz, 1.1);
  // daisy choir ring (appears when Dai/Zia/Sy agree to sing her awake)
  const choir = new THREE.Group(); choir.position.set(mx, my, mz); scene.add(choir);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const f = makeFlower(mx + Math.cos(a) * 4.6, mz + Math.sin(a) * 4.6, 1.5, 0xffffff, 0xffd166);
    choir.attach(f.g);
  }
  choir.visible = false;
  northRefs.daisyChoir = choir;
  // in-world sign
  const sg = new THREE.Group(); sg.position.set(mx + 5.5, terrainHeightAt(mx + 5.5, mz + 4), mz + 4);
  sg.rotation.y = 2.6; scene.add(sg);
  sg.add(mesh(new THREE.CylinderGeometry(0.09, 0.13, 2.0, 9), mat(0x6b4a36), 0, 1.0, 0));
  const board = makeSignBoard("mother-sunflower", "🌻 Mother Sunflower — talk to her; she needs light",
    { boardH: 1.0, maxBoardW: 5.6 });
  board.position.set(0, 2.45, 0.24); sg.add(board); addCollider(mx + 5.5, mz + 4, 0.4);
  expanseSigns.push({ id: "sign-mother-sunflower", x: mx + 5.5, z: mz + 4,
    y: terrainHeightAt(mx + 5.5, mz + 4), title: "🪧 The Mother Sunflower Sign",
    text: "🌻 Mother Sunflower — talk to her; she needs light",
    extra: "She used to turn with the bell like sunlight, so every flower knew which way was morning. Nobody has sung her awake in a long time. Daisies remember the tune, though." });
  northRefs.motherSunflower = { g, headG, petals, eyesOpen, eyesShut, glowLight, x: mx, z: mz,
    apply(on) {
      headG.rotation.x = on ? 0.12 : 0.95; // face down asleep -> lifted awake
      petalM.color.setHex(on ? 0xffd166 : 0xc9b458);
      petalM.emissive.setHex(on ? 0xe8a820 : 0x8a6a20);
      petalM.emissiveIntensity = on ? 0.55 : 0.08;
      stemM.color.setHex(on ? 0x4fae5f : 0x7a9a72);
      faceM.color.setHex(on ? 0xa8743c : 0x8a6238);
      eyesOpen.visible = on; eyesShut.visible = !on;
      glowLight.intensity = on ? 30 : 0;
      petals.forEach(p => p.scale.set(on ? 1.75 : 1.55, on ? 0.62 : 0.55, 0.28));
    } };
  northRefs.motherSunflower.apply(false);
}
applyMendVisuals();

/* ================= lb00034: M16 hearth + M17 waterfall visuals ========== */
function applyAct4Visuals() {
  if (northRefs.hearth) northRefs.hearth.apply(!!(S.act4 && S.act4.hearth));
  if (northRefs.waterfall) northRefs.waterfall.apply(!!(S.act4 && S.act4.waterfall));
}
{ // --- Bram's bakery hearth: cold stone -> warm oven, smoke, feast table ---
  const bx = 148, bz = -80, by = terrainHeightAt(bx, bz);
  const g = new THREE.Group(); g.position.set(bx + 3.4, by, bz + 2.6); g.rotation.y = 0.7; scene.add(g);
  const stoneM = mat(0x9a8a7a);
  g.add(mesh(new THREE.BoxGeometry(2.6, 2.2, 1.1), stoneM, 0, 1.1, 0, true, true));
  g.add(mesh(new THREE.CylinderGeometry(0.34, 0.42, 2.6, 10), stoneM, 0.8, 3.2, -0.2));
  const mouthM = mat(0x3a2f28, { emissive: 0x000000, emissiveIntensity: 0 });
  const mouth = mesh(new THREE.CircleGeometry(0.78, 20), mouthM, 0, 1.05, 0.57, false);
  g.add(mouth);
  const flames = new THREE.Group(); flames.position.set(0, 0.62, 0.62); g.add(flames);
  const flameMats = [0xff8a3c, 0xffc65c, 0xffe6a3].map(c =>
    new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.92 }));
  flameMats.forEach((m, i) => {
    const f = mesh(new THREE.ConeGeometry(0.34 - i * 0.08, 1.05 - i * 0.18, 10), m, (i - 1) * 0.3, 0.45, 0, false);
    flames.add(f);
  });
  flames.visible = false;
  const fireLight = new THREE.PointLight(0xff9a4d, 0, 20, 1.7);
  fireLight.position.set(0, 1.4, 1.4); g.add(fireLight);
  const smoke = new THREE.Group(); g.add(smoke);
  for (let k = 0; k < 4; k++) {
    const puff = mesh(new THREE.SphereGeometry(0.3 + k * 0.16, 12, 10),
      mat(0xf3ead9, { transparent: true, opacity: 0.5 - k * 0.09 }), 0.8 + k * 0.3, 4.8 + k * 0.62, -0.2, false);
    smoke.add(puff);
  }
  smoke.visible = false;
  addCollider(bx + 3.4, bz + 2.6, 1.5);
  // feast table appears when hearth lit: Village + Hollow together again
  const feast = new THREE.Group(); feast.position.set(154, terrainHeightAt(154, -72), -72);
  feast.rotation.y = -0.4; scene.add(feast);
  feast.add(mesh(new THREE.BoxGeometry(5.2, 0.22, 1.5), mat(0xa8764e), 0, 1.05, 0, true, true));
  [[-2.3, -0.55], [2.3, -0.55], [-2.3, 0.55], [2.3, 0.55]].forEach(([px, pz]) =>
    feast.add(mesh(new THREE.CylinderGeometry(0.09, 0.11, 1.05, 8), mat(0x7d4f33), px, 0.52, pz)));
  const feastCols = [0xff8fa3, 0xffd166, 0x95d5b2, 0xc77dff, 0xffa26b, 0xffffff];
  for (let i = 0; i < 6; i++) {
    const cake = mesh(new THREE.CylinderGeometry(0.34, 0.38, 0.3, 14), mat(feastCols[i]), -2.1 + i * 0.85, 1.32, (i % 2 ? 0.3 : -0.3), false);
    feast.add(cake);
    feast.add(mesh(new THREE.SphereGeometry(0.11, 10, 8), mat(0xe23c5a), -2.1 + i * 0.85, 1.55, (i % 2 ? 0.3 : -0.3), false));
  }
  for (let i = 0; i < 5; i++) { // stools both sides, waiting for visitors
    [-1.25, 1.25].forEach(pz => feast.add(mesh(new THREE.CylinderGeometry(0.34, 0.3, 0.55, 10),
      mat(0x8a6248), -2 + i, 0.28, pz)));
  }
  feast.visible = false;
  northRefs.hearth = { g, flames, smoke, feast, fireLight, x: bx + 3.4, z: bz + 2.6,
    apply(on) {
      flames.visible = on; smoke.visible = on; feast.visible = on;
      mouthM.color.setHex(on ? 0xff7a2e : 0x3a2f28);
      mouthM.emissive.setHex(on ? 0xff6a1e : 0x000000);
      mouthM.emissiveIntensity = on ? 1.6 : 0;
      fireLight.intensity = on ? 30 : 0;
    } };
  northRefs.hearth.apply(false);
}
{ // --- Mirror Lake waterfall + root-dam, east shore cliff ---
  const wx = 238, wz = -142, wy = terrainHeightAt(wx, wz);
  const g = new THREE.Group(); g.position.set(wx, wy, wz); g.rotation.y = -1.15; scene.add(g);
  const rockM = mat(0x8d99a6), rockM2 = mat(0x74808e);
  for (let i = 0; i < 9; i++) { // cliff of joined rounded rocks
    const rock = mesh(new THREE.SphereGeometry(2.6 - (i % 3) * 0.5, 16, 12), i % 2 ? rockM : rockM2,
      (i % 3 - 1) * 2.6, 1.6 + Math.floor(i / 3) * 2.5, -0.8 - (i % 2) * 0.7, true, true);
    rock.scale.set(1.15, 0.95, 0.8); g.add(rock);
  }
  const rootM = mat(0x6b4a36), roots = new THREE.Group(); g.add(roots);
  for (let i = 0; i < 7; i++) { // root-dam choking the fall
    const root = mesh(new THREE.CylinderGeometry(0.16, 0.3, 4.6, 8), rootM,
      -1.8 + i * 0.6, 4.4, 0.75);
    root.rotation.z = (i - 3) * 0.24; root.rotation.x = 0.18; roots.add(root);
    const knob = mesh(new THREE.SphereGeometry(0.34, 10, 8), rootM, -1.8 + i * 0.6, 2.4, 0.95);
    roots.add(knob);
  }
  const fallM = new THREE.MeshBasicMaterial({ color: 0xbfeaff, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const fall = mesh(new THREE.PlaneGeometry(3.1, 7.6, 1, 8), fallM, 0, 3.9, 0.85, false);
  g.add(fall);
  const streaks = [];
  for (let i = 0; i < 6; i++) {
    const st = mesh(new THREE.PlaneGeometry(0.32, 7.2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
      -1.3 + i * 0.52, 3.9, 0.95, false);
    g.add(st); streaks.push(st);
  }
  const foam = mesh(new THREE.CircleGeometry(2.5, 24),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }),
    0, 0.16, 1.7, false);
  foam.rotation.x = -Math.PI / 2; foam.scale.set(1.25, 0.7, 1); g.add(foam);
  const mistLight = new THREE.PointLight(0x9be7ff, 0, 20, 1.7);
  mistLight.position.set(0, 3.4, 2.2); g.add(mistLight);
  addCollider(wx, wz, 3.4);
  // koi return: rainbow leapers in the plunge pool / lake edge
  const koi = [];
  const koiCols = [0xff8a3c, 0xffffff, 0xffd166, 0xff8fa3, 0xc77dff];
  for (let i = 0; i < 5; i++) {
    const kg = new THREE.Group(); scene.add(kg);
    const body = mesh(new THREE.SphereGeometry(0.42, 14, 10), mat(koiCols[i],
      { emissive: koiCols[i], emissiveIntensity: 0.25 }), 0, 0, 0, false);
    body.scale.set(0.55, 0.5, 1.5); kg.add(body);
    const tail = mesh(new THREE.ConeGeometry(0.3, 0.65, 8), mat(koiCols[i]), 0, 0, -0.85, false);
    tail.rotation.x = -Math.PI / 2; tail.scale.z = 0.35; kg.add(tail);
    kg.visible = false;
    koi.push({ g: kg, tail, cx: 224 - i * 3, cz: -136 + (i % 3) * 5, r: 3 + i, phase: i * 1.7, speed: 0.5 + i * 0.09 });
  }
  // River Spirit: figure of moving light on the water
  const spirit = new THREE.Group(); spirit.position.set(216, LAKE.surfaceY + 0.4, -124); scene.add(spirit);
  const spiritM = new THREE.MeshBasicMaterial({ color: 0xbfeaff, transparent: true, opacity: 0.75,
    blending: THREE.AdditiveBlending, depthWrite: false });
  const robe = mesh(new THREE.ConeGeometry(0.85, 2.6, 16), spiritM, 0, 1.3, 0, false); spirit.add(robe);
  spirit.add(mesh(new THREE.SphereGeometry(0.48, 16, 12), spiritM, 0, 2.95, 0, false));
  const spiritHalo = mesh(new THREE.SphereGeometry(1.5, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0x9be7ff, transparent: true, opacity: 0.18,
      blending: THREE.AdditiveBlending, depthWrite: false }), 0, 1.9, 0, false);
  spirit.add(spiritHalo);
  const spiritLight = new THREE.PointLight(0x9be7ff, 0, 18, 1.7);
  spiritLight.position.set(0, 2.2, 0); spirit.add(spiritLight);
  spirit.visible = false;
  const sg = new THREE.Group(); sg.position.set(228, terrainHeightAt(228, -130), -130);
  sg.rotation.y = 2.2; scene.add(sg);
  sg.add(mesh(new THREE.CylinderGeometry(0.09, 0.13, 2.0, 9), mat(0x6b4a36), 0, 1.0, 0));
  const board = makeSignBoard("waterfall", "💧 The Waterfall — talk to the roots blocking the way",
    { boardH: 1.0, maxBoardW: 5.8 });
  board.position.set(0, 2.45, 0.24); sg.add(board); addCollider(228, -130, 0.4);
  expanseSigns.push({ id: "sign-waterfall", x: 228, z: -130, y: terrainHeightAt(228, -130),
    title: "🪧 The Waterfall Sign", text: "💧 The Waterfall — talk to the roots blocking the way",
    extra: "The waterfall did not break. Roots grew over it while nobody watched, and the River Spirit faded to a voice. Heron remembers. Frogs haul. Listening untangles." });
  northRefs.waterfall = { g, roots, fall, fallM, streaks, foam, mistLight, koi, spirit, spiritLight, x: wx, z: wz,
    apply(on) {
      roots.visible = !on;
      fallM.opacity = on ? 0.5 : 0;
      streaks.forEach(st => st.material.opacity = on ? 0.55 : 0);
      foam.material.opacity = on ? 0.65 : 0;
      mistLight.intensity = on ? 22 : 0;
      koi.forEach(k => k.g.visible = on);
      spirit.visible = on; spiritLight.intensity = on ? 18 : 0;
    } };
  northRefs.waterfall.apply(false);
}
applyAct4Visuals();

/* ================= lb00035: M18 Oldest Oak + M19 Crystal Cave ========== */
function applyAct4Visuals2() {
  if (northRefs.oldestOak) northRefs.oldestOak.apply(!!(S.act4 && S.act4.oldestOak));
  if (northRefs.crystalCave) northRefs.crystalCave.apply(!!(S.act4 && S.act4.heartCrystal));
}
{ // --- The Oldest Oak, asleep standing in the Hidden Forest ---
  const ox = 18, oz = -880, oy = terrainHeightAt(ox, oz);
  const g = new THREE.Group(); g.position.set(ox, oy, oz); scene.add(g);
  const barkM = mat(0x8b8d90), leafM = mat(0x9aa8a0);
  const trunkPts = [];
  for (let i = 0; i <= 8; i++) { const t = i / 8; trunkPts.push(new THREE.Vector2(2.6 - t * 1.5 + Math.sin(t * 5) * 0.18, t * 11)); }
  g.add(mesh(new THREE.LatheGeometry(trunkPts, 18), barkM, 0, 0, 0, true, true));
  for (let i = 0; i < 7; i++) { // great roots, the Mend target
    const a = i / 7 * Math.PI * 2;
    const root = mesh(new THREE.CylinderGeometry(0.32, 0.62, 5.2, 9), barkM,
      Math.cos(a) * 3.1, 0.55, Math.sin(a) * 3.1);
    root.rotation.z = Math.cos(a) * 1.15; root.rotation.x = -Math.sin(a) * 1.15; g.add(root);
  }
  const canopy = new THREE.Group(); canopy.position.y = 11.5; g.add(canopy);
  for (let i = 0; i < 9; i++) {
    const a = i / 9 * Math.PI * 2;
    const br = mesh(new THREE.CylinderGeometry(0.22, 0.45, 6.4, 8), barkM,
      Math.cos(a) * 2.8, 1.4, Math.sin(a) * 2.8);
    br.rotation.z = Math.cos(a) * 0.85; br.rotation.x = -Math.sin(a) * 0.85; canopy.add(br);
    const blob = mesh(new THREE.SphereGeometry(2.7, 18, 14), leafM,
      Math.cos(a) * 5.6, 3.4 + (i % 3) * 0.7, Math.sin(a) * 5.6);
    blob.scale.y = 0.78; canopy.add(blob);
  }
  const crown = mesh(new THREE.SphereGeometry(3.6, 20, 16), leafM, 0, 5.2, 0);
  crown.scale.y = 0.8; canopy.add(crown);
  // kind face: closed eyes asleep, open awake
  const eyesShut = new THREE.Group(), eyesOpen = new THREE.Group();
  [-1, 1].forEach(sd => {
    const shut = mesh(new THREE.TorusGeometry(0.42, 0.09, 8, 16, Math.PI), mat(0x4a3a2a), sd * 1.05, 6.4, 1.95, false);
    shut.rotation.z = Math.PI; eyesShut.add(shut);
    eyesOpen.add(mesh(new THREE.SphereGeometry(0.3, 14, 12), mat(0x33241a), sd * 1.05, 6.4, 2.0, false));
    eyesOpen.add(mesh(new THREE.SphereGeometry(0.1, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xffffff }), sd * 1.15, 6.55, 2.25, false));
  });
  g.add(eyesShut, eyesOpen);
  const smile = mesh(new THREE.TorusGeometry(0.85, 0.11, 8, 20, Math.PI), mat(0x4a3a2a), 0, 5.1, 2.15, false);
  smile.rotation.z = Math.PI; g.add(smile);
  const spirits = new THREE.Group(); g.add(spirits);
  const spiritOrbs = [];
  for (let i = 0; i < 8; i++) {
    const orb = mesh(new THREE.SphereGeometry(0.34, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xbfffd9, transparent: true, opacity: 0.8,
        blending: THREE.AdditiveBlending, depthWrite: false }), 0, 0, 0, false);
    spirits.add(orb); spiritOrbs.push({ orb, phase: i * 0.8, r: 6.5 + (i % 3) * 1.6 });
  }
  spirits.visible = false;
  const oakLight = new THREE.PointLight(0x9be7a8, 0, 26, 1.7);
  oakLight.position.set(0, 7, 3); g.add(oakLight);
  addCollider(ox, oz, 2.7);
  northRefs.oldestOak = { g, canopy, spirits, spiritOrbs, oakLight, x: ox, z: oz,
    apply(on) {
      barkM.color.setHex(on ? 0x7d5a40 : 0x8b8d90);
      leafM.color.setHex(on ? 0x3f9e57 : 0x9aa8a0);
      leafM.emissive = new THREE.Color(on ? 0x1e6b38 : 0x000000);
      leafM.emissiveIntensity = on ? 0.4 : 0;
      eyesShut.visible = !on; eyesOpen.visible = on;
      spirits.visible = on; oakLight.intensity = on ? 26 : 0;
      g.scale.setScalar(on ? 1.06 : 1);
    } };
  northRefs.oldestOak.apply(false);
}
{ // --- Crystal Cave expanse, far west past the Witchwood ---
  // way-signs across the western expanse (in-world language only)
  expanseSign("crystal-path", -176, -128, 2.4, "💎 Crystal Cave → west, follow the chiming stones",
    "🪧 The Crystal Path Sign", "West across the wide land, past the Witchwood. Crystals chime when visited. A baby dragon sleeps cold in the cave — stories are dragon firewood.");
  expanseSign("crystal-cave", -272, -192, 2.2, "💎 Crystal Cave — Prism & Facet keep the gems",
    "🪧 The Crystal Cave Sign", "Prism tunes the crystals, Facet sorts gems by song, and Ember the baby dragon sleeps on dull gems. Knock on the crystal cottages — visitors are rare and welcome.");
  const cx = -292, cz = -205, cy = terrainHeightAt(cx, cz);
  const g = new THREE.Group(); g.position.set(cx, cy, cz); g.rotation.y = 0.9;
  g.scale.setScalar(2.15); scene.add(g); // lb00049: a cave you can SEE from the approach
  const caveLabel = makeNameLabel("💎 Crystal Cave", 0, 7); caveLabel.position.set(cx, cy + 19, cz); scene.add(caveLabel);
  const rockM = mat(0x6b7a8c), rockM2 = mat(0x55636f);
  for (let i = 0; i < 11; i++) { // cave hill of joined rocks
    const a = (i / 10 - 0.5) * 2.2;
    const rock = mesh(new THREE.SphereGeometry(3.4 - Math.abs(i - 5) * 0.28, 16, 12), i % 2 ? rockM : rockM2,
      Math.sin(a) * 8.5, 2.2 + Math.cos(a) * 3.4, -2.5 - Math.cos(a) * 1.6, true, true);
    rock.scale.set(1.1, 1, 0.85); g.add(rock);
  }
  const mouth = mesh(new THREE.CircleGeometry(3.1, 24), mat(0x1c2433), 0, 3.0, 0.4, false);
  mouth.scale.y = 1.18; g.add(mouth);
  const arch = mesh(new THREE.TorusGeometry(3.25, 0.5, 10, 24, Math.PI), rockM2, 0, 3.0, 0.55);
  g.add(arch);
  // crystal spires around the cave + expanse (dim -> bright)
  const crystalMats = [];
  const crystalCols = [0x9be7ff, 0xc77dff, 0xff8fa3, 0x95d5b2];
  const crystalAt = (x, z, h, ci, parent) => {
    const m = mat(crystalCols[ci % 4], { emissive: crystalCols[ci % 4], emissiveIntensity: 0.12,
      transparent: true, opacity: 0.92, roughness: 0.25 });
    crystalMats.push(m);
    const c = mesh(new THREE.ConeGeometry(0.42, h, 6), m, x, terrainHeightAt(x, z) + h / 2 - 0.2, z, false);
    c.rotation.z = rand(-0.22, 0.22); (parent || scene).add(c); addCollider(x, z, 0.55);
    return c;
  };
  for (let i = 0; i < 16; i++) {
    const a = i / 16 * Math.PI * 2;
    crystalAt(cx + Math.cos(a) * rand(9, 17), cz + Math.sin(a) * rand(9, 15), rand(1.4, 3.4), i);
  }
  [[-205, -145], [-232, -162], [-252, -178], [-160, -118]].forEach(([x, z], i) => {
    crystalAt(x, z, 2.2, i); crystalAt(x + 1.4, z + 0.8, 1.4, i + 1);
  });
  // heart-crystal in the cave mouth
  const heartM = mat(0x8a93a8, { emissive: 0x333a4a, emissiveIntensity: 0.2, roughness: 0.2 });
  const heart = mesh(new THREE.OctahedronGeometry(1.25), heartM, 0, 2.6, 1.15, false);
  heart.scale.y = 1.55; g.add(heart);
  const heartLight = new THREE.PointLight(0xc77dff, 0, 24, 1.7);
  heartLight.position.set(0, 3, 2.4); g.add(heartLight);
  const heartHalo = mesh(new THREE.SphereGeometry(2.3, 18, 14),
    new THREE.MeshBasicMaterial({ color: 0xc77dff, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false }), 0, 2.6, 1.15, false);
  g.add(heartHalo);
  addCollider(cx, cz, 7.5);
  // Ember the baby dragon, asleep cold on dull gems -> awake and warm
  const ember = new THREE.Group();
  const ex = -284, ez = -196; ember.position.set(ex, terrainHeightAt(ex, ez), ez);
  ember.rotation.y = 2.4; scene.add(ember);
  const emberM = mat(0xb8a8a8), bellyM = mat(0xf3ead9), wingM = mat(0xc9b8c9,
    { transparent: true, opacity: 0.9, side: THREE.DoubleSide });
  const body = mesh(new THREE.SphereGeometry(1.05, 18, 14), emberM, 0, 0.85, 0);
  body.scale.set(0.95, 0.85, 1.35); ember.add(body);
  const belly = mesh(new THREE.SphereGeometry(0.82, 16, 12), bellyM, 0, 0.72, 0.42, false);
  belly.scale.set(0.78, 0.8, 1.15); ember.add(belly);
  const neck = mesh(new THREE.CylinderGeometry(0.34, 0.5, 1.25, 12), emberM, 0, 1.65, 0.95);
  neck.rotation.x = 0.5; ember.add(neck);
  const headG = new THREE.Group(); headG.position.set(0, 2.25, 1.35); ember.add(headG);
  const head = mesh(new THREE.SphereGeometry(0.62, 18, 14), emberM, 0, 0, 0);
  head.scale.set(0.95, 0.9, 1.1); headG.add(head);
  const snout = mesh(new THREE.SphereGeometry(0.4, 14, 10), bellyM, 0, -0.14, 0.52, false);
  snout.scale.set(0.9, 0.7, 1); headG.add(snout);
  [-1, 1].forEach(sd => {
    const horn = mesh(new THREE.ConeGeometry(0.13, 0.62, 8), mat(0xf2e3c9), sd * 0.34, 0.55, -0.18);
    horn.rotation.z = sd * -0.35; headG.add(horn);
    const ear = mesh(new THREE.ConeGeometry(0.2, 0.55, 8), wingM, sd * 0.58, 0.28, -0.1, false);
    ear.rotation.z = sd * -1.1; headG.add(ear);
  });
  const emberEyesShut = new THREE.Group(), emberEyesOpen = new THREE.Group();
  [-1, 1].forEach(sd => {
    const shut = mesh(new THREE.TorusGeometry(0.15, 0.04, 8, 14, Math.PI), mat(0x4a3226), sd * 0.3, 0.14, 0.56, false);
    shut.rotation.z = Math.PI; emberEyesShut.add(shut);
    emberEyesOpen.add(mesh(new THREE.SphereGeometry(0.13, 12, 10), mat(0x33241a), sd * 0.3, 0.14, 0.58, false));
    emberEyesOpen.add(mesh(new THREE.SphereGeometry(0.045, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xffffff }), sd * 0.34, 0.2, 0.69, false));
  });
  headG.add(emberEyesShut, emberEyesOpen);
  const wings = [];
  [-1, 1].forEach(sd => {
    const wing = new THREE.Group(); wing.position.set(sd * 0.75, 1.55, -0.25); ember.add(wing);
    const membrane = mesh(new THREE.CircleGeometry(1.25, 14, 0, Math.PI * 0.85), wingM, sd * 0.85, 0.35, 0, false);
    membrane.rotation.z = sd * 0.5; wing.add(membrane);
    wing.rotation.z = sd * 0.55; wings.push(wing); // folded asleep
  });
  const tail = mesh(new THREE.CylinderGeometry(0.14, 0.4, 2.1, 10), emberM, 0, 0.55, -1.85);
  tail.rotation.x = 1.25; ember.add(tail);
  ember.add(mesh(new THREE.ConeGeometry(0.3, 0.6, 4), mat(0xff8a3c), 0, 0.5, -2.85, false));
  for (let i = 0; i < 8; i++) { // dull gem bed
    const a = i / 8 * Math.PI * 2;
    ember.add(mesh(new THREE.OctahedronGeometry(0.3), mat(crystalCols[i % 4],
      { emissive: crystalCols[i % 4], emissiveIntensity: 0.1 }),
      Math.cos(a) * 1.7, 0.18, Math.sin(a) * 1.7, false));
  }
  const smokeRings = [];
  for (let k = 0; k < 3; k++) {
    const ring = mesh(new THREE.TorusGeometry(0.22 + k * 0.1, 0.05, 8, 16),
      mat(0xd8d8e0, { transparent: true, opacity: 0.55 - k * 0.14 }), 0, 2.05 + k * 0.42, 2.05 + k * 0.2, false);
    ember.add(ring); smokeRings.push(ring);
  }
  const emberLight = new THREE.PointLight(0xff9a4d, 0, 16, 1.7);
  emberLight.position.set(0, 2, 1.6); ember.add(emberLight);
  addCollider(ex, ez, 1.5);
  makeTreasureChest(-302, -214, 0.8, "caveChest");
  northRefs.crystalCave = { g, heart, heartM, heartLight, heartHalo, crystalMats,
    ember, headG, wings, smokeRings, emberLight, emberM, wingM, x: cx, z: cz, emberX: ex, emberZ: ez,
    apply(on) {
      heartM.color.setHex(on ? 0xe8b8ff : 0x8a93a8);
      heartM.emissive.setHex(on ? 0xa84ae8 : 0x333a4a);
      heartM.emissiveIntensity = on ? 1.7 : 0.2;
      heartLight.intensity = on ? 30 : 0;
      heartHalo.material.opacity = on ? 0.3 : 0;
      crystalMats.forEach(m => m.emissiveIntensity = on ? 0.85 : 0.12);
      emberM.color.setHex(on ? 0xe2725b : 0xb8a8a8);
      wingM.color.setHex(on ? 0xffa26b : 0xc9b8c9);
      emberEyesShut.visible = !on; emberEyesOpen.visible = on;
      headG.rotation.x = on ? -0.12 : 0.42; // asleep bowed -> awake lifted
      wings.forEach((w, i) => w.rotation.z = (i ? 1 : -1) * (on ? 0.12 : 0.55));
      emberLight.intensity = on ? 20 : 0;
    } };
  northRefs.crystalCave.apply(false);
}
applyAct4Visuals2();

/* ================= lb00036: M20 Frozen Garden ========================== */
function applyAct4Visuals3() {
  if (northRefs.frozenGarden) northRefs.frozenGarden.apply(!!(S.act4 && S.act4.frozenGarden));
}
{
  expanseSign("frost-path", -300, -300, 3.0, "❄️ Frozen Garden → north, follow the frost flowers",
    "🪧 The Frost Path Sign", "North across the cold expanse. A garden froze mid-bloom when the visiting stopped. Gardener Frost and Holly keep the ice cottages — knock, warm up, listen.");
  expanseSign("frozen-garden", -285, -392, 3.1, "❄️ The Frozen Garden — Gardener Frost & Holly",
    "🪧 The Frozen Garden Sign", "Ice flowers, a sleeping sundial, and two ice cottages. Gentle sun melts what hurry would crack.");
  const gx = -285, gz = -430, gy = terrainHeightAt(gx, gz);
  const g = new THREE.Group(); g.position.set(gx, gy, gz); scene.add(g);
  const snowM = mat(0xf4faff), iceM = mat(0xbfe6ff, { transparent: true, opacity: 0.9, roughness: 0.2 });
  const groundDisc = mesh(new THREE.CircleGeometry(26, 36), snowM, 0, 0.06, 0, false, true);
  groundDisc.rotation.x = -Math.PI / 2; g.add(groundDisc);
  const meltDisc = mesh(new THREE.CircleGeometry(24, 36), mat(0x8fd18f), 0, 0.09, 0, false, true);
  meltDisc.rotation.x = -Math.PI / 2; meltDisc.visible = false; g.add(meltDisc);
  // sundial heart
  const dial = new THREE.Group(); dial.position.set(0, 0, 0); g.add(dial);
  dial.add(mesh(new THREE.CylinderGeometry(1.1, 1.5, 1.1, 14), mat(0xb8a49a), 0, 0.55, 0, true, true));
  const dialFaceM = mat(0xd8e4ee, { emissive: 0x445566, emissiveIntensity: 0.2 });
  const dialFace = mesh(new THREE.CylinderGeometry(1.7, 1.7, 0.22, 24), dialFaceM, 0, 1.2, 0);
  dial.add(dialFace);
  const gnomon = mesh(new THREE.ConeGeometry(0.4, 1.5, 4), mat(0xf2c14e, { emissive: 0xcc9426, emissiveIntensity: 0.3 }), 0, 1.95, 0);
  gnomon.rotation.z = 0.35; dial.add(gnomon);
  const sunLight = new THREE.PointLight(0xffd98a, 0, 30, 1.7);
  sunLight.position.set(0, 5, 2); g.add(sunLight);
  addCollider(gx, gz, 1.8);
  // ice flower beds: grey-blue frozen -> blooming colour
  const flowerHeads = [], flowerStems = [];
  const bloomCols = [0xff8fa3, 0xffd166, 0xc77dff, 0xff6b6b, 0x74c0e8];
  for (let bed = 0; bed < 5; bed++) {
    const ba = bed / 5 * Math.PI * 2 + 0.5;
    const bx = Math.cos(ba) * 11, bz = Math.sin(ba) * 11;
    const bedDisc = mesh(new THREE.CylinderGeometry(4.4, 4.7, 0.35, 18), iceM, bx, 0.18, bz, false, true);
    g.add(bedDisc);
    for (let i = 0; i < 12; i++) {
      const a = rand(0, 6.28), r = rand(0.6, 3.8);
      const fx = bx + Math.cos(a) * r, fz = bz + Math.sin(a) * r;
      const stemM = mat(0x9db8c4);
      const stem = mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.85, 6), stemM, fx, 0.75, fz, false);
      g.add(stem); flowerStems.push(stemM);
      const headM = mat(0xc4d8e8, { emissive: 0x5a7a96, emissiveIntensity: 0.25 });
      const head = mesh(new THREE.SphereGeometry(0.3, 12, 10), headM, fx, 1.3, fz, false);
      head.scale.y = 0.75; g.add(head);
      flowerHeads.push({ m: headM, head, col: bloomCols[(bed + i) % 5], phase: rand(0, 6.28) });
    }
  }
  // frost trees + icicle arch + frozen pond
  const frostLeafM = mat(0xdff2ff);
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2 + 0.3;
    const tx = Math.cos(a) * 19, tz = Math.sin(a) * 19;
    const trunk = mesh(new THREE.CylinderGeometry(0.3, 0.5, 3.6, 9), mat(0x6b7a8c), tx, 1.8, tz);
    g.add(trunk);
    const cone1 = mesh(new THREE.ConeGeometry(1.9, 3.4, 12), frostLeafM, tx, 4.6, tz);
    const cone2 = mesh(new THREE.ConeGeometry(1.3, 2.6, 12), frostLeafM, tx, 6.4, tz);
    g.add(cone1, cone2); addCollider(gx + tx, gz + tz, 0.7);
  }
  const pond = mesh(new THREE.CircleGeometry(5.5, 26), iceM, 14, 0.12, 13, false, true);
  pond.rotation.x = -Math.PI / 2; g.add(pond);
  const pondMelt = mesh(new THREE.CircleGeometry(5.3, 26),
    mat(0x74c0e8, { transparent: true, opacity: 0.85 }), 14, 0.14, 13, false);
  pondMelt.rotation.x = -Math.PI / 2; pondMelt.visible = false; g.add(pondMelt);
  const meltDrops = [];
  for (let i = 0; i < 10; i++) {
    const drop = mesh(new THREE.SphereGeometry(0.13, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0x9be7ff, transparent: true, opacity: 0.8 }),
      rand(-14, 14), rand(2, 5), rand(-14, 14), false);
    drop.visible = false; g.add(drop); meltDrops.push({ drop, phase: rand(0, 6.28) });
  }
  makeTreasureChest(gx + 16, gz - 12, 0.9, "gardenChest");
  northRefs.frozenGarden = { g, flowerHeads, flowerStems, dialFaceM, sunLight, meltDisc, pondMelt,
    frostLeafM, meltDrops, x: gx, z: gz,
    apply(on) {
      meltDisc.visible = on; pondMelt.visible = on;
      snowM.color.setHex(on ? 0xe8f7e8 : 0xf4faff);
      frostLeafM.color.setHex(on ? 0x57b86b : 0xdff2ff);
      dialFaceM.color.setHex(on ? 0xffe6a3 : 0xd8e4ee);
      dialFaceM.emissive.setHex(on ? 0xffb84d : 0x445566);
      dialFaceM.emissiveIntensity = on ? 1.1 : 0.2;
      sunLight.intensity = on ? 32 : 0;
      flowerHeads.forEach(f => {
        f.m.color.setHex(on ? f.col : 0xc4d8e8);
        f.m.emissive.setHex(on ? f.col : 0x5a7a96);
        f.m.emissiveIntensity = on ? 0.55 : 0.25;
        f.head.scale.setScalar(on ? 1.25 : 1); f.head.scale.y = on ? 0.95 : 0.75;
      });
      flowerStems.forEach(m => m.color.setHex(on ? 0x4d9c58 : 0x9db8c4));
      meltDrops.forEach(d => d.drop.visible = on);
    } };
  northRefs.frozenGarden.apply(false);
}
applyAct4Visuals3();

/* ================= lb00037: M21 Starlit Shore ==========================
   Always-twilight shore (Akito: no day/night cycle — seasons only).
   The Moon Lady keeps the twilight; fallen stars wait to be returned. */
function applyAct4Visuals4() {
  if (northRefs.starlitShore) northRefs.starlitShore.apply(!!(S.act4 && S.act4.starsReturned));
  if (northRefs.starlitShore) northRefs.starlitShore.refreshShards();
}
{
  expanseSign("shell-path", 238, 8, -1.2, "⭐ Starlit Shore → southeast, follow the shells",
    "🪧 The Shell Path Sign", "Southeast to where twilight stays. Stars fell there when the bell stopped, and the Moon Lady keeps them company. Marina and Coral keep the shell cottages.");
  expanseSign("starlit-shore", 292, 12, -3.1, "⭐ The Starlit Shore — Marina & Coral, the Moon Lady",
    "🪧 The Starlit Shore Sign", "Twilight shore, shell cottages, fallen star-shards in the sand. Return what fell, gently, and the sky remembers.");
  const sx = 292, sz = 42, sy = terrainHeightAt(sx, sz);
  const g = new THREE.Group(); g.position.set(sx, sy, sz); scene.add(g);
  // twilight dome + star field + moon
  const dome = mesh(new THREE.SphereGeometry(46, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x2a2a6b, transparent: true, opacity: 0.34,
      side: THREE.BackSide, depthWrite: false }), 0, 0, 0, false);
  dome.renderOrder = 5; g.add(dome);
  const sandDisc = mesh(new THREE.CircleGeometry(27, 36), mat(0xe8dcc0), 0, 0.06, 0, false, true);
  sandDisc.rotation.x = -Math.PI / 2; g.add(sandDisc);
  const sea = mesh(new THREE.CircleGeometry(19, 32),
    mat(0x2a6b9c, { transparent: true, opacity: 0.88, emissive: 0x123a5c, emissiveIntensity: 0.5 }),
    6, 0.1, 17, false);
  sea.rotation.x = -Math.PI / 2; g.add(sea);
  const moonM = new THREE.MeshBasicMaterial({ color: 0x8a93b8 });
  const moon = mesh(new THREE.CircleGeometry(4.2, 28), moonM, -16, 26, 30, false);
  moon.lookAt(sx, sy + 2, sz); g.add(moon);
  const moonHalo = mesh(new THREE.SphereGeometry(6.4, 18, 14),
    new THREE.MeshBasicMaterial({ color: 0xcdd8ff, transparent: true, opacity: 0.1,
      blending: THREE.AdditiveBlending, depthWrite: false }), -16, 26, 30, false);
  g.add(moonHalo);
  const starPts = [];
  for (let i = 0; i < 220; i++) {
    const a = rand(0, 6.28), e = rand(0.25, 1.35), r = 43;
    starPts.push(Math.cos(a) * Math.cos(e) * r, Math.sin(e) * r, Math.sin(a) * Math.cos(e) * r);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute("position", new THREE.Float32BufferAttribute(starPts, 3));
  const starM = new THREE.PointsMaterial({ color: 0x8a93b8, size: 0.55, transparent: true, opacity: 0.55 });
  g.add(new THREE.Points(starGeo, starM));
  const shoreLight = new THREE.PointLight(0x9db8ff, 14, 44, 1.6);
  shoreLight.position.set(0, 9, 6); g.add(shoreLight);
  // shells + starfish in the sand
  for (let i = 0; i < 26; i++) {
    const a = rand(0, 6.28), r = rand(4, 24);
    const sh = mesh(new THREE.SphereGeometry(rand(0.22, 0.42), 10, 8),
      mat([0xffe6ec, 0xfff3d6, 0xffd6c9][i % 3]), Math.cos(a) * r, 0.16, Math.sin(a) * r, false);
    sh.scale.y = 0.45; g.add(sh);
  }
  // fallen star-shards (collectible, 5)
  const shardSpots = [[-14, -8], [12, -14], [18, 6], [-18, 10], [2, 20]];
  const shardMeshes = shardSpots.map(([dx, dz], i) => {
    const shard = mesh(new THREE.OctahedronGeometry(0.55),
      mat(0xffe6a3, { emissive: 0xffc65c, emissiveIntensity: 1.3 }),
      dx, 0.85, dz, false);
    shard.scale.y = 1.6; g.add(shard);
    const halo = mesh(new THREE.SphereGeometry(1.15, 14, 10),
      new THREE.MeshBasicMaterial({ color: 0xffd98a, transparent: true, opacity: 0.28,
        blending: THREE.AdditiveBlending, depthWrite: false }), dx, 0.85, dz, false);
    g.add(halo);
    return { shard, halo, i, x: sx + dx, z: sz + dz };
  });
  // Moon Lady: tall, silver, kind — keeper of the twilight
  const lady = makeFairy(); lady.g.scale.setScalar(1.65);
  lady.g.position.set(sx - 4, terrainHeightAt(sx - 4, sz + 14) + 2.6, sz + 14);
  scene.add(lady.g);
  denizenIdle.push({ g: lady.g, baseY: lady.g.position.y, phase: 1.9, hover: 2.6 });
  addCollider(sx - 4, sz + 14, 0.9);
  const ladyHalo = mesh(new THREE.SphereGeometry(2.6, 18, 14),
    new THREE.MeshBasicMaterial({ color: 0xcdd8ff, transparent: true, opacity: 0.22,
      blending: THREE.AdditiveBlending, depthWrite: false }), 0, 1.2, 0, false);
  lady.g.add(ladyHalo);
  makeTreasureChest(sx - 20, sz - 16, 0.7, "shoreChest");
  northRefs.starlitShore = { g, moonM, moonHalo, starM, shoreLight, shardMeshes, lady,
    x: sx, z: sz,
    refreshShards() {
      const got = (S.act4 && S.act4.shards) || [];
      shardMeshes.forEach(sm => { const v = !got.includes(sm.i); sm.shard.visible = v; sm.halo.visible = v; });
    },
    apply(on) {
      moonM.color.setHex(on ? 0xfff6d8 : 0x8a93b8);
      moonHalo.material.opacity = on ? 0.32 : 0.1;
      starM.color.setHex(on ? 0xffffff : 0x8a93b8);
      starM.opacity = on ? 1 : 0.55; starM.size = on ? 0.8 : 0.55;
      shoreLight.intensity = on ? 24 : 14;
      dome.material.opacity = on ? 0.24 : 0.34;
    } };
  northRefs.starlitShore.apply(false);
}
applyAct4Visuals4();

/* ================= lb00038: M22 Canopy Village ========================= */
function applyAct4Visuals5() {
  if (northRefs.canopyVillage) northRefs.canopyVillage.apply(!!(S.act4 && S.act4.canopyLanterns));
}
{
  expanseSign("leaf-path", 238, -210, -1.4, "🌳 Canopy Village → east, follow the leaf lanterns",
    "🪧 The Leaf Path Sign", "East into the old-growth. Huge trees with houses up in the branches. Ride the rope lift or climb the spiral stair. Elder Skyroot and Breeze live up there.");
  expanseSign("canopy-village", 300, -224, -3.1, "🌳 Canopy Village — lift + spiral stair up to the houses",
    "🪧 The Canopy Village Sign", "The houses are up in the trees. Ride the rope lift by the big trunk, or climb the spiral stair around it. Bridges connect every platform.");
  const vx = 300, vz = -262, vy = terrainHeightAt(vx, vz);
  const g = new THREE.Group(); g.position.set(vx, vy, vz); scene.add(g);
  const trunkM = mat(0x6b4a36), leafM = mat(0x3f8e57), leafM2 = mat(0x57b86b);
  const lanternMats = [], lanternBulbs = [];
  const greatTree = (dx, dz, h, r) => {
    const t = new THREE.Group(); t.position.set(dx, 0, dz); g.add(t);
    const pts = [];
    for (let i = 0; i <= 7; i++) { const k = i / 7; pts.push(new THREE.Vector2(r * (1 - k * 0.55), k * h)); }
    t.add(mesh(new THREE.LatheGeometry(pts, 16), trunkM, 0, 0, 0, true, true));
    for (let i = 0; i < 6; i++) { // roots
      const a = i / 6 * Math.PI * 2;
      const root = mesh(new THREE.CylinderGeometry(0.22, 0.45, 3.4, 8), trunkM,
        Math.cos(a) * (r + 0.9), 0.5, Math.sin(a) * (r + 0.9));
      root.rotation.z = Math.cos(a) * 1.1; root.rotation.x = -Math.sin(a) * 1.1; t.add(root);
    }
    for (let i = 0; i < 7; i++) { // branches + canopy blobs
      const a = i / 7 * Math.PI * 2;
      const br = mesh(new THREE.CylinderGeometry(0.18, 0.4, 6.8, 8), trunkM,
        Math.cos(a) * 3.1, h + 1.3, Math.sin(a) * 3.1);
      br.rotation.z = Math.cos(a) * 0.82; br.rotation.x = -Math.sin(a) * 0.82; t.add(br);
      const blob = mesh(new THREE.SphereGeometry(3.1, 18, 14), i % 2 ? leafM : leafM2,
        Math.cos(a) * 6.2, h + 3.6 + (i % 3) * 0.8, Math.sin(a) * 6.2);
      blob.scale.y = 0.78; t.add(blob);
      // branch lantern: dark -> lit together
      const lm = mat(0x8a93a8, { emissive: 0x222633, emissiveIntensity: 0.2 });
      lanternMats.push(lm);
      const bulb = mesh(new THREE.SphereGeometry(0.42, 14, 12), lm,
        Math.cos(a) * 5.2, h + 0.9, Math.sin(a) * 5.2, false);
      bulb.scale.y = 1.25; t.add(bulb); lanternBulbs.push(bulb);
      const cap = mesh(new THREE.ConeGeometry(0.55, 0.45, 10), mat(0x4a7a8c),
        Math.cos(a) * 5.2, h + 1.62, Math.sin(a) * 5.2, false);
      t.add(cap);
      const rope = mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.5, 6), mat(0x8a6a4a),
        Math.cos(a) * 5.2, h + 2.2, Math.sin(a) * 5.2, false);
      t.add(rope);
    }
    const crown = mesh(new THREE.SphereGeometry(4.2, 20, 16), leafM, 0, h + 5.4, 0);
    crown.scale.y = 0.8; t.add(crown);
    addCollider(vx + dx, vz + dz, r + 0.3);
    return t;
  };
  // lb00049 Lothlórien scale: ~20x a normal tree's girth, houses IN the
  // canopy on walkable platforms, bridges between, spiral stair + lift up.
  const PY = 36; CANOPY_Y = vy + PY;
  greatTree(0, 0, 58, 5.4);       // Elder Skyroot's tree, centre
  greatTree(-24, -15, 47, 4.4);
  greatTree(24, -15, 50, 4.6);
  greatTree(-22, 17, 44, 4.2);
  greatTree(22, 17, 45, 4.3);
  const platformAt = (dx, dz, r) => {
    const disc = mesh(new THREE.CylinderGeometry(r, r * 0.92, 0.7, 28), mat(0xa67c52), dx, PY - 0.35, dz, true, true);
    g.add(disc);
    const rim = mesh(new THREE.TorusGeometry(r, 0.16, 8, 40), mat(0x8a6a4a), dx, PY + 0.55, dz, false);
    rim.rotation.x = Math.PI / 2; g.add(rim);
    for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2;
      g.add(mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.1, 6), mat(0x8a6a4a),
        dx + Math.cos(a) * r, PY + 0.55, dz + Math.sin(a) * r, false)); }
    PLATFORMS.push({ x: vx + dx, z: vz + dz, r: r + 0.4, y: vy + PY });
  };
  platformAt(0, 0, 11); platformAt(-24, -15, 8.5); platformAt(24, -15, 8.5);
  platformAt(-22, 17, 8); platformAt(22, 17, 8);
  // spiral stair around the centre trunk: climb all the way up
  for (let i = 0; i < 44; i++) {
    const a = i * 0.42, sy = 1.2 + i * (PY - 1.2) / 43;
    const sx2 = Math.cos(a) * 7.6, sz2 = Math.sin(a) * 7.6;
    const step = mesh(new THREE.CylinderGeometry(2.0, 2.0, 0.35, 14), mat(0xa67c52), sx2, sy - 0.18, sz2, false, true);
    g.add(step);
    PLATFORMS.push({ x: vx + sx2, z: vz + sz2, r: 2.1, y: vy + sy });
  }
  // rope bridges between crowns (visual, high above)
  const bridge = (x1, z1, x2, z2, y) => {
    const len = Math.hypot(x2 - x1, z2 - z1);
    const bg = new THREE.Group();
    bg.position.set((x1 + x2) / 2, y, (z1 + z2) / 2);
    bg.rotation.y = Math.atan2(x2 - x1, z2 - z1) + Math.PI / 2;
    g.add(bg);
    for (let i = 0; i < 12; i++) {
      const plank = mesh(new THREE.BoxGeometry(len / 12 - 0.1, 0.22, 3.4), mat(0xa67c52),
        -len / 2 + (i + 0.5) * len / 12, -0.11, 0, false, true); // flat + wide: walkable
      bg.add(plank);
    }
    [-1.65, 1.65].forEach(dz => {
      const rail = mesh(new THREE.CylinderGeometry(0.05, 0.05, len, 6), mat(0x8a6a4a), 0, 0.85, dz, false);
      rail.rotation.z = Math.PI / 2; bg.add(rail);
    });
  };
  bridge(0, 0, -24, -15, PY); bridge(0, 0, 24, -15, PY);
  bridge(0, 0, -22, 17, PY); bridge(0, 0, 22, 17, PY);
  [[-24, -15], [24, -15], [-22, 17], [22, 17]].forEach(([dx, dz]) =>
    BRIDGES.push({ x1: vx, z1: vz, x2: vx + dx, z2: vz + dz, w: 1.9, y: vy + PY }));
  // lantern-heart at Skyroot's roots
  const heartM = mat(0x8a93a8, { emissive: 0x222633, emissiveIntensity: 0.2 });
  const heart = mesh(new THREE.SphereGeometry(0.85, 18, 14), heartM, 0, 2.6, 3.4, false);
  heart.scale.y = 1.3; g.add(heart);
  const heartCap = mesh(new THREE.ConeGeometry(1.05, 0.8, 12), mat(0x4a7a8c), 0, 3.95, 3.4);
  g.add(heartCap);
  const canopyLight = new THREE.PointLight(0xffc98a, 0, 52, 1.6);
  canopyLight.position.set(0, 13, 0); g.add(canopyLight);
  const heartLight = new THREE.PointLight(0xffc98a, 0, 20, 1.7);
  heartLight.position.set(0, 3, 4.4); g.add(heartLight);
  addCollider(vx, vz + 3.4, 0.9);
  // rope lift visual: basket + ropes up Skyroot's tree
  const liftG = new THREE.Group(); liftG.position.set(4.6, 0, 2.2); g.add(liftG);
  liftG.add(mesh(new THREE.CylinderGeometry(1.05, 0.85, 0.9, 12, 1, true),
    mat(0xa67c52, { side: THREE.DoubleSide }), 0, 0.75, 0));
  liftG.add(mesh(new THREE.CylinderGeometry(1.0, 1.0, 0.16, 12), mat(0x8a6a4a), 0, 0.34, 0, false, true));
  for (let i = 0; i < 3; i++) {
    const a = i / 3 * Math.PI * 2;
    const rope = mesh(new THREE.CylinderGeometry(0.04, 0.04, 36, 6), mat(0x8a6a4a),
      Math.cos(a) * 0.9, 18.5, Math.sin(a) * 0.9, false);
    liftG.add(rope);
  }
  addCollider(vx + 4.6, vz + 2.2, 1.25);
  { const cc = makeTreasureChest(vx - 24, vz - 15, 0.8, "canopyChest"); cc.g.position.y = CANOPY_Y; cc.y = CANOPY_Y; }
  northRefs.canopyVillage = { g, lanternMats, lanternBulbs, heartM, heart, canopyLight, heartLight,
    liftG, x: vx, z: vz,
    apply(on) {
      lanternMats.forEach(m => {
        m.color.setHex(on ? 0xffe6a3 : 0x8a93a8);
        m.emissive.setHex(on ? 0xffb84d : 0x222633);
        m.emissiveIntensity = on ? 1.6 : 0.2;
      });
      heartM.color.setHex(on ? 0xffe6a3 : 0x8a93a8);
      heartM.emissive.setHex(on ? 0xffb84d : 0x222633);
      heartM.emissiveIntensity = on ? 1.8 : 0.2;
      canopyLight.intensity = on ? 60 : 0;
      heartLight.intensity = on ? 24 : 0;
      leafM.emissive = new THREE.Color(on ? 0x1e5e38 : 0x000000);
      leafM.emissiveIntensity = on ? 0.35 : 0;
    } };
  northRefs.canopyVillage.apply(false);
}
applyAct4Visuals5();

/* ================= lb00044: M23 Great Lantern + M24 Birds ============== */
function applyAct4Visuals6() {
  if (northRefs.greatLantern) northRefs.greatLantern.apply(!!(S.act4 && S.act4.greatLantern));
  if (northRefs.maestro) northRefs.maestro.apply(!!(S.act4 && S.act4.birdsTune));
}
{
  // --- The Great Lantern, Lantern Village plaza ---
  const lx = 0, lz = 30, ly = terrainHeightAt(lx, lz);
  const g = new THREE.Group(); g.position.set(lx, ly, lz); scene.add(g);
  g.add(mesh(new THREE.CylinderGeometry(1.7, 2.2, 0.7, 16), mat(0xb8a49a), 0, 0.35, 0, true, true));
  g.add(mesh(new THREE.CylinderGeometry(0.34, 0.5, 5.6, 12), mat(0x6b4a36), 0, 3.4, 0, true));
  for (let i = 0; i < 4; i++) { // curved arms with small lanterns
    const a = i / 4 * Math.PI * 2 + 0.4;
    const arm = mesh(new THREE.TorusGeometry(1.5, 0.09, 8, 18, Math.PI / 2), mat(0x6b4a36),
      Math.cos(a) * 0.75, 6.1, Math.sin(a) * 0.75);
    arm.rotation.y = -a; arm.rotation.z = 0.5; g.add(arm);
  }
  const greatM = mat(0xb8bcc4, { emissive: 0x333a44, emissiveIntensity: 0.25 });
  const greatBulb = mesh(new THREE.SphereGeometry(1.55, 24, 18), greatM, 0, 7.3, 0, false);
  greatBulb.scale.y = 1.18; g.add(greatBulb);
  const cap = mesh(new THREE.ConeGeometry(1.95, 1.15, 14), mat(0x4a7a8c), 0, 9.35, 0);
  g.add(cap);
  g.add(mesh(new THREE.SphereGeometry(0.3, 12, 10), mat(0xf2c14e), 0, 10.1, 0, false));
  const halo = mesh(new THREE.SphereGeometry(3.6, 20, 16),
    new THREE.MeshBasicMaterial({ color: 0xffd98a, transparent: true, opacity: 0.08,
      blending: THREE.AdditiveBlending, depthWrite: false }), 0, 7.3, 0, false);
  halo.renderOrder = 18; g.add(halo);
  const greatLight = new THREE.PointLight(0xffc98a, 8, 46, 1.6);
  greatLight.position.set(0, 7.3, 0); g.add(greatLight);
  const smallMats = [];
  for (let i = 0; i < 4; i++) {
    const a = i / 4 * Math.PI * 2 + 0.4;
    const sm = mat(0xb8bcc4, { emissive: 0x333a44, emissiveIntensity: 0.25 });
    smallMats.push(sm);
    const bulb = mesh(new THREE.SphereGeometry(0.5, 14, 12), sm,
      Math.cos(a) * 2.1, 6.15, Math.sin(a) * 2.1, false);
    bulb.scale.y = 1.25; g.add(bulb);
    g.add(mesh(new THREE.ConeGeometry(0.62, 0.5, 10), mat(0x4a7a8c),
      Math.cos(a) * 2.1, 6.95, Math.sin(a) * 2.1, false));
  }
  for (let i = 0; i < 10; i++) { // plaza flowers
    const a = i / 10 * Math.PI * 2;
    g.add(mesh(new THREE.SphereGeometry(0.22, 10, 8),
      mat([0xff8fa3, 0xffd166, 0xc77dff][i % 3]), Math.cos(a) * 3.1, 0.42, Math.sin(a) * 3.1, false));
  }
  addCollider(lx, lz, 1.6);
  northRefs.greatLantern = { g, greatM, greatBulb, halo, greatLight, smallMats, x: lx, z: lz,
    apply(on) {
      greatM.color.setHex(on ? 0xfff3c9 : 0xb8bcc4);
      greatM.emissive.setHex(on ? 0xffb84d : 0x333a44);
      greatM.emissiveIntensity = on ? 2.1 : 0.25;
      smallMats.forEach(m => {
        m.color.setHex(on ? 0xffe6a3 : 0xb8bcc4);
        m.emissive.setHex(on ? 0xffb84d : 0x333a44);
        m.emissiveIntensity = on ? 1.7 : 0.25;
      });
      halo.material.opacity = on ? 0.3 : 0.08;
      greatLight.intensity = on ? 70 : 8;
    } };
  northRefs.greatLantern.apply(false);
}
{
  // --- Maestro the songbird + bird choir, Rainbow Meadows ---
  const mx = 14, mz = -62, my = terrainHeightAt(mx, mz);
  const perch = new THREE.Group(); perch.position.set(mx, my, mz); scene.add(perch);
  perch.add(mesh(new THREE.CylinderGeometry(0.14, 0.2, 2.6, 8), mat(0x6b4a36), 0, 1.3, 0));
  const bar = mesh(new THREE.CylinderGeometry(0.07, 0.07, 3.4, 8), mat(0x8a6a4a), 0, 2.62, 0);
  bar.rotation.z = Math.PI / 2; perch.add(bar);
  addCollider(mx, mz, 0.5);
  const makeBird = (col, bellyCol, scale) => {
    const b = new THREE.Group();
    const body = mesh(new THREE.SphereGeometry(0.42, 16, 12), mat(col), 0, 0.42, 0);
    body.scale.set(0.9, 0.95, 1.15); b.add(body);
    const belly = mesh(new THREE.SphereGeometry(0.34, 14, 10), mat(bellyCol), 0, 0.36, 0.18, false);
    belly.scale.set(0.8, 0.9, 0.9); b.add(belly);
    const head = mesh(new THREE.SphereGeometry(0.3, 16, 12), mat(col), 0, 0.92, 0.22);
    b.add(head);
    const beak = mesh(new THREE.ConeGeometry(0.11, 0.34, 8), mat(0xf2a541), 0, 0.88, 0.56, false);
    beak.rotation.x = Math.PI / 2; b.add(beak);
    [-1, 1].forEach(sd => {
      b.add(mesh(new THREE.SphereGeometry(0.055, 8, 6), mat(0x222222), sd * 0.14, 1.0, 0.44, false));
      const wing = mesh(new THREE.SphereGeometry(0.3, 12, 10), mat(col), sd * 0.4, 0.48, -0.05, false);
      wing.scale.set(0.35, 0.8, 1.1); wing.rotation.z = sd * 0.25; b.add(wing);
      b.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 6), mat(0xf2a541), sd * 0.14, 0.02, 0.05, false));
    });
    const tail = mesh(new THREE.BoxGeometry(0.34, 0.08, 0.62), mat(col), 0, 0.34, -0.58, false);
    tail.rotation.x = -0.5; b.add(tail);
    b.scale.setScalar(scale);
    return b;
  };
  const maestro = makeBird(0x3a6bc9, 0xffffff, 1.25);
  maestro.position.set(mx, my + 2.72, mz); maestro.rotation.y = -0.6; scene.add(maestro);
  const crest = mesh(new THREE.ConeGeometry(0.13, 0.5, 8), mat(0xffd166), 0, 1.32, 0.1, false);
  crest.rotation.x = -0.4; maestro.add(crest);
  const baton = mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.7, 6), mat(0xffffff), 0.5, 0.62, 0.4, false);
  baton.rotation.z = -0.9; maestro.add(baton);
  const choirCols = [[0xe63946, 0xffffff], [0xffd166, 0xfff3d6], [0x57b86b, 0xe8f4e0],
    [0xc77dff, 0xf3e8ff], [0xff8fa3, 0xffe6ec], [0x74c0e8, 0xe0f7fa]];
  const choir = choirCols.map(([c, bc], i) => {
    const bird = makeBird(c, bc, 0.92);
    const a = (i / 6) * Math.PI * 1.5 - 2.2;
    bird.position.set(mx + Math.cos(a) * 4.6, my + 0.12, mz + Math.sin(a) * 4.6);
    bird.rotation.y = Math.atan2(mx - bird.position.x, mz - bird.position.z);
    scene.add(bird);
    return { bird, phase: i * 1.05, baseY: bird.position.y };
  });
  const notes = [];
  for (let i = 0; i < 12; i++) {
    const note = mesh(new THREE.SphereGeometry(0.16, 10, 8),
      new THREE.MeshBasicMaterial({ color: [0xffd166, 0xff8fa3, 0x9be7ff][i % 3],
        transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }),
      mx, my + 3.4, mz, false);
    note.visible = false; scene.add(note);
    notes.push({ note, phase: i / 12 });
  }
  northRefs.maestro = { maestro, choir, notes, x: mx, z: mz, baseY: my + 2.72,
    apply(on) { notes.forEach(n => n.note.visible = on); } };
  northRefs.maestro.apply(false);
}
applyAct4Visuals6();

/* ---- Hollow + lake + meadow denizens (every creature talkable) ---- */
function placeDenizen(g, x, z, rotY, hover = 0) {
  g.position.set(x, terrainHeightAt(x, z) + hover, z); g.rotation.y = rotY; scene.add(g);
  denizenIdle.push({ g, baseY: g.position.y, phase: Math.random() * 6.28, hover });
  return g;
}
// Bram the Beaver, baker of Mushroom Hollow: apron, chef hat, buck teeth, flat tail
const bram = (() => {
  const g = new THREE.Group();
  const fur = mat(0x8a6248), dark = mat(0x6b4a36), cream = mat(0xf3d9b8);
  const body = mesh(new THREE.SphereGeometry(0.62, 22, 18), fur, 0, 0.72, 0);
  body.scale.set(0.95, 1.12, 0.9); g.add(body);
  const belly = mesh(new THREE.SphereGeometry(0.5, 18, 14), cream, 0, 0.66, 0.3, false);
  belly.scale.set(0.82, 1.05, 0.62); g.add(belly);
  const apron = mesh(new THREE.SphereGeometry(0.54, 18, 14), mat(0xfff7e0), 0, 0.62, 0.34, false);
  apron.scale.set(0.78, 1.0, 0.5); g.add(apron);
  const headG = new THREE.Group(); headG.position.set(0, 1.62, 0.05); g.add(headG);
  headG.add(mesh(new THREE.SphereGeometry(0.46, 22, 18), fur, 0, 0, 0));
  const muzzle = mesh(new THREE.SphereGeometry(0.3, 16, 12), cream, 0, -0.14, 0.34, false);
  muzzle.scale.set(1.05, 0.78, 0.9); headG.add(muzzle);
  headG.add(mesh(new THREE.SphereGeometry(0.09, 10, 8), mat(0x4a2e2e), 0, -0.02, 0.58, false));
  const teeth = mesh(new THREE.BoxGeometry(0.2, 0.24, 0.06), mat(0xffffff), 0, -0.34, 0.52, false);
  headG.add(teeth);
  [-1, 1].forEach(s => {
    headG.add(mesh(new THREE.SphereGeometry(0.055, 10, 8), mat(0x33241a), s * 0.17, 0.12, 0.4, false));
    const ear = mesh(new THREE.SphereGeometry(0.14, 12, 10), dark, s * 0.34, 0.38, -0.05);
    ear.scale.set(1, 1, 0.55); headG.add(ear);
    const arm = mesh(new THREE.CapsuleGeometry(0.11, 0.42, 6, 12), fur, s * 0.62, 0.85, 0.18);
    arm.rotation.z = s * 0.5; g.add(arm);
    const foot = mesh(new THREE.SphereGeometry(0.2, 12, 10), dark, s * 0.3, 0.1, 0.42);
    foot.scale.set(0.85, 0.45, 1.6); g.add(foot);
  });
  // chef hat: band + puffy top, joined to the head
  headG.add(mesh(new THREE.CylinderGeometry(0.4, 0.44, 0.3, 18), mat(0xffffff), 0, 0.46, 0));
  [[0, 0.82, 0, 0.42], [-0.28, 0.68, 0.05, 0.3], [0.28, 0.68, 0.05, 0.3]].forEach(([x, y, z, r]) =>
    headG.add(mesh(new THREE.SphereGeometry(r, 16, 12), mat(0xffffff), x, y, z)));
  const tail = mesh(new THREE.SphereGeometry(0.55, 16, 12), dark, 0, 0.22, -0.72);
  tail.scale.set(0.85, 0.22, 1.35); tail.rotation.x = 0.25; g.add(tail);
  placeDenizen(g, 151.5, -75.5, 0.9);
  addCollider(151.5, -75.5, 0.85);
  return { g, headG };
})();
// Pella the path-lighter: small mushroom folk, brave, unlit lantern in hand
const pella = (() => {
  const g = new THREE.Group();
  const stem = mesh(new THREE.CylinderGeometry(0.3, 0.42, 0.95, 14), mat(0xfff3e0), 0, 0.48, 0);
  g.add(stem);
  const cap = mesh(new THREE.SphereGeometry(0.62, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2),
    mat(0xe2725b), 0, 0.92, 0);
  cap.scale.y = 0.78; g.add(cap);
  [[-0.3, 1.28, 0.25], [0.35, 1.22, -0.1], [0.05, 1.38, 0.3]].forEach(([x, y, z]) => {
    const dot = mesh(new THREE.SphereGeometry(0.1, 10, 8), mat(0xffffff), x, y, z, false);
    dot.scale.y = 0.45; g.add(dot);
  });
  [-1, 1].forEach(s => {
    g.add(mesh(new THREE.SphereGeometry(0.045, 10, 8), mat(0x33241a), s * 0.12, 0.72, 0.36, false));
    const cheek = mesh(new THREE.SphereGeometry(0.08, 10, 8), mat(0xffc2d4), s * 0.22, 0.6, 0.3, false);
    cheek.scale.set(1, 0.7, 0.5); g.add(cheek);
    g.add(mesh(new THREE.SphereGeometry(0.13, 10, 8), mat(0x9c6644), s * 0.2, 0.07, 0.3));
  });
  const smile = mesh(new THREE.TorusGeometry(0.09, 0.02, 8, 14, Math.PI), mat(0xb45a6e), 0, 0.58, 0.38, false);
  smile.rotation.z = Math.PI; g.add(smile);
  const arm = mesh(new THREE.CapsuleGeometry(0.07, 0.34, 6, 10), mat(0xfff3e0), 0.48, 0.62, 0.18);
  arm.rotation.z = -0.9; g.add(arm);
  const lamp = new THREE.Group(); lamp.position.set(0.78, 0.42, 0.3); g.add(lamp);
  lamp.add(mesh(new THREE.ConeGeometry(0.2, 0.18, 10), mat(0x4a7a8c), 0, 0.2, 0, false));
  lamp.add(mesh(new THREE.SphereGeometry(0.15, 12, 10),
    mat(0xb8bcc4, { emissive: 0x333333, emissiveIntensity: 0.2 }), 0, 0, 0, false));
  lamp.add(mesh(new THREE.TorusGeometry(0.14, 0.025, 8, 14, Math.PI), mat(0x6b4a36), 0, 0.28, 0, false));
  placeDenizen(g, 163.5, -76.5, -0.7);
  addCollider(163.5, -76.5, 0.7);
  return { g };
})();
// Old Morel: elder mushroom folk, speaks in recipes, long beard, staff
const morel = (() => {
  const g = new THREE.Group();
  const stemPts = [];
  for (let i = 0; i <= 8; i++) { const t = i / 8; stemPts.push(new THREE.Vector2(0.52 - t * 0.16, t * 1.7)); }
  g.add(mesh(new THREE.LatheGeometry(stemPts, 18), mat(0xf3ead9), 0, 0, 0, true, true));
  const cap = mesh(new THREE.SphereGeometry(0.95, 22, 14, 0, Math.PI * 2, 0, Math.PI / 2),
    mat(0x8a7a5c), 0, 1.62, 0);
  cap.scale.y = 0.8; g.add(cap);
  [[-0.45, 2.18, 0.3], [0.5, 2.1, -0.2], [0.1, 2.32, 0.35]].forEach(([x, y, z]) => {
    const dot = mesh(new THREE.SphereGeometry(0.14, 10, 8), mat(0xf3ead9), x, y, z, false);
    dot.scale.y = 0.45; g.add(dot);
  });
  [-1, 1].forEach(s => {
    g.add(mesh(new THREE.SphereGeometry(0.05, 10, 8), mat(0x33241a), s * 0.16, 1.42, 0.42, false));
    g.add(mesh(new THREE.TorusGeometry(0.13, 0.022, 8, 16),
      mat(0xf2c14e, { metalness: 0.5, roughness: 0.35 }), s * 0.16, 1.42, 0.46, false));
  });
  const beard = mesh(new THREE.ConeGeometry(0.34, 1.15, 14), mat(0xf7f2e8), 0, 0.82, 0.34);
  beard.rotation.x = Math.PI; beard.scale.z = 0.62; g.add(beard);
  const staff = mesh(new THREE.CylinderGeometry(0.045, 0.06, 2.3, 8), mat(0x6b4a36), 0.72, 1.15, 0.2);
  staff.rotation.z = 0.1; g.add(staff);
  g.add(mesh(new THREE.SphereGeometry(0.13, 12, 10),
    mat(0x9be7ff, { emissive: 0x4ab8e8, emissiveIntensity: 1.0 }), 0.6, 2.32, 0.2, false));
  placeDenizen(g, 167.5, -70.5, -1.2);
  addCollider(167.5, -70.5, 0.8);
  return { g };
})();
// Captain Froth the frog, jetty-keeper of the stream crossing
const froth = (() => {
  const f = makeFrog(); f.g.scale.setScalar(1.3);
  const hat = new THREE.Group(); hat.position.set(0, 1.12, 0.05); f.g.add(hat);
  hat.add(mesh(new THREE.CylinderGeometry(0.34, 0.38, 0.22, 16), mat(0x2a4a7a), 0, 0, 0, false));
  hat.add(mesh(new THREE.SphereGeometry(0.34, 16, 10), mat(0xffffff), 0, 0.14, 0, false)).children;
  hat.children[1].scale.y = 0.55;
  hat.add(mesh(new THREE.SphereGeometry(0.07, 10, 8), mat(0xf2c14e), 0, 0, 0.38, false));
  placeDenizen(f.g, streamCenterX(-64) + 6.5, -59.5, -1.9);
  addCollider(streamCenterX(-64) + 6.5, -59.5, 0.9);
  return f;
})();
// Heron the patient, one-legged at Mirror Lake's north shore
const heron = (() => {
  const g = new THREE.Group();
  const feather = mat(0xe8eef2), grey = mat(0x9ab4c4);
  const body = mesh(new THREE.SphereGeometry(0.55, 20, 16), feather, 0, 1.55, 0);
  body.scale.set(0.85, 0.9, 1.3); g.add(body);
  [-1, 1].forEach(s => {
    const wing = mesh(new THREE.SphereGeometry(0.48, 16, 12), grey, s * 0.42, 1.62, -0.1);
    wing.scale.set(0.32, 0.75, 1.25); wing.rotation.x = 0.25; g.add(wing);
  });
  const tail = mesh(new THREE.ConeGeometry(0.3, 0.9, 12), grey, 0, 1.5, -0.85);
  tail.rotation.x = -Math.PI / 2.4; g.add(tail);
  // S-neck: two joined capsules up to the head
  const neck1 = mesh(new THREE.CapsuleGeometry(0.13, 0.75, 6, 12), feather, 0, 2.05, 0.5);
  neck1.rotation.x = 0.5; g.add(neck1);
  const neck2 = mesh(new THREE.CapsuleGeometry(0.11, 0.65, 6, 12), feather, 0, 2.6, 0.62);
  neck2.rotation.x = -0.35; g.add(neck2);
  const headG = new THREE.Group(); headG.position.set(0, 3.05, 0.78); g.add(headG);
  const head = mesh(new THREE.SphereGeometry(0.24, 18, 14), feather, 0, 0, 0);
  head.scale.set(0.85, 0.9, 1.25); headG.add(head);
  const crest = mesh(new THREE.ConeGeometry(0.09, 0.55, 10), mat(0x4a5a6a), 0, 0.18, -0.3, false);
  crest.rotation.x = -1.9; headG.add(crest);
  [-1, 1].forEach(s => headG.add(mesh(new THREE.SphereGeometry(0.04, 10, 8), mat(0x263238), s * 0.13, 0.06, 0.18, false)));
  const beak = mesh(new THREE.ConeGeometry(0.09, 0.85, 12), mat(0xf2a65a), 0, -0.02, 0.62, false);
  beak.rotation.x = Math.PI / 2; headG.add(beak);
  const leg = mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.35, 8), mat(0xf2a65a), 0.12, 0.68, 0.05);
  g.add(leg);
  const tucked = mesh(new THREE.CapsuleGeometry(0.05, 0.5, 6, 8), mat(0xf2a65a), -0.2, 1.15, -0.15, false);
  tucked.rotation.x = 1.2; g.add(tucked);
  placeDenizen(g, 178, -103, 2.7);
  addCollider(178, -103, 0.8);
  return { g, headG };
})();
// Daisy chain sisters (Dai, Zia, Sy) in Rainbow Meadows — finish each other's sentences
const daisies = [[-19, -50], [-17.6, -51.6], [-18.4, -48.6]].map(([x, z]) =>
  makeFlower(x, z, 1.35, 0xffffff, 0xffd166));

/* ---- hidden creatures: visible + talkable only through the Magic Glasses ---- */
function addHidden(id, name, g, x, z, rotY, dialogueFn) {
  g.position.set(x, terrainHeightAt(x, z), z); g.rotation.y = rotY;
  g.visible = false; scene.add(g);
  hiddenCreatures.push({ id, name, g, baseY: g.position.y, phase: Math.random() * 6.28, dialogue: dialogueFn });
}
[["moon-rabbit-1", "Mina the Moon Rabbit", -24, 27, 0.6],
 ["moon-rabbit-2", "Pell the Moon Rabbit", 21, -47, -0.8],
 ["moon-rabbit-3", "Sora the Moon Rabbit", 145, -86, 1.4]].forEach(([id, nm, x, z, ry]) => {
  const r = makeRabbit(); r.g.scale.setScalar(0.85);
  const crescent = mesh(new THREE.TorusGeometry(0.22, 0.07, 8, 18, Math.PI * 1.45),
    mat(0xfff3b0, { emissive: 0xffd166, emissiveIntensity: 1.6 }), 0, 1.75, 0, false);
  crescent.rotation.z = 0.7; r.g.add(crescent);
  addHidden(id, nm, r.g, x, z, ry, () => [
    { who: nm, text: `Oh! You can SEE me, ${name()}! Most folk walk right past moon rabbits. The glasses remember the hidden kingdom — the part that never stopped visiting, just quietly.` },
    { who: nm, text: "We carry messages between the shy places. Tell the shy places someone is listening again. That's you. That's the whole message.", choices: [
      { label: "I'll tell them 🌙", lines: [{ who: nm, text: "Then the quiet places will glow a little tonight. Moon rabbits notice. We always notice." }] },
      { label: "Stay hidden, stay safe", lines: [{ who: nm, text: "Hidden isn't lonely when someone knows we're here. Come back with the glasses on. We'll be mid-hop, probably." }] },
    ]}]);
});
{ // fox spirit on the east hill
  const g = new THREE.Group();
  const ghost = new THREE.MeshStandardMaterial({ color: 0xffa26b, transparent: true, opacity: 0.82,
    roughness: 0.6, emissive: 0xe2725b, emissiveIntensity: 0.35 });
  const body = mesh(new THREE.SphereGeometry(0.5, 20, 16), ghost, 0, 0.62, 0, false);
  body.scale.set(0.85, 0.85, 1.3); g.add(body);
  const headG = new THREE.Group(); headG.position.set(0, 1.05, 0.62); g.add(headG);
  headG.add(mesh(new THREE.SphereGeometry(0.34, 18, 14), ghost, 0, 0, 0, false));
  const snout = mesh(new THREE.ConeGeometry(0.16, 0.45, 12), ghost, 0, -0.08, 0.42, false);
  snout.rotation.x = Math.PI / 2.1; headG.add(snout);
  [-1, 1].forEach(s => {
    const ear = mesh(new THREE.ConeGeometry(0.13, 0.42, 10), ghost, s * 0.2, 0.42, -0.05, false);
    ear.rotation.z = -s * 0.25; headG.add(ear);
    headG.add(mesh(new THREE.SphereGeometry(0.045, 10, 8),
      mat(0xfff3b0, { emissive: 0xffd166, emissiveIntensity: 1.6 }), s * 0.13, 0.08, 0.3, false));
    g.add(mesh(new THREE.CapsuleGeometry(0.09, 0.42, 6, 10), ghost, s * 0.26, 0.3, 0.42, false));
    g.add(mesh(new THREE.CapsuleGeometry(0.09, 0.42, 6, 10), ghost, s * 0.26, 0.3, -0.45, false));
  });
  const tail = mesh(new THREE.SphereGeometry(0.42, 16, 12), ghost, 0, 0.72, -0.85, false);
  tail.scale.set(0.75, 0.85, 1.5); tail.rotation.x = -0.5; g.add(tail);
  const tip = mesh(new THREE.SphereGeometry(0.26, 14, 10),
    mat(0xffffff, { transparent: true, opacity: 0.9, emissive: 0xfff3b0, emissiveIntensity: 0.7 }), 0, 1.05, -1.3, false);
  g.add(tip);
  addHidden("fox-spirit", "Ember the Fox Spirit", g, 118, -38, -1.1, () => [
    { who: "Ember the Fox Spirit", text: `A reader with seeing-glasses. Careful, ${name()} — half the kingdom lives in the quiet layer, and we've been watching you visit everyone. Approvingly. Foxes approve rarely.` },
    { who: "Ember the Fox Spirit", text: "Spirits follow footsteps. When the paths emptied, we thinned. Walk the wide land, talk to the shy ones, and the quiet layer thickens again.", choices: [
      { label: "I'll keep walking 🦊", lines: [{ who: "Ember the Fox Spirit", text: "Good. I'll leave warm pawprints where the land is kind. You'll feel them through your shoes." }] },
    ]}]);
}
{ // tree spirit in the west grove
  const g = new THREE.Group();
  const wisp = new THREE.MeshStandardMaterial({ color: 0xbfeaff, transparent: true, opacity: 0.75,
    roughness: 0.3, emissive: 0x74c0e8, emissiveIntensity: 0.8 });
  g.add(mesh(new THREE.SphereGeometry(0.42, 20, 16), wisp, 0, 1.7, 0, false));
  const skirt = mesh(new THREE.ConeGeometry(0.45, 1.5, 16, 1, true), wisp, 0, 0.85, 0, false);
  skirt.rotation.x = Math.PI; g.add(skirt);
  [-1, 1].forEach(s => g.add(mesh(new THREE.SphereGeometry(0.05, 10, 8),
    mat(0x263238), s * 0.14, 1.78, 0.38, false)));
  const smile = mesh(new THREE.TorusGeometry(0.1, 0.022, 8, 14, Math.PI), mat(0x4a7a8c), 0, 1.6, 0.4, false);
  smile.rotation.z = Math.PI; g.add(smile);
  for (let i = 0; i < 5; i++) {
    const a = i / 5 * Math.PI * 2;
    g.add(mesh(new THREE.SphereGeometry(0.07, 10, 8),
      mat(0xffe9a8, { emissive: 0xffd166, emissiveIntensity: 1.4 }),
      Math.cos(a) * 0.62, 1.7 + Math.sin(a * 2) * 0.3, Math.sin(a) * 0.62, false));
  }
  addHidden("tree-spirit", "Wisp the Tree Spirit", g, -72, 20, 0.9, () => [
    { who: "Wisp the Tree Spirit", text: `…you see me. Nobody sees me since the paths emptied, ${name()}. Tree spirits follow footsteps, and there were no footsteps. Then yours came over the hill.` },
    { who: "Wisp the Tree Spirit", text: "The west land remembers being walked. Keep walking it, and more of us will dare to glow where you can see.", choices: [
      { label: "I'll walk the west land 🌳", lines: [{ who: "Wisp the Tree Spirit", text: "Then I'll glow a little brighter tonight. For the footsteps. For yours." }] },
    ]}]);
}
function refreshHidden() {
  const vis = hiddenVisible(S.inventory.magicGlasses > 0, S.act2.glassesOn);
  hiddenCreatures.forEach(h => h.g.visible = vis);
  glassesPickup.visible = S.act2.m5 === 3;
}
refreshHidden();

/* ---------------- Dialogue, quests, story pages ---------------- */
const name = () => S.name || "friend";
function addStoryPage(title, text) {
  if (S.storyPages.some(p => p.title === title)) return;
  S.storyPages.push({ title, text }); markDirty();
  toast(`📖 Story Page added: “${title}”`);
}
// lb00013: elegant queued toast — fades in/out, ~4s readable, pointer-events
// none (CSS), never blocks input or dialogue. Quest/item/reward reuse it.
const toastQueue = []; let toastShowing = false;
function toast(msg, ms = 4200) { toastQueue.push({ msg, ms }); pumpToast(); }
function pumpToast() {
  if (toastShowing || !toastQueue.length) return;
  toastShowing = true;
  const { msg, ms } = toastQueue.shift();
  const el = $("toast"); el.innerHTML = msg; el.hidden = false;
  requestAnimationFrame(() => el.classList.add("show"));
  setTimeout(() => {
    el.classList.remove("show");
    setTimeout(() => { el.hidden = true; toastShowing = false; pumpToast(); }, 480);
  }, ms);
}
function questToast(kind, title, objective, reward) {
  const kicker = kind === "complete" ? "✨ Quest complete" : "📜 New quest";
  toast(`<div class="toast-kicker">${kicker}</div><div class="toast-title">${title}</div>` +
    `<div class="toast-body">${objective}${reward ? "<br>" + reward : ""}</div>`, 4200);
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
  if (!window.__seasonInit) { window.__seasonInit = true; currentSeason = seasonAt(S.dayFloat); setTimeout(() => applySeason(false), 0); }
  const hs = $("hudSeason"); if (hs) hs.textContent = currentSeason.icon + " " + currentSeason.name + " · Day " + currentSeason.dayOfSeason;
  $("hudGold").textContent = S.inventory.gold;
  const obj = $("objective"); obj.textContent = "🎯 Next: " + objectiveText(); obj.hidden = !S.started;
  updateCompass();
  const br = $("hudBracelet"); if (br) br.hidden = !S.bracelet;
  const cb = $("createBtn");
  if (cb) cb.hidden = !(S.act4 && (S.act4.seedling || S.act4.kindling));
  const gb = $("glassesBtn");
  if (gb) { gb.hidden = S.inventory.magicGlasses <= 0; gb.classList.toggle("on", !!S.act2.glassesOn); }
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
function noteFishTalk(k) {
  if (S.side.fish[k]) return;
  S.side.fish[k] = true;
  if (S.side.fish.goldie && S.side.fish.mina && !S.side.fishReward) {
    S.side.fishReward = true; S.inventory.gold += 20;
    setTimeout(() => toast("🐠 Side quest done: Small Ears! +20 🪙 gold. The ponds approve of you.", 5200), 900);
  }
  markDirty(); refreshHud();
}
function noteHouseVisit(i) {
  if (!S.side.houses.includes(i)) {
    S.side.houses.push(i);
    if (S.side.houses.length >= 22 && !S.side.housesReward) {
      S.side.housesReward = true; S.inventory.gold += 50;
      setTimeout(() => toast("🏡 Side quest done: Every Door a Welcome! +50 🪙 gold. Every house in the kingdom knows your knock now.", 5600), 900);
    } else if (S.side.houses.length > 1)
      setTimeout(() => toast(`🏡 Houses visited: ${S.side.houses.length}/22 — Every Door a Welcome`, 3200), 900);
    markDirty(); refreshHud();
  }
}
function enterHouseInterior(i) {
  const info = ENTERABLE_HOUSES[i]; if (!info) return;
  noteHouseVisit(i);
  const h = HOUSE_DEFS[i]; if (h && h.door) h.door.open = false;
  player.position.set(info.pad[0], 0, info.pad[1] + 4.2); player.rotation.y = Math.PI; camYaw = 0; placeWickAtShoulder();
  toast(`🏡 ${info.room}. Talk, look around, warm your hands.`, 4200);
  markDirty();
}
function enterInterior() {
  noteHouseVisit(0);
  const h = HOUSE_DEFS[MARIGOLD_HOUSE]; if (h && h.door) h.door.open = false;
  player.position.set(INT.x, 0, INT.z + 4.2); player.rotation.y = Math.PI; camYaw = 0; placeWickAtShoulder();
  if (!S.journey.interiorVisited) {
    S.journey.interiorVisited = true;
    addStoryPage("Elder Marigold's Room",
      "Inside the fairy house: a fire, a quilt, shelves of stories, and Elder Marigold, who remembers when every door in the village was knocked on daily. Visiting is the whole spell, she says.");
  }
  toast("🏡 Elder Marigold's cozy room. Talk, look at the books, warm your hands.", 4200);
  markDirty();
}
function exitHouseInterior(i) {
  const info = ENTERABLE_HOUSES[i]; if (!info) return;
  const it = window.__interiors && window.__interiors[i];
  if (it) it.exitDoor.open = false;
  player.position.set(info.exit[0], info.exitY || 0, info.exit[1]); waterSinkY = info.exitY || 0; player.rotation.y = 0.6; camYaw = 0; placeWickAtShoulder();
  toast("🌤️ Back outside. Visiting is the whole spell.", 2600);
  markDirty();
}
function exitInterior() { exitHouseInterior(0); }
function buyItem(item, price, label) {
  if (!applyBuy(S.inventory, item, price)) {
    toast(`🪙 You need ${price} gold for ${label}. You have ${S.inventory.gold}. Treasure chests and kind deeds help!`, 4200);
    AudioMagic.blip(false); return false;
  }
  AudioMagic.chestJingle();
  sparkleBurst(player.position.x, 2.2, player.position.z, 0xffd166, 50, 1.8);
  toast(`🍰 Bought ${label} for ${price} gold. Check your Bag 🎒`, 3600);
  markDirty(); refreshHud();
  return true;
}
function aureliaDialogue() {
  const who = "Aurelia, the First Unicorn";
  // lb00032 M13: reachable only after M12 (grove gated, Wick waits at gap).
  if (!groveUnlocked(S)) return [
    { who, text: `Not yet, ${name()}. The forest must teach you how to look first — silence, leaning flowers, drifting light. Then Fern will bow, and the gap will open.` },
  ];
  if (S.act3.m13 < 2) {
    if (northRefs.aurelia) northRefs.aurelia.bowT = 2.6; // she bows her head
    const offer = () => [{ who, text: "I have kept this bracelet since the bell first rang. It turns listening into mending — Mend, the oldest spell. It will not do the listening for you. Will you wear it, and promise to listen before you mend?", choices: [
      { label: "I promise to listen 💛", action: () => grantBracelet() },
      { label: "Will it fix everything?", lines: [
        { who, text: "One at a time, brave reader. That is how listening works." },
        { who, text: "No bracelet rings the bell for you, or wakes a whole region with one wave. It mends one small place at a time — a sapling, a lantern, an arch — the way kindness actually works. Small places, mended and remembered, are how a kingdom comes back." },
        { who, text: "Now, brave reader. Will you wear it?", choices: [
          { label: "I promise to listen 💛", action: () => grantBracelet() },
          { label: "One at a time ✨", action: () => grantBracelet() },
        ] },
      ] },
    ] }];
    return [
      { who, text: `…${name()}. You came through the quiet the kind way — walking, listening, earning every mile. I heard your listening long before the trees heard your footsteps. It sounds like rain after a dry summer.` },
      { who, text: "I am Aurelia, the First Unicorn. The first one who ever listened on purpose. Look around you: this grove is whole — pond, crystals, rainbow — because I never left it. Hold that thought, brave reader. It is not entirely a kind one." },
      { who, text: "When the great bell sang, I walked every region of this kingdom. Village, meadows, Hollow, lake, forest — I carried one voice to another, and the song held the magic the way a heartbeat holds a body.", choices: [
        { label: "What happened to the song?", lines: [
          { who, text: "Nobody broke it. That is the truth nobody wants, because a monster would be easier. One by one, everyone stopped visiting. Stopped talking. Stopped noticing. A song with no listeners cannot hold its magic — so the magic thinned, and the forgetting began." },
        ] },
        { label: "Why is the grove still whole?", lines: [
          { who, text: "Because I stayed. My presence kept this one small place remembered — and let everywhere else fade. A kept grove and a forgotten kingdom. Do you see? Even the First Listener stopped listening." },
        ] },
      ] },
      { who, text: "Here is my part, and I will not hide it from you: when the visiting thinned, I withdrew here and trusted the bell to call everyone back. I waited. I listened to the kingdom forget itself, from a safe, whole, beautiful distance. I stayed away too long too." },
      { who, text: "There is no monster to fight, little mystic-to-be. There is only a kingdom to remind. And reminding is slow, kind work: one faded place at a time, mended by someone who first stopped to hear it. You have been doing exactly that, all the long way north." },
      { who, text: "Fern bowed at the gap and would not enter. Wick waited with her — did you notice? The last steps had to be yours alone, so the promise would be yours alone too.", choices: [
        { label: "I'm ready, Aurelia 🦄", lines: offer() },
        { label: "Why me?", lines: [
          { who, text: "Because you knocked on doors. Because you asked flowers and frogs and old mushrooms, and answered when they asked you back. The book did not choose a hero, brave reader. It chose a listener." },
          ...offer(),
        ] },
      ] },
    ];
  }
  if (S.act3.m14 === 1) return [
    { who, text: `I felt each one wake, ${name()}. The sapling remembering green. The lantern breathing light into the trees. The arch blooming pink and gold. Do you understand now what the bracelet really does?` },
    { who, text: "It does nothing alone. It only lends your listening a pair of hands. Mending is just listening with your hands — and you, brave reader, have very kind hands.", choices: [
      { label: "Tell her everything 🦄", action: () => {
          S.act3.m14 = 2; S.aureliaStep = 7;
          S.inventory.gems += 30; S.inventory.gold += 20; S.inventory.honeyCake += 2;
          addStoryPage("Listening With Your Hands",
            "Mending is just listening with your hands. The sapling, the lantern, and the arch woke because someone stopped to hear them first. The kingdom was never broken. It was unheard.");
          sparkleBurst(player.position.x, 2.4, player.position.z, 0xffd166, 110, 2.8);
          AudioMagic.groveSwell(); setTimeout(() => AudioMagic.bell(), 1100);
          setTimeout(() => questToast("complete", "M14 · First Mends",
            "Act IV is open: heart-places in any order. The Kingdom Heart shows in full in your journal.",
            "+30 gems 💎 · +20 gold 🪙 · 2 Honey Cakes 🍰"), 800);
          setTimeout(() => questToast("new", "M15 · Wake the Mother Sunflower",
            "Rainbow Meadows: ask Dai, Zia & Sy to sing the daisy choir, then Mend her awake."), 5600);
          markDirty(); refreshHud(); saveNow();
          return [
            { who, text: "Take these, with my thanks — pieces of lost light, for the road ahead. Act IV is yours now, mystic: every region has a heart-place, and they may be woken in any order. Begin where your heart leans." },
            { who, text: "The Mother Sunflower sleeps in Rainbow Meadows, face turned down, dreaming of morning. The daisy sisters remember her waking tune. Mend plus a choir, brave reader — no rain required, only company." },
          ];
        } },
    ] },
  ];
  if (S.act3.m14 < 2) {
    const left = mendTargets.filter(t => !S.mended.includes(t.id)).map(t => t.name).join(", ");
    return [
      { who, text: `The bracelet suits you, ${name()}. It glows near a place that is ready to be remembered.` },
      { who, text: `Still faded, still waiting on the road home: ${left}. Walk up to each one, listen a moment, then Mend. ${S.mended.length} of 3 are awake again. Then come back and tell me everything.` },
    ];
  }
  return [
    { who, text: `Welcome back to the grove, ${name()}. The koi have been practicing their rainbow. The sapling at the grove's edge asks after you — it is very proud of knowing a mystic.` },
    { who, text: "The bell still waits, and so do the other regions. Mend what you find, listen to everyone, and the song will find its way home — one small place at a time. Come and visit whenever you like. Visiting is the whole spell, after all." },
  ];
}
function grantBracelet() {
  if (!S.bracelet) {
    S.bracelet = true; S.transformed = true; S.mendUnlocked = true;
    S.inventory.bracelet = 1; S.aureliaStep = 5; S.groveFound = true;
    S.act3.m13 = 2; // M13 complete; Wick may rejoin now
    setMysticClothes(); // violet dress, gold sash, cape, circlet, bracelet — visible
    addStoryPage("Half Light, Entirely Kind",
      "She is half light and entirely kind. She said she stayed away too long too. Even the First Listener stopped listening. Then she gave me the bracelet.");
    sparkleBurst(player.position.x, 2.2, player.position.z, 0xc7a6ff, 130, 2.8);
    sparkleBurst(player.position.x, 1.2, player.position.z, 0xffd166, 90, 2.2);
    AudioMagic.transformSwell();
    setTimeout(() => questToast("complete", "M13 · Aurelia",
      "The bracelet is yours. New spell: Mend — walk up to a faded place and mend it.",
      "🔔 Aurelia's Bracelet · ✨ Mend learned · 🧚 Wick rejoins you"), 800);
    markDirty(); refreshHud(); saveNow();
    placeWickAtShoulder(); // Wick waited with Fern; now she rejoins
  }
  return [
    { who: "Aurelia, the First Unicorn", text: "Look at you. The book knew what it was doing when it chose its reader. Deep violet and gold, cape like dusk, circlet like a small moon — a mystic of the Listening Kingdom." },
    { who: "Wicka “Wick”", text: "I WAITED. With Fern. Politely. For AGES. Fern bowed the whole time — and look at you now! A mystic! I knew it. I noticed it first. That's my whole job." },
    { who: "Aurelia, the First Unicorn", text: "Now practice, gently, on the road home. Three faded places wait along the way: a sleepy sapling at this grove's edge, a dark lantern deep in the hidden forest, and a faded flower arch at the forest entrance. Mend all three, then come back and tell me." },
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
  const wakes = { sapling: "leaves uncurl, blossom opens — remembering green",
    lantern: "warm light breathes out into the trees again",
    arch: "flowers open all along the arch, pink and gold" }[target.id] || "it wakes";
  if (S.mended.length >= 3 && S.act3.m14 < 1) {
    S.act3.m14 = 1; S.aureliaStep = 6;
    setTimeout(() => questToast("complete", "M14 · First Mends — all three awake",
      "Sapling, lantern, arch. Return to Aurelia in the grove and tell her."), 700);
  } else {
    toast(`✨ Mend! ${target.name[0].toUpperCase() + target.name.slice(1)} wakes — ${wakes}. (${S.mended.length}/3)`, 4800);
  }
  markDirty(); refreshHud(); saveNow();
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
          S.questStep = 1; markDirty(); refreshHud(); questToast("new", "The Dry Fountain", "Ask Poppy the flower and Old Oak about the fountain.");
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
  if (S.act2.m7 === 1 && !S.act2.whispers.oak) return oakWhisper();
  if (S.act3.m14 >= 2 && S.act4.m18 < 2) {
    if (S.act4.m18 === 0) return [
      { who: "Old Oak", text: `…Mystic. The roots felt the bracelet before they saw you. Then hear a family piece, ${name()}: my grandfather, the Oldest Oak, sleeps standing in the Hidden Forest. He remembers the first bell, and the road that used to run village to grove, walked weekly.` },
      { who: "Old Oak", text: "Walk the old road end to end — tree spirits follow footsteps — and Mend his roots. He will teach you Untangle. Will you wake my grandfather?", choices: [
        { label: "🌳 Wake the Oldest Oak", action: () => { S.act4.m18 = 1; markDirty(); refreshHud();
          setTimeout(() => questToast("new", "M18 · Wake the Oldest Oak", "Hidden Forest: Mend the Oldest Oak's roots."), 650);
          return [{ who: "Old Oak", text: "…Go gently, and walk, don't rush. Grandfather wakes the way forests do: all at once, after long patience." }]; } },
      ]}];
    return [{ who: "Old Oak", text: "…The Hidden Forest, mystic. Grandfather's roots, your Mend, and footsteps for the tree spirits to follow home." }];
  }
  if (S.act4.oldestOak) return [{ who: "Old Oak", text: "…Grandfather is awake. The roots are singing it village to grove. You carry Untangle now — use it gently, the way you woke us." }];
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
  if (S.act2.m7 === 1 && !S.act2.whispers.biscuit) return biscuitWhisper();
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
/* lb00047: aureliaClueDone was called by Luma/Poppy/Oak/Biscuit clue choices
   but never defined (legacy lb00004 arc) — choosing one threw. Record the
   clue, report progress, save. Does not shortcut the earned long road. */
function aureliaClueDone(which) {
  if (!S.aureliaClues || S.aureliaClues[which]) return;
  S.aureliaClues[which] = true;
  const n = Object.values(S.aureliaClues).filter(Boolean).length;
  setTimeout(() => toast(n >= 4
    ? "🦄 All four pieces heard. The way to Aurelia is long — and it starts with listening."
    : `🦄 A piece of the way, heard. (${n}/4 — ask the others too)`), 600);
  markDirty(); refreshHud(); saveNow();
}

/* ---- Talk bubble engine ---- */
let dialogue = null; // {lines, idx, anchor:Vector3, onEnd}
// lb00009: while dialogue/shop/panel/journal is open the world input is
// frozen — no drag-pan/tilt/zoom, no movement keys, no joystick. UI pointer
// events never reach the canvas (see isolation listeners by the controls).
function uiOpen() { return uiBlocksWorld(!!dialogue, !$("panel").hidden); }
function freezeWorldInput() {
  dragging = null;
  for (const k in keys) delete keys[k];
  joy.x = joy.y = 0; joy.id = null;
  try { knob.style.transform = "translate(-50%,-50%)"; } catch {}
}
function startDialogue(lines, anchor, onEnd) {
  freezeWorldInput();
  if (!S.journey.questKnown) lines = lines.map(l => ({ ...l,
    who: scrubName(l.who, false), text: scrubName(l.text, false) }));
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
    $("bubbleHint").textContent = `Press 1–${line.choices.length} to choose · Esc to close`;
    line.choices.forEach((c, i) => {
      const b = document.createElement("button"); b.type = "button"; b.textContent = `${i + 1}. ${c.label}`;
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
    $("bubbleHint").textContent = "Enter ▸ · Esc to close";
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
  freezeWorldInput(); // held keys never lurch her forward on close
  const cb = dialogue?.onEnd; dialogue = null; $("bubble").hidden = true; $("bubbleChoices").innerHTML = "";
  refreshHud(); markDirty(); cb && cb();
}
// lb00010: talk bubble is screen-fixed (CSS bottom-centre), pixel-stable.
// World-anchor projection made it wavy with speaker/camera bob — removed.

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
  // M5: the Owl's Spectacles — lending chain Hoot -> Old Morel -> Captain Froth
  if (S.act2.m5 === 4) return [
    { who, text: "…My spectacles. In your hands. Returned. Reader, do you know how long borrowed things have failed to come back to me? A century of polite losing, ended by one girl who waded into a stream." },
    { who, text: "Keep them. No — listen. They should belong to someone who visits. Magic Glasses, tier one: they show the hidden kingdom — moon rabbits, fox spirits, tree-spirit traces. Press G, or tap the Glasses button, and look at the world twice.", choices: [
      { label: "Thank you, Madame Hoot 👓", action: () => {
          S.act2.m5 = 5; S.inventory.magicGlasses = 1; S.journey.glasses = true; S.act2.glassesOn = true;
          refreshHidden();
          addStoryPage("The Owl's Spectacles",
            "Madame Hoot stopped lending because nobody returned things. Then nobody could borrow. Then nobody came. I returned her spectacles, and she gave them to me: 'They should belong to someone who visits.'");
          setTimeout(() => questToast("complete", "The Owl\u2019s Spectacles", "Magic Glasses are yours — press G or tap Glasses. Hidden creatures are visible now.", "👓 Magic Glasses"), 650);
          AudioMagic.repairSwell(); markDirty(); refreshHud(); saveNow();
          return [{ who, text: "The library is open, the glasses are yours, and knowledge is moving again. That, reader, is a good day's listening." }];
        } },
    ]}];
  if (S.act2.m5 >= 1 && S.act2.m5 <= 3) return [{ who, text: [
    "", "Old Morel, in Mushroom Hollow east across the wide land. He borrowed them last-but-one. Ask him where they wandered next.",
    "Captain Froth, at the stream crossing on the Hollow path. Frogs confess beautifully when asked kindly.",
    "The stream pool at the crossing, where Froth dropped them. Wade in — the water never harms — and look for the gold glint."][S.act2.m5] }];
  if (S.act2.m5 === 0 && S.act2.m3 >= 2) return [
    { who, text: `Hm. ${name()}. I have a confession, and librarians confess in order. I lent my magic spectacles to Old Morel of Mushroom Hollow, who lent them onward, and they never returned. So I stopped lending. Knowledge stopped moving. That is my piece of the fading, and I am ashamed of it.` },
    { who, text: "Will you follow the chain for me? Morel first — east across the wide land, past the stream, in the shaded Hollow. Ask where the spectacles wandered. Borrowed things should come home.", choices: [
      { label: "I'll follow the chain 👓", action: () => { S.act2.m5 = 1; markDirty(); refreshHud(); questToast("new", "The Owl\u2019s Spectacles", "Follow the lending chain: Old Morel in Mushroom Hollow first.");
        return [{ who, text: "East, then. Meadow path to the stream crossing, over the water, into the Hollow. Tell Morel Hoot sent you, and that Hoot is sorry too. Librarians apologize in order as well." }]; } },
      { label: "Who is Old Morel?", lines: [{ who, text: "Elder of Mushroom Hollow. Speaks in recipes, remembers feasts. He borrowed the spectacles to read old menus. Ask him kindly — and answer if he asks you back." }] },
    ]}];
  if (S.act3.m8 === 1 && !S.act3.hoot) return [
    { who, text: `The old road north. I have researched, reader — librarians prepare in order. Three rune-stones mark it. Each hums when the previous was heard: the first in the first forest patch, the second past the north stream in the denser patch, the third… deeper, where hoofprints go silver. You have earned two stones' worth of road. The third is a later lesson.` },
    { who, text: "Between them: Fern the deer, who flees running feet; a stream you may wade; and a clearing of silent chimes. Whisper works on made things that were loved — remember that. I have drawn what I know on your map fragment. Knowledge, moving again.", choices: [
      { label: "Thank you, Madame Hoot 📚", action: () => { S.act3.hoot = true; m8Check();
          return [{ who, text: "Go prepared, return and report. Borrowed courage, like borrowed books, should come back with stories in it." }]; } },
    ]}];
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
  juniperRoom: { gold: 30, gems: 8, honeyCake: 1 }, sorrelRoom: { gold: 30, gems: 8, seeds: 1 },
  bakeryRoom: { gold: 35, gems: 8, honeyCake: 2 }, pellaRoom: { gold: 30, gems: 10, lanternOil: 1 },
  morelRoom: { gold: 35, gems: 10, starlightJar: 1 },
  tansyRoom: { gold: 30, gems: 8, honeyCake: 1 }, gillyRoom: { gold: 30, gems: 10, seeds: 2 },
  fenwickRoom: { gold: 35, gems: 8, starlightJar: 1 }, witchRoom: { gold: 40, gems: 12, dewdrop: 1 },
  briarRoom: { gold: 30, gems: 10, songBubble: 1 }, sableRoom: { gold: 40, gems: 12, lanternOil: 1 },
  vetchRoom: { gold: 35, gems: 12, seeds: 2 }, nettleRoom: { gold: 35, gems: 10, honeyCake: 2 },
  silverShore: { gold: 55, gems: 14 }, hollowEast: { gold: 60, gems: 16, starlightJar: 1 },
  hollowBakery: { gold: 50, gems: 10, honeyCake: 2 }, prismRoom: { gold: 35, gems: 12 }, facetRoom: { gold: 30, gems: 14 }, caveChest: { gold: 60, gems: 20 }, frostRoom: { gold: 35, gems: 12 }, hollyRoom: { gold: 30, gems: 10, honeyCake: 1 }, gardenChest: { gold: 55, gems: 18 }, marinaRoom: { gold: 35, gems: 12 }, coralRoom: { gold: 30, gems: 14 }, shoreChest: { gold: 55, gems: 20 }, skyrootRoom: { gold: 40, gems: 14 }, breezeRoom: { gold: 30, gems: 12, honeyCake: 1 }, canopyChest: { gold: 60, gems: 18 },
  towerWest: { gold: 60, gems: 14, lanternOil: 1 },
  lakeShore: { gold: 45, gems: 12, starlightJar: 1 },
  expanseHill: { gold: 40, gems: 8, honeyCake: 1 },
  fernClearing: { gold: 60, gems: 10 }, northLakeShore: { gold: 45, gems: 12, honeyCake: 1 },
  bellsEast: { gold: 55, gems: 14, lanternOil: 1 }, archWest: { gold: 65, gems: 16 },
  hiddenRuby: { gold: 75, gems: 20 }, hiddenSapphire: { gold: 100, gems: 25 },
};
const CHEST_DEFS = [
  { id: "village", g: chest, lid: chestLid, x: 9.2, z: 12.5, y: 0, reward: { gold: 30, gems: 5 }, opening: false,
    opened: () => S.chestOpened, setOpened: () => { S.chestOpened = true; } },
  ...journeyChests.map(c => ({ id: c.id, g: c.g, lid: c.lid, x: c.x, z: c.z, y: c.y || 0,
    reward: CHEST_REWARDS[c.id] || { gold: 30, gems: 5 }, opening: false,
    opened: () => !!S.journey.chests[c.id], setOpened: () => { S.journey.chests[c.id] = true; } })),
];
function openChest(def) {
  if (def.opened()) { toast("The chest is empty now — but it still sparkles a little. ✨"); return false; }
  def.setOpened();
  const text = applyChestReward(S.inventory, def.reward);
  def.opening = true; AudioMagic.chestJingle();
  sparkleBurst(def.x, (def.y || 0) + 1.4, def.z, 0xffd166, 90, 2.2);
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
    text: "🌲 The Old Road — the long road north",
    extra: "Forest patches, a stream, clearings of bells, and far beyond them a hidden forest that shows itself to listeners. Every mile earned, none skipped." },
  { id: "sign-thick-forest", x: -3.4, z: -136.5, title: "🪧 The Forest Signpost",
    text: "🌲 The Thick Forest →",
    extra: "The path winds deep. Rune-stones, silent birds, and a grove that finds you when you are ready — not before." },
  { id: "sign-tobin-market", x: 12.2, z: 1.5, title: "🪧 Tobin's Market Sign",
    text: "🧺 Tobin's Market",
    extra: "Honey cakes 8 · lantern oil 12 · carrots 5 · seeds 15 · starlight jar 20. Visiting is free and encouraged." },
];

/* ---------------- Interactables ---------------- */
/* Every house, same mechanic: approach -> E Knock / E Open door /
   E Close door. E swings the hinged door with a creak; walk through the
   doorway. Locked / nobody-home answers in a dialogue bubble. */
const MARIGOLD_HOUSE = 0; // enterable once her lanterns quest is done
function swingDoor(entry, open) {
  entry.open = open; AudioMagic.doorCreak();
}
const doorStateFor = (h, i) => h.door.open ? "open"
  : ENTERABLE_HOUSES[i] ? "welcome" : (LOCKED_HOUSES[i] || "locked");
const KNOCK_ANSWERS = [
  null, // Marigold's house: doorDialogue / welcome
  [{ who: "A small voice inside", text: "“Not today, dear — the house is still half-asleep from the fading. But thank you for knocking. Nobody knocks anymore.”" }],
  [{ who: "Nobody home", text: "Knock, knock… silence, and a note pinned by the door: “Gone visiting. Back when the bell sings.” The window glows, but windows are for looking, not entering." }],
  [{ who: "A locked door", text: "Knock, knock… a bolt slides, but doesn't open. “Locked since the visiting stopped. When the lanterns are lit and the market's back, ask again.”" }],
  [{ who: "A small voice inside", text: "“Who's there? …A visitor? Oh my. Come back when the village is awake a little more, dear.”" }],
  [{ who: "Nobody home", text: "Knock, knock… only the garden flowers nod. Whoever lives here is out — visiting, hopefully." }],
];
const knockFor = (h, i) => ({
  id: "house-door-" + i, priority: ENTERABLE_HOUSES[i] ? 1.8 : 0,
  label: () => doorStateFor(h, i) === "welcome"
    ? `🏡 E Open door — ${ENTERABLE_HOUSES[i].owner}'s house (welcome!)`
    : doorPromptLabel(doorStateFor(h, i)),
  pos: () => new THREE.Vector3(h.doorX, (h.y ?? terrainHeightAt(h.x, h.z)) + 1.2, h.doorZ),
  r: ENTERABLE_HOUSES[i] ? 5.2 : 4.2,
  when: () => Math.abs(player.position.y - (h.y ?? terrainHeightAt(h.x, h.z))) < 6,
  act: () => {
    const state = doorStateFor(h, i);
    const anchor = new THREE.Vector3(h.doorX, terrainHeightAt(h.x, h.z) + 2.6, h.doorZ);
    if (state === "open") { swingDoor(h.door, false); toast("🚪 Door closed, gently.", 2200); return; }
    if (state === "welcome") {
      swingDoor(h.door, true);
      toast(`🚪 ${ENTERABLE_HOUSES[i].owner}'s door swings open. Walk through the doorway 🏡`, 3600);
      return;
    }
    AudioMagic.knock();
    if (state === "nobody")
      startDialogue([{ who: "🌙 Nobody home", text: "Knock, knock… silence, and a note pinned by the door: “Gone visiting. Back when the bell sings.” The windows are dim — nobody is home. Lit lantern + welcome mat means come in." }], anchor);
    else
      startDialogue([{ who: "🔒 A locked door", text: "Knock, knock… a bolt slides, but doesn't open. “Locked since the visiting stopped, dear.” The windows are dim. Houses with a lit door lantern and a welcome mat are open to you." }], anchor);
  },
});
const interactables = [...HOUSE_DEFS.map(knockFor),
  { id: "fairy", label: () => "💬 Talk to Luma the Fairy", pos: () => fairy.g.position, r: 3.4,
    act: () => { const first = !S.talked.fairy; S.talked.fairy = true;
      startDialogue(fairyDialogue(), fairy.g.position.clone().add(new THREE.Vector3(0, 1.1, 0))); } },
  { id: "poppy", label: () => "💬 Talk to Poppy the Flower", pos: () => new THREE.Vector3(-5.2, 1.6, 6.8), r: 3.2,
    act: () => { startDialogue(poppyDialogue(), new THREE.Vector3(-5.2, 3.1, 6.8), () => { if (S.act2.m4 === 1 && !S.act2.invites.poppy) { S.act2.invites.poppy = true; toast("🌸 Poppy accepts the escort to market! (" + Object.keys(S.act2.invites).length + "/4 invited)"); inviteCheck(); } }); S.talked.poppy = true; poppyOpen = 1; } },
  { id: "oak", label: () => "💬 Talk to Old Oak", pos: () => new THREE.Vector3(-9.6, 2, -2.6), r: 4.2,
    act: () => { startDialogue(oakDialogue(), new THREE.Vector3(-9.8, 4.6, -2.7), () => { if (S.act2.m4 === 1 && !S.act2.invites.oak) { S.act2.invites.oak = true; toast("🌳 Old Oak rumbles yes to the market! (" + Object.keys(S.act2.invites).length + "/4 invited)"); inviteCheck(); } }); S.talked.oak = true; } },
  { id: "rabbit", label: () => "💬 Talk to Biscuit the Rabbit", pos: () => rabbit.g.position, r: 3.0,
    act: () => { startDialogue(rabbitDialogue(), rabbit.g.position.clone().add(new THREE.Vector3(0, 1.7, 0)), () => { if (S.act2.m4 === 1 && !S.act2.invites.biscuit) { S.act2.invites.biscuit = true; toast("🐰 Biscuit accepts — carrot stall promised! (" + Object.keys(S.act2.invites).length + "/4 invited)"); inviteCheck(); } }); S.talked.rabbit = true; } },
  ...CHEST_DEFS.map(def => ({
    id: "chest-" + def.id, chestDef: def,
    label: () => def.opened() ? "✨ Chest (empty, but pretty)" : "🎁 Open chest",
    pos: () => new THREE.Vector3(def.x, (def.y || 0) + 0.8, def.z), r: 3.6,
    act: () => openChest(def),
  })),
  ...CREATURE_TALK.map(c => ({
    id: "talk-" + c.id, label: () => "💬 Talk to " + c.name, pos: c.pos, r: c.r,
    act: () => startDialogue(c.dialogue(), c.pos().clone().add(new THREE.Vector3(0, 1.0, 0))),
  })),
  ...PICKUP_DEFS.flatMap(def => def.list.map(pick => ({
    id: "pickup-" + def.kind + pick.i, label: () => def.label,
    pos: () => new THREE.Vector3(pick.x, 1.0, pick.z), r: 3.6, priority: 2.2,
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
        S.questStep = 4; S.fountainRepaired = true; S.act2.wickJoined = true; placeWickAtShoulder(); setTimeout(() => { if (!dialogue) startDialogue(wickJoinDialogue(), wick.g.position.clone().add(new THREE.Vector3(0,1,0))); }, 1600); if (!S.aureliaStep) S.aureliaStep = 1; S.inventory.moonpetal = Math.max(0, S.inventory.moonpetal - 3);
        S.inventory.gems += 25; S.inventory.starlightJar += 1; S.inventory.honeyCake += 3;
        setFountainRepaired(true); refreshPetals();
        addStoryPage("The Fountain Sings", "Three moonpetals, gathered where love still lingered, woke the fountain. Listening first, mending second — it works.");
        setTimeout(() => questToast("complete", "The Dry Fountain", "The fountain is singing again.", "+25 gems 💎 · Starlight Jar 🏺 · 3 Honey Cakes 🍰"), 700);
        markDirty(); refreshHud();
      } else if (S.fountainRepaired) {
        AudioMagic.bell(); sparkleBurst(0, 3.2, 0, 0xbfeaff, 40, 1.6);
        toast("🎶 The fountain hums the old song. Luma is dancing somewhere nearby.");
      } else {
        toast(S.questStep === 0 ? "Grey, dry, and silent. Luma by the lantern looks worried…" :
          "Still dry and grey. " + objectiveText());
      }
    } },
  ...mendTargets.map(t => ({
    id: "mend-" + t.id,
    label: () => S.mended.includes(t.id) ? `✨ ${t.name[0].toUpperCase() + t.name.slice(1)} (awake)`
      : S.mendUnlocked ? `✨ Mend ${t.name}` : `🌫️ Look at ${t.name}`,
    pos: () => new THREE.Vector3(t.x, t.y, t.z), r: t.r,
    act: () => mendPlace(t),
  })),
];

/* ---- Act II (lb00005, bible M3/M4 + Wick 12.7) ---- */
const marigold = makeFairy({ dress: 0xe2725b, hair: 0xe8e8f0, glasses: true, teacup: true, scale: 1.3 }); marigold.g.position.set(-3.2, 2.0, 14.5); scene.add(marigold.g);
const tobin = mabel; // partial-build stall fairy is Tobin the market fairy (bible 4.1)
const wick = makeFairy(); wick.g.scale.setScalar(0.5); // lb00015 Tinkerbell size (~1/3 heroine) wick.g.position.set(2, 2.6, 12); scene.add(wick.g);
{ // lb00010/15: tiny but unmissable — lantern, halo, label counter-scaled up
  const lamp = new THREE.Group(); lamp.position.set(0.55, -0.25, 0.25); lamp.scale.setScalar(1.7); wick.g.add(lamp);
  lamp.add(mesh(new THREE.ConeGeometry(0.2, 0.18, 10), mat(0x4a7a8c), 0, 0.22, 0, false));
  const bulb = mesh(new THREE.SphereGeometry(0.17, 14, 10),
    mat(0xffe6a3, { emissive: 0xffc65c, emissiveIntensity: 2.4 }), 0, 0, 0, false);
  bulb.scale.y = 1.25; lamp.add(bulb);
  lamp.add(mesh(new THREE.CylinderGeometry(0.15, 0.11, 0.07, 10), mat(0x4a7a8c), 0, -0.2, 0, false));
  const halo = mesh(new THREE.SphereGeometry(1.7, 18, 12),
    new THREE.MeshBasicMaterial({ color: 0xffd98a, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false }),
    0, 0.1, 0, false);
  halo.renderOrder = 20; wick.g.add(halo);
  const wickLight = new THREE.PointLight(0xffc98a, 9, 9, 1.7); wickLight.position.set(0, 0.3, 0); wick.g.add(wickLight);
  const cv = document.createElement("canvas"); cv.width = 256; cv.height = 96;
  const cx2 = cv.getContext("2d");
  cx2.font = "bold 52px system-ui, sans-serif"; cx2.textAlign = "center";
  cx2.lineWidth = 10; cx2.strokeStyle = "rgba(60,35,90,0.85)";
  cx2.strokeText("Wick", 128, 62); cx2.fillStyle = "#fff3c9"; cx2.fillText("Wick", 128, 62);
  const label = new THREE.Sprite(new THREE.SpriteMaterial({
    map: new THREE.CanvasTexture(cv), transparent: true, depthTest: false }));
  label.scale.set(3.4, 1.27, 1); label.position.y = 1.9; label.renderOrder = 30;
  wick.g.add(label);
  wick.g.traverse(o => { o.frustumCulled = false; }); // lb00021 never culled away
}
function placeWickAtShoulder() { // lb00021: join/reload/interior — beside her, now
  const a = wickAnchor(player.position.x, player.position.z, player.rotation.y);
  wick.g.position.set(a.x, player.position.y + 2.15, a.z);
  wick.g.visible = S.act2.wickJoined && !openingActive;
}
const wren = makeFairy(); wren.g.scale.setScalar(0.68); wren.g.position.set(-16, 1.8, 12); scene.add(wren.g);
const willa = makeFairy(); willa.g.scale.setScalar(0.68); willa.g.position.set(17, 1.8, -14); scene.add(willa.g);
makeHouse(-22, 18, 2.26, 0xfff6e0, 0x7a6fc9); // Briar, fifth cottage (index 10)
if (window.__decorateHouseDoor) window.__decorateHouseDoor(10); // lb00019: built after decorate pass
interactables.push(knockFor(HOUSE_DEFS[HOUSE_DEFS.length - 1], HOUSE_DEFS.length - 1));
if (window.__decorateHouseDoor) window.__decorateHouseDoor(HOUSE_DEFS.length - 1);
/* lb00022 Silverhoof Hollow: root-burrow houses (indices 11-13) — turf
   dome roofs, antler ridges, round doors/windows, gardens. Tracker folk:
   quiet, read trails, speak in signs. Distinct from cottages/mushrooms. */
{
  const burrow = (x, z, rotY, wall, roof) => {
    const def = { kind: "burrow", x, z, rotY, r: 2.6, front: 2.3,
      doorX: x + Math.sin(rotY) * 3.2, doorZ: z + Math.cos(rotY) * 3.2, windowMats: [] };
    HOUSE_DEFS.push(def);
    const g = new THREE.Group(); g.position.set(x, terrainHeightAt(x, z), z); g.rotation.y = rotY; scene.add(g);
    const walls = mesh(new THREE.CylinderGeometry(2.05, 2.45, 2.5, 14), mat(wall), 0, 1.25, 0, true, true);
    g.add(walls);
    const dome = mesh(new THREE.SphereGeometry(2.85, 20, 14, 0, Math.PI * 2, 0, Math.PI / 2), mat(roof), 0, 2.35, 0);
    dome.scale.y = 0.78; g.add(dome); // turf dome
    for (let k = 0; k < 7; k++) { // grass tufts on the roof
      const a = k / 7 * Math.PI * 2;
      g.add(mesh(new THREE.ConeGeometry(0.22, 0.7, 6), mat(0x57b86b), Math.cos(a) * 1.7, 3.9, Math.sin(a) * 1.7, false));
    }
    [-1, 1].forEach(sd => { // antler ridge
      const ant = new THREE.Group(); ant.position.set(sd * 0.5, 4.45, 0); ant.rotation.z = sd * -0.5; g.add(ant);
      ant.add(mesh(new THREE.CylinderGeometry(0.07, 0.11, 1.7, 8), mat(0xe8dcc0), 0, 0.85, 0));
      [0.6, 1.1].forEach(h => {
        const tine = mesh(new THREE.CylinderGeometry(0.04, 0.06, 0.75, 7), mat(0xe8dcc0), sd * 0.3, h, 0);
        tine.rotation.z = sd * -0.8; ant.add(tine);
      });
    });
    const chim = mesh(new THREE.CylinderGeometry(0.22, 0.3, 1.3, 9), mat(0xb8a49a), 1.5, 3.9, -0.7);
    chim.rotation.z = -0.16; g.add(chim);
    for (let k = 0; k < 2; k++)
      g.add(mesh(new THREE.SphereGeometry(0.3 + k * 0.15, 12, 10),
        mat(0xffffff, { transparent: true, opacity: 0.55 - k * 0.15 }), 1.75 + k * 0.4, 4.9 + k * 0.6, -0.7, false));
    // root arch over the door
    [-1, 1].forEach(sd => {
      const root = mesh(new THREE.CylinderGeometry(0.14, 0.22, 2.9, 8), mat(0x6b4a36), sd * 0.95, 1.35, 2.25);
      root.rotation.z = sd * 0.32; g.add(root);
    });
    const door = new THREE.Group(); door.position.set(-0.58, 0, 2.28); g.add(door);
    const panel = mesh(new THREE.CylinderGeometry(0.58, 0.58, 1.85, 16), mat(0x7d5a40), 0.58, 0.93, 0);
    panel.scale.z = 0.3; door.add(panel);
    const top = mesh(new THREE.SphereGeometry(0.58, 16, 12), mat(0x7d5a40), 0.58, 1.85, 0);
    top.scale.set(1, 0.85, 0.3); door.add(top);
    door.add(mesh(new THREE.SphereGeometry(0.09, 10, 8), mat(0xf2c14e), 0.95, 0.95, 0.2));
    const doorway = mesh(new THREE.CylinderGeometry(0.56, 0.56, 1.9, 16), mat(0x2e2118), 0, 0.95, 2.24, false);
    doorway.scale.z = 0.28; g.add(doorway);
    const doorEntry = { pivot: door, open: false, swing: 0, house: def };
    def.door = doorEntry; DOORS.push(doorEntry);
    [[-1.5, 1.75, 1.75, -0.72], [1.5, 1.75, 1.75, 0.72], [0, 3.15, 1.95, 0], [0, 1.75, -2.3, Math.PI]].forEach(([px, py, pz, ry]) => {
      const win = new THREE.Group(); win.position.set(px, py, pz); win.rotation.y = ry; g.add(win);
      win.add(mesh(new THREE.TorusGeometry(0.46, 0.1, 10, 22), mat(0x7d5a40)));
      const glassM = mat(0xffe6a3, { emissive: 0xffc65c, emissiveIntensity: 1.5 });
      def.windowMats.push(glassM);
      win.add(mesh(new THREE.CircleGeometry(0.46, 22), glassM, 0, 0, 0.01, false));
    });
    houseGarden(g, 3.3);
    def.audit = { door: true, windows: 4, garden: true };
    def.g = g;
    addCollider(x, z, 2.6, (px, pz) => doorWallBlocks(def, px, pz, def.door.open));
    return def;
  };
  burrow(20, -656, 0.7, 0xf3ead9, 0x4a9c8c);   // Sable (11)
  burrow(48, -658, -0.75, 0xe8f4e0, 0x35794e); // Grandmother Vetch (12)
  burrow(34, -680, 3.1, 0xfff3d6, 0x63a86b);   // Nettle (13), door faces hollow centre
  [11, 12, 13].forEach(i => {
    interactables.push(knockFor(HOUSE_DEFS[i], i));
    if (window.__decorateHouseDoor) window.__decorateHouseDoor(i);
  });
  makeLantern(34, -662, true); makeLantern(27, -670, true); makeLantern(42, -670, true);
  // tracker folk outside: Sable + Nettle (talkable, Heartglow orbs join idle)
  const sable = makeFairy(); sable.g.scale.setScalar(1.05);
  sable.g.position.set(28, terrainHeightAt(28, -660) + 1.7, -660); scene.add(sable.g);
  denizenIdle.push({ g: sable.g, baseY: sable.g.position.y, phase: 2.2, hover: 1.7 });
  addCollider(28, -660, 0.7);
  const nettle = makeFairy(); nettle.g.scale.setScalar(0.72);
  nettle.g.position.set(40, terrainHeightAt(40, -666) + 1.5, -666); scene.add(nettle.g);
  denizenIdle.push({ g: nettle.g, baseY: nettle.g.position.y, phase: 4.1, hover: 1.5 });
  addCollider(40, -666, 0.6);
/* lb00035 Crystal Cave cottages (indices 14-15): crystal-spired cottages,
   gem gardens — distinct architecture, owned + enterable like every house. */
{
  const crystalCottage = (x, z, rotY, wall, roof) => {
    const before = HOUSE_DEFS.length;
    makeHouse(x, z, rotY, wall, roof);
    const def = HOUSE_DEFS[before];
    const spireCols = [0x9be7ff, 0xc77dff, 0xff8fa3];
    for (let i = 0; i < 5; i++) {
      const a = i / 5 * Math.PI * 2 + 0.4;
      const sp = mesh(new THREE.ConeGeometry(0.34, 1.9 + (i % 3) * 0.6, 6),
        mat(spireCols[i % 3], { emissive: spireCols[i % 3], emissiveIntensity: 0.55 }),
        Math.cos(a) * 3.4, 1.1, Math.sin(a) * 3.4, false);
      sp.rotation.z = Math.cos(a) * 0.18; def.g.add(sp);
    }
    interactables.push(knockFor(def, before));
    if (window.__decorateHouseDoor) window.__decorateHouseDoor(before);
    return def;
  };
  crystalCottage(-262, -178, 0.85, 0xe8f4ff, 0x74c0e8); // Prism (14)
  crystalCottage(-318, -182, -0.7, 0xf3e8ff, 0xc77dff); // Facet (15)
  makeLantern(-278, -190, true); makeLantern(-300, -194, true);
  const prism = makeFairy(); prism.g.scale.setScalar(1.0);
  prism.g.position.set(-268, terrainHeightAt(-268, -186) + 1.7, -186); scene.add(prism.g);
  denizenIdle.push({ g: prism.g, baseY: prism.g.position.y, phase: 1.3, hover: 1.7 });
  addCollider(-268, -186, 0.7);
  const facet = makeFairy(); facet.g.scale.setScalar(0.78);
  facet.g.position.set(-310, terrainHeightAt(-310, -190) + 1.5, -190); scene.add(facet.g);
  denizenIdle.push({ g: facet.g, baseY: facet.g.position.y, phase: 3.4, hover: 1.5 });
  addCollider(-310, -190, 0.6);
  // lb00036 ice cottages (indices 16-17)
  const iceCottage = (x, z, rotY, wall, roof) => {
    const before = HOUSE_DEFS.length;
    makeHouse(x, z, rotY, wall, roof);
    const def = HOUSE_DEFS[before];
    for (let i = 0; i < 7; i++) { // icicles along the eaves
      const ic = mesh(new THREE.ConeGeometry(0.13, 0.9 + (i % 3) * 0.35, 7),
        mat(0xbfe6ff, { transparent: true, opacity: 0.9, emissive: 0x74c0e8, emissiveIntensity: 0.35 }),
        -2.6 + i * 0.87, 3.35, 2.55, false);
      ic.rotation.x = Math.PI; def.g.add(ic);
    }
    const snowCap = mesh(new THREE.BoxGeometry(4.4, 0.35, 5.2), mat(0xffffff), 0, 6.05, 0, false);
    def.g.add(snowCap);
    interactables.push(knockFor(def, before));
    if (window.__decorateHouseDoor) window.__decorateHouseDoor(before);
    return def;
  };
  iceCottage(-270, -410, 0.6, 0xeaf7ff, 0x74c0e8); // Gardener Frost (16)
  iceCottage(-302, -410, -0.55, 0xfff6f0, 0xe63946); // Holly (17)
  makeLantern(-286, -404, true);
  const frost = makeFairy(); frost.g.scale.setScalar(1.1);
  frost.g.position.set(-278, terrainHeightAt(-278, -420) + 1.8, -420); scene.add(frost.g);
  denizenIdle.push({ g: frost.g, baseY: frost.g.position.y, phase: 0.7, hover: 1.8 });
  addCollider(-278, -420, 0.7);
  const holly = makeFairy(); holly.g.scale.setScalar(0.8);
  holly.g.position.set(-294, terrainHeightAt(-294, -418) + 1.5, -418); scene.add(holly.g);
  denizenIdle.push({ g: holly.g, baseY: holly.g.position.y, phase: 2.9, hover: 1.5 });
  addCollider(-294, -418, 0.6);
  interactables.push(
    { id: "gardener-frost", label: () => "💬 Talk to Gardener Frost",
      pos: () => frost.g.position.clone().add(new THREE.Vector3(0, 1.3, 0)), r: 3.8,
      act: () => {
        if (S.act4.frozenGarden) { startDialogue([
          { who: "Gardener Frost", text: `Smell that, ${name()}? Wet earth and ice flowers blooming. Kindling is yours now — make something small and alive, and name it kindly. Gardens remember their makers.` },
        ], frost.g.position.clone().add(new THREE.Vector3(0, 2.6, 0))); return; }
        if (S.act3.m14 >= 2 && S.act4.m20 === 0) { startDialogue([
          { who: "Gardener Frost", text: `A mystic, in my frozen garden. I'm Gardener Frost. This garden froze mid-bloom the year the visiting stopped — not cursed, ${name()}, just unvisited. Gardens freeze from the outside in.` },
          { who: "Gardener Frost", text: "The sundial heart sleeps. I teach you Sunbeam: gentle sun, never a blaze. Mend the sundial and the melt comes slow and kind. Will you?", choices: [
            { label: "❄️ Melt the Frozen Garden", action: () => { S.act4.m20 = 1; S.act4.sunbeam = true; markDirty(); refreshHud();
              setTimeout(() => questToast("new", "M20 · Melt the Frozen Garden", "Mend the sundial heart. Sunbeam learned.", "Sunbeam ☀️"), 650);
              return [{ who: "Gardener Frost", text: "Sunbeam is yours. The sundial, centre of the garden. Slow and kind, mystic — ice flowers crack if hurried, like everyone." }]; } },
          ]}], frost.g.position.clone().add(new THREE.Vector3(0, 2.6, 0))); return; }
        startDialogue([{ who: "Gardener Frost", text: S.act4.m20 === 1
          ? "The sundial, centre of the garden. Sunbeam gentle, Mend kind. Holly has cocoa after."
          : `Gardener Frost, keeper of a garden asleep in ice. Knock on my cottage, warm up, ${name()}. This heart wakes later in the story.` }],
          frost.g.position.clone().add(new THREE.Vector3(0, 2.6, 0)));
      } },
    { id: "holly", label: () => "💬 Talk to Holly the Snow-Keeper",
      pos: () => holly.g.position.clone().add(new THREE.Vector3(0, 1.0, 0)), r: 3.6,
      act: () => startDialogue([
        { who: "Holly the Snow-Keeper", text: `Holly! Snow-keeper, cocoa-warmer, icicle-listener. Knock on my cottage any time, ${name()} — cold houses need warm guests.` },
        { who: "Holly the Snow-Keeper", text: S.act4.frozenGarden
          ? "The garden MELTED and bloomed and the pond ripples! I cried into the cocoa. Happy tears. Extra marshmallow tears."
          : "Gardener Frost knows the melt. Gentle sun, sundial heart, no hurrying the ice flowers. I'll keep the cocoa warm.", choices: [
          { label: "☕ Cocoa?", lines: [{ who: "Holly the Snow-Keeper", text: "Always cocoa. That's the whole snow-keeper philosophy. Come inside my cottage and I'll prove it." }] },
        ]}], holly.g.position.clone().add(new THREE.Vector3(0, 2.2, 0))) },
  );
  // lb00037 shell cottages (indices 18-19)
  const shellCottage = (x, z, rotY, wall, roof) => {
    const before = HOUSE_DEFS.length;
    makeHouse(x, z, rotY, wall, roof);
    const def = HOUSE_DEFS[before];
    const shellTop = mesh(new THREE.SphereGeometry(2.2, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2),
      mat(0xffe6ec, { emissive: 0xffb8c9, emissiveIntensity: 0.35 }), 0, 5.6, 0, false);
    shellTop.scale.set(1.25, 0.62, 1.1); def.g.add(shellTop);
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * Math.PI * 2;
      const sh = mesh(new THREE.SphereGeometry(0.4, 10, 8),
        mat([0xffe6ec, 0xfff3d6, 0xffd6c9][i % 3]),
        Math.cos(a) * 3.5, 0.35, Math.sin(a) * 3.5, false);
      sh.scale.y = 0.5; def.g.add(sh);
    }
    interactables.push(knockFor(def, before));
    if (window.__decorateHouseDoor) window.__decorateHouseDoor(before);
    return def;
  };
  shellCottage(266, 28, 2.6, 0xe0f7fa, 0x2a9d8f); // Marina (18)
  shellCottage(322, 28, -2.6, 0xfff0f3, 0xff8fa3); // Coral (19)
  makeLantern(292, 20, true);
  const marina = makeFairy(); marina.g.scale.setScalar(1.05);
  marina.g.position.set(276, terrainHeightAt(276, 34) + 1.7, 34); scene.add(marina.g);
  denizenIdle.push({ g: marina.g, baseY: marina.g.position.y, phase: 4.4, hover: 1.7 });
  addCollider(276, 34, 0.7);
  const coral = makeFairy(); coral.g.scale.setScalar(0.8);
  coral.g.position.set(310, terrainHeightAt(310, 34) + 1.5, 34); scene.add(coral.g);
  denizenIdle.push({ g: coral.g, baseY: coral.g.position.y, phase: 5.6, hover: 1.5 });
  addCollider(310, 34, 0.6);
  interactables.push(
    { id: "marina", label: () => "💬 Talk to Marina the Tide-Keeper",
      pos: () => marina.g.position.clone().add(new THREE.Vector3(0, 1.2, 0)), r: 3.6,
      act: () => startDialogue([
        { who: "Marina the Tide-Keeper", text: `A visitor on the twilight shore! Marina, tide-keeper. Twilight stays here, ${name()} — the Moon Lady keeps it, so the fallen stars have company.` },
        { who: "Marina the Tide-Keeper", text: S.act4.starsReturned
          ? "The sky is FULL again. Tides sing, shells gossip happily, and the Moon Lady smiles like a harbour light."
          : "Five star-shards fell in the sand when the bell stopped. Find them glowing, bring them to the Moon Lady. Knock on my shell cottage any time.", choices: [
          { label: "🌙 The Moon Lady?", lines: [{ who: "Marina the Tide-Keeper", text: "Tall, silver, kind as low tide. She keeps the twilight and waits for someone to return what fell. That's you, I think." }] },
        ]}], marina.g.position.clone().add(new THREE.Vector3(0, 2.4, 0))) },
    { id: "coral", label: () => "💬 Talk to Coral the Shell-Collector",
      pos: () => coral.g.position.clone().add(new THREE.Vector3(0, 1.0, 0)), r: 3.6,
      act: () => startDialogue([
        { who: "Coral the Shell-Collector", text: `Coral! I collect shells that remember songs. Knock on my cottage, ${name()} — nobody knocks on this shore, and it's my favourite sound after the tide.` },
        { who: "Coral the Shell-Collector", text: S.act4.starsReturned
          ? "STARS. Back. All of them. My shells are singing harmonies they forgot they knew."
          : "Star-shards hum if you hold them right. Five in the sand, glowing gold. The Moon Lady will know what to do.", choices: [
          { label: "🐚 Shells remember songs?", lines: [{ who: "Coral the Shell-Collector", text: "Hold one to your ear. That's not the sea, that's the kingdom remembering. Everything here is listening practice." }] },
        ]}], coral.g.position.clone().add(new THREE.Vector3(0, 2.2, 0))) },
  );
  // lb00038 canopy stilt cottages (indices 20-21)
  const canopyCottage = (x, z, rotY, wall, roof) => {
    const before = HOUSE_DEFS.length;
    makeHouse(x, z, rotY, wall, roof);
    const def = HOUSE_DEFS[before];
    [[-2.5, -2.1], [2.5, -2.1], [-2.5, 2.1], [2.5, 2.1]].forEach(([px, pz]) => {
      const stilt = mesh(new THREE.CylinderGeometry(0.2, 0.28, 2.6, 8), mat(0x6b4a36), px, -0.6, pz);
      def.g.add(stilt);
    });
    const leafRoof = mesh(new THREE.SphereGeometry(3.4, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2),
      mat(0x57b86b, { emissive: 0x2e7d4f, emissiveIntensity: 0.25 }), 0, 5.7, 0, false);
    leafRoof.scale.set(1.15, 0.55, 1); def.g.add(leafRoof);
    interactables.push(knockFor(def, before));
    if (window.__decorateHouseDoor) window.__decorateHouseDoor(before);
    return def;
  };
  { // lb00049: houses up in the canopy, on the platforms
    const sky = canopyCottage(276, -277, 2.7, 0xf3ead9, 0x57b86b); // Elder Skyroot (20)
    sky.g.position.y = CANOPY_Y; sky.y = CANOPY_Y;
    const br = canopyCottage(324, -277, -2.7, 0xfff8e0, 0xffd166); // Breeze (21)
    br.g.position.y = CANOPY_Y; br.y = CANOPY_Y;
    ENTERABLE_HOUSES[20].exit = [282, -272]; ENTERABLE_HOUSES[20].exitY = CANOPY_Y;
    ENTERABLE_HOUSES[21].exit = [318, -272]; ENTERABLE_HOUSES[21].exitY = CANOPY_Y;
  }
  makeLantern(300, -240, true);
  const skyroot = makeFairy(); skyroot.g.scale.setScalar(1.15);
  skyroot.g.position.set(284, CANOPY_Y + 1.9, -270); scene.add(skyroot.g);
  denizenIdle.push({ g: skyroot.g, baseY: skyroot.g.position.y, phase: 0.4, hover: 1.9 });
  addCollider(294, -254, 0.7);
  const breeze = makeFairy(); breeze.g.scale.setScalar(0.82);
  breeze.g.position.set(316, CANOPY_Y + 1.6, -270); scene.add(breeze.g);
  denizenIdle.push({ g: breeze.g, baseY: breeze.g.position.y, phase: 3.8, hover: 1.6 });
  addCollider(308, -252, 0.6);
  interactables.push(
    { id: "skyroot", label: () => "💬 Talk to Elder Skyroot",
      pos: () => skyroot.g.position.clone().add(new THREE.Vector3(0, 1.4, 0)), r: 3.8,
      act: () => {
        if (S.act4.canopyLanterns) { startDialogue([
          { who: "Elder Skyroot", text: `Look up, ${name()}. Every lantern, every branch, together. Lift is yours, and Breeze's leaf-glider too. The canopy remembers its rule — and now its reason.` },
        ], skyroot.g.position.clone().add(new THREE.Vector3(0, 2.8, 0))); return; }
        if (S.act3.m14 >= 2 && S.act4.m22 === 0) { startDialogue([
          { who: "Elder Skyroot", text: `A mystic, under the great trees. Elder Skyroot, ${name()}. Our canopy lanterns relight together or not at all — that was the rule, so nobody lit theirs alone, so nobody lit theirs at all. A rule can starve a village kindly.` },
          { who: "Elder Skyroot", text: "The lantern-heart at my tree's roots holds the first light. Mend it, and every branch answers. Will you?", choices: [
            { label: "🏮 Relight the canopy lanterns", action: () => { S.act4.m22 = 1; markDirty(); refreshHud();
              setTimeout(() => questToast("new", "M22 · Relight the Canopy Lanterns",
                "Mend the lantern-heart at Elder Skyroot's tree."), 650);
              return [{ who: "Elder Skyroot", text: "The heart lantern, at the roots. Together, mystic — that's the whole spell, and it always was." }]; } },
          ]}], skyroot.g.position.clone().add(new THREE.Vector3(0, 2.8, 0))); return; }
        startDialogue([{ who: "Elder Skyroot", text: S.act4.m22 === 1
          ? "The lantern-heart, at my tree's roots. Mend it, and watch the branches answer together."
          : `Elder Skyroot, of the canopy. Knock on my canopy house, up in the branches, drink leaf tea, ${name()}. This heart wakes later in the story.` }],
          skyroot.g.position.clone().add(new THREE.Vector3(0, 2.8, 0)));
      } },
    { id: "breeze", label: () => "💬 Talk to Breeze the Lantern-Keeper",
      pos: () => breeze.g.position.clone().add(new THREE.Vector3(0, 1.0, 0)), r: 3.6,
      act: () => startDialogue([
        { who: "Breeze the Lantern-Keeper", text: `Breeze! Lantern-keeper, rope-bridge runner, leaf-glider enthusiast. Knock on my cottage, ${name()} — it's the one with the glider by the door.` },
        { who: "Breeze the Lantern-Keeper", text: S.act4.canopyLanterns
          ? "EVERY LANTERN. LIT. TOGETHER. I ran all four bridges twice. The leaf-glider is yours — glide kindly, land softly."
          : "Elder Skyroot knows the first light. Mend the lantern-heart and I will personally scream with joy on every bridge.", choices: [
          { label: "🍃 Leaf-glider?", lines: [{ who: "Breeze the Lantern-Keeper", text: "A leaf big as a sail, light as a promise. When the lanterns relight, it's yours. Canopy rules: gifts follow light." }] },
        ]}], breeze.g.position.clone().add(new THREE.Vector3(0, 2.2, 0))) },
  );
  interactables.push(
    { id: "prism", label: () => "💬 Talk to Prism the Crystal-Tuner",
      pos: () => prism.g.position.clone().add(new THREE.Vector3(0, 1.2, 0)), r: 3.6,
      act: () => startDialogue([
        { who: "Prism the Crystal-Tuner", text: `A visitor, all the way west! I'm Prism. I tune the cave crystals — each one a note, all of them dim since the bell stopped tuning them. Knock on my cottage any time, ${name()}.` },
        { who: "Prism the Crystal-Tuner", text: S.act4.heartCrystal
          ? "Hear them? Bright again, every note. Ember hums along now. Visiting did that. You did that."
          : "Ember sleeps cold in the cave. Dragons sleep when nobody tells them stories — stories are dragon firewood. Tell her one from your journal, then Mend the heart-crystal.", choices: [
          { label: "💎 What do crystals know?", lines: [{ who: "Prism the Crystal-Tuner", text: "That a note with nothing to resonate in dies quietly. The bell tuned us once. Wake the heart-crystal and we remember the tune together." }] },
        ]}], prism.g.position.clone().add(new THREE.Vector3(0, 2.4, 0))) },
    { id: "facet", label: () => "💬 Talk to Facet the Gem-Keeper",
      pos: () => facet.g.position.clone().add(new THREE.Vector3(0, 1.0, 0)), r: 3.6,
      act: () => startDialogue([
        { who: "Facet the Gem-Keeper", text: `Facet! Gem-keeper, cottage-knocker-welcomer. I sort cave gems by song, ${name()}. Rubies hum low, sapphires hum high, and Ember snores in smoke rings.` },
        { who: "Facet the Gem-Keeper", text: S.act4.heartCrystal
          ? "Ember's awake and the gems are SINGING. My sorting is ruined and I have never been happier."
          : "Tell Ember a story — any Story Page you've collected — then Mend the heart-crystal in the cave mouth. Warm dragon, bright cave, happy Facet.", choices: [
          { label: "🐉 Is Ember friendly?", lines: [{ who: "Facet the Gem-Keeper", text: "Ember is a baby dragon who collects stories and chest-guards out of habit. Wake her kindly and she'll guard YOU. From boredom, mostly." }] },
        ]}], facet.g.position.clone().add(new THREE.Vector3(0, 2.2, 0))) },
  );
}
  northRefs.sable = sable; northRefs.nettle = nettle;
}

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
    { who: "Wicka “Wick”", text: `I'm Wick! Youngest lantern-keeper apprentice, best noticer in the village. I'm going to follow you from now on and help you navigate and understand how everything works, ${name()}.`, choices: [
      { label: "Let's go, Wick! ✨", lines: [{ who: "Wicka “Wick”", text: "YES. I notice things — who looks talkable, which doors are knockable, where treasure glints. Press Q or tap Ask Wick when you're stuck. I won't solve things. I'll help you SEE them. And I'll always be right beside you." }] },
    ]},
  ];
}
/* ---- lb00016 Act III: M8 Way North -> M9 First Patch -> M10 Bells ---- */
function m8Check() {
  const a = S.act3;
  if (a.m8 === 1 && a.supplies && a.hoot && a.ribbon) {
    a.m8 = 2; a.m9 = 1; S.inventory.mapFragment += 1;
    addStoryPage("The Way North",
      "Tomorrow I walk north. Elder Marigold packed my bag like a grandmother. The whole village watched me practice being brave.");
    setTimeout(() => questToast("complete", "The Way North",
      "Supplies packed, road researched, ribbon tied. The long road is open — walk it, mile by earned mile.",
      "🎀 Quest Ribbon · 🗺️ Map Fragment 2"), 700);
    setTimeout(() => questToast("new", "The First Forest Patch",
      "Cross the meadows far side and walk the long road north. Find rune-stone 1 in the first forest patch."), 5600);
    AudioMagic.repairSwell();
  }
  markDirty(); refreshHud(); saveNow();
}
function m9Check() {
  const a = S.act3;
  if (a.m9 === 1 && a.rune1 && a.fern) {
    a.m9 = 2; a.m10 = 1;
    addStoryPage("The First Forest Patch",
      "The rune-stone hummed a low note, and the fireflies came back where I walked. The old road was real. Fern the deer trusted my slow feet.");
    setTimeout(() => questToast("complete", "The First Forest Patch",
      "Rune-stone 1 heard, Fern met. The path deeper is visible now — because you know how to look."), 700);
    setTimeout(() => questToast("new", "The Clearing of Bells",
      "Cross the north stream into the second, denser patch. Rune-stone 2 harmonizes with the first."), 5600);
    AudioMagic.repairSwell();
  }
  markDirty(); refreshHud(); saveNow();
}
function fernDialogue() {
  const who = "Fern the Deer";
  if (!S.act3.fern) {
    S.act3.fern = true;
    const lines = [
      { who, text: "…You walked. Not ran, not grabbed. Walked. Most visitors arrive like weather. You arrived like a guest." },
      { who, text: "I am Fern. I know the patches the way you know a song — by where it goes quiet. The chimes in the clearing beyond the stream have been silent so long they forgot they were bells. Someone should whisper to them. Someone patient." },
      { who, text: "And the arch far beyond? The forest hides what it loves, and shows it to listeners. I will not enter — deer keep the edge. You, little listener, have learned how to look. The silver prints are yours to follow.", choices: [
        { label: "I'll walk gently, Fern 🦌", lines: [{ who, text: "Then the patches will keep you. Fireflies first, then bells, then — someday — the silence that is reverence." }] },
        { label: "What do you need, Fern?", lines: [{ who, text: "Only this: that visitors keep coming slowly. A clearing visited is a clearing remembered. You are remembering us already." }] },
      ]}];
    m9Check();
    return lines;
  }
  return [{ who, text: S.inventory.heartglow
    ? "Your eyes listen now — I can see the soft color of it. The chimes taught you well. The arch stands open; silver prints wait beyond it."
    : "Slow feet, kind eyes. The stream is north, the bells beyond it. Whisper to made things that were loved." }];
}
function runeDialogue(n) {
  const who = "Rune-Stone " + n;
  if (n === 1) {
    if (!S.act3.rune1) {
      S.act3.rune1 = true; AudioMagic.bell();
      sparkleBurst(NORTH.rune1.x, terrainHeightAt(NORTH.rune1.x, NORTH.rune1.z) + 2.8, NORTH.rune1.z, 0xffd166, 80, 2.2);
      const lines = [
        { who, text: "♪ …a low note, felt in the soles of your feet. The stone was carved by listeners, for listeners. The old road was real." },
        { who, text: S.act3.m8 >= 2
          ? "One note heard. The second stone waits past the north stream, in the denser patch — it only harmonizes for ears that heard the first. Fern's clearing is just beyond; walk, don't run, and she may stay."
          : "One note heard, brave reader — but the road asks preparation first. Elder Marigold, Madame Hoot, and Tobin each hold a piece of getting ready." }];
      m9Check();
      return lines;
    }
    return [{ who, text: "♪ The low note again, steady as a heartbeat. North, past Fern's clearing, the stream, then the second stone." }];
  }
  if (!S.act3.rune1) return [{ who, text: "…silence. This stone harmonizes with a first note you have not heard yet. The first rune-stone waits in the first forest patch, south of the stream." }];
  if (!S.act3.rune2) {
    S.act3.rune2 = true; AudioMagic.bell(); setTimeout(() => AudioMagic.bell(), 450);
    sparkleBurst(NORTH.rune2.x, terrainHeightAt(NORTH.rune2.x, NORTH.rune2.z) + 2.8, NORTH.rune2.z, 0xffd166, 90, 2.4);
    markDirty(); refreshHud();
    return [
      { who, text: "♪♪ Two notes now — the first stone answering from far behind you, this one close and bright. A chord learning itself." },
      { who, text: "The Clearing of Bells is just beyond. Talk to the chimes. Whisper works on made things that were loved." }];
  }
  if (n === 3) {
    if (!S.act3.chimes) return [{ who, text: "…a third note, withheld. This stone completes a chord whose first two notes — and the bells' lesson — you have not heard yet. The Clearing of Bells is south, through the arch." }];
    if (!S.act3.rune3) {
      S.act3.rune3 = true; S.act3.m11 = 2; S.inventory.gems += 20;
      AudioMagic.bell(); setTimeout(() => AudioMagic.bell(), 400); setTimeout(() => AudioMagic.bell(), 800);
      sparkleBurst(NORTH.rune3.x, terrainHeightAt(NORTH.rune3.x, NORTH.rune3.z) + 3.4, NORTH.rune3.z, 0xd8f4ff, 120, 2.6);
      addStoryPage("The Silver Hoofprints",
        "The forest wasn't hiding from me. I just didn't know how to look yet. There's a difference. Silver prints, a stream, kind trackers, and a third stone singing the chord complete.");
      setTimeout(() => questToast("complete", "The Silver Hoofprints",
        "Rune-stone 3 completes the chord. The hidden forest doorway stands open ahead.",
        "+20 gems 💎 · Story Page 📖"), 700);
      markDirty(); refreshHud(); saveNow();
      return [
        { who, text: "♪♪♪ Three notes. The first stone far behind, the second in the denser patch, this one close and silver — a chord, complete at last." },
        { who, text: "Look: the wall of trunks ahead is a doorway now, because you know how to look. The hidden forest is through it — birds silent in a ring, rain-and-roses on the air. That is the next lesson, and it will keep until you are ready. She is still far, and the finding is still earned." }];
    }
    return [{ who, text: "♪♪♪ The chord holds, silver and steady. The doorway ahead remembers your looking." }];
  }
  return [{ who, text: "♪♪ The chord holds. The bells clearing is near — listen with your eyes too, when they teach you." }];
}
function chimesDialogue() {
  const who = "The Wind-Chimes";
  if (!S.act3.rune2) return [{ who, text: "…the chimes hang silent. They are listening for a chord first: rune-stone 2, nearby in this patch, harmonizes with the first stone. Hear both notes, then whisper." }];
  if (!S.act3.chimes) {
    S.act3.chimes = true; S.act3.m10 = 2; S.inventory.heartglow = 1;
    addStoryPage("The Clearing of Bells",
      "The forest hides what it loves and shows it to listeners. The chimes taught me Heartglow: listen with your eyes too, and feelings show as soft color.");
    S.act3.m11 = Math.max(S.act3.m11, 1);
    setTimeout(() => questToast("complete", "The Clearing of Bells",
      "The chimes ring again. Heartglow is yours — denizens' feelings glow as soft color above them.",
      "💛 Heartglow learned"), 700);
    setTimeout(() => questToast("new", "The Silver Hoofprints",
      "Through the arch, cross the silver stream, follow the silver hoofprints to rune-stone 3."), 5600);
    AudioMagic.bell(); setTimeout(() => AudioMagic.bell(), 500); setTimeout(() => AudioMagic.bell(), 1000);
    sparkleBurst(NORTH.bells.x, terrainHeightAt(NORTH.bells.x, NORTH.bells.z) + 4, NORTH.bells.z, 0xffe9a8, 110, 3);
    markDirty(); refreshHud(); saveNow();
    return [
      { who, text: "♪ …a whisper, answered. Then another. The chimes remember being bells the way the fountain remembered being a song." },
      { who, text: "The forest hides what it loves, little listener, and shows it to those who listen. Take our gift: Heartglow. See feelings and needs as soft color — listen with your eyes too." },
      { who, text: "Beyond us, the arch. Through it: the silver stream, silver hoofprints that vanish and return, and a third stone that completes the chord. Your eyes listen now — you are ready to learn how to look. Follow the prints, little listener." }];
  }
  return [{ who, text: "♪ The chimes ring soft when you pass, like a village remembering your name. The arch is open to you now — silver prints wait beyond it." }];
}
function marigoldDialogue() {
  if (S.questStep < 4) return [{ who: "Elder Marigold", text: `The fountain first, dear. Luma is by her lantern, worrying beautifully. Then come and see old Marigold.` }];
  if (S.act2.m3 === 0) return [
    { who: "Elder Marigold", text: `${name()}. I forget names mid-sentence, but I remember what matters: five houses in this village sit dark. Each fairy stopped visiting someone. Knock, listen, relight their lanterns — one lantern at a time.` },
    { who: "Elder Marigold", text: "I rang the dusk bell as a girl. The last time, nobody came to listen, so I stopped going. Foolish old woman. Go on — five doors.", choices: [
      { label: "I'll knock on all five. 🏮", action: () => { S.act2.m3 = 1; markDirty(); refreshHud(); questToast("new", "One Lantern at a Time", "Knock on the five dark houses, listen, relight their lanterns."); return [{ who: "Elder Marigold", text: "Good. Wick will read the doors for you. And dear — ask each one why. The why is the whole quest." }]; } },
      { label: "Why did everyone stop visiting?", lines: [{ who: "Elder Marigold", text: "Nobody decided to. That's the sorrow of it. One missed visit, then two, then the path forgot their feet." }] },
    ]}];
  if (S.act2.m3 === 1) return [{ who: "Elder Marigold", text: `${S.act2.houses.length} of five lanterns lit, dear. ${5 - S.act2.houses.length} doors still waiting for a knock.` }];
  if (S.act2.m4 === 0) return [{ who: "Elder Marigold", text: "Five lights! Now Tobin is polishing unsold jars at his closed stall, poor lamb. A market is just visiting with excuses — go and help him reopen it." }];
  if (S.act2.m7 === 1 && !canRevealName(S.act2.whispers)) return [
    { who: "Elder Marigold", text: `Ah. The glint. Pella saw it, you saw it, and now you're asking around like a proper detective. Good. But not me yet, dear — I am last. Ask Old Oak, Biscuit, Old Morel, the daisy sisters, and the heron at Mirror Lake. (${whisperCount(S.act2.whispers)}/5 whispers) Then come back, and old Marigold will say the name.` }];
  if (S.act2.m7 === 1 && canRevealName(S.act2.whispers)) {
    S.journey.questKnown = true; S.act2.m7 = 2; S.inventory.compass += 1;
    addStoryPage("Her Name Is Aurelia",
      "Her name is Aurelia. She was the first one who ever listened on purpose. Everyone remembers her a little. Nobody remembers the way. Elder Marigold kept the name like a lantern under a cloth, and now it is lit.");
    setTimeout(() => questToast("complete", "Whispers", "Her name is Aurelia, the First Unicorn.", "🧭 +Compass of Wonder"), 700);
    AudioMagic.groveSwell(); markDirty(); refreshHud(); saveNow();
    return [
      { who: "Elder Marigold", text: `Five whispers, and you answered every one back. Listening both ways. Sit down, ${name()}. Old Marigold will say it now, the way it should be said: slowly, and to someone who earned it.` },
      { who: "Elder Marigold", text: "Her name is Aurelia. Aurelia, the First Unicorn. She walked every region when the bell sang — the first one who ever listened on purpose. When the visiting stopped, she withdrew to a hidden grove deep in the far forest, and has not been seen in generations. The gold glint is hers, dear. Or her light, remembering the way." },
      { who: "Elder Marigold", text: "Finding her is not the next step. It is the long road: regions to wake, folk to visit, a kingdom to listen back to life first. Take my Compass of Wonder — it points to undiscovered wonders, never to chores. When the road south opens, it will be because you earned every mile.", choices: [
        { label: "I'll earn every mile 🦄", lines: [{ who: "Elder Marigold", text: "I know you will, dear. That's why the name was safe with you. Now — go on listening. Aurelia is patient. She has had generations of practice." }] },
        { label: "Why did nobody say her name?", lines: [{ who: "Elder Marigold", text: "Because a name unspoken is a lid on a pot, as Morel says. We were keeping her safe and keeping ourselves sad, both at once. You lifted the lid gently. That's the whole spell, probably." }] },
      ]}];
  }
  if (S.act2.m7 >= 2 && S.act3.m8 === 0) return [
    { who: "Elder Marigold", text: `${name()}. You said her name back to the village, and now the village says it too. So. The long road north is real, and it is long — forest patches, a stream, clearings, and far beyond them a hidden forest that shows itself only to listeners. Nobody walks it unprepared. Not even you, brave reader.` },
    { who: "Elder Marigold", text: "Prepare three ways. Supplies: two honey cakes and a lantern oil in your bag — Tobin or Bram can sell them, and the kingdom has made sure you can afford kindness. Knowledge: Madame Hoot researches the old road; three rune-stones mark it. And belonging: Tobin has a quest ribbon, so the forest knows you're expected.", choices: [
      { label: "I'll prepare for the long road 🎀", action: () => { S.act3.m8 = 1;
          if (m8SuppliesReady(S.inventory)) S.act3.supplies = true;
          markDirty(); refreshHud();
          questToast("new", "The Way North", "Prepare: 2 honey cakes + 1 lantern oil, Madame Hoot's road research, Tobin's quest ribbon.");
          m8Check();
          return [{ who: "Elder Marigold", text: "Good. Hoot in the meadows, Tobin at his stall, supplies in your bag. Then come back and let old Marigold pack you properly — or simply go, once all three are done. The road will know." }]; } },
      { label: "How far is it, really?", lines: [{ who: "Elder Marigold", text: "Miles and miles, dear. Minutes and minutes and hours of walking, patches and clearings and a stream to cross. That is the point. Aurelia is not a next step. She is an earned arrival." }] },
    ]}];
  if (S.act3.m8 === 1) {
    if (!S.act3.supplies && m8SuppliesReady(S.inventory)) { S.act3.supplies = true; m8Check(); }
    const missing = [!S.act3.supplies && "supplies (2 honey cakes, 1 lantern oil)", !S.act3.hoot && "Madame Hoot's research", !S.act3.ribbon && "Tobin's quest ribbon"].filter(Boolean);
    return [{ who: "Elder Marigold", text: missing.length
      ? `Preparation, dear: still wanting ${missing.join(", ")}. The road is patient. Be thorough, then be brave.`
      : "All prepared. Go north, mile by earned mile. Wick will notice what you might miss — she always does." }];
  }
  if (S.act2.m7 >= 2) return [{ who: "Elder Marigold", text: S.act3.m10 >= 2
    ? `The bells ring again, ${name()} — word travels the visiting paths faster than feet. Heartglow suits you. The arch keeps its promise a while longer; there are lessons between you and that forest, and you are earning them in order.`
    : `Aurelia, the First Unicorn. Say it sometimes, ${name()}, so the village remembers the sound. The long road is yours now — walk it gently, and come back and tell us everything. Visiting goes both ways.` }];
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
            setTimeout(() => questToast("complete", "One Lantern at a Time", "Five houses glow again. Tobin at the market stall needs you…", "+40 gold 🪙 · Lantern Oil ×2 🏮"), 600);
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
      { label: "I'll invite them all! 🧺", action: () => { S.act2.m4 = 1; markDirty(); refreshHud(); questToast("new", "The Market of Visiting", "Invite Poppy, Biscuit, Wren & Willa, and Old Oak back to market."); return [{ who: "Tobin the Market Fairy", text: "Poppy needs an escort past the hedge. Biscuit wants a carrot stall promised. The twins are hiding, obviously. Old Oak just needs asking — nobody asks a tree." }]; } },
    ]}];
  if (S.act2.m4 === 1) {
    const got = Object.keys(S.act2.invites).length;
    return [{ who: "Tobin the Market Fairy", text: `${got} of 4 invited. ${["poppy","biscuit","twins","oak"].filter(k => !S.act2.invites[k]).map(k => ({poppy:"Poppy",biscuit:"Biscuit",twins:"the twins",oak:"Old Oak"})[k]).join(", ")} still to go.` }];
  }
  const who = "Tobin the Market Fairy";
  if (S.act3.m8 === 1 && !S.act3.ribbon) return [
    { who, text: `${name()}! Elder Marigold sent word — the long road! I made you something. A quest ribbon, market-red, tied the visiting way. Wear it and the forest knows you're expected. Expected guests get fireflies. Uninvited ones get… also fireflies, probably, but let's not risk it.`, choices: [
      { label: "Tie the quest ribbon 🎀", action: () => { S.act3.ribbon = true; S.inventory.questRibbon = 1; m8Check();
          return [{ who, text: "There. Expected. Now — supplies? Honey cakes 8, lantern oil 12, and the road won't feed you out of politeness. Shop's open whenever." }]; } },
    ]}];
  const shopLine = msg => ({ who, text: `${msg} You have ${S.inventory.gold} gold.`, choices: [
    buy("honeyCake", 8, "🍰 Honey Cake"), buy("lanternOil", 12, "🏮 Lantern Oil"),
    buy("carrot", 5, "🥕 Carrot"), buy("seeds", 15, "🌱 Seeds"), buy("starlightJar", 20, "🏺 Starlight Jar"),
    { label: "Just visiting 👋", lines: [{ who, text: "Visiting is the whole point. Come back any time." }] },
  ] });
  const buy = (item, price, label) => ({ label: `${label} — ${price} gold`,
    action: () => { const okBuy = buyItem(item, price, label);
      return [shopLine(okBuy ? "Pleasure doing visiting with you! Anything else?"
        : "Not enough gold for that one — treasure chests and kind deeds help. Anything else?")]; } });
  return [shopLine(`Welcome to the Market of Visiting, ${name()}! Honey cakes 8, lantern oil 12, carrots 5, seeds 15, starlight jar 20.`)];
}
function inviteCheck() {
  if (S.act2.m4 === 1 && Object.keys(S.act2.invites).length >= 4) {
    S.act2.m4 = 2; S.act2.marketOpen = true; S.inventory.gems += 30;
    addStoryPage("The Market of Visiting", "A market is just visiting with excuses. Tobin cried when everyone came. Then he sold them jars.");
    setTimeout(() => questToast("complete", "The Market of Visiting", "Everyone came back. Tobin\u2019s shop is OPEN 🧺", "+30 gems 💎"), 600);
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
  else if (S.act2.m5 < 5) text = [
    ["Someone precise and embarrassed lost something borrowed. Who keeps the books?", "Madame Hoot, in Rainbow Meadows, lent her magic spectacles onward and they never came home. The chain leads east.", "Ask Madame Hoot, then Old Morel in Mushroom Hollow, then Captain Froth at the stream crossing — and wade the pool if you must."],
    ["The chain moves east. Who speaks in recipes?", "Old Morel, elder of Mushroom Hollow — east across the wide land, past the stream. Bram and Pella are there too.", "Follow the Hollow path east from the meadows, cross the stream, ask Old Morel about the spectacles."],
    ["A captain without boats knows where they fell.", "Captain Froth keeps the stream crossing. Frogs confess beautifully when asked kindly.", "Ask Captain Froth at the crossing, then wade into the deep pool and fetch the gold glint with E."],
    ["Gold glints in the pool where the water deepens.", "Right in the crossing. Wade gentle, swim if you must — water never harms a listener.", "Stand in the stream pool, look for the spectacles' glow, press E to take them."],
    ["Borrowed things should come home. Whose home?", "Madame Hoot's, in Rainbow Meadows. Returning is the whole spell.", "Take the spectacles straight back to Madame Hoot."],
  ][S.act2.m5][t-1];
  else if (S.act2.m6 < 3) text = [
    ["A small path-lighter saw something she can't name. Who carries an unlit lantern?", "Pella, in Mushroom Hollow. She has a secret about a gold glint, far away.", "Talk to Pella in Mushroom Hollow, east past the stream."],
    ["High places show far things. Where does the Hollow look south?", "The Hollow Rise, east of the Hollow, past Pella's unlit lanterns. There's a sign.", "Climb the Hollow Rise and look far south, deep into the forest patches."],
    ["You saw it glint. Who believed first?", "Pella believed first, alone. Tell her she was right.", "Report back to Pella in Mushroom Hollow."],
  ][S.act2.m6][t-1];
  else if (S.act2.m7 < 2) text = whisperCount(S.act2.whispers) >= 5
    ? ["Five whispers, and one old fairy holding a name like a lantern under a cloth.", "Elder Marigold, in Lantern Village. Last, as she asked.", "Ask Elder Marigold now. She will say the name."][t-1]
    : ["Everyone holds a piece. Who remembers hoofbeats, who followed prints, who toasted, who dreams, who watches birds go silent?",
       "Old Oak and Biscuit in the village, Old Morel in the Hollow, Dai/Zia/Sy in the meadows, Heron at Mirror Lake. Any order — Marigold last.",
       `Ask the five (${whisperCount(S.act2.whispers)}/5 heard), answer when they ask you back, then Elder Marigold in Lantern Village.`][t-1];
  else if (S.act3.m8 === 0) text = ["Someone old is packing a bag in her mind. Who keeps names like lanterns?",
    "Elder Marigold, in Lantern Village. She knows the way north — and how to prepare for it.",
    "Ask Elder Marigold about the long road north."][t-1];
  else if (S.act3.m8 === 1) text = ["Three kinds of ready: fed, informed, expected. Who provides each?",
    "Supplies from Tobin or Bram, road research from Madame Hoot, a quest ribbon from Tobin.",
    `Finish preparing: ${[!S.act3.supplies && "2 honey cakes + 1 lantern oil", !S.act3.hoot && "ask Madame Hoot", !S.act3.ribbon && "get Tobin's ribbon"].filter(Boolean).join(", ")}.`][t-1];
  else if (S.act3.m9 === 1) text = [!S.act3.rune1
    ? "The road winds north through patches. What hums for patient feet?"
    : "Someone shy watches the clearing. What speed do guests arrive at?",
    !S.act3.rune1 ? "Follow the sandy road north past the meadows, into the first forest patch. A carved stone glows there."
      : "Fern the deer, in the clearing just beyond rune-stone 1. Walk — running feet frighten her.",
    !S.act3.rune1 ? "Walk the long road north to rune-stone 1 in the first forest patch and listen (E)."
      : "Approach Fern walking (R toggles run off) and talk to her."][t-1];
  else if (S.act3.m10 === 1) text = [!S.act3.rune2
    ? "Water ahead, denser trees beyond. What answers the first note?"
    : "Silent bells, loved once. What works on made things that were loved?",
    !S.act3.rune2 ? "Cross the north stream on the stepping stones, into the second patch. Rune-stone 2 glows there."
      : "The Clearing of Bells, just past rune-stone 2. Whisper to the chimes.",
    !S.act3.rune2 ? "Cross the stream, find rune-stone 2, listen for the harmony."
      : "Stand in the Clearing of Bells and whisper to the wind-chimes (E)."][t-1];
  else if (S.act3.m11 === 1) text = ["Silver prints vanish when stared at. What holds shy things steady?",
    "Through the arch, across the silver stream. The prints lead to Silverhoof Hollow — tracker folk, root-burrows, every door welcome — then north-east to rune-stone 3. Magic glasses (G) hold the prints steady.",
    "Cross the silver stream on the stepping stones, follow the silver hoofprints through Silverhoof Hollow, and listen to rune-stone 3."][t-1];
  else if (S.act3.m12 < 2) text = ["Birds go silent in a ring in the hidden forest. What did Heron teach you?",
    "Beyond rune-stone 3: walk toward the silence, then follow flowers leaning toward rain-and-roses, then fireflies drifting one way. Fern waits at the gap.",
    "Silence ring, leaning flowers, firefly drift — in that order, gently. Talk to Fern at the gap."][t-1];
  else if (S.act3.m13 < 2) text = ["I wait with Fern at the gap. Some promises are made alone — whose?",
    "Through the gap, north along the golden path. Pond, crystals, rainbow — and her. I'll be right here when you come back.",
    "Enter the grove alone and talk to Aurelia. Listen first. That's the whole spell."][t-1];
  else if (S.act3.m14 === 1) text = ["Three small bells, rung by hand. Who is waiting to hear?",
    "Aurelia, in the grove. Fern and I will keep the gap — go tell her everything.",
    "Return through Fern's gap to Aurelia and tell her about the three mends."][t-1];
  else if (S.act3.m14 < 2) text = ["A mystic! With a bracelet that hums! What does it glow near?",
    `Faded places on the road home (${S.mended.length}/3 awake): sleepy sapling at the grove's edge, dark lantern deep in the hidden forest, faded flower arch at the forest entrance.`,
    "Walk up close to each faded place — the prompt names it — and Mend. Then return to Aurelia."][t-1];
  else if (S.act3.m15 < 2) text = S.act4.choir
    ? ["Small voices, big tune. Who is almost awake?",
       "Mother Sunflower, west Rainbow Meadows, daisies singing in a ring around her.",
       "Walk up to Mother Sunflower and Mend her awake while the choir sings."][t-1]
    : ["Who finishes each other's sentences and remembers every tune?",
       "Dai, Zia and Sy, in Rainbow Meadows. Mother Sunflower needs company plus Mend — no rain required.",
       "Ask the daisy sisters to sing the choir, then Mend the Mother Sunflower in the west meadows."][t-1];
  else text = ["Act IV! Heart-places in any order. Where does your heart lean?",
    "Seedling is in your Bag — plant named flowers anywhere lonely. More heart-places wake as we reach new regions.",
    "Plant, visit, mend. Check the Kingdom Heart in your journal (J)."][t-1];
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
  ...Object.keys(ENTERABLE_HOUSES).map(k => { const i = +k, info = ENTERABLE_HOUSES[i];
    const it = () => window.__interiors[i];
    return { id: "interior-exit-" + i, priority: 1.8,
      label: () => doorPromptLabel(it().exitDoor.open ? "open" : "welcome") + " — go outside",
      pos: () => new THREE.Vector3(info.pad[0], 1.2, info.pad[1] + 5.2), r: 5.2,
      act: () => { const e = it().exitDoor;
        swingDoor(e, !e.open);
        toast(e.open ? "🚪 The door swings open. Walk through, back outside 🌤️" : "🚪 Door closed, gently.", 3000); } };
  }),
  ...[1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21].map(i => { const info = ENTERABLE_HOUSES[i];
    return { id: "host-" + i, label: () => "💬 Talk to " + info.host,
      pos: () => window.__interiors[i].host.g.position.clone().add(new THREE.Vector3(0, 1.0, 0)), r: 3.8,
      act: () => startDialogue([{ who: info.host, text: info.line },
        { who: info.host, text: "Visiting is the whole spell. Everything else is just… lighting." }],
        window.__interiors[i].host.g.position.clone().add(new THREE.Vector3(0, 1.2, 0))) };
  }),
  { id: "witch", label: () => "💬 Talk to Mother Bramble the Witch",
    pos: () => window.__interiors[9].host.g.position.clone().add(new THREE.Vector3(0, 1.0, 0)), r: 4.0,
    act: () => { S.side.witch = true; markDirty(); const who = "Mother Bramble the Witch";
      const shop = () => [
        ...[["dewdrop", 10, "💧 Dewdrop Potion"], ["clover", 8, "🍀 Lucky Clover Tonic"], ["songBubble", 14, "🫧 Song Bubble Brew"]].map(([item, price, label]) => ({
          label: `${label} — ${price} gold`,
          action: () => { const ok = buyItem(item, price, label);
            return [{ who, text: ok ? `There. Brewed while listening, which is the only way anything works. You have ${S.inventory.gold} gold.` : `Not enough gold, reader — you have ${S.inventory.gold}. Kind deeds and chests, that's the currency under the currency.`, choices: shop() }]; } })),
        { label: "What do you know about the quiet?", lines: [
          { who, text: "I know the kingdom did not break, reader. It stopped answering. A bell, a song, a visit — all the same shape: one voice, waiting for another." },
          { who, text: "So here is a witch's clue, free because you knocked: when you do not know where to go next, ask who has not been visited longest. The road to every answer in this kingdom is a person. Even the far ones. Especially the far ones." }] },
        { label: "Just visiting 🧙", lines: [{ who, text: "Just visiting. Hm. The house leans a little less already. Come back whenever the forest feels too quiet — I keep the kettle argumentative." }] },
      ];
      startDialogue([{ who, text: ENTERABLE_HOUSES[9].line, choices: shop() }],
        window.__interiors[9].host.g.position.clone().add(new THREE.Vector3(0, 1.2, 0))); } },
  { id: "fern-gap", label: () => "🦌 Talk to Fern at the gap",
    pos: () => new THREE.Vector3(40, 1.6, -980), r: 6,
    act: () => { const a3 = S.act3;
      const justDone = a3.m11 >= 2 && a3.m12 < 2;
      if (justDone) { a3.m12 = 2; a3.glasses2 = true; refreshGroveGate();
        sparkleBurst(40, 3, -994, 0xffd166, 110, 3);
        AudioMagic.groveSwell();
        setTimeout(() => questToast("complete", "M12 · The Hidden Forest",
          "Fern bows. The leaning trunks lean aside — the grove is open.",
          "👓 Magic Glasses tier 2 — hidden paths shimmer ✨"), 700);
        setTimeout(() => questToast("new", "M13 · Aurelia",
          "Through the gap, alone. Wick will wait here with Fern."), 5200);
        markDirty(); refreshHud(); saveNow(); }
      const lines = justDone ? [
        { who: "Fern the Deer", text: "You found the way by listening, reader. The forest wasn't hiding. You learned how to look." },
        { who: "Fern the Deer", text: "Beyond this gap I will not go. She is there, and she is waiting, and the last steps are yours alone — when you are ready, not before. See? The trees lean aside for a listener." },
        { who: "Wicka “Wick”", text: "And I'll wait right here with Fern. Me. Waiting. Quietly. …Okay, mostly quietly. Go on, brave reader. I'll be here when you come back — that's a promise, and promises are visiting in advance." },
      ] : a3.m13 >= 2 ? [
        { who: "Fern the Deer", text: `A mystic, walking out of the grove. Violet and gold, and the bracelet humming like a tiny bell. We waited, Wick and I. It was worth every quiet minute, ${name()}.` },
      ] : a3.m12 >= 2 ? [
        { who: "Fern the Deer", text: "The gap stands open, reader. She is there, and she is waiting. The last steps are yours alone — Wick and I will keep the gap for you." },
        { who: "Wicka “Wick”", text: "Waiting! With Fern! Go on — I'll notice everything you tell me when you're back. Every single thing." },
      ] : [
        { who: "Fern the Deer", text: "Soft feet, reader. The trunks lean together here, and I bow to what I will not enter. The forest still has lessons for you — silence, leaning flowers, drifting light. Learn how to look, and the gap will know you." },
      ];
      startDialogue(lines, new THREE.Vector3(38, 3.2, -979)); } },
  { id: "aurelia", label: () => "🦄 Talk to Aurelia, the First Unicorn",
    pos: () => new THREE.Vector3(northRefs.aurelia.x, 3.4, northRefs.aurelia.z), r: 6.5,
    when: () => groveUnlocked(S),
    act: () => { if (northRefs.aurelia) northRefs.aurelia.bowT = 2.6;
      startDialogue(aureliaDialogue(),
        new THREE.Vector3(northRefs.aurelia.x, terrainHeightAt(northRefs.aurelia.x, northRefs.aurelia.z) + 4.6, northRefs.aurelia.z)); } },
  { id: "windmill-door", label: () => "🚪 E Knock — the Windmill (Miller Wren's)",
    pos: () => new THREE.Vector3(19.9, 1.4, -69), r: 4.2,
    act: () => { AudioMagic.knock(); startDialogue([{ who: "🌾 Miller Wren's note", text: "Knock, knock… a note flutters on the windmill door: “Gone to Tobin's market — flour's in the sacks, help yourself to the view. Back when the visiting is regular. — Wren.” The sails turn, patient as ever." }], new THREE.Vector3(19.9, 3, -69)); } },
  { id: "tower-door", label: () => "🔒 E Knock — the Silent Bell Tower",
    pos: () => new THREE.Vector3(-140, terrainHeightAt(-140, 42) + 1.4, 45.6), r: 4.4,
    act: () => { AudioMagic.knock(); startDialogue([{ who: "🔔 Silent Bell Tower — Keeper Bellamy lives here", text: "Knock, knock… the great door does not move. Above you the bell hangs silent. This door opens when the kingdom is ready to listen together — not before, and not alone. The garden, though, is glad you came." }], new THREE.Vector3(-140, terrainHeightAt(-140, 42) + 3.2, 45.6)); } },
  { id: "goldie", label: () => "🐠 Talk to Goldie the Goldfish",
    pos: () => new THREE.Vector3(-11.5, 0.6, -20), r: 3.6,
    act: () => { noteFishTalk("goldie"); startDialogue([
      { who: "Goldie the Goldfish", text: `Blub. Oh! A listener at the pond edge. I'm Goldie. We goldfish remember everything said near water, ${name()} — ponds are just slow ears.` },
      { who: "Goldie the Goldfish", text: "The fountain used to sing us the village news. When it went quiet, we swam in circles. Now look at us — wandering anywhere. That's what visiting does, even underwater." }],
      new THREE.Vector3(-11.5, 2.2, -20)); } },
  { id: "mina", label: () => "🐟 Talk to Mina the Minnow",
    pos: () => new THREE.Vector3(163, 0.8, -112), r: 4.0,
    act: () => { noteFishTalk("mina"); startDialogue([
      { who: "Mina the Minnow", text: "Tiny fish, big lake, no complaints. I'm Mina. The heron pretends not to know me. We have an arrangement: I am too small and too beloved." },
      { who: "Mina the Minnow", text: "Mirror Lake shows the sky its face, and shows us the clouds swimming. If you ever feel small, reader, come watch minnows. Small is just a school that hasn't gathered yet." }],
      new THREE.Vector3(163, 2.4, -112)); } },
  { id: "granny", label: () => "💬 Talk to Elder Marigold", pos: () => granny.g.position, r: 3.6,
    act: () => startDialogue([{ who: "Elder Marigold", text: "Come in, come in, dear. Sit down — I've poured you a cup. Tea first, then snacks, then stories. That's the order of things." },
      { who: "Elder Marigold", text: "Visiting is the whole spell, dear. Everything else is just… lighting." },
      { who: "Elder Marigold", text: seasonLine() }],
      granny.g.position.clone().add(new THREE.Vector3(0, 1.2, 0)),
      [{ label: "🍵 Sit for tea and snacks", fn: () => sitForTea() },
       { label: "Just visiting, thank you", fn: () => {} }]) },
  { id: "teaChair", label: () => seated ? "🧍 Stand up" : "🍵 Sit for tea and snacks",
    pos: () => new THREE.Vector3(340.5, 1, -340.6), r: 2.6, act: () => seated ? standUp() : sitForTea() },
);

/* ---- lb00008 quests: M5 Owl's Spectacles, M6 Something Glinting, M7 Whispers ---- */
function toggleGlasses() {
  if (S.inventory.magicGlasses <= 0) {
    toast("👓 You don't have magic glasses yet. Madame Hoot the Owl Librarian lost hers — ask her in Rainbow Meadows.");
    return;
  }
  S.act2.glassesOn = !S.act2.glassesOn;
  refreshHidden(); refreshHud(); markDirty(); saveNow();
  AudioMagic.sparkle();
  sparkleBurst(player.position.x, player.position.y + 2.2, player.position.z, 0x9be7ff, 60, 1.8);
  toast(S.act2.glassesOn
    ? "👓✨ Magic Glasses ON — hidden creatures shimmer into view. Moon rabbits, fox spirits… talk to them!"
    : "👓 Magic Glasses off. The hidden kingdom goes quiet again — but it's still there.", 4600);
}
function hearWhisperM7(key, pageTitle, pageText) {
  if (S.act2.whispers[key]) return;
  S.act2.whispers[key] = true;
  addStoryPage(pageTitle, pageText);
  const c = whisperCount(S.act2.whispers);
  setTimeout(() => toast(c >= 5
    ? "🤍 Five whispers heard. Elder Marigold has been waiting to say a name — ask her last, in Lantern Village."
    : `🤍 Whisper heard (${c}/5). Ask around — everyone holds a piece.`, 5600), 650);
  markDirty(); refreshHud();
}
function whisperLines(key, who, text, question, answers, pageTitle, pageText) {
  return [{ who, text },
    { who, text: question, choices: answers.map(([label, reply]) => ({
      label, action: () => { hearWhisperM7(key, pageTitle, pageText); return [{ who, text: reply }]; },
    })) }];
}
function oakWhisper() {
  return whisperLines("oak", "Old Oak",
    "…You ask about the gold glint, little one. My roots remember hoofbeats on the old road — soft as rain, regular as visiting. She walked every region when the bell sang. Then the road emptied, and the hoofbeats stopped coming north.",
    "Tell me truly: when you saw the glint, did your heart hurry, or did it quiet?",
    [["It quieted 🌳", "…Then you heard rightly. She was never a thing to chase. She was a thing to listen for."],
     ["It hurried! ✨", "…Heh. Young hearts hurry. Hers would understand. Slow it down, little one, and the road will remember your feet."]],
    "Whisper: Hoofbeats", "Old Oak's roots remember hoofbeats on the old road, regular as visiting. When the road emptied, they stopped. He would not say her name. Almost nobody will.");
}
function biscuitWhisper() {
  return whisperLines("biscuit", "Biscuit the Rabbit",
    "GROUND REPORT, secret edition. I followed silver hoofprints once, past the meadows, toward the far forest. They just… stopped. Like she stepped into the quiet itself. I got scared and came home. Rabbits are brave about carrots, not quiet.",
    "Important question: would YOU follow hoofprints that stop?",
    [["Softly, listening 🐰", "That's the right answer. That's the ONLY answer. Hop soft, " + name() + ". I'll keep the village safe. By eating."],
     ["I'd call out first 📣", "Calling out! Hmm. She might like that. Nobody has called for her in ages. Nobody calls for anyone anymore. That's the whole problem, probably."]],
    "Whisper: Silver Hoofprints", "Biscuit followed silver hoofprints once. They stopped, like she stepped into the quiet itself. He got scared and came home. I would have too. Maybe.");
}
function morelDialogue() {
  const who = "Old Morel";
  if (S.act3.m14 >= 2 && S.act4.m16 === 1 && !S.act4.feast) return [
    { who, text: `The feast recipe? Child, I have been simmering it for years. Recipe: one long table, Village and Hollow together, bread from a lit hearth, cups raised 'to the First Listener' — and everyone stays for one more story than they planned.` },
    { who, text: "There. Now you carry it. Tell Bram: oil, recipe, Mend. And when the hearth wakes, I shall bring soup and pretend I am not crying into it.", choices: [
      { label: "🍲 I carry the recipe", action: () => { S.act4.feast = true; markDirty(); refreshHud();
        setTimeout(() => questToast("new", "The Feast Recipe Remembered", "Bring Bram 2 lantern oil, then Mend the hearth beside the bakery."), 650);
        return [{ who, text: "Good seasoning, child. Go on — the Hollow is hungry for company." }]; } },
    ]}];
  if (S.act2.m7 === 1 && !S.act2.whispers.morel) return whisperLines("morel", who,
    "Ah, the glint. Sit, sit. Recipe for remembering: take one full-moon feast, Village and Hollow together, add a toast. We raised our cups 'to the First Listener' — and everyone looked south, and nobody said more. A name unspoken is a lid on a pot, child. It keeps the steam in. It also keeps the soup from being served.",
    "Answer an old mushroom: what do you do with a name nobody will say?",
    [["Ask gently, and wait 🍄", "Gently, and wait. Yes. That is the recipe. Elder Marigold holds the lid, I think. Ask her last, when your pot is full of whispers."],
     ["Say it myself, when I learn it", "Ha! Bold seasoning. Learn it first, child. Names earned keep their flavor."]],
    "Whisper: The Toast", "At the full-moon feasts they toasted 'to the First Listener' and looked south. Old Morel says a name unspoken is a lid on a pot. Elder Marigold holds the lid.");
  if (S.act2.m5 === 1) return [
    { who, text: `Madame Hoot's spectacles? Oh, child. Recipe for a lost thing: borrow with love, lend with love, lose with love. She lent them to me to read the old feast menus. My eyes are soup now, so I lent them to Captain Froth, down at the stream crossing. Frogs see far, you know. Mostly flies. But far.` },
    { who, text: "Tell Hoot Old Morel is sorry, with extra sorry on top. Then ask Froth. He keeps the crossing east of the meadows — follow the path, mind the water, it never harms.", choices: [
      { label: "I'll ask Captain Froth 🐸", action: () => { S.act2.m5 = 2; markDirty(); refreshHud();
        return [{ who, text: "Good. And child — when you find them, return them before you borrow them. That order matters. That order is the whole kingdom." }]; } },
    ]}];
  if (S.act2.m5 === 2 || S.act2.m5 === 3) return [{ who, text: "Froth, child, at the stream crossing. Captain of a jetty nobody uses. Ask him kindly — frogs confess beautifully when asked kindly." }];
  return [
    { who, text: `Old Morel, elder of the Hollow. I speak in recipes because recipes are history you can eat. The Hollow and the Village feasted together every full moon, ${name()}. Then the visits stopped, the hearth cooled, and my recipes became stories instead of dinner.` },
    { who, text: "Bram bakes, Pella lights paths, I remember. That is the Hollow. Stay for soup when the hearth wakes — that is a promise, and promises are just recipes with people in them.", choices: [
      { label: "What do you remember most?", lines: [{ who, text: "The toast. Cups up, 'to the First Listener', and the whole feast looking south for a moment, like listening for hooves. Ask around, child. Whispers keep." }] },
      { label: "Stay cozy, Old Morel 🍄", lines: [{ who, text: "Cozy is a slow simmer. Come back any time — the pot is always nearly on." }] },
    ]}];
}
function frothDialogue() {
  const who = "Captain Froth the Frog";
  if (S.act4.m17 === 1 && !S.act4.crew) return [
    { who, text: `Halt! Who approaches — oh, the MYSTIC approaches. Heron sent you, didn't she. The root-dam. The waterfall. The crew. Captain Froth has been WAITING for a mission, ${name()}.` },
    { who, text: "Say the word and every frog at this crossing hauls roots until the lake sings. We are small, we are many, we are extremely damp. That is a navy.", choices: [
      { label: "🐸 Crew, haul roots!", action: () => { S.act4.crew = true; markDirty(); refreshHud();
        setTimeout(() => questToast("new", "The Frog Crew Hauls", "Mirror Lake east shore: Mend the root-dam and restart the waterfall."), 650);
        return [{ who, text: "CREW! ROOTS! EAST SHORE! …They are already hopping. Go Mend that dam, mystic. We shall hold the roots and the glory." }]; } },
    ]}];
  if (S.act2.m5 === 2) return [
    { who, text: `Halt! Who approaches the crossing of Captain Froth — oh. Oh no. You're asking about the spectacles, aren't you. I can tell. You have asking-about-the-spectacles face, ${name()}.` },
    { who, text: "Old Morel lent them to me to spot boats. BOATS, reader. Nobody sails anymore — nobody has anywhere to visit. I leaned over the deep pool at the crossing to look for a boat that wasn't coming, and… plip. The stream has them. Right there, in the shallows of the deep part. They glint when the light is kind.", choices: [
      { label: "I'll wade in and fetch them 👓", action: () => { S.act2.m5 = 3; refreshHidden(); markDirty(); refreshHud();
        return [{ who, text: "Wade gentle, swim if you must — the water never harms a listener. Look for the gold glint in the pool, press E, and take them straight back to Madame Hoot. Straight back! Frogs learn. Eventually." }]; } },
      { label: "Boats will come again, Captain ⛵", lines: [{ who, text: "…You think so? Then I'll polish the crossing. A captain must be ready. Fetch the spectacles first, reader — the pool, right there, gold glint. E to pick them up." }] },
    ]}];
  if (S.act2.m5 === 3) return [{ who, text: "The pool, reader — right in the crossing, where the water deepens. Gold glint, kind light. Wade in, press E, straight back to Hoot." }];
  if (S.act2.m5 === 4) return [{ who, text: "You FOUND them! Captain Froth salutes you. Now — straight back to Madame Hoot in the meadows. Returning is the whole spell, and this frog is reformed." }];
  return [
    { who, text: `Captain Froth, keeper of the stream crossing. Boats stopped because nobody had anywhere to visit, ${name()}. So I keep the crossing for walkers now. Wade the shallows, swim the deep pool — the water never harms a listener.` },
    { who, text: "East is Mushroom Hollow, Bram's bakery, Pella's paths. South the stream runs to Mirror Lake. The land is wide, reader. Wider than the village ever told you.", choices: [
      { label: "What do you know, Captain?", lines: [{ who, text: "That a crossing nobody crosses silts up. Feet keep water honest. Yours are the first honest feet in ages — no offense to the heron." }] },
      { label: "Fair winds, Captain 🐸", lines: [{ who, text: "And fair crossings to you. Mind the pool — it's deeper than it looks and kinder than it sounds." }] },
    ]}];
}
function bramDialogue() {
  const who = "Bram the Beaver";
  if (S.act3.m14 >= 2 && S.act4.m16 < 2) {
    if (S.act4.hearth) return [{ who, text: "Smell that? Warm bread, warm Hollow, warm EVERYTHING. The hearth remembers visitors now. Pella finished your binocular, by the way — go see her, she is vibrating." }];
    if (S.act4.m16 === 0) return [
      { who, text: `Mystic! Look at you, violet and gold. Then you know, ${name()} — the hearth is the Hollow's heart-place, and it is cold. It cooled when the visiting stopped. A hearth needs three things: oil, a feast to cook for, and someone who listens with their hands.` },
      { who, text: "Bring me 2 lantern oil, ask Old Morel for the feast recipe — he remembers every full moon — then Mend the hearth awake beside the bakery. Will you?", choices: [
        { label: "🍞 Relight the hearth", action: () => { S.act4.m16 = 1; markDirty(); refreshHud();
          setTimeout(() => questToast("new", "M16 · Relight the Hearth", "Ask Old Morel for the feast recipe. Bring Bram 2 lantern oil."), 650);
          return [{ who, text: "Then we feast. Village and Hollow, one table, like the old moons. Morel first, oil second, Mend third. I shall practice standing up straight." }]; } },
        { label: "What does a hearth remember?", lines: [{ who, text: "Every visitor who ever warmed their hands. That's why it went cold politely, one unvisited day at a time. Yours are the hands it is waiting for." }] },
      ]}];
    const ready = S.act4.feast && S.inventory.lanternOil >= 2;
    return [{ who, text: ready
      ? "Oil, recipe, and a mystic. That's the whole spell. The hearth is beside the bakery — Mend it awake, and stand back for the smell of visiting."
      : `Nearly, mystic. ${S.act4.feast ? "Morel's recipe: remembered." : "Old Morel still holds the feast recipe — ask him."} Lantern oil: ${S.inventory.lanternOil}/2 — Tobin and I both sell it. Then Mend the hearth beside the bakery.` }];
  }
  const shopChoices = () => [
    buy("honeyCake", 8, "🍰 Honey Cake"), buy("lanternOil", 12, "🏮 Lantern Oil"),
    { label: "What does the Hollow need?", lines: [{ who, text: "Visitors, first. Then a lit hearth, lit paths, and a feast with the Village like the old full moons. Old Morel remembers the recipes. Pella remembers the paths. I remember the taste. Come back often — that's the first ingredient." }] },
    { label: "Just visiting 🦫", lines: [{ who, text: "Just visiting is never 'just'. It's the whole spell with flour on it. Stay a while." }] },
  ];
  const buy = (item, price, label) => ({ label: `${label} — ${price} gold`,
    action: () => { const okBuy = buyItem(item, price, label);
      return [{ who, text: okBuy
        ? `There you are. Baked for a visitor, which is the only proper reason to bake. You have ${S.inventory.gold} gold — anything else?`
        : `Not enough gold for that, visitor — you have ${S.inventory.gold}. Treasure chests and kind deeds help. Anything else?`,
        choices: shopChoices() }]; } });
  const lines = [
    { who, text: S.talked.bram
      ? `Back again, ${name()}! A returning visitor. Do you know what that does to a baker? It makes him stand up straighter. Mind the tail, it's happy.`
      : `Well now. A reader, in Mushroom Hollow. I'm Bram — beaver, baker, professional sleeper-standing-up. I baked for visitors, ${name()}. When the visits stopped, the hearth cooled itself. A cold hearth is just a stone that remembers.` },
    { who, text: "The bakery's quiet, the paths are dark, and Pella carries an unlit lantern like a promise. But you're here. Visiting. That is how every good thing in this kingdom ever started.", choices: shopChoices() }];
  S.talked.bram = true;
  return lines;
}
function pellaDialogue() {
  const who = "Pella the Path-Lighter";
  if (S.act4.hearth && !S.act4.binocular) return [
    { who, text: `THE HEARTH IS LIT. The paths glow, the feast table is out, Bram is crying into flour — and I finished it, ${name()}! Your binocular. To see far things properly — and it names what it sees.` },
    { who, text: "Look through it from your Bag, anywhere. It will tell you the nearest wonder by name. Far things are just near things nobody visited yet.", choices: [
      { label: "🔭 Take the binocular", action: () => {
          S.act4.binocular = true; S.act4.m16 = 2; S.inventory.binocular = 1;
          S.inventory.gems += 25; S.inventory.honeyCake += 2;
          addStoryPage("The Hearth Remembers Visitors",
            "Bram's hearth went cold one unvisited day at a time. Oil, Morel's feast recipe, and Mend woke it — and the feast table came out, Village and Hollow together. Pella gave me a binocular that names far things. Far things are just near things nobody visited yet.");
          setTimeout(() => questToast("complete", "M16 · Relight the Hearth",
            "The Hollow feasts again. Act IV heart-places wake in any order.", "+25 gems 💎 · 2 honey cakes 🍰 · Binocular 🔭"), 650);
          AudioMagic.chestJingle(); markDirty(); refreshHud(); saveNow();
          return [{ who, text: "Go see far things, mystic. Then go visit them. That is the whole map." }]; } },
    ]}];
  if (S.act2.m6 === 0 && S.act2.m4 >= 2) return [
    { who, text: `Oh! A visitor on my path. I'm Pella. I light the Hollow paths — or I did, when there was oil and walkers. Paths are only paths if someone walks them, ${name()}.` },
    { who, text: "Can I tell you a secret? From the Hollow Rise, east of here, I once saw something gold glinting far south, deep in the forest patches. Too far to name. Nobody believed me. Will you climb the rise and look? The sign says where. Look far south, past everything.", choices: [
      { label: "I'll climb the rise and look ✨", action: () => { S.act2.m6 = 1; markDirty(); refreshHud(); questToast("new", "Something Glinting Far Away", "Climb the Hollow Rise and look far south.");
        return [{ who, text: "Really?! Follow the path east, past the unlit lanterns. Stand on the rise and look south. If it glints for you too… come tell me. Please come tell me." }]; } },
      { label: "What was it, do you think?", lines: [{ who, text: "I don't know. That's why it's a secret and not a story. Gold, far away, quiet. Climb the rise and see if it glints for you." }] },
    ]}];
  if (S.act2.m6 === 1) return [{ who, text: "The rise is east, past my unlit lanterns — follow the path and the sign. Stand up there and look far south, deep into the forest. Then come tell me what glints." }];
  if (S.act2.m6 === 2) return [
    { who, text: "You saw it. YOU SAW IT. Your face says you saw it. Gold, far south, deep in the forest — it glinted for you too!" },
    { who, text: "Then it's real, and the north— the south— the far away is a question now. Here: my hand-drawn map fragment, and gold for believing a path-lighter. Ask around, " + name() + ". Old Oak, Biscuit, Old Morel, the daisy sisters, the heron at the lake… everyone holds a piece. Elder Marigold last. She always knows the name of things.", choices: [
      { label: "I'll ask around 🤍", action: () => {
          S.act2.m6 = 3; S.act2.m7 = 1; S.inventory.gold += 35; S.inventory.mapFragment += 1;
          addStoryPage("Something Glinting Far Away",
            "Pella saw something gold, far away in the forest. She doesn't know what it was. Neither do I. Yet. So now I ask around — everyone holds a piece, and Elder Marigold comes last.");
          setTimeout(() => { questToast("complete", "Something Glinting Far Away", "It glinted for you too. It is real.", "+35 gold 🪙 · Pella\u2019s Map Fragment 🗺️"); questToast("new", "Whispers", "Ask around (0/5) — Elder Marigold last."); }, 650);
          AudioMagic.chestJingle(); markDirty(); refreshHud();
          return [{ who, text: "Ask gently, and answer when they ask you back. Listening goes both ways — that's the part everyone forgot." }];
        } },
    ]}];
  return [
    { who, text: `Pella, path-lighter of the Hollow. My lantern is unlit and my paths are dark, but I walk them anyway, ${name()}. A path walked is a path kept.` },
    { who, text: "Bram bakes for visitors who stopped coming. Old Morel remembers feasts. I remember the way. Between us, the Hollow is still here. Just… sleepy, and a little see-through.", choices: [
      { label: "What do you know, Pella?", lines: [{ who, text: "That darkness is discomfort, not a wall. And that something gold glints far south, and now you know it too. Ask around. Whispers keep." }] },
      { label: "Keep the paths, Pella 🏮", lines: [{ who, text: "Every night. When the oil comes back, I'll light them all at once and the Hollow will look like a story again." }] },
    ]}];
}
function heronDialogue() {
  const who = "Heron the Patient";
  if (S.act3.m14 >= 2 && S.act4.m17 < 2) {
    if (S.act4.waterfall) return [{ who, text: "…Listen. The lake answers again. Koi leap, the River Spirit stands in her light, and an old heron is… pleased. Stand patient with me sometime. One leg is enough." }];
    if (S.act4.m17 === 0) return [
      { who, text: `…Mystic. You came back with listening in your hands. Then hear the lake's piece, ${name()}: the waterfall did not break. Roots grew over it while nobody watched. A song with no echo dries up — the River Spirit faded to a voice.` },
      { who, text: "Untangle is a spell for later. Company is a spell for now: Captain Froth's frog crew can haul roots, if someone asks kindly. Then Mend the root-dam on the east shore. Will you?", choices: [
        { label: "💧 Restart the waterfall", action: () => { S.act4.m17 = 1; markDirty(); refreshHud();
          setTimeout(() => questToast("new", "M17 · Restart the Waterfall", "Ask Captain Froth for his frog crew."), 650);
          return [{ who, text: "…Good. Froth keeps the stream crossing. Ask kindly. Frogs confess — and haul — beautifully when asked kindly." }]; } },
      ]}];
    return [{ who, text: S.act4.crew
      ? "…The crew hauls, the roots loosen. East shore, mystic. Mend the root-dam, and let the lake hear itself again."
      : "…Captain Froth, at the crossing. His crew, your Mend, the east-shore roots. In that order, patiently." }];
  }
  if (S.act2.m7 === 1 && !S.act2.whispers.heron) return whisperLines("heron", who,
    "…You ask about the glint. I have stood here a long time, " + name() + ". I remember every fish, and I remember this: deep in the far forest, the birds go silent in a ring. Not scared-silent. Listening-silent. Something in the middle of that ring is worth a whole forest holding its breath.",
    "Answer a patient bird: can you be silent without being empty?",
    [["Silence can be listening 🪶", "…Yes. You understand. The waterfall didn't break, you know. Roots grew over it while nobody watched. Silence, unwatched, grows roots too."],
     ["I'm still learning", "…Good. Learning is the honest speed. Stand here a while sometime. The lake teaches it." ]],
    "Whisper: The Silent Ring", "Heron says the birds go silent in a ring deep in the far forest — listening-silent, not scared. Something in the middle is worth a forest holding its breath.");
  return [
    { who, text: `…Heron. I stand on one leg and remember every fish in Mirror Lake. Patience is just visiting, slowed down, ${name()}.` },
    { who, text: "The lake is still because the river stopped answering. A song with no echo dries up — ask Pip, ask the River Spirit someday. For now: wade, swim, watch. The water never harms a listener.", choices: [
      { label: "What do you know, Heron?", lines: [{ who, text: "…That the waterfall didn't break. Roots grew over it while nobody watched. Most of the fading is like that. Nothing broke. Nobody watched." }] },
      { label: "Stand patient, Heron 🪶", lines: [{ who, text: "…I shall. Come stand with me when the asking gets heavy. One leg is enough, if the heart is steady." }] },
    ]}];
}
function motherSunflowerDialogue() {
  const who = "Mother Sunflower";
  if (S.act4.sunflower) return [
    { who, text: `Little sun. There you are. I turn with the morning again, and every flower in the meadows knows which way to face. That is your doing, ${name()} — yours and three small daisies who never stopped singing.` },
    { who, text: "Plant your Seedlings kindly, mystic. A flower created and named and visited is a small bell that never goes silent. Come back and tell me their names." },
  ];
  if (S.act3.m14 < 2) return [
    { who: "Wicka “Wick”", text: "Mother Sunflower, asleep with her face turned down. She used to turn with the bell like sunlight. …She's dreaming of morning. Let her dream a little longer — Aurelia's road-home mends come first, mystic-to-be." },
  ];
  if (!S.act4.choir) return [
    { who: "Wicka “Wick”", text: "She's too deep in sleep for Mend alone — a heart-place wants company. Dai, Zia and Sy know the waking tune; daisies finish each other's sentences, remember? Ask them to sing the choir, then Mend her while they sing." },
    { who: "Mother Sunflower", text: "…which way… is morning…" },
  ];
  return [
    { who: "Dai, Zia & Sy", text: "We're singing— we're SINGING— Mother, Mother— which way is morning— THIS way— follow the small voices—" },
    { who: "Mother Sunflower", text: "…small voices… I know small voices… which way is morning, little ones…" },
    { who: "Wicka “Wick”", text: `Now, ${name()}! The choir has her listening. Mend her awake — gently, the way Aurelia taught you.`, choices: [
      { label: "✨ Mend the Mother Sunflower", action: () => wakeMotherSunflower() },
      { label: "Sing a little longer first 🌼", lines: [
        { who: "Dai, Zia & Sy", text: "Longer— louder— brighter— Mother, the meadows kept your place— every flower leaning— waiting—" },
        { who: "Wicka “Wick”", text: "She's smiling in her sleep. Ready when you are, mystic.", choices: [
          { label: "✨ Mend the Mother Sunflower", action: () => wakeMotherSunflower() },
        ] },
      ] },
    ] },
  ];
}
function wakeMotherSunflower() {
  if (!S.act4.sunflower) {
    S.act4.sunflower = true; S.act4.seedling = true;
    S.act3.m15 = 2; S.inventory.wateringCan = 1;
    applyMendVisuals();
    const m = northRefs.motherSunflower;
    sparkleBurst(m.x, terrainHeightAt(m.x, m.z) + 7.5, m.z, 0xffd166, 160, 3.4);
    sparkleBurst(m.x, terrainHeightAt(m.x, m.z) + 5, m.z, 0xff8fa3, 110, 3);
    AudioMagic.transformSwell(); setTimeout(() => AudioMagic.bell(), 1200);
    addStoryPage("Which Way Is Morning",
      "Mother Sunflower woke to the daisy choir and my Mend, and turned her face to the morning. Every flower in the meadows turned with her. She taught me Seedling: create flowers, name them, visit them.");
    setTimeout(() => questToast("complete", "M15 · Wake the Mother Sunflower",
      "The meadows remember morning. New spell: Seedling — plant flowers from your Bag.",
      "🌱 Seedling learned · 🪣 Bottomless Watering Can · 💛 Kingdom Heart grows"), 900);
    markDirty(); refreshHud(); saveNow();
  }
  return [
    { who: "Mother Sunflower", text: `…Morning. MORNING. Oh, little sun, I can feel it on my face. Which way is morning? THIS way. It was always this way — I only needed small voices to remind me.` },
    { who: "Mother Sunflower", text: `You listened a kingdom back toward itself, ${name()}. Take my gift: Seedling, the creating spell. Plant flowers where the land is lonely, name them, and visit them. A named flower is never forgotten. And take my watering can — it never empties, like visiting.` },
    { who: "Wicka “Wick”", text: "ACT IV, mystic! Regions in any order now — Hollow hearth, Mirror Lake, the old forest, and more heart-places waking as we reach them. The Kingdom Heart is on your journal. Look at it glow." },
  ];
}
function plantSeedling() { openCreator("flower"); } // lb00045 freeform creator

/* ===== lb00045 freeform creation system (Seedling + Kindling) =====
   Mix-and-match parts + colors + a name she chooses. Created flowers and
   creatures persist in the save, live in the world, talk back, and are
   recorded in the journal's Book of Creations. Replaces scripted S30-S32. */
const CREATION_COLORS = [
  ["rose", 0xff8fa3], ["sunny", 0xffd166], ["violet", 0xc77dff], ["sky", 0x74c0e8],
  ["peach", 0xffa26b], ["mint", 0x95d5b2], ["snow", 0xffffff], ["berry", 0xe2729b],
  ["lavender", 0xb8a9e8], ["coral", 0xff7f6b], ["teal", 0x4ecdc4], ["gold", 0xf2b544],
];
const FLOWER_PARTS = {
  shape: [["round", "🌸 Round petals"], ["pointy", "🌼 Pointy petals"], ["star", "⭐ Star petals"], ["bell", "🔔 Bell petals"]],
  stem: [["straight", "🌿 Straight stem"], ["curvy", "〰️ Curvy stem"], ["tall", "🌱 Tall stem"]],
  leaves: [["two", "🍃 Two leaves"], ["many", "🌿 Leafy"], ["none", "✨ No leaves"]],
  sparkle: [["yes", "✨ Sparkles"], ["no", "🌸 Plain"]],
  size: [["small", "🤏 Small"], ["medium", "🌷 Medium"], ["big", "🌻 Big"]],
};
const CREATURE_PARTS = {
  body: [["round", "🫧 Round body"], ["long", "🐛 Long body"], ["tall", "🦒 Tall body"]],
  ears: [["round", "🐻 Round ears"], ["pointy", "🦊 Pointy ears"], ["floppy", "🐰 Floppy ears"], ["none", "🥚 No ears"]],
  wings: [["none", "🐾 No wings"], ["butterfly", "🦋 Butterfly wings"], ["leaf", "🍃 Leaf wings"]],
  tail: [["none", "✨ No tail"], ["curly", "🌀 Curly tail"], ["star", "⭐ Star tail"], ["leafy", "🌿 Leafy tail"]],
  sprout: [["sprout", "🌱 Head sprout"], ["flower", "🌸 Head flower"], ["horn", "🦄 Tiny horn"], ["none", "✨ Plain head"]],
  size: [["small", "🤏 Small"], ["medium", "🐰 Medium"], ["big", "🐻 Big"]],
};
const CREATION_NAMES = {
  flower: ["Hope", "Patience", "Morning", "Listening", "Courage", "Visiting", "Kindness", "Wonder",
    "Petal", "Sunny", "Twinkle", "Brave", "Gentle", "Honey", "Rainbow", "Wish"],
  creature: ["Pip", "Sprout", "Button", "Dewdrop", "Mochi", "Puddle", "Biscuit Jr.", "Twinkle",
    "Fern", "Pebble", "Honey", "Wisp", "Clover", "Bubble", "Socks", "Mumble"],
};
const creationColorHex = name => (CREATION_COLORS.find(c => c[0] === name) || CREATION_COLORS[0])[1];
const creationColorCss = name => "#" + creationColorHex(name).toString(16).padStart(6, "0");
function defaultCreationDraft(kind) {
  return kind === "flower"
    ? { kind, name: "", shape: "round", stem: "straight", leaves: "two", sparkle: "yes",
        size: "medium", color: "rose", color2: "sunny" }
    : { kind, name: "", body: "round", ears: "round", wings: "none", tail: "curly",
        sprout: "sprout", size: "medium", color: "mint", color2: "snow" };
}
function randomCreationDraft(kind) {
  const d = defaultCreationDraft(kind), pick = a => a[Math.floor(Math.random() * a.length)][0];
  const parts = kind === "flower" ? FLOWER_PARTS : CREATURE_PARTS;
  for (const k of Object.keys(parts)) d[k] = pick(parts[k]);
  d.color = pick(CREATION_COLORS); d.color2 = pick(CREATION_COLORS);
  d.name = CREATION_NAMES[kind][Math.floor(Math.random() * CREATION_NAMES[kind].length)];
  return d;
}
const creationFlowers = () => (S.creations || []).filter(c => c.kind === "flower");
const creationCreatures = () => (S.creations || []).filter(c => c.kind === "creature");
function gardenBest() { // most created flowers in one region (S32)
  const by = {};
  for (const f of creationFlowers()) by[f.region || "the wilds"] = (by[f.region || "the wilds"] || 0) + 1;
  const top = Object.entries(by).sort((a, b) => b[1] - a[1])[0];
  return top ? { region: top[0], count: top[1] } : { region: "", count: 0 };
}
/* Where may she create? Outdoors, on land, not in a doorway/wall/water. */
function creationSpot() {
  const x = player.position.x + Math.sin(player.rotation.y) * 2.0;
  const z = player.position.z + Math.cos(player.rotation.y) * 2.0;
  if (inAnyInterior(player.position.x, player.position.z) || x > 1000)
    return { ok: false, why: "Creations need open sky, brave reader — step outside first. 🌤️" };
  if (x < WORLD_BOUNDS.minX + 2 || x > WORLD_BOUNDS.maxX - 2 || z < WORLD_BOUNDS.minZ + 2 || z > WORLD_BOUNDS.maxZ - 2)
    return { ok: false, why: "The road ends here — creations deserve room to live. Walk back a little. 🌿" };
  const w = waterAt(x, z, S.fountainRepaired);
  if (w.state !== "dry" && !w.ice)
    return { ok: false, why: "Too wet there! Creations like dry, kind ground. Try the shore. 💧" };
  for (const c of colliders)
    if (Math.hypot(x - c.x, z - c.z) < c.r + 0.55)
      return { ok: false, why: "Something already lives right there. A step to the side, and try again. 🌿" };
  return { ok: true, x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10 };
}
const creationLive = []; // {rec, g, head?, phase, home:{x,z}, heading, hop}
function makeCreatedFlower(rec) {
  const sc = rec.size === "small" ? 0.95 : rec.size === "big" ? 1.9 : 1.4;
  const g = new THREE.Group();
  g.position.set(rec.x, terrainHeightAt(rec.x, rec.z), rec.z); g.scale.setScalar(sc);
  const stemH = rec.stem === "tall" ? 1.45 : 1.0;
  const stemMat = mat(0x4d9c58);
  if (rec.stem === "curvy") {
    for (let i = 0; i < 4; i++) {
      const seg = mesh(new THREE.CylinderGeometry(0.045, 0.055, stemH / 4 + 0.05, 8), stemMat,
        Math.sin(i * 1.1) * 0.13, (i + 0.5) * stemH / 4, 0);
      seg.rotation.z = Math.cos(i * 1.1) * 0.35; g.add(seg);
    }
  } else g.add(mesh(new THREE.CylinderGeometry(0.045, 0.07, stemH, 8), stemMat, 0, stemH / 2, 0));
  const leafCount = rec.leaves === "many" ? 5 : rec.leaves === "two" ? 2 : 0;
  for (let i = 0; i < leafCount; i++) {
    const s = i % 2 ? 1 : -1, a = i * 1.26;
    const leaf = mesh(new THREE.SphereGeometry(0.3, 12, 8), mat(0x63c273),
      Math.cos(a) * 0.3, 0.3 + i * 0.13, Math.sin(a) * 0.3);
    leaf.scale.set(1.4, 0.22, 0.55); leaf.rotation.y = -a; leaf.rotation.z = s * 0.4; g.add(leaf);
  }
  const head = new THREE.Group();
  head.position.set(rec.stem === "curvy" ? Math.sin(3 * 1.1) * 0.13 : 0, stemH + 0.12, 0);
  const petalMat = mat(creationColorHex(rec.color),
    rec.sparkle === "yes" ? { emissive: creationColorHex(rec.color), emissiveIntensity: 0.35 } : {});
  const n = rec.shape === "star" ? 6 : rec.shape === "bell" ? 5 : 8;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    let p;
    if (rec.shape === "pointy" || rec.shape === "star") {
      p = mesh(new THREE.ConeGeometry(0.17, 0.62, 8), petalMat, Math.cos(a) * 0.5, 0, Math.sin(a) * 0.5);
      const holder = new THREE.Group(); holder.rotation.y = -a;
      p.position.set(0.52, 0, 0); p.rotation.set(0, 0, -Math.PI / 2); holder.add(p); head.add(holder);
      continue;
    }
    p = mesh(new THREE.SphereGeometry(0.3, 14, 10), petalMat, Math.cos(a) * 0.42, 0, Math.sin(a) * 0.42);
    if (rec.shape === "bell") { p.scale.set(0.85, 1.15, 0.85); p.position.y = -0.18; }
    else p.scale.set(1.25, 0.32, 0.8);
    p.rotation.y = -a; head.add(p);
  }
  head.add(mesh(new THREE.SphereGeometry(0.3, 16, 12), mat(creationColorHex(rec.color2)), 0, 0.08, 0));
  // a tiny kind face on the center — created things talk, so they smile
  [-1, 1].forEach(s => head.add(mesh(new THREE.SphereGeometry(0.045, 8, 8), mat(0x2a2a3a), s * 0.11, 0.2, 0.26, false)));
  head.rotation.x = 0.5;
  g.add(head);
  if (rec.sparkle === "yes") {
    const halo = mesh(new THREE.SphereGeometry(0.85, 14, 10),
      new THREE.MeshBasicMaterial({ color: creationColorHex(rec.color), transparent: true, opacity: 0.16,
        blending: THREE.AdditiveBlending, depthWrite: false }), head.position.x, stemH + 0.12, 0, false);
    halo.renderOrder = 18; g.add(halo);
  }
  scene.add(g);
  return { g, head };
}
function makeCreatedCreature(rec) {
  const sc = rec.size === "small" ? 0.75 : rec.size === "big" ? 1.45 : 1.05;
  const g = new THREE.Group();
  g.position.set(rec.x, terrainHeightAt(rec.x, rec.z), rec.z); g.scale.setScalar(sc);
  const bodyMat = mat(creationColorHex(rec.color));
  const bellyMat = mat(creationColorHex(rec.color2));
  const body = mesh(new THREE.SphereGeometry(0.55, 18, 14), bodyMat, 0, 0.62, 0);
  if (rec.body === "long") body.scale.set(0.85, 0.8, 1.5);
  else if (rec.body === "tall") body.scale.set(0.85, 1.35, 0.9);
  g.add(body);
  const belly = mesh(new THREE.SphereGeometry(0.4, 14, 10), bellyMat, 0, 0.52, 0.3, false);
  belly.scale.set(0.85, 1, 0.55); g.add(belly);
  const headY = rec.body === "tall" ? 1.55 : 1.18;
  const head = new THREE.Group(); head.position.set(0, headY, rec.body === "long" ? 0.55 : 0.18); g.add(head);
  head.add(mesh(new THREE.SphereGeometry(0.42, 18, 14), bodyMat, 0, 0, 0));
  [-1, 1].forEach(s => {
    head.add(mesh(new THREE.SphereGeometry(0.07, 10, 8), mat(0x2a2a3a), s * 0.16, 0.08, 0.37, false));
    const cheek = mesh(new THREE.SphereGeometry(0.09, 10, 8), mat(0xffb3c6), s * 0.3, -0.08, 0.32, false);
    cheek.scale.set(1, 0.7, 0.5); head.add(cheek);
    if (rec.ears === "round") {
      const ear = mesh(new THREE.SphereGeometry(0.17, 12, 10), bodyMat, s * 0.32, 0.38, 0);
      ear.scale.set(1, 1, 0.55); head.add(ear);
      head.add(mesh(new THREE.SphereGeometry(0.09, 10, 8), bellyMat, s * 0.32, 0.38, 0.08, false));
    } else if (rec.ears === "pointy") {
      const ear = mesh(new THREE.ConeGeometry(0.15, 0.45, 10), bodyMat, s * 0.26, 0.48, 0);
      ear.rotation.z = -s * 0.25; head.add(ear);
    } else if (rec.ears === "floppy") {
      const ear = mesh(new THREE.SphereGeometry(0.16, 12, 10), bodyMat, s * 0.44, 0.05, 0);
      ear.scale.set(0.55, 1.9, 0.8); ear.rotation.z = s * 0.35; head.add(ear);
    }
    // little feet
    const foot = mesh(new THREE.SphereGeometry(0.17, 12, 8), bellyMat, s * 0.28, 0.1, 0.32);
    foot.scale.set(1, 0.55, 1.3); g.add(foot);
    // arms
    const arm = mesh(new THREE.SphereGeometry(0.14, 10, 8), bodyMat, s * 0.58, 0.72, 0.12);
    arm.scale.set(0.6, 1.5, 0.6); arm.rotation.z = s * 0.5; g.add(arm);
    if (rec.wings !== "none") {
      const wing = mesh(new THREE.SphereGeometry(0.42, 14, 10),
        mat(rec.wings === "leaf" ? 0x63c273 : creationColorHex(rec.color2),
          { transparent: true, opacity: 0.85, emissive: creationColorHex(rec.color2), emissiveIntensity: 0.25 }),
        s * 0.62, 1.0, -0.32, false);
      wing.scale.set(1.25, 0.75, 0.14); wing.rotation.z = s * 0.55; wing.rotation.y = s * 0.5;
      wing.name = "wing" + s; g.add(wing);
    }
  });
  head.add(mesh(new THREE.SphereGeometry(0.06, 8, 8), mat(0xe2729b), 0, -0.04, 0.42, false)); // nose
  if (rec.sprout === "sprout" || rec.sprout === "flower") {
    head.add(mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.3, 6), mat(0x4d9c58), 0, 0.52, 0, false));
    if (rec.sprout === "sprout") [-1, 1].forEach(s => {
      const lf = mesh(new THREE.SphereGeometry(0.14, 10, 8), mat(0x63c273), s * 0.13, 0.68, 0, false);
      lf.scale.set(1.4, 0.35, 0.7); lf.rotation.z = s * 0.6; head.add(lf);
    });
    else for (let i = 0; i < 6; i++) {
      const a = i / 6 * Math.PI * 2;
      const p = mesh(new THREE.SphereGeometry(0.1, 10, 8), mat(creationColorHex(rec.color2)),
        Math.cos(a) * 0.15, 0.7, Math.sin(a) * 0.15, false);
      p.scale.set(1.2, 0.4, 0.8); head.add(p);
    }
  } else if (rec.sprout === "horn") {
    const horn = mesh(new THREE.ConeGeometry(0.1, 0.42, 10),
      mat(0xf2b544, { emissive: 0xf2b544, emissiveIntensity: 0.5 }), 0, 0.58, 0.08, false);
    horn.rotation.x = 0.25; head.add(horn);
  }
  if (rec.tail === "curly") {
    for (let i = 0; i < 4; i++) {
      const a = i * 1.5;
      g.add(mesh(new THREE.SphereGeometry(0.11 - i * 0.015, 10, 8), bellyMat,
        Math.cos(a) * 0.16, 0.55 + i * 0.13, -0.55 - Math.sin(a) * 0.1, false));
    }
  } else if (rec.tail === "star") {
    const st = mesh(new THREE.OctahedronGeometry(0.24),
      mat(0xffd166, { emissive: 0xffd166, emissiveIntensity: 0.7 }), 0, 0.85, -0.72, false);
    st.name = "startail"; g.add(st);
    g.add(mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.4, 6), bodyMat, 0, 0.6, -0.55, false));
  } else if (rec.tail === "leafy") {
    for (let i = 0; i < 3; i++) {
      const lf = mesh(new THREE.SphereGeometry(0.2, 10, 8), mat(0x63c273), (i - 1) * 0.2, 0.75 + (i === 1 ? 0.18 : 0), -0.62, false);
      lf.scale.set(0.7, 1.5, 0.35); lf.rotation.x = -0.5; lf.rotation.z = (i - 1) * 0.5; g.add(lf);
    }
  }
  scene.add(g);
  return { g, head };
}
function creationDialogue(rec) {
  rec.visits = (rec.visits || 0) + 1; markDirty(); saveNow();
  const region = rec.region || "the wilds";
  const seasonWord = { spring: "Spring tickles my roots in the nicest way.",
    summer: "Summer! I am basically a tiny sun with manners.",
    autumn: "Autumn smells like stories. I practice my orange.",
    winter: "Winter is slow, not sad. I dream under the snow." }[currentSeason.id];
  if (rec.kind === "flower") return [
    { who: `${rec.name} the Flower 🌸`, text: rec.visits <= 1
      ? `Hello, ${name()}! You made me — ${rec.color} petals, ${rec.shape} ones, right here in ${region}. I have been practicing saying hello. Hello!`
      : `${name()}! Visit number ${rec.visits}. ${seasonWord} ${region} is home, and you are my favorite weather.` },
    { who: `${rec.name} the Flower 🌸`, text: "Creations love visiting most of all. Plant me a neighbor sometime? Flowers gossip kindly about gardeners.",
      choices: [
        { label: "🌱 Plant a neighbor", action: () => { setTimeout(() => openCreator("flower"), 350);
            return [{ who: `${rec.name} the Flower 🌸`, text: "A neighbor! Make them any color. I will introduce everyone." }]; } },
        { label: "💛 Just visiting", lines: [{ who: `${rec.name} the Flower 🌸`,
          text: "Just visiting is my favorite kind. Come back whenever — I will be here, blooming at you." }] },
      ] },
  ];
  return [
    { who: `${rec.name} ✨`, text: rec.visits <= 1
      ? `Hi hi hi, ${name()}! You kindled me and I chose ${region} as home. I hop when I am happy. I am happy a LOT.`
      : `${name()}! Visit ${rec.visits}! ${seasonWord} I told the neighbors you were coming. They said 'we know, you hop louder.'` },
    { who: `${rec.name} ✨`, text: "Make me a friend sometime? Creatures choose their homes, but friends make homes homier.",
      choices: [
        { label: "✨ Kindle a friend", action: () => { setTimeout(() => openCreator("creature"), 350);
            return [{ who: `${rec.name} ✨`, text: "A FRIEND. Any ears. Any wings. I will share my best hopping spot." }]; } },
        { label: "💛 Just visiting", lines: [{ who: `${rec.name} ✨`,
          text: "Visiting! Best spell there is. Hop with me a little before you go?" }] },
      ] },
  ];
}
function spawnCreation(rec) {
  const made = rec.kind === "flower" ? makeCreatedFlower(rec) : makeCreatedCreature(rec);
  const live = { rec, g: made.g, head: made.head, phase: Math.random() * 6.28,
    home: { x: rec.x, z: rec.z }, heading: Math.random() * 6.28, hop: 0, wanderT: 0 };
  creationLive.push(live);
  interactables.push({ id: "creation-" + rec.id, priority: 2.7,
    label: () => rec.kind === "flower" ? `💬 Talk to ${rec.name} the Flower` : `💬 Talk to ${rec.name}`,
    pos: () => live.g.position.clone().add(new THREE.Vector3(0, 1.2, 0)), r: 3.4,
    act: () => { live.hop = 1;
      startDialogue(creationDialogue(rec), live.g.position.clone().add(new THREE.Vector3(0, 2.2, 0))); } });
  return live;
}
function restoreCreations() {
  for (const live of creationLive) scene.remove(live.g);
  creationLive.length = 0;
  for (let i = interactables.length - 1; i >= 0; i--)
    if (String(interactables[i].id).startsWith("creation-")) interactables.splice(i, 1);
  for (const rec of (S.creations || [])) spawnCreation(rec);
  window.__plantedFlowers = creationLive.filter(l => l.rec.kind === "flower").map(l => l.g);
}
const restorePlanted = restoreCreations; // lb00045: creations are the source now
function updateCreations(dt, t) {
  for (const live of creationLive) {
    const { rec, g } = live;
    const dPlayer = Math.hypot(player.position.x - g.position.x, player.position.z - g.position.z);
    if (dPlayer > 90) continue; // far creations rest (perf budget)
    if (rec.kind === "flower") {
      g.rotation.z = Math.sin(t * 1.4 + live.phase) * 0.06; // sway
      if (live.head) live.head.rotation.y = Math.sin(t * 0.7 + live.phase) * 0.25;
      continue;
    }
    // creatures live: wander near home, hop, face the girl when she visits
    live.wanderT -= dt;
    if (live.wanderT <= 0) { live.wanderT = 2 + Math.random() * 3;
      live.heading = Math.random() * Math.PI * 2; }
    if (dPlayer < 6) { // visiting: face her, happy hops
      g.rotation.y = Math.atan2(player.position.x - g.position.x, player.position.z - g.position.z);
      live.hop = Math.max(live.hop, 0.4);
    } else {
      const dx = live.home.x - g.position.x, dz = live.home.z - g.position.z;
      if (Math.hypot(dx, dz) > 7) live.heading = Math.atan2(dx, dz); // home is home
      g.position.x += Math.sin(live.heading) * dt * 1.1;
      g.position.z += Math.cos(live.heading) * dt * 1.1;
      g.rotation.y = live.heading;
    }
    live.hop = Math.max(0, live.hop - dt * 1.4);
    const hopY = Math.abs(Math.sin(t * 6 + live.phase)) * (0.12 + live.hop * 0.35);
    g.position.y = terrainHeightAt(g.position.x, g.position.z) + hopY;
    if (live.head) live.head.rotation.z = Math.sin(t * 2.2 + live.phase) * 0.08;
    g.traverse(o => { if (o.name && o.name.startsWith("wing"))
      o.rotation.x = Math.sin(t * 9 + live.phase) * 0.45; });
  }
}
/* Quest hooks: real creations complete S30/S31/S32 (no scripted spots). */
function creationQuestHooks(rec) {
  const st30 = S.sideQuests.s30, st31 = S.sideQuests.s31, st32 = S.sideQuests.s32;
  if (rec.kind === "flower" && st30 && !st30.done && st30.step === 1) {
    st30.step = 2;
    setTimeout(() => toast(`🌱 First Flower: ${rec.name} blooms in ${rec.region}! Return to Mother Sunflower 🌻`, 5600), 900);
  }
  if (rec.kind === "creature" && st31 && !st31.done && st31.step === 1) {
    st31.step = 2;
    setTimeout(() => toast(`✨ First Creature: ${rec.name} chose ${rec.region}! Meet at Rainbow Meadows, then return to Gardener Frost ❄️`, 5600), 900);
  }
  if (rec.kind === "flower" && st32 && !st32.done && st32.step >= 1) {
    const best = gardenBest();
    if (best.count >= 10) { st32.step = 4;
      setTimeout(() => toast(`🌷 A Garden of Her Own: ten created flowers in ${best.region}! Return to Widow Hazel 🏡`, 5600), 900);
    } else setTimeout(() => toast(`🌷 Garden: ${best.count}/10 created flowers in ${best.region}. Keep planting there!`, 4600), 900);
  }
}
function createFromDraft(draft) {
  const spot = creationSpot();
  if (!spot.ok) { toast(spot.why, 5200); return null; }
  const cap = draft.kind === "flower" ? 80 : 40;
  const count = draft.kind === "flower" ? creationFlowers().length : creationCreatures().length;
  if (count >= cap) { toast(draft.kind === "flower"
    ? "🌱 The kingdom is full of your flowers, mystic. Visit them!"
    : "✨ So many creature friends already! Visit them — they hop louder when you do.", 5200); return null; }
  const name = (draft.name || "").replace(/[<>&"]/g, "").trim().slice(0, 18) ||
    CREATION_NAMES[draft.kind][(S.creations || []).length % CREATION_NAMES[draft.kind].length];
  const region = regionAt(spot.x, spot.z);
  const rec = { ...draft, name, id: "c" + Date.now().toString(36) + Math.floor(Math.random() * 999),
    x: spot.x, z: spot.z, region: region ? region.name : "the wilds",
    born: Math.floor(S.dayFloat || 0), visits: 0 };
  S.creations = S.creations || []; S.creations.push(rec);
  if (rec.kind === "flower") S.act4.planted.push({ x: rec.x, z: rec.z, c: creationColorHex(rec.color), n: rec.name });
  spawnCreation(rec);
  sparkleBurst(rec.x, terrainHeightAt(rec.x, rec.z) + 1.8, rec.z,
    creationColorHex(rec.color), 110, 2.4);
  AudioMagic.mendChime();
  creationQuestHooks(rec);
  markDirty(); refreshHud(); saveNow();
  return rec;
}
/* ---- Creator panel: touch chips + keyboard focus, live 2D preview ---- */
let creatorDraft = null;
function drawCreationPreview(cv, d) {
  const ctx = cv.getContext("2d"); if (!ctx) return;
  const W = cv.width, H = cv.height;
  ctx.clearRect(0, 0, W, H);
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, "#bfe8ff"); sky.addColorStop(1, "#eaffea");
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#95d5b2"; ctx.beginPath(); ctx.ellipse(W / 2, H + 30, W * 0.75, 70, 0, 0, 7); ctx.fill();
  const cx = W / 2, ground = H - 34;
  const col = creationColorCss(d.color), col2 = creationColorCss(d.color2);
  const sc = d.size === "small" ? 0.75 : d.size === "big" ? 1.3 : 1;
  if (d.kind === "flower") {
    const stemH = (d.stem === "tall" ? 120 : 88) * sc;
    ctx.strokeStyle = "#4d9c58"; ctx.lineWidth = 7; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(cx, ground);
    if (d.stem === "curvy") ctx.quadraticCurveTo(cx - 34, ground - stemH / 2, cx + 8, ground - stemH);
    else ctx.lineTo(cx, ground - stemH);
    ctx.stroke();
    const leafN = d.leaves === "many" ? 5 : d.leaves === "two" ? 2 : 0;
    ctx.fillStyle = "#63c273";
    for (let i = 0; i < leafN; i++) {
      const s = i % 2 ? 1 : -1, y = ground - 18 - i * 16;
      ctx.beginPath(); ctx.ellipse(cx + s * 26, y, 26, 10, s * -0.5, 0, 7); ctx.fill();
    }
    const hy = ground - stemH - 8, hx = d.stem === "curvy" ? cx + 8 : cx;
    const n = d.shape === "star" ? 6 : d.shape === "bell" ? 5 : 8;
    ctx.fillStyle = col;
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2, px = hx + Math.cos(a) * 38 * sc, py = hy + Math.sin(a) * 38 * sc;
      ctx.save(); ctx.translate(px, py); ctx.rotate(a);
      ctx.beginPath();
      if (d.shape === "pointy" || d.shape === "star") {
        ctx.moveTo(30 * sc, 0); ctx.lineTo(-8, -13 * sc); ctx.lineTo(-8, 13 * sc); ctx.closePath();
      } else if (d.shape === "bell") ctx.ellipse(0, 8, 17 * sc, 26 * sc, 0, 0, 7);
      else ctx.ellipse(0, 0, 27 * sc, 17 * sc, 0, 0, 7);
      ctx.fill(); ctx.restore();
    }
    ctx.fillStyle = col2; ctx.beginPath(); ctx.arc(hx, hy, 27 * sc, 0, 7); ctx.fill();
    ctx.fillStyle = "#2a2a3a";
    [-9, 9].forEach(dx => { ctx.beginPath(); ctx.arc(hx + dx * sc, hy - 4, 3.4, 0, 7); ctx.fill(); });
    ctx.strokeStyle = "#2a2a3a"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(hx, hy + 4, 10 * sc, 0.25, Math.PI - 0.25); ctx.stroke();
    if (d.sparkle === "yes") { ctx.fillStyle = "#ffd166"; ctx.font = "22px serif";
      [[-70, -70], [62, -52], [-52, 6], [74, 18]].forEach(([dx, dy]) => ctx.fillText("✦", hx + dx, hy + dy)); }
  } else {
    const by = ground - 62 * sc;
    if (d.wings !== "none") { ctx.fillStyle = d.wings === "leaf" ? "#63c273" : col2;
      [-1, 1].forEach(s => { ctx.beginPath();
        ctx.ellipse(cx + s * 66 * sc, by - 34 * sc, 44 * sc, 24 * sc, s * 0.6, 0, 7); ctx.fill(); }); }
    if (d.tail === "curly") { ctx.strokeStyle = col2; ctx.lineWidth = 9;
      ctx.beginPath(); ctx.arc(cx + 58 * sc, by + 16, 20 * sc, 0, 5.2); ctx.stroke(); }
    if (d.tail === "star") { ctx.fillStyle = "#ffd166"; ctx.font = `${40 * sc}px serif`;
      ctx.fillText("★", cx + 52 * sc, by - 6); }
    if (d.tail === "leafy") { ctx.fillStyle = "#63c273";
      [-1, 0, 1].forEach(i => { ctx.beginPath();
        ctx.ellipse(cx + (52 + i * 12) * sc, by - 14 * sc, 12 * sc, 28 * sc, i * 0.5, 0, 7); ctx.fill(); }); }
    ctx.fillStyle = col; ctx.beginPath();
    if (d.body === "long") ctx.ellipse(cx, by, 72 * sc, 48 * sc, 0, 0, 7);
    else if (d.body === "tall") ctx.ellipse(cx, by - 16 * sc, 48 * sc, 72 * sc, 0, 0, 7);
    else ctx.ellipse(cx, by, 56 * sc, 54 * sc, 0, 0, 7);
    ctx.fill();
    ctx.fillStyle = col2; ctx.beginPath(); ctx.ellipse(cx, by + 20 * sc, 34 * sc, 30 * sc, 0, 0, 7); ctx.fill();
    const hy = by - (d.body === "tall" ? 96 : 72) * sc;
    ctx.fillStyle = col;
    [-1, 1].forEach(s => {
      if (d.ears === "round") { ctx.beginPath(); ctx.arc(cx + s * 34 * sc, hy - 30 * sc, 17 * sc, 0, 7); ctx.fill(); }
      else if (d.ears === "pointy") { ctx.beginPath();
        ctx.moveTo(cx + s * 16 * sc, hy - 34 * sc); ctx.lineTo(cx + s * 36 * sc, hy - 76 * sc);
        ctx.lineTo(cx + s * 46 * sc, hy - 28 * sc); ctx.closePath(); ctx.fill(); }
      else if (d.ears === "floppy") { ctx.beginPath();
        ctx.ellipse(cx + s * 48 * sc, hy + 8, 14 * sc, 38 * sc, s * 0.3, 0, 7); ctx.fill(); }
    });
    ctx.beginPath(); ctx.arc(cx, hy, 42 * sc, 0, 7); ctx.fill();
    if (d.sprout === "sprout") { ctx.fillStyle = "#63c273";
      [-1, 1].forEach(s => { ctx.beginPath();
        ctx.ellipse(cx + s * 15 * sc, hy - 52 * sc, 17 * sc, 8 * sc, s * -0.6, 0, 7); ctx.fill(); }); }
    else if (d.sprout === "flower") { ctx.fillStyle = col2;
      for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * 15 * sc, hy - 50 * sc + Math.sin(a) * 15 * sc, 11 * sc, 0, 7); ctx.fill(); } }
    else if (d.sprout === "horn") { ctx.fillStyle = "#f2b544"; ctx.beginPath();
      ctx.moveTo(cx - 9, hy - 38 * sc); ctx.lineTo(cx, hy - 84 * sc); ctx.lineTo(cx + 9, hy - 38 * sc);
      ctx.closePath(); ctx.fill(); }
    ctx.fillStyle = "#2a2a3a";
    [-15, 15].forEach(dx => { ctx.beginPath(); ctx.arc(cx + dx * sc, hy - 4, 4.6, 0, 7); ctx.fill(); });
    ctx.fillStyle = "#ffb3c6";
    [-30, 30].forEach(dx => { ctx.beginPath(); ctx.ellipse(cx + dx * sc, hy + 10, 10, 7, 0, 0, 7); ctx.fill(); });
    ctx.strokeStyle = "#2a2a3a"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(cx, hy + 8, 12 * sc, 0.25, Math.PI - 0.25); ctx.stroke();
    ctx.fillStyle = col2;
    [-28, 28].forEach(dx => { ctx.beginPath();
      ctx.ellipse(cx + dx * sc, ground - 4, 19 * sc, 9 * sc, 0, 0, 7); ctx.fill(); });
  }
}
function openCreator(kind) {
  if (kind === "flower" && !S.act4.seedling) {
    toast("🌱 Seedling comes from the Mother Sunflower, once she wakes (M15).", 5200); return; }
  if (kind === "creature" && !S.act4.kindling) {
    toast("✨ Kindling comes from Gardener Frost in the Frozen Garden (M20).", 5200); return; }
  if (dialogue) return;
  creatorDraft = creatorDraft && creatorDraft.kind === kind ? creatorDraft : defaultCreationDraft(kind);
  const d = creatorDraft;
  const parts = kind === "flower" ? FLOWER_PARTS : CREATURE_PARTS;
  const partRows = Object.entries(parts).map(([key, opts]) => `
    <div class="create-row"><span class="create-label">${key}</span><div class="chip-row">
    ${opts.map(([v, label]) => `<button type="button" class="chip ${d[key] === v ? "on" : ""}"
      data-part="${key}" data-value="${v}">${label}</button>`).join("")}</div></div>`).join("");
  const colorRow = (key, label) => `
    <div class="create-row"><span class="create-label">${label}</span><div class="chip-row">
    ${CREATION_COLORS.map(([v]) => `<button type="button" class="swatch ${d[key] === v ? "on" : ""}"
      data-part="${key}" data-value="${v}" title="${v}" aria-label="${label} ${v}"
      style="background:${creationColorCss(v)}"></button>`).join("")}</div></div>`;
  openPanel(kind === "flower" ? "🌱 Create a Flower — Seedling" : "✨ Create a Creature — Kindling", `
    <div class="create-wrap">
      <canvas id="createPreview" width="300" height="240"></canvas>
      <div class="create-controls">
        ${partRows}
        ${colorRow("color", kind === "flower" ? "petals" : "body")}
        ${colorRow("color2", kind === "flower" ? "center" : "belly")}
        <div class="create-row"><span class="create-label">name</span>
          <input id="createName" maxlength="18" placeholder="Name your creation…" value="${(d.name || "").replace(/"/g, "&quot;")}"
            autocomplete="off" autocapitalize="words" enterkeyhint="go">
          <button type="button" class="chip" id="createNameDice">🎲 Name</button>
          <button type="button" class="chip" id="createRandom">🎲 Surprise me</button>
        </div>
        <p class="empty-note" id="createSpotNote"></p>
        <button type="button" id="createGo">${kind === "flower" ? "🌱 Plant it here!" : "✨ Kindle it here!"}</button>
        <p class="empty-note">It will live right where you're standing, talk back when you visit,
        and be written in your journal's Book of Creations. ${kind === "flower"
          ? creationFlowers().length + " flowers planted so far." : creationCreatures().length + " creatures kindled so far."}</p>
      </div>
    </div>`);
  const preview = () => { const cv = $("createPreview"); if (cv) drawCreationPreview(cv, creatorDraft);
    const spot = creationSpot(); const note = $("createSpotNote");
    if (note) note.textContent = spot.ok
      ? `📍 It will live in ${(regionAt(spot.x, spot.z) || {}).name || "the wilds"}, right in front of you.`
      : "📍 " + spot.why; };
  document.querySelectorAll("[data-part]").forEach(b => b.onclick = () => {
    creatorDraft[b.dataset.part] = b.dataset.value; AudioMagic.blip(true);
    document.querySelectorAll(`[data-part="${b.dataset.part}"]`).forEach(x =>
      x.classList.toggle("on", x === b));
    preview(); });
  const nameInput = $("createName");
  if (nameInput) nameInput.oninput = () => { creatorDraft.name = nameInput.value; };
  const dice = $("createNameDice");
  if (dice) dice.onclick = () => {
    creatorDraft.name = CREATION_NAMES[kind][Math.floor(Math.random() * CREATION_NAMES[kind].length)];
    if (nameInput) nameInput.value = creatorDraft.name; };
  const rnd = $("createRandom");
  if (rnd) rnd.onclick = () => { creatorDraft = randomCreationDraft(kind); openCreator(kind); };
  const go = $("createGo");
  if (go) go.onclick = () => {
    if (nameInput) creatorDraft.name = nameInput.value;
    const rec = createFromDraft(creatorDraft);
    if (!rec) { preview(); return; }
    creatorDraft = defaultCreationDraft(kind);
    closePanel();
    toast(rec.kind === "flower"
      ? `🌱 You planted <b>${rec.name}</b> in ${rec.region}! Talk to ${rec.name} — created things talk back.`
      : `✨ You kindled <b>${rec.name}</b>! ${rec.name} lives in ${rec.region} now. Talk to your new friend!`, 6200);
    setTimeout(() => { if (!dialogue) {
      const live = creationLive.find(l => l.rec.id === rec.id);
      if (live) startDialogue(creationDialogue(rec),
        live.g.position.clone().add(new THREE.Vector3(0, 2.2, 0))); } }, 900);
  };
  preview();
}
function bookOfCreationsHtml() {
  const list = S.creations || [];
  if (!list.length) return `<h3>🌱 Book of Creations</h3>
    <p class="empty-note">Nothing created yet. Seedling (Mother Sunflower) plants flowers you design;
    Kindling (Gardener Frost) makes creature friends. Press <b>C</b> or tap ✨ Create.</p>`;
  return `<h3>🌱 Book of Creations (${list.length})</h3>` + list.map(c => `
    <div class="story-page"><b>${c.kind === "flower" ? "🌸" : "✨"} ${c.name}</b> — ${c.kind},
    ${c.color}${c.kind === "flower" ? ` ${c.shape} petals` : `, ${c.ears} ears${c.wings !== "none" ? ", " + c.wings + " wings" : ""}`},
    living in ${c.region}. Visited ${c.visits || 0} time${(c.visits || 0) === 1 ? "" : "s"}.</div>`).join("");
}

function daisiesDialogue() {
  const who = "Dai, Zia & Sy";
  if (S.act3.m14 >= 2 && !S.act4.choir && !S.act4.sunflower) return [
    { who, text: `A MYSTIC— violet and gold— the bracelet HUMS— ${name()}, you found her— you actually— tell us everything— no wait, you have a face— a quest face—` },
    { who, text: "Mother Sunflower— face down— dreaming of morning— we remember the tune— daisies ALWAYS remember— sing her awake with Mend, that's the way— company plus listening—", choices: [
      { label: "Sing the daisy choir 🌼", action: () => {
          S.act4.choir = true; applyMendVisuals();
          sparkleBurst(-28, terrainHeightAt(-28, -62) + 6, -62, 0xffffff, 90, 3);
          AudioMagic.groveSwell();
          setTimeout(() => questToast("new", "M15 · The Daisy Choir Sings",
            "A ring of daisies is singing around the Mother Sunflower in Rainbow Meadows. Mend her awake."), 700);
          markDirty(); refreshHud(); saveNow();
          return [{ who, text: "SINGING— we're going— west meadows— ring around Mother— small voices, BIG tune— come and Mend her, mystic— we'll keep singing till she smiles—" }];
        } },
      { label: "Tell me about Mother first", lines: [
        { who, text: "She turned with the bell— like sunlight— so we all knew morning— then the visiting stopped— and she turned down— and dreamed— nobody sang— that's the whole fading, in flower form—" },
      ] },
    ] },
  ];
  if (S.act4.choir && !S.act4.sunflower) return [
    { who, text: "Still singing— west meadows— around Mother— go on, mystic— Mend her awake— our voices are getting hoarse in a cute way—" },
  ];
  if (S.act2.m7 === 1 && !S.act2.whispers.daisies) return whisperLines("daisies", who,
    "Oh, the glint— we know— we sort of know— the unicorns dream of someone. The herd at the meadows' far edge, they dream in silver, and in the dream someone walks every region and the bell— the bell sings— and they wake up and can't say her name. Flowers lean toward the far forest when the wind is right. We lean. Look, we're leaning.",
    "Quick, answer us— do dreams count as knowing?",
    [["Dreams are a kind of knowing 🌼", "YES— see, she gets it— dreams are roots, knowing is the flower— you are our favorite reader— tell Poppy we said that."],
     ["Dreams are clues, at least", "Clues— good word— silver clues— gather five, ask the old fairy last, that's how flower gossip works too."]],
    "Whisper: Unicorn Dreams", "The daisy sisters say the unicorn herd dreams of someone in silver — someone who walked every region when the bell sang. They wake and can't say her name. Flowers lean toward the far forest. So do I, now.");
  return [
    { who, text: `A visitor— a reader— a listener! We're Dai— Zia— and Sy. Daisy chain sisters. We finish— each other's— sentences. It's why we're still bright, ${name()}. We never stopped talking to each other.` },
    { who, text: "That's the whole secret, probably— visiting, talking, noticing— flowers figured it out— fairies are catching up— no offense to Wick.", choices: [
      { label: "What do daisies know?", lines: [{ who, text: "That being looked at is food— compliments are currency— and small voices stopped first, so listen small— listen to violets, to glowcaps, to shy things." }] },
      { label: "You three are lovely 🌼", lines: [{ who, text: "We KNOW— tell Poppy— she does the proud part for her family, we do the bright part for ours." }] },
    ]}];
}
interactables.push(
  { id: "bram", label: () => "💬 Talk to Bram the Beaver", pos: () => bram.g.position.clone().add(new THREE.Vector3(0, 1.6, 0)), r: 3.6,
    act: () => startDialogue(bramDialogue(), bram.g.position.clone().add(new THREE.Vector3(0, 2.6, 0))) },
  { id: "pella", label: () => "💬 Talk to Pella the Path-Lighter", pos: () => pella.g.position.clone().add(new THREE.Vector3(0, 1.0, 0)), r: 3.4,
    act: () => startDialogue(pellaDialogue(), pella.g.position.clone().add(new THREE.Vector3(0, 2.0, 0))) },
  { id: "morel", label: () => "💬 Talk to Old Morel", pos: () => morel.g.position.clone().add(new THREE.Vector3(0, 1.6, 0)), r: 3.6,
    act: () => startDialogue(morelDialogue(), morel.g.position.clone().add(new THREE.Vector3(0, 2.8, 0))) },
  { id: "froth", label: () => "💬 Talk to Captain Froth", pos: () => froth.g.position.clone().add(new THREE.Vector3(0, 1.2, 0)), r: 3.6,
    act: () => startDialogue(frothDialogue(), froth.g.position.clone().add(new THREE.Vector3(0, 2.2, 0))) },
  { id: "heron", label: () => "💬 Talk to Heron the Patient", pos: () => heron.g.position.clone().add(new THREE.Vector3(0, 2.2, 0)), r: 3.8,
    act: () => startDialogue(heronDialogue(), heron.g.position.clone().add(new THREE.Vector3(0, 3.6, 0))) },
  { id: "daisies", label: () => "💬 Talk to Dai, Zia & Sy", pos: () => new THREE.Vector3(-18.2, 1.4, -50.1), r: 3.4,
    act: () => startDialogue(daisiesDialogue(), new THREE.Vector3(-18.2, 2.6, -50.1)) },
  { id: "mother-sunflower",
    label: () => S.act4.sunflower ? "🌻 Talk to Mother Sunflower"
      : (S.act3.m14 >= 2 && S.act4.choir) ? "✨ Mend the Mother Sunflower"
      : "🌻 Look at the Mother Sunflower",
    pos: () => new THREE.Vector3(-28, terrainHeightAt(-28, -62) + 5.5, -62), r: 6.5,
    act: () => startDialogue(motherSunflowerDialogue(),
      new THREE.Vector3(-28, terrainHeightAt(-28, -62) + 8.2, -62)) },
  { id: "hearth", label: () => S.act4.hearth ? "🍞 Warm your hands at the hearth"
      : (S.act4.m16 === 1 && S.act4.feast && S.inventory.lanternOil >= 2) ? "✨ Mend the hearth awake"
      : "🍞 Look at the cold hearth",
    pos: () => new THREE.Vector3(151.4, terrainHeightAt(151.4, -77.4) + 1.4, -77.4), r: 4.2,
    act: () => {
      if (S.act4.hearth) { sparkleBurst(151.4, terrainHeightAt(151.4, -77.4) + 2, -77.4, 0xffa26b, 50, 1.6);
        AudioMagic.sparkle(); toast("🍞 Warm bread, warm Hollow. The feast table waits for Village and Hollow together."); return; }
      if (S.act4.m16 === 1 && S.act4.feast && S.inventory.lanternOil >= 2) {
        S.inventory.lanternOil -= 2; S.act4.hearth = true; applyAct4Visuals();
        AudioMagic.mendChime(); setTimeout(() => AudioMagic.bell(), 650);
        sparkleBurst(151.4, terrainHeightAt(151.4, -77.4) + 2.2, -77.4, 0xffa26b, 110, 2.6);
        setTimeout(() => questToast("new", "The Hearth Is Lit 🔥", "Pella has finished your binocular. Go see her in the Hollow."), 700);
        markDirty(); refreshHud(); saveNow();
        startDialogue([
          { who: "Wicka “Wick”", text: "IT LIT. Smell that? Bread and visiting and a hundred full moons. The feast table is out, mystic — Village and Hollow, one table. Pella is vibrating about your binocular." },
        ], new THREE.Vector3(151.4, terrainHeightAt(151.4, -77.4) + 3.4, -77.4));
        return;
      }
      startDialogue([{ who: "Wicka “Wick”", text: S.act3.m14 >= 2
        ? "Bram's hearth, cold as a stone that remembers. He knows the recipe for waking it: oil, a feast, and your Mend. Ask Bram."
        : "A cold bakery hearth. It cooled when the visiting stopped. Some hearts wake later in the story, mystic-to-be." }],
        new THREE.Vector3(151.4, terrainHeightAt(151.4, -77.4) + 3.4, -77.4));
    } },
  { id: "root-dam", label: () => S.act4.waterfall ? "💧 Listen to the waterfall"
      : S.act4.crew ? "✨ Mend the root-dam" : "💧 Look at the root-dam",
    pos: () => new THREE.Vector3(234, terrainHeightAt(234, -140) + 3.4, -140), r: 5.2,
    act: () => {
      if (S.act4.waterfall) { sparkleBurst(234, terrainHeightAt(234, -140) + 4, -140, 0x9be7ff, 60, 2);
        AudioMagic.sparkle(); toast("💧 The waterfall sings, koi leap, and the lake answers itself again."); return; }
      if (S.act4.crew) {
        S.act4.waterfall = true; S.act4.m17 = 2; S.act4.dewdropSpell = true; applyAct4Visuals();
        S.inventory.gems += 25;
        addStoryPage("The Lake Answers Again",
          "The waterfall did not break; roots grew while nobody watched. Heron remembered, Captain Froth's crew hauled, and my Mend untangled the rest. The River Spirit stands in her light again, koi leap, and she taught me Dewdrop: shape water, gently.");
        AudioMagic.mendChime(); setTimeout(() => AudioMagic.bell(), 650);
        sparkleBurst(234, terrainHeightAt(234, -140) + 4.5, -140, 0x9be7ff, 130, 3);
        setTimeout(() => questToast("complete", "M17 · Restart the Waterfall",
          "The River Spirit waits on Mirror Lake. Dewdrop learned.", "+25 gems 💎 · Dewdrop 💧"), 700);
        markDirty(); refreshHud(); saveNow();
        startDialogue([
          { who: "Wicka “Wick”", text: "IT SINGS. Roots out, water down, koi UP — look at them leap! And there — on the lake — the River Spirit, standing in her own light. Go talk to her, mystic." },
        ], new THREE.Vector3(234, terrainHeightAt(234, -140) + 5.4, -140));
        return;
      }
      startDialogue([{ who: "Wicka “Wick”", text: S.act3.m14 >= 2
        ? "Roots choking a waterfall. Heron on the north shore remembers why. Company first, Mend second — that's the order she taught us."
        : "A root-dam where a waterfall used to sing. Roots grew while nobody watched. Later, mystic-to-be. Later." }],
        new THREE.Vector3(234, terrainHeightAt(234, -140) + 5.4, -140));
    } },
  { id: "river-spirit", label: () => "💧 Talk to the River Spirit",
    when: () => !!S.act4.waterfall,
    pos: () => new THREE.Vector3(216, LAKE.surfaceY + 2.4, -124), r: 5.5,
    act: () => startDialogue([
      { who: "The River Spirit", text: `…${name()}. I sang to the lake, and the lake stopped answering, and a song with no echo dries up. You brought the echo back — heron, frogs, roots, hands. Listen: it answers.` },
      { who: "The River Spirit", text: "Take Dewdrop, the water-shaping spell, from your Bag. Shape water gently, the way visiting shapes a village: a little, often, together. The koi thank you by leaping. So do I.", choices: [
        { label: "💧 Thank you, River Spirit", lines: [{ who: "The River Spirit", text: "Come stand in my light whenever the asking gets heavy. Water remembers every visitor. So does a river." }] },
      ]}], new THREE.Vector3(216, LAKE.surfaceY + 4.2, -124)) },
  { id: "oldest-oak", label: () => S.act4.oldestOak ? "🌳 Talk to the Oldest Oak"
      : S.act4.m18 === 1 ? "✨ Mend the Oldest Oak's roots" : "🌳 Look at the Oldest Oak",
    pos: () => new THREE.Vector3(18, terrainHeightAt(18, -880) + 6, -880), r: 7,
    act: () => {
      if (S.act4.oldestOak) { startDialogue([
        { who: "The Oldest Oak", text: `…${name()}. I remember the first bell, and the road walked weekly, and hooves in the grove. The tree spirits follow your footsteps now. Untangle is yours — knots are just roots that forgot the way.` },
      ], new THREE.Vector3(18, terrainHeightAt(18, -880) + 9, -880)); return; }
      if (S.act4.m18 === 1) {
        S.act4.oldestOak = true; S.act4.m18 = 2; S.act4.untangle = true; applyAct4Visuals2();
        S.inventory.gems += 25;
        addStoryPage("Grandfather Wakes",
          "The Oldest Oak remembers the first bell and the road walked weekly from village to grove. I mended his roots, his eyes opened, and tree spirits came drifting back along my footsteps. He taught me Untangle: knots are just roots that forgot the way.");
        AudioMagic.mendChime(); setTimeout(() => AudioMagic.bell(), 650);
        sparkleBurst(18, terrainHeightAt(18, -880) + 8, -880, 0x9be7a8, 140, 3.4);
        setTimeout(() => questToast("complete", "M18 · Wake the Oldest Oak",
          "Tree spirits return. Untangle learned.", "+25 gems 💎 · Untangle 🪢"), 700);
        markDirty(); refreshHud(); saveNow();
        startDialogue([
          { who: "The Oldest Oak", text: "…Ahh. Small feet, a bracelet, and my grandson's regards in the roots. I slept standing through the quiet years. You walked the old road, and the spirits followed your footsteps home." },
          { who: "Wicka “Wick”", text: "HE'S AWAKE. Look at the tree spirits — drifting lights with faces, all around us. Untangle is yours, mystic. The forest is listening again." },
        ], new THREE.Vector3(18, terrainHeightAt(18, -880) + 9, -880));
        return;
      }
      startDialogue([{ who: "Wicka “Wick”", text: S.act3.m14 >= 2
        ? "The Oldest Oak, asleep standing. Old Oak in the village is his grandson — ask him first. Family first, Mend second."
        : "A tree older than the bell, asleep standing. Some hearts wake later in the story, mystic-to-be." }],
        new THREE.Vector3(18, terrainHeightAt(18, -880) + 9, -880));
    } },
  { id: "ember", label: () => S.act4.heartCrystal ? "🐉 Talk to Ember the dragon" : "🐉 Look at Ember, asleep and cold",
    pos: () => new THREE.Vector3(-284, terrainHeightAt(-284, -196) + 2.2, -196), r: 4.6,
    act: () => {
      if (S.act4.heartCrystal) { startDialogue([
        { who: "Ember the Baby Dragon", text: `Mystic! Warm, awake, and FULL of your story. I guard chests out of habit, but I'd rather guard you. From boredom. And cold. Especially cold.` },
        { who: "Ember the Baby Dragon", text: "Someday I'll fly you over the whole kingdom. Wings first, growing second, stories always. Come tell me another one soon — dragon firewood, remember?", choices: [
          { label: "🐉 You're my dragon friend", lines: [{ who: "Ember the Baby Dragon", text: "FRIEND. Official. The crystals heard it. Prism is crying into a tuning fork." }] },
        ]}], new THREE.Vector3(-284, terrainHeightAt(-284, -196) + 3.8, -196)); return; }
      if (S.act3.m14 >= 2) {
        if (S.act4.m19 === 0) { S.act4.m19 = 1; markDirty(); refreshHud();
          setTimeout(() => questToast("new", "M19 · Relight the Heart-Crystal",
            "Tell Ember a story, then Mend the heart-crystal in the cave mouth."), 650); }
        const page = S.storyPages.length ? S.storyPages[S.storyPages.length - 1] : null;
        startDialogue([
          { who: "Wicka “Wick”", text: "Ember, asleep and cold on dull gems. Smoke rings, tiny snores. Dragons sleep when nobody tells them stories — stories are dragon firewood. Tell her one, mystic." },
          { who: "Wicka “Wick”", text: page ? `Read her “${page.title}” from your journal. Then Mend the heart-crystal in the cave mouth.` : "Any story will do. Then Mend the heart-crystal in the cave mouth.", choices: [
            { label: page ? `📖 Tell Ember “${page.title}”` : "📖 Tell Ember a story", lines: [
              { who: "Ember the Baby Dragon", text: "…mm. Warm words. …more soon. …heart-crystal… mend it warm…" },
              { who: "Wicka “Wick”", text: "Her tail thumped. She's listening in her sleep. Now the heart-crystal, in the cave mouth — Mend it." }] },
          ]}], new THREE.Vector3(-284, terrainHeightAt(-284, -196) + 3.8, -196));
        return;
      }
      startDialogue([{ who: "Wicka “Wick”", text: "A baby dragon, asleep and cold. Stories are dragon firewood — but this heart wakes later in the story, mystic-to-be." }],
        new THREE.Vector3(-284, terrainHeightAt(-284, -196) + 3.8, -196));
    } },
  { id: "heart-crystal", label: () => S.act4.heartCrystal ? "💎 Listen to the crystal choir"
      : S.act4.m19 === 1 ? "✨ Mend the heart-crystal" : "💎 Look at the dim heart-crystal",
    pos: () => new THREE.Vector3(-292, terrainHeightAt(-292, -205) + 2.8, -205), r: 5.4,
    act: () => {
      if (S.act4.heartCrystal) { sparkleBurst(-292, terrainHeightAt(-292, -205) + 3.4, -205, 0xc77dff, 70, 2.2);
        AudioMagic.sparkle(); toast("💎 The crystal choir chimes the bell's tune, note by note. Prism is conducting with both hands."); return; }
      if (S.act4.m19 === 1) {
        S.act4.heartCrystal = true; S.act4.ember = true; S.act4.m19 = 2; applyAct4Visuals2();
        S.inventory.gems += 30;
        addStoryPage("Stories Are Dragon Firewood",
          "Ember slept cold because nobody told her stories. I read her one from my journal, mended the heart-crystal, and the whole cave lit up chiming. Ember woke warm and declared herself my dragon friend. Flight someday. Stories always.");
        AudioMagic.mendChime(); setTimeout(() => AudioMagic.bell(), 650);
        sparkleBurst(-292, terrainHeightAt(-292, -205) + 3.6, -205, 0xc77dff, 140, 3.2);
        setTimeout(() => questToast("complete", "M19 · Relight the Heart-Crystal",
          "Ember the dragon friend is awake and warm.", "+30 gems 💎 · Ember 🐉"), 700);
        markDirty(); refreshHud(); saveNow();
        startDialogue([
          { who: "Wicka “Wick”", text: "THE CAVE IS CHIMING. Every crystal, every note — and Ember's eyes are OPEN. Warm dragon, bright cave. Go say hello to your dragon friend, mystic." },
        ], new THREE.Vector3(-292, terrainHeightAt(-292, -205) + 5, -205));
        return;
      }
      startDialogue([{ who: "Wicka “Wick”", text: S.act3.m14 >= 2
        ? "The heart-crystal, dim. Ember first — tell her a story, she's right there snoring smoke rings. Firewood, then Mend."
        : "A dim heart-crystal in a quiet cave. Later, mystic-to-be. Later." }],
        new THREE.Vector3(-292, terrainHeightAt(-292, -205) + 5, -205));
    } },
  { id: "sundial", label: () => S.act4.frozenGarden ? "☀️ Bask at the sundial"
      : S.act4.m20 === 1 ? "✨ Mend the sundial heart (Sunbeam)" : "❄️ Look at the sleeping sundial",
    pos: () => new THREE.Vector3(-285, terrainHeightAt(-285, -430) + 2, -430), r: 4.4,
    act: () => {
      if (S.act4.frozenGarden) { sparkleBurst(-285, terrainHeightAt(-285, -430) + 3, -430, 0xffd98a, 60, 2);
        AudioMagic.sparkle(); toast("☀️ The sundial ticks warm time. Ice flowers bloom around you, dripping music."); return; }
      if (S.act4.m20 === 1) {
        S.act4.frozenGarden = true; S.act4.m20 = 2; S.act4.kindling = true; applyAct4Visuals3();
        S.inventory.gems += 25;
        addStoryPage("Gardens Freeze From the Outside In",
          "The Frozen Garden froze mid-bloom when the visiting stopped. Gardener Frost taught me Sunbeam — gentle sun, never a blaze — and I mended the sundial heart. The melt came slow and kind, and ice flowers bloomed. Frost gave me Kindling: make something small and alive, and name it kindly.");
        AudioMagic.mendChime(); setTimeout(() => AudioMagic.bell(), 650);
        sparkleBurst(-285, terrainHeightAt(-285, -430) + 4, -430, 0xffd98a, 150, 3.4);
        setTimeout(() => questToast("complete", "M20 · Melt the Frozen Garden",
          "Ice flowers bloom. Kindling learned.", "+25 gems 💎 · Kindling 🌱"), 700);
        markDirty(); refreshHud(); saveNow();
        startDialogue([
          { who: "Wicka “Wick”", text: "IT'S MELTING — slow and kind, look: green under the snow, ice flowers OPENING, the pond rippling. Gardener Frost is pretending not to cry. Kindling is yours, mystic." },
        ], new THREE.Vector3(-285, terrainHeightAt(-285, -430) + 4.5, -430));
        return;
      }
      startDialogue([{ who: "Wicka “Wick”", text: S.act3.m14 >= 2
        ? "The sundial heart, asleep in ice. Gardener Frost first — gentle sun is a taught thing."
        : "A sundial asleep in a frozen garden. Later, mystic-to-be." }],
        new THREE.Vector3(-285, terrainHeightAt(-285, -430) + 4.5, -430));
    } },
  ...[[278, 34], [304, 28], [310, 48], [274, 52], [294, 62]].map(([x, z], i) => ({
    id: "star-shard-" + i,
    label: () => S.act4.shards.includes(i) ? "⭐ A returned star's resting sand" : "⭐ Pick up the fallen star-shard (bring 5 to the Moon Lady)",
    pos: () => new THREE.Vector3(x, terrainHeightAt(x, z) + 1, z), r: 3.6, priority: 2.2,
    act: () => {
      if (S.act4.shards.includes(i)) { toast("⭐ Soft sand where a star waited. It hums a little, remembering."); return; }
      if (S.act4.m21 === 0) { S.act4.m21 = 1;
        setTimeout(() => questToast("new", "M21 · Return the Fallen Stars",
          "Find 5 star-shards on the Starlit Shore, bring them to the Moon Lady."), 400); }
      S.act4.shards.push(i); applyAct4Visuals4();
      sparkleBurst(x, terrainHeightAt(x, z) + 1.6, z, 0xffd98a, 70, 2);
      AudioMagic.sparkle();
      toast(`⭐ Star-shard ${S.act4.shards.length}/5 — warm, humming, homesick for the sky.`);
      markDirty(); refreshHud(); saveNow();
    } })),
  { id: "moon-lady", label: () => S.act4.starsReturned ? "🌙 Talk to the Moon Lady"
      : S.act4.shards.length >= 5 ? "⭐ Return the 5 star-shards to the Moon Lady" : "🌙 Talk to the Moon Lady",
    pos: () => new THREE.Vector3(288, terrainHeightAt(288, 56) + 3.4, 56), r: 4.6,
    act: () => {
      if (S.act4.starsReturned) { startDialogue([
        { who: "The Moon Lady", text: `Mystic. The sky is full, the twilight is kind, and my shore sings. Your Firefly Lantern will light any dark corner of the kingdom. Come back and watch the stars with me, ${name()}.` },
      ], new THREE.Vector3(288, terrainHeightAt(288, 56) + 5.4, 56)); return; }
      if (S.act3.m14 >= 2 && S.act4.shards.length >= 5) {
        S.act4.starsReturned = true; S.act4.m21 = 2; S.act4.fireflyLantern = true; applyAct4Visuals4();
        S.inventory.gems += 30;
        addStoryPage("Return What Fell",
          "Five stars fell on the twilight shore when the bell stopped, and the Moon Lady kept them company. I gathered the warm humming shards and returned them. The sky filled, the moon brightened, and she gave me the Firefly Lantern: light that follows kindness.");
        AudioMagic.mendChime(); setTimeout(() => AudioMagic.bell(), 650);
        sparkleBurst(288, terrainHeightAt(288, 56) + 6, 56, 0xcdd8ff, 160, 3.6);
        setTimeout(() => questToast("complete", "M21 · Return the Fallen Stars",
          "The sky is full again. Firefly Lantern yours.", "+30 gems 💎 · Firefly Lantern 🏮"), 700);
        markDirty(); refreshHud(); saveNow();
        startDialogue([
          { who: "The Moon Lady", text: "Five. All five, warm from your hands. Up you go, little ones — home. …There. The sky remembers its pattern, and so do I. Thank you, mystic." },
          { who: "Wicka “Wick”", text: "THE STARS ARE BACK. Look at the moon — bright as a harbour light. Firefly Lantern, mystic. Light that follows kindness. That's you all over." },
        ], new THREE.Vector3(288, terrainHeightAt(288, 56) + 5.4, 56));
        return;
      }
      if (S.act3.m14 >= 2) {
        if (S.act4.m21 === 0) { S.act4.m21 = 1; markDirty(); refreshHud();
          setTimeout(() => questToast("new", "M21 · Return the Fallen Stars",
            "Find 5 star-shards on the shore, bring them to the Moon Lady."), 650); }
        startDialogue([
          { who: "The Moon Lady", text: `Mystic. I keep the twilight here, so the fallen stars have company. Five shards lie glowing in the sand, ${name()} — ${S.act4.shards.length} gathered, ${5 - S.act4.shards.length} still homesick. Return what fell, gently.` },
        ], new THREE.Vector3(288, terrainHeightAt(288, 56) + 5.4, 56));
        return;
      }
      startDialogue([{ who: "The Moon Lady", text: `Small reader. Twilight keeps here, and fallen stars wait in the sand. This heart wakes later in your story, ${name()}. Walk the shore, listen to the shells.` }],
        new THREE.Vector3(288, terrainHeightAt(288, 56) + 5.4, 56));
    } },
  { id: "lantern-heart", label: () => S.act4.canopyLanterns ? "🏮 Bask under the canopy lanterns"
      : S.act4.m22 === 1 ? "✨ Mend the lantern-heart" : "🏮 Look at the dark lantern-heart",
    pos: () => new THREE.Vector3(300, terrainHeightAt(300, -262) + 2.8, -258.6), r: 4.4,
    act: () => {
      if (S.act4.canopyLanterns) { sparkleBurst(300, terrainHeightAt(300, -262) + 8, -262, 0xffc98a, 80, 3);
        AudioMagic.sparkle(); toast("🏮 Every branch lantern glows together. Breeze is running the bridges again."); return; }
      if (S.act4.m22 === 1) {
        S.act4.canopyLanterns = true; S.act4.m22 = 2; S.act4.lift = true; S.act4.leafGlider = true;
        applyAct4Visuals5();
        S.inventory.gems += 30;
        addStoryPage("Together, Or Not At All",
          "The canopy lanterns relight together or not at all — so nobody lit theirs alone, so nobody lit theirs at all. I mended the lantern-heart at Elder Skyroot's roots and every branch answered at once. Lift and Breeze's leaf-glider are mine. A rule can starve a village kindly; visiting feeds it.");
        AudioMagic.mendChime(); setTimeout(() => AudioMagic.bell(), 650);
        sparkleBurst(300, terrainHeightAt(300, -262) + 10, -262, 0xffc98a, 170, 4);
        setTimeout(() => questToast("complete", "M22 · Relight the Canopy Lanterns",
          "Every branch lit together. Lift + leaf-glider yours.", "+30 gems 💎 · Lift 🛗 · Leaf-Glider 🍃"), 700);
        markDirty(); refreshHud(); saveNow();
        startDialogue([
          { who: "Wicka “Wick”", text: "LOOK UP. Every lantern, every branch, ALL AT ONCE. Breeze is screaming happily on a rope bridge. Lift and leaf-glider, mystic — canopy rules: gifts follow light." },
        ], new THREE.Vector3(300, terrainHeightAt(300, -262) + 5, -258.6));
        return;
      }
      startDialogue([{ who: "Wicka “Wick”", text: S.act3.m14 >= 2
        ? "The lantern-heart, dark. Elder Skyroot first — first light is a taught thing."
        : "A dark lantern under great trees. Later, mystic-to-be." }],
        new THREE.Vector3(300, terrainHeightAt(300, -262) + 5, -258.6));
    } },
  { id: "rope-lift", label: () => player.position.y > CANOPY_Y - 6
      ? "🛗 Ride the rope lift down" : "🛗 Ride the rope lift up to the canopy houses",
    pos: () => new THREE.Vector3(304.6, player.position.y > CANOPY_Y - 6 ? CANOPY_Y + 1.4 : terrainHeightAt(300, -262) + 1.4, -259.8), r: 4.2, priority: 2.0,
    act: () => { AudioMagic.sparkle();
      const up = player.position.y <= CANOPY_Y - 6;
      player.position.set(304.6, up ? CANOPY_Y : terrainHeightAt(304.6, -259.8), -259.8);
      waterSinkY = player.position.y; placeWickAtShoulder();
      sparkleBurst(304.6, player.position.y + 2, -259.8, 0xffd98a, 70, 2);
      toast(up ? "🛗 Up, up, up — houses in the branches, bridges to every platform. Mind the edges!"
               : "🛗 Down to the forest floor, gentle as falling leaves."); } },
  { id: "great-lantern", label: () => S.act4.greatLantern ? "🌟 Bask under the Great Lantern"
      : (S.act4.m16 >= 2 && S.fountainRepaired) ? "✨ Mend the Great Lantern to full brightness"
      : "🌟 Look at the dim Great Lantern",
    pos: () => new THREE.Vector3(0, terrainHeightAt(0, 30) + 3, 30), r: 5,
    act: () => {
      if (S.act4.greatLantern) { sparkleBurst(0, terrainHeightAt(0, 30) + 7.3, 30, 0xffd98a, 90, 3);
        AudioMagic.sparkle(); toast("🌟 The Great Lantern burns full — market, hearth and fountain all alive beneath it."); return; }
      if (S.act3.m14 >= 2 && S.act4.m16 >= 2 && S.fountainRepaired) {
        S.act4.greatLantern = true; S.act4.m23 = 2; applyAct4Visuals6();
        S.inventory.gems += 40;
        addStoryPage("Full Brightness",
          "The Great Lantern burns full only when market, hearth and fountain are alive together. Tobin's market, Bram's feast, Luma's fountain — visiting, feeding, listening. I mended the last dimness and the whole plaza glowed. A village is a lantern with many keepers.");
        AudioMagic.mendChime(); setTimeout(() => AudioMagic.bell(), 650);
        sparkleBurst(0, terrainHeightAt(0, 30) + 7.3, 30, 0xffd98a, 180, 4);
        setTimeout(() => questToast("complete", "M23 · The Great Lantern",
          "Full brightness over Lantern Village.", "+40 gems 💎"), 700);
        markDirty(); refreshHud(); saveNow();
        startDialogue([
          { who: "Wicka “Wick”", text: "FULL BRIGHTNESS. Market, hearth, fountain — and now this. The plaza looks like the storybook cover, mystic. Luma is doing laps around it." },
        ], new THREE.Vector3(0, terrainHeightAt(0, 30) + 5.5, 30));
        return;
      }
      startDialogue([{ who: "Wicka “Wick”", text: S.act3.m14 >= 2
        ? "The Great Lantern, dim. It burns full when market, hearth and fountain are alive together. Bram's hearth first, mystic."
        : "The Great Lantern, dim over the plaza. Later, mystic-to-be — many keepers first." }],
        new THREE.Vector3(0, terrainHeightAt(0, 30) + 5.5, 30));
    } },
  { id: "maestro", label: () => S.act4.birdsTune ? "🐦 Listen to the bird choir"
      : S.act4.m24 === 1 ? "🎵 Sing the tune back to Maestro" : "🐦 Talk to Maestro the songbird",
    pos: () => new THREE.Vector3(14, terrainHeightAt(14, -62) + 3.2, -62), r: 4.4,
    act: () => {
      if (S.act4.birdsTune) { AudioMagic.sparkle();
        toast("🐦 The bird choir sings the kingdom tune — daisy, crystal and canopy parts together. Maestro bows."); return; }
      if (S.act3.m14 >= 2 && S.act4.m19 >= 2 && S.act4.m22 >= 2) {
        if (S.act4.m24 === 0) {
          S.act4.m24 = 1; markDirty(); refreshHud();
          setTimeout(() => questToast("new", "M24 · Teach the Birds Their Tune",
            "Sing it back: daisy choir + crystal choir + canopy chimes."), 650);
          startDialogue([
            { who: "Maestro the Songbird", text: `Mystic. Maestro, conductor of the meadow choir — a choir of six silent birds and one embarrassed conductor. We forgot the tune, ${name()}. Each region kept a part: daisies the melody, crystals the harmony, canopy chimes the rhythm.` },
            { who: "Maestro the Songbird", text: "You have heard all three — Mother Sunflower's daisies, Ember's crystal choir, Skyroot's lanterns chiming. Sing it back to us, and we will remember together.", choices: [
              { label: "🎵 Sing the tune back", lines: [{ who: "Maestro the Songbird", text: "…Again. Slower. …THERE. There it is. Choir — from the top, and this time, together!" }] },
            ]}], new THREE.Vector3(14, terrainHeightAt(14, -62) + 4.6, -62));
          return;
        }
        S.act4.birdsTune = true; S.act4.m24 = 2; applyAct4Visuals6();
        S.inventory.gems += 30;
        addStoryPage("Each Region Kept a Part",
          "Maestro's choir forgot the tune, but each region kept a part: daisies the melody, crystals the harmony, canopy chimes the rhythm. I sang it back and six birds remembered together. The kingdom's song was never in one place. That was the point, and the problem, and the cure.");
        AudioMagic.mendChime(); setTimeout(() => AudioMagic.bell(), 650);
        sparkleBurst(14, terrainHeightAt(14, -62) + 4, -62, 0xffd166, 140, 3);
        setTimeout(() => questToast("complete", "M24 · Teach the Birds Their Tune",
          "The bird choir sings again.", "+30 gems 💎"), 700);
        markDirty(); refreshHud(); saveNow();
        startDialogue([
          { who: "Maestro the Songbird", text: "TOGETHER. Melody, harmony, rhythm — the whole tune, back in the meadow air. The birds will carry it region to region now, the way news and songs should travel." },
          { who: "Wicka “Wick”", text: "Listen to them, mystic. Daisy, crystal, canopy — one tune. The bell has something to ring WITH now." },
        ], new THREE.Vector3(14, terrainHeightAt(14, -62) + 4.6, -62));
        return;
      }
      startDialogue([{ who: "Maestro the Songbird", text: S.act3.m14 >= 2
        ? `Maestro, conductor of a silent choir. The tune lives in parts, ${name()} — daisies, crystals, canopy chimes. Wake those hearts, then sing it back to us.`
        : `Maestro, songbird conductor. My choir is silent and my baton is embarrassed. Later in your story, ${name()} — regions first, tune after.` }],
        new THREE.Vector3(14, terrainHeightAt(14, -62) + 4.6, -62));
    } },
  { id: "glowcaps", label: () => "💬 Talk to the Glowcap Children",
    pos: () => new THREE.Vector3(157, terrainHeightAt(157, -71) + 1, -71), r: 3.6,
    act: () => startDialogue([
      { who: "The Glowcap Children", text: `Giggle— glow— a visitor! We're the glowcaps, ${name()}. We dim when nobody looks and brighten when somebody does. Watch: you're looking, so— brighter!` },
      { who: "The Glowcap Children", text: "Bram bakes, Pella lights, Morel remembers, and we glow. That's the Hollow. When the feast comes back we'll be the lamps. Promise you'll come to the feast?", choices: [
        { label: "I promise 🍄", lines: [{ who: "The Glowcap Children", text: "PROMISE KEPT IN ADVANCE. Glowing extra. Tell the Village the lamps are ready." }] },
        { label: "Glow on, little ones ✨", lines: [{ who: "The Glowcap Children", text: "Glowing! Dimming is for later. Later is not today. Today has a visitor." }] },
      ]}], new THREE.Vector3(157, terrainHeightAt(157, -71) + 2.2, -71)) },
  { id: "bell-tower", label: () => "🔔 Look at the Silent Bell Tower",
    pos: () => new THREE.Vector3(-140, terrainHeightAt(-140, 42) + 2, 45.5), r: 4.2,
    act: () => startDialogue([
      { who: "Wicka “Wick”", text: "The great bell. Elder Marigold rang the dusk bell as a girl — the last time, nobody came to listen, so she stopped going. It's been silent since. The whole kingdom is the sound it isn't making." },
      { who: "Wicka “Wick”", text: "Someday, when every region remembers visiting… someone will climb up and ring it, and everyone will come. Not today. Today we listen our way there, one denizen at a time.", choices: [
        { label: "Someday 🔔", lines: [{ who: "Wicka “Wick”", text: "Someday. I'll hold the lantern. You'll hold everyone's stories. That's the rope, probably." }] },
      ]}], new THREE.Vector3(-140, terrainHeightAt(-140, 42) + 6, 45.5)) },
  { id: "glasses-pickup", label: () => "👓 Take Madame Hoot's spectacles",
    pos: () => glassesPickup.position.clone(), r: 3.2,
    when: () => S.act2.m5 === 3,
    act: () => {
      S.act2.m5 = 4; refreshHidden(); markDirty(); refreshHud(); saveNow();
      AudioMagic.sparkle();
      sparkleBurst(glassesPickup.position.x, glassesPickup.position.y + 0.6, glassesPickup.position.z, 0xffd166, 80, 2);
      toast("👓✨ The magic spectacles! Gold, warm, humming faintly.<br>Take them straight back to Madame Hoot in Rainbow Meadows.", 5600);
    } },
  ...hiddenCreatures.map(h => ({
    id: "talk-" + h.id, label: () => "💬 Talk to " + h.name,
    pos: () => h.g.position.clone().add(new THREE.Vector3(0, 1.2, 0)), r: 3.4,
    when: () => hiddenVisible(S.inventory.magicGlasses > 0, S.act2.glassesOn),
    act: () => startDialogue(h.dialogue(), h.g.position.clone().add(new THREE.Vector3(0, 2.2, 0))),
  })),
  { id: "rune1", label: () => "🪨 Listen to rune-stone 1", pos: () => new THREE.Vector3(NORTH.rune1.x, 2.6, NORTH.rune1.z), r: 4.2,
    act: () => startDialogue(runeDialogue(1), new THREE.Vector3(NORTH.rune1.x, terrainHeightAt(NORTH.rune1.x, NORTH.rune1.z) + 3.6, NORTH.rune1.z)) },
  { id: "rune2", label: () => "🪨 Listen to rune-stone 2", pos: () => new THREE.Vector3(NORTH.rune2.x, 2.6, NORTH.rune2.z), r: 4.2,
    act: () => startDialogue(runeDialogue(2), new THREE.Vector3(NORTH.rune2.x, terrainHeightAt(NORTH.rune2.x, NORTH.rune2.z) + 3.6, NORTH.rune2.z)) },
  // lb00023 flower fields (Alyssa): lavender like France + single-color fields,
  // walkable (no colliders), each with a talkable flower keeper.
  ...(() => {
    const fields = [
      { id: "lavender", name: "Lavender Field", keeper: "Violet the Lavender Keeper", x: -64, z: 52, w: 30, d: 20, color: 0x8a6fd6, rows: true,
        line: "Rows and rows of purple, all the way to the hill. Walk right through us — we like the company, and you'll smell wonderful after." },
      { id: "sunflower", name: "Sunflower Field", keeper: "Sol the Sunflower", x: 52, z: 62, w: 22, d: 16, color: 0xf2c14e, tall: true,
        line: "We follow the sun all day, then gossip about it all night. Stand among us at noon — it's like being inside a lamp." },
      { id: "poppyfield", name: "Poppy Field", keeper: "Scarlet the Poppy", x: -52, z: -44, w: 20, d: 15, color: 0xe24a5b,
        line: "Red as far as you can see! Poppy in the village is my cousin. Tell her the field says hello." },
      { id: "bluebell", name: "Bluebell Field", keeper: "Bella the Bluebell", x: 56, z: -58, w: 20, d: 15, color: 0x5b8fe2,
        line: "Ring us gently when you pass. A whole field chiming at once is the kingdom's oldest song." },
      { id: "daisy", name: "Daisy Field", keeper: "Daisy the Daisy", x: -34, z: 82, w: 20, d: 15, color: 0xffffff,
        line: "He loves me, he loves me not… we never finish the game. Everyone here is loved. That's the rule of the daisy field." },
    ];
    const out = [];
    const dummy = new THREE.Object3D();
    for (const f of fields) {
      const N = f.rows ? 900 : 520;
      const stemH = f.tall ? 2.1 : 1.0;
      const stems = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.035, 0.05, stemH, 6), mat(0x4a9c5c), N);
      const heads = new THREE.InstancedMesh(
        f.rows ? new THREE.ConeGeometry(0.17, 0.62, 8) : new THREE.SphereGeometry(f.tall ? 0.34 : 0.2, 10, 8),
        mat(f.color, { emissive: f.color, emissiveIntensity: 0.12 }), N);
      stems.frustumCulled = heads.frustumCulled = false;
      for (let i = 0; i < N; i++) {
        let fx, fz;
        if (f.rows) { const row = i % 14; fx = f.x - f.w / 2 + (row / 13) * f.w + rand(-0.5, 0.5); fz = f.z - f.d / 2 + rand(0, f.d); }
        else { fx = f.x + rand(-f.w / 2, f.w / 2); fz = f.z + rand(-f.d / 2, f.d / 2); }
        const gy = meshGroundY(fx, fz);
        dummy.position.set(fx, gy + stemH / 2, fz); dummy.rotation.set(rand(-0.08, 0.08), 0, rand(-0.08, 0.08));
        dummy.scale.setScalar(rand(0.8, 1.25)); dummy.updateMatrix(); stems.setMatrixAt(i, dummy.matrix);
        dummy.position.y = gy + stemH + 0.22; dummy.updateMatrix(); heads.setMatrixAt(i, dummy.matrix);
      }
      scene.add(stems); scene.add(heads);
      (window.__flowerFields = window.__flowerFields || []).push({ ...f, stems, heads });
      const keeper = makeFlower(f.x, f.z + f.d / 2 + 1.5, 2.0, f.color, 0xffd166);
      keeper.g.position.y = meshGroundY(f.x, f.z + f.d / 2 + 1.5);
      scene.add(keeper.g);
      const sign = makeSignBoard("field-" + f.id, "🌸 " + f.name, { boardH: 0.66, maxBoardW: 3.4 });
      const sx = f.x + f.w / 2 + 2, sz = f.z + f.d / 2 + 2;
      sign.position.set(sx, meshGroundY(sx, sz) + 1.5, sz); sign.rotation.y = 0.7; scene.add(sign);
      const post = mesh(new THREE.CylinderGeometry(0.09, 0.11, 1.5, 8), mat(0x7d4f33), sx, meshGroundY(sx, sz) + 0.75, sz);
      scene.add(post); addCollider(sx, sz, 0.3);
      out.push({ id: "field-" + f.id, label: () => "💬 Talk to " + f.keeper,
        pos: () => keeper.g.position.clone().add(new THREE.Vector3(0, 2.2, 0)), r: 4.2,
        act: () => startDialogue([{ who: f.keeper, text: f.line },
          { who: f.keeper, text: seasonLine() }], keeper.g.position.clone().add(new THREE.Vector3(0, 2.6, 0))) });
    }
    return out;
  })(),
  { id: "fern", label: () => "💬 Talk to Fern the Deer", pos: () => northRefs.fern.g.position.clone().add(new THREE.Vector3(0, 1.8, 0)), r: 4.0,
    act: () => startDialogue(fernDialogue(), northRefs.fern.g.position.clone().add(new THREE.Vector3(0, 2.8, 0))) },
  { id: "chimes", label: () => "🔔 Whisper to the wind-chimes", pos: () => new THREE.Vector3(NORTH.bells.x, 3.4, NORTH.bells.z), r: 5.0,
    act: () => startDialogue(chimesDialogue(), new THREE.Vector3(NORTH.bells.x, terrainHeightAt(NORTH.bells.x, NORTH.bells.z) + 4.6, NORTH.bells.z)) },
  { id: "rune3", label: () => "🪨 Listen to rune-stone 3",
    pos: () => new THREE.Vector3(NORTH.rune3.x, terrainHeightAt(NORTH.rune3.x, NORTH.rune3.z) + 2.6, NORTH.rune3.z), r: 4.2,
    act: () => startDialogue(runeDialogue(3), new THREE.Vector3(NORTH.rune3.x, terrainHeightAt(NORTH.rune3.x, NORTH.rune3.z) + 4.2, NORTH.rune3.z)) },
  { id: "sable", label: () => "💬 Talk to Sable the Tracker",
    pos: () => northRefs.sable.g.position, r: 3.8,
    act: () => startDialogue([
      { who: "Sable the Tracker", text: `Soft feet, kind eyes, ${name()}. I'm Sable. Silverhoof Hollow reads the ground the way your village reads lanterns. The silver prints brought you — they only show for listeners.` },
      { who: "Sable the Tracker", text: "We stopped visiting the village when the prints grew shy. Shy ground, shy folk — same sorrow. Your knock is already mending it. Rune-stone 3 stands north-east, past Nettle's burrow. Follow the prints; glasses hold them steady." },
    ], northRefs.sable.g.position.clone().add(new THREE.Vector3(0, 1.2, 0))) },
  { id: "nettle", label: () => "💬 Talk to Nettle the Young Tracker",
    pos: () => northRefs.nettle.g.position, r: 3.6,
    act: () => startDialogue([
      { who: "Nettle the Young Tracker", text: "I read prints! Silver ones vanish if you stare — look soft, like listening with your eyes. Grandmother Vetch says that's Heartglow for feet." },
      { who: "Nettle the Young Tracker", text: "Someday I'll follow them all the way to HER. Sable says not yet, the finding has to be earned. You earned the arch. That's already a story." },
    ], northRefs.nettle.g.position.clone().add(new THREE.Vector3(0, 1.1, 0))) },
  { id: "arch", label: () => "🌫️ The hidden-forest arch", pos: () => new THREE.Vector3(NORTH.arch.x, 3, NORTH.arch.z + 4), r: 5.5,
    act: () => startDialogue([
      { who: "Wicka “Wick”", text: S.inventory.heartglow
        ? "The mist bends around your Heartglow, and look — the trunks make a doorway. Through it: the silver stream, and prints that vanish and return. Follow them soft, and glasses hold them steady."
        : "Mist, and trunks, and quiet that feels like listening back. Whatever is in there, it isn't for today. The bells clearing behind us might teach us how to look first." },
    ], new THREE.Vector3(NORTH.arch.x, terrainHeightAt(NORTH.arch.x, NORTH.arch.z) + 4.5, NORTH.arch.z)) },
  ...expanseSigns.map(sg => ({
    id: sg.id, label: () => "🪧 Read sign",
    pos: () => new THREE.Vector3(sg.x, sg.y + 1.8, sg.z), r: 3.6,
    act: () => startDialogue([{ who: sg.title, text: sg.text },
      { who: "Wicka “Wick”", text: sg.extra, choices: [
        { label: "Got it 🪧", lines: [{ who: "Wicka “Wick”", text: "Signs are just visiting, in writing. Someone stood here and thought of you before you arrived." }] },
      ]}], new THREE.Vector3(sg.x, sg.y + 3.4, sg.z)),
  })),
);

/* lb00031 touch prompts: iPad/touch shows just "Open door" (tappable),
   keyboard devices keep the E prefix. */
const isTouchDevice = () => matchMedia("(pointer:coarse)").matches ||
  (navigator.maxTouchPoints > 0 && !matchMedia("(hover:hover)").matches);
const promptLabel = label => isTouchDevice()
  ? label.replace(/\bE\s+(?=[A-Z])/g, "").replace(/\s*\(E\)/g, "") : label;
let nearest = null, poppyOpen = 0;
function updatePrompt() {
  if (dialogue || !S.started || enteringWorld || !$("panel").hidden) { $("prompt").hidden = true; $("talkBtn").hidden = true; nearest = null; return; }
  let best = null, bestD = 1e9;
  for (const it of interactables) {
    if (it.id === "wick") continue; // Wick is Q/button — she never steals the prompt (lb00006)
    if (it.when && !it.when()) continue;
    const p = it.pos(), d = Math.hypot(player.position.x - p.x, player.position.z - p.z);
    const score = d - (it.priority || 0) - (it.chestDef && !it.chestDef.opened() ? 1.4 : 0); // welcome doors + unopened chests win ties
    if (d < it.r && score < bestD) { best = it; bestD = score; }
  }
  // moonpetal pickup prompt
  if (!best && S.questStep === 2) {
    for (const p of petalMeshes) {
      if (p.taken) continue;
      const d = Math.hypot(player.position.x - p.x, player.position.z - p.z);
      if (d < 3.4) { best = { id: "petal" + p.i, label: () => "🌙 Pick up the moonpetal", act: () => collectPetal(p) }; break; }
    }
  }
  nearest = best;
  const prompt = $("prompt");
  if (best) {
    prompt.textContent = promptLabel(best.label()) +
      (matchMedia("(hover:hover)").matches && !best.id.startsWith("house-door") && !best.id.startsWith("interior-exit") ? "  (E)" : "");
    prompt.hidden = false; $("talkBtn").hidden = false;
    $("talkBtn").textContent = best.id.startsWith("house-door") || best.id.startsWith("interior-exit") ? promptLabel(best.label())
      : best.id.startsWith("chest-") ? "🎁 Open chest" : best.id.startsWith("petal") ? "🌙 Pick"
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
$("prompt").onclick = () => { if (nearest && !dialogue) nearest.act(); }; // tappable prompt (touch)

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
  dewdrop: { icon: "💧", name: "Dewdrop", desc: "For Poppy's thirsty grey cousins by the village flowers. Bring it to one and talk.", usable: true },
  clover: { icon: "🍀", name: "Lucky Clover", desc: "Biscuit the rabbit swears luck is visiting the right patches often. Three clovers earn gems.", usable: true },
  apple: { icon: "🍎", name: "Apple", desc: "Bramble the hedgehog, scholar of apples, would love this.", usable: true },
  songBubble: { icon: "🫧", name: "Song Bubble", desc: "An echo, caught. Bring it to Pip the frog at the meadow pond.", usable: true },
  lostPage: { icon: "📄", name: "Lost Page", desc: "Bring it to Madame Hoot the owl in Rainbow Meadows. Returning is the whole spell.", usable: true },
  magicGlasses: { icon: "👓", name: "Magic Glasses", desc: "Tier 1: hidden creatures visible — moon rabbits, fox spirits, tree spirits. Press G or tap Glasses to look twice.", usable: true },
  mapFragment: { icon: "🗺️", name: "Pella's Map Fragment", desc: "Hand-drawn: Hollow, rise, lake, and a gold star far south with '???' beside it.", usable: true },
  compass: { icon: "🧭", name: "Compass of Wonder", desc: "Points to the nearest undiscovered wonder. Never to chores. Elder Marigold's gift.", usable: true },
  seedling: { icon: "🌱", name: "Seedling (spell)", desc: "Mother Sunflower's creating spell. Design a flower — petals, colors, name — and plant it where you stand. It talks back!", usable: true },
  wateringCan: { icon: "🪣", name: "Bottomless Watering Can", desc: "Never empties, like visiting. For flowers you plant and friends you water.", usable: true },
  lift: { icon: "🛗", name: "Lift (spell)", desc: "Elder Skyroot's rising spell. Together, or not at all. Use for a gentle rise of sparkles.", usable: true },
  leafGlider: { icon: "🍃", name: "Leaf-Glider", desc: "Breeze's gift: a leaf big as a sail, light as a promise. Use to glide on sparkles.", usable: true },
  fireflyLantern: { icon: "🏮", name: "Firefly Lantern", desc: "The Moon Lady's gift. Light that follows kindness. Use for a swirl of fireflies.", usable: true },
  sunbeam: { icon: "☀️", name: "Sunbeam (spell)", desc: "Gardener Frost's gentle sun. Melts what hurry would crack. Use anywhere for warmth.", usable: true },
  kindling: { icon: "✨", name: "Kindling (spell)", desc: "Design a creature friend — body, ears, wings, tail, colors, name — and kindle it where you stand. It lives there and talks!", usable: true },
  untangle: { icon: "🪢", name: "Untangle (spell)", desc: "The Oldest Oak's spell. Knots are just roots that forgot the way. Use anywhere for sparkles.", usable: true },
  binocular: { icon: "🔭", name: "Pella's Binocular", desc: "To see far things properly — and it names what it sees. Use anywhere.", usable: true },
  dewdropSpell: { icon: "💧", name: "Dewdrop (spell)", desc: "The River Spirit's water-shaping spell. Use near water for a gentle fountain of sparkles.", usable: true },
  bellRope: { icon: "🪢", name: "New Bell Rope", desc: "Woven by Bram\u2019s cousin from Hollow flax and one gold thread. For Keeper Bellamy and the Last Bell.", usable: false },
  festivalDress: { icon: "👗", name: "Festival Dress", desc: "Tobin sewed it for the day the bell rings again. Pure joy, wearable.", usable: true },
  bracelet: { icon: "🔔", name: "Aurelia's Bracelet", desc: "Turns listening into mending. Walk up to a faded place and press E to Mend it.", usable: true },
};
function openPanel(title, html) {
  if (dialogue) return; // journal/bag/help never stack over a talk bubble
  freezeWorldInput();
  $("panelTitle").textContent = title; $("panelBody").innerHTML = html; $("panel").hidden = false;
  document.querySelectorAll("[data-use]").forEach(b => b.onclick = () => useItem(b.dataset.use));
}
function closePanel() { $("panel").hidden = true; freezeWorldInput(); }
$("panelClose").onclick = closePanel;
$("panel").addEventListener("click", e => { if (e.target === $("panel")) closePanel(); });
function useItem(key) {
  if (key === "seedling") { closePanel(); openCreator("flower"); return; }
  if (key === "lift") {
    sparkleBurst(player.position.x, 3.4, player.position.z, 0xffc98a, 90, 2);
    AudioMagic.sparkle(); toast("🛗 Lift! Sparkles rise around you like a kind elevator. Together, or not at all.");
    return;
  }
  if (key === "leafGlider") {
    sparkleBurst(player.position.x, 2.8, player.position.z, 0x95d5b2, 90, 2.4);
    AudioMagic.sparkle(); toast("🍃 Leaf-Glider! A great leaf unfurls and you glide on sparkles, landing softly.");
    return;
  }
  if (key === "fireflyLantern") {
    sparkleBurst(player.position.x, 2.6, player.position.z, 0xcdd8ff, 100, 2.4);
    AudioMagic.sparkle(); toast("🏮 Firefly Lantern! Fireflies swirl up and light the way, following kindness.");
    return;
  }
  if (key === "sunbeam") {
    sparkleBurst(player.position.x, 3, player.position.z, 0xffd98a, 90, 2.2);
    AudioMagic.sparkle(); toast("☀️ Sunbeam! Gentle sun pools around you. Somewhere, something frozen sighs and softens.");
    return;
  }
  if (key === "kindling") { closePanel(); openCreator("creature"); return; }
  if (key === "untangle") {
    sparkleBurst(player.position.x, 2.4, player.position.z, 0x9be7a8, 80, 2);
    AudioMagic.sparkle(); toast("🪢 Untangle! Every knot nearby loosens and remembers the way. Roots approve.");
    return;
  }
  if (key === "binocular") {
    const wonders = MAP_REGIONS.map(r => [r.name, Math.hypot(player.position.x - r.x, player.position.z - r.z)])
      .sort((a, b) => a[1] - b[1]);
    const far = wonders[wonders.length - 1];
    AudioMagic.sparkle();
    toast(`🔭 Through Pella's binocular: you stand near ${wonders[0][0]}. Farthest named wonder: ${far[0]}, about ${Math.round(far[1])} steps. Far things are just near things nobody visited yet.`, 6000);
    return;
  }
  if (key === "dewdropSpell") {
    sparkleBurst(player.position.x, 2.6, player.position.z, 0x9be7ff, 90, 2.2);
    AudioMagic.sparkle(); toast("💧 Dewdrop! Water rises, shapes itself into a heart, and settles gently. Visiting, in water form.");
    return;
  }
  if (key === "wateringCan") {
    sparkleBurst(player.position.x, 2.0, player.position.z, 0x9be7ff, 60, 2);
    AudioMagic.sparkle(); toast("🪣 Water everywhere, and the can stays full. Visiting is like that."); return;
  }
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
  if (key === "magicGlasses") { toggleGlasses(); showBag(); return; }
  if (key === "mapFragment") { toast("🗺️ Pella's map: Hollow, the rise, Mirror Lake — and a gold star far south, labeled '???'. Ask around."); return; }
  if (key === "compass") {
    const wonders = [["the Silent Bell Tower, far west", -140, 42], ["Mirror Lake, south-east", LAKE.x, LAKE.z],
      ["Mushroom Hollow, east", HOLLOW.x, HOLLOW.z], ["the Hollow Rise", RISE.x, RISE.z]]
      .map(([n, x, z]) => [n, Math.hypot(player.position.x - x, player.position.z - z)])
      .sort((a, b) => a[1] - b[1])[0];
    AudioMagic.sparkle();
    toast(`🧭 The Compass of Wonder trembles toward ${wonders[0]} — about ${Math.round(wonders[1])} steps of wonder.`);
    return;
  }
  if (["dewdrop", "clover", "songBubble", "lostPage"].includes(key)) { // quest items: show, don't spend
    sparkleBurst(player.position.x, 2.2, player.position.z, 0xfff3b0, 50, 1.8);
    AudioMagic.sparkle(); toast(ITEM_INFO[key].icon + " " + ITEM_INFO[key].desc); return;
  }
  S.inventory[key]--;
  if (key === "honeyCake") { sparkleBurst(player.position.x, 2.2, player.position.z, 0xff8fa3, 50, 1.6); AudioMagic.blip(true); toast("🍰 Yum! Honey and happiness. (" + S.inventory.honeyCake + " left)"); }
  if (key === "moonpetal") { sparkleBurst(player.position.x, 2.2, player.position.z, 0xfff3b0, 70, 2.2); AudioMagic.sparkle(); toast("🌙 Petals swirl like tiny moons. (" + S.inventory.moonpetal + " left)"); }
  if (key === "apple") { sparkleBurst(player.position.x, 2.2, player.position.z, 0xff8fa3, 40, 1.4); AudioMagic.blip(true); toast("🍎 Crisp and sweet! (" + S.inventory.apple + " left — Bramble the hedgehog loves these)"); }
  if (key === "carrot") { sparkleBurst(player.position.x, 2.2, player.position.z, 0xffb84d, 40, 1.4); AudioMagic.blip(true); toast("🥕 Crunch! (" + S.inventory.carrot + " left — Biscuit the rabbit loves these)"); }
  markDirty(); refreshHud(); showBag();
}
function showBag() {
  const items = Object.entries(ITEM_INFO).filter(([k]) =>
    k === "seedling" ? S.act4.seedling : k === "dewdropSpell" ? S.act4.dewdropSpell : k === "untangle" ? S.act4.untangle : k === "sunbeam" ? S.act4.sunbeam : k === "kindling" ? S.act4.kindling : k === "fireflyLantern" ? S.act4.fireflyLantern : k === "lift" ? S.act4.lift : k === "leafGlider" ? S.act4.leafGlider : S.inventory[k] > 0);
  openPanel("🎒 " + name() + "'s Bag",
    items.length ? `<div class="bag-grid">${items.map(([k, info]) => `
      <div class="bag-item"><div class="ic">${info.icon}</div><div class="nm">${info.name}</div>
      <div class="ct">${k === "seedling" ? "spell · " + creationFlowers().length + " planted" : k === "kindling" ? "spell · " + creationCreatures().length + " kindled" : "× " + S.inventory[k]}</div><p class="empty-note" style="font-size:14px">${info.desc}</p>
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
    `<div class="quest active"><b>🎯 Next step</b><p>${objectiveText()}</p><p class="empty-note">Follow the ⭐ compass arrow on screen, or the gold star on the Map. Stuck? Tap Ask Wick.</p></div><h3>Quests</h3>${questHtml}${aureliaHtml}<h3>Story Pages</h3>${pages}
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
    <li>🏃 <b>Run:</b> <b>R</b> toggles Running/Walking (or Shift, or the button — it says which)</li>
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
/* lb00048 terrain map: renders the actual land (hillshade + biome +
   water + forest + paths) from world data. Drag to pan, wheel/pinch/
   buttons to zoom. Visited = full colour + names + houses; unvisited =
   fogged terrain, shape only. Terra Engine core candidate. */
let mapTerrainCache = null;
function renderMapTerrain() {
  const areas = S.journey.areas || {};
  const key = Object.keys(areas).filter(k => areas[k]).sort().join(",") + "|" + currentSeason.id;
  if (mapTerrainCache && mapTerrainCache.key === key) return mapTerrainCache.canvas;
  const W = 248, H = 412; // ~2.9 world units per pixel, smoothed on draw
  const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  const ctx = cv.getContext("2d");
  const img = ctx.createImageData(W, H);
  for (let py = 0; py < H; py++) {
    const z = MAP_BOUNDS.minZ + (py / (H - 1)) * (MAP_BOUNDS.maxZ - MAP_BOUNDS.minZ);
    for (let px = 0; px < W; px++) {
      const x = MAP_BOUNDS.minX + (px / (W - 1)) * (MAP_BOUNDS.maxX - MAP_BOUNDS.minX);
      const [r, g, b] = mapTerrainColor(x, z, areas, currentSeason.id);
      const i = (py * W + px) * 4;
      img.data[i] = r; img.data[i + 1] = g; img.data[i + 2] = b; img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  mapTerrainCache = { key, canvas: cv };
  return cv;
}
let idleHintAt = 0, lastObjectiveKey = "";
function updateCompass() {
  const el = $("compass"); if (!el) return;
  if (!S.started || dialogue || enteringWorld) { el.hidden = true; return; }
  const t = objectiveTarget();
  const dx = t.x - player.position.x, dz = t.z - player.position.z;
  const dist = Math.hypot(dx, dz);
  // arrow relative to camera facing: up = straight ahead
  const camYaw = Math.atan2(camera.position.x - player.position.x, camera.position.z - player.position.z);
  const worldAng = Math.atan2(dx, dz);
  let rel = worldAng - (camYaw + Math.PI);
  while (rel > Math.PI) rel -= Math.PI * 2; while (rel < -Math.PI) rel += Math.PI * 2;
  const arrows = ["⬆️", "↗️", "➡️", "↘️", "⬇️", "↙️", "⬅️", "↖️"];
  const arrow = arrows[Math.round(((rel + Math.PI) / (Math.PI / 4))) % 8] || "⬆️";
  el.textContent = dist < 7 ? `⭐ You are here: ${t.label}`
    : `${arrow} ${t.label} · ${Math.round(dist)} steps`;
  el.hidden = false;
  // Wick idle hint: objective unchanged + no progress for ~90s
  const key = objectiveText();
  if (key !== lastObjectiveKey) { lastObjectiveKey = key; idleHintAt = performance.now() + 90000; }
  else if (S.act2.wickJoined && performance.now() > idleHintAt && !dialogue && $("panel").hidden) {
    idleHintAt = performance.now() + 120000;
    toast(`🧚 Wick: "Next step — ${objectiveText()} Follow the ⭐ arrow, or tap Ask Wick."`, 6000);
  }
}
function showMap() {
  openPanel("🗺️ The Listening Kingdom", `
    <div class="map-tools">
      <button type="button" id="mapZoomOut" aria-label="Zoom out">−</button>
      <button type="button" id="mapZoomIn" aria-label="Zoom in">+</button>
      <button type="button" id="mapMe">▲ Find me</button>
      <button type="button" id="mapAll">Whole kingdom</button>
    </div>
    <canvas id="mapCanvas" width="880" height="980" style="width:100%;height:min(68dvh,760px);border-radius:14px;border:3px solid #c9a689;touch-action:none;cursor:grab;background:#dfe8d8"></canvas>
    <p class="empty-note">Drawn from the land itself as you walk it. Drag to pan · pinch or scroll to zoom.
    Colour and names where you have visited; mist over the rest. ⭐ your next objective · 🏡 houses · 🏮 lit lanterns · ▲ you, facing the way she faces.</p>`);
  const cv = $("mapCanvas"); if (!cv) return;
  const ctx = cv.getContext("2d");
  const terrain = renderMapTerrain();
  const areas = S.journey.areas || {};
  const seen = r => !!areas[r.id] || r.id === "village";
  // view: centre in world coords + pixels-per-world-unit
  const fitScale = () => Math.min(cv.width / (MAP_BOUNDS.maxX - MAP_BOUNDS.minX),
                                   cv.height / (MAP_BOUNDS.maxZ - MAP_BOUNDS.minZ));
  const view = { cx: 0, cz: -500, scale: fitScale() };
  const clampView = () => {
    view.scale = clamp(view.scale, fitScale() * 0.92, 6);
    const hw = cv.width / view.scale / 2, hh = cv.height / view.scale / 2;
    view.cx = clamp(view.cx, MAP_BOUNDS.minX + Math.min(hw, 200), MAP_BOUNDS.maxX - Math.min(hw, 200));
    view.cz = clamp(view.cz, MAP_BOUNDS.minZ + Math.min(hh, 320), MAP_BOUNDS.maxZ - Math.min(hh, 320));
  };
  const X = x => cv.width / 2 + (x - view.cx) * view.scale;
  const Y = z => cv.height / 2 + (z - view.cz) * view.scale;
  const hash = (i, j) => { const v = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return v - Math.floor(v); };
  function draw() {
    clampView();
    ctx.imageSmoothingEnabled = true;
    ctx.fillStyle = "#dfe8d8"; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.drawImage(terrain, X(MAP_BOUNDS.minX), Y(MAP_BOUNDS.minZ),
      (MAP_BOUNDS.maxX - MAP_BOUNDS.minX) * view.scale,
      (MAP_BOUNDS.maxZ - MAP_BOUNDS.minZ) * view.scale);
    // forest canopy dots where trees actually stand (density from world data)
    const step = view.scale > 1.6 ? 7 : 11;
    for (let gx = Math.floor(MAP_BOUNDS.minX / step); gx * step < MAP_BOUNDS.maxX; gx++)
      for (let gz = Math.floor(MAP_BOUNDS.minZ / step); gz * step < MAP_BOUNDS.maxZ; gz++) {
        const x = gx * step + hash(gx, gz) * step * 0.8, z = gz * step + hash(gz, gx) * step * 0.8;
        const px = X(x), py = Y(z);
        if (px < -8 || py < -8 || px > cv.width + 8 || py > cv.height + 8) continue;
        const d = forestDensityAt(x, z);
        if (d < 0.32 || hash(gx * 3, gz * 7) > d) continue;
        const reveal = mapRevealAt(x, z, areas);
        const r = Math.max(2.2, step * view.scale * 0.34);
        ctx.fillStyle = reveal > 0.45 ? "rgba(30,92,52,0.75)" : "rgba(90,120,96,0.4)";
        ctx.beginPath(); ctx.arc(px, py, r, 0, 7); ctx.fill();
        ctx.fillStyle = reveal > 0.45 ? "rgba(70,150,84,0.8)" : "rgba(120,150,124,0.4)";
        ctx.beginPath(); ctx.arc(px - r * 0.3, py - r * 0.35, r * 0.55, 0, 7); ctx.fill();
      }
    // water: lakes/ponds/streams crisp over the terrain
    ctx.fillStyle = currentSeason.id === "winter" ? "rgba(220,240,250,0.95)" : "rgba(96,182,224,0.92)";
    for (const b of WATER_BODIES) {
      if (b.id === "fountain") continue;
      ctx.beginPath();
      ctx.ellipse(X(b.x), Y(b.z), Math.max(2, b.rx * view.scale), Math.max(2, b.rz * view.scale), 0, 0, 7);
      ctx.fill();
    }
    ctx.strokeStyle = "rgba(96,182,224,0.9)"; ctx.lineCap = "round";
    const stream = (pts, w) => { ctx.lineWidth = Math.max(2, w * view.scale); ctx.beginPath();
      pts.forEach(([x, z], i) => i ? ctx.lineTo(X(x), Y(z)) : ctx.moveTo(X(x), Y(z))); ctx.stroke(); };
    stream(Array.from({ length: 17 }, (_, i) => { const z = 24 - i * 10; return [streamCenterX(z), z]; }), 5);
    stream(Array.from({ length: 25 }, (_, i) => { const x = -300 + i * 26; return [x, northStreamZ(x)]; }), 5);
    stream(Array.from({ length: 25 }, (_, i) => { const x = -300 + i * 26; return [x, silverStreamZ(x)]; }), 5.5);
    // paths: sandy routes, brighter where visited
    for (const path of MAP_PATHS) {
      ctx.strokeStyle = "rgba(120,90,50,0.55)"; ctx.lineWidth = Math.max(2.4, 3.4 * view.scale);
      ctx.beginPath(); path.forEach(([x, z], i) => i ? ctx.lineTo(X(x), Y(z)) : ctx.moveTo(X(x), Y(z))); ctx.stroke();
      ctx.strokeStyle = "#f0dcb0"; ctx.lineWidth = Math.max(1.4, 2.2 * view.scale);
      ctx.beginPath(); path.forEach(([x, z], i) => i ? ctx.lineTo(X(x), Y(z)) : ctx.moveTo(X(x), Y(z))); ctx.stroke();
    }
    // flower fields named when their country is visited
    ctx.textAlign = "center";
    for (const f of MAP_FIELDS) {
      if (mapRevealAt(f.x, f.z, areas) < 0.4) continue;
      ctx.font = `bold ${Math.max(11, 5.2 * view.scale)}px Georgia`;
      ctx.fillStyle = "#4a3226"; ctx.strokeStyle = "rgba(255,250,230,0.85)"; ctx.lineWidth = 3;
      ctx.strokeText("🌸 " + f.name, X(f.x), Y(f.z)); ctx.fillText("🌸 " + f.name, X(f.x), Y(f.z));
    }
    // houses in visited country: little house glyph + owner when zoomed
    HOUSE_DEFS.forEach((h, i) => {
      const rg = regionAt(h.x, h.z);
      if (rg && !seen(rg)) return;
      const px = X(h.x), py = Y(h.z), s = clamp(3.4 * view.scale, 4, 13);
      ctx.fillStyle = "#fff7e0"; ctx.strokeStyle = "#7a4a2a"; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.rect(px - s * 0.55, py - s * 0.1, s * 1.1, s * 0.85); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#c75146"; ctx.beginPath();
      ctx.moveTo(px - s * 0.75, py - s * 0.1); ctx.lineTo(px, py - s * 0.85); ctx.lineTo(px + s * 0.75, py - s * 0.1);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#ffd166"; ctx.fillRect(px - s * 0.16, py + s * 0.25, s * 0.32, s * 0.5);
      if (view.scale > 1.15 && ENTERABLE_HOUSES[i]) {
        ctx.font = `${Math.max(10, 4.4 * view.scale)}px Georgia`; ctx.fillStyle = "#5a3a20";
        ctx.strokeStyle = "rgba(255,250,230,0.9)"; ctx.lineWidth = 3;
        const label = ENTERABLE_HOUSES[i].owner;
        ctx.strokeText(label, px, py + s + 12); ctx.fillText(label, px, py + s + 12);
      }
    });
    houseLanterns.forEach((l, i) => {
      if (!S.act2.houses.includes(i)) return;
      ctx.font = `${clamp(5 * view.scale, 9, 20)}px Georgia`;
      ctx.fillText("🏮", X(l.x), Y(l.z));
    });
    // region names, visited only — mist keeps the rest secret
    for (const r of MAP_REGIONS) {
      if (!seen(r)) continue;
      const px = X(r.x), py = Y(r.z);
      if (px < -90 || py < -30 || px > cv.width + 90 || py > cv.height + 30) continue;
      const fs = clamp(6.4 * view.scale, 13, 30);
      ctx.font = `bold ${fs}px Georgia`; ctx.textAlign = "center";
      ctx.strokeStyle = "rgba(255,250,230,0.92)"; ctx.lineWidth = 4;
      ctx.strokeText(r.name, px, py - 8); ctx.fillStyle = "#43301e"; ctx.fillText(r.name, px, py - 8);
    }
    // gold star: where the current objective is
    { const t = objectiveTarget(), sx = X(t.x), sy = Y(t.z);
      ctx.font = "30px Georgia"; ctx.textAlign = "center";
      ctx.strokeStyle = "rgba(255,250,230,0.95)"; ctx.lineWidth = 4;
      ctx.strokeText("⭐", sx, sy + 10); ctx.fillText("⭐", sx, sy + 10);
      ctx.font = "bold 14px Georgia"; ctx.fillStyle = "#7a4a00";
      ctx.strokeText(t.label, sx, sy + 30); ctx.fillText(t.label, sx, sy + 30); }
    // player marker + facing (story-north up)
    const px = X(player.position.x), py = Y(player.position.z);
    const fa = Math.atan2(Math.sin(player.rotation.y), -Math.cos(player.rotation.y));
    ctx.save(); ctx.translate(px, py); ctx.rotate(fa);
    ctx.fillStyle = "#c75146"; ctx.strokeStyle = "#fff7e0"; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(0, -15); ctx.lineTo(10, 11); ctx.lineTo(-10, 11); ctx.closePath();
    ctx.fill(); ctx.stroke(); ctx.restore();
    ctx.font = "bold 15px Georgia"; ctx.textAlign = "center"; ctx.fillStyle = "#43301e";
    ctx.strokeStyle = "rgba(255,250,230,0.92)"; ctx.lineWidth = 4;
    const label = name() || "You";
    ctx.strokeText(label, px, py + 30); ctx.fillText(label, px, py + 30);
    // compass + scale
    ctx.font = "bold 19px Georgia"; ctx.textAlign = "left"; ctx.fillStyle = "#43301e";
    ctx.fillText("N ↑", 16, 30);
    ctx.font = "13px Georgia"; ctx.fillText("story-north", 16, 50);
    const bar = 50 * view.scale;
    ctx.strokeStyle = "#43301e"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(16, cv.height - 18); ctx.lineTo(16 + bar, cv.height - 18); ctx.stroke();
    ctx.fillText("a short walk", 16, cv.height - 26);
  }
  draw();
  const zoomAt = (factor, px, py) => {
    const wx = view.cx + (px - cv.width / 2) / view.scale;
    const wz = view.cz + (py - cv.height / 2) / view.scale;
    view.scale = clamp(view.scale * factor, fitScale() * 0.92, 6);
    view.cx = wx - (px - cv.width / 2) / view.scale;
    view.cz = wz - (py - cv.height / 2) / view.scale;
    draw();
  };
  $("mapZoomIn").onclick = () => zoomAt(1.45, cv.width / 2, cv.height / 2);
  $("mapZoomOut").onclick = () => zoomAt(1 / 1.45, cv.width / 2, cv.height / 2);
  $("mapMe").onclick = () => { view.cx = player.position.x; view.cz = player.position.z;
    view.scale = Math.max(view.scale, 1.7); draw(); };
  $("mapAll").onclick = () => { view.cx = 0; view.cz = -500; view.scale = fitScale(); draw(); };
  const pointers = new Map(); let pinchD = 0;
  const toCanvas = e => { const r = cv.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width * cv.width, (e.clientY - r.top) / r.height * cv.height]; };
  cv.addEventListener("pointerdown", e => { pointers.set(e.pointerId, toCanvas(e));
    try { cv.setPointerCapture(e.pointerId); } catch {} e.preventDefault(); });
  cv.addEventListener("pointermove", e => {
    if (!pointers.has(e.pointerId)) return;
    const prev = pointers.get(e.pointerId), now = toCanvas(e);
    pointers.set(e.pointerId, now);
    if (pointers.size === 1) {
      view.cx -= (now[0] - prev[0]) / view.scale;
      view.cz -= (now[1] - prev[1]) / view.scale;
      draw();
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinchD > 0 && d > 0) zoomAt(d / pinchD, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      pinchD = d;
    }
    e.preventDefault();
  });
  const endPointer = e => { pointers.delete(e.pointerId); if (pointers.size < 2) pinchD = 0; };
  cv.addEventListener("pointerup", endPointer);
  cv.addEventListener("pointercancel", endPointer);
  cv.addEventListener("wheel", e => { e.preventDefault();
    const [px, py] = toCanvas(e); zoomAt(e.deltaY < 0 ? 1.18 : 1 / 1.18, px, py); }, { passive: false });
  cv.addEventListener("dblclick", e => { const [px, py] = toCanvas(e); zoomAt(1.6, px, py); });
}
$("mapBtn").onclick = showMap;
{ const cb = $("createBtn"); if (cb) cb.onclick = () => openCreator(S.act4.kindling && !S.act4.seedling ? "creature" : "flower"); }
$("journalBtn").onclick = showJournal;
$("bagBtn").onclick = showBag;
$("helpBtn").onclick = showHelp;
$("glassesBtn").onclick = () => { if (!dialogue) toggleGlasses(); };
$("wickBtn").onclick = () => { if (S.act2.wickJoined && !dialogue) wickHints(); else toast("🧚 Someone will join you soon — finish helping Luma first."); };
let running = false;
function setRun(v) {
  running = v;
  const b = $("runBtn");
  b.classList.toggle("on", v);
  b.setAttribute("aria-pressed", v ? "true" : "false");
  b.innerHTML = v ? "🏃<span>Running</span>" : "🚶<span>Walking</span>"; // label, not colour alone
}
$("runBtn").onclick = () => { if (!uiOpen()) setRun(!running); };
function refreshSoundBtn() {
  $("soundBtn").innerHTML = (AudioMagic.on ? "🔊" : "🔇") + "<span>Sound</span>";
  $("soundBtn").classList.toggle("on", AudioMagic.on);
}
$("soundBtn").onclick = () => { AudioMagic.on ? AudioMagic.disable() : AudioMagic.enable(); refreshSoundBtn(); };

/* ---------------- Controls ---------------- */
const keys = {};
let camYaw = S.camYaw || 0, camPitch = 0.42, dragHoldUntil = 0;
addEventListener("keydown", e => {
  if (!S.started || openingActive) return;
  const k = e.key.toLowerCase();
  if (dialogue) {
    // lb00009 keyboard dialogue: Enter/Space/E/→ continue, 1-9 choose,
    // Esc closes. Movement keys are swallowed, never stored.
    const line = dialogue.lines[dialogue.idx];
    const act = dialogueKeyAction(e.key, line?.choices?.length || 0);
    if (act.type !== "none" || ["enter", " ", "arrowright", "arrowleft", "arrowup", "arrowdown"].includes(k))
      e.preventDefault();
    if (e.repeat) return;
    if (act.type === "advance") $("bubbleNext").click();
    else if (act.type === "choose")
      document.querySelectorAll("#bubbleChoices button")[act.index]?.click();
    else if (act.type === "close") endDialogue();
    return;
  }
  if (!$("panel").hidden) {
    if (e.target && e.target.tagName === "INPUT") { // typing a name: letters are letters
      if (e.key === "Escape") closePanel();
      if (e.key === "Enter") { const go = $("createGo") || $("lastPageWrite"); if (go) go.click(); }
      return;
    }
    if (e.key === "Escape" || ["j", "b", "h", "m", "c"].includes(k)) closePanel();
    if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(k)) e.preventDefault();
    return;
  }
  keys[k] = true;
  if (k === "e" && nearest) nearest.act();
  if (k === "r" && !e.repeat) setRun(!running);
  if (k === "q" && S.act2.wickJoined) wickHints();
  if (k === "g" && !e.repeat) toggleGlasses();
  if (k === "j") showJournal();
  if (k === "m") showMap();
  if (k === "p") { const c = $("perfChip"); if (c) c.hidden = !c.hidden; }
  if (k === "b") showBag();
  if (k === "c" && !e.repeat) openCreator(S.act4.kindling && !S.act4.seedling ? "creature" : "flower");
  if (k === "h") showHelp();
  if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(k)) e.preventDefault();
});
addEventListener("keyup", e => keys[e.key.toLowerCase()] = false);
// lb00009 pointer isolation: UI surfaces swallow their own pointer events —
// a click on Buy/Next/Close can never start or feed a canvas drag-pan.
for (const id of ["bubble", "panel", "hudButtons", "talkBtn"]) {
  for (const ev of ["pointerdown", "pointermove", "pointerup", "click", "wheel"])
    $(id).addEventListener(ev, e => e.stopPropagation(), { passive: true });
}
// drag look — frozen entirely while dialogue/shop/panel/journal is open
let dragging = null;
canvas.addEventListener("pointerdown", e => {
  if (dragging || uiOpen()) return;
  dragging = { id: e.pointerId, x: e.clientX, y: e.clientY };
  try { canvas.setPointerCapture(e.pointerId); } catch {}
  e.preventDefault();
});
addEventListener("pointermove", e => {
  if (!dragging || e.pointerId !== dragging.id) return;
  if (uiOpen()) { dragging = null; return; }
  camYaw -= (e.clientX - dragging.x) * 0.005;
  camPitch = clamp(camPitch + (e.clientY - dragging.y) * 0.004, 0.08, 1.15);
  dragging.x = e.clientX; dragging.y = e.clientY;
  e.preventDefault();
}, { passive: false });
const dragEnd = e => { if (dragging && e.pointerId === dragging.id) { dragging = null; dragHoldUntil = elapsed + 1.0; } };
addEventListener("pointerup", dragEnd);
addEventListener("pointercancel", dragEnd);
canvas.addEventListener("wheel", e => { if (uiOpen()) e.preventDefault(); }, { passive: false });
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
joyEl.addEventListener("pointerdown", e => { if (uiOpen()) return; joy.id = e.pointerId; joyEl.setPointerCapture(e.pointerId); joyMove(e); e.preventDefault(); });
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

/* Opening state machine — lb00017: one continuous motion.
   Phases still exist (watchdog, tap, name gate), but nothing visual is
   keyed to a phase switch any more: the girl steers along one waypoint
   path with bounded acceleration, the camera eases along one keyframe
   path (openingCamSample), head/arms/door/book all damp toward targets,
   and captions/prompts crossfade. A phase change only changes targets. */
let openingActive = true, openingPhase = "enter", phaseT = 0;
let openingPath = [], openingPathIdx = 0;
let openingVel = { vx: 0, vz: 0 }, openingSpeed = 0;
let openingCamBeat = 1, openingYawOff = 0, openingPitchOff = 0;
let openingLookSmooth = null; // smoothed look target: never an instant switch
let glowAmt = 0;              // book glow/ease-out ramp, monotonic 0->1
let bookFrom = null;          // pickup starts where the book actually is
let namePromptCount = 0, namePromptSuppressed = false; // lb00009: one prompt per new story
const hadSave = !!(S.started && S.name) || [1,2,3].some(n => saveSystem.slotMeta(n));
let captionCurrent = undefined, captionTimer = null;
function setCaption(text) {
  // Crossfade: fade the old line out, swap text in the dark, fade in.
  if (text === captionCurrent) return;
  captionCurrent = text;
  const el = $("sceneCaption");
  el.classList.remove("show");
  clearTimeout(captionTimer);
  captionTimer = setTimeout(() => {
    if (!text) { el.hidden = true; return; }
    el.textContent = text; el.hidden = false;
    requestAnimationFrame(() => { if (captionCurrent === text) el.classList.add("show"); });
  }, 300);
}
function fadeInEl(el) {
  el.hidden = false;
  requestAnimationFrame(() => el.classList.add("show"));
}
function fadeOutEl(el) {
  el.classList.remove("show");
  setTimeout(() => { if (!el.classList.contains("show")) el.hidden = true; }, 520);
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
  glowAmt = 0; bookFrom = null;
  openingVel = { vx: 0, vz: 0 }; openingSpeed = 0;
  player.position.set(-4.5, 0, SHOP_Z + 7.6); player.rotation.y = Math.PI;
  girl.headG.rotation.set(0, 0, 0);
  camYaw = 0; camPitch = 0.42; openingYawOff = 0; openingPitchOff = 0;
  const s = openingCamSample(openingCamBeat);
  camera.position.set(s.pos[0], s.pos[1], s.pos[2] + SHOP_Z);
  openingLookSmooth = new THREE.Vector3(s.look[0], s.look[1], s.look[2] + SHOP_Z);
  camera.lookAt(openingLookSmooth);
  for (const id of ["sceneTap", "nameBox"]) { $(id).classList.remove("show"); $(id).hidden = true; }
}
function startOpeningScene(fromChoice = false) {
  namePromptCount = 0; namePromptSuppressed = false;
  if (!fromChoice) openingCamBeat = OPENING_BEAT_INDEX.enter; // first frame: no prior shot to jump from
  resetBookstoreScene();
  openingPhase = "enter"; phaseT = 0;
  // One path: through the door, across the rug, to the centre shelf.
  openingPath = [[-4.35, SHOP_Z + 4.3], [-1.7, SHOP_Z + 2.0], [0.85, SHOP_Z - 3.15]];
  openingPathIdx = 0;
  setCaption("One quiet afternoon, a girl stepped into The Corner Bookshop…");
}
// Steer toward (tx,tz); returns true once settled there. Velocity is
// continuous across calls and across phase changes — no start/stop jumps.
function steerGirl(tx, tz, dt, maxSpeed, arrive = true) {
  const dx = tx - player.position.x, dz = tz - player.position.z;
  const r = openingSteer(openingVel.vx, openingVel.vz, dx, dz, maxSpeed, dt, arrive);
  openingVel = { vx: r.vx, vz: r.vz }; openingSpeed = r.speed;
  player.position.x += r.vx * dt; player.position.z += r.vz * dt;
  if (r.speed > 0.12)
    player.rotation.y = angleLerp(player.rotation.y, Math.atan2(r.vx, r.vz), dampFactor(4.5, dt));
  return r.dist < 0.2 && r.speed < 0.6;
}
function settleGirl(dt) { // ease to a standstill where she is
  steerGirl(player.position.x, player.position.z, dt, 0, true);
}
function updateOpening(dt, t) {
  phaseT += dt;
  // gentle shop life
  if (shopCat) shopCat.userData.body.scale.y = 0.55 + Math.sin(t * 1.7) * 0.035;
  if (shopDust) { shopDust.rotation.y = Math.sin(t * 0.07) * 0.02; shopDust.position.y = Math.sin(t * 0.24) * 0.08; }
  let armRTarget = null, armLTarget = null;
  let headYTarget = Math.sin(t * 0.5) * 0.1, headXTarget = 0.02;

  if (openingPhase === "choice") {
    settleGirl(dt);
    headYTarget = Math.sin(t * 0.5) * 0.14;
  } else if (openingPhase === "enter" || openingPhase === "browseWalk") {
    const [tx, tz] = openingPath[Math.min(openingPathIdx, openingPath.length - 1)];
    const last = openingPathIdx >= openingPath.length - 1;
    const settled = steerGirl(tx, tz, dt, 2.15, last);
    const dist = Math.hypot(tx - player.position.x, tz - player.position.z);
    if (!last && dist < 0.65) { // corner the waypoint at speed, no pause
      openingPathIdx++;
      if (openingPathIdx === 2 && openingPhase === "enter") {
        openingPhase = "browseWalk"; phaseT = 0;
        setCaption("She wandered past the shelves, running her finger along the spines — looking for a story that felt like hers.");
      }
    } else if (last && settled) {
      openingPhase = "browse"; phaseT = 0; // facing eases to the shelf below
    }
    // door: swings as she nears it, drifts shut once she is inside
    const doorDist = Math.hypot(player.position.x + 4.5, player.position.z - (SHOP_Z + 6));
    const doorTarget = (player.position.z > SHOP_Z + 4.4 && doorDist < 2.6) ? 1.85 : 0;
    shopDoor.rotation.y += (doorTarget - shopDoor.rotation.y) * dampFactor(2.4, dt);
  } else if (openingPhase === "browse") {
    // slow sidestep along the shelf, fingertips on the spines; if a
    // watchdog skip left her far away she simply walks the rest of the way
    const dist = Math.hypot(1.42 - player.position.x, SHOP_Z - 3.15 - player.position.z);
    steerGirl(1.42, SHOP_Z - 3.15, dt, clamp(dist * 0.8, 0.34, 1.7), true);
    if (dist < 1.1) // blend travel facing into shelf facing, never a snap
      player.rotation.y = angleLerp(player.rotation.y, Math.PI, dampFactor(2.2, dt));
    headYTarget = Math.sin(phaseT * 0.85) * 0.42;             // reading the spines
    headXTarget = 0.08 + Math.sin(phaseT * 0.5) * 0.07;
    armRTarget = -1.15 + Math.sin(phaseT * 0.85) * 0.16;
    if (phaseT > 3.4) {
      openingPhase = "glow"; phaseT = 0;
      setCaption("Then — one book began to glow. As if it had been waiting for her all along.");
      const tap = $("sceneTap"); tap.textContent = "✨ Tap the glowing book"; fadeInEl(tap);
      AudioMagic.bell();
    }
  } else if (openingPhase === "glow") {
    settleGirl(dt);
    player.rotation.y = angleLerp(player.rotation.y, Math.PI, dampFactor(2.2, dt));
    headYTarget = 0.12; headXTarget = 0.05;
    armRTarget = -0.95; // hand hovering, drawn to it
    glowAmt = Math.min(1, glowAmt + dt / 1.7);
    const e = glowAmt * glowAmt * (3 - 2 * glowAmt);
    const pulse = 0.5 + 0.5 * Math.sin(t * 3.4);
    glowBookLight.intensity = e * (3.2 + pulse * 3.4);
    glowBook.userData.coverMats.forEach(m => m.emissiveIntensity = e * (0.22 + pulse * 0.3));
    glowBook.position.z = GLOW_BOOK_HOME.z + e * 0.24; // eases itself out, monotonic
    if (Math.random() < dt * 5 * e)
      sparkleBurst(glowBook.position.x, glowBook.position.y, glowBook.position.z + SHOP_Z, 0xffd166, 4, 0.35);
  } else if (openingPhase === "pickup") {
    const k = clamp(phaseT / 2.3, 0, 1), e = k * k * (3 - 2 * k);
    steerGirl(1.6, SHOP_Z - 3.45, dt, 1.0, true);
    player.rotation.y = angleLerp(player.rotation.y, Math.PI, dampFactor(2.5, dt));
    headYTarget = 0.05; headXTarget = 0.14;
    armRTarget = -1.35 + e * 0.55; armLTarget = -0.25 - e * 0.75;    // both hands come up to hold it
    if (!bookFrom) bookFrom = { pos: glowBook.position.clone(), rotX: glowBook.rotation.x };
    const hands = new THREE.Vector3(player.position.x, 1.32, player.position.z - SHOP_Z - 0.58);
    glowBook.position.lerpVectors(bookFrom.pos, hands, e); // from where it glowed, no snap home
    glowBook.rotation.x = bookFrom.rotX + (-0.35 - bookFrom.rotX) * e;
    glowBookLight.intensity = 5 + e * 3;
    glowBook.userData.coverMats.forEach(m => m.emissiveIntensity = 0.3 + e * 0.15);
    if (k >= 1) {
      openingPhase = "open"; phaseT = 0;
      setCaption("“The Last Bell of the Listening Kingdom…” she read — and opened it.");
      AudioMagic.sparkle();
    }
  } else if (openingPhase === "open" || openingPhase === "name") {
    settleGirl(dt);
    armRTarget = -0.8; armLTarget = -1.0;
    headYTarget = 0; headXTarget = 0.22; // looking down into the pages
    const k = openingPhase === "name" ? 1 : clamp(phaseT / 2.6, 0, 1), e = k * k * (3 - 2 * k);
    glowBookCover.rotation.y = -2.35 * e;                            // cover swings open
    glowBook.rotation.x += ((-0.35 - 0.3 * e) - glowBook.rotation.x) * dampFactor(3, dt);
    // book stays in her hands; the gentle float fades in with the opening
    const fx = Math.sin(player.rotation.y), fz = Math.cos(player.rotation.y);
    const anchor = new THREE.Vector3(
      player.position.x + fx * 0.58,
      1.32 + Math.sin(t * 1.6) * 0.02 * e,
      player.position.z - SHOP_Z + fz * 0.58);
    glowBook.position.lerp(anchor, dampFactor(3.2, dt));
    glowBookLight.intensity = 8 + e * 26 + Math.sin(t * 2.6) * 2.2 * e; // gold light swells
    glowBook.userData.coverMats.forEach(m => m.emissiveIntensity = 0.35 + e * 0.4);
    if (openingPhase === "open" && Math.random() < dt * 14 * e)
      sparkleBurst(glowBook.position.x, glowBook.position.y + 0.25, glowBook.position.z + SHOP_Z, 0xffe9a8, 5, 0.8);
    if (openingPhase === "name") {
      player.rotation.y = angleLerp(player.rotation.y, 0.35, dampFactor(1.4, dt)); // turns toward us
      glowBook.rotation.y = angleLerp(glowBook.rotation.y, player.rotation.y, dampFactor(2.5, dt));
      headYTarget = 0; headXTarget = 0.08; // lifts her eyes to us
    }
    if (openingPhase === "open" && phaseT > 3.0) showNameBox();
  }

  // walk cycle: stride follows actual speed, limbs settle as she settles
  const blendTarget = clamp(openingSpeed / 2.15, 0, 1);
  moveBlend += (blendTarget - moveBlend) * dampFactor(5, dt);
  walkPhase += dt * (2.0 + openingSpeed * 3.5) * Math.max(moveBlend, 0.001);
  const swing = Math.sin(walkPhase) * 0.75 * moveBlend;
  girl.legL.rotation.x = swing; girl.legR.rotation.x = -swing;
  girl.armL.rotation.x += ((armLTarget !== null ? armLTarget : -swing * 0.85) - girl.armL.rotation.x) * dampFactor(4.5, dt);
  girl.armR.rotation.x += ((armRTarget !== null ? armRTarget : swing * 0.85) - girl.armR.rotation.x) * dampFactor(4.5, dt);
  girl.headG.rotation.y = angleLerp(girl.headG.rotation.y, headYTarget, dampFactor(3.2, dt));
  girl.headG.rotation.x += (headXTarget - girl.headG.rotation.x) * dampFactor(3.2, dt);
  player.position.y = Math.abs(Math.cos(walkPhase)) * 0.035 * moveBlend; // model-only bob, never camera
  girl.dress.rotation.z = Math.sin(walkPhase) * 0.05 * moveBlend;

  // camera: one eased path through the beats + smoothed drag-pan offset.
  // Position and look target both damp; nothing switches instantly.
  const beatTarget = OPENING_BEAT_INDEX[openingPhase] ?? OPENING_BEAT_INDEX.enter;
  openingCamBeat = openingBeatStep(openingCamBeat, beatTarget, dt);
  const s = openingCamSample(openingCamBeat);
  const camPos = new THREE.Vector3(s.pos[0], s.pos[1], s.pos[2] + SHOP_Z);
  const camTarget = new THREE.Vector3(s.look[0], s.look[1], s.look[2] + SHOP_Z);
  openingYawOff += (clamp(camYaw, -0.65, 0.65) - openingYawOff) * dampFactor(6, dt);
  openingPitchOff += (clamp(camPitch - 0.42, -0.22, 0.34) - openingPitchOff) * dampFactor(6, dt);
  const off = camPos.clone().sub(camTarget);
  off.applyAxisAngle(new THREE.Vector3(0, 1, 0), openingYawOff);
  off.y += openingPitchOff * 3.2;
  const desired = camTarget.clone().add(off);
  if (enteringWorld) { // gold-light dissolve: slow push toward the book
    const dk = clamp((performance.now() - enterStartedAt) / DISSOLVE.swapAt, 0, 1);
    desired.lerp(camTarget, (dk * dk * (3 - 2 * dk)) * 0.38);
    glowBookLight.intensity += dk * 30;
  }
  camera.position.lerp(desired, dampFactor(2.6, dt));
  if (!openingLookSmooth) openingLookSmooth = camTarget.clone();
  openingLookSmooth.lerp(camTarget, dampFactor(2.6, dt));
  camera.lookAt(openingLookSmooth);
}
function showNameBox() {
  // lb00009: exactly one prompt per new story. Watchdog/phase forcing and
  // repeat calls are no-ops; Continue suppresses the prompt entirely.
  const next = nextNamePromptCount(namePromptCount, namePromptSuppressed);
  if (next === namePromptCount) return;
  namePromptCount = next;
  openingPhase = "name"; phaseT = 0;
  setCaption(null);
  fadeOutEl($("sceneTap"));
  fadeInEl($("nameBox")); // rises and fades in as she turns to us
  if (hadSave && S.name) $("nameInput").value = S.name;
  try { $("nameInput").focus({ preventScroll: true }); } catch { try { $("nameInput").focus(); } catch {} }
}
function tapGlowingBook() {
  if (!openingActive || openingPhase !== "glow") return;
  fadeOutEl($("sceneTap"));
  bookFrom = { pos: glowBook.position.clone(), rotX: glowBook.rotation.x };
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

let enteringWorld = false, enterStartedAt = 0, enterSwapped = false, enterFresh = false, enterName = "";
function finishEnterUI(fresh) {
  if (!enteringWorld && $("openingUI").hidden) return;
  if (!enterSwapped) swapIntoWorld(); // watchdog path: never strand her
  enteringWorld = false;
  $("openingUI").hidden = true; $("hud").hidden = false;
  $("fadeWhite").classList.remove("on"); // gold light clears over the village
  if (!finishEnterUI.toasted) {
    finishEnterUI.toasted = true;
    toast(fresh
      ? `✨ Welcome to Lantern Village, ${name()}!<br>Walk with WASD or the joystick. Luma the fairy is waiting by her lantern.`
      : `✨ Welcome back, ${name()}!<br>${objectiveText()}`, 5200);
  }
}
// The world swap happens once, at peak gold light — outfit change, shop
// hidden, teleport, camera reset are all invisible under the dissolve.
function swapIntoWorld() {
  if (enterSwapped) return;
  enterSwapped = true;
  if (enterFresh) {
    S = freshState(); S.name = enterName; S.started = true;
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
  openingActive = false; openingPhase = "done";
  refreshGroveGate(); // lb00032: grove gate follows THIS story's M12 state
  applyMendVisuals(); restorePlanted(); // lb00033: mends/sunflower/planted follow this story
  if (S.fountainRepaired) S.act2.wickJoined = true; placeWickAtShoulder();
  try {
    applyOutfit();                     // ordinary -> kingdom clothes, in the light
    applyMendVisuals();
    shop.visible = false;
    // camera eases from a wider/higher arrival framing to normal follow
    camGroundY = terrainHeightAt(player.position.x, player.position.z);
    const arrDist = 15;
    camera.userData.smooth = new THREE.Vector3(
      player.position.x + Math.sin(camYaw) * Math.cos(0.55) * arrDist,
      camGroundY + 1.8 + Math.sin(0.55) * arrDist,
      player.position.z + Math.cos(camYaw) * Math.cos(0.55) * arrDist);
    // hard guarantee after smoothing: re-clamp the actual camera segment
    const padNow = interiorPadAt(player.position.x, player.position.z); // lb00047: was undefined (caught, clamp+save skipped)
    const hard = resolveCameraBoom(player.position.x, player.position.z,
      camera.userData.smooth.x, camera.userData.smooth.z, padNow, HOUSE_DEFS);
    camera.userData.smooth.x = hard.x; camera.userData.smooth.z = hard.z;
    if (padNow) camera.userData.smooth.y = Math.min(camera.userData.smooth.y, 5.6); // under ceiling
    camera.position.copy(camera.userData.smooth);
    camera.lookAt(player.position.x, cameraLookY(camGroundY), player.position.z);
    saveNow(); refreshHud(); document.body.classList.add("in-world");
  } catch (err) { console.warn("swapIntoWorld visuals", err); }
  $("hud").hidden = false;
}
function enterWorld(fresh) {
  if (enteringWorld) return; // double-tap / Enter+click: one transition only
  if (fresh) {
    const nm = $("nameInput").value.trim().slice(0, 14);
    if (!nm) {
      $("nameBox").classList.remove("need-name"); void $("nameBox").offsetWidth;
      $("nameBox").classList.add("need-name");
      $("nameInput").placeholder = "Amy";
      try { $("nameInput").focus({ preventScroll: true }); } catch {}
      return;
    }
    enterName = nm;
  } else {
    namePromptSuppressed = true; // Continue never re-prompts for a name
  }
  enteringWorld = true; enterSwapped = false; enterFresh = fresh;
  enterStartedAt = performance.now();
  // prompts leave at once — she is never asked twice, not even in the fade
  fadeOutEl($("nameBox")); fadeOutEl($("choiceBox")); setCaption(null);
  try { $("nameInput").blur(); } catch {}
  try { AudioMagic.transitionSwell(); } catch {}
  requestAnimationFrame(() => $("fadeWhite").classList.add("on")); // gold light rises
  // Timers, not rAF/audio/transitionend; the watchdog forces swap+finish
  // if even these are throttled (lb00007 safety, kept).
  setTimeout(() => swapIntoWorld(), DISSOLVE.swapAt);
  setTimeout(() => finishEnterUI(fresh), DISSOLVE.finishAt);
}
const safeAudio = () => { try { AudioMagic.enable(); refreshSoundBtn(); } catch {} };
$("beginBtn").onclick = () => { enterWorld(true); safeAudio(); };
$("continueBtn").onclick = () => { enterWorld(false); safeAudio(); };
function renderSlotPicker(replaceMode = false) {
  const box = $("slotPicker"); if (!box) return;
  box.innerHTML = "";
  for (let n = 1; n <= SLOT_COUNT; n++) {
    const meta = saveSystem.slotMeta(n);
    const card = document.createElement("button");
    card.type = "button"; card.className = "slot-card";
    card.innerHTML = meta
      ? `<b>Slot ${n} · ${meta.name}</b><span>${meta.progress}</span><span>${meta.season} · ${meta.date}</span>`
      : `<b>Slot ${n}</b><span>Empty — a story waiting to happen</span>`;
    card.onclick = () => {
      if (replaceMode && meta) {
        if (!confirm(`Replace ${meta.name}'s story in slot ${n} with a brand-new story?`)) return;
        saveSystem.setActive(n); $("newStoryBtn").onclick = null;
        openingRestarting = false;
        const empty = n; saveSystem.setActive(empty);
        fadeOutEl($("choiceBox"));
        const fade = $("fadeWhite"); fade.classList.add("quick", "on");
        setTimeout(() => { startOpeningScene(true);
          requestAnimationFrame(() => fade.classList.remove("on"));
          setTimeout(() => fade.classList.remove("quick"), 700); }, 520);
        return;
      }
      if (!meta) { saveSystem.setActive(n); $("newStoryBtn").click(); return; }
      if (n === saveSystem.activeSlot) { enterWorld(false); safeAudio(); }
      else { saveSystem.setActive(n); location.reload(); } // load that slot cleanly
    };
    box.appendChild(card);
  }
}
renderSlotPicker();
let openingRestarting = false;
$("newStoryBtn").onclick = () => {
  if (openingRestarting) return;
  const empty = saveSystem.emptySlot();
  if (!empty) { // never overwrite silently: she must pick a slot to replace
    setCaption("All three story slots are full. Choose a slot below to replace it with a new story.");
    renderSlotPicker(true); return;
  }
  saveSystem.setActive(empty); // new game in the empty slot; others untouched
  openingRestarting = true; safeAudio();
  fadeOutEl($("choiceBox"));
  const fade = $("fadeWhite");
  fade.classList.add("quick", "on"); // gold light rises over the choice
  setTimeout(() => {
    startOpeningScene(true); // reset happens under the light, beat eases on
    requestAnimationFrame(() => fade.classList.remove("on"));
    setTimeout(() => { fade.classList.remove("quick"); openingRestarting = false; }, 700);
  }, 520);
};
$("nameInput").addEventListener("keydown", e => {
  // the one and only Enter handler for the name prompt (lb00009: the old
  // duplicate window handler double-fired with button focus)
  if (e.key === "Enter" && !e.repeat) { e.preventDefault(); enterWorld(true); safeAudio(); }
  e.stopPropagation();
});
/* Watchdog (lb00007): wall-clock interval, independent of rAF visibility,
   audio unlock, and tap events. Forces any overstayed opening phase onward
   and completes the fade->village swap if its timers were throttled. */
{
  let seenPhase = openingPhase, phaseSince = performance.now();
  setInterval(() => {
    const now = performance.now();
    if (enteringWorld) {
      const el = now - enterStartedAt;
      if (!enterSwapped && el > DISSOLVE.watchdogSwapAt) swapIntoWorld();
      if (el > DISSOLVE.watchdogFinishAt) finishEnterUI(enterFresh);
      return;
    }
    if (!openingActive) return;
    if (openingPhase !== seenPhase) { seenPhase = openingPhase; phaseSince = now; return; }
    const action = openingWatchdogAction(openingPhase, now - phaseSince);
    if (!action) return;
    phaseSince = now;
    if (action === "reprompt") {
      // lb00009: never re-prompt. The name box waits, exactly as first shown.
    } else if (action === "name") showNameBox();
    else if (action === "pickup") tapGlowingBook();
    else if (action === "glow") {
      openingPhase = "glow"; phaseT = 0;
      const tap = $("sceneTap"); tap.textContent = "✨ Tap the glowing book"; fadeInEl(tap);
    } else { openingPhase = action; phaseT = 0; }
  }, 500);
}
if (hadSave) {
  openingCamBeat = OPENING_BEAT_INDEX.choice;
  resetBookstoreScene();
  openingPhase = "choice"; phaseT = 0;
  player.position.set(-3.4, 0, SHOP_Z + 3.4); player.rotation.y = 0.55;
  setCaption(null);
  fadeInEl($("choiceBox"));
} else {
  startOpeningScene();
}

/* ---------------- Behavior profiles & main loop ---------------- */
let walkPhase = 0, moveBlend = 0;
const moveLatch = { active: false, ux: 0, uz: -1, wx: 0, wz: -1 };
let waterSinkY = 0, rippleTimer = 0;
const rabbitState = { mode: "pause", t: 2.5, from: rabbitPatches[0].clone(), to: rabbitPatches[1].clone(), hop: 0 };
const clock = new THREE.Clock();
let elapsed = 0, promptTimer = 0, autosaveTimer = 0, boundToastAt = 0, camGroundY = 0;
let lastStride = 0;
function surfaceAt(x, z, waterState) {
  if (waterState && waterState !== "dry") return "water";
  if (inAnyInterior(x, z)) return "wood";
  if (Math.abs(x) < 3.2 && z > -38 && z < 22) return "path"; // village path
  for (let i = 0; i < ROUTE.length - 1; i++) { // east path polyline
    const [ax, az] = ROUTE[i], [bx, bz] = ROUTE[i + 1];
    const t = clamp(((x - ax) * (bx - ax) + (z - az) * (bz - az)) /
      ((bx - ax) ** 2 + (bz - az) ** 2), 0, 1);
    if (Math.hypot(x - (ax + (bx - ax) * t), z - (az + (bz - az) * t)) < 2.4) return "path";
  }
  return "grass";
}

/* Water ripples: expanding fading rings at the surface */
const ripples = [];
function spawnRipple(x, y, z) {
  const m = mesh(new THREE.RingGeometry(0.42, 0.55, 26),
    new THREE.MeshBasicMaterial({ color: 0xeaf7ff, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide }),
    x, y, z, false);
  m.rotation.x = -Math.PI / 2; scene.add(m);
  ripples.push({ m, life: 0 });
}
/* lb00023 sit-for-tea (Alyssa): chair at Marigold's table, restore */
let seated = false;
function sitForTea() {
  seated = true;
  player.position.set(340.5, 0.18, -340.6);
  player.rotation.y = -Math.PI / 2; // facing the table + Marigold
  girl.legL.rotation.x = girl.legR.rotation.x = -1.35; // knees bent, feet down
  girl.armL.rotation.x = girl.armR.rotation.x = -0.7; // hands to the cup
  S.inventory.honeyCake += 2; // snacks for the road
  toast("🍵 Warm tea, honey snacks, and a kind old woman asking about your day. You feel rested. (+2 honey cakes — press E or walk to stand)", 5600);
  AudioMagic.chime && AudioMagic.chime();
  markDirty(); saveSoon();
}
function standUp() {
  seated = false;
  girl.legL.rotation.x = girl.legR.rotation.x = 0;
  player.position.set(341.6, 0, -340.6);
}
/* lb00023 season runtime: tint foliage, snow, frozen lakes, calendar */
let seasonMats = null, snowPoints = null, iceToastAt = 0;
function applySeason(announce) {
  if (!seasonMats) {
    seasonMats = [];
    scene.traverse(o => {
      if (o.isMesh && o.material && o.material.color && !o.material.userData.seasonBase) {
        const c = o.material.color;
        // deciduous foliage/grass only: evergreens (deep pine green, low red)
        // stay unchanged all year, per the seasons plugin spec.
        if (c.g > c.r + 0.04 && c.g > c.b + 0.02 && c.r > 0.22) {
          o.material.userData.seasonBase = c.clone(); seasonMats.push(o.material);
        }
        if (o.material.vertexColors && !o.material.userData.groundBase) {
          o.material.userData.groundBase = c.clone();
          (window.__groundMats = window.__groundMats || []).push(o.material);
        }
        if (c.r > 0.55 && c.g > 0.22 && c.g < 0.55 && c.b < 0.35 && !o.material.userData.roofBase) {
          o.material.userData.roofBase = c.clone();
          (window.__roofMats = window.__roofMats || []).push(o.material);
        }
      }
    });
  }
  const target = new THREE.Color(currentSeason.leaf);
  for (const m of seasonMats) m.color.copy(m.userData.seasonBase).lerp(target, currentSeason.mix);
  if (scene.fog) scene.fog.color.set(currentSeason.fog);
  if (snowPoints) { // snowfall winter, leaf-fall autumn
    snowPoints.visible = currentSeason.id === "winter" || currentSeason.id === "autumn";
    snowPoints.material.color.set(currentSeason.id === "winter" ? 0xffffff : 0xe07b39);
    snowPoints.material.size = currentSeason.id === "winter" ? 0.32 : 0.42;
  }
  // snow on ground + roofs in winter; warm tint autumn; fresh spring
  const groundTint = { spring: 0xffffff, summer: 0xffffff, autumn: 0xf2d8b0, winter: 0xdfeaf5 }[currentSeason.id];
  for (const m of (window.__groundMats || [])) m.color.set(groundTint);
  for (const m of (window.__roofMats || []))
    m.color.copy(m.userData.roofBase).lerp(new THREE.Color(0xffffff), currentSeason.id === "winter" ? 0.55 : 0);
  // deciduous canopy: spring regrow -> summer full bloom -> autumn thin -> winter bare
  const canopyScale = { spring: 0.85, summer: 1.05, autumn: 0.95, winter: 0.5 }[currentSeason.id];
  for (const c of canopySway) c.g.scale.setScalar(canopyScale);
  if (window.__winterClothes) window.__winterClothes.visible = currentSeason.id === "winter";
  // lb00025 seasonal denizens (NO day/night cycle in Last Bell — seasons only):
  // warm scarves on every fairy in winter, brighter windows/lanterns in the
  // cold seasons, ice sheets on ponds/lakes, butterflies spring/summer.
  for (const g of (window.__fairies || [])) {
    if (!g.userData.scarf) {
      const sc = mesh(new THREE.TorusGeometry(0.24, 0.1, 8, 18), mat(0x74c0e8), 0, 0.34, 0, false);
      sc.rotation.x = Math.PI / 2; g.add(sc); g.userData.scarf = sc;
    }
    g.userData.scarf.visible = currentSeason.id === "winter";
  }
  if (!window.__warmMats) {
    window.__warmMats = [];
    scene.traverse(o => { if (o.isMesh && o.material && o.material.emissive &&
      o.material.emissiveIntensity > 0.5 && o.material.emissive.r > o.material.emissive.b)
      window.__warmMats.push([o.material, o.material.emissiveIntensity]); });
  }
  const warmBoost = { spring: 1, summer: 0.9, autumn: 1.25, winter: 1.6 }[currentSeason.id];
  for (const [m, base] of window.__warmMats) m.emissiveIntensity = base * warmBoost;
  if (!window.__iceSheets) {
    window.__iceSheets = [];
    for (const b of WATER_BODIES) if (/pond|lake/.test(b.id)) {
      const ice = mesh(new THREE.CircleGeometry(1, 36),
        mat(0xeaf6ff, { transparent: true, opacity: 0.88, roughness: 0.25 }),
        b.x, b.surfaceY + 0.03, b.z, false, true);
      ice.rotation.x = -Math.PI / 2; ice.scale.set(b.rx, b.rz, 1);
      scene.add(ice); window.__iceSheets.push(ice);
    }
  }
  for (const ice of window.__iceSheets) ice.visible = currentSeason.id === "winter";
  if (window.__butterflies) window.__butterflies.visible =
    currentSeason.id === "spring" || currentSeason.id === "summer";
  // seasonal routines: the twins roam by season
  const twinSpots = { spring: [[-60, 44], [-56, 48]], summer: [[-13, -16], [-19, -23]],
    autumn: [[14, 6], [9, 4]], winter: [[-4, 8], [4, 9]] }[currentSeason.id];
  if (typeof wren !== "undefined" && twinSpots) {
    wren.g.position.set(twinSpots[0][0], 1.8, twinSpots[0][1]);
    willa.g.position.set(twinSpots[1][0], 1.8, twinSpots[1][1]);
  }
  for (const f of (window.__flowerFields || [])) f.heads.visible = currentSeason.id !== "winter";
  S.side.seasonsSeen[currentSeason.id] = true;
  const seen = Object.keys(S.side.seasonsSeen).length;
  if (seen >= 4 && !S.side.seasonsReward) {
    S.side.seasonsReward = true; S.inventory.gems += 40;
    setTimeout(() => toast("🍂 Side quest done: Four Seasons! +40 💎 gems. You've lived a whole kingdom year.", 6000), 1200);
  }
  if (announce) toast(currentSeason.icon + " " + currentSeason.name + " has come to the Listening Kingdom. " + seasonLine(), 5600);
  refreshHud(); markDirty();
}
{ // snowfall (winter only), follows the player
  const N = 900, pos = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) { pos[i*3] = rand(-45, 45); pos[i*3+1] = rand(0, 32); pos[i*3+2] = rand(-45, 45); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  snowPoints = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.32, transparent: true, opacity: 0.9 }));
  snowPoints.frustumCulled = false; snowPoints.visible = false; scene.add(snowPoints);
}
/* lb00024 perf runtime */
const perf = { fps: 60, ema: 16.7, drawCalls: 0, triangles: 0, tier: 0, culled: 0, reportAt: 0, cullAt: 0 };
window.__perf = perf;
function applyQualityTier(tier) {
  perf.tier = Math.max(0, Math.min(PERF_BUDGET.pixelRatioTiers.length - 1, tier));
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, PERF_BUDGET.pixelRatioTiers[perf.tier]));
  renderer.shadowMap.enabled = !PLAIN && perf.tier < PERF_BUDGET.pixelRatioTiers.length - 1;
  scene.traverse(o => { if (o.material) o.material.needsUpdate = true; });
}
function perfStep(dt) {
  perf.ema = perf.ema * 0.95 + Math.min(dt * 1000, 100) * 0.05;
  perf.fps = Math.round(1000 / Math.max(perf.ema, 0.01));
  if (elapsed > perf.reportAt) {
    perf.reportAt = elapsed + 2;
    perf.drawCalls = renderer.info.render.calls;
    perf.triangles = renderer.info.render.triangles;
    // adaptive quality with hysteresis
    if (perf.fps < 32 && perf.tier < PERF_BUDGET.pixelRatioTiers.length - 1) applyQualityTier(perf.tier + 1);
    else if (perf.fps > 55 && perf.tier > 0) applyQualityTier(perf.tier - 1);
    const chip = $("perfChip");
    if (chip && !chip.hidden) chip.textContent =
      `⚙️ ${perf.fps} fps · ${perf.drawCalls} draws · ${(perf.triangles / 1000).toFixed(0)}k tris · Q${perf.tier} · culled ${perf.culled}`;
  }
  if (elapsed > perf.cullAt) { // chunk streaming: hide far chunks beyond fog
    perf.cullAt = elapsed + 0.6;
    let culled = 0;
    for (const o of scene.children) {
      if (o === player || o.isLight || o.isPoints) continue;
      // lb00048: terrain/ground spans the world — culling it by its centre
      // turned the ground sky-blue when she walked far from (35,-150).
      if (o.userData && (o.userData.ground || o.userData.noCull || o.userData.managedInterior)) continue;
      const px = o.position.x, pz = o.position.z;
      if (Math.abs(px) < 40 && Math.abs(pz) < 40) continue; // world-spanning / near origin
      if (o.isInstancedMesh) continue; // instanced nature spans regions
      const far = Math.hypot(px - player.position.x, pz - player.position.z) > PERF_BUDGET.cullDistance;
      if (o.userData.perfCulled !== far) { o.userData.perfCulled = far; o.visible = !far; }
      if (far) culled++;
    }
    perf.culled = culled;
    // lb00048: interior pads exist only from inside — never distant boxes
    for (const ir of INTERIOR_ROOMS) {
      const inside = Math.hypot(player.position.x - ir.pad[0], player.position.z - ir.pad[1]) < 22;
      ir.room.visible = inside;
      for (const e of ir.extras) e.visible = inside;
    }
    // shadow camera follows the player (snapped, no swimming)
    const sx = Math.round(player.position.x / 8) * 8, sz = Math.round(player.position.z / 8) * 8;
    sun.position.set(sx + 28, 42, sz + 18); sun.target.position.set(sx, 0, sz);
  }
}
{ // butterflies over the flower fields, spring + summer
  const N = 240, pos = new Float32Array(N * 3);
  const centers = [[-64, 52], [52, 62], [-52, -44], [56, -58], [-34, 82], [0, 10]];
  for (let i = 0; i < N; i++) { const c = centers[i % centers.length];
    pos[i*3] = c[0] + rand(-12, 12); pos[i*3+1] = rand(1, 3.4); pos[i*3+2] = c[1] + rand(-9, 9); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  window.__butterflies = new THREE.Points(geo,
    new THREE.PointsMaterial({ color: 0xff8fa3, size: 0.42, transparent: true, opacity: 0.95 }));
  window.__butterflies.frustumCulled = false; scene.add(window.__butterflies);
}
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05); elapsed += dt;
  const t = elapsed;
  perfStep(dt);
  if (S.started && !openingActive) { // kingdom calendar turns slowly
    S.dayFloat += dt / SECONDS_PER_DAY;
    const ns = seasonAt(S.dayFloat);
    if (ns.index !== currentSeason.index || ns.dayOfSeason !== currentSeason.dayOfSeason) {
      const changed = ns.index !== currentSeason.index;
      currentSeason = ns; applySeason(changed);
    }
    if (snowPoints && snowPoints.visible) {
      snowPoints.position.set(player.position.x, 0, player.position.z);
      const arr = snowPoints.geometry.attributes.position.array;
      for (let i = 0; i < arr.length; i += 3) { arr[i+1] -= dt * 3.2; arr[i] += Math.sin(t + i) * dt * 0.7; if (arr[i+1] < 0) arr[i+1] = 32; }
      snowPoints.geometry.attributes.position.needsUpdate = true;
    }
    if (window.__butterflies && window.__butterflies.visible) {
      const arr = window.__butterflies.geometry.attributes.position.array;
      for (let i = 0; i < arr.length; i += 3) {
        arr[i] += Math.sin(t * 1.7 + i) * dt * 1.6;
        arr[i+1] += Math.cos(t * 2.3 + i * 0.7) * dt * 0.9;
        arr[i+2] += Math.cos(t * 1.3 + i) * dt * 1.6;
        if (arr[i+1] < 0.6) arr[i+1] = 0.6; if (arr[i+1] > 4) arr[i+1] = 4;
      }
      window.__butterflies.geometry.attributes.position.needsUpdate = true;
    }
    if (window.__water && window.__water.ice && elapsed > iceToastAt) {
      iceToastAt = elapsed + 30;
      toast("❄️ The lake is frozen solid — you can walk right across the ice!", 4200);
    }
  }

  /* player movement (camera-relative; faces travel direction) */
  let ix = 0, iz = 0;
  if (S.started && !openingActive && !enteringWorld && !dialogue && $("panel").hidden) {
    if (keys["w"] || keys["arrowup"]) iz -= 1;
    if (keys["s"] || keys["arrowdown"]) iz += 1;
    if (keys["a"] || keys["arrowleft"]) ix -= 1;
    if (keys["d"] || keys["arrowright"]) ix += 1;
    ix += joy.x; iz += joy.y;
  }
  const mag = Math.hypot(ix, iz);
  if (seated && mag > 0.12) standUp();
  const moving = mag > 0.12 && !seated;
  const waterBefore = waterAt(player.position.x, player.position.z, S.fountainRepaired);
  if (moving) {
    // heading latched in world space (W = away from camera at input start);
    // camera then eases behind her without curving her path (lb00006)
    const latch = resolveMoveHeading(ix, iz, camYaw, moveLatch);
    const wx = latch.wx, wz = latch.wz;
    const speed = ((running || keys["shift"]) ? 9.4 : 4.6) // run clearly faster (lb00011) * Math.min(mag, 1) * waterBefore.speedFactor
      * (waterBefore.state === "dry" ? slopeSpeedFactor(player.position.x, player.position.z, wx, wz) : 1);
    player.position.x += wx * speed * dt;
    player.position.z += wz * speed * dt;
    const targetFacing = Math.atan2(wx, wz);
    player.rotation.y = angleLerp(player.rotation.y, targetFacing, 1 - Math.pow(0.0001, dt));
    walkPhase += dt * ((running || keys["shift"]) ? 13 : 9.5) * (waterBefore.state === "swim" ? 0.62 : waterBefore.state === "wade" ? 0.8 : 1);
    const stride = Math.floor(walkPhase / Math.PI); // one footstep per half-cycle, synced to limbs
    if (stride !== lastStride) {
      lastStride = stride;
      AudioMagic.footstep(surfaceAt(player.position.x, player.position.z, waterBefore.state),
        running || !!keys["shift"]);
    }
    moveBlend = Math.min(1, moveBlend + dt * 6);
    // camera faces where she walks: gentle yaw ease behind heading.
    // Drag-pan overrides; after release + 1s grace it eases back.
    if (!dragging && elapsed >= dragHoldUntil)
      camYaw = easeYawBehind(camYaw, wx, wz, dt);
    markDirty();
  } else { moveBlend = Math.max(0, moveBlend - dt * 6); moveLatch.active = false; }
  // collision: slide-around push-out, correction capped (no fling/teleport)
  if (!openingActive) {
    const solved = resolveColliders(player.position.x, player.position.z, colliders);
    player.position.x = solved.x; player.position.z = solved.z;
  }
  if (!openingActive && S.started) {
    // lb00010: true world edge only — continuous clamp, never a teleport.
    // If she is somehow outside (old save), this gently returns her inside.
    const inInterior = inAnyInterior(player.position.x, player.position.z);
    if (!inInterior) {
      const b = softBound(player.position.x, player.position.z);
      if (b.hit) {
        player.position.x = b.x; player.position.z = b.z;
        if (elapsed > boundToastAt) {
          boundToastAt = elapsed + 9;
          toast(edgeKindAt(player.position.x, player.position.z) === "sea"
            ? "🧚 Wick: “The sea, reader. The kingdom ends in salt and singing here — boats are a later story.”"
            : "🧚 Wick: “Forest and mountains, reader. The kingdom keeps going past them — we'll earn the rest together.”", 5200);
        }
      }
    }
  }
  if (openingActive) updateOpening(dt, t);
  // walk cycle: limbs swing opposite, bob, dress sway — never moonwalks (facing = travel)
  const swing = openingActive ? 0 : Math.sin(walkPhase) * 0.75 * moveBlend;
  if (seated) { girl.legL.rotation.x = girl.legR.rotation.x = -1.35; girl.armL.rotation.x = girl.armR.rotation.x = -0.7 + Math.sin(t * 1.4) * 0.06; player.position.y = 0.18; }
  if (!openingActive) {
    const water = waterAt(player.position.x, player.position.z, S.fountainRepaired);
    window.__water = water;
    const platY = platformYAt(player.position.x, player.position.z, waterSinkY);
    const groundY = inAnyInterior(player.position.x, player.position.z)
      ? 0 : Math.max(meshGroundY(player.position.x, player.position.z), platY); // lb00019 mesh-exact + lb00049 platforms
    window.__groundY = groundY; window.__playerY = player.position.y;
    const targetY = water.ice ? water.surfaceY + 0.02 : water.state === "dry" ? groundY
      : water.state === "wade" ? Math.max(water.targetY, groundY - 0.18)
      : Math.max(water.targetY, groundY - 0.25);
    // dry land: feet exactly on terrain every frame, no lag sink/float.
    // water only: gentle settle into wade/swim depth.
    if (water.state === "dry" && targetY >= waterSinkY - 1.2) waterSinkY = targetY;
    else if (water.state === "dry") waterSinkY = Math.max(targetY, waterSinkY - dt * 16); // fall off platforms
    else waterSinkY += (targetY - waterSinkY) * (1 - Math.pow(0.0005, dt));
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
      player.rotation.x += (((running || keys["shift"]) && moving ? 0.13 : 0) - player.rotation.x) * (1 - Math.pow(0.01, dt)); // run lean
      player.position.y = waterSinkY + Math.abs(Math.cos(walkPhase)) * 0.035 * moveBlend;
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

  /* camera: smooth third-person follow. lb00009: fully frozen while
     dialogue/shop/panel/journal is open (bubble stays put, clicks land);
     camera Y is a heavy low-pass over slope-anticipated ground and the
     look target never inherits her step bob — horizon stays stable. */
  const camDist = 10.5;
  const padNow = interiorPadAt(player.position.x, player.position.z);
  const rawCx = player.position.x + Math.sin(camYaw) * Math.cos(camPitch) * camDist;
  const rawCz = player.position.z + Math.cos(camYaw) * Math.cos(camPitch) * camDist;
  const boom = resolveCameraBoom(player.position.x, player.position.z, rawCx, rawCz, padNow, HOUSE_DEFS);
  const cx = boom.x, cz = boom.z;
  if (!openingActive && !uiOpen()) {
    const aheadX = player.position.x + Math.sin(player.rotation.y) * 7;
    const aheadZ = player.position.z + Math.cos(player.rotation.y) * 7;
    const inInt = inAnyInterior(player.position.x, player.position.z);
    const groundTarget = inInt ? 0
      : (window.__groundY || 0) > terrainHeightAt(player.position.x, player.position.z) + 2
        ? window.__groundY // on a canopy platform: camera up with her
        : (window.__groundY || 0) * 0.4 + terrainHeightAt(aheadX, aheadZ) * 0.6;
    camGroundY = cameraGroundStep(camGroundY, groundTarget, dt);
    const cy = camGroundY + 1.8 + Math.sin(camPitch) * camDist;
    const padKey = padNow ? padNow.join(",") : "";
    if (!camera.userData.smooth || camera.userData.padKey !== padKey) {
      camera.userData.smooth = new THREE.Vector3(cx, Math.max(cy, camGroundY + 1.4), cz);
      camera.userData.padKey = padKey; // teleport across threshold: snap, no sweep through walls
    }
    const k = 1 - Math.pow(0.004, dt);
    camera.userData.smooth.x += (cx - camera.userData.smooth.x) * k;
    camera.userData.smooth.z += (cz - camera.userData.smooth.z) * k;
    camera.userData.smooth.y += (Math.max(cy, camGroundY + 1.4) - camera.userData.smooth.y)
      * (1 - Math.exp(-dt / 0.9));
    camera.position.copy(camera.userData.smooth);
    { // run FOV cue: gentle widen while running, eases back walking
      const targetFov = (running || keys["shift"]) && moving ? 62 : 55;
      if (Math.abs(camera.fov - targetFov) > 0.01) {
        camera.fov += (targetFov - camera.fov) * (1 - Math.pow(0.01, dt));
        camera.updateProjectionMatrix();
      }
    }
    camera.lookAt(player.position.x, cameraLookY(camGroundY), player.position.z);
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
  if (windmillBlades) windmillBlades.rotation.z += dt * 0.22; // sails turn (was never animated)
  canopySway.forEach(c => { c.g.rotation.z = Math.sin(t * 0.8 + c.phase) * c.amp; c.g.rotation.x = Math.cos(t * 0.63 + c.phase) * c.amp * 0.7; });
  if (!openingActive) { updateFish(dt, t); updateCreations(dt, t); }
  { // map discovery: walking somewhere visits it (fog lifts there)
    const rg = !openingActive && S.started ? regionAt(player.position.x, player.position.z) : null;
    if (rg && !S.journey.areas[rg.id]) { S.journey.areas[rg.id] = true; markDirty(); }
  }
  clouds.forEach((c, i) => { c.position.x += dt * (0.35 + i * 0.05); if (c.position.x > 330) c.position.x = -300; });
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

  if (!openingActive) {
    // lb00014: no Aurelia/grove animation or zone lighting (removed)
    // shadows follow the girl (village, forest and grove alike)
    sun.position.set(player.position.x + 28, 42, player.position.z + 18);
    sun.target.position.set(player.position.x, player.position.y, player.position.z);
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
  if (wick.g.visible && wickWaitsAtGap(S, player.position.x, player.position.z)) {
    // lb00032: Wick waits with Fern at the gap; heroine enters alone.
    const gy2 = terrainHeightAt(GROVE.gapX, GROVE.gapZ);
    wick.g.position.set(GROVE.gapX + 2.2, gy2 + 2.3 + Math.sin(t * 2.4) * 0.14, GROVE.gapZ + 1.5);
    wick.g.rotation.y = angleLerp(wick.g.rotation.y, Math.PI, 1 - Math.pow(0.01, dt));
    const wf2 = Math.sin(t * 30) * 0.8;
    wick.wings[0].rotation.y = wf2; wick.wings[1].rotation.y = -wf2;
    wick.wings[2].rotation.y = wf2 * 0.8; wick.wings[3].rotation.y = -wf2 * 0.8;
  } else if (wick.g.visible) {
    const anchor = wickAnchor(player.position.x, player.position.z, player.rotation.y);
    const wk = 1 - Math.pow(0.002, dt);
    const ws = wickFollowStep(wick.g.position, anchor, dt);
    wick.g.position.x = ws.x; wick.g.position.z = ws.z;
    wick.g.position.y = player.position.y + 2.15 + Math.sin(t * 2.4) * 0.14; // shoulder height
    if (Math.random() < dt * 7) // light trail
      sparkleBurst(wick.g.position.x, wick.g.position.y - 0.4, wick.g.position.z, 0xffd98a, 2, 0.22);
    wick.g.rotation.y = angleLerp(wick.g.rotation.y, player.rotation.y, wk);
    const wf = Math.sin(t * 30) * 0.8;
    wick.wings[0].rotation.y = wf; wick.wings[1].rotation.y = -wf;
    wick.wings[2].rotation.y = wf * 0.8; wick.wings[3].rotation.y = -wf * 0.8;
    if (nearest && nearest.id !== "wick" && Math.random() < dt * 1.6) {
      const np = nearest.pos();
      sparkleBurst(np.x, np.y + 0.6, np.z, 0xffd9ec, 4, 0.35); // Wick's glow-ping: possibility, not solution
    }
    for (const k of Object.keys(ENTERABLE_HOUSES)) { // Wick pings welcome doors
      const h = HOUSE_DEFS[+k];
      if (h && Math.hypot(player.position.x - h.doorX, player.position.z - h.doorZ) < 18
          && Math.random() < dt * 1.8)
        sparkleBurst(h.doorX, terrainHeightAt(h.x, h.z) + 2.2, h.doorZ, 0xffd166, 5, 0.4);
    }
    for (const def of CHEST_DEFS) {
      if (!def.opened() && Math.hypot(player.position.x - def.x, player.position.z - def.z) < 14
          && Math.random() < dt * 1.3)
        sparkleBurst(def.x, (def.y || 0) + 1.5, def.z, 0xffd166, 5, 0.4); // treasure glints — Wick notices
    }
    if (!S.act2.meadowSeen && player.position.z < -36) {
      S.act2.meadowSeen = true; markDirty();
      toast("🧚 Wick: “Rainbow Meadows! I've only heard rumors. Look — the flowers lean toward the road, like they're listening for visitors.”", 5600);
    }
  }
  /* lb00008: denizen idle (face the girl when near), hidden-creature life,
     glint pulse, area discovery, M6 rise trigger */
  if (!openingActive && S.started) {
    { // doors swing on their hinges; thresholds pass only through doorways
      for (const d of DOORS) {
        const target = d.open ? -1.85 : 0;
        d.swing += (target - d.swing) * Math.min(1, dt * 5.5);
        d.pivot.rotation.y = d.swing;
      }
      for (const k of Object.keys(ENTERABLE_HOUSES)) {
        const i = +k, info = ENTERABLE_HOUSES[i], h = HOUSE_DEFS[i];
        if (h && h.door.open &&
            Math.hypot(player.position.x - h.x, player.position.z - h.z) < 1.5 &&
            Math.abs(player.position.y - (h.y ?? terrainHeightAt(h.x, h.z))) < 4)
          i === 0 ? enterInterior() : enterHouseInterior(i);
        const it = window.__interiors && window.__interiors[i];
        if (it && it.exitDoor.open &&
            Math.abs(player.position.x - info.pad[0]) < 1.2 && player.position.z > info.pad[1] + 6.6)
          exitHouseInterior(i);
      }
    }
    { // Fern flees running feet; chimes sway; Heartglow orbs breathe
      const f = northRefs.fern;
      if (f) {
        const fd = Math.hypot(player.position.x - f.g.position.x, player.position.z - f.g.position.z);
        const runningNow = (running || keys["shift"]) && moving;
        if (fd < 9 && runningNow && !dialogue) f.fleeT = 1.6;
        if (f.fleeT > 0) {
          f.fleeT -= dt;
          const dx = f.g.position.x - player.position.x, dz = f.g.position.z - player.position.z;
          const m = Math.hypot(dx, dz) || 1;
          f.g.position.x += dx / m * dt * 7; f.g.position.z += dz / m * dt * 7;
          f.g.position.y = terrainHeightAt(f.g.position.x, f.g.position.z) + Math.abs(Math.sin(t * 9)) * 0.35;
          f.g.rotation.y = Math.atan2(dx, dz);
        } else if (fd > 26) { // drift home when unwatched
          f.g.position.x = lerp(f.g.position.x, f.homeX, dt * 0.4);
          f.g.position.z = lerp(f.g.position.z, f.homeZ, dt * 0.4);
          f.g.position.y = terrainHeightAt(f.g.position.x, f.g.position.z);
        }
      }
      if (northRefs.chimes) northRefs.chimes.bells.forEach((b, i) => {
        b.rotation.z = Math.sin(t * (S.act3.chimes ? 1.6 : 0.35) + i * 1.3) * (S.act3.chimes ? 0.16 : 0.03);
      });
      if (northRefs.rune1) northRefs.rune1.glow.material.opacity = S.act3.rune1 ? 0.3 : 0.14 + Math.sin(t * 2) * 0.05;
      heartglowOrbs.visible = !!S.inventory.heartglow;
      if (northRefs.rune2) northRefs.rune2.glow.material.opacity = S.act3.rune2 ? 0.3 : 0.14 + Math.sin(t * 2 + 1) * 0.05;
      if (northRefs.rune3) northRefs.rune3.glow.material.opacity = S.act3.rune3 ? 0.34 : 0.16 + Math.sin(t * 2 + 2) * 0.06;
      { // lb00032 Aurelia life: breathing, ear twitch, head bow, tail/mane sway
        const A = northRefs.aurelia;
        if (A) { // grove life + meadows sunflower (cheap; hidden grove still breathes)
          const breathe = 1 + Math.sin(t * 1.15) * 0.012;
          A.bodyG.scale.set(breathe, 1 + Math.sin(t * 1.15) * 0.008, 1);
          const pd = Math.hypot(player.position.x - A.x, player.position.z - A.z);
          if (pd < 13 && !A.greeted) { A.greeted = true; A.bowT = 2.6; AudioMagic.groveSwell();
            toast("🦄 The grove is whole — light, koi, crystals, a rainbow that lands. And she is turning toward you…", 5600); }
          if (pd > 20) A.greeted = false;
          A.bowT = Math.max(0, A.bowT - dt);
          const bow = A.bowT > 0 ? Math.sin(Math.min(1, (2.6 - A.bowT) / 0.7) * Math.PI * 0.5)
            * Math.min(1, A.bowT / 0.8) : 0;
          A.headG.rotation.x = bow * 0.52 + Math.sin(t * 0.7) * 0.03;
          A.headG.rotation.y = pd < 16 ? clamp(angleDiff(A.g.rotation.y,
            Math.atan2(player.position.x - A.x, player.position.z - A.z)), -0.55, 0.55) * 0.55 : Math.sin(t * 0.4) * 0.08;
          const twitch = Math.sin(t * 0.83) > 0.965 ? Math.sin(t * 42) * 0.3 : 0;
          A.ears[0].rotation.x = twitch; A.ears[1].rotation.x = Math.sin(t * 0.61) > 0.97 ? Math.sin(t * 38) * 0.3 : 0;
          A.tailG.rotation.z = Math.sin(t * 1.3) * 0.14; A.tailG.rotation.x = Math.sin(t * 0.9) * 0.05;
          A.mane.forEach((m, i) => { m.rotation.z = Math.sin(t * 1.6 + i * 0.7) * 0.05; });
          A.hornGlow.material.opacity = 0.24 + Math.sin(t * 2.4) * 0.1;
          A.hornLight.intensity = 12 + Math.sin(t * 2.4) * 4;
          A.halo.material.opacity = 0.08 + Math.sin(t * 1.15) * 0.025;
          for (const k of northRefs.grove.koi) {
            const a = t * k.speed + k.phase;
            k.g.position.set(k.cx + Math.cos(a) * k.r, k.y + Math.sin(t * 1.8 + k.phase) * 0.05, k.cz + Math.sin(a) * k.r);
            k.g.rotation.y = -a; k.tail.rotation.y = Math.sin(t * 8 + k.phase) * 0.6;
          }
          if (northRefs.groveMotes) northRefs.groveMotes.rotation.y = t * 0.016;
          { // lb00033 Mother Sunflower sway + choir bob + lantern breathe
            const MS = northRefs.motherSunflower;
            if (MS) {
              const awake = !!(S.act4 && S.act4.sunflower);
              MS.headG.rotation.z = Math.sin(t * (awake ? 0.9 : 0.35)) * (awake ? 0.06 : 0.02);
              if (!awake) MS.headG.rotation.x = 0.95 + Math.sin(t * 0.5) * 0.03; // dreaming breath
              else MS.headG.rotation.x = 0.12 + Math.sin(t * 0.9) * 0.03;
              if (awake && Math.random() < dt * 2)
                sparkleBurst(MS.x + rand(-3, 3), terrainHeightAt(MS.x, MS.z) + rand(5, 8), MS.z + rand(-3, 3), 0xffd166, 3, 0.4);
            }
            if (northRefs.daisyChoir && northRefs.daisyChoir.visible)
              northRefs.daisyChoir.rotation.y = Math.sin(t * 1.4) * 0.04;
            if (northRefs.hearth && S.act4.hearth) {
              northRefs.hearth.flames.scale.set(1, 1 + Math.sin(t * 11) * 0.14, 1);
              northRefs.hearth.fireLight.intensity = 28 + Math.sin(t * 9.3) * 5;
              northRefs.hearth.smoke.position.y = Math.sin(t * 0.7) * 0.18;
            }
            if (northRefs.waterfall && S.act4.waterfall) {
              const W = northRefs.waterfall;
              W.streaks.forEach((st, i) => { st.position.y = 3.9 - ((t * 2.6 + i * 0.37) % 1) * 0.9; });
              W.foam.scale.set(1.25 + Math.sin(t * 3.1) * 0.1, 0.7 + Math.cos(t * 2.7) * 0.06, 1);
              for (const k of W.koi) {
                const a = t * k.speed + k.phase;
                const leap = Math.max(0, Math.sin(t * 1.4 + k.phase * 2));
                k.g.position.set(k.cx + Math.cos(a) * k.r, LAKE.surfaceY + 0.15 + leap * leap * 1.5, k.cz + Math.sin(a) * k.r);
                k.g.rotation.y = -a; k.g.rotation.x = -leap * 0.7;
                k.tail.rotation.y = Math.sin(t * 9 + k.phase) * 0.6;
              }
              W.spirit.position.y = LAKE.surfaceY + 0.4 + Math.sin(t * 1.1) * 0.16;
              W.spirit.rotation.y = Math.sin(t * 0.4) * 0.3;
            }
            if (northRefs.oldestOak && S.act4.oldestOak) {
              northRefs.oldestOak.canopy.rotation.z = Math.sin(t * 0.5) * 0.012;
              for (const sp of northRefs.oldestOak.spiritOrbs) {
                const a = t * 0.35 + sp.phase;
                sp.orb.position.set(Math.cos(a) * sp.r, 4.5 + Math.sin(t * 0.9 + sp.phase) * 1.6, Math.sin(a) * sp.r);
              }
            }
            if (northRefs.crystalCave) {
              const C = northRefs.crystalCave;
              C.heart.rotation.y = t * 0.5;
              C.heart.position.y = 2.6 + Math.sin(t * 1.3) * 0.14;
              C.smokeRings.forEach((ring, k) => {
                ring.position.y = 2.05 + ((t * 0.35 + k / 3) % 1) * 1.3;
                ring.material.opacity = 0.55 * (1 - ((t * 0.35 + k / 3) % 1));
              });
              if (S.act4.heartCrystal) {
                C.headG.rotation.y = Math.sin(t * 0.7) * 0.22;
                C.wings.forEach((w, i) => w.rotation.z = (i ? 1 : -1) * (0.12 + Math.sin(t * 2.2) * 0.08));
                C.emberLight.intensity = 18 + Math.sin(t * 5.1) * 4;
              }
            }
            if (northRefs.frozenGarden && S.act4.frozenGarden) {
              for (const f of northRefs.frozenGarden.flowerHeads)
                f.head.rotation.z = Math.sin(t * 1.4 + f.phase) * 0.14;
              for (const d of northRefs.frozenGarden.meltDrops) {
                d.drop.position.y = 5 - ((t * 0.5 + d.phase) % 1) * 4.4;
                d.drop.material.opacity = 0.8 * (1 - ((t * 0.5 + d.phase) % 1));
              }
              northRefs.frozenGarden.sunLight.intensity = 30 + Math.sin(t * 1.1) * 5;
            }
            if (northRefs.starlitShore) {
              for (const sm of northRefs.starlitShore.shardMeshes) {
                if (!sm.shard.visible) continue;
                sm.shard.rotation.y = t * 1.6 + sm.i;
                sm.shard.position.y = 0.85 + Math.sin(t * 2 + sm.i * 1.3) * 0.16;
                sm.halo.position.y = sm.shard.position.y;
              }
              northRefs.starlitShore.starM.opacity =
                (S.act4.starsReturned ? 0.9 : 0.5) + Math.sin(t * 2.3) * 0.1;
            }
            if (northRefs.canopyVillage) {
              const C = northRefs.canopyVillage;
              C.heart.position.y = 2.6 + Math.sin(t * 1.2) * 0.1;
              if (S.act4.canopyLanterns) {
                C.canopyLight.intensity = 56 + Math.sin(t * 1.7) * 7;
                C.liftG.position.y = Math.sin(t * 0.45) * 1.6 + 1.6;
              }
            }
            if (northRefs.greatLantern && S.act4.greatLantern) {
              northRefs.greatLantern.greatLight.intensity = 66 + Math.sin(t * 1.9) * 8;
              northRefs.greatLantern.halo.material.opacity = 0.28 + Math.sin(t * 1.9) * 0.05;
            }
            if (northRefs.maestro) {
              const M = northRefs.maestro;
              M.maestro.position.y = M.baseY + Math.abs(Math.sin(t * (S.act4.birdsTune ? 3.2 : 1.1))) * 0.14;
              M.maestro.rotation.y = -0.6 + Math.sin(t * 0.8) * 0.3;
              for (const c of M.choir)
                c.bird.position.y = c.baseY + (S.act4.birdsTune
                  ? Math.abs(Math.sin(t * 3.2 + c.phase)) * 0.3 : Math.sin(t * 1.1 + c.phase) * 0.03);
              if (S.act4.birdsTune) for (const n of M.notes) {
                const k = (t * 0.22 + n.phase) % 1;
                n.note.position.set(M.x + Math.sin(k * 9 + n.phase * 7) * 3.4,
                  terrainHeightAt(M.x, M.z) + 3.4 + k * 4.6, M.z + Math.cos(k * 7 + n.phase * 5) * 3.4);
                n.note.material.opacity = 0.85 * (1 - k);
              }
            }
            if (northRefs.forestLantern && S.mended.includes("lantern"))
              northRefs.forestLantern.halo.material.opacity = 0.28 + Math.sin(t * 2.2) * 0.07;
          }
          if (northRefs.fernGap) { // Fern bows at the gap, ears alive
            northRefs.fernGap.headG.rotation.x = (groveUnlocked(S) ? 0.55 : 0.42) + Math.sin(t * 0.8) * 0.04;
            northRefs.fernGap.ears[0].rotation.x = Math.sin(t * 0.9) > 0.96 ? Math.sin(t * 40) * 0.25 : 0;
            northRefs.fernGap.tail.rotation.z = Math.sin(t * 2.6) * 0.3;
          }
        }
      }
      for (const pr of HOOFPRINTS) { // vanish/reappear; glasses steady them
        pr.mat.opacity = S.act2.glassesOn ? 0.95 : 0.25 + 0.7 * Math.max(0, Math.sin(t * 0.9 + pr.phase));
        if (!pr.seen && S.act3.m11 === 1 && Math.hypot(player.position.x - pr.x, player.position.z - pr.z) < 3.2) {
          pr.seen = true; S.act3.prints = (S.act3.prints || 0) + 1; markDirty(); refreshHud();
          sparkleBurst(pr.x, terrainHeightAt(pr.x, pr.z) + 0.7, pr.z, 0xd8f4ff, 10, 0.5);
          if (S.act3.prints === 1) toast("🐾 Silver hoofprints! Biscuit's story, real. They vanish and return — magic glasses (G) hold them steady.", 5200);
        }
      }
    }
    for (const d of denizenIdle) {
      const dist = Math.hypot(player.position.x - d.g.position.x, player.position.z - d.g.position.z);
      d.g.position.y = d.baseY + Math.sin(t * 1.7 + d.phase) * 0.045;
      if (dist < 7 && !dialogue)
        d.g.rotation.y = angleLerp(d.g.rotation.y,
          Math.atan2(player.position.x - d.g.position.x, player.position.z - d.g.position.z),
          1 - Math.pow(0.02, dt));
    }
    for (const h of hiddenCreatures) {
      if (!h.g.visible) continue;
      h.g.position.y = h.baseY + Math.abs(Math.sin(t * 2.1 + h.phase)) * 0.16;
      const dist = Math.hypot(player.position.x - h.g.position.x, player.position.z - h.g.position.z);
      if (dist < 6 && !dialogue)
        h.g.rotation.y = angleLerp(h.g.rotation.y,
          Math.atan2(player.position.x - h.g.position.x, player.position.z - h.g.position.z),
          1 - Math.pow(0.02, dt));
      if (dist < 12 && Math.random() < dt * 1.4)
        sparkleBurst(h.g.position.x, h.g.position.y + 1.4, h.g.position.z, 0x9be7ff, 3, 0.3);
    }
    if (glassesPickup.visible) {
      glassesPickup.rotation.y += dt * 1.4;
      glassesPickup.position.y = streamBedY(-64) + 1.05 + Math.sin(t * 2.2) * 0.12;
    }
    glintMesh.rotation.y += dt * 0.7;
    const glintPulse = 1 + Math.sin(t * 2.6) * 0.16;
    glintMesh.scale.set(glintPulse, 1.7 * glintPulse, glintPulse);
    glintPillar.material.opacity = 0.17 + Math.sin(t * 2.6) * 0.07;
    if (!S.act2.expanseSeen && (Math.abs(player.position.x) > 52 || player.position.z > 50)) {
      S.act2.expanseSeen = true; markDirty();
      toast("🧚 Wick: “Look at it. Land in every direction — hills, a stream, forest belts, mountains. The kingdom is so much bigger than the village.”", 6000);
    }
    if (!S.act2.hollowSeen && Math.hypot(player.position.x - HOLLOW.x, player.position.z - HOLLOW.z) < 30) {
      S.act2.hollowSeen = true; markDirty();
      toast("🍄 Mushroom Hollow — shaded, sleepy, smelling of flour and moss. Bram bakes here, Pella lights paths, Old Morel remembers feasts.", 6000);
    }
    if (!S.act2.lakeSeen && Math.hypot(player.position.x - LAKE.x, player.position.z - LAKE.z) < 52) {
      S.act2.lakeSeen = true; markDirty();
      toast("🪞 Mirror Lake — still water holding the sky's face. Heron stands patient on the north shore.", 5600);
    }
    if (S.act2.m6 === 1 && !dialogue
        && Math.hypot(player.position.x - RISE.x, player.position.z - RISE.z) < 8) {
      S.act2.m6 = 2; markDirty(); refreshHud(); saveNow();
      AudioMagic.groveSwell();
      sparkleBurst(player.position.x, player.position.y + 2.6, player.position.z, 0xffd166, 90, 2.4);
      startDialogue([
        { who: "Wicka “Wick”", text: "There. THERE. Far south, deep in the forest patches — gold, glinting, quiet. Pella was right. It's too far to name and too real to forget." },
        { who: "Wicka “Wick”", text: "Report back to Pella in the Hollow. Then we ask around — everyone holds a piece, and Elder Marigold comes last. That's how detective work goes in a listening kingdom." },
      ], wick.g.position.clone().add(new THREE.Vector3(0, 1, 0)));
    }
  }
  promptTimer -= dt;
  if (promptTimer <= 0) { promptTimer = 0.15; updatePrompt(); updateCompass(); }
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
function objectiveTextMain() {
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
  switch (act2Stage(S.act2)) {
    case "m5-0": return "👓 Madame Hoot the Owl Librarian, in Rainbow Meadows south, lost her magic spectacles. Ask her about the lending chain.";
    case "m5-1": return "👓 The Owl's Spectacles: ask Old Morel in Mushroom Hollow — east across the wide land, past the stream.";
    case "m5-2": return "👓 The Owl's Spectacles: ask Captain Froth at the stream crossing on the Hollow path.";
    case "m5-3": return "👓 The spectacles are in the stream pool at the crossing. Wade in and fetch the gold glint (E).";
    case "m5-4": return "👓 Return the spectacles to Madame Hoot in Rainbow Meadows. Returning is the whole spell.";
    case "m6-0": return "🍄 Pella the path-lighter in Mushroom Hollow saw something glinting far away. Go hear her secret.";
    case "m6-1": return "✨ Climb the Hollow Rise east of Mushroom Hollow and look far south, deep into the forest.";
    case "m6-2": return "✨ You saw the gold glint! Report back to Pella in Mushroom Hollow.";
    case "m7": return whisperCount(S.act2.whispers) >= 5
      ? "🤍 Five whispers heard. Elder Marigold, last of all, in Lantern Village — she will say the name."
      : `🤍 Whispers: ask around about the gold glint — Old Oak, Biscuit, Old Morel, Dai/Zia/Sy, Heron. (${whisperCount(S.act2.whispers)}/5) Elder Marigold last.`;
    default: {
      const a = S.act3;
      if (a.m8 === 0) return "🎀 Elder Marigold in Lantern Village knows the way north. Ask her how to prepare for the long road.";
      if (a.m8 === 1) return `🎀 The Way North: prepare — ${[!a.supplies && "2 honey cakes + 1 lantern oil in your bag", !a.hoot && "Madame Hoot's road research (meadows)", !a.ribbon && "Tobin's quest ribbon (market)"].filter(Boolean).join(" · ")}.`;
      if (a.m9 === 1) return !a.rune1
        ? "🌲 The First Forest Patch: walk the long road north past the meadows. Find rune-stone 1 and listen."
        : "🦌 Rune-stone 1 heard. Fern the deer waits in the clearing beyond — approach walking, not running.";
      if (a.m10 === 1) return !a.rune2
        ? "🔔 The Clearing of Bells: cross the north stream into the denser patch. Find rune-stone 2."
        : "🔔 Two notes harmonize. Whisper to the silent wind-chimes in the Clearing of Bells.";
      if (a.m11 === 1) return `🐾 The Silver Hoofprints: through the arch, cross the silver stream, follow the silver prints past Silverhoof Hollow to rune-stone 3. (${a.prints || 0} prints noticed — magic glasses hold them steady)`;
      if (a.m12 < 2) return "🌫️ The Hidden Forest: beyond rune-stone 3, walk toward the silence, follow leaning flowers and drifting fireflies to Fern at the gap.";
      if (a.m13 < 2) return "🦄 Aurelia: through Fern's gap, alone — Wick waits with Fern. Enter the grove and listen.";
      if (a.m14 === 1) return "🦄 All three mended! Return to Aurelia in the grove and tell her everything.";
      if (a.m14 < 2) return `✨ First Mends: mend the faded places on the road home — sleepy sapling (grove edge), dark forest lantern (hidden forest), faded flower arch (forest entrance). (${S.mended.length}/3)`;
      if (a.m15 < 2) return S.act4.choir
        ? "🌻 The daisy choir sings around the Mother Sunflower in Rainbow Meadows. Mend her awake."
        : "🌻 Wake the Mother Sunflower: ask Dai, Zia & Sy in Rainbow Meadows to sing the daisy choir, then Mend her.";
      if (S.act4.m16 < 2 && S.act4.m17 < 2) return "💛 Act IV, any order: M16 Relight the Hearth (ask Bram in Mushroom Hollow) · M17 Restart the Waterfall (ask Heron at Mirror Lake).";
      if (S.act4.m16 < 2) return S.act4.hearth
        ? "🔭 The hearth is lit! Pella in Mushroom Hollow has your binocular."
        : "🍞 M16 Relight the Hearth: Bram, Old Morel's feast recipe, 2 lantern oil, Mend beside the bakery.";
      if (S.act4.m17 < 2) return S.act4.crew
        ? "💧 M17: the frog crew hauls — Mend the root-dam on Mirror Lake's east shore."
        : "💧 M17 Restart the Waterfall: Heron at Mirror Lake, then Captain Froth's frog crew.";
      if (S.act4.m18 < 2 && S.act4.m19 < 2) return "💛 Act IV, any order: M18 Wake the Oldest Oak (ask Old Oak) · M19 Crystal Cave far west (Ember + heart-crystal).";
      if (S.act4.m18 < 2) return "🌳 M18: Mend the Oldest Oak's roots in the Hidden Forest.";
      if (S.act4.m19 < 2) return "🐉 M19: Crystal Cave far west — tell Ember a story, Mend the heart-crystal.";
      if (S.act4.m20 < 2) return "❄️ M20: Frozen Garden far northwest — Gardener Frost, then Mend the sundial.";
      if (S.act4.m21 < 2) return `⭐ M21: Starlit Shore southeast — star-shards ${S.act4.shards.length}/5 for the Moon Lady.`;
      if (S.act4.m22 < 2) return "🏮 M22: Canopy Village east — Elder Skyroot, then Mend the lantern-heart.";
      if (S.act4.m23 < 2) return "🌟 M23: Mend the Great Lantern in Lantern Village plaza to full brightness.";
      if (S.act4.m24 < 2) return "🐦 M24: Maestro in Rainbow Meadows — teach the birds their tune.";
      if (S.act5.postEnding) return "🌈 The kingdom is healed and yours — explore, finish side quests, plant creations, visit everyone. The festival never quite ends.";
  if (S.act5.m26 >= 2) return "🎉 The Last Bell rang! The festival fills Lantern Village — feast, dance, and visit everyone. Aurelia waits when you are ready for the last page.";
  if (S.act5.m25 >= 2) return "🔔 The rope hangs true and Bellamy is solid. Ring the Last Bell at the Bell Tower, northwest of the village.";
  if (S.act5.rope) return "🪢 Carry the new bell rope to Keeper Bellamy at the Bell Tower, northwest of the village.";
  if (S.act5.m25 === 1) return "🪢 Ask Bram in Mushroom Hollow about a new bell rope — his cousin weaves them.";
  return "🔔 Every heart-place is awake. Keeper Bellamy waits at the Bell Tower, northwest of the village — he kept the bell, and he has been waiting to be visited.";
    }
  }
}
/* lb00048 objective clarity: first-time player always knows the next
   action — pinned objective (always visible) + compass arrow + distance,
   gold star on the map, journal next-step, Wick idle hint. */
function objectiveTarget() {
  const T = (x, z, label) => ({ x, z, label });
  if (S.questStep === 0) return T(4.4, 10.2, "Luma the fairy");
  if (S.questStep === 1) return !S.clues.flower ? T(-5.2, 6.8, "Poppy the flower") : T(-9.6, -2.6, "Old Oak");
  if (S.questStep === 2) { const p = petalMeshes.find(p => !p.taken);
    return p ? T(p.x, p.z, "a glowing moonpetal") : T(0, 0, "the fountain"); }
  if (S.questStep === 3) return T(0, 0, "the dry fountain");
  if (S.act2.m3 === 0) return T(-3.2, 14.5, "Elder Marigold");
  if (S.act2.m3 === 1) { const h = HOUSE_DEFS.slice(0, 5).find((h, i) => !S.act2.houses.includes(i));
    return h ? T(h.x, h.z, "a dark fairy house") : T(-3.2, 14.5, "Elder Marigold"); }
  if (S.act2.m4 < 2) return T(12.2, 1.5, "Tobin's market stall");
  const a = S.act3, a4 = S.act4;
  if (a.m12 < 2 && a.m11 >= 1) return T(GROVE.gapX, GROVE.gapZ, "Fern at the Quiet Gap");
  if (a.m13 < 2 && a.m12 >= 2) return T(GROVE.x, GROVE.z, "Aurelia's grove");
  if (a.m14 < 2 && a.m13 >= 2) return T(GROVE.x, GROVE.z, "Aurelia");
  if (a4.m19 < 2 && a.m15 >= 2 && a4.m16 >= 2 && a4.m17 >= 2 && a4.m18 >= 2) return T(-292, -205, "the Crystal Cave");
  if (a4.m20 < 2 && a4.m19 >= 2) return T(-285, -430, "the Frozen Garden");
  if (a4.m21 < 2 && a4.m20 >= 2) return T(292, 42, "the Starlit Shore");
  if (a4.m22 < 2 && a4.m21 >= 2) return T(300, -262, "Canopy Village");
  if (a4.m23 < 2 && a4.m22 >= 2) return T(0, 0, "the Great Lantern");
  if (S.act5.m25 >= 1 || (a4.m24 >= 2 && !S.act5.postEnding)) return T(-140, 42, "the Bell Tower");
  // early/mid story: nearest named region centre is a safe guide
  const stage = act2Stage(S.act2);
  if (stage && stage.startsWith("m5")) return T(12.5, -81.5, "Madame Hoot");
  if (stage && (stage.startsWith("m6") || stage === "m7")) return T(HOLLOW.x, HOLLOW.z, "Mushroom Hollow");
  if (a.m8 < 2) return T(-3.2, 14.5, "Elder Marigold");
  if (a.m9 === 1) return a.rune1 ? T(NORTH.fernClearing.x, NORTH.fernClearing.z, "Fern the deer")
    : T(NORTH.rune1.x, NORTH.rune1.z, "rune-stone 1");
  if (a.m10 === 1) return T(NORTH.bells.x, NORTH.bells.z, "the Clearing of Bells");
  if (a.m11 === 1) return T(NORTH.rune3.x, NORTH.rune3.z, "rune-stone 3");
  return T(0, 0, "Lantern Village");
}
function objectiveText() {
  // lb00020: a pinned active quest drives the objective; side quests can
  // be pinned without ever blocking the main story.
  if (S.pinnedQuest) {
    const q = questStates(S).find(x => x.id === S.pinnedQuest && x.state === "active");
    if (q) return "📌 " + q.title.replace(/^[^ ]+ /, "") + " — " + q.objective;
  }
  return objectiveTextMain();
}
function showJournal() {
  // lb00020: journal lists ALL quests — main + side active at once,
  // pin any active one to drive the objective. Side never blocks main.
  const all = questStates(S);
  const quests = all.map(q => {
    const pinned = S.pinnedQuest === q.id;
    const st = q.state === "done" ? "✅ Done" : q.state === "active"
      ? (pinned ? "📌 Pinned" : "⭐ Active") : "🔒 Not yet begun";
    const body = q.state === "locked"
      ? "A story that has not begun. Keep listening — it will find you."
      : q.state === "done" ? "Done, and remembered. 💛" : q.objective;
    const pin = q.state === "active"
      ? `<button class="pin-btn" data-pin="${q.id}">${pinned ? "📌 Unpin" : "📌 Pin objective"}</button>` : "";
    return `<div class="quest ${q.state === "done" ? "done" : ""}"><b>${q.title}</b><span class="st">${st}</span><p>${body}</p>${pin}</div>`;
  });
  if (S.act2.m6 >= 3 || S.act2.m7 > 0) quests.push(`<div class="quest"><b>🤍 Whispers heard</b><p>${[["oak","Old Oak"],["biscuit","Biscuit"],["morel","Old Morel"],["daisies","Dai, Zia & Sy"],["heron","Heron"]].map(([k,n]) => `${S.act2.whispers[k] ? "💛" : "🤍"} ${n}`).join(" · ")} · Elder Marigold last</p></div>`);
  if (S.bracelet && S.act3.m13 < 2) quests.push(`<div class="quest done"><b>🔔 A bracelet from far away</b><span class="st">✅ Kept</span><p>You carry a bracelet from an earlier telling. The road to its giver is long, and still being earned — nothing earned is ever taken away.</p></div>`);
  if (S.act3.m13 >= 2) quests.push(`<div class="quest done"><b>🔔 Aurelia's Bracelet · ✨ Mend</b><span class="st">✅ Mystic</span><p>Violet and gold, cape and circlet. Mend turns listening into repair — one small place at a time. Mended so far: ${S.mended.length}/3 on the road home.</p></div>`);
  const pages = S.storyPages.length
    ? S.storyPages.map(p => `<div class="story-page"><b>${p.title}</b><br>${p.text}</div>`).join("")
    : `<p class="empty-note">Story Pages you discover by listening will be written here.</p>`;
  const heartBase = (S.fountainRepaired ? 1 : 0) + (S.act2.m3 >= 2 ? 1 : 0) + (S.act2.m4 >= 2 ? 1 : 0) + (S.act2.meadowSeen ? 1 : 0) + (S.act2.m5 >= 5 ? 1 : 0) + (S.act2.m6 >= 3 ? 1 : 0) + (S.act2.m7 >= 2 ? 1 : 0);
  const act4 = S.act3.m14 >= 2; // lb00033: Kingdom Heart full display in Act IV
  const heartMax = act4 ? 10 : 7;
  const heart = Math.min(heartMax, heartBase + (act4
    ? (S.act3.m13 >= 2 ? 1 : 0) + 1 + (S.act3.m15 >= 2 ? 1 : 0)
      + (S.act4.m16 >= 2 ? 1 : 0) + (S.act4.m17 >= 2 ? 1 : 0) + (S.act4.m18 >= 2 ? 1 : 0) + (S.act4.m19 >= 2 ? 1 : 0) + (S.act4.m20 >= 2 ? 1 : 0) + (S.act4.m21 >= 2 ? 1 : 0) + (S.act4.m22 >= 2 ? 1 : 0) + (S.act4.m23 >= 2 ? 1 : 0) + (S.act4.m24 >= 2 ? 1 : 0) : 0));
  const heartNote = act4
    ? `Act IV — heart-places in any order. Aurelia 💛 · First Mends 💛 · Mother Sunflower ${S.act3.m15 >= 2 ? "💛" : "🤍"} · Hollow Hearth ${S.act4.m16 >= 2 ? "💛" : "🤍"} · Waterfall ${S.act4.m17 >= 2 ? "💛" : "🤍"} · Oldest Oak ${S.act4.m18 >= 2 ? "💛" : "🤍"} · Ember ${S.act4.m19 >= 2 ? "💛" : "🤍"} · Frozen Garden ${S.act4.m20 >= 2 ? "💛" : "🤍"} · Stars ${S.act4.m21 >= 2 ? "💛" : "🤍"} · Canopy ${S.act4.m22 >= 2 ? "💛" : "🤍"} · Great Lantern ${S.act4.m23 >= 2 ? "💛" : "🤍"} · Birds ${S.act4.m24 >= 2 ? "💛" : "🤍"}.`
    : "the near kingdom is waking. Far regions still sleep.";
  openPanel("📖 " + name() + "'s Journal",
    `<h3>Quests</h3>${quests.join("")}<h3>Story Pages</h3>${pages}${bookOfCreationsHtml()}
     <h3>Kingdom Heart ${act4 ? "💛 Act IV" : ""}</h3>
     <div class="heart-meter"><div class="heart-fill" style="width:${heart / heartMax * 100}%"></div></div>
     <p class="empty-note">${"💛".repeat(heart)}${"🤍".repeat(heartMax - heart)} ${heart}/${heartMax} — ${heartNote}</p>`);
  document.querySelectorAll(".pin-btn").forEach(b => b.onclick = () => {
    S.pinnedQuest = S.pinnedQuest === b.dataset.pin ? "" : b.dataset.pin;
    markDirty(); saveNow(); refreshHud(); showJournal();
    toast(S.pinnedQuest ? "📌 Objective pinned — follow it, or pin another any time. Side quests never block the main story."
      : "📌 Objective unpinned — back to the main story.", 3600);
  });
}
function showHelp() {
  openPanel("❓ How to Play", `<ul class="help-list">
    <li>🚶 <b>Walk:</b> WASD / arrow keys, or the round joystick</li>
    <li>🏃 <b>Run:</b> <b>R</b> toggles Running/Walking (or Shift, or the button — it says which)</li>
    <li>👀 <b>Look around:</b> drag on the screen — the camera eases back behind her as she walks</li>
    <li>🎁 <b>Chests:</b> walk up and press E, or tap the chest. 💧 <b>Water:</b> wade the shallows, swim the deep — she always crosses safely</li>
    <li>💬 <b>Talk:</b> walk up to someone, then E or the Talk button. Flowers and trees talk too! In a talk bubble: <b>Enter</b> continues, <b>1–6</b> choose (shops too), <b>Esc</b> closes — the camera holds still while you talk.</li>
    <li>🧚 <b>Ask Wick (Q):</b> your fairy guide notices possibilities — talkable folk, knockable doors, glinting treasure. She reveals, never solves.</li>
    <li>🏡 <b>Houses:</b> every house welcomes you — owner sign by the door, lit lantern, welcome mat, bright windows. <b>E Open door</b>, walk through. Only the Silent Bell Tower and the windmill (Miller Wren is at market) refuse, and both tell you why. Walls and windows always block.</li>
    <li>🐠 <b>Fish:</b> goldfish and minnows wander every pond, lake and stream. Goldie and Mina will talk at the shore.</li>
    <li>🏮 <b>Knock:</b> dark houses want visitors. Listen to why before you light.</li>
    <li>🧺 <b>Market:</b> Tobin's shop sells honey cakes, lantern oil, carrots, seeds, jars.</li>
    <li>🌈 <b>Explore:</b> the land is wide in every direction — Rainbow Meadows south, Mushroom Hollow east past the stream, Mirror Lake south-east, the Silent Bell Tower west. Hills slow you uphill; water never harms.</li>
    <li>👓 <b>Magic Glasses (G):</b> once Madame Hoot gives them to you, toggle them to see hidden creatures — moon rabbits, fox spirits, tree spirits. Talk to them!</li>
    <li>✨ <b>Create (C):</b> after Mother Sunflower wakes, Seedling designs flowers — petals, colors, name — planted where you stand. After Gardener Frost, Kindling designs creature friends. Creations live there, talk back, and fill your journal's Book of Creations.</li>
    <li>📌 <b>Quests:</b> main and side quests run at once — the Journal (J) lists them all; pin any active quest to follow it. Side quests never block the main story.</li>
    <li>🗺️ <b>Map (M)</b> · 📖 <b>Journal (J)</b> · 🎒 <b>Bag (B)</b> · 🔊 <b>Sound</b> needs a tap on Safari</li>
    <li>💾 Your story saves itself. 💛 There is no way to lose. Listen, help, mend.</li></ul>`);
}

/* lb00019 fish: goldfish + minnow schools in every water, random
   wandering paths, tails wagging, occasional jumps + ripples. */
const FISH = [];
{
  const waters = [
    { cx: -16, cz: -20, r: 3.6, y: 0.04, n: 8 },        // village pond
    { cx: -16, cz: -85, r: 6.5, y: 0.04, n: 10 },       // mirror pond
    { cx: LAKE.x, cz: LAKE.z, r: 26, y: LAKE.surfaceY, n: 14 }, // Mirror Lake
    { cx: NORTH.lake.x, cz: NORTH.lake.z, r: 22, y: NORTH.lake.surfaceY, n: 12 },
    { cx: streamCenterX(-40), cz: -40, r: 3.2, y: streamBedY(-40) + 0.82, n: 7 },
    { cx: streamCenterX(8), cz: 8, r: 3.2, y: streamBedY(8) + 0.82, n: 7 },
    { cx: 0, cz: northStreamZ(0), r: 9, y: -0.32, n: 9 },
    { cx: -4, cz: silverStreamZ(-4), r: 10, y: -0.35, n: 10 },
    { cx: NORTH.silverLake.x, cz: NORTH.silverLake.z, r: 20, y: NORTH.silverLake.surfaceY, n: 12 },
  ];
  const cols = [0xff9f43, 0xffd166, 0xffffff, 0xff6b6b, 0xffb26b, 0xffe8a3];
  for (const w of waters) for (let k = 0; k < w.n; k++) {
    const big = k % 3 === 0, sc = big ? 1 : 0.55; // goldfish + minnows
    const g = new THREE.Group(); scene.add(g);
    const body = mesh(new THREE.SphereGeometry(0.34, 14, 10),
      mat(cols[k % cols.length], { emissive: cols[k % cols.length], emissiveIntensity: 0.35 }), 0, 0, 0, false);
    body.scale.set(0.55, 0.75, 1.5); g.add(body);
    const tail = new THREE.Group(); tail.position.set(0, 0, -0.48); g.add(tail);
    const fin = mesh(new THREE.ConeGeometry(0.3, 0.55, 10),
      mat(cols[(k + 2) % cols.length], { emissive: cols[(k + 2) % cols.length], emissiveIntensity: 0.3 }), 0, 0, -0.24, false);
    fin.rotation.x = -Math.PI / 2; fin.scale.x = 0.3; tail.add(fin);
    [-1, 1].forEach(sd => {
      const eye = mesh(new THREE.SphereGeometry(0.055, 8, 8), mat(0x2a2a3a), sd * 0.14, 0.1, 0.4, false);
      g.add(eye);
    });
    g.scale.setScalar(sc);
    const a = rand(0, Math.PI * 2), rr = rand(0, w.r * 0.7);
    FISH.push({ g, tail, cx: w.cx, cz: w.cz, r: w.r, y: w.y,
      x: w.cx + Math.cos(a) * rr, z: w.cz + Math.sin(a) * rr,
      heading: rand(0, Math.PI * 2), speed: rand(0.7, 1.5), phase: rand(0, 6.28),
      jumpT: rand(4, 16), jump: 0 });
  }
  window.__fish = FISH;
}
function updateFish(dt, t) {
  for (const f of FISH) {
    fishStep(f, dt, Math.random);
    let y = f.y - 0.22 + Math.sin(t * 1.7 + f.phase) * 0.07; // just under the surface, visible
    if (f.jump > 0) { // occasional leap in an arc, then a ripple
      f.jump -= dt;
      const p = 1 - Math.max(f.jump, 0) / 0.7;
      y = f.y - 0.1 + Math.sin(p * Math.PI) * 0.85;
      f.g.rotation.x = -Math.cos(p * Math.PI) * 0.7;
      if (f.jump <= 0) spawnRipple(f.x, f.y + 0.03, f.z);
    } else {
      f.g.rotation.x = 0;
      f.jumpT -= dt;
      if (f.jumpT <= 0) { f.jump = 0.7; f.jumpT = rand(5, 18); spawnRipple(f.x, f.y + 0.03, f.z); }
    }
    f.g.position.set(f.x, y, f.z);
    f.g.rotation.y = f.heading;
    f.tail.rotation.y = Math.sin(t * 9 + f.phase) * 0.65; // tail wagging
  }
}
/* Heartglow (M10): feelings/needs as soft color above denizens */
const heartglowOrbs = new THREE.Group(); scene.add(heartglowOrbs);
{
  const cols = [0xffd166, 0xff8fa3, 0x95d5b2, 0x74c0e8, 0xc77dff];
  denizenIdle.forEach((d, i) => {
    const orb = mesh(new THREE.SphereGeometry(0.22, 12, 10),
      new THREE.MeshBasicMaterial({ color: cols[i % 5], transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }),
      d.g.position.x, d.baseY + 3.1, d.g.position.z, false);
    heartglowOrbs.add(orb);
  });
  heartglowOrbs.visible = !!S.inventory.heartglow;
}
/* ===== lb00044 Act V: M25 Keeper and the Rope · M26 Ring the Bell =====
   Bellamy kept ringing a year past listening; arms, then heart, gave out.
   No villain — the rope rotted because nobody came to help him pull it. */
const TOWER = { x: -140, z: 42 };
const heartPlacesAwake = () => ["m15","m16","m17","m18","m19","m20","m21","m22","m23","m24"]
  .every(k => (S.act4[k] || 0) >= 2);
const bellamy = makeFairy({ dress: 0x8a6a4a, hair: 0xe8e0d0, glasses: true, scale: 1.18 });
bellamy.g.position.set(TOWER.x + 7.5, terrainHeightAt(TOWER.x + 7.5, TOWER.z + 6) + 1.55, TOWER.z + 6);
bellamy.g.rotation.y = 2.4; scene.add(bellamy.g);
denizenIdle.push({ g: bellamy.g, baseY: bellamy.g.position.y, phase: 0.9, hover: 1.55 });
const setBellamyFade = () => { const solid = S.act5.m25 >= 2 || S.act5.rope;
  bellamy.g.traverse(o => { if (o.material) { o.material = o.material.clone();
    o.material.transparent = !solid; o.material.opacity = solid ? 1 : 0.45; } }); };
setBellamyFade();
// new rope + swinging bell overlay at the tower front
const bellSwing = new THREE.Group();
bellSwing.position.set(TOWER.x, terrainHeightAt(TOWER.x, TOWER.z) + 14.6, TOWER.z + 1.2);
scene.add(bellSwing);
{ const bellM = mesh(new THREE.ConeGeometry(1.15, 1.7, 20), mat(0xf2c14e), 0, -0.9, 0, true);
  const lip = mesh(new THREE.TorusGeometry(1.05, 0.16, 10, 24), mat(0xd9a441), 0, -1.7, 0, true);
  lip.rotation.x = Math.PI / 2; bellSwing.add(bellM, lip); }
const bellRopeMesh = mesh(new THREE.CylinderGeometry(0.09, 0.09, 12.4, 8), mat(0xc9a06a), 0, -7.6, 0);
bellSwing.add(bellRopeMesh);
const refreshBellRope = () => { bellRopeMesh.visible = S.act5.m25 >= 2; };
refreshBellRope();
// festival dressing in Lantern Village (hidden until the bell rings)
const festival = new THREE.Group(); festival.visible = !!S.act5.festival; scene.add(festival);
const festivalDancers = [];
{ const cols = [0xc95d7b, 0xf2c14e, 0x5d9c6e, 0x4a7a9c, 0xc77dff];
  for (let i = 0; i < 7; i++) { // bunting arcs over the plaza
    const a = i / 7 * Math.PI * 2, x1 = Math.cos(a) * 13, z1 = Math.sin(a) * 13;
    for (let j = 0; j <= 10; j++) { const t = j / 10;
      const flag = mesh(new THREE.ConeGeometry(0.32, 0.7, 4), mat(cols[(i + j) % 5]),
        x1 * (1 - t), 5.6 - Math.sin(t * Math.PI) * 1.1, z1 * (1 - t));
      flag.rotation.x = Math.PI; festival.add(flag); } }
  for (let i = 0; i < 3; i++) { // feast tables, Village + Hollow together
    const x = -6 + i * 6, z = 9.5;
    festival.add(mesh(new THREE.BoxGeometry(4.6, 0.22, 1.5), mat(0x8a5a3a), x, 1.0, z, true));
    festival.add(mesh(new THREE.BoxGeometry(0.25, 1.0, 1.3), mat(0x6b4230), x - 2, 0.5, z));
    festival.add(mesh(new THREE.BoxGeometry(0.25, 1.0, 1.3), mat(0x6b4230), x + 2, 0.5, z));
    for (let j = 0; j < 5; j++) festival.add(mesh(new THREE.SphereGeometry(0.24, 10, 8),
      mat(cols[j % 5]), x - 1.8 + j * 0.9, 1.32, z + (j % 2 ? 0.35 : -0.35))); }
  for (let i = 0; i < 10; i++) { // dancers around the fountain
    const d = makeFairy({ dress: cols[i % 5], hair: [0x3a2a1a, 0xe8e0d0, 0xc95d7b, 0x4a7a9c][i % 4], scale: 0.92 + (i % 3) * 0.09 });
    const a = i / 10 * Math.PI * 2;
    d.g.position.set(Math.cos(a) * 7.5, 0, Math.sin(a) * 7.5); d.g.rotation.y = -a;
    festival.add(d.g); festivalDancers.push({ d, a }); }
  // Aurelia at the plaza edge + Ember overhead (festival only)
  const uni = new THREE.Group();
  const body = mesh(new THREE.SphereGeometry(1.05, 20, 16), mat(0xffffff), 0, 1.9, 0, true);
  body.scale.set(1.55, 1, 0.95); uni.add(body);
  const neck = mesh(new THREE.CylinderGeometry(0.34, 0.5, 1.5, 12), mat(0xffffff), 1.55, 2.7, 0, true);
  neck.rotation.z = -0.6; uni.add(neck);
  const head = mesh(new THREE.SphereGeometry(0.52, 16, 12), mat(0xffffff), 2.15, 3.35, 0, true);
  head.scale.set(1.35, 0.9, 0.8); uni.add(head);
  const horn = mesh(new THREE.ConeGeometry(0.13, 1.15, 10), mat(0xf2c14e), 2.45, 4.05, 0, true);
  horn.rotation.z = -0.35; uni.add(horn);
  for (const [lx, lz] of [[-1.1, 0.42], [-1.1, -0.42], [1.05, 0.42], [1.05, -0.42]])
    uni.add(mesh(new THREE.CylinderGeometry(0.17, 0.14, 1.9, 10), mat(0xf6f0ff), lx, 0.95, lz, true));
  const mane = mesh(new THREE.BoxGeometry(1.5, 1.7, 0.16), mat(0xc77dff), 1.25, 3.0, 0);
  mane.rotation.z = 0.5; uni.add(mane);
  const tail = mesh(new THREE.ConeGeometry(0.34, 1.9, 10), mat(0x9be7ff), -1.85, 1.9, 0);
  tail.rotation.z = 0.7; uni.add(tail);
  uni.position.set(11, 0, -6); uni.rotation.y = 2.6; festival.add(uni);
  festival.userData.uni = uni;
  const ember = new THREE.Group();
  ember.add(mesh(new THREE.SphereGeometry(0.8, 14, 12), mat(0xe2725b), 0, 0, 0));
  for (const sgn of [-1, 1]) { const wing = mesh(new THREE.ConeGeometry(0.9, 2.4, 4), mat(0xf2a65a), sgn * 1.5, 0.4, 0);
    wing.rotation.z = sgn * 1.9; ember.add(wing); }
  ember.position.set(0, 16, -10); festival.add(ember); festival.userData.ember = ember;
}
let bellSwingT = 0;
(function act5Tick() { requestAnimationFrame(act5Tick);
  const t = performance.now() / 1000;
  if (bellSwingT > 0) { bellSwingT -= 1 / 60;
    bellSwing.rotation.z = Math.sin(t * 2.6) * Math.min(0.42, bellSwingT * 0.12); }
  else bellSwing.rotation.z *= 0.98;
  if (festival.visible) {
    festivalDancers.forEach(({ d, a }, i) => { const aa = a + t * 0.16;
      d.g.position.set(Math.cos(aa) * 7.5, Math.abs(Math.sin(t * 3.2 + i)) * 0.32, Math.sin(aa) * 7.5);
      d.g.rotation.y = -aa + Math.PI / 2; });
    const e = festival.userData.ember;
    if (e) { e.position.set(Math.cos(t * 0.22) * 26, 15 + Math.sin(t * 0.9) * 1.6, Math.sin(t * 0.22) * 26);
      e.rotation.y = -t * 0.22; }
    const u = festival.userData.uni;
    if (u) u.position.y = Math.sin(t * 1.1) * 0.05;
  }
})();
function bellamyDialogue() {
  const who = "Keeper Bellamy";
  const anchor = bellamy.g.position.clone().add(new THREE.Vector3(0, 1.6, 0));
  if (!heartPlacesAwake()) return [
    { who, text: `A visitor, at my tower. I'm Keeper Bellamy, ${name()}. I rang the Last Bell every dawn for forty years — then one year past the listening, when nobody answered. My arms gave out. Then, if I'm truthful, my heart did.` },
    { who, text: "The rope rotted because no hands came to help me pull it. That's not a curse, reader. That's just what happens to things nobody visits. Wake the heart-places first — every region answering again — then come back, and we'll see if an old keeper can stand up straight." }];
  if (S.act5.m25 === 0) return [
    { who, text: `${name()}. Listen — can you hear it? The Hollow hearth, the choir, the birds with their tune back. Every heart-place answering. I have waited a long, see-through time to say this: the kingdom is ready to listen together.` },
    { who, text: "But the bell rope is rotted through, and these hands… Bram the beaver's cousin weaves rope in Mushroom Hollow — flax and one gold thread, the old way. Fetch me a new rope, and I will climb with you. I should like to be solid for the ringing.", choices: [
      { label: "🪢 I'll fetch the new rope", action: () => { S.act5.m25 = 1; markDirty(); refreshHud();
          setTimeout(() => questToast("new", "M25 · The Keeper and the Rope",
            "Ask Bram in Mushroom Hollow about a new bell rope."), 650);
          return [{ who, text: "Then I'll dust the bell while you walk. Forty years of dust, and every speck a dawn I remember. Go on, brave reader — Hollow first." }]; } },
      { label: "Tell me about the last ringing", lines: [
        { who, text: "Dawn, like always. I pulled, the bell spoke, and the valley… didn't answer. No doors, no songs back. I rang again the next dawn. And the next. A year of dawns, each one quieter. Nobody was cruel, reader. They just stopped visiting, and then they stopped hearing." },
        { who, text: "You visited them all back. That's why my hands are shaking — not weakness. Hope is heavy when you haven't lifted it in a while." }] },
    ]}];
  if (S.act5.m25 === 1 && !S.act5.rope) return [
    { who, text: "Bram's cousin, in Mushroom Hollow — ask Bram about the rope. Flax and one gold thread. I'll keep the bell dusted and my courage warm." }];
  if (S.act5.m25 === 1 && S.act5.rope) return [
    { who, text: "Flax… and the gold thread. She remembered the old way. Oh. Oh, look at my hands, reader — solid. Visiting did that. YOU did that, walking the whole kingdom back to itself." },
    { who, text: "Hang it with me? The tower door opens for a keeper and a listener together. Then, when you're ready — dawn is whenever we say it is — we ring.", choices: [
      { label: "🪢 Hang the rope together", action: () => {
          S.act5.m25 = 2; S.act5.m26 = 1; S.inventory.bellRope = 0;
          setBellamyFade(); refreshBellRope();
          sparkleBurst(TOWER.x, terrainHeightAt(TOWER.x, TOWER.z) + 8, TOWER.z + 2, 0xffd166, 160, 3.4);
          AudioMagic.groveSwell();
          addStoryPage("The Keeper and the Rope",
            "Keeper Bellamy rang a year past the listening, until his arms and then his heart gave out. The rope rotted because no hands came to help. Bram's cousin wove a new one — flax and one gold thread — and when I carried it back, Bellamy was solid again. Hope is heavy when you haven't lifted it in a while.");
          setTimeout(() => { questToast("complete", "M25 · The Keeper and the Rope",
              "The rope hangs true. Bellamy stands solid, dusting the bell and smiling.", "📖 Story Page");
            questToast("new", "M26 · Ring the Bell", "Ring the Last Bell with Bellamy, when you are ready."); }, 650);
          markDirty(); refreshHud(); saveNow();
          return [{ who, text: "There. True as a plumb line. Now — take hold beside me, whenever your heart says dawn. I'll be here. I'm solid, and I'm not going anywhere." }]; } },
    ]}];
  if (S.act5.m26 < 2) return [
    { who, text: "The rope is hung, the bell is dusted, the kingdom is listening. Take hold with me, reader — ring when you're ready. Dawn is whenever we say it is." }];
  return [
    { who, text: `It answered, ${name()}. Every region, answering. Forty years I rang toward silence, and one morning with a listener beside me, the whole kingdom rang back. I shall ring at dawns again — and this time, people will come help me pull.` }];
}
function ringTheBell() {
  if (S.act5.m26 >= 2) { bellSwingT = 6; AudioMagic.bell();
    toast("🔔 The Last Bell speaks, and the village answers — doors, songs, laughter.", 4200); return; }
  const lines = [
    { who: "Keeper Bellamy", text: `Hands here, beside mine. On three, ${name()} — one for the visiting, two for the listening, three for the answering.` },
    { who: "Wicka “Wick”", text: "I can hear EVERYONE holding their breath. The Hollow, the shore, the canopy — even the ice flowers. Pull, brave reader. PULL!" },
    { who: "The Last Bell", text: "🔔 DONG — and the note goes out over the whole kingdom like morning itself…", choices: [
      { label: "🔔 Ring the Last Bell together", action: () => {
          S.act5.m26 = 2; S.act5.bellRung = true; S.act5.festival = true; festival.visible = true;
          bellSwingT = 14; AudioMagic.bell();
          setTimeout(() => AudioMagic.bell(), 2600); setTimeout(() => AudioMagic.bell(), 5400);
          setTimeout(() => AudioMagic.groveSwell(), 1200);
          for (let i = 0; i < 5; i++) setTimeout(() =>
            sparkleBurst(TOWER.x + (i - 2) * 6, terrainHeightAt(TOWER.x, TOWER.z) + 12, TOWER.z + 4,
              [0xffd166, 0xffd9ec, 0x9be7ff, 0xbfeaff, 0xffe9a8][i], 150, 3.6), i * 700);
          addStoryPage("The Last Bell Rings",
            "Bellamy counted: one for the visiting, two for the listening, three for the answering. The note went out like morning. The Hollow answered with hearth-song, the shore with starlight, the canopy with lanterns, the ice flowers with meltwater music. Aurelia walked into the village and bowed to Elder Marigold, who bowed back and said her name aloud, remembering. Then there was a festival, because that is what answering sounds like up close.");
          setTimeout(() => questToast("complete", "M26 · Ring the Bell",
            "Every region answered. The festival fills Lantern Village — go celebrate!",
            "🎉 The Listening Festival"), 900);
          markDirty(); refreshHud(); saveNow();
          return [
            { who: "Keeper Bellamy", text: "THEY ANSWERED. Hear that? Hearth-song from the Hollow! Lanterns in the canopy! The shore, the garden, the birds — the whole kingdom, answering at once!" },
            { who: "Wicka “Wick”", text: "And look down the old road — AURELIA. She's walking into the village, in daylight, in front of everyone. And Elder Marigold is bowing… and Aurelia is bowing back. Come on — the festival is starting and you are the guest of honor!" },
          ]; } },
    ]}];
  startDialogue(lines, new THREE.Vector3(TOWER.x, terrainHeightAt(TOWER.x, TOWER.z) + 4, TOWER.z + 3));
}
interactables.push(
  { id: "bellamy", label: () => "💬 Talk to Keeper Bellamy", priority: 2.2,
    pos: () => bellamy.g.position.clone().add(new THREE.Vector3(0, 1.4, 0)), r: 4.2,
    act: () => startDialogue(bellamyDialogue(), bellamy.g.position.clone().add(new THREE.Vector3(0, 1.8, 0))) },
  { id: "ring-bell", label: () => S.act5.m26 >= 2 ? "🔔 Ring the Last Bell again" : "🔔 Ring the Last Bell with Bellamy",
    priority: 2.6, when: () => S.act5.m25 >= 2,
    pos: () => new THREE.Vector3(TOWER.x + 3.4, terrainHeightAt(TOWER.x, TOWER.z) + 2, TOWER.z + 5.4), r: 4.6,
    act: () => ringTheBell() },
  { id: "bram-rope", label: () => "🪢 Ask Bram about a bell rope", priority: 2.6,
    when: () => S.act5.m25 === 1 && !S.act5.rope,
    pos: () => bram.g.position.clone().add(new THREE.Vector3(0, 1.6, 0)), r: 4.4,
    act: () => startDialogue([
      { who: "Bram the Beaver", text: `A bell rope? For BELLAMY? ${name()}, my cousin Willa— no, cousin Bramblewick — weaves them in the Hollow way: flax, patience, and one gold thread so the bell knows it's loved. She finished one last winter. Said 'someone will come for it.' She says that about everything. This time she was right.` },
      { who: "Bram the Beaver", text: "Here — carry it with both hands and your whole heart. And tell that old keeper the Hollow will answer. We have a hearth that sings now; we can spare a song for a bell.", choices: [
        { label: "🪢 Take the new bell rope", action: () => {
            S.act5.rope = true; S.inventory.bellRope = 1; setBellamyFade();
            sparkleBurst(bram.g.position.x, bram.g.position.y + 2.4, bram.g.position.z, 0xffd166, 90, 2.2);
            AudioMagic.chestJingle();
            setTimeout(() => toast("🪢 New Bell Rope received! Carry it to Keeper Bellamy at the Bell Tower 🔔", 5200), 650);
            markDirty(); refreshHud(); saveNow();
            return [{ who: "Bram the Beaver", text: "Both hands. Whole heart. And when it rings — the Hollow answers first. Baker's promise." }]; } },
      ]}], bram.g.position.clone().add(new THREE.Vector3(0, 2.6, 0))) },
  { id: "festival-aurelia", label: () => "🦄 Talk to Aurelia at the festival", priority: 2.4,
    when: () => festival.visible,
    pos: () => new THREE.Vector3(11, 2.4, -6), r: 4.6,
    act: () => startDialogue([
      { who: "Aurelia, the First Unicorn", text: `You hear it, ${name()}? Not the bell — underneath it. Doors. Kettles. Neighbors. The kingdom answering itself. That was always the song. The bell only ever asked the question.` },
      { who: "Aurelia, the First Unicorn", text: "Elder Marigold said my name aloud today, remembering. I bowed; she bowed; Wick cried into a honey cake. Stay for the festival as long as you like. When your heart turns toward home — and it will, and that is not a betrayal — come find me in the grove. There is one last page, and it is yours to write." },
    ], new THREE.Vector3(11, 4.2, -6)) },
);

/* ===== lb00044 M27 The Last Page: grove -> write -> bookstore -> home ===== */
function writeLastPage() {
  const finish = sentence => {
    S.act5.lastPage = sentence; S.act5.m27 = 1;
    addStoryPage("The Last Page", `The book's last page was blank except for one line, and it was mine to write. I wrote: "${sentence}" — ${name()}`);
    markDirty(); saveNow();
    startDialogue([
      { who: "Aurelia, the First Unicorn", text: `"${sentence}" Yes. That is exactly the shape of it. The book knows your hand now, ${name()}.` },
      { who: "Aurelia, the First Unicorn", text: "Hold the bracelet to your heart. Think of morning light, and a shop bell, and a cat asleep on warm paper. Going home is not leaving, reader. Listening travels." },
      { who: "Wicka “Wick”", text: "I get to keep visiting YOU now. In dreams. In quiet moments. When you hear a door you should knock on — that's me, pinging. Go on, brave reader. I'll be here, and so will you, a little, forever." },
    ], new THREE.Vector3(40, 4, -1025), () => bookstoreReturn());
  };
  openPanel("📖 The Last Page", `
    <p style="line-height:1.6">The book's last page is blank except for one line — and it is yours to write.
    Your name, or what you learned. One sentence, in your own hand.</p>
    <input id="lastPageInput" maxlength="140" placeholder="Write your sentence…"
      style="width:100%;padding:12px;font-size:18px;border-radius:12px;border:2px solid #d9a441;box-sizing:border-box">
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
      <button id="lastPageWrite" style="flex:1;padding:12px;border-radius:12px;font-size:16px">✍️ Write it</button>
      <button data-sentence="I learned that listening is how you visit someone." style="padding:12px;border-radius:12px">Use a sentence for me</button>
    </div>`);
  const input = document.getElementById("lastPageInput");
  setTimeout(() => input && input.focus(), 60);
  document.getElementById("lastPageWrite").onclick = () => {
    const v = (input.value || "").trim();
    if (!v) { input.placeholder = "One sentence — yours. Try again ✍️"; input.focus(); return; }
    closePanel(); finish(v);
  };
  document.querySelector("[data-sentence]").onclick = e => { closePanel(); finish(e.target.dataset.sentence); };
}
function bookstoreReturn() {
  // gold fade home: same shop, morning light, cat asleep (SHOP_Z scene)
  toast("✨ Gold light, turning pages, a shop bell far away…", 3600);
  sparkleBurst(player.position.x, player.position.y + 3, player.position.z, 0xffd166, 180, 3.6);
  AudioMagic.groveSwell();
  setTimeout(() => {
    player.position.set(0, 0, SHOP_Z + 2.2); player.rotation.y = Math.PI; camYaw = 0; camPitch = 0.42;
    placeWickAtShoulder();
    setCaption("The same bookstore. Morning light. The cat, asleep on warm paper.");
    startDialogue([
      { who: "The Bookstore", text: `The shop bell. Dust in morning light. ${name()} stands between the shelves holding a book that feels lighter than it did — or she feels stronger. The cat opens one eye, decides she smells of rainbows, and goes back to sleep.` },
      { who: name(), text: "I can hear the shopkeeper humming in the back. I never noticed the tune before. …I notice tunes now. I notice who hasn't been visited. That's mine to keep.", choices: [
        { label: "📖 Keep the book", action: () => { S.act5.bookChoice = "kept"; return endingLines(true); } },
        { label: "📚 Put it back for the next reader", action: () => { S.act5.bookChoice = "returned"; return endingLines(false); } },
      ]},
    ], new THREE.Vector3(0, 3, SHOP_Z));
  }, 2400);
}
function endingLines(kept) {
  S.act5.m27 = 2; S.act5.returned = true; S.act5.postEnding = true;
  addStoryPage("Home, Listening",
    kept ? "I kept the book. It sits where morning light can find it. Some evenings I open it to the last page and read my own sentence, and somewhere a bell answers, very faintly, like a friend knocking."
         : "I put the book back on the shelf, spine out, where the next reader will see it glow. Somewhere a bell answered, very faintly. The next reader is going to be brave. I can tell already.");
  setTimeout(() => questToast("complete", "M27 · The Last Page",
    "You came home changed — listening travels. The kingdom stays healed and open.",
    "🌈 Post-ending exploration unlocked"), 900);
  markDirty(); refreshHud(); saveNow();
  return [
    { who: "The Bookstore", text: kept
      ? "She keeps it. Of course she keeps it — some books are doors you carry. At home she will hear her family differently: who is quiet, who hasn't been asked, who needs a knock. One small kindness at a time."
      : "She shelves it spine-out, where the light catches. The next reader will find it glowing. At home she will hear her family differently: who is quiet, who hasn't been asked, who needs a knock. One small kindness at a time." },
    { who: "Wicka “Wick”", text: "And whenever you're ready, brave reader — the kingdom is still there, healed and festival-warm, and everyone would LOVE a visit. Visiting is the whole spell. It always was. THE END… and also, whenever you like, the beginning again. 💛", choices: [
      { label: "🌈 Return to the festival kingdom", action: () => {
          setTimeout(() => { player.position.set(0, 0, 14); player.rotation.y = Math.PI; camYaw = 0;
            placeWickAtShoulder(); setCaption(null);
            toast("🎉 Festival day, forever. Everyone is so glad you visited again!", 4600); }, 400);
          return [{ who: "Wicka “Wick”", text: "YES. Kettles on, dancers out, Aurelia pretending she isn't waiting by the plaza. Come on!" }]; } },
      { label: "📖 Stay in the bookstore a while", lines: [
        { who: "The Bookstore", text: "She stays, browsing, humming the shopkeeper's tune back — a little. The cat approves. When she is ready, the Journal's kingdom is one visit away: open it any time and choose to return." }] },
    ]}];
}
interactables.push(
  { id: "last-page", label: () => "🦄 Talk to Aurelia — the last page", priority: 3.0,
    when: () => S.act5.m26 >= 2 && S.act5.m27 < 2,
    pos: () => new THREE.Vector3(40, 2.6, -1025), r: 6.5,
    act: () => startDialogue([
      { who: "Aurelia, the First Unicorn", text: `The festival suits you, ${name()}. And underneath the music, I can hear it — the small homesick note. You named it in your heart before I said it. That is not a betrayal of the kingdom. It is the kingdom, working: you learned to listen, and now you can hear home.` },
      { who: "Aurelia, the First Unicorn", text: "The book has one page left, and it is blank except for one line. Every reader writes it. Yours will be true, because you walked the whole way here listening. Are you ready?", choices: [
        { label: "📖 Write the last page", action: () => { setTimeout(writeLastPage, 350);
            return [{ who: "Aurelia, the First Unicorn", text: "Then write, brave reader. One sentence. Yours." }]; } },
        { label: "🎉 Not yet — more festival first", lines: [
          { who: "Aurelia, the First Unicorn", text: "Then dance. Feast. Visit everyone twice. The page will wait — pages are patient, and so am I. Come back when the homesick note is a melody, not a tug." }] },
      ]}], new THREE.Vector3(40, 4.4, -1025)) },
  { id: "return-kingdom", label: () => "🌈 Return to the Listening Kingdom", priority: 3.0,
    when: () => S.act5.postEnding && player.position.z > 100,
    pos: () => new THREE.Vector3(0, 2, SHOP_Z + 1), r: 7,
    act: () => { player.position.set(0, 0, 14); player.rotation.y = Math.PI; camYaw = 0;
      placeWickAtShoulder(); setCaption(null);
      toast("🎉 Festival day, forever. Everyone is so glad you visited again!", 4600); } },
);

/* ===== lb00044 Earned big house: Widow Hazel's gift (Akito ruling) =====
   Travel first, help truly, earn it. Two floors, living room, kitchen,
   bedroom loft, garden — furnished, saved, returnable any time. */
const BIG = { x: 40, z: -84, pad: BIG_HOUSE_PAD };
{ // exterior: big two-story house, windows, door, garden, sign
  const gy = terrainHeightAt(BIG.x, BIG.z);
  const g = new THREE.Group(); g.position.set(BIG.x, gy, BIG.z); g.rotation.y = -0.5; scene.add(g);
  const wall = mat(0xfff3e0), timber = mat(0x7d5a40), roofM = mat(0x8a5aa8);
  g.add(mesh(new THREE.BoxGeometry(11.4, 0.6, 9.4), mat(0xb8a49a), 0, 0.3, 0, true, true));
  g.add(mesh(new THREE.BoxGeometry(11, 7.2, 9), wall, 0, 4.2, 0, true, true));
  g.add(mesh(new THREE.BoxGeometry(11.3, 0.4, 9.3), timber, 0, 4.1, 0));
  [[-5.4,-4.4],[5.4,-4.4],[-5.4,4.4],[5.4,4.4]].forEach(([px,pz]) =>
    g.add(mesh(new THREE.BoxGeometry(0.45, 7.4, 0.45), timber, px, 4.2, pz)));
  [-1, 1].forEach(sd => { const slab = mesh(new THREE.BoxGeometry(6.8, 0.3, 10.4), roofM, sd * 2.85, 9.3, 0, true);
    slab.rotation.z = sd * -0.66; g.add(slab); });
  const chim = mesh(new THREE.BoxGeometry(1.1, 3, 1.1), mat(0xb8a49a), 3.4, 9.6, -1.6, true); g.add(chim);
  for (let k = 0; k < 3; k++) g.add(mesh(new THREE.SphereGeometry(0.42 + k * 0.2, 12, 10),
    mat(0xffffff, { transparent: true, opacity: 0.55 - k * 0.13 }), 3.55 + k * 0.5, 11.5 + k * 0.8, -1.6, false));
  // door (front +Z, heroine-proportioned) + porch + step
  g.add(mesh(new THREE.BoxGeometry(4.6, 0.35, 2.2), timber, 0, 0.75, 5.4, true, true));
  [-2, 2].forEach(px => g.add(mesh(new THREE.CylinderGeometry(0.16, 0.16, 3.6, 10), timber, px, 2.6, 6.3, true)));
  const porchRoof = mesh(new THREE.BoxGeometry(5, 0.22, 2.6), roofM, 0, 4.55, 5.6, true);
  porchRoof.rotation.x = 0.18; g.add(porchRoof);
  const doorM = mesh(new THREE.CylinderGeometry(0.95, 0.95, 3.5, 18), mat(0x6a8a5a), 0, 2.35, 4.56, true);
  doorM.scale.z = 0.3; g.add(doorM);
  const doorTop = mesh(new THREE.SphereGeometry(0.95, 18, 12), mat(0x6a8a5a), 0, 4.1, 4.56, true);
  doorTop.scale.set(1, 0.8, 0.3); g.add(doorTop);
  g.add(mesh(new THREE.SphereGeometry(0.13, 10, 8), mat(0xf2c14e), 0.55, 2.2, 4.9, false));
  // glowing windows both floors
  const winM = mat(0xffdf8e, { emissive: 0xffb84d, emissiveIntensity: 1.15 });
  [[-3.6, 2.6], [3.6, 2.6], [-3.6, 6.2], [0, 6.4], [3.6, 6.2]].forEach(([wx, wy]) => {
    g.add(mesh(new THREE.TorusGeometry(0.85, 0.13, 10, 24), mat(0xffffff), wx, wy, 4.56, false));
    g.add(mesh(new THREE.CircleGeometry(0.85, 24), winM, wx, wy, 4.54, false));
    g.add(mesh(new THREE.BoxGeometry(1.9, 0.3, 0.5), timber, wx, wy - 1.05, 4.7, false));
    for (let k = 0; k < 4; k++) g.add(mesh(new THREE.SphereGeometry(0.17, 10, 8),
      mat([0xff8fa3, 0xffd166, 0xc77dff, 0xffffff][k]), wx - 0.66 + k * 0.44, wy - 0.8, 4.78, false));
  });
  [[-5.56, 2.6, 0, -Math.PI / 2], [-5.56, 6.2, 0, -Math.PI / 2], [5.56, 2.6, 0, Math.PI / 2],
   [5.56, 6.2, 0, Math.PI / 2], [-3.6, 2.6, -4.56, Math.PI], [3.6, 2.6, -4.56, Math.PI],
   [-3.6, 6.2, -4.56, Math.PI], [3.6, 6.2, -4.56, Math.PI]].forEach(([wx, wy, wz, ry]) => {
    const win = new THREE.Group(); win.position.set(wx, wy, wz); win.rotation.y = ry; g.add(win);
    win.add(mesh(new THREE.TorusGeometry(0.85, 0.13, 10, 24), mat(0xffffff), 0, 0, 0, false));
    win.add(mesh(new THREE.CircleGeometry(0.85, 24), winM, 0, 0, -0.02, false));
  }); // lb00048 side + back windows
  registerBuilding("Hazel House (big house)", "big-house", BIG.x, BIG.z, true, 13, true, "Widow Hazel, then the reader");
  // garden: flower drifts + fence + path stones
  for (let i = 0; i < 46; i++) { const a = (i / 46) * Math.PI * 2, r = 7.6 + (i % 3) * 0.9;
    const fx = Math.cos(a) * r, fz = Math.sin(a) * r * 0.82;
    if (fz > 4 && Math.abs(fx) < 2.4) continue;
    g.add(mesh(new THREE.SphereGeometry(0.3, 10, 8),
      mat([0xff8fa3, 0xc77dff, 0xffd166, 0x9be7ff, 0xffffff][i % 5]), fx, 0.55, fz, false));
    g.add(mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.55, 6), mat(0x4a9c5a), fx, 0.28, fz, false)); }
  for (let i = 0; i < 5; i++) g.add(mesh(new THREE.CylinderGeometry(0.85, 0.95, 0.16, 14),
    mat(0xd8cfc0), (i % 2 ? 0.5 : -0.5), 0.1, 7.4 + i * 1.5, false, true));
  for (let i = 0; i < 9; i++) { const px = -8 + i * 2;
    if (Math.abs(px) < 2.2) continue;
    g.add(mesh(new THREE.BoxGeometry(0.18, 1.15, 0.18), timber, px, 0.58, 11.6, true)); }
  g.add(mesh(new THREE.BoxGeometry(17, 0.16, 0.14), timber, 0, 0.95, 11.6, false));
  const sign = makeSignBoard("big-house-sign", "🏡 Hazel House", {});
  sign.position.set(3.4, 1.5, 10.6); sign.rotation.y = 0.25; g.add(sign);
  for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2;
    addCollider(BIG.x + Math.cos(a) * 6.2, BIG.z + Math.sin(a) * 5.4, 1.9); }
}
const hazel = makeFairy({ dress: 0x8a5aa8, hair: 0xe8e0d0, glasses: true, scale: 1.12, teacup: true });
hazel.g.position.set(BIG.x - 3.4, terrainHeightAt(BIG.x - 3.4, BIG.z + 6.4) + 1.7, BIG.z + 6.4);
hazel.g.rotation.y = 0.4; scene.add(hazel.g);
denizenIdle.push({ g: hazel.g, baseY: hazel.g.position.y, phase: 2.6, hover: 1.7 });
{ // interior: living room + kitchen + bedroom loft, furnished, chest, books
  const [cx, cz] = BIG.pad, room = new THREE.Group(); room.position.set(cx, 0, cz); scene.add(room);
  room.userData.managedInterior = true;
  INTERIOR_ROOMS.push({ room, pad: [cx, cz], extras: [] });
  const wood = mat(0x9c6644), woodDark = mat(0x7d4f33), wallM = mat(0xfff3e0);
  for (let k = 0; k < 12; k++) room.add(mesh(new THREE.BoxGeometry(22, 0.12, 1.3),
    mat(k % 2 ? 0xb8845a : 0xa8764e), 0, -0.06, -7.4 + k * 1.32, false, true));
  room.add(mesh(new THREE.BoxGeometry(22, 9.5, 0.4), wallM, 0, 4.75, -7.9, false, true));
  room.add(mesh(new THREE.BoxGeometry(0.4, 9.5, 16), wallM, -11, 4.75, 0, false, true));
  room.add(mesh(new THREE.BoxGeometry(0.4, 9.5, 16), wallM, 11, 4.75, 0, false, true));
  room.add(mesh(new THREE.BoxGeometry(22, 9.5, 0.4), wallM, 0, 4.75, 8.2, false, true));
  room.add(mesh(new THREE.BoxGeometry(22, 0.4, 16.4), mat(0x8a5aa8), 0, 9.6, 0, false));
  const winM = mat(0xffdf8e, { emissive: 0xffb84d, emissiveIntensity: 1.1 });
  [[-6, 3.4], [0, 6.8], [6, 3.4], [-6, 6.8], [6, 6.8]].forEach(([wx, wy]) => {
    room.add(mesh(new THREE.TorusGeometry(1.1, 0.15, 10, 26), mat(0xffffff), wx, wy, -7.65, false));
    room.add(mesh(new THREE.CircleGeometry(1.1, 26), winM, wx, wy, -7.68, false)); });
  // fireplace + living room
  room.add(mesh(new THREE.BoxGeometry(3.4, 4.4, 1.3), mat(0xb8a49a), -8.6, 2.2, -7.1, true, true));
  room.add(mesh(new THREE.BoxGeometry(1.9, 1.9, 0.3), mat(0x4a3226), -8.6, 1.2, -6.4, false));
  room.add(mesh(new THREE.ConeGeometry(0.65, 1.5, 14),
    mat(0xffa26b, { transparent: true, opacity: 0.9, emissive: 0xe2725b, emissiveIntensity: 1.6 }), -8.6, 1.2, -6.25, false));
  const fireLight = new THREE.PointLight(0xffc98a, 20, 18, 1.8); fireLight.position.set(-8.6, 2, -5.4); room.add(fireLight);
  const rug = mesh(new THREE.CircleGeometry(3.4, 32), mat(0xc95d7b), -4.5, 0.04, -2.5, false, true);
  rug.rotation.x = -Math.PI / 2; rug.scale.set(1.3, 0.9, 1); room.add(rug);
  [[-6.8, -2.5, 0.5], [-2.2, -2.5, -0.5]].forEach(([x, z, ry]) => {
    const sofa = new THREE.Group(); sofa.position.set(x, 0, z); sofa.rotation.y = ry; room.add(sofa);
    sofa.add(mesh(new THREE.BoxGeometry(3.2, 0.9, 1.5), mat(0x7a6fc9), 0, 0.75, 0, true, true));
    sofa.add(mesh(new THREE.BoxGeometry(3.2, 1.4, 0.4), mat(0x6a5ab8), 0, 1.5, -0.6, true));
    addCollider(cx + x, cz + z, 1.7); });
  room.add(mesh(new THREE.CylinderGeometry(1.5, 1.5, 0.16, 22), wood, -4.5, 1.05, -2.5, true, true));
  room.add(mesh(new THREE.CylinderGeometry(0.18, 0.34, 1.05, 10), woodDark, -4.5, 0.52, -2.5));
  addCollider(cx - 4.5, cz - 2.5, 1.6);
  // kitchen: counters, stove, table with teapot + cakes
  room.add(mesh(new THREE.BoxGeometry(7.5, 1.7, 1.6), mat(0x8aab7a), 6.8, 0.85, -6.9, true, true));
  room.add(mesh(new THREE.BoxGeometry(7.7, 0.18, 1.8), wood, 6.8, 1.79, -6.9, true));
  room.add(mesh(new THREE.BoxGeometry(1.8, 1.9, 1.5), mat(0x4a4a5a), 9.6, 0.95, -5.2, true, true));
  room.add(mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.12, 16), mat(0xe2725b, { emissive: 0xc75146, emissiveIntensity: 0.9 }), 9.6, 1.96, -5.2, false));
  addCollider(cx + 6.8, cz - 6.9, 2.6); addCollider(cx + 9.6, cz - 5.2, 1.3);
  const kt = new THREE.Group(); kt.position.set(6.2, 0, -1.8); room.add(kt);
  kt.add(mesh(new THREE.BoxGeometry(4.4, 0.2, 2.2), wood, 0, 1.35, 0, true, true));
  [[-2,-0.9],[2,-0.9],[-2,0.9],[2,0.9]].forEach(([x,z]) =>
    kt.add(mesh(new THREE.BoxGeometry(0.24, 1.35, 0.24), woodDark, x, 0.67, z)));
  const pot = mesh(new THREE.SphereGeometry(0.45, 16, 12), mat(0x74c0e8), -1.2, 1.75, 0); pot.scale.y = 0.85; kt.add(pot);
  for (let k = 0; k < 3; k++) kt.add(mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.3, 14),
    mat([0xf2c14e, 0xff8fa3, 0xc77dff][k]), 0.4 + k * 0.95, 1.6, (k % 2 ? 0.45 : -0.45), false));
  addCollider(cx + 6.2, cz - 1.8, 2.3);
  // bedroom loft: balcony floor, railing, stairs visual, bed, dresser
  room.add(mesh(new THREE.BoxGeometry(13, 0.35, 5.6), wood, -4.2, 4.6, -5.1, true, true));
  for (let i = 0; i < 12; i++) room.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.15, 8),
    woodDark, -10.2 + i * 1.1, 5.35, -2.45, false));
  room.add(mesh(new THREE.BoxGeometry(13, 0.14, 0.14), woodDark, -4.2, 5.95, -2.45, false));
  for (let i = 0; i < 8; i++) room.add(mesh(new THREE.BoxGeometry(2.2, 0.22, 0.85), wood,
    3.6, 0.55 + i * 0.58, -1.6 - i * 0.62, true, true));
  const bed = new THREE.Group(); bed.position.set(-7.6, 4.78, -5.6); room.add(bed);
  bed.add(mesh(new THREE.BoxGeometry(3, 0.6, 4.6), woodDark, 0, 0.3, 0, true, true));
  bed.add(mesh(new THREE.BoxGeometry(2.8, 0.4, 4.4), mat(0xfff7e0), 0, 0.78, 0, false, true));
  bed.add(mesh(new THREE.BoxGeometry(2.85, 0.24, 2.9), mat(0xc77dff), 0, 0.95, 0.7, false));
  const pillow = mesh(new THREE.SphereGeometry(0.7, 16, 12), mat(0xffffff), 0, 1.05, -1.7, false);
  pillow.scale.set(1.4, 0.45, 0.85); bed.add(pillow);
  room.add(mesh(new THREE.BoxGeometry(3.4, 2.2, 0.9), woodDark, -2.4, 5.9, -7.3, true, true));
  // bookshelf wall + reading chair + plant corner: room for her own things
  room.add(mesh(new THREE.BoxGeometry(0.7, 5.6, 7), woodDark, 10.5, 2.8, 1.5, true, true));
  const bookCols = [0xe2725b, 0x74c0e8, 0xffd166, 0x95d5b2, 0xc77dff, 0xff8fa3];
  for (let row = 0; row < 5; row++) for (let k = 0; k < 12; k++)
    room.add(mesh(new THREE.BoxGeometry(0.45, 0.85, 0.3), mat(bookCols[(row * 3 + k) % 6]),
      10.05, 0.85 + row * 1.1, -1.4 + k * 0.52, false));
  addCollider(cx + 10.5, cz + 1.5, 2.2);
  room.add(mesh(new THREE.CylinderGeometry(0.55, 0.7, 0.9, 14), mat(0xc75146), -9.8, 0.45, 5.8, true));
  room.add(mesh(new THREE.SphereGeometry(0.95, 16, 12), mat(0x57b86b), -9.8, 1.75, 5.8, false));
  // exit door visual (south wall)
  const doorM = mesh(new THREE.CylinderGeometry(0.95, 0.95, 3.5, 18), mat(0x6a8a5a), 0, 1.75, 7.95, true);
  doorM.scale.z = 0.3; room.add(doorM);
  room.add(mesh(new THREE.SphereGeometry(0.13, 10, 8), mat(0xf2c14e), -0.55, 1.6, 7.7, false));
  for (let wx = -10.5; wx <= 10.5; wx += 1.5) {
    addCollider(cx + wx, cz - 7.9, 0.85);
    addCollider(cx + wx, cz + 8.2, 0.85, (px, pz) => Math.abs(px - cx) > 1.05);
  }
  for (let wz = -7.5; wz <= 7.5; wz += 1.5) { addCollider(cx - 11, cz + wz, 0.85); addCollider(cx + 11, cz + wz, 0.85); }
  makeTreasureChest(cx + 9.2, cz + 6.4, -2.4, "hazelRoom");
}
function hazelDialogue() {
  const who = "Widow Hazel";
  const hq = S.houseQuest;
  if (hq.owned) return [
    { who, text: `There's my girl. The house looks happier with your knock in it, ${name()}. I take tea on the porch most days — sister's cottage is cozy, but this garden still knows my name. Yours now. Both of us, really.` },
    { who, text: "Living room for visiting, kitchen for cakes, bedroom loft for dreaming. Put your treasures in the chest, your flowers in the garden, your stories on the shelf. A house is just visiting that stays." }];
  if (S.act3.m14 < 2) return [
    { who, text: `Well now. A reader, at my porch. I'm Hazel — widow, gardener, keeper of the big house at the meadow's edge. My husband built it for a houseful; the houseful never came, and then the visiting stopped, and big houses get lonely in a way small ones can't.` },
    { who, text: "Come back when you've walked farther, dear. Houses choose people who have traveled and listened. I can tell you're becoming one. Tea first, though — always tea first." }];
  if (hq.step === 0) return [
    { who, text: `${name()}. Violet and gold, bracelet humming, half the kingdom visited back to life — yes, word travels, even to a porch. I'm Hazel. This big house was built for a houseful that never came. Two floors, a kitchen that misses cakes, a bedroom loft dreaming of someone.` },
    { who, text: "I'm moving to my sister's cottage in the village — small, warm, near the market. But I won't leave this house to silence. Help me set it right, and if it chooses you… it's yours. First: my garden flowers have faded grey. Mend them awake, the way you mend everything — by visiting.", choices: [
      { label: "🌸 I'll mend your garden", action: () => { hq.step = 1; markDirty(); refreshHud();
          setTimeout(() => questToast("new", "A House of Her Own",
            "Mend Widow Hazel's garden flowers beside the big house."), 650);
          return [{ who, text: "The flower beds ring the house. Touch them with that bracelet and tell them someone lives here again. I'll put the kettle on." }]; } },
      { label: "Why me, Hazel?", lines: [{ who, text: "Because you knock. Because you came back. Because a house needs a listener more than it needs an owner, and you, dear, are the best listener this kingdom has had in forty years." }] },
    ]}];
  if (hq.step === 1) return [{ who, text: "The garden beds, dear — ring the house, grey as old photographs. Mend them awake. I'll watch from the porch and pretend I'm not crying into my tea." }];
  if (hq.step === 2) return [
    { who, text: "LOOK at them. Color! My husband planted those beds the spring we married. …One last thing, and it's a small one: a house should smell of honey cake before it changes hands. Bring me one — Tobin or Bram bakes them — and we'll have tea in YOUR kitchen.", choices: [
      ...(S.inventory.honeyCake >= 1 ? [{ label: "🍰 Give Hazel a honey cake", action: () => {
          S.inventory.honeyCake--; hq.step = 3; hq.owned = true;
          sparkleBurst(BIG.x, terrainHeightAt(BIG.x, BIG.z) + 5, BIG.z + 4, 0xffd9ec, 170, 3.6);
          AudioMagic.groveSwell(); setTimeout(() => AudioMagic.bell(), 900);
          addStoryPage("A House of Her Own",
            "Widow Hazel's big house at the meadow's edge was built for a houseful that never came. I mended her garden awake and brought a honey cake, and she gave me the house — living room, kitchen, bedroom loft, garden and all. 'A house is just visiting that stays,' she said. She takes tea on my porch. Ours, really.");
          setTimeout(() => questToast("complete", "A House of Her Own",
            "The big house is yours — go inside! Living room, kitchen, bedroom loft, garden.",
            "🏡 Hazel House, yours forever"), 650);
          markDirty(); refreshHud(); saveNow();
          return [{ who, text: `Then it's settled. The house chooses ${name()}. Keys, garden, kettle, chest for your treasures — all yours. I'll be on the porch for tea most days, and my sister's cottage the rest. Go on in, dear. Knock first, out of habit. Then remember: it's your door now.` }]; } }] : []),
      { label: "Where do I get a honey cake?", lines: [{ who, text: "Tobin at the market, or Bram at the Hollow bakery. Eight gold, and worth every crumb. Off you go — the kettle and I will wait." }] },
    ]}];
  return [{ who, text: "Tea's on, dear. The house is yours — porch included, most days." }];
}
interactables.push(
  { id: "hazel", label: () => "💬 Talk to Widow Hazel", priority: 2.4,
    pos: () => hazel.g.position.clone().add(new THREE.Vector3(0, 1.3, 0)), r: 4.4,
    act: () => startDialogue(hazelDialogue(), hazel.g.position.clone().add(new THREE.Vector3(0, 1.8, 0))) },
  { id: "hazel-garden", label: () => "✨ Mend Hazel's garden flowers", priority: 2.8,
    when: () => S.houseQuest.step === 1,
    pos: () => new THREE.Vector3(BIG.x + 7.6, terrainHeightAt(BIG.x, BIG.z) + 1.4, BIG.z + 2), r: 5.2,
    act: () => { S.houseQuest.step = 2;
      sparkleBurst(BIG.x, terrainHeightAt(BIG.x, BIG.z) + 2.4, BIG.z, 0xff8fa3, 200, 5.2);
      AudioMagic.repairSwell();
      toast("🌸 The garden wakes in color, bed by bed, all around the big house!", 4600);
      setTimeout(() => toast("🍰 Hazel: “One last thing — bring me a honey cake, and we'll have tea in your kitchen.”", 5200), 1800);
      markDirty(); refreshHud(); saveNow(); } },
  { id: "big-house-door", label: () => S.houseQuest.owned ? `🚪 Open your house door` : "🚪 Knock — Hazel House", priority: 2.6,
    pos: () => new THREE.Vector3(BIG.x - 2.6, terrainHeightAt(BIG.x, BIG.z) + 2, BIG.z + 6.2), r: 4.6,
    act: () => {
      if (!S.houseQuest.owned) { startDialogue([
        { who: "Widow Hazel", text: S.act3.m14 < 2
          ? "Knock, knock — and someone answers! That's how it should be. Come sit on the porch, dear. The house isn't ready to choose yet, and neither, if I'm honest, are you. Travel farther. Listen more. Then come back."
          : "That's the spirit — knock first. Help me with the garden and a honey cake, dear, and this door may just become yours to open without knocking." },
      ], hazel.g.position.clone().add(new THREE.Vector3(0, 1.8, 0))); return; }
      AudioMagic.bell();
      player.position.set(BIG.pad[0], 0, BIG.pad[1] + 6.2); player.rotation.y = Math.PI; camYaw = 0;
      placeWickAtShoulder(); S.houseQuest.visits++;
      toast(`🏡 ${name()}'s house. Living room, kitchen, bedroom loft — yours.`, 4600);
      markDirty(); saveNow(); } },
  { id: "big-house-exit", label: () => "🚪 Go outside to the garden", priority: 2.6,
    when: () => inAnyInterior(player.position.x, player.position.z) && player.position.x > 1300,
    pos: () => new THREE.Vector3(BIG.pad[0], 2, BIG.pad[1] + 7), r: 5.4,
    act: () => { player.position.set(BIG.x - 2.6, 0, BIG.z + 8.6); player.rotation.y = 0.4; camYaw = Math.PI;
      placeWickAtShoulder(); toast("🌸 Your garden, in full color. Hazel waves from the porch.", 3600); } },
  { id: "big-house-bed", label: () => "🛏️ Look at your bedroom loft", priority: 1.6,
    when: () => player.position.x > 1300,
    pos: () => new THREE.Vector3(BIG.pad[0] - 7.6, 2, BIG.pad[1] - 2.2), r: 5,
    act: () => startDialogue([{ who: "Wicka “Wick”", text: "Your bedroom loft! Violet quilt, pillow like a cloud, window full of morning. When the story ends and you go home — this room stays yours, and so does every visit back. That's the deal with houses that choose you." }],
      new THREE.Vector3(BIG.pad[0] - 7.6, 5.6, BIG.pad[1] - 4)) },
);

/* ===== lb00044 side-quest engine + big-house chest interactable ===== */
const sideState = id => (S.sideQuests[id] = S.sideQuests[id] || { step: 0, done: false });
for (const def of SIDE_DEFS) {
  const [gx, gz, who, intro] = def.giver;
  interactables.push({ id: "side-" + def.id + "-giver", priority: 2.9,
    label: () => { const st = sideState(def.id);
      return st.done ? `💬 ${who}` : st.step > def.steps.length ? `⭐ Return to ${who}` : `⭐ ${def.title.replace(/^[^ ]+ Side · /, "")} — ${who}`; },
    when: () => { const st = sideState(def.id); return !st.done || def.repeat; },
    pos: () => new THREE.Vector3(gx, terrainHeightAt(gx, gz) + 1.8, gz), r: 5.2,
    act: () => { const st = sideState(def.id);
      if (st.done && def.repeat) { st.done = false; st.step = 0; }
      if (st.step === 0) { st.step = 1; markDirty(); refreshHud();
        setTimeout(() => questToast("new", def.title.replace(/^[^ ]+ /, ""), def.objective), 650);
        startDialogue([{ who, text: intro }], new THREE.Vector3(gx, terrainHeightAt(gx, gz) + 3, gz)); return; }
      if (st.step <= def.steps.length) {
        startDialogue([{ who, text: def.objective + ` (${st.step - 1}/${def.steps.length} done — keep visiting, reader.)` }],
          new THREE.Vector3(gx, terrainHeightAt(gx, gz) + 3, gz)); return; }
      st.done = true; st.step = 0;
      const r = def.reward || {}; let rewardText = "";
      if (r.gold) { S.inventory.gold += r.gold; rewardText += `+${r.gold} gold 🪙 `; }
      if (r.gems) { S.inventory.gems += r.gems; rewardText += `+${r.gems} gems 💎 `; }
      if (r.item) { S.inventory[r.item[0]] = (S.inventory[r.item[0]] || 0) + r.item[1];
        rewardText += `+${r.item[1]} ${r.item[0]} `; }
      if (r.page) addStoryPage(r.page[0], r.page[1]);
      sparkleBurst(gx, terrainHeightAt(gx, gz) + 3, gz, 0xffd166, 110, 2.6);
      AudioMagic.chestJingle();
      setTimeout(() => questToast("complete", def.title.replace(/^[^ ]+ /, ""),
        def.done, rewardText.trim() || "💛 Thank you"), 650);
      markDirty(); refreshHud(); saveNow();
      startDialogue([{ who, text: def.done }], new THREE.Vector3(gx, terrainHeightAt(gx, gz) + 3, gz));
    } });
  def.steps.forEach((step, i) => {
    const [sx, sz, label, text, need] = step;
    interactables.push({ id: `side-${def.id}-step-${i}`, priority: 3.1,
      label: () => label,
      when: () => { const st = sideState(def.id); return !st.done && st.step === i + 1; },
      pos: () => new THREE.Vector3(sx, terrainHeightAt(sx, sz) + 1.6, sz), r: 5.4,
      act: () => { const st = sideState(def.id);
        // lb00045: S30-S32 complete through real creations, not scripted spots
        if (def.id === "s30" || def.id === "s31" || def.id === "s32") {
          const have = def.id === "s30" ? creationFlowers().length
            : def.id === "s31" ? creationCreatures().length : gardenBest().count;
          const goal = def.id === "s32" ? 10 : 1;
          if (have >= goal) { st.step = def.steps.length + 1;
            toast(`⭐ ${def.title.replace(/^[^ ]+ Side · /, "")}: return to ${who}!`, 5200);
            markDirty(); refreshHud(); saveNow(); return; }
          toast(def.id === "s32"
            ? `🌷 Garden: ${gardenBest().count}/10 in ${gardenBest().region || "one region"} — design more flowers there!`
            : def.objective, 5600);
          openCreator(def.id === "s31" ? "creature" : "flower");
          return;
        }
        if (need && (S.inventory[need[0]] || 0) < need[1]) {
          toast(`You need ${need[1]} × ${need[0]} for this. Tobin and Bram can help 🧺`, 4600); return; }
        if (need) S.inventory[need[0]] -= need[1];
        st.step = i + 2;
        sparkleBurst(sx, terrainHeightAt(sx, sz) + 2.4, sz, 0xffd9ec, 80, 2.2);
        AudioMagic.sparkle();
        const last = i === def.steps.length - 1;
        toast(last ? `⭐ ${def.title.replace(/^[^ ]+ Side · /, "")}: return to ${who}!`
          : `⭐ ${i + 1}/${def.steps.length} — ${def.objective}`, 4600);
        markDirty(); refreshHud(); saveNow();
        startDialogue([{ who: label.replace(/^[^ ]+ /, ""), text }],
          new THREE.Vector3(sx, terrainHeightAt(sx, sz) + 3, sz));
      } });
  });
}
interactables.push({ id: "hazel-chest", label: () => "🎁 Open your treasure chest", priority: 2.8,
  when: () => player.position.x > 1300 && !S.journey.chests.hazelRoom,
  pos: () => new THREE.Vector3(BIG.pad[0] + 9.2, 1.6, BIG.pad[1] + 6.4), r: 4.2,
  act: () => { S.journey.chests.hazelRoom = true; S.inventory.gold += 60; S.inventory.gems += 25;
    S.inventory.honeyCake += 2; AudioMagic.chestJingle();
    sparkleBurst(BIG.pad[0] + 9.2, 2.2, BIG.pad[1] + 6.4, 0xffd166, 110, 2.2);
    toast("🎁 Hazel left you a housewarming chest: +60 gold 🪙 · +25 gems 💎 · 2 honey cakes 🍰", 5600);
    markDirty(); refreshHud(); saveNow(); } });

refreshHud(); refreshSoundBtn();
scene.traverse(o => { if (o.isInstancedMesh) o.frustumCulled = false; }); // lb00010 no pop-in
/* lb00046 light budget: a PointLight at intensity 0 still compiles into
   every shader. Hide zero-intensity lights; setting intensity later
   (quest relights) unhides. Boot shader then carries only lit lights. */
let bootLights = 0;
scene.traverse(o => {
  if (!o.isPointLight) return;
  let v = o.intensity;
  Object.defineProperty(o, "intensity", { configurable: true,
    get: () => v, set: nv => { v = nv; o.visible = nv > 0.001; } });
  o.visible = v > 0.001;
  if (o.visible) bootLights++;
});
window.__bootLights = bootLights;
boot("Lighting the lanterns");
requestAnimationFrame(() => requestAnimationFrame(() => { // let status paint before first-frame shader compile
  try { animate(); boot("ready"); } catch (e) { boot("error", e); }
}));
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
  saveNow, saveSoon, aureliaClueDone, wick, wickAnchor, wickFollowStep, resolveCameraBoom, interiorPadAt, promptLabel, isTouchDevice, placeWickAtShoulder, northRefs, act3Stage, m8SuppliesReady, version: "lb00049", chests: CHEST_DEFS, openChest, creatures: CREATURE_TALK, signs: SIGNS, waterAt, get water() { return window.__water; }, aurelia, groveGroup, refreshGroveGate, applyMendVisuals, plantSeedling, openCreator, createFromDraft, creationFlowers, creationCreatures, gardenBest, creationSpot, restoreCreations, wakeMotherSunflower, motherSunflowerDialogue, groveUnlocked, inGrove, wickWaitsAtGap, GROVE, mendTargets, mendPlace, grantBracelet, objectiveText, objectiveTarget, updateCompass, PICKUP_DEFS, terrainHeightAt, slopeSpeedFactor, softBound, whisperCount, canRevealName, hiddenCreatures, toggleGlasses, interactables, showMap, renderMapTerrain, mapTerrainColor, mapRevealAt, forestDensityAt, distToRoutes, clearOfRoutes, edgeKindAt, MAP_REGIONS, MAP_PATHS, HIDDEN_PATH, HOUSE_DEFS, BUILDING_AUDIT, PLATFORMS, BRIDGES, platformYAt, clearOfLandmarks, LANDMARK_CLEARINGS, get canopyY() { return CANOPY_Y; }, colliders, resolveColliders, gateTrunks, get openingPhase() { return openingPhase; }, tapBook: tapGlowingBook, enterWorld, showNameBox, openingWatchdogAction, uiOpen, dialogueKeyAction, get namePromptCount() { return namePromptCount; }, get enteringWorld() { return enteringWorld; },
};
