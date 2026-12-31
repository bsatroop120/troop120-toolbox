"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs");
const source=fs.readFileSync("docs/"+require("./active-assets.cjs").activeAsset("dashboard"),"utf8");
function fixture(cached=false){
 const nodes={},requests=[],window={},state={unit:"one",generation:1,allowed:true,ids:["a"],now:0,counts:12},calls=[],opened=[];
 const document={hidden:false,addEventListener(name,fn){this[name]=fn;},createElement:()=>({
  dataset:{},children:[],append(...children){this.children.push(...children);},replaceChildren(...children){this.children=children;},
  querySelectorAll(){return [];},querySelector(){return document.createElement();},addEventListener(name,fn){this[name]=fn;},setAttribute(){},removeAttribute(){},toggleAttribute(){}
 })};
 const el=id=>nodes[id]??=document.createElement();
 vm.runInNewContext(source,{window,document});
 let cache=null;
 if(cached){
  vm.runInNewContext(fs.readFileSync("docs/application-cache-v1.js","utf8"),{window,structuredClone});
  cache=window.createBasecampApplicationCache({now:()=>state.now}).bind("actor","one");
 }
 const client={rpc:async name=>{calls.push(name);
 if(name==="get_toolbox_dashboard_counts")return {data:{active_scouts:state.counts,adult_leaders:2,active_patrols:1}};
 if(name==="get_toolbox_dashboard_sb_report_dates")return {data:{advancement_uploaded_at:null,merit_badge_uploaded_at:null}};
 if(state.layoutGate)await state.layoutGate;
 return {data:{items:[{sections:[{buttons:state.ids.map((id,i)=>({id,label:id,icon:"book",kind:"google-folder",dashboard:true,dashboardOrder:i+1,dashboardOpenBehavior:"newest-file"}))}]}]}};},
 functions:{invoke:(_,args)=>new Promise(resolve=>requests.push({resolve,body:args.body}))}};
 const dashboard=window.createBasecampDashboard({client,el,icon:()=>"",getUnit:()=>state.unit,getGeneration:()=>state.generation,getCache:()=>cache,canOpen:()=>true,openDashboardFile:(_button,file)=>opened.push(file),assignmentAvailable:()=>state.allowed});
 return {state,document,requests,calls,opened,el,dashboard,cache,client,refresh:dashboard.refreshConfiguredCards,
 card:i=>el("dashboard-configurable-cards").children[i],
 finish:async(i,name,status=403)=>{requests[i].resolve(name?{data:{file:{id:name,name,url:"https://example.invalid"}}}:{error:{status}});await new Promise(setImmediate);}};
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

test("returning to Dashboard retains the same card and reads fresh cache; stale/manual refresh remains independent",async()=>{
 const f=fixture(true);await f.dashboard.open();await f.finish(0,"Minutes");
 const first=f.card(0),countCalls=()=>f.calls.filter(n=>n==="get_toolbox_dashboard_counts").length;
 assert.equal(label(first),"Minutes");assert.equal(countCalls(),1);
 assert.equal(f.el("dashboard-scout-count").textContent,"12");
 f.el("dashboard-panel").hidden=true;f.dashboard.close();
 f.el("dashboard-panel").hidden=false;await f.dashboard.open();
 assert.equal(f.card(0),first);assert.equal(label(first),"Minutes");assert.equal(countCalls(),1);assert.equal(f.requests.length,1);
 f.state.now=300000;f.state.counts=13;await f.dashboard.open();
 assert.equal(label(first),"Minutes");assert.equal(countCalls(),2);
 await f.finish(1,"Updated");assert.equal(label(first),"Updated");assert.equal(f.el("dashboard-scout-count").textContent,"13");
 await f.dashboard.open(true);assert.equal(countCalls(),3);await f.finish(2,"Manual");
 // A cached metadata card fetches the original authorized file again on click.
 const click=first.children[2].click();await f.finish(3,"Manual");await click;
 assert.equal(f.opened[0].url,"https://example.invalid");
 f.dashboard.invalidate("counts");await f.dashboard.open();assert.equal(countCalls(),4);
});

test("uncached same-session reopen retains file on temporary provider failure but not denial or workspace reset",async()=>{
 const f=fixture();await f.dashboard.open();await f.finish(0,"Minutes");
 await f.dashboard.open();await f.finish(1,null,503);
 assert.equal(label(f.card(0)),"Minutes");
 await f.dashboard.open();await f.finish(2,null,403);
 assert.equal(label(f.card(0)),"File unavailable");
 await f.dashboard.open();await f.finish(3,"Fresh");
 f.dashboard.reset();await f.dashboard.open();await f.finish(4,null,503);
 assert.equal(label(f.card(0)),"Unable to load file");
});

test("Dashboard and member navigation share one live layout read without caching authorization",async()=>{
 const f=fixture(true),rpc="get_toolbox_admin_navigation_layout";
 const navSource=fs.readFileSync("docs/"+require("./active-assets.cjs").activeAsset("administration-layout"),"utf8");
 const start=navSource.indexOf("    function readLayout(unit,edit){"),end=navSource.indexOf("    async function refreshMembers()",start);
 assert.ok(start>=0&&end>start);
 // Exercise the actual member-layout read against the same scope and client.
 const readLayout=new Function("client","getCache",navSource.slice(start,end)+";return readLayout;")(f.client,()=>f.cache);
 let release;f.state.layoutGate=new Promise(resolve=>{release=resolve;});
 const navigation=readLayout("one",false),dashboard=f.refresh();
 await new Promise(setImmediate);
 const calls=()=>f.calls.filter(name=>name===rpc).length;
 assert.equal(calls(),1,"one in-flight member layout RPC across both modules");
 release();await Promise.all([navigation,dashboard]);await f.finish(0,"Minutes");
 // A later access check is always live. Editor authorization is separate.
 f.state.layoutGate=null;
 await readLayout("one",false);assert.equal(calls(),2);
 await readLayout("one",true);assert.equal(calls(),3);
 assert.equal(f.cache.isFresh("navigation:live:false"),false);
});
