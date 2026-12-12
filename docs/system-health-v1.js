"use strict";
// Provider health: read sanitized project aggregates from authorized sources.
// Never ask the browser for privileged provider credentials.
(function(root){
 const labels={membership:"Membership & positions",advancement:"Advancement & merit badges",leadership:"PLC & leadership",activities:"Events & planning",attendance:"Attendance & participation",equipment:"Quartermaster inventory",resources:"Resources & packing lists",communications:"Posts, chats & announcements",media:"Photo album records & media",security:"Audit & permissions",other_application:"Other application data",system_other:"System & other database data"};
 const integer=v=>Number.isSafeInteger(v)&&v>=0;
 const positive=v=>integer(v)&&v>0;
 const dateKey=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v));
 const timestamp=v=>typeof v==="string"&&Number.isFinite(Date.parse(v));
 const validSettings=s=>s&&integer(s.revision)&&Number.isInteger(s.warning_percent)&&Number.isInteger(s.critical_percent)&&s.warning_percent>=1&&s.warning_percent<s.critical_percent&&s.critical_percent<=100;
 const validRow=r=>r&&dateKey(r.day)&&integer(r.database_bytes)&&(r.storage_bytes===null||integer(r.storage_bytes));
 const validSample=s=>validRow(s)&&timestamp(s.measured_at)&&s.breakdown&&typeof s.breakdown==="object"&&!Array.isArray(s.breakdown)&&Object.entries(s.breakdown).every(([k,v])=>Object.hasOwn(labels,k)&&integer(v));
 function normalize(d){
  if(!d||!validSettings(d.settings)||typeof d.can_edit!=="boolean"||!positive(d.database_limit_bytes)||!positive(d.storage_limit_bytes)||!timestamp(d.server_time)||(d.sample!==null&&!validSample(d.sample))||!Array.isArray(d.history)||d.history.length>365||!d.history.every(validRow))return null;
  const h=[...d.history].sort((a,b)=>a.day.localeCompare(b.day));
  if(new Set(h.map(r=>r.day)).size!==h.length)return null;
  return {...d,history:h};
 }
 const percent=(v,limit)=>v===null?null:100*v/limit;
 function severity(d){
  if(!d?.sample)return "unknown";
  const levels=[percent(d.sample.database_bytes,d.database_limit_bytes),percent(d.sample.storage_bytes,d.storage_limit_bytes)];
  if(levels.some(x=>x!==null&&x>=d.settings.critical_percent))return "critical";
  if(levels.some(x=>x!==null&&x>=d.settings.warning_percent))return "warning";
  const age=Date.parse(d.server_time)-Date.parse(d.sample.measured_at);
  return levels.some(x=>x===null)||age>36*3600000||age< -300000?"unknown":"healthy";
 }
 const fmt=v=>v===null?"Unavailable":v>=1e9?(v/1e9).toFixed(2)+" GB":v>=1e6?(v/1e6).toFixed(1)+" MB":v>=1e3?(v/1e3).toFixed(1)+" KB":v+" B";
 const statusText={healthy:"No capacity issues",warning:"Capacity warning",critical:"Critical capacity warning",unknown:"Capacity monitoring unavailable or stale"};
 const api={normalize,severity,percent,fmt,validSettings};
 if(typeof module!=="undefined"&&module.exports){module.exports=api;return;}
 root.BasecampSystemHealth=api;
 root.createBasecampSystemHealth=function({client,el,getScope,onBadgeChanged=()=>{},onDenied=()=>{}}){
  const panel=el("system-health-panel"),badge=el("system-health-badge"),workspace=el("health-workspace"),form=el("health-threshold-form"),warning=el("health-warning"),critical=el("health-critical"),save=el("health-save-thresholds"),cancel=el("health-cancel-thresholds"),formStatus=el("health-threshold-status"),status=el("health-status");
  let state=null,days=30,sequence=0,timer=null,loading=false,saving=false,opened=false,dirty=false,draftRevision=null,provider="supabase";
  const providerTabs=el("health-provider-tabs"),githubWorkspace=el("health-github-workspace");
  function showProvider(){
   const visible=!!state&&opened;providerTabs.hidden=!visible;workspace.hidden=!visible||provider!=="supabase";githubWorkspace.hidden=!visible||provider!=="github";
   for(const button of providerTabs.querySelectorAll("[data-health-provider]"))button.setAttribute("aria-pressed",String(button.dataset.healthProvider===provider));
  }
  for(const button of providerTabs.querySelectorAll("[data-health-provider]"))button.addEventListener("click",()=>{
   if(!state||saving||button.dataset.healthProvider===provider)return;
   if(dirty&&!root.confirm("Discard unsaved capacity thresholds?"))return;
   if(dirty)resetDraft();provider=button.dataset.healthProvider;showProvider();
  });
  const same=(a,b)=>!!a&&!!b&&a.unit===b.unit&&a.actor===b.actor&&a.generation===b.generation;
  const node=(tag,cls,txt)=>{const n=panel.ownerDocument.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n;};
  const svgNode=(tag,attrs={})=>{const e=panel.ownerDocument.createElementNS("http://www.w3.org/2000/svg",tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));return e;};
  function setBadge(level){
   badge.hidden=!level||level==="healthy";badge.dataset.level=badge.hidden?"":level;badge.textContent=badge.hidden?"":level==="unknown"?"?":"!";badge.title=badge.hidden?"":statusText[level]+" — open System Health";
   onBadgeChanged();
  }
  function levelFor(v,limit,s){const p=percent(v,limit);return p===null?"unknown":p>=s.critical_percent?"critical":p>=s.warning_percent?"warning":"healthy";}
  function bar(v,total,level){
   const wrap=node("div","health-meter"),fill=node("div","health-meter-fill");fill.dataset.level=level;
   fill.style.width=Math.max(0,Math.min(100,total?100*v/total:0))+"%";wrap.append(fill);return wrap;
  }
  function card(name,v,limit,s){
   const c=node("section","health-card health-capacity"),h=node("h3","",name),p=percent(v,limit),level=levelFor(v,limit,s);
   const head=node("div","health-capacity-head");head.append(node("strong","health-value",fmt(v)),node("span","health-percent",p===null?"—":p.toFixed(1)+"%"));
   c.append(h,head,bar(v||0,limit,level),node("p","health-meta",p===null?"Capacity not measured":fmt(Math.max(0,limit-v))+" remaining of "+fmt(limit)),node("span","health-capacity-status",statusText[level]));
   c.dataset.level=level;return c;
  }
  function drawHistory(d){
   const out=el("health-history-chart"),growth=el("health-growth"),count=el("health-history-count");out.replaceChildren();growth.textContent="";
   count.textContent=d.history.length+" daily reading"+(d.history.length===1?"":"s");
   if(!d.history.length){out.append(node("p","health-empty","No readings in this period yet."));return;}
   const svg=svgNode("svg",{viewBox:"0 0 640 210",role:"img","aria-label":"Daily measured percentage of database and file storage capacity"});
   const w=640,h=210,left=43,right=624,top=15,bottom=174;
   const lastDay=Date.parse(d.server_time.slice(0,10)),startDay=lastDay-(days-1)*86400000;
   const values=d.history.flatMap(r=>[percent(r.database_bytes,d.database_limit_bytes),percent(r.storage_bytes,d.storage_limit_bytes)]).filter(x=>x!==null);
   const ceiling=Math.max(10,Math.ceil(Math.max(...values,0)/10)*10);
   const x=r=>left+(right-left)*Math.max(0,Math.min(1,(Date.parse(r.day)-startDay)/(lastDay-startDay)));
   const y=v=>bottom-(bottom-top)*v/ceiling;
   for(let i=0;i<=4;i++){const v=ceiling*i/4,py=y(v);svg.append(svgNode("line",{x1:left,x2:right,y1:py,y2:py,class:"health-gridline"}));const t=svgNode("text",{x:left-7,y:py+4,"text-anchor":"end",class:"health-axis"});t.textContent=Number(v.toFixed(1))+"%";svg.append(t);}
   for(const [key,limit,cls] of [["database_bytes",d.database_limit_bytes,"health-db-line"],["storage_bytes",d.storage_limit_bytes,"health-files-line"]]){
    let last=null,prevDay=null;
    for(const r of d.history){
     const v=percent(r[key],limit);
     if(v===null){last=null;prevDay=null;continue;}
     const px=x(r),py=y(v),time=Date.parse(r.day);
     if(last&&time-prevDay===86400000)svg.append(svgNode("line",{x1:last[0],y1:last[1],x2:px,y2:py,class:cls}));
     const dot=svgNode("circle",{cx:px,cy:py,r:d.history.length>100?2:3.5,class:cls+" health-dot"});const title=svgNode("title");title.textContent=r.day+" — "+fmt(r[key])+" ("+v.toFixed(1)+"%)";dot.append(title);svg.append(dot);
     last=[px,py];prevDay=time;
    }
   }
   const dateLabel=t=>new Date(t).toISOString().slice(0,10);
   for(const [px,t,anchor] of [[left,startDay,"start"],[right,lastDay,"end"]]){const label=svgNode("text",{x:px,y:200,"text-anchor":anchor,class:"health-axis"});label.textContent=dateLabel(t);svg.append(label);}
   out.append(svg);
   const first=d.history[0],last=d.history[d.history.length-1];
   if(first.day===last.day)growth.textContent="Growth history starts with the first actual measurement. No trend available yet.";
   else{
    const delta=last.database_bytes-first.database_bytes,sign=delta>0?"+":delta<0?"−":"";
    growth.textContent="Database change over recorded dates: "+sign+fmt(Math.abs(delta))+". "+(first.storage_bytes!==null&&last.storage_bytes!==null?"File storage change: "+(last.storage_bytes>first.storage_bytes?"+":last.storage_bytes<first.storage_bytes?"−":"")+fmt(Math.abs(last.storage_bytes-first.storage_bytes))+".":"File storage trend incomplete.")+" Missing days are not estimated.";
   }
  }
  function syncForm(){
   const can=!!state?.can_edit;
   form.hidden=!can;
   const a=Number(warning.value),b=Number(critical.value),valid=warning.value!==""&&critical.value!==""&&Number.isInteger(a)&&Number.isInteger(b)&&a>=1&&a<b&&b<=100;
   const conflict=dirty&&state?.settings.revision!==draftRevision;
   warning.disabled=critical.disabled=!can||saving;
   save.disabled=!can||!dirty||!valid||saving||loading||conflict;cancel.disabled=!dirty||saving;
   if(conflict)formStatus.textContent="Thresholds changed elsewhere. Cancel to load the latest values.";
  }
  function resetDraft(){dirty=false;draftRevision=state?.settings.revision??null;warning.value=state?String(state.settings.warning_percent):"";critical.value=state?String(state.settings.critical_percent):"";formStatus.textContent="";syncForm();}
  function paint(){
   if(!opened)return;
   showProvider();
   if(!state)return;
   const d=state,s=d.sample,l=severity(d),cards=el("health-capacity-cards"),breakdown=el("health-breakdown"),alert=el("health-alert");
   cards.replaceChildren(card("Database",s?.database_bytes??null,d.database_limit_bytes,d.settings),card("File storage",s?.storage_bytes??null,d.storage_limit_bytes,d.settings));
   el("health-measured-at").textContent=s?"Last daily measurement: "+new Date(s.measured_at).toLocaleString()+" · recorded in UTC":"No daily measurement available.";
   alert.hidden=l==="healthy";alert.dataset.level=l;
   const age=s?(Date.parse(d.server_time)-Date.parse(s.measured_at))/3600000:null;
   alert.textContent=l==="healthy"?"":statusText[l]+". "+(age!==null&&age>36?"The latest measurement is more than 36 hours old. ":"")+(s?.storage_bytes===null?"File-storage size could not be measured. ":"")+(l==="critical"||l==="warning"?"Review the capacity gauges and investigate growth.":"Check the daily collector or refresh.");
   breakdown.replaceChildren();
   if(s){
    const entries=Object.entries(s.breakdown).sort((a,b)=>b[1]-a[1]);
    for(const [key,bytes] of entries){const item=node("div","health-breakdown-item"),head=node("div","health-breakdown-head");head.append(node("span","",labels[key]),node("strong","",fmt(bytes)));item.append(head,bar(bytes,s.database_bytes,"neutral"));breakdown.append(item);}
   }else breakdown.append(node("p","health-empty","No database breakdown available."));
   drawHistory(d);
   el("health-threshold-summary").textContent="Warning: "+d.settings.warning_percent+"% · Critical: "+d.settings.critical_percent+"%";
   if(!dirty||!d.can_edit)resetDraft();else syncForm();
  }
  function clearView(){state=null;showProvider();el("health-capacity-cards").replaceChildren();el("health-breakdown").replaceChildren();el("health-history-chart").replaceChildren();el("health-growth").textContent="";el("health-threshold-summary").textContent="";el("health-measured-at").textContent="";el("health-alert").hidden=true;resetDraft();}
  async function refresh(force=false){
   const scope=getScope();if(!scope||saving||(!force&&loading))return false;
   const requested=opened?days:0,id=++sequence,valid=()=>id===sequence&&same(scope,getScope());
   loading=true;el("health-refresh").disabled=true;syncForm();
   if(opened)status.textContent="Loading capacity…";
   try{
    const {data,error}=await client.rpc("get_toolbox_system_health",{p_unit_id:scope.unit,p_days:requested});
    if(!valid())return false;
    if(error?.code==="42501"){clearView();setBadge(null);status.textContent="Administrator access required.";onDenied();return false;}
    const next=error?null:normalize(data);if(!next)throw Error("Capacity unavailable");
    state=next;setBadge(severity(state));status.textContent="";paint();return true;
   }catch{
    if(valid()){clearView();setBadge("unknown");status.textContent="Capacity readings unavailable. Refresh to retry.";}
    return false;
   }finally{if(valid()){loading=false;el("health-refresh").disabled=false;syncForm();}}
  }
  function reset(){
   sequence++;if(timer!==null)root.clearInterval(timer);timer=null;loading=saving=opened=false;days=30;provider="supabase";clearView();status.textContent="";setBadge(null);
   el("health-refresh").disabled=false;
   for(const b of panel.querySelectorAll("[data-health-days]"))b.setAttribute("aria-pressed",String(b.dataset.healthDays==="30"));
  }
  function start(){if(!getScope())return;void refresh(true);if(timer===null)timer=root.setInterval(()=>{if(!panel.ownerDocument.hidden&&getScope())void refresh();},300000);}
  function open(){opened=true;if(saving)return Promise.resolve(false);return refresh(true);}
  function close(){if(!opened)return;opened=false;sequence++;loading=false;clearView();void refresh();}
  function canLeave(id){return id==="system-health-panel"||!saving&&(!dirty||root.confirm("Discard unsaved capacity thresholds?"));}
  panel.ownerDocument.addEventListener("visibilitychange",()=>{if(!panel.ownerDocument.hidden&&getScope())void refresh();});
  el("health-refresh").addEventListener("click",()=>{if(dirty&&!root.confirm("Discard unsaved thresholds and refresh?"))return;resetDraft();void refresh(true);});
  for(const b of panel.querySelectorAll("[data-health-days]"))b.addEventListener("click",()=>{if(saving)return;days=Number(b.dataset.healthDays);for(const x of panel.querySelectorAll("[data-health-days]"))x.setAttribute("aria-pressed",String(x===b));void refresh(true);});
  for(const input of [warning,critical])input.addEventListener("input",()=>{dirty=!!state&&(Number(warning.value)!==state.settings.warning_percent||Number(critical.value)!==state.settings.critical_percent);formStatus.textContent="";syncForm();});
  cancel.addEventListener("click",resetDraft);
  form.addEventListener("submit",async e=>{
   e.preventDefault();const scope=getScope();if(!scope||save.disabled||!state?.can_edit)return;
   const id=++sequence,a=Number(warning.value),b=Number(critical.value),version=draftRevision,valid=()=>id===sequence&&same(scope,getScope());
   saving=true;el("health-refresh").disabled=true;syncForm();formStatus.textContent="Saving…";
   try{
    const {data,error}=await client.rpc("save_toolbox_system_health_thresholds",{p_unit_id:scope.unit,p_expected_revision:version,p_warning_percent:a,p_critical_percent:b});
    if(!valid())return;
    if(error?.code==="42501"){clearView();setBadge(null);status.textContent="Administrator access changed. Refresh access.";onDenied();return;}
    if(error||!validSettings(data))throw Error("Save not verified");
    state={...state,settings:data};resetDraft();setBadge(severity(state));paint();formStatus.textContent="Thresholds saved.";
   }catch{if(valid()){dirty=true;draftRevision=null;formStatus.textContent="Save could not be verified. Refresh settings before retrying.";}}
   finally{if(valid()){saving=false;el("health-refresh").disabled=false;syncForm();}}
  });
  return {start,open,close,reset,canLeave,refresh};
 };
})(typeof window!=="undefined"?window:globalThis);
