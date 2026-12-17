"use strict";
// Safe, dependency-free reader for text BASE C.A.M.P. already stores. It never
// fetches or renders arbitrary document bytes; file/Drive viewers keep their
// existing permission and download behavior.
(function(root){
  const clean=value=>String(value||"").replace(/\r\n?/g,"\n").slice(0,250000);
  const heading=line=>{
    const value=line.trim();
    let match=value.match(/^(#{1,6})\s+(.{1,160})$/);
    if(match)return {title:match[2].trim(),level:match[1].length};
    match=value.match(/^(?:article\s+)?([IVXLC]{1,12}|[1-9]\d{0,2})[.)]\s+(.{1,150})$/i);
    if(match)return {title:value,level:1};
    match=value.match(/^((?:[1-9]\d{0,2})(?:\.\d{1,3}){1,4})\.?\s+(.{1,150})$/);
    if(match)return {title:value,level:2};
    match=value.match(/^(section\s+[A-Za-z0-9.-]{1,20}\s*[-—:]\s*.+)$/i);
    if(match)return {title:value,level:2};
    return null;
  };
  function parse(text){
    const sections=[],lines=clean(text).split("\n");
    let current=null;
    for(const raw of lines){
      const found=heading(raw);
      if(found){
        if(current)sections.push(current);
        current={heading:found.title,level:found.level,lines:[]};
      }else{
        if(!current)current={heading:"Document",level:1,lines:[]};
        current.lines.push(raw);
      }
    }
    if(current)sections.push(current);
    const meaningful=sections.filter(section=>section.heading!=="Document").length;
    return {sections,structured:meaningful>0};
  }
  function mark(doc,target,text,query){
    const source=String(text||"");
    if(!query){target.append(doc.createTextNode(source));return;}
    const needle=query.toLocaleLowerCase(),hay=source.toLocaleLowerCase();let from=0,index;
    while((index=hay.indexOf(needle,from))!==-1){
      target.append(doc.createTextNode(source.slice(from,index)));
      const hit=doc.createElement("mark");hit.textContent=source.slice(index,index+needle.length);target.append(hit);from=index+needle.length;
    }
    target.append(doc.createTextNode(source.slice(from)));
  }
  function render({document:doc,toc,content,search,count,text,prefix="structured-document",discardLeadingDocument=false}){
    const query=String(search?.value||"").trim();
    const model=parse(text),sections=discardLeadingDocument&&model.structured&&model.sections[0]?.heading==="Document"?model.sections.slice(1):model.sections;
    const matches=sections.filter(section=>!query||[section.heading,...section.lines].join("\n").toLocaleLowerCase().includes(query.toLocaleLowerCase()));
    toc.replaceChildren();content.replaceChildren();
    if(count)count.textContent=query?matches.length+" matching section"+(matches.length===1?"":"s"):"";
    for(const [index,sectionData] of matches.entries()){
      const section=doc.createElement("section"),title=doc.createElement(sectionData.level===1?"h3":"h4");
      section.id=prefix+"-section-"+index;section.className="structured-document-section";
      mark(doc,title,sectionData.heading,query);section.append(title);
      if(model.structured){
        const link=doc.createElement("button");link.type="button";link.className="secondary structured-document-toc-link";mark(doc,link,sectionData.heading,query);
        link.addEventListener("click",()=>section.scrollIntoView({block:"start",behavior:"smooth"}));toc.append(link);
      }
      for(const line of sectionData.lines){
        if(!line.trim())continue;
        const bullet=line.match(/^\s*[-*]\s+(.+)$/),sub=heading(line);
        const part=doc.createElement(sub?"h4":bullet?"li":"p");
        if(bullet)mark(doc,part,bullet[1],query);else mark(doc,part,line,query);
        if(bullet){let list=section.lastElementChild;if(!list||list.tagName!=="UL"){list=doc.createElement("ul");section.append(list);}list.append(part);}else section.append(part);
      }
      content.append(section);
    }
    if(!matches.length){const empty=doc.createElement("p");empty.className="small";empty.textContent="No matching sections. Try a shorter keyword.";content.append(empty);}
    toc.hidden=!model.structured||!matches.length;
    return model;
  }
  function createPage({source,title,text,originalUrl=null,originalLabel="View Original",backLabel="Back"}){
    const doc=source.ownerDocument,host=source.parentElement;
    if(!host||!source.isConnected)return false;
    root.BasecampStructuredDocumentViewer?.close?.();
    const page=doc.createElement("section");page.className="structured-document-page";page.setAttribute("aria-label",title);
    const back=doc.createElement("button");back.type="button";back.className="resource-back-button";back.append(doc.createTextNode("← "+backLabel));
    const heading=doc.createElement("h2");heading.textContent=title;heading.tabIndex=-1;
    const actions=doc.createElement("div");actions.className="structured-document-actions";
    const print=doc.createElement("button");print.type="button";print.className="secondary";print.textContent="Print";print.addEventListener("click",()=>root.print?.());actions.append(print);
    if(typeof originalUrl==="string"&&/^https:\/\//.test(originalUrl)){
      const original=doc.createElement("a");original.className="secondary";original.href=originalUrl;original.target="_blank";original.rel="noopener noreferrer";original.textContent=originalLabel;actions.append(original);
    }
    const toolbar=doc.createElement("header");toolbar.className="structured-document-header";toolbar.append(heading,actions);
    const field=doc.createElement("label");field.className="field structured-document-search";field.textContent="Search document";
    const search=doc.createElement("input");search.type="search";search.placeholder="Search by topic, keyword or section number";field.append(search);
    const count=doc.createElement("p");count.className="small";count.setAttribute("role","status");
    const toc=doc.createElement("nav");toc.className="structured-document-toc";toc.setAttribute("aria-label",title+" table of contents");
    const content=doc.createElement("article");content.className="structured-document-content";content.setAttribute("aria-label",title+" text");
    const layout=doc.createElement("div");layout.className="structured-document-layout";layout.append(toc,content);
    page.append(back,toolbar,field,count,layout);host.insertBefore(page,source.nextSibling);source.hidden=true;
    const draw=()=>render({document:doc,toc,content,search,count,text,prefix:"structured-document"});search.addEventListener("input",draw);draw();
    const close=()=>{if(!page.isConnected)return;page.remove();source.hidden=false;source.querySelector("button,a,[tabindex]")?.focus?.({preventScroll:true});};
    back.addEventListener("click",close);active={page,source,close};heading.focus();return true;
  }
  let active=null;
  root.BasecampStructuredDocumentViewer={parse,render,open:createPage,close:()=>active?.close?.()};
  if(typeof module==="object"&&module.exports)module.exports={parse};
})(typeof window==="object"?window:globalThis);
