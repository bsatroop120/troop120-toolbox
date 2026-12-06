"use strict";
const {activeAsset}=require("./active-assets.cjs");
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const source=fs.readFileSync(path.join(__dirname,"../docs",activeAsset("advancement","js")),"utf8");
const get=(start,end)=>source.slice(source.indexOf(start),source.indexOf(end,source.indexOf(start)));
function element(tag,cls,text){return {tag,cls,text,children:[],dataset:{},value:"",readOnly:false,append(...args){this.children.push(...args)},setAttribute(k,v){this[k]=v}}}
const find=(n,tag)=>[...(n.tag===tag?[n]:[]),...n.children.flatMap(c=>typeof c==="object"?find(c,tag):[])];
function fixture(){
 const registered=[];
 const ctx={document:{createElement:element},textNode:element,SB:{requirementIndicator:s=>s?element("span","",s):null,key:s=>s,editionMatches:()=>true},registerField:(g,f)=>{f.input.readOnly=!g.editing;registered.push(f)},fields:registered,badgeRows:[],valid:()=>true,mayEditScout:()=>true,reportedPartial:()=>({}),fieldStatus:()=>{}};
 vm.createContext(ctx);vm.runInContext(get("function renderMeritRequirement(","function renderMerit(")+get("async function preparePendingMerit(","async function flush("),ctx);
 return {ctx,registered};
}
const q=(id,number)=>({id,number,hint:"Example requirement",depth:1});
const def={id:"example",title:"Example",edition:"example-2025",effective_from:"2025-01-01",source_url:"https://www.scouting.org/skills/merit-badges/all/",requirements:[q("1","1"),q("2.1","2a"),q("2.2","2b"),q("3","3")]};
test("Saved and pending partials render editable notes for incomplete, choice and unknown requirements, with completed notes locked",()=>{
 for(const pending of [true,false])for(const editing of [true,false]){
  const {ctx,registered}=fixture(),section=element("section"),g={editing},w=pending?{scout_id:"s",pendingMerit:def}:{id:"w",scout_id:"s"};
  for(const [i,state] of ["incomplete","choice",undefined,"presumed"].entries())ctx.renderMeritRequirement(section,g,w,def.requirements[i],state,i===3?{answer:"Prior completed note"}:null);
  const inputs=find(section,"textarea");assert.equal(inputs.length,4);assert.equal(registered.length,3);
  assert.equal(new Set(inputs.slice(0,3).map(x=>x.id)).size,3);
  assert.ok(inputs.slice(0,3).every(x=>x.readOnly===!editing));
  assert.equal(inputs[3].readOnly,true);assert.equal(inputs[3].value,"Prior completed note");
 }
});
test("Completed requirement with no notes does not get a writable field",()=>{
 const {ctx,registered}=fixture(),section=element("section");
 ctx.renderMeritRequirement(section,{editing:true},{scout_id:"s",pendingMerit:def},def.requirements[0],"presumed",null);
 assert.equal(find(section,"textarea").length,0);assert.equal(registered.length,0);
});
function backend(ctx,{answers=[],edition=def.edition,error=null}={}){
 const workbook={id:"w",scout_id:"s",badge_key:def.id,edition,effective_from:def.effective_from,requirements:def.requirements};
 let imports=0;
 ctx.client={rpc:async(name,args)=>{assert.equal(name,"import_toolbox_merit_badge");assert.equal(args.p_scout_id,"s");imports++;return error?{error}:{data:{id:"w"}}},from:table=>{
  const value=table==="toolbox_merit_badge_workbooks"?{data:workbook}:{data:answers};const chain={select:()=>chain,eq:()=>chain,single:async()=>value,limit:async()=>value};return chain;
 }};
 return ()=>imports;
}
function pending(ctx,registered){
 const section=element("section");for(const requirement of def.requirements.slice(0,3))ctx.renderMeritRequirement(section,{editing:true},{scout_id:"s",pendingMerit:def},requirement,"incomplete",null);
 return registered[0];
}
test("Pending notes prepare once, attach to verified workbook, and restore other saved answers",async()=>{
 const {ctx,registered}=fixture(),f=pending(ctx,registered);f.input.value="My new notes";
 const count=backend(ctx,{answers:[{requirement_id:"2.1",answer:"Earlier notes",version:2}]});
 assert.equal(await ctx.preparePendingMerit(f,1,"unit",1),true);assert.equal(count(),1);
 assert.ok(registered.every(x=>x.workbook==="w"&&x.pendingMerit===null));assert.equal(f.saved,"");assert.equal(f.input.value,"My new notes");assert.equal(f.version,0);
 assert.equal(registered[1].input.value,"Earlier notes");assert.equal(registered[1].version,2);
});
test("Failed initialization, conflicting notes, or different edition never attach unsaved answers",async()=>{
 for(const options of [{error:{message:"Unavailable"}},{edition:"different"},{answers:[{requirement_id:"1",answer:"Existing different notes",version:1}]}]){
  const {ctx,registered}=fixture(),f=pending(ctx,registered);f.input.value="My new notes";backend(ctx,options);
  await assert.rejects(ctx.preparePendingMerit(f,1,"unit",1));assert.equal(f.workbook,null);assert.equal(f.input.value,"My new notes");assert.equal(f.version,0);
 }
});
test("Pending fields use existing autosave and parent scope rather than bypassing authorization",()=>{
 assert.match(source,/for\(const q of definition\.requirements\)renderMeritRequirement/);
 assert.match(source,/if\(f\.pendingMerit\)\{/);
 assert.match(source,/!mayEditScout\(f\.scout\)/);
 assert.match(source,/save_toolbox_merit_badge_answer/);
});
