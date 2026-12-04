import {readSupplementalFeed} from "./feed.ts";
const cors={"Access-Control-Allow-Origin":"https://bsatroop120.github.io","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
const safeFetch=(url:string,options:RequestInit={})=>fetch(url,{...options,redirect:"error",signal:AbortSignal.timeout(15000)});
const uuid=(x:unknown):x is string=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 const bearer=req.headers.get("Authorization");
 if(!bearer?.startsWith("Bearer "))return reply({error:"Sign-in required"},401);
 let unit:string,source:string;
 try{
   const raw=await req.text();if(raw.length>1024)return reply({error:"Request too large"},413);
   const input=JSON.parse(raw);if(!uuid(input?.unit_id)||!uuid(input?.source_id))throw Error();
   unit=input.unit_id;source=input.source_id;
 }catch{return reply({error:"Invalid request"},400);}
 const api=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!api||!anon||!service)return reply({error:"Refresh not configured"},503);
 const caller={Authorization:bearer,apikey:anon,"Content-Type":"application/json"};
 const server={Authorization:"Bearer "+service,apikey:service,"Content-Type":"application/json"};
 const rpc=(name:string,body:unknown)=>safeFetch(api+"/rest/v1/rpc/"+name,{method:"POST",headers:server,body:JSON.stringify(body)});
 let actor:string|null=null,lease:string|null=null;
 const finish=(annual:unknown)=>rpc("finish_toolbox_supplemental_calendar_refresh",{p_unit_id:unit,p_source_id:source,p_actor_id:actor,p_lease_id:lease,p_annual:annual});
 try{
   const user=await safeFetch(api+"/auth/v1/user",{headers:caller});
   if(!user.ok)return reply({error:"Sign-in required"},401);
   const account=await user.json();if(!uuid(account?.id))return reply({error:"Sign-in required"},401);actor=account.id;
   const claimed=await rpc("claim_toolbox_supplemental_calendar_refresh",{p_unit_id:unit,p_source_id:source,p_actor_id:actor});
   if(!claimed.ok)return reply({error:"Refresh coordination unavailable"},503);
   const state=await claimed.json();
   if(state?.status==="denied")return reply({error:"Calendar owner access required"},403);
   if(["busy","backoff","disabled"].includes(state?.status))return reply({status:state.status});
   if(state?.status!=="claimed"||!uuid(state.lease_id))return reply({error:"Refresh coordination unavailable"},503);
   lease=state.lease_id;
   let annual;
   try{annual=await readSupplementalFeed(state.feed_url);}catch{return reply({error:"Calendar could not be imported. Previous successful data is retained."},502);}
   const saved=await finish(annual);
   if(!saved.ok)return reply({error:"Calendar could not be saved. Previous successful data is retained."},409);
   const result=await saved.json();lease=null;
   if(result?.status!=="updated")return reply({error:"Calendar settings or permissions changed during synchronization."},409);
   return reply({status:"updated",refreshed_at:result.refreshed_at,event_count:result.event_count});
 }catch{return reply({error:"Calendar synchronization unavailable."},502);}
 finally{if(lease)try{await finish(null);}catch{/* Lease expires; never log feed credentials. */}}
});
