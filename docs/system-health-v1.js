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
  if(!Number.isFinite(age)||age< -300000)return issue("unknown",provider+" measurement timestamp is invalid. Check the collector.");
  if(age>36*3600000)return issue("unknown","Daily "+provider+" health measurement overdue.");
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
  if(r.release_scope!==undefined&&r.release_scope!==true)return null;
  const release=r.release_scope===true;
  if(release&&(!(r.repository_private===null||typeof r.repository_private==="boolean")||!(r.branch_protected===null||typeof r.branch_protected==="boolean")||!nullableInt(r.security_alerts)))return null;
  return {...(release?{release_scope:true,repository_private:r.repository_private,branch_protected:r.branch_protected,security_alerts:r.security_alerts}:{}),day:r.day,measured_at:r.measured_at,repository_kb:r.repository_kb,pages_source_bytes:r.pages_source_bytes,artifact_bytes:r.artifact_bytes,cache_bytes:r.cache_bytes,github_status:r.github_status,latest_publish_workflow:r.latest_publish_workflow,latest_publish_workflow_at:r.latest_publish_workflow_at,last_deployed_at:r.last_deployed_at,pages_sync:r.pages_sync,site_http_status:r.site_http_status,workflow_counts:c===null?null:{successful:c.successful,failed:c.failed,pending:c.pending,other:c.other}};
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
  if(!r.release_scope)return {measurement:issue("unknown","Waiting for the production provider collector. Previous GitHub Pages readings are retained for history only.")};
  if(r.branch_protected===false)put("protection",issue("warning","GitHub reports that main is not protected."));
  else if(r.branch_protected===null)put("protection",issue("unknown","Main branch protection could not be verified."));
  if(r.security_alerts!==null&&r.security_alerts>0)put("security",issue("warning","Open Dependabot alerts require review."));
  if(["failure","cancelled","timed_out","action_required","startup_failure","stale"].includes(r.latest_publish_workflow))
   put("workflow",issue("warning","Latest guarded release workflow: "+r.latest_publish_workflow+"."));
  else if(r.latest_publish_workflow===null||r.latest_publish_workflow==="pending")put("workflow",issue("unknown","Latest guarded release workflow is unverified or pending."));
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
 root.createBasecampSystemHealth=function({client,el,getScope,onBadgeChanged=()=>{},onDenied=()=>{}}){
  const providerModel=root.BasecampProviderHealth,snoozeModel=root.BasecampHealthSnooze;
  const panel=el("system-health-panel"),badge=el("system-health-badge"),workspace=el("health-workspace"),form=el("health-threshold-form"),warning=el("health-warning"),critical=el("health-critical"),save=el("health-save-thresholds"),cancel=el("health-cancel-thresholds"),formStatus=el("health-threshold-status"),status=el("health-status");
  let state=null,days=30,sequence=0,timer=null,loading=false,saving=false,opened=false,dirty=false,draftRevision=null,provider="overview",githubData=null,providerData={},githubAt=0,githubScope=null,githubDays=30;
  let snoozeData=null,snoozeScope=null,snoozeAt=0,stateAt=0,snoozeTimer=null,panelRefreshTimer=null,snoozeMessage="";
  const clock=()=>root.performance.now();
  const snoozeMaxAge=300000;
  const panelRefreshDelay=snoozeMaxAge-30000;
  function currentSnoozeData(){
   const age=clock()-snoozeAt;
   return snoozeData&&same(snoozeScope,getScope())&&age>=0&&age<snoozeMaxAge?snoozeData:null;
  }
  function currentServerTime(){
   const read=currentSnoozeData(),base=read?.server_time??state?.server_time;
   const elapsed=Math.max(0,clock()-(read?snoozeAt:stateAt)),t=Date.parse(base)+elapsed;
   return Number.isFinite(t)?new Date(t).toISOString():null;
  }
  function clearSnooze(){
   if(snoozeTimer!==null)root.clearTimeout(snoozeTimer);
   snoozeTimer=null;snoozeData=null;snoozeScope=null;snoozeAt=0;
  }
  function scheduleSnoozeExpiry(){
   if(snoozeTimer!==null)root.clearTimeout(snoozeTimer);snoozeTimer=null;
   const read=currentSnoozeData();if(!read||!read.records.length)return;
   const now=Date.parse(currentServerTime());
   const delays=read.records.map(r=>Date.parse(r.expires_at)-now).filter(n=>n>0);
   const delay=Math.max(1,Math.min(snoozeMaxAge-(clock()-snoozeAt),...delays)+20);
   snoozeTimer=root.setTimeout(()=>{
    snoozeTimer=null;if(!state||!getScope()||!same(snoozeScope,getScope()))return;
    updateCombinedBadge();if(opened){paintExternal();paintOverview();}
    if(currentSnoozeData()&&currentSnoozeData().records.some(r=>Date.parse(r.expires_at)>Date.parse(currentServerTime())))scheduleSnoozeExpiry();
   },delay);
  }
  const providerTabs=el("health-provider-tabs");
  const workspaces={overview:el("health-overview-workspace"),supabase:workspace,github:el("health-github-workspace"),cloudflare:el("health-cloudflare-workspace"),brevo:el("health-brevo-workspace")};
  const providerNames={overview:"Overview",supabase:"Supabase",github:"GitHub",cloudflare:"Cloudflare",brevo:"Brevo"};
  const measuredAt=r=>r?"Last measurement: "+new Date(r.measured_at).toLocaleString(undefined,{year:"numeric",month:"numeric",day:"numeric",hour:"numeric",minute:"2-digit",second:"2-digit",timeZoneName:"short"}):"No verified measurement available.";
  function showProvider(){
   const visible=!!state&&opened;providerTabs.hidden=!visible;
   for(const [key,panel] of Object.entries(workspaces))panel.hidden=!visible||provider!==key;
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
  function advisoryRows(){
   return snoozeModel.cloudflareEntries(providerData.cloudflare,currentServerTime());
  }
  function activeAdvisorySnooze(a){
   return snoozeModel.activeSnooze(a,currentSnoozeData()?.records,getScope()?.unit,currentServerTime());
  }
  function advisoryProblems(){
   const out={};
   for(const a of advisoryRows()){
    if(!a.current||a.impact==="none"||a.affects_monitored_service!==true||activeAdvisorySnooze(a))continue;
    out["advisory:"+a.incident_id]=issue("warning",
     a.title+" - potential hosting disruption; production impact not confirmed.");
   }
   return out;
  }
  function issuesFor(key){
   if(key==="github")return githubIssues(githubData,state.settings,state.server_time);
   const external=providerModel.issues(key,providerData[key],state.server_time);
   if(key==="supabase"){
    const {measurement,...other}=external;
    return {...supabaseIssues(state),...other,...(measurement?{service:measurement}:{})};
   }
   return key==="cloudflare"?{...external,...advisoryProblems()}:external;
  }
  function githubLevel(){return state?issueLevel(issuesFor("github")):"unknown";}
  function overallLevel(){return Object.keys(providerNames).filter(k=>k!=="overview").reduce((l,key)=>combinedSeverity(l,issueLevel(issuesFor(key))),"healthy");}
  function updateCombinedBadge(){
   const overall=overallLevel();
   for(const button of providerTabs.querySelectorAll("[data-health-provider]")){
    const key=button.dataset.healthProvider,level=key==="overview"?overall:issueLevel(issuesFor(key));
    markTrail(button,trailTitle[level]?issue(level,trailTitle[level]+" — review "+providerNames[key]+"."):null);
   }
   setBadge(overall);
  }
  function clearGithubCache(){githubData=null;providerData={};githubAt=0;githubScope=null;clearSnooze();}
  function githubCard(title,value,detail,problem){
   const c=node("section","health-card health-github-card"),heading=node("h3","",title);
   markTrail(heading,problem);
   c.append(heading,node("strong","health-value",value),node("p","health-meta",detail));
   if(problem)c.append(node("p","health-trail-detail",problem.detail));
   return c;
  }
  function paintGithub(){
   if(!opened||!state)return;
   const r=githubData?.sample??null,level=githubLevel(),cards=el("health-github-cards"),alert=el("health-github-alert");
   const issues=githubIssues(githubData,state.settings,state.server_time);
   el("health-github-measured-at").textContent=measuredAt(r);
   markTrail(el("health-github-measured-at"),issues.measurement);
   if(issues.measurement)el("health-github-measured-at").prepend(panel.ownerDocument.createTextNode(issues.measurement.detail+" "));
   alert.dataset.level=level;alert.hidden=level==="healthy";
   alert.textContent=issues.measurement?.detail??(level==="healthy"?"":"Review the marked GitHub repository, workflow or service readings.");
   const size=(v)=>fmt(v??null);
   const limit=1e9;
   const sizeDetail=(v)=>v===null||v===undefined?"No verified size":(100*v/limit).toFixed(1)+"% of 1 GB reference";
   const repoBytes=r?.repository_kb==null?null:r.repository_kb*1024;
   const counts=r?.workflow_counts;
   cards.replaceChildren(
    githubCard("Repository storage",size(repoBytes),sizeDetail(repoBytes)+" · GitHub reported repository size, approximate",issues.repository),
    githubCard("Latest guarded release workflow",r?.release_scope?r.latest_publish_workflow??"Unavailable":"Unavailable",r?.release_scope&&r.latest_publish_workflow_at?new Date(r.latest_publish_workflow_at).toLocaleString()+" · main branch Cloudflare publish workflow":"New production collector required",issues.workflow),
    githubCard("Repository visibility",r?.repository_private===true?"Private":r?.repository_private===false?"Public":"Unavailable","Repository visibility is informational; private cutover still requires release and security approval."),
    githubCard("Main branch protection",r?.branch_protected===true?"Protected":r?.branch_protected===false?"Not protected":"Unavailable","Reported by GitHub; this is not a complete security audit.",issues.protection),
    githubCard("Open Dependabot alerts",r?.security_alerts??"Not verified","Optional aggregate; availability depends on GitHub plan and token permissions.",issues.security),
    githubCard("GitHub Actions",counts?counts.successful+" passed":"Unavailable",counts?counts.failed+" failed · "+counts.pending+" pending · "+counts.other+" other, latest up to 100 main-branch runs":"Recent run counts unavailable",issues.actions),
    githubCard("Artifact storage",size(r?.artifact_bytes),"Unexpired artifacts, complete first page only; not billed storage"),
    githubCard("Cache storage",size(r?.cache_bytes),"Active repository cache usage, not account billing totals"),
    githubCard("GitHub service status",r?.github_status==="none"?"Operational":r?.github_status??"Unavailable","Provider-reported overall status at measurement time",issues.service)
   );
   drawGithubHistory();
  }
  function externalCard(title,value,detail,problem){return githubCard(title,String(value??"Unavailable"),detail,problem);}
  const localDateTime=v=>{const d=new Date(v);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);};
  const displayTime=v=>new Date(v).toLocaleString(undefined,{dateStyle:"medium",timeStyle:"short"});
  async function changeAdvisory(a,action,record,minutes,until){
   const scope=getScope();
   if(!scope||!state||saving||loading||!currentSnoozeData())return;
   if(action==="snooze"&&(!snoozeModel.eligible(a)||activeAdvisorySnooze(a)))return;
   if(action==="unsnooze"&&(!record||activeAdvisorySnooze(a)?.snoozed_at!==record.snoozed_at))return;
   const id=++sequence,valid=()=>id===sequence&&same(scope,getScope());
   saving=true;el("health-refresh").disabled=true;syncForm();
   snoozeMessage=action==="snooze"?"Saving troop-wide snooze…":"Removing troop-wide snooze…";
   paintAdvisories();
   try{
    const result=await client.rpc("save_toolbox_health_advisory_snooze",{
     p_unit_id:scope.unit,p_provider:a.provider,p_incident_id:a.incident_id,p_episode_id:a.episode_id,
     p_action:action,p_duration_minutes:minutes,p_custom_until:until,p_expected_snoozed_at:record?.snoozed_at??null
    });
    if(!valid())return;
    if(result.error||result.data?.saved!==true)throw Error("Save not verified");
    snoozeMessage=action==="snooze"?"Troop-wide snooze saved.":"Troop-wide snooze removed.";
   }catch{
    if(valid())snoozeMessage="Change could not be verified. Review the refreshed advisory before retrying.";
   }finally{
    if(valid()){
     saving=false;clearSnooze();githubAt=0;updateCombinedBadge();paintExternal();paintOverview();
     await refresh(true);
    }
   }
  }
  function paintAdvisories(){
   if(!opened||!state)return;
   const list=el("health-advisory-list"),history=el("health-advisory-history"),read=currentSnoozeData();
   const rows=advisoryRows(),problems=advisoryProblems();
   list.replaceChildren();history.replaceChildren();
   el("health-advisory-status").textContent=snoozeMessage||(!read?"Shared snooze state unavailable. No advisory is suppressed.":"");
   if(!rows.length)list.append(node("p","health-meta",Array.isArray(providerData.cloudflare?.advisories)?"No active Cloudflare advisories in the latest collection.":"Individual incident details are not available. No advisory is suppressed."));
   for(const a of rows){
    const record=activeAdvisorySnooze(a),c=node("section","health-card health-advisory-card"),heading=node("h3","",a.title);
    c.dataset.advisoryId=a.incident_id;markTrail(heading,problems["advisory:"+a.incident_id]);
    c.append(heading,node("p","health-meta",(a.current?"Provider-reported ":"Last recorded ")+a.impact+" · "+(a.affects_monitored_service===false?"Unrelated to monitored hosting":a.affects_monitored_service===true?"Affects monitored hosting":"Component relevance unverified")+" · Updated "+displayTime(a.updated_at)));
    if(record){
     c.append(node("p","health-advisory-snoozed","Snoozed for the troop by "+record.snoozed_by_label+" until "+displayTime(record.expires_at)+". Monitoring continues."));
     const undo=node("button","secondary","Unsnooze");undo.type="button";undo.disabled=saving;
     undo.addEventListener("click",()=>void changeAdvisory(a,"unsnooze",record,null,null));c.append(undo);
    }else if(read&&snoozeModel.eligible(a)){
     const form=node("form","health-advisory-controls"),label=node("label","","Snooze duration"),select=node("select");
     for(const [value,text] of [["60","1 hour"],["1440","24 hours"],["10080","7 days"],["43200","30 days"],["custom","Custom expiration"]]){
      const option=node("option","",text);option.value=value;select.append(option);
     }
     label.append(select);
     const customLabel=node("label","","Custom expiration (local time)"),custom=node("input");custom.type="datetime-local";
     customLabel.append(custom);customLabel.hidden=true;
     const now=Date.parse(currentServerTime());
     custom.min=localDateTime(now+60000);custom.max=localDateTime(now+snoozeModel.maxDuration);
     const submit=node("button","secondary","Snooze for troop");submit.type="submit";
     const validate=()=>{customLabel.hidden=select.value!=="custom";custom.required=!customLabel.hidden;
      const t=Date.parse(custom.value),time=Date.parse(currentServerTime());
      submit.disabled=saving||(!customLabel.hidden&&(!Number.isFinite(t)||t<=time||t>time+snoozeModel.maxDuration));};
     select.disabled=custom.disabled=saving;select.addEventListener("change",validate);custom.addEventListener("input",validate);validate();
     form.addEventListener("submit",e=>{e.preventDefault();validate();if(submit.disabled)return;
      const isCustom=select.value==="custom";void changeAdvisory(a,"snooze",null,isCustom?null:Number(select.value),isCustom?new Date(custom.value).toISOString():null);});
     form.append(label,customLabel,submit);c.append(form);
    }else if(a.impact!=="none")c.append(node("p","health-meta",!a.current?"The reading is stale.":!read?"Shared snooze state could not be verified.":"Snoozing is not available for this incident or current hosting conditions."));
    list.append(c);
   }
   const items=read?.history??[];
   if(!items.length)history.append(node("p","health-meta",read?"No snooze activity recorded.":"Snooze history could not be verified."));
   for(const h of items){
    const action=({ "system_health.advisory_snoozed":"Snoozed","system_health.advisory_unsnoozed":"Unsnoozed","system_health.advisory_invalidated":"Automatically invalidated"})[h.action];
    const row=node("li","",action+" — "+h.title+" · "+h.actor_label+" · "+displayTime(h.occurred_at)+(h.action==="system_health.advisory_snoozed"?" · Until "+displayTime(h.expires_at):""));
    history.append(row);
   }
  }
  function paintExternal(){
   const present=v=>v===null||v===undefined?"Unavailable":String(v);
   const yesNo=(v,yes,no)=>v===true?yes:v===false?no:"Unavailable";
   for(const key of ["cloudflare","brevo"]){
    const r=providerData[key],problems=issuesFor(key),level=issueLevel(problems);
    const measured=el("health-"+key+"-measured-at"),alert=el("health-"+key+"-alert"),cards=el("health-"+key+"-cards");
    measured.textContent=measuredAt(r);markTrail(measured,problems.measurement);
    alert.hidden=level==="healthy";alert.dataset.level=level;
    alert.textContent=problems.measurement?.detail??(key==="brevo"&&r?.api_error&&problems.service?problems.service.detail:level==="healthy"?"":"Follow the marked readings below.");
    if(key==="cloudflare"){
     const direct=[problems.website,problems.dns,problems.tls].filter(Boolean);
     const failed=direct.filter(p=>p.level==="critical"||p.level==="warning");
     const verified=!problems.measurement&&r?.http_status===200&&r?.dns_ok===true&&r?.tls_ok===true;
     const potential=problems.service?.level==="warning"||Object.keys(problems).some(k=>k.startsWith("advisory:"));
     const hostingLabel=failed.length?"Production check failed":verified?"Production checks passed":"Production health unverified";
     const hostingDetail=(failed.length?failed.map(p=>p.detail).join(" "):verified?"HTTP, DNS and TLS passed at last measurement.":"Review the direct checks below.")+(potential?" Potential provider disruption; see advisories.":"");
     const hostingProblem=failed.sort((a,b)=>severityRank[b.level]-severityRank[a.level])[0]||problems.measurement||(!verified?issue("unknown","Production health could not be verified."):potential?issue("warning","Potential provider disruption."):problems.service);
     cards.replaceChildren(
      externalCard("Cloudflare hosting status",hostingLabel,hostingDetail,hostingProblem),
     externalCard("Production website",r?.http_status==null?"Unavailable":"HTTP "+r.http_status,"https://troop120b.org/ · sampled public HTTPS check, not continuous uptime",problems.website),
     externalCard("DNS resolution",yesNo(r?.dns_ok,"Resolved","Not resolved"),"Public DNS resolution for troop120b.org",problems.dns),
     externalCard("HTTPS / TLS",yesNo(r?.tls_ok,"Verified","Failed"),"HTTPS request uses normal certificate validation.",problems.tls),
     externalCard("Pages custom domain",yesNo(r?.domain_configured,"Configured","Not configured"),"Cloudflare Pages project must list the production hostname.",problems.domain),
     externalCard("Production deployment",r?.deploy_status??"Unavailable",r?.last_deployed_at?"Last deployment: "+new Date(r.last_deployed_at).toLocaleString():"No verified canonical deployment",problems.deployment),
     externalCard("Deployment synchronization",r?.deploy_sync==="in_sync"?"In sync":r?.deploy_sync==="out_of_sync"?"Out of sync":"Unavailable","Compares canonical deployment and main website source trees.",problems.sync),
     externalCard("Zone traffic / errors",r?.requests==null?"Not verified":present(r.requests)+" requests",r?.errors==null?"Optional zone Analytics Read access required; no unavailable counts are treated as zero.":present(r.errors)+" estimated 5xx responses over the last 24 hours",problems.traffic)
     );
    }
    else{
     const used=r?.plan==="free"&&r.remaining!=null?300-r.remaining:null;
     cards.replaceChildren(
      externalCard("Daily email usage",used==null?"Unavailable":used+" / 300","Provider-reported shared Free plan allowance at collection time, including marketing and transactional sends.",problems.quota),
      externalCard("Remaining email allowance",r?.plan==="free"?present(r.remaining):"Not verified","Warning at 225 used; critical at 270; limit at 300. No automatic upgrade.",problems.quota),
      externalCard("Transactional delivery",r?.delivered==null?"Unavailable":present(r.delivered)+" delivered",r?.requests==null?"No verified report":present(r.requests)+" requests in the daily report; requests and delivery events need not match within the report window.",problems.delivery),
      externalCard("Bounced emails",r?.hard_bounces==null||r?.soft_bounces==null?"Unavailable":present(r.hard_bounces+r.soft_bounces),present(r?.hard_bounces)+" hard · "+present(r?.soft_bounces)+" soft bounces in the daily report",problems.bounces),
      externalCard("Blocked emails",present(r?.blocked),"Transactional blocks in the daily aggregate report at collection time.",problems.blocked),
      externalCard("Brevo account / transactional service",r?.api_ok===true?yesNo(r.relay_enabled,"API reachable · enabled","Disabled"):"Unavailable","Account API and SMTP enablement, not proof of end-to-end inbox delivery or provider-wide incident status.",problems.service)
     );
    }
   }
   paintAdvisories();
  }
  function paintOverview(){
   const out=el("health-overview-cards"),overall=overallLevel();
   el("health-overview-summary").textContent=overall==="healthy"?"No flagged issues in the monitored readings.":overall==="unknown"?"Some monitoring readings need verification.":overall==="critical"?"Critical readings need attention.":"Warnings need attention.";
   out.replaceChildren(...["supabase","github","cloudflare","brevo"].map(key=>{
    const problems=issuesFor(key),level=issueLevel(problems),first=Object.values(problems).sort((a,b)=>severityRank[b.level]-severityRank[a.level])[0];
    const card=externalCard(providerNames[key],level==="healthy"?"No flagged issues":trailTitle[level],first?"Review this provider for details.":({supabase:"Database and storage capacity",github:"Source code, repository protection and releases",cloudflare:"Production hosting, DNS and HTTPS",brevo:"Email allowance and delivery"})[key],first);
    const open=node("button","secondary","Open "+providerNames[key]);open.type="button";open.addEventListener("click",()=>{
     providerTabs.querySelector('[data-health-provider="'+key+'"]').click();
    });card.append(open);return card;
   }));
  }
  function drawGithubHistory(){
   const out=el("health-github-chart"),growth=el("health-github-growth"),count=el("health-github-count");out.replaceChildren();
   const end=Date.parse(state.server_time.slice(0,10)),start=end-(githubDays-1)*86400000;
   const rows=(githubData?.history??[]).filter(r=>Date.parse(r.day)>=start&&Date.parse(r.day)<=end);
   count.textContent=rows.length+" daily reading"+(rows.length===1?"":"s");
   const series=[["repository_kb","health-db-line",1024],["pages_source_bytes","health-files-line",1],["artifact_bytes","health-artifact-line",1],["cache_bytes","health-cache-line",1]];
   const values=rows.flatMap(r=>series.map(([k,,scale])=>r[k]===null?null:r[k]*scale)).filter(v=>v!==null);
   if(!values.length){out.append(node("p","health-empty","No recorded sizes in this period yet."));growth.textContent="History begins with the first real measurement.";return;}
   const chart=svgNode("svg",{viewBox:"0 0 640 210",role:"img","aria-label":"Daily GitHub repository, legacy Pages source, artifact and cache sizes"});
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
   el("health-measured-at").textContent=measuredAt(s);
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
   const service=providerData.supabase,serviceProblem=issuesFor("supabase").service;
   el("health-supabase-service").replaceChildren(externalCard("Project database connectivity",service?.database_ok===true?"Verified at collection":service?.database_ok===false?"Connection failed":"Not yet verified",measuredAt(service)+" · successful capacity RPC also verifies current database access.",serviceProblem));
   if(!dirty||!d.can_edit)resetDraft();else syncForm();paintGithub();paintExternal();paintOverview();
  }
  function clearView(){state=null;clearSnooze();snoozeMessage="";showProvider();
   for(const id of ["health-overview-cards","health-cloudflare-cards","health-brevo-cards","health-supabase-service","health-advisory-list","health-advisory-history"])el(id).replaceChildren();
   for(const id of ["health-overview-summary","health-cloudflare-alert","health-brevo-alert","health-cloudflare-measured-at","health-brevo-measured-at","health-advisory-status"])el(id).textContent="";
   for(const id of ["health-measured-at","health-github-measured-at","health-cloudflare-measured-at","health-brevo-measured-at","health-status"])markTrail(el(id),null);el("health-capacity-cards").replaceChildren();el("health-breakdown").replaceChildren();el("health-history-chart").replaceChildren();el("health-growth").textContent="";el("health-threshold-summary").textContent="";el("health-measured-at").textContent="";el("health-alert").hidden=true;el("health-github-cards").replaceChildren();el("health-github-chart").replaceChildren();el("health-github-count").textContent="";el("health-github-growth").textContent="";el("health-github-measured-at").textContent="";resetDraft();}
  function stopPanelRefresh(){
   if(panelRefreshTimer!==null)root.clearTimeout(panelRefreshTimer);
   panelRefreshTimer=null;
  }
  function schedulePanelRefresh(scope,delay=panelRefreshDelay){
   stopPanelRefresh();
   if(!opened||!same(scope,getScope()))return;
   panelRefreshTimer=root.setTimeout(()=>{
    panelRefreshTimer=null;
    if(!opened||!same(scope,getScope())||panel.ownerDocument.hidden)return;
    if(loading||saving){schedulePanelRefresh(scope,5000);return;}
    // Recheck provider readings along with the shared state before it expires.
    githubAt=0;
    snoozeMessage="";
    void refresh();
   },delay);
  }
  async function refresh(force=false){
   const scope=getScope();if(!scope||saving||(!force&&loading))return false;
   const requested=opened?days:0,id=++sequence,valid=()=>id===sequence&&same(scope,getScope());
   stopPanelRefresh();
   loading=true;el("health-refresh").disabled=true;syncForm();
   if(opened){markTrail(status,null);status.textContent="Loading System Health…";}
   try{
    const {data,error}=await client.rpc("get_toolbox_system_health",{p_unit_id:scope.unit,p_days:requested});
    if(!valid())return false;
    if(error?.code==="42501"){clearGithubCache();clearView();setBadge(null);status.textContent="Administrator access required.";onDenied();return false;}
    const next=error?null:normalize(data);if(!next)throw Error("Capacity unavailable");
    if(!same(githubScope,scope)||Date.now()-githubAt>300000){
     let readings=null;
     try{
      const result=await client.rpc("get_toolbox_provider_health",{p_unit_id:scope.unit});
      if(!valid())return false;
      if(result.error?.code==="42501"){clearGithubCache();clearView();setBadge(null);status.textContent="Administrator access required.";onDenied();return false;}
      if(!result.error)readings=result.data;
     }catch{}
     if(!valid())return false;
     githubData=normalizeGithubHistory(readings?.github);
     providerData=Object.fromEntries(["cloudflare","brevo","supabase"].map(key=>[key,providerModel.normalize(key,readings?.[key])]));
     githubAt=Date.now();githubScope={...scope};
    }
    // Fetch the shared record on every authorized health refresh. A missing,
    // denied, or malformed snooze read never hides an independent alert.
    let read=null;
    try{
     const result=await client.rpc("get_toolbox_health_advisory_snoozes",{p_unit_id:scope.unit});
     if(!valid())return false;
     if(!result.error)read=snoozeModel.normalizeRead(result.data,scope.unit);
    }catch{}
    if(!valid())return false;
    clearSnooze();
    if(read){snoozeData=read;snoozeAt=clock();snoozeScope={...scope};}
    state=next;stateAt=clock();markTrail(status,null);updateCombinedBadge();status.textContent="";paint();scheduleSnoozeExpiry();return true;
   }catch{
    if(valid()){clearGithubCache();clearView();setBadge("unknown");status.textContent="Supabase capacity readings unavailable. Refresh to retry.";
     markTrail(status,issue("unknown","Supabase monitoring request failed. Refresh to retry."));}
    return false;
   }finally{if(valid()){loading=false;el("health-refresh").disabled=false;syncForm();schedulePanelRefresh(scope);}}
  }
  function reset(){
   stopPanelRefresh();
   sequence++;if(timer!==null)root.clearInterval(timer);timer=null;loading=saving=opened=false;days=30;githubDays=30;provider="overview";clearGithubCache();clearView();status.textContent="";setBadge(null);
   el("health-refresh").disabled=false;
   for(const b of panel.querySelectorAll("[data-health-days]"))b.setAttribute("aria-pressed",String(b.dataset.healthDays==="30"));
   for(const b of panel.querySelectorAll("[data-github-days]"))b.setAttribute("aria-pressed",String(b.dataset.githubDays==="30"));
  }
  function start(){if(!getScope())return;void refresh(true);if(timer===null)timer=root.setInterval(()=>{if(!opened&&!panel.ownerDocument.hidden&&getScope())void refresh();},300000);}
  function open(){opened=true;if(saving)return Promise.resolve(false);return refresh(true);}
  function close(){if(!opened)return;opened=false;stopPanelRefresh();sequence++;loading=false;clearView();void refresh();}
  function canLeave(id){return id==="system-health-panel"||!saving&&(!dirty||root.confirm("Discard unsaved capacity thresholds?"));}
  panel.ownerDocument.addEventListener("visibilitychange",()=>{if(!panel.ownerDocument.hidden&&getScope()){if(opened)githubAt=0;void refresh();}});
  el("health-refresh").addEventListener("click",()=>{if(dirty&&!root.confirm("Discard unsaved thresholds and refresh?"))return;resetDraft();snoozeMessage="";clearGithubCache();void refresh(true);});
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
