"use strict";
// Private bulk preparation and explicit pre-release validation. No wording is fetched.
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),vm=require("node:vm");
const root=path.resolve(__dirname,".."),read=f=>JSON.parse(fs.readFileSync(f,"utf8")),doc=f=>read(path.join(root,"docs",f));
const definitions=[...doc("merit-badge-catalog-v1.json").badges,...doc("merit-badge-history-v1.json").badges,...doc("merit-badge-2026-reference-v1.json").badges];
const context={window:{}};vm.runInNewContext(fs.readFileSync(path.join(root,"docs/merit-badge-editions-v1.js"),"utf8"),context);
const E=context.window.BasecampMeritBadgeEditions,key=s=>String(s||"").toLowerCase().replace(/[^a-z0-9]/g,"");
const normalized=s=>String(s||"").normalize("NFKC").replace(/[\u00ad\u0007]/g,"").replace(/\s+/g," ").trim();
const exactRows=(definition,rows)=>Array.isArray(rows)&&rows.length===definition.requirements.length&&new Set(rows.map(r=>r.id)).size===rows.length&&definition.requirements.every((q,i)=>rows[i]?.id===q.id&&rows[i]?.number===q.number&&typeof rows[i]?.description==="string"&&!!rows[i].description.trim());
function eligible(today){
 const catalog=new Map();
 for(const b of definitions){if(E.expired(b.id,today))continue;const before=catalog.get(b.edition);
  if(before&&JSON.stringify(before.requirements.map(q=>[q.id,q.number]))!==JSON.stringify(b.requirements.map(q=>[q.id,q.number])))throw Error("Conflicting structure: "+b.edition);
  catalog.set(b.edition,b);
 }
 return catalog;
}
function sourceExceptions(catalog,today){
 const metadata=doc("merit-badge-source-metadata-v1.json"),rows=[];
 const byName=new Map();for(const b of catalog.values()){const k=key(b.title);if(!byName.has(k))byName.set(k,[]);byName.get(k).push(b);}
 for(const b of metadata.badges){if(E.expired(b.title==="Citizenship in Society"?"citizenship-in-society":"",today))continue;
  for(const v of b.versions){const matches=(byName.get(key(b.title))||[]).filter(x=>Number(String(x.effective_from).slice(0,4))===v.year);if(matches.length!==1)rows.push({title:b.title,year:v.year,matching_editions:matches.map(x=>x.edition)});}
 }
 return rows;
}
function stage(sourceDir,output,today){
 const absolute=path.resolve(output),rel=path.relative(root,absolute);if(!rel.startsWith(".."+path.sep))throw Error("Private staging output must be outside the repository.");
 const source=read(path.join(sourceDir,"requirements-review-source-verified.json")),original=fs.readFileSync(path.join(sourceDir,"MB Req list edited.txt"),"utf8");
 if(crypto.createHash("sha256").update(original).digest("hex")!==source.source_sha256)throw Error("Staged TXT source changed; review again.");
 const catalog=eligible(today),editions={},provisional=[],candidateDrafts={},currentIds=new Set(doc("merit-badge-catalog-v1.json").badges.map(b=>b.edition)),changed=new Set(doc("merit-badge-2026-reference-v1.json").changed_badges.map(key)),meta=doc("merit-badge-source-metadata-v1.json").badges;
 for(const b of source.badges){
  const candidates=b.source_exact_catalog_candidates||[];
  if(candidates.length===1&&catalog.has(candidates[0])){
   const id=candidates[0],definition=catalog.get(id),file=path.join(sourceDir,"verified-edition-drafts",id+".json");
   if(fs.existsSync(file)){
    const rows=read(file),sourceRows=b.requirements;
    if(exactRows(definition,rows)&&rows.every((r,i)=>r.number===sourceRows[i]?.number&&normalized(r.description)===normalized(sourceRows[i]?.text))){editions[id]={effective_from:definition.effective_from,rows};continue;}
   }
  }
  // The official 2025 comparison and date-range review can prioritize candidates,
  // but cannot substitute for a verified edition-level wording match.
  const sourceBadge=meta.find(x=>key(x.title)===key(b.catalog_title));
  const possible=(b.edition_candidates||[]).filter(c=>{const d=catalog.get(c.edition);if(!d||b.official_2025_comparison!==1)return false;return sourceBadge?.versions.some(v=>{
   const range=String(v.display_range||"").match(/^In effect from (\d{4}) - (present|\d{4})$/i);
   return range&&Number(range[1])<2025&&(range[2]==="present"||Number(range[2])>=2025)&&v.year===Number(String(d.effective_from).slice(0,4))&&v.numbered_entries===d.requirements.length;
  });});
  if(possible.length===1){const definition=catalog.get(possible[0].edition),rows=definition.requirements.map((q,i)=>({id:q.id,number:q.number,description:b.requirements[i]?.text}));if(exactRows(definition,rows)&&rows.every((q,i)=>q.number===b.requirements[i]?.number))candidateDrafts[definition.edition]={effective_from:definition.effective_from,rows,status:"needs-secondary-edition-review"};}
  provisional.push({title:b.title,official_2026_change:changed.has(key(b.catalog_title)),possible_2025_editions:possible.map(c=>c.edition),exact_source_matches:candidates,review_status:b.review_status});
 }
 const gaps=sourceExceptions(catalog,today);
 const pending={schema:1,publication:{status:"pending",permission_reference:null},source_sha256:source.source_sha256,editions,review:{eligible_catalog_editions:catalog.size,verified_drafts:Object.keys(editions).length,verified_current_drafts:Object.keys(editions).filter(id=>currentIds.has(id)).length,source_version_exceptions:gaps,pending_editions:[...catalog.keys()].filter(id=>!Object.hasOwn(editions,id)),provisional,candidate_drafts:candidateDrafts}};
 fs.writeFileSync(absolute,JSON.stringify(pending,null,2)+"\n");
 return {source_badges:source.badges.length,eligible_catalog_editions:catalog.size,verified_drafts:pending.review.verified_drafts,verified_current_drafts:pending.review.verified_current_drafts,pending_catalog_editions:pending.review.pending_editions.length,source_version_exceptions:gaps.length,prioritized_2025_candidates:Object.keys(candidateDrafts).length};
}
function validateRelease(manifest,today){
 const catalog=eligible(today),gaps=sourceExceptions(catalog,today);
 const missing=[...catalog.values()].filter(b=>!E.masterWording(b,manifest)).map(b=>b.edition);
 const unexpected=Object.keys(manifest.editions||{}).filter(id=>!catalog.has(id));
 return {approved:!!E.approvedMaster(manifest),eligible_catalog_editions:catalog.size,missing,unexpected,source_version_exceptions:gaps,ready:!!E.approvedMaster(manifest)&&!missing.length&&!unexpected.length&&!gaps.length};
}
module.exports={stage,eligible,validateRelease,exactRows};
if(require.main===module){
 const [mode,a,b]=process.argv.slice(2);
 if(mode==="--stage"&&a&&b){console.log(JSON.stringify(stage(a,b),null,2));}
 else if(mode==="--check-release"){const result=validateRelease(doc("merit-badge-wording-v1.json"));console.log(JSON.stringify({approved:result.approved,eligible_catalog_editions:result.eligible_catalog_editions,missing:result.missing.length,unexpected:result.unexpected.length,source_version_exceptions:result.source_version_exceptions.length,ready:result.ready}));if(!result.ready)process.exitCode=1;}
 else throw Error("Use --stage PRIVATE_SOURCE_DIR PRIVATE_OUTPUT or --check-release.");
}
