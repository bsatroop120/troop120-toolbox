"use strict";
// Login notices belong to the real signed-in account; only shown revisions may be acknowledged.
window.createBasecampLoginAnnouncements=function({client,el,getUnit,getGeneration}){
 const dialog=el("login-announcement-dialog"),list=el("login-announcement-list"),form=el("login-announcement-form"),hide=el("login-announcement-dismiss"),proceed=el("login-announcement-proceed"),status=el("login-announcement-status"),reminderField=el("login-announcement-reminder-field"),reminder=el("login-announcement-reminder");
 let rows=[],seq=0,expiryTimer=null,busy=false;
 function syncReminder(){reminderField.hidden=!hide.checked;reminder.disabled=!hide.checked||busy;if(!hide.checked)reminder.value="";}
 hide.addEventListener("change",syncReminder);
 const clearTimer=()=>{if(expiryTimer!==null)clearTimeout(expiryTimer);expiryTimer=null;};
 function close(){clearTimer();rows=[];list.replaceChildren();hide.checked=false;hide.disabled=false;proceed.disabled=false;status.textContent="";busy=false;syncReminder();if(dialog.open)dialog.close();}
 function reset(){seq++;close();}
 function paint(){
  clearTimer();
  const now=Date.now();
  rows=rows.filter(r=>r.expires_at===null||Date.parse(r.expires_at)>now);
  if(!rows.length){close();return;}
  list.replaceChildren();
  for(const row of rows){
   const card=document.createElement("article");card.className="login-announcement-message";
   const body=document.createElement("div");body.className="announcement-rich-content";if(window.BasecampAnnouncementRich)window.BasecampAnnouncementRich.render(body,row);else body.textContent=row.body;card.append(body);list.append(card);
  }
  const next=Math.min(...rows.filter(r=>r.expires_at!==null).map(r=>Date.parse(r.expires_at)));
  if(Number.isFinite(next))expiryTimer=setTimeout(paint,Math.min(2147483647,Math.max(1,next-now)));
  if(!dialog.open){dialog.showModal();proceed.focus();}
 }
 async function open(){
  reset();const ticket=seq,unit=getUnit(),gen=getGeneration();
  if(!unit)return;
  const valid=()=>ticket===seq&&unit===getUnit()&&gen===getGeneration();
  try{
   const {data,error}=await client.rpc("get_toolbox_login_announcements",{p_unit_id:unit});
   if(!valid()||error||!Array.isArray(data))return;
   rows=data.filter(r=>r&&typeof r.id==="string"&&typeof r.revision==="string"&&typeof r.body==="string"&&r.body.trim()&&(r.expires_at===null||Number.isFinite(Date.parse(r.expires_at))));
   paint();
  }catch{/* A temporary announcement service failure must never lock members out of Basecamp. */}
 }
 form.addEventListener("submit",async event=>{
  event.preventDefault();
  if(!dialog.open||busy)return;
  if(!hide.checked){close();return;}
  const ticket=seq,unit=getUnit(),gen=getGeneration(),items=rows.map(({id,revision})=>({id,revision}));
  const valid=()=>ticket===seq&&unit===getUnit()&&gen===getGeneration()&&dialog.open;
  if(!unit){reset();return;}
  const days=reminder.value===""?null:Number(reminder.value);
  if(days!==null&&![1,2,5,7].includes(days)){status.textContent="Choose a valid reminder interval.";return;}
  busy=true;hide.disabled=true;proceed.disabled=true;syncReminder();status.textContent="Saving your preference...";
  try{
   const {error}=await client.rpc("ack_toolbox_login_announcements_with_reminder",{p_unit_id:unit,p_items:items,p_days:days});
   if(!valid())return;
   if(error)throw error;
   close();
  }catch{
   if(valid())status.textContent="Your preference could not be saved. Retry, or uncheck the box and proceed.";
  }finally{if(valid()){busy=false;hide.disabled=false;proceed.disabled=false;syncReminder();}}
 });
 dialog.addEventListener("cancel",event=>event.preventDefault());
 document.addEventListener("visibilitychange",()=>{if(!document.hidden&&dialog.open)paint();});
 return {open,reset};
};
