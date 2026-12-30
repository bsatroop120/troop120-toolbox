const {activeAsset}=require("./active-assets.cjs");
const assert=require("node:assert/strict"),test=require("node:test"),fs=require("node:fs"),vm=require("node:vm");
const code=fs.readFileSync("docs/"+activeAsset("announcement-expiration","js"),"utf8");const ctx={Intl,Date};vm.runInNewContext(code,ctx);const r=ctx.BasecampAnnouncementRules;
test("optional expiration, exact boundary and next deadline",()=>{const now=Date.parse("2026-12-03T01:00:00Z");const rows=[{id:1,expires_at:null},{id:2,expires_at:"2026-12-03T00:00:00Z"},{id:3,expires_at:"2026-12-03T01:00:00Z"},{id:4,expires_at:"2026-12-03T02:00:00Z"}];assert.equal(r.active(rows,now).map(x=>x.id).join(","),"1,4");assert.equal(r.nextExpiry(rows,now),Date.parse(rows[3].expires_at));assert.equal(r.nextExpiry(rows,Date.parse(rows[3].expires_at)),null);});
test("expiration edit fields use Eastern Time, with daylight saving",()=>{assert.equal(r.localValue("2026-12-03T01:45:00Z"),"2026-12-02T20:45");assert.equal(r.localValue("2027-07-01T14:30:00Z"),"2027-07-01T10:30");assert.equal(r.localValue(null),"");assert.equal(r.localValue("2027-01-01T05:00:00Z"),"2027-01-01T00:00");});
test("UI includes optional field, guarded save and expiry timer",()=>{const h=fs.readFileSync("docs/index.html","utf8"),a=fs.readFileSync("docs/"+activeAsset("app-email-auth","js"),"utf8");assert.ok(h.includes('id="announcement-expiration" type="datetime-local"'));assert.ok(h.includes(activeAsset("app-email-auth","js")));assert.ok(a.includes("save_toolbox_announcement"));assert.ok(a.includes("p_expected_expires_at"));assert.ok(a.includes("dashboard.announcements(announcementRules.active"));assert.ok(a.includes("clearAnnouncementExpiryTimer"));});

test("Active and expired announcements render into distinct sections, active first",()=>{
 const h=fs.readFileSync("docs/index.html","utf8"),a=fs.readFileSync("docs/"+activeAsset("app-email-auth","js"),"utf8");
 const active=h.indexOf('id="announcement-admin-list"'),expired=h.indexOf('id="announcement-expired-list"');assert.ok(active>=0&&expired>active);assert.ok(h.slice(active,expired).includes("</section>"));
 assert.ok(a.includes('["Active",activeRows,activeList,"announcement-list-heading"'));assert.ok(a.includes('["Expired",expiredRows,expiredList,"announcement-expired-heading"'));
 assert.ok(a.includes("activeList.replaceChildren();expiredList.replaceChildren()"));assert.ok(a.includes('["announcement-admin-list","announcement-expired-list"]'));
 const rows=[{id:1,expires_at:null},{id:2,expires_at:"2026-12-03T12:00:00Z"}];const now=Date.parse(rows[1].expires_at);assert.equal(r.active(rows,now).map(x=>x.id).join(","),"1");assert.equal(rows.filter(x=>!r.isActive(x,now)).map(x=>x.id).join(","),"2");
});

