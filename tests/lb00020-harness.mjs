// lb00020: multiple quests active, journal lists all, pin/switch, side never blocks main.
import { readFileSync } from "node:fs";
import vm from "node:vm";
const src = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
let pass=0, fail=0; const ok=(c,m)=>{c?pass++:(fail++,console.log("FAIL:",m))};
const seg = src.slice(src.indexOf("function questStates"), src.indexOf("const activeQuests"));
const L = vm.runInNewContext(seg + ";({questStates})");
const base = () => ({questStep:4, act2:{m3:2,houses:[1,2,3,4,5],m4:2,m5:0,m6:0,m7:0},
  act3:{m8:0,m9:0,m10:0}, side:{houses:[0,1],witch:false,fish:{goldie:true}}});
let qs = L.questStates(base());
ok(qs.length===12, "journal lists all 12 quests");
const act = qs.filter(q=>q.state==="active").map(q=>q.id);
ok(act.includes("m5")&&act.includes("m6"), "m5+m6 active simultaneously: "+act);
ok(act.includes("side-houses")&&act.includes("side-witch")&&act.includes("side-fish"), "3 side quests active alongside main");
ok(qs.find(q=>q.id==="m7").state==="locked", "m7 locked until glint reported");
let S=base(); S.side.houses=[0,1,2,3,4,5,6,7,8,9,10]; S.side.witch=true; S.side.fish.mina=true;
qs=L.questStates(S);
ok(qs.filter(q=>q.side).every(q=>q.state==="done"), "side quests completable");
ok(qs.find(q=>q.id==="m5").state==="active", "side completion never blocks/changes main");
S=base(); S.act2.m5=5; S.act2.m6=3;
ok(L.questStates(S).find(q=>q.id==="m7").state==="active", "m7 unlocks after m6");
ok(src.includes("S.pinnedQuest")&&src.includes("pin-btn")&&src.includes("📌 Objective pinned"), "pin/switch objective wired");
ok(src.includes("noteHouseVisit")&&src.includes("noteFishTalk")&&src.includes("S.side.witch = true"), "side tracking hooks");
ok(src.includes("Side quests never block"), "help/journal wording");
console.log(`lb00020 harness: ${pass} passed, ${fail} failed`);
process.exit(fail?1:0);
