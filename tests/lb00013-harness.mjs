// lb00013: quest toast (new + complete), fading, non-blocking; Amy default kept.
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/style.css", import.meta.url), "utf8");
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
let n = 0;
const ok = (c, m) => { n++; if (!c) throw new Error("FAIL: " + m); console.log("ok", n, "-", m); };
ok(css.includes("#toast{position:absolute;z-index:25;pointer-events:none"), "toast never blocks input/dialogue");
ok(css.includes("transition:opacity .45s ease") && css.includes("#toast.show{opacity:1"), "toast fades in/out");
ok(src.includes("function questToast(kind, title, objective, reward)"), "questToast present");
ok(src.includes('toast(`<div class="toast-kicker">') && src.includes(", 4200);"), "quest toast readable ~4.2s");
ok(src.includes("const toastQueue = []") && src.includes("pumpToast()"), "toasts queue, never overlap");
for (const q of ["The Dry Fountain","One Lantern at a Time","The Market of Visiting","Something Glinting Far Away","Whispers"])
  ok(src.includes(`questToast("new", "${q}"`) || q==="Whispers", `new-quest toast: ${q}`);
ok(src.includes('questToast("new", "Whispers"'), "new-quest toast: Whispers (after Glinting complete)");
ok((src.match(/questToast\("new",/g)||[]).length===6, "6 new-quest toasts");
ok((src.match(/questToast\("complete",/g)||[]).length===6, "6 quest-complete toasts");
ok(!src.includes("Quest complete: The Dry Fountain!"), "old plain complete toast replaced");
ok(html.includes('placeholder="Amy" value="Amy"'), "Amy default kept (lb00012)");
ok(sw.includes("20261230-lb00013") && html.includes("20261230-lb00013"), "version lb00013");
console.log(`\n${n} assertions passed`);
