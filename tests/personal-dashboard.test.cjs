"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const {activeAsset}=require("./active-assets.cjs");
const read=(name,ext="js")=>fs.readFileSync("docs/"+activeAsset(name,ext),"utf8");
const context=vm.createContext({window:{}});
vm.runInContext(read("scoutbook-overlay"),context);
vm.runInContext(read("personal-dashboard"),context);
const R=context.window.BasecampPersonalDashboardRules,SB=context.window.BasecampScoutbookOverlay;
test("personal targets exclude unrelated staff-visible Scouts, inactive/uneditable and other relationship types",()=>{
 const access={staff:true,scouts:[{scout_id:"linked",can_edit:true},{scout_id:"other",can_edit:false}]};
 assert.equal(R.authorizedTarget(access,"linked"),true);assert.equal(R.authorizedTarget(access,"other"),false);assert.equal(R.authorizedTarget(access,"unknown"),false);
 const rows=[{id:"linked",display_name:"Fictional A"},{id:"other",display_name:"Fictional B"},{id:"unknown",display_name:"Fictional C"}];
 assert.deepEqual(Array.from(R.familyTargets(rows,new Map([["linked","guardian"],["other","sibling"]])).map(x=>x.id)),["linked"]);
});
test("rank progress is recorded dates only; earned badges are excluded and personal workbooks remain unverified",()=>{
 const m=SB.model({rank_rows:[["Scout","","","1/1/2026"],["Tenderfoot","1a","Show gear","2/1/2026"],["Tenderfoot","1b","Explain gear",""]],badge_rows:[["Cooking","50%"],["First Aid","1/1/2026"]],mb_progress:[{badge_name:"Cooking",edition_year:2026,remaining:"2a, 3b"}]});
 const r=R.rankSummary(m,SB);assert.equal(r.highest,"Scout");assert.equal(r.next,"Tenderfoot");assert.equal(r.done,1);assert.equal(r.total,2);assert.equal(r.undated[0].id,"1b");
 const b=R.badgeSummary(m,[{badge_key:"first-aid",title:"First Aid"},{badge_key:"camping",title:"Camping"}],SB);
 assert.deepEqual(Array.from(b.map(x=>x.id)),["camping","cooking"]);assert.equal(b[0].personal,true);assert.equal(b[1].reports[0].remaining,"2a, 3b");assert.equal(R.rankSummary(null,SB),null);
});
test("partials count deduplicated official in-progress badges and excludes earned badges; unknown is not zero",()=>{
 const m=SB.model({rank_rows:[],badge_rows:[["Cooking","50%"],["Cooking","75%"],["First Aid","30%"],["First Aid","1/1/2026"]],mb_progress:[{badge_name:"Camping",edition_year:2026,remaining:"2a"},{badge_name:"Cooking",edition_year:2026,remaining:"1"},{badge_name:"First Aid",edition_year:2026,remaining:"4"}]});
 assert.equal(R.partialCount(m),2);assert.equal(R.partialCount(SB.model({rank_rows:[],badge_rows:[]})),0);assert.equal(R.partialCount(null),null);
});
test("dashboard merit badge metrics use earned badges and unique Eagle-required categories",()=>{
 const model=SB.model({rank_rows:[],badge_rows:[["Swimming","1/1/2026"],["Hiking","1/2/2026"],["First Aid","1/3/2026"],["Cooking","50%"]]});
 const metrics=R.badgeMetrics(model);assert.equal(metrics.earned,3);assert.equal(metrics.partials,1);assert.equal(metrics.required,2);assert.equal(R.badgeMetrics(null),null);
});
test("report and RSVP summaries consume only the selected Scout's personal rows",()=>{
 const a={assignments:[{owner_member_id:"linked",position_code:"scribe",can_submit:true},{owner_member_id:"other",position_code:"scribe",can_submit:true},{owner_member_id:"linked",position_code:"bugler",can_submit:false}]};
 const rows=[{owner_member_id:"other",position_code:"scribe",is_submitted:true}];
 assert.equal(R.reportStates(a,rows,"linked").length,1);assert.equal(R.reportStates(a,rows,"linked")[0].state,"missing");
 assert.equal(R.personalRSVP({enabled:true,roster:[{member_id:"linked",personal:false,status:"going"}]},"linked"),null);
 assert.equal(R.personalRSVP({enabled:true,roster:[{member_id:"other",personal:true,status:"going"},{member_id:"linked",personal:true,status:null}]},"linked").status,null);
 assert.equal(R.personalRSVP({enabled:false,roster:[{member_id:"linked",personal:true}]},"linked"),null);
});
test("events are bounded and deduplicated; missing data remains unknown",()=>{
 assert.equal(R.eventRows(null,x=>x.key),null);
 assert.deepEqual(Array.from(R.eventRows([{key:"a"},{key:"a"},{key:"b"},{key:"c"},{key:"d"}],x=>x.key).map(x=>x.key)),["a","b","c"]);
});
test("active integration uses existing server checks and clears personal content on navigation",()=>{
 const app=read("app-email-auth"),personal=read("personal-dashboard"),html=fs.readFileSync("docs/index.html","utf8");
 assert.ok(app.includes("personalDashboard.reset();"));
 assert.ok(app.includes("BasecampPersonalDashboardRules.familyTargets"));
 assert.ok(app.includes('personalDashboard.openHome(ownScoutId,headerMemberName,!!familyUnit,refreshDashboard)'));
 assert.ok(personal.includes('client.rpc("get_toolbox_advancement_access"'));
 assert.ok(personal.includes('.eq("scout_member_id",id).in("relationship_type",["parent","guardian"])'));
 assert.ok(personal.includes('.eq("owner_member_id",id).eq("report_month"'));
 assert.ok(personal.includes("call===seq&&session.unit===getUnit()&&session.actor===getActor()&&session.generation===getGeneration()"));
 assert.ok(!personal.includes("innerHTML"));assert.ok(!personal.includes("localStorage"));
 assert.ok(html.includes('id="home-personal-dashboard"'));assert.ok(html.includes('id="family-personal-dashboard"'));
});

