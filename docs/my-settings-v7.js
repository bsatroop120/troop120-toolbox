"use strict";
window.createBasecampMySettings=function({client,el,message,getUnit,getActor,getGeneration,canManageTheme,setTickerVisible,getCache=()=>null}){
  let resolvedUnit=null,resolvedActor=null,contextResolve=null;
  const settingsUnit=()=>getUnit()||resolvedUnit;
  const settingsActor=()=>getActor()||resolvedActor;
  const appearance=window.createBasecampPersonalAppearance({client,el,message,getActor:settingsActor,getGeneration,getCache});
  const logo=window.createBasecampPersonalLogo({client,el,message,getUnit:settingsUnit,getActor:settingsActor,getGeneration});
  const theme=window.createBasecampPersonalTheme({client,el,message,getUnit,getActor,getGeneration,canManage:canManageTheme});
  const notifications=window.createBasecampNotificationPreferences({client,el,message,getUnit:settingsUnit,getActor:settingsActor,getGeneration});
  let contextRetry=null;
  // Independent account preference; a failed write restores the saved value.
  const tickerField=el("ticker-preference-show"),tickerRetry=el("ticker-preference-retry");
  let tickerSeq=0,tickerSaved=true,tickerReady=false,tickerLoading=false,tickerBusy=false;
  const tickerActive=()=>!!settingsUnit()&&!!settingsActor();
  function tickerRender(){
    tickerField.checked=tickerSaved;
    tickerField.disabled=!tickerActive()||!visible()||!tickerReady||tickerLoading||tickerBusy;
    tickerRetry.hidden=tickerReady||tickerLoading;
    tickerRetry.disabled=!tickerActive()||!visible()||tickerLoading||tickerBusy;
  }
  function tickerTicket(){
    const unit=settingsUnit(),actor=settingsActor(),generation=getGeneration(),call=++tickerSeq;
    return {unit,actor,valid:()=>!!unit&&!!actor&&unit===settingsUnit()&&actor===settingsActor()&&generation===getGeneration()&&call===tickerSeq};
  }
  async function tickerLoad(){
    if(!tickerActive()||tickerLoading||tickerBusy)return;
    const {unit,actor,valid}=tickerTicket();tickerLoading=true;tickerReady=false;tickerRender();
    message("ticker-preference-status","Loading announcement preference…");
    try{
      const {data,error}=await client.from("toolbox_personal_announcement_ticker").select("show_ticker").eq("unit_id",unit).eq("profile_id",actor).maybeSingle();
      if(!valid())return;
      if(error||data&&typeof data.show_ticker!=="boolean")throw Error("Invalid ticker preference");
      tickerSaved=data?.show_ticker??true;tickerReady=true;setTickerVisible(tickerSaved);
      message("ticker-preference-status","");
    }catch{if(valid())message("ticker-preference-status","Announcement preference is unavailable. Select Retry or refresh the page.",true);}
    finally{if(valid()){tickerLoading=false;tickerRender();}}
  }
  function tickerReset(){
    tickerSeq++;tickerSaved=true;tickerReady=false;tickerLoading=false;tickerBusy=false;
    setTickerVisible(true);tickerRender();message("ticker-preference-status","");
  }
  tickerRetry.addEventListener("click",()=>{if(visible())void tickerLoad();});
  tickerField.addEventListener("change",async()=>{
    if(!tickerActive()||!visible()||!tickerReady||tickerBusy||tickerLoading){tickerRender();return;}
    const desired=tickerField.checked;
    if(desired===tickerSaved)return;
    const {unit,valid}=tickerTicket();tickerBusy=true;tickerField.disabled=true;tickerRetry.disabled=true;
    message("ticker-preference-status","Saving preference…");
    try{
      const {error}=await client.rpc("save_toolbox_personal_announcement_ticker",{p_unit_id:unit,p_show_ticker:desired});
      if(!valid())return;
      if(error)throw error;
      tickerSaved=desired;setTickerVisible(tickerSaved);
      message("ticker-preference-status",desired?"Scrolling announcements shown.":"Scrolling announcements hidden.");
    }catch{if(valid())message("ticker-preference-status","Could not confirm your preference. Try again or reload My Settings.",true);}
    finally{if(valid()){tickerBusy=false;tickerRender();}}
  });
  const visible=()=>!el("my-settings-panel").hidden;
  function resolveContext(){
    if(settingsUnit()&&settingsActor())return Promise.resolve(true);
    if(contextResolve)return contextResolve;
    contextResolve=Promise.all([
      client.auth.getUser(),
      client.from("units").select("id").eq("slug","troop-120").maybeSingle()
    ]).then(([userResult,unitResult])=>{
      if(!settingsActor())resolvedActor=userResult?.data?.user?.id||null;
      if(!settingsUnit())resolvedUnit=unitResult?.data?.id||null;
      return !!settingsUnit()&&!!settingsActor();
    }).catch(()=>false).finally(()=>{contextResolve=null;});
    return contextResolve;
  }
  function retryWhenContextReady(){
    if(contextRetry!==null||!visible())return;
    let attempts=0;
    const retry=()=>{
      contextRetry=null;
      if(!visible())return;
      if(settingsUnit()&&settingsActor()){loadPreferences();return;}
      if(++attempts>=40)return;
      contextRetry=setTimeout(retry,250);
    };
    contextRetry=setTimeout(retry,0);
  }
  const settingsSections=["scrolling-announcements","appearance","quick-access","notifications"];
  const submenu=el("my-settings-navigation");
  const sectionButtons=[...submenu.querySelectorAll("[data-settings-section]")];
  const sectionPanes=[...el("my-settings-panel").querySelectorAll("[data-settings-pane]")];
  let currentSection=settingsSections[0];
  function selectSection(key,admin=false){
    currentSection=admin&&["color-scheme","section-background","document-viewer"].includes(key)&&canManageTheme() ? key : settingsSections.includes(key)?key:settingsSections[0];
    for(const button of sectionButtons){
      if(button.dataset.settingsSection===currentSection)button.setAttribute("aria-current","page");
      else button.removeAttribute("aria-current");
    }
    for(const pane of sectionPanes)pane.hidden=pane.dataset.settingsPane!==currentSection;
  }
  for(const button of sectionButtons)button.addEventListener("click",()=>{
    if(!visible()||submenu.hidden||!settingsUnit()||!settingsActor())return;
    if(!notifications.canLeave())return;
    selectSection(button.dataset.settingsSection);notifications.open();
    const panel=el("workspace").querySelector(":scope > .panel");
    if(panel)panel.scrollTop=0;
    if(document.body.classList.contains("mobile-basecamp"))window.scrollTo(0,0);
  });
  function reset(){
    if(contextRetry!==null){clearTimeout(contextRetry);contextRetry=null;}
    resolvedUnit=resolvedActor=null;
    appearance.reset();logo.reset();notifications.reset();theme.reset();tickerReset();selectSection(settingsSections[0]);
  }
  function loadPreferences(){
    if(!settingsUnit()||!settingsActor()){
      void resolveContext().then(ok=>{if(ok)loadPreferences();else retryWhenContextReady();});
      return;
    }
    void appearance.load();logo.open();notifications.open();theme.open();tickerRender();if(!tickerReady&&!tickerLoading&&!tickerBusy)void tickerLoad();
  }
  const panelObserver=new MutationObserver(()=>{if(visible())loadPreferences();});
  panelObserver.observe(el("my-settings-panel"),{attributes:true,attributeFilter:["hidden"]});
  function open(section,admin=false){theme.discardPreview();selectSection(section,admin);loadPreferences();}
  function canLeave(next){
    if(!visible())return true;
    if(!theme.canLeave()||!logo.canLeave())return false;
    if(next==="my-settings-panel")return true;
    if(!notifications.canLeave()){message("notification-preferences-status","Finish saving before leaving.");return false;}
    if(tickerBusy){message("ticker-preference-status","Finish saving your announcement preference before leaving.");return false;}
    theme.discardPreview();return true;
  }
  return {reset,load:loadPreferences,open,canLeave};
};
