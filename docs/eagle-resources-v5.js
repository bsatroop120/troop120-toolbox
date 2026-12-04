"use strict";
window.createBasecampEagleResources=function({client,el,message,getUnit,getAdminUnit,getGeneration}){
  function parseEagleFolder(value){
  if(typeof value!=="string"||value.length>1000||/[\s\u0000-\u001f\u007f\\]/.test(value))return null;
  const m=value.match(/^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/([A-Za-z0-9_-]{10,200})\/?(?:\?([^#]*))?(?:#.*)?$/);
  if(!m)return null;
  let key=null;
  try{
    for(const part of (m[2]||"").split("&")){
      const i=part.indexOf("="),name=decodeURIComponent(i<0?part:part.slice(0,i));
      if(name!=="resourcekey")continue;
      const v=decodeURIComponent(i<0?"":part.slice(i+1));
      if(key!==null||!/^[A-Za-z0-9_-]{1,200}$/.test(v))return null;
      key=v;
    }
  }catch{return null}
  return {folder_id:m[1],resource_key:key};
}
  function eagleDocLinks(id,mime){
  if(typeof id!=="string"||!/^[A-Za-z0-9_-]{10,200}$/.test(id))return null;
  if(mime==="application/vnd.google-apps.document"){
    const base="https://docs.google.com/document/d/"+id;
    return {preview:base+"/preview",original:base+"/edit",print:base+"/export?format=pdf"};
  }
  if(mime==="application/pdf"){
    const base="https://drive.google.com/file/d/"+id;
    return {preview:base+"/preview",original:base+"/view",print:base+"/view"};
  }
  return null;
}
  // Public, official resource; separate from member-managed Google Drive records.
  const officialWorkbook=Object.freeze({id:"official-eagle-workbook",title:"Eagle Scout Workbook",mime_type:"application/pdf"});
  const workbookUrl="https://www.scouting.org/wp-content/uploads/2026/10/Eagle-Scout-Leadership-Service-Project-Workbook-1.pdf";
  function readerLinks(row){
    if(row===officialWorkbook)return {preview:workbookUrl,original:workbookUrl,print:workbookUrl};
    return row?eagleDocLinks(row.source_id,row.mime_type):null;
  }
  const node=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e};
  const button=(label,fn,cls="secondary")=>{const b=node("button",cls,label);b.type="button";b.addEventListener("click",fn);return b};
  const displayName=row=>row.display_title||row.title;
  const typeLabel=mime=>mime==="application/pdf"?"PDF":"Google Doc";
  const sorted=data=>data.slice().sort((a,b)=>displayName(a).localeCompare(displayName(b))||String(a.id).localeCompare(String(b.id)));
  const fields="id,source_id,mime_type,title,display_title,source_modified_at,refreshed_at,version";
  const validRow=r=>r&&typeof r.id==="string"&&typeof r.title==="string"&&eagleDocLinks(r.source_id,r.mime_type)&&Number.isSafeInteger(r.version);
  const folderUrl=f=>f?"https://drive.google.com/drive/folders/"+f.folder_id+(f.resource_key?"?resourcekey="+f.resource_key:""):"";
  const adminVisible=()=>!el("eagle-resources-admin-panel").hidden;
  const readerVisible=()=>!el("eagle-resources-panel").hidden;
  let readSeq=0,adminSeq=0,docs=[],selected=null,rows=[],candidates=[],source=null,baseline="",ready=false,busy=false,scanned=false;
  const dirty=()=>ready&&el("eagle-resources-folder-url").value.trim()!==baseline;
  function safeUrl(value){
    if(typeof value!=="string"||!value||value.length>2048||/[\s\u0000-\u001f\u007f\\]/.test(value))return null;
    try{const u=new URL(value);return /^https:\/\//.test(value)&&u.protocol==="https:"&&u.hostname&&!u.username&&!u.password?u.href:null}catch{return null}
  }
  function externalLink(url,label){
    const a=node("a","eagle-resource-link",label);a.href=url;a.target="_blank";a.rel="noopener noreferrer";return a;
  }
  function clearPreview(){
    el("eagle-resources-preview").hidden=true;delete el("eagle-resources-preview").dataset.mobileWorkbook;
    el("eagle-resources-frame").removeAttribute("src");el("eagle-resources-frame").hidden=false;
    el("eagle-resources-print").hidden=false;
    el("eagle-resources-original").removeAttribute("href");el("eagle-resources-print").removeAttribute("href");
    el("eagle-resources-title").textContent="";el("eagle-resources-frame").title="Trail to Eagle document preview";
    el("eagle-workbook-guidance").hidden=true;el("eagle-resources-original").textContent="Open Original";
  }
  function closeReader(){
    readSeq++;docs=[];selected=null;clearPreview();
    el("eagle-resources-documents").replaceChildren();el("eagle-resources-other").replaceChildren();
    el("eagle-resources-refresh").disabled=false;message("eagle-resources-status","");
  }
  function showDoc(id){
    const row=docs.find(r=>r.id===id),links=readerLinks(row);
    if(!row||!links||!readerVisible()||!getUnit())return;
    const official=row===officialWorkbook;
    const mobileWorkbook=official&&document.documentElement.dataset.mobilePreview==="true";
    const preview=el("eagle-resources-preview"),frame=el("eagle-resources-frame");
    if(mobileWorkbook)preview.dataset.mobileWorkbook="true";else delete preview.dataset.mobileWorkbook;
    frame.hidden=mobileWorkbook;el("eagle-resources-print").hidden=mobileWorkbook;
    selected=row.id;el("eagle-resources-title").textContent=displayName(row);
    el("eagle-workbook-guidance").hidden=!official;
    el("eagle-resources-original").textContent=mobileWorkbook?"Open Eagle Scout Workbook (PDF)":official?"Open / Download Original":"Open Original";
    el("eagle-workbook-guidance").textContent=mobileWorkbook?"Open the official October 2026 workbook to view or download all pages. Save a copy and use a PDF editor that supports fillable forms to complete it. Basecamp does not save your entries.":"Preview the official October 2026 workbook here. Before entering information, open or download the original PDF and save a copy in a PDF application that supports fillable forms. Basecamp does not save workbook entries.";
    el("eagle-resources-preview-note").textContent=mobileWorkbook?"Opens outside the embedded viewer. Use your device’s Share or Download action to save the file.":official?"If your browser does not display the PDF, use Open / Download Original.":"Google Drive permissions apply. If the preview requires sign-in, use Open Original.";
    el("eagle-resources-frame").title=displayName(row)+" — read-only preview";
    if(mobileWorkbook)frame.removeAttribute("src");else frame.src=links.preview;
    el("eagle-resources-original").href=links.original;el("eagle-resources-print").href=links.print;
    el("eagle-resources-print").title=row.mime_type==="application/pdf"?"Open PDF for printing":"Open printable PDF";
    for(const b of el("eagle-resources-documents").querySelectorAll("button")){
      if(b.dataset.id===id)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current");
    }
    el("eagle-resources-preview").hidden=false;
  }
  function renderDocumentList(){
    const list=el("eagle-resources-documents");
    list.replaceChildren();
    for(const row of docs){
      const b=button("",()=>showDoc(row.id),"secondary eagle-resource-doc");
      b.dataset.id=row.id;
      b.append(node("strong","",displayName(row)),node("small","",row===officialWorkbook?"PDF · Scouting America":typeLabel(row.mime_type)));
      if(row.id===selected)b.setAttribute("aria-current","page");
      list.append(b);
    }
  }
  function renderOther(data){
    const root=el("eagle-resources-other");root.replaceChildren();
    if(!data.length)return;
    root.append(node("h3","","Additional resources"));
    for(const row of data){
      const card=node("article","resource-library-item"),url=safeUrl(row.url);
      card.append(node("h3","",row.title));
      if(url)card.append(externalLink(url,"Open document or website"));
      if(row.body)card.append(node("p","resource-text",row.body));
      root.append(card);
    }
  }
  async function open(preferWorkbook=false){
    const prior=preferWorkbook?officialWorkbook.id:selected;closeReader();
    const u=getUnit(),g=getGeneration(),seq=++readSeq,valid=()=>u===getUnit()&&g===getGeneration()&&seq===readSeq&&readerVisible();
    if(!u||!valid())return;
    // The official PDF does not depend on Drive or database availability.
    docs=[officialWorkbook];renderDocumentList();showDoc(officialWorkbook.id);
    el("eagle-resources-refresh").disabled=true;message("eagle-resources-status","Loading additional Trail to Eagle resources…");
    try{
      const [published,other]=await Promise.all([
        client.from("toolbox_eagle_resources").select(fields).eq("unit_id",u).limit(100),
        client.from("toolbox_resources").select("id,title,url,body").eq("unit_id",u).eq("category","eagle-source").order("title").limit(200)
      ]);
      if(!valid())return;
      const otherReady=!other.error&&Array.isArray(other.data),publishedReady=!published.error&&Array.isArray(published.data);
      if(otherReady)renderOther(other.data);
      if(publishedReady){
        docs=[officialWorkbook,...sorted(published.data.filter(validRow))];
        renderDocumentList();
        if(prior&&prior!==selected&&docs.some(r=>r.id===prior))showDoc(prior);
      }
      message("eagle-resources-status",otherReady&&publishedReady?"":"Some additional resources are unavailable. The official Eagle Scout Workbook remains available.",!(otherReady&&publishedReady));
    }catch{if(valid())message("eagle-resources-status","Additional resources are unavailable. The official Eagle Scout Workbook remains available.",true)}
    finally{if(valid())el("eagle-resources-refresh").disabled=false}
  }
  function controls(){
    el("eagle-resources-folder-url").disabled=busy||!ready;
    el("eagle-resources-save").disabled=busy||!ready||!dirty()||!parseEagleFolder(el("eagle-resources-folder-url").value.trim());
    el("eagle-resources-scan").disabled=busy||!ready||!source||dirty();
    el("eagle-resources-admin-refresh").disabled=busy;
    for(const id of ["eagle-resources-candidates","eagle-resources-published"])for(const b of el(id).querySelectorAll("button"))b.disabled=busy||!ready||(b.dataset.sync==="true"&&(!source||dirty()));
  }
  function pencil(row){
    const b=button("",()=>void rename(row),"secondary eagle-resource-pencil");
    b.title="Edit Basecamp name";b.setAttribute("aria-label","Edit name: "+displayName(row));
    const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg"),p=document.createElementNS(ns,"path");
    svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("width","16");svg.setAttribute("height","16");svg.setAttribute("fill","none");svg.setAttribute("stroke","currentColor");svg.setAttribute("stroke-width","1.8");svg.setAttribute("stroke-linecap","round");svg.setAttribute("stroke-linejoin","round");svg.setAttribute("aria-hidden","true");
    p.setAttribute("d","M12 20H4v-4L16.5 3.5a2.83 2.83 0 0 1 4 4L8 20H4M15 5l4 4");svg.append(p);b.append(svg);return b;
  }
  function renderAdmin(){
    const list=el("eagle-resources-candidates"),published=el("eagle-resources-published");list.replaceChildren();published.replaceChildren();
    if(!candidates.length)list.append(node("p","small",scanned?"No supported direct documents found.":"Use Find Drive Documents to list the folder's direct Google Docs and PDFs."));
    for(const doc of candidates){
      const old=rows.find(r=>r.source_id===doc.id),links=eagleDocLinks(doc.id,doc.mime_type);
      const card=node("div","packing-admin-row"),info=node("div","eagle-resource-info"),actions=node("div","packing-actions");
      info.append(node("strong","",doc.title),node("p","small",typeLabel(doc.mime_type)+" · "+(old?"Published":"Not published")),externalLink(links.original,"Review Original"));
      const b=button(old?"Sync":"Import",()=>void publish(doc,old));b.dataset.sync="true";actions.append(b);card.append(info,actions);list.append(card);
    }
    if(!rows.length)published.append(node("p","small","No documents published yet."));
    for(const row of sorted(rows)){
      const card=node("div","packing-admin-row"),info=node("div","eagle-resource-info"),name=node("div","eagle-resource-name"),actions=node("div","packing-actions");
      name.append(node("strong","",displayName(row)),pencil(row));info.append(name);
      if(row.display_title)info.append(node("p","small","Drive name: "+row.title));
      info.append(node("p","small",typeLabel(row.mime_type)+" · Synced "+new Date(row.refreshed_at).toLocaleString()),externalLink(eagleDocLinks(row.source_id,row.mime_type).original,"View Original"));
      if(scanned&&!candidates.some(d=>d.id===row.source_id))info.append(node("p","small eagle-resource-warning","No longer listed in the configured folder. Review or remove this entry."));
      actions.append(button("Remove",()=>void remove(row),"danger"));card.append(info,actions);published.append(card);
    }
    controls();
  }
  function closeAdmin(){
    adminSeq++;rows=[];candidates=[];source=null;baseline="";ready=false;busy=false;scanned=false;
    el("eagle-resources-folder-url").value="";el("eagle-resources-candidates").replaceChildren();el("eagle-resources-published").replaceChildren();message("eagle-resources-admin-status","");controls();
  }
  function reset(){closeReader();closeAdmin();}
  function canLeave(id){
    if(!adminVisible())return true;
    if(busy){message("eagle-resources-admin-status","Wait for the current operation to finish.");return false;}
    if(id==="eagle-resources-admin-panel")return true;
    return !dirty()||window.confirm("Discard unsaved Trail to Eagle folder changes?");
  }
  function operation(){
    const u=getAdminUnit(),g=getGeneration(),seq=adminSeq;
    return {u,valid:()=>!!u&&u===getAdminUnit()&&g===getGeneration()&&seq===adminSeq&&adminVisible()};
  }
  async function openAdmin(force=false){
    if(!getAdminUnit()||busy||(!force&&dirty()))return;
    closeAdmin();const u=getAdminUnit(),g=getGeneration(),seq=++adminSeq,valid=()=>u===getAdminUnit()&&g===getGeneration()&&seq===adminSeq&&adminVisible();
    busy=true;controls();message("eagle-resources-admin-status","Loading Trail to Eagle management…");
    try{
      const [config,items]=await Promise.all([
        client.from("toolbox_eagle_resource_source").select("folder_id,resource_key").eq("unit_id",u).maybeSingle(),
        client.from("toolbox_eagle_resources").select(fields).eq("unit_id",u).limit(100)
      ]);
      if(!valid())return;
      if(config.error||items.error||!Array.isArray(items.data)||!items.data.every(validRow))throw Error();
      source=config.data;baseline=folderUrl(source);el("eagle-resources-folder-url").value=baseline;
      rows=items.data;ready=true;renderAdmin();message("eagle-resources-admin-status","");
    }catch{if(valid())message("eagle-resources-admin-status","Trail to Eagle storage is unavailable. Check the database deployment.",true)}
    finally{if(valid()){busy=false;controls()}}
  }
  async function scan(){
    if(!source||!ready||busy||dirty())return;
    const {u,valid}=operation();if(!valid())return;
    busy=true;candidates=[];scanned=false;renderAdmin();message("eagle-resources-admin-status","Reading the Google Drive folder…");
    try{
      const {data,error}=await client.functions.invoke("eagle-resources-refresh",{body:{unit_id:u,action:"list"}});
      if(!valid())return;if(error||!Array.isArray(data?.documents))throw Error();
      candidates=data.documents.filter(d=>d&&typeof d.title==="string"&&eagleDocLinks(d.id,d.mime_type)&&typeof d.drive_version==="string"&&/^\d{1,30}$/.test(d.drive_version)).sort((a,b)=>a.title.localeCompare(b.title));
      scanned=true;renderAdmin();message("eagle-resources-admin-status",candidates.length+" document(s) found. Subfolders and unsupported files are excluded. Review each document before publishing.");
    }catch{if(valid())message("eagle-resources-admin-status","Unable to list Drive documents. Verify folder access for the read-only service account and deployment.",true)}
    finally{if(valid()){busy=false;controls()}}
  }
  async function publish(doc,old){
    if(!source||!ready||busy||dirty())return;
    if(!window.confirm("Publish or sync "+doc.title+" for authorized troop members? Confirm it is a general Eagle resource, not a completed application, confidential recommendation, or other private record. Only the title and link will be published; Google permissions remain unchanged."))return;
    const {u,valid}=operation();if(!valid())return;
    busy=true;controls();message("eagle-resources-admin-status","Syncing "+doc.title+"…");
    try{
      const {data,error}=await client.functions.invoke("eagle-resources-refresh",{body:{unit_id:u,action:"import",source_id:doc.id,expected_drive_version:doc.drive_version,expected_version:old?.version||0}});
      if(!valid())return;if(error||!validRow(data?.row)||data.row.source_id!==doc.id)throw Error();
      rows=rows.filter(r=>r.id!==data.row.id);rows.push(data.row);renderAdmin();message("eagle-resources-admin-status","Document published or synced.");
    }catch{if(valid())message("eagle-resources-admin-status","Unable to sync. Find Drive Documents again if the file changed or moved, or refresh management before retrying. The previous entry is retained.",true)}
    finally{if(valid()){busy=false;controls()}}
  }
  async function rename(row){
    if(!ready||busy)return;
    const input=window.prompt("Edit the name shown in Basecamp. The original Drive filename will not change. Leave blank to restore the Drive name.\n\nDrive name: "+row.title,displayName(row));
    if(input===null)return;
    const title=input.trim();
    if([...title].length>240||/[\u0000-\u001f\u007f-\u009f]/.test(title)){message("eagle-resources-admin-status","Enter a name of up to 240 characters without control characters.",true);return;}
    const {u,valid}=operation();if(!valid())return;
    busy=true;controls();message("eagle-resources-admin-status","Saving display name…");
    try{
      const {data,error}=await client.rpc("rename_toolbox_eagle_resource",{p_unit_id:u,p_id:row.id,p_expected_version:row.version,p_display_title:title||null});
      if(!valid())return;if(error||!validRow(data)||data.id!==row.id||data.source_id!==row.source_id)throw Error();
      rows=rows.map(r=>r.id===row.id?data:r);renderAdmin();message("eagle-resources-admin-status","Display name saved.");
    }catch{if(valid())message("eagle-resources-admin-status","Unable to save the name. Refresh before retrying.",true)}
    finally{if(valid()){busy=false;controls()}}
  }
  async function remove(row){
    if(!ready||busy||!window.confirm("Remove "+displayName(row)+" from Basecamp? The original Drive document will not be deleted."))return;
    const {u,valid}=operation();if(!valid())return;
    busy=true;controls();message("eagle-resources-admin-status","Removing document…");
    try{
      const {data,error}=await client.rpc("remove_toolbox_eagle_resource",{p_unit_id:u,p_id:row.id,p_expected_version:row.version});
      if(!valid())return;if(error||data!==true)throw Error();
      rows=rows.filter(r=>r.id!==row.id);renderAdmin();message("eagle-resources-admin-status","Document removed from Basecamp.");
    }catch{if(valid())message("eagle-resources-admin-status","Unable to remove. Refresh before retrying.",true)}
    finally{if(valid()){busy=false;controls()}}
  }
  el("eagle-resources-folder-url").addEventListener("input",controls);
  el("eagle-resources-source-form").addEventListener("submit",async event=>{
    event.preventDefault();if(!ready||busy||!dirty())return;
    const config=parseEagleFolder(el("eagle-resources-folder-url").value.trim());if(!config)return;
    if(!window.confirm("Use this Drive folder for approved Eagle resources? Ensure completed applications and confidential files are not accessible through the service account. Basecamp never follows subfolders."))return;
    const {u,valid}=operation();if(!valid())return;
    busy=true;controls();message("eagle-resources-admin-status","Saving folder…");
    try{
      const {data,error}=await client.rpc("set_toolbox_eagle_resource_source",{p_unit_id:u,p_folder_id:config.folder_id,p_resource_key:config.resource_key});
      if(!valid())return;if(error||data!==true)throw Error();
      source=config;baseline=folderUrl(source);el("eagle-resources-folder-url").value=baseline;candidates=[];scanned=false;renderAdmin();message("eagle-resources-admin-status","Folder saved. Use Find Drive Documents.");
    }catch{if(valid())message("eagle-resources-admin-status","Unable to save folder. Remove published Drive resources before changing folders, or refresh and retry.",true)}
    finally{if(valid()){busy=false;controls()}}
  });
  el("eagle-resources-scan").addEventListener("click",()=>void scan());
  el("eagle-resources-admin-refresh").addEventListener("click",()=>{if(!busy&&(!dirty()||window.confirm("Discard unsaved folder changes?")))void openAdmin(true);});
  el("eagle-resources-refresh").addEventListener("click",()=>void open());
  return {open,openAdmin,closeReader,closeAdmin,reset,canLeave};
};
