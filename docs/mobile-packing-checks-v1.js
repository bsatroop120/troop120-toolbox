"use strict";
// Personal progress only. Authenticated RLS protects the account's own checkmarks.
// Hash item text plus its heading and duplicate occurrence, so edits do not
// accidentally mark unrelated equipment as packed.
window.enhanceBasecampPackingChecks=async function({client,card,body,row,getGeneration,getUnit}){
  const items=[...body.querySelectorAll(".packing-checklist>li")];
  if(!items.length)return;
  const generation=getGeneration(),unit=getUnit();
  const valid=()=>card.isConnected&&generation===getGeneration()&&unit===getUnit();
  const create=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n;};
  const controls=create("div","mobile-check-controls");
  const summary=create("strong","","My packing progress");
  const reset=create("button","secondary","Reset checklist");reset.type="button";reset.disabled=true;
  const status=create("p","mobile-check-status","Loading your personal checklist…");status.setAttribute("role","status");status.setAttribute("aria-live","polite");
  controls.append(summary,reset,status);body.before(controls);
  const entries=[],counts=new Map();
  let profile=null,checked=new Set(),saving=false,ready=false;
  function render(){
    if(!valid())return;
    for(const e of entries){e.input.checked=checked.has(e.key);e.input.disabled=!ready||saving;}
    summary.textContent=entries.filter(e=>checked.has(e.key)).length+" of "+entries.length+" packed";
    reset.disabled=!ready||saving||checked.size===0;
  }
  async function save(next){
    if(!valid()||!ready||saving)return;
    const before=checked;checked=new Set(next);saving=true;render();status.textContent="Saving…";
    try{
      const {error}=await client.from("toolbox_personal_packing_checks").upsert({list_id:row.id,profile_id:profile,checked:[...checked]},{onConflict:"list_id,profile_id"});
      if(error)throw error;
      if(valid())status.textContent="Saved to your account.";
    }catch{
      checked=before;
      if(valid())status.textContent="Could not save. Your previous saved checklist is unchanged. Refresh and try again.";
    }finally{saving=false;render();}
  }
  try{
    if(items.length>500)throw Error("Checklist exceeds limit");
    const session=await client.auth.getSession();
    profile=session.data?.session?.user?.id;
    if(session.error||!profile||!valid())throw Error("Sign in required");
    for(const item of items){
      const title=item.textContent.trim();
      const heading=item.closest(".packing-section")?.querySelector(".packing-section-heading")?.textContent.trim()||"";
      const seed=JSON.stringify([heading,title]);const count=(counts.get(seed)||0)+1;counts.set(seed,count);
      const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(seed+"#"+count));
      if(!valid())return;
      const key=Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,"0")).join("");
      const label=create("label"),input=create("input");input.type="checkbox";input.disabled=true;
      label.append(input,create("span","",title));item.replaceChildren(label);item.classList.add("mobile-check-item");
      entries.push({key,input});
      input.addEventListener("change",()=>{const next=new Set(checked);if(input.checked)next.add(key);else next.delete(key);void save(next);});
    }
    const {data,error}=await client.from("toolbox_personal_packing_checks").select("checked").eq("list_id",row.id).eq("profile_id",profile).maybeSingle();
    if(!valid())return;
    if(error)throw error;
    const keys=new Set(entries.map(e=>e.key));
    checked=new Set((Array.isArray(data?.checked)?data.checked:[]).filter(k=>keys.has(k)));
    ready=true;status.textContent="Personal to your account. Your checkmarks do not change the troop list.";render();
    reset.addEventListener("click",()=>{if(window.confirm("Clear your personal checkmarks for this list?"))void save(new Set());});
  }catch{
    if(valid()){status.textContent="Personal saving is unavailable. Refresh the list to retry. The troop's packing list is still available.";render();}
  }
};
