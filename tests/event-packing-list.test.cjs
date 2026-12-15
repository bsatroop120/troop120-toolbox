"use strict";
const {activeAsset}=require("./active-assets.cjs");
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const read=path=>fs.readFileSync(path,"utf8");
const source=read("docs/"+activeAsset("event-information","js"));
function node(){
 return {hidden:false,disabled:false,value:"",textContent:"",innerHTML:"",dataset:{},childNodes:[],listeners:{},classList:{remove(){}},
  append(...items){this.childNodes.push(...items);},replaceChildren(...items){this.childNodes=items;this.textContent="";this.innerHTML="";},
  addEventListener(name,fn){this.listeners[name]=fn;},fire(name){this.listeners[name]?.();},
  setAttribute(){},removeAttribute(){},querySelectorAll(){return [];},querySelector(){return null;},focus(){}};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(canEdit=true,linked=null,legacy=false,options={}){
 const els=new Map(),el=id=>{if(!els.has(id))els.set(id,node());return els.get(id);};
 const doc={body:node(),createElement:node,getElementById:()=>null,addEventListener(){}};
 const window={addEventListener(){},confirm:()=>options.confirm===true,BasecampRSVPRules:{key:event=>event.event_key||"scoutbook:fictional"},BasecampEventSources:{label:()=> "Scoutbook"}};
 if(options.native)window.createBasecampEventResourcePacking=()=>({open(){options.native.opens=(options.native.opens||0)+1;},reset(){},canLeave:()=>true,setSuspended(){}});
 vm.runInNewContext(source,{window,document:doc,URL});
 window.BasecampEventInformationRules.clean=()=>node();
 window.BasecampEventInformationRules.descriptionContent=()=>node();
 const calls=[],opened=[],openedTrips=[],backs=[],session={unit:"fictional-unit",generation:1},lists=[{id:"list-a",title:"First list",display_title:"Renamed first list",category:"backpacking"},{id:"list-b",title:"Second list",category:"backpacking"}];
 let record={body_html:"",version:0,can_edit:canEdit,...(!legacy?{packing_list:linked}:{})};
 const client={from(){const q={select(){return q},eq(){return q},order(){return q},limit(){return Promise.resolve({data:lists,error:null})}};return q},
 rpc(name,args){
  calls.push({name,args});
  const response=options.respond?.(name,args);if(response!==undefined)return Promise.resolve(response);
  if(name==="get_toolbox_event_trip_plan")return Promise.resolve({data:{linked:false},error:null});
  if(name==="get_toolbox_resource_builtin_sections")return Promise.resolve({data:{sections:[{key:"backpacking",area:"packing-lists",allowed:options.visible!==false}]},error:null});
  if(name==="get_toolbox_event_resource_packing"&&options.native)return Promise.resolve({data:{can_manage:canEdit,masters:options.native.masters,lists:options.native.copies},error:null});
  if(name==="attach_toolbox_event_resource_packing"&&options.native){
   if(options.native.fail)return Promise.resolve({data:null,error:{message:"Packing master changed"}});
   const master=options.native.masters.find(m=>m.id===args.p_card_id&&m.version===args.p_expected_version);
   if(!master)return Promise.resolve({data:null,error:{message:"Packing master unavailable"}});
   options.native.masters=options.native.masters.filter(m=>m.id!==master.id);
   options.native.copies.push({id:"event-copy",title:master.title});
   return Promise.resolve({data:{lists:options.native.copies},error:null});
  }
  if(name.startsWith("save_")){const row=lists.find(item=>item.id===args.p_packing_list_id);record={...record,version:record.version+1,packing_list:row?{id:row.id,title:row.display_title||row.title,category:row.category}:null};}
  return Promise.resolve({data:record,error:null});
 }};
 const controller=window.createBasecampEventDetails({client,el,getUnit:()=>session.unit,getGeneration:()=>session.generation,eventWhen:()=> "Tomorrow",eventLink:()=>null,rsvp:{button:node,refresh(){}},goBack:(...args)=>backs.push(args),openPacking:(category,id)=>opened.push([category,id]),openTripPlan:context=>openedTrips.push(context)});
 controller.open({title:"Fictional campout",source:"scoutbook"},"dashboard-panel");
 return {el,controller,calls,opened,openedTrips,backs,session,lists};
}
test("event packing list is optional, saved atomically, and opens the precise selected list",async()=>{
 const {el,controller,calls,opened}=fixture();
 await tick();assert.equal(el("event-packing-link").hidden,true);assert.equal(el("event-packing-field").hidden,true);
 el("event-info-edit").fire("click");await tick();
 assert.equal(el("event-packing-field").hidden,false);assert.equal(el("event-packing-select").disabled,false);
 assert.deepEqual(el("event-packing-select").childNodes.map(x=>x.textContent),["None","Renamed first list","Second list"]);
 el("event-packing-select").value="list-b";el("event-packing-select").fire("change");
 assert.equal(controller.canLeave(),false,"selection-only changes must be guarded");
 el("event-info-save").fire("click");await tick();
 const save=calls.at(-1);assert.equal(save.name,"save_toolbox_event_information_with_packing");assert.equal(save.args.p_expected_version,0);assert.equal(save.args.p_packing_list_id,"list-b");
 assert.equal(el("event-packing-field").hidden,true);assert.equal(el("event-packing-link").hidden,false);
 assert.equal(el("event-packing-link").textContent,"Second list");
 el("event-packing-link").fire("click");assert.deepEqual(opened,[["backpacking","list-b"]]);
 el("event-info-edit").fire("click");await tick();
 assert.equal(el("event-packing-select").value,"list-b");el("event-packing-select").value="";el("event-packing-select").fire("change");
 el("event-info-save").fire("click");await tick();
 assert.equal(calls.at(-1).args.p_packing_list_id,null);assert.equal(el("event-packing-link").hidden,true);
});
test("member sees the link without editing rights; older database response is compatible",async()=>{
 const m=fixture(false,{id:"list-a",category:"backpacking",title:"Renamed first list"});await tick();
 assert.equal(m.el("event-info-edit").hidden,true);assert.equal(m.el("event-packing-field").hidden,true);assert.equal(m.el("event-packing-link").hidden,false);
 m.el("event-packing-link").fire("click");assert.deepEqual(m.opened,[["backpacking","list-a"]]);
 const legacy=fixture(true,null,true);await tick();legacy.el("event-info-edit").fire("click");await tick();
 assert.equal(legacy.el("event-packing-field").hidden,true);
});
test("event header controls and exact packing list navigation are wired to active assets",()=>{
 const html=read("docs/index.html"),app=read("docs/"+activeAsset("app-email-auth","js")),pack=read("docs/"+activeAsset("packing-lists","js"));
 assert.match(html,/id="event-packing-field" hidden/);assert.match(html,/id="event-packing-link"[^>]*hidden/);
 assert.ok(html.indexOf('id="event-packing-link"')<html.indexOf('id="event-info-print"'));
 assert.ok(app.includes('openPanel("packing-panel",category,"troop",null,null,listId)'));
 assert.ok(app.includes('packing.open(packingCategory,packingListId)'));
 assert.ok(pack.includes('data.some(item=>item.id===preferredId)')&&pack.includes("selected=preferredId"));
 const toolbar=html.slice(html.indexOf('<div class="event-doc-toolbar">'),html.indexOf('id="event-info-toolbar"'));
 assert.match(toolbar,/id="event-detail-trip-plan"[^>]*hidden>Trip Planner<\/button>/);
 assert.ok(toolbar.indexOf('id="event-detail-trip-plan"')<toolbar.indexOf('id="event-packing-field"'));
 assert.ok(toolbar.indexOf('id="event-detail-trip-plan"')<toolbar.indexOf('id="event-packing-link"'));
 assert.equal((html.match(/id="event-detail-trip-plan"/g)||[]).length,1,"Only one Trip Planner action exists");
});

test("a linked Trip Planner is available to readers and opens the exact event and return context",async()=>{
 const f=fixture(false,{id:"list-a",category:"backpacking",title:"Renamed first list"},false,{respond:name=>name==="get_toolbox_event_trip_plan"?{data:{linked:true},error:null}:undefined});
 await tick();assert.equal(f.el("event-detail-trip-plan").hidden,false);assert.equal(f.el("event-detail-trip-plan").disabled,false);
 assert.equal(f.el("event-info-edit").hidden,true);assert.equal(f.el("event-packing-link").hidden,false);
 const event={title:"Fictional annual campout",source:"scoutbook",event_key:"scoutbook:annual-event"},options={annualYear:2027};
 f.controller.open(event,"annual-calendar-panel",options);await tick();
 f.el("event-detail-trip-plan").fire("click");assert.equal(f.openedTrips.length,1);
 const context=f.openedTrips[0];assert.equal(context.event,event);assert.equal(context.options,options);
 assert.equal(context.key,event.event_key);assert.equal(context.unit,"fictional-unit");assert.equal(context.generation,1);
 assert.equal(context.back,"annual-calendar-panel");assert.equal(context.annualYear,2027);
 const lookup=f.calls.filter(c=>c.name==="get_toolbox_event_trip_plan").at(-1);
 assert.equal(lookup.args.p_event_key,event.event_key);assert.equal(lookup.args.p_annual_year,2027);
 f.el("event-detail-back").fire("click");assert.deepEqual(f.backs,[["annual-calendar-panel",2027]]);
 assert.equal(f.calls.some(c=>c.name.startsWith("save_")),false,"Opening a linked plan performs no edit");
});

test("Trip Planner stays hidden for unlinked or unavailable plans and remains independent of document loading",async()=>{
 const none=fixture();await tick();assert.equal(none.el("event-detail-trip-plan").hidden,true);
 none.el("event-detail-trip-plan").fire("click");assert.equal(none.openedTrips.length,0);
 const failed=fixture(false,null,false,{respond:name=>name==="get_toolbox_event_trip_plan"?{data:null,error:{message:"Plan unavailable"}}:undefined});
 await tick();assert.equal(failed.el("event-detail-trip-plan").hidden,true);
 failed.el("event-detail-trip-plan").fire("click");assert.equal(failed.openedTrips.length,0);
 let finishInformation;
 const independent=fixture(false,null,false,{respond:name=>name==="get_toolbox_event_trip_plan"?{data:{linked:true},error:null}:name==="get_toolbox_event_information"?new Promise(resolve=>{finishInformation=resolve;}):undefined});
 await tick();assert.ok(finishInformation);assert.equal(independent.el("event-detail-trip-plan").hidden,false,"Plan lookup does not wait for the information document");
 finishInformation({data:null,error:{message:"Document service unavailable"}});await tick();
 assert.equal(independent.el("event-detail-trip-plan").hidden,false);assert.equal(independent.el("event-detail-trip-plan").disabled,false);
 assert.match(independent.el("event-detail-status").textContent,/Unable to load event information/);
 independent.el("event-detail-trip-plan").fire("click");assert.equal(independent.openedTrips.length,1,"A failed information load does not block the linked plan");
});

test("old event and reset responses cannot expose the wrong Trip Planner action",async()=>{
 const pending=[];
 const f=fixture(true,null,false,{respond:(name,args)=>name==="get_toolbox_event_trip_plan"?new Promise(resolve=>pending.push({args,resolve})):undefined});
 await tick();assert.equal(pending.length,1);
 const later={title:"Later event",source:"scoutbook",event_key:"scoutbook:later"};
 f.controller.open(later,"dashboard-panel");await tick();assert.equal(pending.length,2);
 pending[1].resolve({data:{linked:false},error:null});await tick();
 pending[0].resolve({data:{linked:true},error:null});await tick();
 assert.equal(f.el("event-detail-trip-plan").hidden,true,"A late linked response cannot replace the current unlinked event");
 f.el("event-detail-trip-plan").fire("click");assert.equal(f.openedTrips.length,0);
 f.controller.open(later,"dashboard-panel");await tick();f.controller.reset();
 pending[2].resolve({data:{linked:true},error:null});await tick();assert.equal(f.el("event-detail-trip-plan").hidden,true,"Reset invalidates outstanding lookups");
});

test("a pending Trip Planner lookup survives an information save and newer refreshes still win",async()=>{
 const pending=[];
 const f=fixture(true,null,false,{respond:name=>name==="get_toolbox_event_trip_plan"?new Promise(resolve=>pending.push(resolve)):undefined});
 await tick();assert.equal(pending.length,1);assert.equal(f.el("event-detail-trip-plan").hidden,true);
 f.el("event-info-edit").fire("click");await tick();
 f.el("event-packing-select").value="list-a";f.el("event-packing-select").fire("change");
 f.el("event-info-save").fire("click");await tick();
 assert.equal(f.calls.filter(c=>c.name.startsWith("save_")).length,1);
 assert.equal(pending.length,1,"Saving event information does not issue an extra trip lookup");
 pending[0]({data:{linked:true},error:null});await tick();
 assert.equal(f.el("event-detail-trip-plan").hidden,false,"The current event's pending link remains valid after saving its information");
 f.el("event-detail-trip-plan").fire("click");assert.equal(f.openedTrips.length,1);
 f.el("event-detail-refresh").fire("click");await tick();
 f.el("event-detail-refresh").fire("click");await tick();assert.equal(pending.length,3);
 pending[2]({data:{linked:false},error:null});await tick();
 pending[1]({data:{linked:true},error:null});await tick();
 assert.equal(f.el("event-detail-trip-plan").hidden,true,"An older lookup for the same event cannot supersede a newer refresh");
});

test("Trip Planner lookups and clicks honor the current account generation and unit",async()=>{
 let resolvePlan;
 const f=fixture(false,null,false,{respond:name=>name==="get_toolbox_event_trip_plan"?new Promise(resolve=>{resolvePlan=resolve;}):undefined});
 await tick();f.session.generation++;resolvePlan({data:{linked:true},error:null});await tick();
 assert.equal(f.el("event-detail-trip-plan").hidden,true,"A previous account's response is ignored");
 f.controller.open({title:"Current event",source:"scoutbook",event_key:"scoutbook:current"},"dashboard-panel");await tick();
 resolvePlan({data:{linked:true},error:null});await tick();assert.equal(f.el("event-detail-trip-plan").hidden,false);
 f.session.unit="different-unit";f.el("event-detail-trip-plan").fire("click");assert.equal(f.openedTrips.length,0,"A stale visible button cannot open a plan after a unit switch");
});

test("event edit includes imported and interactive packing lists from the authorized catalog",async()=>{
 const native={masters:[{id:"master-a",title:"Custom winter checklist",version:4},{id:"master-b",title:"Day hike checklist",version:2}],copies:[{id:"copy-b",title:"Existing event checklist"}]};
 const f=fixture(true,{id:"list-a",category:"backpacking",title:"Renamed first list"},false,{native,confirm:true});
 await tick();f.el("event-info-edit").fire("click");await tick();
 const select=f.el("event-packing-select"),options=select.childNodes;
 assert.deepEqual(options.map(x=>x.textContent),["None","Custom winter checklist (attach interactive copy)","Day hike checklist (attach interactive copy)","Existing event checklist (already attached)","Renamed first list","Second list"]);
 assert.equal(options.find(x=>x.value==="copy:copy-b").disabled,true);
 select.value="native:master-a";select.fire("change");
 assert.equal(f.calls.some(c=>c.name==="attach_toolbox_event_resource_packing"),false);
 f.el("event-info-save").fire("click");await tick();
 const saves=f.calls.filter(c=>c.name==="save_toolbox_event_information_with_packing");
 const attach=f.calls.find(c=>c.name==="attach_toolbox_event_resource_packing");
 assert.equal(saves[0].args.p_packing_list_id,"list-a","adding an independent copy preserves the imported link");
 assert.ok(f.calls.indexOf(saves[0])<f.calls.indexOf(attach));
 assert.equal(attach.args.p_card_id,"master-a");assert.equal(attach.args.p_expected_version,4);
 assert.equal(attach.args.p_unit_id,"fictional-unit");assert.equal(attach.args.p_event_key,"scoutbook:fictional");
 assert.match(f.el("event-detail-status").textContent,/Independent packing checklist attached/);
 assert.equal(native.copies.length,2);assert.ok(native.opens>=2);
 f.el("event-info-edit").fire("click");await tick();
 assert.equal(select.childNodes.some(x=>x.value==="native:master-a"),false);
 assert.equal(select.childNodes.find(x=>x.value==="copy:event-copy").disabled,true);
});
test("cancel never attaches; hidden imported sections and unauthorized native masters are not selectable",async()=>{
 const native={masters:[{id:"master-a",title:"Visible native",version:1}],copies:[]};
 const f=fixture(true,null,false,{native,visible:false,confirm:true});
 await tick();f.el("event-info-edit").fire("click");await tick();
 const select=f.el("event-packing-select");
 assert.deepEqual(select.childNodes.map(x=>x.textContent),["None","Visible native (attach interactive copy)"]);
 select.value="native:master-a";select.fire("change");f.el("event-info-cancel").fire("click");await tick();
 assert.equal(f.calls.some(c=>c.name.startsWith("save_")||c.name==="attach_toolbox_event_resource_packing"),false);
 const reader=fixture(false,null,false,{native});await tick();reader.el("event-info-edit").fire("click");await tick();
 assert.equal(reader.el("event-packing-field").hidden,true);
});
test("a stale document save cannot attach a checklist and an attachment failure reports partial success",async()=>{
 const makeNative=()=>({masters:[{id:"master-a",title:"Native",version:1}],copies:[]});
 const stale=fixture(true,null,false,{native:makeNative(),respond:name=>name==="save_toolbox_event_information_with_packing"?{data:null,error:{message:"Event information changed; refresh before saving"}}:undefined});
 await tick();stale.el("event-info-edit").fire("click");await tick();stale.el("event-packing-select").value="native:master-a";stale.el("event-packing-select").fire("change");stale.el("event-info-save").fire("click");await tick();
 assert.equal(stale.calls.some(c=>c.name==="attach_toolbox_event_resource_packing"),false);
 assert.equal(stale.el("event-packing-field").hidden,false);
 const f=fixture(true,null,false,{native:{...makeNative(),fail:true}});await tick();f.el("event-info-edit").fire("click");await tick();f.el("event-packing-select").value="native:master-a";f.el("event-packing-select").fire("change");f.el("event-info-save").fire("click");await tick();
 assert.match(f.el("event-detail-status").textContent,/Event information saved, but.*not confirmed/);assert.equal(f.el("event-detail-status").dataset.error,"true");
});
test("late packing catalogs cannot populate a different event or unit",async()=>{
 const pending=[];
 const f=fixture(true,null,false,{native:{masters:[],copies:[]},respond:name=>name==="get_toolbox_event_resource_packing"?new Promise(resolve=>pending.push(resolve)):undefined});
 await tick();f.el("event-info-edit").fire("click");await tick();
 assert.equal(pending.length,1);
 f.controller.reset();f.session.unit="other-unit";
 pending[0]({data:{can_manage:true,masters:[{id:"old-master",title:"Old unit list",version:1}],lists:[]},error:null});await tick();
 assert.equal(f.el("event-packing-select").childNodes.some(x=>x.value==="native:old-master"),false);
});
