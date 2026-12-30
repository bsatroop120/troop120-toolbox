"use strict";
window.createBasecampScoutbookMBUpload=function({client,el,message,getAdminUnit,getActor,getGeneration,onReportChanged=()=>{}}){
 const MAX=2*1024*1024, panel=el("scoutbook-admin-panel"),fileInput=el("scoutbook-mb-csv-file");
 let sequence=0,ready=false,busy=false,report=null;
 const authorized=()=>!!getAdminUnit()&&!!getActor()&&!panel.hidden;
 const show=(text,error=false)=>message("scoutbook-mb-admin-status",text,error);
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
  el("scoutbook-mb-upload-submit").disabled=!enabled||!fileInput.files?.length;
  el("scoutbook-mb-report-download").disabled=!enabled||!report;
  el("scoutbook-mb-report-remove").disabled=!enabled||!report;

 }
 function render(){
  el("scoutbook-mb-current-report").hidden=!report;
  el("scoutbook-mb-report-empty").hidden=!!report;
  el("scoutbook-mb-report-empty").textContent=ready?"No merit badge in-progress report uploaded.":"Current merit badge report unavailable.";
  const date=report?new Date(report.uploaded_at):null;
  const stamp=date&&!Number.isNaN(date.getTime())?new Intl.DateTimeFormat("en-US",{dateStyle:"medium",timeStyle:"short",timeZone:"America/New_York"}).format(date):"";
  for(const [id,value] of [["name",report?.filename],["date",stamp],["rows",report?.row_count?.toLocaleString()],["columns",report?.column_count?.toLocaleString()],["size",report?Math.max(1,Math.ceil(report.byte_count/1024))+" KB":""]])
   el("scoutbook-mb-report-"+id).textContent=value??"";
  el("scoutbook-mb-report-published").textContent=report&&Number.isSafeInteger(report.published_count)&&report.published_count>0?"Published · "+report.published_badge_count+" merit badge records":"Stored — publish using shared Scout matches";
  sync();
 }
 function reset(){
  sequence++;ready=false;busy=false;report=null;fileInput.value="";render();show("");
 }
 const errors=new Set(["Administrator access required","Select a CSV file","CSV must be valid UTF-8","CSV must contain at least two columns","CSV contains invalid characters or quotes","CSV rows must contain the same number of columns","CSV exceeds the 2 MB limit","CSV has too many columns","Invalid Scoutbook individual advancement report structure","Upload a Merit Badge In-Progress Report CSV","Current report changed; refresh before continuing"]);
 function explain(error,fallback){return errors.has(error?.message)?error.message+".":fallback;}
 async function open(){
  if(!authorized())return;
  const {unit,valid}=ticket();busy=true;ready=false;report=null;fileInput.value="";render();show("Checking merit badge report…");
  try{
   const data=await rpc("get_toolbox_scoutbook_mb_report",unit);
   if(!valid())return;
   if(!validMeta(data))throw Error("Invalid metadata");
   report=data;ready=true;show("");
  }catch(error){if(valid())show(explain(error,"Unable to load the report. Refresh after database deployment or retry."),true);}
  finally{if(valid()){busy=false;render();}}
 }
 el("scoutbook-admin-refresh").addEventListener("click",()=>{if(!busy)void open();});
 window.addEventListener("basecamp-scoutbook-reports-published",()=>{if(authorized()&&!busy&&!fileInput.files?.length)void open();});
 fileInput.addEventListener("change",()=>{
  if(!authorized()||!ready||busy){fileInput.value="";sync();return;}
  const file=fileInput.files?.[0];
  if(file&&(!/\.csv$/i.test(file.name)||file.size<1||file.size>MAX)){
   fileInput.value="";show("Select a non-empty .csv file no larger than 2 MB.",true);
  }else if(file)show("Ready to upload "+file.name+".");
  else show("");
  sync();
 });
 el("scoutbook-mb-upload-form").addEventListener("submit",async event=>{
  event.preventDefault();
  if(!authorized()||!ready||busy)return;
  const file=fileInput.files?.[0];if(!file||!/\.csv$/i.test(file.name)||file.size<1||file.size>MAX)return;
  const expected=report?.id??null,{unit,valid}=ticket();busy=true;sync();show("Validating and uploading CSV…");
  try{
   let csv;
   try{csv=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer());}catch{throw Error("CSV must be valid UTF-8");}
   if(!valid())return;
   const args={p_filename:file.name,p_csv:csv,p_expected_id:expected};let data;
   try{data=await rpc("upload_toolbox_scoutbook_mb_report",unit,args);}catch(e){if(e?.code!=="PGRST202"&&e?.code!=="42883")throw e;data=await rpc("save_toolbox_scoutbook_mb_report",unit,args);}
   if(!valid())return;
   if(!data||!validMeta(data))throw Error("Invalid metadata");
   onReportChanged();
   report=data;fileInput.value="";show(window.basecampScoutbookAutomationSummary(data.automation));
   window.dispatchEvent(new CustomEvent("basecamp-scoutbook-mb-upload-complete",{detail:{unit,automation:data.automation??null}}));
  }catch(error){if(valid())show(explain(error,"Upload could not be confirmed. Refresh before retrying."),true);}
  finally{if(valid()){busy=false;render();}}
 });
 el("scoutbook-mb-report-download").addEventListener("click",async()=>{
  if(!authorized()||!ready||busy||!report)return;
  const id=report.id,{unit,valid}=ticket();busy=true;sync();show("Retrieving current CSV…");
  try{
   const data=await rpc("download_toolbox_scoutbook_mb_report",unit,{p_report_id:id});
   if(!valid())return;
   if(typeof data?.csv!=="string"||typeof data?.filename!=="string"||data.id!==id)throw Error("Invalid download");
   const url=URL.createObjectURL(new Blob([data.csv],{type:"text/csv;charset=utf-8"}));
   const link=document.createElement("a");link.href=url;link.download=data.filename;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
   show("CSV download requested. Keep this file private.");
  }catch(error){if(valid())show(explain(error,"Unable to download the report. Refresh and retry."),true);}
  finally{if(valid()){busy=false;sync();}}
 });
 el("scoutbook-mb-report-remove").addEventListener("click",async()=>{
  if(!authorized()||!ready||busy||!report||!window.confirm("Remove the current stored Merit Badge In-Progress Report? This does not change Scoutbook or Basecamp advancement records."))return;
  const id=report.id,{unit,valid}=ticket();busy=true;sync();show("Removing report…");
  try{
   await rpc("remove_toolbox_scoutbook_mb_report",unit,{p_report_id:id});
   if(!valid())return;onReportChanged();report=null;fileInput.value="";show("Stored merit badge report removed. Advancement data is unchanged.");
  }catch(error){if(valid())show(explain(error,"Removal could not be confirmed. Refresh before retrying."),true);}
  finally{if(valid()){busy=false;render();}}
 });
 return {open,reset};
};
