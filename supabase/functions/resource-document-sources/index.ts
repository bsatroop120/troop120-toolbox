import { withBasecampCors } from "../_shared/basecamp_cors.ts";
import { parseFolder, listFolder, selectUnitAccount, googleToken } from "./drive.ts";
const cors={"Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type, x-supabase-api-version, x-region, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"private, no-store","Vary":"Origin"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
Deno.serve(withBasecampCors(async req=>{
  if(req.method==="OPTIONS")return new Response(null,{headers:cors,status:204});
  if(req.method!=="POST")return reply({error:"Invalid method"},405);
  const bearer=req.headers.get("Authorization");
  if(!bearer?.startsWith("Bearer "))return reply({error:"Sign in required"},401);
  const api=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_ANON_KEY");
  if(!api||!key)return reply({error:"Service unavailable"},503);
  const headers={Authorization:bearer,apikey:key,"Content-Type":"application/json"};
  const fetcher=(url:string,options:RequestInit={})=>fetch(url,{...options,redirect:"error",signal:AbortSignal.timeout(15000)});
  let input;
  try{
    const body=await req.text();if(body.length>1024)return reply({error:"Request too large"},413);
    input=JSON.parse(body);
    if(!input||typeof input.unit_id!=="string"||!uuid.test(input.unit_id)||!["capabilities","list"].includes(input.action)||
      input.action==="list"&&(typeof input.resource_id!=="string"||!uuid.test(input.resource_id)))throw Error();
  }catch{return reply({error:"Invalid request"},400);}
  try{
    const user=await fetcher(api+"/auth/v1/user",{headers});
    if(!user.ok)return reply({error:"Sign in required"},401);
    const id=(await user.json()).id;if(typeof id!=="string"||!uuid.test(id))return reply({error:"Sign in required"},401);
    // No shared fallback credential. A future unit cannot request files using
    // Troop 120's Google credential, even if it knows another folder ID.
    const getAccount=()=>selectUnitAccount(Deno.env.get("RESOURCE_DRIVE_ACCOUNTS"),input.unit_id);
    if(input.action==="capabilities"){
      const res=await fetcher(api+"/rest/v1/rpc/get_toolbox_document_source_capabilities",{method:"POST",headers,body:JSON.stringify({p_unit_id:input.unit_id})});
      if(!res.ok)return reply({error:"Document sources unavailable"},403);
      const data=await res.json();
      if(data?.native_upload!==true)return reply({error:"Administrator access required"},403);
      return reply({native_upload:true,connected_folder:!!getAccount()});
    }
    // Use the member's JWT and existing section/card RLS, never a service-role
    // bypass. Only the saved folder on the requested visible card can be listed.
    async function getCard(){
      const query=new URLSearchParams({select:"id,unit_id,card_type,url,version",id:"eq."+input.resource_id,unit_id:"eq."+input.unit_id,card_type:"eq.connected-folder"});
      const response=await fetcher(api+"/rest/v1/toolbox_resources?"+query,{headers});
      if(!response.ok)throw Error("Resource unavailable");
      const rows=await response.json();return Array.isArray(rows)&&rows.length===1?rows[0]:null;
    }
    const card=await getCard();if(!card)return reply({error:"Resource unavailable"},404);
    const folder=parseFolder(card.url),account=getAccount();
    if(!folder||!account)return reply({error:"Folder connection not configured"},503);
    const token=await googleToken(account,fetcher);
    const files=await listFolder(folder,token,fetcher);
    const latest=await getCard();
    if(!latest||latest.url!==card.url||latest.version!==card.version)return reply({error:"Resource changed; refresh"},409);
    // Names and links only. Google enforces document-level access on open.
    return reply({files});
  }catch{return reply({error:"Unable to list this folder. Check the connection and folder sharing."},502);}
}));
