"use strict";
window.createBasecampQuickAccess=function({client,el,message,icon,getUnit,getActor,getGeneration,canOpen,navigate}){
  const catalog=[{"key":"band","title":"BAND","icon":"chat","url":"https://band.us/band/89924015"},{"key":"troop-website","title":"Troop Website","icon":"globe","url":"http://bsatroop120.net/"},{"key":"venmo","title":"Venmo","icon":"payment","panel":"venmo-panel"},{"key":"packing","title":"Pack Lists","icon":"pack","panel":"packing-panel"},{"key":"scoutbook","title":"Scoutbook Plus","icon":"book","url":"https://advancements.scouting.org/roster"},{"key":"minutes","title":"PLC Minutes","icon":"list","panel":"leadership-reports-panel","tool":"minutes"},{"key":"events","title":"Upcoming Events","icon":"calendar","panel":"overview-panel"},{"key":"calendar","title":"Troop Calendar","icon":"calendar","panel":"troop-calendar-panel"},{"key":"photos","title":"Pictures & Albums","icon":"image","panel":"photos-panel"},{"key":"advancement","title":"My Advancement","icon":"award","panel":"advancement-panel"},{"key":"my-scouts","title":"My Scouts","icon":"people","panel":"my-scouts-panel"},{"key":"meetings","title":"Meeting Plans","icon":"list","panel":"leadership-reports-panel","tool":"meetings"},{"key":"plc","title":"PLC Agendas","icon":"meeting","panel":"leadership-reports-panel","tool":"plc"},{"key":"reports","title":"Leadership Reports","icon":"list","panel":"leadership-reports-panel","tool":"reports"},{"key":"quartermaster","title":"Quartermaster","icon":"box","panel":"leadership-reports-panel","tool":"quartermaster"},{"key":"eagles","title":"Eagles Nest","icon":"award","panel":"eagles-panel"},{"key":"trail-eagle","title":"Trail to Eagle","icon":"award","panel":"eagle-resources-panel"},{"key":"bylaws","title":"Troop Bylaws","icon":"book","panel":"bylaws-panel"},{"key":"electronic-policy","title":"Electronic Use Policy","icon":"book","panel":"electronic-policy-panel"},{"key":"camping-gear","title":"Camping Gear","icon":"tent","panel":"resource-library-panel","tool":"camping-gear"},{"key":"uniform","title":"Uniform Guide","icon":"book","panel":"resource-library-panel","tool":"uniform-guide"},{"key":"welcome","title":"New Scouts & Parents","icon":"people","panel":"welcome-panel"},{"key":"handbook","title":"Parent & Scout Handbook","icon":"book","panel":"parent-handbook-panel"},{"key":"orientation","title":"Orientation Slideshow","icon":"list","panel":"orientation-panel"},{"key":"first-campout","title":"First Campout Gear","icon":"tent","panel":"first-campout-panel"},{"key":"certificate","title":"Troop Certificate Builder","icon":"award","url":"https://bsatroop120.github.io/scout-certificate/"},{"key":"profile","title":"My Profile","icon":"profile","panel":"profile-panel"}];
  const byKey=new Map(catalog.map(c=>[c.key,c]));
  const defaults=catalog.slice(0,6).map(c=>c.key);
  const MAX=6;
  let saved=null,draft=null,ready=false,loading=false,busy=false,seq=0;
  const active=()=>!!getUnit()&&!!getActor();
  const visible=()=>!el("my-settings-panel").hidden;
  const allowed=c=>active()&&(!c.panel||canOpen(c.panel));
  const filter=keys=>(keys??defaults).filter(k=>byKey.has(k)&&allowed(byKey.get(k)));
  const same=(x,y)=>JSON.stringify(x)===JSON.stringify(y);
  const dirty=()=>!same(saved,draft);
  const edit=()=>active()&&visible()&&ready&&!loading&&!busy;
  const validOrder=keys=>Array.isArray(keys)&&keys.length<=MAX&&new Set(keys).size===keys.length&&keys.every(k=>byKey.has(k));
  const node=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
  function button(title,fn,cls="secondary"){const b=node("button",cls,title);b.type="button";b.addEventListener("click",fn);return b;}
  function renderDashboard(){
    const grid=el("dashboard-quick-grid");grid.replaceChildren();
    el("dashboard-quick-customize").disabled=!active()||!canOpen("my-settings-panel");
    if(!active())return;
    const keys=filter(saved);
    for(const key of keys){
      const c=byKey.get(key);
      let tile;
      if(c.url){tile=node("a","dashboard-quick-tile");tile.href=c.url;tile.target="_blank";tile.rel="noopener noreferrer";tile.setAttribute("aria-label","Open "+c.title+" in a new tab");}
      else tile=button("",()=>{if(active()&&allowed(c))navigate(c.panel,c.tool??null);},"dashboard-quick-tile");
      tile.append(icon(c.icon),node("strong","",c.title));grid.append(tile);
    }
    if(!keys.length)grid.append(node("p","dashboard-muted quick-access-empty","No shortcuts selected. Use Customize to add your favorites."));
  }
  function render(){
    if(!visible())return;
    const keys=filter(draft),editable=edit(),selected=el("quick-access-selected"),options=el("quick-access-options");
    selected.replaceChildren();options.replaceChildren();
    el("quick-access-count").textContent=keys.length+" of 6 selected";
    el("quick-access-mode").textContent=ready?(draft===null?"Using the default shortcuts":"Personal shortcuts"):"";
    el("quick-access-save").disabled=!editable||!dirty();
    el("quick-access-default").disabled=!editable||draft===null;
    el("quick-access-reload").disabled=!active()||loading||busy;
    if(!ready)return;
    for(const [i,key] of keys.entries()){
      const c=byKey.get(key),row=node("li","quick-access-selected-row");
      const name=node("span","quick-access-name");name.append(icon(c.icon),node("span","",c.title));
      const controls=node("div","quick-access-moves");
      for(const delta of [-1,1]){
        const b=button(delta<0?"↑":"↓",()=>{
          if(!edit())return;const next=filter(draft);const p=next.indexOf(key),q=p+delta;
          if(p<0||q<0||q>=next.length)return;[next[p],next[q]]=[next[q],next[p]];draft=next;changed();
          const row=selected.children[q];row?.querySelector(delta<0?"button:first-child":"button:nth-child(2)")?.focus();
        });b.setAttribute("aria-label","Move "+c.title+(delta<0?" up":" down"));b.disabled=!editable||i+delta<0||i+delta>=keys.length;controls.append(b);
      }
      const remove=button("Remove",()=>toggle(key,false));remove.setAttribute("aria-label","Remove "+c.title);remove.disabled=!editable;controls.append(remove);row.append(name,controls);selected.append(row);
    }
    for(const c of catalog.filter(allowed)){
      const label=node("label","quick-access-choice"),input=node("input");input.type="checkbox";input.checked=keys.includes(c.key);input.disabled=!editable||(!input.checked&&keys.length>=MAX);
      input.addEventListener("change",()=>{toggle(c.key,input.checked);options.querySelector('input[data-shortcut="'+c.key+'"]')?.focus();});input.dataset.shortcut=c.key;
      label.append(input,icon(c.icon),node("span","",c.title));options.append(label);
    }
  }
  function changed(){render();message("quick-access-status",dirty()?"Save Quick Access to apply your changes.":"No unsaved changes.");}
  function toggle(key,on){
    if(!edit()||!byKey.has(key)||!allowed(byKey.get(key)))return;
    const keys=filter(draft);
    if(on&&!keys.includes(key)){if(keys.length>=MAX)return;keys.push(key);}
    if(!on&&keys.includes(key))keys.splice(keys.indexOf(key),1);
    draft=keys;changed();
  }
  function ticket(){
    const unit=getUnit(),actor=getActor(),generation=getGeneration(),call=++seq;
    return {unit,actor,valid:()=>!!unit&&!!actor&&unit===getUnit()&&actor===getActor()&&generation===getGeneration()&&call===seq};
  }
  async function load(){
    if(!active()||loading||busy)return;
    const {unit,actor,valid}=ticket();loading=true;ready=false;render();
    message("quick-access-status","Loading Quick Access…");
    try{
      const {data,error}=await client.from("toolbox_personal_quick_access").select("shortcuts").eq("unit_id",unit).eq("profile_id",actor).maybeSingle();
      if(!valid())return;
      if(error||data&&!validOrder(data.shortcuts))throw Error("Invalid shortcuts");
      saved=data?data.shortcuts.slice():null;draft=saved?.slice()??null;ready=true;renderDashboard();message("quick-access-status","");
    }catch{if(valid())message("quick-access-status","Quick Access settings are unavailable. Your dashboard remains usable. Select Reload to retry.",true);}
    finally{if(valid()){loading=false;render();}}
  }
  function reset(){seq++;saved=null;draft=null;ready=false;loading=false;busy=false;el("dashboard-quick-grid").replaceChildren();el("quick-access-selected").replaceChildren();el("quick-access-options").replaceChildren();message("quick-access-status","");}
  function open(){render();if(!ready&&!loading&&!busy)void load();}
  function canLeave(next){
    if(next==="my-settings-panel"||!visible())return true;
    if(busy){message("quick-access-status","Finish saving Quick Access before leaving.");return false;}
    if(dirty()&&!window.confirm("Discard unsaved Quick Access changes?"))return false;
    draft=saved?.slice()??null;return true;
  }
  el("dashboard-quick-customize").addEventListener("click",()=>{if(active()&&canOpen("my-settings-panel"))navigate("my-settings-panel");});
  el("quick-access-default").addEventListener("click",()=>{if(edit()){draft=null;changed();}});
  el("quick-access-reload").addEventListener("click",()=>{if(active()&&!loading&&!busy&&(!dirty()||window.confirm("Discard unsaved Quick Access changes?")))void load();});
  el("quick-access-save").addEventListener("click",async()=>{
    if(!edit()||!dirty())return;
    const {unit,valid}=ticket(),order=draft===null?null:filter(draft);
    busy=true;render();message("quick-access-status","Saving Quick Access…");
    try{
      const {error}=await client.rpc("save_toolbox_personal_quick_access",{p_unit_id:unit,p_shortcuts:order});
      if(!valid())return;if(error)throw error;
      saved=order?.slice()??null;draft=saved?.slice()??null;renderDashboard();message("quick-access-status",saved===null?"Default shortcuts restored.":"Quick Access saved to your account.");
    }catch{if(valid())message("quick-access-status","Save could not be confirmed. Reload before retrying.",true);}
    finally{if(valid()){busy=false;render();}}
  });
  return {reset,open,load,canLeave,renderDashboard};
};
