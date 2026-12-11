"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const html=fs.readFileSync("docs/index.html","utf8");
function harness(file,factory,choiceAttribute,table,field){
 const attrs=new Map(),nodes=new Map(),options=[];
 const node=id=>{if(!nodes.has(id))nodes.set(id,{hidden:false,disabled:false,addEventListener(){},setAttribute(){},querySelectorAll(){return options;}});return nodes.get(id)};
 let value=null,actor="member";
 const ctx={window:{},document:{documentElement:{setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k)}}};
 vm.runInNewContext(fs.readFileSync(file,"utf8"),ctx);
 const ctl=ctx.window[factory]({client:{from(name){assert.equal(name,table);return {select(){return this},eq(){return this},async maybeSingle(){return {data:value===null?null:{[field]:value},error:null}}}}},el:node,message(){},getUnit:()=>"unit",getActor:()=>actor,getGeneration:()=>1});
 return {ctl,attrs,choiceAttribute,setValue(v){value=v;},setActor(v){actor=v;}};
}
test("Initial markup applies matching troop defaults before authentication",()=>{
 assert.match(html,/<html lang="en" data-basecamp-theme="denim-linen" data-basecamp-button-colors="denim-linen">/);
 assert.match(html,/data-theme-choice="denim-linen" aria-pressed="true"/);
 assert.match(html,/data-button-color-choice="denim-linen" aria-pressed="true"/);
 assert.ok(html.includes("./denim-linen-default-v1.css"));
});
test("Default, account override and account reset work for the app theme",async()=>{
 const h=harness("docs/personal-themes-v1.js","createBasecampPersonalTheme","data-basecamp-theme","toolbox_personal_theme","theme");
 h.ctl.reset();assert.equal(h.attrs.get(h.choiceAttribute),"denim-linen");
 await h.ctl.load();assert.equal(h.attrs.get(h.choiceAttribute),"denim-linen");
 h.ctl.reset();h.setValue("blue-ridge");await h.ctl.load();assert.equal(h.attrs.get(h.choiceAttribute),"blue-ridge");
 h.ctl.reset();h.setValue("forest");await h.ctl.load();assert.equal(h.attrs.has(h.choiceAttribute),false);
 h.ctl.reset();h.setValue("campfire");await h.ctl.load();assert.equal(h.attrs.get(h.choiceAttribute),"denim-linen");
 h.setActor(null);h.ctl.reset();assert.equal(h.attrs.get(h.choiceAttribute),"denim-linen");
});
test("Default card palette and explicit existing preference are preserved on all devices",async()=>{
 const h=harness("docs/personal-button-colors-v2.js","createBasecampPersonalButtonColors","data-basecamp-button-colors","toolbox_personal_button_colors","palette");
 h.ctl.reset();assert.equal(h.attrs.get(h.choiceAttribute),"denim-linen");
 await h.ctl.load();assert.equal(h.attrs.get(h.choiceAttribute),"denim-linen");
 h.ctl.reset();h.setValue("green-gold");await h.ctl.load();assert.equal(h.attrs.get(h.choiceAttribute),"green-gold");
 h.ctl.reset();h.setValue("navy-cream");await h.ctl.load();assert.equal(h.attrs.get(h.choiceAttribute),"navy-cream");
 h.setActor(null);h.ctl.reset();assert.equal(h.attrs.get(h.choiceAttribute),"denim-linen");
});
