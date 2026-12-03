const {activeAsset}=require("./active-assets.cjs");
const test=require("node:test");
const assert=require("node:assert/strict");
const vm=require("node:vm");
const fs=require("node:fs");
const script=fs.readFileSync("docs/"+activeAsset("meeting-plans","js"),"utf8");
function harness(mime_type){
 const nodes=new Map(),calls=[],revoked=[];
 class Element{
  constructor(){this.hidden=false;this.value="";this.children=[];this.dataset={};this.listeners={};this.attrs={};}
  replaceChildren(...children){this.children=children}
  append(...children){this.children.push(...children)}
  setAttribute(k,v){this.attrs[k]=v}
  removeAttribute(k){delete this.attrs[k];delete this[k]}
  querySelectorAll(){return []}
  addEventListener(k,v){this.listeners[k]=v}
 }
 const el=id=>{if(!nodes.has(id))nodes.set(id,new Element());return nodes.get(id)};
 const row={id:"FictionalDoc123456",title:"2026-12-01 Meeting Plan",date:"2026-12-01",end_date:null,year:"2026",mime_type};
 const client={functions:{invoke:async(name,{body})=>{calls.push(body.action);return body.action==="list"?{data:{configured:true,documents:[row]}}:{data:new Blob(["%PDF- fictional"])}}}};
 const window={};
 const env={window,document:{createElement:()=>new Element()},Intl,Date,Blob,Uint8Array,URL:{createObjectURL:()=>"blob:fictional",revokeObjectURL:x=>revoked.push(x)}};
 // The real DOM registers the dynamically created year group by ID.
 Object.defineProperty(Element.prototype,"id",{set(v){nodes.set(v,this)},get(){return ""}});
 vm.runInNewContext(script,env);
 const planner=window.createBasecampMeetingPlans({client,el,message:()=>{},getUnit:()=>"unit",getAdminUnit:()=>null,getGeneration:()=>1});
 return {el,calls,planner,row,revoked};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test("native Google Docs preview is the default; secure PDF is explicit fallback",async()=>{
 const h=harness("application/vnd.google-apps.document");h.planner.open();await tick();
 const frame=h.el("meeting-plan-frame"),toggle=h.el("meeting-plan-reader-toggle");
 assert.equal(frame.src,"https://docs.google.com/document/d/"+h.row.id+"/preview");
 assert.deepEqual(h.calls,["list"]);assert.equal(h.el("meeting-plan-download").hidden,true);
 toggle.listeners.click();await tick();
 assert.deepEqual(h.calls,["list","read"]);assert.match(frame.src,/^blob:fictional/);assert.equal(toggle.textContent,"Back to Google preview");
 toggle.listeners.click();
 assert.equal(frame.src,"https://docs.google.com/document/d/"+h.row.id+"/preview");assert.deepEqual(h.revoked,["blob:fictional"]);
 h.planner.close();assert.equal(frame.src,undefined);
});
test("Word documents default to native Drive preview",async()=>{
 const h=harness("application/vnd.openxmlformats-officedocument.wordprocessingml.document");h.planner.open();await tick();
 assert.equal(h.el("meeting-plan-frame").src,"https://drive.google.com/file/d/"+h.row.id+"/preview");assert.deepEqual(h.calls,["list"]);
});
