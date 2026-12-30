// Boot test — run EVERY version before calling it live (lb00028 rule).
// lb00047 rule, after Akito's Safari diagnostic named expanseSign: parsing is
// NOT booting. This test (1) lints no-undef over the whole file — catches
// block-scoped helpers called from later region blocks and never-defined
// dialogue/save functions — and (2) EXECUTES the full world build in Node
// (real Three.js, stubbed renderer/DOM, Desktop Safari UA -> plain mode)
// and asserts boot reaches "ready" with all region signs registered.
import fs from "node:fs"; import assert from "node:assert"; import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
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
ok(!/\/\/[^\n]*room:[^\n]*pad:/.test(main), "no house fields hidden behind comments");
const m = main.match(/const ENTERABLE_HOUSES = \{[\s\S]*?\n\};/);
const { ENTERABLE_HOUSES } = new Function(m[0] + "; return { ENTERABLE_HOUSES };")();
for (const [i, h] of Object.entries(ENTERABLE_HOUSES))
  ok(h.pad && h.exit && h.room && h.host && h.chest, `house ${i} ${h.owner} complete`);

/* --- (1) no-undef audit over every shipped JS file --- */
const lint = spawnSync("npx", ["--yes", "eslint", "--no-config-lookup",
  "-c", new URL("eslint.config.mjs", import.meta.url).pathname,
  "src/main.js", "sw.js", "vendor/terra/engine-state/index.js"],
  { cwd: new URL(".", root).pathname, encoding: "utf8", timeout: 180000 });
if (lint.error && lint.error.code === "ENOENT") {
  console.log("warn - npx unavailable, no-undef audit skipped (execution gate still runs)");
} else {
  if (lint.status !== 0) { console.error(lint.stdout, lint.stderr); }
  ok(lint.status === 0, "eslint no-undef clean (main/sw/engine-state)");
}

/* --- (2) execute the full world build headlessly --- */
const STUB = `
// ---- headless boot stubs (lb00047 boot-test) ----
const __raf=[];
class __El{
  constructor(tag="div",id=""){this.tagName=tag.toUpperCase();this.id=id;this.children=[];this.dataset={};
    this.style=new Proxy({},{get:(t,k)=>k in t?t[k]:"",set:(t,k,v)=>{t[k]=v;return true}});
    this.classList={_s:new Set(),add(...c){c.forEach(x=>this._s.add(x))},remove(...c){c.forEach(x=>this._s.delete(x))},
      toggle(c,f){f?this._s.add(c):this._s.delete(c)},contains(c){return this._s.has(c)}};
    this.hidden=false;this.textContent="";this.innerHTML="";this.value="";this.width=300;this.height=150;
    this.offsetWidth=100;this.offsetHeight=100;this.clientWidth=800;this.clientHeight=600;}
  addEventListener(){} removeEventListener(){} setPointerCapture(){} releasePointerCapture(){}
  appendChild(c){this.children.push(c);return c} append(...c){c.forEach(x=>this.appendChild(x))}
  prepend(c){this.children.unshift(c)} remove(){} focus(){} blur(){} click(){if(this.onclick)this.onclick({})}
  querySelector(){return new __El()} querySelectorAll(){return []}
  getBoundingClientRect(){return{left:0,top:0,right:800,bottom:600,width:800,height:600,x:0,y:0}}
  setAttribute(k,v){this[k]=v} getAttribute(k){return this[k]??null} removeAttribute(k){delete this[k]}
  getContext(kind){ if(kind!=="2d") return null;
    if(this.__ctx) return this.__ctx;
    return this.__ctx = new Proxy({measureText:t=>({width:String(t).length*10}),canvas:this,createImageData:(w,h)=>({width:w,height:h,data:new Uint8ClampedArray(w*h*4)}),putImageData(img){this.__img=img},drawImage(){}},
      {get:(t,k)=>k in t?t[k]:(()=>({addColorStop(){}})),set:(t,k,v)=>{t[k]=v;return true}}); }
  toDataURL(){return "data:,"}
}
const __els=new Map();
const __el=id=>{if(!__els.has(id))__els.set(id,new __El("div",id));return __els.get(id)};
globalThis.window=globalThis;
globalThis.document={getElementById:__el,createElement:t=>new __El(t),querySelector:()=>new __El(),
  querySelectorAll:()=>[],body:new __El("body"),documentElement:new __El("html"),addEventListener(){},hidden:false,visibilityState:"visible"};
Object.defineProperty(globalThis,"navigator",{value:{userAgent:"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15",maxTouchPoints:0,language:"en"},configurable:true});
Object.defineProperty(globalThis,"location",{value:{search:"",pathname:"/last-bell/",href:"https://718labs.github.io/last-bell/",protocol:"https:",reload(){}},configurable:true});
const __store=new Map();
globalThis.localStorage={getItem:k=>__store.has(k)?__store.get(k):null,setItem:(k,v)=>__store.set(k,String(v)),removeItem:k=>__store.delete(k),clear:()=>__store.clear()};
globalThis.sessionStorage=globalThis.localStorage;
globalThis.matchMedia=q=>({matches:false,media:q,addEventListener(){},removeEventListener(){}});
globalThis.innerWidth=1280;globalThis.innerHeight=800;globalThis.devicePixelRatio=2;
globalThis.addEventListener=()=>{};globalThis.removeEventListener=()=>{};
globalThis.requestAnimationFrame=cb=>{__raf.push(cb);return __raf.length};
globalThis.cancelAnimationFrame=()=>{};
globalThis.__bootStages=[];
globalThis.__boot=(s,e)=>{globalThis.__bootStages.push(s+(e?":"+((e&&e.message)||e):""))};
class __Renderer{constructor(){this.shadowMap={};this.info={render:{calls:0,triangles:0}};
    return new Proxy(this,{get:(t,k)=>k in t?t[k]:(()=>{}),set:(t,k,v)=>{t[k]=v;return true}})}}
const THREE={...THREE_REAL,WebGLRenderer:__Renderer};
`;
let execSrc = main
  .replace('import * as THREE from "three";',
    `import * as THREE_REAL from ${JSON.stringify(new URL("vendor/three.module.min.js", root).pathname)};`)
  .replace('import { SaveSystem } from "@terra/engine-state";',
    `import { SaveSystem } from ${JSON.stringify(new URL("vendor/terra/engine-state/index.js", root).pathname)};\n` + STUB);
