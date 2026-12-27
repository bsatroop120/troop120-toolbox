import { folderLink, featureFolderOperation, FeatureFolderError } from "./feature_folders.ts";
const assert=(condition:unknown,message:string)=>{if(!condition)throw Error(message);};
const folder="fictional_folder_12345";
const link="https://drive.google.com/drive/folders/"+folder;
const actor="11111111-1111-4111-8111-111111111111",unit="22222222-2222-4222-8222-222222222222";
Deno.test("shared folder URL is strictly normalized",()=>{
 assert(folderLink(link+"?usp=drive_link")?.id===folder,"normal shared URL");
 assert(folderLink(link+"?resourcekey=fake_key&usp=sharing")?.resourceKey==="fake_key","keep resource key");
 for(const input of [link+"?redirect=evil",link+"?resourcekey=a&resourcekey=b",link+"#fragment","http://drive.google.com/drive/folders/"+folder,"https://drive.google.com.evil/drive/folders/"+folder,"https://user@drive.google.com/drive/folders/"+folder])assert(!folderLink(input),"reject unsafe link");
});
Deno.test("feature folder settings reject unauthorized callers and use optimistic unit-specific writes",async()=>{
 let calls=0,row:any=null,allowed=false;
 const fetcher=async(url:string,opts:RequestInit={})=>{
  calls++;
  const u=new URL(url);
  assert(u.pathname.endsWith("/toolbox_google_feature_folders"),"settings table only");
  if(opts.method==="PATCH"||!opts.method){assert(u.searchParams.get("unit_id")==="eq."+unit,"unit filter");assert(u.searchParams.get("feature_code")==="eq.historian","feature filter");}
  if(opts.method==="PATCH"||opts.method==="POST"){
   const body=JSON.parse(String(opts.body));
   assert(body.unit_id===unit&&body.feature_code==="historian","unit-scoped write");
   if(opts.method==="PATCH"&&u.searchParams.get("version")!=="eq."+row.version)return Response.json([]);
   row=body;return Response.json([row]);
  }
  return Response.json(row?[row]:[]);
 };
 const args={unit,actor,feature:"historian",url:"",expected:0,api:"https://fixture.invalid",headers:{},fetcher,authorize:async()=>allowed,getAccount:async()=>null};
 async function reject(p:Promise<unknown>,status:number){try{await p;throw Error("Expected denial");}catch(e){assert(e instanceof FeatureFolderError&&e.status===status,"expected status "+status);}}
 await reject(featureFolderOperation({...args,action:"feature-folder-status"}),403);assert(calls===0,"unauthorized request cannot read");
 allowed=true;let data=await featureFolderOperation({...args,action:"feature-folder-status"});assert("version" in data&&data.version===0,"empty version");
 row={version:4,folder_id:folder,resource_key:null,folder_name:"History",shared_drive:false,verified_at:"2026-12-01T00:00:00Z"};
 await reject(featureFolderOperation({...args,action:"feature-folder-save",expected:3}),409);
 data=await featureFolderOperation({...args,action:"feature-folder-save",expected:4});assert("version" in data&&data.version===5&&data.url==="","clear retains monotonically increasing version");
 await reject(featureFolderOperation({...args,action:"feature-folder-save",expected:4}),409);
 await reject(featureFolderOperation({...args,action:"feature-folder-verify",url:link}),409);
 await reject(featureFolderOperation({...args,action:"feature-folder-status",feature:"other"}),400);
});
Deno.test("verification uses only read-only Google token and exact folder metadata; save verifies again",async()=>{
 const pair=await crypto.subtle.generateKey({name:"RSASSA-PKCS1-v1_5",modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:"SHA-256"},true,["sign","verify"]);
 const pkcs8=new Uint8Array(await crypto.subtle.exportKey("pkcs8",pair.privateKey));
 const account={type:"service_account",client_email:"fixture@example.iam.gserviceaccount.com",private_key:"-----BEGIN PRIVATE KEY-----\n"+btoa(String.fromCharCode(...pkcs8))+"\n-----END PRIVATE KEY-----"};
 let canEdit=true,lookups=0,saves=0;
 const fetcher=async(url:string,options:RequestInit={})=>{
  if(url==="https://oauth2.googleapis.com/token"){assert(options.method==="POST","OAuth only");return Response.json({access_token:"fixture"});}
  if(url.startsWith("https://www.googleapis.com/drive/v3/files/")){lookups++;assert(!options.method||options.method==="GET","no Google writes");assert(url.includes("/"+folder+"?"),"exact folder");return Response.json({id:folder,name:"Historian",mimeType:"application/vnd.google-apps.folder",capabilities:{canEdit,canAddChildren:canEdit}});}
  assert(url.startsWith("https://fixture.invalid/rest/v1/toolbox_google_feature_folders"),"metadata only");
  if(options.method==="POST"){saves++;return Response.json([JSON.parse(String(options.body))]);}
  return Response.json([]);
 };
 const args={unit,actor,feature:"historian",url:link+"?usp=drive_link",expected:0,api:"https://fixture.invalid",headers:{},fetcher,authorize:async()=>true,getAccount:async()=>account};
 const result=await featureFolderOperation({...args,action:"feature-folder-verify"});assert("can_edit" in result&&result.can_edit===true&&result.shared_drive===false,"correctly distinguish My Drive");
 canEdit=false;let denied=false;try{await featureFolderOperation({...args,action:"feature-folder-save"});}catch(e){denied=e instanceof FeatureFolderError&&e.status===403;}assert(denied&&saves===0,"revoked Editor access prevents save");
 canEdit=true;const saved=await featureFolderOperation({...args,action:"feature-folder-save"});assert("url" in saved&&saved.url===link&&lookups===3&&saves===1,"revalidate and persist canonical link");
});
