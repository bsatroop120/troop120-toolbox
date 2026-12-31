"use strict";

window.createBasecampTripDetailsArchive = function ({client,el,getUnit,getGeneration}) {
 const dialog=el("trip-archive-dialog"), list=el("trip-archive-list"), status=el("trip-archive-status");
 const more=el("trip-archive-more");
 let ticket=0, cursor=null;
 function text(tag,value){
  const node=document.createElement(tag);
  node.textContent=value;
  return node;
 }
 function button(label, action){
  const node=text("button",label);
  node.type="button";
  node.className="secondary";
  if(label==="Print"){node.className+=" output-print-icon";node.title=label;node.setAttribute("aria-label",label);}
  node.addEventListener("click",action);
  return node;
 }
 function format(value){
  if(Array.isArray(value))return value.map(format).join(", ");
  if(value&&typeof value==="object")return [value.name,value.phone,
   value.passenger_capacity==null?"":value.passenger_capacity+" passenger seats",
   value.certifications?.map(cert=>cert.name).join(", ")].filter(Boolean).join(" · ");
  return value??"";
 }
 function show(row,unit,generation){
  const entry=document.createElement("details");
  entry.append(text("summary",row.values.title||"Trip Details"));
  const date=new Date(row.completed_at);
  entry.append(text("p","Completed "+date.toLocaleString()));
  if(Date.parse(row.captured_at)-date.getTime()>120000){
   entry.append(text("p","Captured after completion on "+new Date(row.captured_at).toLocaleString()+"."));
  }
  const correctable=[];
  const layout=window.BasecampTripDetailsModel.validateLayout(row.layout);
  for(const section of layout.sections){
   const grid=document.createElement("div");
   grid.className="trip-details-grid";
   for(const field of section.fields){
    const value=row.values[field.id];
    if(["text","textarea","datetime","link"].includes(field.type))correctable.push(field);
    if(value==null&&field.id!=="location_url")continue;
    const block=document.createElement("div");
    block.style.gridColumn="span "+field.width;
    const anchor=field.type==="link"&&window.BasecampEventInformationRules.locationMapURL(
     field.id==="location_url"&&!Object.hasOwn(row.values,field.id)
      ?window.BasecampEventInformationRules.resolveLocationMap(null,row.values.location):value
    );
    if(value==null&&!anchor)continue;
    if(anchor){
     const link=text("a",field.label);
     link.href=anchor;
     link.target="_blank";
     link.rel="noopener noreferrer";
     block.append(link);
    }else block.append(text("strong",field.label),text("div",format(value)));
    grid.append(block);
   }
   if(grid.childElementCount)entry.append(text("h3",section.label),grid);
  }
  entry.append(button("Print",()=>{
   const sheet=document.createElement("article");
   sheet.id="trip-details-print-sheet";
   sheet.append(text("h1",row.values.title||"Trip Details"));
   for(const child of entry.children){
    if(!["SUMMARY","BUTTON","DETAILS"].includes(child.tagName))sheet.append(child.cloneNode(true));
   }
   document.body.append(sheet);
   document.body.classList.add("printing-trip-details");
   try{window.print();}finally{
    document.body.classList.remove("printing-trip-details");
    sheet.remove();
   }
  }));
  if(row.can_correct&&correctable.length){
   const form=document.createElement("form"), select=document.createElement("select");
   const value=document.createElement("textarea"), reason=document.createElement("textarea");
   value.maxLength=6000;
   reason.maxLength=1000;reason.required=true;
   for(const field of correctable)select.append(new Option(field.label,field.id));
   const fill=()=>{value.value=row.values[select.value]??"";};
   select.addEventListener("change",fill);
   fill();
   for(const [caption,control] of [["Field to correct",select],["Corrected value",value],["Reason",reason]]){
    const label=text("label",caption);
    label.append(control);form.append(label);
   }
   const save=text("button","Save correction");
   save.type="submit";
   form.append(save);
   form.addEventListener("submit",async event=>{
    event.preventDefault();
    if(save.disabled||getUnit()!==unit||getGeneration()!==generation)return;
    save.disabled=true;
    try{
     const {error}=await client.rpc("correct_toolbox_trip_details_archive",{
      p_unit_id:unit,p_trip_id:row.id,p_expected_version:row.correction_version,
      p_field:select.value,p_value:value.value,p_reason:reason.value
     });
     if(error)throw error;
     row.values[select.value]=value.value;
     row.correction_version++;
     const next=show(row,unit,generation);
     next.open=true;
     entry.replaceWith(next);
     status.textContent="Correction saved with its audit entry.";
    }catch{status.textContent="Correction could not be saved. Refresh the archive before retrying.";}
    finally{save.disabled=false;}
   });
   const edit=document.createElement("details");
   edit.append(text("summary","Correct archived details"),form);
   entry.append(edit);
  }
  return entry;
 }
 async function load(append=false){
  const unit=getUnit(), generation=getGeneration(), request=++ticket;
  if(!unit)return;
  if(!append){cursor=null;list.replaceChildren();}
  more.hidden=true;
  status.textContent="Loading Trip Details archive.";
  try{
   const {data,error}=await client.rpc("list_toolbox_trip_details_archive",{
    p_unit_id:unit,p_before:cursor?.completed_at??null,p_before_id:cursor?.id??null
   });
   if(ticket!==request||unit!==getUnit()||generation!==getGeneration()||!dialog.open)return;
   if(error||!Array.isArray(data))throw error;
   for(const row of data)list.append(show(row,unit,generation));
   cursor=data.at(-1);
   more.hidden=data.length<100;
   status.textContent=list.childElementCount?"":"No archived trips yet.";
  }catch{if(ticket===request)status.textContent="The Trip Details archive is unavailable.";}
 }
 el("trip-archive-open").addEventListener("click",()=>{dialog.showModal();void load();});
 el("trip-archive-close").addEventListener("click",()=>dialog.close());
 more.addEventListener("click",()=>void load(true));
 dialog.addEventListener("close",()=>{ticket++;list.replaceChildren();});
 return {reset(){ticket++;if(dialog.open)dialog.close();list.replaceChildren();}};
};
