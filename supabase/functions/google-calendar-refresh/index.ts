import { withBasecampCors } from "../_shared/basecamp_cors.ts";
// @ts-nocheck
import {readFeed,parseFeed,parseAnnualFeed} from "./parser.ts";
const cors={"Access-Control-Allow-Origin":"https://bsatroop120.github.io","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"};
const reply=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
const safeFetch=(url,options={})=>fetch(url,{...options,redirect:"error",signal:AbortSignal.timeout(15000)});
Deno.serve(withBasecampCors(async req=>{
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
  if(req.method!=="POST")return reply({error:"Method not allowed"},405);
  const bearer=req.headers.get("Authorization");
  if(!bearer?.startsWith("Bearer "))return reply({error:"Sign-in required"},401);
  let unit,mode;
  try{
    const raw=await req.text();if(raw.length>1024)return reply({error:"Request too large"},413);
    const input=JSON.parse(raw);unit=input.unit_id;mode=input.mode??"force";
    if(typeof unit!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(unit)||!["auto","force"].includes(mode))throw Error();
  }catch{return reply({error:"Invalid request"},400);}
  const api=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!api||!anon||!service)return reply({error:"Refresh not configured"},503);
  const caller={Authorization:bearer,apikey:anon,"Content-Type":"application/json"};
  const server={Authorization:"Bearer "+service,apikey:service,"Content-Type":"application/json"};
  const rpc=(name,body)=>safeFetch(api+"/rest/v1/rpc/"+name,{method:"POST",headers:server,body:JSON.stringify(body)});
  const force=mode==="force";
  let actor,lease;
  const finish=async (events,annual=null)=>rpc("finish_toolbox_annual_calendar_refresh",{p_unit_id:unit,p_source:"google",p_actor_id:actor,p_lease_id:lease,p_force:force,p_events:events,p_annual:annual});
  try{
    const user=await safeFetch(api+"/auth/v1/user",{headers:caller});
    if(!user.ok)return reply({error:"Sign-in required"},401);
    actor=(await user.json()).id;
    if(typeof actor!=="string")return reply({error:"Sign-in required"},401);
    const claimed=await rpc("claim_toolbox_google_calendar_refresh",{p_unit_id:unit,p_actor_id:actor,p_force:force});
    if(!claimed.ok)return reply({error:"Refresh coordination unavailable"},503);
    const state=await claimed.json();
    if(state.status==="denied")return reply({error:force?"Administrator access required":"Troop membership required"},403);
    if(["cached","busy","backoff","disabled"].includes(state.status))return reply({status:state.status,refreshed_at:state.refreshed_at??null});
    if(state.status!=="claimed"||typeof state.lease_id!=="string")return reply({error:"Refresh coordination unavailable"},503);
    lease=state.lease_id;
    let feed;
    try{feed=await readFeed(state.feed_url);}catch{return reply({error:"Unable to retrieve the Google Calendar calendar. Check the private iCal address in Google Integrations."},502);}
    let events,annual=null;const now=Date.now();
    try{events=await parseFeed(feed.body,feed.token,now);}catch{return reply({error:"Google Calendar calendar format could not be fully imported. The previous snapshot is retained."},422);}
    // An annual-only parsing/size failure must not interrupt the existing upcoming calendar.
    try{annual=await parseAnnualFeed(feed.body,feed.token,now);}catch{/* The annual view reports that coverage is unavailable. */}
    const saved=await finish(events,annual);
    if(!saved.ok)return reply({error:"Unable to save events. The previous snapshot is retained."},409);
    const refreshed=await saved.json();lease=null;
    if(!refreshed)return reply({error:"Troop membership changed during sync."},403);
    return reply({status:"updated",refreshed_at:refreshed,event_count:events.length,annual_available:annual!==null});
  }catch{return reply({error:"Google Calendar synchronization unavailable."},502);}
  finally{if(lease)try{await finish(null);}catch{/* Lease expires automatically; never expose credentials or errors. */}}
}));
