"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs");
const source=fs.readFileSync("docs/"+require("./active-assets.cjs").activeAsset("dashboard"),"utf8");
function fixture(){
 const nodes={},requests=[],window={},state={unit:"one",generation:1,allowed:true,ids:["a"]};
 const document={hidden:false,addEventListener(name,fn){this[name]=fn;},createElement:()=>({
  dataset:{},children:[],append(...children){this.children.push(...children);},replaceChildren(...children){this.children=children;},
  querySelectorAll(){return [];},addEventListener(){},setAttribute(){}
 })};
 const el=id=>nodes[id]??=document.createElement();
 vm.runInNewContext(source,{window,document});
 const client={rpc:async()=>({data:{items:[{sections:[{buttons:state.ids.map((id,i)=>({id,label:id,icon:"book",kind:"google-folder",dashboard:true,dashboardOrder:i+1,dashboardOpenBehavior:"newest-file"}))}]}]}}),
 functions:{invoke:(_,args)=>new Promise(resolve=>requests.push({resolve,body:args.body}))}};
 const dashboard=window.createBasecampDashboard({client,el,icon:()=>"",getUnit:()=>state.unit,getGeneration:()=>state.generation,assignmentAvailable:()=>state.allowed});
 return {state,document,requests,refresh:dashboard.refreshConfiguredCards,
 card:i=>el("dashboard-configurable-cards").children[i],
 finish:async(i,name)=>{requests[i].resolve(name?{data:{file:{id:name,name,url:"https://example.invalid"}}}:{error:{status:403}});await new Promise(setImmediate);}};
}
const label=card=>card.children[1].children[0].children[0].textContent;
test("navigation readiness preserves an in-flight file on identical layout refresh",async()=>{
 const f=fixture();f.state.allowed=false;await f.refresh();assert.equal(f.card(0),undefined);
 f.state.allowed=true;await f.refresh();const first=f.card(0);await f.refresh();
 assert.equal(f.requests.length,1);await f.finish(0,"Minutes");assert.equal(label(f.card(0)),"Minutes");assert.equal(f.card(0),first);
});
test("replacement cards load independently and ignore prior session results",async()=>{
 const f=fixture();await f.refresh();f.state.unit="two";f.state.generation++;f.state.ids=["a","b"];await f.refresh();
 assert.equal(f.requests[1].body.unit_id,"two");await f.finish(2,"Agenda");assert.equal(label(f.card(1)),"Agenda");
 await f.finish(1,null);await f.finish(0,"Private");assert.equal(label(f.card(0)),"File unavailable");
});
test("hidden tab resumes immediately and busy cards do not block siblings",async()=>{
 const f=fixture();f.document.hidden=true;f.state.ids=["a","b"];await f.refresh();assert.equal(f.requests.length,0);
 f.document.hidden=false;f.document.visibilitychange();await f.finish(1,"First");f.document.visibilitychange();
 assert.equal(f.requests.length,3);assert.equal(f.requests[2].body.button_id,"b");await f.finish(2,"Second");assert.equal(label(f.card(1)),"Second");
});
