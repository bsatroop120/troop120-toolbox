"use strict";
const assert=require("node:assert/strict"),test=require("node:test");
const {collect,planQuota,brevoRequest,cloudflareComponentStatus,cloudflareAdvisories}=require("../scripts/provider-health-collect.cjs");
const {issues,normalize,hostingStatus,normalizeAdvisories}=require("../docs/system-health-providers-v1.js");
const now=new Date("2026-12-14T21:23:00Z"),account="a".repeat(32),sha="b".repeat(40),tree="c".repeat(40);
test("Brevo free credits use the provider's remaining shared allowance, not transactional requests",()=>{
 assert.deepEqual(planQuota({plan:[{type:"free",creditsType:"sendLimit",credits:75},{type:"sms",creditsType:"sendLimit",credits:9}]}),{plan:"free",remaining:75});
 assert.deepEqual(planQuota({plan:[{type:"free",creditsType:"sendLimit",credits:999}]}),{plan:"free",remaining:null});
 assert.deepEqual(planQuota({plan:[{type:"subscription",creditsType:"sendLimit",credits:100}]}),{plan:"other",remaining:null});
});
test("private repository collection, production host, bounded account metrics, no credentials or recipient information retained",async()=>{
 const seen=[];
 const result=await collect({now,env:{GH_TOKEN:"test-gh",BREVO_HEALTH_API_KEY:"test-mail",BREVO_API_KEY:"unused-send-key",CLOUDFLARE_HEALTH_TOKEN:"test-cf",CLOUDFLARE_ACCOUNT_ID:account},dns:async()=>true,
 fetcher:async(url,options)=>{
  seen.push([url,options]);let body=null;
  if(url.endsWith("/troop120-toolbox"))body={full_name:"bsatroop120/troop120-toolbox",private:true,size:123};
  else if(url.endsWith("/branches/main"))body={protected:true,commit:{sha}};
  else if(url.includes("/actions/runs?"))body={workflow_runs:[]};
  else if(url.includes("/actions/workflows/"))body={workflow_runs:[{status:"completed",conclusion:"success",updated_at:now.toISOString()}]};
  else if(url.includes("/actions/artifacts"))body={artifacts:[],total_count:0};
  else if(url.includes("/cache/usage"))body={full_name:"bsatroop120/troop120-toolbox",active_caches_size_in_bytes:123};
  else if(url.includes("/dependabot/"))body=[];
  else if(url.includes("/contents/history.json"))body={version:1,history:[]};
  else if(url.includes("/git/commits/"))body={tree:{sha:tree}};
  else if(url.includes("/git/trees/"))body={truncated:false,tree:[{path:"docs",type:"tree",sha:tree}]};
  else if(url.includes("/pages/projects/"))body={success:true,result:{subdomain:"basecamp-76q.pages.dev",production_branch:"main",domains:["troop120b.org"],canonical_deployment:{environment:"production",deployment_trigger:{metadata:{branch:"main",commit_hash:sha}},latest_stage:{name:"deploy",status:"success",ended_on:now.toISOString()},env_vars:{secret:"must-not-retain"}}}};
  else if(url.includes("/zones?"))body={success:true,result:[{id:account,name:"troop120b.org",account:{id:account}}]};
  else if(url.endsWith("/graphql"))body={data:{viewer:{zones:[{total:[{count:100}],errors:[]}]}}};
  else if(url.endsWith("/v3/account"))body={email:"private@example.invalid",marketingAutomation:{key:"must-not-retain"},plan:[{type:"free",creditsType:"sendLimit",credits:30}],relay:{enabled:true}};
  else if(url.includes("aggregatedReport"))body={requests:10,delivered:9,hardBounces:1,softBounces:0,blocked:0};
  else if(url==="https://www.cloudflarestatus.com/api/v2/summary.json")body={page:{id:"yh6f0r4529hb"},status:{indicator:"minor"},incidents:[{id:"incident0001",name:"Fictional Workers and Queues advisory",status:"identified",impact:"minor",created_at:"2026-11-10T01:53:58.905Z",updated_at:"2026-11-11T05:05:06.331Z",resolved_at:null,components:[{id:"57srcl8zcn7c"},{id:"3z7cmdfch5kb"}],incident_updates:[{body:"must-not-retain"}]}],components:[
   {id:"vgxj684rcw7t",name:"Pages",group:false,status:"operational"},
   {id:"5wnz34mhfhrk",name:"CDN/Cache",group:false,status:"operational"},
   {id:"57srcl8zcn7c",name:"Workers",group:false,status:"degraded_performance"},
   {id:"3z7cmdfch5kb",name:"Queues",group:false,status:"degraded_performance"}
  ]};
  else if(url.includes("status.com"))body={status:{indicator:"none"}};
  else if(url==="https://troop120b.org/")return {ok:true,status:200};
  return {ok:body!==null,status:body===null?404:200,text:async()=>JSON.stringify(body)};
 }});
 const data=Object.fromEntries(result.providers.map(r=>[r.provider,r.metrics]));
 assert.equal(data.github.repository_private,true);
 assert.equal(data.cloudflare.http_status,200);
 assert.equal(data.cloudflare.deploy_sync,"in_sync");
 assert.equal(data.cloudflare.requests,100);
 assert.equal(data.cloudflare.errors,0);
 assert.equal(data.brevo.remaining,30);
 assert.equal(data.brevo.api_error,null);assert.equal(data.brevo.report_error,null);
 assert.ok(seen.filter(([u])=>u.startsWith("https://api.brevo.com/")).every(([,o])=>o.headers["api-key"]==="test-mail"));
 assert.equal(issues("brevo",data.brevo,now.toISOString()).quota.level,"critical");
 assert.equal(issues("brevo",data.brevo,now.toISOString()).bounces.level,"warning");
 assert.ok(seen.some(([u])=>u==="https://troop120b.org/"));
 assert.ok(seen.every(([u,o])=>!u.includes("github.io")&&(!o.method||o.method==="HEAD"||u.endsWith("/graphql"))));
 assert.ok(seen.every(([u,o])=>!o.headers?.Authorization||u.startsWith("https://api.github.com/")||u.startsWith("https://api.cloudflare.com/")));
 assert.ok(seen.every(([u,o])=>!o.headers?.["api-key"]||u.startsWith("https://api.brevo.com/")));
 const json=JSON.stringify(result);for(const secret of ["test-gh","test-mail","test-cf","private@example.invalid","must-not-retain"])assert.ok(!json.includes(secret));
 assert.equal(normalize("brevo",{...data.brevo,blocked:-1}),null);
 assert.equal(data.cloudflare.service_status,"minor");
 assert.equal(data.cloudflare.pages_status,"operational");
 assert.equal(data.cloudflare.cdn_status,"operational");
 assert.equal(hostingStatus(data.cloudflare),"operational");
 assert.deepEqual(issues("cloudflare",data.cloudflare,now.toISOString()),{});
 assert.equal(data.cloudflare.advisories.length,1);
 assert.equal(data.cloudflare.advisories[0].affects_monitored_service,false);
 assert.equal(data.cloudflare.advisories[0].episode_id,"incident0001:2026-11-11T05:05:06.331Z");
});
test("missing credentials or inaccessible API yield unknown, not healthy or invented zero",async()=>{
 const r=await collect({now,env:{},dns:async()=>false,fetcher:async()=>({ok:false,status:503})});
 const data=Object.fromEntries(r.providers.map(x=>[x.provider,x.metrics]));
 assert.equal(data.brevo.remaining,null);assert.equal(data.cloudflare.requests,null);
 assert.equal(data.brevo.api_error,"missing_key");assert.equal(data.brevo.report_error,"missing_key");
 assert.match(issues("brevo",data.brevo,now.toISOString()).service.detail,/BREVO_HEALTH_API_KEY/);
 assert.equal(issues("brevo",data.brevo,now.toISOString()).service.level,"unknown");
});

