"use strict";
const {activeAsset}=require("./active-assets.cjs");
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
const read=p=>fs.readFileSync("docs/"+p,"utf8"),src=read(activeAsset("mobile-auth-storage","js")),key="troop120-toolbox-mobile-auth";
function store(){const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)};}
function setup({local=store(),session=store(),mobile=true,SharedWorker}={}){
 const field={checked:false,disabled:false,addEventListener(k,f){this.change=f;}},choice={hidden:true},note={textContent:""};
 const win={localStorage:local,sessionStorage:session,SharedWorker},doc={documentElement:{dataset:{mobilePreview:mobile?"true":"false"}},getElementById:id=>({"mobile-stay-signed-in":field,"mobile-stay-signed-in-choice":choice,"mobile-stay-signed-in-note":note}[id])};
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
test("Temporary mobile login cannot silently adopt another saved identity; desktop fallback is tab-local",()=>{
 const shared=store(),session=store();
 const firstTab=setup({local:shared,session});
 firstTab.auth.storage.setItem(key,"first-temporary-session");
 shared.setItem(key,"second-persistent-session");
 assert.equal(setup({local:shared,session}).auth.storage.getItem(key),"first-temporary-session");
 assert.equal(setup({local:shared}).auth.storage.getItem(key),"second-persistent-session");
 firstTab.auth.storage.removeItem(key);shared.removeItem(key);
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
 const h=read("index.html"),app=read(activeAsset("app-email-auth","js")),e=read(activeAsset("email-auth","js")),preview=read(activeAsset("mobile-preview-start","js"));
 assert.ok(h.includes("./"+activeAsset("mobile-auth-storage","js"))&&h.includes("./"+activeAsset("mobile-auth-storage","css")));
 assert.ok(h.indexOf("./"+activeAsset("mobile-auth-storage","js"))<h.indexOf("./"+activeAsset("app-email-auth","js")));
 assert.ok(app.includes("storage:authStorage.storage,storageKey:authStorage.storageKey"));
 assert.ok(app.includes("persistSession:true,autoRefreshToken:true,detectSessionInUrl:true"));
 assert.ok(app.includes("client.auth.getUser()")&&app.includes('client.auth.signOut({scope:"local"})'));
 assert.ok(app.includes("emailAuth.lockForGoogle();authStorage.lockChoice()"));
 assert.ok(e.includes("onLoginBusy(value)")&&e.includes("client.auth.verifyOtp(")&&e.includes("client.auth.signInWithPassword("));
 assert.ok(preview.includes('navigator.standalone===true'));
 const t=setup();t.auth.lockChoice();assert.equal(t.field.disabled,true);t.auth.unlockChoice();assert.equal(t.field.disabled,false);
});

function workerFixture(){
 const vm=require("node:vm"),worker={};
 vm.runInNewContext(read("desktop-auth-session-worker-v1.js"),{self:worker});
 return class SharedWorker{
  constructor(){
   const page={start(){},close(){},postMessage(data){queueMicrotask(()=>server.onmessage({data}));}};
   const server={start(){},postMessage(data){queueMicrotask(()=>page.onmessage({data}));}};
   this.port=page;worker.onconnect({ports:[server]});
  }
 };
}
test("desktop tabs share temporary sessions and renewal, not durable storage or PKCE state",async()=>{
 const SharedWorker=workerFixture(),local=store(),desktopKey="troop120-toolbox-auth";
 const one=setup({mobile:false,SharedWorker,local});
 const two=setup({mobile:false,SharedWorker,local});
 const changed=[];two.auth.subscribe(raw=>changed.push(raw));
 await one.auth.storage.setItem(desktopKey,"fictional-session");
 assert.equal(await two.auth.storage.getItem(desktopKey),"fictional-session");
 assert.equal(local.getItem(desktopKey),null);
 await one.auth.storage.setItem(desktopKey+"-code-verifier","tab-specific");
 assert.equal(await two.auth.storage.getItem(desktopKey+"-code-verifier"),null);
 await two.auth.storage.setItem(desktopKey,"fictional-renewal");
 assert.equal(await one.auth.storage.getItem(desktopKey),"fictional-renewal");
 const duplicate=setup({mobile:false,SharedWorker,session:one.session,local});
 assert.equal(await duplicate.auth.storage.getItem(desktopKey),"fictional-renewal");
 await one.auth.storage.removeItem(desktopKey);
 assert.equal(await two.auth.storage.getItem(desktopKey),null);
 assert.equal(await duplicate.auth.storage.getItem(desktopKey),null);
 assert.equal(two.session.getItem(desktopKey),null);
 assert.deepEqual(changed,["fictional-session",null]);
 // A stale duplicate must not re-seed the live shared worker after sign-out.
 const stale=store();stale.setItem(desktopKey,"fictional-old-session");
 assert.equal(await setup({mobile:false,SharedWorker,session:stale}).auth.storage.getItem(desktopKey),null);
 // Browser shutdown: a new worker and empty tab cannot restore credentials.
 assert.equal(await setup({mobile:false,SharedWorker:workerFixture(),local}).auth.storage.getItem(desktopKey),null);
});
test("existing desktop session is adopted on worker startup but not a mobile saved session",async()=>{
 const session=store(),local=store(),desktopKey="troop120-toolbox-auth";
 session.setItem(desktopKey,"fictional-existing-session");local.setItem(key,"fictional-mobile-session");
 const SharedWorker=workerFixture();
 const one=setup({mobile:false,SharedWorker,session,local});
 assert.equal(await one.auth.storage.getItem(desktopKey),"fictional-existing-session");
 assert.equal(await setup({mobile:false,SharedWorker,local}).auth.storage.getItem(desktopKey),"fictional-existing-session");
 assert.equal(setup({local}).auth.storage.getItem(key),"fictional-mobile-session");
});
test("session restore rechecks on connection and visibility; renewal does not reset active workspace",()=>{
 const s=read(activeAsset("app-email-auth","js"));
 assert.match(s,/window.addEventListener\("online",async\(\)=>\{\s*await reconcileSession\(\)/);
 assert.match(s,/if\(sessionActor!==session.user\?\.id\|\|accessRetry\)await render\(session\)/);
 assert.match(s,/if\(revision!==sessionRevision\|\|signingOut\|\|rendering\|\|emailAuth.isLoginInProgress\(\)\)return/);
 assert.match(s,/if\(raw===null\)\{[\s\S]*?signedOut\("Signed out\."\)/);
 assert.match(s,/userData.user.id!==sessionActor/);
 assert.match(s,/authStorage.subscribe\(storedSessionChanged\)/);
 assert.match(s,/if\(event==="SIGNED_OUT"\)setTimeout/);
 assert.match(s,/client.auth.signOut\(\{scope:"local"\}\)/);
});
test("actual session reconciliation retains work on renewal, retries failed initial access and rejects stale reads after sign-out",async()=>{
 const source=read(activeAsset("app-email-auth","js"));
 const functions=source.slice(source.indexOf("  function reconcileSession(){"),source.indexOf("  authStorage.subscribe(storedSessionChanged);"));
 const result=new Function("client","emailAuth","el","message",`
  let sessionActor="member-a",accessRetry=false,rendering=false,startingSession=false,sessionCheck=null,signingOut=false,sessionRevision=0,sessionRecheck=false;
  let rendered=[],signedOutCount=0;
  function signedOut(){signedOutCount++;sessionActor=null;accessRetry=false;rendering=false;sessionRevision++;}
  async function render(session){rendered.push(session.user.id);sessionActor=session.user.id;accessRetry=false;}
  ${functions}
  return {reconcileSession,storedSessionChanged,rendered,signouts:()=>signedOutCount,retry:()=>{accessRetry=true;},actor:()=>sessionActor};
 `);
 let answer={data:{session:{user:{id:"member-a"}}}},busy=false;
 const lifecycle=result({auth:{getSession:()=>Promise.resolve(answer)}},{isLoginInProgress:()=>busy},()=>({hidden:true}),()=>{});
 await lifecycle.reconcileSession();
 assert.deepEqual(lifecycle.rendered,[]);
 answer={error:{name:"AuthRetryableFetchError",status:503}};
 await lifecycle.reconcileSession();
 assert.equal(lifecycle.actor(),"member-a");
 assert.equal(lifecycle.signouts(),0);
 lifecycle.retry();
 answer={data:{session:{user:{id:"member-a"}}}};
 await lifecycle.reconcileSession();
 assert.deepEqual(lifecycle.rendered,["member-a"]);
 let resolve;
 answer=new Promise(r=>{resolve=r;});
 const pending=lifecycle.reconcileSession();
 lifecycle.storedSessionChanged(null);
 resolve({data:{session:{user:{id:"member-a"}}}});
 await pending;
 assert.equal(lifecycle.actor(),null);
 assert.deepEqual(lifecycle.rendered,["member-a"]);
 busy=true;answer={data:{session:{user:{id:"member-b"}}}};
 await lifecycle.reconcileSession();
 assert.equal(lifecycle.actor(),null);
 busy=false;await lifecycle.reconcileSession();
 assert.equal(lifecycle.actor(),"member-b");
 answer={error:{name:"AuthApiError",status:401}};
 await lifecycle.reconcileSession();
 assert.equal(lifecycle.actor(),null);
 assert.equal(lifecycle.signouts(),2);
});

test("resume distinguishes connection failures from access denial and shares lifecycle hooks",()=>{
 const s=read(activeAsset("app-email-auth","js"));
 const start=s.indexOf("  function temporaryAccessFailure("),end=s.indexOf("  async function refreshLeadershipSectionAccess(",start);
 assert.ok(start>=0&&end>start);
 const retryable=new Function(s.slice(start,end)+";return temporaryAccessFailure;")();
 for(const error of [new TypeError("Failed to fetch"),{status:503},{status:429},{code:"PGRST000"},{code:"",message:"Network request failed"}])assert.equal(retryable(error),true);
 for(const error of [null,{status:401},{status:403},{code:"42501",message:"permission denied"},{code:"PGRST202"}])assert.equal(retryable(error),false);
 assert.match(s,/if\(patrolAccessSignature!==null&&temporaryAccessFailure\(error\)\)return/);
 assert.match(s,/if\(!temporaryAccessFailure\(history.error\)\)historianAllowed=/);
 assert.match(s,/window.addEventListener\("online",resumeNavigationAccess\)/);
 assert.match(s,/window.addEventListener\("pageshow",event=>\{if\(event.persisted\)void reconcileSession\(\);\}\)/);
 assert.match(s,/const resumeRoute=await browserHistory.bindResume\(user.id,unit.id\)/);
 assert.match(s,/if\(!resumeRoute\|\|openPanel\(\.\.\.resumeRoute\)!==true\)openPanel\("dashboard-panel"\)/);
});

test("live leadership checks retain the current workspace on transport errors but honor revoked permissions",async()=>{
 const s=read(activeAsset("app-email-auth","js"));
 const start=s.indexOf("  function temporaryAccessFailure("),end=s.indexOf("  function showLeadershipSection(",start);
 const make=new Function("client",`
  let generation=1,leadershipUnit="unit",advancementPlanningAllowed=true,historianAllowed=true,leadershipSectionAccess=null;
  const leadershipSectionKeys={reports:"reports"},visits=[];
  const el=()=>({hidden:false}),syncLeadershipSectionAccess=()=>{};
  const showLeadershipSection=(section)=>visits.push(section);
  ${s.slice(start,end)}
  return {refreshLeadershipSectionAccess,state:()=>({advancementPlanningAllowed,historianAllowed,visits})};
 `);
 let responses=[{error:{status:503}},{error:{status:503}},{error:{status:503}}],i=0;
 const access=make({rpc:async()=>responses[i++]});
 await access.refreshLeadershipSectionAccess("unit",1);
 assert.deepEqual(access.state(),{advancementPlanningAllowed:true,historianAllowed:true,visits:[]});
 i=0;responses=[{data:{enforced:true,features:{reports:false}}},{data:false},{data:{can_view:false}}];
 await access.refreshLeadershipSectionAccess("unit",1);
 assert.deepEqual(access.state(),{advancementPlanningAllowed:false,historianAllowed:false,visits:["home","home"]});
});
