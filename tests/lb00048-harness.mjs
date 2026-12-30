// lb00048: terrain map / building audit / natural edge / blue ground / forest paths.
// Executed assertions live in boot-test.mjs (real build); this file guards source rules.
import fs from "node:fs"; import assert from "node:assert";
const root = new URL("../", import.meta.url);
const main = fs.readFileSync(new URL("src/main.js", root), "utf8");
const spec = fs.readFileSync(new URL("SPEC.md", root), "utf8");
let pass = 0; const ok = (c, m) => { assert(c, m); pass++; console.log("ok -", m); };

ok(main.includes('version: "lb00048"'), "version lb00048");
const showMap = main.slice(main.indexOf("function showMap()"), main.indexOf('$("mapBtn")'));
ok(!showMap.includes('"?"') && !showMap.includes("ellipse(X(r.x)"), "map: no white circles / question marks");
ok(showMap.includes("renderMapTerrain") && main.includes("mapTerrainColor"), "map renders terrain from world data");
ok(showMap.includes("pointermove") && showMap.includes("wheel") && showMap.includes("pinchD"), "map pan + wheel + pinch zoom");
ok(showMap.includes("ENTERABLE_HOUSES[i].owner"), "map labels house owners");
ok(main.includes("userData.ground = true") && main.includes("o.userData.ground || o.userData.noCull"), "ground tagged + never distance-culled (blue ground)");
ok(main.includes("north terrain apron"), "north terrain apron covers Hidden Forest to rim");
ok(main.includes("__edgeVisuals") && main.includes('edgeKindAt(player.position.x'), "natural edge visuals + Wick edge line");
ok(main.includes("BUILDING_AUDIT") && main.includes("registerBuilding"), "building audit registry");
ok(main.includes("managedInterior") && main.includes("ir.room.visible = inside"), "interior pads render only from inside");
ok(main.includes("distToRoutes") && main.includes("clearOfRoutes(x, z, 10)"), "segment route clearance, hidden path corridor");
ok(main.includes("clue markers alternating sides"), "hidden-forest clue markers along winding path");
ok(main.includes("maxCorrection = 0.32"), "collider sliding strengthened");
ok(spec.includes("Terra Engine core") && spec.includes("terrain map"), "SPEC: terrain map is Terra core");
ok(!main.includes("Clearing of Bells — listen"), "signs plain player language (no '— listen')");
ok(main.includes("talk to the wind chimes"), "bells sign says what to do");
ok(main.includes("objectiveTarget") && main.includes("updateCompass"), "objective compass + target");
ok(main.includes("makeNameLabel"), "pickup/creature name labels");
console.log(`\nlb00048-harness: ${pass} passed`);
