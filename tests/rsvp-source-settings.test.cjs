const {activeAsset}=require("./active-assets.cjs");
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
test("per-calendar settings are loaded and saved independently",async()=>{
 const ctx={window:{}};vm.runInNewContext(fs.readFileSync("docs/"+activeAsset("calendar-visibility","js"),"utf8"),ctx);
 const nodes=new Map(),el=id=>{if(!nodes.has(id))nodes.set(id,{dataset:{},addEventListener(_,fn){this.change=fn}});return nodes.get(id)};
 const stored={band:true,google:false,scoutbook:true},calls=[];let updated=0;
 const client={async rpc(name,args){calls.push({name,args});if(name==="save_toolbox_rsvp_source_setting")stored[args.p_source]=args.p_show_setup;return {data:{...stored},error:null}}};
 const api=ctx.window.createBasecampRSVPSourceSettings({client,el,getAdminUnit:()=>"fixture",getGeneration:()=>1,onSaved:()=>updated++});
 await api.open("band-admin-panel");assert.equal(el("band-calendar-visible").checked,true);
 el("band-calendar-visible").checked=false;el("band-calendar-visible").change();await new Promise(setImmediate);
 assert.equal(stored.band,false);assert.equal(stored.google,false);assert.equal(stored.scoutbook,true);assert.equal(updated,1);
 await api.open("scoutbook-calendar-admin-panel");assert.equal(el("scoutbook-calendar-visible").checked,true);assert.equal(el("band-calendar-visible").disabled,true);
 api.reset();assert.equal(el("scoutbook-calendar-visible").disabled,true);
});
