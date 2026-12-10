"use strict";
// Mobile installation is optional and never changes account access or caches troop data.
(function initMobileInstall(win,doc){
  if(doc.documentElement.dataset.mobilePreview!=="true")return;
  const display=win.matchMedia("(display-mode: standalone)");
  const nav=win.navigator;
  const apple=/iPhone|iPad|iPod/i.test(nav.userAgent)||(/Mac/i.test(nav.platform||"")&&nav.maxTouchPoints>1);
  let deferred=null,installed=false,busy=false,panel,button,guide;
  const standalone=()=>display.matches||nav.standalone===true;
  function showGuide(show){
    if(!guide)return;
    guide.hidden=!show;
    button.setAttribute("aria-expanded",String(show));
  }
  function sync(){
    if(!panel)return;
    panel.hidden=installed||standalone();
    if(panel.hidden)showGuide(false);
    button.disabled=busy;
  }
  win.addEventListener("beforeinstallprompt",event=>{
    if(installed||standalone())return;
    event.preventDefault();
    deferred=event;
    sync();
  });
  win.addEventListener("appinstalled",()=>{
    installed=true;
    deferred=null;
    sync();
  });
  if(display.addEventListener)display.addEventListener("change",sync);
  else if(display.addListener)display.addListener(sync);
  function mount(){
    panel=doc.getElementById("mobile-install-panel");
    button=doc.getElementById("mobile-install-button");
    guide=doc.getElementById("mobile-install-guide");
    if(!panel||!button||!guide){panel=null;return;}
    guide.textContent=apple
      ?"Open CAMPfire in Safari. Tap the Share button (or Page Menu, then Share), choose Add to Home Screen, turn on Open as Web App if shown, then tap Add."
      :"Open CAMPfire in Chrome or your regular browser. Open the browser menu (⋮), choose Install app or Add to Home screen, then confirm. If you are in an in-app browser, open this page in Chrome first.";
    button.addEventListener("click",async()=>{
      if(busy||installed||standalone())return;
      if(!deferred){showGuide(guide.hidden);return;}
      const prompt=deferred;
      deferred=null;
      busy=true;
      showGuide(false);
      sync();
      try{
        await prompt.prompt();
        const choice=await prompt.userChoice;
        if(choice?.outcome==="accepted"){installed=true;deferred=null;}
      }catch{
        if(!installed&&!standalone())showGuide(true);
      }finally{
        busy=false;
        sync();
      }
    });
    sync();
  }
  if(doc.readyState==="loading")doc.addEventListener("DOMContentLoaded",mount,{once:true});
  else mount();
})(window,document);
