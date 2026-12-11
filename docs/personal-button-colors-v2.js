"use strict";
// Fixed allowlist; no user-supplied CSS or inline style attributes.
window.createBasecampPersonalButtonColors=function({client,el,message,getUnit,getActor,getGeneration}){
 const choices=["green-gold","gold-green","navy-cream","sage-forest","slate-white","burgundy-cream","teal-white","sand-brown","plum-lavender","ice-navy","denim-linen"],validPalette=key=>choices.includes(key);
 const DEFAULT_PALETTE="denim-linen";
 let seq=0,saved=DEFAULT_PALETTE,draft=DEFAULT_PALETTE,ready=false,loading=false,busy=false;
 const visible=()=>!el("my-settings-panel").hidden;
 const buttons=()=>el("my-settings-panel").querySelectorAll("[data-button-color-choice]");
 const active=()=>!!getUnit()&&!!getActor();
 const editable=()=>active()&&visible()&&ready&&!loading&&!busy;
 function apply(key){
  const root=document.documentElement;
  root.setAttribute("data-basecamp-button-colors",validPalette(key)?key:DEFAULT_PALETTE);
 }
 function render(){
  for(const button of buttons()){
   button.disabled=!editable();
   button.setAttribute("aria-pressed",String(button.dataset.buttonColorChoice===draft));
  }
  el("button-colors-save").disabled=!editable()||saved===draft;
  el("button-colors-reload").hidden=ready||loading;
  el("button-colors-reload").disabled=!active()||loading||busy;
 }
 function reset(){
  seq++;saved=DEFAULT_PALETTE;draft=saved;ready=false;loading=false;busy=false;apply(saved);
  render();message("button-colors-status","");
 }
 function ticket(){
  const unit=getUnit(),actor=getActor(),g=getGeneration(),call=++seq;
  return {unit,actor,valid:()=>!!unit&&!!actor&&unit===getUnit()&&actor===getActor()&&g===getGeneration()&&call===seq};
 }
 async function load(){
  if(!active()||loading||busy)return;
  const {unit,actor,valid}=ticket();loading=true;ready=false;render();
  message("button-colors-status","Loading button colors…");
  try{
   const {data,error}=await client.from("toolbox_personal_button_colors").select("palette").eq("unit_id",unit).eq("profile_id",actor).maybeSingle();
   if(!valid())return;
   if(error||data&&!validPalette(data.palette))throw Error("Invalid button color response");
   saved=data?.palette||DEFAULT_PALETTE;draft=saved;ready=true;apply(saved);message("button-colors-status","");
  }catch{if(valid())message("button-colors-status","Button color settings are unavailable. Select Retry after deployment or refresh the page.",true);}
  finally{if(valid()){loading=false;render();}}
 }
 function open(){render();if(!ready&&!loading&&!busy)void load();}
 function canLeave(){
  if(!busy)return true;
  message("button-colors-status","Finish saving your button colors before leaving.");return false;
 }
 function discardPreview(){
  draft=saved;apply(saved);render();
  if(ready)message("button-colors-status","");
 }
 for(const button of buttons())button.addEventListener("click",()=>{
  const key=button.dataset.buttonColorChoice;if(!editable()||!validPalette(key))return;
  draft=key;apply(draft);render();
  message("button-colors-status",draft===saved?"":"Previewing these colors. Save Button Colors to keep it; leaving without saving restores your previous colors.");
 });
 el("button-colors-reload").addEventListener("click",()=>{if(active()&&!loading&&!busy)void load();});
 el("button-colors-save").addEventListener("click",async()=>{
  if(!editable()||saved===draft)return;
  const {unit,valid}=ticket(),key=draft;
  busy=true;render();message("button-colors-status","Saving button colors…");
  try{
   const {error}=await client.rpc("save_toolbox_personal_button_colors",{p_unit_id:unit,p_palette:key});
   if(!valid())return;if(error)throw error;
   saved=key;draft=key;apply(saved);
   message("button-colors-status","Button colors saved to your account.");
  }catch{if(valid())message("button-colors-status","Could not confirm the save. Retry or reload to check your saved button colors.",true);}
  finally{if(valid()){busy=false;render();}}
 });
 return {reset,load,open,canLeave,discardPreview};
};
