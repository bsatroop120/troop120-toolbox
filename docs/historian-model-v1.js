"use strict";
// Shared pure Historian rules. All inputs must already be authorized for the unit.
// Server endpoints must enforce the same checks independently; no storage is performed here.
(function(root,factory){
 const api=factory();
 if(typeof module==="object"&&module.exports)module.exports=api;
 else root.BasecampHistorianModel=api;
})(typeof window==="object"?window:globalThis,function(){
 const text=v=>typeof v==="string"?v.trim():"";
 const date=v=>typeof v==="string"&&v?Date.parse(v):NaN;
 const lower=v=>text(v).normalize("NFKC").toLocaleLowerCase();
 const dateKey=(v,zone="America/New_York")=>{
  if(!Number.isFinite(date(v)))return "";
  if(/^\d{4}-\d{2}-\d{2}$/.test(v))return new Date(date(v)).toISOString().slice(0,10)===v?v:"";
  const parts=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(date(v))).map(p=>[p.type,p.value]));
  return parts.year+"-"+parts.month+"-"+parts.day;
 };
 function durationDays(start,end){const a=dateKey(start),b=dateKey(end);return a&&b&&b>=a?Math.round((Date.parse(b)-Date.parse(a))/86400000)+1:null;}
 function duration(start,end){
  const a=date(start),b=date(end);
  return Number.isFinite(a)&&Number.isFinite(b)&&b>=a?Math.round((b-a)/60000):null;
 }
 // Pass the existing RSVP key and Next Event cancellation predicate; never match by title.
 function eligibleCalendarEvents(events,records,{getKey,isCancelled,now=Date.now(),showOlder=false}={}){
  if(typeof getKey!=="function"||typeof isCancelled!=="function")throw Error("Calendar identity and cancellation rules required");
  const linked=new Set(records.map(r=>r.calendar_event_key).filter(Boolean));
  const seen=new Set(),all=[];
  for(const event of events){
   const k=getKey(event),start=date(event?.starts_at),end=date(event?.ends_at);
   if(!k||linked.has(k)||seen.has(k)||isCancelled(event)||!text(event?.title)||!Number.isFinite(start)||!Number.isFinite(end)||end<start||end>now)continue;
   seen.add(k);all.push(event);
  }
  all.sort((a,b)=>date(b.starts_at)-date(a.starts_at)||String(getKey(a)).localeCompare(String(getKey(b))));
  return {events:showOlder?all:all.slice(0,7),hasOlder:all.length>7};
 }
 // Snapshots come from the historical attendance record, never from the live unit roster.
 // The trusted attendance read supplies the member type when building this projection.
 function attendanceSnapshot(rows,previous=[]){
  const seen=new Set(),old=new Map(previous.map(r=>[r.member_id,r]));
  const attendees=[];
  for(const row of rows){
   if(!row||row.status!=="present")continue;
   const id=text(row.member_id),prior=old.get(id),name=text(row.display_name)||text(prior?.display_name),kind=row.member_type||prior?.member_type;
   if(!id||seen.has(id)||!name||!["adult","youth"].includes(kind))throw Error("Invalid or incomplete attendance snapshot");
   seen.add(id);attendees.push({member_id:id,display_name:name,member_type:kind});
  }
  const scouts=attendees.filter(r=>r.member_type==="youth").length,adults=attendees.length-scouts;
  return {attendees,scouts,adults,total:attendees.length};
 }
 function photoLink(value){
  try{
   const u=new URL(text(value));
   if(u.protocol!=="https:"||u.username||u.password||u.port||u.hash)return null;
   if(u.hostname==="photos.app.goo.gl"&&/^\/[A-Za-z0-9_-]+\/?$/.test(u.pathname))return u.href;
   if(u.hostname==="photos.google.com"&&/^\/(?:share|album)\/[A-Za-z0-9_-]+\/?$/.test(u.pathname))return u.href;
  }catch{}
  return null;
 }
 function publishErrors(record){
  const errors=[];
  if(!text(record.title))errors.push("Event name is required.");
  if(duration(record.starts_at,record.ends_at)===null)errors.push("Valid event dates are required.");
  if(!text(record.category))errors.push("Event category is required.");
  if(!(text(record.attendance_id)&&record.attendance_unavailable!==true)&&!(record.attendance_unavailable===true&&!text(record.attendance_id)))errors.push("Link attendance or mark Attendance Unavailable.");
  if((record.album_links||[]).some(link=>!photoLink(link)))errors.push("Use a valid Google Photos album link.");
  return errors;
 }
 function fileName(record,zone){
  const day=dateKey(record.starts_at,zone),title=text(record.title).replace(/[\u0000-\u001f\u007f]/g," ");
  if(!day||!title)throw Error("Valid event date and title required");
  return day+" - "+title;
 }
 // Narrative search uses text from authorized document reads, not a duplicate persisted narrative.
 function filterRecords(records,{search="",year="",tags=[],categories=[],status=""}={},zone){
  const terms=lower(search).split(/\s+/).filter(Boolean),tagKeys=tags.map(lower),categoryKeys=categories.map(lower);
  return records.filter(r=>{
   if(year&&dateKey(r.starts_at,zone).slice(0,4)!==String(year))return false;
   if(status&&r.status!==status)return false;
   if(categoryKeys.length&&!categoryKeys.includes(lower(r.category)))return false;
   if(tagKeys.length&&!tagKeys.every(t=>(r.tags||[]).map(lower).includes(t)))return false;
   const hay=lower([r.title,r.location,r.category,...(r.tags||[]),r.narrative_text,...(r.attendees||[]).map(a=>a.display_name)].filter(Boolean).join(" "));
   return terms.every(term=>hay.includes(term));
  }).sort((a,b)=>date(b.starts_at)-date(a.starts_at)||String(a.id).localeCompare(String(b.id)));
 }
 return Object.freeze({eligibleCalendarEvents,attendanceSnapshot,photoLink,publishErrors,fileName,filterRecords,duration,durationDays,dateKey});
});
