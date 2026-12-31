"use strict";
const {activeAsset}=require("./active-assets.cjs");
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
const html=fs.readFileSync("docs/index.html","utf8"),app=fs.readFileSync("docs/"+activeAsset("app-email-auth","js"),"utf8"),js=fs.readFileSync("docs/"+activeAsset("login-announcements","js"),"utf8"),css=fs.readFileSync("docs/"+activeAsset("login-announcements","css"),"utf8");

test("Login announcement UI preserves regular announcements, admin editing and Eastern expiry",()=>{
 assert.ok(html.includes('id="announcement-login-important" disabled'));
 assert.ok(html.includes("Important — Show at login"));
 assert.ok(html.includes('id="login-announcement-dismiss"'));
 assert.ok(html.includes("Don't show me this again until the next big announcement."));
 assert.ok(html.includes('id="login-announcement-proceed" type="submit">Proceed'));
 assert.match(app,/accessLoadingStage\(100\);\s+if\(ticket!==generation\|\|currentUser!==user\.id\)return;\s+const resumeRoute=await browserHistory\.bindResume\(user\.id,unit\.id\);[\s\S]*?if\(ticket!==generation\|\|currentUser!==user\.id\)return;\s+if\(!resumeRoute\|\|openPanel\(\.\.\.resumeRoute\)!==true\)openPanel\("dashboard-panel"\);\s+accessRetry=false;\s+setAccessLoading\(false\);\s+void loginAnnouncements\.open\(\);/);
 assert.match(app,/loginAnnouncements\.reset\(\)/);
 assert.match(app,/save_toolbox_announcement_with_login/);
 assert.match(app,/p_expected_revision/);
 assert.match(app,/announcement-login-important"\)\.checked=row\.login_important===true/);
 assert.match(app,/dashboard\.announcements\(announcementRules\.active/);
 assert.match(css,/max-height:min\(48dvh,440px\);overflow:auto/);
 assert.match(css,/@media\(max-width:480px\)/);
});
function fixture(){
 class Node{
  constructor(){this.children=[];this.handlers={};this.textContent="";this.open=false;this.checked=false;this.disabled=false;}
  addEventListener(name,fn){this.handlers[name]=fn}
  replaceChildren(...items){this.children=items}
  append(...items){this.children.push(...items)}
  showModal(){this.open=true}
  close(){this.open=false}
  focus(){}
 }
 const nodes=new Map(),el=id=>{if(!nodes.has(id))nodes.set(id,new Node());return nodes.get(id)};
 const events={},document={hidden:false,createElement:()=>new Node(),addEventListener:(name,fn)=>events[name]=fn};
 let unit="unit",gen=1,now=Date.parse("2026-12-04T22:00:00Z"),timer=0,timers=new Map();
 const DateMock={now:()=>now,parse:Date.parse};
 const window={},calls=[];
 const notice=(id,revision,body,expires_at=null)=>({id,revision,body,expires_at});
 const data=[notice("a","a1","First announcement"),notice("b","b1","Second announcement"),notice("expired","e1","Expired message","2026-12-04T21:00:00Z")];
 const client={rpc:async(name,args)=>{calls.push({name,args});return name==="get_toolbox_login_announcements"?{data:data.slice()}:{data:args.p_items.length}}};
 new Function("window","document","Date","setTimeout","clearTimeout",js)(window,document,DateMock,(fn,delay)=>{timers.set(++timer,{fn,delay});return timer;},id=>timers.delete(id));
 const ctrl=window.createBasecampLoginAnnouncements({client,el,getUnit:()=>unit,getGeneration:()=>gen});
 const dialog=el("login-announcement-dialog"),checkbox=el("login-announcement-dismiss"),list=el("login-announcement-list"),status=el("login-announcement-status"),proceed=el("login-announcement-proceed");
 return {ctrl,client,calls,data,dialog,checkbox,list,status,proceed,notice,events,reminder:el("login-announcement-reminder"),reminderField:el("login-announcement-reminder-field"),submit:()=>el("login-announcement-form").handlers.submit({preventDefault(){}}),switchAccount:()=>{gen++;unit="other";ctrl.reset()},setTime:value=>{now=Date.parse(value);for(const {fn} of [...timers.values()])fn()}};
}
test("Multiple active notices appear; Proceed without checking does not persist dismissal",async()=>{
 const f=fixture();await f.ctrl.open();assert.equal(f.dialog.open,true);assert.equal(f.checkbox.checked,false);assert.deepEqual(f.list.children.map(n=>n.children[0].textContent),["First announcement","Second announcement"]);
 await f.submit();assert.equal(f.dialog.open,false);assert.equal(f.calls.length,1);
 await f.ctrl.open();assert.equal(f.dialog.open,true);assert.equal(f.list.children.length,2);
 f.data.push(f.notice("c","c1","New while window open"));f.checkbox.checked=true;await f.submit();
 assert.equal(f.dialog.open,false);assert.deepEqual(f.calls.at(-1),{name:"ack_toolbox_login_announcements_with_reminder",args:{p_unit_id:"unit",p_items:[{id:"a",revision:"a1"},{id:"b",revision:"b1"}],p_days:null}});
});
test("An expired message disappears while open, and all expired notices close the window",async()=>{
 const f=fixture();f.data.splice(0,3,f.notice("a","a1","Expiring","2026-12-04T22:01:00Z"),f.notice("b","b1","Later expiry","2026-12-04T22:02:00Z"));
 await f.ctrl.open();assert.equal(f.list.children.length,2);
 f.setTime("2026-12-04T22:01:00Z");assert.equal(f.list.children.length,1);assert.equal(f.list.children[0].children[0].textContent,"Later expiry");
 f.setTime("2026-12-04T22:02:00Z");assert.equal(f.dialog.open,false);
});
test("A failed preference save allows retry or Proceed; stale account responses cannot reopen a dialog",async()=>{
 const f=fixture();await f.ctrl.open();f.checkbox.checked=true;f.client.rpc=async()=>({error:{message:"Offline"}});await f.submit();assert.equal(f.dialog.open,true);assert.match(f.status.textContent,/could not be saved/);assert.equal(f.proceed.disabled,false);f.checkbox.checked=false;await f.submit();assert.equal(f.dialog.open,false);
 let complete;f.client.rpc=()=>new Promise(resolve=>{complete=resolve;});const pending=f.ctrl.open();f.switchAccount();complete({data:f.data});await pending;assert.equal(f.dialog.open,false);assert.equal(f.list.children.length,0);
});

test("Proceed uses a standard width centered button at every screen size",()=>{
 assert.match(css,/#login-announcement-proceed\{align-self:center;width:auto;[^}]*justify-content:center/);
 assert.doesNotMatch(css,/#login-announcement-proceed\{[^}]*width:100%/);
});

test("Reminder dropdown appears only when checked, offers the requested intervals and resets on uncheck or account change",async()=>{
 const f=fixture();await f.ctrl.open();assert.equal(f.reminderField.hidden,true);assert.equal(f.reminder.disabled,true);
 for(const days of [1,2,5,7]){f.checkbox.checked=true;f.checkbox.handlers.change();assert.equal(f.reminderField.hidden,false);assert.equal(f.reminder.disabled,false);f.reminder.value=String(days);await f.submit();assert.equal(f.calls.at(-1).name,"ack_toolbox_login_announcements_with_reminder");assert.equal(f.calls.at(-1).args.p_days,days);assert.equal(f.reminderField.hidden,true);await f.ctrl.open();}
 f.checkbox.checked=true;f.checkbox.handlers.change();f.reminder.value="5";f.checkbox.checked=false;f.checkbox.handlers.change();assert.equal(f.reminder.value,"");assert.equal(f.reminderField.hidden,true);f.switchAccount();assert.equal(f.reminder.disabled,true);
 for(const [value,label] of [["1","In 1 day"],["2","In 2 days"],["5","In 5 days"],["7","In 1 week"]])assert.ok(html.includes('<option value="'+value+'">'+label+'</option>'));
});
