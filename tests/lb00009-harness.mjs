// lb00009 harness: dialogue input freeze + keyboard, shop buy, one name
// prompt, gold-light dissolve stages, camera-Y stability (flat + slopes).
// Pure logic extracted from src/main.js; wiring asserted statically.
import { readFileSync } from "node:fs";
import vm from "node:vm";

const src = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
function slice(a, b) {
  const i = src.indexOf(a), j = src.indexOf(b, i);
  if (i < 0 || j < 0) throw new Error("missing slice " + a);
  return src.slice(i, j + b.length);
}
const code = [
  "const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)); const lerp=(a,b,t)=>a+(b-a)*t;",
  slice("function angleDiff", "/* ---- end lb00006 pure logic ---- */"),
  slice("function openingWatchdogAction", "\n}\n"),
].join("\n");
const ctx = {};
vm.createContext(ctx);
vm.runInContext(code + `;globalThis.__x={uiBlocksWorld,dialogueKeyAction,applyBuy,
  nextNamePromptCount,DISSOLVE,dissolveStage,cameraGroundStep,cameraLookY,
  terrainHeightAt,openingWatchdogAction,softBound,GROVE_GATE,WORLD_BOUNDS};`, ctx);
const X = ctx.__x;
let n = 0;
const ok = (cond, msg) => { n++; if (!cond) throw new Error("FAIL: " + msg); console.log("ok", n, "-", msg); };

// ---- UI freeze gates ----
ok(X.uiBlocksWorld(true, false) && X.uiBlocksWorld(false, true) && !X.uiBlocksWorld(false, false),
  "dialogue or panel blocks world input");
ok(src.includes("if (dragging || uiOpen()) return;"), "canvas drag never starts under UI");
ok(src.includes("if (uiOpen()) { dragging = null; return; }"), "in-flight drag cancelled by UI");
ok(src.includes("stopPropagation"), "UI pointer events isolated from canvas");
ok(src.includes("!openingActive && !uiOpen()"), "camera frozen while dialogue/panel open");
ok(src.includes('if (dialogue) return; // journal/bag/help'), "panels never stack over dialogue");
ok(html.includes('id="bubbleHint"'), "bubble shows keyboard hint");

// ---- keyboard dialogue ----
for (const k of ["Enter", " ", "e", "ArrowRight"])
  ok(X.dialogueKeyAction(k, 0).type === "advance", `key ${JSON.stringify(k)} advances plain line`);
ok(X.dialogueKeyAction("Escape", 0).type === "close", "Esc closes dialogue");
ok(X.dialogueKeyAction("Escape", 6).type === "close", "Esc closes shop choices");
ok(X.dialogueKeyAction("1", 6).index === 0 && X.dialogueKeyAction("6", 6).index === 5,
  "number keys choose shop options");
ok(X.dialogueKeyAction("7", 6).type === "none", "out-of-range number does nothing");
ok(X.dialogueKeyAction("Enter", 6).type === "none", "Enter with choices open never accidentally buys");
ok(X.dialogueKeyAction("w", 0).type === "none", "movement keys swallowed in dialogue");

// ---- simulated shop buy during dialogue, camera yaw unchanged ----
{
  let camYaw = 1.234;
  const inv = { gold: 50, honeyCake: 0 };
  // Tobin menu: 6 choices, key "1" = Honey Cake 8 gold. Drag attempts while
  // dialogue is open are gated by uiBlocksWorld, so yaw cannot move.
  const act = X.dialogueKeyAction("1", 6);
  ok(act.type === "choose" && act.index === 0, "simulated key 1 picks first shop item");
  const bought = X.applyBuy(inv, "honeyCake", 8);
  for (let i = 0; i < 60; i++) if (!X.uiBlocksWorld(true, false)) camYaw -= 0.05;
  ok(bought && inv.gold === 42 && inv.honeyCake === 1, "buy purchases: 50->42 gold, cake +1");
  ok(camYaw === 1.234, "camera yaw unchanged through dialogue buy");
  ok(!X.applyBuy(inv, "starlightJar", 999) && inv.gold === 42, "insufficient gold: no charge");
  ok(src.includes("shopLine(okBuy"), "Tobin buy returns to shop menu with fresh gold");
  ok(src.includes("choices: shopChoices()"), "Bram buy returns to shop menu");
}

