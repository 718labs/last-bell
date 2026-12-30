import fs from "node:fs"; import assert from "node:assert";
const src = fs.readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
let pass = 0; const ok = (c, m) => { assert(c, m); pass++; console.log("ok -", m); };
// lb00027 hotfix: lb00023 inline comments ("// young woman room: ..., pad:")
// commented out pad/exit/host/chest/theme for 11 houses; boot crashed in
// makeInteriorRoom -> sky-blue screen, nothing loads, every reload.
ok(!/\/\/[^\n]*room:[^\n]*pad:/.test(src), "no house fields hidden behind a comment");
const m = src.match(/const ENTERABLE_HOUSES = \{[\s\S]*?\n\};/);
ok(!!m, "ENTERABLE_HOUSES found");
const { ENTERABLE_HOUSES } = new Function(m[0] + "; return { ENTERABLE_HOUSES };")();
const entries = Object.entries(ENTERABLE_HOUSES);
ok(entries.length === 14, "14 enterable houses");
for (const [i, h] of entries) {
  ok(Array.isArray(h.pad) && h.pad.length === 2, `house ${i} ${h.owner} has pad`);
  ok(Array.isArray(h.exit) && h.exit.length === 2, `house ${i} ${h.owner} has exit`);
  ok(!!h.room && !!h.host && !!h.chest, `house ${i} ${h.owner} has room/host/chest`);
}
ok(new Set(entries.map(([, h]) => h.pad.join(","))).size === 14, "all interior pads distinct");
ok(!/refreshHUD\(\)/.test(src), "no refreshHUD typo (applySeason)");
ok(/version: "lb00027"/.test(src), "version lb00027");
console.log(`\nlb00027 harness: ${pass} passed`);
