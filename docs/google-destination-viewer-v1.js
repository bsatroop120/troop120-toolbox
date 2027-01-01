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
 // Prefer recognizable archive dates over upload dates (old archives may be
 // uploaded together). Missing dates sort alphabetically after dated entries.
 function archiveDate(file){
  const name=file.name.trim();
  const year=name.match(/^(\d{4})$/);
  if(year)return Date.UTC(Number(year[1]),0,1);
  const iso=name.match(/\b(\d{4})[-_.](\d{1,2})(?:[-_.](\d{1,2}))?\b/);
  if(iso&&+iso[2]>=1&&+iso[2]<=12&&(!iso[3]||+iso[3]>=1&&+iso[3]<=31))return Date.UTC(+iso[1],+iso[2]-1,+(iso[3]||1));
  const months=["january","february","march","april","may","june","july","august","september","october","november","december"];
  const month=months.findIndex(m=>new RegExp("\\b"+m+"\\b","i").test(name));
  const namedYear=name.match(/\b(19\d{2}|20\d{2}|21\d{2})\b/);
  if(month>=0&&namedYear)return Date.UTC(+namedYear[1],month,1);
  if(month>=0&&name.toLowerCase()===months[month])return Date.UTC(2000,month,1);
  const date=Date.parse(file.created_time||file.modified_time||"");
  return Number.isFinite(date)?date:null;
 }
 function newestFirst(a,b){
  const ad=archiveDate(a),bd=archiveDate(b);
  return (bd??-Infinity)-(ad??-Infinity)||a.name.localeCompare(b.name,undefined,{numeric:true,sensitivity:"base"});
 }
 function create({dialog,container,client,getUnit,getGeneration,recordFolder=()=>{},backFolder=()=>false}){
  let serial=0, active=null, activePdfCleanup=null;
  const doc=container.ownerDocument;
  const workspace=doc.querySelector("#workspace > .panel")||dialog.parentElement;
  const make=(tag,label,cls)=>{const e=doc.createElement(tag);if(label)e.textContent=label;if(cls)e.className=cls;return e;};
  const action=(label,handler)=>{const b=make("button",label,/^Back(?: to\b|$)/.test(label)?"secondary basecamp-back-button":"secondary");b.type="button";b.addEventListener("click",handler);return b;};
  function reset(restore=false){
   ++serial;
   if(!active)return;
   const {page,source,trigger,scrollTop,previewUrl,treeMode,scrollY,selected}=active;
   active=null;
   activePdfCleanup?.(); activePdfCleanup=null; if(previewUrl)URL.revokeObjectURL(previewUrl);
   root.BasecampDocumentFullscreen?.close(page);page.remove();
   source?.classList.remove("google-destination-source","drive-reader-origin");
   if(treeMode)for(const control of selected||[])control.removeAttribute("data-drive-folder-selected");
   if(restore){
    workspace.scrollTop=scrollTop;
    if((treeMode||page.classList.contains?.("drive-reader-page"))&&!root.matchMedia("(min-width:901px)").matches)root.scrollTo(0,scrollY);
    if(trigger?.getClientRects().length)trigger.focus({preventScroll:true});
   }
  }
  new MutationObserver(records=>{
   if(!active)return;
   if(active.treeMode){
    if(active.source.hidden||!active.page.isConnected||!active.validRoute()){reset();return;}
    const selected=[...doc.querySelectorAll("[data-administration-destination],[data-dashboard-drive-folder]")].filter(control=>control.dataset.administrationDestination===active.buttonId||control.dataset.dashboardDriveFolder===active.buttonId);
    for(const control of selected)if(!active.selected.includes(control)){control.setAttribute("data-drive-folder-selected","");active.selected.push(control);}
   }else if(records.some(record=>record.type==="attributes")&&(active.source?.hidden||!active.validRoute()))reset();
  }).observe(workspace,{subtree:true,childList:true,attributes:true,attributeFilter:["hidden"]});
  function open(button,isCurrent,restore=null){
   const unit=getUnit(),generation=getGeneration();
   if(!unit||!isCurrent()||!(button.kind==="google-folder"||fileUrlLinks(button.target))||dialog.open)return false;
   reset();
   const ticket=serial;
   let trigger=doc.activeElement;
   const source=[...workspace.children].find(child=>child.matches("section:not([hidden])")&&child.contains(trigger))
    || [...workspace.children].find(child=>child.matches("section:not([hidden])")&&child.getClientRects().length);
   if(!source)return false;
   const treeMode=button.kind==="google-folder"&&source.id!=="packing-panel"&&!button.eventKey&&!button.legacyFolder;
   const page=make("section","","google-destination-page"+(treeMode?" google-folder-browser":""));
   if(source.id==="packing-panel"||button.legacyFolder||button.eventKey)page.setAttribute("data-packing-document","");
   const newest=button.dashboardResourceTarget&&!button.legacyFolder&&source.id!=="packing-panel"&&!button.eventKey;
   const validRoute=()=>unit===getUnit()&&generation===getGeneration()&&isCurrent();
   const valid=()=>ticket===serial&&!source.hidden&&page.isConnected&&validRoute();
   active={page,source,trigger,scrollTop:workspace.scrollTop,scrollY:root.scrollY||0,validRoute,previewUrl:null,treeMode,buttonId:button.id,newest};
   const header=make("header","","google-destination-header");
   const heading=make("h2",button.label||"Google Drive file");
   heading.tabIndex=-1;
   page.setAttribute("aria-label",heading.textContent);
   const sourceHeading=[...source.querySelectorAll("h1,h2")].find(node=>node.getClientRects().length);
   const sourceName=source.id==="packing-panel"?"Packing Lists":sourceHeading?.textContent.trim();
   let goBack=()=>reset(true);
   const backButton=action(sourceName?"Back to "+sourceName:"Back",()=>goBack());
   backButton.className="resource-back-button";
   const arrow=make("span","←");
   arrow.setAttribute("aria-hidden","true");
   backButton.prepend(arrow,doc.createTextNode(" "));
   header.append(heading);
   const body=make("div","","google-destination-body");
   if(treeMode)page.setAttribute("data-drive-folder-browser","");
   if(!treeMode)source.classList.add("google-destination-source");
   else {
    const selected=[...doc.querySelectorAll("[data-administration-destination],[data-dashboard-drive-folder]")].filter(control=>control.dataset.administrationDestination===button.id||control.dataset.dashboardDriveFolder===button.id);
    active.selected=selected;
    for(const control of selected)control.setAttribute("data-drive-folder-selected","");
    if(!selected.includes(trigger))active.trigger=selected.find(control=>source.contains(control))||selected[0]||trigger;
   }
   source.append(page);
   page.append(backButton,header,body);
   function dedicated(title){
    // Switch content panels before mounting the authorized iframe/PDF.
    workspace.append(page);
    source.classList.remove("google-destination-source");
    source.classList.add("drive-reader-origin");
    page.classList.add("drive-reader-page");
    page.setAttribute("aria-label",title);
    heading.textContent=title;
    workspace.scrollTop=0;
    backButton.focus({preventScroll:true});
    if(root.matchMedia("(max-width:900px)").matches)root.scrollTo(0,0);
   }
   if(newest){
    dedicated(button.label);
    goBack=()=>{if(!backFolder())reset(true);};
    recordFolder({id:button.id,target:button.dashboardResourceTarget,path:button.dashboardFolderPath||[],document:fileUrlLinks(button.target).id||button.dashboardFileId,fromDashboard:true},false);
   }else if(!treeMode){workspace.scrollTop=0;heading.focus();}
   else {page.scrollIntoView({block:"start"});heading.focus({preventScroll:true});}
   function error(message){if(valid())body.replaceChildren(make("p",message,"small"));}
   function previewDocument(title,links,docId,folderPath,back){
    if(!valid())return;
    body.replaceChildren();
    const titleBar=make("div","","google-destination-header");
    if(!treeMode&&title!==button.label)titleBar.append(make("h3",title));
    const actions=make("div","","google-destination-actions");
    if(back&&!treeMode)actions.append(action("Back to folder",()=>{
     activePdfCleanup?.();activePdfCleanup=null;root.BasecampDocumentFullscreen?.close(page);back();
    }));
    (back?titleBar:header).append(actions);if(back)body.append(titleBar);
    const frame=make("iframe","","google-destination-frame"),status=make("p","","small");
    frame.title=title+" — read-only Basecamp document preview";body.append(frame,status);
    activePdfCleanup=root.mountGoogleDocument({frame,actions,status,title,valid:()=>valid()&&frame.isConnected,
     request:(format,signal)=>root.requestGoogleExport(client,"resource-document-sources",{
      action:"read-navigation-"+format,unit_id:unit,button_id:button.id,document_id:docId,
      folder_path:folderPath||[],...(button.eventKey?{event_key:button.eventKey}:{})
     },signal)});
    const original=make("a","View Original","secondary google-destination-original");
    original.href=links.original;original.target="_blank";original.rel="noopener noreferrer";actions.append(original);
    root.BasecampDocumentFullscreen?.attach(page,body,actions);
   }
   function preview(title,links,back,context){
    if(links?.type==="document"&&context?.documentId&&button.id&&button.structured!==true){previewDocument(title,links,context.documentId,context.folderPath,back);return;}

    if(!valid())return;
    if(!links){error("This Google Drive file link is unavailable or unsupported.");return;}
    body.replaceChildren();
    const titleBar=make("div","","google-destination-header");
    if(!treeMode&&title!==button.label)titleBar.append(make("h3",title));
    const documentActions=make("div","","google-destination-actions");
    if(back&&!treeMode)documentActions.append(action("Back to folder",()=>{activePdfCleanup?.();activePdfCleanup=null;if(active?.previewUrl){URL.revokeObjectURL(active.previewUrl);active.previewUrl=null;}root.BasecampDocumentFullscreen?.close(page);back();}));
    if(links.print){
     const print=make("a","Print","secondary google-destination-original google-destination-print output-print-icon");
     print.setAttribute("aria-label","Print");
     print.href=links.print;
     print.target="_blank";
     print.rel="noopener noreferrer";
     print.title="Open a printable PDF";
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
     const print=make("a","Print","secondary google-destination-original google-destination-print output-print-icon");
     print.title="Print";print.setAttribute("aria-label","Print");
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
   if(treeMode){
    const tree=make("div","","google-folder-tree");
    let expanded=[],selectedDocument=null;
    const requests=new WeakMap();
    const scroll=()=>({top:workspace.scrollTop,y:root.scrollY||0});
    const restoreScroll=position=>{
     if(!position)return;
     if(root.matchMedia("(min-width:901px)").matches)workspace.scrollTop=position.top;
     else root.scrollTo(0,position.y);
    };
    const detail=()=>({id:button.id,target:button.target,path:expanded.slice(),document:selectedDocument,scroll:scroll()});
    const save=()=>{if(valid())recordFolder(detail(),true);};
    const showTree=position=>{
     if(!valid())return;
     activePdfCleanup?.();activePdfCleanup=null;root.BasecampDocumentFullscreen?.close(page);
     source.classList.remove("drive-reader-origin");
     source.append(page);page.classList.remove("drive-reader-page");
     heading.textContent=button.label;page.setAttribute("aria-label",button.label);
     page.classList.add("google-folder-browser");
     selectedDocument=null;body.replaceChildren(tree);refresh.hidden=false;backButton.lastChild.textContent=" "+(sourceName?"Back to "+sourceName:"Back");
     restoreScroll(position);heading.focus({preventScroll:true});
    };
    const openFile=(file,links,path,record=true)=>{
     if(!valid())return;
     const position=scroll();
     const previousPath=expanded.slice();
     if(record)save();
     expanded=path.slice();
     selectedDocument=file.id;
     dedicated(file.name);
     refresh.hidden=true;page.classList.remove("google-folder-browser");
     backButton.lastChild.textContent=" Back";
     preview(file.name,links,()=>showTree(position),{documentId:links.id,folderPath:path});
     goBack=()=>{if(!backFolder()){expanded=previousPath;showTree(position);goBack=closeTree;}};
     if(record)recordFolder(detail(),false);
    };
    const closeTree=()=>{if(!backFolder())reset(true);};
    goBack=closeTree;
    function glyph(name){
     const svg=doc.createElementNS("http://www.w3.org/2000/svg","svg");
     svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");svg.setAttribute("fill","none");
     svg.setAttribute("stroke","currentColor");svg.setAttribute("stroke-width","1.8");svg.setAttribute("stroke-linecap","round");svg.setAttribute("stroke-linejoin","round");
     const path=doc.createElementNS(svg.namespaceURI,"path");
     path.setAttribute("d",name==="folder"?"M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z":name==="file"?"M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6 M8 13h8 M8 17h8":"m9 18 6-6-6-6");
     svg.append(path);svg.setAttribute("class","google-tree-"+name);return svg;
    }
    async function loadTree(path,host,desired=[],documentId=null){
     const request={};requests.set(host,request);
     const live=()=>valid()&&requests.get(host)===request&&host.isConnected&&tree.contains(host);
     const status=make("p","Loading Google Drive documents…","small");
     host.replaceChildren(status);
     try{
      const {data,error:failure}=await client.functions.invoke("resource-document-sources",{body:{action:"list-navigation-folder",unit_id:unit,button_id:button.id,folder_path:path}});
      if(!live())return;
      if(failure){
       let code;try{code=(await failure.context?.json())?.code;}catch{}
       const messages={drive_not_ready:"Google Drive is not configured or verified for this unit. Ask an administrator to check Administration → Integrations → Google Drive.",drive_authentication_failed:"Google Drive authentication failed. Ask an administrator to check the connection.",drive_folder_inaccessible:"This folder is inaccessible to the unit’s Google Drive account. Ask an administrator to verify folder sharing."};
       if(live())host.replaceChildren(make("p",Object.hasOwn(messages,code)?messages[code]:"Unable to list this folder. Ask an administrator to verify the troop's Google Drive connection and folder sharing.","small"),action("Retry",()=>void loadTree(path,host,desired,documentId)));return;
      }
      if(!Array.isArray(data?.files)||data.files.length>500)throw Error();
      const entries=data.files.map(file=>({file,folder:folderEntry(file),links:fileLinks(file)}));
      if(entries.some(e=>!e.folder&&!e.links))throw Error();
      if(!live())return;
      host.replaceChildren();
      if(!entries.length)host.append(make("p","No supported documents or subfolders in this folder.","small"));
      let opened=null;
      for(const entry of entries.sort((a,b)=>Number(!!b.folder)-Number(!!a.folder)||newestFirst(a.file,b.file))){
       const {file,folder,links}=entry;
       if(folder){
        const row=make("div","","google-tree-branch");
        const children=make("div","","google-tree-children");children.hidden=true;
        const b=action(folder.name,()=>toggle());b.classList.add("google-tree-folder-button");
        b.prepend(glyph("folder"));b.append(glyph("chevron"));b.setAttribute("aria-expanded","false");
        if(path.length>=8){b.disabled=true;b.title="Maximum folder depth reached";}
        const collapse=()=>{requests.delete(children);b.setAttribute("aria-expanded","false");children.hidden=true;children.replaceChildren();};
        async function toggle(replay=false){
         if(!live()||b.disabled)return;
         const wasOpen=opened===collapse;
         opened?.();opened=null;
         if(wasOpen){expanded=path.slice();save();return;}
         opened=collapse;b.setAttribute("aria-expanded","true");children.hidden=false;
         const next=path.concat(folder.id);
         expanded=next;
         if(!replay)save();
         await loadTree(next,children,replay?desired:[],replay?documentId:null);
        }
        row.append(b,children);host.append(row);
        if(desired[path.length]===folder.id)row.restore=()=>toggle(true);
       }else{
        const b=action(file.name,()=>{if(live())openFile(file,links,path);});b.classList.add("google-tree-document-button");
        b.prepend(glyph("file"));host.append(b);
        if(documentId===file.id&&desired.length===path.length)b.restore=()=>openFile(file,links,path,false);
       }
      }
      const restoreEntry=[...host.children].find(node=>node.restore);
      if(restoreEntry)await restoreEntry.restore();
     }catch{
      if(live())host.replaceChildren(make("p","Unable to list this folder. Ask an administrator to verify the troop's Google Drive connection and folder sharing.","small"),action("Retry",()=>void loadTree(path,host,desired,documentId)));
     }
    }
    const refresh=action("Refresh",()=>{const path=expanded.slice();expanded=[];void loadTree([],tree,path).then(save);});
    refresh.classList.add("google-tree-refresh");
    header.append(refresh);body.append(tree);
    if(!restore)recordFolder(detail(),false);
    void loadTree([],tree,restore?.path||[],restore?.document||null).then(()=>{
     if(!valid()||selectedDocument)return;
     if(restore)restoreScroll(restore.scroll);else page.scrollIntoView({block:"start"});
    });
    return true;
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
  return {open,reset,resetFolder:()=>{if(active?.treeMode||active?.newest)reset();}};
 }
 root.BasecampGoogleDestinationLinks={docLinks,fileLinks,fileUrlLinks,folderEntry};
 root.createBasecampGoogleDestinationViewer=create;
 if(typeof module==="object"&&module.exports)module.exports={docLinks,fileLinks,fileUrlLinks,folderEntry,newestFirst};
})(typeof window==="object"?window:globalThis);

