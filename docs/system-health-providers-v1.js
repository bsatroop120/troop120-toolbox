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
 const shapes={
  cloudflare:{http_status:http,dns_ok:bool,tls_ok:bool,domain_configured:bool,deploy_status:oneOf("success","failure","active","idle","canceled","cancelled","skipped"),deploy_sync:oneOf("in_sync","out_of_sync"),last_deployed_at:time,requests:int,errors:int,service_status:status},
  brevo:{plan:oneOf("free","other"),remaining:int,requests:int,delivered:int,hard_bounces:int,soft_bounces:int,blocked:int,relay_enabled:bool,api_ok:bool},
  supabase:{database_ok:bool}
 };
 function normalize(provider,r){
  const shape=shapes[provider];
  if(!shape||!r||typeof r.day!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(r.day)||!r.measured_at||!time(r.measured_at)||new Date(r.measured_at).toISOString().slice(0,10)!==r.day)return null;
  const out={day:r.day,measured_at:new Date(r.measured_at).toISOString()};
  for(const [k,valid] of Object.entries(shape)){
   if(!valid(r[k]))return null;
   out[k]=r[k];
  }
  if(provider==="brevo"&&out.plan==="free"&&out.remaining!==null&&out.remaining>300)out.remaining=null;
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
   if(r.service_status===null)add("service","unknown","Cloudflare service status unavailable.");
   else if(r.service_status!=="none")add("service",r.service_status==="critical"?"critical":"warning","Cloudflare service status: "+r.service_status+".");
   // No unsupported analytics data is converted to zero or used to infer an outage.
   if(r.errors!==null&&r.requests!==null&&r.requests>=20&&r.errors/r.requests>=0.05)add("traffic","warning","At least 5% of sampled requests returned 5xx errors in the last 24 hours.");
  }else if(provider==="brevo"){
   if(r.api_ok!==true)add("service","unknown","Brevo account API could not be verified; check the collector credentials or provider status.");
   if(r.relay_enabled===false)add("service","critical","Brevo reports transactional email disabled.");
   else if(r.relay_enabled===null&&r.api_ok===true)add("service","unknown","Transactional relay enablement could not be verified.");
   if(r.plan==="free"){
    if(r.remaining===null)add("quota","unknown","Daily email allowance could not be verified.");
    else if(r.remaining<=30)add("quota","critical",r.remaining===0?"Daily email limit reached.":"At least 90% of the daily email allowance has been used.");
    else if(r.remaining<=75)add("quota","warning","At least 75% of the daily email allowance has been used.");
   }else if(r.plan===null)add("quota","unknown","Brevo plan and allowance could not be verified.");
   else add("quota","warning","Brevo is not reporting the expected Free email plan; verify billing.");
   if(r.requests===null||r.delivered===null)add("delivery","unknown","Today's transactional delivery statistics could not be verified.");
   if((r.hard_bounces??0)>0||(r.soft_bounces??0)>0)add("bounces","warning","Brevo reported bounced transactional emails in the daily report.");
   else if(r.hard_bounces===null||r.soft_bounces===null)add("bounces","unknown","Daily bounce counts could not be verified.");
   if((r.blocked??0)>0)add("blocked","warning","Brevo reported blocked transactional emails in the daily report.");
   else if(r.blocked===null)add("blocked","unknown","Daily blocked email count could not be verified.");
  }else if(provider==="supabase")check("service",r.database_ok,"Project database connectivity");
  return out;
 }
 const api={names,normalize,freshness,issues};
 if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.BasecampProviderHealth=api;
})(typeof window!=="undefined"?window:globalThis);
