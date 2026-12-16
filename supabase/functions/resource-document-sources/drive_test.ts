import { parseFolder, selectUnitAccount, selectVerifiedUnitAccount, listFolder, visibleNavigationFolder, driveConnectionStatus, DriveFolderAccessError } from "./drive.ts";
const assert=(ok:unknown,message:string)=>{if(!ok)throw Error(message);};
Deno.test("strict provider URL and unit account isolation",()=>{
 const folder="folder_123456789";
 assert(parseFolder("https://drive.google.com/drive/folders/"+folder)?.id===folder,"valid folder");
 for(const url of ["http://drive.google.com/drive/folders/"+folder,"https://drive.google.com.evil.test/drive/folders/"+folder,"https://drive.google.com/drive/folders/"+folder+"?redirect=x","https://drive.google.com/file/d/"+folder])assert(!parseFolder(url),"reject "+url);
 const a={type:"service_account",client_email:"one@unit.iam.gserviceaccount.com",private_key:"-----BEGIN PRIVATE KEY-----fixture-one"};
 const b={...a,client_email:"two@unit.iam.gserviceaccount.com",private_key:"-----BEGIN PRIVATE KEY-----fixture-two"};
 assert(selectUnitAccount(JSON.stringify({one:a,two:b}),"one")?.client_email===a.client_email,"select assigned credential");
 assert(!selectUnitAccount(JSON.stringify({one:a}),"two"),"no fallback");
 assert(!selectUnitAccount(JSON.stringify({one:a,two:a}),"one"),"duplicate denied");
 const credentials=JSON.stringify({one:a,two:b});
 assert(!selectVerifiedUnitAccount(credentials,undefined,"one"),"credentials alone do not enable Drive");
 assert(!selectVerifiedUnitAccount(credentials,'["two"]',"one"),"other unit verification is insufficient");
 assert(!selectVerifiedUnitAccount(credentials,'{"one":true}',"one"),"malformed approval rejected");
 assert(selectVerifiedUnitAccount(credentials,'["one"]',"one")?.client_email===a.client_email,"verified assigned credential");
 assert(!selectVerifiedUnitAccount(JSON.stringify({one:a,two:a}),'["one"]',"one"),"approval cannot bypass isolation");
});
Deno.test("listing follows pagination and verifies each direct child",async()=>{
 const id="folder_123456789";
 const f={id:"file_123456789",name:"Meeting Plan",mimeType:"application/pdf",parents:[id]};
 let calls=0;
 const result=await listFolder({id,resourceKey:null},"fixture",async(url,options)=>{
   calls++;
   assert((options?.headers as Record<string,string>).Authorization==="Bearer fixture","authorization");
   if(calls===1)return Response.json({id,mimeType:"application/vnd.google-apps.folder",trashed:false});
   if(calls===2)return Response.json({nextPageToken:"page2",files:[f]});
   assert(new URL(url).searchParams.get("pageToken")==="page2","pagination");
   return Response.json({files:[{...f,id:"file_987654321"}]});
 });
 assert(calls===3&&result.length===2&&result[0].url==="https://drive.google.com/open?id="+f.id,"expected listing");
 for(const invalid of [{...f,parents:["other"]},{...f,mimeType:"application/vnd.google-apps.shortcut"}]){
   let first=true,rejected=false;
   try{await listFolder({id,resourceKey:null},"fixture",async()=>{if(first){first=false;return Response.json({id,mimeType:"application/vnd.google-apps.folder"});}return Response.json({files:[invalid]});});}catch{rejected=true;}
   assert(rejected,"unexpected child rejected");
 }
});

Deno.test("navigation folders resolve only authorized saved destinations",()=>{
 const id="fictional-button",target="https://drive.google.com/drive/u/1/folders/fictional-folder?usp=sharing&resourcekey=fictional_key";
 const button={id,kind:"google-folder",target};
 const wrap=(buttons:unknown[])=>({revision:3,items:[{sections:[{buttons}]}]});
 const folder=visibleNavigationFolder(wrap([button]),id);
 assert(folder?.id==="fictional-folder"&&folder.resourceKey==="fictional_key","normalize shared folder URLs without losing resource key");
 assert(!visibleNavigationFolder(wrap([button]),"different-button"),"no arbitrary folder access");
 assert(!visibleNavigationFolder(wrap([button,button]),id),"duplicate IDs rejected");
 assert(!visibleNavigationFolder(wrap([{...button,hidden:true}]),id),"hidden button denied");
 assert(!visibleNavigationFolder(wrap([{...button,kind:"website"}]),id),"external links do not authorize listing");
 assert(!visibleNavigationFolder(wrap([{...button,target:"https://drive.google.com.evil.invalid/drive/folders/fictional-folder"}]),id),"foreign origins rejected");
 assert(!visibleNavigationFolder(wrap([{...button,target:"https://drive.google.com/file/d/fictional-folder"}]),id),"only real folder URL shapes");
 assert(!visibleNavigationFolder({items:[{hidden:true,sections:[{buttons:[button]}]}]},id),"hidden parent denied");
 assert(!visibleNavigationFolder({items:[{sections:[{hidden:true,buttons:[button]}]}]},id),"hidden section denied");
});

Deno.test("Drive status exposes only unit email and distinguishes configuration and authentication",async()=>{
 const key=await crypto.subtle.generateKey({name:"RSASSA-PKCS1-v1_5",modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:"SHA-256"},true,["sign","verify"]);
 const pem="-----BEGIN PRIVATE KEY-----\n"+btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey("pkcs8",key.privateKey))))+"\n-----END PRIVATE KEY-----";
 const email="unit@fixture.iam.gserviceaccount.com";
 const raw=JSON.stringify({unit:{type:"service_account",client_email:email,private_key:pem}});
 let calls=0;
 const fake=async()=>{calls++;return Response.json({access_token:"test-token"});};
 const missing=await driveConnectionStatus(raw,'["other"]',"other",fake);
 assert(missing.status==="missing_credentials"&&missing.service_account_email===null,"other unit denied");
 const pending=await driveConnectionStatus(raw,"[]","unit",fake);
 assert(pending.status==="unverified_unit"&&pending.service_account_email===email&&calls===0,"verification not bypassed");
 const connected=await driveConnectionStatus(raw,'["unit"]',"unit",fake);
 assert(connected.status==="connected"&&connected.service_account_email===email&&calls===1,"verified account authenticates");
 assert(Object.keys(connected).sort().join(",")==="service_account_email,status","no private key or token returned");
 const error=await driveConnectionStatus(raw,'["unit"]',"unit",async()=>new Response(null,{status:401}));
 assert(error.status==="authentication_failed","provider failure distinct");
});
Deno.test("Drive folder sharing failures are distinct from service failure",async()=>{
 for(const status of [403,404,503]){
  let error:unknown;
  try{await listFolder({id:"folder_123456789",resourceKey:null},"fixture",async()=>new Response(null,{status}));}catch(e){error=e;}
  assert((error instanceof DriveFolderAccessError)===(status!==503),"distinguish access failure from temporary service failure");
 }
});