test("threshold boundaries and overdue measurements distinguish unknown from confirmed incidents",()=>{
 const row={day:now.toISOString().slice(0,10),measured_at:now.toISOString(),plan:"free",remaining:76,requests:1,delivered:1,hard_bounces:0,soft_bounces:0,blocked:0,relay_enabled:true,api_ok:true};
 assert.equal(issues("brevo",row,now.toISOString()).quota,undefined);
 for(const [remaining,level] of [[75,"warning"],[31,"warning"],[30,"critical"],[0,"critical"],[null,"unknown"]])assert.equal(issues("brevo",{...row,remaining},now.toISOString()).quota.level,level);
 assert.equal(issues("brevo",row,new Date(now.getTime()+13*3600000).toISOString()).measurement.detail,"Daily Brevo health measurement overdue.");
});

test("Brevo request failures retain only bounded diagnosis, never response bodies",async()=>{
 for(const [status,expected] of [[401,"unauthorized"],[403,"forbidden"],[429,"rate_limited"],[503,"http_error"]]){
  const result=await brevoRequest(async()=>({ok:false,status,text:async()=>{throw Error("Do not read error body");}}),"secret","/account");
  assert.deepEqual(result,{data:null,error:expected});
 }
 assert.deepEqual(await brevoRequest(async()=>{throw Error("sensitive error");},"secret","/account"),{data:null,error:"unreachable"});
 assert.deepEqual(await brevoRequest(async()=>({ok:true,text:async()=>"invalid JSON"}),"secret","/account"),{data:null,error:"invalid_response"});
 assert.deepEqual(await brevoRequest(async()=>{throw Error("No key must not call API");},"","/account"),{data:null,error:"missing_key"});
});
test("Legacy Brevo samples remain valid and diagnostic values reject arbitrary text",()=>{
 const r={day:now.toISOString().slice(0,10),measured_at:now.toISOString(),plan:null,remaining:null,requests:null,delivered:null,hard_bounces:null,soft_bounces:null,blocked:null,relay_enabled:null,api_ok:null};
 assert.equal(normalize("brevo",r).api_error,null);
 assert.equal(normalize("brevo",{...r,api_error:"secret"}),null);
 assert.match(issues("brevo",normalize("brevo",{...r,api_error:"forbidden",report_error:"forbidden"}),now.toISOString()).service.detail,/HTTP 403/);
});

