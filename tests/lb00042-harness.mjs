// lb00042 harness: earned big house + interiors 14-21 fix.
import { readFileSync } from "node:fs";
const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
let pass=0,fail=0; const ck=(n,c)=>{if(c)pass++;else{fail++;console.log("FAIL",n);}};
ck("version", main.includes('version: "lb00042"'));
ck("interiors 14-21 built", main.includes("17, 18, 19, 20, 21].forEach(makeInteriorRoom)"));
ck("hosts 14-21", main.includes("13, 14, 15, 16, 17, 18, 19, 20, 21].map"));
ck("house quest", main.includes('q("house"') && main.includes("Widow Hazel"));
ck("earn steps", main.includes("hazel-garden") && main.includes("hq.owned = true"));
ck("big interior", main.includes("bedroom loft") && main.includes("BIG_HOUSE_PAD"));
ck("door in/out", main.includes("big-house-door") && main.includes("big-house-exit"));
ck("camera bounds big", main.includes("pad[0] > 1300"));
console.log(`lb00042-harness: ${pass}/${pass+fail} passed`); process.exit(fail?1:0);
