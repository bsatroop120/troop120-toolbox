"use strict";
// Event discussions are isolated from the general chat list. Membership and
// every read/write are checked by RPC; the browser never chooses a sender.
window.createBasecampEventChat=function({client,getUnit,getGeneration,getActor,navigate}){
 const make=(tag,cls="",text="")=>{const node=document.createElement(tag);node.className=cls;if(text)node.textContent=text;return node;};
 const button=(text,fn,cls="secondary")=>{const b=make("button",cls,text);b.type="button";b.addEventListener("click",fn);return b;};
 const icon=(...paths)=>{const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");for(const [key,value] of Object.entries({viewBox:"0 0 24 24","aria-hidden":"true",fill:"none",stroke:"currentColor","stroke-width":"1.8","stroke-linecap":"round","stroke-linejoin":"round"}))svg.setAttribute(key,value);for(const d of paths){const path=document.createElementNS(svg.namespaceURI,"path");path.setAttribute("d",d);svg.append(path);}return svg;};
 const initials=name=>{const words=name.trim().split(/\s+/).filter(Boolean);return (words.length?[words[0],...(words.length>1?[words.at(-1)]:[])].map(word=>Array.from(word)[0]).join("").toUpperCase():"M");};
 const key=e=>window.BasecampRSVPRules.key(e);
 const dayYear=e=>{const d=new Date(e.starts_at);if(!Number.isFinite(+d))return null;const p=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",year:"numeric",month:"numeric"}).formatToParts(d);const y=Number(p.find(x=>x.type==="year").value),m=Number(p.find(x=>x.type==="month").value);return y-(m<8?1:0);};
 const dialog=make("aside","event-chat-flyout");dialog.id="event-chat-flyout";dialog.setAttribute("aria-labelledby","event-chat-title");
 const header=make("header","event-chat-header"),heading=make("div"),title=make("h2","","Event Chat"),subtitle=make("p");title.id="event-chat-title";title.prepend(icon("M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8z"));heading.append(title,subtitle);
 const headerMenu=make("details","event-chat-menu"),headerDots=make("summary","pc-entry-dots","•••"),headerChoices=make("div","event-chat-menu-items");headerDots.setAttribute("aria-label","Discussion options");headerMenu.append(headerDots,headerChoices);
 header.append(heading,headerMenu);
 const top=make("div","event-chat-compose"),status=make("p","event-chat-status");status.setAttribute("role","status");status.setAttribute("aria-live","polite");
 const form=make("form","event-chat-form"),reply=make("div","event-chat-reply"),replyLabel=make("span");reply.append(replyLabel,button("Cancel",()=>clearReply()));reply.hidden=true;
 const field=make("textarea");field.rows=3;field.maxLength=2000;field.placeholder="Add a note, question or feedback…";field.setAttribute("aria-label","Event message");
 const post=make("button");post.type="submit";post.title="Post message";post.setAttribute("aria-label","Post message");post.append(icon("M22 2 7 17","M22 2 15 22 11 13 2 9z"));const formActions=make("div","event-chat-form-actions");formActions.append(post);form.append(reply,field,formActions);
 const order=make("div","event-chat-order","All messages · Newest first"),list=make("div","event-chat-messages"),older=button("Load older messages",()=>void load(true));
 older.hidden=true;list.setAttribute("role","region");list.setAttribute("aria-label","Event discussion messages");top.append(status,form);dialog.append(header,top,order,list,older);dialog.hidden=true;dialog.tabIndex=-1;
 document.getElementById("event-layout").append(dialog);
 let context=null,model=null,rows=[],replyId=null,requestId=null,busy=false,reading=false,more=false,timer=null,countTimer=null,countBusy=false,serial=0,countSerial=0,detail=null,observer=null,upcoming=new Set(),pendingCounts=false;
 const tracked=new Map(),counts=new Map();
 function valid(c=context){return !!c&&c===context&&c.unit===getUnit()&&c.generation===getGeneration()&&c.actor===getActor()&&!dialog.hidden;}
 function args(c=context){return {p_unit_id:c.unit,p_event_key:c.key,p_year:c.year};}
 function say(text,error=false){status.textContent=text;status.dataset.error=String(error);}
 function clearReply(){replyId=null;reply.hidden=true;replyLabel.textContent="";requestId=null;}
 function canClose(){return !busy&&(!field.value.trim()||window.confirm("Discard your unsent event message?"));}
 function detach(){
  observer?.disconnect();observer=null;serial++;clearTimeout(timer);context=null;model=null;rows=[];more=false;reading=false;busy=false;field.value="";clearReply();headerMenu.open=false;list.replaceChildren();say("");subtitle.textContent="";dialog.hidden=true;detail?.remove();detail=null;
 }
 function reset(){detach();countSerial++;clearTimeout(countTimer);countBusy=false;pendingCounts=false;tracked.clear();counts.clear();upcoming.clear();paintTotal();}
 function paintTotal(){
  const nav=document.querySelector('#navigation button[data-panel="overview-panel"]');if(!nav)return;
  let badge=nav.querySelector(".event-unread-total");
  const total=[...upcoming].reduce((n,k)=>n+(counts.get(k)||0),0);
  if(!total){badge?.remove();return;}
  if(!badge){badge=make("span","event-unread-total");nav.append(badge);}
  badge.textContent=String(total);badge.setAttribute("aria-label",total+" unread event messages");
 }
 function trackUpcoming(events){
  upcoming=new Set(events.map(key).filter(Boolean));paintTotal();
  clearTimeout(countTimer);countTimer=setTimeout(()=>void refreshCounts(),0);
 }
 function jump(){if(valid()){dialog.scrollIntoView({block:"start"});dialog.focus({preventScroll:true});list.scrollTop=0;}}
 function watchNewest(){
  observer?.disconnect();
  const c=context,first=list.firstElementChild,id=rows[0]?.id;
  if(!valid(c)||!model?.safe||!first||!id||c.seen===id||c.marking)return;
  observer=new IntersectionObserver(entries=>{
   if(!entries.at(-1)?.isIntersecting||document.hidden||!document.hasFocus()||!valid(c)||!model?.safe||first!==list.firstElementChild||c.marking||c.seen===id)return;
   c.marking=true;
   void (async()=>{
    try{
     const r=await client.rpc("change_toolbox_event_chat",{...args(c),p_action:"read",p_message_id:id});
     if(valid(c)&&!r.error&&r.data===true){c.seen=id;void refreshCounts();}
    }catch{/* Keep unread until a later successful acknowledgement. */}
    finally{c.marking=false;if(valid(c)&&rows[0]?.id!==id)watchNewest();}
   })();
  });observer.observe(first);
 }
 window.addEventListener("focus",watchNewest);
 function date(value){const d=new Date(value);return Number.isFinite(+d)?d.toLocaleString("en-US",{timeZone:"America/New_York",month:"short",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit"}):"";}
 function paintCount(k){const buttons=tracked.get(k);if(!buttons)return;for(const b of buttons){if(!b.isConnected){buttons.delete(b);continue;}const n=counts.get(k)||0;b.querySelector(".event-chat-count").textContent=n>99?"99+":String(n||"");b.hidden=!n;b.dataset.unread=String(n>0);b.setAttribute("aria-label","Event Chat"+(n?" ("+n+" unread)":""));}}
 function scheduleCounts(){clearTimeout(countTimer);if(getUnit()&&!document.hidden&&(tracked.size||upcoming.size))countTimer=setTimeout(()=>void refreshCounts(),30000);}
 async function refreshCounts(){
  if(countBusy){pendingCounts=true;return;}clearTimeout(countTimer);const unit=getUnit(),generation=getGeneration(),actor=getActor(),ticket=countSerial;if(!unit||!actor)return;
  for(const [k,buttons] of tracked){for(const b of buttons)if(!b.isConnected)buttons.delete(b);if(!buttons.size)tracked.delete(k);}
  const keys=[...new Set([...upcoming,...tracked.keys()])];if(!keys.length)return;countBusy=true;
  try{for(let i=0;i<keys.length;i+=100){const chunk=keys.slice(i,i+100),{data,error}=await client.rpc("list_toolbox_event_chat_unread",{p_unit_id:unit,p_keys:chunk});if(ticket!==countSerial||unit!==getUnit()||generation!==getGeneration()||actor!==getActor())return;if(error)throw error;for(const k of chunk){counts.set(k,Number(data?.[k])||0);paintCount(k);}}}
  catch{if(ticket===countSerial)for(const k of keys){counts.delete(k);paintCount(k);}}
  finally{if(ticket===countSerial){countBusy=false;paintTotal();if(pendingCounts){pendingCounts=false;void refreshCounts();}else scheduleCounts();}}
 }
 function trigger(e,year=null,detailButton=false){
  const k=key(e);if(!k||!getUnit())return null;
  const b=button("",()=>{if(detailButton)jump();else navigate(e,b);},"secondary event-chat-trigger");b.title="Event Chat";
  const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");svg.setAttribute("fill","none");svg.setAttribute("stroke","currentColor");svg.setAttribute("stroke-width","1.7");svg.setAttribute("stroke-linejoin","round");const path=document.createElementNS(svg.namespaceURI,"path");path.setAttribute("d","M20 11a7 7 0 0 1-7 7H8l-4 3v-6a7 7 0 0 1 7-11h2a7 7 0 0 1 7 7z");svg.append(path);b.append(svg);
  b.hidden=!counts.get(k);if(detailButton)b.classList.add("event-chat-jump");b.append(make("span","event-chat-count",String(counts.get(k)||"")));b.setAttribute("aria-label","Event Chat");b.dataset.unread=String(!!counts.get(k));
  if(!tracked.has(k))tracked.set(k,new Set());tracked.get(k).add(b);clearTimeout(countTimer);countTimer=setTimeout(()=>void refreshCounts(),0);return b;
 }
 function setDetail(e,year){
  detach();if(!e||!["google","scoutbook",undefined,null,"band"].includes(e.source))return;
  open(e,year);detail=trigger(e,year,true);if(detail)document.getElementById("event-info-edit").before(detail);
 }
 function actionButton(label,action,cls="secondary"){const b=button(label,action,cls);b.disabled=busy;return b;}
 function menuAction(parent,label,fn,cls="secondary"){parent.append(actionButton(label,()=>{const d=parent.closest("details");if(d)d.open=false;fn();},cls));}
 function paint(){
  if(!valid()||!model)return;
  const open=model.mode==="open"&&model.safe;
  form.hidden=!open;post.disabled=busy;field.disabled=busy;headerChoices.replaceChildren();
  headerMenu.hidden=!model.safe&&!model.admin;
  if(model.safe){
   menuAction(headerChoices,model.muted?"Unmute notifications (future push)":"Mute notifications (future push)",()=>void change("mute",{p_value:!model.muted}));
   if(model.staff){if(model.mode==="open"){menuAction(headerChoices,"Lock discussion",()=>void change("lock"));menuAction(headerChoices,"Archive discussion",()=>void change("archive"));}else menuAction(headerChoices,"Reopen discussion",()=>void change("reopen"));}
  }
  if(model.admin)menuAction(headerChoices,"Delete discussion",()=>{if(window.confirm("Permanently delete all messages for this event? This cannot be undone. Preserve any safeguarding concerns; cancel and archive instead."))void change("delete_thread",{p_value:true});},"secondary event-chat-danger");
  if(!model.safe&&!model.admin){say("Event Chat is unavailable until the existing adult supervision requirements are met.");list.replaceChildren();older.hidden=true;return;}
  if(!model.safe)say("Adult supervision requirements are not currently met. Read-only administrator review.");
  else if(model.mode!=="open")say(model.mode==="archived"?"Archived discussion · Read-only":"Locked discussion · Read-only");
  else if(!status.dataset.error||status.dataset.error!=="true")say("");
  const scroll=list.scrollTop;list.replaceChildren();
  if(!rows.length)list.append(make("p","event-chat-empty",open?"No messages yet. Ask a question or share a comment about this event.":"No messages in this discussion."));
  for(const m of rows){
   const article=make("article","event-chat-message"),head=make("div","event-chat-message-head"),who=make("div","event-chat-identity"),name=make("strong","",m.name||"Member"),avatar=make("span","event-chat-avatar",initials(m.name||"Member"));avatar.setAttribute("aria-hidden","true");who.append(name,make("div","event-chat-meta",date(m.created_at)+(m.edited_at?" · Edited":"")));head.append(avatar,who);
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
   if(open){const foot=make("div","event-chat-reactions");const count=Number(m.likes)||0,react=actionButton("",()=>void change("like",{p_message_id:m.id,p_value:!m.liked}));react.append(icon("M7 10v10M7 10H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h3m0-10 4-8a3 3 0 0 1 3 3v4h5a2 2 0 0 1 2 2.4l-1.3 7A2 2 0 0 1 17.7 20H7"),make("span","",String(count)));react.title=m.liked?"Unlike message":"Like message";react.setAttribute("aria-label","Like message, "+count+(count===1?" like":" likes"));react.setAttribute("aria-pressed",String(!!m.liked));foot.append(react);article.append(foot);}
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
   watchNewest();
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
 function open(e,year){
  const unit=getUnit(),actor=getActor(),k=key(e);if(!unit||!actor||!k)return;
  context={unit,actor,generation:getGeneration(),key:k,year:Number.isInteger(year)?year:dayYear(e),title:e.title};serial++;subtitle.textContent=e.title;model=null;rows=[];more=false;busy=false;reading=false;form.hidden=true;headerMenu.hidden=true;older.hidden=true;list.replaceChildren();say("Loading discussion…");dialog.hidden=false;void load();
 }
 document.addEventListener("visibilitychange",()=>{if(document.hidden){clearTimeout(timer);clearTimeout(countTimer);}else{void refreshCounts();if(valid())void load();}});
 return {trigger,setDetail,reset,refreshCounts,trackUpcoming,jump,canLeave:canClose};
};
