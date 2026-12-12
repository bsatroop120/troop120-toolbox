"use strict";
// Store only validated public aggregate telemetry, never arbitrary API payloads.
const fs=require("node:fs");
const {normalizeGithubHistory,normalizeGithubRow}=require("../docs/system-health-v1.js");
function mergeHistory(previous,sample){
 const p=normalizeGithubHistory(previous),r=normalizeGithubRow(sample);
 if(!p||!r)throw Error("Invalid GitHub telemetry; refusing to write");
 const cutoff=Date.parse(r.day)-399*86400000;
 if(p.history.some(x=>x.day>r.day))throw Error("Collection date precedes existing history");
 const rows=p.history.filter(x=>x.day!==r.day&&Date.parse(x.day)>=cutoff);
 rows.push(r);
 return {version:1,history:rows.sort((a,b)=>a.day.localeCompare(b.day)).slice(-400)};
}
module.exports={mergeHistory};
if(require.main===module){
 const [file,sampleFile]=process.argv.slice(2);
 if(!file||!sampleFile)throw Error("History and sample paths are required");
 const previous=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,"utf8")):{version:1,history:[]};
 const sample=JSON.parse(fs.readFileSync(sampleFile,"utf8"));
 const output=JSON.stringify(mergeHistory(previous,sample))+"\n";
 if(Buffer.byteLength(output)>500000)throw Error("History exceeds size budget");
 fs.writeFileSync(file+".tmp",output);fs.renameSync(file+".tmp",file);
}
