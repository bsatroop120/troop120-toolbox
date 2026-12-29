import { parseFolder, selectUnitAccount, selectVerifiedUnitAccount, listFolder, visibleNavigationFolder, driveConnectionStatus, DriveFolderAccessError, parseFolderPath, listNavigationFolder, visibleStructuredDocument, visibleGoogleDocument, exportGoogleDocumentPdf, maxGoogleDocumentPdfBytes, exportStructuredDocument, structuredDocumentTextAllowed, scanDashboardNewestFile } from "./drive.ts";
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

Deno.test("Dashboard newest file uses creation time, recursion and ID exclusions",async()=>{
 const root="root_folder_12345",included="included_folder_12345",excluded="excluded_folder_12345",excludedTwo="excluded_folder_22222",excludedChild="excluded_child_12345";
 const native="application/pdf",folderMime="application/vnd.google-apps.folder";
 const file=(id:string,parent:string,createdTime:string,modifiedTime:string)=>({id,name:id,mimeType:native,parents:[parent],createdTime,modifiedTime});
 const children:Record<string,unknown[]>={
  [root]:[
   file("direct_created_newest","root_folder_12345","2026-05-01T00:00:00Z","2026-01-01T00:00:00Z"),
   file("direct_modified_newest","root_folder_12345","2026-02-01T00:00:00Z","2026-12-01T00:00:00Z"),
   {id:included,name:"Included",mimeType:folderMime,parents:[root],createdTime:"2025-01-01T00:00:00Z"},
   {id:excluded,name:"Excluded",mimeType:folderMime,parents:[root],createdTime:"2025-01-01T00:00:00Z"},
   {id:excludedTwo,name:"Also excluded",mimeType:folderMime,parents:[root],createdTime:"2025-01-01T00:00:00Z"}
  ],
  [included]:[file("nested_newest","included_folder_12345","2026-11-01T00:00:00Z","2020-01-01T00:00:00Z")],
  [excluded]:[{id:excludedChild,name:"Nested excluded child",mimeType:folderMime,parents:[excluded],createdTime:"2025-01-01T00:00:00Z"},file("excluded_newest","excluded_folder_12345","2026-12-01T00:00:00Z","2026-12-01T00:00:00Z")],
  [excludedTwo]:[file("second_excluded_newest","excluded_folder_22222","2026-12-02T00:00:00Z","2026-12-02T00:00:00Z")]
 };
 const fake=async(url:string)=>{
  const u=new URL(url);
  if(!u.pathname.endsWith("/files")){
   const id=u.pathname.split("/").pop()||"";
   return Response.json({id,mimeType:folderMime,trashed:false,parents:id===root?[]:[root]});
  }
  const query=u.searchParams.get("q")||"",parent=query.match(/^'([^']+)' in parents/)?.[1]||"";
  const includeFolders=query.includes("application/vnd.google-apps.folder");
  return Response.json({files:((children[parent]||[]) as Record<string,unknown>[]).filter(entry=>includeFolders||entry.mimeType!==folderMime)});
 };
 const direct=await scanDashboardNewestFile({id:root,resourceKey:null},"token",fake,false,new Set());
 assert(direct?.id==="direct_created_newest","creation timestamp wins over modification timestamp and folder records");
 assert(direct?.modified_time==="2026-01-01T00:00:00Z","latest file retains its actual modification timestamp");
 const recursive=await scanDashboardNewestFile({id:root,resourceKey:null},"token",fake,true,new Set([excluded,excludedTwo]));
 assert(direct?.folder_path.length===0 && recursive?.folder_path.join("/")===included,"Dashboard preserves the relative folder path");
 assert(recursive?.id==="nested_newest","recursive search respects multiple excluded folder IDs and descendants");
 (children[included][0] as Record<string,unknown>).name="Renamed meeting plan.pdf";
 assert((await scanDashboardNewestFile({id:root,resourceKey:null},"token",fake,true,new Set([excluded,excludedTwo])))?.name==="Renamed meeting plan.pdf","renamed file metadata is returned on refresh");
 children[included]=[];
 assert((await scanDashboardNewestFile({id:root,resourceKey:null},"token",fake,true,new Set([excluded,excludedTwo])))?.id==="direct_created_newest","deleted newest file falls back to next eligible file");
 const empty=await scanDashboardNewestFile({id:"empty_folder_12345",resourceKey:null},"token",async url=>{
  const u=new URL(url);return u.pathname.endsWith("/files")?Response.json({files:[]}):Response.json({id:"empty_folder_12345",mimeType:folderMime,trashed:false});
 },true,new Set());
 assert(empty===null,"empty folders return no file");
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

Deno.test("nested navigation follows only direct folders beneath the saved root",async()=>{
 const root="root_folder_12345",year="year_folder_12345",month="month_folder_12345",other="unshared_folder_12345",doc="document_12345";
 const entry=(id:string,parent:string,mimeType="application/vnd.google-apps.folder",resourceKey?:string)=>({id,name:id,mimeType,parents:[parent],resourceKey});
 const rootFolder={id:root,resourceKey:"root_key"};
 const parents:Record<string,string[]>={[root]:[],[year]:[root],[month]:[year],[other]:[]};
 const children:Record<string,unknown[]>={[root]:[entry(year,root,undefined,"year_key"),entry(doc,root,"application/pdf")],[year]:[entry(month,year)],[month]:[entry(doc,month,"application/pdf")]};
 const calls:string[]=[];
 const fake=async(url:string,options?:RequestInit)=>{
  const u=new URL(url),headers=options?.headers as Record<string,string>;
  if(u.pathname.endsWith("/files")){
   const id=u.searchParams.get("q")?.match(/^'([^']+)' in parents/)?.[1]||"";
   calls.push("list:"+id);
   assert(id in children,"no arbitrary folder listing");
   assert(u.searchParams.get("q")?.includes("application/vnd.google-apps.folder"),"folders included for navigation");
   return Response.json({files:children[id]});
  }
  const id=u.pathname.split("/").pop()||"";
  calls.push("meta:"+id);
  if(id===year)assert(headers["X-Goog-Drive-Resource-Keys"]===year+"/year_key","provider-derived resource key");
  return Response.json({id,mimeType:"application/vnd.google-apps.folder",trashed:false,parents:parents[id]});
 };
 const first=await listNavigationFolder(rootFolder,[],"token",fake);
 assert(first.length===2&&first[0].url.endsWith(year+"?resourcekey=year_key"),"mixed folder/document root");
 const nested=await listNavigationFolder(rootFolder,[year,month],"token",fake);
 assert(nested.length===1&&nested[0].id===doc,"nested document listing");
 for(const path of [[other],[doc],[month],[year,other],[year,year],[root]]){
  let denied=false;try{await listNavigationFolder(rootFolder,path,"token",fake);}catch(e){denied=e instanceof DriveFolderAccessError;}
  assert(denied,"invalid path denied");
 }
 assert(!calls.includes("meta:"+other)&&!calls.includes("list:"+other),"unrelated folder not queried");
 parents[year]=[other];
 let moved=false;try{await listNavigationFolder(rootFolder,[year],"token",fake);}catch(e){moved=e instanceof DriveFolderAccessError;}
 assert(moved,"moved folder denied before returning children");
 for(const invalid of [null,{},year,[123],["bad/id"],Array(9).fill(year),[year,year]])assert(parseFolderPath(invalid)===null,"invalid path");
 assert(parseFolderPath(undefined)?.length===0&&parseFolderPath([year,month])?.length===2,"root compatibility and nested path");
 const legacy=await listFolder(rootFolder,"token",async(url)=>{
  if(!new URL(url).pathname.endsWith("/files"))return Response.json({id:root,mimeType:"application/vnd.google-apps.folder"});
  assert(!new URL(url).searchParams.get("q")?.includes("application/vnd.google-apps.folder"),"legacy resource listing remains document-only");
  return Response.json({files:[entry(doc,root,"application/pdf")]});
 });
 assert(legacy.length===1,"legacy card listing preserved");
});

