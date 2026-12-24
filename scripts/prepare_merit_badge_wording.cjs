"use strict";
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),vm=require("node:vm");
const root=path.resolve(__dirname,".."),read=f=>JSON.parse(fs.readFileSync(f,"utf8")),doc=f=>read(path.join(root,"docs",f));
const definitions=[...doc("merit-badge-catalog-v1.json").badges,...doc("merit-badge-history-v1.json").badges];
const expectedHash="5c618f5d5e323c4b4c4781d0891f6c516b568e0afa7516c0ef4a6d8abb4706da",expectedCount=139;
const context={window:{}};vm.runInNewContext(fs.readFileSync(path.join(root,"docs/merit-badge-editions-v1.js"),"utf8"),context);
const E=context.window.BasecampMeritBadgeEditions,key=s=>String(s||"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,""),compact=s=>key(s).replace(/-/g,"");
const normalized=s=>String(s||"").normalize("NFKC").replace(/[\u00ad\u0007]/g,"").replace(/\s+/g," ").trim();
function build(sourceDir){
 const source=read(path.join(sourceDir,"requirements-review-source-verified.json")),original=fs.readFileSync(path.join(sourceDir,"MB Req list edited.txt"),"utf8");
 if(crypto.createHash("sha256").update(original).digest("hex")!==expectedHash||source.source_sha256!==expectedHash)throw Error("Supplied TXT changed; approve the new file before publishing.");
 const provided_badges=source.badges.map(b=>({id:definitions.find(x=>compact(x.title)===compact(b.catalog_title))?.id||key(b.catalog_title),title:b.title,body:b.body,preamble:b.preamble||""}));
 const editions={};
 for(const b of source.badges){const candidates=b.source_exact_catalog_candidates||[];if(candidates.length!==1)continue;
  const id=candidates[0],definition=definitions.find(x=>x.edition===id),draft=path.join(sourceDir,"verified-edition-drafts",id+".json");if(!definition||!fs.existsSync(draft))continue;
  const rows=read(draft);if(Array.isArray(rows)&&rows.length===definition.requirements.length&&rows.every((r,i)=>r.id===definition.requirements[i].id&&r.number===definition.requirements[i].number&&r.number===b.requirements[i]?.number&&normalized(r.description)===normalized(b.requirements[i]?.text)))editions[id]={effective_from:definition.effective_from,rows};
 }
 return {schema:1,publication:{status:"pending",permission_reference:null,source_scope:"user-supplied-txt"},source_sha256:source.source_sha256,source_badge_count:provided_badges.length,provided_badges,editions};
}
function validateRelease(manifest){
 const supplied=manifest.provided_badges,approved=!!E.approvedMaster(manifest)&&manifest.publication.source_scope==="user-supplied-txt";
 const sourceValid=manifest.source_sha256===expectedHash&&manifest.source_badge_count===expectedCount&&Array.isArray(supplied)&&supplied.length===expectedCount&&new Set(supplied.map(b=>b.id)).size===expectedCount&&supplied.every(b=>typeof b.title==="string"&&b.title.trim()&&typeof b.body==="string"&&b.body.trim());
 const invalid=[];for(const id of Object.keys(manifest.editions||{})){const definition=definitions.find(b=>b.edition===id);if(!definition||!E.masterWording(definition,manifest))invalid.push(id);}
 return {approved,sourceValid,provided_badges:Array.isArray(supplied)?supplied.length:0,exact_editions:Object.keys(manifest.editions||{}).length,invalid,ready:approved&&sourceValid&&invalid.length===0};
}
function stage(sourceDir,output){
 const absolute=path.resolve(output),rel=path.relative(root,absolute);if(!rel.startsWith(".."+path.sep))throw Error("Private staging output must be outside the repository.");
 const data=build(sourceDir);fs.writeFileSync(absolute,JSON.stringify(data,null,2)+"\n");return {provided_badges:data.provided_badges.length,exact_editions:Object.keys(data.editions).length};
}
module.exports={stage,build,validateRelease};
if(require.main===module){
 const [mode,a,b]=process.argv.slice(2);
 if(mode==="--stage"&&a&&b)console.log(JSON.stringify(stage(a,b)));
 else if(mode==="--check-release"){const m=doc("merit-badge-wording-v1.json"),result=validateRelease(m);if(a){const p=build(a);result.source_exact=JSON.stringify(p.provided_badges)===JSON.stringify(m.provided_badges)&&JSON.stringify(p.editions)===JSON.stringify(m.editions);result.ready=result.ready&&result.source_exact;}console.log(JSON.stringify(result));if(!result.ready)process.exitCode=1;}
 else throw Error("Use --stage PRIVATE_DIR PRIVATE_OUTPUT or --check-release [PRIVATE_DIR].");
}
