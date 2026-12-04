"use strict";
window.createBasecampIssueMessages=function({client,el,icon,closeAccount,onCountChanged=()=>{},getUnit,getActor,getGeneration}){
 const $=id=>el(id==="account-navigation"?id:"issue-"+id),node=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;};
 const dialog=$("scoutmaster-message-dialog");
 let session=null,context=null,unread=0,timer=null,view=null,thread=null,offset=0,onlyUnread=false,loading=false,sending=false,seq=0,countSeq=0,countBusy=false,composeKey=null,replyKey=null;
 let menuSend=null,menuRead=null;
 const validSession=()=>!!session&&session.unit===getUnit()&&session.actor===getActor()&&session.generation===getGeneration();
 const valid=(call)=>validSession()&&call===seq&&dialog.open;
 const say=(text,error=false)=>{const e=$("scoutmaster-message-status");e.textContent=text;e.dataset.error=String(error);};
 const fmt=d=>{const date=new Date(d);return Number.isFinite(date.getTime())?new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",month:"short",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit"}).format(date):"";};
 const roleName=kind=>({origin:"Sender",admin:"Administrator",guardian:"Parent / guardian"})[kind]||"Participant";
 async function rpc(name,args={}){
  const unit=session?.unit;
  if(!unit||!validSession())throw Error("Account access changed");
  const caller=session;
  let result=await client.rpc(name,{p_unit_id:unit,...args});
  // Pages can finish before the database migration. Use the prior inbox
  // only for a missing versioned RPC, never on authorization failures.
  if(result.error&&["PGRST202","42883"].includes(result.error.code)&&
   ["get_toolbox_issue_message_context_v2","get_toolbox_issue_message_inbox_v2","get_toolbox_issue_message_thread_v2"].includes(name)){
   if(session!==caller||!validSession())throw Error("Account access changed");
   result=await client.rpc(name.slice(0,-3),{p_unit_id:unit,...args});
  }
  if(result.error)throw result.error;return result.data;
 }
 function errorText(e,fallback){
  const text=String(e?.message||"");
  if(["Conversation unavailable","Conversation participants changed; start a new request","This conversation has reached its message limit","Active approved account required","Enter a message from 1 to 4000 characters","Message request already used","Select a message category","Message limit reached; try again later","New conversation limit reached; reply to an existing conversation or try again later"].includes(text))return text+".";
  if(/^(No other active administrator|A Scout issue message requires|Issue report limit reached|Enter a valid subject and description)/.test(text))return text;
  return fallback;
 }
 function updateCount(value){
  unread=Number.isSafeInteger(Number(value))&&Number(value)>=0?Number(value):0;
  const badge=$("message-unread-badge");
  badge.hidden=unread===0;badge.textContent=unread>99?"99+":String(unread||"");
  badge.dataset.count=String(unread);onCountChanged();
  const title=unread?"Issue Messages ("+unread+")":"Issue Messages";
  el("issue-admin-messages").textContent=title;
  $("profile-message-read").textContent=title;
  if(menuRead)menuRead.querySelector("span").textContent=title;
 }
 function setContext(data){
  if(!data||!Array.isArray(data.recipients)||typeof data.can_send!=="boolean")throw Error("Invalid message response");
  context=data;updateCount(data.unread);
  const hide=false;
  if(menuSend)menuSend.hidden=hide;
  $("profile-message-send").hidden=hide;$("message-new-compose").hidden=hide;
 }
 async function refreshCount(){
  if(!validSession()||countBusy)return;
  const token=++countSeq;countBusy=true;
  try{const data=await rpc("get_toolbox_issue_message_context_v2");if(validSession()&&token===countSeq)setContext(data);}
  catch{if(validSession()&&token===countSeq){context=null;updateCount(0);}}
  finally{if(token===countSeq)countBusy=false;}
 }
 function show(which){
  view=which;
  for(const name of ["compose","inbox","thread"])$("message-"+name+"-view").hidden=name!==which;
  $("scoutmaster-message-title").textContent=which==="compose"?"Report Issues to Admins":which==="thread"?"Issue Conversation":"Issue Messages";
 }
 function resetDrafts(){
  $("message-category").value="";$("message-body").value="";$("message-reply-body").value="";
  composeKey=null;replyKey=null;
 }
 function dirty(){return view==="compose"&&($("message-body").value.trim()||$("message-category").value)||view==="thread"&&$("message-reply-body").value.trim();}
 function mayLeave(){
  if(sending)return false;
  return !dirty()||window.confirm("Discard your unsent message?");
 }
 function clearView(){
  seq++;loading=false;sending=false;view=null;thread=null;resetDrafts();say("");
  for(const id of ["message-compose-recipients","message-inbox-list","message-thread-people","message-thread-history","message-thread-readonly","message-thread-category"])$(id).replaceChildren();
  $("message-reply-form").hidden=true;$("message-compose-submit").disabled=true;$("message-reply-submit").disabled=true;
 }
 function close(){
  if(!mayLeave())return;
  clearView();if(dialog.open)dialog.close();void refreshCount();
 }
 function reset(){
  if(timer!==null){clearInterval(timer);timer=null;}
  session=null;context=null;countSeq++;countBusy=false;clearView();if(dialog.open)dialog.close();
  menuSend?.remove();menuRead?.remove();menuSend=menuRead=null;
  $("profile-message-actions").hidden=true;$("profile-message-send").hidden=false;$("message-new-compose").hidden=true;
  updateCount(0);
 }
 function menuButton(title,fn){
  const b=node("button");b.type="button";b.append(icon("chat"),node("span","",title));b.addEventListener("click",fn);$("account-navigation").append(b);return b;
 }
 function start(){
  reset();
  const unit=getUnit(),actor=getActor();if(!unit||!actor)return;
  session={unit,actor,generation:getGeneration()};
  $("profile-message-actions").hidden=false;
  menuSend=menuButton("Report Issues to Admins",()=>void openCompose());menuSend.id="issue-report-menu-item";
  menuRead=menuButton("Issue Messages",()=>void openInbox());menuRead.id="issue-message-menu-read";
  void refreshCount();
  // Poll while visible; no Realtime setup, external notification or paid service.
  timer=setInterval(()=>{if(!document.hidden)void refreshCount();},45000);
 }
 function begin(which){
  if(!validSession())return false;
  if(dialog.open&&!mayLeave())return false;
  closeAccount();clearView();if(!dialog.open)dialog.showModal();show(which);return true;
 }
 function recipientSummary(target,people,missing=0,initial=false){
  target.replaceChildren();
  if(initial){
   const sm=people.filter(x=>x.kind==="admin").map(x=>x.name);
   const family=people.filter(x=>x.kind==="guardian").map(x=>x.name);
   target.append(node("p","","To: "+(sm.join(" · ")||"Administrators")));
   if(family.length)target.append(node("p","","Copied to: "+family.join(" & ")));
  }else{
   target.append(node("p","","Participants: "+people.map(x=>x.name+" ("+roleName(x.kind)+")").join(" · ")));
  }
  if(missing>0)target.append(node("p","message-missing-family",missing+" additional linked family member"+(missing===1?" has":"s have")+" no active Basecamp account and will not receive a copy. Contact an administrator to enable family access."));
 }
 function sync(){
  $("scoutmaster-message-close").disabled=sending;
  $("message-compose-cancel").disabled=sending;$("compose-open-inbox").disabled=sending;
  $("message-compose-submit").disabled=sending||loading||!context?.can_send||!$("message-category").value||!$("message-body").value.trim();
  $("message-category").disabled=sending||loading||!context?.can_send;
  $("message-body").disabled=sending||loading||!context?.can_send;
  $("message-reply-submit").disabled=sending||loading||!thread?.can_reply||!$("message-reply-body").value.trim();
  $("message-reply-body").disabled=sending||loading||!thread?.can_reply;
  $("message-back-inbox").disabled=sending;
  $("message-thread-refresh").disabled=sending||loading;
  $("message-inbox-refresh").disabled=loading;
  $("message-filter-all").disabled=loading;$("message-filter-unread").disabled=loading;
  $("message-new-compose").disabled=loading;
 }
 async function openCompose(){
  if(!begin("compose"))return;
  loading=true;context=null;sync();say("Checking recipients…");const call=++seq;
  try{
   const data=await rpc("get_toolbox_issue_message_context_v2");if(!valid(call))return;
   setContext(data);recipientSummary($("message-compose-recipients"),data.recipients,data.missing_family_accounts,true);
   say(data.can_send?"":data.reason||"No administrator is available.",!data.can_send);
  }catch(e){if(valid(call)){context=null;say(errorText(e,"Messaging is unavailable. Refresh Basecamp after deployment or contact an administrator."),true);}}
  finally{if(valid(call)){loading=false;sync();if(context?.can_send)$("message-category").focus();}}
 }
 async function openInbox(){
  if(!begin("inbox"))return;
  offset=0;onlyUnread=false;
  await loadInbox();
 }
 async function loadInbox(){
  if(!validSession()||!dialog.open||sending)return;
  show("inbox");thread=null;$("message-thread-history").replaceChildren();$("message-thread-people").replaceChildren();$("message-reply-body").value="";replyKey=null;
  $("message-filter-all").setAttribute("aria-pressed",String(!onlyUnread));$("message-filter-unread").setAttribute("aria-pressed",String(onlyUnread));
  $("message-inbox-list").replaceChildren();$("message-inbox-pages").hidden=true;
  loading=true;sync();say("Loading messages…");const call=++seq;
  try{
   const [data,ctx]=await Promise.all([rpc("get_toolbox_issue_message_inbox_v2",{p_offset:offset,p_unread_only:onlyUnread}),rpc("get_toolbox_issue_message_context_v2")]);
   if(!valid(call))return;
   setContext(ctx);updateCount(data.unread);
   if(!Array.isArray(data.threads))throw Error("Invalid inbox response");
   const list=$("message-inbox-list");
   if(!data.threads.length)list.append(node("p","message-empty",onlyUnread?"No unread messages.":"No conversations yet."));
   for(const row of data.threads){
    const b=node("button","message-inbox-row");b.type="button";
    const count=Number(row.unread)||0;b.dataset.unread=String(count>0);
    const dot=node("span","message-inbox-dot");dot.setAttribute("aria-hidden","true");
    const main=node("span","message-inbox-main"),head=node("span","message-inbox-head");
    head.append(node("strong","",row.sender_name),node("span","message-inbox-date",fmt(row.updated_at)));
    main.append(head,node("span","message-inbox-category",row.subject||"Issue"),node("span","message-inbox-preview",row.last_sender+": "+row.preview));
    b.append(dot,main);if(count)b.append(node("span","message-row-count",String(count)));
    b.setAttribute("aria-label",(row.subject||"Issue")+" from "+row.sender_name+(count?", "+count+" unread":""));
    b.addEventListener("click",()=>void loadThread(row.id));list.append(b);
   }
   const total=Number(data.total)||0;
   $("message-inbox-pages").hidden=total<=30&&offset===0;
   $("message-prev-page").disabled=offset===0;$("message-next-page").disabled=offset+30>=total;
   $("message-page-info").textContent=total?String(offset+1)+"–"+Math.min(offset+30,total)+" of "+total:"0 messages";
   say(unread?unread+" unread message"+(unread===1?"":"s"):"");
  }catch(e){if(valid(call))say(errorText(e,"Unable to load Issue Messages. Refresh after the database update or try again."),true);}
  finally{if(valid(call)){loading=false;sync();}}
 }
 async function loadThread(id,preserve=false){
  if(!validSession()||!dialog.open||sending)return;
  show("thread");loading=true;thread=null;
  if(!preserve){$("message-reply-body").value="";replyKey=null;}
  $("message-thread-category").textContent="";$("message-thread-people").replaceChildren();$("message-thread-history").replaceChildren();
  $("message-thread-readonly").textContent="";$("message-reply-form").hidden=true;
  sync();say("Loading conversation…");const call=++seq;
  try{
   const data=await rpc("get_toolbox_issue_message_thread_v2",{p_thread_id:id});
   if(!valid(call))return;
   if(!data||data.id!==id||!Array.isArray(data.messages)||!Array.isArray(data.people))throw Error("Invalid conversation response");
   thread=data;updateCount(data.unread);
   $("message-thread-category").textContent=data.subject||"Issue";
   recipientSummary($("message-thread-people"),data.people,data.missing_family_accounts);
   const history=$("message-thread-history");
   for(const m of data.messages){
    const bubble=node("article","message-bubble");bubble.dataset.mine=String(m.mine===true);
    const head=node("div","message-bubble-head");head.append(node("strong","",m.author),node("span","",fmt(m.created_at)));
    bubble.append(head,node("p","message-bubble-body",m.body));history.append(bubble);
   }
   history.scrollTop=history.scrollHeight;
   $("message-reply-form").hidden=!data.can_reply;
   $("message-thread-readonly").textContent=data.can_reply?"":data.reason||"This conversation is read-only.";
   say("");
  }catch(e){if(valid(call)){thread=null;say(errorText(e,"Conversation unavailable. Return to Messages and refresh."),true);}}
  finally{if(valid(call)){loading=false;sync();}}
 }
 $("message-compose-form").addEventListener("submit",async e=>{
  e.preventDefault();if(!validSession()||sending||loading||!context?.can_send||!dialog.open||view!=="compose")return;
  const category=$("message-category").value,body=$("message-body").value.trim();
  if(!category.trim()||category.trim().length>120||!body)return;
  const call=++seq;composeKey??=crypto.randomUUID();sending=true;sync();say("Sending message…");
  try{
   const id=await rpc("send_toolbox_issue_message",{p_subject:category.trim(),p_body:body,p_request_id:composeKey});
   if(!valid(call))return;
   if(typeof id!=="string")throw Error("Send not confirmed");
   sending=false;resetDrafts();await loadThread(id);if(validSession()&&dialog.open&&thread?.id===id)say("Issue sent to all participants. Administrator email notification queued.");
  }catch(e){if(valid(call))say(errorText(e,"Send could not be confirmed. Your draft is kept; retry to check delivery."),true);}
  finally{if(valid(call)){sending=false;sync();}}
 });
 $("message-reply-form").addEventListener("submit",async e=>{
  e.preventDefault();if(!validSession()||sending||loading||!thread?.can_reply||!dialog.open||view!=="thread")return;
  const body=$("message-reply-body").value.trim(),id=thread.id;if(!body)return;
  const call=++seq;replyKey??=crypto.randomUUID();sending=true;sync();say("Sending reply to everyone…");
  try{
   const result=await rpc("reply_toolbox_issue_message",{p_thread_id:id,p_body:body,p_request_id:replyKey});
   if(!valid(call))return;
   if(result!==id)throw Error("Reply not confirmed");
   sending=false;replyKey=null;$("message-reply-body").value="";await loadThread(id);if(validSession()&&dialog.open&&thread?.id===id)say("Reply sent to all participants.");
  }catch(e){if(valid(call))say(errorText(e,"Reply could not be confirmed. Your draft is kept; retry to check delivery."),true);}
  finally{if(valid(call)){sending=false;sync();}}
 });
 for(const id of ["message-category","message-body"]){$(id).addEventListener("input",()=>{composeKey=null;sync();});$(id).addEventListener("change",()=>{composeKey=null;sync();});}
 $("message-reply-body").addEventListener("input",()=>{replyKey=null;sync();});
 $("profile-message-send").addEventListener("click",()=>void openCompose());$("profile-message-read").addEventListener("click",()=>void openInbox());
 $("message-new-compose").addEventListener("click",()=>void openCompose());
 el("issue-admin-messages").addEventListener("click",()=>void openInbox());
 $("compose-open-inbox").addEventListener("click",()=>void openInbox());
 $("scoutmaster-message-close").addEventListener("click",close);$("message-compose-cancel").addEventListener("click",close);
 dialog.addEventListener("cancel",e=>{e.preventDefault();close();});
 $("message-back-inbox").addEventListener("click",()=>{if(mayLeave()){resetDrafts();void loadInbox();}});
 $("message-thread-refresh").addEventListener("click",()=>{if(thread&&!sending)void loadThread(thread.id,true);});
 $("message-inbox-refresh").addEventListener("click",()=>void loadInbox());
 $("message-filter-all").addEventListener("click",()=>{onlyUnread=false;offset=0;void loadInbox();});
 $("message-filter-unread").addEventListener("click",()=>{onlyUnread=true;offset=0;void loadInbox();});
 $("message-prev-page").addEventListener("click",()=>{offset=Math.max(0,offset-30);void loadInbox();});
 $("message-next-page").addEventListener("click",()=>{offset+=30;void loadInbox();});
 document.addEventListener("visibilitychange",()=>{if(!document.hidden)void refreshCount();});
 return {start,reset,refreshCount};
};
