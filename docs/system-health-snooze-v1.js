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
 const api={eligible,activeSnooze,maxDuration};
 if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.BasecampHealthSnooze=api;
})(typeof window!=="undefined"?window:globalThis);
