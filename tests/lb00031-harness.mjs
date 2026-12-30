import fs from "node:fs"; import assert from "node:assert";
const src=fs.readFileSync(new URL("../src/main.js",import.meta.url),"utf8");
let pass=0;const ok=(c,m)=>{assert(c,m);pass++;console.log("ok -",m);};
ok(/M12 · The Hidden Forest/.test(src),"m12 quest");
ok(/hiddenRuby/.test(src)&&/hiddenSapphire/.test(src),"ruby/sapphire chests");
ok(/fern-gap/.test(src)&&/glasses2 = true/.test(src),"Fern gap + glasses tier2");
ok(/const aurelia = null/.test(src),"Aurelia not built");
ok(/version: "lb00031"/.test(src),"version lb00031");
console.log(`\nlb00031 harness: ${pass} passed`);
