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
 function study(b,data){
  if(!b)return b;
  const entry=data?.editions?.[b.edition];
  if(!entry||entry.badge!==(b.badge_key||b.id)||entry.date!==b.effective_from||!Array.isArray(b.requirements))return b;
  return {...b,source_url:entry.url,requirements:b.requirements.map(q=>{
   const row=entry.rows[q.id];
   return row&&row[0]===q.number?{...q,description:row[1]}:q;
  })};
 }
 function official(b){
  const id=b.badge_key||b.id;
  return /^[a-z0-9-]+$/.test(id||"")?"https://www.scouting.org/merit-badges/"+id+"/":null;
 }
 return {select,reportOnly,isReportOnly,reportYear,deadline,expired,unmatchedCodes,study,official};
})();
