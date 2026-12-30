"use strict";
// Explicitly invited, continuously checked, supervised rooms. No direct-message endpoint.
window.createBasecampManagedChat=function({client,el,getUnit,getGeneration,onAvailability,onRoomSelection=()=>{},pageState}){
 const panel=el("chat-rooms-panel"),list=el("cr-messages"),picker=el("pc-room-list"),text=el("cr-message"),form=el("cr-form");
 const make=(tag,cls,value)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(value!==undefined)n.textContent=value;return n;};
 let refreshPending=false;
 let unit=null,gen=null,epoch=0,seq=0,poll=null,active=false,busy=false,checking=false,rooms=[],selected=null,rows=[],retry=null,roomListKey=null,roomUnread={};
 const actions=window.createBasecampCommunicationActions({client,getUnit,getGeneration,
  canAct:()=>session()&&active&&!busy&&!checking&&!panel.hidden,
  onClose(){refreshPending=true;schedule();},
  onChanged({id,deleted,entry}){rows=deleted?rows.filter(row=>row.id!==id):rows.map(row=>row.id===id&&entry?entry:row);paint();refreshPending=true;}
 });
 function showSelected(){
  const room=rooms.find(r=>r.id===selected);
  el("cr-managed-conversation").hidden=!active||!room;
  el("cr-current-title").textContent=room?.name||"";
 }
 function say(value,error=false){const n=el("cr-status");n.textContent=value;n.dataset.error=String(error);}
 function session(e=epoch){return e===epoch&&unit&&unit===getUnit()&&gen===getGeneration();}
 function valid(s,e,id){return session(e)&&active&&!panel.hidden&&s===seq&&id===selected;}
 function controls(){
  const safe=active&&rooms.some(r=>r.id===selected&&r.available);
  text.disabled=!safe||busy;el("cr-send").disabled=!safe||busy;for(const b of picker.querySelectorAll("button"))b.disabled=busy;el("cr-older").disabled=busy;el("cr-older").hidden=!safe||rows.length<50;
 }
 function clearConversation(){
  actions.reset();
  seq++;selected=null;rows=[];retry=null;text.value="";list.replaceChildren();el("cr-members").textContent="";
  participantNames=[];el("cr-counts").textContent="";el("cr-avatars").replaceChildren();controls();
 }
 let participantNames=[];
 function avatar(name){
  const words=String(name||"").trim().split(/\s+/);
  const initials=[words[0],words.length>1?words.at(-1):""].map(w=>Array.from(w)[0]||"").join("").toUpperCase();
  const badge=make("span","pc-participant-avatar",initials||"?");
  badge.title=name||"Member";
  badge.dataset.tone=String(Math.max(0,participantNames.indexOf(name))%4);
  badge.setAttribute("aria-hidden","true");
  return badge;
 }
 function paint(reset=false){
  const atBottom=list.scrollHeight-list.scrollTop-list.clientHeight<80,top=list.scrollTop,previous=list.scrollHeight;
  list.replaceChildren();
  if(!rows.length)list.append(make("p","small","No messages yet."));
  let previousDay="",previousMessage=null;
  for(const r of rows.slice().reverse()){
   const day=new Date(r.created_at).toLocaleDateString();if(day!==previousDay){const separator=make("div","pc-date-separator",day);list.append(separator);previousDay=day;previousMessage=null;}
   const card=make("article","pc-bubble"),head=make("div","pc-entry-head");
   // Room messages expose display names. Avoid grouping ambiguous names.
   const same=previousMessage&&r.mine===previousMessage.mine&&r.name===previousMessage.name&&
    (r.mine||(r.name&&participantNames.indexOf(r.name)>=0&&participantNames.indexOf(r.name)===participantNames.lastIndexOf(r.name)));
   card.dataset.grouped=String(!!same);
   previousMessage=r;
   card.dataset.mine=String(!!r.mine);card.dataset.messageId=String(r.id);
   if(!r.mine&&!same)card.append(avatar(r.name));
   const date=new Date(r.created_at);
   const time=make("time","",date.toLocaleTimeString([],{hour:"numeric",minute:"2-digit"}));
   time.title=date.toLocaleString();
   head.append(make("strong","",r.mine?"You":r.name||"Member"),time);
   if(r.edited_at)head.append(make("span","pc-edited","Edited"));
   card.append(head,make("p","pc-body",r.body||""));
   if(r.can_manage===true){const footer=make("footer","pc-message-actions");actions.attach(footer,r,{kind:"chat",roomId:selected});card.append(footer);}
   list.append(card);
  }
  list.scrollTop=reset||atBottom?list.scrollHeight:Math.max(0,top+list.scrollHeight-previous);
 }
 function paintRooms(){
  const choices=rooms;
  const key=JSON.stringify(choices.map(r=>[r.id,r.name,!!r.available]));
  if(key!==roomListKey){
   roomListKey=key;picker.replaceChildren();
   if(!choices.length)picker.append(make("p","pc-room-empty","No assigned chats"));
   for(const r of choices){
    const b=make("button","pc-room-link");b.type="button";b.dataset.roomId=r.id;
    const label=make("span","pc-room-name",r.name),badge=make("span","pc-unread-badge pc-room-unread","0");badge.hidden=true;badge.setAttribute("aria-hidden","true");b.append(label,badge);
    if(!r.available)b.append(make("small","pc-room-locked","Locked"));
    b.addEventListener("click",()=>onRoomSelection(r.id));picker.append(b);
   }
  }
  for(const b of picker.querySelectorAll("button")){
   b.disabled=busy;
   const room=choices.find(r=>r.id===b.dataset.roomId),badge=b.querySelector(".pc-room-unread");
   const n=room?.available&&Number.isSafeInteger(roomUnread[room.id])?roomUnread[room.id]:0;
   if(badge){badge.textContent=n>99?"99+":String(n);badge.hidden=n===0;}
   if(room)b.setAttribute("aria-label",room.name+(n?", "+n+" unread messages":"")+(!room.available?", locked":""));
   if(active&&b.dataset.roomId===selected)b.setAttribute("aria-current","page");
   else b.removeAttribute("aria-current");
  }
 }
 async function readRoom(older=false){
  if(!selected||!rooms.some(r=>r.id===selected&&r.available))return;
  const e=epoch,s=seq,id=selected;
  try{
   const {data,error}=await client.rpc("read_toolbox_chat_room",{p_unit_id:unit,p_room_id:id,p_before:older?rows.at(-1)?.id??null:null,p_review:false});
   if(!valid(s,e,id))return;if(error||!Array.isArray(data?.messages)||!Array.isArray(data?.members))throw error||Error();
   const wasEmpty=!rows.length,previous=JSON.stringify(rows),merged=new Map(rows.map(r=>[r.id,r]));for(const r of data.messages)merged.set(r.id,r);
   rows=Array.from(merged.values()).sort((a,b)=>b.id-a.id).slice(0,1000);
   if(rows.length){
    const known=new Set(rows.map(r=>String(r.id)));
    const {data:current,error:syncError}=await client.rpc("sync_toolbox_chat_messages",{p_unit_id:unit,p_room_id:id,p_ids:rows.map(r=>r.id),p_review:false});
    if(!valid(s,e,id))return;
    if(syncError?.code!=="PGRST202"){
     if(syncError||!Array.isArray(current))throw syncError||Error();
     rows=current.filter(row=>known.has(String(row.id))).sort((a,b)=>b.id-a.id);
    }
   }
   const members=el("cr-members");members.replaceChildren();
   const names=data.members.map(m=>m.name+(m.supervisor?" (verified leader)":""));
   const roster=make("span","pc-participant-names","Participants: "+names.join(", "));members.append(roster);
   const namesChanged=JSON.stringify(participantNames)!==JSON.stringify(data.members.map(m=>m.name));
   participantNames=data.members.map(m=>m.name);
   const count=participantNames.length,leaders=data.members.filter(m=>m.supervisor).length;
   el("cr-counts").textContent=count+" participant"+(count===1?"":"s")+" · "+leaders+" verified leader"+(leaders===1?"":"s");
   const avatars=el("cr-avatars");
   avatars.replaceChildren(...participantNames.slice(0,4).map(avatar));
   if(count>4)avatars.append(make("span","pc-participant-avatar","+"+(count-4)));
   if(previous!==JSON.stringify(rows)||wasEmpty||namesChanged)paint(wasEmpty);
   // Never acknowledge a background, older-page, closed-room or admin-review request.
   if(!older&&!document.hidden&&valid(s,e,id)&&rows.length){
    const through=rows[0].id;
    if(Number.isSafeInteger(through)&&through>0)document.dispatchEvent(new CustomEvent("basecamp:managed-chat-viewed",{detail:{roomId:id,through}}));
   }
   say("");
  }catch(error){
   if(valid(s,e,id)){clearConversation();paintRooms();showSelected();say(error?.message==="Room unavailable or supervision requirement not met"?"Room locked or access removed. Contact an administrator.":"Unable to verify room access. Conversation hidden until the next refresh.",true);}
  }finally{if(session(e)&&active)controls();}
 }
 function schedule(){clearTimeout(poll);poll=null;if(session()&&!document.hidden)poll=setTimeout(()=>void refresh(),refreshPending&&!checking&&!busy&&!actions.isActive()?0:active?5000:30000);}
 async function refresh(){
  if(!session()||checking||busy||document.hidden||actions.isActive()){schedule();return;}
  refreshPending=false;checking=true;const e=epoch;
  try{
   const {data,error}=await client.rpc("list_toolbox_chat_rooms",{p_unit_id:unit});
   if(!session(e))return;if(error||!Array.isArray(data))throw error||Error();
   rooms=data;
   if(active){
    if(selected){
     const room=rooms.find(r=>r.id===selected);
     if(!room){clearConversation();say("Room access removed.",true);}
     else if(!room.available&&(rows.length||text.value||participantNames.length)){const locked=selected;clearConversation();selected=locked;seq++;}
    }
    if(!selected&&rooms.some(r=>r.available)){const saved=pageState?.get("chat-room");selected=rooms.find(r=>r.id===saved&&r.available)?.id||rooms.find(r=>r.available).id;seq++;}
    paintRooms();controls();showSelected();
    if(rooms.some(r=>r.id===selected&&r.available))await readRoom();
    else if(selected)say("This room is locked. Contact an administrator.",true);
    else if(!rooms.length)say("No rooms are assigned to your account.");else if(rooms.every(r=>!r.available))say("Assigned rooms are locked until supervision requirements are restored.",true);
   }else paintRooms();
   if(session(e))onAvailability(rooms.length>0);
  }catch{
   if(session(e)){rooms=[];clearConversation();if(active){showSelected();say("Unable to verify assigned room membership. Automatically retrying.",true);}paintRooms();onAvailability(false);}
  }finally{if(e===epoch){checking=false;controls();schedule();}}
 }
 function close(){if(!active)return;active=false;busy=false;clearConversation();paintRooms();showSelected();say("");schedule();}
 function reset(){refreshPending=false;roomUnread={};epoch++;clearTimeout(poll);poll=null;unit=null;gen=null;active=false;busy=false;checking=false;rooms=[];clearConversation();paintRooms();say("");}
 function start(){reset();unit=getUnit();gen=getGeneration();if(unit)void refresh();}
 function open(roomId=null){
  if(!session()||active)return;
  active=true;clearConversation();
  if(rooms.some(r=>r.id===roomId&&r.available))selected=roomId;
  else selected=rooms.find(r=>r.available)?.id||null;
  if(selected)pageState?.set("chat-room",selected);
  seq++;paintRooms();controls();showSelected();say("Checking room access…");void refresh();
 }
 function selectRoom(id){
  if(!session()||!active||busy||id===selected||!actions.canSwitch())return;
  if(!rooms.some(r=>r.id===id))return;
  if(text.value.trim()&&!window.confirm("Discard your unsent message?"))return;
  clearConversation();selected=id;pageState?.set("chat-room",id);seq++;paintRooms();controls();showSelected();
  if(rooms.some(r=>r.id===selected&&r.available)){say("Loading chat…");void readRoom();}
  else say("This room is locked. Contact an administrator.",true);
 }
 el("cr-older").addEventListener("click",()=>{if(!busy&&!checking)void readRoom(true);});
 form.addEventListener("submit",async event=>{
  event.preventDefault();if(!session()||!active||busy||checking||!selected||!rooms.some(r=>r.id===selected&&r.available))return;
  const body=text.value.trim();if(!body||body.length>2000||new TextEncoder().encode(body).length>4000){say("Enter up to 2,000 characters (4,000 bytes).",true);return;}
  const e=epoch,s=seq,id=selected,request=retry?.body===body?retry.id:crypto.randomUUID();retry={body,id:request};busy=true;controls();say("Sending…");
  try{
   const {error}=await client.rpc("send_toolbox_chat_room",{p_unit_id:unit,p_room_id:id,p_body:body,p_request_id:request});
   if(!valid(s,e,id))return;if(error)throw error;text.value="";retry=null;await readRoom();if(valid(s,e,id))list.scrollTop=list.scrollHeight;
  }catch(error){if(valid(s,e,id)){if(error?.message==="Room unavailable or supervision requirement not met"){clearConversation();paintRooms();showSelected();say("Room locked or access removed.",true);}else say("Message could not be sent. Retry or contact an administrator.",true);}}
  finally{if(session(e)){busy=false;controls();schedule();}}
 });
 text.addEventListener("input",()=>{if(retry?.body!==text.value.trim())retry=null;});
 document.addEventListener("basecamp:communication-unread",event=>{roomUnread=event.detail?.rooms||{};paintRooms();});
 document.addEventListener("visibilitychange",()=>{if(document.hidden){clearTimeout(poll);poll=null;}else if(session())void refresh();});
 function reconcile(){refreshPending=true;if(!checking&&!busy)void refresh();}
 return {start,open,close,reset,refresh,reconcile,selectRoom,canSwitch:()=>!busy&&actions.canSwitch()&&(!active||!text.value.trim()||window.confirm("Discard your unsent message?"))};
};

