"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const source=fs.readFileSync("docs/mobile-icon-badge-v1.js","utf8");
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function setup({installed=true,permitted=true,supported=true}={}){
 const calls=[],window={};vm.runInNewContext(source,{window});
 const nav=supported?{async setAppBadge(n){calls.push(n)},async clearAppBadge(){calls.push(0)}}:{};
 const badge=window.createBasecampIconBadge({navigator:nav,installed:()=>installed,permitted:()=>permitted});
 return {badge,calls,nav,create:window.createBasecampIconBadge};
}
test("installed and permitted app applies exact unread count and clears at zero",async()=>{
 const {badge,calls}=setup();badge.update(5);await flush();badge.update(2);await flush();badge.update(0);await flush();
 assert.deepEqual(calls,[5,2,0]);
});
test("unsupported or noninstalled apps do not attempt to show a badge; permission not granted clears",async()=>{
 for(const opts of [{installed:false},{supported:false}]){
  const {badge,calls}=setup(opts);badge.update(5);await flush();assert.deepEqual(calls,[]);
 }
 const {badge,calls}=setup({permitted:false});badge.update(5);await flush();assert.deepEqual(calls,[0]);
});
test("invalid counts clear the badge, platform rejection does not stop later updates",async()=>{
 const {badge,calls,nav}=setup();badge.update(-1);await flush();badge.update(NaN);await flush();
 nav.setAppBadge=async()=>{throw Error("unsupported")};badge.update(7);await flush();
 nav.setAppBadge=async n=>calls.push(n);badge.update(3);await flush();assert.deepEqual(calls,[0,0,3]);
});
test("a delayed platform write cannot restore an old account badge after reset",async()=>{
 const calls=[],{create}=setup();let resolveFirst;
 const badge=create({navigator:{setAppBadge(n){calls.push(n);return new Promise(resolve=>{resolveFirst=resolve})},async clearAppBadge(){calls.push(0)}},installed:()=>true,permitted:()=>true});
 badge.update(5);badge.update(4);badge.update(0);assert.deepEqual(calls,[5]);resolveFirst();await flush();assert.deepEqual(calls,[5,0]);
});