Deno.test("structured Google document resolves only the saved visible structured button",()=>{
 const id="fictional-button",target="https://docs.google.com/document/d/fictional-document/edit?resourcekey=key";
 const button={id,kind:"google-document",structured:true,target};
 const wrap=(buttons:unknown[])=>({items:[{sections:[{buttons}]}]});
 const doc=visibleStructuredDocument(wrap([button]),id);
 assert(doc?.id==="fictional-document"&&doc.resourceKey==="key","saved document and resource key");
 for(const denied of [{...button,structured:false},{...button,hidden:true},{...button,kind:"website"},{...button,target:"https://docs.google.com.evil.invalid/document/d/fictional-document/edit"}]){
  assert(!visibleStructuredDocument(wrap([denied]),id),"invalid or standard destination denied");
 }
 assert(!visibleStructuredDocument(wrap([button,button]),id),"duplicate IDs denied");
 assert(!visibleStructuredDocument(wrap([button]),"unrelated"),"unsaved document denied");
 assert(!visibleStructuredDocument({items:[{hidden:true,sections:[{buttons:[button]}]}]},id),"hidden page denied");
});
Deno.test("structured document text export is read-only and rejects inaccessible or oversized files",async()=>{
 const doc={id:"fictional-document",resourceKey:"key"};
 const fake=async(url:string,options?:RequestInit)=>{
  const headers=options?.headers as Record<string,string>;
  assert(headers.Authorization==="Bearer token"&&headers["X-Goog-Drive-Resource-Keys"]===doc.id+"/key","unit token and resource key");
  if(url.includes("/export?")){assert(url.includes("text%2Fmarkdown"),"heading-preserving export");return new Response("# Membership\r\nBe prepared.");}
  return Response.json({id:doc.id,mimeType:"application/vnd.google-apps.document",trashed:false,capabilities:{canDownload:true}});
 };
 assert((await exportStructuredDocument(doc,"token",fake)).text==="# Membership\nBe prepared.","heading text with normalized lines");
 for(const invalid of [new Response(null,{status:403}),Response.json({id:doc.id,mimeType:"application/vnd.google-apps.document",capabilities:{canDownload:false}})]){
  let denied=false;try{await exportStructuredDocument(doc,"token",async()=>invalid);}catch{denied=true;}assert(denied,"inaccessible export rejected");
 }
});