// Supabase PostgREST RPC builders implement PromiseLike.then(), not Promise.catch().
function announcementAccessFixture(responses){
 const source=fs.readFileSync("docs/"+activeAsset("app-email-auth","js"),"utf8");
 const start=source.indexOf("  async function fetchAnnouncementAccess("),end=source.indexOf("  function syncAnnouncementForm(",start);
 assert.ok(start>=0&&end>start);
 const calls=[];
 const client={rpc(name,args){
  calls.push({name,args});const response=responses[name];
  return {then(resolve,reject){return (response instanceof Error?Promise.reject(response):Promise.resolve(response)).then(resolve,reject);}};
 }};
 const ctx={client,siteAdminMode:false,adminUnit:null};
 vm.runInNewContext(source.slice(start,end)+"\nthis.fetchAccess=fetchAnnouncementAccess;",ctx);
 return {ctx,calls,fetch:()=>ctx.fetchAccess("test-unit")};
}
test("Announcement access accepts real Supabase-style thenables and preserves structured permissions",async()=>{
 const names=["can_manage_toolbox_announcements","get_toolbox_announcement_access"];
 const denied={can_view:false,can_edit:false,can_manage:false,enforced:true};
 const readOnly={can_view:true,can_edit:false,can_manage:false,enforced:true};
 for(const [legacy,structured] of [[{data:true},denied],[new Error("Network failure"),readOnly],[{data:false},readOnly]]){
  const f=announcementAccessFixture({[names[0]]:legacy,[names[1]]:{data:structured}});
  assert.equal(await f.fetch(),structured);
  assert.deepEqual(f.calls.map(c=>c.name),names);
  assert.ok(f.calls.every(c=>c.args.p_unit_id==="test-unit"));
 }
});
test("Announcement access retains legacy fallback only for missing structured capability and fails closed on permission errors",async()=>{
 const legacy="can_manage_toolbox_announcements",structured="get_toolbox_announcement_access";
 for(const code of ["PGRST202","42883"]){
  const f=announcementAccessFixture({[legacy]:{data:true},[structured]:{error:{code}}});
  assert.equal(await f.fetch(),true);
 }
 const rejected=announcementAccessFixture({[legacy]:{data:true},[structured]:{error:{code:"42501"}}});
 assert.equal(await rejected.fetch(),false);
 const unavailable=announcementAccessFixture({[legacy]:new Error("Offline"),[structured]:{error:{code:"PGRST202"}}});
 assert.equal(await unavailable.fetch(),false);
});
test("Dashboard loads active announcements for ordinary approved members even without announcement administration access",async()=>{
 const source=fs.readFileSync("docs/"+activeAsset("app-email-auth","js"),"utf8");
 const start=source.indexOf("  async function loadAnnouncements("),end=source.indexOf("  async function changeAnnouncement(",start);
 assert.ok(start>=0&&end>start);
 const f=announcementAccessFixture({
  can_manage_toolbox_announcements:{data:false},
  get_toolbox_announcement_access:{data:{can_view:false,can_edit:false,can_manage:false,enforced:true}}
 });
 const current={id:"fictional-active",body:"Campout reminder",created_at:"2026-12-01T00:00:00Z",expires_at:null};
 const expired={id:"fictional-expired",body:"Old reminder",created_at:"2026-12-01T00:00:00Z",expires_at:"2026-12-02T00:00:00Z"};
 const requested=[],rendered=[];
 const ctx=f.ctx;
 ctx.client.from=table=>{
  assert.equal(table,"toolbox_announcements");
  const chain={select(columns){requested.push(columns);return chain;},eq(){return chain;},order(){return chain;},limit(){return {then(resolve,reject){return Promise.resolve({data:[current,expired],error:null}).then(resolve,reject);}};}};
  return chain;
 };
 Object.assign(ctx,{dashboardRead:(_key,loader)=>loader(),announcementUnit:"test-unit",announcementLoad:0,generation:1,announcementBusy:false,announcementReady:false,announcementLoginReady:false,announcementRichReady:false,announcementRows:[],announcementCanView:false,announcementCanManage:false,
  applyAnnouncementAccess(a){ctx.announcementCanView=a.can_view;ctx.announcementCanManage=a.can_edit;},
  syncAnnouncementExpiry(){rendered.push(...ctx.announcementRows.filter(row=>row.expires_at===null||Date.parse(row.expires_at)>Date.parse("2026-12-08T00:00:00Z")));},
  renderAnnouncementList(){},syncAnnouncementForm(){},clearAnnouncementExpiryTimer(){},dashboard:{announcements(rows){rendered.push(rows);}},el:()=>({hidden:true}),message(){}
 });
 vm.runInNewContext(source.slice(start,end)+"\nthis.load=loadAnnouncements;",ctx);
 assert.equal(await ctx.load(1),true);
 assert.equal(ctx.announcementReady,true);
 assert.equal(ctx.announcementCanView,false);
 assert.equal(ctx.announcementCanManage,false);
 assert.deepEqual(rendered,[current]);
 assert.ok(requested[0].includes("rich_body"));
});
