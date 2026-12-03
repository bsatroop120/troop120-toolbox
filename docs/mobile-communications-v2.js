"use strict";
// Shared mobile and desktop shortcut: reuse authorized navigation and existing unread state.
// No additional authentication, data requests, or room permissions.
(function(){
 const mobile=document.documentElement.dataset.mobilePreview==="true";
 const $=id=>document.getElementById(id);
 const account=$("account-control"),cog=$("account-toggle"),nav=$("navigation"),workspace=$("workspace"),panel=$("posts-chats-panel");
 const button=document.createElement("button");
 button.id=mobile?"mobile-posts-chats":"desktop-posts-chats";button.type="button";button.hidden=true;
 button.title="Posts & Chats";button.setAttribute("aria-label","Posts & Chats");
 button.innerHTML='<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h19v16H11l-7 5V4Z" stroke="currentColor" stroke-width="1.8"/><path d="M8 9h11M8 13h9" stroke="currentColor" stroke-width="1.7"/><path d="M17 16h12v11h-4l-5 4v-4h-3z" fill="#d7b65e" stroke="#173b32" stroke-width="1.2"/><path d="M20 21h.1m3 0h.1m3 0h.1" stroke="#173b32" stroke-width="1.8"/></svg>';
 const badges={};
 for(const kind of ["post","chat"]){
  const badge=document.createElement("span");
  badge.className="mobile-communication-badge";badge.dataset.kind=kind;badge.hidden=true;
  badge.setAttribute("aria-hidden","true");button.append(badge);badges[kind]=badge;
 }
 if(mobile)cog.before(button);else $("header-mobile-app").before(button);
 function authorizedLink(){
  if(account.hidden||workspace.hidden)return null;
  return nav.querySelector('button[data-panel="posts-chats-panel"]');
 }
 function sync(){
  const source=authorizedLink();
  button.hidden=!source;
  for(const kind of ["post","chat"]){
   const from=source?.querySelector('[data-pc-unread="'+kind+'"]');
   const value=from&&!from.hidden?from.textContent.trim():"";
   badges[kind].textContent=value;
   badges[kind].hidden=!value||value==="0";
  }
  const label=source?.getAttribute("aria-label")||source?.textContent.trim()||"Posts & Chats";
  button.setAttribute("aria-label",label);button.title=label;
  if(source&&!panel.hidden)button.setAttribute("aria-current","page");else button.removeAttribute("aria-current");
 }
 button.addEventListener("click",()=>{
  const source=authorizedLink();
  if(source&&!source.disabled)source.click();
 });
 const observer=new MutationObserver(sync);
 observer.observe(nav,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:["hidden","aria-label","aria-current"]});
 for(const root of [workspace,account,panel])observer.observe(root,{attributes:true,attributeFilter:["hidden"]});
 sync();
})();
