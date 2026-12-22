"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const context={window:{}};
vm.runInNewContext(fs.readFileSync(require.resolve("../docs/administration-layout-v3.js"),"utf8"),context);
const {relocateButton}=context.window.BasecampNavigationPlacement;
function fixture(){
 const a={id:"a",label:"A",display:"page",roles:["parent"],kind:"tool",target:"annual-calendar",hidden:true};
 const b={id:"b",display:"page"},c={id:"c",display:"page"};
 return {a,b,c,item:{sections:[{id:"one",display:"both",buttons:[a,b]},{id:"two",display:"page",buttons:[c]},{id:"nav",display:"nav",buttons:[]}]}};
}
test("move between compatible sections preserves identity and settings",()=>{
 const {a,b,c,item}=fixture();
 assert.equal(relocateButton(item,"a","two","c"),true);
 assert.deepEqual(item.sections[0].buttons,[b]);
 assert.deepEqual(item.sections[1].buttons,[a,c]);
 assert.equal(item.sections[1].buttons[0],a);
 assert.equal(a.target,"annual-calendar");assert.deepEqual(a.roles,["parent"]);assert.equal(a.hidden,true);
});
test("reject incompatible or unknown destinations without mutation",()=>{
 const {item}=fixture();const before=JSON.stringify(item);
 assert.equal(relocateButton(item,"a","nav"),false);
 assert.equal(relocateButton(item,"a","missing"),false);
 assert.equal(relocateButton(item,"a","two","missing"),false);
 assert.equal(relocateButton(item,"missing","two"),false);
 assert.equal(JSON.stringify(item),before);
});
test("moving back to original position restores exact serialized layout",()=>{
 const {item}=fixture();const before=JSON.stringify(item);
 assert.equal(relocateButton(item,"a","one","a"),false);
 assert.equal(relocateButton(item,"a","two"),true);
 assert.equal(relocateButton(item,"a","one","b"),true);
 assert.equal(JSON.stringify(item),before);
});
test("append and reorder correctly within a single section",()=>{
 const {a,b,item}=fixture();
 assert.equal(relocateButton(item,"a","one"),true);
 assert.deepEqual(item.sections[0].buttons,[b,a]);
 assert.equal(relocateButton(item,"a","one"),false);
 assert.equal(relocateButton(item,"a","one","b"),true);
 assert.deepEqual(item.sections[0].buttons,[a,b]);
});
