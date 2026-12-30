// lb00043 harness: side quest engine S1-S16.
import { readFileSync } from "node:fs";
const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
let pass=0,fail=0; const ck=(n,c)=>{if(c)pass++;else{fail++;console.log("FAIL",n);}};
ck("version", main.includes('version: "lb00043"'));
for (let i=1;i<=16;i++) ck("s"+i, main.includes(`id:"s${i}"`));
ck("engine", main.includes("sideState") && main.includes("questToast(\"complete\""));
ck("journal lists sides", main.includes("SIDE_DEFS.map"));
ck("hazel chest", main.includes("hazel-chest"));
console.log(`lb00043-harness: ${pass}/${pass+fail} passed`); process.exit(fail?1:0);