test("Cloudflare warning scope follows actual hosting components without suppressing site failures",()=>{
 const healthy={day:now.toISOString().slice(0,10),measured_at:now.toISOString(),http_status:200,dns_ok:true,tls_ok:true,domain_configured:true,deploy_status:"success",deploy_sync:"in_sync",last_deployed_at:now.toISOString(),requests:null,errors:null,service_status:"minor",pages_status:"operational",cdn_status:"operational"};
 const check=changes=>issues("cloudflare",normalize("cloudflare",{...healthy,...changes}),now.toISOString());
 assert.deepEqual(check({}),{});
 assert.equal(check({pages_status:"degraded_performance"}).service.level,"warning");
 assert.equal(check({cdn_status:"partial_outage",pages_status:null}).service.level,"warning");
 assert.equal(check({cdn_status:"major_outage",service_status:"none"}).service.level,"warning");
 assert.equal(check({pages_status:"under_maintenance"}).service.level,"warning");
 assert.equal(check({pages_status:null}).service.level,"unknown");
 assert.equal(check({pages_status:undefined,cdn_status:undefined}).service.level,"unknown");
 assert.equal(check({http_status:503}).website.level,"critical");
 assert.equal(check({dns_ok:false}).dns.level,"warning");
 assert.equal(check({tls_ok:false}).tls.level,"warning");
 assert.equal(check({deploy_sync:"out_of_sync"}).sync.level,"warning");
 assert.equal(normalize("cloudflare",{...healthy,pages_status:"untrusted text"}),null);
 const c={id:"vgxj684rcw7t",name:"Pages",group:false,status:"operational"};
 assert.equal(cloudflareComponentStatus({components:[c]},c.id,c.name),"operational");
 for(const components of [[],[{...c,id:"different"}],[{...c,status:"garbage"}],[c,c],[{...c,group:true}]])
  assert.equal(cloudflareComponentStatus({components},c.id,c.name),null);
});

