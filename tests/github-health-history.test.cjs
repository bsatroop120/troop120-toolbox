"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const m=require("../docs/system-health-v1.js"),{mergeHistory}=require("../scripts/github-health-history.cjs");
const row=(day,changes={})=>({day,measured_at:day+"T06:15:00Z",release_scope:true,repository_private:false,branch_protected:true,security_alerts:0,repository_kb:22585,pages_source_bytes:20000000,artifact_bytes:0,cache_bytes:0,github_status:"none",latest_publish_workflow:"success",latest_publish_workflow_at:day+"T05:00:00Z",last_deployed_at:day+"T05:00:00Z",pages_sync:"in_sync",site_http_status:200,workflow_counts:{successful:10,failed:0,pending:0,other:0},...changes});
test("daily upsert, bounded history, explicit unknown and no arbitrary fields",()=>{
 let previous={version:1,history:[row("2024-01-01"),row("2026-12-11")]};
 let next=mergeHistory(previous,row("2026-12-11",{repository_kb:25000,cache_bytes:null,secret:"discard"}));
 assert.equal(next.history.length,1);assert.equal(next.history[0].repository_kb,25000);assert.equal(next.history[0].cache_bytes,null);assert.equal(Object.hasOwn(next.history[0],"secret"),false);
 assert.throws(()=>mergeHistory(next,row("2026-12-10")));
 assert.throws(()=>mergeHistory(next,row("2026-12-12",{artifact_bytes:-1})));
 assert.equal(m.normalizeGithubHistory({version:1,history:[row("2026-12-11"),row("2026-12-11")]}),null);
});
test("GitHub warnings combine with Supabase without masking worse status",()=>{
 const s={warning_percent:75,critical_percent:90},now="2026-12-11T07:00:00Z";
 const level=changes=>m.githubSeverity(m.normalizeGithubHistory({version:1,history:[row("2026-12-11",changes)]}),s,now);
 assert.equal(level({}),"healthy");assert.equal(level({pages_sync:"out_of_sync"}),"healthy");assert.equal(level({site_http_status:503}),"healthy");assert.equal(level({cache_bytes:null}),"healthy");assert.equal(level({pages_source_bytes:null}),"healthy");assert.equal(level({latest_publish_workflow:"failure"}),"warning");
 assert.equal(level({branch_protected:false}),"warning");assert.equal(level({security_alerts:2}),"warning");
 assert.equal(m.githubIssues({sample:row("2026-12-08")},s,now).measurement.detail,"Daily GitHub health measurement overdue.");
 assert.equal(m.githubSeverity({sample:row("2026-12-08")},s,now),"unknown");
 assert.equal(m.combinedSeverity("critical","unknown"),"critical");assert.equal(m.combinedSeverity("healthy","warning"),"warning");assert.equal(m.combinedSeverity("healthy","healthy"),"healthy");
});
