"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const {activeAsset}=require("./active-assets.cjs"),roles=require("../docs/unit-admin-roles-v1.js");
const app=fs.readFileSync("docs/"+activeAsset("app-email-auth"),"utf8"),html=fs.readFileSync("docs/index.html","utf8");
const start=app.indexOf("  function resetSystemAccounts(){"),end=app.indexOf('  el("system-accounts-refresh").addEventListener',start);
assert.ok(start>=0&&end>start);
function fixture(){const nodes=new Map(),calls=[];const el=id=>{if(!nodes.has(id))nodes.set(id,{hidden:false,textContent:"",disabled:false});return nodes.get(id)};
 const ctx={el,systemAccountsLoad:0,adminUnit:"fictional-unit",generation:1,currentUser:"fictional-site",siteAdminMode:true,rolePermissionState:{can_edit:true},client:{rpc:async(name,args)=>{calls.push({name,args});return {data:{state:"bound",account:{email:"fictional@example.invalid",role:"admin",active:true,protected:true,participation_excluded:true}}}}}};
 vm.createContext(ctx);vm.runInContext(app.slice(start,end),ctx);return {ctx,el,calls};}
test("verified Site Admin reads only protected metadata and resets on leave",async()=>{
 const {ctx,el,calls}=fixture();await ctx.loadSystemAccounts();assert.equal(calls.length,1);assert.equal(calls[0].name,"get_toolbox_system_accounts");
 assert.equal(el("system-accounts-email").textContent,"fictional@example.invalid");assert.equal(el("system-accounts-active").textContent,"Active");assert.equal(el("system-accounts-card").hidden,false);
 ctx.resetSystemAccounts();assert.equal(el("system-accounts-card").hidden,true);assert.equal(el("system-accounts-email").textContent,"");
});
test("unverified, delegated and stale account sessions never disclose metadata",async()=>{
 const {ctx,el,calls}=fixture();ctx.siteAdminMode=false;await ctx.loadSystemAccounts();assert.equal(calls.length,0);
 ctx.siteAdminMode=true;ctx.rolePermissionState={can_edit:false};await ctx.loadSystemAccounts();assert.equal(calls.length,0);
 ctx.rolePermissionState={can_edit:true};let resolve;ctx.client.rpc=()=>new Promise(r=>{resolve=r});const pending=ctx.loadSystemAccounts();ctx.currentUser=null;ctx.generation++;ctx.resetSystemAccounts();
 resolve({data:{state:"bound",account:{email:"stale@example.invalid",role:"admin",active:true,protected:true,participation_excluded:true}}});await pending;
 assert.equal(el("system-accounts-email").textContent,"");assert.equal(el("system-accounts-card").hidden,true);
});
test("unbound and failed reads do not fabricate active status",async()=>{
 const {ctx,el}=fixture();ctx.client.rpc=async()=>({data:{state:"unbound",account:null}});await ctx.loadSystemAccounts();assert.match(el("system-accounts-status").textContent,/not been bound/);assert.equal(el("system-accounts-card").hidden,true);
 ctx.client.rpc=async()=>({error:{message:"Denied"}});await ctx.loadSystemAccounts();assert.match(el("system-accounts-status").textContent,/Unable to verify/);assert.equal(el("system-accounts-email").textContent,"");
 ctx.client.rpc=async()=>({data:{state:"bound",account:{email:"fictional@example.invalid",role:"admin",active:false,protected:true,participation_excluded:true}}});await ctx.loadSystemAccounts();assert.equal(el("system-accounts-active").textContent,"Needs verification");
 assert.equal(roles.allows({permissions:{members:true}},"unit_admin","system-accounts-panel"),false);
 assert.match(html,/id="system-accounts-panel" hidden/);assert.match(app,/if\(id==="system-accounts-panel"&&\(mode!=="admin"/);
});
