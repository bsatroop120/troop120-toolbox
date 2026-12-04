"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const docs=path.join(__dirname,"../docs");
test("All active application stylesheet backgrounds use the shared off-white surface, with functional white exceptions",()=>{
 const html=fs.readFileSync(path.join(docs,"index.html"),"utf8");
 const names=[...html.matchAll(/<link[^>]+href="\.\/([^"]+\.css)"/g)].map(m=>m[1]);
 assert.ok(names.length>=50);
 const white=/(^|;)\s*(?:\/\*[\s\S]*?\*\/\s*)*background(?:-color)?\s*:\s*(?:#(?:ffffffff|ffffff|fff)|white|rgb\(\s*255(?:\s*,\s*|\s+)255(?:\s*,\s*|\s+)255\s*\)|rgba\(\s*255\s*,\s*255\s*,\s*255\s*,\s*1(?:\.0+)?\s*\))(?=\s*(?:!important\s*)?(?:;|$))/i;
 const preserved=/(?:print-mode|print-sheet|(?:^|[\s>])#(?:meal|packing|event-information)-print\b|meeting-word-paper|orientation-(?:slide|brand)\b|:(?::)?(?:before|after)\b|(?:^|[\s>])(?:img|svg|canvas|video)(?:[.#:\[\s>,]|$)|(?:qr|barcode)[-\w]*\b)/i;
 let replaced=0,kept=0;
 for(const name of names){
  const css=fs.readFileSync(path.join(docs,name),"utf8");
  replaced+=(css.match(/var\(--basecamp-ui-surface,#faf8f3\)/g)||[]).length;
  for(const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)){
   const selector=m[1].replace(/\/\*[\s\S]*?\*\//g,"").trim();
   if(white.test(m[2])){assert.ok(preserved.test(selector),name+": unexpected pure white surface "+selector);kept++;}
  }
 }
 assert.ok(replaced>=70,"Site-wide replacement must cover shared surfaces");
 assert.ok(kept>=6,"Preserve functional whites");
 const base=names.find(n=>/^styles-v\d+\.css$/.test(n));
 const css=fs.readFileSync(path.join(docs,base),"utf8");
 assert.match(css,/:root\{--basecamp-ui-surface:#faf8f3\}/);
 assert.match(css,/@media print\{:root\{--basecamp-ui-surface:#fff\}\}/);
});
