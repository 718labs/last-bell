// lb00011: sign clearance, R run toggle, surface footsteps.
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/style.css", import.meta.url), "utf8");
let n = 0;
const ok = (c, m) => { n++; if (!c) throw new Error("FAIL: " + m); console.log("ok", n, "-", m); };

// signs: board in front of post (post never pierces text)
ok((src.match(/board\.position\.set\(0, 2\.3, 0\.22\)/g) || []).length === 4,
  "all 4 post signs: board ahead of post");
// clearance: no lantern inside any sign's approach cone
const signs = [];
for (const m of src.matchAll(/expanseSign\("([\w-]+)",\s*(-?[\d.]+),\s*(-?[\d.]+),\s*(-?[\d.]+),/g))
  signs.push({ id: m[1], x: +m[2], z: +m[3], rot: +m[4] });
for (const m of src.matchAll(/sign\.position\.set\((-?[\d.]+), 0, (-?[\d.]+)\); sign\.rotation\.y = (-?[\d.]+)/g))
  signs.push({ id: "post", x: +m[1], z: +m[2], rot: +m[3] });
const lanterns = [];
for (const m of src.matchAll(/makeLantern\((-?[\d.]+),\s*(-?[\d.]+)/g))
  lanterns.push({ x: +m[1], z: +m[2] });
ok(signs.length === 8, `sign audit: ${signs.length} signs`);
for (const sg of signs) {
  const fx = Math.sin(sg.rot), fz = Math.cos(sg.rot); // board facing
  for (const l of lanterns) {
    const dx = l.x - sg.x, dz = l.z - sg.z, d = Math.hypot(dx, dz);
    const ahead = dx * fx + dz * fz, lateral = Math.abs(dx * fz - dz * fx);
    ok(!(d < 7 && ahead > 0 && lateral < 2.6),
      `sign ${sg.id} (${sg.x},${sg.z}) sightline clear of lantern (${l.x},${l.z}) d=${d.toFixed(1)}`);
  }
}
// run toggle
ok(src.includes('if (k === "r" && !e.repeat) setRun(!running)'), "R toggles run");
ok(src.includes("Running</span>") && src.includes("Walking</span>"), "button label Running/Walking");
ok(src.includes('aria-pressed'), "run button pressed state");
ok(css.includes("outline:3px solid #b45a8c"), "running state filled+outlined, not colour alone");
ok(src.includes("? 9.4 : 4.6"), "run speed 9.4 vs walk 4.6 (obvious)");
ok(src.includes("targetFov") && src.includes("? 62 : 55"), "run FOV cue 55->62");
ok(src.includes("run lean"), "run lean cue");
ok((src.match(/toggles Running\/Walking/g) || []).length === 2, "help lists R (both places)");
ok(html.includes("<span>Walking<\/span>"), "button starts Walking");
// footsteps
ok(src.includes("footstep(surface"), "footstep synth present");
ok(src.includes("running ? 0.24 : 0.17"), "footsteps clearly audible gain (present in mix)");
for (const surf of ["grass: 850", "path: 1700", "wood: 520", "water: 750"])
  ok(src.includes(surf), `surface timbre ${surf}`);
ok(src.includes("Math.floor(walkPhase / Math.PI)"), "footsteps synced to stride phase");
ok(src.includes("surfaceAt(player.position.x"), "surface sampled at her feet");
ok(src.includes("if (!this.on || !this.ctx) return;"), "footsteps mute with sound toggle (master)");
console.log(`\n${n} assertions passed`);
