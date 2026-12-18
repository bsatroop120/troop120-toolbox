"use strict";
// Read-only provider API calls. Only bounded public advisory identifiers and
// aggregate readings are retained; no raw payloads, credentials, account details,
// email recipients or provider configuration are persisted.
const {resolve4,resolve6}=require("node:dns").promises;
const {normalizeGithubHistory,normalizeGithubRow}=require("../docs/system-health-v1.js");
const model=require("../docs/system-health-providers-v1.js");
const {workflowCounts,artifactBytes}=require("./github-health-collect.cjs");
const REPO="bsatroop120/troop120-toolbox",GH="https://api.github.com/repos/"+REPO,CF="https://api.cloudflare.com/client/v4",HOST="troop120b.org";
const int=v=>Number.isSafeInteger(v)&&v>=0?v:null;
const bool=v=>typeof v==="boolean"?v:null;
const date=v=>typeof v==="string"&&Number.isFinite(Date.parse(v))?new Date(v).toISOString():null;
const sha=v=>typeof v==="string"&&/^[0-9a-f]{40}$/.test(v)?v:null;
const statuses=["none","minor","major","critical","maintenance"];
const conclusions=["success","failure","cancelled","skipped","timed_out","action_required","startup_failure","neutral","stale"];
const baseRow=now=>({day:now.toISOString().slice(0,10),measured_at:now.toISOString()});
function makeReader(fetcher){
 return async(url,opts={})=>{
  try{
   const r=await fetcher(url,{...opts,redirect:"error",signal:AbortSignal.timeout(12000)});
   if(!r.ok)return null;
   const body=await r.text();if(body.length>8_000_000)return null;
   return JSON.parse(body);
  }catch{return null;}
 };
}
// Capture only fixed failure categories. Never return Brevo response text, headers or keys on error.
async function brevoRequest(fetcher,key,path){
 if(!key)return {data:null,error:"missing_key"};
 try{
  const response=await fetcher("https://api.brevo.com/v3"+path,{headers:{"api-key":key,Accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(12000)});
  if(!response.ok)return {data:null,error:response.status===401?"unauthorized":response.status===403?"forbidden":response.status===429?"rate_limited":"http_error"};
  const body=await response.text();
  if(body.length>8_000_000)return {data:null,error:"invalid_response"};
  let data;try{data=JSON.parse(body);}catch{return {data:null,error:"invalid_response"};}
  if(!data||typeof data!=="object"||Array.isArray(data))return {data:null,error:"invalid_response"};
  return {data,error:null};
 }catch{return {data:null,error:"unreachable"};}
}
function providerStatus(r){return statuses.includes(r?.status?.indicator)?r.status.indicator:null;}
// Official public status page component IDs, restricted to the hosting services
// used by this Pages project. A missing or malformed component stays unknown.
function cloudflareComponentStatus(summary,id,name){
 const matches=Array.isArray(summary?.components)?summary.components.filter(c=>c?.id===id&&c.name===name&&c.group===false):[];
 const status=matches.length===1?matches[0].status:null;
 return ["operational","degraded_performance","partial_outage","major_outage","under_maintenance"].includes(status)?status:null;
}
// Derive advisory identity only from the official public status page. We use a
// conservative episode revision: any provider update invalidates a previous
// snooze, including updates that might conceal a reopen or severity transition.
// Only explicitly inventoried, unused products may qualify as unrelated.
function cloudflareAdvisories(summary,now,regionConfig=process.env.CLOUDFLARE_MONITORED_REGIONS){
 // Accept comma-separated official region names or IDs. Invalid configuration
 // disables geographic exclusions rather than risking a false negative.
 const regions=new Map([["4l01sk5cdn5c","north america"],["zqxhg7y54vy8","europe"],["91blz4ztt7dm","latin america & the caribbean"],["77867vxkttgw","asia"],["00gpj4s37mz4","africa"],["m3639x4txd08","middle east"],["q6qm6fvkst4h","oceania"]]);
 const requested=typeof regionConfig==="string"?regionConfig.split(",").map(v=>v.trim().toLowerCase()).filter(Boolean):[];
 const selected=requested.map(v=>regions.has(v)?v:[...regions].find(([,name])=>name===v)?.[0]);
 const geographicFilter=selected.length>0&&selected.every(Boolean);
 const regionOf=id=>{
  if(regions.has(id))return id;
  const matches=Array.isArray(summary?.components)?summary.components.filter(c=>c?.id===id):[];
  return matches.length===1&&matches[0].group===false&&regions.has(matches[0].group_id)?matches[0].group_id:null;
 };
 const publicId=v=>typeof v==="string"&&/^[a-z0-9]{12}$/.test(v);
 const active=new Set(["investigating","identified","monitoring","in_progress","verifying"]);
 const impacts=new Set(["none","minor","major","critical","maintenance"]);
 const unused=new Set(["57srcl8zcn7c","3z7cmdfch5kb","zvm7mqn92xzc","0311l882p558","ct59b581pxt8","qgh1bfr4hxrl","6239kkkfzfnf"]); // Workers, Queues, Workers AI, AI Gateway, Blog, Community, Marketing
 const monitored=new Set(["vgxj684rcw7t","5wnz34mhfhrk","dp8ppfycqxcs","7j656z7tqk7f","gnzfgswoh2bs","fbvx0hxhhdj0","4n0gb0kh02gf","cghykwlwsmn5"]); // Pages, CDN/Cache, Authoritative DNS, Network, SSL provisioning
 if(summary?.page?.id!=="yh6f0r4529hb"||!Array.isArray(summary.incidents)||summary.incidents.length>12)return null;
 const seen=new Set(),out=[];
 for(const i of summary.incidents){
  if(!publicId(i?.id)||seen.has(i.id)||!active.has(i.status)||i.resolved_at!==null||!impacts.has(i.impact))return null;
  const revision=date(i.updated_at),created=date(i.created_at);
  if(!revision||!created||Date.parse(created)>Date.parse(revision)||Date.parse(revision)>now.getTime()+300000)return null;
  seen.add(i.id);
  const componentIds=Array.isArray(i.components)&&i.components.length<=30?i.components.map(c=>c?.id):[];
  let relevant=null;
  if(componentIds.some(c=>monitored.has(c)))relevant=true;
  else if(componentIds.length&&new Set(componentIds).size===componentIds.length&&componentIds.every(c=>unused.has(c)))relevant=false;
  // A component-specific negative is not proof that direct hosting checks are OK.
  // Only wholly regional incidents can be excluded. Product/global or unknown
  // components prevent geographic exclusion; direct probes remain independent.
  if(geographicFilter&&componentIds.length){
   const scope=componentIds.map(regionOf);
   if(scope.every(Boolean))relevant=scope.some(id=>selected.includes(id));
  }
  // Product relevance is independent of direct hosting health measurements.
  const label=typeof i.name==="string"?i.name.replace(/[^\x20-\x7e]|[<>]/g," ").replace(/\s+/g," ").trim().slice(0,160):"";
  out.push({incident_id:i.id,episode_id:i.id+":"+revision,impact:i.impact,affects_monitored_service:relevant,title:label||"Cloudflare advisory",updated_at:revision});
 }
 return out;
}
function runConclusion(r){return !r?null:r.status!=="completed"?"pending":conclusions.includes(r.conclusion)?r.conclusion:null;}
function planQuota(account){
 const plans=Array.isArray(account?.plan)?account.plan.filter(p=>p?.creditsType==="sendLimit"&&["free","payAsYouGo","subscription"].includes(p.type)):[];
 if(plans.length!==1)return {plan:plans.length?"other":null,remaining:null};
 return {plan:plans[0].type==="free"?"free":"other",remaining:plans[0].type==="free"&&int(plans[0].credits)!==null&&plans[0].credits<=300?plans[0].credits:null};
}
async function treeSha(gh,commit){
 if(!sha(commit))return null;
 const c=await gh("/git/commits/"+commit);
 if(!sha(c?.tree?.sha))return null;
 const t=await gh("/git/trees/"+c.tree.sha);
 return t?.truncated===false&&Array.isArray(t.tree)?sha(t.tree.find(x=>x.path==="docs"&&x.type==="tree")?.sha):null;
}
async function probe(fetcher,dns){
 let http_status=null,tls_ok=null,dns_ok=null;
 const dnsPromise=Promise.race([dns(HOST),new Promise(resolve=>{const t=setTimeout(()=>resolve(null),5000);t.unref?.();})]).catch(()=>false);
 try{
  const r=await fetcher("https://"+HOST+"/",{method:"HEAD",headers:{"User-Agent":"Basecamp-Health-Collector/2.0","Cache-Control":"no-cache"},redirect:"manual",signal:AbortSignal.timeout(12000)});
  http_status=r.status>=100&&r.status<=599?r.status:null;tls_ok=http_status!==null?true:null;
 }catch{}
 dns_ok=await dnsPromise;
 return {http_status,tls_ok,dns_ok:bool(dns_ok)};
}
async function defaultDns(host){
 const a=await Promise.allSettled([resolve4(host),resolve6(host)]);
 return a.some(x=>x.status==="fulfilled"&&x.value.length>0);
}
async function collect({fetcher=fetch,now=new Date(),env=process.env,dns=defaultDns}={}){
 const read=makeReader(fetcher),token=env.GH_TOKEN||"";
 const gh=path=>read(GH+path,{headers:{Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28",...(token?{Authorization:"Bearer "+token}:{})}});
 const metadata=await gh("");
 const repoOk=metadata?.full_name===REPO&&typeof metadata.private==="boolean";
 const [branch,runs,releases,artifacts,cache,ghStatus,alerts,legacy]=await Promise.all([
  repoOk?gh("/branches/main"):null,repoOk?gh("/actions/runs?branch=main&per_page=100"):null,
  repoOk?gh("/actions/workflows/publish-cloudflare.yml/runs?branch=main&event=push&per_page=20"):null,
  repoOk?gh("/actions/artifacts?per_page=100"):null,repoOk?gh("/actions/cache/usage"):null,
  read("https://www.githubstatus.com/api/v2/status.json"),
  repoOk?gh("/dependabot/alerts?state=open&per_page=100"):null,
  repoOk?read(GH+"/contents/history.json?ref=system-health-history",{headers:{Accept:"application/vnd.github.raw+json",...(token?{Authorization:"Bearer "+token}:{})}}):null
 ]);
 const recent=Array.isArray(releases?.workflow_runs)?releases.workflow_runs:[];
 const github={...baseRow(now),release_scope:true,repository_kb:repoOk?int(metadata.size):null,pages_source_bytes:null,
  artifact_bytes:artifactBytes(artifacts),cache_bytes:cache?.full_name===REPO?int(cache.active_caches_size_in_bytes):null,
  github_status:providerStatus(ghStatus),latest_publish_workflow:runConclusion(recent[0]),latest_publish_workflow_at:date(recent[0]?.updated_at),
  last_deployed_at:date(recent.find(x=>x.status==="completed"&&x.conclusion==="success")?.updated_at),pages_sync:null,site_http_status:null,
  workflow_counts:workflowCounts(runs),repository_private:repoOk?metadata.private:null,branch_protected:bool(branch?.protected),
  security_alerts:Array.isArray(alerts)&&alerts.length<100?alerts.length:null};
 const cfToken=env.CLOUDFLARE_HEALTH_TOKEN||env.CLOUDFLARE_API_TOKEN||"",account=env.CLOUDFLARE_ACCOUNT_ID||"";
 const cfHeaders={Authorization:"Bearer "+cfToken};
 const cf=async(path)=>cfToken?await read(CF+path,{headers:cfHeaders}):null;
 let project=null;
 if(/^[a-f0-9]{32}$/.test(account)&&cfToken){
  for(const name of ["basecamp","basecamp-76q"]){
   const p=await cf("/accounts/"+account+"/pages/projects/"+name);
   if(p?.success===true&&p.result?.subdomain==="basecamp-76q.pages.dev"&&p.result?.production_branch==="main"){project=p.result;break;}
  }
 }
 const deployment=project?.canonical_deployment,stage=deployment?.latest_stage,commit=deployment?.deployment_trigger?.metadata?.commit_hash;
 const canonical=deployment?.environment==="production"&&deployment?.deployment_trigger?.metadata?.branch==="main"&&!deployment?.is_skipped&&deployment?.deployment_trigger?.metadata?.commit_dirty!==true;
 const [currentTree,liveTree,website,cloudStatus,zones]=await Promise.all([
  repoOk?treeSha(gh,branch?.commit?.sha):null,repoOk&&canonical?treeSha(gh,commit):null,probe(fetcher,dns),
  read("https://www.cloudflarestatus.com/api/v2/summary.json"),cf("/zones?name="+HOST+"&per_page=5")
 ]);
 let requests=null,errors=null;
 const zone=zones?.success===true&&Array.isArray(zones.result)?zones.result.find(z=>z.name===HOST&&z.account?.id===account):null;
 if(zone&&/^[a-f0-9]{32}$/.test(zone.id)){
  const start=new Date(now.getTime()-86400000).toISOString(),end=now.toISOString();
  const query="query($zone:string,$start:Time,$end:Time){viewer{zones(filter:{zoneTag:$zone}){total:httpRequestsAdaptiveGroups(limit:1,filter:{datetime_geq:$start,datetime_lt:$end,requestSource:\"eyeball\"}){count} errors:httpRequestsAdaptiveGroups(limit:1,filter:{datetime_geq:$start,datetime_lt:$end,requestSource:\"eyeball\",edgeResponseStatus_geq:500,edgeResponseStatus_leq:599}){count}}}}";
  const a=await read(CF+"/graphql",{method:"POST",headers:{...cfHeaders,"Content-Type":"application/json"},body:JSON.stringify({query,variables:{zone:zone.id,start,end}})});
  const row=!a?.errors?.length&&a?.data?.viewer?.zones?.[0];
  const count=list=>Array.isArray(list)&&list.length<=1?list.length===0?0:int(list[0]?.count):null;
  requests=count(row?.total);errors=count(row?.errors);
 }
 const cloudflare={...baseRow(now),...website,domain_configured:Array.isArray(project?.domains)?project.domains.includes(HOST):null,
  deploy_status:canonical&&["success","failure","active","idle","canceled","cancelled","skipped"].includes(stage?.status)?stage.status:null,
  deploy_sync:canonical&&stage?.name==="deploy"&&stage?.status==="success"&&currentTree&&liveTree?currentTree===liveTree?"in_sync":"out_of_sync":null,
  last_deployed_at:canonical?date(stage?.ended_on||deployment?.created_on):null,requests,errors,service_status:providerStatus(cloudStatus),
  pages_status:cloudflareComponentStatus(cloudStatus,"vgxj684rcw7t","Pages"),
  cdn_status:cloudflareComponentStatus(cloudStatus,"5wnz34mhfhrk","CDN/Cache"),
  advisories:cloudflareAdvisories(cloudStatus,now,env.CLOUDFLARE_MONITORED_REGIONS??"")};
 // Prefer a dedicated restricted monitoring key; do not require email-send access.
 const brevoKey=(env.BREVO_HEALTH_API_KEY||"").trim()||(env.BREVO_API_KEY||"").trim();
 const [accountResult,reportResult]=await Promise.all([brevoRequest(fetcher,brevoKey,"/account"),brevoRequest(fetcher,brevoKey,"/smtp/statistics/aggregatedReport?days=1")]);
 const mailAccount=accountResult.data,report=reportResult.data;
 const accountOK=!!mailAccount&&Array.isArray(mailAccount.plan);
 const api_error=accountResult.error??(accountOK?null:"invalid_response");
 const report_error=reportResult.error??(int(report?.requests)!==null&&int(report?.delivered)!==null?null:"invalid_response");
 const brevo={...baseRow(now),...planQuota(mailAccount),requests:int(report?.requests),delivered:int(report?.delivered),
  hard_bounces:int(report?.hardBounces),soft_bounces:int(report?.softBounces),blocked:int(report?.blocked),
  relay_enabled:bool(mailAccount?.relay?.enabled),api_ok:accountOK?true:null,api_error,report_error};
 // Database connectivity is confirmed by the subsequent private database write.
 const supabase={...baseRow(now),database_ok:true};
 const providers=[["github",normalizeGithubRow(github)],["cloudflare",model.normalize("cloudflare",cloudflare)],["brevo",model.normalize("brevo",brevo)],["supabase",model.normalize("supabase",supabase)]];
 if(providers.some(([,row])=>!row))throw Error("Invalid aggregate provider metrics");
 return {history:normalizeGithubHistory(legacy)?.history??[],providers:providers.map(([provider,metrics])=>({provider,metrics}))};
}
module.exports={collect,planQuota,treeSha,providerStatus,brevoRequest,cloudflareComponentStatus,cloudflareAdvisories};
if(require.main===module)collect().then(v=>process.stdout.write(JSON.stringify(v)+"\n")).catch(()=>{console.error("Provider collector failed without publishing raw data.");process.exitCode=1;});