test("My Scouting Trail reuses the personal dashboard and never grants family access to a Scout",()=>{
 const app=read("app-email-auth"),personal=read("personal-dashboard"),quick=read("quick-access"),event=read("event-information"),html=fs.readFileSync("docs/index.html","utf8");
 assert.ok(app.includes('else if(ownRoles.includes("scout")&&member.member_type==="youth")'));
 assert.ok(app.includes('addNav("my-scouts-panel","My Scouting Trail","navigation","award")'));
 assert.ok(app.includes('addNav("my-scouts-panel",personalDashboardLabel(),"account-navigation"'));
 assert.ok(app.includes('personalDashboard.openTrail(headerMemberName)'));
 assert.ok(personal.includes('begin("trail",[{id,name}])'));
 assert.ok(personal.includes('const id=getOwnScoutId();'));
 assert.ok(personal.includes('}else if(id!==getOwnScoutId())return false;'));
 assert.ok(personal.includes('if(mode==="family"){'));
 assert.ok(personal.includes('mode==="family"||mode==="trail"'));
 assert.ok(personal.includes('mode==="scout"?"dashboard-panel":"my-scouts-panel"'));
 assert.ok(personal.includes('action("Open My Scouting Trail"'));
 assert.ok(quick.includes('Object.defineProperty(byKey.get("my-scouts"),"title",{get:personalDashboardLabel})'));
 assert.ok(quick.includes('|My Scouts|My Scouting Trail|'));
 assert.ok(event.includes('"← Back to "+personalDashboardLabel()'));
 assert.ok(html.includes('aria-label="My Scouting Trail"'));
 assert.ok(html.includes('id="my-scouts-title"'));
});

test("Senior rank progress uses the complete requirement list, not the uploaded row count",()=>{
 const catalog=JSON.parse(read("advancement").split("\n")[2].trim().replace(/^const catalog=/,"").replace(/;$/,""));
 const totals={Star:14,Life:18,Eagle:27};
 for(const [rank,total] of Object.entries(totals)){
  const m=SB.model({rank_rows:[[rank,"1","Active","1/1/2026"],[rank,"2","Spirit",""],[rank,"2","Spirit","2/1/2026"],[rank,"2","Spirit","2/1/2026"],[rank,"99","Unrecognized","3/1/2026"]],badge_rows:[]});
  const rows=SB.rankRequirementRows(m,rank),p=SB.rankProgress(m,rank);
  assert.deepEqual(Array.from(rows.filter(x=>!x.id.startsWith("3.")).map(x=>x.id)),catalog[rank].filter(x=>x[0]!=="3").map(x=>x[0]));
  assert.equal(p.total,total);assert.equal(p.done,2);assert.equal(rows.length,total);
  assert.equal(SB.rankProgress(SB.model({rank_rows:[],badge_rows:[]}),rank).total,total);
  assert.equal(SB.rankProgress(SB.model({rank_rows:[],badge_rows:[]}),rank).done,0);
  assert.equal(SB.rankProgress(null,rank).total,0);
  assert.equal(SB.rankProgress(SB.model({rank_rows:[[rank,"","","1/1/2026"]],badge_rows:[]}),rank).done,total);
 }
 const first=SB.model({rank_rows:[["First Class","","","1/1/2026"],["Star","6a","Parent safety","2/1/2026"],["Star","6b","Safety videos",""],["Star","6","Parent row","2/1/2026"]],badge_rows:[]});
 assert.equal(SB.rankProgress(first,"Star").done,1);
 const r=R.rankSummary(first,SB);assert.equal(r.total,14);assert.equal(r.done,1);assert.equal(r.undated.length,13);
 assert.equal(Math.round(100*r.done/r.total),7);
});

