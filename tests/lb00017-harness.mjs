// lb00017: bookstore opening as ONE continuous motion — single eased
// camera path, bounded-acceleration steering, crossfading captions/UI,
// no phase teleports/snaps. Watchdog + one name prompt + Amy preserved.
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/style.css", import.meta.url), "utf8");
let n = 0; const ok = (c, m) => { n++; if (!c) throw new Error("FAIL: " + m); console.log("ok", n, "-", m); };

const start = src.indexOf("const dampFactor");
const end = src.indexOf("/* ---- end lb00017 pure logic ---- */");
const api = new Function("clamp", src.slice(start, end) +
  "; return { OPENING_BEAT_INDEX, OPENING_CAM_KEYS, openingCamSample, openingBeatStep, openingSteer, dampFactor };")(
  (v, a, b) => Math.max(a, Math.min(b, v)));
const { OPENING_BEAT_INDEX, OPENING_CAM_KEYS, openingCamSample, openingBeatStep, openingSteer } = api;

// --- camera: one path, no discontinuities in position or look target ---
ok(OPENING_CAM_KEYS.length === 8, "8 beat keyframes on one camera path");
let maxPosStep = 0, maxLookStep = 0, maxPosAccel = 0, prev = null, prevVel = null;
for (let b = 0; b <= 7.0001; b += 1 / 600) {
  const s = openingCamSample(b);
  if (prev) {
    const v = s.pos.map((c, i) => c - prev.pos[i]);
    maxPosStep = Math.max(maxPosStep, Math.hypot(...v));
    maxLookStep = Math.max(maxLookStep,
      Math.hypot(...s.look.map((c, i) => c - prev.look[i])));
    if (prevVel) maxPosAccel = Math.max(maxPosAccel,
      Math.hypot(...v.map((c, i) => c - prevVel[i])));
    prevVel = v;
  }
  prev = s;
}
ok(maxPosStep < 0.012, `camera pos continuous (max step ${maxPosStep.toFixed(4)}u per 1/600 beat)`);
ok(maxLookStep < 0.013, `look target continuous (max step ${maxLookStep.toFixed(4)}u)`);
ok(maxPosAccel < 0.001, `camera velocity continuous, no lurch (max accel ${maxPosAccel.toFixed(5)})`);
// keyframes are hit exactly at integer beats (framings preserved)
for (let i = 0; i < 8; i++) {
  const s = openingCamSample(i);
  ok(s.pos.every((c, j) => Math.abs(c - OPENING_CAM_KEYS[i].pos[j]) < 1e-9) &&
     s.look.every((c, j) => Math.abs(c - OPENING_CAM_KEYS[i].look[j]) < 1e-9),
     `beat ${i} framing preserved`);
}
// beat eases monotonically, rate-capped, even on a watchdog skip 1 -> 7
{
  let beat = 1, maxRate = 0, mono = true;
  for (let t = 0; t < 30 && beat < 6.99; t += 1 / 60) {
    const next = openingBeatStep(beat, 7, 1 / 60);
    maxRate = Math.max(maxRate, (next - beat) * 60);
    if (next < beat) mono = false;
    beat = next;
  }
  ok(mono && beat >= 6.99, "beat eases 1->7 monotonically to the name framing");
  ok(maxRate <= 0.56, `beat rate capped (${maxRate.toFixed(2)} beats/s, dolly not cut)`);
}

