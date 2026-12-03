"use strict";
// Opt-in mobile beta. A session-local mode flag survives the existing Google OAuth callback.
(function(){
  const mode=new URLSearchParams(location.search).get("mobile");
  let enabled=mode==="1";
  try{
    if(mode==="1")sessionStorage.setItem("basecamp-mobile-preview","1");
    else if(mode==="0")sessionStorage.removeItem("basecamp-mobile-preview");
    else enabled=sessionStorage.getItem("basecamp-mobile-preview")==="1"||window.matchMedia("(display-mode: standalone)").matches||navigator.standalone===true;
  }catch{}
  if(mode!=="0"&&!enabled)enabled=window.matchMedia("(display-mode: standalone)").matches||navigator.standalone===true;
  if(!enabled)return;
  document.documentElement.dataset.mobilePreview="true";
  for(const [rel,href] of [["manifest","./basecamp-preview.webmanifest"],["apple-touch-icon","./basecamp-icon-192.png"]]){
    const link=document.createElement("link");link.rel=rel;link.href=href;document.head.append(link);
  }
  const theme=document.createElement("meta");theme.name="theme-color";theme.content="#173b32";document.head.append(theme);
})();
