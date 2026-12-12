"use strict";
// Public-only, bounded, read-only GitHub health collector. No token, no uploads,
// no billing or private security API calls. Only aggregate fields are retained.
const REPO="bsatroop120/troop120-toolbox";
const API="https://api.github.com/repos/"+REPO;
const SITE="https://bsatroop120.github.io/troop120-toolbox/";
const int=v=>Number.isSafeInteger(v)&&v>=0?v:null;
const sha=v=>typeof v==="string"&&/^[a-f0-9]{40}$/.test(v)?v:null;
const date=v=>typeof v==="string"&&Number.isFinite(Date.parse(v))?new Date(v).toISOString():null;
async function get(url,fetcher=fetch){
 try{
  const response=await fetcher(url,{headers:{"Accept":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"},signal:AbortSignal.timeout(10000),redirect:"error"});
  if(!response.ok)return null;
  return await response.json();
 }catch{return null;}
}
function workflowCounts(data){
 if(!Array.isArray(data?.workflow_runs))return null;
 const counts={successful:0,failed:0,pending:0,other:0};
 for(const run of data.workflow_runs){
  if(run?.status!=="completed")counts.pending++;
  else if(run.conclusion==="success")counts.successful++;
  else if(["failure","timed_out","action_required","startup_failure"].includes(run.conclusion))counts.failed++;
  else counts.other++;
 }
 return counts;
}
function artifactBytes(data){
 if(!Array.isArray(data?.artifacts)||int(data.total_count)===null||data.total_count!==data.artifacts.length)return null;
 let total=0;
 for(const a of data.artifacts){
  if(a?.expired===true)continue;
  const n=int(a?.size_in_bytes);
  if(n===null||typeof a?.expired!=="boolean"||!Number.isSafeInteger(total+n))return null;
  total+=n;
 }
 return total;
}
async function httpStatus(fetcher){
 try{const r=await fetcher(SITE,{method:"HEAD",redirect:"manual",signal:AbortSignal.timeout(10000)});return int(r.status)>=100&&r.status<=599?r.status:null;}catch{return null;}
}
async function docsTree(commit,fetcher){
 if(!sha(commit))return null;
 const c=await get(API+"/git/commits/"+commit,fetcher);
 if(!sha(c?.tree?.sha))return null;
 const t=await get(API+"/git/trees/"+c.tree.sha,fetcher);
 const docs=t?.truncated===false&&Array.isArray(t.tree)?t.tree.find(v=>v.path==="docs"&&v.type==="tree"):null;
 return sha(docs?.sha);
}
async function deployedPages(deployments,main,fetcher){
 const result={last_deployed_at:null,pages_sync:null,pages_source_bytes:null};
 if(!Array.isArray(deployments)||!sha(main?.commit?.sha))return result;
 // Bound the lookup. A successful workflow can legitimately skip publication;
 // compare the deployed docs tree rather than the main commit hash.
 for(const d of deployments.slice(0,10)){
  if(!Number.isSafeInteger(d?.id)||d.id<=0||!sha(d.sha))continue;
  const statuses=await get(API+"/deployments/"+d.id+"/statuses?per_page=1",fetcher);
  if(!Array.isArray(statuses)||statuses[0]?.state!=="success")continue;
  result.last_deployed_at=date(statuses[0].created_at);
  const [current,previous]=await Promise.all([docsTree(main.commit.sha,fetcher),docsTree(d.sha,fetcher)]);
  if(current&&previous)result.pages_sync=current===previous?"in_sync":"out_of_sync";
  if(previous){
   const t=await get(API+"/git/trees/"+previous+"?recursive=1",fetcher);
   if(t?.truncated===false&&Array.isArray(t.tree)){
    let size=0,ok=true;
    for(const e of t.tree){if(e.type==="tree")continue;if(e.type!=="blob"||int(e.size)===null||!Number.isSafeInteger(size+e.size)){ok=false;break;}size+=e.size;}
    if(ok)result.pages_source_bytes=size;
   }
  }
  break;
 }
 return result;
}
async function collect(fetcher=fetch,now=new Date()){
 const metadata=await get(API,fetcher);
 if(metadata?.private!==false||metadata.full_name!==REPO)throw Error("Public repository identity not verified; collection stopped.");
 const [runs,publish,artifacts,status,cache,deployments,main,site_http_status]=await Promise.all([
  get(API+"/actions/runs?branch=main&per_page=100",fetcher),
  get(API+"/actions/workflows/publish-pages.yml/runs?branch=main&event=push&per_page=20",fetcher),
  get(API+"/actions/artifacts?per_page=100",fetcher),
  get("https://www.githubstatus.com/api/v2/status.json",fetcher),
  get(API+"/actions/cache/usage",fetcher),
  get(API+"/deployments?environment=github-pages&per_page=10",fetcher),
  get(API+"/branches/main",fetcher),httpStatus(fetcher)
 ]);
 const pages=await deployedPages(deployments,main,fetcher);
 const list=Array.isArray(publish?.workflow_runs)?publish.workflow_runs:null;
 const latest=list?.[0]||null;
 const conclusion=latest?.status==="completed"&&["success","failure","cancelled","skipped","timed_out","action_required","startup_failure","neutral"].includes(latest.conclusion)?latest.conclusion:latest&&latest.status!=="completed"?"pending":null;
 const provider=["none","minor","major","critical","maintenance"].includes(status?.status?.indicator)?status.status.indicator:null;
 return {day:now.toISOString().slice(0,10),measured_at:now.toISOString(),repository_kb:int(metadata.size),workflow_counts:workflowCounts(runs),workflow_window:"Latest 100 main-branch runs",latest_publish_workflow:conclusion,latest_publish_workflow_at:date(latest?.updated_at),artifact_bytes:artifactBytes(artifacts),cache_bytes:cache?.full_name===REPO?int(cache.active_caches_size_in_bytes):null,github_status:provider,site_http_status,...pages};
}
module.exports={collect,workflowCounts,artifactBytes,deployedPages};
if(require.main===module)collect().then(v=>process.stdout.write(JSON.stringify(v)+"\n")).catch(e=>{console.error(e.message);process.exitCode=1;});
