// Boot test — run EVERY version before calling it live (lb00028 rule).
// Catches the lb00026 blue screen class: syntax, version drift, missing
// assets, house fields hidden behind comments.
import fs from "node:fs"; import assert from "node:assert";
import { execFileSync } from "node:child_process";
const root = new URL("../", import.meta.url);
const read = f => fs.readFileSync(new URL(f, root), "utf8");
let pass = 0; const ok = (c, m) => { assert(c, m); pass++; console.log("ok -", m); };
execFileSync(process.execPath, ["--check", new URL("src/main.js", root).pathname]);
ok(true, "src/main.js parses");
const main = read("src/main.js"), index = read("index.html"), sw = read("sw.js");
const ver = sw.match(/lb(\d{5})/)[0];
ok(index.includes(ver) && main.includes(`version: "${ver}"`), `version ${ver} consistent index/sw/main`);
for (const a of ["src/main.js","src/style.css","vendor/three.module.min.js",
  "vendor/terra/engine-state/index.js","manifest.webmanifest","icon-192.png"])
  ok(fs.existsSync(new URL(a, root)), `asset exists ${a}`);
ok(!/\/\/[^\n]*room:[^\n]*pad:/.test(main), "no house fields behind comments");
const m = main.match(/const ENTERABLE_HOUSES = \{[\s\S]*?\n\};/);
const { ENTERABLE_HOUSES } = new Function(m[0] + "; return { ENTERABLE_HOUSES };")();
for (const [i, h] of Object.entries(ENTERABLE_HOUSES))
  ok(h.pad && h.exit && h.room && h.host && h.chest, `house ${i} ${h.owner} complete`);
console.log(`\nboot-test ${ver}: ${pass} passed`);
