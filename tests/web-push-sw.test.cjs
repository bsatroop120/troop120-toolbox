"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs");
const source=fs.readFileSync("docs/basecamp-push-sw.js","utf8");
function fixture(){
 const handlers={},notifications=[],opened=[];
 const self={addEventListener:(name,fn)=>handlers[name]=fn,registration:{scope:"https://example.invalid/troop/",showNotification:async(title,options)=>notifications.push({title,options})},clients:{matchAll:async()=>[],openWindow:async url=>opened.push(url)}};
 vm.runInNewContext(source,{self,URL,Object});
 async function fire(name,event){let pending;handlers[name]({...event,waitUntil:p=>pending=p});await pending;}
 return {handlers,notifications,opened,fire};
}
test("only static private-safe categories; no fetch/cache handler",async()=>{
 const f=fixture();assert.deepEqual(Object.keys(f.handlers).sort(),["notificationclick","push"]);
 await f.fire("push",{data:{json:()=>({category:"chat_message",body:"private youth data",url:"https://evil.invalid",sender:"name"})}});
 assert.equal(f.notifications.length,1);
 const serialized=JSON.stringify(f.notifications[0]);assert.match(serialized,/New chat message/);assert.doesNotMatch(serialized,/private youth data|evil.invalid|sender/);
 await f.fire("push",{data:{json:()=>({category:"__proto__"})}});await f.fire("push",{data:{json:()=>{throw Error("bad");}}});
 assert.equal(f.notifications.length,1);
});
test("notification clicks use only same-scope routes",async()=>{
 const f=fixture();let closed=false;
 await f.fire("notificationclick",{notification:{close(){closed=true;},data:{route:"chat",url:"https://evil.invalid"}}});
 assert.equal(closed,true);assert.equal(f.opened[0],"https://example.invalid/troop/?mobile=1&push=chat");
 await f.fire("notificationclick",{notification:{close(){},data:{route:"https://evil.invalid"}}});
 assert.equal(f.opened[1],"https://example.invalid/troop/?mobile=1");
});
