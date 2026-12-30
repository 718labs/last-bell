# The Last Bell of the Listening Kingdom

A gentle magical 3D world for Alyssa (8), built on Terra Engine (vendored
Three.js + dual-slot crash-proof SaveSystem). Designed with Akito, Dec 30, 2026.
Full design: [SPEC.md](SPEC.md).

**Play:** https://718labs.github.io/last-bell/ (desktop first, iPad second;
installable PWA). Modeling quality here is Akito's baseline standard for any
3D world build (Dec 30, 2026).

## First playable slice (lb00001)

- Bookstore opening: tap the glowing book, name your character (Zelda-style) —
  everyone in the kingdom uses her name.
- Lantern Village edge + forest piece: fairy houses, big joined-canopy trees,
  flower patches, pond, lanterns, fireflies, rainbow.
- Third-person girl (dress, hair, swinging limbs, faces travel direction):
  WASD/arrows + touch joystick, drag look, run toggle (R / button), collision.
- Talk bubbles (not modals) with yes/no choices and repeatable, remembering
  dialogue: Luma the fairy, Poppy the flower, Old Oak, Biscuit the rabbit,
  plus a knockable fairy-house door.
- Quest chain "The Dry Fountain": listen to Poppy + Old Oak → gather 3
  moonpetals → sprinkle them in the fountain. Quest log + Story Pages in the
  Journal; reward gems + Starlight Jar + honey cakes.
- The decayed fountain visibly repairs: grey/dry → color, water, droplets,
  blooming flower ring (a small kindness repair, before the bracelet/Mend).
- Treasure chest + bottomless bag with item counts and Use.
- Procedural Web Audio: pad, chimes, birds, talk blips, chest jingle, repair
  swell, bell. Tap-to-enable sound (Safari), toggle always in HUD.
- Silent autosave (name, quest, inventory, position) via Terra dual-slot
  SaveSystem; resume on reload. No fail state, nothing scary.

## The Aurelia arc (lb00004)

- After the Dry Fountain: clue trail — Luma, Poppy, Old Oak and Biscuit each
  hold a piece of the way to Aurelia (Story Page: "The Way to Aurelia").
- The Thick Forest south of the village: winding rune-stone path, dense
  joined-canopy trees, canopy arches, faded quiet patches, fireflies, dimmer
  light that warms again in the grove.
- The hidden grove: clearing, ring of great trees, crescent pond, crystals,
  rainbow, light shafts — and Aurelia, the First Unicorn (curved neck,
  flowing pastel mane/tail, spiralled glowing horn, gentle idle: breathing,
  ear twitches, head bowed to talk).
- Talk-bubble conversation with choices → she gives the magical bracelet →
  transformation into mystic clothes (violet/gold, cape, circlet, bracelet)
  → **Mend** unlocked.
- Mend three faded places little by little: the flower arch at the forest
  entrance, the dark forest lantern, the sleepy sapling at the grove's edge.
  Return to Aurelia for the quest reward; Kingdom Heart meter in the Journal
  fills (fountain → grove → bracelet → 3 mends → gift = 7).
- Desktop controls polished (WASD/arrows, drag pan, E to talk/mend, J/B/H/R);
  dialogue bubbles and panels sized to fit desktop + iPad landscape/portrait
  without clipping. Phone is not a target (Akito, Dec 30, 2026).
- lb00003 saves migrate: fountain already repaired → Aurelia quest starts at
  the clue step; position/inventory/Story Pages carry over.

## Tech notes

- Plain materials only, no custom shader injection (Desktop Safari lesson
  from Hell Creek hc00018); `preserveDrawingBuffer` on.
- Vendored: `vendor/three.module.min.js`,
  `vendor/terra/engine-state/` (SaveSystem). Hell Creek's coupled
  engine-core was not forked; game code is clean in `src/main.js`.
- Versioned service-worker cache (`lb00015`); bump VERSION in `sw.js` and the
  `?v=` strings in `index.html` together on each release.

## The wide kingdom + Mushroom Hollow (lb00008)

- **Expanse:** one continuous heightfield — rolling hills, dips, rocky
  outcrops, forest belts, a stream cut and Mirror Lake — with land in every
  direction from Lantern Village (playable ~420×223 units, fog-softened
  mountains ring, far soft bounds; Wick turns her back gently). Terrain
  height drives walking slope speed, player Y and camera height. The south
  forest/grove stays unreachable.
