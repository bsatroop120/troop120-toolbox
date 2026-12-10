"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {chromium}=require("playwright");
const {linkedAssets}=require("./active-assets.cjs");
const html=fs.readFileSync("docs/index.html","utf8");
const css=linkedAssets(html).filter(p=>p.endsWith(".css")).map(p=>fs.readFileSync(path.join("docs",p),"utf8"));
const palettes={
 "forest":[[23,63,45],[14,48,34],[219,232,213]],
 "blue-ridge":[[38,62,85],[28,48,68],[220,230,239]],
 "riverstone":[[37,77,80],[23,59,61],[217,233,231]],
 "mountain-slate":[[55,67,78],[40,52,61],[224,229,233]],
 "olive-trail":[[66,74,48],[48,57,33],[229,232,214]],
 "cedar":[[82,64,51],[62,46,36],[238,228,217]],
 "burgundy":[[84,47,58],[61,35,44],[239,222,228]],
 "heather":[[72,65,87],[51,46,67],[232,225,239]],
 "denim-linen":[[79,112,138],[40,62,80],[229,237,243]]
};
const rgb=a=>"rgb("+a.join(", ")+")";
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1280,height:850}});
  await page.setContent('<main class="workspace"><div id="workspace" class="workspace-grid"><aside class="sidebar" id="troop-sidebar"><div class="sidebar-sticky"><nav id="navigation"><button id="normal">Dashboard</button><button id="selected" aria-current="page">My Advancement</button></nav><a class="scoutbook-quick-link" id="scoutbook-plus-link">Scoutbook Plus</a></div></aside><section class="panel">Fixture</section></div></main>');
  for(const content of css)await page.addStyleTag({content});
  const get=()=>page.evaluate(()=>{
   const style=id=>getComputedStyle(document.querySelector(id));
   return {outer:style("#troop-sidebar").backgroundImage,inner:style(".sidebar-sticky").backgroundImage,selected:style("#selected").backgroundColor,selectedText:style("#selected").color,normalText:style("#normal").color,shortcut:style("#scoutbook-plus-link").backgroundColor};
  });
  let original;
  for(const width of [1280,900]){
   await page.setViewportSize({width,height:850});
   for(const key of [...Object.keys(palettes),"forest"]){
    await page.evaluate(key=>{if(key==="forest")document.documentElement.removeAttribute("data-basecamp-theme");else document.documentElement.dataset.basecampTheme=key;},key);
    const a=await get(),[shell,deep,selected]=palettes[key];
    assert.equal(a.outer,a.inner,width+" "+key+" inner/outer match");
    assert.ok(a.inner.includes(rgb(shell))&&a.inner.includes(rgb(deep)),key+" gradient");
    assert.equal(a.selected,rgb(selected),key+" selected item");
    assert.equal(a.selectedText,key==="forest"?"rgb(23, 59, 50)":rgb(deep));
    assert.equal(a.normalText,key==="forest"?"rgb(241, 245, 236)":"rgb(244, 245, 246)");
    if(!original)original=a.shortcut;
    assert.equal(a.shortcut,original,key+" preserves gold Scoutbook shortcut");
   }
  }
  console.log("All nine schemes and default restoration verified at both desktop widths.");
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
