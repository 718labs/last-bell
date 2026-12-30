// lb00040 harness: Act V M25 rope + M26 ring the bell + festival.
import { readFileSync } from "node:fs";
const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
let pass = 0, fail = 0;
const ck = (n, c) => { if (c) pass++; else { fail++; console.log("FAIL", n); } };
ck("version", main.includes('version: "lb00040"'));
ck("act5 state+migration", main.includes("act5: { m25: 0") && main.includes("S.act5 = Object.assign"));
ck("quests m25 m26", main.includes('q("m25"') && main.includes('q("m26"'));
ck("bellamy gate hearts", main.includes("heartPlacesAwake") && main.includes('"m15","m16"'));
ck("rope from bram", main.includes('id: "bram-rope"') && main.includes("S.inventory.bellRope = 1"));
ck("hang rope", main.includes("S.act5.m25 = 2") && main.includes("The Keeper and the Rope"));
ck("ring bell", main.includes("S.act5.m26 = 2") && main.includes("festival.visible = true"));
ck("festival aurelia+ember", main.includes('id: "festival-aurelia"') && main.includes("festivalDancers"));
ck("objective act5", main.includes("Ring the Last Bell at the Bell Tower"));
console.log(`lb00040-harness: ${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
