"use strict";
// Select the exact versions referenced by index.html, never the highest version.
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const docs=path.join(__dirname,"..","docs");
const html=fs.readFileSync(path.join(docs,"index.html"),"utf8");
function linkedAssets(markup){
 return [...markup.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)=["']\.\/([^"'?#]+)(?:[?#][^"']*)?["'][^>]*>/gi)].map(m=>m[1]);
}
const linked=linkedAssets(html);
function activeAsset(family,ext="js"){
 assert.match(family,/^[a-z0-9-]+$/);assert.ok(["js","css"].includes(ext));
 const pattern=new RegExp("^"+family+"-v\\d+\\."+ext+"$");
 const matches=linked.filter(p=>pattern.test(p));
 assert.equal(matches.length,1,"Expected exactly one active "+family+"."+ext+" in index.html; got "+matches.join(", "));
 assert.ok(fs.existsSync(path.join(docs,matches[0])),"Missing linked asset "+matches[0]);
 return matches[0];
}
module.exports={activeAsset,linkedAssets};
