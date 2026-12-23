"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const html=fs.readFileSync("docs/index.html","utf8");
function harness(file,factory,choiceAttribute,table,field){
 const attrs=new Map(),nodes=new Map(),options=[];
 const node=id=>{if(!nodes.has(id))nodes.set(id,{hidden:false,disabled:false,addEventListener(){},setAttribute(){},querySelectorAll(){return options;}});return nodes.get(id)};
 let value=null,actor="member";
 const ctx={window:{},document:{documentElement:{setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k)}}};
 vm.runInNewContext(fs.readFileSync(file,"utf8"),ctx);
 const ctl=ctx.window[factory]({client:{from(name){assert.equal(name,table);return {select(){return this},eq(){return this},async maybeSingle(){return {data:value===null?null:{[field]:value},error:null}}}}},el:node,message(){},getUnit:()=>"unit",getActor:()=>actor,getGeneration:()=>1,canManage:()=>false});
 return {ctl,attrs,choiceAttribute,setValue(v){value=v;},setActor(v){actor=v;}};
}
test("Initial markup applies matching troop defaults before authentication",()=>{
 assert.match(html,/<html lang="en" data-basecamp-theme="denim-linen" data-basecamp-button-colors="denim-linen">/);
 assert.match(html,/data-theme-choice="denim-linen" aria-pressed="true"/);
 assert.doesNotMatch(html,/data-button-color-choice=/);
 assert.ok(html.includes("./denim-linen-default-v1.css"));
});
test("Default, troop override and unit reset work for the app theme",async()=>{
 const h=harness("docs/personal-themes-v1.js","createBasecampPersonalTheme","data-basecamp-theme","toolbox_unit_theme","theme");
 h.ctl.reset();assert.equal(h.attrs.get(h.choiceAttribute),"denim-linen");
 await h.ctl.load();assert.equal(h.attrs.get(h.choiceAttribute),"denim-linen");
 h.ctl.reset();h.setValue("blue-ridge");await h.ctl.load();assert.equal(h.attrs.get(h.choiceAttribute),"blue-ridge");
 h.ctl.reset();h.setValue("forest");await h.ctl.load();assert.equal(h.attrs.has(h.choiceAttribute),false);
 h.ctl.reset();h.setValue("campfire");await h.ctl.load();assert.equal(h.attrs.get(h.choiceAttribute),"denim-linen");
 h.setActor(null);h.ctl.reset();assert.equal(h.attrs.get(h.choiceAttribute),"denim-linen");
});
test("Retired button palette preferences are ignored",async()=>{
 const h=harness("docs/personal-button-colors-v2.js","createBasecampPersonalButtonColors","data-basecamp-button-colors","toolbox_personal_button_colors","palette");
 h.ctl.reset();assert.equal(h.attrs.get(h.choiceAttribute),"denim-linen");
 await h.ctl.load();assert.equal(h.attrs.get(h.choiceAttribute),"denim-linen");
 h.ctl.reset();h.setValue("green-gold");await h.ctl.load();assert.equal(h.attrs.get(h.choiceAttribute),"denim-linen");
 h.ctl.reset();h.setValue("navy-cream");await h.ctl.load();assert.equal(h.attrs.get(h.choiceAttribute),"denim-linen");
 h.setActor(null);h.ctl.reset();assert.equal(h.attrs.get(h.choiceAttribute),"denim-linen");
});

test("Unit color scheme reads are unit-scoped and writes are gated by admin permission",async()=>{
 const attrs=new Map(),nodes=new Map(),calls=[],listeners=new Map();let unit="one",admin=false;
 const choice={dataset:{themeChoice:"blue-ridge"},setAttribute(){},addEventListener(type,fn){listeners.set("choice:"+type,fn);}};
 const el=id=>{if(!nodes.has(id))nodes.set(id,{hidden:false,querySelectorAll(){return [choice]},addEventListener(type,fn){listeners.set(id+":"+type,fn);}});return nodes.get(id);};
 const ctx={window:{},document:{documentElement:{setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k)}}};
 vm.runInNewContext(fs.readFileSync("docs/personal-themes-v1.js","utf8"),ctx);
 const ctl=ctx.window.createBasecampPersonalTheme({client:{from(name){assert.equal(name,"toolbox_unit_theme");return {select(){return this},eq(key,value){calls.push([key,value]);return this},async maybeSingle(){return {data:{theme:"cedar"}}}}},async rpc(name,args){calls.push([name,args.p_unit_id,args.p_theme]);return {error:null}}},el,message(){},getUnit:()=>unit,getActor:()=>"member",getGeneration:()=>1,canManage:()=>admin});
 await ctl.load();assert.equal(attrs.get("data-basecamp-theme"),"cedar");listeners.get("choice:click")();await listeners.get("theme-save:click")();assert.deepEqual(calls,[["unit_id","one"]]);
 admin=true;ctl.open();listeners.get("choice:click")();await listeners.get("theme-save:click")();assert.deepEqual(calls[1],["save_toolbox_unit_theme","one","blue-ridge"]);
 unit="two";ctl.reset();await ctl.load();assert.deepEqual(calls[2],["unit_id","two"]);assert.equal(attrs.get("data-basecamp-theme"),"cedar");
});
