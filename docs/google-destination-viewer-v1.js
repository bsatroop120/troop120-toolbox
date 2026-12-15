"use strict";
// Saved unit resources may use a permission-checked private PDF export.
// Original links and unsupported resources still use Google's own permissions.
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
   return {type,label:typeNames[type],preview:base+"/preview"+suffix()+hash,original:base+"/edit"+suffix()+hash,print:pdf.href};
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
 function create({dialog,container,client,getUnit,getGeneration}){
  let serial=0, active=null;
  const doc=container.ownerDocument;
  const workspace=doc.querySelector("#workspace > .panel")||dialog.parentElement;
  const make=(tag,label,cls)=>{const e=doc.createElement(tag);if(label)e.textContent=label;if(cls)e.className=cls;return e;};
  const action=(label,handler)=>{const b=make("button",label,"secondary");b.type="button";b.addEventListener("click",handler);return b;};
  function reset(restore=false){
   ++serial;
   if(!active)return;
   const {page,source,trigger,scrollTop,blob}=active;
   if(blob)URL.revokeObjectURL(blob);
   active=null;
   page.remove();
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
   active={page,source,trigger,scrollTop:workspace.scrollTop,validRoute};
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
   let previewSerial=0;
   async function preview(title,links,back,child="",privateRequest=true){
    if(!valid())return;
    if(!links){error("This Google Drive file link is unavailable or unsupported.");return;}
    const step=++previewSerial,stillValid=()=>valid()&&step===previewSerial;
    if(active.blob){URL.revokeObjectURL(active.blob);active.blob=null;}
    body.replaceChildren();
    let pdfUrl=null,providerOnly=false;
    if(privateRequest&&links.type!=="forms"&&(button.id||button.resourceId)){
     const loading=make("p","Opening Google Drive document…","small");
     if(back)body.append(action("Back to folder",back));
     body.append(loading);
     try{
      const payload=button.resourceId?{action:"preview-resource-file",unit_id:unit,resource_id:button.resourceId,drive_child:child||button.child||""}:{action:"preview-navigation-file",unit_id:unit,button_id:button.id,drive_child:child};
      const {data,error:failure}=await client.functions.invoke("resource-document-sources",{body:payload});
      if(!stillValid())return;
      if(failure)throw Error();
      if(data instanceof Blob){
       if(data.size>5000000||await data.slice(0,5).text()!=="%PDF-")throw Error();
       if(!stillValid())return;
       pdfUrl=URL.createObjectURL(new Blob([data],{type:"application/pdf"}));active.blob=pdfUrl;
      }else if(data?.mode==="provider-only")providerOnly=true;
      else if(data?.mode!=="provider")throw Error();
     }catch{
      if(stillValid()){
       error("Unable to open this private Google Drive resource. Ask an administrator to check the unit’s connection, file access and format.");
       if(back)body.append(action("Back to folder",back));
       body.append(action("Retry",()=>void preview(title,links,back,child,privateRequest)));
      }
      return;
     }
    }
    if(!stillValid())return;
    body.replaceChildren();
    const titleBar=make("div","","google-destination-header");
    if(title!==button.label)titleBar.append(make("h3",title));
    const documentActions=make("div","","google-destination-actions");
    if(back)documentActions.append(action("Back to folder",back));
    if(pdfUrl||!providerOnly&&links.print){
     const print=make("a","","secondary google-destination-original google-destination-print");
     print.href=pdfUrl||links.print;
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
    if(back)body.append(titleBar);
    if(providerOnly){body.append(make("p","This format requires access in Google Drive. Use View Original.","small"));return;}
    const frame=make("iframe","","google-destination-frame");
    frame.title=title+(links.type==="forms"?" — Google Form":pdfUrl?" — private PDF preview":" — read-only Google preview");frame.referrerPolicy="no-referrer";
    if(pdfUrl){frame.setAttribute("sandbox","");frame.src=pdfUrl;}
    else frame.src=links.preview;
    body.append(frame,make("p",pdfUrl?"Private read-only preview. View Original uses your own Google account. If the preview is unavailable on your device, select Print to open the PDF.":links.type==="forms"?"Responses go directly to Google Forms. If the form cannot be displayed, use View Original.":"Google Drive sharing permissions still apply. If the preview requires sign-in or does not display, use View Original.","small"));
   }
   if(button.kind!=="google-folder"){
    const links=fileUrlLinks(button.target);
    void preview(button.label||links.label,links);return true;
   }
   async function list(){
    if(!valid())return;
    body.replaceChildren(make("p","Loading Google Drive documents…","small"));
    try{
     // The function looks up the visible saved button using the caller's token.
     const {data,error:failure}=await client.functions.invoke("resource-document-sources",{body:{action:"list-navigation-folder",unit_id:unit,button_id:button.id}});
     if(!valid())return;
     if(failure||!Array.isArray(data?.files)||data.files.length>500)throw Error();
     const files=data.files.map(f=>({id:f.id,name:f.name,links:fileLinks(f)}));
     if(files.some(f=>!f.links))throw Error();
     function showList(){
      if(!valid())return;
      previewSerial++;if(active.blob){URL.revokeObjectURL(active.blob);active.blob=null;}
      body.replaceChildren();
      const bar=make("div","","google-destination-actions");
      bar.append(action("Refresh",()=>void list()));body.append(bar);
      if(!files.length){body.append(make("p","No supported documents in this folder.","small"));return;}
      const rows=make("div","","google-destination-list");
      for(const f of files)rows.append(action(f.name,()=>void preview(f.name,f.links,showList,f.id,data.private_preview===true)));
      body.append(rows);
     }
     showList();
    }catch{if(valid()){error("Unable to list this folder. Ask an administrator to verify the troop's Google Drive connection and folder sharing.");body.append(action("Retry",()=>void list()));}}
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
   if(open({kind:"google-document",label:label||"Google Drive file",target:link.href,resourceId:link.dataset.googleResourceId,child:link.dataset.googleDriveChild},()=>true))event.preventDefault();
   else if(modal===dialog&&!dialog.open)dialog.showModal();
  });
  return {open,reset};
 }
 root.BasecampGoogleDestinationLinks={docLinks,fileLinks,fileUrlLinks};
 root.createBasecampGoogleDestinationViewer=create;
 if(typeof module==="object"&&module.exports)module.exports={docLinks,fileLinks,fileUrlLinks};
})(typeof window==="object"?window:globalThis);
