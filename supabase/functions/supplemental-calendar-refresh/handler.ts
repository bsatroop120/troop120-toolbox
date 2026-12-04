import {readSupplementalFeed} from "./feed.ts";
const cors={"Access-Control-Allow-Origin":"https://bsatroop120.github.io","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
type Requester=(url:string,options?:RequestInit)=>Promise<Response>;
type Reader=(raw:unknown)=>ReturnType<typeof readSupplementalFeed>;
const uuid=(x:unknown):x is string=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
export function createSupplementalRefreshHandler({getEnv=(key:string)=>Deno.env.get(key),request=fetch,read=readSupplementalFeed}:{getEnv?:(key:string)=>string|undefined;request?:Requester;read?:Reader}={}){
 const safeFetch=(url:string,options:RequestInit={})=>request(url,{...options,redirect:"error",signal:AbortSignal.timeout(15000)});
 return async (req:Request):Promise<Response>=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 const bearer=req.headers.get("Authorization");
 if(!bearer?.startsWith("Bearer "))return reply({error:"Sign-in required"},401);
 let unit:string,source:string|null=null,automatic=false;
 try{
   const raw=await req.text();if(raw.length>1024)return reply({error:"Request too large"},413);
   const input=JSON.parse(raw);if(!uuid(input?.unit_id)||!["auto","force"].includes(input?.mode??"force"))throw Error();
   automatic=input.mode==="auto";unit=input.unit_id;
   if(automatic){if(input.source_id!==undefined)throw Error();}else{if(!uuid(input.source_id))throw Error();source=input.source_id;}
 }catch{return reply({error:"Invalid request"},400);}
 const api=getEnv("SUPABASE_URL"),anon=getEnv("SUPABASE_ANON_KEY"),service=getEnv("SUPABASE_SERVICE_ROLE_KEY");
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
   const claimed=automatic?await rpc("claim_toolbox_supplemental_calendar_auto",{p_unit_id:unit,p_actor_id:actor}):await rpc("claim_toolbox_supplemental_calendar_refresh",{p_unit_id:unit,p_source_id:source,p_actor_id:actor});
   if(!claimed.ok)return reply({error:"Refresh coordination unavailable"},503);
   const state=await claimed.json();
   if(state?.status==="denied")return reply({error:automatic?"Troop membership required":"Calendar owner access required"},403);
   if(["cached","busy","backoff","disabled"].includes(state?.status))return reply({status:automatic?"cached":state.status});
   if(state?.status!=="claimed"||!uuid(state.lease_id))return reply({error:"Refresh coordination unavailable"},503);
   if(automatic){
     if(!uuid(state.source_id)||!uuid(state.owner_profile_id))return reply({error:"Refresh coordination unavailable"},503);
     source=state.source_id;actor=state.owner_profile_id;
   }
   lease=state.lease_id;
   let annual;
   try{annual=await read(state.feed_url);}catch{return reply({error:"Calendar could not be imported. Previous successful data is retained."},502);}
   const saved=await finish(annual);
   if(!saved.ok)return reply({error:"Calendar could not be saved. Previous successful data is retained."},409);
   const result=await saved.json();lease=null;
   if(result?.status!=="updated")return reply({error:"Calendar settings or permissions changed during synchronization."},409);
   return reply(automatic?{status:"updated"}:{status:"updated",refreshed_at:result.refreshed_at,event_count:result.event_count});
 }catch{return reply({error:"Calendar synchronization unavailable."},502);}
 finally{if(lease)try{await finish(null);}catch{/* Lease expires; never log feed credentials. */}}
 };
}
