// lb00041 harness: M27 last page + bookstore return + post-ending.
import { readFileSync } from "node:fs";
const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
let pass=0,fail=0; const ck=(n,c)=>{if(c)pass++;else{fail++;console.log("FAIL",n);}};
ck("version", main.includes('version: "lb00041"'));
ck("quest m27", main.includes('q("m27"'));
ck("write page input", main.includes("lastPageInput") && main.includes("S.act5.lastPage = sentence"));
ck("bookstore return", main.includes("bookstoreReturn") && main.includes("SHOP_Z + 2.2"));
ck("keep or return book", main.includes('bookChoice = "kept"') && main.includes('bookChoice = "returned"'));
ck("post ending", main.includes("postEnding = true") && main.includes('id: "return-kingdom"'));
ck("festival first choice", main.includes("more festival first"));
console.log(`lb00041-harness: ${pass}/${pass+fail} passed`); process.exit(fail?1:0);
