"use strict";
// Preserve an explicit view choice across launches and the Google OAuth callback.
(function(){
  const mode=new URLSearchParams(location.search).get("mobile");
  const preferenceKey="basecamp-view-preference", sessionKey="basecamp-mobile-preview";
  const ua=navigator.userAgent||"";
  const phone=/iPhone|iPod/i.test(ua)||(/Android/i.test(ua)&&/Mobile/i.test(ua));
  const standalone=window.matchMedia("(display-mode: standalone)").matches||navigator.standalone===true;
  let preference=null,session=null;
  try { preference=localStorage.getItem(preferenceKey); } catch {}
  try { session=sessionStorage.getItem(sessionKey); } catch {}
  let enabled;
  if(mode==="1"||mode==="0"){
    enabled=mode==="1";
    try {localStorage.setItem(preferenceKey,mode);} catch {}
    try {sessionStorage.setItem(sessionKey,mode);} catch {}
  } else if(session==="1"||session==="0") enabled=session==="1";
  else if(preference==="1"||preference==="0") enabled=preference==="1";
  else enabled=standalone||phone;
  if(!enabled)return;
  document.documentElement.dataset.mobilePreview="true";
  const manifest=document.createElement("link");
  manifest.rel="manifest";manifest.href="./basecamp-preview.webmanifest?v=base-camp-restore-1";
  document.head.append(manifest);
  const theme=document.createElement("meta");theme.name="theme-color";theme.content="#173b32";document.head.append(theme);
})();
