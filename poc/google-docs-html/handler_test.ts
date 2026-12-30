// Isolated HTTP-handler test: never reaches Google or Supabase. Synthetic credentials only.
Deno.test("HTML POC reuses the authenticated unit/document boundary",async()=>{
 const env={SUPABASE_URL:"https://fixture.invalid",SUPABASE_ANON_KEY:"fixture",SUPABASE_SERVICE_ROLE_KEY:"fixture-service",GOOGLE_DOCS_HTML_POC:"true",RESOURCE_DRIVE_VERIFIED_UNITS:'["11111111-1111-1111-1111-111111111111"]'};
 const unit="11111111-1111-1111-1111-111111111111",other="22222222-2222-2222-2222-222222222222",button="33333333-3333-3333-3333-333333333333",doc="fictional-document";
 const key=await crypto.subtle.generateKey({name:"RSASSA-PKCS1-v1_5",modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:"SHA-256"},true,["sign","verify"]);
 const pem="-----BEGIN PRIVATE KEY-----\n"+btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey("pkcs8",key.privateKey))))+"\n-----END PRIVATE KEY-----";
 for(const [k,v] of Object.entries(env))Deno.env.set(k,v);
 Deno.env.set("RESOURCE_DRIVE_ACCOUNTS",JSON.stringify({[unit]:{type:"service_account",client_email:"fixture@unit.iam.gserviceaccount.com",private_key:pem}}));
 let handler!:(r:Request)=>Promise<Response>,google=0,layoutCount=0,revoked=false,downloadAllowed=true,providerDenied=false,oversize=false;
 const originalServe=Deno.serve,originalFetch=globalThis.fetch;
 const assert=(value:unknown,message:string)=>{if(!value)throw Error(message)};
 try{
  Deno.serve=((fn:typeof handler)=>{handler=fn;return {} }) as unknown as typeof Deno.serve;
  globalThis.fetch=(async(input:RequestInfo|URL,init?:RequestInit)=>{
   const url=String(input);
   if(url.endsWith("/auth/v1/user"))return Response.json({id:unit});
   if(url.includes("/rpc/get_toolbox_admin_navigation_layout")){
    const body=JSON.parse(String(init?.body));
    layoutCount++;
    if(body.p_unit_id!==unit)return Response.json({code:"42501"},{status:403});
    return Response.json({revision:revoked&&layoutCount>1?2:1,items:[{sections:[{buttons:[{id:button,kind:"google-document",target:"https://docs.google.com/document/d/"+doc+"/edit"}]}]}]});
   }
   if(url.includes("/rest/v1/toolbox_drive_credentials?"))return Response.json([]);
   if(url==="https://oauth2.googleapis.com/token"){google++;return Response.json({access_token:"fixture-google-token"})}
   if(url.includes("www.googleapis.com/drive/v3/files/")){
    google++;
    assert(new Headers(init?.headers).get("Authorization")==="Bearer fixture-google-token","assigned provider token");
    if(providerDenied)return new Response(null,{status:403});
    if(url.includes("/export?")){
     assert(url.endsWith("application%2Fzip"),"ZIP export MIME");
     const zip=new Uint8Array(22);zip.set([80,75,3,4]);
     return new Response(zip,{headers:oversize?{"content-length":"10485761"}:{}});
    }
    return Response.json({id:doc,mimeType:"application/vnd.google-apps.document",trashed:false,capabilities:{canDownload:downloadAllowed}});
   }
   throw Error("Unexpected mock request");
  }) as typeof fetch;
  await import("../../supabase/functions/resource-document-sources/index.ts");
  const request=(u=unit,d=doc,auth=true)=>handler(new Request("https://fixture.invalid",{method:"POST",headers:{"Content-Type":"application/json",...(auth?{Authorization:"Bearer fixture-user"}:{})},body:JSON.stringify({action:"poc-read-navigation-html",unit_id:u,button_id:button,document_id:d})}));
  assert((await request(unit,doc,false)).status===401&&google===0,"anonymous denied");
  Deno.env.delete("GOOGLE_DOCS_HTML_POC");assert((await request()).status===404&&google===0,"disabled by default");Deno.env.set("GOOGLE_DOCS_HTML_POC","true");
  assert((await request(other)).status>=400&&google===0,"other unit denied before Google");
  assert((await request(unit,"unrelated-document")).status===404&&google===0,"unrelated doc denied before Google");
  layoutCount=0;let res=await request();assert(res.status===200&&res.headers.get("Content-Type")==="application/zip"&&res.headers.get("Cache-Control")==="private, no-store","authorized ZIP response");
  assert((await res.arrayBuffer()).byteLength===22,"fixture bytes");
  layoutCount=0;revoked=true;assert((await request()).status===409,"permission/layout changed before returning");revoked=false;
  providerDenied=true;assert((await request()).status>=400,"provider denied");providerDenied=false;
  downloadAllowed=false;assert((await request()).status>=400,"download permission denied");downloadAllowed=true;
  oversize=true;assert((await request()).status>=400,"oversized export denied");
 }finally{
  Deno.serve=originalServe;globalThis.fetch=originalFetch;
  for(const k of [...Object.keys(env),"RESOURCE_DRIVE_ACCOUNTS"])Deno.env.delete(k);
 }
});
