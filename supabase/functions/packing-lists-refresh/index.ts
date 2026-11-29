// Read-only, administrator-approved snapshots from the configured Drive folder.
// No folder IDs, resource keys, document text or credentials in the repository.
const cors={"Access-Control-Allow-Origin":"https://bsatroop120.github.io","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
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
  if(!response.ok)throw Error("Google authentication failed");
  const token=(await response.json()).access_token;
  if(typeof token!=="string"||!token)throw Error("Google token unavailable");
  return token;
}

const idPattern=/^[A-Za-z0-9_-]{10,200}$/;
const categories=new Set(["backpacking","truck-camping","day-hikes","summer-camp","uss-yorktown","chuck-box"]);
const nativeType="application/vnd.google-apps.document";
type Folder={folder_id:string,resource_key:string|null};
function driveHeaders(token:string,folder:Folder){const headers:Record<string,string>={Authorization:"Bearer "+token};if(folder.resource_key)headers["X-Goog-Drive-Resource-Keys"]=folder.folder_id+"/"+folder.resource_key;return headers;}
async function listDocs(folder:Folder,token:string){
  const headers=driveHeaders(token,folder);
  const access=await safeFetch("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(folder.folder_id)+"?fields=id,mimeType,trashed&supportsAllDrives=true",{headers});
  if(!access.ok)throw Error("Folder inaccessible");
  const meta=await access.json();if(meta.id!==folder.folder_id||meta.trashed||meta.mimeType!=="application/vnd.google-apps.folder")throw Error("Invalid folder");
  const docs:Record<string,unknown>[]=[];let skipped=0,total=0,pages=0,pageToken:string|undefined;
  do{
    if(++pages>5)throw Error("Folder listing capacity exceeded");
    const query=new URLSearchParams({q:"'"+folder.folder_id+"' in parents and trashed = false",fields:"nextPageToken,incompleteSearch,files(id,name,mimeType,modifiedTime)",pageSize:"100",supportsAllDrives:"true",includeItemsFromAllDrives:"true",orderBy:"name"});
    if(pageToken)query.set("pageToken",pageToken);
    const res=await safeFetch("https://www.googleapis.com/drive/v3/files?"+query,{headers});
    if(!res.ok)throw Error("Folder inaccessible");
    const page=await res.json();if(page.incompleteSearch||!Array.isArray(page.files))throw Error("Incomplete folder listing");
    for(const file of page.files){if(++total>200)throw Error("Folder capacity exceeded");
      if(file.mimeType===nativeType&&idPattern.test(file.id)&&typeof file.name==="string"&&file.name.trim().length>0&&file.name.length<=240&&Number.isFinite(Date.parse(file.modifiedTime)))
        docs.push({id:file.id,title:file.name,modified_time:file.modifiedTime});
      else skipped++;
    }
    pageToken=typeof page.nextPageToken==="string"&&page.nextPageToken?page.nextPageToken:undefined;
  }while(pageToken);
  return {documents:docs,skipped};
}
const maxPdfBytes=2*1024*1024;
async function readPdf(response:Response){
  if(!response.ok||!response.body)throw Error("PDF export failed");
  const length=Number(response.headers.get("Content-Length")||0);
  if(length>maxPdfBytes){await response.body.cancel();throw Error("PDF too large")}
  const reader=response.body.getReader(),chunks:Uint8Array[]=[];let total=0;
  try{
    while(true){
      const {done,value}=await reader.read();if(done)break;
      total+=value.byteLength;if(total>maxPdfBytes){await reader.cancel();throw Error("PDF too large")}
      chunks.push(value);
    }
  }finally{reader.releaseLock()}
  const pdf=new Uint8Array(total);let offset=0;
  for(const chunk of chunks){pdf.set(chunk,offset);offset+=chunk.length}
  if(total<5||pdf[0]!==37||pdf[1]!==80||pdf[2]!==68||pdf[3]!==70||pdf[4]!==45)throw Error("Invalid PDF export");
  const pieces:string[]=[];
  for(let i=0;i<pdf.length;i+=32768)pieces.push(String.fromCharCode(...pdf.subarray(i,i+32768)));
  return btoa(pieces.join(""));
}
async function readDoc(id:string,folder:Folder,token:string){
  const base="https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(id),headers=driveHeaders(token,folder);
  const meta=async()=>{
    const res=await safeFetch(base+"?fields=id,name,mimeType,modifiedTime,version,trashed,parents&supportsAllDrives=true",{headers});
    if(!res.ok)throw Error("Document inaccessible");
    const x=await res.json();
    if(x.id!==id||x.mimeType!==nativeType||x.trashed||!Array.isArray(x.parents)||!x.parents.includes(folder.folder_id)||!x.version||typeof x.name!=="string"||!x.name.trim()||x.name.trim().length>240||!Number.isFinite(Date.parse(x.modifiedTime)))throw Error("Document outside configured folder or invalid");
    return x;
  };
  const before=await meta();
  const [res,pdfResponse]=await Promise.all([safeFetch(base+"/export?mimeType=text%2Fplain",{headers}),safeFetch(base+"/export?mimeType=application%2Fpdf",{headers})]);
  if(!res.ok)throw Error("Export failed");
  const [raw,pdf_base64]=await Promise.all([res.text(),readPdf(pdfResponse)]);
  const text=raw.replace(/^\uFEFF/,"").replace(/\r\n?/g,"\n");
  if(!text.trim()||text.length>30000)throw Error("Invalid packing list text");
  const after=await meta();
  if(before.version!==after.version||before.modifiedTime!==after.modifiedTime)throw Error("Document changed during export");
  return {title:after.name,body_text:text,source_modified_at:after.modifiedTime,pdf_base64};
}
Deno.serve(async req=>{
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
  if(req.method!=="POST")return reply({error:"Method not allowed"},405);
  const bearer=req.headers.get("Authorization");
  if(!bearer?.startsWith("Bearer "))return reply({error:"Sign-in required"},401);
  let body;
  try{const raw=await req.text();if(raw.length>2048)return reply({error:"Request too large"},413);body=JSON.parse(raw);
    if(!body||typeof body.unit_id!=="string"||!(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.unit_id))||!["list","import","import_formatted"].includes(body.action))throw Error();
    if(body.action!=="list"&&(typeof body.source_id!=="string"||!idPattern.test(body.source_id)||!categories.has(body.category)||!Number.isSafeInteger(body.expected_version)||body.expected_version<0||body.expected_version>2147483646))throw Error();
  }catch{return reply({error:"Invalid request"},400)}
  const api=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!api||!anon||!service)return reply({error:"Sync not configured"},503);
  const caller={Authorization:bearer,apikey:anon,"Content-Type":"application/json"};
  try{
    const user=await safeFetch(api+"/auth/v1/user",{headers:caller});
    if(!user.ok)return reply({error:"Sign-in required"},401);
    const actor=(await user.json()).id;if(typeof actor!=="string")return reply({error:"Sign-in required"},401);
    const allowed=await safeFetch(api+"/rest/v1/rpc/can_refresh_toolbox_bylaws",{method:"POST",headers:caller,body:JSON.stringify({p_unit_id:body.unit_id})});
    if(!allowed.ok||await allowed.json()!==true)return reply({error:"Administrator access required"},403);
    const config=await safeFetch(api+"/rest/v1/toolbox_packing_source?select=folder_id,resource_key&unit_id=eq."+encodeURIComponent(body.unit_id),{headers:caller});
    if(!config.ok)return reply({error:"Packing source unavailable"},409);
    const rows=await config.json();const folder=rows[0] as Folder|undefined;
    if(!folder||!idPattern.test(folder.folder_id)||folder.resource_key!==null&&!/^[A-Za-z0-9_-]{1,200}$/.test(folder.resource_key))return reply({error:"Configure a valid folder first"},409);
    const account=Deno.env.get("BYLAWS_GOOGLE_SERVICE_ACCOUNT");if(!account)return reply({error:"Google service account not configured"},503);
    const token=await googleToken(account);
    if(body.action==="list")return reply(await listDocs(folder,token));
    const doc=await readDoc(body.source_id,folder,token);
    const saved=await safeFetch(api+"/rest/v1/rpc/save_toolbox_packing_document",{method:"POST",headers:{Authorization:"Bearer "+service,apikey:service,"Content-Type":"application/json"},
      body:JSON.stringify({p_unit_id:body.unit_id,p_actor_id:actor,p_folder_id:folder.folder_id,p_source_id:body.source_id,p_category:body.category,p_title:doc.title,p_body_text:doc.body_text,p_source_modified_at:doc.source_modified_at,p_expected_version:body.expected_version,p_pdf_base64:doc.pdf_base64})});
    if(!saved.ok)return reply({error:"Unable to save the packing list. Previous version retained."},409);
    const row=await saved.json();return reply({row});
  }catch{return reply({error:"Unable to read the configured Drive folder or document. Previous copies retained."},502)}
});
