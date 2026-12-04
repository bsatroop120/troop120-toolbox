import {createSupplementalRefreshHandler} from "./handler.ts";

const unit="11111111-1111-4111-8111-111111111111",source="22222222-2222-4222-8222-222222222222",actor="33333333-3333-4333-8333-333333333333",owner="44444444-4444-4444-8444-444444444444",lease="55555555-5555-4555-8555-555555555555";
const secret="https://calendar.google.com/calendar/ical/fictional%40example.invalid/private-abcdefghijklmnop/basic.ics";
const annual={window_start:"2025-08-01",window_end:"2028-08-01",events:[]};
const env:Record<string,string>={SUPABASE_URL:"https://fixture.invalid",SUPABASE_ANON_KEY:"fixture-anon",SUPABASE_SERVICE_ROLE_KEY:"fixture-service"};
const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json"}});
function check(value:unknown,message:string){if(!value)throw Error(message);}
function equal(actual:unknown,expected:unknown){check(JSON.stringify(actual)===JSON.stringify(expected),"Fixture assertion failed: "+JSON.stringify({actual,expected}));}
const call=(body:unknown,authorization:string|null="Bearer fixture-member",method="POST")=>new Request("https://fixture.invalid/functions/v1/supplemental-calendar-refresh",{method,headers:authorization?{Authorization:authorization,"Content-Type":"application/json"}:{"Content-Type":"application/json"},...(method==="POST"?{body:JSON.stringify(body)}:{})});
function fixture({user=reply({id:actor}),claim=reply({status:"claimed",lease_id:lease,source_id:source,owner_profile_id:owner,feed_url:secret}),finishStatus="updated",failRead=false,failSave=false}:{user?:Response;claim?:Response;finishStatus?:string;failRead?:boolean;failSave?:boolean}={}){
 const calls:Array<{url:string;auth:string|null;body:Record<string,unknown>|null}>=[];let reads=0;
 const handler=createSupplementalRefreshHandler({
  getEnv:key=>env[key],
  request:async(url,options)=>{
   const body=typeof options?.body==="string"?JSON.parse(options.body):null;
   const auth=new Headers(options?.headers).get("authorization");
   calls.push({url,auth,body});
   check(options?.redirect==="error","Redirect policy");
   if(url.endsWith("/auth/v1/user")){equal(auth,"Bearer fixture-member");return user;}
   equal(auth,"Bearer fixture-service");
   if(url.includes("/claim_toolbox_supplemental_calendar_"))return claim;
   if(url.endsWith("/finish_toolbox_supplemental_calendar_refresh")){
    if(body.p_annual===null)return reply({status:"failed"});
    return failSave?reply({error:"fictional"},409):reply({status:finishStatus,event_count:0,refreshed_at:"2026-12-04T12:00:00Z"});
   }
   throw Error("Unexpected fixture request");
  },
  read:async raw=>{reads++;equal(raw,secret);if(failRead)throw Error("fictional provider failure");return annual;}
 });
 return {handler,calls,reads:()=>reads};
}
Deno.test("anonymous, malformed and wrong method requests cannot reach Auth, database or feeds",async()=>{
 const f=fixture();
 equal((await f.handler(call(null,null,"OPTIONS"))).status,204);
 const anon=await f.handler(call({unit_id:unit,mode:"auto"},null));equal(anon.status,401);equal(await anon.json(),{error:"Sign-in required"});
 equal((await f.handler(call(null,null,"GET"))).status,405);
 equal((await f.handler(call({unit_id:"bad",mode:"auto"}))).status,400);
 equal((await f.handler(call({unit_id:unit,source_id:source,mode:"auto"}))).status,400);
 equal((await f.handler(call({unit_id:unit,source_id:source,mode:"bad"}))).status,400);
 equal((await f.handler(call({unit_id:unit,extra:"x".repeat(1500)}))).status,413);
 equal(f.calls.length,0);equal(f.reads(),0);
});
Deno.test("invalid user and denied source never fetch provider or claim a lease",async()=>{
 const invalid=fixture({user:reply({error:"invalid"},401)});
 equal((await invalid.handler(call({unit_id:unit,mode:"auto"}))).status,401);
 equal(invalid.calls.length,1);equal(invalid.reads(),0);
 const denied=fixture({claim:reply({status:"denied"})});
 equal((await denied.handler(call({unit_id:unit,source_id:source}))).status,403);
 equal(denied.calls.length,2);equal(denied.reads(),0);
 equal(denied.calls[1].body,{p_unit_id:unit,p_source_id:source,p_actor_id:actor});
 const cached=fixture({claim:reply({status:"cached"})});
 equal(await (await cached.handler(call({unit_id:unit,mode:"auto"}))).json(),{status:"cached"});
 equal(cached.reads(),0);
});
Deno.test("manual refresh is actor-bound and automatic refresh discloses no owner, source or count",async()=>{
 const manual=fixture(),mr=await manual.handler(call({unit_id:unit,source_id:source}));
 equal(mr.status,200);equal(await mr.json(),{status:"updated",refreshed_at:"2026-12-04T12:00:00Z",event_count:0});
 equal(manual.calls[2].body,{p_unit_id:unit,p_source_id:source,p_actor_id:actor,p_lease_id:lease,p_annual:annual});
 const auto=fixture(),ar=await auto.handler(call({unit_id:unit,mode:"auto"}));
 equal(ar.status,200);equal(await ar.json(),{status:"updated"});
 equal(auto.calls[1].body,{p_unit_id:unit,p_actor_id:actor});
 equal(auto.calls[2].body,{p_unit_id:unit,p_source_id:source,p_actor_id:owner,p_lease_id:lease,p_annual:annual});
 equal(auto.reads(),1);
});
Deno.test("provider and write failures release the exact lease without leaking subscription credentials",async()=>{
 for(const f of [fixture({failRead:true}),fixture({failSave:true})]){
  const r=await f.handler(call({unit_id:unit,mode:"auto"}));check([409,502].includes(r.status),"Failure status");
  const text=await r.text();check(!text.includes(secret)&&!text.includes(owner)&&!text.includes("abcdefghijklmnop"),"Secret in failure response");
  equal(f.calls.at(-1)?.body,{p_unit_id:unit,p_source_id:source,p_actor_id:owner,p_lease_id:lease,p_annual:null});
 }
 const stale=fixture({finishStatus:"stale"});
 equal((await stale.handler(call({unit_id:unit,mode:"auto"}))).status,409);
 equal(stale.calls.length,3);
});
