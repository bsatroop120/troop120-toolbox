"use strict";
window.createBasecampParentHandbook=function({client,el,message,getUnit,getAdminUnit,getGeneration}){
  function policySource(value){
  if(typeof value!=="string"||value.length>2048||/[\s\u0000-\u001f\u007f\\]/.test(value))return null;
  const m=value.match(/^https:\/\/docs\.google\.com\/document\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{10,200})(?:\/(?:edit|view|preview))?\/?(?:\?([^#]*))?(?:#.*)?$/);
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
  const base="https://docs.google.com/document/d/"+m[1];
  return base+"/edit"+(key?"?resourcekey="+key:"");
}
  function splitPolicy(text){
 const normalize=s=>s.trim().replace(/\s+/g," ").replace(/:$/,"").toLowerCase();
 const main=new Set(["introduction:","general purpose:","troop policies & procedures:","troop meetings","registration, dues and finances","handbook and uniform:","advancement","advancement records","campouts","as a parent, your minimum involvement in the troop is as follows:","troop website","communications","bsa medical","pictures from activities","troop 120 fundraisers"].map(normalize));
 const sub=new Set(["what is band.us?","getting started with band.us:","troop:","direct council support:","communicating with parents and age restriction on use:","scout meetings:","camping trips, day trips and events, etc.:","exceptions:","general restrictions:","t-120 uniform exchange:","what the troop provides","what your scout needs","backpacking packs","don't buy everything at once","where to buy gear","need help?","questions typically asked and skills to be demonstrated in a board of review:","court-of-honor, boards of review, scout sunday, summer camp:","travel to troop outings and public service projects:","troop meetings general wear:","service projects not in public view (trail or eagle projects):","notes:","managing the food buying task is very important.","plan the menu with your patrol.","what to do at the store.","buying food for the patrol is supposed to be a break-even proposition.","“assist” in the patrol food buying “adventure”","parents can act as a resource for decisions about quantity and perhaps quality."].map(normalize));
 const sections=[];let current={heading:"Introduction",level:1,lines:[]};
 for(const raw of text.replace(/\r\n?/g,"\n").replace(/\u000b/g,"\n").split("\n")){
   const line=raw.trim(),key=normalize(line);
   if(!line)continue;
   if(main.has(key)||sub.has(key)){
     if(current.lines.length||current.heading!=="Introduction")sections.push(current);
     current={heading:line,level:main.has(key)?1:2,lines:[]};
   }else current.lines.push(raw);
 }
 if(current.lines.length||current.heading!=="Introduction")sections.push(current);
 return sections;
}
  function matchingPolicySections(sections,query){
 return sections.filter(s=>!query||[s.heading,...s.lines].join("\n").toLowerCase().includes(query.toLowerCase()));
}
  function highlightedText(node,text,query){
    if(!query){node.append(document.createTextNode(text));return;}
    const needle=query.toLowerCase(),hay=text.toLowerCase();let from=0,i;
    while((i=hay.indexOf(needle,from))!==-1){
      node.append(document.createTextNode(text.slice(from,i)));
      const mark=document.createElement("mark");mark.textContent=text.slice(i,i+needle.length);node.append(mark);from=i+needle.length;
    }
    node.append(document.createTextNode(text.slice(from)));
  }
  let snapshot=null,seq=0,busy=false,admin=false,ready=false;
  const visible=()=>!el("parent-handbook-panel").hidden;
  const canSync=()=>admin&&!!getAdminUnit()&&getAdminUnit()===getUnit()&&visible();
  function controls(){
    const allowed=canSync();
    el("handbook-refresh").hidden=!allowed;
    el("handbook-source-settings").hidden=!allowed;
    el("handbook-refresh").disabled=!allowed||busy||!ready||!policySource(el("handbook-source-url").value.trim());
    el("handbook-source-url").disabled=busy||!ready;
  }
  function close(){
    seq++;snapshot=null;admin=false;ready=false;busy=false;
    el("handbook-reader").hidden=true;el("handbook-search").value="";el("handbook-version").textContent="";
    el("handbook-toc").replaceChildren();el("handbook-content").replaceChildren();el("handbook-count").textContent="";
    el("handbook-source-url").value="";el("handbook-source-settings").open=false;
    message("handbook-status","");controls();
  }
  function render(){
    const toc=el("handbook-toc"),content=el("handbook-content");toc.replaceChildren();content.replaceChildren();
    if(!snapshot)return;
    const query=el("handbook-search").value.trim().toLowerCase(),sections=matchingPolicySections(splitPolicy(snapshot.body_text),query);
    el("handbook-count").textContent=query?sections.length+" matching section"+(sections.length===1?"":"s"):"";
    for(const [index,s] of sections.entries()){
      const section=document.createElement("section"),heading=document.createElement(s.level===2?"h4":"h3");
      section.id="handbook-section-"+index;highlightedText(heading,s.heading,query);section.append(heading);
      const button=document.createElement("button");button.type="button";button.className="secondary";
      if(s.level===2)button.classList.add("handbook-subsection");button.textContent=s.heading;
      button.addEventListener("click",()=>section.scrollIntoView({block:"start",behavior:"smooth"}));toc.append(button);
      for(const line of s.lines){
        const p=document.createElement(/^\s*[^:]{2,70}:\s*$/.test(line)?"h4":"p");highlightedText(p,line,query);section.append(p);
      }
      content.append(section);
    }
    if(!sections.length){const p=document.createElement("p");p.textContent="No matching sections. Try a shorter keyword.";content.append(p);}
  }
  async function open(adminMode=false,draft=null){
    close();admin=adminMode&&!!getAdminUnit();controls();
    const unit=getUnit(),ticket=getGeneration(),call=++seq;
    const valid=()=>ticket===getGeneration()&&unit===getUnit()&&call===seq&&visible();
    if(!unit||!valid())return;
    message("handbook-status","Loading parent and scout handbook…");
    try{
      const {data,error}=await client.from("toolbox_parent_handbook").select("source_url,title,body_text,source_modified_at,refreshed_at").eq("unit_id",unit).maybeSingle();
      if(!valid())return;if(error)throw Error();
      snapshot=data;ready=true;
      if(canSync()){
        let source=policySource(draft?.url)||policySource(data?.source_url);
        if(!source){
          // Reuse an existing saved policy resource if its native Docs link is unambiguous.
          const old=await client.from("toolbox_resources").select("url").eq("unit_id",unit).eq("category","new-scouts-parents").limit(200);
          if(!valid())return;
          const candidates=[...new Set((old.error?[]:old.data||[]).map(r=>policySource(r.url)).filter(Boolean))];
          if(candidates.length===1)source=candidates[0];
        }
        el("handbook-source-url").value=source||"";
        el("handbook-source-settings").open=!!draft||!source;
      }
      el("handbook-reader").hidden=!data;
      if(!data){message("handbook-status",canSync()?"No handbook imported yet. Confirm the Google Docs source and select Sync Handbook from Google Drive.":"The parent and scout handbook has not been imported yet.");return;}
      el("handbook-version").textContent="Source modified "+new Date(data.source_modified_at).toLocaleString()+" • Imported "+new Date(data.refreshed_at).toLocaleString();
      message("handbook-status","");render();
    }catch{if(valid()){ready=false;message("handbook-status","Handbook storage is unavailable. Check deployment or reopen this page.",true);}}
    finally{if(valid())controls();}
  }
  el("handbook-search").addEventListener("input",render);
  el("handbook-source-url").addEventListener("input",controls);
  el("handbook-refresh").addEventListener("click",async()=>{
    if(!canSync()||busy||!ready)return;
    const source=policySource(el("handbook-source-url").value.trim());
    if(!source){message("handbook-status","Enter a valid Google Docs URL.",true);return;}
    if(!snapshot||source!==snapshot.source_url){
      if(!window.confirm("Import this parent and scout handbook as a read-only copy available to authorized troop members? Confirm this is the approved troop handbook, not a private record."))return;
    }
    const unit=getUnit(),ticket=getGeneration(),call=seq;
    const valid=()=>ticket===getGeneration()&&unit===getUnit()&&call===seq&&visible()&&canSync();
    busy=true;controls();message("handbook-status","Syncing handbook from Google Drive…");
    try{
      const {data,error}=await client.functions.invoke("parent-handbook-refresh",{body:{unit_id:unit,source_url:source,expected_refreshed_at:snapshot?.refreshed_at??null}});
      if(!valid())return;
      if(error){
        const response=error.context;
        let detail="";
        if(response&&typeof response.status==="number"){
          try{
            const payload=await response.clone().json();
            if(typeof payload?.error==="string"&&payload.error.length<=250)detail=payload.error;
          }catch{}
          if(!detail)detail="Handbook service returned HTTP "+response.status+".";
        }else{
          detail="Could not reach the handbook service. Check your connection or sign in again.";
        }
        throw Error(detail);
      }
      if(!data?.refreshed_at)throw Error("The handbook service did not confirm the import.");
      await open(true);
      if(ticket===getGeneration()&&unit===getUnit()&&canSync()&&snapshot?.source_url===source)message("handbook-status","Handbook synced from Google Drive.");
    }catch(error){
      if(valid()){
        const detail=error instanceof Error&&error.message?error.message:"Unexpected sync failure.";
        message("handbook-status","Unable to sync handbook: "+detail+" Any previously imported copy is retained.",true);
      }
    }
    finally{if(valid()){busy=false;controls();}}
  });
  return {open,close,reset:close};
};
