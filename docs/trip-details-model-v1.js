"use strict";
// Pure data rules for the event-linked Trip Details replacement.
// No network, storage or authorization decisions are made here.
(function(root,factory){
 const api=factory();
 if(typeof module==="object"&&module.exports)module.exports=api;
 else root.BasecampTripDetailsModel=api;
})(typeof window==="object"?window:globalThis,function(){
 const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
 const clone=v=>JSON.parse(JSON.stringify(v));
 const keyOK=k=>typeof k==="string"&&/^[a-z][a-z0-9_-]{0,79}$/.test(k)&&!["constructor","prototype","__proto__"].includes(k);
 const defaultLayout={version:1,sections:[
  {id:"event",label:"Event",fields:[
   {id:"title",label:"Event",type:"text",width:12},
   {id:"starts_at",label:"Start",type:"datetime",width:6},
   {id:"ends_at",label:"End",type:"datetime",width:6},
   {id:"location",label:"Destination",type:"text",width:8},
   {id:"location_url",label:"Location Map",type:"link",width:4}]},
  {id:"travel",label:"Travel",fields:[
   {id:"departure_location",label:"Departure Location",type:"text",width:6},
   {id:"departure_time",label:"Departure Time",type:"datetime",width:6},
   {id:"pickup_location",label:"Pickup Location",type:"text",width:6},
   {id:"pickup_time",label:"Expected Return",type:"datetime",width:6},
   {id:"drivers",label:"Drivers",type:"people",width:12}]},
  {id:"contacts",label:"Contacts & Safety",fields:[
   {id:"coordinator",label:"Trip Coordinator",type:"contact",width:6},
   {id:"emergency_contact",label:"Emergency Contact",type:"contact",width:6},
   {id:"medical_facility",label:"Emergency Department",type:"text",width:6},
   {id:"medical_phone",label:"Medical Facility Phone",type:"text",width:6},
   {id:"medical_address",label:"Medical Facility Address",type:"text",width:8},
   {id:"medical_url",label:"Directions",type:"link",width:4}]},
  {id:"attendance",label:"Attending",fields:[
   {id:"scouts",label:"Scouts",type:"people",width:6},
   {id:"adults",label:"Adults",type:"people",width:6},
   {id:"scout_count",label:"Scout Count",type:"number",width:4},
   {id:"adult_count",label:"Adult Count",type:"number",width:4},
   {id:"attendee_count",label:"Total Attending",type:"number",width:4}]},
  {id:"preparation",label:"Preparation",fields:[
   {id:"packing_list",label:"Packing List",type:"resource",width:6},
   {id:"meal_plan",label:"Meal Plan",type:"resource",width:6},
   {id:"weather",label:"Weather Forecast",type:"textarea",width:12},
   {id:"notes",label:"Important Instructions",type:"textarea",width:12}]}
 ]};
 const types=new Set(["text","textarea","number","date","datetime","time","link","checkbox","contact","people","resource"]);
 // An explicit blank is an override too. Reset deletes only the override.
 function resolveField(id,automatic={},overrides={}){
  if(!keyOK(id))throw Error("Invalid field ID");
  return own(overrides,id)?{source:"manual",value:clone(overrides[id])}:
   {source:"automatic",value:own(automatic,id)?clone(automatic[id]):null};
 }
 function setOverride(overrides,id,value){
  if(!keyOK(id)||value===undefined)throw Error("Invalid override");
  return {...clone(overrides),[id]:clone(value)};
 }
 function resetOverride(overrides,id){
  if(!keyOK(id))throw Error("Invalid field ID");
  const result=clone(overrides);delete result[id];return result;
 }
 function validateLayout(layout){
  if(!layout||layout.version!==1||!Array.isArray(layout.sections)||layout.sections.length<1||layout.sections.length>40)throw Error("Invalid layout");
  const sections=new Set(),fields=new Set();
  for(const s of layout.sections){
   if(!keyOK(s.id)||sections.has(s.id)||typeof s.label!=="string"||!s.label.trim()||s.label.length>100||!Array.isArray(s.fields)||s.fields.length>100)throw Error("Invalid section");
   sections.add(s.id);
   for(const f of s.fields){
    if(!keyOK(f.id)||fields.has(f.id)||typeof f.label!=="string"||!f.label.trim()||f.label.length>100||!types.has(f.type)||!Number.isInteger(f.width)||f.width<1||f.width>12)throw Error("Invalid field");
    if(f.rows!==undefined&&(!Number.isInteger(f.rows)||f.rows<1||f.rows>20))throw Error("Invalid height");
    fields.add(f.id);
   }
  }
  if(fields.size>200)throw Error("Too many fields");
  return clone(layout);
 }
 // Server must supply an authorized, unit-scoped RSVP projection. Never infer
 // attendance from a roster or include declined/pending members.
 function attending(rows){
  const people={scouts:[],adults:[]},seen=new Set();
  for(const r of Array.isArray(rows)?rows:[]){
   if(!r||r.status!=="going"||typeof r.id!=="string"||!r.id||typeof r.name!=="string"||!r.name.trim()||!["youth","adult"].includes(r.type)||r.system_account===true||seen.has(r.id))continue;
   seen.add(r.id);
   const p={id:r.id,name:r.name};
   if(r.type==="adult"){
    // Only an explicitly shareable contact projection belongs in the common view.
    if(r.share_phone===true&&typeof r.phone==="string")p.phone=r.phone;
    if(Array.isArray(r.certifications))p.certifications=r.certifications.filter(c=>c&&c.current===true&&c.share_with_troop===true&&typeof c.name==="string").map(c=>({name:c.name}));
    if(Number.isInteger(r.passenger_capacity)&&r.passenger_capacity>=0)p.passenger_capacity=r.passenger_capacity;
   }
   people[r.type==="adult"?"adults":"scouts"].push(p);
  }
  return people;
 }
 function attendanceFields(rows){
  const {scouts,adults}=attending(rows);
  return {scouts,adults,scout_count:scouts.length,adult_count:adults.length,attendee_count:scouts.length+adults.length};
 }
 // Preserve original display layout and resolved values. Persist on the server
 // using authoritative sources; this helper is not an authorization boundary.
 function snapshot({layout,automatic={},overrides={},capturedAt}){
  const savedLayout=validateLayout(layout);
  if(typeof capturedAt!=="string"||!Number.isFinite(Date.parse(capturedAt)))throw Error("Invalid capture time");
  const values={};
  for(const s of savedLayout.sections)for(const f of s.fields)values[f.id]=resolveField(f.id,automatic,overrides);
  return {layout:savedLayout,values,capturedAt};
 }
 return {defaultLayout:()=>clone(defaultLayout),validateLayout,resolveField,setOverride,resetOverride,attending,attendanceFields,snapshot};
});
