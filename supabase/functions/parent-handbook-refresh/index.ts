import { withBasecampCors } from "../_shared/basecamp_cors.ts";
// Server-side refresh from the configured Google Doc. No document contents or keys in GitHub.
const cors={"Access-Control-Allow-Origin":"https://bsatroop120.github.io","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type, x-supabase-api-version, x-region, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
class SyncFailure extends Error{
  constructor(public readonly code:string, message:string, public readonly status=502){super(message);}
}
const bytes=(s:string)=>new TextEncoder().encode(s);
const b64url=(a:Uint8Array)=>btoa(String.fromCharCode(...a)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const json64=(v:unknown)=>b64url(bytes(JSON.stringify(v)));
const safeFetch=(url:string,options:RequestInit={})=>fetch(url,{...options,redirect:"error",signal:AbortSignal.timeout(15000)});
async function googleToken(raw:string){
  const account=JSON.parse(raw);
  if(account.type!=="service_account"||typeof account.client_email!=="string"||typeof account.private_key!=="string")throw Error("Google service account not configured");
  const pem=account.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g,"");
  const key=await crypto.subtle.importKey("pkcs8",Uint8Array.from(atob(pem),c=>c.charCodeAt(0)),{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["sign"]);
  const iat=Math.floor(Date.now()/1000);
  const assertion=json64({alg:"RS256",typ:"JWT"})+"."+json64({iss:account.client_email,scope:"https://www.googleapis.com/auth/drive.readonly",aud:"https://oauth2.googleapis.com/token",iat,exp:iat+300});
  const signature=new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5",key,bytes(assertion)));
  const response=await safeFetch("https://oauth2.googleapis.com/token",{method:"POST",body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion:assertion+"."+b64url(signature)})});
  if(!response.ok)throw new SyncFailure("google_auth","Google service-account authentication failed (HTTP "+response.status+").");
  const token=(await response.json()).access_token;
  if(typeof token!=="string"||!token)throw Error("Google token unavailable");
  return token;
}
function policySource(value:unknown){
  if(typeof value!=="string"||value.length>2048||/[\s\u0000-\u001f\u007f\\]/.test(value))return null;
  const m=value.match(/^https:\/\/docs\.google\.com\/document\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{10,200})(?:\/(?:edit|view|preview))?\/?(?:\?([^#]*))?(?:#.*)?$/);
  if(!m)return null;
  let key:string|null=null;
  try{
    for(const part of (m[2]||"").split("&")){
      const i=part.indexOf("="),name=decodeURIComponent(i<0?part:part.slice(0,i));
      if(name!=="resourcekey")continue;
      const v=decodeURIComponent(i<0?"":part.slice(i+1));
      if(key!==null||!/^[A-Za-z0-9_-]{1,200}$/.test(v))return null;
      key=v;
    }
  }catch{return null}
  const base="https://docs.google.com/document/d/"+m[1];
  return {id:m[1],key,url:base+"/edit"+(key?"?resourcekey="+key:"")};
}
async function readGoogleDocument(id:string,token:string,key:string|null,sourceUrl:string){
  const base="https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(id);
  const headers:Record<string,string>={Authorization:"Bearer "+token};
  if(key)headers["X-Goog-Drive-Resource-Keys"]=id+"/"+key;
  const metadata=async()=>{
    const r=await safeFetch(base+"?fields=id,name,mimeType,modifiedTime,version,trashed",{headers});
    if(!r.ok)throw new SyncFailure("google_metadata","Google Drive could not read the document (HTTP "+r.status+"). Confirm the service account has Viewer access.");
    const d=await r.json();
    if(d.id!==id||d.mimeType!=="application/vnd.google-apps.document"||d.trashed||typeof d.name!=="string"||!d.version||!Number.isFinite(Date.parse(d.modifiedTime)))throw new SyncFailure("google_metadata_invalid","Google Drive did not return valid native Google Docs metadata.");
    if(!/parent.*scout.*(?:handbook|information.*booklet)/i.test(d.name))throw new SyncFailure("title_validation","The document title must identify a parent and scout handbook or information booklet.",422);
    return d;
  };
  const before=await metadata();
  const response=await safeFetch(base+"/export?mimeType=text%2Fplain",{headers});
  if(!response.ok)throw new SyncFailure("google_export","Google Drive could not export the handbook text (HTTP "+response.status+").");
  const text=(await response.text()).replace(/^\uFEFF/,"").replace(/\r\n?/g,"\n");
  if(text.trim().length<100||text.length>250000)throw new SyncFailure("text_size","The exported handbook is empty, too short, or exceeds the text size limit.",422);
  if(!/parent[\s\S]{0,100}scout[\s\S]{0,100}(?:handbook|information[\s\S]{0,30}booklet)/i.test(text))throw new SyncFailure("text_validation","The exported text does not contain the expected parent and scout handbook heading.",422);
  const after=await metadata();
  if(before.version!==after.version||before.modifiedTime!==after.modifiedTime)throw new SyncFailure("source_changed","The Google document changed during import. Please sync again.",409);
  return {title:after.name,body_text:text,source_modified_at:after.modifiedTime,source_url:sourceUrl};
}
Deno.serve(withBasecampCors(async req=>{
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
  if(req.method!=="POST")return reply({error:"Method not allowed"},405);
  const bearer=req.headers.get("Authorization");
  if(!bearer?.startsWith("Bearer "))return reply({error:"Sign-in required"},401);
  let unit:string,source:ReturnType<typeof policySource>,expected:string|null;
  try{
    const raw=await req.text();if(raw.length>4096)return reply({error:"Request too large"},413);
    const body=JSON.parse(raw);
    unit=body.unit_id;source=policySource(body.source_url);
    expected=body.expected_refreshed_at;
    if(!source||!(expected===null||(typeof expected==="string"&&expected.length<=50&&Number.isFinite(Date.parse(expected)))))throw Error("Invalid source or revision");
    if(typeof unit!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(unit))throw Error("Invalid unit");
  }catch{return reply({error:"Invalid request"},400);}
  const api=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!api||!anon||!service)return reply({error:"Refresh not configured"},503);
  const caller={Authorization:bearer,apikey:anon,"Content-Type":"application/json"};
  let stage="sign-in verification";
  try{
    const user=await safeFetch(api+"/auth/v1/user",{headers:caller});
    if(!user.ok)return reply({error:"Sign-in required"},401);
    const actor=(await user.json()).id;
    if(typeof actor!=="string")return reply({error:"Sign-in required"},401);
    stage="administrator authorization";
    const allowed=await safeFetch(api+"/rest/v1/rpc/can_refresh_toolbox_parent_handbook",{method:"POST",headers:caller,body:JSON.stringify({p_unit_id:unit})});
    if(!allowed.ok)return reply({error:"Handbook authorization check failed (HTTP "+allowed.status+")."},503);
    if(await allowed.json()!==true)return reply({error:"Administrator access required"},403);
    const account=Deno.env.get("BYLAWS_GOOGLE_SERVICE_ACCOUNT");
    if(!account||!source)return reply({error:"Google document connection not configured"},503);
    const serverHeaders={Authorization:"Bearer "+service,apikey:service,"Content-Type":"application/json"};
    stage="snapshot lookup";
    const existing=await safeFetch(api+"/rest/v1/toolbox_parent_handbook?select=refreshed_at&unit_id=eq."+encodeURIComponent(unit),{headers:serverHeaders});
    if(!existing.ok)return reply({error:"Handbook storage unavailable"},503);
    const rows=await existing.json();
    if(!Array.isArray(rows)||rows.length>1||(rows[0]?.refreshed_at??null)!==expected)return reply({error:"Handbook changed; refresh before syncing"},409);
    stage="Google service-account authentication";
    const token=await googleToken(account);
    stage="Google document retrieval";
    const snapshot=await readGoogleDocument(source.id,token,source.key,source.url);
    stage="database snapshot save";
    const save=await safeFetch(api+"/rest/v1/rpc/save_toolbox_parent_handbook_snapshot",{method:"POST",headers:serverHeaders,body:JSON.stringify({p_unit_id:unit,p_actor_id:actor,p_source_url:snapshot.source_url,p_title:snapshot.title,p_body_text:snapshot.body_text,p_source_modified_at:snapshot.source_modified_at,p_expected_refreshed_at:expected})});
    if(!save.ok){
      let code="";
      try{const result=await save.json();if(typeof result.code==="string"&&/^[0-9A-Z]{5}$/.test(result.code))code=result.code;}catch{}
      console.error("parent-handbook-refresh: database save failed",save.status,code);
      return reply({error:"Database could not save the handbook (HTTP "+save.status+(code?", code "+code:"")+"). Reopen the page before retrying."},409);
    }
    return reply({refreshed_at:await save.json()});
  }catch(error){
    if(error instanceof SyncFailure){
      console.error("parent-handbook-refresh:",error.code);
      return reply({error:error.message,code:error.code},error.status);
    }
    console.error("parent-handbook-refresh: failed stage",stage);
    return reply({error:"Handbook sync failed during "+stage+".",code:"sync_stage_failed"},502);
  }
}));
