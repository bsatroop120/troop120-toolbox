"use strict";
window.createBasecampPacking=function({client,el,message,getUnit,getAdminUnit,getGeneration}){
  const categories=new Map([["backpacking","Backpacking"],["truck-camping","Truck Camping"],["day-hikes","Day Hikes"],["summer-camp","Summer Camp"],["uss-yorktown","USS Yorktown"],["chuck-box","Chuck Box"]]);
  const idPattern=/^[A-Za-z0-9_-]{10,200}$/;
  const node=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e};
  const button=(label,fn,cls="secondary")=>{const b=node("button",cls,label);b.type="button";b.addEventListener("click",fn);return b};
  function displayName(row){return row.display_title||row.title}
  function compareNames(a,b){return displayName(a).localeCompare(displayName(b))||String(a.id).localeCompare(String(b.id))}
  function sortAdminRows(data){return data.sort((a,b)=>a.category.localeCompare(b.category)||compareNames(a,b))}
  let active=null,selected=null,readerSeq=0,adminSeq=0,rows=[],candidates=[],source=null,ready=false,busy=false,sourceBaseline="",renameAvailable=false;
  const categoryDrafts=new Map();
  function updateCategoryDraft(drafts,row,category,categories){
    if(!categories.has(category)||category===row.category)drafts.delete(row.id);
    else drafts.set(row.id,category);
  }
  const adminVisible=()=>!el("packing-admin-panel").hidden;
  const dirty=()=>ready&&el("packing-folder-url").value.trim()!==sourceBaseline;
  const original=id=>{
    const a=node("a","packing-original","View Original");
    a.href="https://docs.google.com/document/d/"+encodeURIComponent(id)+"/preview";
    a.target="_blank";a.rel="noopener noreferrer";a.title="Open Google Docs read-only preview in a new tab";return a;
  };
  function packingBullet(line){return line.match(/^([ \t]*)(?:[*-][ \t]+|[•▪◦‣☐][ \t]*|\[ \][ \t]+)(.*\S.*)$/u)}
  function packingHeading(line,nextLine){
    const t=line.trim();
    if(!t||packingBullet(line)||/^(?:\d+[.)]\s|\[[xX]\]\s|[☑✓✔])/.test(t))return false;
    if(/^#{1,6}\s+\S/.test(t))return true;
    if(t.length>90||t.split(/\s+/).length>13||/[.!?;]$/.test(t))return false;
    if(/^(?:note|tip|remember|warning|important|optional|example)\s*:\s*\S/i.test(t))return false;
    if(/^[^\d]*:\s*$/.test(t))return true;
    if(/[A-Z]/.test(t)&&!/[a-z]/.test(t)&&/^[A-Z][A-Z0-9 &/(),'\u2019:-]*$/.test(t)&&t.split(/\s+/).length>1)return true;
    if(!nextLine||!packingBullet(nextLine)||/^\d/.test(t)||/^[ \t]/.test(line))return false;
    return true;
  }
  function renderPackingBody(bodyText,node){
    const body=node("div","packing-body");
    const lines=String(bodyText??"").split(/\r\n?|\n/);
    let list=null,paragraph=null,section=null;
    const newSection=()=>{section=node("section","packing-section");body.append(section)};
    const ensureSection=()=>{if(!section)newSection()};
    for(let i=0;i<lines.length;i++){
      const line=lines[i];
      if(!line.trim()){list=null;paragraph=null;continue}
      const match=packingBullet(line);
      if(match){
        paragraph=null;
        if(!list){ensureSection();list=node("ul","packing-checklist");list.setAttribute("role","list");section.append(list)}
        const item=node("li","",match[2].trim());
        const indent=match[1].replace(/\t/g,"    ").length;
        if(indent)item.style.marginInlineStart=Math.min(indent*.35,3)+"em";
        list.append(item);
      }else{
        list=null;
        let k=i+1;
        while(k<lines.length&&!lines[k].trim())k++;
        if(packingHeading(line,lines[k])){
          paragraph=null;newSection();
          section.append(node("h4","packing-section-heading",line.trim().replace(/^#{1,6}\s+/,"")));
        }else{
          if(!paragraph){ensureSection();paragraph=node("p","packing-text",line);section.append(paragraph)}
          else paragraph.textContent+="\n"+line;
        }
      }
    }
    return body;
  }
  function planPackingColumns(heights,firstLimit,nextLimit,gap){
    const pages=[];
    const empty=()=>({columns:[[],[]],wide:false});
    let page=empty(),column=0,used=0;
    const limit=()=>pages.length===0?firstLimit:nextLimit;
    const finish=()=>{
      if(page.columns.some(items=>items.length))pages.push(page);
      page=empty();column=0;used=0;
    };
    heights.forEach((height,index)=>{
      if(height>limit()){
        finish();
        // A section taller than a printable column stays whole in a dedicated wide block.
        if(height>limit()){
          pages.push({columns:[[index],[]],wide:true});
          return;
        }
      }
      if(page.columns[column].length&&used+gap+height>limit()){
        if(column===0){column=1;used=0}else finish();
      }
      page.columns[column].push(index);
      used+=(used?gap:0)+height;
    });
    finish();
    return pages;
  }
  function layoutPackingSections(body,sections,firstLimit,nextLimit,twoColumns=true){
    const makePage=(wide=false)=>{
      const page=node("div","packing-page"+(wide?" packing-page-wide":""));
      const left=node("div","packing-column"),right=wide?null:node("div","packing-column");
      page.append(left);if(right)page.append(right);
      return {page,left,right};
    };
    if(!sections.length){body.replaceChildren();return []}
    if(!twoColumns){
      const {page,left}=makePage(true);left.append(...sections);body.replaceChildren(page);
      return [{columns:[sections.map((_,i)=>i),[]],wide:true}];
    }
    // Measure the intact blocks at the real column width, not estimated line counts.
    const measure=makePage();
    body.replaceChildren(measure.page);measure.left.append(...sections);
    const heights=sections.map(section=>section.getBoundingClientRect().height);
    const gap=parseFloat(getComputedStyle(measure.left).rowGap)||0;
    const pages=planPackingColumns(heights,firstLimit,nextLimit,gap);
    const rendered=pages.map(entry=>{
      const {page,left,right}=makePage(entry.wide);
      left.append(...entry.columns[0].map(i=>sections[i]));
      if(right)right.append(...entry.columns[1].map(i=>sections[i]));
      return page;
    });
    body.replaceChildren(...rendered);
    return pages;
  }
  let readerLayoutObserver=null,readerPdfUrl=null;
  function stopReaderLayout(){
    if(readerLayoutObserver)readerLayoutObserver.disconnect();
    readerLayoutObserver=null;
    if(readerPdfUrl){URL.revokeObjectURL(readerPdfUrl);readerPdfUrl=null}
  }
  function startReaderLayout(body){
    const sections=[...body.children];
    let lastWidth=0;
    const redraw=()=>{
      const width=body.clientWidth;
      if(!body.isConnected||!width||width===lastWidth)return;
      lastWidth=width;
      layoutPackingSections(body,sections,9*96,9*96,width>=440);
    };
    redraw();
    if(typeof ResizeObserver==="function"){
      readerLayoutObserver=new ResizeObserver(redraw);readerLayoutObserver.observe(body);
    }
  }
  function printRow(row){
    if(!idPattern.test(row.source_id)||!categories.has(row.category))return;
    const target=el("packing-print"),body=renderPackingBody(row.body_text,node),sections=[...body.children];
    target.replaceChildren(node("h1","","Troop 120 Basecamp"),node("h2","",displayName(row)),node("p","",categories.get(row.category)),body);
    const densities=["","packing-print-tight","packing-print-extra-tight"];
    const setDensity=cls=>{
      target.classList.remove("packing-print-tight","packing-print-extra-tight");
      if(cls)target.classList.add(cls);
    };
    target.classList.add("packing-print-measure");
    try{
      const pageHeight=9.8*96;
      const firstLimit=Math.max(100,pageHeight-(body.getBoundingClientRect().top-target.getBoundingClientRect().top));
      let chosen="",bestScore=Infinity;
      for(const density of densities){
        setDensity(density);
        const pages=layoutPackingSections(body,sections,firstLimit,pageHeight,true);
        const wide=pages.filter(page=>page.wide).length;
        // Prefer fewer sheets, then regular two-column blocks, then larger type.
        const score=pages.length*10000+wide;
        if(score<bestScore){bestScore=score;chosen=density}
        if(pages.length<=1&&!wide)break;
      }
      setDensity(chosen);
      layoutPackingSections(body,sections,firstLimit,pageHeight,true);
      target.classList.remove("packing-print-measure");
      document.body.classList.add("packing-print-mode");
      window.print();
    }finally{
      document.body.classList.remove("packing-print-mode");
      target.classList.remove("packing-print-measure","packing-print-tight","packing-print-extra-tight");
      target.replaceChildren();
    }
  }
  function packingPdfBlob(value){
    if(typeof value!=="string"||value.length>2796204||!value.startsWith("JVBERi0"))return null;
    try{
      const decoded=atob(value);
      if(decoded.length<5||decoded.length>2097152||decoded.slice(0,5)!=="%PDF-")return null;
      return new Blob([Uint8Array.from(decoded,c=>c.charCodeAt(0))],{type:"application/pdf"});
    }catch{return null}
  }
  async function loadOriginalLayout(row,card,body,printButton,notice){
    const u=getUnit(),g=getGeneration(),seq=readerSeq;
    const valid=()=>card.isConnected&&selected===row.id&&seq===readerSeq&&u===getUnit()&&g===getGeneration()&&!el("packing-panel").hidden;
    try{
      const {data,error}=await client.rpc("get_toolbox_packing_pdf",{p_unit_id:u,p_id:row.id,p_refreshed_at:row.refreshed_at});
      if(!valid())return;
      if(error||!data){
        notice.textContent="Original layout not synced yet. Showing the text copy.";
        return;
      }
      const pdf=packingPdfBlob(data);if(!pdf)throw Error();
      if(readerPdfUrl)URL.revokeObjectURL(readerPdfUrl);
      readerPdfUrl=URL.createObjectURL(pdf);
      const link=node("a","packing-pdf-print","Print List");
      link.href=readerPdfUrl;link.target="_blank";link.rel="noopener noreferrer";
      link.title="Open the original PDF and use the PDF viewer's Print command";
      printButton.replaceWith(link);
      notice.textContent="Original Google Docs layout. Print List opens the original pages for printing.";
      if(navigator.pdfViewerEnabled===false){
        notice.textContent="Open Print List to view or print the original document. Text copy shown below.";
        return;
      }
      if(readerLayoutObserver)readerLayoutObserver.disconnect();
      readerLayoutObserver=null;
      const frame=node("iframe","packing-pdf-frame");
      frame.title=displayName(row)+" — original document layout";
      frame.referrerPolicy="no-referrer";
      frame.src=readerPdfUrl+"#view=FitH";
      const text=node("details","packing-text-alternative");
      text.append(node("summary","","Text-only copy"),node("pre","",row.body_text));
      body.replaceWith(frame,text);
    }catch{
      if(valid())notice.textContent="Original layout unavailable. Showing the text copy.";
    }finally{if(valid())printButton.disabled=false}
  }
  function clearReaderNav(){
    el("packing-list-navigation").hidden=true;
    el("packing-list-links").replaceChildren();
    el("packing-list-navigation-title").textContent="Lists";
  }
  function closeReader(){
    stopReaderLayout();readerSeq++;active=null;selected=null;clearReaderNav();
    el("packing-documents").replaceChildren();
  }
  function renderDocument(row){
    selected=row.id;stopReaderLayout();
    const root=el("packing-documents");root.replaceChildren();
    const card=node("article","packing-document"),header=node("div","packing-document-header"),info=node("div","packing-document-info");
    const stamp=node("p","small","Source updated "+new Date(row.source_modified_at).toLocaleDateString()+" · Synced "+new Date(row.refreshed_at).toLocaleDateString());
    const actions=node("div","packing-actions"),printButton=button("Print List",()=>printRow(row));
    printButton.disabled=true;actions.append(printButton,original(row.source_id));
    info.append(node("h3","",displayName(row)),stamp);header.append(info,actions);
    const body=renderPackingBody(row.body_text,node);
    const notice=node("p","small packing-layout-notice","Loading original document layout…");
    notice.setAttribute("role","status");card.append(header,notice,body);root.append(card);startReaderLayout(body);
    void loadOriginalLayout(row,card,body,printButton,notice);
    for(const b of el("packing-list-links").querySelectorAll("button")){
      if(b.dataset.listId===selected)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current");
    }
  }
  function renderReader(data){
    stopReaderLayout();const root=el("packing-documents");root.replaceChildren();clearReaderNav();
    if(!data.length){selected=null;root.append(node("p","small","No packing lists have been published for this activity yet."));return}
    data=[...data].sort(compareNames);
    const row=data.find(item=>item.id===selected)||data[0];
    if(data.length>1){
      const nav=el("packing-list-links"),seq=readerSeq,category=active;
      el("packing-list-navigation-title").textContent=categories.get(category)+" Lists";
      for(const item of data){
        const b=button(displayName(item),()=>{
          if(seq===readerSeq&&category===active&&!el("packing-panel").hidden)renderDocument(item);
        },"");
        b.dataset.listId=item.id;nav.append(b);
      }
      el("packing-list-navigation").hidden=false;
    }
    renderDocument(row);
  }
  async function readLists(u,category=null){
    const columns=category===null?"id,source_id,category,title,source_modified_at,refreshed_at,version":"id,source_id,category,title,body_text,source_modified_at,refreshed_at";
    const query=withName=>{
      let q=client.from("toolbox_packing_lists").select(columns+(withName?",display_title":"")).eq("unit_id",u);
      if(category!==null)q=q.eq("category",category);else q=q.order("category");
      return q.order("title").order("id").limit(100);
    };
    const result=await query(true);
    if(["42703","PGRST204"].includes(result.error?.code)){
      const legacy=await query(false);
      return {...legacy,renameAvailable:false};
    }
    return {...result,renameAvailable:!result.error};
  }
  async function open(category){
    if(!categories.has(category)||!getUnit())return;
    if(active!==category)selected=null;
    active=category;stopReaderLayout();clearReaderNav();
    const u=getUnit(),g=getGeneration(),seq=++readerSeq,valid=()=>u===getUnit()&&g===getGeneration()&&seq===readerSeq&&active===category&&!el("packing-panel").hidden;
    el("packing-title").textContent=categories.get(category);el("packing-documents").replaceChildren();el("packing-refresh").disabled=true;
    message("packing-status","Loading packing lists…");
    try{
      const {data,error}=await readLists(u,category);
      if(!valid())return;if(error||!Array.isArray(data))throw Error();
      renderReader(data);message("packing-status","");
    }catch{if(valid())message("packing-status","Packing lists are unavailable. Contact a troop administrator.",true)}
    finally{if(valid())el("packing-refresh").disabled=false}
  }
  function folderUrl(record){
    if(!record)return "";
    return "https://drive.google.com/drive/folders/"+record.folder_id+(record.resource_key?"?resourcekey="+encodeURIComponent(record.resource_key):"");
  }
  function parseFolder(value){
    try{
      const u=new URL(value),m=u.pathname.match(/^\/drive\/(?:u\/\d+\/)?folders\/([A-Za-z0-9_-]{10,200})\/?$/);
      const key=u.searchParams.get("resourcekey");
      if(u.origin!=="https://drive.google.com"||u.username||u.password||!m||key&&!/^[A-Za-z0-9_-]{1,200}$/.test(key))return null;
      return {folder_id:m[1],resource_key:key||null};
    }catch{return null}
  }
  function guess(title){
    if(/chuck\s*box/i.test(title))return "chuck-box";
    if(/yorktown/i.test(title))return "uss-yorktown";
    if(/summer\s*camp/i.test(title))return "summer-camp";
    if(/truck\s*camp/i.test(title))return "truck-camping";
    if(/day\s*hik/i.test(title))return "day-hikes";
    if(/backpack/i.test(title))return "backpacking";
    return "";
  }
  function sync(){
    el("packing-folder-url").disabled=busy||!ready;
    el("packing-source-save").disabled=busy||!ready||!dirty();
    el("packing-scan").disabled=busy||!ready||!source||dirty();
    el("packing-admin-refresh").disabled=busy;
    el("packing-sync-published").disabled=busy||!ready||!source||dirty()||!rows.length||categoryDrafts.size>0;
    for(const root of ["packing-candidates","packing-published"])for(const e of el(root).querySelectorAll("button,select")){
      const edit=e.classList.contains("packing-rename-button")||e.classList.contains("packing-category-select")||e.classList.contains("packing-category-save");
      e.disabled=busy||!ready||edit&&!renameAvailable||e.classList.contains("packing-category-save")&&!categoryDrafts.has(e.dataset.listId);
    }
  }
  function pencilButton(row){
    const b=button("",()=>void renameRow(row),"secondary packing-rename-button");
    b.setAttribute("aria-label","Edit packing list name: "+displayName(row));
    b.title=renameAvailable?"Edit packing list name":"Name editing is unavailable until the database update finishes";
    const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
    svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("width","16");svg.setAttribute("height","16");
    svg.setAttribute("fill","none");svg.setAttribute("stroke","currentColor");svg.setAttribute("stroke-width","1.8");
    svg.setAttribute("stroke-linecap","round");svg.setAttribute("stroke-linejoin","round");svg.setAttribute("aria-hidden","true");
    const path=document.createElementNS("http://www.w3.org/2000/svg","path");
    path.setAttribute("d","M12 20H4v-4L16.5 3.5a2.83 2.83 0 0 1 4 4L8 20H4M15 5l4 4");
    svg.append(path);b.append(svg);return b;
  }
  function categoryControl(row){
    const group=node("div","packing-category-control"),select=node("select","packing-category-select");
    select.setAttribute("aria-label","Category for "+displayName(row));
    select.append(...[...categories].map(([key,label])=>new Option(label,key)));
    const draft=categoryDrafts.get(row.id);
    if(draft===row.category||!categories.has(draft))categoryDrafts.delete(row.id);
    select.value=categoryDrafts.get(row.id)||row.category;
    const save=button("",()=>void moveRow(row,select.value),"secondary packing-category-save");
    save.dataset.listId=row.id;
    save.setAttribute("aria-label","Save category for "+displayName(row));
    save.title="Save category";
    const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
    svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("width","18");svg.setAttribute("height","18");
    svg.setAttribute("fill","none");svg.setAttribute("stroke","currentColor");svg.setAttribute("stroke-width","1.8");
    svg.setAttribute("stroke-linecap","round");svg.setAttribute("stroke-linejoin","round");svg.setAttribute("aria-hidden","true");
    const path=document.createElementNS("http://www.w3.org/2000/svg","path");
    path.setAttribute("d","M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h12l4 4v12a2 2 0 0 1-2 2Z M7 3v6h10V3 M7 21v-8h10v8");
    svg.append(path);save.append(svg);
    select.addEventListener("change",()=>{updateCategoryDraft(categoryDrafts,row,select.value,categories);sync()});
    group.append(select,save);return group;
  }
  function renderAdmin(){
    const available=el("packing-candidates"),published=el("packing-published");available.replaceChildren();published.replaceChildren();
    if(!candidates.length)available.append(node("p","small","Use Find Drive Documents to list the Google Docs in the configured folder."));
    for(const doc of candidates){
      const old=rows.find(row=>row.source_id===doc.id);
      const card=node("div","packing-admin-row"),info=node("div"),actions=node("div","packing-actions"),category=node("select");
      info.append(node("strong","",doc.title),node("p","small",old?"Published · "+categories.get(old.category):"Not published"),original(doc.id));
      category.setAttribute("aria-label","Category for "+doc.title);
      category.append(new Option("Choose category",""),...[...categories].map(([k,n])=>new Option(n,k)));
      category.value=old?.category||guess(doc.title);
      actions.append(category,button(old?"Sync / Move":"Import",()=>void importDoc(doc,category.value,old)));
      card.append(info,actions);available.append(card);
    }
    if(!rows.length)published.append(node("p","small","No lists published yet."));
    for(const row of rows){
      const card=node("div","packing-admin-row packing-published-row"),info=node("div","packing-admin-info"),name=node("div","packing-admin-name");
      name.append(node("strong","",displayName(row)),pencilButton(row));info.append(name);
      if(row.display_title)info.append(node("p","small packing-source-name","Google Doc: "+row.title));
      info.append(node("p","small",categories.get(row.category)+" · Synced "+new Date(row.refreshed_at).toLocaleString()),original(row.source_id));
      card.append(info,categoryControl(row),button("Remove",()=>void removeRow(row),"danger packing-remove-button"));published.append(card);
    }
    sync();
  }
  function reset(){
    closeReader();adminSeq++;rows=[];candidates=[];source=null;ready=false;busy=false;sourceBaseline="";renameAvailable=false;categoryDrafts.clear();
    el("packing-documents").replaceChildren();el("packing-candidates").replaceChildren();el("packing-published").replaceChildren();el("packing-folder-url").value="";
    el("packing-title").textContent="Packing Lists";el("packing-refresh").disabled=false;
    el("packing-print").replaceChildren();document.body.classList.remove("packing-print-mode");
    message("packing-status","");message("packing-admin-status","");sync();
  }
  function canLeave(id){
    if(!adminVisible())return true;
    if(busy){message("packing-admin-status","Wait for the packing list operation to finish.");return false}
    if(id==="packing-admin-panel")return true;
    if((dirty()||categoryDrafts.size)&&!window.confirm("Discard unsaved packing list management changes?"))return false;
    el("packing-folder-url").value=sourceBaseline;categoryDrafts.clear();return true;
  }
  async function openAdmin(force=false){
    if(!getAdminUnit()||busy||!force&&(dirty()||categoryDrafts.size))return;
    const u=getAdminUnit(),g=getGeneration(),seq=++adminSeq,valid=()=>u===getAdminUnit()&&g===getGeneration()&&seq===adminSeq&&adminVisible();
    ready=false;busy=true;source=null;rows=[];candidates=[];sourceBaseline="";renameAvailable=false;categoryDrafts.clear();el("packing-folder-url").value="";renderAdmin();
    message("packing-admin-status","Loading packing list management…");
    try{
      const [config,lists]=await Promise.all([
        client.from("toolbox_packing_source").select("folder_id,resource_key").eq("unit_id",u).maybeSingle(),
        readLists(u)]);
      if(!valid())return;if(config.error||lists.error||!Array.isArray(lists.data))throw Error();
      source=config.data;sourceBaseline=folderUrl(source);el("packing-folder-url").value=sourceBaseline;rows=sortAdminRows(lists.data);renameAvailable=lists.renameAvailable;ready=true;renderAdmin();message("packing-admin-status","");
    }catch{if(valid())message("packing-admin-status","Packing list storage is unavailable. Check the database deployment.",true)}
    finally{if(valid()){busy=false;sync()}}
  }
  function operation(){
    const u=getAdminUnit(),g=getGeneration(),seq=adminSeq;
    return {u,valid:()=>u===getAdminUnit()&&g===getGeneration()&&seq===adminSeq&&adminVisible()};
  }
  async function scan(){
    if(!source||!ready||busy||dirty()||!getAdminUnit())return;
    const {u,valid}=operation();busy=true;candidates=[];renderAdmin();message("packing-admin-status","Reading the Google Drive folder…");
    try{
      const {data,error}=await client.functions.invoke("packing-lists-refresh",{body:{unit_id:u,action:"list"}});
      if(!valid())return;
      if(error||!Array.isArray(data?.documents))throw Error();
      candidates=data.documents.filter(doc=>idPattern.test(doc.id)&&typeof doc.title==="string").sort((a,b)=>a.title.localeCompare(b.title));
      renderAdmin();message("packing-admin-status",candidates.length+" Google Docs found."+(data.skipped?" "+data.skipped+" other file(s) skipped.":"")+" Review each document before importing.");
    }catch{if(valid())message("packing-admin-status","Unable to list Drive documents. Verify the packing-lists-refresh function is deployed and the configured folder is shared with the Google service account.",true)}
    finally{if(valid()){busy=false;sync()}}
  }
  async function importDoc(doc,category,old){
    if(busy||!ready||!source||dirty()||!getAdminUnit())return;
    if(!categories.has(category)){message("packing-admin-status","Choose a packing list category.",true);return}
    if(!window.confirm("Publish the current document and original printable layout of "+doc.title+" to authorized troop members? Confirm the complete document, including any images and headers, is approved for troop-wide viewing. Google Drive sharing permissions will not change."))return;
    const {u,valid}=operation();busy=true;sync();message("packing-admin-status","Syncing "+doc.title+"…");
    try{
      const {data,error}=await client.functions.invoke("packing-lists-refresh",{body:{unit_id:u,action:"import_formatted",source_id:doc.id,category,expected_version:old?.version||0}});
      if(!valid())return;if(error||!data?.row?.id||data.row.source_id!==doc.id)throw Error();
      const row=data.row;rows=rows.filter(r=>r.id!==row.id);rows.push(row);sortAdminRows(rows);
      renderAdmin();message("packing-admin-status",data.row.formatted?"Packing list and original layout synced.":"Packing list text synced; original layout is not available.",!data.row.formatted);
    }catch{if(valid())message("packing-admin-status","Unable to sync. Verify the source document is still in the folder and readable, then refresh and retry. The previous published version is retained.",true)}
    finally{if(valid()){busy=false;sync()}}
  }
  async function syncPublished(){
    if(busy||!ready||!source||dirty()||categoryDrafts.size||!rows.length||!getAdminUnit())return;
    if(!window.confirm("Sync all "+rows.length+" published packing lists, including their original printable layouts? Confirm that all complete documents, including images and headers, are approved for troop-wide viewing. Basecamp names and categories will be retained."))return;
    const {u,valid}=operation(),pending=[...rows];busy=true;sync();
    let updated=0,failed=0;
    try{
      for(const old of pending){
        if(!valid())return;
        message("packing-admin-status","Syncing "+(updated+failed+1)+" of "+pending.length+": "+displayName(old)+"…");
        try{
          const {data,error}=await client.functions.invoke("packing-lists-refresh",{body:{unit_id:u,action:"import_formatted",source_id:old.source_id,category:old.category,expected_version:old.version}});
          if(!valid())return;
          if(error||data?.row?.id!==old.id||data.row.source_id!==old.source_id||!data.row.formatted)throw Error();
          rows=sortAdminRows(rows.map(item=>item.id===old.id?data.row:item));updated++;
        }catch{if(!valid())return;failed++}
      }
      renderAdmin();
      message("packing-admin-status",updated+" original layout(s) synced."+(failed?" "+failed+" failed; previous copies retained. Refresh and retry.":""),failed>0);
    }finally{if(valid()){busy=false;sync()}}
  }
  async function renameRow(row){
    if(busy||!ready||!renameAvailable||!getAdminUnit())return;
    const value=window.prompt("Edit the name shown in Basecamp. This does not change the Google Doc. Leave blank to restore the original name.\n\nGoogle Doc: "+row.title,displayName(row));
    if(value===null)return;
    const name=value.trim();
    if([...name].length>240||/[\u0000-\u001f\u007f-\u009f]/.test(name)){
      message("packing-admin-status","Enter a name of up to 240 characters without line breaks or control characters.",true);return;
    }
    const {u,valid}=operation();busy=true;sync();message("packing-admin-status","Saving packing list name…");
    try{
      const {data,error}=await client.rpc("rename_toolbox_packing_list",{p_unit_id:u,p_id:row.id,p_expected_version:row.version,p_display_title:name||null});
      if(!valid())return;
      if(error||data?.id!==row.id||data?.source_id!==row.source_id||!Number.isSafeInteger(data.version))throw Error();
      rows=sortAdminRows(rows.map(item=>item.id===row.id?data:item));renderAdmin();
      message("packing-admin-status","Packing list name saved. The original Google Doc is unchanged.");
    }catch{if(valid())message("packing-admin-status","Unable to save the packing list name. Refresh and retry.",true)}
    finally{if(valid()){busy=false;sync()}}
  }
  async function moveRow(row,category){
    if(busy||!ready||!renameAvailable||!getAdminUnit()||!categories.has(category)||category===row.category)return;
    const {u,valid}=operation();busy=true;sync();message("packing-admin-status","Saving packing list category…");
    try{
      const {data,error}=await client.rpc("move_toolbox_packing_list",{p_unit_id:u,p_id:row.id,p_expected_version:row.version,p_category:category});
      if(!valid())return;
      if(error?.code==="PGRST202"||error?.code==="42883"){
        message("packing-admin-status","Category saving is unavailable until the automated database update finishes.",true);return;
      }
      if(error||data?.id!==row.id||data?.source_id!==row.source_id||data?.category!==category||!Number.isSafeInteger(data.version))throw Error();
      categoryDrafts.delete(row.id);rows=sortAdminRows(rows.map(item=>item.id===row.id?data:item));renderAdmin();
      message("packing-admin-status","Packing list moved to "+categories.get(category)+".");
    }catch{if(valid())message("packing-admin-status","Unable to save the category. Refresh and retry.",true)}
    finally{if(valid()){busy=false;sync()}}
  }
  async function removeRow(row){
    if(busy||!ready||!getAdminUnit()||!window.confirm("Remove "+displayName(row)+" from Basecamp? The original Drive document will not be deleted."))return;
    const {u,valid}=operation();busy=true;sync();message("packing-admin-status","Removing list…");
    try{
      const {data,error}=await client.rpc("remove_toolbox_packing_list",{p_unit_id:u,p_id:row.id,p_expected_version:row.version});
      if(!valid())return;if(error||data!==true)throw Error();categoryDrafts.delete(row.id);rows=rows.filter(r=>r.id!==row.id);renderAdmin();message("packing-admin-status","Packing list removed.");
    }catch{if(valid())message("packing-admin-status","Unable to remove. Refresh and retry.",true)}
    finally{if(valid()){busy=false;sync()}}
  }
  el("packing-folder-url").addEventListener("input",sync);
  el("packing-source-form").addEventListener("submit",async e=>{
    e.preventDefault();if(busy||!ready||!dirty()||!getAdminUnit())return;
    const parsed=parseFolder(el("packing-folder-url").value.trim());
    if(!parsed){message("packing-admin-status","Enter a valid Google Drive folder URL.",true);return}
    const {u,valid}=operation();busy=true;sync();message("packing-admin-status","Saving Drive folder…");
    try{
      const {data,error}=await client.rpc("set_toolbox_packing_source",{p_unit_id:u,p_folder_id:parsed.folder_id,p_resource_key:parsed.resource_key});
      if(!valid())return;if(error||data!==true)throw Error();
      source=parsed;sourceBaseline=folderUrl(source);el("packing-folder-url").value=sourceBaseline;candidates=[];renderAdmin();message("packing-admin-status","Folder saved. Find Drive Documents to continue.");
    }catch{if(valid())message("packing-admin-status","Unable to save folder. Remove published lists before switching to a different folder.",true)}
    finally{if(valid()){busy=false;sync()}}
  });
  el("packing-refresh").addEventListener("click",()=>{if(active)void open(active)});
  el("packing-scan").addEventListener("click",()=>void scan());
  el("packing-sync-published").addEventListener("click",()=>void syncPublished());
  el("packing-admin-refresh").addEventListener("click",()=>{if(!busy&&(!(dirty()||categoryDrafts.size)||window.confirm("Discard unsaved packing list management changes?")))void openAdmin(true)});
  return {reset,closeReader,open,openAdmin,canLeave,hasCategory:key=>categories.has(key)};
};
