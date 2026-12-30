// lb00047: expanseSign ReferenceError (Akito Safari diagnostic) + siblings.
import fs from "node:fs"; import assert from "node:assert";
const src = fs.readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
let pass = 0; const ok = (c, m) => { assert(c, m); pass++; console.log("ok -", m); };
ok(/^const expanseSign = /m.test(src), "expanseSign defined at top level");
ok((src.match(/const expanseSign =/g) || []).length === 1, "exactly one expanseSign definition");
for (const id of ["crystal-path","frost-path","shell-path","leaf-path"])
  ok(src.includes(`expanseSign("${id}"`), `region sign call kept: ${id}`);
ok(/function aureliaClueDone\(/.test(src), "aureliaClueDone defined");
ok(/function saveSoon\(/.test(src), "saveSoon defined");
ok(/const padNow = interiorPadAt\(player\.position\.x, player\.position\.z\); \/\/ lb00047/.test(src),
  "padNow defined in swapIntoWorld");
ok(!/board\.position\.set\([^)]*\) \/\/[^\n]*g\.add\(board\)/.test(src),
  "no board-add hidden behind a comment");
ok(src.includes('version: "lb00047"'), "version lb00047");
console.log(`\nlb00047 harness: ${pass} passed`);
