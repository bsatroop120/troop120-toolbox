"use strict";
const assert=require("node:assert/strict"),test=require("node:test");
const {collect,workflowCounts,artifactBytes}=require("../scripts/github-health-collect.cjs");
test("bounded workflow counts distinguish pending, failed and skipped",()=>{
 assert.deepEqual(workflowCounts({workflow_runs:[{status:"completed",conclusion:"success"},{status:"completed",conclusion:"failure"},{status:"queued"},{status:"completed",conclusion:"skipped"}]}),{successful:1,failed:1,pending:1,other:1});
 assert.equal(workflowCounts(null),null);
});
test("artifact sums fail closed for partial or malformed results",()=>{
 assert.equal(artifactBytes({total_count:2,artifacts:[{expired:false,size_in_bytes:10}]}),null);
 assert.equal(artifactBytes({total_count:1,artifacts:[{expired:false,size_in_bytes:-1}]}),null);
 assert.equal(artifactBytes({total_count:2,artifacts:[{expired:false,size_in_bytes:10},{expired:true,size_in_bytes:99}]}),10);
});
test("only public repository metrics, no credentials or writes",async()=>{
 let requests=[];
 const result=await collect(async(url,opts)=>{
  requests.push([url,opts]);let body;
  if(url.endsWith("/troop120-toolbox"))body={private:false,full_name:"bsatroop120/troop120-toolbox",size:22585,secret:"not retained"};
  else if(url.includes("/workflows/"))body={workflow_runs:[{status:"completed",conclusion:"success",updated_at:"2026-12-11T00:00:00Z"}]};
  else if(url.includes("/actions/runs?"))body={workflow_runs:[]};
  else if(url.includes("/artifacts?"))body={total_count:0,artifacts:[]};
  else body={status:{indicator:"none"}};
  return {ok:true,json:async()=>body};
 },new Date("2026-12-11T06:15:00Z"));
 assert.equal(requests.length,5);assert.ok(requests.every(([,o])=>!o.method&&!o.headers.Authorization));
 assert.equal(result.repository_kb,22585);assert.equal(result.artifact_bytes,0);assert.equal(result.latest_publish_workflow,"success");assert.equal(result.github_status,"none");assert.equal(Object.hasOwn(result,"secret"),false);
 await assert.rejects(collect(async()=>({ok:true,json:async()=>({private:true})})),/Public repository identity/);
});
