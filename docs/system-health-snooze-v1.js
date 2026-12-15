// Pure presentation rules for authorized, server-validated unit snooze records.
// This module does not authorize writes, infer incident identity, or suppress actual health failures.
(function(root){
 "use strict";
 const providers=new Set(["github","cloudflare","supabase","brevo"]);
 const impacts=new Set(["minor","maintenance"]);
 const maxDuration=30*86400000;
 const id=v=>typeof v==="string"&&v.length>0&&v.length<=128&&/^[A-Za-z0-9_.:-]+$/.test(v);
 const instant=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(v)?Date.parse(v):NaN;
 const eligible=a=>!!a&&a.kind==="provider-advisory"&&providers.has(a.provider)&&id(a.incident_id)&&id(a.episode_id)&&impacts.has(a.impact)&&a.affects_monitored_service===false&&a.active===true&&a.fresh===true;
 function activeSnooze(advisory,records,unitId,serverTime){
  const now=instant(serverTime);
  if(!eligible(advisory)||!id(unitId)||!Number.isFinite(now)||!Array.isArray(records))return null;
  const matches=records.filter(r=>r&&r.unit_id===unitId&&r.provider===advisory.provider&&r.incident_id===advisory.incident_id&&r.episode_id===advisory.episode_id);
  // Duplicate records, invalid times, and unknown scope fail open to showing the advisory.
  if(matches.length!==1)return null;
  const r=matches[0],start=instant(r.snoozed_at),end=instant(r.expires_at);
  if(r.impact!==advisory.impact||r.revoked_at!==null||!id(r.snoozed_by)||!Number.isFinite(start)||!Number.isFinite(end)||start>now||end<=now||end-start>maxDuration)return null;
  return r;
 }
 const boundedText=(v,n)=>typeof v==="string"&&v.length>0&&v.length<=n;
 const auditActions=new Set(["system_health.advisory_snoozed","system_health.advisory_unsnoozed","system_health.advisory_invalidated"]);
 function normalizeRead(value,unit){
  const now=instant(value?.server_time);
  if(!id(unit)||value?.unit_id!==unit||!Number.isFinite(now)||!Array.isArray(value.records)||value.records.length>12||!Array.isArray(value.history)||value.history.length>25)return null;
  const seen=new Set();
  for(const r of value.records){
   if(!r||r.unit_id!==unit||!providers.has(r.provider)||!id(r.incident_id)||!id(r.episode_id)||!impacts.has(r.impact)||!id(r.snoozed_by)||!boundedText(r.snoozed_by_label,120)||!boundedText(r.title,160)||r.revoked_at!==null)return null;
   const key=r.provider+":"+r.incident_id+":"+r.episode_id,start=instant(r.snoozed_at),end=instant(r.expires_at);
   if(seen.has(key)||!Number.isFinite(start)||!Number.isFinite(end)||start>now||end<=now||end-start>maxDuration)return null;
   seen.add(key);
  }
  for(const h of value.history)if(!h||!id(h.id)||!auditActions.has(h.action)||!boundedText(h.actor_label,120)||!boundedText(h.title,160)||!Number.isFinite(instant(h.occurred_at))||!Number.isFinite(instant(h.expires_at)))return null;
  return {unit_id:unit,server_time:value.server_time,records:value.records,history:value.history};
 }
 function cloudflareEntries(reading,serverTime){
  if(!Array.isArray(reading?.advisories))return [];
  const now=instant(serverTime),age=now-instant(reading.measured_at);
  const current=Number.isFinite(age)&&age>=-300000&&age<=36*3600000;
  const hostingHealthy=reading.http_status===200&&reading.dns_ok===true&&reading.tls_ok===true&&reading.domain_configured===true&&reading.deploy_status==="success"&&reading.deploy_sync==="in_sync"&&reading.pages_status==="operational"&&reading.cdn_status==="operational"&&["minor","maintenance"].includes(reading.service_status);
  return reading.advisories.map(a=>({...a,kind:"provider-advisory",provider:"cloudflare",active:true,current,fresh:current&&age<=12*3600000&&hostingHealthy}));
 }
 const api={eligible,activeSnooze,maxDuration,normalizeRead,cloudflareEntries};
 if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.BasecampHealthSnooze=api;
})(typeof window!=="undefined"?window:globalThis);
