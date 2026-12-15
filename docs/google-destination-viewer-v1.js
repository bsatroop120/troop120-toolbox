"use strict";
// Google-hosted read-only previews preserve the viewer's original Google permissions.
// Never proxy document bytes or request an arbitrary Drive folder from the server.
(function(root){
 const idPattern=/^[A-Za-z0-9_-]{10,200}$/;
 const resourceKey=/^[A-Za-z0-9_-]{1,200}$/;
 function docLinks(raw){
  try{
   const u=new URL(raw);
   if(u.origin!=="https://docs.google.com"||u.username||u.password)return null;
   const m=u.pathname.match(/^\/document\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{10,200})(?:\/(?:edit|view|preview|mobilebasic))?\/?$/);
   if(!m)return null;
   const base="https://docs.google.com/document/d/"+m[1];
   const q=new URLSearchParams();
   const key=u.searchParams.get("resourcekey");
   if(key){if(!resourceKey.test(key))return null;q.set("resourcekey",key);}
   const tab=u.searchParams.get("tab");
   if(tab&&/^[A-Za-z0-9_.-]{1,100}$/.test(tab))q.set("tab",tab);
   const suffix=q.size?"?"+q:"";
   const pdf = new URL(base+"/export"+suffix);
   pdf.searchParams.set("format","pdf");
   return {preview:base+"/preview"+suffix,original:base+"/edit"+suffix,print:pdf.href};
  }catch{return null;}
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
   if(types[file.mime_type]==="document")return docLinks(base+"/edit"+suffix);
   return {preview:base+"/preview"+suffix,original:base+(native?"/edit":"/view")+suffix};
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
   const {page,source,trigger,scrollTop}=active;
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
   if(!unit||!isCurrent()||!["google-document","google-folder"].includes(button.kind)||dialog.open)return false;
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
   const heading=make("h2",button.label||"Google document");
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
   function preview(title,links,back){
    if(!valid())return;
    if(!links){error("This Google document link is unavailable or unsupported.");return;}
    body.replaceChildren();
    const titleBar=make("div","","google-destination-header");
    if(title!==button.label)titleBar.append(make("h3",title));
    const documentActions=make("div","","google-destination-actions");
    if(back)documentActions.append(action("Back to folder",back));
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
    frame.title=title+" — read-only Google preview";frame.referrerPolicy="no-referrer";frame.src=links.preview;
    if(back)body.append(titleBar);
    body.append(frame,make("p","Google Drive sharing permissions still apply. If the preview requires sign-in, use View Original.","small"));
   }
   if(button.kind==="google-document"){
    preview(button.label||"Google document",docLinks(button.target));return true;
   }
   async function list(){
    if(!valid())return;
    body.replaceChildren(make("p","Loading Google Drive documents…","small"));
    try{
     // The function looks up the visible saved button using the caller's token.
     const {data,error:failure}=await client.functions.invoke("resource-document-sources",{body:{action:"list-navigation-folder",unit_id:unit,button_id:button.id}});
     if(!valid())return;
     if(failure||!Array.isArray(data?.files)||data.files.length>500)throw Error();
     const files=data.files.map(f=>({name:f.name,links:fileLinks(f)}));
     if(files.some(f=>!f.links))throw Error();
     function showList(){
      if(!valid())return;
      body.replaceChildren();
      const bar=make("div","","google-destination-actions");
      bar.append(action("Refresh",()=>void list()));body.append(bar);
      if(!files.length){body.append(make("p","No supported documents in this folder.","small"));return;}
      const rows=make("div","","google-destination-list");
      for(const f of files)rows.append(action(f.name,()=>preview(f.name,f.links,showList)));
      body.append(rows);
     }
     showList();
    }catch{if(valid()){error("Unable to list this folder. Ask an administrator to verify the troop's Google Drive connection and folder sharing.");body.append(action("Retry",()=>void list()));}}
   }
   void list();return true;
  }
  workspace.addEventListener("click",event=>{
   if(event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
   const link=event.target.closest?.("a[href]");
   if(!link||link.closest(".google-destination-page, dialog")||link.hasAttribute("download"))return;
   const label=link.getAttribute("aria-label")||link.textContent.trim();
   if(/\b(original|print|download|edit)\b/i.test(label)||!docLinks(link.href))return;
   if(open({kind:"google-document",label:label||"Google document",target:link.href},()=>true))event.preventDefault();
  });
  return {open,reset};
 }
 root.BasecampGoogleDestinationLinks={docLinks,fileLinks};
 root.createBasecampGoogleDestinationViewer=create;
 if(typeof module==="object"&&module.exports)module.exports={docLinks,fileLinks};
})(typeof window==="object"?window:globalThis);
