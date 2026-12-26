"use strict";
// Fixed allowlist; no user-supplied CSS or inline style attributes.
window.createBasecampPersonalTheme=function({client,el,message,getUnit,getActor,getGeneration,canManage}){
 const choices=["forest","blue-ridge","riverstone","mountain-slate","olive-trail","cedar","burgundy","heather","denim-linen"],validTheme=key=>choices.includes(key);
 const DEFAULT_THEME="denim-linen";
 const backgroundChoices=[["linen","Linen","#f1eee7"],["light-blue","Light Blue","#e5edf3"],["sage-green","Sage Green","#e2ebdd"],["light-gray","Light Gray","#e9eaec"],["none","None","#ffffff"]];
 const validBackground=key=>backgroundChoices.some(([value])=>value===key);
 let seq=0,saved=DEFAULT_THEME,draft=DEFAULT_THEME,savedBackground="linen",draftBackground="linen",ready=false,loading=false,busy=false,backgroundBusy=false;
 const visible=()=>!el("my-settings-panel").hidden;
 const buttons=()=>el("my-settings-panel").querySelectorAll("[data-theme-choice]");
 const backgroundPane=()=>el("my-settings-section-background");
 const backgroundButtons=()=>backgroundPane()?.querySelectorAll("[data-section-background-choice]")||[];
 const backgroundVisible=()=>visible()&&!!backgroundPane()&&!backgroundPane().hidden;
 function applyBackground(key){const value=validBackground(key)?key:"linen",root=document.documentElement;root.dataset?root.dataset.basecampSectionBackground=value:root.setAttribute("data-basecamp-section-background",value);const preview=el("section-background-preview");if(preview?.dataset)preview.dataset.sectionBackground=value;}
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
  for(const radio of backgroundButtons()){radio.disabled=!editable()||!backgroundVisible()||backgroundBusy;radio.checked=radio.dataset.sectionBackgroundChoice===draftBackground;}
  el("section-background-save").disabled=!editable()||!backgroundVisible()||backgroundBusy||savedBackground===draftBackground;
  el("section-background-reload").hidden=ready||loading;el("section-background-reload").disabled=!active()||!canManage()||!backgroundVisible()||loading||backgroundBusy;
  el("theme-reload").hidden=ready||loading;
  el("theme-reload").disabled=!active()||!canManage()||!visible()||loading||busy;
 }
 function reset(){
  seq++;saved=DEFAULT_THEME;draft=saved;savedBackground=draftBackground="linen";ready=false;loading=false;busy=false;backgroundBusy=false;apply(saved);applyBackground(savedBackground);
  render();message("theme-status","");message("section-background-status","");
 }
 function ticket(){
  const unit=getUnit(),actor=getActor(),g=getGeneration(),call=++seq;
  return {unit,actor,valid:()=>!!unit&&!!actor&&unit===getUnit()&&actor===getActor()&&g===getGeneration()&&call===seq};
 }
 async function load(){
  if(!active()||loading||busy||backgroundBusy)return;
  const {unit,actor,valid}=ticket();loading=true;ready=false;render();
  message("theme-status","Loading color scheme…");
  try{
   const {data,error}=await client.from("toolbox_unit_theme").select("theme,section_background").eq("unit_id",unit).maybeSingle();
   if(!valid())return;
   if(error||data&&!validTheme(data.theme)&&data.theme!=="campfire")throw Error("Invalid theme response");
   saved=data?.theme==="campfire"?DEFAULT_THEME:(data?.theme||DEFAULT_THEME);draft=saved;savedBackground=validBackground(data?.section_background)?data.section_background:"linen";draftBackground=savedBackground;ready=true;apply(saved);applyBackground(savedBackground);message("theme-status","");message("section-background-status","");
  }catch{if(valid()){message("theme-status","Color settings are unavailable. Select Retry after deployment or refresh the page.",true);message("section-background-status","Color settings are unavailable. Select Retry or refresh the page.",true);}}
  finally{if(valid()){loading=false;render();}}
 }
 function open(){render();if(!ready&&!loading&&!busy)void load();}
 function canLeave(){
  if(!busy&&!backgroundBusy)return true;
  message(backgroundBusy?"section-background-status":"theme-status",backgroundBusy?"Finish saving the section background before leaving.":"Finish saving your color scheme before leaving.");return false;
 }
 function discardPreview(){
  draft=saved;draftBackground=savedBackground;apply(saved);applyBackground(savedBackground);render();
  if(ready)message("theme-status","");
 }
 for(const button of buttons())button.addEventListener("click",()=>{
  const key=button.dataset.themeChoice;if(!editable()||!validTheme(key))return;
  draft=key;apply(draft);render();
  message("theme-status",draft===saved?"":"Previewing this scheme. Save Color Scheme to keep it; leaving without saving restores your previous scheme.");
 });
 el("theme-reload").addEventListener("click",()=>{if(active()&&canManage()&&visible()&&!loading&&!busy)void load();});
 el("section-background-reload").addEventListener("click",()=>{if(active()&&canManage()&&backgroundVisible()&&!loading&&!backgroundBusy)void load();});
 for(const radio of backgroundButtons())radio.addEventListener("change",()=>{const key=radio.dataset.sectionBackgroundChoice;if(!editable()||!backgroundVisible()||!validBackground(key)){render();return;}draftBackground=key;applyBackground(key);render();message("section-background-status",key===savedBackground?"":"Previewing this background across supported resource sections. Save to keep it; leaving without saving restores the saved color.");});
 el("section-background-save").addEventListener("click",async()=>{if(!editable()||!backgroundVisible()||backgroundBusy||draftBackground===savedBackground)return;const {unit,valid}=ticket(),key=draftBackground;backgroundBusy=true;render();message("section-background-status","Saving section background color?");try{const {error}=await client.rpc("save_toolbox_unit_section_background",{p_unit_id:unit,p_background:key});if(!valid()||!canManage())return;if(error)throw error;savedBackground=key;draftBackground=key;applyBackground(key);message("section-background-status","Section background saved for the unit.");}catch{if(valid())message("section-background-status","Could not confirm the save. Retry or reload to check the saved color.",true);}finally{if(valid()){backgroundBusy=false;render();}}});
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
