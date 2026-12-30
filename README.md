# The Last Bell of the Listening Kingdom

A gentle magical 3D world for Alyssa (8), built on Terra Engine (vendored
Three.js + dual-slot crash-proof SaveSystem). Designed with Akito, Dec 30, 2026.
Full design: [SPEC.md](SPEC.md).

**Play:** https://718labs.github.io/last-bell/ (landscape; installable PWA)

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

## Tech notes

- Plain materials only, no custom shader injection (Desktop Safari lesson
  from Hell Creek hc00018); `preserveDrawingBuffer` on.
- Vendored: `vendor/three.module.min.js`,
  `vendor/terra/engine-state/` (SaveSystem). Hell Creek's coupled
  engine-core was not forked; game code is clean in `src/main.js`.
- Versioned service-worker cache (`lb00001`); bump VERSION in `sw.js` and the
  `?v=` strings in `index.html` together on each release.
