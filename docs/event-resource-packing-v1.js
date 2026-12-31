"use strict";
// Event-specific packing copies and progress. Never write to the master card,
// never send a caller-supplied audience or cutoff, and never enumerate the roster.
window.createBasecampEventResourcePacking=function({client,el,getUnit,getGeneration,onAttached=()=>{}}){
 const panel=el("event-resource-packing"),content=el("event-resource-packing-content"),message=el("event-resource-packing-status");
 if(!panel||!content||!message)return null;
 const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
 const text=(tag,value,cls="")=>{const n=document.createElement(tag);if(cls)n.className=cls;n.textContent=value;return n;};
 const button=(label,fn,primary=false)=>{const b=text("button",label,primary?"":"secondary");b.type="button";b.addEventListener("click",fn);return b;};
 const option=(label,value)=>{const o=text("option",label);o.value=value;return o;};
 const validItems=items=>Array.isArray(items)&&items.length>0&&items.length<=200&&items.every(i=>i&&uuid.test(i.id)&&typeof i.label==="string"&&i.label.trim()&&i.label.length<=160)&&new Set(items.map(i=>i.id)).size===items.length;
 const copyItems=items=>items.map(i=>({id:i.id,label:i.label}));
 const validVersion=x=>Number.isInteger(x)&&x>0;
 const validate=data=>data&&typeof data.can_manage==="boolean"&&Number.isFinite(Date.parse(data.expires_at))&&Array.isArray(data.lists)&&data.lists.every(l=>uuid.test(l.id)&&typeof l.title==="string"&&typeof l.description==="string"&&validItems(l.checklist_items)&&validVersion(l.version))&&Array.isArray(data.subjects)&&data.subjects.every(s=>uuid.test(s.id)&&typeof s.name==="string"&&["adult","youth"].includes(s.member_type)&&typeof s.self==="boolean")&&Array.isArray(data.masters)&&data.masters.every(m=>uuid.test(m.id)&&typeof m.title==="string"&&validVersion(m.version));
 let ctx=null,state=null,subject=null,sequence=0,checkSequence=0,loading=false,busy=false,suspended=false,draft=null,expiryTimer=null;
 let checks=new Map(),listNodes=new Map(),failed=false;
 function valid(ticket,context){return ticket===sequence&&ctx===context&&getUnit()===context.unit&&getGeneration()===context.generation&&!el("event-details-panel").hidden;}
 function status(value,error=false){message.textContent=value;message.dataset.error=String(error);}
 function clearPrint(){document.body.classList.remove("resource-checklist-print-mode");document.getElementById("resource-checklist-print")?.remove();}
 function reset(){sequence++;checkSequence++;if(expiryTimer!==null)clearTimeout(expiryTimer);expiryTimer=null;ctx=null;state=null;subject=null;draft=null;loading=false;busy=false;failed=false;checks=new Map();listNodes=new Map();content.replaceChildren();status("");panel.hidden=true;clearPrint();}
 function setSuspended(value){suspended=!!value;visibility();}
 function visibility(){panel.hidden=suspended||!ctx||(!loading&&!failed&&(!state||(!state.can_manage&&!state.lists.length)));}
 function isDirty(){return draft!==null&&JSON.stringify({title:draft.title,description:draft.description,items:draft.items})!==draft.baseline;}
 function canLeave(){if(busy)return false;if(isDirty()&&!window.confirm("Discard unsaved event packing list edits?"))return false;if(draft){draft=null;render();}return true;}
 function expired(){return !!state&&Date.parse(state.expires_at)<=Date.now();}
 function expire(){if(!ctx||!state)return;if(!expired()){armExpiry();return;}sequence++;checkSequence++;checks.clear();listNodes.clear();draft=null;busy=false;loading=false;failed=true;state=null;content.replaceChildren();status("Packing checkmarks have reset at the end of the event's final day.");visibility();}
 function armExpiry(){
  if(expiryTimer!==null)clearTimeout(expiryTimer);
  expiryTimer=null;if(!state)return;
  const delay=Math.max(0,Date.parse(state.expires_at)-Date.now());
  expiryTimer=setTimeout(expire,Math.min(delay+10,2147483647));
 }
 function locked(){return loading||busy||!!draft||failed||expired();}
 function sync(){
  for(const n of content.querySelectorAll("[data-packing-control]"))n.disabled=locked();
  for(const [id,n] of listNodes){
   const values=checks.get(id),ready=!!values&&!locked();
   for(const input of n.querySelectorAll("input[type=checkbox]")){input.disabled=!ready;input.checked=!!values?.has(input.value);input.closest("label")?.classList.toggle("is-checked",input.checked);}
   const count=n.querySelector("[data-packing-count]"),list=state?.lists.find(l=>l.id===id);
   if(count)count.textContent=values?values.size+" of "+list.checklist_items.length+" packed":subject?"Loading progress…":"Choose who you are packing for.";
   const resetButton=n.querySelector("[data-packing-reset]");if(resetButton)resetButton.disabled=!ready||!values.size;
  }
  for(const n of content.querySelectorAll("[data-packing-editor-control]"))n.disabled=busy||loading||expired()||n.dataset.boundary==="true";
 }
 function printList(list){
  if(!ctx||failed||expired())return;
  clearPrint();const root=text("section","");root.id="resource-checklist-print";root.append(text("h1",list.title));
  if(list.description)root.append(text("p",list.description));
  for(const item of list.checklist_items)root.append(text("p","□ "+item.label));
  document.body.append(root);document.body.classList.add("resource-checklist-print-mode");
  try{window.print();}catch{clearPrint();status("Unable to print this list.",true);}
 }
 function render(){
  for(const box of listNodes.values())window.BasecampDocumentFullscreen?.close(box);
  content.replaceChildren();listNodes=new Map();visibility();
  if(!state){if(loading)status("Loading event packing lists…");return;}
  const expiry=new Date(state.expires_at).toLocaleDateString("en-US",{timeZone:"America/New_York",weekday:"short",month:"short",day:"numeric",year:"numeric"});
  content.append(text("p","Checkmarks reset at "+expiry+", 12:00 AM Eastern (the end of the event's final day).","small"));
  if(state.subjects.length){
   const label=text("label","Packing for","field"),select=document.createElement("select");select.id="event-resource-packing-subject";select.dataset.packingControl="true";select.setAttribute("aria-label","Packing for");
   for(const s of state.subjects)select.append(option(s.self?"Me — "+s.name:s.name+" (linked Scout)",s.id));
   select.value=subject||"";select.addEventListener("change",()=>{if(locked()||!state.subjects.some(s=>s.id===select.value))return;subject=select.value;checks.clear();sync();void loadChecks();});label.append(select);content.append(label);
  }
  if(state.can_manage){
   const add=document.createElement("div");add.className="event-resource-packing-attach";
   if(state.masters.length&&state.lists.length<12){
    const label=text("label","Add a packing list","field"),select=document.createElement("select");select.id="event-resource-packing-master";select.dataset.packingControl="true";select.setAttribute("aria-label","Add a packing list");
    for(const m of state.masters)select.append(option(m.title,m.id));label.append(select);
    const attach=button("Attach Copy",()=>{const master=state.masters.find(m=>m.id===select.value);if(master)void modify("attach_toolbox_event_resource_packing",{p_card_id:master.id,p_expected_version:master.version},true);},true);attach.dataset.packingControl="true";add.append(label,attach);
   }else add.append(text("p",state.lists.length>=12?"This event already has 12 packing lists.":"Create a native checklist in Packing Lists to attach it here.","small"));
   content.append(add);
  }
  for(const list of state.lists){
   const box=document.createElement("article");box.className="event-resource-packing-list";box.dataset.eventPackingList=list.id;listNodes.set(list.id,box);
   box.append(text("h4",list.title));if(list.description)box.append(text("p",list.description,"small"));
   const count=text("p","","small");count.dataset.packingCount="true";count.setAttribute("role","status");box.append(count);
   const items=document.createElement("div");items.className="resource-checklist-items";
   for(const item of list.checklist_items){
    const label=document.createElement("label");label.className="resource-check-item";const input=document.createElement("input");input.type="checkbox";input.value=item.id;input.dataset.eventPackingItem=item.id;input.disabled=true;
    input.addEventListener("change",()=>{const desired=input.checked;input.checked=!!checks.get(list.id)?.has(item.id);void setCheck(list,item.id,desired);});
    label.append(input,text("span",item.label));items.append(label);
   }
   box.append(items);
   const actions=document.createElement("div");actions.className="resource-checklist-actions";
   const resetButton=button("Reset Checklist",()=>{if(!locked()&&window.confirm("Reset this person's checkmarks on this event list?"))void setCheck(list,null,false);});resetButton.dataset.packingReset="true";
   const printButton=button("Print List",()=>printList(list));printButton.dataset.packingControl="true";printButton.className+=" output-print-icon";printButton.title="Print List";printButton.setAttribute("aria-label","Print List");actions.append(resetButton,printButton);
   if(state.can_manage){
    const edit=button("Edit Event Copy",()=>{if(locked())return;draft={id:list.id,version:list.version,title:list.title,description:list.description,items:copyItems(list.checklist_items)};draft.baseline=JSON.stringify({title:draft.title,description:draft.description,items:draft.items});render();});
    const remove=button("Remove",()=>{if(!locked()&&window.confirm("Remove this event copy and its checkmarks? The master list will remain unchanged."))void modify("save_toolbox_event_resource_packing_copy",{p_list_id:list.id,p_expected_version:list.version,p_title:null,p_description:null,p_items:null,p_remove:true});});edit.dataset.packingControl=remove.dataset.packingControl="true";actions.append(edit,remove);
   }
   box.append(actions);
   window.BasecampDocumentFullscreen?.attach(box,items,actions);
   if(draft?.id===list.id)box.append(renderEditor());
   content.append(box);
  }
  if(!state.lists.length)content.append(text("p","No interactive packing lists are attached yet.","small"));
  sync();
 }
 function makeId(){if(crypto.randomUUID)return crypto.randomUUID();const b=crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;const h=[...b].map(v=>v.toString(16).padStart(2,"0")).join("");return h.slice(0,8)+"-"+h.slice(8,12)+"-"+h.slice(12,16)+"-"+h.slice(16,20)+"-"+h.slice(20);}
 function renderEditor(){
  const editor=document.createElement("div");editor.className="event-resource-packing-editor";editor.append(text("h5","Customize this event's copy"),text("p","Changes here do not change the master checklist.","small"));
  const field=(label,value,max,onInput)=>{const l=text("label",label,"field"),input=document.createElement("input");input.type="text";input.maxLength=max;input.value=value;input.dataset.packingEditorControl="true";input.addEventListener("input",()=>onInput(input.value));l.append(input);return l;};
  editor.append(field("Event list title",draft.title,160,v=>draft.title=v),field("Description",draft.description,500,v=>draft.description=v));
  const rows=document.createElement("div");
  function renderRows(){
   rows.replaceChildren();
   draft.items.forEach((item,i)=>{
    const row=document.createElement("div");row.className="resource-checklist-edit-row";
    const input=document.createElement("input");input.type="text";input.value=item.label;input.maxLength=160;input.setAttribute("aria-label","Event checklist item "+(i+1));input.dataset.packingEditorControl="true";input.addEventListener("input",()=>item.label=input.value);
    const move=(offset)=>{const next=i+offset;if(next<0||next>=draft.items.length||busy)return;[draft.items[i],draft.items[next]]=[draft.items[next],draft.items[i]];renderRows();sync();};
    const up=button("↑",()=>move(-1)),down=button("↓",()=>move(1)),remove=button("Remove",()=>{if(!busy){draft.items.splice(i,1);renderRows();sync();}});
    up.setAttribute("aria-label","Move item "+(i+1)+" up");down.setAttribute("aria-label","Move item "+(i+1)+" down");remove.setAttribute("aria-label","Remove item "+(i+1));
    for(const b of [up,down,remove])b.dataset.packingEditorControl="true";
    up.dataset.boundary=String(i===0);down.dataset.boundary=String(i===draft.items.length-1);
    row.append(input,up,down,remove);rows.append(row);
   });
  }
  renderRows();editor.append(rows);
  const actions=document.createElement("div");actions.className="resource-checklist-actions";
  const add=button("Add Item",()=>{if(!busy&&draft.items.length<200){draft.items.push({id:makeId(),label:""});renderRows();sync();rows.lastElementChild?.querySelector("input")?.focus();}});
  const cancel=button("Cancel Edit",()=>{if(!busy){if(isDirty()&&!window.confirm("Discard unsaved checklist changes?"))return;draft=null;render();}});
  const save=button("Save Event Copy",()=>{if(busy||!draft)return;const items=draft.items.map(i=>({id:i.id,label:i.label.trim()}));if(!draft.title.trim()||!validItems(items)){status("Enter a title and at least one nonblank checklist item.",true);return;}void modify("save_toolbox_event_resource_packing_copy",{p_list_id:draft.id,p_expected_version:draft.version,p_title:draft.title.trim(),p_description:draft.description.trim(),p_items:items,p_remove:false});},true);
  for(const b of [add,cancel,save])b.dataset.packingEditorControl="true";
  actions.append(add,cancel,save);editor.append(actions);return editor;
 }
 function args(extra={}){return {p_unit_id:ctx.unit,p_event_key:ctx.key,...extra};}
 async function loadChecks(){
  if(!ctx||!state||!subject)return;
  const context=ctx,ticket=sequence,request=++checkSequence,person=subject,lists=state.lists.slice();
  await Promise.all(lists.map(async list=>{
   try{const {data,error}=await client.rpc("get_toolbox_event_resource_packing_checks",args({p_list_id:list.id,p_member_id:person}));
    if(!valid(ticket,context)||request!==checkSequence||person!==subject||expired())return;
    if(error||!Array.isArray(data)||data.some(id=>!list.checklist_items.some(i=>i.id===id)))throw Error("Invalid progress");
    checks.set(list.id,new Set(data));sync();
   }catch{if(valid(ticket,context)&&request===checkSequence){checks.delete(list.id);const count=listNodes.get(list.id)?.querySelector("[data-packing-count]");if(count)count.textContent="Progress unavailable. Refresh to try again.";status("Some checkmarks could not be loaded. Refresh to try again.",true);}}
  }));
 }
 async function setCheck(list,item,checked){
  if(!ctx||!subject||locked()||!checks.has(list.id))return;
  const context=ctx,ticket=sequence,person=subject;
  busy=true;sync();status("");
  try{const {data,error}=await client.rpc("set_toolbox_event_resource_packing_check",args({p_list_id:list.id,p_member_id:person,p_expected_version:list.version,p_item_id:item,p_checked:checked}));
   if(!valid(ticket,context)||person!==subject)return;
   if(error||!Array.isArray(data)||data.some(id=>!list.checklist_items.some(i=>i.id===id)))throw Error("Invalid progress");
   checks.set(list.id,new Set(data));
  }catch{if(valid(ticket,context)){checks.delete(list.id);status("Checkmark not confirmed. Refresh to reload saved progress.",true);}}
  finally{if(valid(ticket,context)){busy=false;sync();if(!checks.has(list.id))void loadChecks();}}
 }
 function accept(data){
  if(!validate(data))throw Error("Invalid event packing response");
  state=data;failed=false;draft=null;checks.clear();checkSequence++;
  if(!state.subjects.some(s=>s.id===subject))subject=state.subjects.find(s=>s.member_type==="youth")?.id||state.subjects.find(s=>s.self)?.id||state.subjects[0]?.id||null;
  if(expired()){expire();return;}
  armExpiry();render();void loadChecks();
 }
 async function modify(name,extra,attached=false){
  if(!ctx||!state?.can_manage||loading||busy||failed||expired()||(!draft&&locked()))return;
  const context=ctx,ticket=sequence;
  busy=true;sync();status("");
  let success=false;
  try{const {data,error}=await client.rpc(name,args(extra));if(!valid(ticket,context))return;if(error)throw error;accept(data);status(attached?"Independent event copy attached.":"Event packing list updated.");success=true;}
  catch{if(valid(ticket,context)){status("Unable to save. Refresh if another leader changed this list. Your unsaved edits are retained.",true);}}
  finally{if(valid(ticket,context)){busy=false;sync();if(success&&attached)onAttached();}}
 }
 async function open(context){
  const oldSubject=ctx&&ctx.unit===context.unit&&ctx.key===context.key?subject:null;
  reset();ctx=context;subject=oldSubject;
  if(!ctx||ctx.summaryOnly)return;
  const ticket=sequence;loading=true;visibility();status("Loading event packing lists…");
  try{const {data,error}=await client.rpc("get_toolbox_event_resource_packing",args());
   if(!valid(ticket,context))return;
   if(error){if(["PGRST202","42883"].includes(error.code)||["Calendar is hidden","Event packing unavailable","Calendar event unavailable","Event packing has ended"].includes(error.message)){reset();return;}throw error;}
   status("");accept(data);
  }catch{if(valid(ticket,context)){failed=true;state=null;content.replaceChildren();status("Event packing lists are unavailable. Refresh to try again.",true);}}
  finally{if(valid(ticket,context)){loading=false;visibility();sync();}}
 }
 window.addEventListener("afterprint",clearPrint);
 function references(context) {
  if (ctx!==context || !state || expired()) return [];
  return state.lists.map(({id,title})=>({title,open:()=>{
   const card=listNodes.get(id);
   if(ctx!==context || !card || panel.hidden || expired())return;
   card.tabIndex=-1;card.focus();
  }}));
 }
 return {open,reset,canLeave,setSuspended,references};
};
