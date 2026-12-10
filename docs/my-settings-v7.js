"use strict";
window.createBasecampMySettings=function({client,el,message,icon,catalog,normalize,move,getUnit,getActor,getGeneration,getDefaultOrder,applyOrder,setTickerVisible}){
  let resolvedUnit=null,resolvedActor=null,contextResolve=null;
  const settingsUnit=()=>getUnit()||resolvedUnit;
  const settingsActor=()=>getActor()||resolvedActor;
  const appearance=window.createBasecampPersonalAppearance({client,el,message,getActor:settingsActor,getGeneration});
  const logo=window.createBasecampPersonalLogo({client,el,message,getUnit:settingsUnit,getActor:settingsActor,getGeneration});
  const theme=window.createBasecampPersonalTheme({client,el,message,getUnit:settingsUnit,getActor:settingsActor,getGeneration});
  const buttonColors=window.createBasecampPersonalButtonColors({client,el,message,getUnit:settingsUnit,getActor:settingsActor,getGeneration});
  const notifications=window.createBasecampNotificationPreferences({client,el,message,getUnit:settingsUnit,getActor:settingsActor,getGeneration});
  let seq=0,saved=null,draft=null,ready=false,loading=false,busy=false,drag=null,contextRetry=null;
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
  const settingsSections=["scrolling-announcements","appearance","color-scheme","button-colors","quick-access","navigation-order","notifications"];
  const submenu=el("my-settings-navigation");
  const sectionButtons=[...submenu.querySelectorAll("[data-settings-section]")];
  const sectionPanes=[...el("my-settings-panel").querySelectorAll("[data-settings-pane]")];
  let currentSection=settingsSections[0];
  function selectSection(key){
    currentSection=settingsSections.includes(key)?key:settingsSections[0];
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
  const enabled=()=>!!settingsUnit()&&!!settingsActor()&&visible()&&ready&&!loading&&!busy;
  const defaults=()=>getDefaultOrder();
  const full=order=>normalize(order,defaults());
  const effectiveOrder=()=>full(saved);
  const equal=(x,y)=>JSON.stringify(x)===JSON.stringify(y);
  const dirty=()=>saved===null||draft===null?saved!==draft:!equal(full(saved),full(draft));
  const available=()=>new Set([...el("navigation").children].filter(b=>!b.hidden).map(b=>b.dataset.navKey).filter(k=>catalog.some(x=>x[0]===k)));
  function reset(){
    if(contextRetry!==null){clearTimeout(contextRetry);contextRetry=null;}
    appearance.reset();logo.reset();notifications.reset();theme.reset();buttonColors.reset();tickerReset();selectSection(settingsSections[0]);
    seq++;saved=null;draft=null;ready=false;loading=false;busy=false;drag=null;
    el("my-settings-list").replaceChildren();el("my-settings-mode").textContent="";
    for(const id of ["my-settings-reset","my-settings-reload","my-settings-save"])el(id).disabled=true;
    message("my-settings-status","");
  }
  function render(){
    if(!visible())return;
    const list=el("my-settings-list"),edit=enabled();
    el("my-settings-save").disabled=!edit||!dirty();
    el("my-settings-reset").disabled=!edit||draft===null;
    el("my-settings-reload").disabled=!settingsUnit()||!settingsActor()||loading||busy;
    el("my-settings-mode").textContent=ready?(draft===null?"Using troop default navigation.":"Personal navigation order."):"";
    list.replaceChildren();if(!ready)return;
    const allowed=available(),order=full(draft).filter(k=>allowed.has(k));
    for(const [i,key] of order.entries()){
      const info=catalog.find(x=>x[0]===key);if(!info)continue;
      const row=document.createElement("li");row.className="appearance-row";row.draggable=edit;
      const grip=document.createElement("span");grip.className="appearance-grip";grip.textContent="⠿";grip.setAttribute("aria-hidden","true");
      const name=document.createElement("span");name.className="appearance-name";name.append(icon(info[2]),document.createTextNode(info[1]));
      if(key==="menus"){const note=document.createElement("small");note.textContent="Your patrol menus";name.append(note);}
      const controls=document.createElement("div");controls.className="appearance-moves";
      for(const delta of [-1,1]){
        const button=document.createElement("button");button.type="button";button.className="secondary";button.textContent=delta<0?"↑":"↓";
        button.setAttribute("aria-label","Move "+info[1]+(delta<0?" up":" down"));
        button.title=delta<0?"Up":"Down";button.disabled=!edit||i+delta<0||i+delta>=order.length;
        button.addEventListener("click",()=>reorder(key,order[i+delta],true,delta));controls.append(button);
      }
      row.append(grip,name,controls);
      row.addEventListener("dragstart",event=>{
        if(!enabled()||!event.dataTransfer){event.preventDefault();return;}
        drag=key;event.dataTransfer.effectAllowed="move";event.dataTransfer.setData("text/plain",key);row.classList.add("appearance-dragging");
      });
      row.addEventListener("dragend",()=>{drag=null;row.classList.remove("appearance-dragging");for(const item of list.children)item.classList.remove("appearance-drop");});
      row.addEventListener("dragover",event=>{if(!enabled()||!drag||drag===key)return;event.preventDefault();event.dataTransfer.dropEffect="move";row.classList.add("appearance-drop");});
      row.addEventListener("dragleave",event=>{if(!row.contains(event.relatedTarget))row.classList.remove("appearance-drop");});
      row.addEventListener("drop",event=>{event.preventDefault();row.classList.remove("appearance-drop");const from=drag;drag=null;if(from&&from!==key)reorder(from,key);});
      list.append(row);
    }
  }
  function reorder(key,target,focus=false,direction=0){
    if(!enabled())return;
    const allowed=available(),order=full(draft);
    if(!allowed.has(key)||!allowed.has(target)||key===target)return;
    draft=move(order,order.indexOf(key),order.indexOf(target));
    if(saved===null&&equal(draft,defaults()))draft=null;
    render();message("my-settings-status",dirty()?"Order changed. Save Changes to apply it to your account.":"No unsaved changes.");
    if(focus){
      const index=full(draft).filter(k=>allowed.has(k)).indexOf(key),row=el("my-settings-list").children[index];
      const preferred=row?.querySelectorAll("button")[direction<0?0:1];
      (preferred&&!preferred.disabled?preferred:row?.querySelector("button:not(:disabled)"))?.focus();
    }
  }
  function ticket(){
    const unit=settingsUnit(),actor=settingsActor(),generation=getGeneration(),call=++seq;
    return {unit,actor,valid:()=>!!unit&&!!actor&&unit===settingsUnit()&&actor===settingsActor()&&generation===getGeneration()&&call===seq};
  }
  async function load(){
    void appearance.load();
    if(!settingsUnit()||!settingsActor()||loading||busy)return;
    const {unit,actor,valid}=ticket();loading=true;ready=false;drag=null;render();message("my-settings-status","Loading personal settings…");
    try{
      const {data,error}=await client.from("toolbox_personal_navigation").select("item_order").eq("unit_id",unit).eq("profile_id",actor).maybeSingle();
      if(!valid())return;if(error)throw error;
      saved=data?full(data.item_order):null;draft=saved?.slice()??null;ready=true;
      applyOrder();message("my-settings-status","Drag items or use the arrows to rearrange your menu.");
    }catch{if(valid())message("my-settings-status","Personal settings are unavailable. Your current navigation remains available. Select Reload to retry.",true);}
    finally{if(valid()){loading=false;render();}}
  }
  function loadPreferences(){
    if(!settingsUnit()||!settingsActor()){
      void resolveContext().then(ok=>{if(ok)loadPreferences();else retryWhenContextReady();});
      return;
    }
    void appearance.load();logo.open();notifications.open();theme.open();buttonColors.open();tickerRender();if(!tickerReady&&!tickerLoading&&!tickerBusy)void tickerLoad();
  }
  const panelObserver=new MutationObserver(()=>{if(visible())loadPreferences();});
  panelObserver.observe(el("my-settings-panel"),{attributes:true,attributeFilter:["hidden"]});
  function open(section){selectSection(section);loadPreferences();render();if(!ready&&!loading&&!busy)void load();}
  function canLeave(next){
    if(next==="my-settings-panel"||!visible())return true;
    if(!theme.canLeave()||!buttonColors.canLeave()||!logo.canLeave())return false;
    if(!notifications.canLeave()){message("notification-preferences-status","Finish saving before leaving.");return false;}
    if(tickerBusy){message("ticker-preference-status","Finish saving your announcement preference before leaving.");return false;}
    if(busy){message("my-settings-status","Finish saving before leaving this page.");return false;}
    if(dirty()&&!window.confirm("Discard unsaved personal navigation changes?"))return false;
    draft=saved?.slice()??null;drag=null;theme.discardPreview();buttonColors.discardPreview();return true;
  }
  el("my-settings-reset").addEventListener("click",()=>{
    if(!enabled())return;
    draft=null;render();message("my-settings-status",dirty()?"Troop default selected. Save Changes to remove your personal order.":"Already using the troop default.");
  });
  el("my-settings-reload").addEventListener("click",()=>{
    if(loading||busy||!visible())return;
    if(dirty()&&!window.confirm("Discard unsaved personal navigation changes?"))return;
    void load();
  });
  el("my-settings-save").addEventListener("click",async()=>{
    if(!enabled()||!dirty())return;
    const {unit,valid}=ticket(),order=draft===null?null:full(draft);
    busy=true;drag=null;render();message("my-settings-status","Saving personal settings…");
    try{
      const {error}=await client.rpc("save_toolbox_personal_navigation",{p_unit_id:unit,p_item_order:order});
      if(!valid())return;if(error)throw error;
      saved=order?.slice()??null;draft=saved?.slice()??null;applyOrder();
      message("my-settings-status",saved===null?"Troop default restored.":"Personal navigation saved.");
    }catch{if(valid())message("my-settings-status","Save could not be confirmed. Reload to check your saved settings before retrying.",true);}
    finally{if(valid()){busy=false;render();}}
  });
  return {disablePushOnSignOut:notifications.disablePushOnSignOut,clearPushAfterAuthLoss:notifications.clearPushAfterAuthLoss,reset,load:()=>{loadPreferences();return load();},open,canLeave,effectiveOrder,sync:render};
};
