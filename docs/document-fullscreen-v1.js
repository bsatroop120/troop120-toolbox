"use strict";
// Expand the existing authorized viewer in place. Never reload or duplicate the document.
(()=>{
 const el=id=>document.getElementById(id);
 const views=[
  {section:"leadership-meetings-content",prefix:"meeting-plan"},
  {section:"leadership-plc-content",prefix:"plc-agenda"}
 ].map(({section,prefix})=>({section:el(section),preview:el(prefix+"-preview"),actions:el(prefix+"-actions"),button:el(prefix+"-fullscreen"),title:prefix+"-document-title"}))
  .filter(v=>v.section&&v.preview&&v.actions&&v.button);
 let active=null;
 function available(v){
  return v.section.isConnected&&v.button.isConnected&&!v.section.closest('[hidden], [aria-hidden="true"]')&&!v.preview.hidden&&!v.actions.hidden&&v.section.getClientRects().length>0&&v.preview.getClientRects().length>0;
 }
 function update(v,on){
  const label=on?"Exit full screen":"Full screen";
  v.button.setAttribute("aria-pressed",String(on));
  v.button.title=label;
  v.button.querySelector(".document-fullscreen-label").textContent=label;
 }
 function close(){
  if(!active)return;
  const {view:v,observer,inerted,attrs,ownsPopover}=active;
  active=null;
  observer.disconnect();
  if(ownsPopover){if(v.section.matches(":popover-open"))v.section.hidePopover();v.section.removeAttribute("popover");}
  v.section.classList.remove("document-fullscreen","document-fullscreen-mobile","document-edge-reader");
  for(const [name,value] of attrs)if(value===null)v.section.removeAttribute(name);else v.section.setAttribute(name,value);
  for(const node of inerted)node.removeAttribute("inert");
  update(v,false);
  if(document.fullscreenElement===v.section&&document.exitFullscreen)document.exitFullscreen().catch(()=>{});
  if(available(v))v.button.focus({preventScroll:true});
 }
 function open(v){
  if(!available(v))return;
  if(active)close();
  const inerted=[];
  const attrs=["role","aria-modal","aria-labelledby"].map(name=>[name,v.section.getAttribute(name)]);
  // Keep other navigation out of the keyboard/accessibility tree while expanded.
  for(let node=v.section;node.parentElement&&node!==document.body;node=node.parentElement){
   for(const sibling of node.parentElement.children){
    if(sibling===node||sibling.hasAttribute("inert")||/^(SCRIPT|STYLE|LINK|TEMPLATE)$/.test(sibling.tagName))continue;
    sibling.setAttribute("inert","");
    inerted.push(sibling);
   }
  }
  const observer=new MutationObserver(()=>{if(active?.view===v&&!available(v))close();});
  for(let node=v.section;node;node=node.parentElement)observer.observe(node,{attributes:true,attributeFilter:["hidden","aria-hidden","class","style"]});
  observer.observe(v.section.parentElement,{childList:true});
  for(const node of [v.preview,v.actions])observer.observe(node,{attributes:true,attributeFilter:["hidden","class","style"]});
  const state={view:v,observer,inerted,attrs,native:false};
  active=state;
  v.section.setAttribute("role","dialog");
  v.section.setAttribute("aria-modal","true");
  if(v.title)v.section.setAttribute("aria-labelledby",v.title);
  v.section.classList.add("document-fullscreen");
  // Keep packing viewers on their existing fullscreen path. Apply the
  // mobile viewport correction only to document readers.
  const mobile=document.body.classList.contains("mobile-basecamp")||window.matchMedia("(pointer:coarse), (max-width:700px)").matches;
  if(v.section.matches("#leadership-meetings-content,#leadership-plc-content,.structured-document-page,.google-destination-page")&&!v.section.closest("#packing-panel,.event-resource-packing-list,[data-packing-document]")){
   v.section.classList.add("document-edge-reader");
   if(mobile){
    v.section.classList.add("document-fullscreen-mobile");
    // Put the same authorized reader in the browser's top layer without
    // moving its iframe, changing Android display mode or reloading the PDF.
    if(v.section.showPopover&&!v.section.hasAttribute("popover")){
     v.section.setAttribute("popover","manual");
     try{v.section.showPopover();state.ownsPopover=true;}catch{v.section.removeAttribute("popover");}
    }
   }
  }
  update(v,true);
  v.button.focus({preventScroll:true});
  // Native fullscreen when permitted; CSS provides the same expanded reading area
  // in installed mobile apps, iOS, and browsers that decline the fullscreen request.
  if(!v.section.classList.contains("document-fullscreen-mobile")&&document.fullscreenEnabled&&v.section.requestFullscreen){
   try{
    Promise.resolve(v.section.requestFullscreen()).then(()=>{
     if(active===state)state.native=document.fullscreenElement===v.section;
     else if(!active&&document.fullscreenElement===v.section)document.exitFullscreen().catch(()=>{});
    }).catch(()=>{});
   }catch{}
  }
 }
 function bind(v){v.button.addEventListener("click",()=>{if(active?.view===v)close();else open(v);});}
 for(const v of views)bind(v);
 window.BasecampDocumentFullscreen={attach(section,preview,actions){
  const button=document.createElement("button");button.type="button";button.className="secondary document-fullscreen-button";
  button.innerHTML='<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path class="document-fullscreen-expand" d="M9 3H3v6m12-6h6v6m0 6v6h-6M3 15v6h6"/><path class="document-fullscreen-collapse" d="M3 9h6V3m12 6h-6V3m6 12h-6v6M3 15h6v6"/></svg><span class="document-fullscreen-label"></span>';
  const v={section,preview,actions,button};update(v,false);actions.prepend(button);bind(v);return button;
 },close(section){if(active?.view.section===section)close();}};
 document.addEventListener("fullscreenchange",()=>{
  if(!active)return;
  if(document.fullscreenElement===active.view.section)active.native=true;
  else if(active.native)close();
 });
 document.addEventListener("keydown",event=>{
  if(active&&event.key==="Escape"){event.preventDefault();close();}
 });
 window.addEventListener("pagehide",close);
})();
