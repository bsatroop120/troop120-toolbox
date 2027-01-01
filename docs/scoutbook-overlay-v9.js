"use strict";
window.BasecampScoutbookOverlay=(()=>{
 const ranks=["Scout","Tenderfoot","Second Class","First Class","Star","Life","Eagle"];
 // These are the same individual requirement IDs shown in My Advancement.
 // The fixed denominator must not depend on which rows a Scoutbook export includes.
 const referenceRequirements={"Star":[["1","Active participation"],["2","Scout spirit"],["3","Merit badges"],["4","Service"],["5","Leadership"],["6a","Parent safety exercises"],["6b","Safety videos"],["7","Scoutmaster conference"],["8","Board of review"]],"Life":[["1","Active participation"],["2","Scout spirit"],["3","Merit badges"],["4","Service and conservation"],["5","Leadership"],["6","Teaching EDGE"],["7","Scoutmaster conference"],["8","Board of review"]],"Eagle":[["1","Active participation"],["2","Scout spirit and references"],["3","Merit badges"],["4","Leadership"],["5","Eagle service project"],["6","Scoutmaster conference"],["7","Board of review"]]};
 const aliases={"cit-in-comm":"citizenship-in-the-community","cit-in-nation":"citizenship-in-the-nation","cit-in-world":"citizenship-in-the-world","pers-fitness":"personal-fitness","personal-mgmt":"personal-management","emergency-prep":"emergency-preparedness","enviro-science":"environmental-science","amer-heritage":"american-heritage","digital-tech":"digital-technology","scout-heritage":"scouting-heritage","soil-and-water-con":"soil-and-water-conservation","wilderness-surv":"wilderness-survival"};
 const groups=[["first-aid"],["citizenship-in-the-community"],["citizenship-in-the-nation"],["citizenship-in-the-world"],["communication"],["cooking"],["personal-fitness"],["emergency-preparedness","lifesaving"],["environmental-science","sustainability"],["personal-management"],["swimming","hiking","cycling"],["camping"],["family-life"]];
 const key=s=>{const k=String(s||"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");return aliases[k]||k;};
 const title=k=>k.split("-").map(x=>["in","the","and","of"].includes(x)?x:x.charAt(0).toUpperCase()+x.slice(1)).join(" ");
 function date(s){
  const m=String(s||"").match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})( \*)?$/);if(!m)return null;
  const y=+m[3],mo=+m[1],d=+m[2],v=new Date(Date.UTC(y,mo-1,d));if(v.getUTCFullYear()!==y||v.getUTCMonth()!==mo-1||v.getUTCDate()!==d)return null;
  return {iso:v.toISOString().slice(0,10),label:mo+"/"+d+"/"+y,annotated:!!m[4]};
 }
 function model(raw){
  if(!raw||!Array.isArray(raw.rank_rows)||!Array.isArray(raw.badge_rows))return null;
  const rankData=new Map(ranks.map(r=>[r,{earned:null,rows:new Map()}]));
  for(const [r,id,label,value] of raw.rank_rows){const data=rankData.get(r);if(!data)continue;
   if(!id){data.earned=date(value);continue;}
   const completionDate=date(value),prior=data.rows.get(id);
   if(!prior||(!prior.date&&completionDate))data.rows.set(id,{id,label,date:completionDate});
  }
  const badges=new Map();
  for(const [name,value] of raw.badge_rows){
   const id=key(name);if(!id)continue;const earned=date(value),match=String(value).match(/^(\d{1,3})%$/);const pct=match&&+match[1]<=100?+match[1]:null;
   if(!earned&&pct===null)continue;
   const old=badges.get(id);
   if(earned){if(!old?.earned||earned.iso<old.earned.iso)badges.set(id,{id,title:title(id),earned,percent:100});}
   else if(!old?.earned&&(!old||pct>old.percent))badges.set(id,{id,title:title(id),earned:null,percent:pct});
  }
  // The separately published report supplies outstanding codes, not sign-off dates.
  if(Array.isArray(raw.mb_progress))for(const row of raw.mb_progress){
   if(!row||typeof row.badge_name!=="string"||!Number.isInteger(row.edition_year)||typeof row.remaining!=="string")continue;
   const id=key(row.badge_name);if(!id)continue;
   let b=badges.get(id);if(b?.earned)continue;
   if(!b){b={id,title:title(id),earned:null,percent:null};badges.set(id,b);}
   if(/^\d{4}-\d{2}-\d{2}$/.test(row.started_on||""))b.started=row.started_on;
   (b.remainingReports??=[]).push({year:row.edition_year,remaining:row.remaining,stale:raw.mb_current_report===false});
  }
  const earned=[...badges.values()].filter(b=>b.earned),required=groups.filter(g=>g.some(id=>badges.get(id)?.earned)).length;
  const highest=ranks.reduce((last,r,i)=>rankData.get(r).earned?i:last,-1),next=ranks[highest+1]||null;
  return {uploaded:raw.source_uploaded_at,mbUploaded:raw.mb_source_uploaded_at,rankData,badges,earned:earned.length,required,next,highest:highest<0?null:ranks[highest],reported:raw.current_rank,source:raw.generated||"Scoutbook export",stale:raw.current_report===false};
 }
 function element(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;}
 function completion(d){
  const e=element("span",d.annotated?"sb-caution sb-completion":"sb-completion",d.annotated?"Recorded "+d.label+" *":"✓ Completed "+d.label);
  e.title=d.annotated?"Scoutbook marked this date with an asterisk; confirm status in Scoutbook.":"Completion date recorded in Scoutbook; independent of personal notes.";return e;
 }
 function badgeStatus(b){
  if(!b)return element("span","sb-muted","Personal workbook");
  if(b.earned)return completion(b.earned);
  return element("span","sb-progress-label",b.percent===null?"In progress — Scoutbook":b.percent+"% reported by Scoutbook");
 }
 function editionMatches(b,edition){
  const reports=b?.remainingReports||[];if(!reports.length)return true;
  const year=Number(String(edition||"").match(/^[0-9]{4}/)?.[0]);
  return reports.length===1&&year===reports[0].year;
 }
 function badgeRemaining(b,edition){
  const box=element("div","sb-summary");const reports=b?.remainingReports||[];
  if(!reports.length){box.append(element("p","small","Scoutbook reports overall merit badge progress. No individual requirement completion dates are available."));return box;}
  for(const r of reports){
   box.append(element("strong","","Outstanding requirements · "+r.year+" edition"),element("p","",r.remaining||"No requirement codes supplied in this report."));
   if(r.stale)box.append(element("p","sb-caution","Previous published Merit Badge In-Progress Report."));
  }
  if(edition&&!editionMatches(b,edition))box.append(element("p","sb-caution","The saved or available workbook edition differs from the reported edition. Verify the numbering with your counselor; existing notes are preserved."));
  box.append(element("p","small","Unlisted applicable requirements are marked Complete when the current report matches the workbook edition. Choice options and unclear numbering may remain unconfirmed. These indicators do not record official sign-offs or dates."));
  return box;
 }
