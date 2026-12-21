"use strict";
// Consume only explicitly published, current Scoutbook snapshots. Missing rows
// are unknown; they must never be inferred to be incomplete.
(function(root){
  const ranks=["Scout","Tenderfoot","Second Class","First Class"];
  function requirementNeeds(scouts,overlay,categories){
    const grouped=new Map();
    for(const scout of scouts){
      if(!scout || scout.current_report!==true || !scout.snapshot)continue;
      const data=overlay.model(scout.snapshot);
      if(!data)continue;
      const highest=Math.max(ranks.indexOf(data.highest),ranks.indexOf(data.reported));
      for(let index=0;index<ranks.length;index++){
        const rank=ranks[index],record=data.rankData.get(rank);
        if(!record || record.earned || index<=highest || ["Star","Life","Eagle"].includes(data.highest) || ["Star","Life","Eagle"].includes(data.reported))continue;
        for(const row of record.rows.values()){
          const source=scout.snapshot.rank_rows.filter(x=>x[0]===rank&&x[1]===row.id);
          if(!source.every(x=>typeof x[3]==="string"&&/^[_\s]*$/.test(x[3])) || row.date || categories.category(rank,row.id)===undefined)continue;
          const key=rank+"|"+row.id;
          if(!grouped.has(key))grouped.set(key,{rank,id:row.id,category:categories.category(rank,row.id),label:row.label||"Requirement "+row.id,scouts:[]});
          if(!grouped.get(key).scouts.some(s=>s.id===scout.id))grouped.get(key).scouts.push({id:scout.id,name:scout.name,patrol:scout.patrol});
        }
      }
    }
    return [...grouped.values()].sort((a,b)=>b.scouts.length-a.scouts.length||ranks.indexOf(a.rank)-ranks.indexOf(b.rank)||a.id.localeCompare(b.id,undefined,{numeric:true}));
  }
  const api={requirementNeeds};
  if(typeof module!=="undefined"&&module.exports)module.exports=api;
  if(root)root.BasecampAdvancementPlanningModel=api;
})(typeof window!=="undefined"?window:null);
