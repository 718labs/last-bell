// lb00022: M11 expanse/Silverhoof/rune3 + Lantern Village cottages.
import { readFileSync } from "node:fs";
import vm from "node:vm";
const src = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
let pass=0, fail=0; const ok=(c,m)=>{c?pass++:(fail++,console.log("FAIL:",m))};
// pure logic: terrain/water/quests/bounds
const seg = src.slice(src.indexOf("const WORLD_BOUNDS"), src.indexOf("function slopeSpeedFactor"));
const seg2 = src.slice(src.indexOf("const WATER_BODIES"), src.indexOf("// Sign text layout"));
const seg3 = src.slice(src.indexOf("function questStates"), src.indexOf("const activeQuests"));
const L = vm.runInNewContext(
  "const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)); const lerp=(a,b,t)=>a+(b-a)*t;\n"
  + seg + seg2 + seg3
  + ";({WORLD_BOUNDS,NORTH,terrainHeightAt,waterAt,questStates,silverStreamZ,act3Stage})");
ok(L.WORLD_BOUNDS.minZ <= -760, "world expanded beyond arch");
ok(L.act3Stage({m8:2,m9:2,m10:2,m11:1})==="m11", "stage m11");
const w = L.waterAt(-4, L.silverStreamZ(-4), true);
ok(w.state!=="dry", "silver stream is water: "+w.state);
ok(L.waterAt(34,-664,true).state==="dry", "Silverhoof Hollow dry land");
ok(isFinite(L.terrainHeightAt(64,-716)) && isFinite(L.terrainHeightAt(34,-664)), "terrain finite at hollow/rune3");
const base = {questStep:4, act2:{m3:2,houses:[1,2,3,4,5],m4:2,m5:5,m6:3,m7:2},
  act3:{m8:2,m9:2,m10:2,m11:1,prints:7}, side:{houses:[0,1],witch:false,fish:{}}};
let qs = L.questStates(base);
ok(qs.length===13, "journal lists 13 quests");
ok(qs.find(q=>q.id==="m11").state==="active", "m11 active after m10");
ok(qs.find(q=>q.id==="m11").objective.includes("7 prints"), "prints counted in objective");
base.act3.m11=2; qs=L.questStates(base);
ok(qs.find(q=>q.id==="m11").state==="done", "m11 completable");
ok(qs.find(q=>q.id==="side-houses").objective.includes("/14"), "14 houses side quest");
// world content wiring
for (const t of ["Silverhoof Hollow","Sable the Tracker","Grandmother Vetch","Nettle the Young Tracker",
  "rune-stone 3","silver hoofprints","HOOFPRINTS","root-burrow","The Silver Stream","The Third Stone",
  "glasses hold them steady","I'm going to follow you from now on"])
  ok(src.includes(t), "contains: "+t);
ok((src.match(/burrow\(/g)||[]).length>=3, "3 burrow houses built");
ok(src.includes("11: { owner:")&&src.includes("12: { owner:")&&src.includes("13: { owner:"), "owners 11-13");
ok(src.includes("[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].forEach(makeInteriorRoom)"), "interiors 11-13");
ok(!/aurelia\s*=\s*make|makeAurelia|groveFound\s*=\s*true/.test(src), "Aurelia not built/reachable");
// cottages
for (const t of ["Lantern Village cottages","pitched roof","chimney with curling smoke","cobbled plaza",
  "Mushroom houses live in","facing the fountain"])
  ok(src.includes(t), "cottage: "+t);
ok(src.includes('kind: "cottage"') && src.includes("r: 3.0"), "cottages bigger (r 3.0)");
ok((src.match(/makeHouse\(/g)||[]).length===6, "5 village cottages + definition");
ok(src.includes('version: "lb00022"'), "version lb00022");
console.log(`lb00022 harness: ${pass} passed, ${fail} failed`);
process.exit(fail?1:0);
