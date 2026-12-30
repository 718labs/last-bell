// lb00019 harness: majority-enterable houses, fish, windows, feet-on-mesh,
// owners, witch, signs, run button, map, barrier/collider audit.
import { readFileSync } from "node:fs";
import vm from "node:vm";
const src = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/style.css", import.meta.url), "utf8");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL:", m); } };

const seg = (a, b) => src.slice(src.indexOf(a), src.indexOf(b));
const code = `
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)); const lerp=(a,b,t)=>a+(b-a)*t;
${seg("const WORLD_BOUNDS", "/* ---- end lb00008 pure logic")}
${seg("const ENTERABLE_HOUSES", "function doorWallBlocks")}
${src.slice(src.indexOf("function doorWallBlocks"), src.indexOf("/* lb00007", src.indexOf("function doorWallBlocks")))}
;({ENTERABLE_HOUSES, LOCKED_HOUSES, meshGroundY, terrainHeightAt, fishStep,
   MAP_REGIONS, regionAt, doorWallBlocks, resolveColliders, inAnyInterior})`;
const L = vm.runInNewContext(code);

// every house enterable (11/11), refusal only tower/windmill (static below)
const idx = Object.keys(L.ENTERABLE_HOUSES).map(Number).sort((a, b) => a - b);
ok(idx.length === 11 && idx.every((v, i) => v === i), "11 houses enterable 0..10: " + idx);
ok(Object.keys(L.LOCKED_HOUSES).length === 0, "no locked houses");
const pads = new Set();
for (const i of idx) {
  const h = L.ENTERABLE_HOUSES[i];
  ok(!!h.owner && !!h.host && !!h.chest, `house ${i} owner/host/chest`);
  if (i > 0) ok(!!h.line && h.line.length > 40, `house ${i} story line`);
  pads.add(h.pad.join(","));
  ok(L.inAnyInterior(h.pad[0], h.pad[1]), `house ${i} interior pad recognized`);
}
ok(pads.size === 11, "11 distinct interior pads");
ok(L.ENTERABLE_HOUSES[9].owner.includes("Bramble"), "witch house index 9");
ok(L.ENTERABLE_HOUSES[7].owner === "Gilly" && L.ENTERABLE_HOUSES[8].owner === "Fenwick"
  && L.ENTERABLE_HOUSES[3].owner === "Tansy" && L.ENTERABLE_HOUSES[10].owner === "Briar", "new owners named");

// door in/out per house (synthetic geometry, same mechanic)
for (const i of idx) {
  const house = { x: 0, z: 0, r: 2.15, rotY: 0.7 };
  const fx = Math.sin(0.7), fz = Math.cos(0.7);
  ok(L.doorWallBlocks(house, fx * 1.5, fz * 1.5, false), `house ${i} closed door blocks`);
  ok(!L.doorWallBlocks(house, fx * 1.5, fz * 1.5, true), `house ${i} open doorway passes`);
  ok(L.doorWallBlocks(house, -fx * 1.5, -fz * 1.5, true), `house ${i} back wall blocks`);
}

// feet exactly on mesh: continuity along bank/slope paths, no float/drop
function maxStep(path) {
  let m = 0, prev = null;
  for (const [x, z] of path) { const y = L.meshGroundY(x, z); if (prev !== null) m = Math.max(m, Math.abs(y - prev)); prev = y; }
  return m;
}
const streamBank = []; for (let x = 68; x <= 112; x += 0.05) streamBank.push([x, -40]);
ok(maxStep(streamBank) < 0.04, "stream bank continuous, max step " + maxStep(streamBank).toFixed(3));
const lakeShore = []; for (let a = 0; a < Math.PI * 2; a += 0.004) lakeShore.push([192 + Math.cos(a) * 44, -128 + Math.sin(a) * 28]);
ok(maxStep(lakeShore) < 0.04, "lake shore continuous " + maxStep(lakeShore).toFixed(3));
const northBank = []; for (let z = -330; z >= -395; z -= 0.05) northBank.push([4, z]);
ok(maxStep(northBank) < 0.06, "north stream bank continuous " + maxStep(northBank).toFixed(3));
const hillPath = []; for (let x = -60; x <= 240; x += 0.1) hillPath.push([x, -160]);
ok(maxStep(hillPath) < 0.04, "hill path continuous " + maxStep(hillPath).toFixed(3));
// at a mesh grid vertex, feet = vertex height - 0.07 exactly
const step = 1250 / 235, vx = 35 - 625 + 150 * step, vz = -150 - 625 + 120 * step;
ok(Math.abs(L.meshGroundY(vx, vz) - (L.terrainHeightAt(vx, vz) - 0.07)) < 1e-9, "feet = mesh vertex exactly");
ok(L.meshGroundY(0, 0) === 0, "village disc feet at 0");
ok(src.includes("if (water.state === \"dry\") waterSinkY = targetY;"), "dry feet no lag");

