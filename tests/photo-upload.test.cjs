"use strict";
const {activeAsset}=require("./active-assets.cjs");
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
const html=fs.readFileSync("docs/index.html","utf8"),app=fs.readFileSync("docs/"+activeAsset("app-email-auth","js"),"utf8"),js=fs.readFileSync("docs/"+activeAsset("photo-upload","js"),"utf8"),css=fs.readFileSync("docs/"+activeAsset("photo-upload","css"),"utf8");
test("Upload Photos belongs to the album heading and opens the configured external album safely",()=>{
 assert.match(html,/<div class="photos-heading-actions">[^\n]*<a id="photos-upload" title="Upload Photos"[^>]*target="_blank" rel="noopener noreferrer" hidden>/);
 assert.match(css,/#photos-panel #photos-upload\[hidden\]\{display:none!important\}/);
 assert.match(app,/void photoUpload\.load\(\)/);
 assert.match(app,/photoUpload\.reset\(\)/);
});
test("Only a validated member destination is displayed; reset and stale replies cannot expose it",async()=>{
 class Node{
  constructor(){this.hidden=false;this.open=false;this.value="";this.textContent="";this.disabled=false;this.handlers={};}
  addEventListener(name,fn){this.handlers[name]=fn}
  removeAttribute(name){delete this[name]}
  showModal(){this.open=true}
  close(){this.open=false}
 }
 const nodes=new Map(),el=id=>{if(!nodes.has(id))nodes.set(id,new Node());return nodes.get(id)};
 let unit="unit",gen=1,admin=false,result="https://photos.app.goo.gl/FictionalContribution";
 const calls=[],client={rpc:async(name,args)=>{calls.push({name,args});return name==="get_toolbox_photo_upload_url"?{data:result}:{error:null}}};
 const window={};new Function("window",js)(window);
 const ctrl=window.createBasecampPhotoUpload({client,el,getUnit:()=>unit,getGeneration:()=>gen,canManage:()=>admin});
 await ctrl.load();assert.equal(el("photos-upload").href,result);assert.equal(el("photos-upload").hidden,false);assert.equal(el("photos-upload-settings").hidden,true);
 result="https://example.invalid";await ctrl.load();assert.equal(el("photos-upload").hidden,true);assert.equal(el("photos-upload").href,undefined);
 admin=true;ctrl.paint();assert.equal(el("photos-upload-settings").hidden,false);
 el("photos-upload-settings").handlers.click();assert.equal(el("photo-upload-dialog").open,true);
 el("photo-upload-url").value="https://photos.app.goo.gl/FictionalNew";
 await el("photo-upload-form").handlers.submit({preventDefault(){}});
 assert.equal(calls.at(-1).name,"save_toolbox_photo_upload_url");assert.equal(el("photos-upload").href,"https://photos.app.goo.gl/FictionalNew");
 let finish;client.rpc=()=>new Promise(r=>finish=r);
 const pending=ctrl.load();gen++;unit=null;ctrl.reset();finish({data:"https://photos.app.goo.gl/FictionalOld"});await pending;
 assert.equal(el("photos-upload").hidden,true);assert.equal(el("photos-upload").href,undefined);assert.equal(el("photos-upload-settings").hidden,true);
});
