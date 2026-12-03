"use strict";
// Inventory only. Run with network disabled, no production secrets and a disposable checkout.
const fs=require("node:fs"),path=require("node:path"),cp=require("node:child_process");
const tracked=cp.execFileSync("git",["ls-files","-z"],{encoding:"utf8",maxBuffer:8*1024*1024}).split("\0").filter(Boolean);
const published=tracked.filter(p=>p.startsWith("docs/")&&/\.(?:html?|js|css|json|webmanifest|svg|png|webp|jpe?g|ico)$/i.test(p));
const names=new Map(published.map(p=>[path.basename(p),p]));
const jsCss=published.filter(p=>/^docs\/[^/]+\.(?:js|css)$/.test(p));
const direct=new Set([...fs.readFileSync("docs/index.html","utf8").matchAll(/(?:src|href)="\.\/([^"#?]+\.(?:js|css))"/g)].map(m=>"docs/"+m[1]));
const isText=p=>/\.(?:html?|js|cjs|mjs|css|json|webmanifest|svg|ts|tsx|sql|py|sh|yml|yaml|md|txt)$/i.test(p);
const mentions=p=>{
 if(!isText(p))return [];
 const source=fs.readFileSync(p,"utf8");
 const found=new Set();
 for(const m of source.matchAll(/(?<![\w.-])([A-Za-z0-9][A-Za-z0-9._-]*\.(?:js|css|json|svg|png|webp|jpe?g|ico|webmanifest|html))(?![\w.-])/gi)){
  const file=names.get(m[1]);if(file&&file!==p)found.add(file);
 }
 return [...found].sort();
};
const roots=["docs/index.html",...published.filter(p=>p.endsWith(".webmanifest"))];
const reachable=new Set(roots),queue=[...roots];
while(queue.length){const p=queue.shift();for(const q of mentions(p))if(!reachable.has(q)){reachable.add(q);queue.push(q);}}
const protectedBy=new Map(),docMentions=new Map();
for(const p of tracked.filter(p=>!p.startsWith("stabilization/")&&p!=="STABILIZATION.md"&&p!==".github/workflows/stabilization-baseline.yml"&&(!p.startsWith("docs/")||p.endsWith(".md"))&&isText(p))){
 const dest=p.endsWith(".md")||p.endsWith(".txt")?docMentions:protectedBy;
 for(const q of mentions(p)){if(!dest.has(q))dest.set(q,[]);dest.get(q).push(p);}
}
const bytes=xs=>xs.reduce((n,p)=>n+fs.statSync(p).size,0);
const current=jsCss.filter(p=>direct.has(p));
const indirect=jsCss.filter(p=>!direct.has(p)&&reachable.has(p));
const retainedByAutomation=jsCss.filter(p=>!reachable.has(p)&&protectedBy.has(p));
const candidates=jsCss.filter(p=>!reachable.has(p)&&!protectedBy.has(p));
const groups=Object.create(null);
for(const p of candidates){const key=path.basename(p).replace(/-v\d+(?=\.)/,"");const a=groups[key]??={count:0,bytes:0};a.count++;a.bytes+=fs.statSync(p).size;}
const result={
 direct:{count:current.length,bytes:bytes(current)},
 indirect:{count:indirect.length,bytes:bytes(indirect),files:indirect},
 retainedByAutomation:{count:retainedByAutomation.length,bytes:bytes(retainedByAutomation),references:retainedByAutomation.map(p=>({file:p,referencedBy:protectedBy.get(p)}))},
 candidates:{count:candidates.length,bytes:bytes(candidates),mentionedInDocs:candidates.filter(p=>docMentions.has(p)).length,largestGroups:Object.entries(groups).sort((a,b)=>b[1].bytes-a[1].bytes).slice(0,15)},
 otherReachable:[...reachable].filter(p=>!jsCss.includes(p)).sort(),
 missingDirect:[...direct].filter(p=>!fs.existsSync(p)),
 testFiles:tracked.filter(p=>/^tests\/.*\.test\.cjs$/.test(p)).length
};
console.log("BASECAMP_DEPENDENCY_BASELINE "+JSON.stringify(result));
console.log("Conservative lexical reference scan only; dynamically assembled paths and external clients require review before deletion.");
const syntaxFailures=[];
for(const p of current.filter(p=>p.endsWith(".js"))){const r=cp.spawnSync(process.execPath,["--check",p],{encoding:"utf8",timeout:10000});if(r.status!==0)syntaxFailures.push(p);}
console.log("BASECAMP_SYNTAX_BASELINE "+JSON.stringify({node:process.version,checked:current.filter(p=>p.endsWith(".js")).length,failures:syntaxFailures}));
const results=[];
for(const p of tracked.filter(p=>/^tests\/.*\.test\.cjs$/.test(p))){
 const r=cp.spawnSync(process.execPath,["--test","--test-reporter=tap",p],{encoding:"utf8",timeout:30000,maxBuffer:4*1024*1024});
 const out=r.stdout||"";
 const metric=k=>Number(out.match(new RegExp("^# "+k+" (\\d+)\\s*$","m"))?.[1]??0);
 const oldRefs=mentions(p).filter(q=>jsCss.includes(q)&&!reachable.has(q));
 const failedNames=[...out.matchAll(/^not ok \d+ - ([^\n]+)$/gm)].map(m=>m[1].slice(0,160));
 const item={file:p,exit:r.status,tests:metric("tests"),pass:metric("pass"),fail:metric("fail"),skip:metric("skipped"),oldRefs,failedNames};
 if(r.error)item.executionError=r.error.code||r.error.name;
 if(r.status!==0)item.failureLocations=[...out.matchAll(/(?:location:|at )[^\n]*?(tests\/[a-zA-Z0-9._-]+\.cjs:\d+:\d+)/g)].map(m=>m[1]).slice(0,12);
 results.push(item);
 console.log("BASECAMP_TEST "+JSON.stringify(item));
}
const total=k=>results.reduce((n,r)=>n+r[k],0);
console.log("BASECAMP_TEST_BASELINE "+JSON.stringify({files:results.length,passedFiles:results.filter(r=>r.exit===0).length,failedFiles:results.filter(r=>r.exit!==0).map(r=>r.file),tests:total("tests"),pass:total("pass"),fail:total("fail"),skip:total("skip"),filesReferencingOldAssets:results.filter(r=>r.oldRefs.length).length}));
if(result.missingDirect.length||syntaxFailures.length||results.some(r=>r.exit!==0))process.exitCode=1;
