// lb00033 M14 First Mends + M15 Mother Sunflower harness.
import fs from "node:fs"; import assert from "node:assert";
const src = fs.readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
let pass = 0; const ok = (c, m) => { assert(c, m); pass++; console.log("ok -", m); };
ok(/id: "sapling", name: "the sleepy sapling"/.test(src), "mend target sapling (grove edge)");
ok(/id: "lantern", name: "the dark forest lantern"/.test(src), "mend target lantern (hidden forest)");
ok(/id: "arch", name: "the faded flower arch"/.test(src), "mend target arch (forest entrance)");
ok(/Mend \$\{t\.name\}/.test(src), "named Mend prompts");
ok(/sapBlossom\.visible = on/.test(src) && /lampLight\.intensity = on \? 26 : 0/.test(src)
  && /archHeads\.forEach/.test(src), "visible waking per target");
ok(/AudioMagic\.mendChime\(\); setTimeout\(\(\) => AudioMagic\.bell/.test(src), "chime + small bell on mend");
ok(/S\.act3\.m14 = 1/.test(src) && /Return to Aurelia in the grove/.test(src), "all three -> return to Aurelia");
ok(/S\.inventory\.gems \+= 30; S\.inventory\.gold \+= 20; S\.inventory\.honeyCake \+= 2/.test(src), "reward 30 gems/20 gold/2 honey cakes");
ok(src.includes("Mending is just listening with your hands"), "M14 Story Page (bible line)");
ok(/Act IV is open/.test(src) && /Kingdom Heart full display/.test(src), "Act IV unlock + Kingdom Heart display");
ok(/heartMax = act4 \? 10 : 7/.test(src), "Kingdom Heart meter expands in Act IV");
ok(/Mother Sunflower, asleep/.test(src) && /face turned down/.test(src), "Mother Sunflower asleep face-down in Meadows");
ok(/Sing the daisy choir/.test(src) && /S\.act4\.choir = true/.test(src), "daisy choir route via Dai/Zia/Sy");
ok(!/Raincall/.test(src.split("motherSunflowerDialogue")[1].split("wakeMotherSunflower")[0].replace(/no rain required/g,"")), "no Raincall dependency in M15 route");
ok(/Mend the Mother Sunflower/.test(src) && /S\.act3\.m15 = 2/.test(src), "Mend wakes her, M15 complete");
ok(/S\.act4\.seedling = true/.test(src) && /wateringCan = 1/.test(src), "Seedling spell + watering can reward");
ok(src.includes("Which Way Is Morning"), "M15 Story Page");
ok(/function plantSeedling/.test(src) && /S\.act4\.planted\.push/.test(src)
  && /function restorePlanted/.test(src), "Seedling plants named flowers, persists/restores");
ok(/M14 · First Mends/.test(src) && /M15 · Wake the Mother Sunflower/.test(src), "journal quests M14/M15");
ok(/sign-mother-sunflower/.test(src) && /Aurelia's Grove/.test(src), "region sign + map grove label");
ok(/m14: 0, m15: 0/.test(src) && /act4: \{ choir/.test(src), "save fields m14/m15/act4");
ok(/version: "lb00033"/.test(src), "version lb00033");
console.log(`\nlb00033 harness: ${pass} passed`);
