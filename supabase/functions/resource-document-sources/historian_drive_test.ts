import {historianDrive,HistorianDriveError} from "./historian_drive.ts";
import {templateRequests,readNarrative,validateHistoryContent} from "./historian_content.ts";
function assert(ok:unknown,msg="assertion failed"):asserts ok{if(!ok)throw Error(msg);}
async function rejects(fn:()=>Promise<unknown>,message:string){try{await fn();throw Error("unexpected success");}catch(e){assert(e instanceof Error&&e.message.includes(message),String(e));}}
const unit="00000000-0000-4000-8000-000000000001",record="00000000-0000-4000-8000-000000000002",rootId="historyroot000",yearId="historyyear000",docId="historydoc000",driveId="sharedrive000";
const fm="application/vnd.google-apps.folder",dm="application/vnd.google-apps.document";
function fake(){
 const data=new Map<string,any>([[rootId,{id:rootId,name:"Historian",mimeType:fm,driveId,capabilities:{canAddChildren:true}}]]);
 const requests:{method:string;url:string;body:any}[]=[];let revision="r1";
 const fetcher=async(url:string,opts:RequestInit={})=>{
  const u=new URL(url),method=opts.method||"GET",body=opts.body?JSON.parse(String(opts.body)):null;requests.push({method,url,body});
  const result=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status});
  if(u.hostname==="docs.googleapis.com"){
   if(u.pathname.endsWith(":batchUpdate")){if(body.writeControl.requiredRevisionId!==revision)return result({},400);revision="r2";return result({documentId:docId});}
   return result({documentId:docId,revisionId:revision,body:{content:[{endIndex:2}]}});
  }
  const id=u.pathname.split("/").pop()!;
  if(id==="files"&&method==="GET"){
   const q=u.searchParams.get("q")||"";
   return result({files:[...data.values()].filter(f=>!f.trashed&&(!q.includes(" in parents")||f.parents?.some((p:string)=>q.includes("'"+p+"' in parents")))&&q.includes("'"+f.mimeType+"'")&&Object.values(f.appProperties||{}).every(v=>q.includes("'"+v+"'")))});
  }
  if(id==="files"&&method==="POST"){
   const id=body.mimeType===fm?yearId:docId;
   const m={...body,id,driveId,capabilities:{canEdit:true,canAddChildren:true,canTrash:true}};data.set(id,m);return result(m);
  }
  if(!data.has(id))return result({},404);
  if(method==="PATCH"){const m=data.get(id);Object.assign(m,body);if(u.searchParams.has("addParents"))m.parents=[u.searchParams.get("addParents")];return result(m);}
  return result(data.get(id));
 };
 return {data,requests,fetcher};
}
Deno.test("native Docs lifecycle, retry recovery, versioned writes and trash only",async()=>{
 const f=fake(),d=historianDrive({root:{folder_id:rootId,resource_key:null,shared_drive:true},unit,token:"fictional",fetcher:f.fetcher});
 assert(await d.createOrRecover(record,"2026","2026-12-27 - Camp")===docId);
 assert(await d.createOrRecover(record,"2025","2025-12-27 - Camp")===docId);
 assert(await d.findRecord(record)===docId);
 assert(f.requests.filter(r=>r.method==="POST").length===2,"duplicate create");
 const doc=await d.read(docId,record);assert(doc.revisionId==="r1");
 assert((await d.replace(docId,record,"r1",[{insertText:{location:{index:1},text:"Test"}}])).revisionId==="r2");
 await rejects(()=>d.replace(docId,record,"r1",[{}]),"changed");
 await d.renameAndMove(docId,record,"2026","2026-12-27 - Updated");assert(f.data.get(docId).name.endsWith("Updated"));
 await d.trash(docId,record);assert(f.data.get(docId).trashed===true);
 assert(!f.requests.some(r=>r.method==="DELETE"),"permanent deletion must never occur");
});
Deno.test("no writes against My Drive, cross-unit marker or moved document",async()=>{
 const f=fake();const root={folder_id:rootId,resource_key:null,shared_drive:true};
 const no=historianDrive({root:{...root,shared_drive:false},unit,token:"fictional",fetcher:f.fetcher});
 await rejects(()=>no.createOrRecover(record,"2026","Camp"),"Shared Drive");assert(f.requests.length===0);
 const d=historianDrive({root,unit,token:"fictional",fetcher:f.fetcher});
 await d.createOrRecover(record,"2026","Camp");
 f.data.get(docId).appProperties.basecampHistorianUnit="other";await rejects(()=>d.read(docId,record),"outside");
 f.data.get(docId).appProperties.basecampHistorianUnit=unit;f.data.get(yearId).parents=["outside000"];
 await rejects(()=>d.trash(docId,record),"outside");assert(!f.requests.some(r=>r.method==="PATCH"));
});
Deno.test("template includes attendance, links, headings, and restricted rich formatting",()=>{
 const r=validateHistoryContent({title:"Camp",starts_at:"2026-12-26T10:00:00Z",ends_at:"2026-12-27T10:00:00Z",location:"Lake",category:"Outing",status:"published",attendance_unavailable:false,adult_attendance_recorded:true,attendees:[{display_name:"Fictional Scout",member_type:"youth"},{display_name:"Fictional Adult",member_type:"adult"},{display_name:"Fictional Guest",member_type:"guest"}],tags:["Water"],album_links:["https://photos.app.goo.gl/abc"],narrative:[{tag:"p",children:[{tag:"strong",children:["A day outside"]}]}]});
 const req=templateRequests(r,22) as any[];const s=req.find(x=>x.insertText).insertText.text;
 assert(s.includes("Scouts (1): Fictional Scout")&&s.includes("Adults: 1 — Fictional Adult")&&s.includes("Guests (1): Fictional Guest")&&s.includes("Total: 3")&&s.includes("A day outside")&&s.includes("Historical Narrative"));
 assert(req.some(x=>x.updateTextStyle?.textStyle.bold));assert(req.some(x=>x.createNamedRange));
 const narrative=readNarrative({namedRanges:{basecamp_historian_narrative:{namedRanges:[{ranges:[{startIndex:1,endIndex:5}]}]}},body:{content:[{startIndex:1,endIndex:5,paragraph:{elements:[{startIndex:1,endIndex:5,textRun:{content:"Yes\n",textStyle:{bold:true}}}]}}]}});
 assert(JSON.stringify(narrative).includes("strong"));
 let denied=false;try{validateHistoryContent({...r,narrative:[{tag:"script",children:["unsafe"]}]});}catch{denied=true;}assert(denied);
});
