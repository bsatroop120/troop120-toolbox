"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
const read=p=>fs.readFileSync("docs/"+p,"utf8"),src=read("mobile-auth-storage-v1.js"),key="troop120-toolbox-mobile-auth";
function store(){const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)};}
function setup({local=store(),session=store(),mobile=true}={}){
 const field={checked:false,disabled:false,addEventListener(k,f){this.change=f;}},choice={hidden:true},note={textContent:""};
 const win={localStorage:local,sessionStorage:session},doc={documentElement:{dataset:{mobilePreview:mobile?"true":"false"}},getElementById:id=>({"mobile-stay-signed-in":field,"mobile-stay-signed-in-choice":choice,"mobile-stay-signed-in-note":note}[id])};
 new Function("window",src)(win);
 const auth=win.createBasecampMobileAuthStorage(win,doc);
 return {auth,field,choice,note,local,session,choose(want){field.checked=want;field.change();}};
}
test("Mobile default is temporary; opting in restores the session after the app closes",()=>{
 const first=setup();
 assert.equal(first.field.checked,false);assert.equal(first.choice.hidden,false);
 first.auth.storage.setItem(key,"temporary-session");
 assert.equal(first.local.getItem(key),null);
 assert.equal(setup({local:first.local}).auth.storage.getItem(key),null);
 first.auth.storage.removeItem(key);
 first.choose(true);
 assert.equal(first.field.checked,true);
 first.auth.storage.setItem(key+"-code-verifier","pkce");
 assert.equal(setup({local:first.local,session:first.session}).auth.storage.getItem(key+"-code-verifier"),"pkce");
 const callback=setup({local:first.local});
 assert.equal(callback.auth.storage.getItem(key+"-code-verifier"),"pkce");
 callback.auth.storage.setItem(key,"saved-session");callback.auth.storage.removeItem(key+"-code-verifier");
 assert.equal(first.session.getItem(key),null);
 const reopened=setup({local:first.local});
 assert.equal(reopened.field.checked,true);assert.equal(reopened.auth.storage.getItem(key),"saved-session");
 reopened.auth.storage.setItem(key,"renewed-session");
 assert.equal(setup({local:first.local}).auth.storage.getItem(key),"renewed-session");
 reopened.auth.storage.removeItem(key);
 assert.equal(setup({local:first.local}).auth.storage.getItem(key),null);
 assert.equal(setup({local:first.local}).field.checked,false);
});
test("Temporary login cannot silently adopt another saved identity; desktop is untouched",()=>{
 const shared=store(),session=store();
 const t=setup({local:shared,session});
 t.choose(true);t.choose(false);
 shared.setItem(key,"other-session");
 const current=setup({local:shared,session});
 assert.equal(current.auth.storage.getItem(key),null);
 current.choose(true);assert.equal(current.field.checked,false);
 current.auth.storage.setItem(key,"temporary-account");
 assert.equal(shared.getItem(key),"other-session");
 current.auth.storage.removeItem(key);
 assert.equal(shared.getItem(key),"other-session");
 const desktop=setup({local:shared,session,mobile:false});
 assert.equal(desktop.auth.storageKey,"troop120-toolbox-auth");
 assert.equal(desktop.auth.storage,session);assert.equal(desktop.choice.hidden,true);
 const blocked=setup({local:{setItem(){throw Error("Storage denied");}}});
 assert.equal(blocked.field.disabled,true);
 blocked.auth.storage.setItem(key,"temporary");assert.equal(blocked.session.getItem(key),"temporary");
});
test("Auth choice is shared by Google, email code and password; verification is unchanged",()=>{
 const h=read("index.html"),app=read("app-email-auth-v50.js"),e=read("email-auth-v4.js"),preview=read("mobile-preview-start-v3.js");
 assert.ok(h.includes("./mobile-auth-storage-v1.js")&&h.includes("./mobile-auth-storage-v1.css"));
 assert.ok(h.indexOf("./mobile-auth-storage-v1.js")<h.indexOf("./app-email-auth-v50.js"));
 assert.ok(app.includes("storage:authStorage.storage,storageKey:authStorage.storageKey"));
 assert.ok(app.includes("persistSession:true,autoRefreshToken:true,detectSessionInUrl:true"));
 assert.ok(app.includes("client.auth.getUser()")&&app.includes('client.auth.signOut({scope:"local"})'));
 assert.ok(app.includes("emailAuth.lockForGoogle();authStorage.lockChoice()"));
 assert.ok(e.includes("onLoginBusy(value)")&&e.includes("client.auth.verifyOtp(")&&e.includes("client.auth.signInWithPassword("));
 assert.ok(preview.includes('navigator.standalone===true'));
 const t=setup();t.auth.lockChoice();assert.equal(t.field.disabled,true);t.auth.unlockChoice();assert.equal(t.field.disabled,false);
});
