"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const {activeAsset}=require("./active-assets.cjs");
const source=fs.readFileSync("docs/"+activeAsset("mobile-preview-start"),"utf8");
function run({ua="",query="",local={},session={},standalone=false}={}){
 const store=o=>({getItem:k=>o[k]??null,setItem:(k,v)=>o[k]=v});
 const document={documentElement:{dataset:{}},head:{append(){}},createElement:()=>({})};
 vm.runInNewContext(source,{URLSearchParams,document,location:{search:query},navigator:{userAgent:ua,standalone},window:{matchMedia:()=>({matches:false})},localStorage:store(local),sessionStorage:store(session)});
 return {mobile:document.documentElement.dataset.mobilePreview==="true",local,session};
}
test("Phone defaults and explicit view preference survive navigation",()=>{
 assert.equal(run({ua:"iPhone"}).mobile,true);
 assert.equal(run({ua:"Mozilla Android Mobile"}).mobile,true);
 assert.equal(run({ua:"Mozilla Android"}).mobile,false);
 assert.equal(run({ua:"Desktop"}).mobile,false);
 const local={},session={};run({ua:"iPhone",query:"?mobile=0",local,session});
 assert.equal(run({ua:"iPhone",local,session:{}}).mobile,false);
 run({query:"?mobile=1",local,session});
 assert.equal(run({ua:"Desktop",local,session}).mobile,true);
 assert.equal(run({standalone:true}).mobile,true);
});
test("QR and copy link use the current unit origin and path",()=>{
 const source=fs.readFileSync("docs/portable-mobile-qr-v1.js","utf8"),images=[{}],buttons=[],encoded=[];
 const doc={querySelectorAll:s=>s.startsWith("img")?images:buttons};
 const window={location:{href:"https://unit.example/pack/dashboard?foo=bar"},qrcode:()=>({addData:v=>encoded.push(v),make(){},createDataURL:()=>"data:image/gif;base64,AA=="})};
 vm.runInNewContext(source,{document:doc,window,URL});
 assert.deepEqual(encoded,["https://unit.example/pack/?mobile=1"]);
 assert.match(images[0].src,/^data:image/);
});
