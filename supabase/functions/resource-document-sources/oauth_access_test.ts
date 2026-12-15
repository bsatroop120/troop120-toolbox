import { visibleButton,fileRef,resolvePreview,readPdf,approvalSignature,approvalCandidates } from "./oauth_access.ts";
function assert(v:unknown){if(!v)throw Error("Assertion failed");}
const id="file_123456789",button="button",other="file_987654321",folder="folder_123456789";
const wrap=(buttons:unknown[])=>({revision:3,items:[{sections:[{buttons}]}]});
Deno.test("only saved visible direct references, never arbitrary child IDs or lookalike hosts",async()=>{
 const b={id:button,kind:"website",target:"https://docs.google.com/spreadsheets/d/"+id+"/edit#gid=0"};
 assert(fileRef(b.target)?.id===id);
 assert(!fileRef("https://docs.google.com.example.test/document/d/"+id+"/edit"));
 assert(!fileRef("https://drive.google.com/drive/folders/"+folder));
 assert(!fileRef("https://docs.google.com/forms/d/"+id+"/viewform"));
 assert(!visibleButton(wrap([{...b,hidden:true}]),button));
 assert(!visibleButton(wrap([b,b]),button));
 const never=()=>Promise.reject(Error("Unexpected provider call"));
 assert((await resolvePreview(wrap([b]),button,"","token",never))?.id===id);
 assert(!await resolvePreview(wrap([b]),button,other,"token",never));
 assert(!await resolvePreview(wrap([b]),"other","","token",never));
});
Deno.test("folder preview must be an actual listed direct child",async()=>{
 const b={id:button,kind:"google-folder",target:"https://drive.google.com/drive/folders/"+folder};
 const fetcher=async(url:string)=>url.includes("/"+folder+"?")?Response.json({id:folder,mimeType:"application/vnd.google-apps.folder"}):Response.json({files:[{id,name:"Private",mimeType:"application/pdf",parents:[folder]}]});
 assert((await resolvePreview(wrap([b]),button,id,"token",fetcher))?.parent===folder);
 assert(!await resolvePreview(wrap([b]),button,other,"token",fetcher));
});
Deno.test("PDF read rechecks provider permissions and refuses HTML or oversized data",async()=>{
 const ref=fileRef("https://drive.google.com/file/d/"+id+"/view")!;
 let count=0;const fetcher=async(url:string)=>{
  count++;
  return url.includes("alt=media")?new Response("%PDF-1.7 fixture",{headers:{"Content-Type":"application/pdf"}}):Response.json({id,mimeType:"application/pdf",capabilities:{canDownload:true}});
 };
 assert((await readPdf(ref,"token",fetcher))?.length===16&&count===3);
 let rejected=false;try{await readPdf(ref,"token",async()=>Response.json({id,mimeType:"application/pdf",capabilities:{canDownload:false}}));}catch{rejected=true;}assert(rejected);
 rejected=false;try{await readPdf(ref,"token",async(url)=>url.includes("alt=media")?new Response("<html>",{headers:{"Content-Type":"text/html"}}):Response.json({id,mimeType:"application/pdf",capabilities:{canDownload:true}}));}catch{rejected=true;}assert(rejected);
});

Deno.test("private access requires explicit approval for the exact layout revision and destination",async()=>{
 const b={id:button,kind:"google-document",target:"https://docs.google.com/document/d/"+id+"/edit",label:"Agenda",roles:["leader"]};
 const layout=wrap([b]),list=await approvalCandidates(layout);
 assert(list.length===1&&list[0].audience.includes("leader"));
 const first=await approvalSignature(layout,b);
 assert(list[0].signature===first);
 assert(await approvalSignature({...layout,revision:4},b)!==first);
 assert(await approvalSignature(layout,{...b,target:b.target.replace(id,other)})!==first);
 assert(!(await approvalCandidates(wrap([{...b,hidden:true}]))).length);
});
