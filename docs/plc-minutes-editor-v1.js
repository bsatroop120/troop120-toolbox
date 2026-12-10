(function(root){
 "use strict";
 const sections=[
  ["opening","Opening"],["attendance","Attendance & Previous Minutes"],["reports","Leadership Position PLC Reports"],
  ["events","Event Planning / Upcoming Events"],["meetings","Troop Meeting Layout"],["old","Old Business & Past Events"],
  ["new","New Business"],["spl","SPL Report"],["scoutmaster","Scoutmaster Minute"]
 ];
 // Google Docs soft line breaks are stored losslessly; normalize only the visible text.
 const displayText=value=>String(value??"").replace(/\r\n?/g,"\n").replace(/[\u000b\u000c]/g,"\n").replace(/\n+$/,"");
 // Render source as text nodes: Google document content is never treated as HTML.
 function render(container,model,{editable,onChange,onViewReport=()=>{}}){
  const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
  const note=(value,label,update)=>{
   const field=node("textarea");field.value=value||"";field.disabled=!editable;field.setAttribute("aria-label",label);field.rows=2;
   field.addEventListener("input",()=>{update(field.value);onChange();});return field;
  };
  const renderItem=(key,title,item)=>{
   const row=node("div");row.className="plc-structured-item";row.dataset.section=key;
   const text=key==="opening"?displayText(item.text).split("\n").map(v=>v.trim()).filter(Boolean).join(" · "):displayText(item.text),isEvent=['events','old'].includes(key),breakAt=text.search(/[\n\u000b]/);
   if(item.source==="manual"&&editable){
    const input=node("input");input.value=text;input.setAttribute("aria-label",`${title} item`);
    input.addEventListener("input",()=>{item.text=input.value;onChange();});row.append(input);
   }else{
    const source=node("div",isEvent&&breakAt>=0?text.slice(0,breakAt):text);source.className="plc-structured-source";source.dataset.level=String(Math.max(0,Math.min(3,Number(item.nestingLevel)||0)));row.append(source);
   }
   if(isEvent){const detail=node("div",breakAt>=0?text.slice(breakAt+1):"");detail.className="plc-structured-source";row.append(detail);}
   if(item.reportId){const report=node("button","View Report");report.type="button";report.addEventListener("click",()=>onViewReport(item.reportId,row));row.append(report);}
   if(!['opening','attendance','reports','scoutmaster'].includes(key)){const field=note(item.note,`${title} notes`,value=>{item.note=value;});field.placeholder=editable?"Add notes…":"";row.append(field);}else row.className+=" plc-source-only";
   return row;
  };
  const box=node("div");box.className="plc-structured-sections";
  for(const [key,title] of sections){
   const details=node("details");details.open=true;details.className="plc-structured-section";details.dataset.section=key;
   details.append(node("summary",title));
   const section=model.sections?.[key]||{items:[]};
   if(!model.sections)model.sections={};model.sections[key]=section;
   if(!Array.isArray(section.items))section.items=[];
   const sourceItems=section.items.filter(item=>item.kind!=="patrol-discussion");
   const sourceContext=key==="reports"&&sourceItems.length?node("details"):null;
   if(sourceContext){sourceContext.className="plc-agenda-context";sourceContext.append(node("summary","Original agenda instructions"));}
   if(["events","old"].includes(key)&&sourceItems.length){const columns=node("div");columns.className="plc-structured-column-head";columns.append(node("span",key==="events"?"Upcoming event":"Agenda item"),node("span","Details"));if(key==="old")columns.append(node("span","Minutes / notes"));details.append(columns);}
   for(const item of sourceItems)(sourceContext||details).append(renderItem(key,title,item));
   if(key==="attendance"){
    const guest=node("label","Special guests (optional)");guest.className="plc-section-field";
    const input=node("input");input.value=section.guests||"";input.disabled=!editable;input.addEventListener("input",()=>{section.guests=input.value;onChange();});guest.append(input);details.append(guest);
    const corrections=note(section.corrections,"Previous minutes corrections",value=>{section.corrections=value;});corrections.id="plc-previous-minutes-corrections";const label=node("label","Previous minutes corrections");label.className="plc-section-label";label.htmlFor=corrections.id;details.append(label,corrections);
   }
   if(key==="reports"){const overview=note(section.overview,"ASPL overview",value=>{section.overview=value;});overview.id="plc-aspl-overview";const label=node("label","ASPL overview / additional notes");label.className="plc-section-label";label.htmlFor=overview.id;details.append(label,overview);if(sourceContext)details.append(sourceContext);}
   if(key==="opening"&&!sourceItems.length){const opening=node("p","Pledge of Allegiance · Scout Oath · Scout Law · Outdoor Code");opening.className="plc-opening-default";details.append(opening);}
   if(key==="scoutmaster"){const minute=note(section.minute,"Scoutmaster Minute",value=>{section.minute=value;});minute.id="plc-scoutmaster-minute";const label=node("label","Scoutmaster Minute");label.className="plc-section-label";label.htmlFor=minute.id;details.append(label,minute);}
   const addLabel={events:"Add Upcoming Event",old:"Add Old Business Item",new:"Add New Business Item"}[key];
   if(addLabel&&editable){
    const add=node("button","+ "+addLabel);add.type="button";add.className="secondary plc-add-item";add.addEventListener("click",()=>{
     const item={id:crypto.randomUUID(),text:"",note:"",source:"manual"};section.items.push(item);
     // Insert only the new row. Rebuilding all sections would discard loaded attendance and reports.
     const row=renderItem(key,title,item);details.insertBefore(row,add);onChange();row.firstChild.focus?.();
    });details.append(add);
   }
   box.append(details);
  }
  container.replaceChildren(box);
 }
 const api={render,sections,displayText};
 if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.BasecampPlcMinutesEditor=api;
})(typeof window!=="undefined"?window:globalThis);
