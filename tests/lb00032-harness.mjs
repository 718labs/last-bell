// lb00032 M13 Aurelia harness: gate, grove, dialogue choices, Wick waits,
// transformation/Mend, quest/objective, save persistence fields.
import fs from "node:fs"; import assert from "node:assert";
const src = fs.readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
let pass = 0; const ok = (c, m) => { assert(c, m); pass++; console.log("ok -", m); };
// pure helpers extracted and exercised
const grab = (re) => { const m = src.match(re); assert(m, re); return m[0]; };
const pure = [
  grab(/const GROVE = \{[^}]+\};/),
  grab(/const groveUnlocked = [^;]+;/),
  grab(/const inGrove = [^;]+;/),
  grab(/const wickWaitsAtGap = [\s\S]*?inGrove\(x, z\);/),
].join("\n");
const { GROVE, groveUnlocked, inGrove, wickWaitsAtGap } =
  new Function(pure + "; return { GROVE, groveUnlocked, inGrove, wickWaitsAtGap };")();
const pre = { act3: { m12: 0, m13: 0 } }, post = { act3: { m12: 2, m13: 0 } },
  done = { act3: { m12: 2, m13: 2 } };
ok(!groveUnlocked(pre) && groveUnlocked(post), "grove locked before M12, open after");
ok(inGrove(GROVE.x, GROVE.z) && !inGrove(GROVE.gapX, GROVE.gapZ), "grove zone excludes Fern gap");
ok(wickWaitsAtGap(post, GROVE.x, GROVE.z), "Wick waits at gap during M13 entry");
ok(!wickWaitsAtGap(done, GROVE.x, GROVE.z), "Wick rejoins after bracelet (m13 done)");
ok(!wickWaitsAtGap(post, GROVE.gapX, GROVE.gapZ), "Wick follows at the gap itself");
ok(/groveGroup\.visible = open/.test(src), "grove/Aurelia not rendered before M12");
ok(/when: \(\) => groveUnlocked\(S\)/.test(src), "Aurelia interactable gated by M12");
ok(/gateTrunks/.test(src) && /lean aside/.test(src), "solid leaning trunks block gap, lean aside after M12");
ok(/koi/.test(src) && /crystalCols/.test(src) && /rainbow over the pond/.test(src), "koi pond, crystals, rainbow");
ok(/spiralled glowing horn/.test(src) && /TubeGeometry\(new THREE\.CatmullRomCurve3\(pts\)/.test(src), "spiralled horn helix");
ok(/curved neck: joined spheres/.test(src) && /pastel mane/.test(src) && /flowing pastel tail/.test(src), "curved neck, pastel mane/tail");
ok(/breathing, ear twitch, head bow/.test(src) && /A\.bowT/.test(src), "breathing/ear twitch/head bow animation");
ok(src.includes('"I promise to listen 💛"') && src.includes('"Will it fix everything?"'), "both required choices present");
ok(src.includes("One at a time, brave reader. That is how listening works."), "exact honest answer line");
ok(/stayed away too long too/.test(src) && /my part/.test(src), "truth includes her part");
ok(/S\.act3\.m13 = 2/.test(src) && /mendUnlocked = true/.test(src) && /setMysticClothes\(\)/.test(src), "bracelet + Mend + transformation on grant");
ok(/cape\.visible = girl\.circlet\.visible = girl\.bracelet\.visible = true/.test(src), "cape/circlet/bracelet visible");
ok(src.includes("Half Light, Entirely Kind") && src.includes("Even the First Listener stopped listening"), "Story Page (bible text)");
ok(/questToast\("complete", "M13 · Aurelia"/.test(src), "M13 quest toast");
ok(/M13 · Aurelia/.test(src) && /Through Fern's gap, alone/.test(src), "M13 quest + objective");
ok(/m13: 0/.test(src) && /refreshGroveGate\(\); \/\/ lb00032/.test(src), "save field + slot-switch re-gate");
ok(/placeWickAtShoulder\(\); \/\/ Wick waited with Fern/.test(src), "Wick rejoins at grant");
ok(/version: "lb00032"/.test(src), "version lb00032");
console.log(`\nlb00032 harness: ${pass} passed`);
