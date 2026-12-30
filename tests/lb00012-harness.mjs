// lb00012: name prompt default is Amy, never Alyssa.
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
let n = 0;
const ok = (c, m) => { n++; if (!c) throw new Error("FAIL: " + m); console.log("ok", n, "-", m); };
ok(html.includes('placeholder="Amy" value="Amy"'), "name input defaults/suggests Amy");
ok(!/nameInput[^>]*Alyssa/.test(html), "name input never defaults to Alyssa");
ok(src.includes('if (hadSave && S.name) $("nameInput").value = S.name;'), "saved name wins over Amy default");
ok(src.includes('$("nameInput").placeholder = "Amy";'), "empty-name placeholder suggests Amy");
ok(sw.includes("20261230-lb00012"), "sw bumped lb00012");
ok(html.includes("20261230-lb00012"), "asset versions lb00012");
console.log(`\n${n} assertions passed`);