execSrc += `
;globalThis.__lbTest = () => {
  const lb = window.__lastBell;
  lb.aureliaClueDone("luma"); lb.saveSoon();
  // ---- lb00048 executed assertions ----
  const spring = (x, z, areas = {}) => lb.mapTerrainColor(x, z, areas, "spring");
  const greenish = c => c[1] > c[0] && c[1] >= c[2];
  const mapChecks = {
    village: greenish(spring(-26, 14, { village: true })),
    meadow: greenish(spring(0, -60, { meadows: true })),
    hiddenNorth: greenish(spring(52, -900, { hiddenforest: true })), // was blue/sky
    groveApproach: greenish(spring(40, -1000, { grove: true })),
    rimWest: greenish(spring(-338, -400, {})),
    foggedNotBlank: (() => { const c = spring(52, -900, {}); return c[1] > 90 && Math.abs(c[0]-206) > 8; })(),
    revealVisited: lb.mapRevealAt(52, -860, { hiddenforest: true }) > 0.95,
    revealUnvisited: lb.mapRevealAt(52, -860, {}) < 0.05,
    forestDense: lb.forestDensityAt(60, -850) > 0.6,
    forestVillageClear: lb.forestDensityAt(0, 0) < 0.2,
    edgeSouth: lb.edgeKindAt(0, 80) === "sea",
    edgeNorth: lb.edgeKindAt(0, -1078) === "forest-mountains",
    edgeEast: lb.edgeKindAt(343, -400) === "forest-mountains",
    edgeWest: lb.edgeKindAt(-343, -400) === "forest-mountains",
    edgeInterior: lb.edgeKindAt(0, -200) === null,
  };
  lb.showMap(); // terrain map executes end to end
  const pickupChecks = {
    defs: lb.PICKUP_DEFS.length,
    prompts: lb.interactables.filter(i => i.id.startsWith("pickup-")).length,
    radiusPriority: lb.interactables.filter(i => i.id.startsWith("pickup-")).every(i => i.r >= 3.4 && (i.priority || 0) >= 2),
    labels: lb.PICKUP_DEFS.every(d => d.list.every(pick => pick.g.children.some(c => c.isSprite))),
    objectiveTarget: (() => { const t = lb.objectiveTarget(); return isFinite(t.x) && isFinite(t.z) && !!t.label; })(),
    objectiveText: lb.objectiveText().length > 8,
  };
  lb.updateCompass();
  // lb00049: simulate E on pickups + star-shard (no dead prompts)
  lb.state.fountainRepaired = true;
  const byId = id => lb.interactables.find(i => i.id === id);
  const before = { apple: lb.state.inventory.apple, bubble: lb.state.inventory.songBubble,
    page: lb.state.inventory.lostPage, shards: lb.state.act4.shards.length };
  byId("pickup-apple0").act(); byId("pickup-bubble0").act(); byId("pickup-page0").act();
  byId("star-shard-0").act();
  const eSim = {
    apple: lb.state.inventory.apple === before.apple + 1,
    bubble: lb.state.inventory.songBubble === before.bubble + 1,
    page: lb.state.inventory.lostPage === before.page + 1,
    shard: lb.state.act4.shards.length === before.shards + 1,
    allLabels: lb.interactables.every(i => { try { return typeof i.label() === "string" && i.label().length > 2; } catch { return false; } }),
    allActs: lb.interactables.every(i => typeof i.act === "function"),
  };
  const canopy = {
    y: lb.canopyY,
    centrePlatform: Math.abs(lb.platformYAt(300, -262, lb.canopyY) - lb.canopyY) < 0.01,
    bridge: Math.abs(lb.platformYAt(288, -269.5, lb.canopyY) - lb.canopyY) < 0.01,
    stair: lb.PLATFORMS.length > 40,
    housesUp: [20, 21].every(i => Math.abs((lb.HOUSE_DEFS[i].y || 0) - lb.canopyY) < 0.01),
    groundNoPlatform: lb.platformYAt(300, -262, 0) === -Infinity || lb.platformYAt(300, -262, 0) < 5,
  };
  const mapData = null;
  const audit = lb.BUILDING_AUDIT;
  const auditChecks = {
    count: audit.length,
    allDoorGardenOwner: audit.every(b => b.door && b.garden && b.owner),
    housesWindowed: audit.filter(b => b.kind !== "stall-open-front").every(b => b.windows >= 3),
    owners: audit.map(b => b.owner),
  };
  const interiorsHidden = window.__interiorRooms.every(ir => ir.room.visible === false);
  const edgeVisuals = !!window.__edgeVisuals && window.__edgeVisuals.pines > 50 && window.__edgeVisuals.mountains > 20;
  // walkability BFS spawn -> Fern gap -> grove (gate trunks excluded = post-M12)
  const gateCols = new Set(lb.gateTrunks.map(g => g.col));
  const cols = lb.colliders.filter(c => !gateCols.has(c) && Math.abs(c.x) < 400 && c.z > -1120 && c.z < 120);
  const hash = new Map();
  for (const c of cols) { const k = Math.floor(c.x/8)+","+Math.floor(c.z/8);
    if (!hash.has(k)) hash.set(k, []); hash.get(k).push(c); }
  const blocked = (x, z) => { const cx = Math.floor(x/8), cz = Math.floor(z/8);
    for (let i=-1;i<=1;i++) for (let j=-1;j<=1;j++)
      for (const c of hash.get((cx+i)+","+(cz+j)) || [])
        if (Math.hypot(x-c.x, z-c.z) < c.r + 0.42) return true;
    return false; };
  const bfs = (sx, sz, tx, tz) => {
    const step = 2.5, key = (x,z) => Math.round(x/step)+","+Math.round(z/step);
    const seen = new Set([key(sx,sz)]), q = [[sx,sz]];
    while (q.length) { const [x,z] = q.shift();
      if (Math.hypot(x-tx, z-tz) < 6) return true;
      for (const [dx,dz] of [[step,0],[-step,0],[0,step],[0,-step],[step,step],[step,-step],[-step,step],[-step,-step]]) {
        const nx = x+dx, nz = z+dz, k = key(nx,nz);
        if (seen.has(k) || nx < -160 || nx > 200 || nz < -1085 || nz > 85) continue;
        seen.add(k); if (!blocked(nx,nz)) q.push([nx,nz]);
      } }
    return false; };
  const walk = { toFern: bfs(0, 20, 40, -975), toGrove: bfs(0, 20, 40, -1020),
                 hiddenCorridor: lb.HIDDEN_PATH.filter(([x,z]) => blocked(x,z)).map(([x,z]) => x+","+z) };
  return { stages: globalThis.__bootStages, plain: window.__plain,
    mapChecks, mapData, pickupChecks, eSim, canopy, auditChecks, interiorsHidden, edgeVisuals, walk,
    bootLights: window.__bootLights, signs: lb.signs.map(s => s.id),
    interactables: lb.interactables.length, clue: lb.state.aureliaClues.luma === true,
    version: lb.version };
};
for (let i = 0; i < 6 && __raf.length; i++) { const cbs = __raf.splice(0); for (const cb of cbs) cb(performance.now()); }
if (process.env.LB_MAP_PPM) { const cv = window.__lastBell.renderMapTerrain();
  const img = cv.getContext("2d").__img, rgb = Buffer.alloc(cv.width * cv.height * 3);
  for (let i = 0; i < cv.width * cv.height; i++) { rgb[i*3] = img.data[i*4]; rgb[i*3+1] = img.data[i*4+1]; rgb[i*3+2] = img.data[i*4+2]; }
  (await import("node:fs")).writeFileSync(process.env.LB_MAP_PPM,
    Buffer.concat([Buffer.from("P6\\n" + cv.width + " " + cv.height + "\\n255\\n"), rgb])); }
console.log("LB-BOOT-RESULT " + JSON.stringify(globalThis.__lbTest()));
process.exit(globalThis.__bootStages.includes("ready") ? 0 : 2);
`;
const tmp = path.join(os.tmpdir(), `lb-boot-exec-${process.pid}.mjs`);
fs.writeFileSync(tmp, execSrc);
try {
  const run = spawnSync(process.execPath, [tmp], { encoding: "utf8", timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
  const line = (run.stdout || "").split("\n").find(l => l.startsWith("LB-BOOT-RESULT "));
  if (!line) console.error(run.stdout, run.stderr);
  ok(!!line && run.status === 0, "full world build executes, boot reaches ready (Safari plain)");
  const r = JSON.parse(line.slice("LB-BOOT-RESULT ".length));
  ok(r.plain === true, "Desktop Safari UA -> plain mode");
  ok(r.bootLights <= 12, `boot point lights budgeted (${r.bootLights})`);
  for (const id of ["crystal-path","crystal-cave","frost-path","frozen-garden",
                    "shell-path","starlit-shore","leaf-path","canopy-village"])
    ok(r.signs.includes(id), `region sign registered: ${id}`);
  ok(r.interactables > 300, `interactables built (${r.interactables})`);
  ok(r.clue, "aureliaClueDone records clue without throwing");
  ok(r.version === ver, `executed version ${r.version}`);
  for (const [k, v] of Object.entries(r.mapChecks)) ok(v === true, `lb00048 map/edge check ${k}`);
  ok(r.auditChecks.count >= 26, `building audit covers ${r.auditChecks.count} buildings`);
  ok(r.auditChecks.allDoorGardenOwner, "every building: door + garden + owner");
  ok(r.auditChecks.housesWindowed, "every house/tower/windmill: >=3 windows (backs included)");
  ok(r.interiorsHidden, "interior pads hidden from outside (no distant doorless boxes)");
  ok(r.edgeVisuals, "natural edge: rim pines + mountains built");
  ok(r.walk.toFern, "walkability BFS spawn -> Fern gap");
  ok(r.walk.toGrove, "walkability BFS spawn -> grove (gate open)");
  ok(r.pickupChecks.defs === 5 && r.pickupChecks.prompts >= 16, `pickups registered with prompts (${r.pickupChecks.prompts})`);
  ok(r.pickupChecks.radiusPriority, "pickup prompt radius >=3.4 + priority (no stealing)");
  ok(r.pickupChecks.labels, "every pickup has a floating name label");
  ok(r.pickupChecks.objectiveTarget && r.pickupChecks.objectiveText, "objective target + plain next-step text");
  for (const [k, v] of Object.entries(r.eSim)) ok(v === true, `E-simulation ${k} (no dead prompts)`);
  ok(r.canopy.y > 30, `canopy platform height ${r.canopy.y.toFixed(1)}`);
  ok(r.canopy.centrePlatform && r.canopy.bridge, "canopy platform + bridge support feet");
  ok(r.canopy.stair, "spiral stair platforms built");
  ok(r.canopy.housesUp, "canopy houses IN the trees");
  ok(r.walk.hiddenCorridor.length === 0, `hidden-forest clue path corridor unblocked (blocked: ${r.walk.hiddenCorridor})`);
  if (process.env.LB_MAP_PPM && r.mapData) { const { w, h, px } = r.mapData;
    const rgb = Buffer.alloc(w * h * 3);
    for (let i = 0; i < w * h; i++) { rgb[i*3] = px[i*4]; rgb[i*3+1] = px[i*4+1]; rgb[i*3+2] = px[i*4+2]; }
    fs.writeFileSync(process.env.LB_MAP_PPM, Buffer.concat([Buffer.from(`P6\n${w} ${h}\n255\n`), rgb]));
    console.log("map preview written", process.env.LB_MAP_PPM); }
} finally { fs.rmSync(tmp, { force: true }); }
console.log(`\nboot-test ${ver}: ${pass} passed`);