// ---- exactly one name prompt ----
{
  let count = 0;                       // fresh story
  count = X.nextNamePromptCount(count, false);
  count = X.nextNamePromptCount(count, false);   // watchdog forcing
  count = X.nextNamePromptCount(count, false);   // phase repeat
  ok(count === 1, "fresh story: name prompt count == 1");
  count = 0;                           // new story after Continue existed
  count = X.nextNamePromptCount(count, false);
  count = X.nextNamePromptCount(count, false);
  ok(count === 1, "new story: name prompt count == 1");
  ok(X.nextNamePromptCount(0, true) === 0, "Continue: name prompt suppressed, count 0");
  ok(!src.includes("repromptedAt = now"), "watchdog never re-prompts/pulses name box");
  ok((src.match(/nameInput"\)\.addEventListener\("keydown"/g) || []).length === 1,
    "exactly one Enter handler on name input");
  ok(src.includes('$("nameBox").hidden = true; $("choiceBox").hidden = true;'),
    "prompts hide at dissolve start, never re-shown in fade");
}

// ---- dissolve timeline ----
ok(X.dissolveStage(0, false) === "fade-in", "dissolve starts fading gold light in");
ok(X.dissolveStage(X.DISSOLVE.swapAt, false) === "swap", "world swaps at peak light");
ok(X.dissolveStage(X.DISSOLVE.swapAt + 10, true) === "fade-out", "light clears over village");
ok(X.dissolveStage(X.DISSOLVE.finishAt, true) === "finish", "dissolve finishes");
ok(X.DISSOLVE.watchdogSwapAt > X.DISSOLVE.swapAt && X.DISSOLVE.watchdogFinishAt > X.DISSOLVE.finishAt,
  "watchdog forcing kept behind normal timers");
ok(src.includes("AudioMagic.transitionSwell()"), "music crossfade under dissolve");
ok(src.includes("arrDist = 15"), "camera eases from wider arrival framing");

// ---- camera Y stability: flat + slopes, step-frequency amplitude ----
function walkCamY(pathFn, seconds = 12, speed = 4.6) {
  const dt = 1 / 60, ys = [], looks = [];
  let ground = null, dist = 0;
  for (let t = 0; t < seconds; t += dt) {
    const [x, z, hx, hz] = pathFn(dist);
    const g = X.terrainHeightAt(x, z);
    const ahead = X.terrainHeightAt(x + hx * 7, z + hz * 7);
    const target = g * 0.4 + ahead * 0.6;      // slope-anticipating, as in game
    ground = ground === null ? target : X.cameraGroundStep(ground, target, dt);
    ys.push(ground + 1.8 + Math.sin(0.42) * 10.5);
    looks.push(X.cameraLookY(ground));
    dist += speed * dt;
  }
  return { ys, looks };
}
function stats(a) {
  const mean = a.reduce((s, v) => s + v, 0) / a.length;
  const variance = a.reduce((s, v) => s + (v - mean) ** 2, 0) / a.length;
  // step-frequency amplitude: symmetric detrend (value minus midpoint of
  // +-0.25s neighbours) — removes steady slope trend, keeps oscillation
  let hp = 0; const W = 15;
  for (let i = W; i < a.length - W; i++)
    hp = Math.max(hp, Math.abs(a[i] - (a[i - W] + a[i + W]) / 2));
  let maxStep = 0;
  for (let i = 1; i < a.length; i++) maxStep = Math.max(maxStep, Math.abs(a[i] - a[i - 1]));
  return { variance, hp, maxStep, range: Math.max(...a) - Math.min(...a) };
}
{
  const flat = walkCamY(d => [0, 14 - d, 0, -1]);           // village, flat
  const f = stats(flat.ys);
  console.log("flat camY variance", f.variance.toExponential(2), "step-freq amp", f.hp.toFixed(5));
  ok(f.variance < 1e-9 && f.hp < 0.001, "flat walk: camera Y variance ~0, no step bounce");
  const up = walkCamY(d => [140 + d, -52, 1, 0]);           // up Hollow Rise
  const u = stats(up.ys);
  console.log("uphill camY range", u.range.toFixed(2), "step-freq amp", u.hp.toFixed(4),
    "max frame step", u.maxStep.toFixed(4));
  ok(u.range > 1.5, "uphill: camera Y does rise with terrain (not locked)");
  ok(u.hp < 0.02 && u.maxStep <= 0.55 / 60 + 1e-9, "uphill: step-frequency amplitude near zero, rate-capped");
  const down = walkCamY(d => [195 - d, -52, -1, 0]);        // down the rise
  const dn = stats(down.ys);
  console.log("downhill camY range", dn.range.toFixed(2), "step-freq amp", dn.hp.toFixed(4));
  ok(dn.hp < 0.02, "downhill: step-frequency amplitude near zero");
  const stream = walkCamY(d => [60 + d, -64, 1, 0]);        // across stream dip
  const st = stats(stream.ys);
  console.log("stream camY range", st.range.toFixed(2), "step-freq amp", st.hp.toFixed(4));
  ok(st.hp < 0.06, "stream dip: gentle curvature only, no lurch (amp " + st.hp.toFixed(4) + ")");
  ok(!src.includes("cameraLookY(camGroundY), player.position.z") === false,
    "look target uses smoothed ground, never her bob");
}

// ---- boundary audit: walk paths unobstructed, gates visible/story ----
{
  const walk = (pts, label) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, z1] = pts[i], [x2, z2] = pts[i + 1];
      const steps = Math.ceil(Math.hypot(x2 - x1, z2 - z1));
      for (let k = 0; k <= steps; k++) {
        const b = X.softBound(x1 + (x2 - x1) * k / steps, z1 + (z2 - z1) * k / steps);
        if (b.hit) throw new Error(`FAIL: ${label} blocked at ${b.x.toFixed(1)},${b.z.toFixed(1)} (${b.hit})`);
      }
    }
    ok(true, label + " unobstructed");
  };
  walk([[0, 14], [0, -30], [0, -62]], "village -> meadows");
  walk([[0, -62], [26, -62], [70, -62], [97, -64], [134, -70], [158, -72]], "meadows -> stream -> Hollow");
  walk([[0, -62], [-8, -85], [-11, -110], [-11, -140], [-11, -160]], "meadows -> clearing -> forest floor -> bramble sign");
  walk([[-60, 30], [-140, 42]], "village -> bell tower west");
  walk([[158, -72], [190, -52]], "Hollow -> Hollow Rise");
  const gate = X.softBound(-6, -168);
  ok(gate.hit === "forest" && Math.hypot(gate.x - X.GROVE_GATE.x, gate.z - X.GROVE_GATE.z) >= X.GROVE_GATE.r - 1e-9,
    "grove approach: visible bramble gate turns her back");
  ok(X.softBound(0, -100).hit === null && X.softBound(-40, -130).hit === null,
    "old invisible wall (z=-94) gone: clearing/forest floor walkable");
  ok(X.softBound(999, 0).hit === "edge" && X.softBound(0, -999).hit === "edge",
    "far soft bounds only at true land edge");
  ok(src.includes("visible bramble gate") && src.includes("grove-brambles"),
    "gate is visible brambles + sign, Wick explains in-story");
  const radii = [...src.matchAll(/addCollider\([^)]*?,\s*([0-9.]+)\)/g)].map(m => +m[1]);
  ok(radii.length > 30 && Math.max(...radii) <= 3.4,
    `collider audit: ${radii.length} solid-object colliders, max r=${Math.max(...radii)} (houses/tower/rocks only)`);
}

console.log(`\n${n} assertions passed`);
