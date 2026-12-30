// lb00008 harness: extracts the dependency-free pure logic from src/main.js
// and asserts expanse/terrain/bounds/water/quest-gate behavior directly.
import { readFileSync } from "node:fs";
import vm from "node:vm";

const src = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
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
vm.runInContext(code + `;globalThis.__x={terrainHeightAt,slopeSpeedFactor,softBound,WORLD_BOUNDS,GROVE_GATE,VIEW,
  LAKE,HOLLOW,RISE,GLINT,streamCenterX,streamBedY,waterAt,layoutSignText,applyChestReward,
  whisperCount,canRevealName,hiddenVisible,scrubName,act2Stage,easeYawBehind,resolveMoveHeading,
  openingWatchdogAction};`, ctx);
const X = ctx.__x;
let n = 0;
const ok = (cond, msg) => { n++; if (!cond) throw new Error("FAIL: " + msg); console.log("ok", n, "-", msg); };
const near = (a, b, e) => Math.abs(a - b) <= e;

// expanse extent + view distance
ok(X.WORLD_BOUNDS.maxX - X.WORLD_BOUNDS.minX >= 400, "playable width >= 400 units");
ok(X.WORLD_BOUNDS.maxZ - X.WORLD_BOUNDS.minZ >= 210, "playable depth >= 210 units");
ok(X.VIEW.fogFar >= 400 && X.VIEW.cameraFar >= 1000, "fog/camera view distance vast");
ok(X.VIEW.terrainSize >= 900, "terrain mesh extent >= 900");

// terrain: flat built core, varied beyond
ok(near(X.terrainHeightAt(0, 14), 0, 0.01), "village flat");
ok(near(X.terrainHeightAt(0, -62), 0, 0.01), "meadows flat");
ok(near(X.terrainHeightAt(-6, -180), 0, 0.01), "grove ground flat (unreachable, unregressed)");
let mn = 1e9, mx = -1e9;
for (let x = -175; x <= 245; x += 7) for (let z = -155; z <= 68; z += 7) {
  const h = X.terrainHeightAt(x, z); mn = Math.min(mn, h); mx = Math.max(mx, h);
}
console.log("terrain height range", mn.toFixed(2), "..", mx.toFixed(2));
ok(mx - mn > 12, "height variance > 12 (hills/valleys, not flat)");
ok(X.terrainHeightAt(X.RISE.x, X.RISE.z) > X.terrainHeightAt(X.HOLLOW.x, X.HOLLOW.z) + 4,
  "Hollow Rise stands >4 above Hollow dip");
ok(X.terrainHeightAt(-140, 42) > 3, "bell tower hill rises west");
const sx = X.streamCenterX(-64);
ok(X.terrainHeightAt(sx, -64) < X.terrainHeightAt(sx + 14, -64) - 0.5, "stream cut below its banks");
ok(X.terrainHeightAt(X.LAKE.x, X.LAKE.z) < X.LAKE.surfaceY - 1.5, "lake bowl below surface");

// slope speed: uphill slower, downhill faster, flat neutral
const up = X.slopeSpeedFactor(X.RISE.x - 22, X.RISE.z, 1, 0);
const down = X.slopeSpeedFactor(X.RISE.x - 22, X.RISE.z, -1, 0);
ok(up < 0.95 && down > 1.0, `slope speed uphill ${up.toFixed(2)} < downhill ${down.toFixed(2)}`);
ok(near(X.slopeSpeedFactor(0, 14, 1, 0), 1, 0.01), "flat village speed neutral");

// soft bounds: far, story-shaped, grove unreachable
ok(X.softBound(150, -72).hit === null, "Hollow inside bounds");
ok(X.softBound(-140, 42).hit === null, "bell tower inside bounds");
ok(X.softBound(X.LAKE.x, X.LAKE.z).hit === null, "lake inside bounds");
const groveTry = X.softBound(-6, -180);
ok(groveTry.hit === "forest" && Math.hypot(groveTry.x + 6, groveTry.z + 180) >= 17, "grove bramble ring: turned back at visible gate");
ok(X.softBound(-40, -120).hit === null, "south forest floor walkable (lb00009: no invisible wall)");
ok(X.softBound(120, -140).hit === null, "south-east lake country open");
ok(X.softBound(999, 0).x === X.WORLD_BOUNDS.maxX, "east edge clamps far");
ok(X.softBound(0, 999).z === X.WORLD_BOUNDS.maxZ, "north edge clamps far");

// water: stream wade/swim, lake swim, existing ponds unregressed
ok(X.waterAt(sx, -64, true).state === "swim", "stream crossing pool = swim");
ok(["wade", "swim"].includes(X.waterAt(X.streamCenterX(-40), -40, true).state), "stream = wade/swim");
ok(X.waterAt(X.LAKE.x, X.LAKE.z, true).state === "swim", "Mirror Lake center = swim");
ok(X.waterAt(-16, -85, true).state === "swim", "Mirror Pond still swim");
ok(X.waterAt(0, 14, true).state === "dry", "village path dry");

// signs fit
const measure = (t, px) => t.length * px * 0.52;
for (const t of ["🍄 Mushroom Hollow → east, past the stream", "🍄 Mushroom Hollow — Bram's Bakery",
  "✨ The Hollow Rise — look far south", "🪞 Mirror Lake — still water, patient heron",
  "🔔 The Silent Bell Tower"])
  ok(X.layoutSignText(t, measure, 54).fits, "sign fits: " + t);

// chests pay
const inv = { gold: 0, gems: 0, honeyCake: 0 };
X.applyChestReward(inv, { gold: 50, gems: 10, honeyCake: 2 });
ok(inv.gold === 50 && inv.gems === 10 && inv.honeyCake === 2, "chest reward applies");

// quest gates: Marigold last, name scrub, glasses visibility, stage order
ok(!X.canRevealName({ oak: 1, biscuit: 1, morel: 1, daisies: 1 }), "name gated at 4/5 whispers");
ok(X.canRevealName({ oak: 1, biscuit: 1, morel: 1, daisies: 1, heron: 1 }), "name reveals at 5/5");
ok(X.whisperCount({ oak: 1, heron: 1 }) === 2, "whisper count any order");
ok(!X.scrubName("Aurelia, the First Unicorn", false).includes("Aurelia"), "name scrubbed before reveal");
ok(X.scrubName("Aurelia, the First Unicorn", true).includes("Aurelia"), "name spoken after reveal");
ok(!X.hiddenVisible(true, false) && !X.hiddenVisible(false, true) && X.hiddenVisible(true, true),
  "hidden creatures only with glasses owned+on");
ok(X.act2Stage({ m5: 0, m6: 0, m7: 0 }) === "m5-0", "stage M5 first");
ok(X.act2Stage({ m5: 5, m6: 0, m7: 0 }) === "m6-0", "stage M6 after glasses");
ok(X.act2Stage({ m5: 5, m6: 3, m7: 1 }) === "m7", "stage M7 whispers");
ok(X.act2Stage({ m5: 5, m6: 3, m7: 2 }) === "done", "stage done after reveal");

// lb00006/lb00007 regressions: camera-behind-heading + opening watchdog
const yaw = X.easeYawBehind(0, 0, -1, 0.5);
ok(Math.abs(yaw) < 0.6, "camera eases behind southward heading without snap");
ok(X.openingWatchdogAction("glow", 46000) === "pickup", "lb00007 watchdog intact");
ok(X.openingWatchdogAction("name", 999999) === "reprompt", "name phase never auto-skipped");

console.log(`\n${n} assertions passed`);
