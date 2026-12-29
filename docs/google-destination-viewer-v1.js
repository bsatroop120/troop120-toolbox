"use strict";
// Google-hosted read-only previews preserve the viewer's original Google permissions.
// Structured text is fetched only for explicitly configured, saved member-visible buttons.
(function(root){
 const idPattern=/^[A-Za-z0-9_-]{10,200}$/;
 const resourceKey=/^[A-Za-z0-9_-]{1,200}$/;
 const typeNames={document:"Google Docs",spreadsheets:"Google Sheets",presentation:"Google Slides",forms:"Google Forms",drive:"Google Drive file"};
 // Only canonical Google HTTPS file hosts. No redirects or proxying file data.
 function fileUrlLinks(raw){
  try{
   if(typeof raw!=="string"||raw.length>2048||!/^https:\/\//.test(raw)||/[\s\u0000-\u001f\u007f\\]/.test(raw))return null;
   const u=new URL(raw);
   if(u.username||u.password||!["https://docs.google.com","https://drive.google.com"].includes(u.origin))return null;
   const keys=u.searchParams.getAll("resourcekey");
   if(keys.length>1||keys.some(k=>!resourceKey.test(k)))return null;
   const q=new URLSearchParams();
   if(keys.length)q.set("resourcekey",keys[0]);
   const suffix=()=>q.size?"?"+q:"";
   if(u.origin==="https://drive.google.com"){
    const m=u.pathname.match(/^\/file\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{10,200})(?:\/(?:view|edit|preview))?\/?$/);
    const ids=u.searchParams.getAll("id");
    const id=m?.[1]||(u.pathname==="/open"&&ids.length===1?ids[0]:null);
    if(!id||!idPattern.test(id))return null;
    const base="https://drive.google.com/file/d/"+id;
    return {type:"drive",label:typeNames.drive,preview:base+"/preview"+suffix(),original:m?base+"/view"+suffix():u.href};
   }
   const form=u.pathname.match(/^\/forms\/(?:u\/\d+\/)?d\/(e\/)?([A-Za-z0-9_-]{10,200})(?:\/(viewform|edit))?\/?$/);
   if(form){
    if(form[1]&&form[3]==="edit")return null;
    const base="https://docs.google.com/forms/d/"+(form[1]||"")+form[2];
    const params=new URLSearchParams(u.searchParams);
    params.set("embedded","true");
    return {type:"forms",label:typeNames.forms,preview:base+"/viewform?"+params,original:u.href};
   }
   const m=u.pathname.match(/^\/(document|spreadsheets|presentation)\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{10,200})(?:\/(edit|view|preview|mobilebasic|htmlview|present))?\/?$/);
   if(!m)return null;
   const type=m[1];
   if(m[3]&&!(type==="document"?["edit","view","preview","mobilebasic"]:type==="spreadsheets"?["edit","view","preview","htmlview"]:["edit","view","preview","present"]).includes(m[3]))return null;
   const base="https://docs.google.com/"+type+"/d/"+m[2];
   let hash="";
   if(type==="document"){
    const tabs=u.searchParams.getAll("tab");
    if(tabs.length>1||tabs.some(t=>!/^[A-Za-z0-9_.-]{1,100}$/.test(t)))return null;
    if(tabs.length)q.set("tab",tabs[0]);
   }
   if(type==="spreadsheets"){
    const gids=u.searchParams.getAll("gid"),fragment=new URLSearchParams(u.hash.slice(1)).getAll("gid");
    const all=gids.concat(fragment);
    if(gids.length>1||fragment.length>1||all.some(g=>!/^\d{1,10}$/.test(g)||Number(g)>2147483647)||new Set(all).size>1)return null;
    if(all.length){q.set("gid",all[0]);hash="#gid="+all[0];}
   }
   if(type==="presentation"){
    const slide=u.hash.match(/^#slide=(id\.[A-Za-z0-9_.-]{1,200})$/);
    if(slide)hash="#slide="+slide[1];
   }
   const pdf=new URL(base+(type==="presentation"?"/export/pdf":"/export")+suffix());
   if(type!=="presentation")pdf.searchParams.set("format","pdf");
   return {type,id:m[2],label:typeNames[type],preview:base+"/preview"+suffix()+hash,original:base+"/edit"+suffix()+hash,print:pdf.href};
  }catch{return null;}
 }
 function docLinks(raw){
  const links=fileUrlLinks(raw);
  if(links?.type!=="document")return null;
  const {preview,original,print}=links;return {preview,original,print};
 }
 function fileLinks(file){
  if(!file||!idPattern.test(file.id)||typeof file.name!=="string"||!file.name.trim()||file.name.length>1024)return null;
  try{
   const u=new URL(file.url);
   if(u.origin!=="https://drive.google.com"||u.username||u.password||u.pathname!=="/open"||u.searchParams.get("id")!==file.id)return null;
   const key=u.searchParams.get("resourcekey");
   if(key&&!resourceKey.test(key))return null;
   const suffix=key?"?resourcekey="+key:"";
   const types={"application/vnd.google-apps.document":"document","application/vnd.google-apps.spreadsheet":"spreadsheets","application/vnd.google-apps.presentation":"presentation"};
   const native=Object.hasOwn(types,file.mime_type);
   if(!native&&!["application/pdf","application/vnd.openxmlformats-officedocument.wordprocessingml.document","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","application/vnd.openxmlformats-officedocument.presentationml.presentation","image/jpeg","image/png","text/plain"].includes(file.mime_type))return null;
   const base=native?"https://docs.google.com/"+types[file.mime_type]+"/d/"+file.id:"https://drive.google.com/file/d/"+file.id;
   return fileUrlLinks(base+(native?"/edit":"/view")+suffix);
  }catch{return null;}
 }
 const folderMime="application/vnd.google-apps.folder";
 function folderEntry(file){
  if(!file||file.mime_type!==folderMime||typeof file.id!=="string"||!idPattern.test(file.id)||typeof file.name!=="string"||!file.name.trim()||file.name.length>1024||/[\u0000-\u001f\u007f]/.test(file.name))return null;
  return {id:file.id,name:file.name};
 }
 function create({dialog,container,client,getUnit,getGeneration}){
  let serial=0, active=null, activePdfCleanup=null;
  const doc=container.ownerDocument;
  const workspace=doc.querySelector("#workspace > .panel")||dialog.parentElement;
  const make=(tag,label,cls)=>{const e=doc.createElement(tag);if(label)e.textContent=label;if(cls)e.className=cls;return e;};
  const action=(label,handler)=>{const b=make("button",label,/^Back(?: to\b|$)/.test(label)?"secondary basecamp-back-button":"secondary");b.type="button";b.addEventListener("click",handler);return b;};
  function reset(restore=false){
   ++serial;
   if(!active)return;
   const {page,source,trigger,scrollTop,previewUrl}=active;
   active=null;
   activePdfCleanup?.(); activePdfCleanup=null; if(previewUrl)URL.revokeObjectURL(previewUrl);
   root.BasecampDocumentFullscreen?.close(page);page.remove();
   source?.classList.remove("google-destination-source");
   if(restore){
    workspace.scrollTop=scrollTop;
    if(trigger?.getClientRects().length)trigger.focus({preventScroll:true});
   }
  }
  new MutationObserver(()=>{
   if(active && (active.source?.hidden || !active.validRoute()))reset();
  }).observe(workspace,{subtree:true,attributes:true,attributeFilter:["hidden"]});
  function open(button,isCurrent){
   const unit=getUnit(),generation=getGeneration();
   if(!unit||!isCurrent()||!(button.kind==="google-folder"||fileUrlLinks(button.target))||dialog.open)return false;
   reset();
   const ticket=serial;
   const trigger=doc.activeElement;
   const source=[...workspace.children].find(child=>child.matches("section:not([hidden])")&&child.contains(trigger))
    || [...workspace.children].find(child=>child.matches("section:not([hidden])")&&child.getClientRects().length);
   if(!source)return false;
   const page=make("section","","google-destination-page");
   const validRoute=()=>unit===getUnit()&&generation===getGeneration()&&isCurrent();
   const valid=()=>ticket===serial&&!source.hidden&&page.isConnected&&validRoute();
   active={page,source,trigger,scrollTop:workspace.scrollTop,validRoute,previewUrl:null};
   const header=make("header","","google-destination-header");
   const heading=make("h2",button.label||"Google Drive file");
   heading.tabIndex=-1;
   page.setAttribute("aria-label",heading.textContent);
   const sourceHeading=[...source.querySelectorAll("h1,h2")].find(node=>node.getClientRects().length);
   const sourceName=source.id==="packing-panel"?"Packing Lists":sourceHeading?.textContent.trim();
   const backButton=action(sourceName?"Back to "+sourceName:"Back",()=>reset(true));
   backButton.className="resource-back-button";
   const arrow=make("span","←");
   arrow.setAttribute("aria-hidden","true");
   backButton.prepend(arrow,doc.createTextNode(" "));
   header.append(heading);
   const body=make("div","","google-destination-body");
   source.classList.add("google-destination-source");
   source.append(page);
   page.append(backButton,header,body);
   workspace.scrollTop=0;
   heading.focus();
   function error(message){if(valid())body.replaceChildren(make("p",message,"small"));}
   async function previewPdf(title,links,docId,folderPath,back){
    if(!valid())return;
    body.replaceChildren();
    const titleBar=make("div","","google-destination-header");if(title!==button.label)titleBar.append(make("h3",title));
    const actions=make("div","","google-destination-actions");
    if(back)actions.append(action("Back to folder",()=>{activePdfCleanup?.();activePdfCleanup=null;if(active?.previewUrl){URL.revokeObjectURL(active.previewUrl);active.previewUrl=null;}root.BasecampDocumentFullscreen?.close(page);back();}));
    const print=make("a","Print","secondary google-destination-original google-destination-print");print.target="_blank";print.rel="noopener noreferrer";print.title="Print document";
    const original=make("a","View Original","secondary google-destination-original");original.href=links.original;original.target="_blank";original.rel="noopener noreferrer";
    actions.append(print,original);(back?titleBar:header).append(actions);if(back)body.append(titleBar);
    const frame=make("iframe","","google-destination-frame");frame.title=title+" — read-only Basecamp document preview";frame.referrerPolicy="no-referrer";
    const status=make("p","Loading document.","small");root.BasecampDocumentFullscreen?.attach(page,body,actions);body.append(frame,status);
    try{
     const {data,error:sessionError}=await client.auth.getSession();const token=data?.session?.access_token;
     if(sessionError||!token||!client.functions?.url||!client.supabaseKey)throw Error();
     const response=await fetch(client.functions.url.replace(/\/$/,"")+"/resource-document-sources",{method:"POST",headers:{apikey:client.supabaseKey,Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({action:"read-navigation-pdf",unit_id:unit,button_id:button.id,document_id:docId,folder_path:folderPath||[],...(button.eventKey?{event_key:button.eventKey}:{})})});
     if(!valid())return;
     if(!response.ok||response.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase()!=="application/pdf")throw Error();
     const blob=await response.blob();if(!valid())return;
     if(!blob.size||blob.size>10*1024*1024)throw Error();
     const signature=new Uint8Array(await blob.slice(0,5).arrayBuffer());if(String.fromCharCode(...signature)!=="%PDF-")throw Error();
     const url=URL.createObjectURL(blob);
     active.previewUrl=url;print.href=url;
     if(root.matchMedia?.("(pointer: coarse)")?.matches || /Android|iPhone|iPad|iPod/i.test(root.navigator?.userAgent||"")){
      const host=make("div","","google-destination-frame mobile-pdf-pages");
      host.setAttribute("role","document");host.setAttribute("aria-label",title+" PDF pages");
      frame.replaceWith(host);
      const renderer=await import("./mobile-pdf-renderer-v1.mjs");
      if(!valid()||!host.isConnected)return;
      const cleanup=renderer.renderMobilePdf(host,blob,()=>valid()&&host.isConnected);
      activePdfCleanup=cleanup;
      await cleanup.ready;
     }else frame.src=url+"#toolbar=0&navpanes=0&view=FitH";
     status.textContent="Read-only document preview. Google Drive permissions still apply to View Original.";
    }catch{if(valid())status.textContent="Unable to load this document. Ask an administrator to verify Google Drive sharing, or use View Original.";}
   }
   function preview(title,links,back,context){
    if(links?.type==="document"&&context?.documentId&&button.structured!==true){void previewPdf(title,links,context.documentId,context.folderPath,back);return;}

    if(!valid())return;
    if(!links){error("This Google Drive file link is unavailable or unsupported.");return;}
    body.replaceChildren();
    const titleBar=make("div","","google-destination-header");
    if(title!==button.label)titleBar.append(make("h3",title));
    const documentActions=make("div","","google-destination-actions");
    if(back)documentActions.append(action("Back to folder",()=>{activePdfCleanup?.();activePdfCleanup=null;if(active?.previewUrl){URL.revokeObjectURL(active.previewUrl);active.previewUrl=null;}root.BasecampDocumentFullscreen?.close(page);back();}));
    if(links.print){
     const print=make("a","","secondary google-destination-original google-destination-print");
     print.href=links.print;
     print.target="_blank";
     print.rel="noopener noreferrer";
     print.title="Open a printable PDF";
     const icon=make("span","🖨");
     icon.setAttribute("aria-hidden","true");
     print.append(icon,doc.createTextNode(" Print"));
     documentActions.append(print);
    }
    const original=make("a","View Original","secondary google-destination-original");
    original.href=links.original;original.target="_blank";original.rel="noopener noreferrer";
    documentActions.append(original);
    (back?titleBar:header).append(documentActions);
    const frame=make("iframe","","google-destination-frame");
    frame.title=title+(links.type==="forms"?" — Google Form":" — read-only Google preview");frame.referrerPolicy="no-referrer";frame.src=links.preview;
    if(back)body.append(titleBar);
    root.BasecampDocumentFullscreen?.attach(page,body,documentActions);
    body.append(frame,make("p",links.type==="forms"?"Responses go directly to Google Forms. If the form cannot be displayed, use View Original.":"Google Drive sharing permissions still apply. If the preview requires sign-in or does not display, use View Original.","small"));
   }
   if(button.kind!=="google-folder"){
    const links=fileUrlLinks(button.target);
    if(button.structured===true&&links?.type==="document"&&button.id){
     const original=make("a","View Original","secondary google-destination-original");
     original.href=links.original;original.target="_blank";original.rel="noopener noreferrer";
     const actions=make("div","","google-destination-actions");
     const print=make("a","Print","secondary google-destination-original google-destination-print");
     print.href=links.print;print.target="_blank";print.rel="noopener noreferrer";
     actions.append(print,original);header.append(actions);
     async function read(){
      if(!valid())return;
      body.replaceChildren(make("p","Loading document…","small"));
      try{
       const {data,error:failure}=await client.functions.invoke("resource-document-sources",{body:{action:"read-navigation-document",unit_id:unit,button_id:button.id,...(button.eventKey?{event_key:button.eventKey}:{})}});
       if(!valid())return;
       if(failure||typeof data?.text!=="string"||!data.text.trim()||!root.BasecampStructuredDocumentViewer?.render)throw Error();
       const field=make("label","Search document","field structured-document-search");
       const search=make("input");search.type="search";search.placeholder="Search by topic, keyword or section number";field.append(search);
       const count=make("p","","small");count.setAttribute("role","status");
       const toc=make("nav","","structured-document-toc");toc.setAttribute("aria-label",heading.textContent+" table of contents");
       const content=make("article","","structured-document-content");
       const layout=make("div","","structured-document-layout");layout.append(toc,content);
       body.replaceChildren(field,count,layout);
       if(!actions.querySelector(".document-fullscreen-button"))root.BasecampDocumentFullscreen?.attach(page,body,actions);
       const draw=()=>root.BasecampStructuredDocumentViewer.render({document:doc,toc,content,search,count,text:data.text,format:data.format||"plain",prefix:"google-structured-document"});
       search.addEventListener("input",draw);draw();
      }catch{if(valid())body.replaceChildren(make("p","Unable to read document text. Ask an administrator to check Google Drive sharing, or use View Original.","small"),action("Retry",()=>void read()));}
     }
     void read();return true;
    }
    preview(button.label||links.label,links,null,{documentId:links.id,folderPath:button.dashboardFolderPath||[]});return true;
   }
   let listing=0;
   const trail=[];
   const current=()=>trail[trail.length-1];
   function folderControls(){
    const bar=make("div","","google-destination-actions");
    if(trail.length){
     bar.append(action("Back to parent folder",()=>{trail.pop();void list();}));
     const name=make("strong",current().name);
     name.setAttribute("aria-label","Current folder: "+current().name);
     bar.append(name);
    }
    body.append(bar);
    return bar;
   }
   async function list(){
    if(!valid())return;
    const request=++listing;
    const live=()=>valid()&&request===listing;
    body.replaceChildren();
    folderControls();
    body.append(make("p","Loading Google Drive documents…","small"));
    try{
     // The function looks up the visible saved button using the caller's token.
     const {data,error:failure}=await client.functions.invoke("resource-document-sources",{body:{action:"list-navigation-folder",unit_id:unit,button_id:button.id,folder_path:trail.map(f=>f.id)}});
     if(!live())return;
     if(failure){
      let code;
      try{code=(await failure.context?.json())?.code;}catch{}
      const messages={
       drive_not_ready:"Google Drive is not configured or verified for this unit. Ask an administrator to check Administration → Integrations → Google Drive.",
       drive_authentication_failed:"Google Drive authentication failed. Ask an administrator to check the connection.",
       drive_folder_inaccessible:"This folder is inaccessible to the unit’s Google Drive account. Ask an administrator to verify folder sharing."
      };
      if(live()&&Object.hasOwn(messages,code)){body.replaceChildren();folderControls();body.append(make("p",messages[code],"small"),action("Retry",()=>void list()));return;}
      throw Error();
     }
     if(!Array.isArray(data?.files)||data.files.length>500)throw Error();
     const files=data.files.map(f=>f?.mime_type===folderMime?{folder:folderEntry(f)}:{name:f?.name,links:fileLinks(f)});
     if(files.some(f=>!f.folder&&!f.links))throw Error();
     if(!live())return;
     body.replaceChildren();
     const bar=folderControls();
     bar.append(action("Refresh",()=>void list()));
     if(!files.length){body.append(make("p","No supported documents or subfolders in this folder.","small"));return;}
     const rows=make("div","","google-destination-list");
     for(const f of files.filter(f=>f.folder)){
      const entry=f.folder;
      const b=action("📁 "+entry.name,()=>{if(live()&&trail.length<8){trail.push(entry);void list();}});
      b.setAttribute("aria-label","Open folder "+entry.name);
      if(trail.length>=8){b.disabled=true;b.title="Maximum folder depth reached";}
      rows.append(b);
     }
     for(const f of files.filter(f=>f.links))rows.append(action(f.name,()=>{if(live())preview(f.name,f.links,()=>void list(),{documentId:f.links.id,folderPath:trail.map(entry=>entry.id)});}));
     body.append(rows);
    }catch{if(live()){body.replaceChildren();folderControls();body.append(make("p","Unable to list this folder. Ask an administrator to verify the troop's Google Drive connection and folder sharing.","small"),action("Retry",()=>void list()));}}
   }
   void list();return true;
  }
  // Handle member-facing Google links without intercepting explicit external actions.
  doc.addEventListener("click",event=>{
   if(event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
   const link=event.target.closest?.("a[href]");
   if(!link||!link.closest("#workspace,#account-navigation")||link.closest(".google-destination-page,#resource-admin-panel,#administration-workspace")||link.hasAttribute("download"))return;
   const modal=link.closest("dialog");
   if(modal&&modal!==dialog)return;
   const label=link.getAttribute("aria-label")||link.textContent.trim();
   if(/\b(original|print|download|edit|test)\b/i.test(label)||!fileUrlLinks(link.href))return;
   if(modal===dialog)dialog.close();
   if(open({kind:"google-document",label:label||"Google Drive file",target:link.href},()=>true))event.preventDefault();
   else if(modal===dialog&&!dialog.open)dialog.showModal();
  });
  return {open,reset};
 }
 root.BasecampGoogleDestinationLinks={docLinks,fileLinks,fileUrlLinks,folderEntry};
 root.createBasecampGoogleDestinationViewer=create;
 if(typeof module==="object"&&module.exports)module.exports={docLinks,fileLinks,fileUrlLinks,folderEntry};
})(typeof window==="object"?window:globalThis);