- **Mushroom Hollow** east across the wide land, past the stream crossing
  (wade/swim): Bram the Beaver baker, Pella the path-lighter, Old Morel,
  glowcap children, mushroom-cap houses, bakery, signs, chests.
- **M5 The Owl's Spectacles:** Hoot → Old Morel → Captain Froth → spectacles
  in the stream pool → return them → **Magic Glasses tier 1** (G / Glasses
  button): moon rabbits, a fox spirit and a tree spirit become visible and
  talkable.
- **M6 Something Glinting Far Away:** Pella's secret; climb the Hollow Rise,
  see the gold glint far south, report back (+35 gold, map fragment).
- **M7 Whispers:** ask Old Oak, Biscuit, Old Morel, Dai/Zia/Sy and Heron in
  any order; Elder Marigold is last, gated, and finally names **Aurelia,
  the First Unicorn** (+ Compass of Wonder). Name-scrub preserved until then.
- Harness: `node tests/lb00008-harness.mjs` (46 assertions: terrain extent/
  variance, slope speed, soft bounds/grove gate, water, signs, chest pay,
  whisper gate, name scrub, glasses visibility, camera/watchdog regressions).

## Dialogue input, dissolve, camera calm (lb00009)

- Talk bubble/shop/panel/journal open: camera pan/tilt/zoom and movement
  fully frozen, UI pointer events isolated from the canvas — Buy/Next/Close
  clicks always land. Keyboard: Enter/Space/E/→ continue, 1–9 choose
  (numbered choices, shops loop back to the menu with fresh gold), Esc
  closes. Enter never buys by accident.
- Exactly one name prompt per new story (watchdog never re-prompts,
  Continue never prompts); bookstore→village is a continuous gold-light
  dissolve — swap at peak light, outfit change in the light, camera push
  toward the book then wider arrival framing easing in, music crossfade,
  watchdog forcing kept.
- Camera Y: heavy low-pass (tau 1.4s, rate-capped) over slope-anticipated
  ground; look target never inherits her step bob. Harness
  `node tests/lb00009-harness.mjs` (42 assertions; flat camY variance
  ~4e-28, uphill step-freq amp 0.0066, downhill 0.0089).

## Long road north (lb00016)

- World expanded far north (bounds z to -545, x -260..330): wide varied
  expanses between regions — hills, dips, outcrops, forest patches, a north
  lake, an east-west stream with stepping stones. Walkable everywhere; only
  solid trees/rocks/characters block. No restricted areas, no invisible walls.
- **M8 The Way North:** Elder Marigold sends her to prepare — supplies
  (2 honey cakes + 1 lantern oil), Madame Hoot's rune-stone research,
  Tobin's quest ribbon (+ map fragment 2).
- **M9 The First Forest Patch:** winding road north, rune-stone 1 hums,
  Fern the deer (approach walking; she flees running feet), clearing chest.
- **M10 The Clearing of Bells:** cross the north stream, rune-stone 2
  harmonizes, whisper to the silent chimes, learn **Heartglow** (feelings
  as soft color above denizens).
- Beyond the bells: a misty arch hinting the hidden forest — hinted, not
  entered (solid trunks, never an invisible wall). Aurelia/grove remain
  unbuilt and invisible. Harness `node tests/lb00016-harness.mjs` (41).
