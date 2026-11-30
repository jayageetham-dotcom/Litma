// mergeOnline on sample.tsv with Google's first answers (google.txt): top-1/top-3 before and after, and every list whose first changed.
import fs from "node:fs";
const ROOT = new URL("../..", import.meta.url).pathname.replace(/\/$/, "");
const lab=ROOT + "/scripts/manglish-lab/";
const R = await import(ROOT + "/packages/shared/src/manglish-rank.ts");
const rk = R.createManglishRanker(R.parseWordList(fs.readFileSync(ROOT + "/apps/web/public/dict/manglish-words.txt", "utf8")));
const s=fs.readFileSync(lab+"sample.tsv","utf8").trim().split("\n").map(l=>l.split("\t"));
const g=fs.readFileSync(lab+"google.txt","utf8").trim().split(/\s+/).map(w=>w.replace(/‌|‍/g,""));
let b1=0,a1=0,a3=0,b3=0,changed=[];
s.forEach(([ml,en],i)=>{ if(!g[i]) return; const off=rk.suggest(en,8); const before=[...new Set([g[i],...off])]; const after=R.mergeOnline(en,[g[i]],off,(w)=>rk.rankOf(w)>=0);
 if(before[0]===ml)b1++; if(after[0]===ml)a1++; if(before.slice(0,3).includes(ml))b3++; if(after.slice(0,3).includes(ml))a3++; if(after[0]!==before[0]) changed.push(`${en}: ${before.slice(0,3).join(" ")} → ${after.slice(0,3).join(" ")} (truth ${ml})`); });
console.log({rows:s.length,beforeTop1:b1,afterTop1:a1,beforeTop3:b3,afterTop3:a3}); console.log(changed.join("\n"));
