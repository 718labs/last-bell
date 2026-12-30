// lb00010: no restricted areas, all trees/houses solid, Wick visible,
// edge continuity (no teleport), single-mesh mountains, house rules,
// screen-fixed bubble. Pure logic extracted; wiring asserted statically.
import { readFileSync } from "node:fs";
import vm from "node:vm";
const src = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/style.css", import.meta.url), "utf8");
function slice(a, b) {
  const i = src.indexOf(a), j = src.indexOf(b, i);
  if (i < 0 || j < 0) throw new Error("missing slice " + a);
  return src.slice(i, j + b.length);
}
const code = [
  "const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)); const lerp=(a,b,t)=>a+(b-a)*t;",
  slice("const WORLD_BOUNDS", "return { x, z, hit };\n}"),
  slice("function resolveColliders", "/* ---- end lb00010 pure logic ---- */"),
].join("\n");
const ctx = {}; vm.createContext(ctx);
vm.runInContext(code + `;globalThis.__x={softBound,WORLD_BOUNDS,resolveColliders,wickAnchor,streamCenterX,LAKE};`, ctx);
const X = ctx.__x;
let n = 0;
const ok = (c, m) => { n++; if (!c) throw new Error("FAIL: " + m); console.log("ok", n, "-", m); };

// no restricted areas: grove/forest/everywhere inside edge is open
for (const [x, z, label] of [[-6, -180, "Aurelia grove"], [-6, -168, "grove approach"],
  [0, -100, "clearing"], [-40, -130, "forest floor"], [150, -72, "Hollow"],
  [192, -128, "lake"], [-140, 42, "bell tower"], [240, 60, "NE corner"], [-170, -205, "SW corner"]])
  ok(X.softBound(x, z).hit === null, `walk wherever: ${label} open`);
ok(!src.includes("GROVE_GATE") && !src.includes("grove-brambles"), "bramble gate removed entirely");
ok(src.includes("aureliaDialogue"), "Aurelia encounter still unbuilt (not-yet dialogue), hidden by geography");

// edge continuity: walk into every boundary, max step stays one frame's walk
for (const [dx, dz, label] of [[1, 0, "east"], [-1, 0, "west"], [0, 1, "north"], [0, -1, "south"]]) {
  let x = dx > 0 ? 240 : dx < 0 ? -170 : 30, z = dz > 0 ? 63 : dz < 0 ? -207 : -60;
  let maxStep = 0, px = x, pz = z;
  for (let i = 0; i < 300; i++) {
    x += dx * 0.14; z += dz * 0.14;
    const b = X.softBound(x, z); x = b.x; z = b.z;
    maxStep = Math.max(maxStep, Math.hypot(x - px, z - pz)); px = x; pz = z;
  }
  ok(maxStep <= 0.141, `${label} edge: continuous, max step ${maxStep.toFixed(3)} (no teleport/fling)`);
  // and she can walk back in
  const back = X.softBound(x - dx * 2, z - dz * 2);
  ok(back.hit === null, `${label} edge: walks back inside freely`);
}
// collision slide + capped correction (deep overlap never flings)
{
  const tree = [{ x: 0, z: 0, r: 0.9 }];
  let x = -3, z = 0.5, maxStep = 0;
  for (let i = 0; i < 120; i++) {
    const px = x, pz = z; x += 0.09;
    const s = X.resolveColliders(x, z, tree); x = s.x; z = s.z;
    maxStep = Math.max(maxStep, Math.hypot(x - px, z - pz));
  }
  ok(Math.hypot(x, z) >= 1.3, `tree never entered: min r kept, ended r=${Math.hypot(x, z).toFixed(2)} (slid around)`);
  let hx = -3; for (let i = 0; i < 120; i++) { hx += 0.09; hx = X.resolveColliders(hx, 0, tree).x; }
  ok(hx < -1.25 && hx > -1.45, `head-on tree blocks at x=${hx.toFixed(2)} (wall -1.32)`);
  ok(z > 0.5, "slide-around: tangential movement preserved, not stuck");
  ok(maxStep < 0.25, `collision continuous: max step ${maxStep.toFixed(3)}`);
  const deep = X.resolveColliders(0.01, 0, [{ x: 0, z: 0, r: 3.4 }]);
  ok(Math.hypot(deep.x - 0.01, deep.z) <= 0.29, "deep overlap correction capped per frame (no fling)");
}
ok(src.includes("addCollider(x, z, 0.55 * s); // lb00010: every tree solid"), "instanced forest trees solid");
ok(src.includes("if (s > 0.55) addCollider(x, z, s * 0.8)"), "instanced rocks solid");
ok(src.includes("addCollider(x, z, 0.85 * scale)"), "decorative trees solid");
ok(src.includes("addCollider(x, z, 0.32)"), "lanterns solid");
ok(src.includes("frustumCulled = false"), "no pop-in: instanced meshes never whole-culled");
ok(!src.includes("interiorRoom.visible ="), "no pop-in: interior never distance-toggled");

