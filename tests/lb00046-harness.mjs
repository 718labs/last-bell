// lb00046 Desktop Safari blue screen: ~90 runtime PointLights (per-fairy +
// per-interior) baked into every shader hung Safari/Metal first-frame compile.
import fs from "node:fs"; import assert from "node:assert";
const root = new URL("../", import.meta.url);
const main = fs.readFileSync(new URL("src/main.js", root), "utf8");
const idx = fs.readFileSync(new URL("index.html", root), "utf8");
let pass = 0; const ok = (c, m) => { assert(c, m); pass++; console.log("ok -", m); };
ok(main.includes("if (look.light)"), "fairy PointLight only on request, not per fairy");
ok(!main.includes("fireLight.position.set(4.6"), "no per-interior fireplace PointLight");
ok(main.includes("preserveDrawingBuffer: false"), "no preserveDrawingBuffer");
ok(main.includes("antialias: !PLAIN") && main.includes("renderer.shadowMap.enabled = !PLAIN"), "plain mode: no MSAA/shadows");
ok(main.includes("Macintosh") && main.includes("plain=1"), "Desktop Safari auto-plain + ?plain=1");
ok(main.includes('Object.defineProperty(o, "intensity"'), "zero-intensity lights hidden from shader compile");
ok(main.includes("webglcontextlost"), "context-lost diagnostic");
ok(idx.includes("addEventListener('error'") && idx.includes("lb-plain-tried"), "on-screen error capture + watchdog plain retry");
ok(idx.includes("screenshot this box"), "diagnostic is screenshot-able");
// PLAIN regex behavior
const plain = ua => /Macintosh/.test(ua) && /Safari\//.test(ua) && !/Chrome|Chromium|Edg\//.test(ua);
ok(plain("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15"), "Mac Safari -> plain");
ok(!plain("Mozilla/5.0 (Macintosh; Intel Mac OS X) Chrome/140 Safari/537.36"), "Mac Chrome -> full");
ok(!plain("Mozilla/5.0 (iPad; CPU OS 18_0) AppleWebKit/605 Safari/604"), "iPad Safari -> full (worked)");
console.log(`\nlb00046 harness: ${pass} passed`);
