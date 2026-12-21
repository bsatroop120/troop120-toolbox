"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const {activeAsset}=require("./active-assets.cjs");

test("Password is default and email code and registration stay selectable",()=>{
 const nodes=new Map();
 const el=id=>{if(!nodes.has(id))nodes.set(id,{hidden:false,disabled:false,value:"",dataset:{},attrs:{},events:{},setAttribute(k,v){this.attrs[k]=v},addEventListener(k,v){this.events[k]=v},reset(){},focus(){}});return nodes.get(id);};
 const window={BASECAMP_EMAIL_AUTH_ENABLED:true};
 vm.runInNewContext(fs.readFileSync("docs/"+activeAsset("email-auth","js"),"utf8"),{window});
 const auth=window.createBasecampEmailAuth({client:{},el,message:()=>{},getGeneration:()=>0,getCurrentUser:()=>null,onSignedIn:()=>{}});
 auth.resetLogin();
 assert.equal(el("email-auth-options").dataset.mode,"password");
 assert.equal(el("email-auth-password-choice").attrs["aria-pressed"],"true");
 assert.equal(el("email-auth-password-field").hidden,false);
 assert.equal(el("google-sign-in").hidden,false);
 el("email-auth-code-choice").events.click();
 assert.equal(el("email-auth-options").dataset.mode,"choice");
 assert.equal(el("email-auth-choices").hidden,false);
 el("email-auth-create-choice").events.click();
 assert.equal(el("email-auth-options").dataset.mode,"create-request");
 auth.resetLogin();
 assert.equal(el("email-auth-options").dataset.mode,"password");
});
