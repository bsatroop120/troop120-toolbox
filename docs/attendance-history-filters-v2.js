"use strict";
// Reusable history filters: apply to the server query before pagination.
window.createBasecampAttendanceHistoryFilters=function({el,prefix,onApply,onError,pageState}){
 const form=el(prefix+"-filters"),name=el(prefix+"-filter-name"),type=el(prefix+"-filter-type"),from=el(prefix+"-filter-from"),to=el(prefix+"-filter-to"),sort=el(prefix+"-filter-sort"),count=el(prefix+"-filter-count");
 const defaults=()=>({name:"",type:"",from:"",to:"",sort:"newest"});
 let applied=defaults(),disabled=true;
 function controls(value){disabled=value;for(const c of form.querySelectorAll("input,select,button"))c.disabled=value;}
 function reset(){applied=defaults();form.reset();type.replaceChildren(new Option("All types",""));count.textContent="";controls(true);}
 function setTypes(types){
  type.replaceChildren(new Option("All types",""),...types.map(t=>new Option(t.name+(t.active?"":" (retired)"),t.code)));
  if(applied.type&&!types.some(t=>t.code===applied.type))applied.type="";
  type.value=applied.type;
  const saved=pageState?.get(prefix);
  if(saved){
   applied={...defaults(),...saved,type:types.some(t=>t.code===saved.type)?saved.type:""};
   name.value=applied.name;type.value=applied.type;from.value=applied.from;to.value=applied.to;sort.value=applied.sort;
  }
 }
 function filtered(){return !!(applied.name||applied.type||applied.from||applied.to);}
 function setCount(shown,total){
  count.textContent=Number.isInteger(total)?shown+" of "+total+" "+(total===1?"record":"records")+(filtered()?" matching filters":""):shown+" records shown";
 }
 function clearCount(){count.textContent="";}
 function query(q){
  // PostgREST ilike uses percent/underscore and also accepts asterisk as a wildcard.
  // Treat percent and underscore literally when entered by the user.
  if(applied.name)q=q.ilike("title","%"+applied.name.replace(/[\\%_]/g,c=>"\\"+c)+"%");
  if(applied.type)q=q.eq("event_type",applied.type);
  if(applied.from)q=q.gte("event_date",applied.from);
  if(applied.to)q=q.lte("event_date",applied.to);
  if(applied.sort==="name")q=q.order("title",{ascending:true});
  return q.order("event_date",{ascending:applied.sort==="oldest"}).order("created_at",{ascending:false}).order("id",{ascending:false});
 }
 form.addEventListener("submit",e=>{
  e.preventDefault();if(disabled)return;
  if(!from.checkValidity()||!to.checkValidity()||(from.value&&to.value&&from.value>to.value)){onError("Choose a valid date range. From date must not be after To date.");return;}
  applied={name:name.value.trim(),type:type.value,from:from.value,to:to.value,sort:["newest","oldest","name"].includes(sort.value)?sort.value:"newest"};
  pageState?.set(prefix,applied);clearCount();onApply();
 });
 el(prefix+"-filter-clear").addEventListener("click",()=>{
  if(disabled)return;applied=defaults();form.reset();pageState?.set(prefix,applied);clearCount();onApply();
 });
 return {controls,reset,setTypes,filtered,setCount,clearCount,query,criteria:()=>({...applied})};
};
