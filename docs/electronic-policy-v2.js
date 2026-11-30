"use strict";
window.createBasecampElectronicPolicy=function({client,el,message,getUnit,getAdminUnit,getGeneration}){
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
 const main=new Set(["purpose and philosophy","scope","age guidelines and parent communication","usage guidelines by activity type","enforcement and consequences","special circumstances","parent guidelines","questions and appeals"]);
 const sub=new Set(["regular troop meetings","travel to/from events","camping and outdoor activities","device confiscation","inappropriate content policy","progressive discipline"]);
 const sections=[];let current={heading:"Document",level:1,lines:[]};
 for(const raw of text.replace(/\r\n?/g,"\n").replace(/\u000b/g,"\n").split("\n")){
   const line=raw.trim(),key=line.toLowerCase();
   if(!line)continue;
   if(main.has(key)||sub.has(key)){
     if(current.lines.length||current.heading!=="Document")sections.push(current);
     current={heading:line,level:main.has(key)?1:2,lines:[]};
   }else current.lines.push(raw);
 }
 if(current.lines.length||current.heading!=="Document")sections.push(current);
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
  const visible=()=>!el("electronic-policy-panel").hidden;
  const canSync=()=>admin&&!!getAdminUnit()&&getAdminUnit()===getUnit()&&visible();
  function controls(){
    const allowed=canSync();
    el("policy-refresh").hidden=!allowed;
    el("policy-source-settings").hidden=!allowed;
    el("policy-refresh").disabled=!allowed||busy||!ready||!policySource(el("policy-source-url").value.trim());
    el("policy-source-url").disabled=busy||!ready;
  }
  function close(){
    seq++;snapshot=null;admin=false;ready=false;busy=false;
    el("policy-reader").hidden=true;el("policy-search").value="";el("policy-version").textContent="";
    el("policy-toc").replaceChildren();el("policy-content").replaceChildren();el("policy-count").textContent="";
    el("policy-source-url").value="";el("policy-source-settings").open=false;
    message("policy-status","");controls();
  }
  function render(){
    const toc=el("policy-toc"),content=el("policy-content");toc.replaceChildren();content.replaceChildren();
    if(!snapshot)return;
    const query=el("policy-search").value.trim().toLowerCase(),allSections=splitPolicy(snapshot.body_text),sections=matchingPolicySections(allSections,query);
    const matching=new Set(sections),listedHeadings=new Set();
    let mainHeading=null;
    el("policy-count").textContent=query?sections.length+" matching section"+(sections.length===1?"":"s"):"";
    for(const [index,s] of allSections.entries()){
      if(s.level===1)mainHeading=s.heading==="Document"?null:s.heading;
      if(!matching.has(s))continue;
      const section=document.createElement("section"),heading=document.createElement(s.level===2?"h4":"h3");
      section.id="policy-section-"+index;highlightedText(heading,s.heading,query);section.append(heading);
      // List only primary headings. During search, a main heading links to its first matching section.
      if(mainHeading&&!listedHeadings.has(mainHeading)){
        listedHeadings.add(mainHeading);
        const button=document.createElement("button");button.type="button";button.className="secondary";button.textContent=mainHeading;
        button.addEventListener("click",()=>section.scrollIntoView({block:"start",behavior:"smooth"}));toc.append(button);
      }
      for(const line of s.lines){
        const p=document.createElement(/^\s*[^:]{2,70}:\s*$/.test(line)?"h4":"p");highlightedText(p,line,query);section.append(p);
      }
      content.append(section);
    }
    if(!sections.length){const p=document.createElement("p");p.textContent="No matching sections. Try a shorter keyword.";content.append(p);}
  }
  async function open(adminMode=false){
    close();admin=adminMode&&!!getAdminUnit();controls();
    const unit=getUnit(),ticket=getGeneration(),call=++seq;
    const valid=()=>ticket===getGeneration()&&unit===getUnit()&&call===seq&&visible();
    if(!unit||!valid())return;
    message("policy-status","Loading electronic use policy…");
    try{
      const {data,error}=await client.from("toolbox_electronic_policy").select("source_url,title,body_text,source_modified_at,refreshed_at").eq("unit_id",unit).maybeSingle();
      if(!valid())return;if(error)throw Error();
      snapshot=data;ready=true;
      if(canSync()){
        let source=policySource(data?.source_url);
        if(!source){
          // Reuse an existing saved policy resource if its native Docs link is unambiguous.
          const old=await client.from("toolbox_resources").select("url").eq("unit_id",unit).eq("category","electronic-use-policy").limit(200);
          if(!valid())return;
          const candidates=[...new Set((old.error?[]:old.data||[]).map(r=>policySource(r.url)).filter(Boolean))];
          if(candidates.length===1)source=candidates[0];
        }
        el("policy-source-url").value=source||"";
        el("policy-source-settings").open=!source;
      }
      el("policy-reader").hidden=!data;
      if(!data){message("policy-status",canSync()?"No policy imported yet. Confirm the Google Docs source and select Sync Policy from Google Drive.":"The electronic use policy has not been imported yet.");return;}
      el("policy-version").textContent="Source modified "+new Date(data.source_modified_at).toLocaleString()+" • Imported "+new Date(data.refreshed_at).toLocaleString();
      message("policy-status","");render();
    }catch{if(valid()){ready=false;message("policy-status","Policy storage is unavailable. Check deployment or reopen this page.",true);}}
    finally{if(valid())controls();}
  }
  el("policy-search").addEventListener("input",render);
  el("policy-source-url").addEventListener("input",controls);
  el("policy-refresh").addEventListener("click",async()=>{
    if(!canSync()||busy||!ready)return;
    const source=policySource(el("policy-source-url").value.trim());
    if(!source){message("policy-status","Enter a valid Google Docs URL.",true);return;}
    if(!snapshot||source!==snapshot.source_url){
      if(!window.confirm("Import this electronic use policy as a read-only copy available to authorized troop members? Confirm this is the approved troop policy, not a private record."))return;
    }
    const unit=getUnit(),ticket=getGeneration(),call=seq;
    const valid=()=>ticket===getGeneration()&&unit===getUnit()&&call===seq&&visible()&&canSync();
    busy=true;controls();message("policy-status","Syncing policy from Google Drive…");
    try{
      const {data,error}=await client.functions.invoke("electronic-policy-refresh",{body:{unit_id:unit,source_url:source,expected_refreshed_at:snapshot?.refreshed_at??null}});
      if(!valid())return;
      if(error||!data?.refreshed_at)throw Error();
      await open(true);
    }catch{if(valid())message("policy-status","Unable to sync. Check the Google Docs URL, service-account Viewer access and deployment. The previous imported policy is retained. Reopen before retrying if another admin synced it.",true);}
    finally{if(valid()){busy=false;controls();}}
  });
  return {open,close,reset:close};
};
