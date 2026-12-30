// lb00018: enterable houses obvious — 6 welcome interiors (Marigold +
// village + Hollow), locked/nobody clearly marked, in/out asserted each.
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
const idx = readFileSync(new URL("../index.html", import.meta.url), "utf8");
let n = 0; const ok = (c, m) => { n++; if (!c) throw new Error("FAIL: " + m); console.log("ok", n, "-", m); };

const dStart = src.indexOf("const doorPromptLabel");
const dEnd = src.indexOf("function resolveColliders");
const api = new Function(src.slice(dStart, dEnd) +
  "; return { doorPromptLabel, doorWallBlocks, ENTERABLE_HOUSES, LOCKED_HOUSES, inAnyInterior };")();
const { doorPromptLabel, doorWallBlocks, ENTERABLE_HOUSES: E, LOCKED_HOUSES: L, inAnyInterior } = api;

// HOUSE_DEFS order: 0-3 village fairy, 4-8 mushroom Hollow, 9 fifth village
const HOUSES = [
  { x: -11, z: 7, rotY: 0.9, r: 2.15 }, { x: 11.5, z: 8, rotY: -0.85, r: 2.15 },
  { x: -14, z: -8, rotY: 1.25, r: 2.15 }, { x: 14, z: -10, rotY: -1.2, r: 2.15 },
  { x: 148, z: -80, rotY: 0.7, r: 2.5 }, { x: 166, z: -82, rotY: -0.5, r: 2.0 },
  { x: 170, z: -66, rotY: -1.1, r: 1.84 }, { x: 146, z: -60, rotY: 1.2, r: 1.9 },
  { x: 160, z: -88, rotY: 0.2, r: 1.7 }, { x: -19, z: 16, rotY: 1.9, r: 2.15 },
];
ok(Object.keys(E).length === 6, "six enterable houses");
ok(E[0].owner === "Elder Marigold", "Elder Marigold enterable");
ok([1, 2].every(i => E[i]), "several village houses enterable (Juniper, Sorrel)");
ok([4, 5, 6].every(i => E[i]), "several Hollow houses enterable (Bakery, Pella, Morel)");
ok(Object.keys(L).length === 4 && [3, 7, 8, 9].every(i => L[i] && !E[i]),
  "remaining houses clearly locked/nobody, none enterable");
ok(doorPromptLabel("locked").includes("locked"), "locked prompt says locked");
ok(doorPromptLabel("nobody").includes("nobody home"), "nobody prompt says nobody home");
ok(doorPromptLabel("welcome") === "🚪 E Open door", "welcome prompt: E Open door");

// every enterable house: closed blocks, open doorway passes in AND out,
// walls/windows always block
for (const k of Object.keys(E)) {
  const i = +k, h = HOUSES[i], fx = Math.sin(h.rotY), fz = Math.cos(h.rotY);
  const doorPt = [h.x + fx * (h.r - 0.15), h.z + fz * (h.r - 0.15)];
  ok(doorWallBlocks(h, ...doorPt, false), `${E[i].owner}: closed door blocks`);
  ok(!doorWallBlocks(h, ...doorPt, true), `${E[i].owner}: open doorway passes (in)`);
  ok(!doorWallBlocks(h, h.x + fx * 1.2, h.z + fz * 1.2, true), `${E[i].owner}: corridor passes (out)`);
  ok(doorWallBlocks(h, h.x - fx * (h.r - 0.15), h.z - fz * (h.r - 0.15), true),
    `${E[i].owner}: back wall blocks even open`);
  ok(doorWallBlocks(h, h.x + fz * (h.r - 0.15), h.z - fx * (h.r - 0.15), true),
    `${E[i].owner}: window wall blocks`);
  // interior pad: far, distinct, exit lands outside the house, inAnyInterior
  ok(Math.hypot(E[i].pad[0], E[i].pad[1]) > 300, `${E[i].owner}: interior pad far/occluded`);
  ok(inAnyInterior(E[i].pad[0], E[i].pad[1] + 4.2), `${E[i].owner}: spawn inside interior`);
  ok(!inAnyInterior(E[i].exit[0], E[i].exit[1]), `${E[i].owner}: exit lands back in the world`);
  ok(Math.hypot(E[i].exit[0] - h.x, E[i].exit[1] - h.z) > h.r,
    `${E[i].owner}: exit outside the walls, by the door`);
  ok(src.includes(E[i].chest + ": { gold:"), `${E[i].owner}: interior chest reward`);
}
const pads = Object.values(E).map(h => h.pad.join(","));
ok(new Set(pads).size === 6, "six distinct interior pads, no overlap");

// welcome dressing + clarity + prompts + Wick
for (const t of ["welcome mat", "doorLantern", "emissiveIntensity = welcome ? 1.7 : 0.18",
  "Wick pings welcome doors", "r: ENTERABLE_HOUSES[i] ? 5.2 : 4.2",
  "priority: ENTERABLE_HOUSES[i] ? 1.8 : 0", "(welcome!)",
  "Lit lantern + welcome mat means come in", "makeInteriorRoom",
  "[1, 2, 4, 5, 6].forEach(makeInteriorRoom)", "enterHouseInterior", "exitHouseInterior",
  "interior-exit-", "host-", "inAnyInterior(player.position.x, player.position.z)"])
  ok(src.includes(t), "feature: " + t);
ok(!src.includes("S.act2.m3 >= 2 &&\n          Math.hypot(player.position.x - mh.x"),
  "Marigold entry no longer gated behind M3");
ok(src.includes('ENTERABLE_HOUSES[i] ? "welcome"'), "welcome from the start, no quest gate");
for (const t of ["fireplace", "bookshelf", "makeTreasureChest(cx + 5.9"])
  ok(src.includes(t), "interior furnished: " + t);
ok(sw.includes("20261230-lb00018") && idx.includes("20261230-lb00018") &&
   src.includes('version: "lb00018"'), "version lb00018 everywhere");
console.log(`\n${n} assertions passed`);
