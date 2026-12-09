"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {activeAsset}=require("./active-assets.cjs");
const source=fs.readFileSync(path.join(__dirname,"../docs",activeAsset("plc-minutes")),"utf8");
// Supabase PostgREST builders are PromiseLike: they expose then(), not catch().
function thenable(value,reject=false){
 return {then(resolve,fail){return (reject?Promise.reject(value):Promise.resolve(value)).then(resolve,fail);}};
}
function fixture({read=true,edit=true,manage=true,manageReject=false,readError=false}={}){
 const ids=new Map(),messages={},calls=[];
 function node(){return {hidden:false,disabled:false,value:"",children:[],addEventListener(){},querySelectorAll(){return []},setAttribute(){},replaceChildren(...children){this.children=children},append(...children){this.children.push(...children)}};}
 const el=id=>{if(!ids.has(id))ids.set(id,node());return ids.get(id);};
 const window={addEventListener(){}},document={addEventListener(){},createElement:node};
 const unit="11111111-1111-4111-8111-111111111111";
 const client={rpc(name,args){
  assert.equal(args.p_unit_id,unit);calls.push(name);
  if(name==="can_read_toolbox_plc_minutes")return thenable({data:read,error:readError?{message:"unavailable"}:null});
  if(name==="can_edit_toolbox_plc_minutes")return thenable({data:edit,error:null});
  if(name==="can_manage_toolbox_plc_minutes")return thenable(manageReject?Error("offline"):{data:manage,error:null},manageReject);
  throw Error("Unexpected RPC "+name);
 },from(table){
  assert.equal(table,"toolbox_plc_minutes");calls.push("archive");
  return {select(){return this},eq(key,value){assert.equal(key,"unit_id");assert.equal(value,unit);return this},order(){return this},range(){return thenable({data:[{id:"fictional",title:"Fictional PLC minutes",meeting_date:"2026-12-01"}],error:null})}};
 }};
 new Function("window","document",source)(window,document);
 const minutes=window.createBasecampPlcMinutes({client,el,message:(id,value)=>{messages[id]=value},getUnit:()=>unit,getGeneration:()=>1,todayKey:()=>"2026-12-08"});
 return {minutes,el,messages,calls};
}
test("PLC minutes opens with real Supabase-style permission thenables",async()=>{
 const {minutes,el,messages,calls}=fixture();
 await minutes.open();
 assert.equal(el("minutes-archive").hidden,false);
 assert.equal(el("minutes-new").hidden,false);
 assert.equal(el("minutes-list").children.length,1);
 assert.equal(messages["minutes-status"],"");
 assert.deepEqual(calls,["can_read_toolbox_plc_minutes","can_edit_toolbox_plc_minutes","can_manage_toolbox_plc_minutes","archive"]);
});
test("optional management failure does not block existing read access or grant edits",async()=>{
 const {minutes,el,messages}=fixture({edit:false,manageReject:true});
 await minutes.open();
 assert.equal(el("minutes-archive").hidden,false);
 assert.equal(el("minutes-new").hidden,true);
 assert.equal(el("minutes-delete").hidden,true);
 assert.equal(messages["minutes-status"],"");
});
test("denied read or read RPC error never loads the minutes archive",async()=>{
 for(const opts of [{read:false,edit:false,manage:false},{readError:true}]){
  const {minutes,el,calls}=fixture(opts);
  await minutes.open();
  assert.equal(el("minutes-archive").hidden,true);
  assert.equal(el("minutes-new").hidden,true);
  assert.equal(calls.includes("archive"),false);
 }
});