test("individual public incident identity, scope, resolution and revision are conservative",()=>{
 const incident={id:"incident0001",name:"Fictional advisory",status:"identified",impact:"minor",created_at:"2026-11-10T01:53:58.905Z",updated_at:"2026-11-11T05:05:06.331Z",resolved_at:null,components:[{id:"57srcl8zcn7c"}]};
 const summary={page:{id:"yh6f0r4529hb"},components:[{id:"vgxj684rcw7t",name:"Pages",group:false,status:"operational"},{id:"5wnz34mhfhrk",name:"CDN/Cache",group:false,status:"operational"}],incidents:[incident]};
 const read=(changes={})=>cloudflareAdvisories({...summary,incidents:[{...incident,...changes}]},now);
 const first=read()[0];
 assert.equal(first.affects_monitored_service,false);
 assert.equal(read({components:[{id:"vgxj684rcw7t"}]})[0].affects_monitored_service,true);
 assert.equal(read({components:[{id:"unknown00001"}]})[0].affects_monitored_service,null);
 assert.equal(read({components:[]})[0].affects_monitored_service,null);
 assert.equal(read({impact:"critical"})[0].impact,"critical");
 assert.notEqual(read({updated_at:"2026-12-12T00:00:00Z"})[0].episode_id,first.episode_id);
 assert.equal(read({resolved_at:"2026-12-12T00:00:00Z"}),null);
 assert.equal(cloudflareAdvisories({...summary,incidents:[]},now).length,0);
 assert.equal(cloudflareAdvisories({...summary,incidents:[incident,incident]},now),null);
 assert.equal(cloudflareAdvisories({...summary,page:{id:"other"}},now),null);
 assert.equal(cloudflareAdvisories({...summary,components:[]},now)[0].affects_monitored_service,false);
 assert.equal(normalizeAdvisories([first,first]),null);
 assert.equal(normalizeAdvisories([{...first,title:"<script>"}]),null);
 assert.deepEqual(normalizeAdvisories([first]),[first]);
 const makeIncidents=n=>Array.from({length:n},(_,i)=>({...incident,id:"incident"+String(i).padStart(4,"0"),name:"A".repeat(160)}));
 const maxRows=cloudflareAdvisories({...summary,incidents:makeIncidents(12)},now);
 assert.equal(maxRows.length,12);
 assert.ok(JSON.stringify(maxRows).length<6000,"Advisory details leave space in the 8 KiB snapshot");
 assert.equal(cloudflareAdvisories({...summary,incidents:makeIncidents(13)},now),null);
 assert.equal(normalizeAdvisories([...maxRows,{...first,incident_id:"incident9999"}]),null);
});


const geographicFixture=(ids,config)=>{
 const north="4l01sk5cdn5c",asia="77867vxkttgw";
 const components=[{id:"northcity001",group:false,group_id:north},{id:"asiacity0001",group:false,group_id:asia},{id:"unknowncity1",group:false,group_id:"unknownreg01"}];
 const incident={id:"incident0001",name:"Geographic advisory",status:"identified",impact:"major",created_at:"2026-11-10T01:53:58.905Z",updated_at:"2026-11-11T05:05:06.331Z",resolved_at:null,components:ids.map(id=>({id}))};
 return cloudflareAdvisories({page:{id:"yh6f0r4529hb"},components,incidents:[incident]},now,config)[0].affects_monitored_service;
};
test("geographic filtering respects configured regions and official group IDs",()=>{
 assert.equal(geographicFixture(["northcity001"],"North America"),true);
 assert.equal(geographicFixture(["asiacity0001"],"North America"),false);
 assert.equal(geographicFixture(["77867vxkttgw"],"North America"),false);
 assert.equal(geographicFixture(["4l01sk5cdn5c"],"Asia"),false);
 assert.equal(geographicFixture(["asiacity0001"],"77867vxkttgw"),true);
 assert.equal(geographicFixture(["asiacity0001"]," North America, Asia "),true);
});
test("global, unknown and mixed geographic incidents are not incorrectly excluded",()=>{
 assert.equal(geographicFixture(["vgxj684rcw7t"],"North America"),true);
 assert.equal(geographicFixture([],"North America"),null);
 assert.equal(geographicFixture(["unknowncity1"],"North America"),null);
 assert.equal(geographicFixture(["asiacity0001","unknowncity1"],"North America"),null);
 assert.equal(geographicFixture(["asiacity0001","vgxj684rcw7t"],"North America"),true);
 assert.equal(geographicFixture(["asiacity0001","northcity001"],"North America"),true);
 assert.equal(geographicFixture(["asiacity0001","77867vxkttgw"],"North America"),false);
});
test("missing or invalid geographic configuration disables regional exclusions",()=>{
 for(const config of [""," ","invalid region","North America,invalid region",null]){
  assert.equal(geographicFixture(["asiacity0001"],config),null);
  assert.equal(geographicFixture(["vgxj684rcw7t"],config),true);
  assert.equal(geographicFixture(["57srcl8zcn7c"],config),false);
 }
});
