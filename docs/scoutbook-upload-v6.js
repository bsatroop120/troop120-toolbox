"use strict";
window.basecampScoutbookAutomationSummary=function(result){
 if(!result||!["scout_count","unmatched_scout_count","mb_count","mb_unmatched_count"].every(k=>Number.isSafeInteger(result[k])&&result[k]>=0))return "Report uploaded. Automatic publication is unavailable; review Scout Matches below.";
 let text="Automatically published "+result.scout_count+" Scout"+(result.scout_count===1?"":"s")+" and "+result.mb_count+" merit badge record"+(result.mb_count===1?"":"s")+".";
 if(result.unmatched_scout_count||result.mb_unmatched_count)text+=" Review needed: "+result.unmatched_scout_count+" unmatched Scout"+(result.unmatched_scout_count===1?"":"s")+"; "+result.mb_unmatched_count+" unmatched merit badge record"+(result.mb_unmatched_count===1?"":"s")+".";
 else if(result.advancement_invalid||result.merit_badge_invalid)text+=" Replace the invalid stored report.";
 else if(!result.has_advancement_report)text+=" Upload the Advancement Report to match new Scouts.";
 else text+=" No new matches to review.";
 if(result.advancement_invalid||result.merit_badge_invalid)text+=" One stored report could not be interpreted; its previous published data was preserved.";
 return text;
};
window.createBasecampScoutbookUpload=function({client,el,message,getAdminUnit,getActor,getGeneration,onReportChanged=()=>{}}){
 const MAX=2*1024*1024, panel=el("scoutbook-admin-panel"),fileInput=el("scoutbook-csv-file");
 let sequence=0,ready=false,busy=false,report=null,preview=null;
 const authorized=()=>!!getAdminUnit()&&!!getActor()&&!panel.hidden;
 const show=(text,error=false)=>message("scoutbook-admin-status",text,error);
 const validMeta=m=>m===null||m&&typeof m.id==="string"&&typeof m.filename==="string"&&typeof m.uploaded_at==="string"&&Number.isSafeInteger(m.row_count)&&m.row_count>=0&&Number.isSafeInteger(m.column_count)&&m.column_count>=2&&Number.isSafeInteger(m.byte_count)&&m.byte_count>0&&m.byte_count<=MAX;
 function ticket(){
  const unit=getAdminUnit(),actor=getActor(),generation=getGeneration(),call=++sequence;
  return {unit,valid:()=>authorized()&&unit===getAdminUnit()&&actor===getActor()&&generation===getGeneration()&&call===sequence};
 }
 async function rpc(name,unit,args={}){
  const {data,error}=await client.rpc(name,{p_unit_id:unit,...args});
  if(error)throw error;return data;
 }
 function sync(){
  const enabled=authorized()&&ready&&!busy;
  fileInput.disabled=!enabled;
  el("scoutbook-upload-submit").disabled=!enabled||!fileInput.files?.length;
  el("scoutbook-admin-refresh").disabled=!authorized()||busy;
  el("scoutbook-report-download").disabled=!enabled||!report;
  el("scoutbook-report-remove").disabled=!enabled||!report;
  el("scoutbook-match-preview").disabled=!enabled||!report;
  el("scoutbook-clear-published").disabled=!enabled;
  el("scoutbook-match-publish").disabled=!enabled||!preview||!report||preview.report_id!==report.id||!el("scoutbook-match-list").querySelector("select");
  for(const select of el("scoutbook-match-list").querySelectorAll("select"))select.disabled=!enabled;
 }
 function render(){
  el("scoutbook-current-report").hidden=!report;
  el("scoutbook-report-empty").hidden=!!report;
  el("scoutbook-report-empty").textContent=ready?"No advancement report uploaded.":"Current report unavailable.";
  const date=report?new Date(report.uploaded_at):null;
  const stamp=date&&!Number.isNaN(date.getTime())?new Intl.DateTimeFormat("en-US",{dateStyle:"medium",timeStyle:"short",timeZone:"America/New_York"}).format(date):"";
  for(const [id,value] of [["name",report?.filename],["date",stamp],["rows",report?.row_count?.toLocaleString()],["columns",report?.column_count?.toLocaleString()],["size",report?Math.max(1,Math.ceil(report.byte_count/1024))+" KB":""]])
   el("scoutbook-report-"+id).textContent=value??"";
  sync();
 }
 function clearPreview(){preview=null;el("scoutbook-match-list").replaceChildren();message("scoutbook-match-status","");}
 function reset(){clearPreview();
  sequence++;ready=false;busy=false;report=null;fileInput.value="";render();show("");
 }
 const errors=new Set(["Administrator access required","Select a CSV file","CSV must be valid UTF-8","CSV must contain a header with at least two columns","CSV contains invalid characters or quotes","CSV rows must contain the same number of columns","CSV exceeds the 2 MB limit","CSV has too many columns","Invalid Scoutbook individual advancement report structure","Upload a Scoutbook Individual Advancement Record (BIAR) CSV","A Scout is already verified to another BSA ID; review a full troop Advancement Report","Current report changed; refresh before continuing","Merit badge report changed; review Scout matches again","Upload a Merit Badge In-Progress Report CSV","Invalid Merit Badge In-Progress Report header","Invalid Merit Badge In-Progress Report row","Invalid merit badge edition","Duplicate or excessive merit badge report records"]);
 function explain(error,fallback){return errors.has(error?.message)?error.message+".":fallback;}
 async function open(){
  if(!authorized())return;
  clearPreview();const {unit,valid}=ticket();busy=true;ready=false;report=null;fileInput.value="";render();show("Checking current report…");
  try{
   const data=await rpc("get_toolbox_scoutbook_report",unit);
   if(!valid())return;
   if(!validMeta(data))throw Error("Invalid metadata");
   report=data;ready=true;show("");
  }catch(error){if(valid())show(explain(error,"Unable to load the report. Refresh after database deployment or retry."),true);}
  finally{if(valid()){busy=false;render();}}
 }
 el("scoutbook-admin-refresh").addEventListener("click",()=>{if(!busy)void open();});
 fileInput.addEventListener("change",()=>{
  if(!authorized()||!ready||busy){fileInput.value="";sync();return;}
  const file=fileInput.files?.[0];
  if(file&&(!/\.csv$/i.test(file.name)||file.size<1||file.size>MAX)){
   fileInput.value="";show("Select a non-empty .csv file no larger than 2 MB.",true);
  }else if(file)show("Ready to upload "+file.name+".");
  else show("");
  sync();
 });
 el("scoutbook-upload-form").addEventListener("submit",async event=>{
  event.preventDefault();
  if(!authorized()||!ready||busy)return;
  const file=fileInput.files?.[0];if(!file||!/\.csv$/i.test(file.name)||file.size<1||file.size>MAX)return;
  const expected=report?.id??null,{unit,valid}=ticket();busy=true;sync();show("Validating and uploading CSV…");
  try{
   let csv;
   try{csv=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer());}catch{throw Error("CSV must be valid UTF-8");}
   if(!valid())return;
   const args={p_filename:file.name,p_csv:csv,p_expected_id:expected};let data;
   try{data=await rpc("upload_toolbox_scoutbook_report",unit,args);}catch(e){if(e?.code!=="PGRST202"&&e?.code!=="42883")throw e;data=await rpc("save_toolbox_scoutbook_report",unit,args);}
   if(!valid())return;
   if(!data||!validMeta(data))throw Error("Invalid metadata");
   onReportChanged();
   clearPreview();report=data;fileInput.value="";show(window.basecampScoutbookAutomationSummary(data.automation));
   if(data.automation)window.dispatchEvent(new Event("basecamp-scoutbook-reports-published"));
   matchStatus(window.basecampScoutbookAutomationSummary(data.automation));
  }catch(error){if(valid())show(explain(error,"Upload could not be confirmed. Refresh before retrying."),true);}
  finally{if(valid()){busy=false;render();}}
 });
 el("scoutbook-report-download").addEventListener("click",async()=>{
  if(!authorized()||!ready||busy||!report)return;
  const id=report.id,{unit,valid}=ticket();busy=true;sync();show("Retrieving current CSV…");
  try{
   const data=await rpc("download_toolbox_scoutbook_report",unit,{p_report_id:id});
   if(!valid())return;
   if(typeof data?.csv!=="string"||typeof data?.filename!=="string"||data.id!==id)throw Error("Invalid download");
   const url=URL.createObjectURL(new Blob([data.csv],{type:"text/csv;charset=utf-8"}));
   const link=document.createElement("a");link.href=url;link.download=data.filename;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
   show("CSV download requested. Keep this file private.");
  }catch(error){if(valid())show(explain(error,"Unable to download the report. Refresh and retry."),true);}
  finally{if(valid()){busy=false;sync();}}
 });
 el("scoutbook-report-remove").addEventListener("click",async()=>{
  if(!authorized()||!ready||busy||!report||!window.confirm("Remove the current stored advancement report? This does not change Scoutbook or Basecamp advancement records."))return;
  const id=report.id,{unit,valid}=ticket();busy=true;sync();show("Removing report…");
  try{
   await rpc("remove_toolbox_scoutbook_report",unit,{p_report_id:id});
   if(!valid())return;onReportChanged();clearPreview();report=null;fileInput.value="";show("Stored report removed. Published data is unchanged.");
  }catch(error){if(valid())show(explain(error,"Removal could not be confirmed. Refresh before retrying."),true);}
  finally{if(valid()){busy=false;render();}}
 });
 function matchStatus(t,e=false){message("scoutbook-match-status",t,e);}
 window.addEventListener("basecamp-scoutbook-mb-upload-complete",event=>{if(authorized()&&!busy&&event.detail?.unit===getAdminUnit()){clearPreview();matchStatus(window.basecampScoutbookAutomationSummary(event.detail.automation));sync();}});
 function nameKey(s){return String(s||"").normalize("NFKD").toLowerCase().replace(/[^a-z0-9]/g,"");}
 el("scoutbook-match-preview").addEventListener("click",async()=>{
  if(!authorized()||!ready||busy||!report)return;
  clearPreview();const id=report.id,{unit,valid}=ticket();busy=true;sync();matchStatus("Loading report and active Scout roster…");
  try{
   const data=await rpc("preview_toolbox_scoutbook_reports",unit,{p_report_id:id});
   if(!valid())return;
   if(data?.report_id!==id||!Array.isArray(data.scouts)||!Array.isArray(data.members)||!data.mb_counts||!Number.isSafeInteger(data.mb_rows)||!Number.isSafeInteger(data.mb_unmatched_rows))throw Error("Invalid preview");
   preview=data;const list=el("scoutbook-match-list");
   for(const s of data.scouts){
    const row=document.createElement("label");row.className="scoutbook-match-row";
    const text=document.createElement("span");text.textContent=s.name+" · BSA ID "+s.bsa_id+(data.mb_report_id?" · "+(data.mb_counts[s.bsa_id]||0)+" merit badge records":"")+(s.verified?" · Verified":" · Review needed");
    const select=document.createElement("select");select.dataset.bsaId=s.bsa_id;
    const prior=data.members.find(m=>m.id===s.prior_scout_id);
    select.append(new Option(prior?"Remove verified match":"Unmatched — leave unpublished",""),...data.members.map(m=>{
     const option=new Option(m.name+" · UID "+m.id.slice(-8),m.id);option.title="Membership UID: "+m.id;return option;
    }));
    const names=data.members.filter(m=>nameKey(m.name)===nameKey(s.name));
    // Only previously verified BSA-ID/UID pairs are preselected, never a name.
    if(prior)select.value=prior.id;
    else if(names.length)text.textContent+=" · "+(names.length===1?"Possible name match: "+names[0].name:"Multiple matching names — verify UID");
    row.append(text,select);list.append(row);
   }
   matchStatus(data.scouts.length+" Scouts in Advancement Report. "+(data.mb_report_id?data.mb_rows+" merit badge records in the In-Progress Report; "+data.mb_unmatched_rows+" have no matching BSA ID in the Advancement Report. ":"No Merit Badge In-Progress Report uploaded. ")+data.published_count+" Scouts already published from this advancement report. Existing verified matches are selected. Choose only the new or changed matches, then publish both stored reports without uploading again.");
  }catch(e){if(valid())matchStatus(explain(e,e?.message==="Upload a Scoutbook Individual Advancement Record (BIAR) CSV"?e.message:"Unable to preview this report. Upload a BIAR CSV and retry."),true);}
  finally{if(valid()){busy=false;sync();}}
 });
 el("scoutbook-match-publish").addEventListener("click",async()=>{
  if(!authorized()||!ready||busy||!preview||!report||preview.report_id!==report.id)return;
  const matches=[...el("scoutbook-match-list").querySelectorAll("select")].filter(x=>x.value).map(x=>({bsa_id:x.dataset.bsaId,scout_id:x.value}));
  if(!matches.length||new Set(matches.map(x=>x.scout_id)).size!==matches.length){matchStatus("Select at least one Scout and do not match two records to the same Scout.",true);return;}
  const matchedMB=matches.reduce((n,m)=>n+(preview.mb_counts[m.bsa_id]||0),0);
  const selectedByBsa=new Map(matches.map(m=>[m.bsa_id,m.scout_id]));
  const changed=preview.scouts.filter(s=>s.verified&&s.prior_scout_id&&selectedByBsa.get(s.bsa_id)!==s.prior_scout_id);
  if(changed.length&&!window.confirm("You are changing or removing "+changed.length+" previously verified Scout match(es). This may remove or redirect their official advancement snapshot. Continue only if you have independently verified the correction.\n\n"+changed.map(s=>s.name+" · BSA ID "+s.bsa_id).join("\n")))return;
  if(!window.confirm("Publish Scoutbook reports for "+matches.length+" verified Scouts? "+(preview.mb_report_id?matchedMB+" merit badge records will be included; "+(preview.mb_rows-matchedMB)+" will be left unpublished. ":"No current merit badge report is available. ")+"Existing verified selections will remain linked unless you explicitly changed or removed them. Unmatched Scouts remain unpublished. Personal notes will not be changed."))return;
  const id=report.id,{unit,valid}=ticket();busy=true;sync();matchStatus("Publishing confirmed Scoutbook records…");
  try{
   // Prevent a stale review from silently replacing another administrator's newer matches.
   const latest=await rpc("preview_toolbox_scoutbook_reports",unit,{p_report_id:id});
   if(!valid())return;
   const links=p=>JSON.stringify(p.scouts.filter(s=>s.verified&&s.prior_scout_id).map(s=>[s.bsa_id,s.prior_scout_id]).sort((a,b)=>a[0].localeCompare(b[0])));
   if(latest?.report_id!==id||latest.mb_report_id!==preview.mb_report_id||links(latest)!==links(preview)){
    clearPreview();matchStatus("Reports or verified matches changed during review. Select Review Scout Matches again before publishing.",true);return;
   }
   const result=await rpc("publish_toolbox_scoutbook_reports",unit,{p_report_id:id,p_mb_report_id:preview.mb_report_id??null,p_matches:matches});
   if(!valid())return;
   if(result?.scout_count!==matches.length||!Number.isSafeInteger(result.mb_count))throw Error("Unexpected result");
   clearPreview();window.dispatchEvent(new Event("basecamp-scoutbook-reports-published"));matchStatus("Published "+result.scout_count+" Scouts and "+result.mb_count+" merit badge records. "+result.mb_unmatched_count+" merit badge records were left unmatched. Reload My Advancement to see published data.");
  }catch(e){if(valid())matchStatus(explain(e,"Publication could not be confirmed. Refresh and review the matches before retrying."),true);}
  finally{if(valid()){busy=false;sync();}}
 });
 el("scoutbook-clear-published").addEventListener("click",async()=>{
  if(!authorized()||!ready||busy||!window.confirm("Clear all published Scoutbook indicators from both reports? Stored CSV files, verified matches and personal notes will remain. The next successful upload can republish verified data."))return;
  const {unit,valid}=ticket();busy=true;sync();
  try{await rpc("clear_toolbox_scoutbook_advancement",unit);if(valid()){clearPreview();window.dispatchEvent(new Event("basecamp-scoutbook-reports-published"));matchStatus("Published Scoutbook data cleared.");}}
  catch(e){if(valid())matchStatus("Unable to clear published data. Refresh and retry.",true);}
  finally{if(valid()){busy=false;sync();}}
 });
 return {open,reset};
};
