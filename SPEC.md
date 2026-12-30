# The Last Bell of the Listening Kingdom — Spec (Phase 0)

*Designed with Akito, Dec 30, 2026, for Alyssa (8). Built on Terra Engine.
Status: lb00033 live: M13 Aurelia, M14 First Mends, Act IV M15 Mother Sunflower (Seedling). Akito authorized starting; build iteratively, playtest each slice, change what doesn't feel right. Fun, magical, engaging is the bar.*

## 1. The story spine

A girl finds a book in a bookstore — *The Last Bell of the Listening Kingdom* — opens it, and is drawn into its world. The kingdom is fading: colors drained, flowers closed, fountains dry, denizens translucent and forgetting their names and songs. She arrives frightened and small; she leaves courageous, having saved the world, and returns to the bookstore changed.

**The cause (approved):** the kingdom's song stopped because everyone stopped listening to each other. The great bell's song carried magic through the world like a heartbeat; when denizens stopped visiting, talking, and noticing each other, the song thinned and died. The bell is the mechanism, forgetting is the cause. There is **no evil adversary**. She is a detective: she walks, talks, gathers each denizen's piece of the story, and pieces it together in her quest journal as Story Pages. Talking, creating, and repairing — listening made visible — is the cure.

**Aurelia, the First Unicorn** hides in a magical grove deep in the Thick Forest. Finding her is a climax she must earn through clues, not wandering. Aurelia gives her a **magical bracelet** and transforms her appearance into a powerful mystic. The bracelet enables life-giving repair of decaying places — little by little, through many tasks. It does not fix everything at once, and it does not explain the sickness; understanding comes from the denizens.

**Ending:** all regions healed, the bell rung again with everything she has learned, a festival of solid, bright denizens, Aurelia walking out of her grove into the village — and the girl back in the bookstore, changed.

## 2. Core loop

Walk → talk (bubbles, not modals) → learn a piece / discover a problem → it becomes a quest in the journal → help, rescue, repair → reward (item, spell, power, story) → the world visibly brightens → repeat, in any order. Quests discovered and completed = the world saved. A **Kingdom Heart** meter fills region by region.

## 3. Her powers

- **Talk to plants, animals, and flowers** from the start; each has a voice and personality (proud sunflower, shy violet, grumpy old rose, slow remembering oak). Talking is how she discovers the world.
- **Talk to ethereal denizens** — fairies, tree spirits, the River Spirit, the Moon Lady, Aurelia.
- **Create new flowers and creatures**: shape, colors, name; they persist in the save, live in the world, remember her, talk to her. Recorded in a Book of Creations.
- **Repair decay** with the bracelet (Mend), only after Aurelia.
- **Spells**, unlimited casts, learned/earned (see §7).

## 4. Regions (any order after the bracelet; small kindnesses before it)

| Region | Decay | Heart-place | Reward |
|---|---|---|---|
| Lantern Village (start) | fairy houses dark, market closed, fountain dry | relight the Great Lantern | fairy market opens |
| Rainbow Meadows | flowers grey/closed, rainbows stop halfway | wake the Mother Sunflower | Seedling (create flowers) |
| The Thick Forest | bare trees, overgrown paths, fireflies gone; Aurelia's grove hidden inside | wake the oldest oak | Untangle; tree spirits return |
| Mirror Lake & River | still dull water, koi gone, River Spirit faded | restart the waterfall | Dewdrop (shape water) |
| Crystal Cave | crystals dim, baby dragon asleep and cold | relight the heart-crystal | dragon friend, later flight |
| The Silent Bell Tower | music stopped, singing birds silent | ring the great bell (multi-step) | music returns kingdom-wide |
| The Frozen Garden | frost-locked, flowers asleep under ice | Sunbeam the ice away gently | Kindling (create creatures) |
| Mushroom Hollow | folk sleepy, bakery cold, paths dark | relight the hearth | binocular quest chain starts |
| Starlit Shore | stars missing, Moon Lady faded (night region) | return the fallen stars | Firefly Lantern, starlight magic |
| Canopy Village (Lothlórien-like) | lights out up high among huge sky-trees | relight the canopy lanterns | leaf-glider / bridges |

Healed places stay healed and keep growing; her created flowers spread there, creatures move in.

## 5. Denizens

- **Everyday talkative:** rabbits, deer, foxes, owls, frogs, hedgehogs; sunflowers, violets, daisies, roses; trees as slow historians.
- **Folk:** fairies of Lantern Village (market), mushroom folk (bakery, paths), the Owl Librarian (Book of Creations; loses the magic glasses).
- **Magical creatures:** a shy unicorn herd (trust earned, riding later; Aurelia is their ancestor), baby dragon, moon rabbits and fox spirits (visible only through magic glasses), fireflies, singing birds, rainbow-leaping koi.
- **Ethereal:** tree spirits at dusk, River Spirit (teaches water magic), Moon Lady (night, starlight), Aurelia (half light herself).
- Every denizen can be faded by decay; rescue is visible — color, light, and memory return. Each type has a job: folk give quests/story, creatures are friends/rewards, ethereal beings teach spells and hold the big story. **Per-creature behavior profiles** — defined patterns, purposeful movement, nothing spinning or wandering aimlessly.

## 6. Quests

Zelda-like side quests in any order; some sequential and multi-step; quest log with statuses; **a reward at the end of every quest**; some quests grant world-shaping powers. Types: rescue denizens, help others do what they can't, repair decaying places, find lost things, detective clue chains (especially finding Aurelia). Story Pages accumulate in the journal in her own words. Houses/interiors are purposeful: someone home with information, an item, a chest — or empty (fine), locked, or nobody home at night; knocking at 3 a.m. is unwelcome. Purposeful choices with some randomness, no filler.