// --- girl: steering along the opening path, no stops/teleports ---
function simulatePath(dt) {
  const SHOP_Z = 140;
  const path = [[-4.35, SHOP_Z + 4.3], [-1.7, SHOP_Z + 2.0], [0.85, SHOP_Z - 3.15]];
  let x = -4.5, z = SHOP_Z + 7.6, vx = 0, vz = 0, idx = 0, t = 0;
  let maxStep = 0, maxVelJump = 0, cornerSpeed = 1e9, settled = false;
  while (t < 30 && !settled) {
    const [tx, tz] = path[Math.min(idx, path.length - 1)];
    const last = idx >= path.length - 1;
    const r = openingSteer(vx, vz, tx - x, tz - z, 2.15, dt, last);
    maxVelJump = Math.max(maxVelJump, Math.hypot(r.vx - vx, r.vz - vz));
    vx = r.vx; vz = r.vz;
    x += vx * dt; z += vz * dt;
    maxStep = Math.max(maxStep, Math.hypot(vx, vz) * dt);
    const dist = Math.hypot(tx - x, tz - z);
    if (!last && dist < 0.65) { cornerSpeed = Math.min(cornerSpeed, r.speed); idx++; }
    else if (last && dist < 0.2 && r.speed < 0.6) settled = true;
    t += dt;
  }
  return { t, maxStep, maxVelJump, cornerSpeed, settled, x, z };
}
for (const fps of [60, 20]) {
  const r = simulatePath(1 / fps);
  ok(r.settled, `path completes at ${fps}fps in ${r.t.toFixed(1)}s`);
  ok(r.maxStep <= 2.15 / fps + 1e-9, `no teleport at ${fps}fps (max frame step ${r.maxStep.toFixed(3)}u)`);
  ok(r.maxVelJump <= 3.4 / fps + 1e-9, `bounded acceleration at ${fps}fps (max dv ${r.maxVelJump.toFixed(3)})`);
  ok(r.cornerSpeed > 1.2, `waypoints cornered at speed, no stop-start (${r.cornerSpeed.toFixed(2)}u/s)`);
  ok(r.t > 5 && r.t < 12, `opening walk duration sane (${r.t.toFixed(1)}s)`);
}

// --- source: the old jump mechanisms are gone ---
ok(!src.includes("OPENING_CAM["), "per-phase camera framing table removed");
ok(!src.includes("openingWalkTarget"), "target-switch walking removed");
ok(src.includes("openingCamSample(openingCamBeat)"), "camera rides the single path");
ok(src.includes("openingLookSmooth.lerp"), "look target damped, never switched");
ok(!/browseWalk[\s\S]{0,400}player\.rotation\.y = Math\.PI/.test(src), "no facing snap at the shelf");
ok(src.includes("bookFrom.pos, hands, e"), "pickup starts where the book glowed, no snap home");
ok(src.includes("glowAmt") && src.includes("monotonic"), "book eases out monotonically, no pulse slide");
ok(src.includes("walkPhase += dt * (2.0 + openingSpeed * 3.5)"), "stride follows actual speed");
ok(src.includes("doorTarget") && src.includes("dampFactor(2.4, dt)"), "door swing damped by proximity");
ok(src.includes("headYTarget") && src.includes("angleLerp(girl.headG.rotation.y"), "head targets damped");
ok(src.includes("startOpeningScene(true)") && src.includes('fade.classList.add("quick", "on")'),
   "new-story reset under gold dissolve, not a cut");

// --- captions / prompts crossfade ---
ok(src.includes("captionTimer") && src.includes('el.classList.remove("show")'), "caption crossfade in code");
ok(css.includes("#sceneCaption.show") && css.includes("transition:opacity .5s ease,transform .5s ease"),
   "caption fade CSS");
ok(css.includes("#choiceBox.show,#nameBox.show") && css.includes("#sceneTap.show"),
   "choice/name/tap prompts fade+rise");
ok(src.includes("fadeInEl($(\"nameBox\"))") && src.includes("fadeOutEl($(\"sceneTap\"))"),
   "name/tap prompts use fades");
ok(css.includes("#fadeWhite.quick"), "quick dissolve for restart");

// --- preserved: watchdog, one name prompt, Amy, dissolve ---
ok(src.includes("openingWatchdogAction") && src.includes("watchdogSwapAt"), "watchdog preserved");
ok(src.includes("nextNamePromptCount"), "exactly-one name prompt preserved");
ok(html.includes('placeholder="Amy" value="Amy"'), "Amy default preserved");
ok(src.includes("DISSOLVE") && src.includes("swapIntoWorld"), "gold dissolve to kingdom preserved");
ok(sw.includes("20261230-lb00017") && src.includes('version: "lb00017"') &&
   html.includes("20261230-lb00017"), "version lb00017 everywhere");
console.log(`\n${n} assertions passed`);
