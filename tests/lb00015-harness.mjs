// lb00015: Wick Tinkerbell size, still unmissable; Aurelia absent; toast/Amy kept.
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
let n=0; const ok=(c,m)=>{n++; if(!c) throw new Error("FAIL: "+m); console.log("ok",n,"-",m);};
ok(src.includes("wick.g.scale.setScalar(0.5)"), "Wick ~1/3 heroine height");
ok(src.includes("SphereGeometry(1.7, 18, 12)"), "halo counter-scaled, still glowing");
ok(src.includes("label.scale.set(3.4, 1.27, 1)"), "Wick label readable");
ok(src.includes("lamp.scale.setScalar(1.7)"), "lantern visible");
ok(src.includes("sparkleBurst(wick.g.position.x"), "light trail kept");
ok(!src.includes("makeAurelia") && src.includes("const aurelia = null;"), "Aurelia still absent");
ok(html.includes('placeholder="Amy" value="Amy"'), "Amy default kept");
ok(sw.includes("20261230-lb00015"), "version lb00015");
console.log(`\n${n} assertions passed`);
