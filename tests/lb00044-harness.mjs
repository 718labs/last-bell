// lb00044 harness: side quests S17-S32 (all 32 graph side quests).
import { readFileSync } from "node:fs";
const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
let pass=0,fail=0; const ck=(n,c)=>{if(c)pass++;else{fail++;console.log("FAIL",n);}};
ck("version", main.includes('version: "lb00044"'));
for (let i=1;i<=32;i++) ck("s"+i, main.includes(`id:"s${i}"`));
ck("bellamy dusting", main.includes("Keeper Bellamy's Dusting"));
ck("creation quests", main.includes("First Flower") && main.includes("First Creature") && main.includes("A Garden of Her Own"));
console.log(`lb00044-harness: ${pass}/${pass+fail} passed`); process.exit(fail?1:0);
