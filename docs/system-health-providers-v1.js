"use strict";
// Only fixed aggregate fields cross the provider boundary; no raw API responses.
(function(root){
 const names={github:"GitHub",cloudflare:"Cloudflare",brevo:"Brevo",supabase:"Supabase"};
 const levels=["none","minor","major","critical","maintenance"];
 const status=v=>v===null||levels.includes(v);
 const int=v=>v===null||Number.isSafeInteger(v)&&v>=0;
 const bool=v=>v===null||typeof v==="boolean";
 const http=v=>v===null||Number.isInteger(v)&&v>=100&&v<=599;
 const time=v=>v===null||typeof v==="string"&&Number.isFinite(Date.parse(v));
 const oneOf=(...values)=>v=>v===null||values.includes(v);
 const componentStatus=oneOf("operational","degraded_performance","partial_outage","major_outage","under_maintenance");
 const componentLabels={operational:"Operational",degraded_performance:"Degraded performance",partial_outage:"Partial outage",major_outage:"Major outage",under_maintenance:"Under maintenance"};
 const componentLabel=v=>componentLabels[v]??"Unavailable";
 function hostingStatus(r){
  const values=[r?.pages_status,r?.cdn_status];
  for(const status of ["major_outage","partial_outage","degraded_performance","under_maintenance"])if(values.includes(status))return status;
  return values.every(v=>v==="operational")?"operational":null;
 }
 const brevoError=oneOf("missing_key","unauthorized","forbidden","rate_limited","http_error","invalid_response","unreachable");
 const shapes={
  cloudflare:{http_status:http,dns_ok:bool,tls_ok:bool,domain_configured:bool,deploy_status:oneOf("success","failure","active","idle","canceled","cancelled","skipped"),deploy_sync:oneOf("in_sync","out_of_sync"),last_deployed_at:time,requests:int,errors:int,service_status:status},
  brevo:{plan:oneOf("free","other"),remaining:int,requests:int,delivered:int,hard_bounces:int,soft_bounces:int,blocked:int,relay_enabled:bool,api_ok:bool},
  supabase:{database_ok:bool}
 };
 // Optional bounded public incident details. Bad advisory data cannot erase
 // independent DNS, deployment, service, or other health measurements.
 function normalizeAdvisories(rows){
  if(rows===null||rows===undefined)return null;
  if(!Array.isArray(rows)||rows.length>30)return null;
  const seen=new Set(),out=[];
  for(const r of rows){
   if(!r||typeof r.incident_id!=="string"||!/^[a-z0-9]{12}$/.test(r.incident_id)||seen.has(r.incident_id)||
    !levels.includes(r.impact)||!bool(r.affects_monitored_service)||
    typeof r.title!=="string"||r.title.length<1||r.title.length>160||/[\u0000-\u001f\u007f-\u009f<>]/.test(r.title)||
    typeof r.updated_at!=="string"||!time(r.updated_at)||new Date(r.updated_at).toISOString()!==r.updated_at||
    r.episode_id!==r.incident_id+":"+r.updated_at)return null;
   seen.add(r.incident_id);
   out.push({incident_id:r.incident_id,episode_id:r.episode_id,impact:r.impact,affects_monitored_service:r.affects_monitored_service,title:r.title,updated_at:r.updated_at});
  }
  return out;
 }
 function normalize(provider,r){
  const shape=shapes[provider];
  if(!shape||!r||typeof r.day!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(r.day)||!r.measured_at||!time(r.measured_at)||new Date(r.measured_at).toISOString().slice(0,10)!==r.day)return null;
  const out={day:r.day,measured_at:new Date(r.measured_at).toISOString()};
  for(const [k,valid] of Object.entries(shape)){
   if(!valid(r[k]))return null;
   out[k]=r[k];
  }
  // Previously stored snapshots may omit these optional diagnostic fields.
  if(provider==="brevo"){
   for(const k of ["api_error","report_error"]){
    const value=r[k]??null;if(!brevoError(value))return null;out[k]=value;
   }
  }
  if(provider==="brevo"&&out.plan==="free"&&out.remaining!==null&&out.remaining>300)out.remaining=null;
  if(provider==="cloudflare"){
   for(const k of ["pages_status","cdn_status"]){
    const value=r[k]??null;if(!componentStatus(value))return null;out[k]=value;
   }
   out.advisories=normalizeAdvisories(r.advisories);
  }
  if(provider==="cloudflare"&&out.requests!==null&&out.errors!==null&&out.errors>out.requests){out.requests=null;out.errors=null;}
  return out;
 }
 const problem=(level,detail)=>({level,detail});
 function freshness(r,now,provider){
  if(!r)return problem("unknown",names[provider]+" monitoring has no verified reading.");
  const age=Date.parse(now)-Date.parse(r.measured_at);
  if(!Number.isFinite(age)||age< -300000)return problem("unknown",names[provider]+" measurement timestamp is invalid.");
  if(age>(provider==="brevo"?12:36)*3600000)return problem("unknown","Daily "+names[provider]+" health measurement overdue.");
  return null;
 }
 const brevoDiagnostic=(error,endpoint)=>{
  switch(error){
   case "missing_key":return "Brevo monitoring key is not configured. Add BREVO_HEALTH_API_KEY in GitHub Actions repository secrets.";
   case "unauthorized":return "Brevo "+endpoint+" API rejected the credential (HTTP 401). Verify the API key is active and authorized.";
   case "forbidden":return "Brevo "+endpoint+" API denied access (HTTP 403). Check restricted read permissions and authorized IP policy.";
   case "rate_limited":return "Brevo "+endpoint+" API rate limit reached; wait for the next collection.";
   case "invalid_response":return "Brevo "+endpoint+" API returned an unexpected response.";
   case "unreachable":return "Brevo "+endpoint+" API could not be reached.";
   case "http_error":return "Brevo "+endpoint+" API returned an HTTP error.";
   default:return null;
  }
 };
 function issues(provider,r,now){
  const fresh=freshness(r,now,provider);
  if(fresh)return {measurement:fresh};
  const out={};
  const add=(key,level,detail)=>out[key]=problem(level,detail);
  const check=(key,value,label)=>{if(value===null)add(key,"unknown",label+" could not be verified.");else if(!value)add(key,"warning",label+" check failed.");};
  if(provider==="cloudflare"){
   if(r.http_status===null)add("website","unknown","Production HTTP check unavailable; review DNS and TLS.");
   else if(r.http_status!==200)add("website",r.http_status>=500?"critical":"warning","Production returned HTTP "+r.http_status+".");
   check("dns",r.dns_ok,"Production DNS");
   check("tls",r.tls_ok,"Production HTTPS/TLS");
   check("domain",r.domain_configured,"Pages custom domain");
   if(r.deploy_status===null)add("deployment","unknown","Production deployment could not be verified.");
   else if(r.deploy_status!=="success")add("deployment","warning","Production deployment status: "+r.deploy_status+".");
   if(r.deploy_sync===null)add("sync","unknown","Production release synchronization could not be verified.");
   else if(r.deploy_sync==="out_of_sync")add("sync","warning","Cloudflare production is not on the current approved website content.");
   // Provider-wide incidents are context, not evidence that our hosting is degraded.
   // Direct website, DNS, TLS and release checks above still flag actual site issues.
   const hosting=hostingStatus(r);
   if(hosting===null)add("service","unknown","Cloudflare Pages or CDN/Cache component status could not be verified.");
   else if(hosting!=="operational")add("service",hosting==="major_outage"?"critical":"warning","Cloudflare hosting: Pages "+componentLabel(r.pages_status)+"; CDN/Cache "+componentLabel(r.cdn_status)+".");
   // No unsupported analytics data is converted to zero or used to infer an outage.
   if(r.errors!==null&&r.requests!==null&&r.requests>=20&&r.errors/r.requests>=0.05)add("traffic","warning","At least 5% of sampled requests returned 5xx errors in the last 24 hours.");
  }else if(provider==="brevo"){
   if(r.api_ok!==true)add("service","unknown",brevoDiagnostic(r.api_error,"account")||"Brevo account API could not be verified; check the collector credentials or provider status.");
   if(r.relay_enabled===false)add("service","critical","Brevo reports transactional email disabled.");
   else if(r.relay_enabled===null&&r.api_ok===true)add("service","unknown","Transactional relay enablement could not be verified.");
   if(r.plan==="free"){
    if(r.remaining===null)add("quota","unknown","Daily email allowance could not be verified.");
    else if(r.remaining<=30)add("quota","critical",r.remaining===0?"Daily email limit reached.":"At least 90% of the daily email allowance has been used.");
    else if(r.remaining<=75)add("quota","warning","At least 75% of the daily email allowance has been used.");
   }else if(r.plan===null)add("quota","unknown",brevoDiagnostic(r.api_error,"account")||"Brevo plan and allowance could not be verified.");
   else add("quota","warning","Brevo is not reporting the expected Free email plan; verify billing.");
   if(r.requests===null||r.delivered===null)add("delivery","unknown",brevoDiagnostic(r.report_error,"transactional email")||"Today's transactional delivery statistics could not be verified.");
   if((r.hard_bounces??0)>0||(r.soft_bounces??0)>0)add("bounces","warning","Brevo reported bounced transactional emails in the daily report.");
   else if(r.hard_bounces===null||r.soft_bounces===null)add("bounces","unknown",brevoDiagnostic(r.report_error,"transactional email")||"Daily bounce counts could not be verified.");
   if((r.blocked??0)>0)add("blocked","warning","Brevo reported blocked transactional emails in the daily report.");
   else if(r.blocked===null)add("blocked","unknown",brevoDiagnostic(r.report_error,"transactional email")||"Daily blocked email count could not be verified.");
  }else if(provider==="supabase")check("service",r.database_ok,"Project database connectivity");
  return out;
 }
 const api={names,normalize,freshness,issues,hostingStatus,componentLabel,normalizeAdvisories};
 if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.BasecampProviderHealth=api;
})(typeof window!=="undefined"?window:globalThis);
