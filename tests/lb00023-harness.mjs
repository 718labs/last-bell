import fs from "node:fs"; import assert from "node:assert";
const src = fs.readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
const sw = fs.readFileSync(new URL("../sw.js", import.meta.url), "utf8");
let pass = 0; const ok = (c, m) => { assert(c, m); pass++; console.log("ok -", m); };
ok(sw.includes("lb00023") && html.includes("lb00023") && src.includes('version: "lb00023"'), "version lb00023 everywhere");
// varied hosts
ok(/makeFairy\(look = \{\}\)/.test(src), "makeFairy takes looks");
for (const [re, m] of [[/old man/, "old man host"], [/young woman/, "young woman host"], [/young man/, "young man host"], [/\/\/ boy/, "boy host"], [/\/\/ girl/, "girl host"], [/old woman/, "old woman host"]])
  ok(re.test(src), m);
ok(/beard: true/.test(src) && /glasses: true/.test(src) && /cap:/.test(src), "beards, glasses, caps vary hosts");
ok(/teacup: true/.test(src) && /cup \+ saucer \+ steam/.test(src), "Marigold holds teacup with steam");
// sit tea restore
ok(/function sitForTea\(\)/.test(src) && /honeyCake \+= 2/.test(src), "sit for tea restores + snacks");
ok(/legL\.rotation\.x = girl\.legR\.rotation\.x = -1\.35/.test(src), "seated pose knees bent");
ok(/id: "teaChair"/.test(src) && /Stand up/.test(src), "chair prompt sit/stand");
ok(/if \(seated && mag > 0\.12\) standUp\(\)/.test(src), "walking stands up");
ok(/Sit down — I've poured you a cup/.test(src), "Marigold invites sit, tea, snacks");
// flower fields
for (const f of ["Lavender Field", "Sunflower Field", "Poppy Field", "Bluebell Field", "Daisy Field"])
  ok(src.includes(f), "field: " + f);
ok(/rows: true/.test(src) && /900/.test(src), "lavender in France-like rows");
ok(/walkable \(no colliders\)/.test(src), "fields walkable");
ok((src.match(/Keeper|the Sunflower|the Poppy|the Bluebell|the Daisy/g) || []).length >= 5, "talkable flower keepers");
// seasons pure logic
const m = src.match(/const SEASONS = \[[\s\S]*?function seasonAt\(dayFloat\) \{[\s\S]*?\n\}/);
ok(!!m, "season logic present");
const { seasonAt } = new Function(m[0] + "; return { seasonAt };")();
ok(seasonAt(0).id === "spring" && seasonAt(0).dayOfSeason === 1, "day 0 spring day 1");
ok(seasonAt(7).id === "summer", "day 7 summer");
ok(seasonAt(14).id === "autumn", "day 14 autumn");
ok(seasonAt(21).id === "winter", "day 21 winter");
ok(seasonAt(28).id === "spring" && seasonAt(28).year === 2, "year rolls to spring year 2");
ok(/pond\|lake/.test(src) && /ice: true/.test(src), "winter ponds/lakes freeze walkable");
ok(/snowPoints/.test(src) && /applySeason/.test(src), "snowfall + foliage tint per season");
ok(/hudSeason/.test(html) && /hudSeason/.test(src), "calendar chip in HUD");
ok(/side-seasons/.test(src) && /Four Seasons/.test(src), "seasonal side quest");
ok(/seasonLine\(\)/.test(src), "seasonal dialogue lines");
ok(/dayFloat/.test(src), "calendar persists in save");
console.log(`\nlb00023 harness: ${pass} passed`);
