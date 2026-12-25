"use strict";
const fs=require("node:fs"),{promisify}=require("node:util"),exec=promisify(require("node:child_process").execFile);
const {prompt}=require("./build_mb_study.cjs");
const hash=s=>require("node:crypto").createHash("sha256").update(s).digest("hex");
const clean=s=>s.replace(/<[^>]*>/g," ").replace(/&(?:nbsp|#160);/ig," ").replace(/&amp;/g,"&").replace(/&#(?:8217|39);/g,"'").replace(/\s+/g," ").trim();
async function get(path){
 const cache=process.argv[2]&&require("node:path").join(process.argv[2],hash(path)+".html");
 if(cache&&fs.existsSync(cache))return fs.readFileSync(cache,"utf8");
 const {stdout}=await exec("curl",["--fail","--silent","--show-error","--location","--proto","=https","--max-time","28","--retry","1","https://www.scouting.org/"+path],{maxBuffer:8*1024*1024});
 if(cache)fs.writeFileSync(cache,stdout);
 return stdout;
}
function parse(html){
 const ids={},rows=[];
 for(const m of html.matchAll(/<(div|li) class=["']mb-requirement-(parent|child) (?:mb-parent-(\d+) )?mb-requirement-id-(\d+)["']>([\s\S]*?)(?=<\/(?:div|li)>|<ul\b|<i>\s*Resources?:)/gi)){
  let raw=clean(m[5]);
  if(m[3]&&/^[^(]*\(\d+\)\([a-z]\)/i.test(raw)&&ids[m[3]]?.endsWith(raw.split(")")[0]+")"))raw=raw.slice(raw.indexOf(")")+1);
  const n=raw.match(/^(?:([0-9]+)(?:\s*\.|(?=\s))|Option\s+([a-z])\b|\(([a-z0-9]+)\)|([a-z])\.)\s*/i);
  if(!n&&!m[3])continue;
  if(!n||m[3]&&!ids[m[3]])throw Error("Unrecognized numbering");
  const part=n[1]||n[2]||n[3]||n[4],number=ids[m[4]]=(ids[m[3]]||"")+(m[3]&&/^\d+$/.test(part)?"("+part+")":part);
  const t=raw.slice(n[0].length);
  rows.push({number,hash:hash(t),summary:prompt(t)});
 }
 if(!rows.length||new Set(rows.map(x=>x.number)).size!==rows.length)throw Error("Missing or duplicate rows");
 return rows;
}
async function main(){
 const file="docs/merit-badge-source-metadata-v1.json",old=JSON.parse(fs.readFileSync(file)),prev=old.official?.badges||{};
 const catalog=require("../docs/merit-badge-catalog-v1.json").badges;
 const index=await get("skills/merit-badges/all/");
 const featured=[...index.matchAll(/elementor-heading-title[^>]*><a href=["']https:\/\/www.scouting.org\/merit-badges\/([a-z-]+)\//g)].map(m=>m[1]);
 const linked=catalog.filter(b=>index.includes('href="/merit-badges/'+b.id+'/">')).map(b=>b.id);
 const ids=[...new Set([...featured,...linked])].sort();
 if(ids.length<catalog.length*.95)throw Error("Incomplete index");
 const badges={},pending=[],errors=[],queue=ids.slice();
 async function worker(){
  while(queue.length){
   const id=queue.shift();
   try{
    const rows=parse(await get("merit-badges/"+id+"/"));
    const b=catalog.find(x=>x.id===id),before=prev[id]||{},current=Object.fromEntries(rows.map(x=>[x.number,x.hash]));
    const mismatch=b&&b.requirements.some(q=>!current[q.number]);
    const prior=old.official?.pending?.find(x=>x.id===id);
    const changes=rows.filter(x=>!b||(!prev[id]? !b.requirements.some(q=>q.number===x.number):before[x.number]!==x.hash)).map(({number,summary})=>({number,summary}));
    const removed=Object.keys(before).filter(k=>!current[k]);
    badges[id]=current;
    if(!b||mismatch||changes.length||removed.length||prior){
     const proposals=new Map((prior?.changes||[]).map(x=>[x.number,x]));
     for(const x of changes)proposals.set(x.number,x);
     for(const k of removed)proposals.delete(k);
     pending.push({id,kind:!b?"Listing to verify":mismatch?"Numbering review":"Modified",edition:b?.edition,
      changes:[...proposals.values()],removed:[...new Set([...(prior?.removed||[]),...removed])].filter(k=>!current[k])});
    }
   }catch(e){errors.push([id,e.message.slice(0,80)]);}
  }
 }
 await Promise.all(Array.from({length:4},worker));
 for(const b of catalog)if(!ids.includes(b.id))pending.push({id:b.id,kind:"Possible discontinuation",edition:b.edition});
 console.log(ids.length,"listed",Object.keys(badges).length,"parsed",errors.length,"errors",errors.slice(0,5));
 if(errors.length)throw Error("Incomplete scan. No catalog changes.");
 const official={checked:new Date().toISOString(),badges:Object.fromEntries(ids.map(id=>[id,badges[id]])),pending:pending.sort((a,b)=>a.id.localeCompare(b.id))};
 fs.writeFileSync(file,JSON.stringify({schema:1,official})+"\n");
}
module.exports={parse};
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
