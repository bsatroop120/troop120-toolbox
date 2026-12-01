"use strict";
const fs=require("node:fs");
const path=require("node:path");
const test=require("node:test");
function regression(source){
  function harness(mobile,desktop,initial={},deny=[],failStorage=false){
    let actor="first",reads=0,writes=0;
    const storage=new Map(Object.entries(initial)),elements=new Map(),messages=new Map(),navigation=[];
    function node(tag){return {tag,children:[],dataset:{},events:{},classList:{remove(){},add(){}},textContent:"",hidden:false,disabled:false,append(...n){this.children.push(...n)},replaceChildren(...n){this.children=n},querySelectorAll(){return []},setAttribute(){},addEventListener(name,fn){this.events[name]=fn},focus(){}}}
    const el=id=>{if(!elements.has(id))elements.set(id,node(id));return elements.get(id)};
    el("my-settings-panel").hidden=true;
    const window={localStorage:{getItem:k=>{if(failStorage)throw Error("blocked");return storage.get(k)??null},setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},confirm:()=>true};
    const document={documentElement:{dataset:{mobilePreview:String(mobile)}},createElement:node};
    const client={from(){reads++;return {select(){return this},eq(){return this},async maybeSingle(){return {data:desktop===null?null:{shortcuts:desktop},error:null}}}},async rpc(){writes++;return {error:null}}};
    new Function("window","document",source)(window,document);
    const api=window.createBasecampQuickAccess({client,el,message:(k,v)=>messages.set(k,v),icon:()=>node("icon"),getUnit:()=>"unit",getActor:()=>actor,getGeneration:()=>1,canOpen:panel=>!deny.includes(panel),navigate:(...args)=>navigation.push(args),canAdmin:()=>false,canAction:()=>false,invokeAction(){}});
    return {api,el,storage,messages,navigation,actor:v=>{actor=v},reads:()=>reads,writes:()=>writes,tiles:()=>el("dashboard-quick-grid").children.map(n=>n.children[1]?.textContent).filter(Boolean)};
  }
  function equal(actual,expected,label){if(JSON.stringify(actual)!==JSON.stringify(expected))throw Error(label+": expected "+JSON.stringify(expected)+", got "+JSON.stringify(actual))}
  return (async()=>{
    const defaults=["Attendance","Leadership Reports","PLC Minutes","Chuck Box Packing List"],desktop=["attendance","troop-website","welcome","electronic-policy","venmo","reports"];
    let h=harness(true,desktop);await h.api.load();equal(h.tiles(),defaults,"Four independent mobile defaults");equal(h.reads(),0,"No desktop request");
    h.el("dashboard-quick-grid").children.forEach(n=>n.events.click());equal(h.navigation.map(x=>x.slice(0,2)),[["leadership-reports-panel","attendance"],["leadership-reports-panel","reports"],["leadership-reports-panel","minutes"],["packing-panel","chuck-box"]],"Default destinations");
    h=harness(true,["band","attendance"]);await h.api.load();equal(h.tiles(),defaults,"Short desktop selection does not affect mobile");
    const key="basecamp-mobile-quick-access-v1:unit:first";
    h=harness(true,desktop,{[key]:JSON.stringify(["reports","band"])});await h.api.load();equal(h.tiles(),["Leadership Reports","BAND"],"Preserve personal mobile choices and order");
    h.el("my-settings-panel").hidden=false;h.api.open();h.el("quick-access-default").events.click();equal(h.el("quick-access-count").textContent,"4 of 4 selected","Restore preview count");await h.el("quick-access-save").events.click();equal(h.tiles(),defaults,"Restore defaults");equal(h.storage.has(key),false,"Remove personal override");equal(h.writes(),0,"No desktop write");
    h=harness(true,desktop,{[key]:JSON.stringify([])});await h.api.load();equal(h.tiles(),[],"Preserve intentional empty selection");h.api.reset();h.actor("second");await h.api.load();equal(h.tiles(),defaults,"Separate accounts on shared device");
    h=harness(true,desktop,{[key]:"invalid"});await h.api.load();equal(h.tiles(),defaults,"Invalid local data fallback");
    h=harness(true,desktop,{},[],true);await h.api.load();equal(h.tiles(),defaults,"Storage unavailable fallback");
    h=harness(true,desktop,{},["packing-panel"]);await h.api.load();equal(h.tiles(),defaults.slice(0,3),"Existing permissions still apply");
    h=harness(false,null);await h.api.load();equal(h.tiles(),["Attendance","Troop Website","Welcome","Electronic Use Policy","Venmo","Leadership Reports"],"Desktop six defaults");equal(h.reads(),1,"Desktop reads account preferences");
    h=harness(false,["band","packing"]);await h.api.load();equal(h.tiles(),["BAND","Packing Lists"],"Desktop personal choices unchanged");
    return "Passed: mobile defaults, all four destinations, account switching, saved choices, restore defaults, invalid storage, permissions, and desktop independence.";
  })();
}
test("Mobile Quick Access defaults and desktop independence",async()=>{await regression(fs.readFileSync(path.join(__dirname,"../docs/quick-access-v10.js"),"utf8"));});
