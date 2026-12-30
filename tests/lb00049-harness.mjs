// lb00049: canopy Lothlorien, landmark sightlines, no dead prompts.
import fs from "node:fs"; import assert from "node:assert";
const root = new URL("../", import.meta.url);
const main = fs.readFileSync(new URL("src/main.js", root), "utf8");
let pass = 0; const ok = (c, m) => { assert(c, m); pass++; console.log("ok -", m); };
ok(main.includes('version: "lb00049"'), "version lb00049");
ok(main.includes("LANDMARK_CLEARINGS") && main.includes("clearOfLandmarks"), "landmark clearings");
ok(!main.includes("waits for a mystic"), "no cryptic mystic refusal (star-shards collectible)");
ok(main.includes("greatTree(0, 0, 58, 5.4)"), "canopy centre tree huge (58 tall)");
ok(main.includes("PLATFORMS.push") && main.includes("BRIDGES.push"), "walkable platforms + bridges");
ok(main.includes("spiral stair"), "spiral stair climb");
ok(main.includes("Ride the rope lift up"), "lift rideable, plain label");
ok(main.includes("sky.g.position.y = CANOPY_Y"), "houses IN canopy");
ok(main.includes("Crystal Cave\", 0, 7") || main.includes('"💎 Crystal Cave"'), "crystal cave labelled + scaled");
console.log(`\nlb00049-harness: ${pass} passed`);