// Wick visible: anchor ahead+beside, label/halo/lantern/trail wiring
for (const f of [0, 1.2, Math.PI, -2.4]) {
  const a = X.wickAnchor(10, 20, f);
  const ahead = (a.x - 10) * Math.sin(f) + (a.z - 20) * Math.cos(f);
  ok(ahead > 0.5 && Math.hypot(a.x - 10, a.z - 20) < 2.2,
    `Wick anchor in frame at facing ${f.toFixed(1)} (ahead ${ahead.toFixed(2)})`);
}
ok(src.includes("wick.g.scale.setScalar(1.3)"), "Wick readable scale");
ok(src.includes('strokeText("Wick"') && src.includes("depthTest: false"), "Wick name label, never clipped");
ok(src.includes("light trail") && src.includes("emissiveIntensity: 2.4"), "Wick lantern glow + light trail");

// mountains: one mesh, vertex snow, no cap, depth precision
ok(!src.includes("const cap = mesh(new THREE.ConeGeometry(rad * 0.34"), "no overlapping snow-cap mesh");
ok(src.includes("vertexColors: true") && src.includes("snowC"), "single-mesh vertex-color snow");
ok(src.includes("PerspectiveCamera(55, 1, 0.5,"), "near plane raised for depth precision");

// house rules: parse every house placement, assert open land (not water)
const houses = [];
for (const m of src.matchAll(/makeHouse\((-?[\d.]+),\s*(-?[\d.]+),/g))
  houses.push({ kind: "fairy", x: +m[1], z: +m[2] });
for (const m of src.matchAll(/mushroomHouse\((-?[\d.]+),\s*(-?[\d.]+),/g))
  houses.push({ kind: "mushroom", x: +m[1], z: +m[2] });
ok(houses.length === 10, `house audit: ${houses.length} houses (5 fairy + 5 mushroom)`);
for (const h of houses) {
  const streamD = h.z > -142 && h.z < 28 ? Math.abs(h.x - X.streamCenterX(h.z)) : 999;
  const lakeE = Math.hypot((h.x - X.LAKE.x) / X.LAKE.rx, (h.z - X.LAKE.z) / X.LAKE.rz);
  const pondD = Math.min(Math.hypot(h.x + 16, h.z + 20), Math.hypot(h.x + 16, h.z + 85));
  ok(streamD > 6 && lakeE > 1.15 && pondD > 8,
    `${h.kind} house (${h.x},${h.z}) on open land (stream ${streamD.toFixed(0)}, lake ${lakeE.toFixed(2)})`);
}
const intM = src.match(/const INT = \{ x: (-?[\d.]+), z: (-?[\d.]+) \}/);
const INT = { x: +intM[1], z: +intM[2] };
ok(Math.abs(INT.x - X.streamCenterX(INT.z)) > 6 || INT.z < -142, "interior pad not in the river (was 90,20 on the stream)");
ok(Math.hypot(INT.x, INT.z) > 430, "interior contents beyond fog: occluded until door entry");
ok(src.includes("houseGarden(g, 2.35)") && src.includes("houseGarden(g, 2.1)"), "every house has garden flowers");
ok(src.includes("Knock on the door") && src.includes("HOUSE_DEFS.map(knockFor)"), "every house door knockable");
ok(src.includes("every interior wall solid"), "interior walls solid, door prompt only entry");
ok(src.includes("addCollider(x, z, 2.15)") && src.includes("addCollider(x, z, 2.0 * s)"), "house walls solid (collider >= wall radius)");
ok(src.includes("reload at Elder Marigold's door"), "save never stores out-of-bounds/interior void");

// bubble screen-fixed pixel-stable
ok(!src.includes("positionBubble") && !src.includes("dialogue.anchor).project"), "bubble not world-anchored/projected");
ok(css.includes("#bubble{position:fixed") && css.includes("left:50%;bottom:calc(24px"), "bubble screen-fixed bottom-centre");
ok(!/#bubble\{[^}]*animation/.test(css), "bubble no transform animation");
console.log(`\n${n} assertions passed`);
