"use strict";
window.createBasecampAdvancementPlanning=function({client,el,getUnit,getGeneration}){
 const host=el("leadership-advancement-planning-content");
 document.addEventListener("click",event=>{if(!host.hidden&&!event.target.closest(".ap-filter"))host.querySelectorAll(".ap-filter[open]").forEach(menu=>menu.open=false);});
 document.addEventListener("keydown",event=>{if(event.key==="Escape"&&!host.hidden)host.querySelectorAll(".ap-filter[open]").forEach(menu=>{menu.open=false;menu.querySelector("summary")?.focus();});});
 const ranks=["Scout","Tenderfoot","Second Class","First Class"];
 const categories=window.BasecampAdvancementCategories,model=window.BasecampAdvancementPlanningModel;
 const reference="https://www.scouting.org/wp-content/uploads/2025/12/Scouts-BSA-Rank-Requirements.pdf";
 let seq=0,rows=[],scouts=[],importDate="",missing=0,active=false,view="requirements",sort="count",descending=true;
 const filters={patrol:new Set(),scout:new Set(),rank:new Set(),category:new Set()},selected=new Set(),expanded=new Set();
 const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
 const button=(text,fn)=>{const b=node("button",text,"secondary");b.type="button";if(text.startsWith("Print ")){b.className+=" output-print-icon";b.title=text;b.setAttribute("aria-label",text);}b.addEventListener("click",fn);return b;};
 const key=r=>r.rank+"|"+r.id;
 const category=r=>r.category||"No official heading";
 const match=(set,v)=>!set.size||set.has(v);
 const short=r=>r.label.length>90?r.label.slice(0,87)+"…":r.label;
 const compare=(a,b)=>a.localeCompare(b,undefined,{numeric:true});
 function filtered(){
  return rows.filter(r=>match(filters.rank,r.rank)&&match(filters.category,category(r)))
   .map(r=>({...r,scouts:r.scouts.filter(s=>match(filters.patrol,s.patrol)&&match(filters.scout,s.id))}))
   .filter(r=>r.scouts.length).sort((a,b)=>{
    const value=sort==="count"?a.scouts.length-b.scouts.length:sort==="patrols"?patrols(a)-patrols(b):sort==="rank"?ranks.indexOf(a.rank)-ranks.indexOf(b.rank):sort==="id"?compare(a.id,b.id):sort==="category"?compare(category(a),category(b)):compare(a.label,b.label);
    return (descending?-value:value)||ranks.indexOf(a.rank)-ranks.indexOf(b.rank)||compare(a.id,b.id);
   });
 }
 const patrols=r=>new Set(r.scouts.map(s=>s.patrol)).size;
 function clear(){seq++;active=false;rows=[];scouts=[];importDate="";missing=0;selected.clear();expanded.clear();Object.values(filters).forEach(s=>s.clear());host.replaceChildren();}
 function filterControl(label,name,options){
  const box=node("details",undefined,"ap-filter"),set=filters[name],summary=node("summary",label+": "+(set.size?set.size+" selected":"All"));
  box.append(summary);
  const choices=node("div",undefined,"ap-choices");
  for(const [value,caption] of options){
   const l=node("label"),input=node("input");input.type="checkbox";input.checked=set.has(value);
   input.addEventListener("change",()=>{if(input.checked)set.add(value);else set.delete(value);if(name==="rank")filters.category.clear();render(name);});
   l.append(input,node("span",caption));choices.append(l);
  }
  box.dataset.filter=name;box.append(choices);return box;
 }
 function check(r){const c=node("input");c.type="checkbox";c.checked=selected.has(key(r));c.setAttribute("aria-label","Select "+r.rank+" "+r.id);c.addEventListener("change",()=>{if(c.checked)selected.add(key(r));else selected.delete(key(r));render();});return c;}
 function description(r){
  const box=node("div",undefined,"ap-description");
  box.append(node("p","Scoutbook description: "+r.label));const link=node("a","Official requirements (Scouting America)");link.href=reference+"#page="+({Scout:2,Tenderfoot:3,"Second Class":5,"First Class":8}[r.rank]);link.target="_blank";link.rel="noopener noreferrer";box.append(link);return box;
 }
 function scoutList(r){const list=node("ul",undefined,"ap-scout-list");for(const s of [...r.scouts].sort((a,b)=>compare(a.patrol,b.patrol)||compare(a.name,b.name)))list.append(node("li",s.name+" — "+s.patrol));return list;}
 function toggle(id){if(expanded.has(id))expanded.delete(id);else expanded.add(id);render();}
 function print(onlySelected){
  if(!active)return;
  const result=filtered().filter(r=>!onlySelected||selected.has(key(r)));if(!result.length)return;
  const report=node("article",undefined,"ap-print-report");
  report.append(node("h1","Advancement Planning — Instruction Plan"),node("p","Scoutbook import: "+importDate),node("p","Participation checkboxes are for paper use only."));
  for(const r of result){const section=node("section");section.append(node("h2",r.rank+" "+r.id+" — "+category(r)),node("p",r.label));for(const s of [...r.scouts].sort((a,b)=>compare(a.patrol,b.patrol)||compare(a.name,b.name)))section.append(node("p","☐ "+s.name+" — "+s.patrol));report.append(section);}
  report.append(node("p","Official requirements: "+reference));
  document.body.append(report);document.body.classList.add("ap-printing");
  try{window.print();}finally{document.body.classList.remove("ap-printing");report.remove();}
 }
 function render(openFilter){
  if(!active)return;
  const results=filtered(),byScout=new Map();
  for(const r of results)for(const s of r.scouts){if(!byScout.has(s.id))byScout.set(s.id,{...s,needs:[]});byScout.get(s.id).needs.push(r);}
  const controls=node("div",undefined,"ap-filters");
  controls.append(filterControl("Patrol","patrol",[...new Set(scouts.map(s=>s.patrol))].sort(compare).map(s=>[s,s])),
   filterControl("Scout","scout",scouts.map(s=>[s.id,s.name])),
   filterControl("Rank","rank",ranks.map(r=>[r,r])),
   filterControl("Category","category",[...new Set(ranks.filter(r=>match(filters.rank,r)).flatMap(r=>[...Object.values(categories.headings[r]||{}),"No official heading"]))].sort(compare).map(c=>[c,c])),
   button("Reset Filters",()=>{Object.values(filters).forEach(s=>s.clear());selected.clear();expanded.clear();render();}));
  if(openFilter)controls.querySelector('[data-filter="'+openFilter+'"]').open=true;
  const toolbar=node("div",undefined,"ap-toolbar");
  for(const [id,title] of [["requirements","By Requirement"],["scouts","By Scout"]]){const b=button(title,()=>{view=id;expanded.clear();render();});b.setAttribute("aria-pressed",String(view===id));toolbar.append(b);}
  const groupIds=view==="requirements"?results.map(key):[...byScout.keys()];
  toolbar.append(button("Expand All",()=>{groupIds.forEach(id=>expanded.add(id));render();}),button("Collapse All",()=>{expanded.clear();render();}));
  const count=results.filter(r=>selected.has(key(r))).length;
  const all=button("Print All Filtered",()=>print(false)),chosen=button("Print Selected ("+count+")",()=>print(true));all.disabled=!results.length;chosen.disabled=!count;toolbar.append(all,chosen);
  const summary=node("p",results.length+" requirements • "+byScout.size+" scouts", "small");
  const content=node("div",undefined,"ap-results");
  if(!results.length)content.append(node("p","No outstanding requirements match these filters."));
  else if(view==="requirements"){
   const table=node("table",undefined,"ap-table"),thead=node("thead"),tr=node("tr");
   tr.append(node("th","Select"));
   for(const [id,title] of [["rank","Rank"],["id","Req."],["label","Requirement"],["category","Category"],["count","Scouts Needing It"],["patrols","Patrols"]]){
    const th=node("th");th.scope="col";if(sort===id)th.setAttribute("aria-sort",descending?"descending":"ascending");
    th.append(button(title,()=>{descending=sort===id?!descending:id==="count"||id==="patrols";sort=id;render();}));tr.append(th);
   }
   thead.append(tr);table.append(thead);const body=node("tbody");
   for(const r of results){
    const tr=node("tr"),select=node("td");select.append(check(r));tr.append(select,node("td",r.rank),node("td",r.id));
    const detail=node("td"),b=button(short(r),()=>toggle(key(r)));b.setAttribute("aria-expanded",String(expanded.has(key(r))));detail.append(b);
    tr.append(detail,node("td",category(r)),node("td",String(r.scouts.length)),node("td",String(patrols(r))));body.append(tr);
    if(expanded.has(key(r))){const row=node("tr"),cell=node("td");cell.colSpan=7;cell.append(description(r),scoutList(r));row.append(cell);body.append(row);}
   }table.append(body);content.append(table);
  }else{
   for(const s of [...byScout.values()].sort((a,b)=>compare(a.name,b.name))){
    const section=node("section",undefined,"ap-scout"),b=button(s.name+" — "+s.patrol+" ("+s.needs.length+")",()=>toggle(s.id));b.setAttribute("aria-expanded",String(expanded.has(s.id)));section.append(b);
    if(expanded.has(s.id))for(const rank of ranks){const needs=s.needs.filter(r=>r.rank===rank).sort((a,b)=>compare(a.id,b.id));if(!needs.length)continue;section.append(node("h3",rank));for(const r of needs){const line=node("div",undefined,"ap-scout-need");line.append(check(r),node("strong",r.id+" — "+short(r)),description(r));section.append(line);}}
    content.append(section);
   }
  }
  host.replaceChildren(node("h2","Advancement Planning"),node("p","Last Advancement Import: "+importDate,"small"),node("p","Planning from the latest Scoutbook import only. Unreported scouts and requirements are excluded."+(missing?" "+missing+" active scouts have no verified current import.":""),"small"),controls,toolbar,summary,content);
 }
 async function open(){
  clear();active=true;view="requirements";sort="count";descending=true;
  const ticket=seq,unit=getUnit(),generation=getGeneration();host.append(node("h2","Advancement Planning"),node("p","Loading advancement…"));
  try{
   const {data,error}=await client.rpc("get_toolbox_advancement_planning",{p_unit_id:unit});
   if(ticket!==seq||unit!==getUnit()||generation!==getGeneration()||!active)return;
   if(error||!data||!Array.isArray(data.scouts))throw Error("Unable to load advancement");
   importDate=data.uploaded_at?new Date(data.uploaded_at).toLocaleString():"No import available";
   scouts=data.scouts;missing=Math.max(0,data.active_count-scouts.length);rows=model.requirementNeeds(scouts,window.BasecampScoutbookOverlay,categories);
   render();
  }catch{if(ticket===seq&&active)host.replaceChildren(node("h2","Advancement Planning"),node("p","Unable to load advancement data. Check access or retry."),button("Retry",open));}
 }
 return {open,close:clear};
};
