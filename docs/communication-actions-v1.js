"use strict";
// Entry permissions are supplied by the server and checked again by each mutation RPC.
window.createBasecampCommunicationActions=function({client,getUnit,getGeneration,onChanged=()=>{},onClose=()=>{},canAct=()=>true}){
 const make=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
 const key="pc-entry-"+crypto.randomUUID();
 let current=null,menu=null,dialog=null,busy=false,epoch=0;
 function sameSession(item){return item&&item.epoch===epoch&&item.unit===getUnit()&&item.generation===getGeneration();}
 function focusSource(item){
  if(!sameSession(item))return;
  const button=item.button.isConnected?item.button:Array.from(document.querySelectorAll(".pc-entry-options")).find(b=>b.dataset.entryId===String(item.row.id)&&b.dataset.entryKind===item.kind&&b.dataset.roomId===(item.roomId||""));
  button?.focus();
 }
 function close(restore=true,notify=true){
  const item=current;current=null;
  if(item)item.button.setAttribute("aria-expanded","false");
  if(menu){menu.remove();menu=null;}
  if(dialog){const old=dialog;dialog=null;if(old.open)old.close();old.remove();}
  if(restore)focusSource(item);
  if(item&&notify)onClose();
 }
 function position(){
  if(!menu||!current)return;
  if(!current.button.isConnected){close(false);return;}
  const r=current.button.getBoundingClientRect(),m=menu.getBoundingClientRect();
  const width=document.documentElement.clientWidth,height=window.innerHeight;
  menu.style.left=Math.max(8,Math.min(r.right-m.width,width-m.width-8))+"px";
  const top=r.top-m.height-5;
  menu.style.top=Math.max(8,Math.min(top>=8?top:r.bottom+5,height-m.height-8))+"px";
 }
 function describe(kind){return kind==="post"?"post":kind==="comment"?"comment":"message";}
 function friendlyError(error){
  if(error?.code==="PGRST202")return "This update is still becoming available. Refresh and try again shortly.";
  if(/changed|stale|version|conflict/i.test(error?.message||""))return "This item changed since you opened it. Your draft is still here. Copy it if needed, then cancel and reopen the latest version.";
  if(/permission|author|admin|access|unavailable|not found|removed|deleted/i.test(error?.message||""))return "This item is no longer available to edit, or your access has changed. Cancel to refresh the conversation.";
  return "The change could not be saved. Your draft is still here; try again when the connection recovers.";
 }
 function openDialog(action){
  const item=current;if(!sameSession(item)||busy)return;
  if(menu){menu.remove();menu=null;}
  item.button.setAttribute("aria-expanded","false");
  const noun=describe(item.kind),editing=action==="edit";
  dialog=make("dialog","pc-entry-dialog");dialog.setAttribute("aria-labelledby",key+"-title");
  const form=make("form"),title=make("h2","",(editing?"Edit ":"Delete ")+noun+(editing?"":"?"));title.id=key+"-title";
  const field=editing?make("textarea","pc-entry-edit-text"):null;
  form.append(title);
  if(field){
   const label=make("label","","Your "+noun);label.htmlFor=key+"-text";
   field.id=key+"-text";field.value=item.row.body||"";field.maxLength=2000;field.required=true;field.rows=5;
   form.append(label,field);
  }else{
   const explanation=make("p","",item.kind==="post"?"Delete this post and its comments from the feed?":"Delete this "+noun+" from the conversation?");
   form.append(explanation);
  }
  const status=make("p","pc-entry-action-status");status.setAttribute("role","status");status.setAttribute("aria-live","polite");
  const buttons=make("div","pc-entry-dialog-buttons"),cancel=make("button","secondary","Cancel"),save=make("button",editing?"":"pc-entry-delete",editing?"Save changes":"Delete");
  cancel.type="button";save.type="submit";buttons.append(cancel,save);form.append(status,buttons);dialog.append(form);document.body.append(dialog);
  cancel.addEventListener("click",()=>{if(!busy)close();});
  dialog.addEventListener("cancel",event=>{event.preventDefault();if(!busy)close();});
  form.addEventListener("submit",async event=>{
   event.preventDefault();if(busy||current!==item||!sameSession(item))return;
   const body=field?.value.trim();
   if(editing&&(!body||body.length>2000||new TextEncoder().encode(body).length>4000)){status.textContent="Enter up to 2,000 characters (4,000 bytes).";status.dataset.error="true";field.focus();return;}
   if(editing&&body===item.row.body){close();return;}
   const chat=item.kind==="chat",rpc=(editing?"edit_toolbox_":"delete_toolbox_")+(chat?"chat_message":"post");
   const args=chat?{p_unit_id:item.unit,p_room_id:item.roomId,p_message_id:item.row.id,p_expected_version:item.row.version}:{p_unit_id:item.unit,p_post_id:item.row.id,p_expected_version:item.row.version};
   if(editing)args.p_body=body;
   busy=true;cancel.disabled=true;save.disabled=true;if(field)field.disabled=true;status.dataset.error="false";status.textContent=editing?"Saving…":"Deleting…";
   try{
    const {data,error}=await client.rpc(rpc,args);
    if(!sameSession(item)||current!==item)return;
    if(error)throw error;
    if(editing?(!data||String(data.id)!==String(item.row.id)||typeof data.body!=="string"||!Number.isSafeInteger(data.version)):data!==true)throw Error("Invalid saved entry response");
    // Keep the successful local update independent of the next background read.
    const change={kind:item.kind,roomId:item.roomId,id:item.row.id,deleted:!editing,entry:editing?data:null};
    busy=false;close(false,false);onChanged(change);focusSource(item);onClose();
   }catch(error){if(sameSession(item)&&current===item){status.textContent=friendlyError(error);status.dataset.error="true";}}
   finally{if(sameSession(item)&&current===item){busy=false;cancel.disabled=false;save.disabled=false;if(field)field.disabled=false;}}
  });
  dialog.showModal();(field||cancel).focus();if(field)field.setSelectionRange(field.value.length,field.value.length);
 }
 function openMenu(button,row,options){
  if(busy||!canAct())return;
  if(current?.button===button){close();return;}
  close(false,false);
  document.dispatchEvent(new CustomEvent("basecamp:entry-menu-open",{detail:key}));
  current={button,row:{...row},...options,unit:getUnit(),generation:getGeneration(),epoch};
  button.setAttribute("aria-expanded","true");
  menu=make("div","pc-entry-menu");menu.id=key+"-menu";menu.setAttribute("role","menu");menu.setAttribute("aria-label",describe(options.kind)+" actions");
  for(const action of ["edit","delete"]){
   const choice=make("button",action==="delete"?"pc-entry-delete":"",action==="edit"?"Edit":"Delete");choice.type="button";choice.setAttribute("role","menuitem");choice.addEventListener("click",()=>openDialog(action));menu.append(choice);
  }
  menu.addEventListener("keydown",event=>{
   const choices=Array.from(menu.querySelectorAll("button")),i=choices.indexOf(document.activeElement);
   if(["ArrowDown","ArrowUp","Home","End"].includes(event.key)){event.preventDefault();choices[event.key==="Home"?0:event.key==="End"?choices.length-1:(i+(event.key==="ArrowDown"?1:-1)+choices.length)%choices.length].focus();}
   else if(event.key==="Escape"){event.preventDefault();event.stopPropagation();close();}
   else if(event.key==="Tab")close();
  });
  document.body.append(menu);position();menu.querySelector("button").focus();
 }
 document.addEventListener("pointerdown",event=>{if(menu&&!menu.contains(event.target)&&!current?.button.contains(event.target))close(false);});
 document.addEventListener("focusin",event=>{if(menu&&!menu.contains(event.target)&&event.target!==current?.button)close(false);});
 document.addEventListener("basecamp:entry-menu-open",event=>{if(event.detail!==key&&!busy)close(false);});
 window.addEventListener("resize",position);window.addEventListener("scroll",position,true);
 return {
  attach(footer,row,{kind,roomId=null,review=false}){
   if(row.can_manage!==true||!Number.isSafeInteger(row.version)||row.version<1||!["post","comment","chat"].includes(kind))return;
   const button=make("button","secondary pc-entry-options");button.type="button";
   const label=kind==="post"?"Post options":kind==="comment"?"Comment options":"Message options";
   button.setAttribute("aria-label",label);button.title=label;button.setAttribute("aria-haspopup","menu");button.setAttribute("aria-expanded","false");button.setAttribute("aria-controls",key+"-menu");
   button.dataset.entryId=String(row.id);button.dataset.entryKind=kind;button.dataset.roomId=roomId||"";
   const dots=make("span","pc-entry-dots","•••");dots.setAttribute("aria-hidden","true");button.append(dots);
   button.addEventListener("click",()=>openMenu(button,row,{kind,roomId,review}));
   footer.append(button);return button;
  },
  reset(){epoch++;busy=false;close(false,false);},
  isActive:()=>!!current,
  canSwitch(){if(busy)return false;if(!dialog)return true;return !dialog.querySelector("textarea")||dialog.querySelector("textarea").value===(current?.row.body||"")||window.confirm("Discard your unsaved changes?");}
 };
};
