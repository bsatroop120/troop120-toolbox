"use strict";
window.createBasecampMeritLibrary=function({client,el,getScope}){
 const E=window.BasecampMeritBadgeEditions;
 const node=(tag,value)=>{const n=document.createElement(tag);n.textContent=value;return n;};
 let seq=0,rows=[];
 function reset(){
  seq++;rows=[];
  for(const id of ["status","missing","history","list","pending"])el("mb-library-"+id).replaceChildren();
  el("mb-library-search").value="";
  el("mb-library-check").hidden=el("mb-library-approve").hidden=true;
 }
 function render(){
  const query=el("mb-library-search").value.trim().toLowerCase();
  const list=el("mb-library-list");list.replaceChildren();
  for(const b of rows){
   if(![b.title,b.edition,b.effective_from].join(" ").toLowerCase().includes(query))continue;
   const item=document.createElement("details");item.className="mb-catalog-item";
   item.append(node("summary",b.title+" · "+b.effective_from+(E.expired(b.id)?" · Closed":b.current?"":" · Historical")));
   item.addEventListener("toggle",()=>{
    if(!item.open||item.childElementCount>1)return;
    const link=node("a","Official Requirements");link.className="mb-official";link.href=E.official(b);link.target="_blank";link.rel="noopener noreferrer";item.append(link);
    for(const q of b.requirements)item.append(node("p",q.number+" — "+(q.description||q.hint)));
   });list.append(item);
  }
 }
 async function open(){
  reset();const s=getScope(),t=seq;if(!s)return;
  const valid=()=>{const c=getScope();return c&&seq===t&&c.unit===s.unit&&c.actor===s.actor&&c.generation===s.generation&&!el("merit-badge-library-panel").hidden;};
  el("mb-library-check").hidden=el("mb-library-approve").hidden=!!s.readOnly;
  const status=el("mb-library-status");status.textContent="Loading catalog…";
  const get=async name=>{const r=await fetch("./merit-badge-"+name+"-v1.json",{credentials:"omit",cache:"no-cache"});if(!r.ok)throw Error();return r.json();};
  const [a,b,c,report,db,counts]=await Promise.all([get("catalog"),get("history"),get("study"),get("source-metadata"),s.readOnly?Promise.resolve(null):Promise.resolve(client.rpc("get_toolbox_merit_badge_library_admin",{p_unit_id:s.unit})),Promise.resolve(client.rpc("get_toolbox_mb_report_editions",{p_unit_id:s.unit}))].map(p=>p.catch(()=>null)));
  if(!valid())return;
  const data=db&&!db.error?db.data:null;
  rows=[...(a?.badges||[]).map(x=>({...x,current:true})),...(b?.badges||[])].map(x=>E.study(x,c)).sort((x,y)=>x.title.localeCompare(y.title)||y.effective_from.localeCompare(x.effective_from));
  render();
  const pending=report?.official?.pending,missing=a&&b&&Array.isArray(counts?.data)?counts.data.filter(m=>rows.filter(x=>x.id===m.badge_key&&x.effective_from.slice(0,4)===m.edition_year&&!E.expired(x.id)).length!==1):null;
  status.textContent=["Active badges: "+(a?.badges.filter(x=>!E.expired(x.id)).length??"unavailable"),"Pending updates: "+(pending?.length??"unverified"),"Discrepancy groups: "+(missing?.length??"unavailable"),"Last successful official check on file: "+(report?.official?.checked||"unavailable")].join(" · ");
  if(!c||!a||!b)status.append(" Catalog data incomplete.");
  const show=(id,items,fmt,empty)=>{const box=el("mb-library-"+id);if(!items?.length)box.append(node("p",items?empty:"Unavailable"));else for(const x of items)box.append(node("p",fmt(x)));};
  show("missing",missing,m=>m.badge_key+" · "+(m.edition_year||"Unknown edition")+" · "+m.affected+" reports","No missing editions reported.");
  show("pending",pending,m=>[m.id,m.kind,m.edition,...(m.removed||[]).map(x=>"Removed "+x),...(m.changes||[]).map(x=>x.number+" "+x.summary)].filter(Boolean).join(" · "),"No pending changes on file.");
  show("history",data?.history||[],h=>new Date(h.applied_at).toLocaleString()+" · "+h.added_count+" added · "+h.changed_count+" changed","No previous unit syncs.");
 }
 el("mb-library-search").addEventListener("input",render);
 return {open,reset};
};
