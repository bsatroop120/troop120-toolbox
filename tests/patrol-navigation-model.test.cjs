"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const nav=require("../docs/patrol-navigation-v1.js");
test("role-based grouping keeps unique authorized patrols without a size limit",()=>{
 for(const count of [0,1,2,6,12,25]){
  const rows=Array.from({length:count},(_,i)=>({id:String(i),name:"Patrol "+i,active:true}));
  const parent=nav.model([...rows,...rows],["parent"],"adult");
  assert.equal(parent.patrols.length,count);assert.equal(parent.grouped,count>1);assert.equal(parent.defaultOpen,true);
  const staff=nav.model(rows,["parent","leader"],"adult");
  assert.equal(staff.patrols.length,count);assert.equal(staff.grouped,true);assert.equal(staff.defaultOpen,false);
  assert.equal(nav.model(rows,["scout"],"youth").patrols.length,count);
 }
});
test("preferences are account and unit scoped and survive a new read",()=>{
 const data=new Map(),storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)};
 const key=nav.preferenceKey("unit","actor");assert.equal(nav.readPreference(storage,key,false),false);
 nav.savePreference(storage,key,true);assert.equal(nav.readPreference(storage,key,false),true);
 assert.equal(nav.readPreference(storage,nav.preferenceKey("unit","other"),false),false);
 assert.equal(nav.readPreference({getItem(){throw Error();}},key,true),true);
});
