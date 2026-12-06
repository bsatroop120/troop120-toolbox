"use strict";
/* Pure inventory projections, shared by desktop and mobile. No client-side writes or permissions. */
(function(root,factory){
 const model=factory(); if(typeof module==="object"&&module.exports)module.exports=model; else root.BasecampQuartermasterModel=model;
})(typeof globalThis==="object"?globalThis:this,()=>{
 const statuses={"available":"Available","checked-out":"Checked Out","needs-repair":"Needs Repair","missing":"Missing","retired":"Retired"};
 const conditions={excellent:"Excellent",good:"Good",fair:"Fair",poor:"Poor",broken:"Broken"};
 const active=a=>a.status!=="retired";
 const eligible=a=>a.status==="available"&&a.condition!=="broken";
 const easternDate=(date=new Date())=>{const p=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(date).map(x=>[x.type,x.value]));return p.year+"-"+p.month+"-"+p.day;};
 const overdue=(a,today=easternDate())=>a.status==="checked-out"&&!!a.checkout?.expected_return&&a.checkout.expected_return<today;
 const totals=assets=>{const out={total:0,available:0,"checked-out":0,"needs-repair":0,missing:0,retired:0};for(const a of assets){if(active(a))out.total++;if(Object.hasOwn(out,a.status))out[a.status]++;}return out;};
 const clean=x=>String(x??"").trim().toLowerCase();
 const filter=(data,f={},today=easternDate())=>{
  const groups=new Map(data.groups.map(g=>[g.id,g]));
  const cats=new Map(data.categories.map(c=>[c.id,c]));
  return data.assets.filter(a=>{
   const g=groups.get(a.group_id)||{},c=cats.get(g.category_id)||{};
   return (f.status==="retired"?a.status==="retired":active(a)&&(!f.status||f.status===a.status))&&
   (!f.q||[g.name,g.brand,g.model,a.asset_id].some(s=>clean(s).includes(clean(f.q))))&&
   (!f.category||g.category_id===f.category)&&(!f.condition||a.condition===f.condition)&&
   (!f.patrol||(f.patrol==="troop"?!a.patrol_id:a.patrol_id===f.patrol))&&
   (!f.recipient||[a.checkout?.recipient_type,a.checkout?.recipient_id??a.checkout?.recipient_name].join(":")===f.recipient)&&
   (!f.event||a.checkout?.event_key===f.event)&&(!f.overdue||overdue(a,today));
  });
 };
 const groupRows=(data,rows,sort="name")=>{
  const map=new Map();for(const a of rows){if(!map.has(a.group_id))map.set(a.group_id,[]);map.get(a.group_id).push(a);}
  const list=data.groups.filter(g=>map.has(g.id)).map(g=>({group:g,assets:map.get(g.id).sort((a,b)=>a.asset_id.localeCompare(b.asset_id,undefined,{numeric:true})),counts:totals(map.get(g.id))}));
  const desc=sort.startsWith("-"),key=desc?sort.slice(1):sort;
  list.sort((a,b)=>{const d=key==="name"?a.group.name.localeCompare(b.group.name):((a.counts[key]??0)-(b.counts[key]??0));return (desc?-d:d)||a.group.name.localeCompare(b.group.name);});return list;
 };
 const historyFilter=(data,rows,f={})=>{
  const byAsset=new Map(data.assets.map(a=>[a.id,a])),byGroup=new Map(data.groups.map(g=>[g.id,g]));
  return rows.filter(h=>{
   const a=byAsset.get(h.asset_uuid),g=byGroup.get(a?.group_id),d=h.details||{},before=h.before_state||{},after=h.after_state||{};
   const day=easternDate(new Date(h.occurred_at));
   return (!f.asset||h.asset_uuid===f.asset)&&(!f.category||(d.category_id??g?.category_id)===f.category)&&(!f.action||h.action===f.action)&&
    (!f.from||day>=f.from)&&(!f.to||day<=f.to)&&(!f.patrol||[before.patrol_id,after.patrol_id].includes(f.patrol)||(f.patrol==="troop"&&(!before.patrol_id||!after.patrol_id)))&&
    (!f.event||d.checkout?.event_key===f.event);
  });
 };
 return {statuses,conditions,active,eligible,easternDate,overdue,totals,filter,groupRows,historyFilter};
});