- Door mechanic (engine core, all houses): approach → **E Knock** /
  **E Open door** / **E Close door**; E swings the hinged door with a creak,
  walk through the doorway only — walls and glowing windows always block.
  Locked / nobody-home answers in a dialogue bubble. Same in and out
  (Marigold's interior included).

## Bookstore opening, one continuous motion (lb00017)

- Akito: the opening jumped beat to beat and looked cheap. Rebuilt as a
  single eased timeline: the camera rides one Catmull-Rom path through
  the beat keyframes (choice → enter → browse → glow → pickup → open →
  name), a fractional beat eases along it rate-capped, and position +
  look target both damp — no per-phase framings, no look-at switches.
- The girl steers one waypoint path (door → rug → shelf) with bounded
  acceleration: corners at speed, settles gently, stride follows actual
  speed, facing/head/arms/door all damp toward targets (no shelf snap).
- The book eases out of the shelf monotonically and pickup starts from
  where it glowed; captions crossfade; tap/choice/name prompts fade and
  rise; starting a new story resets under a quick gold dissolve.
- Watchdog, exactly-one name prompt, Amy default, and the gold-light
  dissolve into the kingdom preserved. Harness
  `node tests/lb00017-harness.mjs` (45 assertions: camera/look continuity,
  bounded steering at 60/20fps, no snap mechanisms left in source).

## Enterable houses, obvious (lb00018)

Six houses are welcome from the start with real interiors (furniture, host,
chest): Elder Marigold, Juniper and Sorrel in Lantern Village; Bram's
Bakery, Pella's and Old Morel's in Mushroom Hollow. Welcome = lit door
lantern + welcome mat + stone path + bright warm windows, generous prompt
radius, Wick gold-pings the door. The other houses are clearly locked /
nobody home (dim windows, no lantern/mat, prompt says so).
Verify: `node tests/lb00018-harness.mjs`.

## lb00019 (Dec 30, 2026 playtest batch)
- Every house enterable (11/11: village, Mushroom Hollow, Briar, witch); refusal rare/story only (Silent Bell Tower, windmill note). Owner sign by each door, themed interiors, hosts with stories.
- Mother Bramble the Witch: crooked house deep in Witchwood (-96,-150), potions shop, clue (ask who has not been visited longest). Bible/graph updated.
- Fish: goldfish/minnow schools, random wandering, tail wag, jumps/ripples; Goldie + Mina talkable.
- Every building windows (glowing/solid) + door + garden incl. windmill/tower/bakery; distinct regional architecture.
- Feet exactly on terrain mesh (bilinear grid height, no dry-land lag); wade only in water. Rainbow/old-road barrier removed; colliders match visuals (pines/hedges solid, no invisible blockers).
- Signs player-language only. Run button pinned always-visible bottom-right + R. Parchment map (Map button/M): visited labeled, unvisited fogged, houses/lanterns/player facing, no Aurelia spoiler.
- Harness: tests/lb00019-harness.mjs (107 assertions).

## lb00020 (Dec 30, 2026)
- Multiple quests active simultaneously (M5+M6 parallel, 3 side quests: Every Door a Welcome 11 houses, Witch in the Witchwood, Small Ears fish). Journal lists all 12 quests with state; pin/unpin any active quest to drive the objective; side quests never block main. Harness tests/lb00020-harness.mjs.

## lb00021 (Dec 30, 2026)
- Wick follow fix: joins unconditionally at the fountain ("I'm going to follow you from now on and help you navigate and understand how everything works"), snaps to the shoulder on join/reload/interior entry/exit, fast chase outrunning run speed, catch-up snap if far/stuck, never frustum-culled; glow/label kept. Harness tests/lb00021-harness.mjs.

## lb00022 (Dec 30, 2026)
- M11 The Silver Hoofprints: large expanse beyond the arch — silver stream (stepping stones, fish), silver lake, 44 vanishing/reappearing hoofprints (magic glasses hold them steady), Silverhoof Hollow (root-burrow tracker folk: Sable, Grandmother Vetch, Nettle; 3 owned enterable houses, distinct turf-dome/antler architecture), rune-stone 3 completes the chord (+20 gems, Story Page), hidden-forest doorway revealed (M12 not yet entered; Aurelia still far). Map regions, signs in-world, objective/Wick hints track M11. Houses total 14.
- Lantern Village proper cottages: bigger plaster/timber cottages with pitched roofs, chimneys+smoke, round doors, glowing windows, gardens, facing a cobbled plaza around the fountain with paths to cottages/market. Mushroom houses remain Mushroom Hollow only.
- Harness tests/lb00022-harness.mjs. (lb00020 harness quest count superseded: journal now lists 13.)


## lb00023 — tea, flower fields, seasons (Alyssa feedback)
- Elder Marigold: old woman, silver bun, glasses, teacup in hand; invites her to
  sit — E at the tea table/chair sits (knees bent, hands to cup), tea + snacks,
  rested (+2 honey cakes), E or walk to stand.
- Cottage hosts varied old/young, men/women, boy/girl (beards, glasses, caps,
  sizes, colors) across Lantern Village, Mushroom Hollow, Silverhoof Hollow.
- Flower fields, walkable, signed, talkable keepers: Lavender Field (purple
  rows like France), Sunflower, Poppy, Bluebell, Daisy.
- Seasons: in-world calendar (7 days/season, ~50s/day, HUD chip, saved),
  foliage tints spring/summer/autumn/winter, winter snowfall, ponds/lakes
  freeze walkable, flower heads dormant in winter, seasonal dialogue,
  Four Seasons side quest (+40 gems). Engine-core candidate.
- Frozen ice region noted for later in the story bible.
- Harness: tests/lb00023-harness.mjs (35 assertions).


## lb00024 — performance budget (engine core)
- Budget: 60 fps target / 30 floor, ≤900 draw calls, 1024 shadow map,
  320-unit cull distance, pixel-ratio tiers 1.75/1.35/1.1/0.85.
- Instancing: 41 InstancedMesh sites (forest trees, rocks, grass, flower
  fields, hoofprints...).
- Distance culling/chunk streaming: far scene chunks hidden beyond fog
  range, rechecked every 0.6s; instanced nature and near-origin exempt.
- Adaptive quality: FPS EMA; step down below 32 fps (pixel ratio, then
  shadows off at lowest tier), step up above 55 fps.
- Shadows limited: single 1024 near-field map following the player
  (8-unit snap, no swimming).
- Reporting: window.__perf {fps, drawCalls, triangles, tier, culled};
  P key toggles on-screen chip. Check each version on device.
- Harness: tests/lb00024-harness.mjs (10 assertions).


## lb00025 — seasonal denizens (seasons only, NO day/night cycle)
- Correction honored: Last Bell has no day/night cycle; seasons only.
- Denizens wear scarves in winter; heroine scarf+hat (lb00023).
- Windows/lanterns glow brighter autumn/winter (warm emissive boost).
- Visible ice sheets on frozen ponds/lakes in winter.
- Butterflies over flower fields spring/summer; leaf-fall autumn;
  snowfall winter; flower heads dormant winter.
- Seasonal routines: Wren & Willa roam lavender field (spring), village
  pond (summer), market (autumn), plaza (winter). Seasonal dialogue lines.
- Harness: tests/lb00025-harness.mjs (8 assertions).


## lb00026 — multiple save slots
- 3 save slots, autosave per active slot (6s + dirty saves), existing
  single save migrates to slot 1 automatically.
- Slot picker on the choice screen: name, quest progress, season/day,
  saved date per slot; tap to continue that story.
- New story always goes in an empty slot — never overwrites. If all
  three are full, replacing one needs an explicit confirm.
- Harness: tests/lb00026-harness.mjs (11 assertions).

## lb00027 — HOTFIX: blue screen on reload (boot crash since lb00023)
- Root cause: lb00023 host-look edits wrote `// young woman room: "X", pad: [...]`
  inline comments in ENTERABLE_HOUSES, commenting out pad/exit/host/chest/theme
  for 11 of 14 houses. Boot crashed in makeInteriorRoom (info.pad undefined):
  sky-blue canvas, nothing loads, every reload. Reproduced by booting the real
  module in Node with DOM/WebGL stubs (fresh + legacy-save + slot scenarios all
  crashed pre-fix, all reach boot "ready" + choice screen post-fix).
- Fix: room/pad/exit/host/chest/theme restored for all 14 houses; also fixed a
  latent refreshHUD -> refreshHud typo in applySeason found by the boot test.
- Lesson: regex harnesses cannot see a boot crash. Boot-test every version.
- Harness: tests/lb00027-harness.mjs (asserts every house entry complete).

## lb00028 — camera/wall physics + boot test every version
- Boom segment clamped at first wall: inside camera stays in room, outside
  never enters house volume; post-smoothing hard re-clamp; snap on threshold.
- tests/boot-test.mjs run every version before calling live.

## lb00029 — touch prompts, no fairy beards
- Touch/iPad: prompts show "Open door" (tappable), no E; keyboard keeps E.
- Fairy hosts: beards removed (hair/glasses/caps/size/color variety);
  Old Morel (mushroom folk, non-fairy) keeps his.

## lb00030 — door proportions, house state
- Heroine ~2.7u; doors were 1.6-2.1u (shorter than her). All doors now
  ~3.2-3.6u incl arch (cottage/mushroom/witch/interior exit).
- No roof/wall hiding exists; enter/exit resets door state exactly,
  walls always solid/opaque. Headless Chrome policy-blocked here:
  shots/lb30-sim-*.png are labeled simulation frames, not in-world.

## lb00031 — M12 Hidden Forest
- Dense forest expanse beyond rune-stone 3 (bounds z-1080), clue signs
  (silence/leaning flowers/firefly drift), ruby+sapphire chests, Fern at
  the gap completes M12 + glasses tier 2. Grove/Aurelia not built.

## lb00032 — M13 Aurelia
- Grove beyond Fern's gap (40,-1025): undamaged — golden path, koi pond,
  crystals, whole rainbow, light shafts, fireflies. Ringed by solid great
  trees; three leaning trunks block the gap until M12 completes, then lean
  aside. Before M12 grove/Aurelia do not render and are not reachable.
- Aurelia quality-baseline model: curved joined neck, pastel mane/tail,
  spiralled glowing horn (helix tube), breathing, ear twitch, head bow,
  tail/mane sway, koi swimming. Fern model now waits/bows at the gap.
- Long talk-bubble conversation with choices incl. "I promise to listen" /
  "Will it fix everything?" → "One at a time, brave reader. That is how
  listening works." Truth includes her part (stayed away too long).
- Bracelet + mystic transformation (violet/gold, cape, circlet, bracelet
  visible) + Mend learned, Story Page, quest toast/journal/objective,
  save persists (slot switch re-gates grove).
- Wick waits with Fern at the gap; heroine enters alone; Wick rejoins
  after the bracelet. Map projection now reaches the grove.
- Harness tests/lb00032-harness.mjs (23) + boot-test (23). Visual feel
  unproven headless — needs Akito/Alyssa playtest. Close/reopen to update.

## lb00033 — M14 First Mends + Act IV M15 Mother Sunflower
- Three mend targets on the road home, named Mend prompts, visible waking
  + chime/bell: sleepy sapling (grove edge, blossoms), dark forest lantern
  (hidden forest, warm light + halo), faded flower arch (forest entrance,
  blooms pink/gold). Return to Aurelia: +30 gems, +20 gold, 2 honey cakes,
  Story Page "Listening With Your Hands", Act IV unlocks, Kingdom Heart
  full display in journal (meter expands 7 -> 10 with region hearts).
- M15 Wake the Mother Sunflower (Rainbow Meadows west, face turned down,
  in-world sign): ask Dai/Zia/Sy to sing the daisy choir (ring appears),
  then Mend her awake — no Raincall dependency. Head lifts, petals brighten,
  eyes open, glow. Reward: Seedling spell (plant named flowers from Bag,
  persist in save, restore on load/slot switch) + bottomless watering can.
  Story Page "Which Way Is Morning". Journal/map/objective/Wick hints track
  M14/M15; regions open in any order after Act IV.
- Harness tests/lb00033-harness.mjs (22) + boot-test (23). Visual feel
  unproven headless. Close/reopen to update.

## lb00039 — M23 Great Lantern + M24 Birds Tune
- M16: Bram asks (Act IV) -> Old Morel's feast recipe -> 2 lantern oil ->
  Mend hearth beside bakery: flames, smoke, feast table (Village+Hollow),
  warm light. Pella gives binocular (usable, names nearest/farthest
  wonder), +25 gems, 2 honey cakes, Story Page.
- M17: Heron asks -> Captain Froth's frog crew hauls -> Mend root-dam on
  Mirror Lake east shore (cliff, roots, sign): waterfall flows (streaks,
  foam, mist light), koi leap, River Spirit talkable, Dewdrop spell
  (usable), +25 gems, Story Page. Any order vs M15/M16.
- Journal/objective/Kingdom Heart track M16/M17; visuals restore on
  load/slot switch. Harness tests/lb00039-harness.mjs (16) + boot (23).

## Act V begins (lb00040)

- M25 The Keeper and the Rope: Keeper Bellamy at the Bell Tower (faded until
  visited), Bram's cousin's rope from Mushroom Hollow, hang it together.
- M26 Ring the Bell: ring with Bellamy; every region answers; the Listening
  Festival fills Lantern Village — bunting, feast tables, dancers, Aurelia at
  the plaza edge, Ember overhead. Bell stays ringable.

## The Last Page (lb00041)

- M27: Aurelia in the grove, player writes (or chooses) the book's last
  sentence, gold fade to the same bookstore — morning light, cat asleep.
- Keep the book or shelve it for the next reader; both honored.
- Post-ending exploration unlocked: healed festival kingdom stays open,
  return interactable in the bookstore.

## A House of Her Own (lb00042)

- Widow Hazel's big two-story house, Rainbow Meadows east edge: mend her
  garden, bring a honey cake, earn the house. Living room, kitchen,
  bedroom loft, bookshelf, chest, garden — furnished, saved, returnable.
- Fix: interiors/hosts for houses 14–21 were missing (empty pads); built now.

## Side quests I (lb00043)

- Data-driven side-quest engine (giver → steps → return, rewards, journal,
  pinning, parallel with main). S1–S16 playable: Hide-and-Seek (repeatable),
  Poppy's Admirers, Biscuit's Carrots, The Empty House (Fernlight), Tobin's
  Jars, Violetta's Courage, Sir Rosalind, Halfway Rainbow, Herd Trust,
  Path Lanterns, Full-Moon Feast, Glowcap Ring, Froth's Jetty, River
  Spirit's Song, Heron's Hundred Fish, Deer Paths.

## Side quests II (lb00044)

- S17–S32 playable: Tree Spirit Walk, Old Road, Tune the Choir, Ember's
  Stories, Frost's Tools, Ice Flower Dreams, Old Salt's Beacon, Moon
  Rabbit Cakes (repeatable), Pip's Lift, Chime Tuning, Skyroot's Winter,
  Bellamy's Dusting, Maestro's Half-Tune, First Flower, First Creature,
  A Garden of Her Own. All 32 graph side quests now in the journal.

## lb00045 — Freeform creation system
Seedling (flowers) and Kindling (creatures) open a creator: mix-and-match
parts (petal shape/stem/leaves/sparkle/size; body/ears/wings/tail/head/size),
12 colors x2, a name she types or rolls, live preview, surprise-me random.
HUD ✨ Create button / C key / Bag Use. Creations plant/kindle in front of
her on appropriate outdoor land, persist in the save (legacy Seedling
flowers migrate in), sway/wander/hop, talk back with visit counts, and are
recorded in the journal's Book of Creations. S30/S31/S32 complete through
real creations (S32: 10 designed flowers in one region).

## lb00046 — Desktop Safari boot fix
Blue screen stuck on "Drawing Lantern Village…": ~90 runtime PointLights
(one per fairy, one per interior fireplace, quest lights) are baked into
every Three.js shader, hanging Safari/Metal first-frame compilation.
Fairies/interiors now glow emissively; zero-intensity lights are hidden
(not compiled); Desktop Safari / `?plain=1` gets plain mode (no shadows,
no MSAA, pixel ratio ≤1.25, no preserveDrawingBuffer). On-screen error
diagnostic + 15s watchdog auto-retry in plain mode.

## lb00047 — expanseSign ReferenceError + real boot test
Akito's Safari private-window diagnostic named it: "can't find variable
expanseSign". The helper was block-scoped inside the lb00008 expanse block
but called from the lb00035–38 region blocks (Crystal Cave, Frozen Garden,
Starlit Shore, Canopy) — every boot since lb00035 threw; lb00046's
diagnostic finally made it visible. Hoisted to top level (post below board;
the old inner copy also had its board-add commented out). Full no-undef
audit found three more never-defined names, all fixed: `aureliaClueDone`
(Luma/Poppy/Oak/Biscuit clue choices), `padNow` (swapIntoWorld camera
clamp, silently caught), `saveSoon` (sit-for-tea).
**Boot-test rule upgraded:** parsing is not booting. `tests/boot-test.mjs`
now runs eslint `no-undef` over all shipped JS AND executes the full world
build headlessly (real Three.js, stubbed renderer/DOM, Desktop Safari UA),
asserting boot reaches "ready", region signs register, boot lights ≤12.

## lb00048 — terrain map, building audit, natural edge, blue-ground fix, forest paths

Akito playtest, Dec 30: the map was "a bunch of white circles with question
marks"; distant buildings had no doors/windows; ground turned light blue at
the world edges with trees floating; Hidden Forest trees too tight, stuck.

- **Map redo (Terra Engine core candidate):** the map now renders the actual
  land from world data — heightfield hillshade, biome tints, water, flower
  fields, forest canopy dots where trees stand, sandy paths, season tint.
  Visited country in full colour with region names, house glyphs + owners,
  lit lanterns; unvisited country is fogged terrain (shape only, no
  circles, no "?"). Player marker shows facing; drag pan, wheel/pinch/
  double-click/button zoom, Find me / Whole kingdom. Desktop + iPad.
- **Blue ground:** two causes. (1) The big heightfield ended at z=-775 while
  Hidden Forest/Silverhoof/grove run to z=-1080 — sky showed through, trees
  floated. Added a north terrain apron to the rim. (2) Distance culling hid
  the terrain mesh itself when its centre was >320 away. Ground meshes are
  now tagged and never culled. Edge land also rises into foothills.
- **Natural edge:** rim pines + mountains east/west/north, sea + sand south;
  Wick's edge line names what she sees. No invisible wall.
- **Building audit:** every building registers door/windows/garden/owner
  (22 houses, windmill, bell tower, market stall, big house); back and side
  windows added everywhere. Interior room pads — the distant doorless boxes
  — now render only while she is inside them.
- **Forest paths:** route clearance is segment-based (was waypoint points,
  so trees landed on paths between them). Hidden Forest gets a wide winding
  clue path (pale discs + glowing clue stones, sign to sign), minimum tree
  spacing, route-wide arch/doorway gaps, and stronger collider sliding so
  she slides around trunks instead of trapping. Walkability BFS test
  spawn → Fern → grove.
- **Signs plain language:** every sign says where/what to do ("Clearing of
  Bells — talk to the wind chimes", "Keep north — fireflies drift toward
  Fern"). No poetic directions a first-time player cannot act on.
- **Pickups:** apples/dewdrops/clovers/bubbles/pages/moonpetals/star-shards
  all collectible with floating name labels, wider prompt radius (3.6) and
  prompt priority so signs/creatures cannot steal the prompt. Bag counts
  for all; quest items usable from bag (shows where they go, not spent).
  The smiley water-drop/ice-cream-cone thing was the dewdrop pickup —
  blue drop + cone tip, previously unlabelled.
- **Objective clarity:** always-visible "🎯 Next:" objective, ⭐ compass
  arrow + steps to the objective target, gold star + label on the map,
  journal "Next step" card, Wick idle hint after ~90s without progress
  (Ask Wick/Q already existed).
- **World dimensions:** playable bounds x −345…345 (690 wide), z −1080…82
  (1,162 long); map renders x −362…362, z −1096…104. Spawn-to-grove walk
  ≈1,050 units story-north.

## lb00049 — canopy Lothlórien, landmark sightlines, no dead prompts

- **Canopy redo:** great trees now 44–58 tall (centre trunk radius 5.4,
  ~20x a normal tree's girth). Houses live IN the canopy on walkable
  platforms (36 up), flat wide bridges between all five platforms, spiral
  stair around the centre trunk to climb all the way, rope lift rideable
  up/down (plain label, always usable). Platform height system: feet stand
  on platforms/bridges/stairs, smooth fall off edges, camera rises with
  her. Skyroot/Breeze/chest up on platforms; door prompt/threshold/exit
  height-aware; no invisible house wall on the forest floor.
- **Landmark sightlines:** no scattered trees inside clearings around the
  Bell Tower (38), Crystal Cave (44), Frozen Garden, Starlit Shore,
  Hollow, Mirror Lake, plaza, grove, Oldest Oak, Witchwood, houses (12)
  or any sign (8). Crystal Cave scaled 2.15x + name label; Bell Tower
  labelled. Every region landmark readable from its approach.
- **No dead prompts:** star-shards collectible immediately (mystic gate
  and cryptic refusal removed; label says bring 5 to the Moon Lady).
  Boot-test simulates E on apple/bubble/page/star-shard and asserts every
  interactable has a working label + handler.
