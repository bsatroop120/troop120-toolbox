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
   return {preview:base+"/preview"+suffix,original:base+"/edit"+suffix};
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
   return {preview:base+"/preview"+suffix,original:base+(native?"/edit":"/view")+suffix};
  }catch{return null;}
 }
 function create({dialog,container,client,getUnit,getGeneration}){
  let serial=0;
  const doc=container.ownerDocument;
  const make=(tag,label,cls)=>{const e=doc.createElement(tag);if(label)e.textContent=label;if(cls)e.className=cls;return e;};
  const action=(label,handler)=>{const b=make("button",label,"secondary");b.type="button";b.addEventListener("click",handler);return b;};
  function reset(){
   ++serial;
   if(dialog.dataset.googleViewer==="true"){delete dialog.dataset.googleViewer;container.replaceChildren();}
  }
  dialog.addEventListener("close",()=>{if(!dialog.open)reset();});
  function open(button,isCurrent){
   const unit=getUnit(),generation=getGeneration(),ticket=++serial;
   if(!unit||!isCurrent()||!["google-document","google-folder"].includes(button.kind))return false;
   if(dialog.open)return false;
   dialog.dataset.googleViewer="true";
   container.replaceChildren();dialog.showModal();
   const valid=()=>ticket===serial&&dialog.open&&unit===getUnit()&&generation===getGeneration()&&isCurrent();
   const header=make("header","","google-destination-header");
   const heading=make("h2",button.label||"Google document");
   const controls=make("div","","google-destination-actions");
   controls.append(action("Back",()=>dialog.close()));
   header.append(heading,controls);
   const body=make("div","","google-destination-body");
   container.append(header,body);
   function error(message){if(valid())body.replaceChildren(make("p",message,"small"));}
   function preview(title,links,back){
    if(!valid())return;
    if(!links){error("This Google document link is unavailable or unsupported.");return;}
    body.replaceChildren();
    const titleBar=make("div","","google-destination-header");
    if(back)titleBar.append(action("Back to folder",back));
    if(title!==button.label)titleBar.append(make("h3",title));
    const original=make("a","Open Original","secondary google-destination-original");
    original.href=links.original;original.target="_blank";original.rel="noopener noreferrer";
    titleBar.append(original);
    const frame=make("iframe","","google-destination-frame");
    frame.title=title+" — read-only Google preview";frame.referrerPolicy="no-referrer";frame.src=links.preview;
    body.append(titleBar,frame,make("p","Google Drive sharing permissions still apply. If the preview requires sign-in, use Open Original.","small"));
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
  return {open,reset};
 }
 root.BasecampGoogleDestinationLinks={docLinks,fileLinks};
 root.createBasecampGoogleDestinationViewer=create;
 if(typeof module==="object"&&module.exports)module.exports={docLinks,fileLinks};
})(typeof window==="object"?window:globalThis);
