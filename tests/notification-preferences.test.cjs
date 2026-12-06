"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const {activeAsset}=require("./active-assets.cjs");
const source=fs.readFileSync("docs/"+activeAsset("notification-preferences"),"utf8");
function setup(){
 const make=()=>({children:[],hidden:false,checked:false,disabled:false,handlers:{},append(...x){this.children.push(...x)},setAttribute(k,v){this[k]=v},addEventListener(k,v){this.handlers[k]=v}});
 const elements=new Map(),el=id=>{if(!elements.has(id))elements.set(id,make());return elements.get(id)};
 let actor="account-a",generation=1,fail=false;const calls=[],messages=[];
 const chain={select(){return this},eq(){return this},then(resolve){resolve({data:[],error:null})}};
 const ctx={window:{},document:{createElement:make,documentElement:{dataset:{mobilePreview:"false"}}}};
 // Load the real device module in desktop mode, which never prompts or
 // requests enrollment. The preference assertions remain unchanged.
 if(source.includes("createBasecampWebPush"))vm.runInNewContext(fs.readFileSync("docs/"+activeAsset("web-push-device"),"utf8"),ctx);
 vm.runInNewContext(source,ctx);
 const settings=ctx.window.createBasecampNotificationPreferences({client:{from(){return chain},async rpc(name,args){calls.push({name,...args});return {error:fail?Error("failure"):null}}},el,message:(...x)=>messages.push(x),getUnit:()=>"unit-a",getActor:()=>actor,getGeneration:()=>generation});
 const field=(row,col)=>el("notification-preferences-list").children[row].children[col].children[0];
 return {settings,field,calls,messages,fail:()=>{fail=true},changeActor:()=>{actor="account-b";generation++}};
}
const flush=()=>new Promise(resolve=>setImmediate(resolve));
test("all nine email checkboxes stay disabled and only phone preferences can be saved",async()=>{
 const h=setup();h.settings.open();await flush();
 for(let row=0;row<9;row++){
   const email=h.field(row,1),push=h.field(row,2);
   assert.equal(email.type,"checkbox");assert.equal(email.role,undefined);
   assert.equal(email.disabled,true);assert.equal(email.checked,false);
   assert.match(email["aria-label"],/Future Feature/);
   assert.equal(email.handlers.change,undefined);
   assert.equal(push.type,"checkbox");assert.equal(push.disabled,false);assert.equal(push.checked,false);
 }
 const email=h.field(0,1),push=h.field(0,2);
 push.checked=true;push.handlers.change();await flush();
 assert.equal(push.checked,true);assert.equal(email.checked,false);assert.equal(email.disabled,true);
 push.checked=false;push.handlers.change();await flush();
 assert.equal(push.checked,false);assert.equal(email.disabled,true);
 assert.deepEqual(h.calls.map(x=>[x.p_category,x.p_channel,x.p_enabled]),[["new_event","push",true],["new_event","push",false]]);
});
test("failed writes require reload, and account reset clears preference state",async()=>{
 const h=setup();h.settings.open();await flush();const push=h.field(0,2),email=h.field(0,1);
 h.fail();push.checked=true;push.handlers.change();await flush();
 assert.equal(push.checked,false);assert.equal(push.disabled,true);assert.equal(email.disabled,true);
 h.changeActor();h.settings.reset();h.settings.open();await flush();
 assert.equal(push.checked,false);assert.equal(push.disabled,false);assert.equal(email.disabled,true);
});