test("Senior rank credit allocates dated badges once, caps required and other slots, and never double counts requirement 3",()=>{
 const names=["Swimming","Hiking","Cycling","Emergency Preparedness","Lifesaving","Environmental Science","Sustainability","First Aid","Cooking","Camping","Citizenship in the Community","Citizenship in the Nation","Citizenship in the World","Communication","Personal Fitness","Personal Management","Family Life","Basketry","Art","Chess","Music","Reading","Fishing","Archery","Wood Carving"];
 const make=(names,rank_rows=[])=>SB.model({rank_rows,badge_rows:[...names.map(x=>[x,"2/1/2026"]),...(names.includes("Swimming")?[["Swimming","2/2/2026"]]:[]),["Photography","100%"],["Pioneering","60%"]]});
 const alt=make(names.slice(0,7),[["Star","3","Merit badges","3/1/2026"],["Life","3","Merit badges","3/1/2026"],["Eagle","3","Merit badges","3/1/2026"]]);
 for(const [rank,required,other,total] of [["Star",4,2,14],["Life",7,0,18],["Eagle",3,4,27]]){
  const b=SB.rankBadgeCredit(alt,rank),p=SB.rankProgress(alt,rank);
  assert.equal(b.required.length,required);assert.equal(b.other.length,other);
  assert.equal(new Set([...b.required,...b.other].map(x=>x.id)).size,required+other);
  assert.equal(p.done,required+other);assert.equal(p.total,total);
 }
 const all=make(names);
 for(const [rank,required,other,total] of [["Star",4,2,14],["Life",7,4,18],["Eagle",13,8,27]]){
  const b=SB.rankBadgeCredit(all,rank),p=SB.rankProgress(all,rank);
  assert.equal(b.required.length,required);assert.equal(b.other.length,other);
  assert.equal(p.done,required+other);assert.equal(p.total,total);
 }
 const electives=SB.model({rank_rows:[],badge_rows:["Art","Chess","Basketry","Music","Reading","Fishing","Archery","Wood Carving","Photography"].map(x=>[x,"2/1/2026"])});
 assert.equal(SB.rankProgress(electives,"Star").done,2);assert.equal(SB.rankProgress(electives,"Life").done,4);assert.equal(SB.rankProgress(electives,"Eagle").done,8);
 const legacy=SB.model({rank_rows:[],badge_rows:[["Citizenship in Society","12/1/2026"]]});
 assert.equal(SB.rankBadgeCredit(legacy,"Star").required.length,1);assert.equal(SB.rankBadgeCredit(legacy,"Life").required.length,1);assert.equal(SB.rankBadgeCredit(legacy,"Eagle").required.length,0);assert.equal(SB.rankBadgeCredit(legacy,"Eagle").other.length,1);
 const noDate=SB.model({rank_rows:[["Star","3","Merit badges","3/1/2026"]],badge_rows:[["First Aid","100%"],["Cooking","80%"],["Camping","2/30/2026"]]});
 assert.equal(SB.rankProgress(noDate,"Star").done,0);
 const fixture=SB.model({rank_rows:[["First Class","","","1/1/2026"],["Star","1","Activity","2/1/2026"]],badge_rows:[["First Aid","2/1/2026"],["Cooking","2/1/2026"],["Swimming","2/1/2026"],["Hiking","2/1/2026"],["Art","2/1/2026"],["Chess","2/1/2026"]]});
 const personal=R.rankSummary(fixture,SB);assert.equal(personal.done,7);assert.equal(personal.total,14);assert.equal(personal.undated.length,7);assert.equal(personal.badgeText,"4/4 Eagle-required · 2/2 other merit badges");
});

