"use strict";
// Public catalog selection and report-only fallback. Never substitute a different year.
window.BasecampMeritBadgeEditions=(()=>{
 const yearOf=s=>Number(String(s||"").match(/^[0-9]{4}/)?.[0]);
 const deadlines={"citizenship-in-society":{lastCompletion:"2026-12-31",source:"https://www.scouting.org/program-updates/citizenship-in-society-merit-badge-discontinuance/"}};
 const deadline=id=>deadlines[id]||null;
 const expired=(id,today=new Date().toISOString().slice(0,10))=>!!deadline(id)&&today>deadline(id).lastCompletion;
 const reportYear=badge=>badge?.remainingReports?.length===1?badge.remainingReports[0].year:null;
 const isReportOnly=edition=>/-report-codes-[0-9]{4}$/.test(edition||"");
 function select(current,history,badge,canonicalKey,key){
  if(expired(canonicalKey))return null;
  const reports=badge?.remainingReports||[];
  const latest=(current||[]).filter(b=>key(b.id)===canonicalKey);
  if(!reports.length)return latest.length===1?latest[0]:null;
  if(reports.length!==1)return null;
  const year=reportYear(badge);
  const matches=[...latest,...(history||[]).filter(b=>key(b.id)===canonicalKey)].filter(b=>yearOf(b.effective_from)===year);
  const unique=new Map(matches.map(b=>[b.edition,b]));
  return unique.size===1?[...unique.values()][0]:null;
 }
 // Use only explicitly recognizable outstanding codes. Keep the full raw
 // choice group visible in the Scoutbook summary; do not fabricate its wording.
 function reportOnly(badge,id,sourceUrl){
  if(expired(id))return null;
  const reports=badge?.remainingReports||[];
  if(reports.length!==1||reports[0].stale||!Number.isInteger(reports[0].year)||reports[0].year<1911||reports[0].year>2099||!reports[0].remaining.trim())return null;
  if(!/^[a-z0-9][a-z0-9-]{0,99}$/.test(id))return null;
  const syntax=/^[1-9][0-9]{0,2}[a-z]*(?:\([1-9][0-9]{0,2}\)[a-z]*)*\*?$/i;
  const reqs=new Map();
  let group=false;
  for(const part of reports[0].remaining.split(",")){
   let code=part.trim().toLowerCase();
   if(!code)continue;
   const start=code.match(/^\(\s*\d+\s+of\s+/i);
   if(start){group=true;code=code.slice(start[0].length).trim();}
   if(group&&code.endsWith(")")&&!syntax.test(code)){code=code.slice(0,-1).trim();group=false;}
   if(!syntax.test(code))continue;
   code=code.replace(/\*$/,"");
   // Deterministic IDs: tag letters and parentheses separately so 4b and
   // 4(2) do not collide and subsequent exports keep the same note identity.
   const root=code.match(/^\d+/)[0],segments=[root];let depth=0;
   for(const m of code.slice(root.length).matchAll(/([a-z])|\((\d+)\)/g)){
    if(m[1])segments.push("1",String(m[1].charCodeAt(0)-96));else segments.push("2",m[2]);
    depth++;
   }
   const reqId=segments.join(".");
   if(segments.length>16||reqId.length>80||code.length>100)continue;
   reqs.set(reqId,{id:reqId,number:code,depth:Math.min(depth,15),hint:"Outstanding in Scoutbook. Confirm the "+reports[0].year+" edition wording with your counselor."});
  }
  if(!reqs.size||reqs.size>400)return null;
  return {id,title:badge.title,edition:id+"-report-codes-"+reports[0].year,effective_from:String(reports[0].year),source_url:sourceUrl,requirements:[...reqs.values()],report_only:true};
 }
 function unmatchedCodes(badge,definition,id){if(!definition||!Array.isArray(definition.requirements)||!badge||!id)return [];const reported=reportOnly(badge,id,definition.source_url);if(!reported)return [];const known=new Set(definition.requirements.map(q=>String(q.number).trim().toLowerCase()));return reported.requirements.map(q=>q.number).filter(code=>!known.has(code));}
 const approvedMaster=manifest=>manifest?.schema===1&&manifest.publication?.status==="approved"&&typeof manifest.publication.permission_reference==="string"&&!!manifest.publication.permission_reference.trim()&&manifest.editions&&typeof manifest.editions==="object"&&!Array.isArray(manifest.editions);
 // Text is supplemental: match the immutable edition, date, canonical ID and
 // printed number; never use a note-storage ID or infer wording from another year.
 function masterWording(definition,manifest){
  if(!approvedMaster(manifest)||!definition||definition.state==="review"||isReportOnly(definition.edition)||!Array.isArray(definition.requirements)||!definition.requirements.length||!Object.hasOwn(manifest.editions,definition.edition))return null;
  const entry=manifest.editions[definition.edition];
  if(entry?.effective_from!==definition.effective_from||!Array.isArray(entry.rows)||entry.rows.length!==definition.requirements.length)return null;
  const indexed=new Map();
  for(const row of entry.rows){
   if(typeof row?.id!=="string"||typeof row.number!=="string"||typeof row.description!=="string"||!row.description.trim()||indexed.has(row.id))return null;
   indexed.set(row.id,row);
  }
  const requirements=[];
  const seen=new Set();
  for(const q of definition.requirements){
   const row=indexed.get(q.id);
   if(!row||row.number!==q.number||seen.has(q.id))return null;
   seen.add(q.id);requirements.push({...q,description:row.description});
  }
  return {...definition,requirements,hasAuthorizedText:true};
 }
 // Unmatched supplied wording is a separate reference: never attach it as
 // an official edition, transfer completion credit, or remap saved note IDs.
 const nameKey=s=>String(s||"").toLowerCase().replace(/[^a-z0-9]/g,"");
 function providedReference(definition,manifest){
  if(!approvedMaster(manifest)||!Array.isArray(manifest.provided_badges)||!definition)return null;
  const keys=new Set([definition.badge_key,definition.id,definition.title].filter(Boolean).map(nameKey));
  const matches=manifest.provided_badges.filter(b=>b&&typeof b.body==="string"&&b.body.trim()&&(keys.has(nameKey(b.id))||keys.has(nameKey(b.title))));
  return matches.length===1?matches[0]:null;
 }
 function suppliedBrowse(manifest){
  if(!approvedMaster(manifest)||!Array.isArray(manifest.provided_badges))return null;
  return manifest.provided_badges.filter(b=>!expired(b.id)).map(b=>({id:b.id,title:b.title,provided_reference:b.body,requirements:[]}));
 }
 return {select,reportOnly,isReportOnly,reportYear,deadline,expired,unmatchedCodes,approvedMaster,masterWording,providedReference,suppliedBrowse};
})();
