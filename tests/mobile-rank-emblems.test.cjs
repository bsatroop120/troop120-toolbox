"use strict";
const {activeAsset}=require("./active-assets.cjs");
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const html=fs.readFileSync("docs/index.html","utf8"),js=fs.readFileSync("docs/"+activeAsset("mobile-section-cards","js"),"utf8"),css=fs.readFileSync("docs/"+activeAsset("mobile-section-cards","css"),"utf8");
const expected={Scout:"scout",Tenderfoot:"tenderfoot","Second Class":"second-class","First Class":"first-class",Star:"star",Life:"life",Eagle:"eagle"};
test("Every rank maps to its own valid locally hosted patch, while Overview retains a generic icon",()=>{
 const start=js.indexOf("  const rankEmblems="),end=js.indexOf("  function decorate(s)",start);
 assert.ok(start>=0&&end>start);
 const make=(tag,className)=>({tag,className,setAttribute(){},addEventListener(name,fn){this[name]=fn},replaceWith(x){this.replacement=x}});
 const ctx={make,icon:key=>({generic:key})};
 vm.runInNewContext(js.slice(start,end)+"\nthis.rankIcon=rankIcon;",ctx);
 const files=new Set();
 for(const [rank,file] of Object.entries(expected)){
  assert.ok(html.includes('data-rank="'+rank+'"'));
  const img=ctx.rankIcon(rank);
  assert.equal(img.tag,"img");assert.equal(img.alt,"");assert.equal(img.width,48);assert.equal(img.height,60);assert.equal(img.src,"./rank-emblems/"+file+".webp");
  const raw=fs.readFileSync("docs/"+img.src);assert.equal(raw.subarray(0,4).toString(),"RIFF");assert.equal(raw.subarray(8,12).toString(),"WEBP");
  files.add(require("node:crypto").createHash("sha256").update(raw).digest("hex"));
  img.error();assert.equal(img.replacement.generic,"rank");
 }
 assert.equal(files.size,7);
 assert.equal(ctx.rankIcon("rank-overview").generic,"rank");
});
test("Rank emblems are mobile-only decorations; progress and ordinary button handlers are retained",()=>{
 assert.match(js,/if\(document\.documentElement\.dataset\.mobilePreview!=="true"\)return/);
 assert.match(js,/item\.prepend\(item\.dataset\.rank\?rankIcon\(item\.dataset\.rank\):icon\(key\)\)/);
 assert.match(css,/body\.mobile-basecamp #workspace>#advancement-navigation nav\[aria-label="Rank advancement"\]>button>\.mobile-card-icon\.mobile-rank-emblem\{[^}]*width:48px;height:60px;[^}]*object-fit:contain/);
 assert.match(css,/mobile-rank-has-progress:has\(>\.mobile-rank-emblem\)\{min-height:138px\}/);
 const advancement=fs.readFileSync("docs/"+activeAsset("advancement","js"),"utf8");
 assert.match(advancement,/mobile-rank-percent/);
});
