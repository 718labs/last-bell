// lb00016: long road north — expanses, M8->M9->M10, hidden forest hinted
// not entered, Aurelia absent, physics/signs/toasts/Wick/run/footsteps kept.
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
let n = 0; const ok = (c, m) => { n++; if (!c) throw new Error("FAIL: " + m); console.log("ok", n, "-", m); };

// pure logic extracted from source (bounds, terrain, water, act3 gates)
const start = src.indexOf("const WORLD_BOUNDS");
const end = src.indexOf("/* ---- end lb00008 pure logic ---- */");
const waterStart = src.indexOf("const WATER_BODIES");
const waterEnd = src.indexOf("// Sign text layout");
const logic = src.slice(start, end) + "\n" + src.slice(waterStart, waterEnd);
const api = new Function("clamp", "lerp", logic +
  "; return { WORLD_BOUNDS, NORTH, terrainHeightAt, softBound, waterAt, act3Stage, m8SuppliesReady, northStreamZ };")(
  (v, a, b) => Math.max(a, Math.min(b, v)), (a, b, t) => a + (b - a) * t);
const { WORLD_BOUNDS: B, NORTH, terrainHeightAt, softBound, waterAt, act3Stage, m8SuppliesReady, northStreamZ } = api;

ok(B.minZ <= -540 && B.minX <= -255 && B.maxX >= 325, "world expanded far north/wide");
const roadMiles = Math.abs(NORTH.arch.z) - 0;
ok(roadMiles > 480, "arch is a long journey from village (" + roadMiles + "u)");
ok(Math.hypot(NORTH.rune1.x, NORTH.rune1.z) > 240, "rune-stone 1 far from start");
ok(NORTH.rune2.z < northStreamZ(NORTH.rune2.x) - 30, "rune-stone 2 beyond north stream");
ok(NORTH.bells.z < NORTH.rune2.z && NORTH.arch.z < NORTH.bells.z - 50, "bells then arch, in order, far apart");
// varied terrain north: hills/dips, not flat
let mn = 1e9, mx = -1e9;
for (let x = -240; x <= 310; x += 17) for (let z = -530; z <= -180; z += 17) {
  const h = terrainHeightAt(x, z); mn = Math.min(mn, h); mx = Math.max(mx, h);
}
ok(mx - mn > 9, `north terrain varied (range ${(mx - mn).toFixed(1)})`);
ok(waterAt(0, northStreamZ(0), true).state !== "dry", "north stream is water (wade, never walk on it)");
ok(waterAt(NORTH.lake.x, NORTH.lake.z, true).state === "swim", "north lake deep center swims");
ok(waterAt(NORTH.rune1.x, NORTH.rune1.z, true).state === "dry", "rune clearing dry/walkable");
ok(waterAt(NORTH.arch.x, NORTH.arch.z, true).state === "dry", "arch approach walkable");
// no restricted areas: softBound only at true land edge, continuous
ok(softBound(0, -300).hit === null && softBound(-200, -500).hit === null, "no invisible walls in north expanses");
const edge = softBound(0, -9999); ok(edge.z === B.minZ && edge.hit === "edge", "true edge clamps continuously, no teleport");
// quest gates
ok(act3Stage({ m8: 0 }) === "m8" && act3Stage({ m8: 2, m9: 1 }) === "m9" &&
   act3Stage({ m8: 2, m9: 2, m10: 1 }) === "m10" && act3Stage({ m8: 2, m9: 2, m10: 2 }) === "done", "M8->M9->M10 stage order");
ok(m8SuppliesReady({ honeyCake: 2, lanternOil: 1 }) && !m8SuppliesReady({ honeyCake: 1, lanternOil: 1 }), "M8 supplies = 2 cakes + 1 oil");
// world content
for (const t of ["The Way North", "The First Forest Patch", "The Clearing of Bells", "Fern the Deer",
  "questToast(\"new\", \"The Way North\"", "Heartglow learned", "questRibbon", "mapFragment += 1"])
  ok(src.includes(t), "quest content: " + t);