test("active asset discovery supports cache-version query strings without changing file selection",()=>{
 const {linkedAssets}=require("./active-assets.cjs");
 assert.deepEqual(linkedAssets('<script defer src="./app-email-auth-v68.js?v=calendar-auto-1"></script><link rel="stylesheet" href="./annual-calendar-v1.css?v=5#test"><script src="./personal-dashboard-v8.js"></script><script src="https://example.invalid/remote.js"></script>'),["app-email-auth-v68.js","annual-calendar-v1.css","personal-dashboard-v8.js"]);
 assert.deepEqual(linkedAssets('<script src="./app-email-auth-v68.js?v=1"></script><script src="./app-email-auth-v68.js?v=2"></script>'),["app-email-auth-v68.js","app-email-auth-v68.js"]);
 assert.match(activeAsset("app-email-auth"),/^app-email-auth-v\d+\.js$/);
});

test("Upcoming Events annual calendar shortcut uses guarded dashboard routing without changing View All",()=>{
 const html=fs.readFileSync("docs/index.html","utf8");
 const header=html.match(/<header class="dashboard-card-heading"><h3><span data-dashboard-icon="calendar"><\/span>Upcoming Events<\/h3>[\s\S]*?<\/header>/)?.[0];
 assert.ok(header,"Upcoming Events card header");
 assert.match(header,/data-dashboard-route="annual-calendar" data-annual-release hidden aria-label="Open Troop Annual Calendar"/);
 assert.ok(header.indexOf("Upcoming Events")<header.indexOf('data-dashboard-route="annual-calendar"')&&header.indexOf('data-dashboard-route="annual-calendar"')<header.indexOf('data-dashboard-route="events"'),"shortcut between heading and View All");
 const actions=[],notifications=[],buttons=["annual-calendar","events"].map(key=>({dataset:{dashboardRoute:key},addEventListener(_type,fn){this.click=fn;}}));
 let authorized=true,unit="fictional",mobile=false;
 const panel={hidden:false,querySelectorAll:()=>buttons},destination={hidden:false};
 const elements=new Map([["dashboard-panel",panel],["annual-calendar-panel",destination],["overview-panel",destination]]);
 const el=id=>{if(!elements.has(id))elements.set(id,{addEventListener(){}});return elements.get(id);};
 const sandbox=vm.createContext({window:{},document:{documentElement:{dataset:{}},dispatchEvent:e=>notifications.push(e.detail)},CustomEvent:class{constructor(type,{detail}){this.type=type;this.detail=detail;}}});
 vm.runInContext(read("dashboard"),sandbox);
 sandbox.window.createBasecampDashboard({client:{},el,icon:()=>null,getUnit:()=>unit,getGeneration:()=>1,canOpen:p=>p!=="annual-calendar-panel"||authorized,navigate:(...args)=>actions.push(args)});
 buttons[0].click();buttons[1].click();assert.deepEqual(actions,[["annual-calendar-panel"],["overview-panel"]]);
 authorized=false;buttons[0].click();assert.equal(actions.length,2,"release/access denied");
 authorized=true;unit=null;buttons[0].click();assert.equal(actions.length,2,"signed-out account");
 unit="fictional";panel.hidden=true;buttons[0].click();assert.equal(actions.length,2,"hidden dashboard");
 panel.hidden=false;sandbox.document.documentElement.dataset.mobilePreview="true";buttons[0].click();
 assert.deepEqual(actions.at(-1),["annual-calendar-panel"]);
 assert.equal(notifications.at(-1).panel,"annual-calendar-panel","mobile navigation uses existing destination event");
});

