"use strict";
window.createToolboxIssues=function({client,el,message,icon,closeAccount,getUnit,getAdminUnit,getGeneration}){
  let busy=false,submitted=false,requestId=null,requestPayload=null,adminBusy=false,adminSeq=0,adminLoaded=false,adminRecord=null,token=null;
  const dialog=el("issue-report-dialog"),form=el("issue-report-form");
  const node=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n};
  const fields=()=>({subject:el("issue-subject").value.trim(),description:el("issue-description").value.trim()});
  const sync=()=>{
    el("issue-subject").disabled=busy||submitted;el("issue-description").disabled=busy||submitted;
    el("issue-submit").disabled=busy;el("issue-submit").hidden=submitted;
    el("issue-cancel").disabled=busy;el("issue-cancel").textContent=submitted?"Close":"Cancel";
  };
  function clearForm(){busy=false;submitted=false;requestId=null;requestPayload=null;form.reset();message("issue-submit-status","");sync()}
  function clearToken(){token=null;el("issue-token-box").hidden=true;el("issue-token-status").textContent=""}
  function reset(){
    if(dialog.open)dialog.close();clearForm();clearToken();adminSeq++;adminBusy=false;adminLoaded=false;adminRecord=null;
    el("issue-admin-list").replaceChildren();el("issue-mailer-settings").open=false;
    el("issue-mailer-status").textContent="";message("issue-admin-status","");syncAdmin();
  }
  function canLeave(id){
    if(!el("issue-admin-panel").hidden&&adminBusy){message("issue-admin-status","Wait for the current request to finish.");return false}
    if(id!=="issue-admin-panel")clearToken();
    return true;
  }
  function addMenu(){
    if(!getUnit()||el("issue-report-menu-item"))return;
    const b=node("button");b.id="issue-report-menu-item";b.type="button";
    b.append(icon("chat"),node("span","","Report Issues to Admins"));
    b.addEventListener("click",()=>{if(!getUnit()||dialog.open)return;closeAccount();clearForm();dialog.showModal();el("issue-subject").focus()});
    el("account-navigation").append(b);
  }
  function close(){
    if(busy)return;
    const p=fields();if(!submitted&&(p.subject||p.description)&&!window.confirm("Discard this unsent issue report?"))return;
    dialog.close();clearForm();
  }
  el("issue-cancel").addEventListener("click",close);
  dialog.addEventListener("cancel",e=>{e.preventDefault();close()});
  form.addEventListener("submit",async e=>{
    e.preventDefault();
    const u=getUnit(),g=getGeneration(),p=fields();
    if(!u||busy||submitted)return;
    if(!p.subject||p.subject.length>120||!p.description||p.description.length>4000){message("issue-submit-status","Enter a subject and description.",true);return}
    const packed=JSON.stringify(p);
    if(!requestId||requestPayload!==packed){requestId=crypto.randomUUID();requestPayload=packed}
    const id=requestId,valid=()=>u===getUnit()&&g===getGeneration()&&dialog.open&&requestId===id;
    busy=true;sync();message("issue-submit-status","Submitting report…");
    try{
      const {data,error}=await client.rpc("submit_toolbox_issue",{p_unit_id:u,p_request_id:id,p_subject:p.subject,p_description:p.description});
      if(!valid())return;
      if(error||data!==id)throw error||Error();
      submitted=true;message("issue-submit-status","Report submitted to administrators. Email notification queued; delivery is not yet confirmed.");
    }catch(err){
      if(valid())message("issue-submit-status",err?.message==="Issue report limit reached; try again later"?"Report limit reached. Please try again later.":"Unable to confirm submission. Retry with the same subject and description.",true);
    }finally{if(valid()){busy=false;sync()}}
  });
  function syncAdmin(){
    el("issue-admin-refresh").disabled=adminBusy;
    el("issue-mailer-create").disabled=adminBusy||!adminLoaded;
    el("issue-mailer-revoke").disabled=adminBusy||!adminLoaded||!adminRecord?.mailer_configured;
    el("issue-token-copy").disabled=adminBusy||!token;
  }
  function drawAdmin(data){
    adminRecord=data;adminLoaded=true;
    const last=data.last_poll_at?new Date(data.last_poll_at):null;
    const stale=!last||Date.now()-last.getTime()>15*60*1000;
    el("issue-mailer-status").textContent=!data.mailer_configured?"Email not connected. Reports are saved and queued.":last?"Mailer last checked "+last.toLocaleString()+(stale?" (not recently active).":"."):"Token configured; waiting for Google mailer to connect.";
    const box=el("issue-admin-list");box.replaceChildren();
    if(!data.reports.length)box.append(node("p","small","No reports submitted."));
    if(data.reports.length===100)box.append(node("p","small","Showing the 100 most recent reports."));
    for(const row of data.reports){
      const item=node("article","issue-admin-item");
      item.append(node("h3","",row.subject),node("p","small",row.reporter_name+" · "+new Date(row.created_at).toLocaleString()),
        node("p","issue-body",row.description),
        node("p","issue-delivery",row.recipients?"Email notifications: "+row.sent+" sent, "+row.queued+" queued, "+row.failed+" failed, "+row.skipped+" skipped.":"No active administrator recipients at submission."),
        node("p","small","Reference: "+row.id));
      box.append(item);
    }
    syncAdmin();
  }
  async function openAdmin(){
    if(adminBusy||!getAdminUnit()||el("issue-admin-panel").hidden)return;
    const u=getAdminUnit(),g=getGeneration(),seq=++adminSeq;
    const valid=()=>u===getAdminUnit()&&g===getGeneration()&&seq===adminSeq&&!el("issue-admin-panel").hidden;
    adminBusy=true;adminLoaded=false;syncAdmin();message("issue-admin-status","Loading issue reports…");
    try{
      const {data,error}=await client.rpc("get_toolbox_issue_admin",{p_unit_id:u});
      if(!valid())return;
      if(error||!Array.isArray(data?.reports))throw error||Error();
      drawAdmin(data);message("issue-admin-status","");
    }catch{if(valid()){el("issue-admin-list").replaceChildren();message("issue-admin-status","Issue Reports is not available. Verify migration 032 and administrator access.",true)}}
    finally{if(valid()){adminBusy=false;syncAdmin()}}
  }
  async function configure(next){
    const u=getAdminUnit(),g=getGeneration(),seq=adminSeq;
    if(!u||!adminLoaded||adminBusy)return;
    const valid=()=>u===getAdminUnit()&&g===getGeneration()&&seq===adminSeq&&!el("issue-admin-panel").hidden;
    adminBusy=true;clearToken();syncAdmin();message("issue-admin-status",next?"Creating mailer token…":"Disconnecting mailer…");
    try{
      const {error}=await client.rpc("set_toolbox_issue_mailer",{p_unit_id:u,p_token:next});
      if(!valid())return;
      if(error)throw error;
      token=next;
      el("issue-token-box").hidden=!next;el("issue-mailer-settings").open=true;
      adminBusy=false;await openAdmin();
    }catch{if(valid())message("issue-admin-status","Could not change email settings. Refresh before retrying.",true)}
    finally{if(valid()){adminBusy=false;syncAdmin()}}
  }
  el("issue-admin-refresh").addEventListener("click",()=>void openAdmin());
  el("issue-mailer-create").addEventListener("click",()=>{
    if(!adminLoaded||adminBusy)return;
    if(adminRecord?.mailer_configured&&!window.confirm("Generate a new token? The existing mailer will stop until its token is replaced."))return;
    const next=Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,"0")).join("");
    void configure(next);
  });
  el("issue-mailer-revoke").addEventListener("click",()=>{if(window.confirm("Disconnect the email mailer? Reports will still be saved and queued."))void configure(null)});
  el("issue-token-copy").addEventListener("click",async()=>{
    if(!token)return;
    try{await navigator.clipboard.writeText(token);el("issue-token-status").textContent="Token copied. Paste into the private Script Property."}
    catch{el("issue-token-status").textContent="Clipboard access failed. Allow clipboard access and try again."}
  });
  return {reset,canLeave,addMenu,openAdmin};
};