window.createBasecampChatAdmin=function({client,el,getUnit,getGeneration,onSaved}){
 const panel=el("chat-admin-panel"),form=el("ca-room-form"),roster=el("ca-member-list"),list=el("ca-room-list"),posts=el("ca-post-list"),review=el("ca-review"),reviewList=el("ca-review-list");
 const make=(tag,cls,value)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(value!==undefined)n.textContent=value;return n;};
 let seq=0,active=false,busy=false,model=null,editing=null,draft=new Map(),reviewId=null,reviewRows=[],postRows=[],morePosts=false;
 const entryActions=window.createBasecampCommunicationActions({client,getUnit,getGeneration,
  canAct:()=>active&&!busy&&!panel.hidden,
  onClose(){if(active&&reviewId&&!busy)void syncReviewEntries();},
  onChanged({id,deleted,entry}){reviewRows=deleted?reviewRows.filter(row=>row.id!==id):reviewRows.map(row=>row.id===id&&entry?entry:row);paintReview();onSaved();}
 });
 const picker=el("ca-member-picker"),choices=el("ca-member-choices"),search=el("ca-search"),role=el("ca-role");
 const roleKey=a=>a.staff?"leader":a.member_type==="youth"?"scout":"parent";
 const roleLabel=a=>({leader:"Adult Leader",scout:"Scout",parent:"Parent / Guardian"})[roleKey(a)];
 const today=()=>new Date().toLocaleDateString("en-CA",{timeZone:"America/New_York"});
 function say(value,error=false){const n=el("ca-status");n.textContent=value;n.dataset.error=String(error);}
 function valid(s,u,g){return active&&!panel.hidden&&seq===s&&u===getUnit()&&g===getGeneration();}
 function button(label,action,cls="secondary"){const b=make("button",cls,label);b.type="button";b.disabled=busy;b.addEventListener("click",action);return b;}
 function controls(){for(const b of panel.querySelectorAll("button,input,select"))b.disabled=busy||b.dataset.caDisabled==="true";el("ca-new").disabled=busy||!model;el("ca-more-posts").hidden=!morePosts;}
 function reset(){entryActions.reset();seq++;active=false;busy=false;model=null;editing=null;draft=new Map();reviewId=null;reviewRows=[];postRows=[];morePosts=false;form.hidden=true;review.hidden=true;roster.replaceChildren();choices.replaceChildren();picker.open=false;list.replaceChildren();posts.replaceChildren();reviewList.replaceChildren();say("");controls();}
 function paintRooms(){
  list.replaceChildren();if(!model.rooms.length)list.append(make("p","small","No managed rooms yet."));
  for(const room of model.rooms){
   const row=make("article","ca-room-row"),left=make("div","ca-room-label");
   left.append(make("strong","",room.name),make("small","",room.members.length+" participants · "+(!room.active?"Paused":room.available?"Supervised / available":"Locked — supervision required")));
   const actions=make("div","ca-actions");actions.append(button("Edit",()=>edit(room)),button("Review",()=>void reviewRoom(room)));
   if(room.active)actions.append(button("Pause",()=>void pause(room)));
   actions.append(button("Delete",()=>void deleteRoom(room),"secondary ca-delete"));
   row.append(left,actions);list.append(row);
  }
 }
 function paintPosts(){
  posts.replaceChildren();if(!postRows.length)posts.append(make("p","small","No posts."));
  for(const r of postRows){
   const row=make("article","ca-post-row"),head=make("div","ca-post-head");
   head.append(make("strong","",r.name),make("small","",new Date(r.created_at).toLocaleString()));
   row.append(head,make("p","pc-body",r.body));
   if(r.removed_at)row.append(make("p","small","Removed — "+r.reason));
   else row.append(button("Delete post",()=>void removePost(r),"secondary ca-delete"));
   posts.append(row);
  }
  el("ca-more-posts").hidden=!morePosts;
 }
 async function reloadPosts(older=false){
  const u=getUnit(),g=getGeneration(),s=seq;
  const {data,error}=await client.rpc("list_toolbox_post_moderation",{p_unit_id:u,p_before:older?postRows.at(-1)?.id??null:null});
  if(!valid(s,u,g))return;if(error||!Array.isArray(data))throw error||Error();
  postRows=older?postRows.concat(data):data;morePosts=data.length===50&&postRows.length<1000;paintPosts();
 }
 async function open(){
  reset();active=true;const u=getUnit(),g=getGeneration(),s=seq;if(!u)return;busy=true;controls();say("Loading communication administration…");
  try{
   const {data,error}=await client.rpc("get_toolbox_chat_admin",{p_unit_id:u});
   if(!valid(s,u,g))return;if(error||!Array.isArray(data?.accounts)||!Array.isArray(data?.rooms))throw error||Error();model=data;paintRooms();await reloadPosts();if(valid(s,u,g))say("");
  }catch{if(valid(s,u,g))say("Unable to load administration. Confirm database deployment and administrator access.",true);}
  finally{if(valid(s,u,g)){busy=false;controls();}}
 }
 function accountDraft(account, previous){
  const verified=account.staff&&(previous?.verified_until==="infinity"||previous?.verified_until>=today());
  return {member_id:account.member_id,profile_id:account.profile_id,verified_until:verified?"infinity":null,female_supervisor:!!verified&&previous?.female_supervisor===true};
 }
 function original(account){
  return editing?.members.find(m=>m.member_id===account.member_id&&m.profile_id===account.profile_id);
 }
 function paintChoices(){
  const query=search.value.trim().toLowerCase(),selectedRole=role.value;
  const eligible=model.accounts.filter(a=>(!selectedRole||roleKey(a)===selectedRole)&&a.name.toLowerCase().includes(query));
  choices.replaceChildren();
  for(const account of eligible){
   const label=make("label","ca-choice"),checkbox=make("input");
   const assigned=draft.has(account.member_id);
   checkbox.type="checkbox";checkbox.checked=assigned;checkbox.disabled=busy||assigned;checkbox.dataset.caDisabled=String(assigned);
   label.append(checkbox,make("span","",account.name+" · "+roleLabel(account)));
   if(assigned)label.append(make("small","",original(account)?"Already assigned":"Selected"));
   checkbox.addEventListener("change",()=>{
    if(busy||draft.has(account.member_id)||!checkbox.checked)return;
    draft.set(account.member_id,accountDraft(account,original(account)));
    const previousIndex=Array.from(choices.children).indexOf(label);
    paintRoster();paintChoices();
    const next=Array.from(choices.children).slice(previousIndex+1).map(row=>row.querySelector("input")).find(input=>!input.disabled);
    (next||search).focus();
   });
   choices.append(label);
  }
  if(!eligible.length)choices.append(make("p","small","No eligible members match."));
 }
 function paintRoster(){
  roster.replaceChildren();
  for(const a of model.accounts){
   const current=draft.get(a.member_id);
   if(current?.profile_id!==a.profile_id)continue;
   const row=make("div","ca-member-row"),header=make("div","ca-selected-member"),extra=make("div","ca-verification");
   const remove=button("Remove",()=>{draft.delete(a.member_id);paintRoster();paintChoices();picker.querySelector("summary").focus();});
   remove.setAttribute("aria-label","Remove "+a.name);
   header.append(make("strong","",a.name+" · "+roleLabel(a)),remove);row.append(header);
   if(a.staff){
    const verify=make("input");verify.type="checkbox";verify.checked=!!current.verified_until;
    if(verify.checked)extra.append(make("p","small","Verified until manually revoked or leader eligibility changes."));
    const vlabel=make("label","ca-check");vlabel.append(verify,make("span","","Verified registered leader, 21+, current SYT"));extra.append(vlabel);
    const female=make("input");female.type="checkbox";female.checked=!!current.female_supervisor;female.disabled=!verify.checked;female.dataset.caDisabled=String(!verify.checked);
    const flabel=make("label","ca-check");flabel.append(female,make("span","","Verified female adult leader"));extra.append(flabel);
    verify.addEventListener("change",()=>{const r=draft.get(a.member_id);r.verified_until=verify.checked?"infinity":null;r.female_supervisor=false;paintRoster();});
    female.addEventListener("change",()=>{draft.get(a.member_id).female_supervisor=female.checked;});
   }
   row.append(extra);roster.append(row);
  }
  el("ca-selected").textContent=draft.size+" selected";
 }
 function edit(room=null){
  if(busy||!model)return;
  editing=room;draft=new Map();
  // Exclude revoked accounts from the replacement roster; historical messages are retained.
  for(const r of room?.members||[]){
   const account=model.accounts.find(a=>a.member_id===r.member_id&&a.profile_id===r.profile_id);
   if(!account)continue;
   draft.set(r.member_id,accountDraft(account,r));
  }
  el("ca-name").value=room?.name||"";el("ca-active").checked=room?.active??true;el("ca-female-required").checked=room?.female_required??true;
  el("ca-attest").checked=false;search.value=role.value="";picker.open=false;el("ca-form-heading").textContent=room?"Edit Chat Room":"Create Chat Room";form.hidden=false;review.hidden=true;paintRoster();paintChoices();say("");
 }
 async function save(){
  if(busy||!model||form.hidden)return;
  const name=el("ca-name").value.trim(),enabled=el("ca-active").checked,requireFemale=el("ca-female-required").checked;
  if(!name||!el("ca-attest").checked){say("Enter a room name and confirm the safeguarding review.",true);return;}
  const members=Array.from(draft.values()),verified=members.filter(m=>m.verified_until==="infinity");
  if(enabled&&(verified.length<2||(requireFemale&&!verified.some(m=>m.female_supervisor)))){say("Select at least two verified registered leaders, 21+, with current training, including a verified female leader when required. To revoke a leader without enough remaining supervision, uncheck Active and save.",true);return;}
  const u=getUnit(),g=getGeneration(),s=seq;busy=true;controls();say("Saving room…");
  try{
   const {error}=await client.rpc("save_toolbox_chat_room",{p_unit_id:u,p_room_id:editing?.id||null,p_expected_version:editing?.version||0,p_name:name,p_active:enabled,p_female_required:requireFemale,p_members:members});
   if(!valid(s,u,g))return;if(error)throw error;form.hidden=true;onSaved();await open();
  }catch(error){if(valid(s,u,g))say(error?.message||"Unable to save room.",true);}
  finally{if(valid(s,u,g)){busy=false;controls();}}
 }
 async function pause(room){
  if(busy||!window.confirm("Pause "+room.name+"? Members will lose access; the administrator review history is retained."))return;
  const u=getUnit(),g=getGeneration(),s=seq;busy=true;controls();
  try{const {error}=await client.rpc("pause_toolbox_chat_room",{p_unit_id:u,p_room_id:room.id,p_expected_version:room.version});if(!valid(s,u,g))return;if(error)throw error;onSaved();await open();}
  catch(error){if(valid(s,u,g))say(error?.message||"Unable to pause room.",true);}
  finally{if(valid(s,u,g)){busy=false;controls();}}
 }
 async function deleteRoom(room){
  if(busy)return;
  if(!form.hidden&&!window.confirm("Discard unsaved room settings?"))return;
  if(!window.confirm("Permanently delete \""+room.name+"\" and all its messages? This cannot be undone in Basecamp. If the history contains a safeguarding concern or must be preserved, cancel and pause the room instead."))return;
  const u=getUnit(),g=getGeneration(),s=seq;busy=true;controls();say("Deleting room…");
  try{
   const {data,error}=await client.rpc("delete_toolbox_chat_room",{p_unit_id:u,p_room_id:room.id,p_expected_version:room.version});
   if(!valid(s,u,g))return;if(error||data!==true)throw error||Error("Deletion could not be confirmed.");
   // Remove the deleted room and its review immediately, even if a later refresh fails.
   model.rooms=model.rooms.filter(r=>r.id!==room.id);reviewId=null;reviewRows=[];reviewList.replaceChildren();review.hidden=true;form.hidden=true;editing=null;draft.clear();paintRooms();onSaved();say("Chat room permanently deleted.");
  }catch(error){if(valid(s,u,g))say(error?.message||"Unable to delete room. Refresh before retrying.",true);}
  finally{if(valid(s,u,g)){busy=false;controls();}}
 }
 function paintReview(){
  reviewList.replaceChildren();
  for(const r of reviewRows){
   const row=make("article","ca-post-row");row.dataset.messageId=String(r.id);
   row.append(make("strong","",r.name+" · "+new Date(r.created_at).toLocaleString()),make("p","pc-body",r.body));
   if(r.edited_at)row.append(make("span","pc-edited","Edited"));
   const footer=make("footer","pc-message-actions");entryActions.attach(footer,r,{kind:"chat",roomId:reviewId,review:true});if(footer.childElementCount)row.append(footer);reviewList.append(row);
  }
  if(!reviewRows.length)reviewList.append(make("p","small","No messages."));
 }
 async function syncReviewEntries(){
  if(busy||!reviewId||!reviewRows.length)return;
  const u=getUnit(),g=getGeneration(),s=seq,id=reviewId,ids=reviewRows.map(row=>row.id),known=new Set(ids.map(String));
  busy=true;controls();
  try{
   const {data,error}=await client.rpc("sync_toolbox_chat_messages",{p_unit_id:u,p_room_id:id,p_ids:ids,p_review:true});
   if(!valid(s,u,g)||id!==reviewId)return;
   if(error||!Array.isArray(data))throw error||Error();reviewRows=data.filter(row=>known.has(String(row.id))).sort((a,b)=>b.id-a.id);paintReview();
  }catch{if(valid(s,u,g)&&id===reviewId)say("Unable to refresh message history. Reopen the room review to try again.",true);}
  finally{if(valid(s,u,g)){busy=false;controls();}}
 }
 async function reviewRoom(room,older=false){
  if(busy)return;
  entryActions.reset();
  if(!older){reviewId=room.id;reviewRows=[];reviewList.replaceChildren();el("ca-review-title").textContent=room.name+" — Review";review.hidden=false;form.hidden=true;}
  const u=getUnit(),g=getGeneration(),s=seq;busy=true;controls();
  try{
   const {data,error}=await client.rpc("read_toolbox_chat_room",{p_unit_id:u,p_room_id:reviewId,p_before:older?reviewRows.at(-1)?.id??null:null,p_review:true});
   if(!valid(s,u,g))return;if(error||!Array.isArray(data?.messages))throw error||Error();
   reviewRows=older?reviewRows.concat(data.messages):data.messages;paintReview();
   el("ca-review-more").hidden=data.messages.length!==50;say("");
  }catch{if(valid(s,u,g))say("Unable to review room history.",true);}
  finally{if(valid(s,u,g)){busy=false;controls();}}
 }
 async function removePost(row){
  if(busy)return;const reason=window.prompt("Reason for removing this post (administrative record retained):");if(reason===null||!reason.trim())return;
  if(reason.trim().length>500){say("Use a reason of up to 500 characters.",true);return;}
  if(!window.confirm("Remove the post and its comments from the member feed? The original will be retained for safeguarding review."))return;
  const u=getUnit(),g=getGeneration(),s=seq;busy=true;controls();
  try{const {error}=await client.rpc("remove_toolbox_post",{p_unit_id:u,p_post_id:row.id,p_reason:reason.trim()});if(!valid(s,u,g))return;if(error)throw error;await reloadPosts();if(valid(s,u,g))say("Post removed from the member feed.");}
  catch(error){if(valid(s,u,g))say(error?.message||"Unable to remove post.",true);}
  finally{if(valid(s,u,g)){busy=false;controls();}}
 }
 el("ca-new").addEventListener("click",()=>edit());search.addEventListener("input",paintChoices);role.addEventListener("change",paintChoices);
 el("ca-room-form").addEventListener("submit",e=>{e.preventDefault();void save();});
 el("ca-cancel").addEventListener("click",()=>{form.hidden=true;draft.clear();});
 el("ca-refresh").addEventListener("click",()=>{if(!busy&&(form.hidden||window.confirm("Discard unsaved room settings?")))void open();});
 el("ca-review-close").addEventListener("click",()=>{if(!entryActions.canSwitch())return;entryActions.reset();review.hidden=true;reviewId=null;reviewRows=[];reviewList.replaceChildren();});
 el("ca-review-more").addEventListener("click",()=>{const room=model?.rooms.find(r=>r.id===reviewId);if(room)void reviewRoom(room,true);});
 el("ca-more-posts").addEventListener("click",async()=>{if(busy)return;const u=getUnit(),g=getGeneration(),s=seq;busy=true;controls();try{await reloadPosts(true);}catch{if(valid(s,u,g))say("Unable to load older posts.",true);}finally{if(valid(s,u,g)){busy=false;controls();}}});
 return {open,reset,canLeave(){return !busy&&entryActions.canSwitch()&&(form.hidden||window.confirm("Discard unsaved room settings?"));}};
};