// fish wander randomly, stay home
let seed = 42; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const f = { x: -16, z: -20, cx: -16, cz: -20, r: 3.6, heading: 0, speed: 1.2 };
const heads = new Set(); let maxD = 0;
for (let t = 0; t < 6000; t++) { L.fishStep(f, 1 / 30, rnd); heads.add(f.heading.toFixed(1)); maxD = Math.max(maxD, Math.hypot(f.x + 16, f.z + 20)); }
ok(heads.size > 40, "fish heading wanders randomly (" + heads.size + " headings)");
ok(maxD < 6.5, "fish stays in its water, maxD " + maxD.toFixed(2));

// map: regions, no spoiler
ok(L.MAP_REGIONS.length >= 12, "map regions");
ok(!L.MAP_REGIONS.some(r => /aurelia|hidden|grove/i.test(r.name)), "map no Aurelia spoiler");
ok(L.regionAt(0, 0).id === "village" && L.regionAt(-96, -150).id === "witchwood", "regionAt works");
ok(src.includes('if (k === "m") showMap();') && html.includes('id="mapBtn"'), "Map button + M key");
ok(src.includes("Fog hides where you have not visited"), "map fog");

// signs player language only
const signLines = src.split("\n").filter(l => /makeSignBoard\(|northSign\(|expanseSign\(/.test(l) && l.includes('"'));
ok(!signLines.some(l => /not yet|TODO|placeholder/i.test(l)), "no dev placeholders on signs");
ok(src.includes("The Hidden Forest — the road is listening"), "hidden forest sign in-world");
ok(src.includes("The Old Road — the forest is listening"), "old road sign in-world");

// barrier + collider audit
ok(!src.includes("addCollider(x, -91.5, 1.7);\n    }"), "rainbow hedge barrier colliders gone");
ok(src.includes("NO artificial barrier by the rainbow"), "barrier removed");
ok(src.includes("addCollider(x, z, 0.55 * s);\n    }\n    const sign"), "south pines solid where they stand");
ok(src.includes("addCollider(bx, bz, 1.55)"), "meadow hedges solid");
ok(src.includes("The road ends here for now"), "world edge Wick message");

// windows/door/garden audit + distinct architecture
ok(src.includes("houseGarden(wm, 3.1)"), "windmill garden");
ok(src.includes("houseGarden(tower, 4.1)"), "tower garden");
ok(src.includes("emissiveIntensity: 1.15"), "tower windows glow");
ok(src.includes('kind: "witch"') && src.includes("the lean: it is listening"), "witch crooked architecture");
ok(src.includes('"🏡 " + info.owner'), "owner sign by every door");
ok(src.includes("[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].forEach(makeInteriorRoom)"), "all interiors built");
ok(src.includes("window.__decorateHouseDoor(10)"), "fifth house decorated");

// witch shop + clue, fish talkables, rare refusals story-reasoned
ok(src.includes("Mother Bramble the Witch") && src.includes("Dewdrop Potion"), "witch potions shop");
ok(src.includes("ask who has not been visited longest"), "witch clue");
ok(src.includes("Goldie the Goldfish") && src.includes("Mina the Minnow"), "named talkable fish");
ok(src.includes("updateFish") && src.includes("tail.rotation.y"), "fish swim + tail wag");
ok(src.includes("Miller Wren") && src.includes("Silent Bell Tower"), "rare refusals story-reasoned");

// run button always visible
ok(html.includes('id="runBtn"') && css.includes("#runBtn{position:absolute"), "run button pinned visible");
ok(src.includes('if (k === "r" && !e.repeat) setRun(!running);'), "R key run");
ok(html.includes("lb00019"), "version lb00019 in index");

console.log(`lb00019 harness: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
