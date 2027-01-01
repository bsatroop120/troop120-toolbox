"use strict";
// Read-only personal dashboard. Existing RLS and RPCs remain the authority;
// never widen a family view to the staff roster or persist personal data locally.
window.BasecampPersonalDashboardRules=(()=>{
 function authorizedTarget(access,id){return Array.isArray(access?.scouts)&&access.scouts.some(s=>s.scout_id===id&&s.can_edit===true);}
 function familyTargets(rows,links){
  return rows.filter(s=>links.has(s.id)&&["parent","guardian"].includes(links.get(s.id))).map(s=>({id:s.id,name:s.display_name,relationship:links.get(s.id)}));
 }
 function rankSummary(m,SB){
  if(!m)return null;
  const next=m.next,rows=next?SB.rankRequirementRows(m,next):[],progress=SB.rankProgress(m,next);
  return {highest:m.highest,next,reported:m.reported,source:m.source,stale:m.stale,done:progress.done,total:progress.total,badgeText:SB.rankBadgeText(m,next),undated:rows.filter(r=>!r.date)};
 }
 function badgeSummary(m,workbooks,SB){
  const items=new Map();
  for(const b of m?.badges.values()||[])if(!b.earned)items.set(b.id,{id:b.id,title:b.title,percent:b.percent,reports:b.remainingReports||[],personal:false});
  for(const w of workbooks||[]){
   const id=SB.key(w.badge_key);if(!id||m?.badges.get(id)?.earned||items.has(id))continue;
   items.set(id,{id,title:w.title||SB.title(id),percent:null,reports:[],personal:true});
  }
  return [...items.values()].sort((a,b)=>a.title.localeCompare(b.title));
 }
 function partialCount(m){return m?Array.from(m.badges.values()).filter(b=>!b.earned).length:null;}
 function badgeMetrics(m){return m?{earned:m.earned,partials:partialCount(m),required:m.required}:null;}
 function reportStates(access,records,id){
  return (Array.isArray(access?.assignments)?access.assignments:[]).filter(t=>t.owner_member_id===id&&t.can_submit===true).map(t=>{
   const r=records.find(x=>x.owner_member_id===id&&x.position_code===t.position_code&&(x.patrol_id||null)===(t.patrol_id||null));
   return {code:t.position_code,patrol:t.patrol_name||"",state:r?r.is_submitted===true?"submitted":"draft":"missing"};
  });
 }
 function personalRSVP(data,id){
  if(data?.enabled!==true)return null;
  return Array.isArray(data.roster)?data.roster.find(r=>r.member_id===id&&r.personal===true)||null:null;
 }
 function eventRows(rows,key){
  if(!Array.isArray(rows))return null;
  const seen=new Set(),out=[];
  for(const e of rows){const k=key(e);if(!k||seen.has(k))continue;seen.add(k);out.push(e);if(out.length===3)break;}
  return out;
 }
 return {authorizedTarget,familyTargets,rankSummary,badgeSummary,partialCount,badgeMetrics,reportStates,personalRSVP,eventRows};
})();
window.createBasecampPersonalDashboard=function({client,el,getUnit,getActor,getGeneration,getCache=()=>null,pageState,getOwnScoutId,getOwnAdultId,canOpen,navigate,openEvent,openPacking,eventWhen,dateKey,readResponsibility,responsibilityText,positionName}){
 const R=window.BasecampPersonalDashboardRules,SB=window.BasecampScoutbookOverlay,key=window.BasecampRSVPRules.key;
 const home=el("home-personal-dashboard"),family=el("family-personal-dashboard"),shortcut=el("home-family-dashboard"),openShortcut=el("dashboard-personal-open"),arrows=el("dashboard-personal-arrows"),previous=el("dashboard-personal-prev"),next=el("dashboard-personal-next");
 let mode=null,targets=[],target=null,session=null,seq=0,eventSeq=0,authorized=false,events,signature="",eventSignature=null,slots=null,homeState=null;
 const node=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
 function valid(call=seq){return !!session&&call===seq&&session.unit===getUnit()&&session.actor===getActor()&&session.generation===getGeneration()&&!!target&&!(mode==="scout"?el("dashboard-panel"):el("my-scouts-panel")).hidden;}
 function action(text,fn){const b=node("button","secondary personal-dashboard-action",text);b.type="button";const call=seq;b.addEventListener("click",()=>{if(valid(call)&&authorized)fn();});return b;}
 function route(text,panel,tool=null){return canOpen(panel)?action(text,()=>navigate(panel,tool,target.id)):null;}
 function status(box,text){box.replaceChildren(node("p","personal-dashboard-muted",text));}
 function panel(title){const p=node("article","personal-dashboard-card");p.append(node("h3","",title));const body=node("div","personal-dashboard-card-body");p.append(body);return [p,body];}
 function resetHomeSelection(){homeState=null;arrows.hidden=true;previous.disabled=next.disabled=true;openShortcut.setAttribute("aria-label","Open My Scouts");}
 function stepHome(delta){
  const state=homeState;
  if(!state||!state.live()||!canOpen("my-scouts-panel")||arrows.hidden||state.rows.length<2)return;
  state.index=(state.index+delta+state.rows.length)%state.rows.length;
  return state.show();
 }
 previous.addEventListener("click",()=>stepHome(-1));
 next.addEventListener("click",()=>stepHome(1));
 function reset(){
  resetHomeSelection();
  seq++;eventSeq++;mode=null;targets=[];target=null;session=null;authorized=false;events=undefined;signature="";eventSignature=null;slots=null;
  home.replaceChildren();home.hidden=true;family.replaceChildren();shortcut.hidden=true;el("dashboard-personal-summary").replaceChildren();
 }
 function clearFamily(){if(mode==="family"||mode==="trail")reset();else family.replaceChildren();}
 function begin(kind,rows,preferredId=null){
  mode=kind;targets=rows;target=null;session={unit:getUnit(),actor:getActor(),generation:getGeneration()};authorized=false;events=undefined;signature="";eventSignature=null;slots=null;
  const root=kind==="scout"?home:family;root.replaceChildren();root.hidden=false;
  if(!rows.length){status(root,"No active linked Scouts are available.");return;}
  const initial=rows.find(s=>s.id===preferredId)||rows[0];
  if(kind==="family"&&rows.length>1){
   const label=node("label","personal-dashboard-picker","Choose your Scout"),select=node("select");select.setAttribute("aria-label","Choose your Scout");
   for(const s of rows){const opt=node("option","",s.name);opt.value=s.id;select.append(opt);}
   select.value=initial.id;
   select.addEventListener("change",()=>{const chosen=targets.find(s=>s.id===select.value);if(chosen)void selectTarget(chosen);});label.append(select);root.append(label);
  }
  const detail=node("div","personal-dashboard-detail");root.append(detail);void selectTarget(initial);
 }
 async function openHome(id,name,hasFamily,force=false){
  resetHomeSelection();
  const scout=!!id&&id===getOwnScoutId(),adult=getOwnAdultId(),unit=getUnit(),actor=getActor(),generation=getGeneration(),call=++seq;
  const summary=el("dashboard-personal-summary"),title=el("dashboard-personal-title");
  shortcut.hidden=!(canOpen("my-scouts-panel")&&(scout||hasFamily&&adult));summary.replaceChildren();
  if(shortcut.hidden)return;
  title.textContent=scout?"My Trail":"My Scout";
  openShortcut.setAttribute("aria-label",scout?"Open My Scouting Trail":"Open My Scouts");
  summary.textContent="Loading advancement…";
  const live=()=>call===seq&&unit===getUnit()&&actor===getActor()&&generation===getGeneration()&&!el("dashboard-panel").hidden&&!shortcut.hidden;
  try{
   const access=await client.rpc("get_toolbox_advancement_access",{p_unit_id:unit});
   if(!live())return;if(access.error||!Array.isArray(access.data?.scouts))throw Error("Access unavailable");
   let rows=[];
   if(scout){if(R.authorizedTarget(access.data,id))rows=[{id,name}];}
   else{
    const [role,link]=await Promise.all([
     client.from("user_roles").select("role_code").eq("unit_id",unit).eq("profile_id",actor).eq("role_code","parent").maybeSingle(),
     client.from("member_accounts").select("member_id").eq("unit_id",unit).eq("profile_id",actor).maybeSingle()
    ]);
    if(!live())return;
    if(role.error||link.error||!role.data||link.data?.member_id!==adult)throw Error("Parent access unavailable");
    const own=await client.from("members").select("id").eq("unit_id",unit).eq("id",adult).eq("active",true).eq("member_type","adult").maybeSingle();
    if(!live())return;if(own.error||!own.data)throw Error("Membership unavailable");
    const links=await client.from("family_relationships").select("scout_member_id,relationship_type",{count:"exact"}).eq("unit_id",unit).eq("adult_member_id",adult).in("relationship_type",["parent","guardian"]).limit(500);
    if(!live())return;if(links.error||!Array.isArray(links.data)||links.count!==links.data.length)throw Error("Family unavailable");
    const map=new Map(links.data.map(x=>[x.scout_member_id,x.relationship_type]));
    if(map.size){
     const members=await client.from("members").select("id,display_name",{count:"exact"}).eq("unit_id",unit).eq("active",true).eq("member_type","youth").in("id",[...map.keys()]).order("display_name").limit(500);
     if(!live())return;if(members.error||!Array.isArray(members.data)||members.count!==members.data.length)throw Error("Scouts unavailable");
     rows=R.familyTargets(members.data,map).filter(x=>R.authorizedTarget(access.data,x.id));
    }
   }
   if(!live())return;
   if(!rows.length){summary.textContent=scout?"Personal advancement unavailable":"No linked Scouts with advancement access";return;}
   // Display one authorized linked Scout at a time. No roster or personal
   // data is cached outside the active session. Ignore out-of-order reads.
   const state={rows,index:0,renderSeq:0,live,show:async()=>{
    if(homeState!==state||!live())return;
    const row=state.rows[state.index],render=++state.renderSeq;
    const current=()=>homeState===state&&live()&&render===state.renderSeq;
    summary.replaceChildren();
    openShortcut.setAttribute("aria-label",scout?"Open My Scouting Trail":"Open My Scout: "+row.name);
    const entry=node("span","dashboard-personal-entry"),identity=node("span","dashboard-personal-identity"),who=node("strong","dashboard-personal-name",scout?"Rank progress":row.name),line=node("span","dashboard-personal-rank","Loading…");
    const progressRow=node("span","dashboard-personal-progress-row"),meter=node("progress","dashboard-personal-progress"),ratio=node("span","dashboard-personal-progress-ratio");progressRow.hidden=true;meter.setAttribute("aria-label","Next rank requirements with recorded dates");progressRow.append(meter,ratio);
    const metrics=node("span","dashboard-personal-badges");
    function metric(kind,label,description){
     const box=node("span","dashboard-personal-metric dashboard-personal-"+kind),value=node("strong","dashboard-personal-metric-count dashboard-personal-"+kind+"-count","—");
     box.title=description;box.append(value,node("span","dashboard-personal-metric-label",label));metrics.append(box);return value;
    }
    const earned=metric("earned","Merit Badges Earned","Completed merit badges with recorded Scoutbook dates.");
    const partials=metric("partials","Merit Badge Partials","In-progress merit badges in the latest available Scoutbook report; personal-only workbooks are excluded.");
    const required=metric("required","Eagle Required","Earned Eagle-required categories out of 13; alternative badges count once per category.");
    identity.append(who,line,progressRow);entry.append(identity,metrics);summary.append(entry);
    try{
     // Access and parental relationship checks above always execute live.
     // Cache only the small display summary, never a Scoutbook report or roster.
     const cache=getCache(),cacheKey="dashboard:personal-rank:"+row.id;
     const fetchSummary=async()=>{
      const result=await client.rpc("get_toolbox_scoutbook_advancement",{p_unit_id:unit,p_scout_id:row.id});
      if(result.error)throw result.error;
      const model=SB.model(result.data),r=R.rankSummary(model,SB);
      return {rank:r?{highest:r.highest,next:r.next,stale:r.stale,total:r.total,done:r.done,badgeText:r.badgeText}:null,badges:R.badgeMetrics(model)};
     };
     const {rank,badges}=cache?(await cache.read(cacheKey,fetchSummary,{force:force||!cache.isFresh(cacheKey)})).value:await fetchSummary();
     force=false;
     if(!current())return;
     if(badges){earned.textContent=String(badges.earned);partials.textContent=String(badges.partials);required.textContent=badges.required+"/13";}
     if(!rank){line.textContent="No published advancement";return;}
     line.replaceChildren();
     if(rank.highest)line.append(node("span","dashboard-personal-rank-name",rank.highest));
     else line.append(document.createTextNode("No rank recorded"));
     if(rank.next)line.append(document.createTextNode(" \u00b7 Next: "),node("span","dashboard-personal-rank-name",rank.next));
     if(rank.stale)line.append(document.createTextNode(" \u00b7 Previous report"));
     if(rank.next&&rank.total){meter.max=rank.total;meter.value=rank.done;ratio.textContent=Math.round(100*rank.done/rank.total)+"%";progressRow.title=rank.done+" of "+rank.total+(rank.badgeText?" next-rank completion items · "+rank.badgeText:" next-rank requirements with recorded dates");meter.setAttribute("aria-label",rank.next+": "+rank.done+" of "+rank.total+(rank.badgeText?" completion items":" requirements with recorded dates"));progressRow.hidden=false;}
    }catch{if(current())line.textContent="Advancement unavailable";}
   }};
   homeState=state;
   arrows.hidden=scout||rows.length<2;previous.disabled=next.disabled=arrows.hidden;
   await state.show();
  }catch{if(live())summary.textContent="Personal advancement unavailable. Select this card to retry.";}
 }
 function openFamily(rows,preferredId=null){begin("family",rows,preferredId);}
 function openTrail(name){
  const id=getOwnScoutId();
  if(!id||!canOpen("my-scouts-panel"))return;
  begin("trail",[{id,name}]);
 }
 openShortcut.addEventListener("click",()=>{
  if(!getUnit()||!getActor()||el("dashboard-panel").hidden||shortcut.hidden||!canOpen("my-scouts-panel"))return;
  const state=homeState;
  if(state&&!state.live())return;
  navigate("my-scouts-panel",null,state?.rows[state.index]?.id??null);
 });
 async function verify(id){
  const unit=session.unit,actor=session.actor;
  const checks=[client.rpc("get_toolbox_advancement_access",{p_unit_id:unit})];
  if(mode==="family"){
   const own=getOwnAdultId();if(!own||!targets.some(t=>t.id===id))return false;
   checks.push(client.from("user_roles").select("role_code").eq("unit_id",unit).eq("profile_id",actor).eq("role_code","parent").maybeSingle(),
    client.from("family_relationships").select("scout_member_id").eq("unit_id",unit).eq("adult_member_id",own).eq("scout_member_id",id).in("relationship_type",["parent","guardian"]).limit(1).maybeSingle());
  }else if(id!==getOwnScoutId())return false;
  const result=await Promise.all(checks);
  if(result.some(r=>r.error))throw Error("Access unavailable");
  return R.authorizedTarget(result[0].data,id)&&(mode!=="family"||!!result[1]?.data&&!!result[2]?.data);
 }
 async function selectTarget(chosen){
  const call=++seq;eventSeq++;eventSignature=null;target=chosen;authorized=false;
  const root=mode==="scout"?home:family,detail=root.querySelector(".personal-dashboard-detail");
  if(!detail||!valid(call))return;
  // Clear the previous Scout before making any request.
  detail.replaceChildren();
  const head=node("header","personal-dashboard-heading"),copy=node("div");
  copy.append(node("h2","",mode==="scout"?"My Scouting Trail":chosen.name));
  const identity=node("p","personal-dashboard-muted",mode!=="family"?"Your advancement, responsibilities and upcoming activities":chosen.relationship==="guardian"?"Linked Scout · Guardian":"Linked Scout · Parent");
  copy.append(identity);head.append(copy);detail.append(head);
  const notice=node("p","personal-dashboard-muted","Checking your personal access…");notice.setAttribute("role","status");detail.append(notice);
  try{
   if(!await verify(chosen.id)){if(valid(call))notice.textContent="Personal access is not currently available. Refresh or contact an administrator.";return;}
   if(!valid(call))return;authorized=true;if(mode==="family")pageState?.set("family-scout",chosen.id);notice.remove();
   if(mode==="scout"&&canOpen("my-scouts-panel"))head.append(action("Open My Scouting Trail",()=>navigate("my-scouts-panel",null,target.id)));
   const advancementLink=route("My Advancement","advancement-panel","rank-overview");
   if(advancementLink)head.append(advancementLink);
   const grid=node("div","personal-dashboard-grid"),[rank,rankBody]=panel("Rank advancement"),[badges,badgeBody]=panel("Merit badges"),[reports,reportBody]=panel("Leadership reports"),[activity,eventBody]=panel("Upcoming activities & preparation");
   slots={rank:rankBody,badges:badgeBody,reports:reportBody,events:eventBody};
   for(const b of Object.values(slots))status(b,"Loading…");
   grid.append(rank,badges,reports,activity);detail.append(grid,node("p","personal-dashboard-muted","Scoutbook remains the official advancement record. Personal notes are not official completions."));
   void loadAdvancement(chosen.id,call,slots);
   void loadReports(chosen.id,call,reportBody);
   void loadEvents();
   void (async()=>{try{const r=await readResponsibility(session.unit,chosen.id);if(valid(call)&&authorized&&r){const p=responsibilityText(r);if(p&&p!=="None assigned")identity.textContent+=" · "+p;}}catch{}})();
  }catch{if(valid(call)){notice.textContent="Unable to verify personal access. Refresh to try again.";authorized=false;}}
 }
 async function loadAdvancement(id,call,box){
  const unit=session.unit;
  const results=await Promise.allSettled([
   client.rpc("get_toolbox_scoutbook_advancement",{p_unit_id:unit,p_scout_id:id}),
   client.from("toolbox_merit_badge_workbooks").select("badge_key,title",{count:"exact"}).eq("unit_id",unit).eq("scout_id",id).eq("active",true).limit(200)
  ]);
  if(!valid(call)||!authorized)return;
  const official=results[0].status==="fulfilled"&&!results[0].value.error?results[0].value:null;
  const raw=official?.data,m=SB.model(raw),r=R.rankSummary(m,SB);
  box.rank.replaceChildren();
  if(!r){status(box.rank,official?"No published Scoutbook advancement data.":"Advancement is unavailable. Refresh to retry.");}
  else{
   box.rank.append(node("p","personal-dashboard-muted",r.highest?"Highest rank recorded: "+r.highest:"No rank completion date recorded"));
   if(r.reported&&r.reported!==r.highest)box.rank.append(node("p","personal-dashboard-muted","Reported rank differs from rank dates. Verify in Scoutbook."));
   if(r.next){
    box.rank.append(node("strong","personal-dashboard-emphasis","Next rank: "+r.next));
    if(r.total){
     const meter=node("progress","sb-progress");meter.max=r.total;meter.value=r.done;meter.setAttribute("aria-label",r.done+" of "+r.total+(r.badgeText?" completion items":" requirements with recorded dates"));box.rank.append(meter,node("p","personal-dashboard-muted",r.done+" of "+r.total+(r.badgeText?" completion items · "+Math.round(100*r.done/r.total)+"%":" requirement dates recorded")));if(r.badgeText)box.rank.append(node("p","personal-dashboard-muted",r.badgeText));
     if(r.undated.length){const d=node("details","personal-dashboard-details");d.append(node("summary","",r.undated.length+(r.badgeText?" remaining completion items":" requirements without recorded dates")));const list=node("ul","personal-dashboard-list");for(const x of r.undated)list.append(node("li","",x.id+". "+(x.label||"Review requirement")));d.append(list);box.rank.append(d);}
    }else box.rank.append(node("p","personal-dashboard-muted","No requirement rows reported for this rank."));
   }else box.rank.append(node("strong","","Eagle rank recorded"));
   box.rank.append(node("p","personal-dashboard-muted",r.source+(r.stale?" · Previous published report":"")));
  }
  const rankLink=route("Open rank requirements","advancement-panel",r?.next||"rank-overview");if(rankLink)box.rank.append(rankLink);
  const wb=results[1].status==="fulfilled"&&!results[1].value.error&&Array.isArray(results[1].value.data)&&results[1].value.count===results[1].value.data.length?results[1].value.data:null;
  box.badges.replaceChildren();
  const badges=R.badgeSummary(m,wb,SB);
  if(!badges.length)box.badges.append(node("p","personal-dashboard-muted",m&&wb?"No in-progress badges reported.":"Merit badge information is incomplete or unavailable."));
  else{
   box.badges.append(node("strong","personal-dashboard-emphasis",badges.length+" in-progress or personal workbook"+(badges.length===1?"":"s")));
   const list=node("div","personal-dashboard-items");
   for(const b of badges){
    const item=node("div","personal-dashboard-item");item.append(node("strong","",b.title));
    item.append(node("p","personal-dashboard-muted",b.personal?"Personal workbook · completion not verified":b.percent===null?"In progress · Scoutbook":b.percent+"% reported by Scoutbook"));
    for(const report of b.reports)item.append(node("p","personal-dashboard-muted","Outstanding ("+report.year+" edition): "+(report.remaining||"No codes supplied")+(report.stale?" · Previous report":"")));
    list.append(item);
   }
   box.badges.append(list);
  }
  if(!m||!wb)box.badges.append(node("p","personal-dashboard-muted","Some merit badge records are unavailable; this list may be incomplete."));
  const badgeLink=route("Open merit badges","advancement-panel","mb-overview");if(badgeLink)box.badges.append(badgeLink);
 }
 async function loadReports(id,call,box){
  const unit=session.unit,month=dateKey(Date.now()).slice(0,7);
  try{
   const a=await client.rpc("get_toolbox_leadership_report_access",{p_unit_id:unit});
   if(!valid(call)||!authorized)return;
   if(a.error||!Array.isArray(a.data?.assignments))throw Error();
   const assignments=a.data.assignments.filter(t=>t.owner_member_id===id&&t.can_submit===true);
   if(!assignments.length){status(box,"No current report assignment.");return;}
   const r=await client.from("toolbox_leadership_reports").select("owner_member_id,position_code,patrol_id,is_submitted",{count:"exact"}).eq("unit_id",unit).eq("owner_member_id",id).eq("report_month",month+"-01").limit(100);
   if(!valid(call)||!authorized)return;
   if(r.error||!Array.isArray(r.data)||r.count!==r.data.length)throw Error();
   box.replaceChildren(node("p","personal-dashboard-muted",new Intl.DateTimeFormat("en-US",{month:"long",year:"numeric",timeZone:"UTC"}).format(new Date(month+"-01T00:00:00Z"))+" report"));
   for(const t of R.reportStates(a.data,r.data,id)){
    const item=node("div","personal-dashboard-item");item.append(node("strong","",positionName(t.code)+(t.patrol?" · "+t.patrol:"")),node("p","personal-dashboard-muted",t.state==="submitted"?"Submitted":t.state==="draft"?"Draft saved · submit before PLC":"Not submitted · prepare before PLC"));box.append(item);
   }
   const b=route("Open leadership reports","leadership-reports-panel","reports");if(b)box.append(b);
  }catch{if(valid(call)&&authorized)status(box,"Leadership reports are unavailable. Refresh to retry.");}
 }
 function setEvents(rows){
  if(!mode)return;
  events=R.eventRows(rows,key);
  const next=events===null?"unavailable":JSON.stringify(events.map(e=>[key(e),e.title,e.starts_at,e.ends_at,e.location]));
  if(next===signature)return;signature=next;
  void loadEvents();
 }
 async function loadEvents(){
  if(!authorized||!slots||!valid()||events===undefined||eventSignature===signature)return;
  const call=seq,evCall=++eventSeq,unit=session.unit,id=target.id,box=slots.events,rows=events;eventSignature=signature;
  const live=()=>valid(call)&&authorized&&evCall===eventSeq;
  if(rows===null){status(box,"Upcoming activity information is unavailable.");return;}
  if(!rows.length){status(box,"No upcoming activities in the visible calendars.");return;}
  box.replaceChildren();
  const cards=rows.map(e=>{const item=node("div","personal-dashboard-item");item.append(node("strong","",e.title),node("p","personal-dashboard-muted",eventWhen(e,true)));
   const response=node("p","personal-dashboard-muted","Checking RSVP…"),prep=node("p","personal-dashboard-muted","Checking packing list…");item.append(response,prep,action("Event information",()=>openEvent(e,mode==="scout"?"dashboard-panel":"my-scouts-panel")));box.append(item);return {e,response,prep,item};});
  const all=route("View all upcoming events","overview-panel");if(all)box.append(all);
  // Read only the next three events. The existing RSVP RPC may provide a troop
  // roster, but this view consumes only the verified selected member's own row.
  let list=null;
  const listPromise=(async()=>{try{const r=await client.rpc("list_toolbox_rsvp_events",{p_unit_id:unit});if(!r.error&&Array.isArray(r.data?.events))list=r.data.events;}catch{}return list;})();
  await Promise.all(cards.map(async ({e,response,prep,item})=>{
   const k=key(e);
   const packingTask=(async()=>{try{
    const r=await client.rpc("get_toolbox_event_information",{p_unit_id:unit,p_event_key:k});if(!live())return;
    if(r.error||!r.data||!Object.hasOwn(r.data,"packing_list"))throw Error();
    const p=r.data.packing_list;
    prep.textContent=p&&typeof p.title==="string"?"Packing list: "+p.title:"No packing list linked";
    if(p&&typeof p.id==="string"&&typeof p.category==="string"&&canOpen("packing-panel"))item.append(action("Open packing list",()=>openPacking(p.category,p.id)));
   }catch{if(live())prep.textContent="Packing list information unavailable."}})();
   const rsvpTask=(async()=>{try{
    const enabled=await listPromise;if(!live())return;
    if(!enabled){response.textContent="RSVP information unavailable.";return;}
    const summary=enabled.find(x=>x.key===k);
    if(!summary){response.textContent="RSVP not available for this activity.";return;}
    if(summary.conflict){response.textContent="RSVP needs administrator review.";return;}
    if(summary.enabled!==true){response.textContent="RSVP not enabled.";return;}
    const r=await client.rpc("get_toolbox_rsvp",{p_unit_id:unit,p_event_key:k});if(!live())return;
    if(r.error||!r.data)throw Error();
    const row=R.personalRSVP(r.data,id);
    if(!row){response.textContent="Personal RSVP unavailable.";return;}
    response.textContent=row.status==="going"?"RSVP: Going":row.status==="not-going"?"RSVP: Not Going":r.data.accepting===true?"RSVP needed":"No RSVP recorded · responses closed";
    if(r.data.deadline_date&&r.data.accepting===true)response.textContent+=" · Respond by "+r.data.deadline_date;
   }catch{if(live())response.textContent="RSVP information unavailable."}})();
   await Promise.all([packingTask,rsvpTask]);
  }));
 }
 return {reset,clearFamily,openHome,openFamily,openTrail,setEvents};
};
