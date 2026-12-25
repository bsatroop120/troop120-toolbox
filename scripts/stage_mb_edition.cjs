"use strict";
// Local, review-branch only. This command cannot merge or deploy anything.
// node scripts/stage_mb_edition.cjs badge-id YYYY-MM-DD "Reviewed title"
const fs=require("node:fs"),assert=require("node:assert/strict");
const paths=["catalog","history","study","source-metadata"].map(k=>"docs/merit-badge-"+k+"-v1.json");
function prepare([catalog,history,study,source],id,date,title){
 assert(/^[a-z0-9-]{2,100}$/.test(id)&&title?.trim()&&title.length<=120);
 assert(/^\d{4}-\d\d-\d\d$/.test(date)&&new Date(date).toISOString().slice(0,10)===date,"Verified effective date required");
 const pending=source.official.pending.find(p=>p.id===id),edition=id+"-"+date.slice(0,4);
 assert(pending&&pending.kind!=="Possible discontinuation"&&!study.editions[edition],"Review missing, discontinued or overlapping edition manually");
 const old=catalog.badges.find(x=>x.id===id),prior=study.editions[old?.edition];
 if(old)assert(old.effective_from<date&&prior,"Cannot replace a newer edition");
 const drafts=new Map(pending.changes.map(x=>[x.number,x.summary]));
 const previous=new Map(Object.values(prior?.rows||[]));
 const rows={},requirements=[],byNumber=new Map(),counts=new Map();
 const numbers=Object.keys(source.official.badges[id]);
 assert(numbers.length>0&&numbers.length<=400);
 for(const number of numbers){
  const parts=number.match(/^\d+|[a-z]|\(\d+\)/gi);
  assert(parts&&parts.join("")===number&&parts.length<=16,"Review unusual numbering manually");
  const parent=parts.slice(0,-1).join(""),depth=parts.length-1;
  assert(!parent||byNumber.has(parent),"Unknown parent "+parent);
  const position=(counts.get(parent)||0)+1;counts.set(parent,position);
  const key=parent?byNumber.get(parent)+"."+position:number;
  const cue=drafts.get(number)||previous.get(number);
  assert(cue?.trim()&&!rows[key],"Missing cue or conflicting number "+number);
  byNumber.set(number,key);rows[key]=[number,cue];
  requirements.push({id:key,number,depth,hint:"Review the official requirement with your counselor."});
 }
 const url="https://www.scouting.org/merit-badges/"+id+"/";
 if(old){history.badges.push(old);catalog.badges=catalog.badges.filter(x=>x!==old);}
 catalog.badges.push({id,title,edition,effective_from:date,source_url:url,requirements});
 catalog.badges.sort((a,b)=>a.title.localeCompare(b.title));
 study.editions[edition]={badge:id,date,url,rows};
 source.official.pending=source.official.pending.filter(x=>x.id!==id);
}
module.exports={prepare};
if(require.main===module){
 const raw=paths.map(p=>fs.readFileSync(p,"utf8")),data=raw.map(x=>JSON.parse(x));
 prepare(data,...process.argv.slice(2));
 paths.forEach((p,i)=>fs.writeFileSync(p,JSON.stringify(data[i],null,raw[i].trim().includes("\n")?2:0)+"\n"));
}
