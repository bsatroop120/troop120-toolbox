import { config,start,verifyState,exchange,refresh,DRIVE_SCOPE,REDIRECT } from "./oauth.ts";
const unit="00000000-0000-4000-8000-000000000001",other="00000000-0000-4000-8000-000000000002",actor="00000000-0000-4000-8000-000000000003";
const vars:Record<string,string>={BASECAMP_DRIVE_OAUTH_MODE:"pilot",BASECAMP_DRIVE_OAUTH_PILOT_UNITS:JSON.stringify([unit]),BASECAMP_DRIVE_OAUTH_CLIENT_ID:"fictional.apps.googleusercontent.com",BASECAMP_DRIVE_OAUTH_CLIENT_SECRET:"fixture-secret-never-in-authorization-url",BASECAMP_DRIVE_OAUTH_STATE_KEY:btoa("1".repeat(32))};
const env=(key:string)=>vars[key];
function assert(v:unknown){if(!v)throw Error("Assertion failed");}
async function rejects(f:()=>Promise<unknown>){let rejected=false;try{await f();}catch{rejected=true;}assert(rejected);}
Deno.test("OAuth is disabled unless explicitly approved, with no cross-unit pilot",async()=>{
 assert(!await config(other,env));assert(!await config(unit,k=>k==="BASECAMP_DRIVE_OAUTH_MODE"?undefined:env(k)));
 assert(!await config(unit,k=>k==="BASECAMP_DRIVE_OAUTH_STATE_KEY"?"bad":env(k)));
 assert(await config(unit,env));
});
Deno.test("authorization code with PKCE, encrypted actor and unit-bound expiring state",async()=>{
 const c=(await config(unit,env))!,now=100000, url=new URL(await start(c,unit,actor,null,now)),state=url.searchParams.get("state")!;
 assert(url.origin==="https://accounts.google.com"&&url.searchParams.get("redirect_uri")===REDIRECT);
 assert(url.searchParams.get("scope")==="openid email "+DRIVE_SCOPE&&url.searchParams.get("access_type")==="offline"&&url.searchParams.get("code_challenge_method")==="S256");
 assert(!state.includes(unit)&&!state.includes(actor)&&!url.href.includes(vars.BASECAMP_DRIVE_OAUTH_CLIENT_SECRET));
 const data=await verifyState(c,state,unit,actor,null,now);
 assert(data.verifier.length===43);
 await rejects(()=>verifyState(c,state,other,actor,null,now));
 await rejects(()=>verifyState(c,state,unit,other,null,now));
 await rejects(()=>verifyState(c,state,unit,actor,other,now));
 await rejects(()=>verifyState(c,state,unit,actor,null,now+600001));
 await rejects(()=>verifyState(c,"A"+state,unit,actor,null,now));
});
Deno.test("exchange never accepts broad write scope or missing offline permission",async()=>{
 const c=(await config(unit,env))!,now=100000, url=new URL(await start(c,unit,actor,null,now)),state=await verifyState(c,url.searchParams.get("state")!,unit,actor,null,now);
 const good={access_token:"fake-access",refresh_token:"fake-refresh",token_type:"Bearer",scope:DRIVE_SCOPE+" openid https://www.googleapis.com/auth/userinfo.email"};
 const get=(t:Record<string,unknown>)=>async (url:string,options?:RequestInit)=>{
  if(url.endsWith("/token")){assert((options?.body as URLSearchParams).get("code_verifier")===state.verifier);return Response.json(t);}
  assert(url==="https://openidconnect.googleapis.com/v1/userinfo");return Response.json({sub:"123",email:"unit@example.test",email_verified:true});
 };
 const result=await exchange(c,state,"fictional-code",get(good));assert(result.subject==="123"&&result.refresh_token==="fake-refresh");
 await rejects(()=>exchange(c,state,"fictional-code",get({...good,scope:DRIVE_SCOPE+" https://www.googleapis.com/auth/drive"})));
 await rejects(()=>exchange(c,state,"fictional-code",get({...good,refresh_token:null})));
 const refreshed=await refresh(c,{revision:unit,...result},async()=>Response.json({access_token:"new-access",token_type:"Bearer"}));assert(refreshed==="new-access");
});
