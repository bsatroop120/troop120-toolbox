"use strict";
window.createBasecampMySettings=function({client,el,message,icon,catalog,normalize,move,getUnit,getActor,getGeneration,getDefaultOrder,applyOrder}){
  const theme=window.createBasecampPersonalTheme({client,el,message,getUnit,getActor,getGeneration});
  const buttonColors=window.createBasecampPersonalButtonColors({client,el,message,getUnit,getActor,getGeneration});
  let seq=0,saved=null,draft=null,ready=false,loading=false,busy=false,drag=null;
  const visible=()=>!el("my-settings-panel").hidden;
  const enabled=()=>!!getUnit()&&!!getActor()&&visible()&&ready&&!loading&&!busy;
  const defaults=()=>getDefaultOrder();
  const full=order=>normalize(order,defaults());
  const effectiveOrder=()=>full(saved);
  const equal=(x,y)=>JSON.stringify(x)===JSON.stringify(y);
  const dirty=()=>saved===null||draft===null?saved!==draft:!equal(full(saved),full(draft));
  const available=()=>new Set([...el("navigation").children].filter(b=>!b.hidden).map(b=>b.dataset.navKey).filter(k=>catalog.some(x=>x[0]===k)));
  function reset(){
    theme.reset();buttonColors.reset();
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
    el("my-settings-reload").disabled=!getUnit()||!getActor()||loading||busy;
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
    const unit=getUnit(),actor=getActor(),generation=getGeneration(),call=++seq;
    return {unit,actor,valid:()=>!!unit&&!!actor&&unit===getUnit()&&actor===getActor()&&generation===getGeneration()&&call===seq};
  }
  async function load(){
    if(!getUnit()||!getActor()||loading||busy)return;
    const {unit,actor,valid}=ticket();loading=true;ready=false;drag=null;render();message("my-settings-status","Loading personal settings…");
    try{
      const {data,error}=await client.from("toolbox_personal_navigation").select("item_order").eq("unit_id",unit).eq("profile_id",actor).maybeSingle();
      if(!valid())return;if(error)throw error;
      saved=data?full(data.item_order):null;draft=saved?.slice()??null;ready=true;
      applyOrder();message("my-settings-status","Drag items or use the arrows to rearrange your menu.");
    }catch{if(valid())message("my-settings-status","Personal settings are unavailable. Your current navigation remains available. Select Reload to retry.",true);}
    finally{if(valid()){loading=false;render();}}
  }
  function open(){theme.open();buttonColors.open();render();if(!ready&&!loading&&!busy)void load();}
  function canLeave(next){
    if(next==="my-settings-panel"||!visible())return true;
    if(!theme.canLeave()||!buttonColors.canLeave())return false;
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
  return {reset,load:()=>{void theme.load();void buttonColors.load();return load();},open,canLeave,effectiveOrder,sync:render};
};