## 7. Spells (unlimited, learned/earned)

- Life/growth: **Bloom, Mend** (bracelet), **Raincall, Sunbeam**
- Knowing: **Whisper** (starting talk power), **Heartglow** (see feelings/needs)
- Creating: **Seedling** (flowers), **Kindling** (creatures), **Dewdrop** (water)
- Moving: **Featherfall** (no fall harm ever), **Windstep**, **Firefly Lantern**
- Helping: **Lift, Soothe, Untangle**
- (True Sight dropped — the magic glasses own hidden-seeing.)

## 8. Items, treasure, shops

Unlimited item bag; items have counts (100 → use one → 99) and work only in appropriate ways. Treasure chests throughout the world hold gems, gold, rubies, sapphires — pieces of lost light, spent at shops (healing, magic, clothes, seeds, lantern oil, cloaks). Earned items include the **magical binocular** (quest-earned; sees far and names what it sees), **magic glasses** (hidden creatures/paths/entrances; grow stronger over time), a compass that points to wonder, a bottomless watering can, seven-league slippers, a starlight jar, a self-drawing map, a quest ribbon.

## 9. Character

She **names herself** at the start, Zelda-style. Customizable appearance (Terra customizer lineage); transformation into a mystic when Aurelia gives the bracelet. No fail state: no enemies, no timers, nothing scary. Decay reads sad and sleepy, never gross.

## 10. Terra Engine architecture

Three layers. Rule: if a second world could use it, it's a plugin; if only this story uses it, it's content (data, not code).

- **Core (every world):** rendering, terrain, day/night, weather, physics/collision, camera, controls, saves (dual-slot crash-proof), sound, movement — plus the quality bar as engine standards: clean smooth models, connected trees, purposeful behavior, checked in-world.
- **Plugins (optional, switched on per game):** dialogue (talk bubbles, choices, memory), quest (log, statuses, chains, rewards, Story Pages), inventory (bag, counts, use-rules, chests, currency, shops), behavior profiles, interiors (doors, houses, furniture), creation (persistent flowers/creatures), magic (reusable spell effects), hidden-layer (magic-glasses view).
- **Content:** Aurelia, the song story, regions, denizens, quests, bracelet — data files.

Quality bar is above Hell Creek, insisted by Akito: smooth clean models (a fairy reads as a fairy), no geometric monstrosities, no detached parts, smooth purposeful behavior, verified in the world from the player's view — builder claims and contact sheets do not override playtest.

## 11. Phases (iterative; each playable, playtested, adjusted)

0. This spec.
1. Engine plugins one at a time (dialogue → quest/journal → inventory → interiors), proven in a small test area.
2. One region beautifully: Lantern Village edge + forest piece. Alyssa playtests; fix quality here, cheap.
3. The Aurelia arc: bookstore opening → clues → grove → bracelet → transformation → Mend.
4. Regions in waves; canopy village; creation, glasses, binocular.
5. Ending: bell, festival, bookstore return; polish, sound, performance.

## 12. First playable slice (building now)

Bookstore opening + name-your-character + Lantern Village edge + forest piece: walk; talk bubbles with yes/no choices and repeatable dialogue (fairy, flower, tree, animal); one small quest chain with quest log/status/reward; one decayed place visibly repaired; treasure chest + inventory with counts; ambient magic sound. Mobile + desktop, landscape, PWA, silent autosave. Repo `718labs/last-bell`, https://718labs.github.io/last-bell/.

## 13. Open questions

- Creation mechanic: mix-and-match parts vs. draw/describe vs. magic seed (asked, unanswered).
- Magic glasses: full reveal early vs. growing strength (creatures → paths → entrances).
- Kingdom/game naming beyond the book title; slug `last-bell` assumed.
- Alyssa's device for playtest performance target; voice acting vs. text bubbles (text assumed).
- How much of the bookstore is playable vs. opening scene.

## lb00048 — terrain map / audit / edge / paths (Dec 30, 2026)

- Terrain map is **Terra Engine core**: render height/biome/water/forest/
  paths/regions from world data to canvas; visited reveals detail and
  names; unvisited is fogged terrain, never placeholder circles; houses +
  owners + lit lanterns + player marker/facing; zoom/pan (drag, wheel,
  pinch, buttons). Hell Creek map is the reference standard.
- Ground must cover beyond playable bounds (skirt/apron) and never be
  distance-culled; trees align to terrain; world edge is natural
  (mountains/sea/forest) with a Wick line, never an invisible wall.
- Every building: door + windows on all sides + garden + owner, or it is
  removed. No decorative doorless buildings. Interior pads render only
  from inside.
- Forest routes: minimum clearance from route segments, wide winding
  clue path through Hidden Forest with markers, minimum tree spacing,
  collider sliding (no trapping). Walkability pathfinding test required:
  spawn → Fern → grove.
- Signs: plain player language with directions/what to do. Pickups:
  collectible + name label + prompt priority + bag count + use, or removed;
  nothing looks collectible but does nothing. Every creature talkable with
  name in prompt. Objective: always-visible next step + compass arrow/
  distance + map marker + journal next step + Wick hint on demand/idle.
- Canopy villages: truly huge trees (~20x girth), homes IN the canopy on
  walkable platforms/bridges, lift + stair access, platform height system
  with smooth falls. Landmarks/houses/signs keep tree-free sightline
  clearings. No dead prompts: gated items are collectible now or the
  prompt states the lock plainly; E-simulation test required.
