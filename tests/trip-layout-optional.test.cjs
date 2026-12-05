"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const {activeAsset}=require("./active-assets.cjs");
const planner=fs.readFileSync("docs/"+activeAsset("trip-planner"),"utf8");
const designer=fs.readFileSync("docs/"+activeAsset("trip-layout-designer"),"utf8");
function fixture(){
 const elements=new Map(),el=id=>{if(!elements.has(id))elements.set(id,{addEventListener(){}});return elements.get(id);};
 const ctx={window:{}};
 vm.runInNewContext(designer,ctx);
 const sections=vm.runInNewContext(planner.match(/const sections=(\[[\s\S]*?\n \]);/)[1]);
 const defaults=JSON.parse(planner.match(/const approvedDefault=(\{[^\n]+\});/)[1]);
 const api=ctx.window.createTripLayoutDesigner({el,sections,labels:{draft:"Draft",planning:"In Planning"},canEdit:()=>true,getUnit:()=>"test",approvedDefault:defaults,getPublished:()=>({version:0,layout:defaults})});
 return {api,defaults};
}
test("optional fields and empty sections can be omitted and restored",()=>{
 const {api,defaults}=fixture();
 const modified=JSON.parse(JSON.stringify(defaults));
 modified.sections[0].fields=modified.sections[0].fields.filter(f=>f.id!=="general:packing_list");
 modified.sections[8].fields=[];
 assert.ok(api.validate(defaults));assert.ok(api.validate(modified));
 assert.equal(api.validate(modified).sections[8].fields.length,0);
 assert.ok(api.validate(defaults));
});
test("all four required metadata fields remain mandatory",()=>{
 const {api,defaults}=fixture();
 for(const id of ["general:$title","general:$start","general:$end","general:$status"]){
  const modified=JSON.parse(JSON.stringify(defaults));
  modified.sections[0].fields=modified.sections[0].fields.filter(f=>f.id!==id);
  assert.equal(api.validate(modified),null,id);
 }
});
test("duplicate, unknown and adult-only cross-section fields are still rejected",()=>{
 const {api,defaults}=fixture();
 const clone=()=>JSON.parse(JSON.stringify(defaults));
 let m=clone();m.sections[0].fields[5].id="general:$title";assert.equal(api.validate(m),null);
 m=clone();m.sections[0].fields[5].id="general:unknown";assert.equal(api.validate(m),null);
 m=clone();m.sections[0].fields[5].id="adult:trip_leader";assert.equal(api.validate(m),null);
 m=clone();m.sections[0].fields[1].column=1;assert.equal(api.validate(m),null);
});
