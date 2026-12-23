"use strict";
// Fixed allowlist; no user-supplied CSS or inline style attributes.
window.createBasecampPersonalTheme=function({client,el,message,getUnit,getActor,getGeneration,canManage}){
 const choices=["forest","blue-ridge","riverstone","mountain-slate","olive-trail","cedar","burgundy","heather","denim-linen"],validTheme=key=>choices.includes(key);
 const DEFAULT_THEME="denim-linen";
 let seq=0,saved=DEFAULT_THEME,draft=DEFAULT_THEME,ready=false,loading=false,busy=false;
 const visible=()=>!el("my-settings-panel").hidden&&!el("my-settings-color-scheme").hidden;
 const buttons=()=>el("my-settings-panel").querySelectorAll("[data-theme-choice]");
 const active=()=>!!getUnit()&&!!getActor();
 const editable=()=>active()&&canManage()&&visible()&&ready&&!loading&&!busy;
 function apply(key){
  const root=document.documentElement;
  if(key==="forest")root.removeAttribute("data-basecamp-theme");
  else root.setAttribute("data-basecamp-theme",validTheme(key)?key:DEFAULT_THEME);
 }
 function render(){
  for(const button of buttons()){
   button.disabled=!editable();
   button.setAttribute("aria-pressed",String(button.dataset.themeChoice===draft));
  }
  el("theme-save").disabled=!editable()||saved===draft;
  el("theme-reload").hidden=ready||loading;
  el("theme-reload").disabled=!active()||!canManage()||!visible()||loading||busy;
 }
 function reset(){
  seq++;saved=DEFAULT_THEME;draft=saved;ready=false;loading=false;busy=false;apply(saved);
  render();message("theme-status","");
 }
 function ticket(){
  const unit=getUnit(),actor=getActor(),g=getGeneration(),call=++seq;
  return {unit,actor,valid:()=>!!unit&&!!actor&&unit===getUnit()&&actor===getActor()&&g===getGeneration()&&call===seq};
 }
 async function load(){
  if(!active()||loading||busy)return;
  const {unit,actor,valid}=ticket();loading=true;ready=false;render();
  message("theme-status","Loading color scheme…");
  try{
   const {data,error}=await client.from("toolbox_unit_theme").select("theme").eq("unit_id",unit).maybeSingle();
   if(!valid())return;
   if(error||data&&!validTheme(data.theme)&&data.theme!=="campfire")throw Error("Invalid theme response");
   saved=data?.theme==="campfire"?DEFAULT_THEME:(data?.theme||DEFAULT_THEME);draft=saved;ready=true;apply(saved);message("theme-status","");
  }catch{if(valid())message("theme-status","Color settings are unavailable. Select Retry after deployment or refresh the page.",true);}
  finally{if(valid()){loading=false;render();}}
 }
 function open(){render();if(!ready&&!loading&&!busy)void load();}
 function canLeave(){
  if(!busy)return true;
  message("theme-status","Finish saving your color scheme before leaving.");return false;
 }
 function discardPreview(){
  draft=saved;apply(saved);render();
  if(ready)message("theme-status","");
 }
 for(const button of buttons())button.addEventListener("click",()=>{
  const key=button.dataset.themeChoice;if(!editable()||!validTheme(key))return;
  draft=key;apply(draft);render();
  message("theme-status",draft===saved?"":"Previewing this scheme. Save Color Scheme to keep it; leaving without saving restores your previous scheme.");
 });
 el("theme-reload").addEventListener("click",()=>{if(active()&&canManage()&&visible()&&!loading&&!busy)void load();});
 el("theme-save").addEventListener("click",async()=>{
  if(!editable()||saved===draft)return;
  const {unit,valid}=ticket(),key=draft;
  busy=true;render();message("theme-status","Saving color scheme…");
  try{
   const {error}=await client.rpc("save_toolbox_unit_theme",{p_unit_id:unit,p_theme:key});
   if(!valid()||!canManage())return;if(error)throw error;
   saved=key;draft=key;apply(saved);
   message("theme-status","Color scheme saved for the troop.");
  }catch{if(valid())message("theme-status","Could not confirm the save. Retry or reload to check your saved color scheme.",true);}
  finally{if(valid()){busy=false;render();}}
 });
 return {reset,load,open,canLeave,discardPreview};
};