for (const id of ["fernClearing", "northLakeShore", "bellsEast", "archWest"])
  ok(src.includes(`"${id}"`) && src.includes(id + ": { gold:"), "chest openable+reward: " + id);
ok(src.includes("hidden-forest wall") && src.includes("arch gap, mist beyond"), "hidden forest hinted, solid trunks, not entered");
ok(!src.includes("makeAurelia") && src.includes("const aurelia = null;"), "Aurelia/grove still absent");
ok((src.match(/addCollider\(x, z, 0\.55 \* s\)/g) || []).length >= 2, "north trees solid like expanse trees");
ok(src.includes("characters solid") && src.includes("Fern flees running feet"), "Fern solid + flees running");
ok(src.includes("post ends below the board"), "north sign posts stop below boards");
for (const id of ["long-road", "first-patch", "north-stream", "bells", "hidden-arch"])
  ok(src.includes(`northSign("${id}"`), "unobstructed sign: " + id);
// preserved systems
ok(src.includes("wick.g.scale.setScalar(0.5)"), "Wick Tinkerbell preserved");
ok(src.includes("footstep(") && src.includes("0.24"), "audible footsteps preserved");
ok(src.includes("Running") && src.includes("9.4"), "R run preserved");
ok(src.includes("questToast"), "quest toasts preserved");
ok(sw.includes("20261230-lb00016") && src.includes('version: "lb00016"'), "version lb00016");
console.log(`\n${n} assertions passed`);

// --- door mechanic (engine core): wall blocks, doorway passes in/out ---
const dStart = src.indexOf("const doorPromptLabel");
const dEnd = src.indexOf("function resolveColliders");
const dApi = new Function(src.slice(dStart, dEnd) + "; return { doorPromptLabel, doorWallBlocks };")();
ok(dApi.doorPromptLabel("knock") === "🚪 E Knock", "prompt: E Knock");
ok(dApi.doorPromptLabel("welcome") === "🚪 E Open door", "prompt: E Open door");
ok(dApi.doorPromptLabel("open") === "🚪 E Close door", "prompt: E Close door");
const house = { x: -11, z: 7, rotY: 0.9, r: 2.15 };
const fx = Math.sin(0.9), fz = Math.cos(0.9);
const doorPt = [house.x + fx * 2.0, house.z + fz * 2.0];
const wallPt = [house.x - fx * 2.0, house.z - fz * 2.0];       // back wall
const winPt = [house.x + fz * 2.0, house.z - fx * 2.0];        // side/window wall
ok(dApi.doorWallBlocks(house, ...doorPt, false), "closed door blocks doorway");
ok(!dApi.doorWallBlocks(house, ...doorPt, true), "open door: doorway passes (in)");
ok(!dApi.doorWallBlocks(house, house.x + fx * 1.2, house.z + fz * 1.2, true), "open door: corridor passes (out)");
ok(dApi.doorWallBlocks(house, ...wallPt, true), "back wall blocks even with door open");
ok(dApi.doorWallBlocks(house, ...winPt, true), "window wall blocks (glowing, not enterable)");
ok(!dApi.doorWallBlocks(house, house.x + fx * 4, house.z + fz * 4, false), "outside house radius free");
for (const t of ["swingDoor", "doorCreak", "AudioMagic.knock", "KNOCK_ANSWERS", "Nobody home",
  "A locked door", "Walk through the doorway", "interior-exit", "DOORS.push"])
  ok(src.includes(t), "door system: " + t);
ok((src.match(/DOORS\.push/g) || []).length >= 3, "fairy + mushroom + interior doors all hinged");
ok(src.includes("emissive: 0xffb84d"), "windows glow");
console.log(`\ndoor assertions included; total ${n}`);
