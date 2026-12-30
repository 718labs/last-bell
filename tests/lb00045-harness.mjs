// lb00045 harness: freeform creation system (flowers + creatures).
import fs from "node:fs"; import assert from "node:assert";
const src = fs.readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
const index = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
let pass = 0; const ok = (c, m) => { assert(c, m); pass++; console.log("ok -", m); };
ok(/version: "lb00045"/.test(src), "version lb00045");
ok(index.includes('id="createBtn"'), "HUD Create button");
for (const fn of ["openCreator", "createFromDraft", "makeCreatedFlower", "makeCreatedCreature",
  "creationDialogue", "restoreCreations", "updateCreations", "bookOfCreationsHtml",
  "creationQuestHooks", "creationSpot", "drawCreationPreview"])
  ok(src.includes("function " + fn), fn + " defined");
ok(src.includes('if (k === "c"'), "C key opens creator");
ok(src.includes("creations: []"), "fresh state has creations");
ok(src.includes("legacy Seedling flowers become named creations"), "legacy planted migration");
ok(src.includes('def.id === "s30" || def.id === "s31" || def.id === "s32"'),
  "S30-S32 complete through real creations");
ok(!src.includes("A tiny sprout friend pops up"), "scripted Kindling toast gone");
ok(src.includes("Book of Creations"), "journal Book of Creations");
// Evaluate the pure part/draft logic in isolation.
const start = src.indexOf("const CREATION_COLORS");
const end = src.indexOf("const creationFlowers");
const S = { creations: [] };
const api = new Function("S", src.slice(start, end) +
  "; return { CREATION_COLORS, FLOWER_PARTS, CREATURE_PARTS, defaultCreationDraft, randomCreationDraft };")(S);
const combos = parts => Object.values(parts).reduce((a, o) => a * o.length, 1);
ok(combos(api.FLOWER_PARTS) * 144 >= 10000, "flower combos >= 10k with colors: " + combos(api.FLOWER_PARTS) * 144);
ok(combos(api.CREATURE_PARTS) * 144 >= 10000, "creature combos >= 10k with colors: " + combos(api.CREATURE_PARTS) * 144);
for (let i = 0; i < 200; i++) for (const kind of ["flower", "creature"]) {
  const d = api.randomCreationDraft(kind);
  const parts = kind === "flower" ? api.FLOWER_PARTS : api.CREATURE_PARTS;
  for (const [k, opts] of Object.entries(parts))
    assert(opts.some(o => o[0] === d[k]), `${kind}.${k}=${d[k]} valid`);
  assert(api.CREATION_COLORS.some(c => c[0] === d.color), "color valid");
  assert(d.name.length > 0, "random name");
}
ok(true, "400 random drafts all valid parts/colors/names");
// gardenBest counting (S32: 10 in one region)
const gbStart = src.indexOf("function gardenBest()");
const gbEnd = src.indexOf("/* Where may she create?");
const S2 = { creations: [
  ...Array.from({ length: 7 }, () => ({ kind: "flower", region: "Rainbow Meadows" })),
  ...Array.from({ length: 3 }, () => ({ kind: "flower", region: "Lantern Village" })),
  { kind: "creature", region: "Rainbow Meadows" }] };
const creationFlowers = () => S2.creations.filter(c => c.kind === "flower");
const gardenBest = new Function("creationFlowers", src.slice(gbStart, gbEnd) + "; return gardenBest;")(creationFlowers);
const best = gardenBest();
ok(best.region === "Rainbow Meadows" && best.count === 7, "gardenBest counts per region, creatures excluded");
console.log(`\nlb00045 harness: ${pass} passed`);
