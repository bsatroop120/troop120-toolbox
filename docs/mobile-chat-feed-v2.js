"use strict";
// Mobile presentation only. Reuse the existing authorized room buttons and unread counts.
(function(){
 if(document.documentElement.dataset.mobilePreview!=="true")return;
 const $=id=>document.getElementById(id);
 const panel=$("posts-chats-panel"),nav=$("pc-tabs"),posts=$("pc-tab-post"),heading=$("pc-tab-chat"),rooms=$("pc-room-list");
 if(!panel||!nav||!posts||!heading||!rooms)return;
 const toggle=document.createElement("button");
 toggle.type="button";toggle.id=heading.id;toggle.className="pc-chat-label pc-mobile-chat-toggle";
 toggle.append(...heading.childNodes);
 if(heading.hasAttribute("aria-label"))toggle.setAttribute("aria-label",heading.getAttribute("aria-label"));
 toggle.setAttribute("aria-controls",rooms.id);
 heading.replaceWith(toggle);
 function setOpen(open){
  const wasOpen=panel.dataset.pcChoosingRoom==="true";
  rooms.hidden=!open;toggle.setAttribute("aria-expanded",String(open));
  panel.dataset.pcChoosingRoom=String(open);
  // Preserve the Posts controller and any drafts; only suspend its foreground view.
  if(wasOpen&&!open)document.dispatchEvent(new Event("basecamp:post-feed-revealed"));
 }
 setOpen(false);
 toggle.addEventListener("click",()=>setOpen(rooms.hidden));
 nav.addEventListener("click",event=>{
  const room=event.target.closest(".pc-room-link");
  // Only close after the existing controller accepted the selection (including locked rooms).
  if(room&&room.getAttribute("aria-current")==="page"){setOpen(false);toggle.focus();}
  else if(event.target.closest("#pc-tab-post")&&posts.getAttribute("aria-current")==="page")setOpen(false);
 });
 nav.addEventListener("keydown",event=>{
  if(event.key==="Escape"&&!rooms.hidden){event.preventDefault();setOpen(false);toggle.focus();}
 });
 // Keep the existing group safety notice and roster available on phones,
 // without using most of the conversation viewport for repeated instructions.
 const workspace=$("workspace"),chatPanel=$("chat-rooms-panel"),managed=$("cr-managed-conversation"),pilot=$("pc-chat");
 const safety=managed.querySelector(".cr-safety"),members=$("cr-members"),details=document.createElement("details");
 details.className="pc-mobile-chat-details";
 const summary=document.createElement("summary");
 summary.textContent="Supervised group chat only · Safety & participants";
 safety.before(details);details.append(summary,safety,members);
 let full=false,chatWasOpen=false;
 const viewport=window.visualViewport;
 function activeList(){return chatPanel.hidden?null:!managed.hidden?$("cr-messages"):!pilot.hidden?$("pc-chat-list"):null;}
 function sizeViewport(initial=false){
  if(!full)return;
  const list=activeList(),pinned=initial||!!list&&list.scrollHeight-list.scrollTop-list.clientHeight<90;
  const height=viewport?.height||window.innerHeight;
  document.body.style.setProperty("--pc-chat-viewport-height",Math.max(1,Math.floor(height))+"px");
  if(list&&pinned)requestAnimationFrame(()=>{if(full&&list===activeList())list.scrollTop=list.scrollHeight;});
 }
 function syncFullscreen(){
  const open=!workspace.hidden&&!panel.hidden,chatOpen=open&&!chatPanel.hidden;
  const enteringChat=chatOpen&&!chatWasOpen;
  chatWasOpen=chatOpen;
  document.body.classList.toggle("pc-fullscreen-chat",chatOpen);
  if(open===full){if(enteringChat)sizeViewport(true);return;}
  full=open;document.body.classList.toggle("pc-fullscreen-communications",open);
  if(open){window.scrollTo(0,0);sizeViewport(true);}
  else{document.body.style.removeProperty("--pc-chat-viewport-height");details.open=false;setOpen(false);}
 }
 let communicationVisible=false;
 function syncCommunicationView(){
  const visible=!workspace.hidden&&!panel.hidden;
  if(!visible)setOpen(false);
  if(visible&&!communicationVisible)window.scrollTo(0,0);
  communicationVisible=visible;
  syncFullscreen();
 }
 const visibility=new MutationObserver(syncCommunicationView);
 for(const target of [workspace,panel,chatPanel])visibility.observe(target,{attributes:true,attributeFilter:["hidden"]});
 window.addEventListener("resize",()=>sizeViewport());
 viewport?.addEventListener("resize",()=>sizeViewport());
 syncCommunicationView();
})();
