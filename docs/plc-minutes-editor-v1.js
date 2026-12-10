(function(root){
 "use strict";
 const sections=[
  ["opening","Opening"],["attendance","Attendance & Previous Minutes"],["reports","Leadership Position PLC Reports"],
  ["events","Event Planning / Upcoming Events"],["meetings","Troop Meeting Layout"],["old","Old Business & Past Events"],
  ["new","New Business"],["spl","SPL Report"],["scoutmaster","Scoutmaster Minute"]
 ];
 // Render source as text nodes: Google document content is never treated as HTML.
 function render(container,model,{editable,onChange,onViewReport=()=>{}}){
  const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
  const note=(value,label,update)=>{
   const field=node("textarea");field.value=value||"";field.disabled=!editable;field.setAttribute("aria-label",label);field.rows=2;
   field.addEventListener("input",()=>{update(field.value);onChange();});return field;
  };
  const box=node("div");box.className="plc-structured-sections";
  for(const [key,title] of sections){
   const details=node("details");details.open=true;details.className="plc-structured-section";
   details.append(node("summary",title));
   const section=model.sections?.[key]||{items:[]};
   if(!model.sections)model.sections={};model.sections[key]=section;
   if(!Array.isArray(section.items))section.items=[];
   for(const item of section.items){
    const row=node("div");row.className="plc-structured-item";row.dataset.section=key;
    const text=item.text||"",isEvent=['events','old'].includes(key),breakAt=text.search(/[\n\u000b]/);
    const source=node("div",key==='opening'?text.replace(/\s+/g," ").trim():isEvent&&breakAt>=0?text.slice(0,breakAt):text);source.className="plc-structured-source";row.append(source);
    if(isEvent){const detail=node("div",breakAt>=0?text.slice(breakAt+1):"");detail.className="plc-structured-source";row.append(detail);}
    if(item.reportId){const report=node("button","View Report");report.type="button";report.addEventListener("click",()=>onViewReport(item.reportId,row));row.append(report);}
    if(!['opening','attendance','reports','scoutmaster'].includes(key))row.append(note(item.note,`${title} notes`,value=>{item.note=value;}));
    details.append(row);
   }
   if(key==="attendance"){
    const guest=node("label","Special guests (optional)");
    const input=node("input");input.value=section.guests||"";input.disabled=!editable;input.addEventListener("input",()=>{section.guests=input.value;onChange();});guest.append(input);details.append(guest);
    details.append(note(section.corrections,"Previous minutes corrections",value=>{section.corrections=value;}));
   }
   if(key==="reports")details.append(note(section.overview,"ASPL overview",value=>{section.overview=value;}));
   if(key==="scoutmaster")details.append(note(section.minute,"Scoutmaster Minute",value=>{section.minute=value;}));
   const addLabel={events:"Add Upcoming Event",old:"Add Old Business Item",new:"Add New Business Item"}[key];
   if(addLabel&&editable){
    const add=node("button",addLabel);add.type="button";add.addEventListener("click",()=>{
     section.items.push({id:crypto.randomUUID(),text:"",note:"",source:"manual"});onChange();render(container,model,{editable,onChange,onViewReport});
    });details.append(add);
   }
   // Manual topics are editable independently of the imported document.
   for(const [i,item] of section.items.entries())if(item.source==="manual"&&editable){
    const input=node("input");input.value=item.text||"";input.setAttribute("aria-label",`${title} item`);
    input.addEventListener("input",()=>{item.text=input.value;onChange();});
    const rows=details.querySelectorAll(".plc-structured-item");rows[i].replaceChild(input,rows[i].firstChild);
   }
   box.append(details);
  }
  container.replaceChildren(box);
 }
 const api={render,sections};
 if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.BasecampPlcMinutesEditor=api;
})(typeof window!=="undefined"?window:globalThis);
