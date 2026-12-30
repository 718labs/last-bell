import fs from "node:fs"; import assert from "node:assert";
const src = fs.readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
let pass = 0; const ok = (c, m) => { assert(c, m); pass++; console.log("ok -", m); };
const m = src.match(/function resolveCameraBoom[\s\S]*?\n\}/);
ok(!!m, "resolveCameraBoom found");
const resolveCameraBoom = new Function(m[0] + "; return resolveCameraBoom;")();
const pad = [340, -340];
// inside: every direction, camera stays in room bounds
for (let a = 0; a < Math.PI * 2; a += 0.1) {
  const c = resolveCameraBoom(340, -340, 340 + Math.sin(a) * 10.5, -340 + Math.cos(a) * 10.5, pad, []);
  assert(c.x >= 333.2 - 0.01 && c.x <= 346.8 + 0.01 && c.z >= -345.2 - 0.01 && c.z <= -334.5 + 0.01, `inside bounds a=${a}`);
}
ok(true, "inside: all angles clamped to room");
// inside near wall looking out: boom shortens, never crosses
const near = resolveCameraBoom(346, -340, 356.5, -340, pad, []);
ok(near.x < 346.8 && near.t < 0.2, "near wall: boom shortens");
// outside: camera never enters house circle
const houses = [{ x: 0, z: 0, r: 3 }];
for (let a = 0; a < Math.PI * 2; a += 0.1) {
  const px = Math.sin(a) * 5, pz = Math.cos(a) * 5;
  const c = resolveCameraBoom(px, pz, px - Math.sin(a) * 10.5, pz - Math.cos(a) * 10.5, null, houses);
  assert(Math.hypot(c.x, c.z) >= 3.6, `outside house a=${a} d=${Math.hypot(c.x, c.z)}`);
}
ok(true, "outside: never enters house volume");
// open field: full boom untouched-ish
const open = resolveCameraBoom(0, 100, 0, 110.5, null, houses);
ok(open.t > 0.95, "open field full boom");
ok(/hard guarantee after smoothing/.test(src), "post-smoothing hard clamp wired");
ok(/padKey/.test(src), "snap on interior threshold");
ok(/version: "lb00028"/.test(src), "version lb00028");
console.log(`\nlb00028 harness: ${pass} passed`);