test("browser history replaces sign-in, restores permitted routes, and preserves canceled edits",()=>{
 const create=require("../docs/browser-history-v1.js"),entries=[null],calls=[];
 let pos=0,onPop,allowed=true,visible=null;
 const win={history:{replaceState(s){entries[pos]=s;},pushState(s){entries.splice(++pos);entries[pos]=s;},go(delta){pos+=delta;onPop({state:entries[pos]});}},addEventListener(name,fn){if(name==="popstate")onPop=fn;}};
 const nav=create(win,(...args)=>{calls.push(args);if(!allowed)return false;visible=args[0];nav.record(args);return true;});
 nav.record(["dashboard"]);assert.equal(entries.length,1);
 nav.record(["dashboard"]);assert.equal(entries.length,1);
 nav.record(["events"]);nav.record(["event", {id:"private-event-id"}]);assert.equal(entries.length,3);
 assert.ok(!JSON.stringify(entries).includes("private-event-id"));
 win.history.go(-1);assert.equal(visible,"events");assert.equal(pos,1);
 win.history.go(1);assert.equal(visible,"event");assert.equal(pos,2);
 allowed=false;win.history.go(-1);assert.equal(pos,2);assert.equal(visible,"event");
 allowed=true;win.history.go(-1);assert.equal(visible,"events");
 nav.record(["profile"]);assert.equal(entries.length,3);
 const previous=entries[0];nav.clear();onPop({state:previous});assert.equal(calls.length,4);
 nav.record(["dashboard"]);assert.notEqual(entries[pos].basecampHistory,previous.basecampHistory);
});
test("sign-in and dashboard card requests have independent critical paths",()=>{
 const app=read("app-email-auth"),dashboard=read("dashboard");
 assert.doesNotMatch(app,/1200-\(performance.now\(\)-accessScreenStartedAt\)/);
 assert.match(app,/Promise.all\(\[\s*client.from\("user_roles"\)[\s\S]*?client.from\("units"\)/);
 assert.match(app,/Promise.all\(\[displayName,linkRequest\]\)/);
 assert.match(app,/performance.measure\("basecamp-auth-to-dashboard"/);
 assert.match(app,/administrationLayout.load\(\).then\(\(\)=>dashboard.refreshConfiguredCards\(\)\)/);
 assert.match(dashboard,/const tasks=\[\s*loadDashboardButtons\(unit,valid,force\),/);
});

// Shared session-cache foundation (also used by future Dashboard data loaders).
function sharedCache(options={}){
 const sandbox={window:{},structuredClone,performance};
 vm.runInNewContext(read("application-cache"),sandbox);
 return sandbox.window.createBasecampApplicationCache(options);
}
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
test("shared cache has five-minute freshness, deduplicates reads and refreshes stale data in the background",async()=>{
 let time=0,calls=0;const cache=sharedCache({now:()=>time}),scope=cache.bind("actor-a","unit-a");
 const first=deferred(),loader=()=>{calls++;return first.promise;};
 const a=scope.read("example:list",loader),b=scope.read("example:list",loader);
 await Promise.resolve();assert.equal(calls,1);
 first.resolve([{name:"Fictional value"}]);const [one,two]=await Promise.all([a,b]);
 one.value[0].name="changed";assert.equal(two.value[0].name,"Fictional value");
 time=299999;assert.equal(scope.isFresh("example:list"),true);
 assert.equal((await scope.read("example:list",loader)).value[0].name,"Fictional value");assert.equal(calls,1);
 time=300000;assert.equal(scope.isFresh("example:list"),false);
 const renewed=deferred(),reload=()=>{calls++;return renewed.promise;};
 const [stale,other]=await Promise.all([scope.read("example:list",reload),scope.read("example:list",reload)]);
 assert.equal(stale.stale,true);assert.equal(other.value[0].name,"Fictional value");assert.equal(calls,2);
 renewed.resolve([{name:"Updated value"}]);
 assert.equal((await stale.refresh)[0].name,"Updated value");assert.equal((await other.refresh)[0].name,"Updated value");
 assert.equal((await scope.read("example:list",reload)).stale,false);
});
test("cache failures are retryable, stale fallback is bounded, force refresh shares pending work",async()=>{
 let time=0,calls=0;const scope=sharedCache({now:()=>time}).bind("a","u");
 await assert.rejects(scope.read("failure",()=>Promise.reject(Error("temporary"))),/temporary/);
 assert.equal((await scope.read("failure",()=>null)).value,null);
 await scope.read("value",()=>42);
 time=300000;const bad=await scope.read("value",()=>{throw Error("offline");});
 assert.equal(bad.value,42);await assert.rejects(bad.refresh,/offline/);
 time=600000;await assert.rejects(scope.read("value",()=>{throw Error("still offline");}),/still offline/);
 const next=deferred(),loader=()=>{calls++;return next.promise;};
 const a=scope.read("value",loader,{force:true}),b=scope.read("value",loader,{force:true});
 await Promise.resolve();assert.equal(calls,1);next.resolve(43);
 assert.equal((await a).value,43);assert.equal((await b).value,43);
});
test("targeted invalidation drops stale in-flight reads without affecting unrelated cached data",async()=>{
 let time=0;const scope=sharedCache({now:()=>time}).bind("a","u");
 await scope.read("a",()=>1);await scope.read("b",()=>2);
 const old=deferred(),pending=scope.read("a",()=>old.promise,{force:true});
 await Promise.resolve();scope.invalidate("a");
 assert.equal((await scope.read("a",()=>3)).value,3);
 old.resolve(1);await assert.rejects(pending,/invalidated/);
 assert.equal((await scope.read("b",()=>99)).value,2);
 assert.equal((await scope.read("a",()=>99)).value,3);
});
test("account and unit switches or sign-out revoke old cache handles and pending responses",async()=>{
 const cache=sharedCache();
 assert.throws(()=>cache.bind(null,"unit"),/Verified/);
 const old=cache.bind("actor-a","unit-a"),pending=deferred();
 assert.ok(old.matches("actor-a","unit-a"));assert.ok(!old.matches("actor-a","unit-b"));
 const loading=old.read("private",()=>pending.promise);await Promise.resolve();
 const next=cache.bind("actor-a","unit-b");assert.ok(!old.matches("actor-a","unit-a"));
 assert.equal((await next.read("private",()=>2)).value,2);
 pending.resolve(1);await assert.rejects(loading,/scope ended/);
 await assert.rejects(old.read("private",()=>3),/scope ended/);
 old.invalidate("private");assert.equal((await next.read("private",()=>99)).value,2);
 const another=cache.bind("actor-b","unit-b");assert.equal((await another.read("private",()=>4)).value,4);
 cache.clear();assert.equal(another.isFresh("private"),false);
 await assert.rejects(another.read("private",()=>5),/scope ended/);
});
test("cache stays within capacity and evicts least recently used settled entries",async()=>{
 const scope=sharedCache({maxEntries:2}).bind("a","u");
 await scope.read("one",()=>1);await scope.read("two",()=>2);await scope.read("one",()=>99);
 await scope.read("three",()=>3);assert.equal(scope.isFresh("two"),false);assert.equal(scope.isFresh("one"),true);
 assert.equal((await scope.read("two",()=>22)).value,22);
});
test("personal appearance pilot caches reads, invalidates only successful writes, ignores obsolete refreshes",async()=>{
 let time=0,reads=0,failSave=false,refresh=null,stored={mode:"light",mobile_mode:"system"};
 const cache=sharedCache({now:()=>time}),scope=cache.bind("a","u");
 const fields={},el=id=>fields[id]??=( {value:"",addEventListener(name,fn){this[name]=fn;}} );
 const root={dataset:{}},window={matchMedia:()=>({matches:false,addEventListener(){}})};
 vm.runInNewContext(read("personal-appearance"),{window,document:{documentElement:root}});
 const client={from:()=>({select:()=>({eq:()=>({maybeSingle:()=>{reads++;return refresh?refresh.promise:Promise.resolve({data:{...stored},error:null});}})})}),
  rpc:async(_name,args)=>{if(failSave)return {error:Error("failed")};stored={...stored,[args.p_platform==="desktop"?"mode":"mobile_mode"]:args.p_mode};return {data:{...stored}};}};
 const controller=window.createBasecampPersonalAppearance({client,el,message(){},getActor:()=>"a",getGeneration:()=>1,getCache:()=>scope});
 await controller.load();await controller.load();assert.equal(reads,1);assert.equal(root.dataset.basecampAppearance,"light");
 const field=el("appearance-mode"),flush=()=>new Promise(resolve=>setImmediate(resolve));
 failSave=true;field.value="dark";field.change();await flush();assert.equal(scope.isFresh("settings:personal-appearance"),true);
 failSave=false;time=300000;refresh=deferred();
 await controller.load();assert.equal(reads,2);
 field.value="dark";field.change();await flush();
 assert.equal(root.dataset.basecampAppearance,"dark");assert.equal(scope.isFresh("settings:personal-appearance"),false);
 refresh.resolve({data:{mode:"light",mobile_mode:"system"}});await flush();
 assert.equal(root.dataset.basecampAppearance,"dark"); // Old refresh cannot overwrite the successful save.
 refresh=null;await controller.load();assert.equal(reads,3);assert.equal(root.dataset.basecampAppearance,"dark");
 assert.equal(scope.isFresh("settings:personal-appearance"),true);
});
test("shared cache is linked before app initialization and bounded by verified workspace lifecycle",()=>{
 const html=fs.readFileSync("docs/index.html","utf8"),app=read("app-email-auth"),cache=read("application-cache");
 assert.ok(html.indexOf("application-cache-v1.js")<html.indexOf("app-email-auth-v199.js"));
 assert.match(app,/function clearWorkspace\(\) \{\s*clearApplicationCache\(\)/);
 assert.match(app,/signingOut=true;sessionRevision\+\+;\s*clearApplicationCache\(\)/);
 assert.match(app,/if\(ticket!==generation\|\|currentUser!==user.id\)return;[\s\S]*?cacheScope=applicationCache.bind\(user.id,unit.id\)/);
 assert.doesNotMatch(cache,/localStorage|sessionStorage|indexedDB|setInterval|fetch\(/);
});

test("report publication clears only personal rank cache keys",async()=>{
 const scope=sharedCache().bind("a","u");
 await scope.read("dashboard:personal-rank:a",()=>1);await scope.read("dashboard:personal-rank:b",()=>2);await scope.read("dashboard:counts",()=>3);
 scope.invalidatePrefix("dashboard:personal-rank:");
 assert.equal(scope.isFresh("dashboard:personal-rank:a"),false);
 assert.equal(scope.isFresh("dashboard:personal-rank:b"),false);
 assert.equal((await scope.read("dashboard:counts",()=>99)).value,3);
});


test("page state is session scoped, bounded, and restores scroll after content arrives",()=>{
 const create=require("../docs/browser-history-v1.js"),listeners={},observers=[];
 class Observer{constructor(fn){this.fn=fn;observers.push(this);}observe(){}disconnect(){this.disconnected=true;}}
 let desktop=true,top=0,max=500;
 const pane={get scrollTop(){return top;},set scrollTop(v){top=Math.min(v,max);}};
 const win={history:{},scrollY:0,scrollTo(x,y){this.scrollY=y;},matchMedia(){return {matches:desktop};},addEventListener(k,fn){listeners[k]=fn;},MutationObserver:Observer,ResizeObserver:Observer};
 const nav=create(win,()=>true),state=nav.pageState,content={hidden:false};
 state.set("filter","ignored");assert.equal(state.get("filter"),undefined);
 state.bind("actor","unit",1);state.set("filter",{year:2025});const value=state.get("filter");value.year=2026;assert.equal(state.get("filter").year,2025);
 state.enter("events",pane,content);pane.scrollTop=360;state.leave();
 max=80;pane.scrollTop=0;state.enter("events",pane,content);assert.equal(top,80);
 max=500;observers.at(-1).fn();assert.equal(top,360);assert.ok(observers.at(-1).disconnected);
 state.leave();desktop=false;state.enter("photos",pane,content);win.scrollY=280;state.leave();win.scrollY=0;state.enter("photos",pane,content);assert.equal(win.scrollY,280);
 state.leave();desktop=true;max=10;state.enter("events",pane,content);listeners.wheel();assert.ok(observers.at(-1).disconnected);
 state.bind("actor","unit",1);assert.equal(state.get("filter").year,2025);
 state.bind("actor","other-unit",1);assert.equal(state.get("filter"),undefined);
 state.set("filter",1);state.bind("other-actor","other-unit",1);assert.equal(state.get("filter"),undefined);
 state.set("filter",2);nav.clear();assert.equal(state.get("filter"),undefined);
});


test("live authorization reads deduplicate only concurrent work and reject invalidated scopes",async()=>{
 const root=sharedCache(),scope=root.bind("a","u"),first=deferred();let calls=0;
 const load=()=>{calls++;return first.promise;};
 const a=scope.share("navigation:live:false",load),b=scope.share("navigation:live:false",load);
 await Promise.resolve();assert.equal(calls,1);first.resolve({allowed:true});
 assert.equal((await a).allowed,true);assert.equal((await b).allowed,true);
 assert.equal(scope.isFresh("navigation:live:false"),false);
 assert.equal((await scope.share("navigation:live:false",()=>({allowed:false}))).allowed,false);
 const second=deferred(),pending=scope.share("patrol:live:1",()=>second.promise);await Promise.resolve();
 scope.invalidatePrefix("patrol:");second.resolve({allowed:true});await assert.rejects(pending,/invalidated/);
 const third=deferred(),out=scope.share("navigation:live:true",()=>third.promise);await Promise.resolve();
 root.bind("b","u");third.resolve({allowed:true});await assert.rejects(out,/scope ended/);
});
test("page caches remain opt-in with live access and manual refresh",()=>{
 const app=read("app-email-auth"),annual=read("annual-calendar"),advance=read("advancement"),navigation=read("administration-layout"),guide=read("learning-center");
 assert.match(app,/readVisibility\(client,unit\)/);
 assert.match(app,/cache\.read\("patrol:count:"/);
 assert.match(annual,/if\(!cache\|\|!refreshes\|\|canAdmin\(\)===true\)return await loader\(\)/);
 assert.match(annual,/can_manage_types:false/);
 assert.match(advance,/if\(!cache\|\|!overview\)return/);
 assert.match(advance,/get_toolbox_advancement_access/);
 assert.match(navigation,/cache\.share\("navigation:live:"/);
 assert.match(guide,/Promise\.all\(\[library,scope\.resolve\(\)\]\)/);
});

test("reload restores only static authorized routes in the same tab and scope",async()=>{
 const create=require("../docs/browser-history-v1.js"),storage=new Map(),entries=[null];
 let position=0,pop,nav,allowed=true,visible=null;
 const win={crypto:require("node:crypto").webcrypto,sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},history:{
  get state(){return entries[position];},replaceState(s){entries[position]=s;},pushState(s){entries.splice(++position);entries[position]=s;},go(delta){position+=delta;pop({state:entries[position]});}
 },addEventListener(name,fn){if(name==="popstate")pop=fn;}};
 const load=()=>create(win,(...args)=>{if(!allowed)return false;visible=args;nav.record(args);return true;});
 nav=load();assert.equal(await nav.bindResume("private-actor","private-unit"),null);
 nav.record(["dashboard-panel"]);nav.record(["overview-panel"]);
 nav.record(["event-details-panel",{event:{id:"private-event",name:"private-title"},back:"annual-calendar-panel"}]);
 assert.equal(entries[2].page,"annual-calendar-panel");
 assert.doesNotMatch(JSON.stringify([entries,[...storage.values()]]),/private-actor|private-unit|private-event|private-title/);
 nav=load();assert.deepEqual(await nav.bindResume("private-actor","private-unit"),["annual-calendar-panel",null,"troop"]);
 nav.record(["annual-calendar-panel",null,"troop"]);
 assert.equal(entries.length,3);assert.equal(position,2);
 win.history.go(-1);assert.equal(visible[0],"overview-panel");
 allowed=false;win.history.go(1);assert.equal(position,1);assert.equal(visible[0],"overview-panel");
 allowed=true;win.history.go(1);assert.equal(visible[0],"annual-calendar-panel");
 nav.record(["leadership-reports-panel","historian","troop"]);
 nav=load();assert.deepEqual(await nav.bindResume("private-actor","private-unit"),["leadership-reports-panel","historian","troop"]);
 nav.record(["leadership-reports-panel","historian","troop"]);
 nav=load();assert.equal(await nav.bindResume("another-actor","private-unit"),null);
 nav.record(["dashboard-panel"]);
 nav.record(["my-scouts-panel",null,"troop",null,null,null,"private-scout"]);
 nav=load();assert.equal(await nav.bindResume("another-actor","other-unit"),null);
 nav.record(["dashboard-panel"]);nav.record(["overview-panel"]);
 nav.forgetResume();nav=load();assert.equal(await nav.bindResume("another-actor","other-unit"),null);
 nav.record(["dashboard-panel"]);nav.record(["overview-panel"]);
 entries[position].page="private-untrusted-route";
 nav=load();assert.equal(await nav.bindResume("another-actor","other-unit"),null);
});

test("blocked tab storage disables reload hints without breaking navigation",async()=>{
 const create=require("../docs/browser-history-v1.js"),states=[];
 const win={crypto:require("node:crypto").webcrypto,get sessionStorage(){throw Error("blocked");},history:{replaceState:s=>states.push(s),pushState:s=>states.push(s)},addEventListener(){}};
 const nav=create(win,()=>true);
 assert.equal(await nav.bindResume("actor","unit"),null);
 nav.record(["dashboard-panel"]);nav.record(["overview-panel"]);
 assert.equal(states.length,2);assert.ok(states.every(s=>!s.page));
 nav.forgetResume();
});
