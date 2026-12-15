"use strict";

window.createBasecampTripDetailsLayout = function ({client, unit, settings, preview, endPreview, beforePublish, onPublish}) {
 const model = window.BasecampTripDetailsModel;
 const panel = document.createElement("details");
 const summary = document.createElement("summary");
 summary.textContent = "Layout Editor and travel defaults";
 const form = document.createElement("form");
 const list = document.createElement("div");
 const actions = document.createElement("div");
 const status = document.createElement("p");
 status.setAttribute("role","status");
 const draft = model.validateLayout(settings.layout);
 const removed = new Map((draft.retired ?? []).filter(entry=>entry && typeof entry.id==="string" && typeof entry.label==="string")
  .map(entry=>[entry.id,entry]));
 const defaultFields = new Map(model.defaultLayout().sections.flatMap(section => section.fields.map(field => [field.id, field])));
 const input = (container,title,value,options={}) => {
  const label=document.createElement("label");
  const control=document.createElement("input");
  Object.assign(control,options,{value});
  label.append(title,control);
  container.append(label);
  return control;
 };
 const button = (container,label,click) => {
  const control=document.createElement("button");
  control.type="button";
  control.className="secondary";
  control.textContent=label;
  control.addEventListener("click",click);
  container.append(control);
 };
 const defaults = {};
 const travel = document.createElement("fieldset");
 const legend = document.createElement("legend");
 legend.textContent = "Troop travel defaults";
 travel.append(legend);
 for (const [id,label,type] of [
  ["departure_location","Departure location","text"],["departure_time","Departure time","time"],
  ["pickup_location","Pickup location","text"],["pickup_time","Pickup time","time"]
 ]) defaults[id]=input(travel,label,settings.travel_defaults[id]??"",{type,maxLength:300});
 const render = () => {
  list.replaceChildren();
  for (const [index,section] of draft.sections.entries()) {
   const group=document.createElement("fieldset");
   const heading=document.createElement("legend");
   heading.textContent=section.label;
   group.append(heading);
   const rename=input(group,"Section name",section.label,{required:true,maxLength:100});
   rename.addEventListener("input",()=>{section.label=rename.value;heading.textContent=rename.value;});
   const move = (collection,index,offset) => {
    const destination=index+offset;
    if(destination<0||destination>=collection.length)return;
    const [entry]=collection.splice(index,1);
    collection.splice(destination,0,entry);
    render();
   };
   if(index>0)button(group,"Move section up",()=>move(draft.sections,index,-1));
   if(index<draft.sections.length-1)button(group,"Move section down",()=>move(draft.sections,index,1));
   button(group,"Remove section",()=>{
    if(draft.sections.length===1){status.textContent="Keep at least one section.";return;}
    draft.sections.splice(index,1);
    removed.set(section.id,section);
    render();
   });
   for(const [fieldIndex,field] of section.fields.entries()){
    const row=document.createElement("div");
    row.className="trip-layout-field";
    const label=input(row,"Field label",field.label,{required:true,maxLength:100});
    const width=input(row,"Width (1–12)",field.width,{type:"number",min:1,max:12,required:true});
    const rows=input(row,"Height in rows",field.rows??1,{type:"number",min:1,max:20,required:true});
    label.addEventListener("input",()=>{field.label=label.value;});
    width.addEventListener("input",()=>{field.width=Number(width.value);});
    rows.addEventListener("input",()=>{field.rows=Number(rows.value);});
    if(draft.sections.length>1){
     const moveLabel=document.createElement("label"), destination=document.createElement("select");
     moveLabel.append("Move field to section",destination);
     destination.append(new Option("Choose section",""));
     for(const target of draft.sections)if(target!==section)destination.append(new Option(target.label,target.id));
     destination.addEventListener("change",()=>{
      const target=draft.sections.find(candidate=>candidate.id===destination.value);
      if(!target)return;
      section.fields.splice(fieldIndex,1);target.fields.push(field);render();
     });
     row.append(moveLabel);
    }
    if(fieldIndex>0)button(row,"Move field up",()=>move(section.fields,fieldIndex,-1));
    if(fieldIndex<section.fields.length-1)button(row,"Move field down",()=>move(section.fields,fieldIndex,1));
    button(row,"Remove field",()=>{section.fields.splice(fieldIndex,1);removed.set(field.id,field);render();});
    group.append(row);
   }
   const available=new Map([...defaultFields,...[...removed].filter(([,entry])=>!entry.fields)]);
   for(const entry of draft.sections)for(const field of entry.fields)available.delete(field.id);
   const label=document.createElement("label"), select=document.createElement("select");
   label.append("Restore field to this section",select);
   select.append(new Option("Choose field",""));
   for(const [id,field] of available)select.append(new Option(field.label,id));
   select.addEventListener("change",()=>{
    if(!available.has(select.value))return;
    section.fields.push({...available.get(select.value)});
    removed.delete(select.value);
    render();
   });
   group.append(label);
   button(group,"Add field",()=>{section.fields.push({id:"custom-"+crypto.randomUUID(),label:"New field",type:"text",width:6});render();});
   list.append(group);
  }
  const missingSections = new Map([...model.defaultLayout().sections,...[...removed.values()].filter(entry=>entry.fields)]
   .map(section=>[section.id,section]));
  for (const section of draft.sections) missingSections.delete(section.id);
  for (const [id,section] of missingSections) button(list,"Restore "+section.label,()=>{
   const existing=new Set(draft.sections.flatMap(entry=>entry.fields.map(field=>field.id)));
   draft.sections.push({...section,fields:section.fields.filter(field=>!existing.has(field.id))});
   removed.delete(id);
   render();
  });
 };
 const travelData=()=>Object.fromEntries(Object.entries(defaults).filter(([,control])=>control.value.trim())
  .map(([id,control])=>[id,control.value.trim()]));
 button(actions,"Add section",()=>{draft.sections.push({id:"custom-"+crypto.randomUUID(),label:"New section",fields:[]});render();});
 button(actions,"Edit trip fields",()=>void endPreview());
 button(actions,"Preview",async ()=>{
  if(!form.reportValidity())return;
  try{if(await preview(model.validateLayout(draft),travelData()))status.textContent="Previewing draft layout.";}
  catch{status.textContent="Check section names, field labels and sizes.";}
 });
 const publish=document.createElement("button");
 publish.type="submit";
 publish.textContent="Publish layout and defaults";
 actions.append(publish);
 form.addEventListener("submit",async event=>{
  event.preventDefault();
  if(publish.disabled)return;
  publish.disabled=true;
  status.textContent="Publishing.";
  try{
   if(!await beforePublish()){status.textContent="Resolve unsaved trip changes before publishing.";return;}
   const {data,error}=await client.rpc("publish_toolbox_trip_details_settings",{
    p_unit_id:unit,p_expected_version:settings.version,p_layout:model.validateLayout({...draft,retired:[...removed.values()]}),p_travel_defaults:travelData()
   });
   if(error)throw error;
   await onPublish(data);
  }catch(error){
   status.textContent=error?.code==="40001"?"The published layout changed. Reopen Trip Details and try again.":"Layout and defaults could not be published.";
  }finally{publish.disabled=false;}
 });
 render();
 form.append(travel,list,actions,status);
 panel.append(summary,form);
 return panel;
};
