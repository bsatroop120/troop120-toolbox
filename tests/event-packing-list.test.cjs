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
function fixture(canEdit=true,linked=null,legacy=false){
 const els=new Map(),el=id=>{if(!els.has(id))els.set(id,node());return els.get(id);};
 const doc={body:node(),createElement:node,getElementById:()=>null,addEventListener(){}};
 const window={addEventListener(){},confirm:()=>false,BasecampRSVPRules:{key:()=> "scoutbook:fictional"},BasecampEventSources:{label:()=> "Scoutbook"}};
 vm.runInNewContext(source,{window,document:doc,URL});
 window.BasecampEventInformationRules.clean=()=>node();
 window.BasecampEventInformationRules.descriptionContent=()=>node();
 const calls=[],opened=[],lists=[{id:"list-a",title:"First list",display_title:"Renamed first list",category:"backpacking"},{id:"list-b",title:"Second list",category:"backpacking"}];
 let record={body_html:"",version:0,can_edit:canEdit,...(!legacy?{packing_list:linked}:{})};
 const client={from(){const q={select(){return q},eq(){return q},order(){return q},limit(){return Promise.resolve({data:lists,error:null})}};return q},
 rpc(name,args){calls.push({name,args});if(name.startsWith("save_")){const row=lists.find(item=>item.id===args.p_packing_list_id);record={...record,version:record.version+1,packing_list:row?{id:row.id,title:row.display_title||row.title,category:row.category}:null};}return Promise.resolve({data:record,error:null});}};
 const controller=window.createBasecampEventDetails({client,el,getUnit:()=> "fictional-unit",getGeneration:()=>1,eventWhen:()=> "Tomorrow",eventLink:()=>null,rsvp:{button:node,refresh(){}},goBack(){},openPacking:(category,id)=>opened.push([category,id])});
 controller.open({title:"Fictional campout",source:"scoutbook"},"dashboard-panel");
 return {el,controller,calls,opened,lists};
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
});
