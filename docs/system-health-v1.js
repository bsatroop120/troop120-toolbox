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
 const severityRank={healthy:0,unknown:1,warning:2,critical:3};
 function combinedSeverity(a,b){return severityRank[a]>=severityRank[b]?a:b;}
 const issue=(level,detail)=>({level,detail});
 const issueLevel=issues=>Object.values(issues).reduce((level,value)=>combinedSeverity(level,value.level),"healthy");
 function measurementIssue(sample,serverTime,provider){
  if(!sample)return issue("unknown",provider+" monitoring has no verified reading.");
  const age=Date.parse(serverTime)-Date.parse(sample.measured_at);
  if(!Number.isFinite(age)||age< -300000||age>36*3600000)return issue("unknown",provider+" measurement is stale or has an invalid timestamp. Check the collector or refresh.");
  return null;
 }
 function sizeIssue(value,limit,settings,label){
  if(value===null)return issue("unknown",label+" could not be measured.");
  const p=percent(value,limit);
  return p>=settings.critical_percent?issue("critical",label+" has reached its critical capacity threshold."):
   p>=settings.warning_percent?issue("warning",label+" has reached its warning capacity threshold."):null;
 }
 function supabaseIssues(d){
  const out={};
  const measurement=measurementIssue(d?.sample,d?.server_time,"Supabase");
  if(measurement)out.measurement=measurement;
  if(!d?.sample)return out;
  for(const [key,value,limit,label] of [
   ["database",d.sample.database_bytes,d.database_limit_bytes,"Database"],
   ["storage",d.sample.storage_bytes,d.storage_limit_bytes,"File storage"]
  ]){
   const problem=sizeIssue(value,limit,d.settings,label);
   if(problem)out[key]=problem;
  }
  return out;
 }
 function severity(d){return issueLevel(supabaseIssues(d));}
 const fmt=v=>v===null?"Unavailable":v>=1e9?(v/1e9).toFixed(2)+" GB":v>=1e6?(v/1e6).toFixed(1)+" MB":v>=1e3?(v/1e3).toFixed(1)+" KB":v+" B";
 const statusText={healthy:"No capacity issues",warning:"Capacity warning",critical:"Critical capacity warning",unknown:"Capacity monitoring unavailable or stale"};

 const nullableInt=v=>v===null||integer(v);
 const ghSizes=["repository_kb","pages_source_bytes","artifact_bytes","cache_bytes"];
 const ghConclusions=["success","failure","cancelled","skipped","timed_out","action_required","startup_failure","neutral","pending","stale"];
 const ghProviders=["none","minor","major","critical","maintenance"];
 const ghSync=["in_sync","out_of_sync"];
 function normalizeGithubRow(r){
  if(!r||!dateKey(r.day)||!timestamp(r.measured_at)||new Date(r.measured_at).toISOString().slice(0,10)!==r.day||!ghSizes.every(k=>nullableInt(r[k]))||!(r.github_status===null||ghProviders.includes(r.github_status))||!(r.latest_publish_workflow===null||ghConclusions.includes(r.latest_publish_workflow))||!(r.latest_publish_workflow_at===null||timestamp(r.latest_publish_workflow_at))||!(r.last_deployed_at===null||timestamp(r.last_deployed_at))||!(r.pages_sync===null||ghSync.includes(r.pages_sync))||!(r.site_http_status===null||integer(r.site_http_status)&&r.site_http_status>=100&&r.site_http_status<=599))return null;
  const c=r.workflow_counts;
  if(c!==null&&(!c||!["successful","failed","pending","other"].every(k=>integer(c[k]))||c.successful+c.failed+c.pending+c.other>100))return null;
  return {day:r.day,measured_at:r.measured_at,repository_kb:r.repository_kb,pages_source_bytes:r.pages_source_bytes,artifact_bytes:r.artifact_bytes,cache_bytes:r.cache_bytes,github_status:r.github_status,latest_publish_workflow:r.latest_publish_workflow,latest_publish_workflow_at:r.latest_publish_workflow_at,last_deployed_at:r.last_deployed_at,pages_sync:r.pages_sync,site_http_status:r.site_http_status,workflow_counts:c===null?null:{successful:c.successful,failed:c.failed,pending:c.pending,other:c.other}};
 }
 function normalizeGithubHistory(v){
  if(!v||v.version!==1||!Array.isArray(v.history)||v.history.length>400)return null;
  const history=v.history.map(normalizeGithubRow);
  if(history.some(r=>!r)||new Set(history.map(r=>r.day)).size!==history.length)return null;
  history.sort((a,b)=>a.day.localeCompare(b.day));
  return {version:1,history,sample:history.at(-1)??null};
 }
 function githubIssues(data,settings,serverTime){
  const r=data?.sample;
  const measurement=measurementIssue(r,serverTime,"GitHub");
  // Old or missing GitHub readings are not evidence of a current outage.
  if(measurement)return {measurement};
  const out={};
  const put=(key,problem)=>{if(problem&&(!out[key]||severityRank[problem.level]>severityRank[out[key].level]))out[key]=problem;};
  put("repository",sizeIssue(r.repository_kb===null?null:r.repository_kb*1024,1e9,settings,"Repository storage"));
  put("pages",sizeIssue(r.pages_source_bytes,1e9,settings,"Published Pages source"));
  if(r.site_http_status===null)put("website",issue("unknown","Website availability has not been verified."));
  else if(r.site_http_status<200||r.site_http_status>=300)put("website",issue(r.site_http_status>=500?"critical":"warning","Website check returned HTTP "+r.site_http_status+"."));
  if(r.pages_sync==="out_of_sync")put("deployment",issue("warning","Published Pages deployment is out of sync."));
  else if(r.pages_sync===null||r.last_deployed_at===null)put("deployment",issue("unknown","Deployment synchronization or last successful deployment could not be verified."));
  if(["failure","cancelled","timed_out","action_required","startup_failure","stale"].includes(r.latest_publish_workflow))
   put("workflow",issue("warning","Latest Pages workflow: "+r.latest_publish_workflow+"."));
  else if(r.latest_publish_workflow===null||r.latest_publish_workflow==="pending")put("workflow",issue("unknown","Latest Pages workflow is unverified or pending."));
  if(r.workflow_counts===null)put("actions",issue("unknown","Recent GitHub Actions run counts are unavailable."));
  if(r.github_status==="critical")put("service",issue("critical","GitHub reports a critical service incident."));
  else if(["minor","major","maintenance"].includes(r.github_status))put("service",issue("warning","GitHub service status: "+r.github_status+"."));
  else if(r.github_status===null)put("service",issue("unknown","GitHub service status is unavailable."));
  return out;
 }
 function githubSeverity(data,settings,serverTime){return issueLevel(githubIssues(data,settings,serverTime));}
 const trailTitle={unknown:"Monitoring unavailable or stale",warning:"System Health warning",critical:"Critical System Health warning"};
 function markTrail(target,problem){
  if(!target)return;
  let marker=target.querySelector(":scope > .health-trail-indicator");
  if(!problem||problem.level==="healthy"){
   if(target.hasAttribute("data-health-trail-level"))target.removeAttribute("aria-description");
   target.removeAttribute("data-health-trail-level");
   marker?.remove();
   return;
  }
  target.dataset.healthTrailLevel=problem.level;
  target.setAttribute("aria-description",problem.detail);
  if(!marker){
   marker=target.ownerDocument.createElement("span");marker.className="health-trail-indicator";marker.setAttribute("aria-hidden","true");
   target.append(marker);
  }
  const symbol=problem.level==="unknown"?"?":"!";
  if(marker.textContent!==symbol)marker.textContent=symbol;
  marker.dataset.level=problem.level;marker.title=problem.detail;
 }
 function syncNavigationTrail(doc){
  const badge=doc.getElementById("system-health-badge");
  const account=doc.querySelector('#account-navigation button[data-panel="system-health-panel"]:not([hidden]):not(:disabled)');
  const authorizedAdmin=doc.querySelector('#admin-navigation button[data-panel="system-health-panel"]:not([hidden]):not(:disabled)');
  const level=badge&&!badge.hidden&&account?badge.dataset.level:null;
  const problem=trailTitle[level]?issue(level,trailTitle[level]+" — open System Health."):null;
  for(const b of doc.querySelectorAll('#account-navigation button[data-panel="system-health-panel"]'))markTrail(b,b===account?problem:null);
  for(const b of doc.querySelectorAll('#account-navigation button[data-panel="admin-panel"][data-tool="administration-home"], #administration-workspace [data-health-trail-route]'))
   markTrail(b,authorizedAdmin&&!b.hidden&&!b.disabled?problem:null);
 }
 const api={normalize,severity,percent,fmt,validSettings,normalizeGithubRow,normalizeGithubHistory,githubSeverity,combinedSeverity,supabaseIssues,githubIssues,markTrail,syncNavigationTrail};
 if(typeof module!=="undefined"&&module.exports){module.exports=api;return;}
 root.BasecampSystemHealth=api;
 root.createBasecampSystemHealth=function({client,el,getScope,onBadgeChanged=()=>{},onDenied=()=>{},getGithub=async()=>{const res=await root.fetch("https://raw.githubusercontent.com/bsatroop120/troop120-toolbox/system-health-history/history.json",{credentials:"omit",referrerPolicy:"no-referrer",redirect:"error",signal:AbortSignal.timeout(10000)});if(!res.ok)throw Error("GitHub readings unavailable");const body=await res.text();if(body.length>500000)throw Error("History too large");return JSON.parse(body);}}){
  const panel=el("system-health-panel"),badge=el("system-health-badge"),workspace=el("health-workspace"),form=el("health-threshold-form"),warning=el("health-warning"),critical=el("health-critical"),save=el("health-save-thresholds"),cancel=el("health-cancel-thresholds"),formStatus=el("health-threshold-status"),status=el("health-status");
  let state=null,days=30,sequence=0,timer=null,loading=false,saving=false,opened=false,dirty=false,draftRevision=null,provider="supabase",githubData=null,githubAt=0,githubScope=null,githubDays=30;
  const providerTabs=el("health-provider-tabs"),githubWorkspace=el("health-github-workspace");
  function showProvider(){
   const visible=!!state&&opened;providerTabs.hidden=!visible;workspace.hidden=!visible||provider!=="supabase";githubWorkspace.hidden=!visible||provider!=="github";
   for(const button of providerTabs.querySelectorAll("[data-health-provider]"))button.setAttribute("aria-pressed",String(button.dataset.healthProvider===provider));
  }
  for(const button of providerTabs.querySelectorAll("[data-health-provider]"))button.addEventListener("click",()=>{
   if(!state||saving||button.dataset.healthProvider===provider)return;
   if(dirty&&!root.confirm("Discard unsaved capacity thresholds?"))return;
   if(dirty)resetDraft();provider=button.dataset.healthProvider;showProvider();if(provider==="github")paintGithub();
  });
  const same=(a,b)=>!!a&&!!b&&a.unit===b.unit&&a.actor===b.actor&&a.generation===b.generation;
  const node=(tag,cls,txt)=>{const n=panel.ownerDocument.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n;};
  const svgNode=(tag,attrs={})=>{const e=panel.ownerDocument.createElementNS("http://www.w3.org/2000/svg",tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));return e;};
  function setBadge(level){
   badge.hidden=!level||level==="healthy";badge.dataset.level=badge.hidden?"":level;badge.textContent=badge.hidden?"":level==="unknown"?"?":"!";badge.title=badge.hidden?"":(level==="unknown"?"System Health monitoring unavailable or stale":level==="critical"?"Critical System Health warning":"System Health warning")+" — open System Health";
   syncNavigationTrail(panel.ownerDocument);
   if(!level)for(const button of providerTabs.querySelectorAll("[data-health-provider]"))markTrail(button,null);
   onBadgeChanged();
  }
  // Routes can be added after the initial background health reading, or
  // removed after permission changes. Only existing authorized routes qualify.
  const routeObserver=new root.MutationObserver(()=>syncNavigationTrail(panel.ownerDocument));
  for(const id of ["account-navigation","admin-navigation"]){
   const nav=el(id);
   if(nav)routeObserver.observe(nav,{childList:true,subtree:true,attributes:true,attributeFilter:["hidden","disabled"]});
  }
  function githubLevel(){return state?githubSeverity(githubData,state.settings,state.server_time):"unknown";}
  function updateCombinedBadge(){
   const providers={supabase:severity(state),github:githubLevel()};
   for(const button of providerTabs.querySelectorAll("[data-health-provider]")){
    const level=providers[button.dataset.healthProvider];
    markTrail(button,trailTitle[level]?issue(level,trailTitle[level]+" — review "+button.textContent.replace(/[!?]$/,"").trim()+"."):null);
   }
   setBadge(combinedSeverity(providers.supabase,providers.github));
  }
  function clearGithubCache(){githubData=null;githubAt=0;githubScope=null;}
  function githubCard(title,value,detail,problem){
   const c=node("section","health-card health-github-card"),heading=node("h3","",title);
   markTrail(heading,problem);
   c.append(heading,node("strong","health-value",value),node("p","health-meta",detail));
   if(problem)c.append(node("p","health-trail-detail",problem.detail));
   return c;
  }
  function paintGithub(){
   if(!opened||!state||provider!=="github")return;
   const r=githubData?.sample??null,level=githubLevel(),cards=el("health-github-cards"),alert=el("health-github-alert");
   const issues=githubIssues(githubData,state.settings,state.server_time);
   el("health-github-measured-at").textContent=r?"Last daily measurement: "+new Date(r.measured_at).toLocaleString()+" · recorded in UTC":"No GitHub readings available.";
   markTrail(el("health-github-measured-at"),issues.measurement);
   if(issues.measurement)el("health-github-measured-at").prepend(panel.ownerDocument.createTextNode(issues.measurement.detail+" "));
   alert.dataset.level=level;alert.hidden=level==="healthy";
   alert.textContent=level==="unknown"?"GitHub readings are missing, incomplete, pending or older than 36 hours. Check the collector and deployment status.":level==="warning"?"GitHub warning: review the site, deployment, service status and capacity cards.":level==="critical"?"Critical GitHub warning: review the site, service status and capacity cards.":"";
   const size=(v)=>fmt(v??null);
   const limit=1e9;
   const sizeDetail=(v)=>v===null||v===undefined?"No verified size":(100*v/limit).toFixed(1)+"% of 1 GB reference";
   const repoBytes=r?.repository_kb==null?null:r.repository_kb*1024;
   const counts=r?.workflow_counts;
   cards.replaceChildren(
    githubCard("Repository storage",size(repoBytes),sizeDetail(repoBytes)+" · GitHub reported repository size, approximate",issues.repository),
    githubCard("Published Pages source",size(r?.pages_source_bytes),sizeDetail(r?.pages_source_bytes)+" · uncompressed deployed docs tree, not billing data",issues.pages),
    githubCard("Website availability",r?.site_http_status==null?"Unavailable":"HTTP "+r.site_http_status,"Daily unauthenticated public site check, not continuous uptime",issues.website),
    githubCard("Deployment synchronization",r?.pages_sync==="in_sync"?"In sync":r?.pages_sync==="out_of_sync"?"Out of sync":"Unavailable",r?.last_deployed_at?"Last successful Pages deployment: "+new Date(r.last_deployed_at).toLocaleString():"No successful deployment verified",issues.deployment),
    githubCard("Latest Pages workflow",r?.latest_publish_workflow??"Unavailable",r?.latest_publish_workflow_at?new Date(r.latest_publish_workflow_at).toLocaleString()+" · latest main-branch publish workflow":"Workflow not verified",issues.workflow),
    githubCard("GitHub Actions",counts?counts.successful+" passed":"Unavailable",counts?counts.failed+" failed · "+counts.pending+" pending · "+counts.other+" other, latest up to 100 main-branch runs":"Recent run counts unavailable",issues.actions),
    githubCard("Artifact storage",size(r?.artifact_bytes),"Unexpired artifacts, complete first page only; not billed storage"),
    githubCard("Cache storage",size(r?.cache_bytes),"Active repository cache usage, not account billing totals"),
    githubCard("GitHub service status",r?.github_status==="none"?"Operational":r?.github_status??"Unavailable","Provider-reported overall status at measurement time",issues.service)
   );
   drawGithubHistory();
  }
  function drawGithubHistory(){
   const out=el("health-github-chart"),growth=el("health-github-growth"),count=el("health-github-count");out.replaceChildren();
   const end=Date.parse(state.server_time.slice(0,10)),start=end-(githubDays-1)*86400000;
   const rows=(githubData?.history??[]).filter(r=>Date.parse(r.day)>=start&&Date.parse(r.day)<=end);
   count.textContent=rows.length+" daily reading"+(rows.length===1?"":"s");
   const series=[["repository_kb","health-db-line",1024],["pages_source_bytes","health-files-line",1],["artifact_bytes","health-artifact-line",1],["cache_bytes","health-cache-line",1]];
   const values=rows.flatMap(r=>series.map(([k,,scale])=>r[k]===null?null:r[k]*scale)).filter(v=>v!==null);
   if(!values.length){out.append(node("p","health-empty","No recorded sizes in this period yet."));growth.textContent="History begins with the first real measurement.";return;}
   const chart=svgNode("svg",{viewBox:"0 0 640 210",role:"img","aria-label":"Daily GitHub repository, Pages source, artifact and cache sizes"});
   const left=66,right=624,top=15,bottom=174,ceiling=Math.max(1e6,Math.ceil(Math.max(...values)/1e6)*1e6);
   const x=day=>left+(right-left)*(Date.parse(day)-start)/(end-start),y=v=>bottom-(bottom-top)*v/ceiling;
   for(let i=0;i<=4;i++){const v=ceiling*i/4,py=y(v);chart.append(svgNode("line",{x1:left,x2:right,y1:py,y2:py,class:"health-gridline"}));const t=svgNode("text",{x:left-5,y:py+4,"text-anchor":"end",class:"health-axis"});t.textContent=(v/1e6).toFixed(v<1e7?1:0)+" MB";chart.append(t);}
   for(const [key,cls,scale] of series){let prev=null;for(const r of rows){if(r[key]===null){prev=null;continue;}const v=r[key]*scale,px=x(r.day),py=y(v),time=Date.parse(r.day);if(prev&&time-prev.time===86400000)chart.append(svgNode("line",{x1:prev.x,y1:prev.y,x2:px,y2:py,class:cls}));const dot=svgNode("circle",{cx:px,cy:py,r:rows.length>100?2:3.5,class:cls+" health-dot"});const title=svgNode("title");title.textContent=r.day+" — "+fmt(v);dot.append(title);chart.append(dot);prev={time,x:px,y:py};}}
   for(const [px,t,anchor] of [[left,start,"start"],[right,end,"end"]]){const n=svgNode("text",{x:px,y:200,"text-anchor":anchor,class:"health-axis"});n.textContent=new Date(t).toISOString().slice(0,10);chart.append(n);}
   out.append(chart);const valid=rows.filter(r=>r.repository_kb!==null);
   if(valid.length<2)growth.textContent="No repository growth trend yet.";
   else{const delta=(valid.at(-1).repository_kb-valid[0].repository_kb)*1024;growth.textContent="Repository change over recorded dates: "+(delta>0?"+":delta<0?"−":"")+fmt(Math.abs(delta))+". Missing days are not estimated.";}
  }
  function levelFor(v,limit,s){const p=percent(v,limit);return p===null?"unknown":p>=s.critical_percent?"critical":p>=s.warning_percent?"warning":"healthy";}
  function bar(v,total,level){
   const wrap=node("div","health-meter"),fill=node("div","health-meter-fill");fill.dataset.level=level;
   fill.style.width=Math.max(0,Math.min(100,total?100*v/total:0))+"%";wrap.append(fill);return wrap;
  }
  function card(name,v,limit,s,problem){
   const c=node("section","health-card health-capacity"),h=node("h3","",name),p=percent(v,limit),level=levelFor(v,limit,s);
   const head=node("div","health-capacity-head");head.append(node("strong","health-value",fmt(v)),node("span","health-percent",p===null?"—":p.toFixed(1)+"%"));
   c.append(h,head,bar(v||0,limit,level),node("p","health-meta",p===null?"Capacity not measured":fmt(Math.max(0,limit-v))+" remaining of "+fmt(limit)),node("span","health-capacity-status",statusText[level]));
   c.dataset.level=level;markTrail(h,problem);
   if(problem)c.append(node("p","health-trail-detail",problem.detail));
   return c;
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
   const issues=supabaseIssues(d);
   cards.replaceChildren(card("Database",s?.database_bytes??null,d.database_limit_bytes,d.settings,issues.database),card("File storage",s?.storage_bytes??null,d.storage_limit_bytes,d.settings,issues.storage));
   el("health-measured-at").textContent=s?"Last daily measurement: "+new Date(s.measured_at).toLocaleString()+" · recorded in UTC":"No daily measurement available.";
   markTrail(el("health-measured-at"),issues.measurement);
   if(issues.measurement)el("health-measured-at").prepend(panel.ownerDocument.createTextNode(issues.measurement.detail+" "));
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
   if(!dirty||!d.can_edit)resetDraft();else syncForm();paintGithub();
  }
  function clearView(){state=null;showProvider();
   for(const id of ["health-measured-at","health-github-measured-at","health-status"])markTrail(el(id),null);el("health-capacity-cards").replaceChildren();el("health-breakdown").replaceChildren();el("health-history-chart").replaceChildren();el("health-growth").textContent="";el("health-threshold-summary").textContent="";el("health-measured-at").textContent="";el("health-alert").hidden=true;el("health-github-cards").replaceChildren();el("health-github-chart").replaceChildren();el("health-github-count").textContent="";el("health-github-growth").textContent="";el("health-github-measured-at").textContent="";resetDraft();}
  async function refresh(force=false){
   const scope=getScope();if(!scope||saving||(!force&&loading))return false;
   const requested=opened?days:0,id=++sequence,valid=()=>id===sequence&&same(scope,getScope());
   loading=true;el("health-refresh").disabled=true;syncForm();
   if(opened){markTrail(status,null);status.textContent="Loading capacity…";}
   try{
    const {data,error}=await client.rpc("get_toolbox_system_health",{p_unit_id:scope.unit,p_days:requested});
    if(!valid())return false;
    if(error?.code==="42501"){clearGithubCache();clearView();setBadge(null);status.textContent="Administrator access required.";onDenied();return false;}
    const next=error?null:normalize(data);if(!next)throw Error("Capacity unavailable");
    if(!same(githubScope,scope)||Date.now()-githubAt>(githubData?1800000:300000)){
     let readings=null;try{readings=normalizeGithubHistory(await getGithub());}catch{}
     if(!valid())return false;
     githubData=readings;githubAt=Date.now();githubScope={...scope};
    }
    state=next;markTrail(status,null);updateCombinedBadge();status.textContent="";paint();return true;
   }catch{
    if(valid()){clearGithubCache();clearView();setBadge("unknown");status.textContent="Supabase capacity readings unavailable. Refresh to retry.";
     markTrail(status,issue("unknown","Supabase monitoring request failed. Refresh to retry."));}
    return false;
   }finally{if(valid()){loading=false;el("health-refresh").disabled=false;syncForm();}}
  }
  function reset(){
   sequence++;if(timer!==null)root.clearInterval(timer);timer=null;loading=saving=opened=false;days=30;githubDays=30;provider="supabase";clearGithubCache();clearView();status.textContent="";setBadge(null);
   el("health-refresh").disabled=false;
   for(const b of panel.querySelectorAll("[data-health-days]"))b.setAttribute("aria-pressed",String(b.dataset.healthDays==="30"));
   for(const b of panel.querySelectorAll("[data-github-days]"))b.setAttribute("aria-pressed",String(b.dataset.githubDays==="30"));
  }
  function start(){if(!getScope())return;void refresh(true);if(timer===null)timer=root.setInterval(()=>{if(!panel.ownerDocument.hidden&&getScope())void refresh();},300000);}
  function open(){opened=true;if(saving)return Promise.resolve(false);return refresh(true);}
  function close(){if(!opened)return;opened=false;sequence++;loading=false;clearView();void refresh();}
  function canLeave(id){return id==="system-health-panel"||!saving&&(!dirty||root.confirm("Discard unsaved capacity thresholds?"));}
  panel.ownerDocument.addEventListener("visibilitychange",()=>{if(!panel.ownerDocument.hidden&&getScope())void refresh();});
  el("health-refresh").addEventListener("click",()=>{if(dirty&&!root.confirm("Discard unsaved thresholds and refresh?"))return;resetDraft();clearGithubCache();void refresh(true);});
  for(const b of panel.querySelectorAll("[data-health-days]"))b.addEventListener("click",()=>{if(saving)return;days=Number(b.dataset.healthDays);for(const x of panel.querySelectorAll("[data-health-days]"))x.setAttribute("aria-pressed",String(x===b));void refresh(true);});
  for(const b of panel.querySelectorAll("[data-github-days]"))b.addEventListener("click",()=>{if(!state||provider!=="github")return;githubDays=Number(b.dataset.githubDays);for(const x of panel.querySelectorAll("[data-github-days]"))x.setAttribute("aria-pressed",String(x===b));drawGithubHistory();});
  for(const input of [warning,critical])input.addEventListener("input",()=>{dirty=!!state&&(Number(warning.value)!==state.settings.warning_percent||Number(critical.value)!==state.settings.critical_percent);formStatus.textContent="";syncForm();});
  cancel.addEventListener("click",resetDraft);
  form.addEventListener("submit",async e=>{
   e.preventDefault();const scope=getScope();if(!scope||save.disabled||!state?.can_edit)return;
   const id=++sequence,a=Number(warning.value),b=Number(critical.value),version=draftRevision,valid=()=>id===sequence&&same(scope,getScope());
   saving=true;el("health-refresh").disabled=true;syncForm();formStatus.textContent="Saving…";
   try{
    const {data,error}=await client.rpc("save_toolbox_system_health_thresholds",{p_unit_id:scope.unit,p_expected_revision:version,p_warning_percent:a,p_critical_percent:b});
    if(!valid())return;
    if(error?.code==="42501"){clearGithubCache();clearView();setBadge(null);status.textContent="Administrator access changed. Refresh access.";onDenied();return;}
    if(error||!validSettings(data))throw Error("Save not verified");
    state={...state,settings:data};resetDraft();updateCombinedBadge();paint();formStatus.textContent="Thresholds saved.";
   }catch{if(valid()){dirty=true;draftRevision=null;formStatus.textContent="Save could not be verified. Refresh settings before retrying.";}}
   finally{if(valid()){saving=false;el("health-refresh").disabled=false;syncForm();}}
  });
  return {start,open,close,reset,canLeave,refresh};
 };
})(typeof window!=="undefined"?window:globalThis);
