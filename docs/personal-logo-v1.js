"use strict";
window.createBasecampPersonalLogo=function({client,el,message,getUnit,getActor,getGeneration}){
  const fallback="./basecamp-header-logo-v1.webp",campfire="./campfire-signin-logo-v1.webp";
  let selected="base-camp";
  function apply(choice){
    selected=choice==="campfire"?"campfire":"base-camp";
    const src=selected==="campfire"?campfire:fallback;
    for(const image of document.querySelectorAll(".basecamp-banner-logo,.access-loading-logo")){
      image.src=src;
      image.alt=selected==="campfire"?"CAMPfire Outdoor Adventure":"BASE C.A.M.P.";
    }
  }
  let ready=false,loading=false,busy=false,saved="base-camp",draft="base-camp",seq=0;
  const visible=()=>!el("my-settings-panel").hidden;
  const validKey=v=>v==="campfire"||v==="base-camp";
  function render(){
    for(const button of document.querySelectorAll("[data-logo-choice]")){const active=button.dataset.logoChoice===draft;button.setAttribute("aria-pressed",String(active));button.disabled=!ready||loading||busy||!visible();}
    el("logo-preference-save").disabled=!ready||loading||busy||draft===saved||!visible();el("logo-preference-reload").hidden=ready&&!loading;el("logo-preference-reload").disabled=loading||busy||!getUnit()||!getActor();
  }
  function reset(){seq++;ready=false;loading=false;busy=false;saved=draft="base-camp";apply("base-camp");render();message("logo-preference-status","");}
  async function load(){
    if(!getUnit()||!getActor()||loading||busy)return;const unit=getUnit(),actor=getActor(),generation=getGeneration(),ticket=++seq;loading=true;render();
    try{const {data,error}=await client.from("toolbox_personal_logo_preference").select("logo_key").eq("unit_id",unit).eq("profile_id",actor).maybeSingle();if(ticket!==seq||unit!==getUnit()||actor!==getActor()||generation!==getGeneration())return;if(error||data&&!validKey(data.logo_key))throw Error("Invalid logo preference");saved=draft=data?.logo_key??"base-camp";ready=true;apply(saved);message("logo-preference-status","");}
    catch{if(ticket===seq)message("logo-preference-status","Logo preference is unavailable. Select Reload to retry.",true);}finally{if(ticket===seq){loading=false;render();}}
  }
  for(const button of document.querySelectorAll("[data-logo-choice]"))button.addEventListener("click",()=>{if(!ready||loading||busy||!visible())return;draft=button.dataset.logoChoice;apply(draft);render();});
  el("logo-preference-reload").addEventListener("click",()=>{if(visible()&&!busy)void load();});
  el("logo-preference-save").addEventListener("click",async()=>{if(!ready||busy||draft===saved||!visible())return;const unit=getUnit(),actor=getActor(),generation=getGeneration(),ticket=++seq;busy=true;render();message("logo-preference-status","Saving logo preference…");try{const {error}=await client.rpc("save_toolbox_personal_logo_preference",{p_unit_id:unit,p_logo_key:draft});if(ticket!==seq||unit!==getUnit()||actor!==getActor()||generation!==getGeneration())return;if(error)throw error;saved=draft;apply(saved);message("logo-preference-status","Logo preference saved to your account.");}catch{if(ticket===seq){draft=saved;apply(saved);message("logo-preference-status","Could not confirm the logo preference. Reload and try again.",true);}}finally{if(ticket===seq){busy=false;render();}}});
  reset();
  return {apply,reset,load:()=>{void load();},open:()=>{render();if(!ready&&!loading&&!busy)void load();},canLeave:()=>!busy};
};
