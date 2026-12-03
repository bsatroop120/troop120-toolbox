"use strict";
// Mobile presentation only. Reuse the existing authorized room buttons and unread counts.
(function(){
 if(document.documentElement.dataset.mobilePreview!=="true")return;
 const $=id=>document.getElementById(id);
 const panel=$("posts-chats-panel"),nav=$("pc-tabs"),posts=$("pc-tab-post"),heading=$("pc-tab-chat"),rooms=$("pc-room-list"),feed=$("pc-post-list");
 if(!panel||!nav||!posts||!heading||!rooms||!feed)return;
 const toggle=document.createElement("button");
 toggle.type="button";toggle.id=heading.id;toggle.className="pc-chat-label pc-mobile-chat-toggle";
 toggle.append(...heading.childNodes);
 if(heading.hasAttribute("aria-label"))toggle.setAttribute("aria-label",heading.getAttribute("aria-label"));
 toggle.setAttribute("aria-controls",rooms.id);
 heading.replaceWith(toggle);
 function setOpen(open){rooms.hidden=!open;toggle.setAttribute("aria-expanded",String(open));}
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
 new MutationObserver(()=>{if(panel.hidden)setOpen(false);}).observe(panel,{attributes:true,attributeFilter:["hidden"]});
 // Initials are derived only from names already displayed in authorized post cards.
 function decoratePosts(){
  for(const card of feed.children){
   if(!card.classList.contains("pc-post"))continue;
   const head=card.querySelector(".pc-entry-head"),name=head?.querySelector("strong");
   if(!name||head.querySelector(".pc-mobile-initials"))continue;
   const avatar=document.createElement("span");avatar.className="pc-mobile-initials";avatar.setAttribute("aria-hidden","true");
   const words=name.textContent.trim().split(/\s+/).filter(Boolean);
   avatar.textContent=(words.length>1?[words[0],words.at(-1)]:words).map(word=>Array.from(word)[0]).join("").toLocaleUpperCase()||"M";
   head.prepend(avatar);
  }
 }
 new MutationObserver(decoratePosts).observe(feed,{childList:true});
 decoratePosts();
})();
