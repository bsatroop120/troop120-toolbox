(function(root){
 "use strict";
 const common=["Performance & Progress","Challenges & Concerns","Plans & Recommendations"];
 const troop=["Leadership Performance & Progress","Challenges & Concerns","Plans & Recommendations"];
 const patrol=["Challenges & Concerns","Additional Achievements","Plans & Recommendations"];
 const equipment=["Equipment & Supply Needs","Additional Concerns","Plans & Recommendations"];
 function templateFor(position,templates){
  const configured=(type,questions)=>({type,questions:Array.isArray(templates?.[type])&&templates[type].length===3?[...templates[type]]:[...questions]});
  if(position==="senior-patrol-leader"||position==="assistant-senior-patrol-leader")return configured("troop",troop);
  if(position==="patrol-leader")return configured("patrol",patrol);
  if(position==="quartermaster")return configured("equipment",equipment);
  return configured("general",common);
 }
 function canSubmit(answers){
  return Array.isArray(answers)&&answers.some(a=>a&&((typeof a.text==="string"&&a.text.trim().length>0)||a.nothingToReport===true));
 }
 function summarize(individuals,yearStart=""){
  const fields=["meeting_ytd_present","meeting_ytd_eligible","event_ytd_present","event_ytd_eligible","meeting_since_present","meeting_since_eligible","event_since_present","event_since_eligible"];
  const total=Object.fromEntries(fields.map(k=>[k,0])),patrols=new Map(),months=new Map();
  for(const person of individuals||[]){
   const key=person.patrol_id||"unassigned";
   if(!patrols.has(key))patrols.set(key,{name:person.patrol_name||"Unassigned",...Object.fromEntries(fields.map(k=>[k,0]))});
   const group=patrols.get(key);
   for(const field of fields){const value=Number(person[field])||0;total[field]+=value;group[field]+=value;}
   for(const activity of person.activities||[]){
    if(yearStart&&activity.date<yearStart)continue;
    const month=String(activity.date||"").slice(0,7);if(!/^\d{4}-\d{2}$/.test(month))continue;
    const key=month+":"+activity.kind,entry=months.get(key)||{month,kind:activity.kind,present:0,eligible:0};
    entry.eligible++;if(activity.status==='present')entry.present++;months.set(key,entry);
   }
  }
  return {total,patrols:[...patrols.values()],months:[...months.values()].sort((a,b)=>a.month.localeCompare(b.month)||a.kind.localeCompare(b.kind))};
 }
 function groupSubmittedReports(reports){
  const groups={aspl:[],general:[],patrol:[],quartermaster:[],spl:[]};
  const roles={"assistant-senior-patrol-leader":"aspl","patrol-leader":"patrol","quartermaster":"quartermaster","senior-patrol-leader":"spl"};
  for(const report of reports||[]){
   if(!report?.submitted||report.late)continue;
   const key=Object.prototype.hasOwnProperty.call(roles,report.position_code)?roles[report.position_code]:"general";
   groups[key].push(report);
  }
  for(const items of Object.values(groups))items.sort((a,b)=>String(a.patrol_name||a.owner_name||"").localeCompare(String(b.patrol_name||b.owner_name||""))||String(a.id).localeCompare(String(b.id)));
  return groups;
 }
 const api={templateFor,canSubmit,summarize,groupSubmittedReports};
 if(typeof module!=="undefined"&&module.exports)module.exports=api;
 else root.BasecampPlcReportModel=api;
})(typeof window!=="undefined"?window:globalThis);
