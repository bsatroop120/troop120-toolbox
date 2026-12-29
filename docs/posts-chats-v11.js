"use strict";
// Shared text-only troop posts and an isolated legacy adult pilot chat. All permissions are enforced by the backend.
window.createBasecampPostsChats=function({client,el,getUnit,getGeneration}){
 const panel=el("posts-chats-panel"),status=el("pc-status"),feed=el("pc-feed"),chat=el("pc-chat"),postList=el("pc-post-list"),chatList=el("pc-chat-list"),comments=el("pc-comments"),commentList=el("pc-comment-list");
 const fields={post:el("pc-post-text"),chat:el("pc-chat-text"),comment:el("pc-comment-text")};
 const forms={post:el("pc-post-form"),chat:el("pc-chat-form"),comment:el("pc-comment-form")};
 const older={post:el("pc-more-posts"),chat:el("pc-more-chat"),comment:el("pc-more-comments")};
 const newPost=el("pc-new-post"),cancelPost=el("pc-cancel-post");
 const node=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
 const postBack=el("pc-post-back");
 let returnPostId=null,returnScroll=0;
 let feedPending=false,unreadPending=false;
 let active=false,tab="post",seq=0,timer=null,loading=false,sending=false,ready=false,selected=null;
 let data={post:[],chat:[],comment:[]},more={post:false,chat:false,comment:false},retry={};
 const actions=window.createBasecampCommunicationActions({client,getUnit,getGeneration,
  canAct:()=>active&&ready&&!sending&&!loading&&!panel.hidden,
  onClose(){feedPending=true;schedule();},
  onChanged({kind,id,deleted,entry}){
   if(deleted)data[kind]=data[kind].filter(row=>row.id!==id);
   else if(entry)data[kind]=data[kind].map(row=>row.id===id?entry:row);
   if(kind==="post"&&deleted&&selected===id)clearComments();
   paint(kind);feedPending=true;void syncUnread();
  }
 });
 // Posts use per-post activity receipts; chat cursors remain conversation-scoped.
 let unreadEnabled=false,unreadEpoch=0,unreadTimer=null,unreadBusy=false,unreadCounts={post:0,chat:0,rooms:{}},pendingRead={},acknowledged={post:0,chat:0},pendingRooms=new Map(),acknowledgedRooms=new Map(),pendingPosts=new Map(),unreadPostIds=null;
 function unreadBadge(kind,count){
  const badge=node("span","pc-unread-badge",count>99?"99+":String(count));
  badge.dataset.pcUnread=kind;badge.hidden=count===0;badge.setAttribute("aria-hidden","true");return badge;
 }
 function paintPostUnread(){
  for(const card of postList.querySelectorAll("article")){
   const unread=unreadPostIds!==null&&unreadPostIds.has(Number(card.dataset.postId));
   card.dataset.unread=String(unread);
   const dot=card.querySelector(".pc-post-unread-dot");if(dot)dot.hidden=!unread;
  }
 }
 function paintUnread(){
  paintPostUnread();
  for(const root of [el("navigation"),el("account-navigation")]){
   const b=root.querySelector('button[data-panel="posts-chats-panel"]');if(!b)continue;
   let label=b.querySelector(".pc-nav-label");
   if(!label){
    label=b.querySelector("span");if(!label)continue;label.classList.add("pc-nav-label");label.replaceChildren();
    for(const kind of ["post","chat"]){
     if(kind==="chat")label.append(document.createTextNode(" & "));
     const word=node("span","pc-nav-word",kind==="post"?"Posts":"Chats");
     word.append(unreadBadge(kind,0));label.append(word);
    }
   }
   for(const kind of ["post","chat"]){
    const badge=label.querySelector('[data-pc-unread="'+kind+'"]'),n=unreadCounts[kind];
    badge.textContent=n>99?"99+":String(n);badge.hidden=n===0;
   }
   b.setAttribute("aria-label","Posts & Chats"+(unreadCounts.post||unreadCounts.chat?", "+unreadCounts.post+" unread post activities, "+unreadCounts.chat+" unread chat messages":""));
  }
  for(const kind of ["post","chat"]){
   const b=el("pc-tab-"+kind);let badge=b.querySelector(".pc-unread-badge");if(!badge){badge=unreadBadge(kind,0);b.append(badge);}
   const n=unreadCounts[kind];badge.textContent=n>99?"99+":String(n);badge.hidden=n===0;
   b.setAttribute("aria-label",(kind==="post"?"Posts":"Chat")+(n?", "+n+" unread":""));
  }
  document.dispatchEvent(new CustomEvent("basecamp:communication-unread",{detail:{rooms:{...unreadCounts.rooms}}}));
 }
 function scheduleUnread(){
  clearTimeout(unreadTimer);unreadTimer=null;
  if(unreadEnabled&&!document.hidden)unreadTimer=setTimeout(()=>void syncUnread(),unreadPending&&!unreadBusy?0:15000);
 }
 async function syncUnread(){
  if(!unreadEnabled||document.hidden||unreadBusy){scheduleUnread();return;}
  clearTimeout(unreadTimer);unreadTimer=null;unreadBusy=true;unreadPending=false;
  const epoch=unreadEpoch,gen=getGeneration(),unit=getUnit();
  const current=()=>unreadEnabled&&epoch===unreadEpoch&&gen===getGeneration()&&unit===getUnit();
  let ok=false,individual=false;
  try{
   const stream=pendingRead.chat>acknowledged.chat?"chat":null;
   const room=stream?null:(pendingRooms.keys().next().value||null);
   const postId=stream||room?null:(pendingPosts.keys().next().value??null);
   const kind=stream||(room?"room":postId!==null?"post_activity":null),through=stream?pendingRead[stream]:room?pendingRooms.get(room):postId!==null?pendingPosts.get(postId):null;
   const args={p_unit_id:unit,p_kind:kind,p_through:through,p_room_id:room};
   // Never send an individual post ID to a legacy bulk-read endpoint.
   const legacyArgs=postId===null?args:{p_unit_id:unit,p_kind:null,p_through:null,p_room_id:null};
   let {data:counts,error}=await client.rpc("get_toolbox_communication_unread_details_v2",args);
   if(error?.code==="PGRST202"){
    if(!current())return;
    ({data:counts,error}=await client.rpc("get_toolbox_communication_unread_details",legacyArgs));
   }
   // Preserve the aggregate and existing acknowledgments while the new migration rolls out.
   if(error?.code==="PGRST202"){
    if(!current())return;
    ({data:counts,error}=await client.rpc("get_toolbox_communication_unread",legacyArgs));
   }
   // Existing post/pilot badges remain functional during backend rollout.
   const legacyOnly=error?.code==="PGRST202";
   if(legacyOnly){
    if(!current())return;
    ({data:counts,error}=await client.rpc("get_toolbox_troop_post_unread",{p_unit_id:unit,p_kind:stream,p_through:stream?through:null}));
   }
   if(!current())return;
   if(error||!counts||!Number.isSafeInteger(counts.post)||!Number.isSafeInteger(counts.chat)||counts.post<0||counts.chat<0)throw error||new Error("Invalid unread counts");
   if(counts.post_ids!==undefined){
    if(!Array.isArray(counts.post_ids)||counts.post_ids.length>counts.post||counts.post_ids.some(id=>!Number.isSafeInteger(id)||id<=0)||new Set(counts.post_ids).size!==counts.post_ids.length)throw Error("Invalid unread post IDs");
    individual=true;unreadPostIds=new Set(counts.post_ids);
    if(postId!==null&&pendingPosts.get(postId)<=through)pendingPosts.delete(postId);
   }
   const breakdown=counts.rooms;
   if(breakdown!==undefined&&(!breakdown||typeof breakdown!=="object"||Array.isArray(breakdown)||Object.values(breakdown).some(n=>!Number.isSafeInteger(n)||n<0)||Object.values(breakdown).reduce((sum,n)=>sum+n,0)!==counts.chat))throw Error("Invalid unread breakdown");
   if(stream){acknowledged[stream]=Math.max(acknowledged[stream],through);if(pendingRead[stream]<=through)delete pendingRead[stream];}
   if(room&&!legacyOnly){
    // A deletion can invalidate an in-flight cursor. Retry the next rendered
    // surviving message when the server still reports unread room entries.
    const remaining=breakdown===undefined?counts.chat:(breakdown[room]||0);
    acknowledgedRooms.set(room,remaining>0?0:Math.max(acknowledgedRooms.get(room)||0,through));
    if(pendingRooms.get(room)<=through)pendingRooms.delete(room);
   }
   unreadCounts={post:counts.post,chat:counts.chat,rooms:breakdown||{}};paintUnread();ok=!legacyOnly;
  }catch(e){
   if(current()&&(e?.message==="Approved member access required"||e?.message==="Posts and Chats pilot access required")){unreadCounts={post:0,chat:0,rooms:{}};unreadPostIds=null;pendingPosts.clear();paintUnread();unreadEnabled=false;}
  }finally{
   if(epoch===unreadEpoch){unreadBusy=false;if(current()&&ok&&(unreadPending||["post","chat"].some(k=>pendingRead[k]>acknowledged[k])||pendingRooms.size||(individual&&pendingPosts.size)))void syncUnread();else scheduleUnread();}
  }
 }
 function postFeedCovered(){return panel.dataset.pcChoosingRoom==="true";}
 function markViewed(kind,through){
  if(kind==="post")return;
  if(!unreadEnabled||!active||panel.hidden||document.hidden||tab!==kind||!Number.isSafeInteger(through)||through<=acknowledged[kind])return;
  pendingRead[kind]=Math.max(pendingRead[kind]||0,through);void syncUnread();
 }
 function markPostOpened(id,through){
  if(!unreadEnabled||!active||panel.hidden||document.hidden||postFeedCovered()||tab!=="post"||selected!==id||!Number.isSafeInteger(id)||!Number.isSafeInteger(through)||through<id)return;
  if(!data.post.some(row=>row.id===id)||(unreadPostIds!==null&&!unreadPostIds.has(id)))return;
  pendingPosts.set(id,Math.max(pendingPosts.get(id)||0,through));void syncUnread();
 }
 // Accept only the foreground managed-room controller's displayed cursor.
 document.addEventListener("basecamp:managed-chat-viewed",event=>{
  const {roomId,through}=event.detail||{};
  if(!unreadEnabled||document.hidden||typeof roomId!=="string"||!Number.isSafeInteger(through)||through<=(acknowledgedRooms.get(roomId)||0))return;
  pendingRooms.set(roomId,Math.max(pendingRooms.get(roomId)||0,through));void syncUnread();
 });
 function resetUnread(){
  unreadEpoch++;unreadPending=false;unreadEnabled=false;unreadBusy=false;clearTimeout(unreadTimer);unreadTimer=null;
  pendingRead={};acknowledged={post:0,chat:0};pendingRooms.clear();acknowledgedRooms.clear();pendingPosts.clear();unreadPostIds=null;unreadCounts={post:0,chat:0,rooms:{}};paintUnread();
 }
 function startUnread(){resetUnread();unreadEnabled=true;void syncUnread();}

 const valid=(ticket,gen,unit)=>active&&ticket===seq&&gen===getGeneration()&&unit===getUnit()&&!panel.hidden;
 function say(text,error=false){status.textContent=text;status.dataset.error=String(error);}
 function setPostComposer(open){forms.post.hidden=!open;newPost.setAttribute("aria-expanded",String(open));}
 function syncPostDetail(){
  const open=selected!==null;feed.dataset.pcPostDetail=String(open);postBack.hidden=!open;
 }
 function controls(){
  postBack.disabled=sending;
  newPost.disabled=!ready||sending||loading;cancelPost.disabled=sending;
  for(const kind of Object.keys(fields)){
   fields[kind].disabled=!ready||sending;
   forms[kind].querySelector("button[type=submit]").disabled=!ready||sending;
   older[kind].hidden=!more[kind]||(kind==="post"&&selected!==null);older[kind].disabled=loading||sending;
  }
 }
 newPost.addEventListener("click",()=>{if(!active||tab!=="post"||!ready||loading||sending||panel.hidden)return;setPostComposer(true);fields.post.focus();});
 cancelPost.addEventListener("click",()=>{if(!active||tab!=="post"||sending||panel.hidden)return;if(fields.post.value.trim()&&!window.confirm("Discard your unsent post?"))return;fields.post.value="";delete retry.post;setPostComposer(false);newPost.focus();});
 function clear(){
  actions.reset();
  feedPending=false;
  setPostComposer(false);
  clearTimeout(timer);timer=null;active=false;seq++;loading=false;sending=false;ready=false;selected=null;tab="post";retry={};
  data={post:[],chat:[],comment:[]};more={post:false,chat:false,comment:false};
  for(const kind of Object.keys(fields))fields[kind].value="";
  postList.replaceChildren();chatList.replaceChildren();commentList.replaceChildren();comments.hidden=true;el("pc-comments-home").append(comments);
  returnPostId=null;returnScroll=0;syncPostDetail();
  say("");controls();
 }
 function showTab(kind){tab=kind;}
 function clearComments(){selected=null;data.comment=[];more.comment=false;fields.comment.value="";delete retry.comment;commentList.replaceChildren();comments.hidden=true;el("pc-comments-home").append(comments);syncPostDetail();}
 function dateLabel(value){try{return new Intl.DateTimeFormat(undefined,{dateStyle:"medium",timeStyle:"short"}).format(new Date(value));}catch{return "";}}
 function messageCard(row,kind){
  const card=node("article",kind==="post"?"pc-post":"pc-bubble");card.dataset.mine=String(!!row.mine);
  const head=node("div","pc-entry-head"),name=node("strong","",row.name||"Member"),time=node("time","",dateLabel(row.created_at));time.dateTime=row.created_at||"";
  if(kind==="post"){
   const avatar=node("span","pc-post-avatar"),words=name.textContent.trim().split(/\s+/).filter(Boolean);
   avatar.textContent=(words.length>1?[words[0],words.at(-1)]:words).map(word=>Array.from(word)[0]).join("").toLocaleUpperCase()||"M";
   avatar.setAttribute("aria-hidden","true");
   // Stable presentation only; the backend-supplied display name remains the identity.
   let tone=0;for(const ch of name.textContent.trim().toLocaleLowerCase())tone=(tone*31+ch.codePointAt(0))%5;
   avatar.dataset.tone=String(tone);
   const identity=node("div","pc-post-identity"),nameLine=node("div","pc-post-name");
   nameLine.append(name);if(row.mine)nameLine.append(node("span","pc-post-mine","You"));
   const dot=node("span","pc-post-unread-dot");dot.hidden=true;dot.setAttribute("role","img");dot.setAttribute("aria-label","Unread post");nameLine.append(dot);
   identity.append(nameLine,time);if(row.edited_at)identity.append(node("span","pc-edited","Edited"));head.append(avatar,identity);
   const opened=selected===row.id;
   const body=node(opened?"div":"button",opened?"pc-body pc-post-full":"pc-body pc-post-preview");
   const text=node("span","pc-post-text",row.body||"");
   body.append(text);
   if(!opened){
    body.type="button";body.setAttribute("aria-label","Read full post by "+name.textContent);
    body.append(node("span","pc-post-read-more","Read more →"));
    body.addEventListener("click",()=>void chooseComments(row.id));
    card.classList.add("pc-post-clickable");
    card.addEventListener("click",event=>{
     if(!event.target.closest("button,a,input,textarea,select,form,label"))void chooseComments(row.id);
    });
   }
   card.append(head,body);actions.attach(card,row,{kind});
   const raw=Number(row.comments),count=Number.isSafeInteger(raw)&&raw>0?raw:0;
   const footer=node("footer","pc-post-actions"),b=node("button","secondary pc-comment-toggle");
   b.type="button";b.setAttribute("aria-expanded",String(selected===row.id));b.setAttribute("aria-controls","pc-comments");
   b.setAttribute("aria-label","Comment on post by "+name.textContent+(count?", "+count+(count===1?" comment":" comments"):""));
   const commentIcon=node("span","pc-comment-icon");commentIcon.setAttribute("aria-hidden","true");
   b.append(commentIcon,node("span","pc-comment-label","Comment"));
   if(count){const total=node("span","pc-comment-count",String(count));total.setAttribute("aria-hidden","true");b.append(total);}
   b.addEventListener("click",()=>void chooseComments(row.id));footer.append(b);card.append(footer);card.dataset.postId=String(row.id);
  }else{head.append(name,time);if(row.edited_at)head.append(node("span","pc-edited","Edited"));card.append(head,node("p","pc-body",row.body||""));
   if(kind==="comment"&&row.can_manage===true){const footer=node("footer","pc-message-actions");actions.attach(footer,row,{kind});card.append(footer);}
  }
  return card;
 }
 function paint(kind,initial=false){
  const list=kind==="post"?postList:kind==="chat"?chatList:commentList;
  const rows=kind==="post"?data[kind].filter(row=>selected===null||row.id===selected):data[kind].slice().reverse();
  const bottom=list.scrollHeight-list.scrollTop-list.clientHeight<90,previous=list.scrollHeight,oldTop=list.scrollTop;
  if(kind==="post"){el("pc-comments-home").append(comments);syncPostDetail();older.post.hidden=!more.post||selected!==null;}
  list.replaceChildren();
  if(!rows.length)list.append(node("p","pc-empty",kind==="post"?"No posts yet. Start the conversation.":kind==="chat"?"No messages yet. Send the first message.":"No comments yet."));
  for(const row of rows){
   const card=messageCard(row,kind);list.append(card);
   if(kind==="post"&&row.id===selected){comments.hidden=false;card.append(comments);}
  }
  if(kind==="post"){if(!rows.some(r=>r.id===selected))comments.hidden=true;paintPostUnread();}
  if(kind!=="post"){if(initial||bottom)list.scrollTop=list.scrollHeight;else list.scrollTop=Math.max(0,oldTop+list.scrollHeight-previous);}
 }
 async function read(kind,{before=null,after=null}={}){
  const parent=kind==="comment"?selected:null;
  if(kind==="comment"&&parent===null)return false;
  const ticket=seq,gen=getGeneration(),unit=getUnit();
  const {data:rows,error}=await client.rpc(kind==="chat"?"list_toolbox_posts_chat":"list_toolbox_troop_posts",{p_unit_id:unit,p_kind:kind,p_parent_id:parent,p_before:before,p_after:after});
  if(!valid(ticket,gen,unit)||(kind==="comment"&&parent!==selected))return false;
  if(error||!Array.isArray(rows))throw error||new Error("Invalid response");
  const previous=JSON.stringify(data[kind]);
  const combined=new Map(data[kind].map(r=>[r.id,r]));for(const row of rows)combined.set(row.id,row);
  // Keep the active session bounded even after extended use.
  data[kind]=Array.from(combined.values()).sort((a,b)=>b.id-a.id).slice(0,1000);
  if(kind!=="chat"&&data[kind].length){
   const ids=data[kind].map(r=>r.id),known=new Set(ids.map(String));
   const {data:current,error:syncError}=await client.rpc("sync_toolbox_troop_posts",{p_unit_id:unit,p_ids:ids});
   if(!valid(ticket,gen,unit)||(kind==="comment"&&parent!==selected))return false;
   if(syncError?.code==="PGRST202"){
    // The previous feed remains usable while the additive backend update is deploying.
    if(kind==="post"){
     const {data:removed,error:moderationError}=await client.rpc("get_toolbox_troop_removed_posts",{p_unit_id:unit,p_ids:ids});
     if(!valid(ticket,gen,unit))return false;
     if(moderationError||!Array.isArray(removed))throw moderationError||Error("Unable to verify post moderation");
     const hidden=new Set(removed.map(String));data.post=data.post.filter(r=>!hidden.has(String(r.id)));
    }
   }else{
    if(syncError||!Array.isArray(current))throw syncError||Error("Unable to refresh posts");
    data[kind]=current.filter(row=>known.has(String(row.id))).sort((a,b)=>b.id-a.id);
   }
   if(kind==="post"&&selected!==null&&!data.post.some(row=>row.id===selected))clearComments();
  }
  if(before!==null||!previous||previous==="[]")more[kind]=rows.length===50&&data[kind].length<1000;
  else if(data[kind].length>=1000)more[kind]=false;
  if(previous!==JSON.stringify(data[kind])||!listHasContent(kind))paint(kind,previous==="[]");
  // Chat retains its cursor; the post list never marks posts read.
  if(kind==="chat"&&before===null&&data[kind].length)markViewed(kind,data[kind][0].id);
  if(kind==="comment"&&before===null)markPostOpened(parent,Math.max(parent,data.comment[0]?.id??parent));
  return true;
 }
 function listHasContent(kind){return (kind==="post"?postList:kind==="chat"?chatList:commentList).childElementCount>0;}
 function schedule(){clearTimeout(timer);if(active&&!panel.hidden&&!document.hidden)timer=setTimeout(()=>void refresh(),feedPending&&!loading&&!sending&&!actions.isActive()?0:tab==="chat"||selected!==null?5000:20000);}
 async function refresh(manual=false){
  if(tab==="post"&&postFeedCovered())return;
  if(!active||panel.hidden||document.hidden||loading||sending||actions.isActive()){schedule();return;}
  feedPending=false;loading=true;controls();const ticket=seq,gen=getGeneration(),unit=getUnit();
  try{
   const kind=tab,after=kind==="chat"&&data.chat.length?data.chat[0].id:null;
   await read(kind,{after:manual?null:after});
   if(valid(ticket,gen,unit)&&kind==="post"&&selected!==null)await read("comment",{after:manual?null:data.comment[0]?.id??null});
   if(valid(ticket,gen,unit)){ready=true;say("");}
  }catch(e){if(valid(ticket,gen,unit)){
   ready=false;
   // Clear private content on loss of authorization; retain drafts only for transient errors.
   if((e?.message==="Approved member access required"||e?.message==="Posts and Chats pilot access required")){actions.reset();clearComments();data={post:[],chat:[],comment:[]};postList.replaceChildren();chatList.replaceChildren();commentList.replaceChildren();comments.hidden=true;for(const f of Object.values(fields))f.value="";setPostComposer(false);retry={};say("This account no longer has access to this conversation.",true);}
   else say("Posts & Chats could not connect. Automatically retrying.",true);
  }}finally{if(valid(ticket,gen,unit)){loading=false;controls();schedule();}}
 }
 function leavePost(){
  if(sending||selected===null||actions.isActive())return;
  if(fields.comment.value.trim()&&!window.confirm("Discard your unsent comment?"))return;
  const id=returnPostId;clearComments();paint("post");controls();feed.scrollTop=returnScroll;
  const preview=Array.from(postList.children).find(card=>card.dataset.postId===String(id))?.querySelector(".pc-post-preview");
  if(preview){preview.focus({preventScroll:true});preview.scrollIntoView({block:"nearest"});}
  returnPostId=null;returnScroll=0;schedule();
 }
 postBack.addEventListener("click",leavePost);
 async function chooseComments(id){
  if(sending||loading||!active||!ready||panel.hidden||!data.post.some(row=>row.id===id))return;
  if(selected===id){comments.scrollIntoView({block:"nearest"});return;}
  if(fields.comment.value.trim()&&!window.confirm("Discard your unsent comment?"))return;
  if(selected===null){returnPostId=id;returnScroll=feed.scrollTop;}
  selected=id;data.comment=[];more.comment=false;fields.comment.value="";delete retry.comment;commentList.replaceChildren();
  paint("post");feed.scrollTop=0;postBack.focus({preventScroll:true});postBack.scrollIntoView({block:"nearest"});
  loading=true;controls();
  const ticket=seq,gen=getGeneration(),unit=getUnit();
  try{await read("comment");}catch{if(valid(ticket,gen,unit))say("Unable to load comments. Automatically retrying.",true);}
  finally{if(valid(ticket,gen,unit)){loading=false;controls();schedule();}}
 }
 for(const kind of Object.keys(fields)){
  fields[kind].addEventListener("input",()=>{if(retry[kind]?.body!==fields[kind].value.trim())delete retry[kind];});
  forms[kind].addEventListener("submit",async event=>{
   event.preventDefault();if(!active||!ready||sending||loading)return;
   const body=fields[kind].value.trim();if(!body||body.length>2000||new TextEncoder().encode(body).length>4000){say("Enter a message of up to 2,000 characters (4,000 bytes).",true);return;}
   if(kind==="comment"&&selected===null)return;
   const ticket=seq,gen=getGeneration(),unit=getUnit(),parent=kind==="comment"?selected:null;
   const request=retry[kind]?.body===body?retry[kind].id:crypto.randomUUID();retry[kind]={body,id:request};
   sending=true;controls();say("Sending…");
   try{
    const {error}=await client.rpc(kind==="chat"?"send_toolbox_posts_chat":"send_toolbox_troop_posts",{p_unit_id:unit,p_kind:kind,p_body:body,p_request_id:request,p_parent_id:parent});
    if(!valid(ticket,gen,unit))return;
    if(error)throw error;
    fields[kind].value="";delete retry[kind];if(kind==="post")setPostComposer(false);say("");
    // The write succeeded; a subsequent refresh failure must not invite duplicate sends.
    try{await read(kind);if(kind==="comment")await read("post");}catch{if(valid(ticket,gen,unit))say("Message saved. It will appear when the connection recovers.",true);}
    if(valid(ticket,gen,unit)&&kind==="chat")chatList.scrollTop=chatList.scrollHeight;
   }catch(e){if(valid(ticket,gen,unit))say(["Pilot storage limit reached","Posts storage limit reached"].includes(e?.message)?"Communication storage limit reached. No messages were removed.":(e?.message==="Approved member access required"||e?.message==="Posts and Chats pilot access required")?"This account no longer has access to this conversation.":"Message could not be sent. Retry to send the same message.",true);}
   finally{if(valid(ticket,gen,unit)){sending=false;controls();schedule();}}
  });
  older[kind].addEventListener("click",async()=>{
   if(!active||loading||sending||!data[kind].length)return;
   loading=true;controls();const ticket=seq,gen=getGeneration(),unit=getUnit();
   try{await read(kind,{before:data[kind].at(-1).id});}catch{if(valid(ticket,gen,unit))say("Unable to load older entries.",true);}
   finally{if(valid(ticket,gen,unit)){loading=false;controls();schedule();}}
  });
 }
 // The unified communication controller owns tabs and refresh.
 document.addEventListener("basecamp:post-feed-revealed",()=>{if(active&&tab==="post"&&!panel.hidden)void refresh(true);});
 document.addEventListener("visibilitychange",()=>{if(document.hidden){clearTimeout(timer);clearTimeout(unreadTimer);}else{if(unreadEnabled)void syncUnread();if(active)void refresh(true);}});
 function reconcile(){
  if(unreadEnabled){unreadPending=true;if(!unreadBusy)void syncUnread();}
  if(active&&!panel.hidden){feedPending=true;if(!loading&&!sending)void refresh();}
 }
 return {reconcile,open(kind="post"){if(active&&tab===kind)return;clear();active=true;showTab(kind);say("Loading "+(kind==="post"?"posts":"chat")+"…");void refresh(true);},close:clear,reset(){clear();resetUnread();},startUnread,refresh:()=>void refresh(true),canSwitch:()=>!sending&&actions.canSwitch()&&(!active||!Object.values(fields).some(f=>f.value.trim())||window.confirm("Discard your unsent draft?"))};
};