function requirementStates(b,edition,requirements){
 const states=new Map(),reports=b?.remainingReports||[];
 // Only a current, uniquely matched, nonempty report can support an inference.
 if(b?.earned||reports.length!==1||reports[0].stale||Number(String(edition||"").match(/^[0-9]{4}/)?.[0])!==reports[0].year||!reports[0].remaining.trim()||!Array.isArray(requirements))return states;
 const byNumber=new Map(),byId=new Map();
 for(const q of requirements){
  if(!q||typeof q.id!=="string"||typeof q.number!=="string")return new Map();
  const n=q.number.trim().toLowerCase();
  if(byNumber.has(n)||byId.has(q.id))return new Map();
  byNumber.set(n,q);byId.set(q.id,q);
 }
 const ancestors=id=>{const a=id.split(".");return a.slice(0,-1).map((_,i)=>a.slice(0,i+1).join("."));};
 const outstanding=new Set(),choiceItems=new Set(),choiceParents=new Set(),ambiguous=new Set();
 let invalid=false,group=null,last=null;
 for(const q of requirements)if(/\bchoose\s+\d+\s+of\b/i.test(q.hint||""))choiceParents.add(q.id);
 function add(token,inGroup){
  const n=token.toLowerCase().replace(/\*$/,"").trim();
  const q=byNumber.get(n);
  if(q){outstanding.add(q.id);if(inGroup)choiceItems.add(q.id);return q.id;}
  // Scoutbook sometimes exports truncated nested numbers, such as 4( or 4().
  // Protect the whole affected branch instead of interpreting omitted children.
  const root=n.match(/^(\d+)/)?.[1],prefix=n.match(/^(\d+[a-z]*)\(\)?$/)?.[1];
  const parent=(prefix&&byNumber.get(prefix))||(root&&byNumber.get(root));
  if(parent){outstanding.add(parent.id);ambiguous.add(parent.id);return parent.id;}
  invalid=true;return null;
 }
 function finishGroup(){
  if(!group)return;
  const ids=group.ids.filter(Boolean);
  if(ids.length){
   let common=ancestors(ids[0]).filter(a=>ids.every(id=>id.startsWith(a+"."))).pop();
   if(!common&&group.parent&&ids.every(id=>id===group.parent||id.startsWith(group.parent+".")))common=group.parent;
   if(common){choiceParents.add(common);outstanding.add(common);}
   else for(const id of ids){ambiguous.add(id);for(const a of ancestors(id))choiceParents.add(a);}
  }else invalid=true;
  group=null;
 }
 const syntax=/^\d+[a-z]*(?:\(\d+\)[a-z]*)*\*?$/i;
 for(const part of reports[0].remaining.split(",")){
  let t=part.trim();if(!t)continue;
  const start=t.match(/^\(\s*(\d+)\s+of\s+/i);
  if(start){if(group){invalid=true;finishGroup();}group={ids:[],parent:last};t=t.slice(start[0].length).trim();}
  // A choice-list's closing bracket is separate from a nested requirement's bracket.
  const close=!!group&&t.endsWith(")")&&!syntax.test(t);
  if(close)t=t.slice(0,-1).trim();
  if(t){
   const id=add(t,!!group);
   if(group)group.ids.push(id);else last=id;
  }else invalid=true;
  if(close)finishGroup();
 }
 if(group){invalid=true;finishGroup();}
 if(!outstanding.size)return states;
 const explicit=new Set(outstanding);
 for(const id of explicit)for(const a of ancestors(id))if(byId.has(a))outstanding.add(a);
 for(const q of requirements){
  if(outstanding.has(q.id)){
   states.set(q.id,choiceItems.has(q.id)&&!ambiguous.has(q.id)?"choice":"incomplete");
   continue;
  }
  const parents=ancestors(q.id);
  // Never presume that every alternative has been performed, or guess the
  // children of a coarse or malformed remaining requirement.
  if(invalid||parents.some(a=>ambiguous.has(a)||choiceParents.has(a)|| (outstanding.has(a)&&![...explicit].some(id=>id.startsWith(a+".")))))continue;
  states.set(q.id,"presumed");
 }
 return states;
}
function requirementIndicator(state){
 if(!state)return null;
 const label=state==="presumed"?"Complete":state==="choice"?"Outstanding option":"Incomplete";
 const el=element("span","sb-mb-indicator sb-mb-"+state,label);
 el.title=state==="presumed"?"Not listed in the current matching Scoutbook Merit Badge In-Progress Report. No official completion date or sign-off is inferred.":state==="choice"?"Listed as an option in a remaining choice group; not every option is required.":"Listed as remaining, or contains a remaining subrequirement, in the current Scoutbook Merit Badge In-Progress Report.";
 return el;
}
 // Derived progress only: these slots do not mark official requirements approved.
 const rankBadgeTargets={Star:[4,2],Life:[7,4],Eagle:[13,8]};
 function rankBadgeCredit(m,r){
  if(!m||!Object.hasOwn(rankBadgeTargets,r))return null;
  const [requiredTotal,otherTotal]=rankBadgeTargets[r];
  const earned=[...m.badges.values()].filter(b=>b.earned).sort((a,b)=>a.earned.iso.localeCompare(b.earned.iso)||a.id.localeCompare(b.id));
  // For Eagle choose at most one dated badge from each alternative category.
  // For Star and Life all listed alternatives can count separately, including
  // earned Citizenship in Society under the March 2026 transition rules.
  const eligible=r==="Eagle"?groups.map(g=>earned.find(b=>g.includes(b.id))).filter(Boolean):
   earned.filter(b=>eagle(b.id)||b.id==="citizenship-in-society");
  const required=eligible.slice(0,requiredTotal);
  const used=new Set(required.map(b=>b.id));
  const other=earned.filter(b=>!used.has(b.id)).slice(0,otherTotal);
  return {required,other,requiredTotal,otherTotal};
 }
 function rankBadgeText(m,r){
  const b=rankBadgeCredit(m,r);
  return b?b.required.length+"/"+b.requiredTotal+" Eagle-required · "+b.other.length+"/"+b.otherTotal+(r==="Eagle"?" electives":" other merit badges"):"";
 }
 function rankRequirementRows(m,r){
  const d=m?.rankData.get(r);if(!d)return [];
  if(Object.hasOwn(referenceRequirements,r)){
   const b=rankBadgeCredit(m,r);
   const slots=(badges,count,prefix,label)=>Array.from({length:count},(_,i)=>({id:"3."+prefix+(i+1),label:badges[i]?.title||label,date:badges[i]?.earned||null}));
   return referenceRequirements[r].flatMap(([id,label])=>id==="3"?[
    ...slots(b.required,b.requiredTotal,"e","Eagle-required merit badge"),
    ...slots(b.other,b.otherTotal,"o",r==="Eagle"?"Elective merit badge":"Additional merit badge")
   ]:[{id,label,date:d.rows.get(id)?.date||null}]);
  }
  return [...d.rows.values()];
 }
 function rankProgress(m,r){
  const d=m?.rankData.get(r);if(!d)return {done:0,total:0};
  const rows=rankRequirementRows(m,r);
  return {done:Object.hasOwn(referenceRequirements,r)&&d.earned?rows.length:rows.filter(x=>x.date).length,total:rows.length};
 }
 function bar(n,total){const p=element("progress","sb-progress");p.max=Math.max(total,1);p.value=Math.min(n,p.max);p.setAttribute("aria-label",n+" of "+total+" recorded");return p;}
 function rankSummary(m,r){
  const box=element("div","sb-summary"),d=m.rankData.get(r),p=rankProgress(m,r);
  const top=element("div","sb-summary-head");top.append(element("strong","","Scoutbook · "+r),d?.earned?completion(d.earned):element("span","sb-muted",p.total?Math.round(100*p.done/p.total)+"% · "+p.done+" of "+p.total+(Object.hasOwn(referenceRequirements,r)?" completion items":" dated requirements"):"No requirement rows in export"));box.append(top);if(p.total)box.append(bar(p.done,p.total));
  const b=rankBadgeCredit(m,r);
  if(b&&!d.earned){
   box.append(element("p","small",rankBadgeText(m,r)));
   if(d.rows.get("3")?.date&&b.required.length+b.other.length<b.requiredTotal+b.otherTotal)box.append(element("p","sb-caution","Requirement 3 has a recorded date, but the report has fewer dated merit badges than required. Verify the Scoutbook report."));
   box.append(element("p","small","Basecamp estimate: each earned merit badge fills one eligible slot; requirement 3 is not counted again. In-progress badges do not earn credit."));
  }
  if(m.reported&&m.reported!==m.highest)box.append(element("p","sb-caution","Reported current rank differs from rank dates. Verify in Scoutbook."));
  box.append(element("p","small",m.source+(m.stale?" · Previous published report":"")));return box;
 }
 function badgeSummary(m){
  const box=element("div","sb-summary");box.append(element("strong","","Scoutbook merit badge progress"),element("p","","Earned: "+m.earned+" of 21 total · Eagle-required categories: "+m.required+" of 13"),bar(m.required,13),element("p","small","One badge per alternative category counts toward the required total. Citizenship in Society is not one of the current 13 categories; verify any transition credit in Scoutbook."),element("p","small",m.source+(m.stale?" · Previous published report":"")+" · This is an estimate from the export, not Eagle eligibility approval."));
  const a=element("a","small","Scouting America: 2026 Eagle merit badge update");a.href="https://www.scouting.org/program-updates/citizenship-in-society-merit-badge-discontinuance/";a.target="_blank";a.rel="noopener noreferrer";box.append(a);return box;
 }
 function eagle(id){return groups.some(g=>g.includes(id));}
 return {ranks,groups,model,key,title,completion,badgeStatus,badgeRemaining,editionMatches,requirementStates,requirementIndicator,rankBadgeCredit,rankBadgeText,rankRequirementRows,rankProgress,rankSummary,badgeSummary,eagle};
})();
