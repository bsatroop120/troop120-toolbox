"use strict";
window.createBasecampNotificationPreferences=function({client,el,message,getUnit,getActor,getGeneration}){
 const categories=[["new_event","New troop events"],["event_change","Event changes and cancellations"],["event_reminder","Upcoming event reminders"],["announcement","New announcements"],["new_post","New troop posts"],["post_comment","Post comments and replies"],["chat_message","New chat messages"],["rsvp_reminder","RSVP reminders"],["system_update","Basecamp updates"]];
 const panel=el("my-settings-notifications"),list=el("notification-preferences-list"),retry=el("notification-preferences-retry");
 const push=window.createBasecampWebPush({client,el,message,getUnit,getActor,getGeneration});
 let saved=new Map(),seq=0,ready=false,loading=false,busy=false;
 const fields=[];
 const active=()=>!!getUnit()&&!!getActor()&&!el("my-settings-panel").hidden&&!panel.hidden;
 function ticket(){
   const unit=getUnit(),actor=getActor(),generation=getGeneration(),call=++seq;
   return {unit,actor,valid:()=>!!unit&&!!actor&&unit===getUnit()&&actor===getActor()&&generation===getGeneration()&&call===seq};
 }
 function render(){
   for(const {field,category,channel} of fields){
     field.checked=channel==="push"&&saved.get(category)?.push===true;
     field.disabled=channel==="email"||!active()||!ready||loading||busy;
   }
   retry.disabled=!active()||loading||busy;
 }
 async function load(){
   if(!active()||loading||busy)return;
   const {unit,actor,valid}=ticket();loading=true;ready=false;render();
   message("notification-preferences-status","Loading your preferences…");
   try{
     const {data,error}=await client.from("toolbox_notification_preferences").select("category,email_enabled,push_enabled").eq("unit_id",unit).eq("profile_id",actor);
     if(!valid())return;
     if(error||!Array.isArray(data))throw Error("Preferences unavailable");
     const next=new Map();
     for(const row of data){
       if(!categories.some(([key])=>key===row.category)||typeof row.email_enabled!=="boolean"||typeof row.push_enabled!=="boolean")throw Error("Invalid preference");
       next.set(row.category,{email:row.email_enabled,push:row.push_enabled});
     }
     saved=next;ready=true;message("notification-preferences-status","");
   }catch{if(valid())message("notification-preferences-status","Could not load preferences. Select Reload to retry.",true);}
   finally{if(valid()){loading=false;render();}}
 }
 async function save(category,channel,desired){
   if(channel!=="push"||!active()||!ready||loading||busy){render();return;}
   const previous=saved.get(category)||{email:false,push:false};
   if(previous[channel]===desired){render();return;}
   const {unit,valid}=ticket();busy=true;render();
   message("notification-preferences-status","Saving preference…");
   try{
     const {error}=await client.rpc("save_toolbox_notification_preference",{p_unit_id:unit,p_category:category,p_channel:channel,p_enabled:desired});
     if(!valid())return;
     if(error)throw error;
     saved.set(category,{...previous,[channel]:desired});
     message("notification-preferences-status","Preference saved.");
   }catch{if(valid()){ready=false;message("notification-preferences-status","Save could not be confirmed. Reload before changing another preference.",true);}}
   finally{if(valid()){busy=false;render();}}
 }
 for(const [category,label] of categories){
   const row=document.createElement("tr"),name=document.createElement("th");
   name.scope="row";name.textContent=label;row.append(name);
   for(const [channel,title] of [["email","Email"],["push","Phone notification"]]){
     const cell=document.createElement("td"),field=document.createElement("input");
     field.type="checkbox";field.setAttribute("aria-label",label+": "+title+(channel==="email"?" (Future Feature)":""));
     field.disabled=true;
     if(channel==="push")field.addEventListener("change",()=>void save(category,channel,field.checked));
     else cell.className="notification-future";
     fields.push({field,category,channel});cell.append(field);row.append(cell);
   }
   list.append(row);
 }
 retry.addEventListener("click",()=>void load());
 function reset(){push.reset();seq++;saved=new Map();ready=false;loading=false;busy=false;render();message("notification-preferences-status","");}
 function open(){push.open();render();if(active()&&!ready&&!loading&&!busy)void load();}
 return {reset,open,canLeave:()=>!busy&&push.canLeave(),disablePushOnSignOut:push.disableOnSignOut,clearPushAfterAuthLoss:push.clearAfterAuthLoss};
};
