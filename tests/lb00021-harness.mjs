// lb00021: Wick joins unconditionally, always follows, catch-up snap.
import { readFileSync } from "node:fs";
import vm from "node:vm";
const src = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
let pass=0, fail=0; const ok=(c,m)=>{c?pass++:(fail++,console.log("FAIL:",m))};
const seg = src.slice(src.indexOf("function wickAnchor"), src.indexOf("/* ---- end lb00010"));
const L = vm.runInNewContext(seg + ";({wickAnchor, wickFollowStep})");
// anchor beside-ahead, ~1.8u from player
const a = L.wickAnchor(0,0,Math.PI);
ok(Math.abs(Math.hypot(a.x,a.z)-1.79)<0.05, "anchor at shoulder distance");
// far/stuck/non-finite -> snap
ok(L.wickFollowStep({x:100,z:100},a,0.016).snapped, "far Wick catch-up snaps");
ok(L.wickFollowStep({x:NaN,z:0},a,0.016).snapped, "non-finite Wick snaps");
const interior = L.wickFollowStep({x:0,z:14}, L.wickAnchor(340,-336,Math.PI), 0.016);
ok(interior.snapped && Math.hypot(interior.x-340,interior.z+336)<2, "interior teleport: Wick arrives with her");
// chase outruns run speed 9.4: simulate girl running, Wick keeps up
let w={x:a.x,z:a.z}, px=0,pz=0,maxLag=0;
for(let i=0;i<600;i++){ pz-=9.4/60; const an=L.wickAnchor(px,pz,Math.PI);
  const s=L.wickFollowStep(w,an,1/60); w=s; maxLag=Math.max(maxLag,Math.hypot(w.x-an.x,w.z-an.z)); }
ok(maxLag<1.2, "running: Wick lag <1.2u, got "+maxLag.toFixed(2));
ok(Math.hypot(w.x-px,w.z-pz)<3, "running: Wick stays beside her");
// walking + turning
{const a0=L.wickAnchor(0,0,0); w={x:a0.x,z:a0.z};} px=0;pz=0;maxLag=0;
for(let i=0;i<600;i++){ const f=i/60; px+=Math.sin(f)*4.6/60; pz+=Math.cos(f)*4.6/60;
  const an=L.wickAnchor(px,pz,f); w=L.wickFollowStep(w,an,1/60);
  maxLag=Math.max(maxLag,Math.hypot(w.x-an.x,w.z-an.z)); }
ok(maxLag<1.2, "walking/turning lag <1.2u, got "+maxLag.toFixed(2));
// unconditional join, no decline
ok(src.includes("I'm going to follow you from now on and help you navigate and understand how everything works"), "unconditional follow line");
ok(!src.includes("if you'll have me") && !src.includes("Come with me, Wick"), "no decline/ask option");
ok(src.includes("placeWickAtShoulder(); setTimeout"), "snap on fountain join");
ok((src.match(/placeWickAtShoulder\(\)/g)||[]).length>=6, "snap on join/reload/interiors/exit");
ok(src.includes("wick.g.visible = S.act2.wickJoined && !openingActive"), "visible whenever joined");
ok(src.includes("o.frustumCulled = false"), "never frustum-culled");
ok(src.includes('version: "lb00021"'), "version lb00021");
console.log(`lb00021 harness: ${pass} passed, ${fail} failed`);
process.exit(fail?1:0);
