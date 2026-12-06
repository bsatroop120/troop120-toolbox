import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import webPush from "npm:web-push@3.6.7";
import { timingSafeEqual } from "node:crypto";

// The scheduler is the only caller. Never accept a subscription, message or
// recipient from the HTTP request. All recipient data comes from worker-only RPCs.
const subject="https://bsatroop120.github.io/troop120-toolbox/";
const reply=(status:number,body:Record<string,unknown>)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
const validEndpoint=(value:unknown):value is string=>{
 if(typeof value!=="string"||value.length>2048||!/^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.push\.apple\.com)\/[A-Za-z0-9._~/%+=:-]+$/.test(value))return false;
 try{const u=new URL(value);return u.protocol==="https:"&&!u.username&&!u.password&&!u.port&&!u.search&&!u.hash;}catch{return false;}
};
function matches(provided:string,expected:string){
 const a=new TextEncoder().encode(provided),b=new TextEncoder().encode(expected);
 return b.length>=32&&a.length===b.length&&timingSafeEqual(a,b);
}
Deno.serve(async req=>{
 if(req.method!=="POST")return reply(405,{ok:false});
 const secret=Deno.env.get("BASECAMP_WEB_PUSH_WORKER_TOKEN")??"";
 if(!matches(req.headers.get("x-basecamp-worker")??"",secret))return reply(401,{ok:false});
 const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!key)return reply(503,{ok:false});
 const client=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 let sent=0,processed=0;
 try{
  const config=await client.rpc("get_toolbox_web_push_worker_config");
  if(config.error)return reply(503,{ok:false});
  if(!config.data?.enabled)return reply(200,{ok:true,sent:0,processed:0});
  const vapidDetails={subject,publicKey:config.data.public_key,privateKey:config.data.private_key};
  const jobs=await client.rpc("claim_toolbox_web_push_jobs",{p_limit:10});
  if(jobs.error||!Array.isArray(jobs.data))return reply(503,{ok:false});
  for(const job of jobs.data){
   // Recheck current membership, preferences, room safety and unread state
   // immediately before each dispatch, rather than relying on a stale snapshot.
   const row=await client.rpc("read_toolbox_web_push_job",{p_job:job.id,p_lease:job.lease});
   if(row.error)continue;
   const d=row.data;
   let result="discarded";
   if(d&&["new_post","chat_message","test"].includes(d.category)&&validEndpoint(d.endpoint)
    &&typeof d.p256dh==="string"&&/^[A-Za-z0-9_-]{87}$/.test(d.p256dh)
    &&typeof d.auth==="string"&&/^[A-Za-z0-9_-]{22}$/.test(d.auth)){
    try{
     await webPush.sendNotification({endpoint:d.endpoint,keys:{p256dh:d.p256dh,auth:d.auth}},JSON.stringify({category:d.category}),
      {vapidDetails,TTL:60,urgency:"normal",topic:"basecamp-"+d.category,timeout:5000});
     result="sent";sent++;
    }catch(e){
     const status=(e as {statusCode?:number})?.statusCode;
     if(status===404||status===410)result="gone";
     else if(status===429||(typeof status==="number"&&status>=500))result="retry";
     // Unknown transport outcome: do not retry and risk a duplicate alert.
    }
   }
   const done=await client.rpc("finish_toolbox_web_push_job",{p_job:job.id,p_lease:job.lease,p_result:result});
   if(!done.error&&done.data===true)processed++;
  }
  return reply(200,{ok:true,sent,processed});
 }catch{return reply(503,{ok:false});}
});
