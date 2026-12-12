"use strict";
// Public-only, bounded, read-only GitHub health collector. No token, no uploads,
// no billing or private security API calls. Persistence is a separate concern.
const REPO="bsatroop120/troop120-toolbox";
const API="https://api.github.com/repos/"+REPO;
const int=v=>Number.isSafeInteger(v)&&v>=0?v:null;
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
async function collect(fetcher=fetch,now=new Date()){
 const metadata=await get(API,fetcher);
 if(metadata?.private!==false||metadata.full_name!==REPO)throw Error("Public repository identity not verified; collection stopped.");
 const [runs,publish,artifacts,status]=await Promise.all([
  get(API+"/actions/runs?branch=main&per_page=100",fetcher),
  get(API+"/actions/workflows/publish-pages.yml/runs?branch=main&event=push&per_page=20",fetcher),
  get(API+"/actions/artifacts?per_page=100",fetcher),
  get("https://www.githubstatus.com/api/v2/status.json",fetcher)
 ]);
 const list=Array.isArray(publish?.workflow_runs)?publish.workflow_runs:null;
 const latest=list?.[0]||null;
 const conclusion=latest?.status==="completed"&&["success","failure","cancelled","skipped","timed_out","action_required","startup_failure","neutral"].includes(latest.conclusion)?latest.conclusion:latest&&latest.status!=="completed"?"pending":null;
 const provider=["none","minor","major","critical","maintenance"].includes(status?.status?.indicator)?status.status.indicator:null;
 return {day:now.toISOString().slice(0,10),measured_at:now.toISOString(),repository_kb:int(metadata.size),workflow_counts:workflowCounts(runs),workflow_window:"Latest 100 main-branch runs",latest_publish_workflow:conclusion,latest_publish_workflow_at:date(latest?.updated_at),artifact_bytes:artifactBytes(artifacts),github_status:provider};
}
module.exports={collect,workflowCounts,artifactBytes};
if(require.main===module)collect().then(v=>process.stdout.write(JSON.stringify(v)+"\n")).catch(e=>{console.error(e.message);process.exitCode=1;});
