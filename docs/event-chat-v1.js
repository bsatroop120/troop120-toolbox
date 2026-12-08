"use strict";
// Event discussions are isolated from the general chat list. Membership and
// every read/write are checked by RPC; the browser never chooses a sender.
window.createBasecampEventChat=function({client,getUnit,getGeneration,getActor}){
 const make=(tag,cls="",text="")=>{const node=document.createElement(tag);node.className=cls;if(text)node.textContent=text;return node;};
 const button=(text,fn,cls="secondary")=>{const b=make("button",cls,text);b.type="button";b.addEventListener("click",fn);return b;};
 const key=e=>window.BasecampRSVPRules.key(e);
 const dayYear=e=>{const d=new Date(e.starts_at);if(!Number.isFinite(+d))return null;const p=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",year:"numeric",month:"numeric"}).formatToParts(d);const y=Number(p.find(x=>x.type==="year").value),m=Number(p.find(x=>x.type==="month").value);return y-(m<8?1:0);};
 const dialog=make("dialog","event-chat-flyout");dialog.id="event-chat-flyout";dialog.setAttribute("aria-labelledby","event-chat-title");
 const header=make("header","event-chat-header"),heading=make("div"),title=make("h2","","Event Chat"),subtitle=make("p");title.id="event-chat-title";heading.append(title,subtitle);
 const headerMenu=make("details","event-chat-menu"),headerDots=make("summary","pc-entry-dots","•••"),headerChoices=make("div","event-chat-menu-items");headerDots.setAttribute("aria-label","Discussion options");headerMenu.append(headerDots,headerChoices);
 const closeBtn=button("Close",()=>close());header.append(heading,headerMenu,closeBtn);
 const top=make("div","event-chat-compose"),status=make("p","event-chat-status");status.setAttribute("role","status");status.setAttribute("aria-live","polite");
 const form=make("form","event-chat-form"),reply=make("div","event-chat-reply"),replyLabel=make("span");reply.append(replyLabel,button("Cancel",()=>clearReply()));reply.hidden=true;
 const field=make("textarea");field.rows=3;field.maxLength=2000;field.placeholder="Add a note, question or feedback…";field.setAttribute("aria-label","Event message");
 const post=make("button","","Post");post.type="submit";const formActions=make("div","event-chat-form-actions");formActions.append(post);form.append(reply,field,formActions);
 const order=make("div","event-chat-order","All messages · Newest first"),list=make("div","event-chat-messages"),older=button("Load older messages",()=>void load(true));
 older.hidden=true;list.setAttribute("role","region");list.setAttribute("aria-label","Event discussion messages");top.append(status,form);dialog.append(header,top,order,list,older);document.body.append(dialog);
 let supervisorDialog=null,context=null,model=null,rows=[],replyId=null,requestId=null,busy=false,reading=false,more=false,timer=null,countTimer=null,countBusy=false,serial=0,countSerial=0,source=null,detail=null;
 const tracked=new Map(),counts=new Map();
 function valid(c=context){return !!c&&c===context&&c.unit===getUnit()&&c.generation===getGeneration()&&c.actor===getActor()&&dialog.open;}
 function args(c=context){return {p_unit_id:c.unit,p_event_key:c.key,p_year:c.year};}
 function say(text,error=false){status.textContent=text;status.dataset.error=String(error);}
 function clearReply(){replyId=null;reply.hidden=true;replyLabel.textContent="";requestId=null;}
 function canClose(){return !busy&&(!field.value.trim()||window.confirm("Discard your unsent event message?"));}
 function reset(){if(supervisorDialog?.open)supervisorDialog.close();supervisorDialog=null;serial++;countSerial++;clearTimeout(timer);clearTimeout(countTimer);timer=null;countTimer=null;countBusy=false;tracked.clear();counts.clear();context=null;model=null;rows=[];more=false;reading=false;busy=false;field.value="";clearReply();headerMenu.open=false;list.replaceChildren();say("");subtitle.textContent="";if(dialog.open)dialog.close();if(detail){detail.remove();detail=null;}source=null;}
 function close(){if(!canClose())return;const restore=source;serial++;clearTimeout(timer);context=null;model=null;rows=[];more=false;reading=false;busy=false;field.value="";clearReply();headerMenu.open=false;list.replaceChildren();say("");subtitle.textContent="";if(dialog.open)dialog.close();source=null;if(restore?.isConnected)restore.focus();}
 dialog.addEventListener("cancel",e=>{e.preventDefault();close();});
 dialog.addEventListener("click",e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close();}});
 function date(value){const d=new Date(value);return Number.isFinite(+d)?d.toLocaleString("en-US",{timeZone:"America/New_York",month:"short",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit"}):"";}
 function paintCount(k){const buttons=tracked.get(k);if(!buttons)return;for(const b of buttons){if(!b.isConnected){buttons.delete(b);continue;}const n=counts.get(k)||0;b.querySelector(".event-chat-count").textContent=n>99?"99+":String(n||"");b.dataset.unread=String(n>0);b.setAttribute("aria-label","Event Chat"+(n?" ("+n+" unread)":""));}}
 function scheduleCounts(){clearTimeout(countTimer);if(getUnit()&&!document.hidden&&tracked.size)countTimer=setTimeout(()=>void refreshCounts(),30000);}
 async function refreshCounts(){
  if(countBusy)return;clearTimeout(countTimer);const unit=getUnit(),generation=getGeneration(),actor=getActor(),ticket=countSerial;if(!unit||!actor)return;
  for(const [k,buttons] of tracked){for(const b of buttons)if(!b.isConnected)buttons.delete(b);if(!buttons.size)tracked.delete(k);}
  const keys=[...tracked.keys()];if(!keys.length)return;countBusy=true;
  try{for(let i=0;i<keys.length;i+=100){const chunk=keys.slice(i,i+100),{data,error}=await client.rpc("list_toolbox_event_chat_unread",{p_unit_id:unit,p_keys:chunk});if(ticket!==countSerial||unit!==getUnit()||generation!==getGeneration()||actor!==getActor())return;if(error)throw error;for(const k of chunk){counts.set(k,Number(data?.[k])||0);paintCount(k);}}}
  catch{if(ticket===countSerial)for(const k of keys){counts.delete(k);paintCount(k);}}
  finally{if(ticket===countSerial){countBusy=false;scheduleCounts();}}
 }
 function trigger(e,year=null,detailButton=false){
  const k=key(e);if(!k||!getUnit())return null;
  const b=button("",()=>open(e,year,b),"secondary event-chat-trigger");b.title="Event Chat";
  const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");svg.setAttribute("fill","none");svg.setAttribute("stroke","currentColor");svg.setAttribute("stroke-width","1.7");svg.setAttribute("stroke-linejoin","round");const path=document.createElementNS(svg.namespaceURI,"path");path.setAttribute("d","M20 11a7 7 0 0 1-7 7H8l-4 3v-6a7 7 0 0 1 7-11h2a7 7 0 0 1 7 7z");svg.append(path);b.append(svg);
  if(detailButton)b.append(make("span","","Event Chat"));b.append(make("span","event-chat-count",String(counts.get(k)||"")));b.setAttribute("aria-label","Event Chat");b.dataset.unread=String(!!counts.get(k));
  if(!tracked.has(k))tracked.set(k,new Set());tracked.get(k).add(b);clearTimeout(countTimer);countTimer=setTimeout(()=>void refreshCounts(),0);return b;
 }
 function setDetail(e,year){
  if(detail){detail.remove();detail=null;}if(!e||!["google","scoutbook",undefined,null,"band"].includes(e.source))return;
  detail=trigger(e,year,true);if(detail)document.getElementById("event-info-edit").before(detail);
 }
 function actionButton(label,action,cls="secondary"){const b=button(label,action,cls);b.disabled=busy;return b;}
 function menuAction(parent,label,fn,cls="secondary"){parent.append(actionButton(label,()=>{const d=parent.closest("details");if(d)d.open=false;fn();},cls));}
 async function configure(){
  const c=context;if(!valid(c)||busy||!model?.admin)return;busy=true;
  try{
   const {data,error}=await client.rpc("get_toolbox_event_chat_supervisors",{p_unit_id:c.unit});if(!valid(c))return;if(error)throw error;
   const modal=make("dialog","event-chat-supervisors");supervisorDialog=modal;const f=make("form"),h=make("h2","","Event Chat supervision"),desc=make("p","","Select the verified registered adult supervisors for all event discussions. At least two, including a verified female supervisor, are required. Members do not need to be invited individually.");
   const box=make("div"),err=make("p");err.setAttribute("role","status");const choices=[];
   for(const a of data||[]){const label=make("label"),input=make("input");input.type="checkbox";input.checked=a.selected;label.append(input,document.createTextNode(" "+a.name+(a.female?" · female supervisor":"")));box.append(label);choices.push({a,input});}
   if(!choices.length)box.append(make("p","","No verified supervisors are available. Verify registered leaders in Administration → Posts & Chats first."));
   const buttons=make("div","event-chat-form-actions"),save=make("button","","Save supervisors");save.type="submit";const cancel=button("Cancel",()=>modal.close());buttons.append(cancel,save);f.append(h,desc,box,err,buttons);modal.append(f);document.body.append(modal);modal.addEventListener("close",()=>{if(supervisorDialog===modal)supervisorDialog=null;modal.remove();if(valid(c)){busy=false;void load();}});
   f.addEventListener("submit",async e=>{e.preventDefault();save.disabled=true;cancel.disabled=true;try{const r=await client.rpc("save_toolbox_event_chat_supervisors",{p_unit_id:c.unit,p_profiles:choices.filter(x=>x.input.checked).map(x=>x.a.profile_id)});if(!valid(c)){modal.close();return;}if(r.error)throw r.error;modal.close();}catch{err.textContent="Unable to save supervisor settings.";save.disabled=false;cancel.disabled=false;}});
   modal.showModal();
  }catch{if(valid(c)){busy=false;say("Unable to load supervisor settings.",true);}}
 }
 function paint(){
  if(!valid()||!model)return;
  const open=model.mode==="open"&&model.safe;
  form.hidden=!open;post.disabled=busy;field.disabled=busy;headerChoices.replaceChildren();
  headerMenu.hidden=!model.safe&&!model.admin;
  if(model.admin)menuAction(headerChoices,"Configure supervision",()=>void configure());
  if(model.safe){
   menuAction(headerChoices,model.muted?"Unmute notifications (future push)":"Mute notifications (future push)",()=>void change("mute",{p_value:!model.muted}));
   if(model.staff){if(model.mode==="open"){menuAction(headerChoices,"Lock discussion",()=>void change("lock"));menuAction(headerChoices,"Archive discussion",()=>void change("archive"));}else menuAction(headerChoices,"Reopen discussion",()=>void change("reopen"));}
  }
  if(model.admin)menuAction(headerChoices,"Delete discussion",()=>{if(window.confirm("Permanently delete all messages for this event? This cannot be undone. Preserve any safeguarding concerns; cancel and archive instead."))void change("delete_thread",{p_value:true});},"secondary event-chat-danger");
  if(!model.safe&&!model.admin){say("Event Chat requires verified adult supervision. Contact a troop administrator.");list.replaceChildren();older.hidden=true;return;}
  if(!model.safe)say("Supervision is not configured. Administrator read-only review.");
  else if(model.mode!=="open")say(model.mode==="archived"?"Archived discussion · Read-only":"Locked discussion · Read-only");
  else if(!status.dataset.error||status.dataset.error!=="true")say("");
  const scroll=list.scrollTop;list.replaceChildren();
  if(!rows.length)list.append(make("p","event-chat-empty","No messages yet."));
  for(const m of rows){
   const article=make("article","event-chat-message"),head=make("div","event-chat-message-head"),who=make("div"),name=make("strong","",m.name||"Member");who.append(name,make("div","event-chat-meta",date(m.created_at)+(m.edited_at?" · Edited":"")));head.append(who);
   if(m.pinned)head.append(make("span","event-chat-meta","Pinned"));
   const menu=make("details","event-chat-menu"),dots=make("summary","pc-entry-dots","•••"),choices=make("div","event-chat-menu-items");dots.setAttribute("aria-label","Message options");menu.append(dots,choices);
   if(open){
    menuAction(choices,"Reply",()=>{replyId=m.id;requestId=null;replyLabel.textContent="Replying to "+m.name;reply.hidden=false;field.focus();});
    if(m.mine)menuAction(choices,"Edit",()=>{const body=window.prompt("Edit message",m.body);if(body!==null&&body.trim()&&body!==m.body)void change("edit",{p_message_id:m.id,p_expected_version:m.version,p_body:body.trim()});});
    if(model.staff)menuAction(choices,m.pinned?"Unpin":"Pin",()=>void change("pin",{p_message_id:m.id,p_expected_version:m.version,p_value:!m.pinned}));
    if(m.mine||model.staff)menuAction(choices,"Delete",()=>{if(window.confirm("Remove this message from the discussion?"))void change("delete_message",{p_message_id:m.id,p_expected_version:m.version});},"secondary event-chat-danger");
   }
   if(!open&&model.safe&&model.staff)menuAction(choices,"Delete",()=>{if(window.confirm("Remove this message from the discussion?"))void change("delete_message",{p_message_id:m.id,p_expected_version:m.version});},"secondary event-chat-danger");
   if(choices.children.length)head.append(menu);
   article.append(head);
   if(m.reply_to){const previous=rows.find(r=>r.id===m.reply_to);article.append(make("div","event-chat-quoted",previous?"Reply to "+previous.name+": "+previous.body.slice(0,120):"Reply to an earlier message"));}
   article.append(make("p","event-chat-body",m.body));
   if(open){const foot=make("div","event-chat-reactions");const react=actionButton((m.liked?"Liked":"Like")+(m.likes?" ("+m.likes+")":""),()=>void change("like",{p_message_id:m.id,p_value:!m.liked}));react.setAttribute("aria-pressed",String(!!m.liked));foot.append(react);article.append(foot);}
   list.append(article);
  }
  list.scrollTop=scroll;older.hidden=!more;older.disabled=busy||reading;
 }
 function schedule(){clearTimeout(timer);if(valid()&&!document.hidden)timer=setTimeout(()=>void load(),rows.length>50?10000:5000);}
 async function load(append=false){
  const c=context;if(!valid(c)||reading||busy)return;
  reading=true;const ticket=serial;
  try{
   const old=JSON.stringify([model,rows,more]),pages=append?1:Math.max(1,Math.ceil(rows.length/50));
   let data=null,incoming=[],before=append?rows.at(-1)?.id??null:null,lastSize=0;
   for(let page=0;page<pages;page++){
    const result=await client.rpc("get_toolbox_event_chat",{...args(c),p_before:before});
    if(!valid(c)||ticket!==serial)return;
    if(result.error||!result.data||!Array.isArray(result.data.messages))throw result.error||Error("Invalid event chat");
    data=result.data;
    if(!data.safe&&!data.admin){incoming=[];lastSize=0;break;}
    if(page>0&&(!data.safe||data.mode!==model?.mode)){incoming=[];lastSize=0;break;}
    const batch=data.messages;incoming.push(...batch);lastSize=batch.length;
    if(batch.length<50)break;before=batch.at(-1).id;
   }
   model=data;subtitle.textContent=data.event?.title||c.title;
   if(!data.safe&&!data.admin){rows=[];more=false;}
   else if(append){const known=new Set(rows.map(x=>x.id));rows.push(...incoming.filter(x=>!known.has(x.id)));more=lastSize===50;}
   else{rows=incoming;more=lastSize===50;}
   if(status.dataset.error!=="true"||!field.value.trim())say("");
   if(append||old!==JSON.stringify([model,rows,more])||!list.children.length)paint();
   reading=false;
   if(!append&&data.safe&&incoming.length){const r=await client.rpc("change_toolbox_event_chat",{...args(c),p_action:"read",p_message_id:incoming[0].id});if(valid(c)&&ticket===serial&&!r.error){counts.set(c.key,0);paintCount(c.key);void refreshCounts();}}
  }catch{if(valid(c)&&ticket===serial){model=null;rows=[];list.replaceChildren();form.hidden=true;headerMenu.hidden=true;older.hidden=true;say("Event Chat is unavailable. Please try again.",true);}}
  finally{if(valid(c)&&ticket===serial){reading=false;schedule();}}
 }
 async function change(action,extra={}){
  const c=context;if(!valid(c)||busy||!model)return;serial++;reading=false;busy=true;clearTimeout(timer);post.disabled=true;field.disabled=true;
  try{const {data,error}=await client.rpc("change_toolbox_event_chat",{...args(c),p_action:action,...extra});if(!valid(c))return;if(error||data!==true)throw error||Error("Invalid response");
   if(action==="send"){field.value="";clearReply();}
   if(action==="delete_thread"){rows=[];field.value="";clearReply();}
   say("");}
  catch(error){if(valid(c))say(action==="send"?"Unable to post. Your draft is still here.":"Unable to update this discussion. Refresh and try again.",true);}
  finally{if(valid(c)){busy=false;post.disabled=false;field.disabled=false;if(status.dataset.error!=="true")void load();else schedule();}}
 }
 form.addEventListener("submit",e=>{e.preventDefault();const body=field.value.trim();if(!valid()||busy||!model?.safe||model.mode!=="open"||!body)return;if(new TextEncoder().encode(body).length>4000){say("Enter up to 4,000 bytes.",true);return;}requestId=requestId||crypto.randomUUID();void change("send",{p_body:body,p_reply_to:replyId,p_request_id:requestId});});
 field.addEventListener("input",()=>{requestId=null;});
 function open(e,year,b){
  if(dialog.open){if(!canClose())return;close();}
  const unit=getUnit(),actor=getActor(),k=key(e);if(!unit||!actor||!k)return;
  context={unit,actor,generation:getGeneration(),key:k,year:Number.isInteger(year)?year:dayYear(e),title:e.title};source=b;serial++;subtitle.textContent=e.title;model=null;rows=[];more=false;busy=false;reading=false;form.hidden=true;headerMenu.hidden=true;older.hidden=true;list.replaceChildren();say("Loading discussion…");dialog.showModal();closeBtn.focus();void load();
 }
 document.addEventListener("visibilitychange",()=>{if(document.hidden){clearTimeout(timer);clearTimeout(countTimer);}else{void refreshCounts();if(valid())void load();}});
 return {trigger,setDetail,reset,refreshCounts};
};