Deno.test("structured Google documents support the existing 250,000-character archive limit",async()=>{
 const doc={id:"fictional-document",resourceKey:null};
 const archived="# Membership\n"+"a".repeat(42518)+"\n# Meetings\nEnd of document";
 assert(structuredDocumentTextAllowed(archived),"production-sized archived bylaws accepted");
 assert(structuredDocumentTextAllowed("x".repeat(250000)),"archive limit accepted");
 assert(!structuredDocumentTextAllowed("x".repeat(250001))&&!structuredDocumentTextAllowed("  "),"oversized or blank documents rejected");
 const fake=(text:string)=>async(url:string)=>url.includes("/export?")?new Response(text):Response.json({id:doc.id,mimeType:"application/vnd.google-apps.document",trashed:false,capabilities:{canDownload:true}});
 assert((await exportStructuredDocument(doc,"fixture",fake(archived))).text===archived,"complete Google export preserved");
 let rejected=false;try{await exportStructuredDocument(doc,"fixture",fake("x".repeat(250001)));}catch{rejected=true;}assert(rejected,"bounded direct export");
});

Deno.test("ordinary Google Docs resolve only visible saved buttons and remain separate from structured viewers",()=>{
 const id="fictional-button",target="https://docs.google.com/document/d/fictional-document/edit?resourcekey=key";
 const button={id,kind:"google-document",structured:false,target};
 const wrap=(buttons:unknown[])=>({items:[{sections:[{buttons}]}]});
 assert(visibleGoogleDocument(wrap([button]),id)?.resourceKey==="key","ordinary configured document");
 for(const denied of [{...button,hidden:true},{...button,structured:true},{...button,kind:"website"},{...button,target:"https://docs.google.com.evil.invalid/document/d/fictional-document/edit"}])assert(!visibleGoogleDocument(wrap([denied]),id),"unavailable document denied");
 assert(!visibleGoogleDocument(wrap([button,button]),id)&&!visibleGoogleDocument({items:[{hidden:true,sections:[{buttons:[button]}]}]},id),"duplicate and hidden destinations denied");
});
Deno.test("Google Docs PDF export checks Drive authorization, resource keys, signature and bounded body",async()=>{
 const doc={id:"fictional-document",resourceKey:"key"},pdf=new Uint8Array([37,80,68,70,45,49,46,55]);let calls=0;
 const valid=await exportGoogleDocumentPdf(doc,"token",async(url,options)=>{
  calls++;const headers=options?.headers as Record<string,string>;
  assert(headers.Authorization==="Bearer token"&&headers["X-Goog-Drive-Resource-Keys"]===doc.id+"/key","authorized access and resource key");
  return url.includes("/export?")?new Response(pdf):Response.json({id:doc.id,mimeType:"application/vnd.google-apps.document",trashed:false,capabilities:{canDownload:true}});
 });
 assert(calls===3&&valid.length===pdf.length&&String.fromCharCode(...valid.subarray(0,5))==="%PDF-","valid PDF exported");
 for(const meta of [Response.json({id:doc.id,mimeType:"application/vnd.google-apps.spreadsheet",capabilities:{canDownload:true}}),Response.json({id:doc.id,mimeType:"application/vnd.google-apps.document",capabilities:{canDownload:false}})]){
  let denied=false;try{await exportGoogleDocumentPdf(doc,"token",async()=>meta.clone());}catch{denied=true;}assert(denied,"non-Docs or non-downloadable document denied");
 }
 let invalidPdf=false;try{await exportGoogleDocumentPdf(doc,"token",async url=>url.includes("/export?")?new Response("not a PDF"):Response.json({id:doc.id,mimeType:"application/vnd.google-apps.document",capabilities:{canDownload:true}}));}catch{invalidPdf=true;}assert(invalidPdf,"invalid PDF response rejected");
 let oversized=false;try{await exportGoogleDocumentPdf(doc,"token",async url=>url.includes("/export?")?new Response(new Uint8Array(maxGoogleDocumentPdfBytes+1)):Response.json({id:doc.id,mimeType:"application/vnd.google-apps.document",capabilities:{canDownload:true}}));}catch{oversized=true;}assert(oversized,"oversized PDF rejected");
});
Deno.test("Google Docs PDF export rechecks download permission before returning bytes",async()=>{
 const doc={id:"fictional-document",resourceKey:null};let metadataCalls=0,rejected=false;
 try{await exportGoogleDocumentPdf(doc,"token",async url=>{
  if(url.includes("/export?"))return new Response(new Uint8Array([37,80,68,70,45,49]));
  metadataCalls++;return Response.json({id:doc.id,mimeType:"application/vnd.google-apps.document",trashed:false,capabilities:{canDownload:metadataCalls===1}});
 });}catch{rejected=true;}
 assert(rejected&&metadataCalls===2,"revoked access is checked after the export and before return");
});
