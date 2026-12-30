// lb00039 harness: M23 Great Lantern + M24 Birds Tune.
import { readFileSync } from "node:fs";
const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
let pass = 0, fail = 0;
const ck = (n, c) => { if (c) pass++; else { fail++; console.log("FAIL", n); } };
ck("version", main.includes('version: "lb00039"'));
ck("state", main.includes("m23: 0, greatLantern: false, m24: 0, birdsTune: false"));
ck("great lantern mend", main.includes("Full Brightness") && main.includes("S.act4.greatLantern = true"));
ck("requires hearth+fountain", main.includes("S.act4.m16 >= 2 && S.fountainRepaired"));
ck("maestro", main.includes("Maestro the Songbird") && main.includes("Each Region Kept a Part"));
ck("birds require crystal+canopy", main.includes("S.act4.m19 >= 2 && S.act4.m22 >= 2"));
ck("choir notes", main.includes("northRefs.maestro") && main.includes("notes.forEach"));
ck("restore", main.includes("applyAct4Visuals6();"));
ck("act4 complete objective", main.includes("Act IV complete. The Silent Bell Tower waits"));
console.log(`lb00039-harness: ${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
