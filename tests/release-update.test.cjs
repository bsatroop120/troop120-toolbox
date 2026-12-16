"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {create,authPending}=require("../docs/release-update-v1.js");
const loaded="a".repeat(40),next="b".repeat(40),laterRelease="c".repeat(40);
function setup({id=loaded,url="https://troop120b.org/?mobile=1",online=true}={}){
 let time=123000,payload={release:loaded},requests=[],replacements=[],error=false;
 const make=tag=>({tag,children:[],hidden:false,append(...nodes){this.children.push(...nodes)},setAttribute(){},addEventListener(k,f){this[k]=f;}});
 const body=make("body"),doc={hidden:false,body,createElement:make,querySelector:()=>({content:id})};
 const win={location:{href:url,replace:u=>replacements.push(u)},navigator:{onLine:online}};
 const fetcher=async(u,options)=>{requests.push({u,options});if(error)throw Error("offline");return {ok:true,json:async()=>payload};};
 const update=create({win,doc,fetcher,now:()=>time});
 const button=label=>body.children[0].children[2].children.find(b=>b.textContent===label);
 return {update,body,doc,win,requests,replacements,button,advance:ms=>{time+=ms},release:value=>{payload={release:value}},error:value=>{error=value}};
}
test("unchanged release does not prompt; changed release offers an explicit safe reload",async()=>{
 const h=setup();await h.update.check();
 assert.equal(h.body.children.length,0);assert.equal(h.requests[0].options.cache,"no-store");
 assert.equal(h.requests[0].options.credentials,"omit");
 assert.equal(new URL(h.requests[0].u).pathname,"/release-info.json");
 h.release(next);h.advance(120000);await h.update.check();
 assert.equal(h.body.children.length,1);assert.equal(h.body.children[0].hidden,false);
 assert.equal(h.replacements.length,0,"No unsaved work discarded automatically");
 h.button("Load update").click();
 const updated=new URL(h.replacements[0]);assert.equal(updated.searchParams.get("release"),next);assert.equal(updated.searchParams.get("mobile"),"1");
});
test("later snoozes; a newer release can prompt again; malformed marker and offline leave session untouched",async()=>{
 const h=setup();h.release(next);await h.update.check();h.button("Later").click();assert.equal(h.body.children[0].hidden,true);
 h.advance(120000);await h.update.check();assert.equal(h.body.children[0].hidden,true);
 h.release(laterRelease);h.advance(120000);await h.update.check();assert.equal(h.body.children[0].hidden,false);
 h.release(loaded);h.advance(120000);await h.update.check();assert.equal(h.body.children[0].hidden,true);
 h.release("https://evil.invalid/");h.advance(120000);await h.update.check();assert.equal(h.body.children[0].hidden,true);
 h.error(true);h.advance(120000);await h.update.check();assert.equal(h.replacements.length,0);
 h.win.navigator.onLine=false;const count=h.requests.length;h.advance(120000);await h.update.check();assert.equal(h.requests.length,count);
 h.win.navigator.onLine=true;h.doc.hidden=true;await h.update.check();assert.equal(h.requests.length,count);
});
test("OAuth callback and unstamped source cannot be updated; duplicate focus events are throttled",async()=>{
 for(const url of ["https://troop120b.org/?code=fixture","https://troop120b.org/#access_token=fixture","https://troop120b.org/?error=fixture"]){
  const h=setup({url});assert.equal(authPending(new URL(url)),true);await h.update.check();assert.equal(h.requests.length,0);
 }
 assert.equal(setup({id:"development"}).update,null);
 const h=setup();await h.update.check();await h.update.check();assert.equal(h.requests.length,1);
 h.release(next);h.advance(120000);await h.update.check();h.win.location.href="https://troop120b.org/?code=fixture";h.button("Load update").click();assert.equal(h.replacements.length,0);
});
